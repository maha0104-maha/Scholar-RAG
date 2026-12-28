import { useRef, useState } from "react";

export default function Sidebar({ docs, selected, onSelected, onFiles, onArxiv, onDelete, modelLine }) {
  const [over, setOver] = useState(false);
  const [arxivId, setArxivId] = useState("");
  const [fetching, setFetching] = useState(false);
  const input = useRef(null);
  const allOn = docs.length > 0 && selected.length === docs.length;
  const toggle = (id) => onSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const getPaper = async (e) => {
    e.preventDefault();
    if (!arxivId.trim()) return;
    setFetching(true);
    if (await onArxiv(arxivId.trim())) setArxivId("");
    setFetching(false);
  };

  return (
    <aside>
      <label id="drop" className={over ? "over" : ""} tabIndex={0}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); onFiles([...e.dataTransfer.files]); }}>
        <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden
          onChange={(e) => { onFiles([...e.target.files]); e.target.value = ""; }} />
        <b>＋ Add PDFs</b><span>Drop two or more here, or click</span>
      </label>
      <form id="arxivForm" onSubmit={getPaper}>
        <input value={arxivId} onChange={(e) => setArxivId(e.target.value)} placeholder="arXiv ID, e.g. 2106.09685" aria-label="arXiv ID" />
        <button disabled={fetching}>Get</button>
      </form>
      <div className="list-head">
        <span>{docs.length} document{docs.length === 1 ? "" : "s"}{selected.length > 0 && ` · ${selected.length} ticked`}</span>
        <button className="link" onClick={() => onSelected(allOn ? [] : docs.map((d) => d.id))}>{allOn ? "Clear" : "Select all"}</button>
      </div>
      <ul id="docs">
        {docs.map((d) => (
          <li key={d.id} className={selected.includes(d.id) ? "on" : ""}>
            <input type="checkbox" id={`d-${d.id}`} checked={selected.includes(d.id)} onChange={() => toggle(d.id)} />
            <label htmlFor={`d-${d.id}`} title={d.name}><b>{d.name}</b><small>{d.pages} pages · {d.chunk_count} chunks</small></label>
            <button className="del" aria-label={`Delete ${d.name}`} onClick={() => onDelete(d.id)}>✕</button>
          </li>
        ))}
      </ul>
      <p className="muted" id="modelLine">{modelLine}</p>
    </aside>
  );
}
