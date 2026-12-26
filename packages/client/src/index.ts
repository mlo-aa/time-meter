import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { Challenge, Credential } from "mppx";
import {
  CHANNEL_WASM_HASH, CLOCK_SKEW_MS, MAX_FEE_BPS, MAX_REFUND_WAITING_PERIOD, NETWORK, USDC_CONTRACT, VERSION,
  toHex,
  type Action, type Descriptor, type Terms,
  commitmentBytes, controlBytes, deployOperation, depositFor, isFinal, parseUnits, price,
  validateTerms,
} from "@maria-protocol/protocol";
import { assertDeployAuth, assertReclaimAuth } from "./auth.ts";
import { type ClientChain, Operation, hostFunctionOf, rpcChain } from "./chain.ts";
import type { Wallet } from "./wallet.ts";

export { smartAccountWallet, freighterWallet, type Wallet, type FreighterSign } from "./wallet.ts";
export { rpcChain, type ClientChain } from "./chain.ts";
export { testnetSubmit } from "./testnet.ts";
export type { Descriptor } from "@maria-protocol/protocol";

/** Submits an already signed `{func, auth}` (e.g. through a relayer) and returns the hash. */
export type Submit = (func: string, auth: string[]) => Promise<string>;

export interface ClientOptions {
  wallet: Wallet;
  /** `sessionStorage` in the browser: the session key lives there. */
  storage?: Pick<Storage, "getItem" | "setItem">;
  /** When set, any other payee or a higher rate is rejected. */
  expectedPayee?: string;
  maxRatePerHour?: string;
  /** Highest fee accepted, in basis points. It comes out of what the payee receives. */
  maxFeeBps?: number;
  /** Longest refund window accepted, in ledgers. It is how long recovering the deposit can take. */
  maxRefundWaitingPeriod?: number;
  token?: string;
  chain?: ClientChain;
  fetch?: typeof fetch;
  now?: () => number;
  /** false: no internal timer; call `run.tick()`. */
  autoTick?: boolean;
  onUpdate?: (session: Descriptor) => void;
  onError?: (error: unknown) => void;
}

/** A submitted deposit the payee has not confirmed yet. Holds nothing secret. */
export interface PendingDeposit {
  channel: string;
  /** Ledger where the payer signature expires: after it no money can leave. */
  expiration: number;
}

export interface JoinOptions {
  /** Unconfirmed deposit known from before (e.g. from another tab). */
  pending?: PendingDeposit | null;
  /** Called before submitting the deposit: saving it allows recovery. */
  onPending?: (pending: PendingDeposit) => void;
}

interface Saved {
  /** The open message, to resend the same one and never deposit twice. */
  opening?: { expiration: number; body: object } | null;
  secret: string;
  channel: string | null;
  accumulatedMs: number;
  runningSince: number | null;
  signed: number;
  seq: number;
}

export class MeterError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export function createClient(options: ClientOptions) {
  const {
    wallet, token = USDC_CONTRACT, now = () => Date.now(), autoTick = true,
  } = options;
  const chain = options.chain ?? rpcChain();
  const http = options.fetch ?? fetch.bind(globalThis);
  const memory = new Map<string, string>();
  const storage = options.storage ?? {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => void memory.set(k, v),
  };

