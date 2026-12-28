/* Draws the content of PDFs as self-contained SVG flowcharts, which can also be saved as PNG. */
const COLORS = { problem: "#d6486a", flow: "#5b4bdb", results: "#0f9f8f", limitations: "#e08a1e" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function wrap(text, max) {
  const words = String(text).split(/\s+/).flatMap((w) => w.match(new RegExp(`.{1,${max}}`, "g")) || []);
  const lines = [""];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last && last.length + word.length + 1 > max) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}

const lines = (x, y, list, size, opts = "") => list.map((l, i) => `<text x="${x}" y="${y + i * size * 1.35}" font-size="${size}" ${opts}>${esc(l)}</text>`).join("");

/** A rounded box with a coloured label and wrapped text. Returns its markup and height. */
function box(x, y, w, color, label, text, page, size = 19) {
  const body = wrap(text, Math.floor((w - 36) / (size * 0.53)));
  const height = 52 + body.length * size * 1.35;
  return {
    height,
    svg: `<rect x="${x}" y="${y}" width="${w}" height="${height}" rx="14" fill="#fff" stroke="${color}" stroke-width="2.5"/>` +
      lines(x + 18, y + 27, [label], 14, `fill="${color}" font-weight="700"`) +
      (page ? `<text x="${x + w - 18}" y="${y + 27}" font-size="13" text-anchor="end" fill="#646b85">page ${page}</text>` : "") +
      lines(x + 18, y + 55, body, size, 'fill="#161a2b"'),
  };
}

const arrow = (x, y1, y2) => `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2 - 4}" stroke="#646b85" stroke-width="3" marker-end="url(#tip)"/>`;

function frame(width, height, body) {
  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Arial, sans-serif">` +
      `<defs><marker id="tip" markerWidth="5" markerHeight="5" refX="3" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5z" fill="#646b85"/></marker></defs>` +
      `<rect width="${width}" height="${height}" fill="#f8f9fd"/>${body}</svg>`,
  };
}

/** One PDF: title → problem → steps → results → limitations. */
export function documentChart(doc) {
  const title = wrap(doc.name, 68);
  let y = 40 + title.length * 40;
  let body = lines(600, 52, title, 30, 'text-anchor="middle" font-weight="700" fill="#161a2b"');
  body += `<text x="600" y="${y}" font-size="16" text-anchor="middle" fill="#646b85">${esc(`${doc.pages} pages · ${doc.terms.join(" · ")}`.slice(0, 120))}</text>`;
  y += 18;

  const add = (label, color, item, width = 760) => {
    body += arrow(600, y, y + 34);
    y += 34;
    const b = box(600 - width / 2, y, width, color, label, item.text, item.page);
    body += b.svg;
    y += b.height;
  };
  doc.problem.forEach((item) => add("PROBLEM", COLORS.problem, item));
  doc.flow.forEach((item, i) => add(`${doc.flow_label.toUpperCase()} · STEP ${i + 1}`, COLORS.flow, item));

  const ends = [["RESULT", COLORS.results, doc.results], ["LIMITATION", COLORS.limitations, doc.limitations]].filter((e) => e[2].length);
  if (ends.length) {
    body += arrow(600, y, y + 34);
    y += 34;
    const width = ends.length === 2 ? 540 : 760;
    const heights = ends.map(([label, color, items], column) => {
      const x = ends.length === 2 ? 45 + column * 570 : 220;
      let top = y;
      for (const item of items) {
        const b = box(x, top, width, color, label, item.text, item.page, 17);
        body += b.svg;
        top += b.height + 12;
      }
      return top - y;
    });
    y += Math.max(...heights);
  }
  return frame(1200, y + 30, body);
}

/** All PDFs next to each other, up to three per row. */
export function overviewChart(docs) {
  const columns = Math.min(3, docs.length);
  const width = (1200 - 30) / columns - 18;
  let y = 80;
  let body = lines(600, 48, ["All your PDFs at a glance"], 30, 'text-anchor="middle" font-weight="700" fill="#161a2b"');
  for (let start = 0; start < docs.length; start += columns) {
    const heights = docs.slice(start, start + columns).map((doc, column) => {
      const x = 24 + column * (width + 18);
      const name = wrap(doc.name, Math.floor(width / 11)).slice(0, 2);
      body += lines(x + width / 2, y + 22, name, 19, 'text-anchor="middle" font-weight="700" fill="#161a2b"');
      let top = y + 58;
      for (const [label, color, item] of [["PROBLEM", COLORS.problem, doc.problem[0]], ["FIRST STEP", COLORS.flow, doc.flow[0]],
        ["RESULT", COLORS.results, doc.results[0]], ["LIMITATION", COLORS.limitations, doc.limitations[0]]]) {
        const b = box(x, top, width, color, label, item?.text || "Not found", item?.page, 15);
        body += b.svg;
        top += b.height + 22;
        if (label !== "LIMITATION") body += arrow(x + width / 2, top - 22, top);
      }
      return top - y;
    });
    y += Math.max(...heights) + 24;
  }
  return frame(1200, y, body);
}

export function toPng(chart) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(2, 8000 / chart.height);
      const canvas = document.createElement("canvas");
      canvas.width = chart.width * scale;
      canvas.height = chart.height * scale;
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Image export failed."))), "image/png");
    };
    image.onerror = () => reject(new Error("Could not render the picture."));
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(chart.svg);
  });
}
