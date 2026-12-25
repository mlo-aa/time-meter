import { randomBytes } from "node:crypto";
import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { Mppx, Store, getLatestCommitment, stellar } from "@stellar/mpp/channel/server";
import {
  CHANNEL_WASM_HASH, MAX_FEE_BPS, NETWORK, RPC_URL, USDC_CONTRACT, VERSION,
  type Action, type Descriptor, type ErrorCode, type PauseReason, type State, type Terms,
  commitmentBytes, controlBytes, deployOperation, depositFor, formatUnits, intervalCount,
  isFinal, parseUnits, price, validateTerms,
} from "@time-meter/protocol";
import { type Chain, stellarChain } from "./chain.ts";

export interface MeterOptions {
  /** URL pública donde se monta el manejador, p. ej. https://ejemplo.com/time */
  baseUrl: string;
  /** Modo propio: este servidor tiene la llave del cobrador y solo cobra para esa cuenta. */
  payee?: Keypair;
  /**
   * Modo plataforma: cada sesión indica su cobrador y el servidor cierra como operador,
   * sin la llave de nadie. El operador nunca puede desviar dinero.
   */
  operator?: Keypair;
  /** Comisión para las sesiones nuevas; sale de lo que recibe el cobrador. Por defecto, ninguna. */
  fee?: { bps: number; recipient: string };
  /** Cuánto dura una sesión que nadie abre. Por defecto, 1 hora. */
  createTtlMs?: number;
  /** Cuenta que paga comisiones de red. Por defecto, el operador. */
  sponsor?: Keypair;
  store: Store.AtomicStore;
  token?: string;
  graceSec?: number;
  abandonSec?: number;
  refundWaitingPeriod?: number;
  /** Cada cuánto se revisa en la cadena si el pagador inició el cierre. */
  chainCheckSec?: number;
  corsOrigin?: string;
  onStateChange?: (session: Descriptor) => void;
  onError?: (error: unknown, sessionId: string) => void;
  chain?: Chain;
  rpcUrl?: string;
  /** Solo para pruebas sin red. */
  checkOnChainState?: boolean;
  now?: () => number;
}

export interface CreateSession {
  payee: string;
  ratePerHour: string;
  granularitySec: number;
  maxDurationSec: number;
}

interface Record_ {
  id: string;
  state: State;
  pauseReason: PauseReason | null;
  ratePerHour: string;
  granularitySec: number;
  maxDurationSec: number;
  createdAt: number;
  payee: string;
  feeBps: number;
  feeRecipient: string;
  settledAmount: string | null;
  endedAt: number | null;
  channel: string | null;
  funder: string | null;
  commitmentKey: string | null;
  zeroSignature: string | null;
  accumulatedMs: number;
  runningSince: number | null;
  pausedAt: number | null;
  signedIntervals: number;
  seq: number;
  settlementTx: string | null;
}

class Failure extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly status = 409, readonly extra = {}) {
    super(message);
  }
}

const INDEX = "time-meter:index";
const keyOf = (id: string) => `time-meter:session:${id}`;
const RETRY_CLOSE_MS = 15_000;

