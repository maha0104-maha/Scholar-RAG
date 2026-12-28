import { useState } from "react";
import { post, saveFile } from "../api.js";
import { documentChart, overviewChart, toPng } from "../flowchart.js";

function Chart({ chart, title, fileName, onError }) {
  const save = async () => {
    try { saveFile(await toPng(chart), fileName); } catch (err) { onError(err.message); }
  };
  return (
    <figure className="card">
      <img alt={title} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(chart.svg)}`} />
      <figcaption><b>{title}</b><button onClick={save}>Download image</button></figcaption>
    </figure>
  );
}

function Pages({ doc }) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(12);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Page images of {doc.name} ({doc.pages})</summary>
      {open && (
        <div className="thumbs">
          {Array.from({ length: Math.min(count, doc.pages) }, (_, i) => (
            <a key={i} href={`/api/documents/${doc.id}/pages/${i + 1}?width=1400`} target="_blank" rel="noopener noreferrer">
              <img loading="lazy" alt={`Page ${i + 1}`} src={`/api/documents/${doc.id}/pages/${i + 1}?width=300`} />
              <span>Page {i + 1}</span>
            </a>
          ))}
        </div>
      )}
      {open && count < doc.pages && <button onClick={() => setCount(count + 12)}>Show more pages</button>}
    </details>
  );
}

export default function VisualView({ docs, selected, keys, opts, result, onResult, onError }) {
  const [busy, setBusy] = useState(false);
  const chosen = selected.length ? selected : docs.map((d) => d.id);
  const create = async (refresh) => {
    setBusy(true);
    onError("");
    try { onResult(await post(keys, "/api/visual", { doc_ids: chosen, options: opts, refresh })); } catch (e) { onError(e.message); }
    setBusy(false);
  };
  // hide anything deleted since the guide was made
  const shown = result?.documents.filter((d) => docs.some((x) => x.id === d.id)) || [];
  return (
    <section className="gallery">
      <h2>Your PDFs as pictures</h2>
      <p className="muted">A flowchart of what each PDF says, with page numbers, and images of its pages. Tick documents on the left to choose them, or leave all unticked.</p>
      <div className="row">
        <button className="primary" disabled={busy || !docs.length} onClick={() => create(false)}>{busy ? "Drawing…" : "Create visual guide"}</button>
        {shown.length > 0 && <button disabled={busy} onClick={() => create(true)}>Redo summaries</button>}
      </div>
      {result?.warnings.map((w) => <div className="note" key={w}>{w}</div>)}
      {shown.length > 1 && <Chart chart={overviewChart(shown)} title="All PDFs side by side" fileName="all-pdfs.png" onError={onError} />}
      {shown.map((doc) => (
        <div key={doc.id}>
          <Chart chart={documentChart(doc)} title={doc.name} fileName={`${doc.name.slice(0, 60)}.png`} onError={onError} />
          <Pages doc={doc} />
          <br />
        </div>
      ))}
    </section>
  );
}
