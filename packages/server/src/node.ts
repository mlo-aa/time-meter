import type { IncomingMessage, ServerResponse } from "node:http";

const MAX_BODY = 64 * 1024;

/** Adapta `meter.handle` a `http.createServer` (o a Express). */
export function toNodeHandler(handle: (request: Request) => Promise<Response>) {
  async function serve(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY) return void res.writeHead(413).end();
      chunks.push(chunk as Buffer);
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    }
    const response = await handle(new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }
  // Un pedido que `Request` no acepta (TRACE) o un cuerpo cortado no pueden tumbar el proceso.
  return (req: IncomingMessage, res: ServerResponse) => serve(req, res).then(() => {}, () => {
    if (res.headersSent) res.destroy();
    else res.writeHead(400).end();
  });
}
