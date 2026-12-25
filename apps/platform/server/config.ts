// Configuración de la plataforma. Los datos de la red están en ../network.ts.
import { StrKey } from "@stellar/stellar-sdk";
import { MAX_FEE_BPS } from "@time-meter/protocol";
import {
  ACCOUNT_WASM_HASH, HORIZON_URL, PASSPHRASE, RELAYER_URL, RPC_URL, WEBAUTHN_VERIFIER,
} from "../network.ts";

export interface Config {
  network: "testnet";
  passphrase: string;
  rpcUrl: string;
  horizonUrl: string;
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
  /** Comisión de las sesiones nuevas, en puntos básicos; sale de lo que recibe el cobrador. */
  feeBps: number;
  feeRecipient?: string;
  masterKey?: string;
  masterKeyFile: string;
  relayerUrl: string;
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
  if (!local && !env.MASTER_KEY) throw new Error("Falta MASTER_KEY para cifrar las llaves del servidor");
  const feeBps = Number(env.FEE_BPS ?? 0);
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > MAX_FEE_BPS) {
    throw new Error(`FEE_BPS va de 0 a ${MAX_FEE_BPS}`);
  }
  if (feeBps && !StrKey.isValidEd25519PublicKey(env.FEE_RECIPIENT ?? "") &&
      !StrKey.isValidContract(env.FEE_RECIPIENT ?? "")) {
    throw new Error("Con comisión hace falta FEE_RECIPIENT, una dirección de Stellar");
  }
  return {
    feeBps,
    feeRecipient: feeBps ? env.FEE_RECIPIENT : undefined,
    masterKey: env.MASTER_KEY,
    masterKeyFile: "data/master.key",
    relayerUrl: RELAYER_URL,
    network,
    passphrase: PASSPHRASE,
    rpcUrl: RPC_URL,
    horizonUrl: HORIZON_URL,
    origin: origin.origin,
    rpId: origin.hostname,
    accountWasmHash: ACCOUNT_WASM_HASH,
    webauthnVerifier: WEBAUTHN_VERIFIER,
    adminAddresses: (env.ADMIN_ADDRESSES ?? "").split(",").map((a) => a.trim()).filter(Boolean),
    databaseUrl: env.DATABASE_URL,
    dataDir: env.DATA_DIR ?? "data/pglite",
    port,
    host: env.HOST ?? "127.0.0.1",
    trustProxy: env.TRUST_PROXY === "1",
  };
}
