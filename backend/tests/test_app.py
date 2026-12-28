"""Tests for ScholarRAG Studio. Run: python -m pytest tests/test_studio.py"""
import io

import pytest

from app import engine, evaluate, lc, ocr, providers, text, vectors

TEXT_A = ["Abstract", "We present low rank adaptation which reduces trainable parameters.",
          "Results", "LoRA reduces trainable parameters by 100 times with similar accuracy."]
TEXT_B = ["Abstract", "We present quantized adaptation which reduces GPU memory usage.",
          "Limitations", "A limitation is that four bit inference is slow."]


def make_pdf(lines):
    body = "BT /F1 11 Tf 50 750 Td 15 TL " + " ".join(f"({x}) Tj T*" for x in lines) + " ET"
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [5 0 R] /Count 1 >>",
               "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               f"<< /Length {len(body)} >>\nstream\n{body}\nendstream",
               "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
               "/Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>"]
    out, offsets = b"%PDF-1.4\n", []
    for i, obj in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{obj}\nendobj\n".encode()
    start = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    return out + f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF".encode()


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    for name in ("GROQ_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENROUTER_API_KEY",
                 "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "JINA_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(providers, "ollama_models", lambda: [])
    monkeypatch.setattr(providers, "local_available", lambda: False)


@pytest.fixture
def library(tmp_path):
    lib = engine.Library(tmp_path)
    for name, lines in (("lora.pdf", TEXT_A), ("qlora.pdf", TEXT_B)):
        lib.ingest(name, make_pdf(lines), {}, {})
    return lib


def test_chunk_overlap_and_sections():
    pages = ["Introduction\n" + " ".join(f"w{i}" for i in range(250))]
    chunks = text.chunk_pages(pages, chunk_size=100, overlap=20)
    assert [c["words"] for c in chunks] == [100, 100, 90]
    assert chunks[1]["text"].startswith("w80 ") and chunks[0]["section"] == "Introduction"


def test_rejects_non_pdf():
    with pytest.raises(ValueError):
        text.extract_pages(b"hello")


def test_ingest_persists_and_deletes(library, tmp_path):
    assert len(engine.Library(tmp_path).summaries()) == 2
    library.delete(library.summaries()[0]["id"])
    assert len(engine.Library(tmp_path).summaries()) == 1


def test_extractive_answer_has_valid_citations_and_trace(library):
    result = engine.ask(library, "How many times are trainable parameters reduced?", [], {}, {})
    assert "100 times" in result["answer"]
    assert result["citations"] and all(c["status"] == "supported" for c in result["citations"])
    keys = [s["key"] for s in result["trace"]["stages"]]
    assert keys == ["embed_query", "dense", "bm25", "fuse", "context", "verify"]


def test_compare_covers_every_document(library):
    ids = [d["id"] for d in library.summaries()]
    result = engine.compare(library, ids, [], "", {}, {})
    assert {s["doc_id"] for s in result["sources"]} == set(ids)
    assert "slow" in result["answer"] and "100 times" in result["answer"]
    assert result["similarity"][0][1] == result["similarity"][1][0]
    with pytest.raises(ValueError):
        engine.compare(library, ids[:1], [], "", {}, {})


def test_free_api_path_with_stubbed_http(library, monkeypatch):
    def fake_post(url, headers, body, timeout, retries=2):
        assert headers["Authorization"] == "Bearer k"
        if url.endswith("/embeddings"):
            return {"data": [{"embedding": [1.0, float(len(t) % 7), 0.5]} for t in body["input"]]}
        return {"choices": [{"message": {"content": "LoRA reduces trainable parameters [1]."}}],
                "usage": {"prompt_tokens": 50, "completion_tokens": 9}}

    monkeypatch.setattr(providers, "_post", fake_post)
    result = engine.ask(library, "What does LoRA reduce?", [], {}, {"gemini": "k"})
    assert result["mode"] == "generated" and result["trace"]["warnings"] == []
    stats = {s["key"]: s["stats"] for s in result["trace"]["stages"]}
    assert stats["generate"]["completion_tokens"] == 9 and stats["embed_query"]["dimensions"] == 3


def test_api_failure_falls_back(library, monkeypatch):
    def broken(*args, **kwargs):
        raise providers.ProviderError("HTTP 429")

    monkeypatch.setattr(providers, "_post", broken)
    result = engine.ask(library, "What does LoRA reduce?", [], {}, {"gemini": "k"})
    assert result["mode"] == "extractive" and len(result["trace"]["warnings"]) >= 2


def test_abstains_when_model_says_so(library, monkeypatch):
    monkeypatch.setattr(providers, "generate", lambda *a, **k: {
        "text": engine.ABSTAIN, "model": "m", "prompt_tokens": 1, "completion_tokens": 1, "truncated": False})
    result = engine.ask(library, "Who won the match?", [], {"llm": "groq"}, {"groq": "k"})
    assert result["abstained"]


def test_follow_up_uses_previous_topic(library):
    history = [{"question": "What does quantized adaptation reduce?", "answer": "Memory."}]
    result = engine.ask(library, "What is its limitation?", [], {}, {}, history=history)
    assert "quantized" in result["standalone"] and result["question"] == "What is its limitation?"
    assert result["trace"]["stages"][0]["key"] == "rewrite"


def test_rerank_stage_reports_before_and_after(library):
    result = engine.ask(library, "Why is four bit inference slow?", [], {"rerank": True, "reranker": "basic"}, {})
    stage = next(s for s in result["trace"]["stages"] if s["key"] == "rerank")
    assert stage["items"][0]["after"] == 1 and stage["items"][0]["before"] >= 1
    assert "slow" in result["sources"][0]["text"]


def test_bad_llm_ranking_falls_back(library, monkeypatch):
    monkeypatch.setattr(providers, "generate", lambda *a, **k: {
        "text": "no idea", "model": "m", "prompt_tokens": 1, "completion_tokens": 1, "truncated": False})
    result = engine.ask(library, "slow inference", [], {"rerank": True, "reranker": "llm"}, {"groq": "k"})
    assert any("basic heuristic" in w for w in result["trace"]["warnings"])


def test_evaluation_scores_and_reports_unmatched(library):
    items = [{"question": "Which limitation is slow?", "phrase": "four bit inference is slow"},
             {"question": "Unknown?", "phrase": "this phrase is nowhere"}]
    result = evaluate.evaluate(library, items, [], {}, {})
    assert [m["key"] for m in result["summary"]] == ["vector", "keyword", "hybrid", "rerank"]
    assert all(0 <= m["mrr"] <= 1 for m in result["summary"]) and result["summary"][2]["hit3"] == 1
    assert result["unmatched"] == ["Unknown?"]


def test_suggested_questions_are_usable(library):
    drafts = evaluate.suggest(library, [], {}, {})
    assert drafts["items"] and "favour keyword" in drafts["warning"]
    assert evaluate.evaluate(library, drafts["items"], [], {}, {})["unmatched"] == []


@pytest.mark.skipif(not ocr.find_tesseract(), reason="Tesseract is not installed")
def test_scanned_pdf_is_read_with_ocr(tmp_path):
    from PIL import Image, ImageDraw, ImageFont

    image = Image.new("L", (1240, 1754), 255)
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=40)
    draw.text((100, 100), "Scanned report about solar panel efficiency.", font=font, fill=0)
    buffer = io.BytesIO()
    image.save(buffer, format="PDF", resolution=150)
    lib = engine.Library(tmp_path)
    doc = lib.ingest("scan.pdf", buffer.getvalue(), {}, {})
    assert "solar panel efficiency" in lib.get(doc["id"])["chunks"][0]["text"].lower()
    assert any(s["key"] == "ocr" for s in doc["ingest"]["trace"]["stages"])


