"""Free-tier LLM and embedding providers, all called over plain REST."""
from __future__ import annotations

import importlib.util
import os
import re
import threading
import time
import zlib
from typing import Dict, List, Optional, Tuple

import numpy as np
import requests

from app import lc
from app.text import terms

LLMS: Dict[str, Dict] = {
    "groq": {
        "label": "Groq", "base": "https://api.groq.com/openai/v1", "env": ("GROQ_API_KEY",),
        "models": ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"],
    },
    "gemini": {
        "label": "Google Gemini", "base": "https://generativelanguage.googleapis.com/v1beta/openai",
        "env": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
        "models": ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash"],
    },
    "openrouter": {
        "label": "OpenRouter", "base": "https://openrouter.ai/api/v1", "env": ("OPENROUTER_API_KEY",),
        "models": ["openrouter/free"],
    },
    "ollama": {"label": "Ollama (local)", "base": "", "env": (), "models": ["qwen2.5:3b"]},
}


class ProviderError(RuntimeError):
    pass


def ollama_base() -> str:
    return os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")


# one session per thread: reuses the HTTPS connection instead of a new TLS handshake for every call
_thread = threading.local()


def _session() -> requests.Session:
    if not hasattr(_thread, "session"):
        _thread.session = requests.Session()
    return _thread.session


def key_for(provider: str, keys: Dict[str, str]) -> str:
    if keys.get(provider):
        return keys[provider].strip()
    for name in ("JINA_API_KEY",) if provider == "jina" else LLMS.get(provider, {}).get("env", ()):
        if os.getenv(name, "").strip():
            return os.environ[name].strip()
    return ""


def ollama_models() -> List[str]:
    try:
        resp = requests.get(f"{ollama_base()}/api/tags", timeout=0.6)
        resp.raise_for_status()
        return [m["name"] for m in resp.json().get("models", [])]
    except (requests.RequestException, ValueError, KeyError):
        return []


def resolve_llm(choice: str, keys: Dict[str, str]) -> str:
    """'auto' picks the first usable provider; 'none' means extractive mode."""
    if choice and choice != "auto":
        return choice
    for provider in ("groq", "gemini", "openrouter"):
        if key_for(provider, keys):
            return provider
    return "ollama" if ollama_models() else "none"


def _post(url: str, headers: Dict[str, str], body: Dict, timeout: int, retries: int = 2) -> Dict:
    for attempt in range(retries + 1):
        try:
            resp = _session().post(url, headers=headers, json=body, timeout=timeout)
        except requests.RequestException as exc:
            raise ProviderError(f"Could not reach the API ({type(exc).__name__}).") from exc
        if resp.status_code in (429, 500, 502, 503) and attempt < retries:
            try:
                wait = float(resp.headers.get("retry-after", ""))
            except ValueError:
                wait = 2.0 * (attempt + 1)
            time.sleep(min(wait, 20.0))
            continue
        if resp.status_code >= 400:
            raise ProviderError(f"API returned HTTP {resp.status_code}: {resp.text[:240]}")
        try:
            return resp.json()
        except ValueError as exc:
            raise ProviderError("API returned a non-JSON response.") from exc
    raise ProviderError("API request failed.")


