"""PDF text extraction, section-aware chunking and tokenisation (no heavy dependencies)."""
from __future__ import annotations

import io
import re
from collections import Counter
from typing import Dict, List, Tuple

from app import lc

MAX_PAGES = 600

HEADING = re.compile(
    r"^\s*(?:(?:\d{1,2}(?:\.\d{1,2})*|[IVX]{1,5})\.?\s+)?"
    r"(abstract|introduction|background|related works?|preliminaries|method(?:s|ology)?|approach|"
    r"experiments?|experimental (?:setup|results)|evaluation|results(?: and discussion)?|discussion|"
    r"limitations?|conclusions?(?: and future work)?|future work|references|bibliography|appendix)"
    r"\s*:?\s*$",
    re.IGNORECASE,
)

STOPWORDS = frozenset("""a an the and or but if then than that this these those is are was were be been being
of to in on at by for with from as into over under about between through during it its their his her our your
we they he she you i not no nor so such can could may might will would shall should do does did done have has had
which who whom whose what when where why how all any both each few more most other some own same only very
also much many need needs using used use based show shows shown paper however while where there here thus hence et al fig figure table
one two three first second new between across per via within without them us""".split())

_WORD = re.compile(r"[a-z0-9]+(?:[-'][a-z0-9]+)*", re.IGNORECASE)
_TOKENISH = re.compile(r"\w+|[^\w\s]")


def terms(text: str) -> List[str]:
    """Lower-cased content words used by BM25, the offline vectors and keyword comparison."""
    return [w for w in (m.group(0).lower() for m in _WORD.finditer(text)) if w not in STOPWORDS and len(w) > 1]


def count_tokens(text: str) -> int:
    """Approximate token count (words + punctuation)."""
    return len(_TOKENISH.findall(text))


def extract_pages(data: bytes) -> Tuple[List[str], str]:
    """Returns (page texts, extractor name). Prefers PyMuPDF, falls back to pypdf."""
    if not data.lstrip()[:5].startswith(b"%PDF"):
        raise ValueError("This file is not a PDF.")
    try:
        try:
            import pymupdf  # type: ignore
        except ImportError:
            pymupdf = None
        if pymupdf is not None:
            with pymupdf.open(stream=data, filetype="pdf") as doc:
                if doc.needs_pass:
                    raise ValueError("This PDF is password protected.")
                _check_pages(doc.page_count)
                return [page.get_text("text") for page in doc], "PyMuPDF"
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise ValueError("This PDF is password protected.")
        _check_pages(len(reader.pages))
        return [page.extract_text() or "" for page in reader.pages], "pypdf"
    except ValueError:
        raise
    except Exception as exc:  # corrupt files raise many different types
        raise ValueError(f"Could not read this PDF: {exc}") from exc


def _check_pages(count: int) -> None:
    if count > MAX_PAGES:
        raise ValueError(f"PDF has {count} pages; the limit is {MAX_PAGES}.")


def clean_pages(pages: List[str]) -> Tuple[List[str], int]:
    """Removes repeated headers/footers and page numbers, and joins hyphenated line breaks."""
    split = [[ln.strip() for ln in p.replace("\x00", "").splitlines() if ln.strip()] for p in pages]
    edges: Counter = Counter()
    for lines in split:
        for ln in set(lines[:2] + lines[-2:]):
            edges[re.sub(r"\d+", "#", ln)] += 1
    threshold = max(3, int(len(pages) * 0.6))
    repeated = {k for k, v in edges.items() if v >= threshold}
    removed = 0
    out: List[str] = []
    for lines in split:
        kept = []
        for i, ln in enumerate(lines):
            at_edge = i < 2 or i >= len(lines) - 2
            if at_edge and (re.sub(r"\d+", "#", ln) in repeated or re.fullmatch(r"\d{1,4}", ln)):
                removed += 1
                continue
            kept.append(ln)
        out.append(re.sub(r"(\w)-\n([a-z])", r"\1\2", "\n".join(kept)))
    return out, removed


def chunk_pages(pages: List[str], chunk_size: int = 320, overlap: int = 48) -> List[Dict]:
    """Sliding word window inside each detected section, tracking page numbers."""
    chunk_size = max(80, min(chunk_size, 1000))
    overlap = max(0, min(overlap, chunk_size // 2))

    sections: List[Tuple[str, List[Tuple[str, int]]]] = [("Front matter", [])]
    for page_no, page in enumerate(pages, 1):
        for line in page.split("\n"):
            match = HEADING.match(line) if len(line) <= 70 else None
            if match:
                sections.append((match.group(1).title(), []))
                continue
            sections[-1][1].extend((w, page_no) for w in line.split())

    chunks: List[Dict] = []
    for name, words in sections:
        ranges = lc.split_words([w for w, _ in words], chunk_size, overlap)
        if ranges is None:
            ranges, start = [], 0
            while start < len(words):
                ranges.append([start, min(start + chunk_size, len(words))])
                if start + chunk_size >= len(words):
                    break
                start += chunk_size - overlap
        for start, end in ranges:
            window = words[start:end]
            text = " ".join(w for w, _ in window)
            chunks.append(
                {
                    "index": len(chunks),
                    "section": name,
                    "page_start": window[0][1],
                    "page_end": window[-1][1],
                    "words": len(window),
                    "tokens": count_tokens(text),
                    "text": text,
                }
            )
    return chunks


def sentences(text: str) -> List[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9(\[])", text) if len(s.strip()) > 25]
