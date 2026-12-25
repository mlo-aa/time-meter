// Servidor de la página: `npm run web` en local, `npm start` en un hosting.
// PUBLIC_URL: dirección pública (https). SOFT_PASSKEY=1: passkey simulada, solo en local.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { toNodeHandler } from "../packages/server/src/index.ts";
import { handle } from "./server.ts";

const port = Number(process.env.PORT ?? 8787);
const origin = process.env.PUBLIC_URL ?? `http://localhost:${port}`;
const api = toNodeHandler((request) => handle(request, origin));
// Nunca en una dirección pública.
const soft = !!process.env.SOFT_PASSKEY && !process.env.PUBLIC_URL;
const file = (name: string) => readFileSync(new URL(`./public/${name}`, import.meta.url));

createServer((req, res) => {
  const path = req.url!.split("?")[0];
  // Para el ping del hosting: no toca la red ni el disco.
  if (path === "/health") return void res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
  if (path.startsWith("/time/")) return void api(req, res);
  try {
    if (path === "/app.js") {
      res.writeHead(200, { "content-type": "text/javascript" }).end(file("app.js"));
    } else if (path === "/maria-isotype-16.svg" || path === "/maria-isotype-32.svg") {
      res.writeHead(200, { "content-type": "image/svg+xml" }).end(file(path.slice(1)));
    } else if (/^\/fonts\/inter-latin-(400|500|700)-normal\.woff2$/.test(path)) {
      res.writeHead(200, { "content-type": "font/woff2" }).end(file(path.slice(1)));
    } else if (path === "/") {
      let html = file("index.html").toString();
      if (soft) {
        html = html.replace("<script", '<script src="/test-passkey.js"></script><script');
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
    } else if (path === "/test-passkey.js" && soft) {
      res.writeHead(200, { "content-type": "text/javascript" }).end(file("test-passkey.js"));
    } else {
      res.writeHead(404).end();
    }
  } catch (error) {
    res.writeHead(500).end(String(error));
  }
}).listen(port, () => {
  console.log(origin);
  // Arranca el medidor sin esperar visitas: tras un reinicio hay sesiones que atender.
  if (process.env.DATA_DIR) void handle(new Request(`${origin}/time/demo/payee`), origin).catch(console.error);
});