def generate(provider: str, model: str, keys: Dict[str, str], system: str, prompt: str,
             max_tokens: int = 1600) -> Dict:
    """Returns {text, model, prompt_tokens, completion_tokens, truncated}."""
    if provider not in LLMS:
        raise ProviderError(f"Unknown LLM provider '{provider}'.")
    messages = [{"role": "system", "content": system}, {"role": "user", "content": prompt}]

    if provider == "ollama":
        installed = ollama_models()
        model = model or (installed[0] if installed else LLMS["ollama"]["models"][0])
        data = _post(f"{ollama_base()}/api/chat", {}, {
            "model": model, "messages": messages, "stream": False,
            "options": {"temperature": 0.1, "num_predict": max_tokens, "num_ctx": 8192},
        }, timeout=300, retries=0)
        return {
            "text": data.get("message", {}).get("content", ""), "model": model,
            "prompt_tokens": data.get("prompt_eval_count"), "completion_tokens": data.get("eval_count"),
            "truncated": data.get("done_reason") == "length",
        }

    api_key = key_for(provider, keys)
    if not api_key:
        raise ProviderError(f"No API key for {LLMS[provider]['label']}. Add one in Settings.")
    candidates = [model] if model else LLMS[provider]["models"]
    last: Optional[ProviderError] = None
    for name in candidates:
        if provider == "groq" and lc.groq_available():
            budget = max_tokens + 1500 if "gpt-oss" in name else max_tokens
            try:
                out = lc.chat_groq(name, api_key, system, prompt, budget)
            except Exception as exc:  # LangChain and the Groq SDK raise their own error types
                last = ProviderError(f"Groq call through LangChain failed: {str(exc)[:240]}")
                if "404" in str(exc) or "decommissioned" in str(exc) or "model_not_found" in str(exc):
                    continue
                raise last from exc
            out["text"] = re.sub(r"<think>.*?</think>", "", out["text"], flags=re.DOTALL).strip()
            if not out["text"]:
                raise ProviderError("The model returned an empty answer. Try again or pick another model.")
            return {**out, "model": name, "framework": "LangChain ChatGroq"}
        body = {"model": name, "messages": messages, "temperature": 0.1, "max_tokens": max_tokens}
        if "gpt-oss" in name:
            body["max_tokens"] = max_tokens + 1500  # reasoning tokens share the output budget
            if provider == "groq":
                body["reasoning_effort"] = "low"
        try:
            data = _post(f"{LLMS[provider]['base']}/chat/completions",
                         {"Authorization": f"Bearer {api_key}"}, body, timeout=120)
        except ProviderError as exc:
            last = exc
            if "HTTP 404" in str(exc) or "decommissioned" in str(exc):
                continue  # model retired: try the next one
            raise
        choice = (data.get("choices") or [{}])[0]
        text = (choice.get("message") or {}).get("content") or ""
        text = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
        if not text:
            raise ProviderError("The model returned an empty answer. Try again or pick another model.")
        usage = data.get("usage") or {}
        return {
            "text": text, "model": name, "prompt_tokens": usage.get("prompt_tokens"),
            "completion_tokens": usage.get("completion_tokens"),
            "truncated": choice.get("finish_reason") == "length",
        }
    raise last or ProviderError("No model available.")


# ---------------------------------------------------------------- embeddings

EMBEDDERS = {
    "jina": "Jina jina-embeddings-v3 (API)",
    "local": "BGE base (local, sentence-transformers)",
    "gemini": "Gemini gemini-embedding-001 (free API)",
    "cloudflare": "Cloudflare bge-base-en-v1.5 (free API)",
    "offline": "Offline TF-IDF vectors (no key, keyword based)",
}
_local_model = None
JINA = "https://api.jina.ai/v1"


def jina_rerank(question: str, texts: List[str], keys: Dict[str, str]) -> List[int]:
    """Indices of texts, most relevant first."""
    api_key = key_for("jina", keys)
    if not api_key:
        raise ProviderError("The Jina reranker needs a Jina API key.")
    data = _post(f"{JINA}/rerank", {"Authorization": f"Bearer {api_key}"},
                 {"model": "jina-reranker-v3.5", "query": question, "documents": texts, "top_n": len(texts)}, timeout=60)
    ranked = [r.get("index") for r in data.get("results", [])]
    ranked = [i for i in dict.fromkeys(ranked) if isinstance(i, int) and 0 <= i < len(texts)]
    if not ranked:
        raise ProviderError("The Jina reranker returned no ranking.")
    return ranked + [i for i in range(len(texts)) if i not in ranked]


def _cloudflare_creds() -> Tuple[str, str]:
    return os.getenv("CLOUDFLARE_ACCOUNT_ID", "").strip(), os.getenv("CLOUDFLARE_API_TOKEN", "").strip()


def local_available() -> bool:
    return importlib.util.find_spec("sentence_transformers") is not None


