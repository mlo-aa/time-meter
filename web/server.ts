// Servidor de la página de prueba. Con DATA_DIR guarda las sesiones y la llave del cobrador
// en ese directorio y sobrevive a reinicios; sin él todo vive en memoria.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { Store, createMeter, fileStore, type Meter } from "../packages/server/src/index.ts";
import { newAccount, usdcOf } from "./testnet.ts";

/** Cuenta temporal de Testnet; se conserva entre reinicios si hay DATA_DIR. */
async function payeeAccount(dir: string | undefined) {
  if (!dir) return newAccount();
  const file = join(dir, "payee.key");
  try {
    return Keypair.fromSecret(readFileSync(file, "utf8").trim());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const account = await newAccount();
  writeFileSync(file, account.secret(), { mode: 0o600, flag: "wx" });
  return account;
}

let booting: Promise<{ meter: Meter; payee: string }> | undefined;

function boot(origin: string) {
  return (booting ??= (async () => {
    const dir = process.env.DATA_DIR;
    if (dir) mkdirSync(dir, { recursive: true });
    const payee = await payeeAccount(dir);
    const meter = createMeter({
      baseUrl: `${origin}/time`, payee,
      store: dir ? fileStore(join(dir, "time-meter.json")) : Store.memory(),
      onError: (error) => console.error("medidor:", error),
    });
    await meter.start();
    return { meter, payee: payee.publicKey() };
  })().catch((error) => {
    booting = undefined;
    throw error;
  }));
}

// El relayer público no admite llamadas desde un navegador (CORS): pasa por aquí.
const RELAYER = "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev";

async function relay(request: Request) {
  const body = await request.text();
  if (body.length > 32_000) return new Response(null, { status: 413 });
  const response = await fetch(RELAYER, {
    method: "POST", headers: { "content-type": "application/json" }, body,
  });
  return new Response(await response.text(), {
    status: response.status, headers: { "content-type": "application/json" },
  });
}

export async function handle(request: Request, origin: string): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/time/relayer" && request.method === "POST") return relay(request);
  const { meter, payee } = await boot(origin);
  if (pathname === "/time/demo" && request.method === "POST") {
    const session = await meter.createSession({
      payee, ratePerHour: "360.00", granularitySec: 10, maxDurationSec: 60,
    });
    // La URL sale del dominio de ESTE pedido: el primero que despertó al servidor
    // pudo llegar por otro (p. ej. el dominio protegido de un despliegue).
    const url = origin + new URL(session.url).pathname;
    return Response.json({ id: session.id, url, payee });
  }
  if (pathname === "/time/demo/payee") return Response.json({ usdc: await usdcOf(payee) });
  return meter.handle(request);
}
