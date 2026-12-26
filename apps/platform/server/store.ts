// El almacén del medidor sobre Postgres: sobrevive a reinicios y `update` es atómico.
import { Store } from "@maria-protocol/server";
import type { Db, Sql } from "./db.ts";

export function dbStore(db: Db): Store.AtomicStore {
  const read = async (sql: Sql, key: string) =>
    (await sql.query<{ value: unknown }>("select value from kv where key = $1", [key]))[0]?.value ?? null;
  const write = (sql: Sql, key: string, value: unknown) => sql.query(
    "insert into kv (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value",
    [key, JSON.stringify(value)]);
  const remove = (sql: Sql, key: string) => sql.query("delete from kv where key = $1", [key]);
  return Store.from({
    get: async (key: string) => await read(db, key) as never,
    put: async (key: string, value: unknown) => void await write(db, key, value),
    delete: async (key: string) => void await remove(db, key),
    update: (key: string, change: (current: never) => Store.Change<unknown, unknown>) => db.tx(async (sql) => {
      // También cuando la fila todavía no existe.
      await sql.query("select pg_advisory_xact_lock(hashtext($1))", [key]);
      const next = change(await read(sql, key) as never);
      if (next.op === "set") await write(sql, key, next.value);
      if (next.op === "delete") await remove(sql, key);
      return next.result;
    }),
  } as never) as Store.AtomicStore;
}
