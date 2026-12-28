const BASE_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem("studio." + key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem("studio." + key, JSON.stringify(value)); } catch { /* storage blocked */ }
  },
};

export const fmtMs = (ms) => (ms == null ? "" : ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(ms < 10 ? 2 : 0)} ms`);

function headers(keys, extra = {}) {
  const out = { ...extra };
  for (const [name, value] of Object.entries(keys)) {
    if (value && /^[\x20-\x7e]+$/.test(value)) out[`x-${name}-key`] = value.trim();
  }
  return out;
}

async function failure(res) {
  const data = await res.json().catch(() => ({}));
  const detail = Array.isArray(data.detail) ? data.detail.map((d) => d.msg).join("; ") : data.detail;
  return new Error(detail || `Request failed (${res.status})`);
}

export async function api(keys, path, init = {}) {
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers: headers(keys, init.headers) });
  if (!res.ok) throw await failure(res);
  return res.json();
}

export const post = (keys, path, body) =>
  api(keys, path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export async function stream(keys, path, body, onStage) {
  const res = await fetch(`${BASE_URL}${path}`, { method: "POST", headers: headers(keys, { "content-type": "application/json" }), body: JSON.stringify(body) });
  if (!res.ok) throw await failure(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] || "null");
      if (event === "stage") onStage(data);
      else if (event === "error") throw new Error(data.error);
      else if (event === "result") return data;
    }
  }
  throw new Error("The connection closed before a result arrived.");
}

export function saveFile(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
