# Scholar-RAG

A full-stack, multimodal Retrieval-Augmented Generation (RAG) system built for scholarly and technical document analysis. Scholar-RAG combines semantic text chunking, OCR, visual figure parsing, two-stage retrieval with cross-encoder reranking, step-level pipeline observability, and latency ablation benchmarking.

---

## Table of Contents

1. [System Workflow](#system-workflow)
2. [Core Features](#core-features)
3. [Latency & Retrieval Benchmarking](#latency--retrieval-benchmarking)
4. [Evaluation Framework](#evaluation-framework)
5. [Frontend Views](#frontend-views)
6. [Repository Structure](#repository-structure)
7. [Quickstart & Configuration](#quickstart--configuration)
8. [Testing & Profiling](#testing--profiling)

---

## System Workflow

1. **Ingestion & Parsing**: Documents are routed through three extraction tracks—semantic text splitting (`text.py`), OCR for scanned pages (`ocr.py`), and visual element extraction for charts, tables, and diagrams (`visual.py`).
2. **Embedding & Vector Indexing**: Extracted segments are embedded via pluggable model providers (`providers.py`) and persisted into the vector index (`vectors.py`) alongside metadata in SQLite/database storage (`db.py`).
3. **Two-Stage Retrieval**: Incoming queries retrieve an initial candidate pool via dense vector similarity search, followed by a second-stage reranker (`rerank.py`) that re-scores passages for precision.
4. **Grounded Synthesis & Inspection**: The core engine (`engine.py`, `lc.py`) generates citation-backed Markdown responses while logging step-by-step execution traces and latency metrics for the frontend inspector.

---

## Core Features

### Multimodal Document Ingestion
* **Semantic Text Chunking (`backend/app/text.py`)**: Cleans and partitions academic papers and structured documents into context-preserving chunks with overlap management.
* **Optical Character Recognition (`backend/app/ocr.py`)**: Extracts machine-readable text from scanned PDFs and image-based pages so non-selectable text remains searchable.
* **Visual & Figure Parsing (`backend/app/visual.py`, `frontend/src/components/VisualView.jsx`)**: Isolates figures, charts, and visual layouts so users can query visual evidence alongside body text.

### Retrieval & Generation Engine
* **Dense Vector Search (`backend/app/vectors.py`)**: Executes fast semantic similarity lookups across indexed document embeddings.
* **Second-Stage Candidate Reranking (`backend/app/rerank.py`)**: Re-scores initial top-k hits to eliminate irrelevant context before LLM generation, improving answer faithfulness.
* **Provider-Agnostic Model Layer (`backend/app/providers.py`, `backend/app/lc.py`)**: Abstracts LLM and embedding providers away from core orchestration (`backend/app/engine.py`), allowing seamless switching between models and LangChain components.

### Observability & Experimentation
* **Execution Trace & Pipeline Flowchart (`ProcessDrawer.jsx`, `flowchart.js`)**: Exposes intermediate retrieval candidates, reranking scores, and execution flow directly in the UI.
* **Side-by-Side A/B Comparison (`CompareView.jsx`)**: Runs parallel queries across two different pipeline configurations (e.g., dense-only vs. reranked, or different LLMs) to compare output quality and speed.
* **Persistent Query History (`HistoryView.jsx`, `backend/app/db.py`)**: Saves past queries, retrieved sources, and generated answers for auditing and replay.
* **Runtime Parameter Tuning (`Settings.jsx`)**: Allows live adjustment of retrieval depth (`top_k`), reranking toggles, and active model providers.

---

## Latency & Retrieval Benchmarking

Scholar-RAG treats latency as a first-class metric alongside retrieval accuracy, enabling systematic optimization of the speed-vs-quality trade-off:

### Stage-by-Stage Latency Breakdown (`backend/scripts/benchmark_latency.py`)
The latency profiler instruments and records wall-clock execution times across every phase of a request:
* **Ingestion & Parsing Latency**: Time spent in text chunking, OCR processing, and visual extraction.
* **Query Embedding Latency**: Time to encode incoming user prompts into dense vectors.
* **Vector Retrieval Latency**: Time to query the vector index and fetch top-k candidates.
* **Reranking Overhead**: Additional latency introduced by second-stage cross-encoder scoring.
* **LLM Generation Latency**: Time-to-first-token (TTFT) and total completion time for grounded synthesis.

### Retrieval Ablation Matrix (`backend/benchmarks/retrieval_ablation_results.json`)
Ablation experiments evaluate how adding or removing components shifts retrieval precision and end-to-end latency:

| Pipeline Mode | Retrieval Precision | Rerank Overhead | End-to-End Latency (p50) | End-to-End Latency (p95) | Trade-Off Summary |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Dense Retrieval Only** | *See JSON* | `0 ms` | *Run benchmark* | *Run benchmark* | Lowest latency; susceptible to semantic drift on complex queries |
| **Dense + Reranker** | *See JSON* | *Run benchmark* | *Run benchmark* | *Run benchmark* | Strong precision gains with moderate cross-encoder overhead |
| **Multimodal (Text + OCR + Visual)** | *See JSON* | *Run benchmark* | *Run benchmark* | *Run benchmark* | Highest recall on figure-heavy papers; higher ingestion and query cost |

---

## Evaluation Framework

* **Automated Scoring (`backend/app/evaluate.py`)**: Computes retrieval and generation quality metrics across benchmark query sets.
* **Interactive Evaluation UI (`frontend/src/components/EvaluateView.jsx`)**: Visualizes ablation results, precision/recall trade-offs, and latency distributions directly in the browser.

---

## Frontend Views

* **Ask (`AskView.jsx`, `AnswerCard.jsx`, `Markdown.jsx`)**: Primary Q&A interface with formatted Markdown output and inline citations.
* **Compare (`CompareView.jsx`)**: Split-screen view for comparing two RAG configurations side by side.
* **Visual (`VisualView.jsx`)**: Dedicated view for inspecting extracted figures, tables, and OCR outputs.
* **Evaluate (`EvaluateView.jsx`)**: Dashboard for reviewing ablation runs and retrieval evaluation metrics.
* **History (`HistoryView.jsx`)**: Searchable log of previous sessions and stored answers.
* **Settings (`Settings.jsx`)**: Configuration panel for models, retrieval parameters, and pipeline toggles.
* **Process Drawer (`ProcessDrawer.jsx`)**: Slide-out inspector detailing retrieved chunks, relevance scores, and pipeline execution steps.

---

## Repository Structure

* `backend/app/main.py` — FastAPI application, middleware, and REST API endpoints
* `backend/app/engine.py` — Core RAG orchestration and pipeline execution logic
* `backend/app/providers.py` — LLM and embedding provider integrations
* `backend/app/vectors.py` — Vector store indexing and similarity search
* `backend/app/rerank.py` — Second-stage candidate reranking logic
* `backend/app/text.py` — Text preprocessing and semantic chunking
* `backend/app/ocr.py` — OCR extraction pipeline for scanned documents
* `backend/app/visual.py` — Visual document parsing and figure analysis
* `backend/app/lc.py` — LangChain wrappers and chain utilities
* `backend/app/evaluate.py` — Evaluation metrics and ablation scoring
* `backend/app/db.py` — Database persistence for documents and query history
* `backend/app/env.py` — Environment variable loading and validation
* `backend/benchmarks/retrieval_ablation_results.json` — Recorded ablation and latency benchmark data
* `backend/scripts/benchmark_latency.py` — CLI script for profiling per-stage pipeline latency
* `backend/tests/test_app.py` — Unit and integration test suite
* `backend/tests/smoke_api.py` — End-to-end API smoke tests
* `frontend/src/App.jsx` — Root React application and navigation state
* `frontend/src/api.js` — Typed API client communicating with the FastAPI backend
* `frontend/src/flowchart.js` — Pipeline execution flow state and rendering helpers
* `frontend/src/styles.css` — Global styling and layout rules
* `frontend/dev.mjs` — Frontend development server runner

---

## Quickstart & Configuration

### Prerequisites
* Python 3.10+
* Node.js 18+

### 1. Backend Setup
```bash
cd Scholar-RAG/backend
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
```

Configure your API keys, model names, and storage paths inside `backend/.env`, then start the API server:

```bash
uvicorn app.main:app --reload
```

### 2. Frontend Setup
```bash
cd Scholar-RAG/frontend
npm install
npm run dev
```

---

## Testing & Profiling

Execute all tests and benchmark scripts from `Scholar-RAG/backend`:

```bash
# Run unit and integration tests
pytest tests/test_app.py

# Run live API smoke tests
python tests/smoke_api.py

# Profile stage-by-stage and end-to-end pipeline latency
python scripts/benchmark_latency.py
```

