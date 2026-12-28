import { useState } from "react";
import AnswerCard from "./AnswerCard.jsx";

const letter = (i) => String.fromCharCode(65 + i);
const Tags = ({ list }) => (list.length ? list.map((t) => <span className="tag" key={t}>{t}</span>) : <span className="muted">None</span>);

export default function CompareView({ form, onForm, busy, result, onCompare, onProcess }) {
  return (
    <section>
      <h2>Cross-compare PDFs</h2>
      <p className="muted">Tick 2 to 6 documents on the left. Each one gets its own search, so a long paper can't crowd out a short one.</p>
      <form className="card" onSubmit={(e) => { e.preventDefault(); onCompare(); }}>
        <label>Aspects to compare <small>(one per line)</small>
          <textarea id="aspects" rows={5} value={form.aspects} onChange={(e) => onForm({ ...form, aspects: e.target.value })} /></label>
        <label>Focus question <small>(optional)</small>
          <input value={form.focus} onChange={(e) => onForm({ ...form, focus: e.target.value })} placeholder="e.g. Which approach needs less memory?" /></label>
        <button className="primary" disabled={busy}>{busy ? "Working…" : "Compare selected"}</button>
      </form>
      {result && (
        <div id="comparison">
          <AnswerCard key={result.id} result={result} onProcess={onProcess} />
          <div className="card">
            <h2>At a glance</h2>
            <div className="scroll"><table className="data"><tbody>
              <tr><th></th><th>Document</th><th>Pages</th><th>Chunks</th><th>Tokens</th></tr>
              {result.documents.map((d, i) => <tr key={d.id}><th>{letter(i)}</th><td>{d.name}</td><td>{d.pages}</td><td>{d.chunks}</td><td>{d.tokens}</td></tr>)}
            </tbody></table></div>
            <h3>Content similarity</h3>
            <p className="muted">Average best-match similarity between chunks. Compare the values with each other; the scale depends on the embedding model.</p>
            <div className="scroll"><table className="data"><tbody>
              <tr><th></th>{result.documents.map((d, i) => <th className="heat" key={d.id}>{letter(i)}</th>)}</tr>
              {result.similarity.map((row, i) => (
                <tr key={i}><th>{letter(i)}</th>{row.map((v, j) => (
                  <td className="heat" key={j} style={{ background: `rgba(91,75,219,${i === j ? 0.08 : (v * 0.6).toFixed(2)})` }}>{i === j ? "—" : `${(v * 100).toFixed(1)}%`}</td>
                ))}</tr>
              ))}
            </tbody></table></div>
            <h3>Shared terms</h3><Tags list={result.shared_terms} />
            {result.unique_terms.map((list, i) => <div key={i}><h3>Only in {letter(i)} · {result.documents[i].name}</h3><Tags list={list} /></div>)}
          </div>
          <div className="card">
            <h2>Closest matching passages</h2>
            {result.pairs.map((p, i) => (
              <div className="pair" key={i}>
                <div><b>{letter(p.a)} · page {p.page_a}</b><br />{p.text_a}…</div>
                <div><b>{letter(p.b)} · page {p.page_b}</b> <span className="badge">{(p.score * 100).toFixed(1)}% match</span><br />{p.text_b}…</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