def test_everything_survives_a_restart(library, tmp_path):
    result = engine.ask(library, "What does LoRA reduce?", [], {}, {})
    library.db.add_history("ask", "chat1", "What does LoRA reduce?", result)
    again = engine.Library(tmp_path)
    assert [d["name"] for d in again.summaries()] == ["lora", "qlora"]
    assert again.db.pdf(again.summaries()[0]["id"]).startswith(b"%PDF")
    assert again.db.history()[0]["result"]["answer"] == result["answer"]
    again.db.delete_history()
    assert again.db.history() == []


def test_vectors_are_stored_and_removed_with_document(tmp_path, monkeypatch):
    import numpy as np

    calls = []
    monkeypatch.setattr(providers, "embed_api",
                        lambda name, texts, keys: calls.append(1) or np.ones((len(texts), 3), dtype=np.float32))
    lib = engine.Library(tmp_path)
    doc = lib.ingest("a.pdf", make_pdf(TEXT_A), {"embedder": "gemini"}, {"gemini": "k"})
    assert engine.Library(tmp_path).db.load_vectors(doc["id"], "gemini").shape[1] == 3 and len(calls) == 1
    lib.delete(doc["id"])
    assert lib.db.load_vectors(doc["id"], "gemini") is None


def test_faiss_call_keeps_row_order(monkeypatch):
    """Stand-in for FAISS: checks that sorted search results are mapped back to the right rows."""
    import sys
    import types

    import numpy as np

    class Index:
        def __init__(self, dim):
            self.rows = None

        def add(self, rows):
            self.rows = rows

        def search(self, query, k):
            scores = self.rows @ query[0]
            order = np.argsort(-scores)[:k]
            return scores[order][None], order[None]

    monkeypatch.setitem(sys.modules, "faiss", types.SimpleNamespace(IndexFlatIP=Index))
    matrix = np.array([[0.1, 0], [0.9, 0], [0.5, 0]], dtype=np.float32)
    scores, name = vectors.similarities(matrix, np.array([1, 0], dtype=np.float32))
    assert name.startswith("FAISS") and np.allclose(scores, [0.1, 0.9, 0.5])


