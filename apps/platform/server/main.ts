// El proceso de la plataforma: sitio estático (dist/) y API.
import { access, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { rpc } from "@stellar/stellar-sdk";
import { createMeter } from "@maria-protocol/server";
import { FRIENDBOT_URL } from "../network.ts";
import { createApi } from "./api.ts";
import { stellarPasskeys, stellarTransactions } from "./chain.ts";
import { loadConfig } from "./config.ts";
import { migrate, openDb } from "./db.ts";
import { createEvents, type Events } from "./events.ts";
import { rateLimit } from "./ratelimit.ts";
import { masterKey, operatorKey } from "./secrets.ts";
import { createSessions } from "./sessions.ts";
import { dbStore } from "./store.ts";
import { createWallets } from "./wallets.ts";
import { webhookPost } from "./webhooks.ts";

const config = loadConfig();
const db = await openDb(config);
await migrate(db);
const master = masterKey(config);
const operator = await operatorKey(db, master);
// En Testnet la cuenta se funda sola (y vuelve a hacerlo tras un reinicio de la red).
await new rpc.Server(config.rpcUrl).getAccount(operator.publicKey()).catch(async () => {
  const funded = await fetch(`${FRIENDBOT_URL}/?addr=${operator.publicKey()}`);
  if (!funded.ok) throw new Error(`Friendbot answered ${funded.status}`);
});
let events: Events | undefined;
const meter = createMeter({
  onStateChange: (d) => void events?.changed(d),
  baseUrl: `${config.origin}/time`, operator, store: dbStore(db), corsOrigin: config.origin,
  rpcUrl: config.rpcUrl, createTtlMs: 7 * 24 * 3600_000,
  fee: config.feeRecipient ? { bps: config.feeBps, recipient: config.feeRecipient } : undefined,
  onError: (error) => console.error("medidor:", error),
});
events = createEvents({
  db, meter, origin: config.origin, master,
  post: webhookPost(["localhost", "127.0.0.1"].includes(new URL(config.origin).hostname)),
  onError: (error) => console.error("avisos:", error),
});
await meter.start();
events.start();
const api = createApi({
  db, config, events, master, passkeys: stellarPasskeys(config), sessions: createSessions(db, meter, config.origin),
  wallets: createWallets(db, config, stellarTransactions(config)),
  onError: (error) => console.error("api:", error),
});
const allowMeter = rateLimit();

const root = fileURLToPath(new URL("../dist", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};
const HEADERS = {
  "content-security-policy":
    `default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ${config.rpcUrl} ${FRIENDBOT_URL} ${config.horizonUrl}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

const clientIp = (req: IncomingMessage) => {
  // Detrás de un proxy, el último valor es el que agregó el proxy; los demás los pone el cliente.
  const forwarded = config.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() : "";
  return forwarded || req.socket.remoteAddress || "desconocida";
};

async function serve(req: IncomingMessage, res: ServerResponse) {
  for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
  let url: URL;
  try {
    url = new URL(req.url!, config.origin);
  } catch {
    return res.writeHead(400).end();
  }

  // Para el ping del hosting: no toca la red ni la base.
  if (url.pathname === "/health") return res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');

  const metering = url.pathname.startsWith("/time/");
  if (metering && !allowMeter(clientIp(req), 300)) return res.writeHead(429).end();
  if (metering || url.pathname.startsWith("/api/")) {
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
    const response = metering ? await meter.handle(request) : await api(request, clientIp(req));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    return res.end(Buffer.from(await response.arrayBuffer()));
  }

  // Las pantallas con datos son una sola página que lee la ruta.
  const screen = /^\/(app|s|r|dashboard)(?:\/[A-Za-z0-9_\/-]*)?$/.exec(url.pathname)?.[1];
  if (screen) url.pathname = `/${screen}/index.html`;
  let path = "";
  try {
    path = normalize(join(root, decodeURIComponent(url.pathname)));
  } catch {}
  if (path !== root && !path.startsWith(root + sep)) return res.writeHead(400).end();
  try {
    if (!extname(path)) {
      // Solo se agrega la barra final a las páginas que existen; lo demás es 404 sin vueltas.
      if (!url.pathname.endsWith("/")) {
        await access(join(path, "index.html"));
        return res.writeHead(308, { location: `${url.pathname}/` }).end();
      }
      path = join(path, "index.html");
    }
    const body = await readFile(path);
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
  } catch {
    const page = await readFile(join(root, "404.html"));
    res.writeHead(404, { "content-type": TYPES[".html"] }).end(page);
  }
}

createServer((req, res) => {
  // Un pedido raro (TRACE, cuerpo cortado) responde 400; no tumba el proceso.
  serve(req, res).catch((error) => {
    console.error("pedido:", (error as Error).message);
    if (res.headersSent) res.destroy();
    else res.writeHead(400).end();
  });
}).listen(config.port, config.host, () => console.log(config.origin));
