// API del navegador (/api/*): cookie de sesión, mismo origen, límites y auditoría.
import { createAuth, SESSION_SEC, type Account } from "./auth.ts";
import type { WalletPasskeys } from "./chain.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./errors.ts";
import { createProjects } from "./projects.ts";
import { rateLimit } from "./ratelimit.ts";

const COOKIE = "tm_session";

export function createApi(options: {
  db: Db; config: Config; passkeys: WalletPasskeys; onError?: (error: unknown) => void;
}) {
  const { db, config } = options;
  const auth = createAuth(db, config, options.passkeys);
  const projects = createProjects(db);
  const allow = rateLimit();
  const secure = config.origin.startsWith("https:") ? "; Secure" : "";
  const cookie = (value: string, maxAge: number) =>
    `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;

  const audit = (ip: string, account: string | null, action: string, target: string | null = null) =>
    db.query("insert into audit_log (account_id, action, target, ip) values ($1, $2, $3, $4)",
      [account, action, target, ip]);

  async function route(request: Request, ip: string): Promise<Response> {
    const { pathname } = new URL(request.url);
    const method = request.method;
    // Una cookie solo vale desde nuestras páginas (CSRF).
    if (method !== "GET" && request.headers.get("origin") !== config.origin) {
      throw new HttpError(403, "origen", "Pedido desde otro origen");
    }
    const signingIn = pathname.startsWith("/api/auth/");
    if (!allow(`${signingIn ? "auth" : "api"}:${ip}`, signingIn ? 20 : 120)) {
      throw new HttpError(429, "demasiados_pedidos", "Demasiados pedidos; esperá un minuto");
    }
    const session = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`).exec(request.headers.get("cookie") ?? "")?.[1];
    const body = async () => {
      const text = await request.text();
      try {
        const value = JSON.parse(text || "{}");
        if (value && typeof value === "object" && !Array.isArray(value)) return value;
      } catch {}
      throw new HttpError(400, "json_invalido", "El pedido no es JSON válido");
    };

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

    const account: Account | null = await auth.account(session);
    if (!account) throw new HttpError(401, "sin_sesion", "Iniciá sesión");

    if (method === "POST" && pathname === "/api/auth/logout") {
      await auth.logout(session!);
      await audit(ip, account.id, "salida");
      return new Response(null, { status: 204, headers: { "set-cookie": cookie("", 0) } });
    }
    if (method === "GET" && pathname === "/api/me") {
      return Response.json({ address: account.address, kind: account.kind, admin: auth.isAdmin(account) });
    }
    if (pathname === "/api/projects") {
      if (method === "GET") return Response.json(await projects.list(account.id));
      if (method === "POST") {
        const project = await projects.create(account.id, await body());
        await audit(ip, account.id, "proyecto_creado", project.id);
        return Response.json(project, { status: 201 });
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