  async function parse(response: Response): Promise<Descriptor> {
    const body = await response.json();
    if (!response.ok) throw new MeterError(body.error ?? "http", body.message ?? `HTTP ${response.status}`);
    return body as Descriptor;
  }
  const post = (url: string, body: object) =>
    http(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ v: VERSION, ...body }),
    }).then(parse);

  function termsOf(d: Descriptor): Terms {
    const terms = {
      ratePerHour: BigInt(d.ratePerHour),
      granularitySec: d.granularitySec,
      maxDurationSec: d.maxDurationSec,
    };
    validateTerms(terms);
    return terms;
  }

  /** Nothing the server says gets signed without checking it. */
  function check(d: Descriptor) {
    const reject = (why: string) => {
      throw new MeterError("untrusted_session", why);
    };
    if (d.v !== VERSION) reject("Unknown protocol version");
    if (d.network !== NETWORK) reject("Unexpected network");
    if (d.token !== token) reject("Unexpected token");
    if (d.channelWasmHash !== CHANNEL_WASM_HASH) reject("Unknown channel contract");
    if (!Number.isInteger(d.feeBps) || d.feeBps < 0 || d.feeBps > (options.maxFeeBps ?? MAX_FEE_BPS)) {
      reject("Fee higher than allowed");
    }
    if (!Number.isInteger(d.refundWaitingPeriod) || d.refundWaitingPeriod < 0 ||
        d.refundWaitingPeriod > (options.maxRefundWaitingPeriod ?? MAX_REFUND_WAITING_PERIOD)) {
      reject("Refund window longer than allowed");
    }
    if (options.expectedPayee && d.payee !== options.expectedPayee) reject("Unexpected payee");
    if (options.maxRatePerHour && BigInt(d.ratePerHour) > parseUnits(options.maxRatePerHour)) {
      reject("Rate higher than allowed");
    }
    if (BigInt(d.deposit) !== depositFor(termsOf(d))) reject("The deposit is not rate × duration");
  }

  /** true if money can still leave, or already left, towards that channel. */
  async function atRisk({ channel, expiration }: PendingDeposit) {
    if ((await chain.latestLedger()) <= expiration) return true;
    const { result } = await chain.simulate(Operation.invokeContractFunction({
      contract: token, function: "balance", args: [new Address(channel).toScVal()],
    }));
    return BigInt(result as bigint) > 0n;
  }

  async function join(url: string, joining: JoinOptions = {}) {
    let session = await http(url).then(parse);
    check(session);
    const terms = termsOf(session);
    const storageKey = `time-meter:${session.sessionId}`;
    const stored = storage.getItem(storageKey);
    const saved: Saved = stored ? JSON.parse(stored) : {
      secret: Keypair.random().secret(), channel: null,
      accumulatedMs: 0, runningSince: null, signed: 0, seq: 0,
    };
    const persist = () => storage.setItem(storageKey, JSON.stringify(saved));
    persist();
    const key = Keypair.fromSecret(saved.secret);

    if (session.state === "created") {
      // An earlier attempt whose deposit can no longer arrive is discarded.
      if (saved.opening && !(await atRisk({ channel: saved.channel!, expiration: saved.opening.expiration }))) {
        saved.opening = null;
        saved.channel = null;
      }
      if (!saved.opening) {
        if (joining.pending && await atRisk(joining.pending)) {
          throw new MeterError("pending_deposit",
            "There is already an unconfirmed deposit. Recover it before depositing again.");
        }
        const salt = Keypair.random().rawPublicKey();
        const op = deployOperation({
          funder: wallet.address, payee: session.payee, token, wasmHash: CHANNEL_WASM_HASH,
          commitmentKey: key.rawPublicKey(), deposit: depositFor(terms),
          refundWaitingPeriod: session.refundWaitingPeriod, salt,
          operator: session.operator, feeBps: session.feeBps, feeRecipient: session.feeRecipient,
        });
        const func = hostFunctionOf(op);
        const { result, auth } = await chain.simulate(op);
        const channel = String(result);
        assertDeployAuth(auth, { funder: wallet.address, channel, token, deposit: depositFor(terms) });
        const expiration = (await chain.latestLedger()) + 100;
        const signed: xdr.SorobanAuthorizationEntry[] = [];
        for (const entry of auth) signed.push(await wallet.signAuthEntry(entry, { expiration }));
        saved.channel = channel;
        saved.opening = {
          expiration,
          body: {
            funder: wallet.address,
            commitmentKey: toHex(key.rawPublicKey()),
            func: func.toXdr("base64"),
            auth: signed.map((s) => s.toXdr("base64")),
            zeroSignature: toHex(key.sign(commitmentBytes(channel, 0n) as never)),
          },
        };
      }
      // Save before submitting: after a crash the channel can still be recovered.
      persist();
      joining.onPending?.({ channel: saved.channel!, expiration: saved.opening.expiration });
      session = await post(`${url}/channel`, saved.opening.body);
    } else if (!saved.channel || saved.channel !== session.channel) {
      throw new MeterError("foreign_session", "This tab does not hold the session key, so it cannot run the clock");
    }

    const intervalMs = session.granularitySec * 1000;
    let timer: ReturnType<typeof setInterval> | undefined;
    let queue: Promise<unknown> = Promise.resolve();
    let stopping: Promise<Descriptor> | undefined;
    let lastSync = now();

    const serial = <T>(task: () => Promise<T>): Promise<T> => {
      const next = queue.then(task, task);
      queue = next.catch(() => {});
      return next;
    };
    const runningMs = () => Math.min(
      saved.accumulatedMs + (saved.runningSince === null ? 0 : now() - saved.runningSince),
      session.maxDurationSec * 1000,
    );
    const freeze = (ceiling = Infinity) => {
      saved.accumulatedMs = Math.min(runningMs(), ceiling);
      saved.runningSince = null;
    };

    /** The server may only slow down the local clock, never speed it up. */
    function sync(next: Descriptor) {
      check(next);
      // Exception: the payee resumes ITS OWN cut. The local clock never exceeds real time.
      if (session.state === "paused" && session.pauseReason === "payee" && next.state === "running") {
        saved.accumulatedMs = Math.min(next.runningMs, saved.accumulatedMs + (now() - lastSync));
        saved.runningSince = now();
      }
      session = next;
      lastSync = now();
      if (next.state !== "running") {
        freeze(next.state === "paused" ? next.runningMs : Infinity);
      }
      persist();
      if (isFinal(next.state)) clearInterval(timer);
      options.onUpdate?.(next);
      return next;
    }

    /** true if it signed an interval. */
    async function heartbeat(): Promise<boolean> {
      const k = saved.signed + 1;
      if (k > session.maxDurationSec / session.granularitySec) return false;
      if (runningMs() < k * intervalMs) return false; // not due yet by MY clock
      const request = { method: "POST", headers: {} as Record<string, string> };
      const first = await http(`${url}/heartbeat`, request);
      if (first.status === 409) {
        const body = await first.json();
        if (body.error === "not_due") return false;
        throw new MeterError(body.error, body.message);
      }
      if (first.status !== 402) return parse(first).then(() => false);
      const challenge = Challenge.fromResponse(first);
      if ((challenge.request as { channel?: string }).channel !== saved.channel) {
        throw new MeterError("untrusted_session", "The challenge belongs to another channel");
      }
      // The client sets the amount, not the server.
      const amount = price(terms, k);
      if (k * intervalMs > runningMs() + CLOCK_SKEW_MS) return false;
      // Standard MPP channel `voucher` credential, built here: the
      // @stellar/mpp client uses `Buffer`, which browsers lack.
      const credential = Credential.serialize({
        challenge,
        payload: {
          action: "voucher",
          amount: amount.toString(),
          signature: toHex(key.sign(commitmentBytes(saved.channel!, amount) as never)),
        },
      });
      const second = await http(`${url}/heartbeat`, {
        method: "POST", headers: { authorization: credential },
      });
      if (second.status === 402) throw new MeterError("rejected", "The server rejected the signature");
      const next = await parse(second);
      saved.signed = k;
      sync(next);
      return true;
    }

    async function flush() {
      while (!isFinal(session.state) && await heartbeat());
    }

    async function control(action: Action) {
      const seq = ++saved.seq;
      persist();
      return sync(await post(`${url}/control`, {
        action, seq,
        signature: toHex(key.sign(controlBytes(session.sessionId, action, seq) as never)),
      }));
    }

    const tick = () => serial(async () => {
      if (isFinal(session.state) || session.state === "created") return session;
      await flush();
      if (now() - lastSync >= 2000) sync(await http(url).then(parse));
      return session;
    });

    saved.signed = Math.max(saved.signed, session.signedIntervals);
    sync(session);
    if (autoTick && !isFinal(session.state)) {
      timer = setInterval(() => void tick().catch((e) => options.onError?.(e)), 500);
    }

    return {
      channel: saved.channel!,
      get session() {
        return session;
      },
      /** Time and total by this browser's clock. */
      get runningMs() {
        return Math.floor(runningMs());
      },
      get total() {
        return price(terms, Math.floor(runningMs() / intervalMs));
      },
      tick,
      start: () => serial(async () => {
        const next = await control("start");
        saved.runningSince = now();
        persist();
        return next;
      }),
      pause: () => serial(async () => {
        freeze();
        await flush();
        return control("pause");
      }),
      resume: () => serial(async () => {
        await flush();
        const next = await control("resume");
        saved.runningSince = now();
        persist();
        return next;
      }),
      /** Settles what was used and returns the rest. Calling it again does nothing. */
      stop: () => (stopping ??= serial(async () => {
        freeze();
        persist();
        await flush().catch((e) => options.onError?.(e));
        const next = await control("stop");
        clearInterval(timer);
        return next;
      }).catch((error) => {
        stopping = undefined;
        throw error;
      })),
      /** Stops watching without closing anything (when the UI unmounts). */
      detach: () => clearInterval(timer),
    };
  }

  /**
   * The payee does not close: `close_start`, wait the period, then `refund`.
   * Needs neither the session key nor the server, only the passkey.
   */
  async function reclaim(channel: string, step: "close_start" | "refund", submit: Submit) {
    const op = Operation.invokeContractFunction({ contract: channel, function: step, args: [] });
    const { auth } = await chain.simulate(op);
    assertReclaimAuth(auth, channel, step);
    const expiration = (await chain.latestLedger()) + 100;
    const signed: string[] = [];
    for (const entry of auth) {
      signed.push((await wallet.signAuthEntry(entry, { expiration })).toXdr("base64"));
    }
    return submit(hostFunctionOf(op).toXdr("base64"), signed);
  }

  return {
    join,
    startRefund: (channel: string, submit: Submit) => reclaim(channel, "close_start", submit),
    refund: (channel: string, submit: Submit) => reclaim(channel, "refund", submit),
  };
}

export type Client = ReturnType<typeof createClient>;
export type Run = Awaited<ReturnType<Client["join"]>>;
