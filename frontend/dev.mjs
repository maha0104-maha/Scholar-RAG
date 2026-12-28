// React development server: rebuilds on every save and forwards /api to the FastAPI backend.
import * as esbuild from "esbuild";
import { createReadStream, existsSync } from "node:fs";
import { createServer, request } from "node:http";

const PORT = Number(process.env.PORT || 5173);
const BACKEND = new URL(process.env.BACKEND_URL || "http://127.0.0.1:8000");

const context = await esbuild.context({
  entryPoints: ["src/main.jsx"],
  bundle: true,
  jsx: "automatic",
  sourcemap: "inline",
  outfile: "dist/app.js",
  define: { "process.env.NODE_ENV": '"development"' },
  nodePaths: process.env.NODE_PATH ? [process.env.NODE_PATH] : [],
  logLevel: "info",
});
await context.rebuild();
await context.watch();

const FILES = {
  "/": ["public/index.html", "text/html"],
  "/static/app.js": ["dist/app.js", "text/javascript"],
  "/static/style.css": ["src/styles.css", "text/css"],
};

createServer((req, res) => {
  const host = (req.headers.host || "").split(":")[0];
  if (host !== "localhost" && host !== "127.0.0.1") return res.writeHead(403).end();

  const path = req.url.split("?")[0];
  if (path.startsWith("/api/")) {
    const upstream = request(
      { hostname: BACKEND.hostname, port: BACKEND.port, path: req.url, method: req.method, headers: { ...req.headers, host: BACKEND.host } },
      (reply) => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); },
    );
    upstream.on("error", () => {
      if (res.headersSent) return res.end();
      res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ detail: "Backend is not running. Start it with uvicorn on port 8000." }));
    });
    return req.pipe(upstream);
  }

  const file = FILES[path];
  if (!file || !existsSync(file[0])) return res.writeHead(404).end("Not found");
  res.writeHead(200, { "content-type": `${file[1]}; charset=utf-8`, "cache-control": "no-store" });
  createReadStream(file[0]).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`\n  Open http://127.0.0.1:${PORT}\n`));
