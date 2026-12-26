// Lo que cambia en cada sesión: se anota el monto al cerrar y se avisa al integrador.
// Los cambios llegan del medidor y, por si un reinicio se comió alguno, de un repaso periódico.
// La cola de avisos está en la base: sobrevive a reinicios y entrega al menos una vez.
import { randomBytes } from "node:crypto";
import { feeOf, isFinal, type Descriptor } from "@maria-protocol/protocol";
import type { Meter } from "@maria-protocol/server";
import type { Db } from "./db.ts";
import { unseal, type seal } from "./secrets.ts";
import { toView, type SessionView } from "./sessions.ts";
import { signature, type Post } from "./webhooks.ts";

/** Segundos hasta cada reintento; después del último se da por fallido. */
export const RETRY_SEC = [10, 60, 300, 1800, 7200, 43200];

export function createEvents(options: {
  db: Db; meter: Meter; origin: string; master: Buffer; post: Post; now?: () => number;
  onError?: (error: unknown) => void;
}) {
  const { db, meter, origin, master, post, now = Date.now, onError = console.error } = options;
  const queues = new Map<string, Promise<void>>();

  async function emit(sql: Pick<Db, "query">, projectId: string, type: string, session: SessionView) {
    const [project] = await sql.query<{ url: string | null }>(
      "select webhook_url as url from projects where id = $1", [projectId]);
    if (!project?.url) return;
    const id = `evt_${randomBytes(16).toString("base64url")}`;
    const at = new Date(now());
    const payload = JSON.stringify({ id, type, createdAt: at.toISOString(), data: { projectId, session } });
    await sql.query(
      `insert into webhook_events (id, project_id, session_id, type, payload, created_at, next_attempt_at)
       values ($1, $2, $3, $4, $5, $6, $6)`, [id, projectId, session.id, type, payload, at]);
  }

  /** Anota el estado si cambió; una sesión terminada no vuelve atrás. */
  async function record(d: Descriptor) {
    await db.tx(async (sql) => {
      const total = BigInt(d.settledAmount ?? "0");
      const [row] = await sql.query<{ name: string; project_id: string | null }>(
        `update meter_sessions set last_state = $2, gross = $3, fee = $4, ended_at = $5
         where id = $1 and last_state <> $2 and last_state not in ('settled', 'refunded', 'expired')
         returning name, project_id`,
        [d.sessionId, d.state,
          isFinal(d.state) ? total.toString() : null,
          isFinal(d.state) ? feeOf(total, d.feeBps).toString() : null,
          d.endedAt === null ? null : new Date(d.endedAt)]);
      if (row?.project_id) {
        await emit(sql, row.project_id, `session.${d.state}`, toView(origin, { id: d.sessionId, name: row.name }, d));
      }
    });
  }

  /** Los cambios de una misma sesión se anotan en orden. */
  function changed(d: Descriptor) {
    const next = (queues.get(d.sessionId) ?? Promise.resolve()).then(() => record(d)).catch(onError);
    queues.set(d.sessionId, next);
    void next.then(() => queues.get(d.sessionId) === next && queues.delete(d.sessionId));
    return next;
  }

  async function sweep() {
    const open = await db.query<{ id: string; last_state: string }>(
      "select id, last_state from meter_sessions where last_state not in ('settled', 'refunded', 'expired')");
    for (const row of open) {
      await meter.get(row.id).then((d) => (d.state === row.last_state ? undefined : changed(d))).catch(onError);
    }
  }

  async function deliver() {
    // Se apartan por un minuto: si el proceso muere enviando, vuelven a salir.
    const due = await db.query<{ id: string; project_id: string; payload: string; attempts: number }>(
      `update webhook_events set next_attempt_at = $2 where id in (
         select id from webhook_events where next_attempt_at <= $1 order by next_attempt_at limit 20
         for update skip locked)
       returning id, project_id, payload, attempts`, [new Date(now()), new Date(now() + 60_000)]);
    await Promise.all(due.map(async (event) => {
      const [project] = await db.query<{ url: string | null; secret: ReturnType<typeof seal> | null }>(
        "select webhook_url as url, webhook_secret as secret from projects where id = $1", [event.project_id]);
      let status: number | null = null;
      let failure: string | null = null;
      try {
        if (!project?.url || !project.secret) throw new Error("The project no longer has a webhook");
        const secret = unseal(master, `webhook:${event.project_id}`, project.secret);
        const timestamp = Math.floor(now() / 1000);
        status = await post(project.url, {
          "content-type": "application/json", "user-agent": "time-meter-webhooks",
          "time-meter-event": event.id, "time-meter-signature": signature(secret, timestamp, event.payload),
        }, event.payload);
        if (status < 200 || status > 299) failure = `Answered ${status}`;
      } catch (error) {
        failure = (error as Error).message.slice(0, 200);
      }
      const attempts = event.attempts + 1;
      const retry = failure && project?.url ? RETRY_SEC[attempts - 1] : undefined;
      await db.query(
        `update webhook_events set attempts = $2, last_status = $3, last_error = $4,
           delivered_at = $5, next_attempt_at = $6 where id = $1`,
        [event.id, attempts, status, failure, failure ? null : new Date(now()),
          retry === undefined ? null : new Date(now() + retry * 1000)]);
    }));
  }

  let timer: ReturnType<typeof setInterval> | undefined;
  let ticks = 0;
  let busy = false;
  return {
    changed,
    sweep,
    deliver,
    emit: (projectId: string, type: string, session: SessionView) => emit(db, projectId, type, session),
    start(intervalMs = 2000) {
      void sweep().catch(onError);
      timer = setInterval(() => {
        if (busy) return;
        busy = true;
        void (++ticks % 15 ? Promise.resolve() : sweep()).then(deliver).catch(onError).finally(() => (busy = false));
      }, intervalMs);
    },
    stop: () => clearInterval(timer),
  };
}
export type Events = ReturnType<typeof createEvents>;
