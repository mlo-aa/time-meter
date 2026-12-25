// API del navegador (/api/*): cookie de sesión y mismo origen.
// API de integradores (/api/v1/*): llave de proyecto, sin cookies. Límites y auditoría en las dos.
import { adminSummary } from "./admin.ts";
import { createAuth, SESSION_SEC, type Account } from "./auth.ts";
import type { WalletPasskeys } from "./chain.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import type { Events } from "./events.ts";
import { HttpError } from "./errors.ts";
import { createProjects } from "./projects.ts";
import { rateLimit } from "./ratelimit.ts";
import type { Sessions } from "./sessions.ts";
import type { Wallets } from "./wallets.ts";

const COOKIE = "tm_session";

export function createApi(options: {
  db: Db; config: Config; passkeys: WalletPasskeys; sessions: Sessions; wallets: Wallets; events: Pick<Events, "emit">; master: Buffer; relay?: typeof fetch; onError?: (error: unknown) => void;
}) {
  const { db, config, sessions, events, relay = fetch } = options;
  const auth = createAuth(db, config, options.passkeys);
  const local = ["localhost", "127.0.0.1"].includes(new URL(config.origin).hostname);
  const projects = createProjects(db, { master: options.master, local });
  const allow = rateLimit();
  const secure = config.origin.startsWith("https:") ? "; Secure" : "";
  const cookie = (value: string, maxAge: number) =>
    `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;

  const audit = (ip: string, account: string | null, action: string, target: string | null = null) =>
    db.query("insert into audit_log (account_id, action, target, ip) values ($1, $2, $3, $4)",
      [account, action, target, ip]);

  const tooMany = () => new HttpError(429, "demasiados_pedidos", "Too many requests; wait a minute");
  const json = async (request: Request) => {
    const text = await request.text();
    try {
      const value = JSON.parse(text || "{}");
      if (value && typeof value === "object" && !Array.isArray(value)) return value;
    } catch {}
    throw new HttpError(400, "json_invalido", "The request is not valid JSON");
  };

  /** /api/v1: la llave decide el proyecto; nada de lo que mande el pedido puede cambiarlo. */
  async function v1(request: Request, ip: string, pathname: string): Promise<Response> {
    if (!allow(`v1ip:${ip}`, 300)) throw tooMany();
    const key = /^Bearer (tm_test_[A-Za-z0-9_-]{43})$/.exec(request.headers.get("authorization") ?? "")?.[1];
    const caller = key ? await projects.authenticate(key) : null;
    if (!caller) throw new HttpError(401, "llave_invalida", "A valid API key is required");
    if (!allow(`v1:${caller.projectId}`, 120)) throw tooMany();
    const method = request.method;
    if (pathname === "/api/v1/sessions") {
      if (method === "GET") return Response.json({ data: await sessions.list(caller, 100) });
      if (method === "POST") {
        const created = await sessions.create(caller, caller.payee, await json(request));
        await events.emit(caller.projectId, "session.created", created);
        await audit(ip, caller.accountId, "api_sesion_creada", created.id);
        return Response.json(created, { status: 201 });
      }
    }
    const one = /^\/api\/v1\/sessions\/([A-Za-z0-9_-]{22})(?:\/(pause|resume|close))?$/.exec(pathname);
    if (one) {
      const [, id, action] = one;
      if (method === "GET" && !action) return Response.json(await sessions.get(caller, id));
      if (method === "POST" && action) {
        const after = await sessions.act(caller, id, action);
        await audit(ip, caller.accountId, `api_sesion_${action}`, id);
        return Response.json(after);
      }
    }
    throw new HttpError(404, "no_existe", "Ruta desconocida");
  }

  async function route(request: Request, ip: string): Promise<Response> {
    const { pathname } = new URL(request.url);
    const method = request.method;
    if (pathname.startsWith("/api/v1/")) return v1(request, ip, pathname);
    // Una cookie solo vale desde nuestras páginas (CSRF).
    if (method !== "GET" && request.headers.get("origin") !== config.origin) {
      throw new HttpError(403, "origen", "Pedido desde otro origen");
    }
    const signingIn = pathname.startsWith("/api/auth/");
    // Las pantallas se refrescan solas y varias personas pueden compartir IP: leer tiene más margen.
    const [bucket, max] = signingIn ? ["auth", 20] as const : method === "GET" ? ["read", 600] as const : ["api", 120] as const;
    if (!allow(`${bucket}:${ip}`, max)) {
      throw new HttpError(429, "demasiados_pedidos", "Too many requests; wait a minute");
    }
    const session = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`).exec(request.headers.get("cookie") ?? "")?.[1];
    const body = () => json(request);

    if (method === "POST" && pathname === "/api/auth/challenge") {
      return Response.json(await auth.challenge(String((await body()).address)));
    }
    if (method === "POST" && (pathname === "/api/auth/wallet" || pathname === "/api/auth/passkey")) {
      const input = await body();
      try {
        const done = pathname.endsWith("wallet") ? await auth.wallet(input) : await auth.passkey(input);
        await audit(ip, done.account.id, "acceso");
        return Response.json({ address: done.account.address, kind: done.account.kind },
          { headers: { "set-cookie": cookie(done.token, SESSION_SEC) } });
      } catch (error) {
        if (error instanceof HttpError) await audit(ip, null, "acceso_rechazado");
        throw error;
      }
    }

    // Reconectar desde otro dispositivo pasa antes de tener sesión. Son datos públicos de la red.
    if (method === "POST" && (pathname === "/api/wallets" || pathname === "/api/wallets/lookup")) {
      if (!allow(`wallets:${ip}`, 30)) throw new HttpError(429, "demasiados_pedidos", "Too many requests; wait a minute");
      if (pathname.endsWith("lookup")) return Response.json(await options.wallets.lookup(await body()));
      await options.wallets.register(await body());
      return new Response(null, { status: 204 });
    }

    // Quien paga no tiene cuenta: el link y el recibo son públicos (id imposible de adivinar).
    const shared = /^\/api\/public\/sessions\/([A-Za-z0-9_-]{22})$/.exec(pathname);
    if (method === "GET" && shared) return Response.json(await sessions.info(shared[1]));
    // Crear una wallet pasa por el relayer de Testnet, que no admite llamadas del navegador.
    if (method === "POST" && pathname === "/api/relayer") {
      if (!allow(`relayer:${ip}`, 10)) throw new HttpError(429, "demasiados_pedidos", "Too many requests; wait a minute");
      const text = await request.text();
      if (text.length > 32_000) throw new HttpError(413, "muy_grande", "Pedido demasiado grande");
      const response = await relay(config.relayerUrl, {
        method: "POST", headers: { "content-type": "application/json" }, body: text,
      });
      return new Response(await response.text(),
        { status: response.status, headers: { "content-type": "application/json" } });
    }

    const account: Account | null = await auth.account(session);
    const profile = () => account && { address: account.address, kind: account.kind, admin: auth.isAdmin(account) };
    // Para las pantallas: sin sesión es una respuesta normal (null), no un error en la consola.
    if (method === "GET" && pathname === "/api/session") return Response.json(profile());
    if (!account) throw new HttpError(401, "sin_sesion", "Sign in first");

    if (method === "POST" && pathname === "/api/auth/logout") {
      await auth.logout(session!);
      await audit(ip, account.id, "salida");
      return new Response(null, { status: 204, headers: { "set-cookie": cookie("", 0) } });
    }
    if (method === "GET" && pathname === "/api/me") {
      return Response.json(profile());
    }
    // Los cobros de /app: los de la cuenta, sin proyecto.
    const mine = { accountId: account.id, projectId: null };
    if (method === "GET" && pathname === "/api/admin/summary") {
      if (!auth.isAdmin(account)) throw new HttpError(403, "solo_admin", "This view is only for the Maria team");
      return Response.json(await adminSummary(db));
    }
    if (method === "GET" && pathname === "/api/sessions.csv") {
      return new Response(await sessions.csv(mine), { headers: {
        "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="sesiones.csv"',
      } });
    }
    if (pathname === "/api/sessions") {
      if (method === "GET") return Response.json(await sessions.list(mine));
      if (method === "POST") {
        const created = await sessions.create(mine, account.address, await body());
        await audit(ip, account.id, "sesion_creada", created.id);
        return Response.json(created, { status: 201 });
      }
    }
    const one = /^\/api\/sessions\/([A-Za-z0-9_-]{22})(?:\/([a-z]+))?$/.exec(pathname);
    if (one) {
      const [, id, action] = one;
      if (method === "GET" && !action) return Response.json(await sessions.get(mine, id));
      if (method === "POST" && action) {
        const after = await sessions.act(mine, id, action);
        await audit(ip, account.id, `sesion_${action}`, id);
        return Response.json(after);
      }
    }
    if (pathname === "/api/projects") {
      if (method === "GET") return Response.json(await projects.list(account.id));
      if (method === "POST") {
        const project = await projects.create(account.id, await body());
        await audit(ip, account.id, "proyecto_creado", project.id);
        return Response.json(project, { status: 201 });
      }
    }
    const sub = /^\/api\/projects\/([^/]+)\/(webhook|sessions|income|deliveries)$/.exec(pathname);
    if (sub) {
      const [, projectId, what] = sub;
      if (what === "webhook" && method === "POST") {
        const saved = await projects.setWebhook(account.id, projectId, await body());
        await audit(ip, account.id, "webhook_guardado", projectId);
        return Response.json(saved);
      }
      if (what === "webhook" && method === "DELETE") {
        await projects.removeWebhook(account.id, projectId);
        await audit(ip, account.id, "webhook_quitado", projectId);
        return new Response(null, { status: 204 });
      }
      if (what === "income" && method === "GET") return Response.json(await projects.income(account.id, projectId));
      if (what === "deliveries" && method === "GET") return Response.json(await projects.deliveries(account.id, projectId));
      if (what === "sessions" && method === "GET") {
        await projects.get(account.id, projectId); // 404 si no es suyo
        return Response.json(await sessions.list({ accountId: account.id, projectId }, 100));
      }
    }
    const match = /^\/api\/projects\/([^/]+)(?:\/keys(?:\/([^/]+))?)?$/.exec(pathname);
    if (match) {
      const [, projectId, keyId] = match;
      const onKeys = pathname.includes("/keys");
      if (method === "GET" && !onKeys) return Response.json(await projects.get(account.id, projectId));
      if (method === "GET" && !keyId) return Response.json(await projects.keys(account.id, projectId));
      if (method === "POST" && onKeys && !keyId) {
        const created = await projects.createKey(account.id, projectId);
        await audit(ip, account.id, "llave_creada", created.id);
        return Response.json(created, { status: 201 });
      }
      if (method === "DELETE" && keyId) {
        await projects.revokeKey(account.id, projectId, keyId);
        await audit(ip, account.id, "llave_revocada", keyId);
        return new Response(null, { status: 204 });
      }
    }
    throw new HttpError(404, "no_existe", "Ruta desconocida");
  }

  return async function handle(request: Request, ip: string): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, ip);
    } catch (error) {
      if (!(error instanceof HttpError)) options.onError?.(error);
      const known = error instanceof HttpError ? error : new HttpError(500, "interno", "Error interno");
      response = Response.json({ error: known.code, message: known.message }, { status: known.status });
    }
    response.headers.set("cache-control", "no-store");
    return response;
  };
}
