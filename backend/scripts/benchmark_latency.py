"""Times local retrieval with caching off and on. No API calls: question vectors are random stand-ins,
so network time for embeddings, reranking and the answer model is NOT included.

    python backend/scripts/benchmark_latency.py
"""
import random
import statistics
import sys
import tempfile
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import engine, providers, vectors  # noqa: E402

DOCS, CHUNKS, WORDS, DIM, QUESTIONS = 5, 200, 320, 1024, 20
rng = random.Random(7)
VOCAB = [f"term{i}" for i in range(3000)]


def fake_embed(name, texts, keys, query=False):
    generator = np.random.default_rng(len(texts[0]))
    matrix = generator.random((len(texts), DIM), dtype=np.float32) - 0.5
    return matrix / np.linalg.norm(matrix, axis=1, keepdims=True)


providers.embed_api = fake_embed

with tempfile.TemporaryDirectory() as folder:
    library = engine.Library(Path(folder))
    for d in range(DOCS):
        chunks = [{"index": i, "section": "Method", "page_start": 1, "page_end": 1, "words": WORDS, "tokens": WORDS,
                   "text": " ".join(rng.choices(VOCAB, k=WORDS))} for i in range(CHUNKS)]
        doc = {"id": f"doc{d}", "name": f"doc{d}", "added": float(d), "pages": 1, "chunk_count": CHUNKS,
               "tokens": CHUNKS * WORDS, "chunks": chunks}
        library.db.save_document(doc, b"%PDF")
        library.db.save_vectors(doc["id"], "jina", fake_embed("jina", [c["text"] for c in chunks], {}))
        library.docs[doc["id"]] = doc
    questions = [" ".join(rng.choices(VOCAB, k=8)) for _ in range(QUESTIONS)]

    print(f"{DOCS * CHUNKS} chunks, {QUESTIONS} questions, median per question ({vectors.backend_name()})\n")
    for mode in ("jina", "offline"):
        medians = {}
        for caching in (False, True):
            library.caching, library._cache = caching, {}
            options = {"llm": "none", "embedder": mode}
            if caching:
                engine.ask(library, "warm up", [], options, {})
            times = []
            for question in questions:
                start = time.perf_counter()
                engine.ask(library, question, [], options, {})
                times.append((time.perf_counter() - start) * 1000)
            medians[caching] = statistics.median(times)
        label = "API embeddings (network excluded)" if mode == "jina" else "Offline TF-IDF mode"
        print(f"{label:36s} cache off {medians[False]:8.1f} ms   cache on {medians[True]:8.1f} ms   "
              f"{medians[False] / medians[True]:.1f}x faster")
