// Sesiones de cobro en la plataforma, con la cadena simulada y todo lo demás real.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { createMeter } from "@maria-protocol/server";
import { fakeChain, setup } from "../../../packages/client/test/harness.ts";
import { createClient } from "../../../packages/client/src/index.ts";
import { migrate, openDb, type Db } from "../server/db.ts";
import { seal, unseal, operatorKey } from "../server/secrets.ts";
import { createSessions } from "../server/sessions.ts";
import { dbStore } from "../server/store.ts";

const ORIGIN = "http://localhost:4173";
const operator = Keypair.random();
const feeRecipient = Keypair.random().publicKey();
const dir = mkdtempSync(join(tmpdir(), "tm-sesiones-"));
const fake = fakeChain();
const clock = { time: 1_000_000 };
let db: Db;
let meter: ReturnType<typeof createMeter>;
let sessions: ReturnType<typeof createSessions>;

async function boot() {
  db = await openDb({ dataDir: dir });
  await migrate(db);
  meter = createMeter({
    baseUrl: `${ORIGIN}/time`, operator, store: dbStore(db), chain: fake.chain, now: () => clock.time,
    checkOnChainState: false, fee: { bps: 250, recipient: feeRecipient },
  });
  await meter.recover();
  sessions = createSessions(db, meter, ORIGIN);
}
before(boot);
after(async () => {
  await db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function account() {
  const address = Keypair.random().publicKey();
  const [row] = await db.query<{ id: string }>(
    "insert into accounts (address, kind) values ($1, 'wallet') returning id", [address]);
  return { id: row.id, address, accountId: row.id, projectId: null };
}
const input = { name: "Tutoría", rate: "20,00", minutes: 60, granularitySec: 60 };

/** El pagador abre el link con el SDK real, contra el medidor de esta plataforma. */
async function payer(id: string) {
  const s = setup();
  const client = createClient({
    ...s.clientOptions, now: () => clock.time,
    fetch: async (url, init) => meter.handle(new Request(url as string, init)),
  });
  return client.join(`${ORIGIN}/time/s/${id}`);
}
const rejects = (task: Promise<unknown>, status: number) =>
  assert.rejects(task, (e: { status?: number }) => e.status === status);

test("otra cuenta no ve, no controla ni exporta mis sesiones", async () => {
  const [ana, beto] = [await account(), await account()];
  const mine = await sessions.create(ana, ana.address, input);
  assert.equal(mine.payee, ana.address);
  assert.equal(mine.url, `${ORIGIN}/s/${mine.id}`);
  await rejects(sessions.get(beto, mine.id), 404);
  for (const action of ["pause", "resume", "close"]) await rejects(sessions.act(beto, mine.id, action), 404);
  assert.deepEqual(await sessions.list(beto), []);
  assert.ok(!(await sessions.csv(beto)).includes("Tutoría"));
});

test("el cobrador no puede mandar la plata a otra cuenta ni datos inválidos", async () => {
  const ana = await account();
  const created = await sessions.create(ana, ana.address, { ...input, payee: Keypair.random().publicKey() } as never);
  assert.equal(created.payee, ana.address);
  for (const bad of [{ name: "" }, { rate: "0" }, { rate: "1.234" }, { minutes: 0 }, { minutes: 1.5 }, { granularitySec: 1 }]) {
    await rejects(sessions.create(ana, ana.address, { ...input, ...bad }), 400);
  }
});

test("desactivar el link: nadie puede apartar después", async () => {
  const ana = await account();
  const { id } = await sessions.create(ana, ana.address, input);
  const off = await sessions.act(ana, id, "close");
  assert.equal(off.state, "expired");
  assert.equal(off.returned, null);
  const before = fake.closes.length;
  await assert.rejects(payer(id));
  assert.equal((await sessions.info(id)).state, "expired");
  assert.equal(fake.closes.length, before);
});

test("cobro con comisión, una sola vez, y sobrevive a un reinicio", async () => {
  const ana = await account();
  const { id } = await sessions.create(ana, ana.address, { ...input, name: "=1+1" });
  const run = await payer(id);
  await run.start();
  clock.time += 180_000;
  await run.tick();

  await db.close();
  await boot();
  const paused = await sessions.get(ana, id);
  assert.deepEqual([paused.state, paused.pauseReason, paused.total], ["paused", "server_restart", "10000000"]);

  const before = fake.closes.length;
  const [first, second] = await Promise.all([
    sessions.act(ana, id, "close"), sessions.act(ana, id, "close"),
  ]);
  assert.equal(fake.closes.length, before + 1);
  assert.equal(first.tx, second.tx);
  assert.deepEqual([first.state, first.total, first.fee, first.net, first.returned],
    ["settled", "10000000", "250000", "9750000", "190000000"]);
  assert.equal(first.intervals, 3);
  const csv = await sessions.csv(ana);
  assert.ok(csv.includes(`"'=1+1"`), "no debe quedar como fórmula");
  assert.ok(csv.includes('"1.0000000","0.0250000","0.9750000","19.0000000"'), csv);
  assert.equal((await sessions.info(id)).total, "10000000");
});

test("dos escrituras a la vez en el almacén no se pisan", async () => {
  const store = dbStore(db);
  await Promise.all(Array.from({ length: 20 }, () => store.update("contador", (n) => ({
    op: "set", value: ((n as number | null) ?? 0) + 1, result: undefined,
  }))));
  assert.equal(await store.get("contador"), 20);
});

test("la llave del operador queda cifrada y es la misma tras reiniciar", async () => {
  const master = Buffer.alloc(32, 7);
  const first = await operatorKey(db, master);
  assert.equal((await operatorKey(db, master)).publicKey(), first.publicKey());
  const [row] = await db.query("select value::text from kv where key = 'platform:operator'");
  assert.ok(!JSON.stringify(row).includes(first.secret()));
  await assert.rejects(operatorKey(db, Buffer.alloc(32, 8)));
  assert.throws(() => unseal(master, "otro-nombre", seal(master, "nombre", "dato")));
});
