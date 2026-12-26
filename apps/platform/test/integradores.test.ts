// API de integradores, webhooks y administrador, con la cadena simulada y todo lo demás real.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { createMeter } from "@maria-protocol/server";
import { fakeChain, setup } from "../../../packages/client/test/harness.ts";
import { createClient } from "../../../packages/client/src/index.ts";
import { createApi } from "../server/api.ts";
import { sha256 } from "../server/auth.ts";
import { loadConfig } from "../server/config.ts";
import { migrate, openDb, type Db } from "../server/db.ts";
import { createEvents, RETRY_SEC, type Events } from "../server/events.ts";
import { createSessions } from "../server/sessions.ts";
import { dbStore } from "../server/store.ts";
import { isPublic, signature, webhookPost, webhookUrl, type Post } from "../server/webhooks.ts";

const admin = Keypair.random();
const config = loadConfig({ ADMIN_ADDRESSES: admin.publicKey() });
const master = Buffer.alloc(32, 7);
const fake = fakeChain();
const clock = { time: Date.now() };
const sent: { url: string; headers: Record<string, string>; body: string }[] = [];
let answer: () => number = () => 200;
const post: Post = async (url, headers, body) => (sent.push({ url, headers, body }), answer());

let db: Db;
let events: Events;
let meter: ReturnType<typeof createMeter>;
let api: ReturnType<typeof createApi>;
let ip = 0;

/** El proceso: medidor, avisos y API sobre la misma base. `listen` apaga el aviso del medidor. */
async function boot(listen = true) {
  let current: Events | undefined;
  meter = createMeter({
    baseUrl: `${config.origin}/time`, operator: Keypair.random(), store: dbStore(db), chain: fake.chain,
    now: () => clock.time, checkOnChainState: false, fee: { bps: 250, recipient: Keypair.random().publicKey() },
    onStateChange: listen ? (d) => void current?.changed(d) : undefined,
  });
  events = current = createEvents({ db, meter, origin: config.origin, master, post, now: () => clock.time });
  await meter.recover();
  api = createApi({
    db, config, master, events, passkeys: async () => [], wallets: null as never,
    sessions: createSessions(db, meter, config.origin),
  });
}
before(async () => {
  db = await openDb({});
  await migrate(db);
  await boot();
});
after(() => db.close());

async function call(path: string, o: { method?: string; body?: object; cookie?: string; key?: string } = {}) {
  const response = await api(new Request(config.origin + path, {
    method: o.method ?? (o.body ? "POST" : "GET"),
    headers: { origin: config.origin, ...(o.cookie && { cookie: o.cookie }), ...(o.key && { authorization: `Bearer ${o.key}` }) },
    body: o.body && JSON.stringify(o.body),
  }), `ip-${++ip}`);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get("set-cookie") };
}
async function signIn(key = Keypair.random()) {
  const { body } = await call("/api/auth/challenge", { body: { address: key.publicKey() } });
  const signed = Buffer.from(key.sign(sha256(`Stellar Signed Message:\n${body.challenge}`))).toString("base64");
  const done = await call("/api/auth/wallet", { body: { challengeId: body.challengeId, signature: signed } });
  return done.cookie!.split(";")[0];
}
/** Proyecto con su llave y, si se pide, su webhook. */
async function project(cookie: string, hook?: string) {
  const payee = Keypair.random().publicKey();
  const { body } = await call("/api/projects", { cookie, body: { name: "P", payee } });
  const key = (await call(`/api/projects/${body.id}/keys`, { cookie, method: "POST" })).body;
  const secret: string | undefined = hook
    ? (await call(`/api/projects/${body.id}/webhook`, { cookie, body: { url: hook } })).body.secret : undefined;
  return { id: body.id as string, payee, key: key.key as string, keyId: key.id as string, secret };
}
const input = { name: "Sala 2", rate: "20", minutes: 60, granularitySec: 60 };

/** El pagador con el SDK real: aparta, corre `seconds` y deja la sesión andando. */
async function pay(id: string, seconds: number) {
  const s = setup();
  const client = createClient({
    ...s.clientOptions, now: () => clock.time,
    fetch: async (url, init) => meter.handle(new Request(url as string, init)),
  });
  const run = await client.join(`${config.origin}/time/s/${id}`);
  await run.start();
  clock.time += seconds * 1000;
  await run.tick();
  return run;
}
/** Deja que se anoten los cambios pendientes. */
const settled = async () => { for (let i = 0; i < 5; i++) await events.sweep(); };
const delivered = () => sent.splice(0).map((s) => ({ ...s, event: JSON.parse(s.body) }));

