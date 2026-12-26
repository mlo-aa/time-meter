// time-meter/2: what server and client share (see SPEC.md).
import { Address, Asset, Networks, Operation, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";

export const VERSION = "time-meter/2";
export const NETWORK = "stellar:testnet" as const;
export const PASSPHRASE = Networks.TESTNET;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const CHANNEL_WASM_HASH = "a3189d09941a506dc59d282fac987645f3fc96b175521e2c8828f7a6a8faa482";
export const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
export const USDC_CONTRACT = USDC.contractId(PASSPHRASE);
export const DECIMALS = 7;
/** Drift the client tolerates between its clock and the server's. */
export const CLOCK_SKEW_MS = 2000;
/** Fee cap accepted by the contract: 10%. */
export const MAX_FEE_BPS = 1000;
/** Longest refund window a payer accepts by default, in ledgers: about one day. */
export const MAX_REFUND_WAITING_PERIOD = 17_280;
/** Fee on a cumulative amount; it comes out of the payee's share (same math as the contract). */
export const feeOf = (amount: bigint, feeBps: number): bigint => (amount * BigInt(feeBps)) / 10_000n;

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
  /** Base units per hour. */
  ratePerHour: bigint;
  granularitySec: number;
  maxDurationSec: number;
}

export interface Descriptor {
  v: typeof VERSION;
  sessionId: string;
  network: typeof NETWORK;
  payee: string;
  /** May close besides the payee; can never redirect money. */
  operator: string;
  /** Fee in basis points (100 = 1%) and who receives it. The payee pays it. */
  feeBps: number;
  feeRecipient: string;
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
  /** What left the deposit on close (fee included). `null` until it ends. */
  settledAmount: string | null;
  createdAt: number;
  endedAt: number | null;
}

// No `Buffer`: this also runs in the browser.
export const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
export const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
export const utf8 = (text: string) => new TextEncoder().encode(text);

/** "20.00" -> 200000000n. No floating point. */
export function parseUnits(value: string): bigint {
  const match = /^(\d{1,20})(?:\.(\d{1,7}))?$/.exec(value);
  if (!match) throw new Error(`Invalid amount: "${value}"`);
  return BigInt(match[1] + (match[2] ?? "").padEnd(DECIMALS, "0"));
}

export function formatUnits(units: bigint): string {
  const digits = units.toString().padStart(DECIMALS + 1, "0");
  return `${digits.slice(0, -DECIMALS)}.${digits.slice(-DECIMALS)}`;
}

/** Cumulative amount after `k` full intervals. The total is rounded, never the increment. */
export const price = (terms: Terms, k: number): bigint =>
  (terms.ratePerHour * BigInt(k) * BigInt(terms.granularitySec)) / 3600n;

export const intervalCount = (terms: Terms) => terms.maxDurationSec / terms.granularitySec;
export const depositFor = (terms: Terms) => price(terms, intervalCount(terms));

export function validateTerms(terms: Terms): void {
  const { granularitySec: g, maxDurationSec: d } = terms;
  if (!Number.isSafeInteger(g) || g <= 0) throw new Error("Invalid granularitySec");
  if (!Number.isSafeInteger(d) || d <= 0 || d % g !== 0) {
    throw new Error("maxDurationSec must be a positive multiple of granularitySec");
  }
  if (price(terms, 1) < 1n) throw new Error("The rate is too low for this interval");
}

/** Bytes the session key signs to authorize a cumulative amount (contract format). */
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
  operator: string;
  feeBps: number;
  feeRecipient: string;
}

/** The only deploy operation the protocol accepts for a session. */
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
      new Address(setup.operator).toScVal(),
      nativeToScVal(setup.feeBps, { type: "u32" }),
      new Address(setup.feeRecipient).toScVal(),
    ],
  });
}
