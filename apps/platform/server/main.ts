// El proceso de la plataforma: sitio estático (dist/) y API.
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createApi } from "./api.ts";
import { stellarPasskeys } from "./chain.ts";
import { loadConfig } from "./config.ts";
import { migrate, openDb } from "./db.ts";

const config = loadConfig();
const db = await openDb(config);
await migrate(db);
const api = createApi({
  db, config, passkeys: stellarPasskeys(config),
  onError: (error) => console.error("api:", error),
});

const root = fileURLToPath(new URL("../dist", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain",
};
const HEADERS = {
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://soroban-testnet.stellar.org; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

const clientIp = (req: IncomingMessage) => {
  // Detrás de un proxy, el último valor es el que agregó el proxy; los demás los pone el cliente.
  const forwarded = config.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() : "";
  return forwarded || req.socket.remoteAddress || "desconocida";
};

createServer(async (req, res) => {
  for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
  let url: URL;
  try {
    url = new URL(req.url!, config.origin);
  } catch {
    return res.writeHead(400).end();
  }

  if (url.pathname.startsWith("/api/")) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      if ((size += chunk.length) > 65_536) return res.writeHead(413).end();
      chunks.push(chunk);
    }
    const request = new Request(url, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
    });
    const response = await api(request, clientIp(req));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    return res.end(Buffer.from(await response.arrayBuffer()));
  }

  let path = "";
  try {
    path = normalize(join(root, decodeURIComponent(url.pathname)));
  } catch {}
  if (path !== root && !path.startsWith(root + sep)) return res.writeHead(400).end();
  if (!extname(path)) {
    if (!url.pathname.endsWith("/")) return res.writeHead(308, { location: `${url.pathname}/` }).end();
    path = join(path, "index.html");
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("No existe");
  }
}).listen(config.port, config.host, () => console.log(config.origin));
