// Volumen y comisiones de toda la plataforma. Solo montos agregados, sin datos de cada cuenta.
import type { Db } from "./db.ts";

export interface Totals {
  sessions: number;
  charged: number;
  volume: string;
  fees: string;
}
const TOTALS = `count(*)::int as sessions, count(*) filter (where last_state = 'settled')::int as charged,
  coalesce(sum(gross), 0)::text as volume, coalesce(sum(fee), 0)::text as fees`;

export async function adminSummary(db: Db) {
  const [total] = await db.query<Totals>(`select ${TOTALS} from meter_sessions`);
  const sources = await db.query<Totals & { source: string }>(
    `select case when project_id is null then 'app' else 'api' end as source, ${TOTALS}
     from meter_sessions group by 1 order by 1`);
  const days = await db.query<Totals & { day: string }>(
    `select to_char(ended_at at time zone 'UTC', 'YYYY-MM-DD') as day, ${TOTALS} from meter_sessions
     where ended_at > now() - interval '30 days' and last_state = 'settled' group by 1 order by 1 desc`);
  return { total, sources, days };
}
