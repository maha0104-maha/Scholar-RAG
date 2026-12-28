import { fmtMs } from "../api.js";

function metricsFor(run) {
  const find = (key) => run.trace.stages.find((s) => s.key === key)?.stats || {};
  const total = ["Total latency", fmtMs(run.trace.total_ms)];
  if (run.kind === "ingest") {
    const pages = find("extract").pages;
    return [total, ["Pages", pages], ["Chunks", find("chunk").chunks], ["Tokens (approx.)", find("chunk").total_tokens],
      ["Avg tokens / chunk", find("chunk").avg_tokens], ["Pages / second", pages && (pages / (run.trace.total_ms / 1000)).toFixed(1)]];
  }
  if (run.kind === "evaluate") {
    return [total, ["Questions", find("prepare").usable], ["Chunks", find("prepare").chunks], ["Searches run", find("score").searches]];
  }
  const gen = find("generate");
  return [total, ["Chunks searched", find("dense").chunks_searched], ["Chunks used", find("context").chunks_included],
    ["Context tokens", find("context").context_tokens_approx], ["Output tokens", gen.completion_tokens], ["Tokens / second", gen.tokens_per_second]];
}

function Candidate({ item }) {
  const moved = item.before != null;
  return (
    <div className="cand">
      {moved && <span className={`move ${item.before > item.after ? "up" : item.before < item.after ? "down" : ""}`}>#{item.before} → #{item.after}</span>}
      <b>{moved ? item.title.replace(/^#\d+ → #\d+\s+/, "") : item.title}</b>
      {item.score != null && ` · score ${item.score}`}{item.note && ` · ${item.note}`}
      <br /><span className="muted">{item.text}</span>
    </div>
  );
}

export default function ProcessDrawer({ runs, index, live, onSelect, onClose }) {
  const run = runs[index];
  const slowest = run ? Math.max(...run.trace.stages.map((s) => s.ms), 1) : 1;
  return (
    <div className="drawer">
      <div className="drawer-head">
        <h2>RAG process</h2>
        <select aria-label="Run" value={index} onChange={(e) => onSelect(Number(e.target.value))}>
          {runs.map((r, i) => <option value={i} key={r.id}>{r.label}</option>)}
        </select>
        <button aria-label="Close" onClick={onClose}>✕</button>
      </div>
      <div id="flow">
        {live ? live.map((s, i) => (
          <div key={s.key}>
            {i > 0 && <div className="arrow">↓</div>}
            <div className={`node ${s.status === "running" ? "running" : ""}`}>
              <div style={{ display: "flex", gap: 10 }}><span className="num">{i + 1}</span><b>{s.label}</b><span className="ms">{s.status === "done" ? fmtMs(s.ms) : "…"}</span></div>
            </div>
          </div>
        )) : !run ? (
          <p className="muted">Add a PDF or ask a question, then every stage shows up here with its latency and numbers.</p>
        ) : (
          <>
            <div className="metrics">
              {metricsFor(run).map(([k, v]) => <div className="metric" key={k}><b>{v ?? "–"}</b><span>{k}</span></div>)}
            </div>
            {run.trace.warnings.map((w) => <div className="note" key={w}>{w}</div>)}
            {run.trace.stages.map((s, i) => (
              <div key={`${run.id}-${s.key}`}>
                {i > 0 && <div className="arrow">↓</div>}
                <details className="node">
                  <summary><span className="num">{i + 1}</span><b>{s.label}</b><span className="ms">{fmtMs(s.ms)}</span></summary>
                  <div className="bar"><i style={{ width: `${Math.max(2, (s.ms / slowest) * 100)}%` }} /></div>
                  <p className="muted">{s.about}</p>
                  <dl>{Object.entries(s.stats).map(([k, v]) => [<dt key={k}>{k.replaceAll("_", " ")}</dt>, <dd key={k + "v"}>{String(v ?? "–")}</dd>])}</dl>
                  {s.items.map((item, k) => <Candidate item={item} key={k} />)}
                </details>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
