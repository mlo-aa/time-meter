// Lo que los dos ejemplos comparten y no es de Time Meter: archivos estáticos, el proxy
// del relayer (el público no admite navegadores) y un cobrador temporal de Testnet.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Store, createMeter, createRelayerProxy, toNodeHandler, type Meter, type MeterOptions } from "@maria-protocol/server";
import { newAccount } from "../../web/testnet.ts";

type Route = (params: URLSearchParams) => Promise<unknown>;

export async function serve(options: {
  port: number;
  dir: URL;
  onStateChange: MeterOptions["onStateChange"];
  /** Rutas propias del ejemplo, p. ej. "POST /api/sesion". */
  routes: (meter: Meter, payee: string) => Record<string, Route>;
}) {
  const origin = `http://localhost:${options.port}`;
  // Cuenta nueva en cada arranque: el ejemplo no guarda secretos ni estado.
  const payee = await newAccount();
  const meter = createMeter({
    baseUrl: `${origin}/time`, payee, store: Store.memory(),
    onStateChange: options.onStateChange,
    onError: (error) => console.error(error),
  });
  await meter.start();
  const time = toNodeHandler(meter.handle);
  const routes = options.routes(meter, payee.publicKey());

  const relayer = toNodeHandler(createRelayerProxy());

  createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, origin);
      if (url.pathname.startsWith("/time/")) return await time(req, res);
      const json = { "content-type": "application/json" };

      if (url.pathname === "/relayer") return await relayer(req, res);
      const route = routes[`${req.method} ${url.pathname}`];
      if (route) return void res.writeHead(200, json).end(JSON.stringify(await route(url.searchParams)));

      const soft = process.env.SOFT_PASSKEY; // solo para pruebas automáticas en localhost
      if (url.pathname === "/") {
        let html = readFileSync(new URL("index.html", options.dir), "utf8");
        if (soft) html = html.replace("<script", '<script src="/test-passkey.js"></script><script');
        return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
      }
      const file = url.pathname === "/app.js" ? new URL("app.js", options.dir)
        : url.pathname === "/test-passkey.js" && soft ? new URL("../../web/public/test-passkey.js", options.dir)
        : null;
      if (!file) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": "text/javascript" }).end(readFileSync(file));
    } catch (error) {
      res.writeHead(409, { "content-type": "application/json" })
        .end(JSON.stringify({ message: error instanceof Error ? error.message : String(error) }));
    }
  }).listen(options.port, () => console.log(origin));
}
