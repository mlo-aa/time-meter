// Proyectos y API keys. Toda consulta filtra por la cuenta dueña: lo ajeno responde "no existe".
import { randomBytes } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import { sha256 } from "./auth.ts";
import type { Db } from "./db.ts";
import { seal } from "./secrets.ts";
import { webhookUrl } from "./webhooks.ts";
import { HttpError } from "./errors.ts";

const missing = () => new HttpError(404, "no_existe", "Not found");
const uuid = (value: string) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) throw missing();
  return value;
};

export function createProjects(db: Db, secrets: { master: Buffer; local: boolean }) {
  async function own(accountId: string, projectId: string) {
    const [row] = await db.query<{ id: string; name: string; payee: string; webhookUrl: string | null }>(
      `select id, name, payee, webhook_url as "webhookUrl" from projects where id = $1 and account_id = $2`,
      [uuid(projectId), accountId]);
    if (!row) throw missing();
    return row;
  }
  return {
    get: own,
    list: (accountId: string) =>
      db.query("select id, name, payee from projects where account_id = $1 order by created_at", [accountId]),
    async create(accountId: string, input: { name?: unknown; payee?: unknown }) {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      const payee = String(input.payee);
      if (name.length < 1 || name.length > 80) throw new HttpError(400, "nombre_invalido", "The name must be 1 to 80 characters");
      if (!StrKey.isValidEd25519PublicKey(payee) && !StrKey.isValidContract(payee)) {
        throw new HttpError(400, "direccion_invalida", "The payee address is not a Stellar address");
      }
      const [row] = await db.query<{ id: string; name: string; payee: string }>(
        "insert into projects (account_id, name, payee) values ($1, $2, $3) returning id, name, payee",
        [accountId, name, payee]);
      return row;
    },
    async keys(accountId: string, projectId: string) {
      await own(accountId, projectId);
      return db.query(
        "select id, prefix, created_at, last_used_at, revoked_at from api_keys where project_id = $1 order by created_at",
        [projectId]);
    },
    /** La llave completa solo existe en esta respuesta: se guarda su hash. */
    async createKey(accountId: string, projectId: string) {
      await own(accountId, projectId);
      const key = `tm_test_${randomBytes(32).toString("base64url")}`;
      const [row] = await db.query<{ id: string }>(
        "insert into api_keys (project_id, prefix, key_hash) values ($1, $2, $3) returning id",
        [projectId, key.slice(0, 14), sha256(key).toString("hex")]);
      return { id: row.id, key };
    },
    async revokeKey(accountId: string, projectId: string, keyId: string) {
      await own(accountId, projectId);
      const rows = await db.query(
        "update api_keys set revoked_at = coalesce(revoked_at, now()) where id = $1 and project_id = $2 returning id",
        [uuid(keyId), projectId]);
      if (!rows.length) throw missing();
    },
    /** Guarda la URL con un secreto nuevo, que se muestra solo en esta respuesta. */
    async setWebhook(accountId: string, projectId: string, input: { url?: unknown }) {
      await own(accountId, projectId);
      const url = webhookUrl(input.url, secrets.local);
      const secret = `whsec_${randomBytes(32).toString("base64url")}`;
      await db.query("update projects set webhook_url = $2, webhook_secret = $3::jsonb where id = $1",
        [projectId, url, JSON.stringify(seal(secrets.master, `webhook:${projectId}`, secret))]);
      return { url, secret };
    },
    async removeWebhook(accountId: string, projectId: string) {
      await own(accountId, projectId);
      await db.query("update projects set webhook_url = null, webhook_secret = null where id = $1", [projectId]);
      await db.query("update webhook_events set next_attempt_at = null where project_id = $1", [projectId]);
    },
    async income(accountId: string, projectId: string) {
      await own(accountId, projectId);
      const [row] = await db.query<{ charged: number; volume: string; fees: string; net: string }>(
        `select count(*) filter (where last_state = 'settled')::int as charged,
           coalesce(sum(gross), 0)::text as volume, coalesce(sum(fee), 0)::text as fees,
           coalesce(sum(gross - fee), 0)::text as net
         from meter_sessions where project_id = $1`, [projectId]);
      return row;
    },
    async deliveries(accountId: string, projectId: string) {
      await own(accountId, projectId);
      return db.query(
        `select id, type, session_id as "sessionId", created_at as "createdAt", attempts,
           delivered_at as "deliveredAt", next_attempt_at as "nextAttemptAt",
           last_status as "status", last_error as "error"
         from webhook_events where project_id = $1 order by created_at desc limit 50`, [projectId]);
    },
    async authenticate(key: string) {
      const [row] = await db.query<{ project_id: string; account_id: string; payee: string }>(
        `update api_keys k set last_used_at = now() from projects p
         where k.key_hash = $1 and k.revoked_at is null and p.id = k.project_id
         returning k.project_id, p.account_id, p.payee`, [sha256(key).toString("hex")]);
      return row ? { projectId: row.project_id, accountId: row.account_id, payee: row.payee } : null;
    },
  };
}