def resolve_embedder(choice: str, keys: Dict[str, str]) -> str:
    if choice and choice != "auto":
        return choice
    if key_for("jina", keys):
        return "jina"
    if key_for("gemini", keys):
        return "gemini"
    if all(_cloudflare_creds()):
        return "cloudflare"
    return "local" if local_available() else "offline"


def _normalise(matrix: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    return matrix / np.where(norms == 0, 1, norms)


def embed_api(name: str, texts: List[str], keys: Dict[str, str], query: bool = False) -> np.ndarray:
    """Dense embeddings from 'jina', 'gemini', 'cloudflare' or a 'local' model."""
    global _local_model
    if name == "local":
        if not local_available():
            raise ProviderError("sentence-transformers is not installed.")
        try:
            if _local_model is None:
                from sentence_transformers import SentenceTransformer

                _local_model = SentenceTransformer("BAAI/bge-base-en-v1.5")
            return _normalise(np.asarray(_local_model.encode(texts), dtype=np.float32))
        except Exception as exc:
            raise ProviderError(f"Local embedding model failed: {exc}") from exc

    vectors: List[List[float]] = []
    if name == "jina":
        api_key = key_for("jina", keys)
        if not api_key:
            raise ProviderError("Jina embeddings need a Jina API key.")
        for i in range(0, len(texts), 32):  # small batches stay within free-tier token limits
            data = _post(f"{JINA}/embeddings", {"Authorization": f"Bearer {api_key}"},
                         {"model": "jina-embeddings-v3", "task": "retrieval.query" if query else "retrieval.passage",
                          "input": texts[i : i + 32]}, timeout=90, retries=5)
            vectors.extend(item["embedding"] for item in sorted(data.get("data", []), key=lambda d: d.get("index", 0)))
    elif name == "gemini":
        api_key = key_for("gemini", keys)
        if not api_key:
            raise ProviderError("Gemini embeddings need a Gemini API key.")
        for i in range(0, len(texts), 50):
            data = _post(f"{LLMS['gemini']['base']}/embeddings", {"Authorization": f"Bearer {api_key}"},
                         {"model": "gemini-embedding-001", "input": texts[i : i + 50]}, timeout=60, retries=3)
            vectors.extend(item["embedding"] for item in data.get("data", []))
    elif name == "cloudflare":
        account, token = _cloudflare_creds()
        if not (account and token):
            raise ProviderError("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.")
        url = f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/@cf/baai/bge-base-en-v1.5"
        for i in range(0, len(texts), 50):
            data = _post(url, {"Authorization": f"Bearer {token}"}, {"text": texts[i : i + 50]}, timeout=60)
            vectors.extend((data.get("result") or {}).get("data") or [])
    else:
        raise ProviderError(f"Unknown embedder '{name}'.")
    if len(vectors) != len(texts):
        raise ProviderError("Embedding API returned an unexpected number of vectors.")
    return _normalise(np.asarray(vectors, dtype=np.float32))


def _tfidf_counts(texts: List[str], dim: int = 4096) -> np.ndarray:
    matrix = np.zeros((len(texts), dim), dtype=np.float32)
    for row, text in enumerate(texts):
        words = [w[:-1] if len(w) > 3 and w.endswith("s") else w for w in terms(text)]
        for feature in words + [f"{a}_{b}" for a, b in zip(words, words[1:])]:
            matrix[row, zlib.crc32(feature.encode()) % dim] += 1.0
    return np.log1p(matrix)


def offline_fit(corpus: List[str]) -> Tuple[np.ndarray, np.ndarray]:
    """Hashed TF-IDF (words + bigrams) for the corpus being searched. Returns (matrix, idf)."""
    docs = _tfidf_counts(corpus)
    idf = np.log((1 + len(corpus)) / (1 + (docs > 0).sum(axis=0))) + 1.0
    return _normalise(docs * idf), idf


def offline_queries(queries: List[str], idf: np.ndarray) -> np.ndarray:
    return _normalise(_tfidf_counts(queries) * idf)
