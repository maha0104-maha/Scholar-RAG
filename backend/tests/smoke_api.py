"""Checks a running server's API.  Start the backend, then in another terminal: python tests/smoke_api.py"""
import sys
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_app import TEXT_A, TEXT_B, make_pdf

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
http = requests.Session()
http.trust_env = False


def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok:
        raise SystemExit(1)


added = []
try:
    for name, lines in (("smoke-a.pdf", TEXT_A), ("smoke-b.pdf", TEXT_B)):
        reply = http.post(f"{BASE}/api/upload", data=make_pdf(lines), headers={"x-filename": name})
        check(f"upload {name}", reply.status_code == 200)
        added.append(reply.json()["id"])
    check("status", "active_llm" in http.get(f"{BASE}/api/status").json())
    check("chunks", http.get(f"{BASE}/api/documents/{added[0]}/chunks").json()["chunks"])
    body = {"question": "What is slow?", "doc_ids": added, "options": {"llm": "none", "rerank": True}}
    check("ask", "event: result" in http.post(f"{BASE}/api/ask", json=body).text)
    body = {"doc_ids": added, "options": {"llm": "none"}}
    check("compare", "event: result" in http.post(f"{BASE}/api/compare", json=body).text)
    body["items"] = [{"question": "What is slow?", "phrase": "inference is slow"}]
    check("evaluate", "event: result" in http.post(f"{BASE}/api/evaluate", json=body).text)
    check("suggest", http.post(f"{BASE}/api/suggest", json=body).json()["items"])
    reply = http.post(f"{BASE}/api/ask", data='{"question":"x"}', headers={"content-type": "text/plain"})
    check("non-JSON post rejected", reply.status_code >= 400)
    check("bad PDF rejected", http.post(f"{BASE}/api/upload", data=b"junk", headers={"x-filename": "j.pdf"}).status_code == 400)
    saved = http.get(f"{BASE}/api/history").json()["entries"]
    check("history saved", {"ask", "compare", "evaluate"} <= {e["kind"] for e in saved[:3]})
    check("stored PDF", http.get(f"{BASE}/api/documents/{added[0]}/file").content.startswith(b"%PDF"))
    for entry in saved[:3]:
        http.delete(f"{BASE}/api/history/{entry['id']}")
    check("missing document is 404", http.delete(f"{BASE}/api/documents/nope").status_code == 404)
    chart = http.post(f"{BASE}/api/visual", json={"doc_ids": added, "options": {"llm": "none"}}).json()
    check("visual guide", len(chart["documents"]) == 2 and chart["documents"][0]["flow"])
    check("page image", http.get(f"{BASE}/api/documents/{added[0]}/pages/1").content.startswith(b"\x89PNG"))
    check("api root", http.get(BASE).json()["name"] == "ScholarRAG API")
finally:
    for doc_id in added:
        http.delete(f"{BASE}/api/documents/{doc_id}")
