// Las sesiones de cada cobrador. El dinero y el reloj los lleva @time-meter/server;
// acá están los permisos, los nombres y lo que se muestra.
import { feeOf, formatUnits, isFinal, parseUnits, validateTerms, type Descriptor } from "@time-meter/protocol";
import type { Meter } from "@time-meter/server";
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
    if (!row) throw new HttpError(404, "no_existe", "No existe");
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
      if (name.length < 1 || name.length > 60) throw invalid("El nombre va de 1 a 60 letras");
      const rate = String(input.rate).replace(",", ".");
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(rate) || parseUnits(rate) === 0n) {
        throw invalid("La tarifa debe ser un número mayor que 0, con hasta 2 decimales");
      }
      const { minutes, granularitySec } = input;
      if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > 480) {
        throw invalid("La duración máxima va de 1 a 480 minutos");
      }
      if (granularitySec !== 10 && granularitySec !== 60) throw invalid("Intervalo no permitido");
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
          "No pudimos comprobar que tu wallet pueda recibir USDC. Si usás una cuenta G…, agregá USDC en tu wallet y probá de nuevo.");
      });
      await db.query("insert into meter_sessions (id, account_id, project_id, name) values ($1, $2, $3, $4)",
        [id, scope.accountId, scope.projectId, name]);
      return view({ id, name });
    },

    /** `close` corta y cobra; en una sesión sin abrir, desactiva el link. */
    async act(scope: Scope, id: string, action: string) {
      const row = await own(scope, id);
      if (!ACTIONS.includes(action as never)) throw new HttpError(404, "no_existe", "Acción desconocida");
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
      if (!row) throw new HttpError(404, "no_existe", "No existe");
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
      const header = ["nombre", "creada", "estado", "segundos", "total_usdc", "comision_usdc",
        "cobrador_usdc", "devuelto_usdc", "transaccion"];
      return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
    },
  };
}
export type Sessions = ReturnType<typeof createSessions>;