export function createMeter(options: MeterOptions) {
  const {
    store, createTtlMs = 3_600_000, token = USDC_CONTRACT, graceSec = 10, abandonSec = 300,
    refundWaitingPeriod = 720, chainCheckSec = 15, rpcUrl = RPC_URL, corsOrigin = "*",
    now = () => performance.timeOrigin + performance.now(),
  } = options;
  const signer = options.operator ?? options.payee;
  if (!signer) throw new Error("Falta `payee` (modo propio) u `operator` (modo plataforma)");
  const operator: Keypair = signer;
  const feeBps = options.fee?.bps ?? 0;
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > MAX_FEE_BPS) {
    throw new Error(`La comisión va de 0 a ${MAX_FEE_BPS} puntos básicos`);
  }
  const feeRecipient = options.fee?.recipient ?? operator.publicKey();
  const chain = options.chain ?? stellarChain({ operator, sponsor: options.sponsor, rpcUrl });
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const basePath = new URL(baseUrl).pathname.replace(/\/+$/, "");
  const mppSecret = randomBytes(32).toString("hex");
  const mppServers = new Map<string, ReturnType<typeof createMpp>>();
  const locks = new Map<string, Promise<unknown>>();
  const chainCheckedAt = new Map<string, number>();
  const closeTriedAt = new Map<string, number>();
  let timer: ReturnType<typeof setInterval> | undefined;

  const locked = <T>(id: string, task: () => Promise<T>): Promise<T> => {
    const next = (locks.get(id) ?? Promise.resolve()).then(task, task);
    locks.set(id, next.catch(() => {}));
    return next;
  };

  const terms = (r: Record_): Terms => ({
    ratePerHour: BigInt(r.ratePerHour),
    granularitySec: r.granularitySec,
    maxDurationSec: r.maxDurationSec,
  });
  const rawRunningMs = (r: Record_) =>
    r.accumulatedMs + (r.runningSince === null ? 0 : now() - r.runningSince);
  const runningMs = (r: Record_) =>
    Math.floor(Math.min(rawRunningMs(r), r.maxDurationSec * 1000));

  const describe = (r: Record_): Descriptor => ({
    v: VERSION,
    sessionId: r.id,
    network: NETWORK,
    payee: r.payee,
    operator: operator.publicKey(),
    feeBps: r.feeBps,
    feeRecipient: r.feeRecipient,
    token,
    channelWasmHash: CHANNEL_WASM_HASH,
    ratePerHour: r.ratePerHour,
    granularitySec: r.granularitySec,
    maxDurationSec: r.maxDurationSec,
    deposit: depositFor(terms(r)).toString(),
    graceSec,
    abandonSec,
    refundWaitingPeriod,
    state: r.state,
    pauseReason: r.pauseReason,
    channel: r.channel,
    runningMs: runningMs(r),
    signedIntervals: r.signedIntervals,
    signedAmount: price(terms(r), r.signedIntervals).toString(),
    settlementTx: r.settlementTx,
    settledAmount: r.settledAmount,
    createdAt: r.createdAt,
    endedAt: r.endedAt,
  });

  async function load(id: string): Promise<Record_> {
    const record = (await store.get(keyOf(id))) as Record_ | null;
    if (!record) throw new Failure("not_found", "La sesión no existe", 404);
    return record;
  }

  async function save(r: Record_, changed = false) {
    await store.put(keyOf(r.id), r);
    if (changed) options.onStateChange?.(describe(r));
  }

  async function move(r: Record_, state: State, pauseReason: PauseReason | null = null) {
    r.state = state;
    r.pauseReason = pauseReason;
    if (isFinal(state)) r.endedAt = now();
    await save(r, true);
    // Una sesión terminada ya no se revisa.
    if (isFinal(state)) await index((all) => all.filter((id) => id !== r.id));
  }

  async function pauseAt(r: Record_, ms: number, reason: PauseReason) {
    r.accumulatedMs = ms;
    r.runningSince = null;
    r.pausedAt = now();
    await move(r, "paused", reason);
  }

  function createMpp(r: Record_) {
    return Mppx.create({
      secretKey: mppSecret,
      methods: [stellar.channel({
        channel: r.channel!,
        commitmentKey: StrKey.encodeEd25519PublicKey(Buffer.from(r.commitmentKey!, "hex")),
        recipient: r.payee,
        currency: token,
        store,
        network: NETWORK,
        rpcUrl,
        checkOnChainState: options.checkOnChainState ?? true,
      })],
    });
  }

  /** La firma guardada por MPP manda: cubre una caída entre aceptarla y anotarla. */
  async function reconcile(r: Record_) {
    if (!r.channel) return;
    const latest = await getLatestCommitment({ store, channel: r.channel });
    if (!latest) return;
    const t = terms(r);
    while (r.signedIntervals < intervalCount(t) && price(t, r.signedIntervals + 1) <= latest.amount) {
      r.signedIntervals++;
    }
  }

  function freeze(r: Record_) {
    if (r.runningSince !== null) {
      r.accumulatedMs = runningMs(r);
      r.runningSince = null;
    }
  }

  async function settle(r: Record_) {
    if (isFinal(r.state)) return;
    freeze(r);
    await reconcile(r);
    if (r.state !== "closing") await move(r, "closing");
    closeTriedAt.set(r.id, now());
    try {
      if (!r.channel) return await move(r, "expired"); // nunca hubo depósito
      let info = await chain.readChannel(r.channel);
      if (info && info.balance > 0n) {
        const tx = r.signedIntervals === 0
          ? await chain.closeZero(r.channel, Buffer.from(r.zeroSignature!, "hex"))
          : await chain.closeLatest(r.channel, store);
        if (tx) r.settlementTx = tx;
        info = await chain.readChannel(r.channel);
      }
      if (!info || info.balance > 0n) return await save(r); // sigue en closing; se reintenta
      mppServers.delete(r.id);
      r.settledAmount = info.withdrawn.toString();
      await move(r, info.withdrawn > 0n ? "settled" : "refunded");
    } catch (error) {
      await save(r);
      options.onError?.(error, r.id);
    }
  }

  async function openChannel(r: Record_, body: Record<string, unknown>) {
    if (r.state !== "created") {
      if (r.commitmentKey === body.commitmentKey && !isFinal(r.state)) return;
      throw new Failure("bad_state", `La sesión está en ${r.state}`);
    }
    const { funder, commitmentKey, zeroSignature } = body as Record<string, string>;
    const t = terms(r);
    let func: xdr.HostFunction;
    let auth: xdr.SorobanAuthorizationEntry[];
    try {
      if (!StrKey.isValidContract(funder) && !StrKey.isValidEd25519PublicKey(funder)) throw 0;
      if (!/^[0-9a-f]{64}$/.test(commitmentKey) || !/^[0-9a-f]{128}$/.test(zeroSignature)) throw 0;
      func = xdr.HostFunction.fromXdr(body.func as string, "base64");
      auth = (body.auth as string[]).map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64"));
      if (func.type !== "hostFunctionTypeCreateContractV2" || auth.length !== 1) throw 0;
    } catch {
      throw new Failure("bad_request", "Mensaje de apertura inválido", 400);
    }
    // El patrocinador firma la transacción: nunca credenciales de la cuenta fuente.
    for (const entry of auth) {
      if (entry.credentials.type === "sorobanCredentialsSourceAccount") {
        throw new Failure("bad_channel", "La autorización debe ser del pagador");
      }
    }
    const preimage = func.createContractV2.contractIdPreimage;
    if (preimage.type !== "contractIdPreimageFromAddress") {
      throw new Failure("bad_channel", "Despliegue no permitido");
    }
    const expected = deployOperation({
      funder, payee: r.payee, token, wasmHash: CHANNEL_WASM_HASH,
      commitmentKey: Buffer.from(commitmentKey, "hex"), deposit: depositFor(t),
      refundWaitingPeriod, salt: Buffer.from(preimage.fromAddress.salt.toXdr()),
      operator: operator.publicKey(), feeBps: r.feeBps, feeRecipient: r.feeRecipient,
    }).body;
    if (expected.type !== "invokeHostFunction" ||
        expected.invokeHostFunctionOp.hostFunction.toXdr("base64") !== func.toXdr("base64")) {
      throw new Failure("bad_channel", "El despliegue no coincide con la sesión");
    }
    const channel = await chain.channelAddress(func);
    const sessionKey = Keypair.fromPublicKey(
      StrKey.encodeEd25519PublicKey(Buffer.from(commitmentKey, "hex")),
    );
    if (!sessionKey.verify(commitmentBytes(channel, 0n), Buffer.from(zeroSignature, "hex"))) {
      throw new Failure("bad_signature", "La firma de 0 no es válida");
    }
    // Si un intento anterior ya lo desplegó, no se envía de nuevo.
    let info = await chain.readChannel(channel).catch(() => null);
    if (!info) {
      await chain.deploy(func, auth);
      info = await chain.readChannel(channel);
    }
    if (!info || info.wasmHash !== CHANNEL_WASM_HASH || info.token !== token || info.from !== funder ||
        info.to !== r.payee || info.commitmentKey !== commitmentKey ||
        info.refundWaitingPeriod !== refundWaitingPeriod || info.balance < depositFor(t) ||
        info.withdrawn !== 0n || info.closeStarted ||
        // El pagador podría haberlo desplegado antes con otro operador o sin comisión.
        info.operator !== operator.publicKey() || info.feeBps !== r.feeBps ||
        info.feeRecipient !== r.feeRecipient) {
      throw new Failure("bad_channel", "El canal en la cadena no coincide con la sesión");
    }
    Object.assign(r, { channel, funder, commitmentKey, zeroSignature });
    await move(r, "funded");
  }

  async function control(r: Record_, body: Record<string, unknown>) {
    const action = body.action as Action;
    const seq = body.seq as number;
    const signature = String(body.signature);
    if (!["start", "pause", "resume", "stop"].includes(action) || !Number.isSafeInteger(seq)) {
      throw new Failure("bad_request", "Control inválido", 400);
    }
    const valid = r.commitmentKey && /^[0-9a-f]{128}$/.test(signature) &&
      Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(r.commitmentKey, "hex")))
        .verify(controlBytes(r.id, action, seq), Buffer.from(signature, "hex"));
    if (!valid) throw new Failure("bad_signature", "Firma de control inválida", 401);
    if (action === "stop" && (r.state === "closing" || isFinal(r.state))) return;
    if (seq <= r.seq) throw new Failure("bad_seq", "seq repetido o menor");
    r.seq = seq;
    if (action === "stop") return settle(r);
    if (action === "start" && r.state === "funded") {
      r.runningSince = now();
      return move(r, "running");
    }
    if (action === "pause" && r.state === "running") return pauseAt(r, runningMs(r), "payer");
    if (action === "resume" && r.state === "paused") {
      if (r.pauseReason === "payee") throw new Failure("bad_state", "La pausó el cobrador");
      return resume(r);
    }
    throw new Failure("bad_state", `No se puede ${action} en ${r.state}`);
  }

  async function resume(r: Record_) {
    if (Math.floor(r.accumulatedMs / (r.granularitySec * 1000)) > r.signedIntervals) {
      throw new Failure("bad_state", "Falta la firma del último intervalo");
    }
    r.runningSince = now();
    r.pausedAt = null;
    await move(r, "running");
  }

  async function heartbeat(r: Record_, request: Request): Promise<Response> {
    if (r.state !== "running" && r.state !== "paused") {
      throw new Failure("bad_state", `La sesión está en ${r.state}`);
    }
    const t = terms(r);
    const k = r.signedIntervals + 1;
    const dueInMs = k * r.granularitySec * 1000 - runningMs(r);
    if (k > intervalCount(t) || dueInMs > 0) {
      throw new Failure("not_due", "No hay latido pendiente", 409, { dueInMs: Math.max(0, dueInMs) });
    }
    const amount = price(t, k);
    const authorization = request.headers.get("authorization");
    if (authorization) {
      let signed: unknown;
      try {
        const encoded = authorization.replace(/^Payment\s+/i, "");
        signed = JSON.parse(Buffer.from(encoded, "base64url").toString()).payload;
      } catch {
        throw new Failure("bad_request", "Credencial ilegible", 400);
      }
      const payload = signed as { amount?: string; action?: string };
      // MPP aceptaría más de lo pedido; el protocolo exige exactamente price(k).
      if (payload?.amount !== amount.toString() || (payload.action ?? "voucher") !== "voucher") {
        throw new Failure("bad_amount", `El latido ${k} debe firmar ${amount}`);
      }
    }
    let mpp = mppServers.get(r.id);
    if (!mpp) mppServers.set(r.id, (mpp = createMpp(r)));
    const result = await mpp.channel({
      amount: formatUnits(amount - price(t, k - 1)),
      channel: r.channel!,
    })(request);
    if (result.status === 402) return result.challenge as Response;
    r.signedIntervals = k;
    if (k === intervalCount(t)) await settle(r); // depósito agotado
    else await save(r);
    return result.withReceipt(Response.json(describe(r)));
  }

  async function advance(id: string) {
    const r = await load(id);
    if (isFinal(r.state)) return;
    const time = now();
    if (r.state === "created") {
      if (time - r.createdAt > createTtlMs) await move(r, "expired");
      return;
    }
    if (r.state === "closing") {
      if (time - (closeTriedAt.get(id) ?? 0) >= RETRY_CLOSE_MS) await settle(r);
      return;
    }
    if (time - (chainCheckedAt.get(id) ?? 0) >= chainCheckSec * 1000) {
      chainCheckedAt.set(id, time);
      const info = await chain.readChannel(r.channel!);
      if (info && (info.closeStarted || info.balance === 0n)) return settle(r);
    }
    if (r.state === "running") {
      const k = r.signedIntervals + 1;
      const boundary = k * r.granularitySec * 1000;
      if (rawRunningMs(r) - boundary >= graceSec * 1000) {
        if (k >= intervalCount(terms(r))) return settle(r); // agotado sin la última firma
        await pauseAt(r, boundary, "missed_heartbeat");
      }
    } else if (
      r.state === "paused" &&
      (r.pauseReason === "missed_heartbeat" || r.pauseReason === "server_restart") &&
      time - r.pausedAt! >= abandonSec * 1000
    ) {
      await settle(r);
    }
  }

  const ids = async () => ((await store.get(INDEX)) as string[] | null) ?? [];
  const index = (change: (all: string[]) => string[]) => store.update(INDEX, (current) => ({
    op: "set", value: change((current as string[] | null) ?? []), result: undefined,
  }));

  async function tick() {
    for (const id of await ids()) {
      await locked(id, () => advance(id)).catch((error) => options.onError?.(error, id));
    }
  }

  /** Tras un reinicio: el tiempo no firmado se pierde a favor del pagador. */
  async function recover() {
    for (const id of await ids()) {
      await locked(id, async () => {
        const r = await load(id);
        await reconcile(r);
        if (r.state === "running") {
          await pauseAt(r, r.signedIntervals * r.granularitySec * 1000, "server_restart");
        } else if (r.state === "paused") {
          r.pausedAt = now();
          await save(r);
        }
      });
    }
  }

  async function route(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    const match = path.startsWith(`${basePath}/s/`)
      ? /^([A-Za-z0-9_-]{22})(?:\/(channel|control|heartbeat))?$/.exec(path.slice(basePath.length + 3))
      : null;
    if (!match) throw new Failure("not_found", "Ruta desconocida", 404);
    const [, id, part] = match;
    if (request.method === "GET" && !part) return Response.json(describe(await load(id)));
    if (request.method !== "POST" || !part) throw new Failure("bad_request", "Método no permitido", 405);
    if (part === "heartbeat") {
      return locked(id, async () => heartbeat(await load(id), request));
    }
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (body?.v !== VERSION) throw new Failure("bad_version", "Versión desconocida", 400);
    return locked(id, async () => {
      const r = await load(id);
      if (part === "channel") await openChannel(r, body);
      else await control(r, body);
      return Response.json(describe(r));
    });
  }

  /** Manejador estándar Request -> Response: sirve en Node, Vercel, Hono, etc. */
  async function handle(request: Request): Promise<Response> {
    let response: Response;
    if (request.method === "OPTIONS") {
      response = new Response(null, { status: 204 });
    } else {
      try {
        response = await route(request);
      } catch (error) {
        if (!(error instanceof Failure)) options.onError?.(error, "");
        const failure = error instanceof Failure
          ? error
          : new Failure("bad_request", "Error interno", 500);
        response = Response.json(
          { v: VERSION, error: failure.code, message: failure.message, ...failure.extra },
          { status: failure.status },
        );
      }
    }
    const headers = new Headers(response.headers);
    headers.set("access-control-allow-origin", corsOrigin);
    headers.set("access-control-allow-headers", "authorization, content-type");
    headers.set("access-control-expose-headers", "www-authenticate, payment-receipt");
    return new Response(response.body, { status: response.status, headers });
  }

  return {
    handle,
    tick,
    recover,
    async start(intervalMs = 1000) {
      await recover();
      let busy = false;
      timer = setInterval(() => {
        if (busy) return;
        busy = true;
        void tick().finally(() => (busy = false));
      }, intervalMs);
    },
    stop() {
      clearInterval(timer);
    },
    async createSession(input: CreateSession) {
      const t: Terms = {
        ratePerHour: parseUnits(input.ratePerHour),
        granularitySec: input.granularitySec,
        maxDurationSec: input.maxDurationSec,
      };
      validateTerms(t);
      if (!options.operator && input.payee !== operator.publicKey()) {
        throw new Error("payee debe ser la cuenta cuya llave tiene el servidor");
      }
      await chain.checkPayee(input.payee, token);
      const id = randomBytes(16).toString("base64url");
      const record: Record_ = {
        id, state: "created", pauseReason: null, ratePerHour: t.ratePerHour.toString(),
        granularitySec: t.granularitySec, maxDurationSec: t.maxDurationSec, createdAt: now(),
        channel: null, funder: null, commitmentKey: null, zeroSignature: null,
        accumulatedMs: 0, runningSince: null, pausedAt: null, signedIntervals: 0, seq: 0,
        settlementTx: null, payee: input.payee, feeBps, feeRecipient, settledAmount: null, endedAt: null,
      };
      await store.put(keyOf(id), record);
      await index((all) => [...all, id]);
      return { id, url: `${baseUrl}/s/${id}` };
    },
    /** Controles del cobrador, sin pasar por HTTP. */
    get: async (id: string) => describe(await load(id)),
    pause: (id: string) => locked(id, async () => {
      const r = await load(id);
      if (r.state !== "running") throw new Failure("bad_state", `La sesión está en ${r.state}`);
      await pauseAt(r, runningMs(r), "payee");
      return describe(r);
    }),
    resume: (id: string) => locked(id, async () => {
      const r = await load(id);
      if (r.state !== "paused") throw new Failure("bad_state", `La sesión está en ${r.state}`);
      if (r.pauseReason !== "payee") throw new Failure("bad_state", "La pausó el pagador o le falta una firma");
      await resume(r);
      return describe(r);
    }),
    close: (id: string) => locked(id, async () => {
      const r = await load(id);
      await settle(r);
      return describe(r);
    }),
  };
}

export type Meter = ReturnType<typeof createMeter>;
