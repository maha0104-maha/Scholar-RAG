import { useEffect, useState } from "react";
import { api, post, store, stream } from "./api.js";
import Sidebar from "./components/Sidebar.jsx";
import AskView from "./components/AskView.jsx";
import CompareView from "./components/CompareView.jsx";
import EvaluateView, { parseItems } from "./components/EvaluateView.jsx";
import ProcessDrawer from "./components/ProcessDrawer.jsx";
import Settings from "./components/Settings.jsx";
import HistoryView from "./components/HistoryView.jsx";
import { BenchView, ChunksView } from "./components/OtherViews.jsx";
import VisualView from "./components/VisualView.jsx";

const DEFAULTS = { llm: "auto", model: "", embedder: "auto", reranker: "auto", rerank: false, ocr: "auto", ocr_lang: "eng", top_k: 8, budget: 3200, chunk_size: 320, overlap: 48 };
const TABS = [["ask", "Ask"], ["compare", "Compare"], ["evaluate", "Evaluate"], ["visual", "Visual guide"], ["chunks", "Chunks"], ["history", "History"], ["bench", "Benchmarks"]];
let nextId = 0;
const run = (label, trace, kind) => ({ id: ++nextId, label, trace, kind });
const newChatId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const restore = (entry) => ({ ...entry.result, id: ++nextId });
const runLabel = (entry) => (entry.kind === "ask" ? `Ask · ${entry.title.slice(0, 50)}` : entry.kind === "compare" ? `Compare · ${entry.title.slice(0, 40)}` : "Evaluate");
const runKind = (entry) => (entry.kind === "evaluate" ? "evaluate" : "query");

