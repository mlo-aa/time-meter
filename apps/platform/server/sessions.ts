// Las sesiones de cada cobrador. El dinero y el reloj los lleva @maria-protocol/server;
// acá están los permisos, los nombres y lo que se muestra.
import { feeOf, formatUnits, isFinal, parseUnits, validateTerms, type Descriptor } from "@maria-protocol/protocol";
import type { Meter } from "@maria-protocol/server";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";

export interface SessionView {
  id: string;
  name: string;
  url: string;
  state: Descriptor["state"];
  pauseReason: Descriptor["pauseReason"];
  payee: string;
  ratePerHour: string;
  deposit: string;
  feeBps: number;
  maxDurationSec: number;
  granularitySec: number;
  runningMs: number;
  /** Completed intervals that were charged (or signed, while it runs). Partial ones are free. */
  intervals: number;
  /** Unidades base: lo firmado mientras corre; lo cobrado al terminar. */
  total: string;
  fee: string;
  net: string;
  /** Lo que volvió al pagador; `null` mientras no termine o si nunca apartó. */
  returned: string | null;
  tx: string | null;
  createdAt: number;
  endedAt: number | null;
}

interface Row {
  id: string;
  name: string;
}

/** Quién mira: la cuenta, y si es por un proyecto, cuál. Sin proyecto son los cobros de /app. */
export interface Scope {
  accountId: string;
  projectId: string | null;
}

export function toView(origin: string, row: Row, d: Descriptor): SessionView {
  const total = BigInt(d.settledAmount ?? d.signedAmount);
  const fee = feeOf(total, d.feeBps);
  return {
    id: row.id, name: row.name, url: `${origin}/s/${row.id}`, state: d.state, pauseReason: d.pauseReason,
    payee: d.payee, ratePerHour: d.ratePerHour, deposit: d.deposit, feeBps: d.feeBps,
    maxDurationSec: d.maxDurationSec, granularitySec: d.granularitySec, runningMs: d.runningMs,
    // Nothing charged means no interval counts, even if the payer recovered a signed session on their own.
    intervals: total === 0n ? 0 : d.signedIntervals,
    total: total.toString(), fee: fee.toString(), net: (total - fee).toString(),
    returned: isFinal(d.state) && d.channel ? (BigInt(d.deposit) - total).toString() : null,
    tx: d.settlementTx, createdAt: d.createdAt, endedAt: d.endedAt,
  };
}

const invalid = (message: string) => new HttpError(400, "dato_invalido", message);
const ACTIONS = ["pause", "resume", "close"] as const;

export function createSessions(db: Db, meter: Meter, origin: string) {
  const view = async (row: Row) => toView(origin, row, await meter.get(row.id));
  // Todo filtra por cuenta y por proyecto: lo ajeno responde "no existe".
  const WHERE = "account_id = $1 and project_id is not distinct from $2::uuid";
  async function own(scope: Scope, id: string) {
    const [row] = await db.query<Row>(
      `select id, name from meter_sessions where ${WHERE} and id = $3`, [scope.accountId, scope.projectId, id]);
    if (!row) throw new HttpError(404, "no_existe", "Not found");
    return row;
  }
  const list = async (scope: Scope, limit = 200) => Promise.all((await db.query<Row>(
    `select id, name from meter_sessions where ${WHERE} order by created_at desc limit $3`,
    [scope.accountId, scope.projectId, limit])).map(view));

  return {
    list,
    get: async (scope: Scope, id: string) => view(await own(scope, id)),

    async create(scope: Scope, payee: string,
      input: { name?: unknown; rate?: unknown; minutes?: unknown; granularitySec?: unknown }) {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (name.length < 1 || name.length > 60) throw invalid("The name must be 1 to 60 characters");
      const rate = String(input.rate).replace(",", ".");
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(rate) || parseUnits(rate) === 0n) {
        throw invalid("The rate must be a number greater than 0, with up to 2 decimals");
      }
      const { minutes, granularitySec } = input;
      if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 480) {
        throw invalid("The maximum duration must be 1 to 480 minutes");
      }
      if (granularitySec !== 10 && granularitySec !== 60) throw invalid("Interval not allowed");
      const terms = { ratePerHour: parseUnits(rate), granularitySec, maxDurationSec: minutes * 60 };
      try {
        validateTerms(terms);
      } catch (error) {
        throw invalid((error as Error).message);
      }
      // Quién cobra lo decide el servidor (la cuenta o el proyecto), nunca este pedido.
      const { id } = await meter.createSession({
        payee, ratePerHour: rate, granularitySec, maxDurationSec: terms.maxDurationSec,
      }).catch(() => {
        throw new HttpError(409, "wallet_sin_usdc",
          "We could not verify that your wallet can receive USDC. If you use a G… account, add a USDC trustline and try again.");
      });
      await db.query("insert into meter_sessions (id, account_id, project_id, name) values ($1, $2, $3, $4)",
        [id, scope.accountId, scope.projectId, name]);
      return view({ id, name });
    },

    /** `close` corta y cobra; en una sesión sin abrir, desactiva el link. */
    async act(scope: Scope, id: string, action: string) {
      const row = await own(scope, id);
      if (!ACTIONS.includes(action as never)) throw new HttpError(404, "no_existe", "Unknown action");
      try {
        await meter[action as (typeof ACTIONS)[number]](id);
      } catch (error) {
        const failure = error as { code?: string; message: string };
        if (failure.code === "bad_state") throw new HttpError(409, failure.code, failure.message);
        throw error;
      }
      return view(row);
    },

    /** Lo que ve quien tiene el link: el nombre. Lo demás lo da la API del medidor. */
    async info(id: string) {
      const [row] = await db.query<Row>("select id, name from meter_sessions where id = $1", [id]);
      if (!row) throw new HttpError(404, "no_existe", "Not found");
      return view(row);
    },

    async csv(scope: Scope) {
      // Comillas siempre; un apóstrofo evita que una planilla ejecute el texto como fórmula.
      const cell = (value: unknown) => {
        const text = String(value ?? "");
        return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
      };
      const usdc = (units: string | null) => (units === null ? "" : formatUnits(BigInt(units)));
      const rows = (await list(scope)).filter((s) => isFinal(s.state)).map((s) => [
        s.name, new Date(s.createdAt).toISOString(), s.state, Math.floor(s.runningMs / 1000),
        usdc(s.total), usdc(s.fee), usdc(s.net), usdc(s.returned), s.tx,
      ]);
      const header = ["name", "created", "status", "seconds", "total_usdc", "fee_usdc",
        "payee_usdc", "returned_usdc", "transaction"];
      return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
    },
  };
}
export type Sessions = ReturnType<typeof createSessions>;
