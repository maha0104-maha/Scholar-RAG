import { fmtMs } from "./api.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* Visual guide: the whole pipeline drawn as self-contained SVG pictures that can be saved as PNG. */
const V = { ink: "#161a2b", mute: "#646b85", line: "#d9ddea", a: "#5b4bdb", b: "#0f9f8f", c: "#e08a1e", d: "#d6486a", e: "#2f7fd1", f: "#7a9a2c", soft: "#f1f2fa" };
const HUES = [V.a, V.b, V.c, V.d, V.e, V.f];

const cut = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const tx = (x, y, s, size = 18, o = {}) => `<text x="${x}" y="${y}" font-size="${size}" fill="${o.fill || V.ink}" font-weight="${o.bold ? 700 : 400}" text-anchor="${o.anchor || "middle"}">${esc(s)}</text>`;
const box = (x, y, w, h, fill = "#fff", stroke = V.line, r = 14) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
const arrow = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${V.mute}" stroke-width="3" marker-end="url(#head)"/>`;
const page = (x, y, color) => `<path d="M${x} ${y}h44l18 18v64h-62z" fill="#fff" stroke="${color}" stroke-width="3"/><path d="M${x + 44} ${y}v18h18" fill="none" stroke="${color}" stroke-width="3"/>` +
  [34, 46, 58, 70].map((d) => `<line x1="${x + 11}" y1="${y + d}" x2="${x + 50}" y2="${y + d}" stroke="${color}" stroke-width="3" opacity=".45"/>`).join("");

function picture(title, caption, body, source) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675" width="1200" height="675" font-family="Segoe UI, Arial, sans-serif" role="img" aria-label="${esc(title + ". " + caption)}">
    <defs><marker id="head" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5z" fill="${V.mute}"/></marker></defs>
    <rect width="1200" height="675" fill="#fbfbfe"/>
    ${tx(48, 62, title, 34, { anchor: "start", bold: true })}
    ${tx(48, 96, caption, 19, { anchor: "start", fill: V.mute })}
    ${body}
    ${tx(1152, 652, source, 14, { anchor: "end", fill: V.mute })}</svg>`;
}

function visualData(runs) {
  const stats = (run, key) => run?.trace.stages.find((s) => s.key === key);
  const ingest = runs.find((r) => r.kind === "ingest");
  const query = runs.find((r) => r.kind === "query" && stats(r, "fuse"));
  return { ingest, query, stats };
}

export function buildPictures(runs, compare) {
  const { ingest, query, stats } = visualData(runs);
  const real = (run) => (run ? `Real numbers: ${cut(run.label, 60)}` : "Illustration only: no run yet");
  const out = [];

  /* 1. the whole journey */
  const steps = [["Your PDFs", "you upload"], ["Read", "text from pages"], ["Split", "small chunks"], ["Embed", "chunks → numbers"],
                 ["Question", "you ask"], ["Search", "meaning + keywords"], ["Model", "reads best chunks"], ["Answer", "with citations"]];
  let body = "";
  steps.forEach(([name, note], i) => {
    const row = i < 4 ? 0 : 1, x = 60 + (i % 4) * 290, y = 160 + row * 230, color = HUES[i % 6];
    body += box(x, y, 210, 150, "#fff", color) + `<circle cx="${x + 105}" cy="${y + 46}" r="27" fill="${color}"/>` +
      tx(x + 105, y + 55, i + 1, 25, { fill: "#fff", bold: true }) + tx(x + 105, y + 105, name, 23, { bold: true }) + tx(x + 105, y + 132, note, 16, { fill: V.mute });
    if (i % 4 < 3) body += arrow(x + 218, y + 75, x + 278, y + 75);
  });
  body += `<path d="M1035 318V350H165V378" fill="none" stroke="${V.mute}" stroke-width="3" marker-end="url(#head)"/>`;
  body += tx(600, 590, "Steps 1–4 happen once per PDF. Steps 5–8 happen for every question.", 19, { bold: true });
  out.push(["The whole journey", picture("The whole journey", "RAG = find the right passages first, then let the model answer from them.", body, "Overview")]);

  /* 2. reading and splitting */
  const ex = stats(ingest, "extract")?.stats, ch = stats(ingest, "chunk")?.stats;
  body = [0, 1, 2].map((i) => page(70 + i * 24, 210 + i * 24, V.a)).join("") + tx(150, 390, ex ? `${ex.pages} pages` : "Pages", 28, { bold: true }) + arrow(240, 280, 340, 280);
  [0, 1, 2, 3].forEach((i) => {
    const x = 370 + i * 190, y = 210 + (i % 2) * 90;
    body += box(x, y, 220, 70, V.soft, HUES[i]) + tx(x + 110, y + 43, `Chunk ${i + 1}`, 21, { bold: true });
    if (i < 3) body += `<rect x="${x + 190}" y="${210 + 4}" width="30" height="152" fill="${V.c}" opacity=".22"/>`;
  });
  body += tx(750, 420, "Shaded = overlap: neighbours share words so no sentence is lost at a cut.", 18, { fill: V.mute });
  [[ch?.chunks, "chunks"], [ch?.chunk_size_words, "words per chunk"], [ch?.overlap_words, "words overlap"], [ch?.total_tokens, "tokens (approx.)"]].forEach(([v, label], i) => {
    body += box(80 + i * 270, 470, 230, 110) + tx(195 + i * 270, 525, v ?? "–", 38, { bold: true, fill: HUES[i] }) + tx(195 + i * 270, 558, label, 17, { fill: V.mute });
  });
  out.push(["Splitting into chunks", picture("Splitting the PDF into chunks", "A whole paper is too big to search well, so it is cut into small overlapping pieces.", body, real(ingest))]);

  /* 3. embeddings */
  body = [0, 1, 2].map((i) => box(60, 190 + i * 110, 210, 76, V.soft, HUES[i]) + tx(165, 236 + i * 110, `Chunk ${i + 1}`, 21, { bold: true }) + arrow(278, 228 + i * 110, 350, 228 + i * 110) +
    box(362, 200 + i * 110, 200, 56) + tx(462, 236 + i * 110, ["[0.12, 0.80, …]", "[0.09, 0.77, …]", "[0.91, 0.05, …]"][i], 19)).join("");
  body += box(630, 160, 520, 430) + tx(890, 195, "Map of meaning (simplified)", 17, { fill: V.mute });
  [[760, 300], [800, 340], [735, 355], [785, 270]].forEach(([x, y]) => (body += `<circle cx="${x}" cy="${y}" r="13" fill="${V.a}"/>`));
  [[1020, 480], [1060, 440], [985, 510]].forEach(([x, y]) => (body += `<circle cx="${x}" cy="${y}" r="13" fill="${V.c}"/>`));
  body += `<circle cx="830" cy="295" r="85" fill="none" stroke="${V.d}" stroke-width="2" stroke-dasharray="7 6"/><circle cx="830" cy="295" r="15" fill="${V.d}"/>` +
    tx(922, 262, "your question", 18, { anchor: "start", fill: V.d, bold: true }) + tx(890, 565, "Nearby dots = similar text", 18, { bold: true });
  const emb = stats(query, "embed_query")?.stats;
  out.push(["Embeddings", picture("Turning text into numbers", "Each chunk and your question become lists of numbers that can be compared.", body,
    emb ? `Model used: ${emb.model}` : "Illustration only: no run yet")]);

  /* 4. search and fusion */
  const list = (x, title, items, color) => box(x, 150, 340, 450, "#fff", color) + tx(x + 170, 188, title, 22, { bold: true, fill: color }) +
    (items.length ? items.slice(0, 4).map((it, i) => box(x + 16, 212 + i * 94, 308, 80, V.soft, V.line, 10) +
      tx(x + 30, 240 + i * 94, cut(`#${i + 1}  ${it.title}`, 34), 16, { anchor: "start", bold: true }) +
      tx(x + 30, 264 + i * 94, cut(it.text, 38), 14, { anchor: "start", fill: V.mute }) +
      tx(x + 30, 284 + i * 94, `score ${it.score}`, 13, { anchor: "start", fill: color })).join("")
      : tx(x + 170, 380, "Ask a question to fill this", 17, { fill: V.mute }));
  body = list(30, "Search by meaning", stats(query, "dense")?.items || [], V.a) + list(430, "Search by keyword", stats(query, "bm25")?.items || [], V.b) +
    arrow(778, 375, 818, 375) + list(830, "Combined ranking", stats(query, "fuse")?.items || [], V.c) + tx(400, 384, "+", 40, { bold: true, fill: V.mute });
  out.push(["Search and ranking", picture("Finding the best evidence", "Two searches run, then their rankings are merged (RRF). Chunks ranked high in both rise to the top.", body, real(query))]);

  /* 5. answer */
  const context = stats(query, "context")?.stats, gen = stats(query, "generate")?.stats;
  const picked = context?.chunks_included;
  body = [0, 1, 2].map((i) => box(60, 190 + i * 110, 220, 80, V.soft, HUES[i]) + tx(170, 238 + i * 110, `Chunk [${i + 1}]`, 21, { bold: true }) + arrow(290, 230 + i * 110, 405, 340)).join("") +
    box(420, 250, 330, 190, "#fff", V.a) + tx(585, 300, gen?.model ? "AI model" : "Answer step", 30, { bold: true }) +
    tx(585, 335, cut(gen?.model || (query ? "no AI: sentences are copied" : "reads only these chunks"), 34), 17, { fill: V.mute }) +
    tx(585, 390, picked ? `${picked} chunks · ${context.context_tokens_approx} tokens` : "your question + chunks", 19, { bold: true, fill: V.a }) +
    arrow(762, 345, 828, 345) + box(840, 220, 300, 250, "#fff", V.b) + tx(990, 265, "Answer", 27, { bold: true, fill: V.b }) +
    [300, 340, 380, 420].map((y, i) => `<rect x="870" y="${y}" width="${[200, 170, 210, 130][i]}" height="12" rx="6" fill="${V.line}"/>` + tx([1090, 1060, 1100, 1020][i], y + 12, `[${(i % 3) + 1}]`, 17, { fill: V.a, bold: true })).join("") +
    tx(600, 570, "Every [number] points back to a passage and page, so you can check it.", 20, { bold: true });
  out.push(["The answer", picture("Writing the answer", "Only the best chunks are given to the model, not the whole PDF.", body, real(query))]);

  /* 6. timing */
  body = "";
  [[ingest, 60, "Adding a PDF", V.a], [query, 620, query?.label.startsWith("Compare") ? "Comparing PDFs" : "Answering a question", V.b]].forEach(([run, x, title, color]) => {
    body += box(x, 140, 520, 470) + tx(x + 260, 180, title, 22, { bold: true });
    if (!run) return void (body += tx(x + 260, 380, "No run yet", 18, { fill: V.mute }));
    const top = Math.max(...run.trace.stages.map((s) => s.ms), 0.01);
    const gap = Math.min(45, 360 / run.trace.stages.length);
    run.trace.stages.forEach((s, i) => {
      const y = 208 + i * gap;
      body += tx(x + 205, y + 19, cut(s.label, 24), 15, { anchor: "end" }) + `<rect x="${x + 218}" y="${y + 4}" width="${Math.max(3, (s.ms / top) * 190)}" height="20" rx="5" fill="${color}"/>` +
        tx(x + 505, y + 19, fmtMs(s.ms), 14, { anchor: "end", fill: V.mute });
    });
    body += tx(x + 260, 592, `Total ${fmtMs(run.trace.total_ms)}`, 20, { bold: true, fill: color });
  });
  out.push(["Speed", picture("Where the time goes", "A longer bar means a slower step.", body, "Measured on your computer")]);

  /* 7. comparison */
  const r = compare;
  if (r) {
    const n = r.documents.length, w = 1100 / n;
    body = r.documents.map((d, i) => {
      const x = 50 + i * w;
      return box(x + 6, 135, w - 12, 270, "#fff", HUES[i]) + page(x + w / 2 - 31, 150, HUES[i]) + tx(x + w / 2, 265, cut(d.name, Math.floor(w / 11)), 18, { bold: true }) +
        tx(x + w / 2, 290, `${d.pages} pages · ${d.chunks} chunks`, 14, { fill: V.mute }) + tx(x + w / 2, 316, "Only here:", 14, { fill: HUES[i], bold: true }) +
        r.unique_terms[i].slice(0, 4).map((t, k) => tx(x + w / 2, 338 + k * 19, cut(t, 18), 15)).join("");
    }).join("");
    const pairs = [];
    r.similarity.forEach((row, i) => row.forEach((v, j) => j > i && pairs.push([i, j, v])));
    pairs.sort((p, q) => q[2] - p[2]).slice(0, 5).forEach(([i, j, v], k) => {
      const y = 425 + k * 34;
      body += tx(420, y + 17, `${cut(r.documents[i].name, 18)} ↔ ${cut(r.documents[j].name, 18)}`, 15, { anchor: "end" }) +
        `<rect x="436" y="${y + 3}" width="560" height="18" rx="9" fill="${V.soft}"/><rect x="436" y="${y + 3}" width="${Math.max(4, v * 560)}" height="18" rx="9" fill="${V.a}"/>` +
        tx(1012, y + 17, `${(v * 100).toFixed(1)}%`, 15, { anchor: "start", bold: true });
    });
    body += tx(600, 615, cut("Shared by all: " + (r.shared_terms.slice(0, 9).join(", ") || "no common terms"), 100), 17, { bold: true });
    out.push(["Comparison", picture("How your PDFs compare", "What is unique to each one, and how close their content is.", body, "From your latest comparison")]);
  }
  return out;
}

export function toPng(svgs) {
  return Promise.all(svgs.map((svg) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not render the picture."));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }))).then((images) => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 1350 * images.length;
    const ctx = canvas.getContext("2d");
    images.forEach((img, i) => ctx.drawImage(img, 0, i * 1350, 2400, 1350));
    return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Image export failed."))), "image/png"));
  });
}

