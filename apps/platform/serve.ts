// Servidor local de los archivos generados (solo para revisar el sitio).
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("dist", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".svg": "image/svg+xml",
};
const port = Number(process.env.PORT ?? 4173);

createServer(async (req, res) => {
  let path = "";
  try {
    path = normalize(join(root, decodeURIComponent(new URL(req.url!, "http://local").pathname)));
  } catch {}
  if (path !== root && !path.startsWith(root + sep)) return res.writeHead(400).end();
  if (!extname(path)) {
    if (!req.url!.split("?")[0].endsWith("/")) return res.writeHead(308, { location: `${req.url}/` }).end();
    path = join(path, "index.html");
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("No existe");
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
