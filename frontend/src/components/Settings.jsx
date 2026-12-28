import { useEffect, useRef, useState } from "react";

const KEYS = [["groq", "Groq", "https://console.groq.com/keys"], ["jina", "Jina", "https://jina.ai/api-key/"], ["gemini", "Gemini", "https://aistudio.google.com/apikey"], ["openrouter", "OpenRouter", "https://openrouter.ai/keys"]];
const SELECTS = [
  ["llm", "Answer model", [["auto", "Auto"], ["groq", "Groq"], ["gemini", "Gemini"], ["openrouter", "OpenRouter"], ["ollama", "Ollama (local)"], ["none", "No AI (extract sentences)"]]],
  ["embedder", "Embeddings", [["auto", "Auto"], ["jina", "Jina"], ["gemini", "Gemini (free)"], ["cloudflare", "Cloudflare (free)"], ["local", "Local BGE"], ["offline", "Offline TF-IDF"]]],
  ["reranker", "Reranker", [["auto", "Auto"], ["jina", "Jina"], ["cross_encoder", "Cross-encoder (local)"], ["llm", "LLM (your free API)"], ["basic", "Basic heuristic"]]],
  ["ocr", "OCR for scanned pages", [["auto", "Auto"], ["off", "Off"]]],
];
const NUMBERS = [["top_k", "Chunks per question (top-k)", 2, 30], ["budget", "Context budget (tokens)", 800, 12000],
  ["chunk_size", "Chunk size (words)", 80, 1000], ["overlap", "Chunk overlap (words)", 0, 300]];

export default function Settings({ keys, opts, onSave, onClose }) {
  const dialog = useRef(null);
  const [k, setK] = useState(keys);
  const [o, setO] = useState(opts);
  useEffect(() => { dialog.current.showModal(); }, []);
  return (
    <dialog ref={dialog} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(k, o); onClose(); }}>
        <h2>Settings</h2>
        <p className="muted">Keys stay in this browser and are sent to your local server, which passes them to the provider.</p>
        {KEYS.map(([name, label, url]) => (
          <label key={name}>{label} API key <a href={url} target="_blank" rel="noopener noreferrer">get free key</a>
            <input type="password" autoComplete="off" value={k[name] || ""} onChange={(e) => setK({ ...k, [name]: e.target.value })} /></label>
        ))}
        <div className="grid2">
          {SELECTS.map(([name, label, choices]) => (
            <label key={name}>{label}<select value={o[name]} onChange={(e) => setO({ ...o, [name]: e.target.value })}>
              {choices.map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select></label>
          ))}
          <label>Model name <small>(blank = default)</small><input value={o.model} onChange={(e) => setO({ ...o, model: e.target.value })} /></label>
          <label>OCR language <small>(e.g. eng, hin)</small><input value={o.ocr_lang} onChange={(e) => setO({ ...o, ocr_lang: e.target.value })} /></label>
          {NUMBERS.map(([name, label, min, max]) => (
            <label key={name}>{label}<input type="number" min={min} max={max} value={o[name]} onChange={(e) => setO({ ...o, [name]: Number(e.target.value) })} /></label>
          ))}
        </div>
        <p className="muted">Chunk and OCR settings apply to PDFs you add from now on.</p>
        <button className="primary" id="saveSettings">Save</button> <button type="button" onClick={() => dialog.current.close()}>Cancel</button>
      </form>
    </dialog>
  );
}