test("API: cada llave ve y controla solo su proyecto", async () => {
  const ana = await signIn();
  const beto = await signIn();
  const [uno, dos, ajeno] = [await project(ana), await project(ana), await project(beto)];

  const made = await call("/api/v1/sessions", { key: uno.key, body: { ...input, payee: admin.publicKey() } });
  assert.equal(made.status, 201);
  assert.equal(made.body.payee, uno.payee, "cobra el proyecto, no lo que diga el pedido");
  const id = made.body.id as string;

  assert.equal((await call(`/api/v1/sessions/${id}`, { key: uno.key })).status, 200);
  for (const other of [dos, ajeno]) {
    assert.equal((await call(`/api/v1/sessions/${id}`, { key: other.key })).status, 404);
    assert.equal((await call(`/api/v1/sessions/${id}/close`, { key: other.key, method: "POST" })).status, 404);
    assert.deepEqual((await call("/api/v1/sessions", { key: other.key })).body.data, []);
  }
  // La cookie no sirve en la API de llaves, ni la llave en la del navegador.
  assert.equal((await call("/api/v1/sessions", { cookie: ana })).status, 401);
  assert.equal((await call("/api/sessions", { key: uno.key })).status, 401);
  // Lo del proyecto no se mezcla con los cobros de /app.
  assert.deepEqual((await call("/api/sessions", { cookie: ana })).body, []);
  assert.equal((await call(`/api/sessions/${id}`, { cookie: ana })).status, 404);

  for (const path of ["sessions", "income", "deliveries"]) {
    assert.equal((await call(`/api/projects/${uno.id}/${path}`, { cookie: ana })).status, 200);
    assert.equal((await call(`/api/projects/${uno.id}/${path}`, { cookie: beto })).status, 404);
  }
  const hook = { cookie: beto, body: { url: "https://beto.example/hook" } };
  assert.equal((await call(`/api/projects/${uno.id}/webhook`, hook)).status, 404);
  assert.equal((await call(`/api/projects/${uno.id}/webhook`, { cookie: beto, method: "DELETE" })).status, 404);

  await call(`/api/projects/${uno.id}/keys/${uno.keyId}`, { cookie: ana, method: "DELETE" });
  assert.equal((await call("/api/v1/sessions", { key: uno.key })).status, 401);
});

test("webhooks firmados: llegan los cambios, los ingresos cuadran y el secreto queda cifrado", async () => {
  const cookie = await signIn();
  const p = await project(cookie, "https://cliente.example/hook");
  const { id } = (await call("/api/v1/sessions", { key: p.key, body: input })).body;
  await pay(id, 180);
  const closed = await call(`/api/v1/sessions/${id}/close`, { key: p.key, method: "POST" });
  assert.equal(closed.body.state, "settled");
  await settled();
  await events.deliver();

  const got = delivered();
  assert.deepEqual(got.map((g) => g.event.type).sort(),
    ["session.created", "session.funded", "session.running", "session.closing", "session.settled"].sort());
  for (const g of got) {
    const [, t, mac] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(g.headers["time-meter-signature"])!;
    assert.equal(mac, createHmac("sha256", p.secret!).update(`${t}.${g.body}`).digest("hex"));
    assert.equal(g.headers["time-meter-event"], g.event.id);
    assert.equal(g.event.data.projectId, p.id);
  }
  const end = got.find((g) => g.event.type === "session.settled")!.event.data.session;
  assert.deepEqual([end.total, end.fee, end.net], ["10000000", "250000", "9750000"]);
  assert.deepEqual((await call(`/api/projects/${p.id}/income`, { cookie })).body,
    { charged: 1, volume: "10000000", fees: "250000", net: "9750000" });

  const [row] = await db.query("select webhook_secret::text as s from projects where id = $1", [p.id]);
  assert.ok(!JSON.stringify(row).includes(p.secret!));
});

