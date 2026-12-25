import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { softPasskey } from "../../../scripts/soft-passkey.ts";
import { createApi } from "../server/api.ts";
import { sha256 } from "../server/auth.ts";
import type { Passkey } from "../server/chain.ts";
import { loadConfig } from "../server/config.ts";
import { migrate, openDb, type Db, poolOptions } from "../server/db.ts";
import { rateLimit } from "../server/ratelimit.ts";

const config = loadConfig({});
// Las sesiones se prueban en sesiones.test.ts.
const none = {} as never;
const master = Buffer.alloc(32, 7);
const wallets = new Map<string, Passkey[]>();
let db: Db;
let api: ReturnType<typeof createApi>;
let ip = 0;

before(async () => {
  db = await openDb({});
  await migrate(db);
  api = createApi({ db, config, passkeys: async (a) => wallets.get(a) ?? [], sessions: none, wallets: none as never, events: none, master });
});
after(() => db.close());

async function call(path: string, options: { method?: string; body?: object; cookie?: string; origin?: string; ip?: string } = {}) {
  const response = await api(new Request(config.origin + path, {
    method: options.method ?? (options.body ? "POST" : "GET"),
    headers: { origin: options.origin ?? config.origin, ...(options.cookie && { cookie: options.cookie }) },
    body: options.body && JSON.stringify(options.body),
  }), options.ip ?? `ip-${++ip}`);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get("set-cookie") };
}

const signed = (key: Keypair, message: string) =>
  Buffer.from(key.sign(sha256(`Stellar Signed Message:\n${message}`))).toString("base64");

async function signIn(key = Keypair.random()) {
  const { body } = await call("/api/auth/challenge", { body: { address: key.publicKey() } });
  const done = await call("/api/auth/wallet", {
    body: { challengeId: body.challengeId, signature: signed(key, body.challenge) },
  });
  assert.equal(done.status, 200);
  return done.cookie!.split(";")[0];
}

test("mainnet está bloqueado y la base embebida no sirve fuera de localhost", () => {
  assert.throws(() => loadConfig({ STELLAR_NETWORK: "mainnet" }), /blocked/);
  assert.throws(() => loadConfig({ PUBLIC_URL: "http://ejemplo.com" }), /https/);
  assert.throws(() => loadConfig({ PUBLIC_URL: "https://ejemplo.com" }), /DATABASE_URL/);
});

test("las migraciones se aplican una sola vez", async () => {
  assert.deepEqual(await migrate(db), []);
});

test("wallet: el reto sirve una sola vez y solo con la llave correcta", async () => {
  const key = Keypair.random();
  const ask = async () => (await call("/api/auth/challenge", { body: { address: key.publicKey() } })).body;

  const first = await ask();
  assert.match(first.challenge, new RegExp(config.origin));
  const bad = await call("/api/auth/wallet", {
    body: { challengeId: first.challengeId, signature: signed(Keypair.random(), first.challenge) },
  });
  assert.equal(bad.status, 401);
  // Tras un intento fallido el reto ya no existe.
  const retry = { challengeId: first.challengeId, signature: signed(key, first.challenge) };
  assert.equal((await call("/api/auth/wallet", { body: retry })).status, 401);

  const second = await ask();
  const good = { challengeId: second.challengeId, signature: signed(key, second.challenge) };
  const done = await call("/api/auth/wallet", { body: good });
  assert.equal(done.status, 200);
  assert.match(done.cookie!, /HttpOnly; SameSite=Strict/);
  assert.equal((await call("/api/auth/wallet", { body: good })).status, 401);

  const third = await ask();
  await db.query("update auth_challenges set expires_at = now() - interval '1 second'");
  const late = { challengeId: third.challengeId, signature: signed(key, third.challenge) };
  assert.equal((await call("/api/auth/wallet", { body: late })).status, 401);
});

test("passkey: entra solo con una llave registrada en esa wallet", async () => {
  const address = StrKey.encodeContract(Buffer.alloc(32, 7));
  const passkey = softPasskey(config.rpId, config.origin);
  const registration = await passkey.startRegistration({ optionsJSON: { challenge: "x" } });
  const spki = Buffer.from(registration.response.publicKey, "base64url");
  wallets.set(address, [{ credentialId: registration.id, publicKey: spki.subarray(spki.length - 65) }]);

  const attempt = async (signer: ReturnType<typeof softPasskey>, of = address) => {
    const { body } = await call("/api/auth/challenge", { body: { address: of } });
    const response = await signer.startAuthentication({ optionsJSON: { challenge: body.challenge } });
    return call("/api/auth/passkey", { body: { challengeId: body.challengeId, response } });
  };
  const done = await attempt(passkey);
  assert.equal(done.status, 200);
  assert.equal(done.body.kind, "passkey");

  // Otra llave, aunque diga llamarse igual, no pasa.
  const other = softPasskey(config.rpId, config.origin);
  const impostor = { ...other, startAuthentication: async (o: { optionsJSON: { challenge: string } }) =>
    ({ ...(await other.startAuthentication(o)), id: registration.id, rawId: registration.id }) };
  assert.equal((await attempt(impostor as never)).status, 401);
  assert.equal((await attempt(passkey, StrKey.encodeContract(Buffer.alloc(32, 9)))).status, 401);
});

