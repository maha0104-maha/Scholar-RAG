# ScholarRAG

Chat with and compare your PDFs. **Frontend:** React. **Backend:** FastAPI + Uvicorn.

```
backend/    FastAPI app (app/), requirements.txt, .env, tests
frontend/   React app (src/), dev.mjs
```

You need Python 3.9+ and Node.js 18+. Check with `python3 --version` and `node -v`.

## Keys

Copy `backend/.env.example` to `backend/.env` and fill in:

```
GROQ_API_KEY=your_key
JINA_API_KEY=your_key
```

Without keys the app still runs, but answers are sentences copied from your PDFs.

## Terminal 1: backend

Linux / macOS:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --reload-dir app --port 8000
```

Windows:

```bat
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --reload-dir app --port 8000
```

## Terminal 2: frontend

```bash
cd frontend
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. The API docs are at http://127.0.0.1:8000/docs.

## Features

Multiple PDFs and arXiv, OCR for scanned pages (needs Tesseract), hybrid search (FAISS + BM25), Jina embeddings and
reranking, Groq answers with citations, follow-up questions, comparison of 2 to 6 PDFs, evaluation (Hit@k, MRR),
RAG process view, visual guide (a flowchart and page images for each of your PDFs), history saved in SQLite (`backend/data/scholarrag.db`).

## Tests (backend folder, with the virtual environment active)

```bash
pip install pytest && python -m pytest tests     # unit tests
python tests/smoke_api.py                        # while the backend is running
python scripts/benchmark_latency.py              # caching benchmark
```

For one user on one computer: there are no logins, so do not expose it publicly.