test("reintentos con espera creciente, que sobreviven a un reinicio, y después se abandona", async () => {
  const cookie = await signIn();
  const p = await project(cookie, "https://caido.example/hook");
  answer = () => 500;
  await call("/api/v1/sessions", { key: p.key, body: input });
  await events.deliver();
  assert.equal(delivered().length, 1);
  await events.deliver();
  assert.equal(delivered().length, 0, "no insiste antes de tiempo");

  for (const [i, wait] of RETRY_SEC.entries()) {
    if (i === 2) await boot(); // la cola está en la base
    clock.time += wait * 1000 + 1;
    await events.deliver();
    assert.equal(delivered().length, 1, `reintento ${i + 1}`);
  }
  clock.time += 100 * 3600_000;
  await events.deliver();
  assert.equal(delivered().length, 0);
  const [failed] = (await call(`/api/projects/${p.id}/deliveries`, { cookie })).body;
  assert.deepEqual([failed.attempts, failed.status, failed.nextAttemptAt, failed.deliveredAt],
    [RETRY_SEC.length + 1, 500, null, null]);

  // Si el receptor vuelve, el reintento entra con el mismo id de aviso.
  await call("/api/v1/sessions", { key: p.key, body: input });
  await events.deliver();
  const [first] = delivered();
  answer = () => 204;
  clock.time += RETRY_SEC[0] * 1000 + 1;
  await events.deliver();
  const [second] = delivered();
  assert.equal(second.event.id, first.event.id);
  await events.deliver();
  assert.equal(delivered().length, 0);
  answer = () => 200;
});

test("un cambio que el medidor no llegó a avisar se recupera al repasar, una sola vez", async () => {
  const cookie = await signIn();
  const p = await project(cookie, "https://cliente.example/hook");
  const { id } = (await call("/api/v1/sessions", { key: p.key, body: input })).body;
  await boot(false); // como si el proceso muriera antes de anotar
  await pay(id, 60);
  await meter.close(id);
  await settled();
  await settled();
  await events.deliver();
  assert.deepEqual(delivered().map((g) => g.event.type).sort(), ["session.created", "session.settled"]);
  assert.equal((await call(`/api/projects/${p.id}/income`, { cookie })).body.charged, 1);
  await boot();
});

test("administrador: solo las direcciones configuradas ven volumen y comisiones", async () => {
  assert.equal((await call("/api/admin/summary")).status, 401);
  assert.equal((await call("/api/admin/summary", { cookie: await signIn() })).status, 403);
  const { status, body } = await call("/api/admin/summary", { cookie: await signIn(admin) });
  assert.equal(status, 200);
  assert.equal(body.total.charged, 2);
  assert.equal(body.total.volume, String(body.sources.reduce((a: bigint, s: any) => a + BigInt(s.volume), 0n)));
  assert.ok(BigInt(body.total.fees) > 0n);
});

test("webhooks: no se puede apuntar a la red interna", async () => {
  for (const inside of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.0.1", "169.254.169.254", "100.64.0.1",
    "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "2002:7f00:1::1"]) {
    assert.equal(isPublic(inside), false, inside);
  }
  for (const outside of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) assert.equal(isPublic(outside), true, outside);

  for (const bad of ["http://ejemplo.com", "https://localhost/x", "https://127.0.0.1/x", "https://[::1]/x",
    "https://2130706433/x", "https://user:pw@ejemplo.com", "ftp://ejemplo.com", "nada"]) {
    assert.throws(() => webhookUrl(bad, false), { code: "url_invalida" }, bad);
  }

  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(req.url!);
    res.writeHead(req.url === "/redirige" ? 302 : 200, { location: "/destino" }).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dev = webhookPost(true);
  assert.equal(await dev(`${base}/ok`, {}, "{}"), 200);
  assert.equal(await dev(`${base}/redirige`, {}, "{}"), 302);
  assert.deepEqual(hits, ["/ok", "/redirige"], "no sigue redirecciones");
  server.close();
  // Un nombre público que resuelve adentro se rechaza al conectar.
  const rebinding = webhookPost(false, 2000, ((_: string, __: unknown, done: Function) =>
    done(null, [{ address: "127.0.0.1", family: 4 }])) as never);
  await assert.rejects(rebinding("https://parece-publico.example/x", {}, "{}"), /interna/);
});
