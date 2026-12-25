// El único lugar donde se decide la red y la configuración de la plataforma.
import { PASSPHRASE, RPC_URL } from "@time-meter/protocol";

export interface Config {
  network: "testnet";
  passphrase: string;
  rpcUrl: string;
  /** Origen público, p. ej. https://ejemplo.com. */
  origin: string;
  rpId: string;
  accountWasmHash: string;
  webauthnVerifier: string;
  adminAddresses: string[];
  databaseUrl?: string;
  /** Sin DATABASE_URL: carpeta de la base embebida (solo desarrollo). */
  dataDir: string;
  port: number;
  host: string;
  trustProxy: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const network = env.STELLAR_NETWORK ?? "testnet";
  // Mainnet está bloqueado: no hay contrato auditado ni pagador de comisiones (docs/mainnet.md).
  if (network !== "testnet") throw new Error(`Red "${network}" bloqueada: solo testnet`);
  const port = Number(env.PORT ?? 4173);
  const origin = new URL(env.PUBLIC_URL ?? `http://localhost:${port}`);
  const local = ["localhost", "127.0.0.1"].includes(origin.hostname);
  if (!local && origin.protocol !== "https:") throw new Error("PUBLIC_URL debe usar https");
  if (!local && !env.DATABASE_URL) throw new Error("Falta DATABASE_URL: la base embebida es solo para desarrollo");
  return {
    network,
    passphrase: PASSPHRASE,
    rpcUrl: RPC_URL,
    origin: origin.origin,
    rpId: origin.hostname,
    accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
    webauthnVerifier: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
    adminAddresses: (env.ADMIN_ADDRESSES ?? "").split(",").map((a) => a.trim()).filter(Boolean),
    databaseUrl: env.DATABASE_URL,
    dataDir: env.DATA_DIR ?? "data/pglite",
    port,
    host: env.HOST ?? "127.0.0.1",
    trustProxy: env.TRUST_PROXY === "1",
  };
}
