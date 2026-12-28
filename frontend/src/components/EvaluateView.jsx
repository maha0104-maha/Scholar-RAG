import { useState } from "react";
import { saveFile } from "../api.js";

const METRICS = [["hit1", "Hit@1"], ["hit3", "Hit@3"], ["hit5", "Hit@5"], ["mrr", "MRR"]];
const show = (key, value) => (key === "mrr" ? value.toFixed(3) : `${Math.round(value * 100)}%`);

export function parseItems(text) {
  return text.split("\n").map((line) => {
    const cut = line.lastIndexOf("|");
    return cut < 0 ? null : { question: line.slice(0, cut).trim(), phrase: line.slice(cut + 1).trim() };
  }).filter((x) => x && x.question && x.phrase);
}

function csv(result) {
  const cell = (v) => `"${String(v).replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"`;
  const keys = result.summary.map((m) => m.key);
  return [["question", ...result.summary.map((m) => `rank: ${m.label}`)], ...result.rows.map((r) => [r.question, ...keys.map((k) => r.ranks[k] ?? "miss")])]
    .map((row) => row.map(cell).join(",")).join("\n");
}

export default function EvaluateView({ text, onText, busy, result, onRun, onSuggest }) {
  const [drafting, setDrafting] = useState(false);
  const [note, setNote] = useState("");
  const draft = async () => {
    setDrafting(true);
    const drafts = await onSuggest();
    if (drafts) {
      const lines = drafts.items.map((d) => `${d.question.replaceAll("|", "/")} | ${d.phrase.replaceAll("|", "/")}`);
      onText((text.trim() ? text.trim() + "\n" : "") + lines.join("\n"));
      setNote(drafts.warning);
    }
    setDrafting(false);
  };
  const count = parseItems(text).length;
  return (
    <section>
      <h2>Evaluate retrieval on your PDFs</h2>
      <p className="muted">One test per line: <b>question | phrase copied from the passage that answers it</b>. A result is correct when the retrieved chunk contains that phrase.</p>
      <div className="card">
        <textarea id="evalItems" className="mono" rows={9} style={{ width: "100%" }} value={text} onChange={(e) => onText(e.target.value)}
          placeholder="How much GPU memory is needed? | fits a 65B model on a single 48 GB GPU" />
        {note && <div className="note">{note}</div>}
        <div className="row" style={{ margin: "10px 0 0" }}>
          <button onClick={draft} disabled={drafting || busy}>{drafting ? "Drafting…" : "Draft questions for me"}</button>
          <button className="primary" onClick={onRun} disabled={busy || !count}>{busy ? "Working…" : `Run evaluation (${count})`}</button>
        </div>
      </div>
      {result && (
        <div className="card" id="evalResult">
          <h2>Results</h2>
          <p className="muted">{result.rows.length} questions · embeddings: {result.embedder} · reranker: {result.reranker}</p>
          {result.trace.warnings.map((w) => <div className="note" key={w}>{w}</div>)}
          {result.unmatched.length > 0 && <div className="note">Skipped, phrase not found: {result.unmatched.join("; ")}</div>}
          <div className="scroll"><table className="data">
            <thead><tr><th>Method</th>{METRICS.map(([k, label]) => <th key={k}>{label}</th>)}</tr></thead>
            <tbody>{result.summary.map((m) => (
              <tr key={m.key}><td>{m.label}</td>{METRICS.map(([k]) => (
                <td key={k} className={m[k] === Math.max(...result.summary.map((x) => x[k])) ? "best" : ""}>
                  {show(k, m[k])}<div className="meter"><i style={{ width: `${m[k] * 100}%` }} /></div>
                </td>
              ))}</tr>
            ))}</tbody>
          </table></div>
          <p className="muted">Hit@k: share of questions with a correct chunk in the top k. MRR: higher means the correct chunk ranks nearer the top. A few questions give only a rough picture.</p>
          <h3>Rank of the correct chunk per question</h3>
          <div className="scroll"><table className="data">
            <thead><tr><th>Question</th>{result.summary.map((m) => <th key={m.key}>{m.label}</th>)}</tr></thead>
            <tbody>{result.rows.map((r, i) => <tr key={i}><td>{r.question}</td>{result.summary.map((m) => <td key={m.key}>{r.ranks[m.key] ?? "miss"}</td>)}</tr>)}</tbody>
          </table></div>
          <p><button onClick={() => saveFile(new Blob([csv(result)], { type: "text/csv" }), "evaluation.csv")}>Download CSV</button></p>
        </div>
      )}
    </section>
  );
}
