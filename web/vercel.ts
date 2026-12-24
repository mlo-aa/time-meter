// Entrada de la función en Vercel.
import type { IncomingMessage, ServerResponse } from "node:http";
import { toNodeHandler } from "../packages/server/src/index.ts";
import { handle } from "./server.ts";

export default async function (req: IncomingMessage, res: ServerResponse) {
  // La regla de enrutamiento pasa la ruta original en `__path`.
  const path = new URL(req.url!, "http://x").searchParams.get("__path");
  if (path !== null) req.url = `/time/${path}`;
  const origin = `https://${req.headers.host}`;
  await toNodeHandler((request) => handle(request, origin))(req, res);
}
