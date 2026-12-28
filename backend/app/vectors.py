"""Vector similarity search: FAISS when installed, NumPy otherwise (both exact, same ranking)."""
from __future__ import annotations

from typing import Tuple

import numpy as np


def _faiss():
    try:
        import faiss  # type: ignore

        return faiss
    except ImportError:
        return None


def backend_name() -> str:
    return "FAISS IndexFlatIP" if _faiss() else "NumPy (install faiss-cpu to use FAISS)"


def similarities(matrix: np.ndarray, query: np.ndarray) -> Tuple[np.ndarray, str]:
    """Inner product of the query with every row. Vectors are normalised, so this is cosine similarity."""
    faiss = _faiss()
    if faiss is None or not len(matrix):
        return matrix @ query, backend_name()
    index = faiss.IndexFlatIP(matrix.shape[1])
    index.add(np.ascontiguousarray(matrix, dtype=np.float32))
    found, ids = index.search(np.ascontiguousarray(query[None, :], dtype=np.float32), len(matrix))
    scores = np.zeros(len(matrix), dtype=np.float32)
    scores[ids[0]] = found[0]
    return scores, "FAISS IndexFlatIP"
