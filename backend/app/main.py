"""FastAPI backend for ScholarRAG (REST API only). Run: uvicorn app.main:app --reload"""
from __future__ import annotations

import json
import os
import queue
import re
import threading
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import unquote

import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from app import engine, evaluate, lc, ocr, providers, vectors, visual
from app.env import load_env

load_env()  # before anything reads the environment

BACKEND = Path(__file__).resolve().parent.parent
MAX_UPLOAD = 40 * 1024 * 1024
ARXIV_ID = re.compile(r"(\d{4}\.\d{4,5})(v\d+)?")

library = engine.Library()
app = FastAPI(title="ScholarRAG API", version="3.0")

# On a local run only local host names are accepted (protects against DNS rebinding).
if os.getenv("HOST", "127.0.0.1") in ("127.0.0.1", "localhost"):
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])


class Options(BaseModel):
    options: Dict[str, Any] = Field(default_factory=dict)
    doc_ids: List[str] = Field(default_factory=list)


class AskBody(Options):
    chat_id: str = Field(default="", max_length=64)
    question: str = Field(min_length=1, max_length=2000)
    history: List[Dict[str, str]] = Field(default_factory=list)


class CompareBody(Options):
    question: str = Field(default="", max_length=2000)
    aspects: List[str] = Field(default_factory=list)


class EvaluateBody(Options):
    items: List[Dict[str, str]]


class VisualBody(Options):
    refresh: bool = False


class ArxivBody(Options):
    id: str = Field(max_length=200)


def keys_from(request: Request) -> Dict[str, str]:
    """API keys come from the browser per request and are never written to disk."""
    return {name: request.headers.get(f"x-{name}-key", "") for name in ("groq", "gemini", "openrouter", "jina")}


def require_json(request: Request) -> None:
    """A JSON content type forces a CORS preflight, so other websites cannot post to a local server."""
    if "application/json" not in request.headers.get("content-type", ""):
        raise HTTPException(415, "Send JSON.")


async def guard(fn, *args):
    try:
        return await run_in_threadpool(fn, *args)
    except KeyError as exc:
        raise HTTPException(404, str(exc.args[0])) from exc
    except (ValueError, providers.ProviderError) as exc:
        raise HTTPException(400, str(exc)) from exc


def sse(run, kind: str, title: str, chat_id: str = "") -> StreamingResponse:
    """Runs a pipeline in a thread and streams each stage to the browser as it happens."""
    events: queue.Queue = queue.Queue()

    def work():
        try:
            result = run(lambda stage: events.put(("stage", stage)))
            try:
                result["history_id"] = library.db.add_history(kind, chat_id, title, result)
            except Exception as exc:  # still show the answer if saving fails
                result["trace"]["warnings"].append(f"Could not save to history: {exc}")
            events.put(("result", result))
        except (ValueError, KeyError, providers.ProviderError) as exc:
            events.put(("error", {"error": str(exc.args[0] if exc.args else exc)}))
        except Exception as exc:  # report instead of leaving the browser waiting
            events.put(("error", {"error": f"Unexpected error: {type(exc).__name__}: {exc}"}))

    threading.Thread(target=work, daemon=True).start()

    def stream():
        while True:
            event, payload = events.get()
            yield f"event: {event}\ndata: {json.dumps(payload)}\n\n"
            if event != "stage":
                return

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


@app.get("/api/status")
async def status(request: Request):
    def build():
        keys = keys_from(request)
        return {
            "active_llm": providers.resolve_llm("auto", keys),
            "active_embedder": providers.resolve_embedder("auto", keys),
            "ocr_available": ocr.find_tesseract() is not None,
            "vector_index": "FAISS" if vectors.backend_name().startswith("FAISS") else "NumPy",
            "langchain": lc.splitter_available() or lc.groq_available(),
            "default_aspects": engine.DEFAULT_ASPECTS,
        }
    return await guard(build)


@app.get("/api/documents")
async def documents():
    return await guard(lambda: {"documents": library.summaries()})


@app.get("/api/documents/{doc_id}/chunks")
async def document_chunks(doc_id: str):
    return await guard(lambda: {"chunks": library.get(doc_id)["chunks"]})


@app.delete("/api/documents/{doc_id}")
async def delete_document(doc_id: str):
    def run():
        library.delete(doc_id)
        return {"ok": True}
    return await guard(run)


