"""OCR for scanned pages, using the free Tesseract engine."""
from __future__ import annotations

import io
import os
import shutil
import subprocess
import threading
import re
from pathlib import Path
from typing import List, Optional, Tuple

MIN_CHARS = 20
MAX_OCR_PAGES = 60
_render_lock = threading.Lock()  # PDFium is not thread safe


def find_tesseract() -> Optional[str]:
    candidates = [os.getenv("TESSERACT_CMD"), shutil.which("tesseract"),
                  r"C:\Program Files\Tesseract-OCR\tesseract.exe",
                  str(Path.home() / "AppData/Local/Programs/Tesseract-OCR/tesseract.exe")]
    return next((c for c in candidates if c and Path(c).is_file()), None)


def scanned_pages(pages: List[str]) -> List[int]:
    return [i for i, text in enumerate(pages) if len(text.strip()) < MIN_CHARS]


def run(data: bytes, pages: List[str], scanned: List[int], lang: str = "eng") -> Tuple[List[str], int, str]:
    """Returns (pages with OCR text filled in, pages read, warning or '')."""
    tesseract = find_tesseract()
    if not tesseract:
        return pages, 0, (f"{len(scanned)} page(s) look scanned. Install Tesseract OCR (free) and add the PDF again "
                          "to read them.")
    try:
        import pypdfium2
    except ImportError:
        return pages, 0, "Scanned pages need the pypdfium2 package: pip install -r requirements.txt"
    if not re.fullmatch(r"[A-Za-z_]{3,12}(\+[A-Za-z_]{3,12})*", lang):
        lang = "eng"
    out, done, failed = list(pages), 0, ""
    for index in scanned[:MAX_OCR_PAGES]:
        try:
            with _render_lock:
                pdf = pypdfium2.PdfDocument(data)
                try:
                    page = pdf[index]
                    scale = min(250 / 72, 3500 / max(page.get_size()))  # cap very large pages
                    image = page.render(scale=scale, grayscale=True).to_pil()
                finally:
                    pdf.close()
            buffer = io.BytesIO()
            image.save(buffer, format="PNG")
            result = subprocess.run([tesseract, "stdin", "stdout", "-l", lang], input=buffer.getvalue(),
                                    capture_output=True, timeout=90, check=True)
            text = result.stdout.decode("utf-8", errors="replace").strip()
            if text:
                out[index] = text
                done += 1
        except Exception as exc:  # one bad page must not stop the upload
            failed = f"OCR failed on page {index + 1}: {type(exc).__name__}."
    if len(scanned) > MAX_OCR_PAGES:
        failed = f"Only the first {MAX_OCR_PAGES} scanned pages were read."
    return out, done, failed