test("una cuenta no ve ni toca lo de otra", async () => {
  const [a, b] = [await signIn(), await signIn()];
  const project = (await call("/api/projects", {
    cookie: a, body: { name: "Tutorías", payee: Keypair.random().publicKey() },
  })).body;
  const key = (await call(`/api/projects/${project.id}/keys`, { cookie: a, method: "POST" })).body;

  assert.deepEqual((await call("/api/projects", { cookie: b })).body, []);
  for (const [method, path] of [
    ["GET", `/api/projects/${project.id}`], ["GET", `/api/projects/${project.id}/keys`],
    ["POST", `/api/projects/${project.id}/keys`], ["DELETE", `/api/projects/${project.id}/keys/${key.id}`],
  ]) {
    assert.equal((await call(path, { cookie: b, method })).status, 404, `${method} ${path}`);
  }
  // Tampoco con un proyecto propio y la llave ajena.
  const own = (await call("/api/projects", { cookie: b, body: { name: "B", payee: Keypair.random().publicKey() } })).body;
  assert.equal((await call(`/api/projects/${own.id}/keys/${key.id}`, { cookie: b, method: "DELETE" })).status, 404);
  assert.equal((await call("/api/projects/no-es-uuid", { cookie: a })).status, 404);
});

test("las API keys se muestran una vez, se guardan con hash y se revocan", async () => {
  const cookie = await signIn();
  const project = (await call("/api/projects", { cookie, body: { name: "P", payee: Keypair.random().publicKey() } })).body;
  const { id, key } = (await call(`/api/projects/${project.id}/keys`, { cookie, method: "POST" })).body;
  const listed = (await call(`/api/projects/${project.id}/keys`, { cookie })).body;
  assert.ok(!JSON.stringify(listed).includes(key));
  assert.ok(!JSON.stringify(await db.query("select * from api_keys")).includes(key));

  const { createProjects } = await import("../server/projects.ts");
  const projects = createProjects(db, { master, local: true });
  assert.equal((await projects.authenticate(key))?.projectId, project.id);
  assert.equal((await call(`/api/projects/${project.id}/keys/${id}`, { cookie, method: "DELETE" })).status, 204);
  assert.equal(await projects.authenticate(key), null);
});

test("sin sesión, desde otro origen o tras salir no se puede", async () => {
  assert.equal((await call("/api/projects")).status, 401);
  const cookie = await signIn();
  const body = { name: "X", payee: Keypair.random().publicKey() };
  assert.equal((await call("/api/projects", { cookie, body, origin: "https://otro.example" })).status, 403);
  assert.equal((await call("/api/auth/logout", { cookie, method: "POST" })).status, 204);
  assert.equal((await call("/api/me", { cookie })).status, 401);
  // Sin sesión, /api/session contesta null en vez de un error.
  const anonymous = await call("/api/session", { cookie });
  assert.deepEqual([anonymous.status, anonymous.body], [200, null]);
});

test("con certificado de Postgres se verifica el servidor; sin él, la URL queda igual", () => {
  const url = "postgres://u:p@db.example:5432/app?sslmode=no-verify&application_name=tm";
  assert.deepEqual(poolOptions(url), { connectionString: url });
  assert.deepEqual(poolOptions(url, "  "), { connectionString: url });
  const pem = "-----BEGIN CERTIFICATE-----\\nAAAA\\n-----END CERTIFICATE-----";
  const checked = poolOptions(url, pem);
  assert.equal(checked.connectionString, "postgres://u:p@db.example:5432/app?application_name=tm");
  assert.deepEqual(checked.ssl, { ca: pem.replaceAll("\\n", "\n"), rejectUnauthorized: true });
  assert.throws(() => poolOptions(url, "/no/existe.crt"), /ENOENT/);
});

test("límite de pedidos", async () => {
  const body = { address: Keypair.random().publicKey() };
  const statuses = [];
  for (let i = 0; i < 21; i++) statuses.push((await call("/api/auth/challenge", { body, ip: "misma" })).status);
  assert.deepEqual([statuses[19], statuses[20]], [200, 429]);
  let time = 0;
  const allow = rateLimit(() => time);
  assert.deepEqual([allow("k", 1), allow("k", 1)], [true, false]);
  time = 60_000;
  assert.equal(allow("k", 1), true);
});

test("la auditoría registra y no se puede alterar", async () => {
  const rows = await db.query<{ action: string }>("select distinct action from audit_log");
  for (const action of ["acceso", "acceso_rechazado", "proyecto_creado", "llave_creada", "llave_revocada", "salida"]) {
    assert.ok(rows.some((r) => r.action === action), action);
  }
  await assert.rejects(db.query("delete from audit_log"), /solo admite/);
  await assert.rejects(db.query("update audit_log set action = 'x'"), /solo admite/);
  await assert.rejects(db.query("truncate audit_log"), /solo admite/);
});

test("cuentas y sesiones sobreviven a un reinicio", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "tm-db-"));
  try {
    let first = await openDb({ dataDir });
    await migrate(first);
    let handle = createApi({ db: first, config, passkeys: async () => [], sessions: none, wallets: none as never, events: none, master });
    const key = Keypair.random();
    const post = (path: string, body: object) => handle(new Request(config.origin + path, {
      method: "POST", headers: { origin: config.origin }, body: JSON.stringify(body),
    }), "r");
    const challenge = await (await post("/api/auth/challenge", { address: key.publicKey() })).json();
    const login = await post("/api/auth/wallet", {
      challengeId: challenge.challengeId, signature: signed(key, challenge.challenge),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    await first.close();

    first = await openDb({ dataDir });
    assert.deepEqual(await migrate(first), []);
    handle = createApi({ db: first, config, passkeys: async () => [], sessions: none, wallets: none as never, events: none, master });
    const me = await handle(new Request(`${config.origin}/api/me`, { headers: { cookie } }), "r");
    assert.equal(me.status, 200);
    await first.close();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
