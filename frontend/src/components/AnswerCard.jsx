import { useRef, useState } from "react";
import { fmtMs, saveFile } from "../api.js";
import Markdown from "./Markdown.jsx";

function report(result) {
  return `# ${result.question || "Comparison report"}\n\n${result.answer}\n\n## Sources\n` +
    result.sources.map((s) => `[${s.n}] ${s.doc_name}, ${s.section}, page ${s.page_start}`).join("\n\n") +
    `\n\n## Pipeline\n` + result.trace.stages.map((s) => `- ${s.label}: ${fmtMs(s.ms)}`).join("\n") +
    `\n- Total: ${fmtMs(result.trace.total_ms)}\n`;
}

export default function AnswerCard({ result, onProcess }) {
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState(null);
  const [copied, setCopied] = useState(false);
  const card = useRef(null);
  const count = (status) => result.citations.filter((c) => c.status === status).length;
  const badges = [
    result.mode === "generated" ? ["AI written", ""] : ["Extracted sentences (no AI)", "warn"],
    result.abstained && ["Not enough evidence", "warn"],
    count("supported") && [`${count("supported")} citations word-matched`, "ok"],
    count("weak") && [`${count("weak")} to double-check`, "warn"],
    count("invalid") && [`${count("invalid")} invalid citations`, "bad"],
    [fmtMs(result.trace.total_ms), ""],
  ].filter(Boolean);

  const cite = (n) => {
    setOpen(true);
    setFlash(n);
    setTimeout(() => card.current?.querySelector(`[data-n="${n}"]`)?.scrollIntoView({ block: "center" }), 0);
    setTimeout(() => setFlash(null), 1600);
  };

  return (
    <article className="card" ref={card}>
      {result.question && <div className="q">{result.question}</div>}
      {result.standalone && result.standalone !== result.question && <div className="muted">Searched as: {result.standalone}</div>}
      <div className="badges">{badges.map(([label, kind]) => <span key={label} className={`badge ${kind}`}>{label}</span>)}</div>
      {result.trace.warnings.map((w) => <div className="note" key={w}>{w}</div>)}
      <Markdown text={result.answer} onCite={cite} />
      <details className="sources" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Sources ({result.sources.length} chunks)</summary>
        {result.sources.map((s) => (
          <div className={`source ${flash === s.n ? "flash" : ""}`} data-n={s.n} key={s.n}>
            <b>[{s.n}] {s.doc_name}</b> · {s.section} · page {s.page_start}{s.page_end > s.page_start ? `–${s.page_end}` : ""}
            <div>{s.text}</div>
          </div>
        ))}
      </details>
      <div className="row" style={{ margin: "12px 0 0" }}>
        <button type="button" onClick={() => onProcess(result.trace)}>⚡ Show RAG process</button>
        <button type="button" onClick={() => navigator.clipboard?.writeText(result.answer).then(() => setCopied(true))}>{copied ? "Copied" : "Copy answer"}</button>
        <button type="button" onClick={() => saveFile(new Blob([report(result)], { type: "text/markdown" }), "scholarrag-report.md")}>Download report</button>
      </div>
    </article>
  );
}
