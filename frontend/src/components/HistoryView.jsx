import { useEffect, useState } from "react";
import { api } from "../api.js";

const KIND = { ask: "Question", compare: "Comparison", evaluate: "Evaluation" };

export default function HistoryView({ keys, onError, onOpen }) {
  const [entries, setEntries] = useState(null);
  const load = () => api(keys, "/api/history").then((d) => setEntries(d.entries)).catch((e) => onError(e.message));
  useEffect(() => { load(); }, []);
  const remove = async (path) => {
    try { await api(keys, path, { method: "DELETE" }); await load(); } catch (e) { onError(e.message); }
  };
  return (
    <section>
      <h2>Saved history</h2>
      <p className="muted">Every question, comparison and evaluation is stored on your computer. The latest 100 are shown.</p>
      {entries?.length === 0 && <p className="muted">Nothing saved yet.</p>}
      {entries?.length > 0 && (
        <>
          <p><button onClick={() => confirm("Delete all saved history?") && remove("/api/history")}>Clear history</button></p>
          <div className="scroll"><table className="data" id="historyTable">
            <thead><tr><th>Type</th><th>Title</th><th>Saved</th><th></th></tr></thead>
            <tbody>{entries.map((entry) => (
              <tr key={entry.id}>
                <td>{KIND[entry.kind]}</td><td>{entry.title}</td><td>{new Date(entry.created * 1000).toLocaleString()}</td>
                <td><button onClick={() => onOpen(entry, entries)}>Open</button> <button aria-label={`Delete ${entry.title}`} onClick={() => remove(`/api/history/${entry.id}`)}>✕</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </section>
  );
}
