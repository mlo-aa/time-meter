// time-meter/1: lo que comparten servidor y cliente (ver SPEC.md).
import { Address, Asset, Networks, Operation, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";

export const VERSION = "time-meter/1";
export const NETWORK = "stellar:testnet" as const;
export const PASSPHRASE = Networks.TESTNET;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const CHANNEL_WASM_HASH = "53d78c2ea887f6dbe2d5f59b0ca2be06d4618a38f9b326b354345b52471602af";
export const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
export const USDC_CONTRACT = USDC.contractId(PASSPHRASE);
export const DECIMALS = 7;
/** Margen que el cliente tolera entre su reloj y el del servidor. */
export const CLOCK_SKEW_MS = 2000;

export type State =
  | "created" | "funded" | "running" | "paused" | "closing" | "settled" | "refunded" | "expired";
export type PauseReason = "payer" | "payee" | "missed_heartbeat" | "server_restart";
export type Action = "start" | "pause" | "resume" | "stop";
export type ErrorCode =
  | "bad_version" | "bad_signature" | "bad_seq" | "bad_state" | "bad_channel" | "bad_amount"
  | "not_due" | "not_found" | "bad_request";

export const isFinal = (state: State) =>
  state === "settled" || state === "refunded" || state === "expired";

export interface Terms {
  /** Unidades base por hora. */
  ratePerHour: bigint;
  granularitySec: number;
  maxDurationSec: number;
}

export interface Descriptor {
  v: typeof VERSION;
  sessionId: string;
  network: typeof NETWORK;
  payee: string;
  token: string;
  channelWasmHash: string;
  ratePerHour: string;
  granularitySec: number;
  maxDurationSec: number;
  deposit: string;
  graceSec: number;
  abandonSec: number;
  refundWaitingPeriod: number;
  state: State;
  pauseReason: PauseReason | null;
  channel: string | null;
  runningMs: number;
  signedIntervals: number;
  signedAmount: string;
  settlementTx: string | null;
}

// Sin `Buffer`: esto también corre en el navegador.
export const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
export const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
export const utf8 = (text: string) => new TextEncoder().encode(text);

/** "20.00" -> 200000000n. Sin coma flotante. */
export function parseUnits(value: string): bigint {
  const match = /^(\d{1,20})(?:\.(\d{1,7}))?$/.exec(value);
  if (!match) throw new Error(`Monto inválido: "${value}"`);
  return BigInt(match[1] + (match[2] ?? "").padEnd(DECIMALS, "0"));
}

export function formatUnits(units: bigint): string {
  const digits = units.toString().padStart(DECIMALS + 1, "0");
  return `${digits.slice(0, -DECIMALS)}.${digits.slice(-DECIMALS)}`;
}

/** Acumulado tras `k` intervalos completos. Se redondea el acumulado, nunca el incremento. */
export const price = (terms: Terms, k: number): bigint =>
  (terms.ratePerHour * BigInt(k) * BigInt(terms.granularitySec)) / 3600n;

export const intervalCount = (terms: Terms) => terms.maxDurationSec / terms.granularitySec;
export const depositFor = (terms: Terms) => price(terms, intervalCount(terms));

export function validateTerms(terms: Terms): void {
  const { granularitySec: g, maxDurationSec: d } = terms;
  if (!Number.isSafeInteger(g) || g <= 0) throw new Error("granularitySec inválido");
  if (!Number.isSafeInteger(d) || d <= 0 || d % g !== 0) {
    throw new Error("maxDurationSec debe ser un múltiplo positivo de granularitySec");
  }
  if (price(terms, 1) < 1n) throw new Error("La tarifa es demasiado baja para este intervalo");
}

/** Bytes que firma la llave de sesión para autorizar un acumulado (formato del contrato). */
export function commitmentBytes(channel: string, amount: bigint): Uint8Array {
  const entry = (key: string, val: xdr.ScVal) =>
    new xdr.ScMapEntry({ key: nativeToScVal(key, { type: "symbol" }), val });
  return xdr.ScVal.scvMap([
      entry("amount", nativeToScVal(amount, { type: "i128" })),
      entry("channel", new Address(channel).toScVal()),
      entry("domain", nativeToScVal("chancmmt", { type: "symbol" })),
      entry("network", xdr.ScVal.scvBytes(hash(utf8(PASSPHRASE) as never))),
  ]).toXdr();
}

export const controlBytes = (sessionId: string, action: Action, seq: number) =>
  utf8(`${VERSION}\n${sessionId}\n${action}\n${seq}`);

export interface ChannelSetup {
  funder: string;
  payee: string;
  token: string;
  wasmHash: string;
  commitmentKey: Uint8Array;
  deposit: bigint;
  refundWaitingPeriod: number;
  salt: Uint8Array;
}

/** La única operación de despliegue que el protocolo acepta para una sesión. */
export function deployOperation(setup: ChannelSetup): xdr.Operation {
  return Operation.createCustomContract({
    address: new Address(setup.funder),
    wasmHash: fromHex(setup.wasmHash) as never,
    salt: setup.salt as never,
    constructorArgs: [
      new Address(setup.token).toScVal(),
      new Address(setup.funder).toScVal(),
      nativeToScVal(setup.commitmentKey, { type: "bytes" }),
      new Address(setup.payee).toScVal(),
      nativeToScVal(setup.deposit, { type: "i128" }),
      nativeToScVal(setup.refundWaitingPeriod, { type: "u32" }),
    ],
  });
}
