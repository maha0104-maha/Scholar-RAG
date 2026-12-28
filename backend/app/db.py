"""SQLite storage: documents, original PDFs, chunks, vectors and the history of every run."""
from __future__ import annotations

import io
import json
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np

SCHEMA = """
CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, added REAL NOT NULL, meta TEXT NOT NULL, pdf BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS chunks (
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, idx INTEGER NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (doc_id, idx));
CREATE TABLE IF NOT EXISTS vectors (
  doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, embedder TEXT NOT NULL, data BLOB NOT NULL,
  PRIMARY KEY (doc_id, embedder));
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, chat_id TEXT NOT NULL, title TEXT NOT NULL,
  created REAL NOT NULL, result TEXT NOT NULL);
"""


class Database:
    def __init__(self, path: Path):
        self.path = path
        with self.connect() as con:
            con.executescript(SCHEMA)

    @contextmanager
    def connect(self):
        """One short-lived connection per operation, so it is safe across threads."""
        con = sqlite3.connect(self.path, timeout=30)
        try:
            con.execute("PRAGMA foreign_keys = ON")
            with con:  # commits, or rolls back on error
                yield con
        finally:
            con.close()

    # -- documents -------------------------------------------------------
    def save_document(self, doc: Dict, pdf: bytes) -> None:
        meta = {k: v for k, v in doc.items() if k != "chunks"}
        with self.connect() as con:
            con.execute("DELETE FROM documents WHERE id = ?", (doc["id"],))  # also clears chunks and vectors
            con.execute("INSERT INTO documents VALUES (?, ?, ?, ?)", (doc["id"], doc["added"], json.dumps(meta), pdf))
            con.executemany("INSERT INTO chunks VALUES (?, ?, ?)",
                            [(doc["id"], c["index"], json.dumps(c)) for c in doc["chunks"]])

    def update_meta(self, doc: Dict) -> None:
        meta = {k: v for k, v in doc.items() if k != "chunks"}
        with self.connect() as con:
            con.execute("UPDATE documents SET meta = ? WHERE id = ?", (json.dumps(meta), doc["id"]))

    def load_documents(self) -> Dict[str, Dict]:
        with self.connect() as con:
            docs = {row[0]: {**json.loads(row[1]), "chunks": []}
                    for row in con.execute("SELECT id, meta FROM documents ORDER BY added")}
            for doc_id, data in con.execute("SELECT doc_id, data FROM chunks ORDER BY doc_id, idx"):
                docs[doc_id]["chunks"].append(json.loads(data))
        return docs

    def pdf(self, doc_id: str) -> Optional[bytes]:
        with self.connect() as con:
            row = con.execute("SELECT pdf FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return row[0] if row else None

    def delete_document(self, doc_id: str) -> None:
        with self.connect() as con:
            con.execute("DELETE FROM documents WHERE id = ?", (doc_id,))

    # -- vectors ---------------------------------------------------------
    def load_vectors(self, doc_id: str, embedder: str) -> Optional[np.ndarray]:
        with self.connect() as con:
            row = con.execute("SELECT data FROM vectors WHERE doc_id = ? AND embedder = ?",
                              (doc_id, embedder)).fetchone()
        return np.load(io.BytesIO(row[0]), allow_pickle=False) if row else None

    def save_vectors(self, doc_id: str, embedder: str, matrix: np.ndarray) -> None:
        buffer = io.BytesIO()
        np.save(buffer, matrix, allow_pickle=False)
        with self.connect() as con:
            # Skipped if the document is not saved (or was deleted meanwhile).
            con.execute("INSERT OR REPLACE INTO vectors SELECT ?, ?, ? WHERE EXISTS "
                        "(SELECT 1 FROM documents WHERE id = ?)", (doc_id, embedder, buffer.getvalue(), doc_id))

    # -- history ---------------------------------------------------------
    def add_history(self, kind: str, chat_id: str, title: str, result: Dict) -> int:
        with self.connect() as con:
            cursor = con.execute("INSERT INTO history (kind, chat_id, title, created, result) VALUES (?, ?, ?, ?, ?)",
                                 (kind, chat_id[:64], title[:200], time.time(), json.dumps(result)))
            return cursor.lastrowid

    def history(self, limit: int = 100) -> List[Dict]:
        with self.connect() as con:
            rows = con.execute("SELECT id, kind, chat_id, title, created, result FROM history "
                               "ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [{"id": r[0], "kind": r[1], "chat_id": r[2], "title": r[3], "created": r[4],
                 "result": json.loads(r[5])} for r in rows]

    def delete_history(self, entry_id: Optional[int] = None) -> None:
        with self.connect() as con:
            if entry_id is None:
                con.execute("DELETE FROM history")
            else:
                con.execute("DELETE FROM history WHERE id = ?", (entry_id,))
