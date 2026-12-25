// Solo lo que usa db.ts, para no sumar @types/pg.
declare module "pg" {
  interface Queryable {
    query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
  }
  class Pool implements Queryable {
    constructor(options: { connectionString: string; ssl?: { ca: string; rejectUnauthorized: boolean } });
    query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
    connect(): Promise<Queryable & { release(): void }>;
    end(): Promise<void>;
  }
  const pg: { Pool: typeof Pool };
  export default pg;
}