@app.post("/api/upload")
async def upload(request: Request):
    """Raw PDF bytes in the body; file name in the X-Filename header (URL encoded)."""
    if "x-filename" not in request.headers:  # a custom header blocks cross-site uploads
        raise HTTPException(400, "Missing X-Filename header.")
    data = bytearray()
    async for part in request.stream():
        data.extend(part)
        if len(data) > MAX_UPLOAD:
            raise HTTPException(413, "PDF is larger than 40 MB.")
    name = Path(unquote(request.headers["x-filename"])).name
    query = request.query_params
    options = {k: query[k] for k in ("chunk_size", "overlap", "embedder", "ocr", "ocr_lang") if query.get(k)}
    return await guard(library.ingest, name, bytes(data), options, keys_from(request))


def fetch_arxiv(reference: str, options: dict, keys: dict) -> dict:
    match = ARXIV_ID.search(reference)
    if not match:
        raise ValueError("Enter an arXiv ID such as 2106.09685, or an arXiv link.")
    arxiv_id = match.group(1)
    title = arxiv_id
    try:
        meta = requests.get(f"https://export.arxiv.org/api/query?id_list={arxiv_id}", timeout=20)
        found = ET.fromstring(meta.content).find("{*}entry/{*}title")
        if found is not None and found.text:
            title = " ".join(found.text.split())
    except (requests.RequestException, ET.ParseError):
        pass  # the title is optional
    try:
        with requests.get(f"https://arxiv.org/pdf/{arxiv_id}", timeout=60, stream=True) as resp:
            resp.raise_for_status()
            data = bytearray()
            for part in resp.iter_content(65536):
                data.extend(part)
                if len(data) > MAX_UPLOAD:
                    raise ValueError("That paper is larger than 40 MB.")
    except requests.RequestException as exc:
        raise ValueError(f"Could not download from arXiv: {exc}") from exc
    safe = re.sub(r'[\\/:*?"<>|]', " ", title)[:110]
    return library.ingest(f"{safe}.pdf", bytes(data), options, keys)


@app.post("/api/arxiv")
async def arxiv(body: ArxivBody, request: Request):
    require_json(request)
    return await guard(fetch_arxiv, body.id, body.options, keys_from(request))


@app.post("/api/ask")
async def ask(body: AskBody, request: Request):
    require_json(request)
    keys = keys_from(request)
    return sse(lambda cb: engine.ask(library, body.question.strip(), body.doc_ids, body.options, keys, cb, body.history),
               "ask", body.question.strip(), body.chat_id)


@app.post("/api/compare")
async def compare(body: CompareBody, request: Request):
    require_json(request)
    keys = keys_from(request)
    return sse(lambda cb: engine.compare(library, body.doc_ids, body.aspects, body.question.strip(),
                                         body.options, keys, cb),
               "compare", body.question.strip() or f"Comparison of {len(body.doc_ids)} PDFs")


@app.post("/api/evaluate")
async def run_evaluation(body: EvaluateBody, request: Request):
    require_json(request)
    keys = keys_from(request)
    return sse(lambda cb: evaluate.evaluate(library, body.items, body.doc_ids, body.options, keys, cb),
               "evaluate", f"Evaluation of {len(body.items)} questions")


@app.post("/api/suggest")
async def suggest(body: Options, request: Request):
    require_json(request)
    return await guard(evaluate.suggest, library, body.doc_ids, body.options, keys_from(request))


@app.get("/api/documents/{doc_id}/file")
async def document_file(doc_id: str):
    pdf = await run_in_threadpool(library.db.pdf, doc_id)
    if pdf is None:
        raise HTTPException(404, "Document not found.")
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": "inline"})


@app.post("/api/visual")
async def visual_guide(body: VisualBody, request: Request):
    require_json(request)
    return await guard(visual.build, library, body.doc_ids, body.options, keys_from(request), body.refresh)


@app.get("/api/documents/{doc_id}/pages/{page}")
async def page_picture(doc_id: str, page: int, width: int = 300):
    def render():
        pdf = library.db.pdf(doc_id)
        if pdf is None:
            raise KeyError("Document not found.")
        return visual.page_image(pdf, page, width)
    return Response(await guard(render), media_type="image/png")


@app.get("/api/history")
async def history():
    return await guard(lambda: {"entries": library.db.history()})


@app.delete("/api/history")
async def clear_history():
    await guard(library.db.delete_history)
    return {"ok": True}


@app.delete("/api/history/{entry_id}")
async def delete_history_entry(entry_id: int):
    await guard(library.db.delete_history, entry_id)
    return {"ok": True}


@app.get("/api/benchmarks")
async def benchmarks():
    """Offline evaluation numbers shipped with the original project."""
    path = BACKEND / "benchmarks" / "retrieval_ablation_results.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


@app.get("/")
async def index():
    return {"name": "ScholarRAG API", "docs": "/docs", "app": "Start the frontend and open http://127.0.0.1:5173"}