def test_langchain_groq_is_used_when_installed(library, monkeypatch):
    monkeypatch.setattr(lc, "groq_available", lambda: True)
    monkeypatch.setattr(lc, "chat_groq", lambda *a: {"text": "LoRA reduces parameters [1].", "prompt_tokens": 5,
                                                     "completion_tokens": 4, "truncated": False})
    result = engine.ask(library, "What does LoRA reduce?", [], {"llm": "groq"}, {"groq": "k"})
    stats = next(s["stats"] for s in result["trace"]["stages"] if s["key"] == "generate")
    assert stats["framework"] == "LangChain ChatGroq" and result["mode"] == "generated"


def test_splitter_ranges_keep_page_tracking(monkeypatch):
    """Stand-in for LangChain's splitter: its text pieces must map back to the right word positions."""
    import sys
    import types

    class Splitter:
        def __init__(self, chunk_size, chunk_overlap, **kwargs):
            self.size, self.step = chunk_size, chunk_size - chunk_overlap

        def split_text(self, joined):
            words = joined.split()
            return [" ".join(words[i : i + self.size]) for i in range(0, len(words) - self.size + self.step, self.step)]

    monkeypatch.setitem(sys.modules, "langchain_text_splitters",
                        types.SimpleNamespace(RecursiveCharacterTextSplitter=Splitter))
    assert lc.split_words(["a", "b"] * 6, 6, 2) == [[0, 6], [4, 10], [8, 12]]


def test_jina_embeddings_and_reranker(library, monkeypatch):
    seen = []

    def fake_post(url, headers, body, timeout, retries=2):
        assert headers["Authorization"] == "Bearer j"
        if url.endswith("/rerank"):
            return {"results": [{"index": i} for i in reversed(range(len(body["documents"])))]}
        seen.append(body["task"])
        return {"data": [{"index": i, "embedding": [1.0, len(t) % 5, 0.5]} for i, t in enumerate(body["input"])]}

    monkeypatch.setattr(providers, "_post", fake_post)
    result = engine.ask(library, "What is slow?", [], {"rerank": True, "llm": "none"}, {"jina": "j"})
    assert "retrieval.passage" in seen and seen[-1] == "retrieval.query"
    stats = {s["key"]: s["stats"] for s in result["trace"]["stages"]}
    assert stats["embed_query"]["model"].startswith("Jina") and stats["rerank"]["method"].startswith("Jina")


def test_cache_gives_same_results_and_clears_on_delete(library):
    first = engine.ask(library, "Which adaptation reduces memory?", [], {}, {})
    again = engine.ask(library, "Which adaptation reduces memory?", [], {}, {})
    library.caching = False
    uncached = engine.ask(library, "Which adaptation reduces memory?", [], {}, {})
    assert first["answer"] == again["answer"] == uncached["answer"]
    library.caching = True
    library.delete(library.summaries()[0]["id"])
    assert library._cache == {}


def test_visual_guide_uses_document_content_and_is_saved(library, tmp_path):
    from app import visual

    result = visual.build(library, [], {}, {}, False)
    first = result["documents"][0]
    assert first["name"] == "lora" and first["flow"] and "100 times" in str(first["results"])
    assert engine.Library(tmp_path).summaries()[0]["visual"]["mode"] == "extracted"
    png = visual.page_image(library.db.pdf(first["id"]), 1, 300)
    assert png.startswith(b"\x89PNG")
    with pytest.raises(KeyError):
        visual.page_image(library.db.pdf(first["id"]), 2, 300)


def test_visual_guide_with_ai_and_bad_reply(library, monkeypatch):
    from app import visual

    reply = '{"problem":[{"text":"Too many parameters","n":1}],"flow":[{"text":"Add low rank matrices","n":1}]}'
    monkeypatch.setattr(providers, "generate", lambda *a, **k: {"text": reply})
    charts = visual.build(library, [], {"llm": "groq"}, {"groq": "k"}, False)["documents"]
    assert charts[0]["mode"] == "ai" and charts[0]["flow"][0]["page"] == 1
    monkeypatch.setattr(providers, "generate", lambda *a, **k: {"text": "sorry"})
    again = visual.build(library, [], {"llm": "groq"}, {"groq": "k"}, True)
    assert again["documents"][0]["mode"] == "extracted" and again["warnings"]
