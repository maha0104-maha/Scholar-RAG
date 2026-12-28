import { useEffect, useState } from "react";
import { api } from "../api.js";

export function ChunksView({ docs, keys, onError }) {
  const [id, setId] = useState("");
  const [chunks, setChunks] = useState([]);
  const [filter, setFilter] = useState("");
  const current = docs.some((d) => d.id === id) ? id : docs[0]?.id || "";
  useEffect(() => {
    let stale = false;
    setChunks([]);
    if (current) api(keys, `/api/documents/${current}/chunks`).then((d) => !stale && setChunks(d.chunks)).catch((e) => onError(e.message));
    return () => { stale = true; };
  }, [current]);
  const shown = chunks.filter((c) => c.text.toLowerCase().includes(filter.toLowerCase()));
  return (
    <section>
      <h2>How your PDFs were split</h2>
      <div className="row">
        <select aria-label="Document" value={current} onChange={(e) => setId(e.target.value)}>{docs.map((d) => <option value={d.id} key={d.id}>{d.name}</option>)}</select>
        {current && <a href={`/api/documents/${current}/file`} target="_blank" rel="noopener noreferrer">Open the stored PDF</a>}
        <input placeholder="Filter chunk text…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div id="chunkList">
        <p className="muted">{chunks.length ? `${shown.length} of ${chunks.length} chunks` : "Add a PDF to see its chunks."}</p>
        {shown.slice(0, 200).map((c) => (
          <details key={`${current}-${c.index}`}><summary>#{c.index + 1} · {c.section} · page {c.page_start} · {c.words} words · ≈{c.tokens} tokens</summary><p>{c.text}</p></details>
        ))}
        {shown.length > 200 && <p className="muted">Showing the first 200. Filter to find others.</p>}
      </div>
    </section>
  );
}

export function BenchView({ keys, onError }) {
  const [data, setData] = useState(null);
  useEffect(() => { api(keys, "/api/benchmarks").then(setData).catch((e) => onError(e.message)); }, []);
  const pct = (v) => (v == null ? "–" : `${Math.round(v * 100)}%`);
  return (
    <section>
      <h2>Original retrieval benchmark</h2>
      <p className="muted">Saved offline results from the original project (30 arXiv papers, BGE embeddings). These are <b>not</b> measurements of your uploads; use the Evaluate tab for that.</p>
      {data?.configurations && (
        <div className="scroll"><table className="data">
          <thead><tr><th>Configuration</th><th>Recall@k</th><th>MRR</th><th>Complete evidence@k</th></tr></thead>
          <tbody>{Object.values(data.configurations).map((c) => (
            <tr key={c.config_name}><td>{c.config_name}</td><td>{pct(c.answerable_overall[`mean_recall@${c.output_top_k}`])}</td>
              <td>{c.answerable_overall.mean_mrr?.toFixed(3) ?? "–"}</td><td>{pct(c.answerable_overall[`complete_evidence_set@${c.output_top_k}`])}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}