export default function App() {
  const [tab, setTab] = useState("ask");
  const [docs, setDocs] = useState([]);
  const [selected, setSelected] = useState([]);
  const [keys, setKeys] = useState(() => store.get("keys", {}));
  const [opts, setOpts] = useState(() => ({ ...DEFAULTS, ...store.get("opts", {}) }));
  const [theme, setTheme] = useState(() => store.get("theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [alert, setAlert] = useState(null);
  const [status, setStatus] = useState(null);
  const [runs, setRuns] = useState([]);
  const [runIndex, setRunIndex] = useState(0);
  const [live, setLive] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answers, setAnswers] = useState([]);
  const [compareForm, setCompareForm] = useState({ aspects: "", focus: "" });
  const [compareResult, setCompareResult] = useState(null);
  const [visual, setVisual] = useState(null);
  const [evalText, setEvalText] = useState(() => store.get("eval", ""));
  const [evalResult, setEvalResult] = useState(null);
  const [chatId, setChatId] = useState(newChatId);

  const error = (text) => setAlert(text ? { text, kind: "" } : null);
  const info = (text) => setAlert(text ? { text, kind: "info" } : null);
  const addRun = (label, trace, kind) => { setRuns((old) => [run(label, trace, kind), ...old].slice(0, 30)); setRunIndex(0); };

  const refresh = async () => {
    const list = (await api(keys, "/api/documents")).documents;
    setDocs(list);
    setSelected((old) => old.filter((id) => list.some((d) => d.id === id)));
    return list;
  };

  useEffect(() => { document.documentElement.dataset.theme = theme; store.set("theme", theme); }, [theme]);
  useEffect(() => { store.set("eval", evalText); }, [evalText]);
  useEffect(() => { api(keys, "/api/status").then(setStatus).catch((e) => error(e.message)); }, [keys]);
  useEffect(() => {
    (async () => {
      try {
        const s = await api(keys, "/api/status");
        setCompareForm((f) => ({ ...f, aspects: s.default_aspects.join("\n") }));
        const list = await refresh();
        // Bring back what was saved: the last chat, comparison, evaluation and pipeline runs.
        const { entries } = await api(keys, "/api/history");
        const asks = entries.filter((x) => x.kind === "ask");
        if (asks.length) {
          setChatId(asks[0].chat_id);
          setAnswers(asks.filter((x) => x.chat_id === asks[0].chat_id).reverse().map(restore));
        }
        const lastCompare = entries.find((x) => x.kind === "compare");
        if (lastCompare) setCompareResult(restore(lastCompare));
        const lastEval = entries.find((x) => x.kind === "evaluate");
        if (lastEval) setEvalResult(restore(lastEval));
        setRuns([
          ...entries.slice(0, 20).map((x) => run(runLabel(x), x.result.trace, runKind(x))),
          ...[...list].reverse().filter((d) => d.ingest?.trace).map((d) => run(`Ingest · ${d.name}`, d.ingest.trace, "ingest")),
        ]);
      } catch (e) { error(e.message); }
    })();
    const block = (e) => e.preventDefault();
    const escape = (e) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    document.addEventListener("keydown", escape);
    return () => { window.removeEventListener("dragover", block); window.removeEventListener("drop", block); document.removeEventListener("keydown", escape); };
  }, []);

  const added = (doc) => {
    addRun(`Ingest · ${doc.name}`, doc.ingest.trace, "ingest");
    setSelected((old) => [...new Set([...old, doc.id])]);
  };

  const uploadFiles = async (files) => {
    const errors = [], warnings = [];
    for (const [i, file] of files.entries()) {
      info(`Processing ${file.name} (${i + 1}/${files.length})… scanned pages take longer.`);
      try {
        const q = new URLSearchParams(Object.fromEntries(["chunk_size", "overlap", "embedder", "ocr", "ocr_lang"].map((k) => [k, opts[k]])));
        const doc = await api(keys, `/api/upload?${q}`, { method: "POST", headers: { "x-filename": encodeURIComponent(file.name), "content-type": "application/pdf" }, body: file });
        added(doc);
        warnings.push(...doc.ingest.trace.warnings);
        await refresh();
      } catch (e) { errors.push(`${file.name}: ${e.message}`); }
    }
    errors.length ? error(errors.join(" | ")) : info(warnings[0]);
  };

  const fetchArxiv = async (id) => {
    info("Downloading from arXiv…");
    try {
      const doc = await post(keys, "/api/arxiv", { id, options: opts });
      added(doc);
      await refresh();
      info(doc.ingest.trace.warnings[0]);
      return true;
    } catch (e) { error(e.message); return false; }
  };

  const remove = async (id) => {
    if (!confirm("Delete this document from the library?")) return;
    try { await api(keys, `/api/documents/${id}`, { method: "DELETE" }); await refresh(); } catch (e) { error(e.message); }
  };

  const pipeline = async (path, body, label, kind) => {
    if (busy) return null;
    setBusy(true);
    error("");
    setLive([]);
    try {
      const result = await stream(keys, path, body, (stage) =>
        setLive((old) => (old.some((s) => s.key === stage.key) ? old.map((s) => (s.key === stage.key ? stage : s)) : [...old, stage])));
      addRun(label, result.trace, kind);
      return { ...result, id: ++nextId };
    } catch (e) {
      error(e.message);
      return null;
    } finally {
      setBusy(false);
      setLive(null);
    }
  };

  const ask = async (question) => {
    const history = answers.slice(-4).map((a) => ({ question: a.standalone || a.question, answer: a.answer.slice(0, 600) }));
    const result = await pipeline("/api/ask", { question, doc_ids: selected, options: opts, history, chat_id: chatId }, `Ask · ${question.slice(0, 50)}`, "query");
    if (result) setAnswers((old) => [...old, result]);
    return Boolean(result);
  };

  const compare = async () => {
    if (selected.length < 2 || selected.length > 6) return error("Tick between 2 and 6 documents in the left panel.");
    const result = await pipeline("/api/compare", { doc_ids: selected, aspects: compareForm.aspects.split("\n"), question: compareForm.focus, options: opts },
      `Compare · ${selected.length} PDFs`, "query");
    if (result) setCompareResult(result);
  };

  const evaluate = async () => {
    const result = await pipeline("/api/evaluate", { items: parseItems(evalText), doc_ids: selected, options: opts }, "Evaluate", "evaluate");
    if (result) setEvalResult(result);
  };

  const suggest = async () => {
    error("");
    try { return await post(keys, "/api/suggest", { doc_ids: selected, options: opts }); } catch (e) { error(e.message); return null; }
  };

  const showProcess = (trace) => {
    const i = runs.findIndex((r) => r.trace === trace);
    if (i < 0) addRun("Saved run", trace, "query");
    else setRunIndex(i);
    setDrawer(true);
  };

  const openEntry = (entry, entries) => {
    if (entry.kind === "ask") {
      setChatId(entry.chat_id);
      setAnswers(entries.filter((x) => x.kind === "ask" && x.chat_id === entry.chat_id).reverse().map(restore));
    } else if (entry.kind === "compare") setCompareResult(restore(entry));
    else setEvalResult(restore(entry));
    addRun(runLabel(entry), entry.result.trace, runKind(entry));
    setTab(entry.kind);
  };

  const updateOpts = (next) => { setOpts(next); store.set("opts", next); };
  const llm = opts.llm === "auto" ? status?.active_llm : opts.llm;
  const modelLine = status && `Model: ${llm === "none" ? "none (add a free key in Settings)" : llm} · Embeddings: ${opts.embedder === "auto" ? status.active_embedder : opts.embedder} · Index: ${status.vector_index} · LangChain: ${status.langchain ? "on" : "not installed"} · Saved in SQLite · OCR: ${status.ocr_available ? "ready" : "Tesseract not installed"}`;

  return (
    <>
      <header>
        <div className="brand"><span className="logo">S</span><div><b>ScholarRAG</b><small>React + FastAPI</small></div></div>
        <nav>{TABS.map(([id, label]) => <button key={id} data-tab={id} className={tab === id ? "active" : ""} onClick={() => { setTab(id); error(""); }}>{label}</button>)}</nav>
        <div className="actions">
          <button id="processBtn" className="primary" onClick={() => setDrawer(!drawer)}>⚡ RAG process</button>
          <button id="settingsBtn" title="Settings" onClick={() => setSettings(true)}>⚙ <span className="hide-sm">Settings</span></button>
          <button title="Light / dark" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>◐</button>
        </div>
      </header>
      <div className="layout">
        <Sidebar docs={docs} selected={selected} onSelected={setSelected} onFiles={uploadFiles} onArxiv={fetchArxiv} onDelete={remove} modelLine={modelLine} />
        <main>
          {alert && <div className={`alert ${alert.kind}`} role="alert">{alert.text}</div>}
          {tab === "ask" && <AskView answers={answers} busy={busy} onAsk={ask} onNewChat={() => { setAnswers([]); setChatId(newChatId()); }} onProcess={showProcess}
            rerank={opts.rerank} onRerank={(rerank) => updateOpts({ ...opts, rerank })} />}
          {tab === "compare" && <CompareView form={compareForm} onForm={setCompareForm} busy={busy} result={compareResult} onCompare={compare} onProcess={showProcess} />}
          {tab === "evaluate" && <EvaluateView text={evalText} onText={setEvalText} busy={busy} result={evalResult} onRun={evaluate} onSuggest={suggest} />}
          {tab === "visual" && <VisualView docs={docs} selected={selected} keys={keys} opts={opts} result={visual} onResult={setVisual} onError={error} />}
          {tab === "chunks" && <ChunksView docs={docs} keys={keys} onError={error} />}
          {tab === "history" && <HistoryView keys={keys} onError={error} onOpen={openEntry} />}
          {tab === "bench" && <BenchView keys={keys} onError={error} />}
        </main>
      </div>
      {drawer && <ProcessDrawer runs={runs} index={runIndex} live={live} onSelect={setRunIndex} onClose={() => setDrawer(false)} />}
      {settings && <Settings keys={keys} opts={opts} onClose={() => setSettings(false)}
        onSave={(k, o) => { setKeys(k); store.set("keys", k); updateOpts(o); }} />}
    </>
  );
}
