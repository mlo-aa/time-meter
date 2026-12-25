// Postgres en producción; en desarrollo y pruebas, PGlite (Postgres embebido).
import { readFileSync, readdirSync, mkdirSync } from "node:fs";

export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Varias sentencias sin parámetros. */
  exec(script: string): Promise<void>;
}
export interface Db extends Sql {
  tx<T>(task: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Parámetros de la URL que, en `pg`, pisan la opción `ssl`. */
const SSL_PARAMS = ["sslmode", "sslrootcert", "sslcert", "sslkey", "ssl", "uselibpqcompat"];

/**
 * Sin certificado, la URL manda tal cual. Con `DATABASE_CA_CERT` (PEM o ruta a un archivo) se
 * comprueban la cadena y el nombre del servidor, diga lo que diga el `sslmode` de la URL.
 */
export function poolOptions(databaseUrl: string, caCert?: string) {
  if (!caCert?.trim()) return { connectionString: databaseUrl };
  const ca = caCert.includes("-----BEGIN")
    ? caCert.replaceAll("\\n", "\n")
    : readFileSync(caCert.trim(), "utf8");
  const url = new URL(databaseUrl);
  for (const name of SSL_PARAMS) url.searchParams.delete(name);
  return { connectionString: url.href, ssl: { ca, rejectUnauthorized: true } };
}

export async function openDb(options: { databaseUrl?: string; databaseCaCert?: string; dataDir?: string }): Promise<Db> {
  if (options.databaseUrl) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool(poolOptions(options.databaseUrl, options.databaseCaCert));
    const wrap = (on: Pick<InstanceType<typeof pg.Pool>, "query">): Sql => ({
      query: async <T>(text: string, params?: unknown[]) => (await on.query(text, params)).rows as T[],
      exec: async (script) => void (await on.query(script)),
    });
    return {
      ...wrap(pool),
      async tx(task) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await task(wrap(client));
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  if (options.dataDir) mkdirSync(options.dataDir, { recursive: true });
  const lite = await PGlite.create(options.dataDir);
  const wrap = (on: Pick<typeof lite, "query" | "exec">): Sql => ({
    query: async <T>(text: string, params?: unknown[]) => (await on.query(text, params)).rows as T[],
    exec: async (script) => void (await on.exec(script)),
  });
  return {
    ...wrap(lite),
    tx: (task) => lite.transaction((tx) => task(wrap(tx))) as never,
    close: () => lite.close(),
  };
}

/** Aplica en orden las migraciones que falten, todo en una transacción. */
export async function migrate(db: Db): Promise<string[]> {
  const dir = new URL("migrations/", import.meta.url);
  return db.tx(async (sql) => {
    await sql.query("select pg_advisory_xact_lock(7481)");
    await sql.exec("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    const done = new Set((await sql.query<{ name: string }>("select name from schema_migrations")).map((r) => r.name));
    const pending = readdirSync(dir).filter((f) => f.endsWith(".sql") && !done.has(f)).sort();
    for (const name of pending) {
      await sql.exec(readFileSync(new URL(name, dir), "utf8"));
      await sql.query("insert into schema_migrations (name) values ($1)", [name]);
    }
    return pending;
  });
}
