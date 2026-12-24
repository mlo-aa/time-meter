// Servidor local: `npm run web`. Con SOFT_PASSKEY=1 carga una passkey simulada.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { toNodeHandler } from "../packages/server/src/index.ts";
import { handle } from "./server.ts";

const port = Number(process.env.PORT ?? 8787);
const origin = `http://localhost:${port}`;
const api = toNodeHandler((request) => handle(request, origin));
const file = (name: string) => readFileSync(new URL(`./public/${name}`, import.meta.url));

createServer((req, res) => {
  const path = req.url!.split("?")[0];
  if (path.startsWith("/time/")) return void api(req, res);
  try {
    if (path === "/app.js") {
      res.writeHead(200, { "content-type": "text/javascript" }).end(file("app.js"));
    } else if (path === "/") {
      let html = file("index.html").toString();
      if (process.env.SOFT_PASSKEY) {
        html = html.replace("<script", '<script src="/test-passkey.js"></script><script');
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
    } else if (path === "/test-passkey.js" && process.env.SOFT_PASSKEY) {
      res.writeHead(200, { "content-type": "text/javascript" }).end(file("test-passkey.js"));
    } else {
      res.writeHead(404).end();
    }
  } catch (error) {
    res.writeHead(500).end(String(error));
  }
}).listen(port, () => console.log(origin));
