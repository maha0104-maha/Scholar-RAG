/* A small Markdown renderer that builds React elements, so model and PDF text is never injected as HTML. */
function inline(text, onCite) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`|[[【]\d+(?:\s*,\s*\d+)*[\]】])/g);
  return parts.map((part, i) => {
    if (/^\*\*.+\*\*$/.test(part)) return <b key={i}>{part.slice(2, -2)}</b>;
    if (/^`.+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    if (/^[[【]\d+(?:\s*,\s*\d+)*[\]】]$/.test(part)) {
      return part.slice(1, -1).split(",").map((n) => (
        <button type="button" className="cite" key={`${i}-${n}`} onClick={() => onCite?.(Number(n))}>{n.trim()}</button>
      ));
    }
    return part.replace(/<br\s*\/?>/g, " ");
  });
}

const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export default function Markdown({ text, onCite }) {
  const lines = text.split("\n");
  const out = [];
  let list = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.type;
    out.push(<Tag key={out.length}>{list.items.map((t, i) => <li key={i}>{inline(t, onCite)}</li>)}</Tag>);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if (line.trim().startsWith("|") && /^\s*\|?[\s:|-]*-[\s:|-]*$/.test(lines[i + 1] || "")) {
      flush();
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].trim().startsWith("|"); i++) rows.push(cells(lines[i]));
      i--;
      out.push(
        <div className="scroll" key={out.length}><table>
          <thead><tr>{head.map((c, k) => <th key={k}>{inline(c, onCite)}</th>)}</tr></thead>
          <tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c, onCite)}</td>)}</tr>)}</tbody>
        </table></div>
      );
    } else if ((m = /^#{1,4}\s+(.*)/.exec(line))) {
      flush();
      out.push(<h3 key={out.length}>{inline(m[1], onCite)}</h3>);
    } else if ((m = /^\s*(?:[-*•]|(\d+)\.)\s+(.*)/.exec(line))) {
      const type = m[1] ? "ol" : "ul";
      if (list?.type !== type) { flush(); list = { type, items: [] }; }
      list.items.push(m[2]);
    } else if (line.trim()) {
      flush();
      out.push(<p key={out.length}>{inline(line, onCite)}</p>);
    }
  }
  flush();
  return <div className="md">{out}</div>;
}
