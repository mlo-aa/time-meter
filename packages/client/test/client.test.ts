import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileStore } from "../../server/src/index.ts";
import { depositFor, formatUnits, parseUnits, price, validateTerms } from "../../protocol/src/index.ts";
import { createClient, type PendingDeposit } from "../src/index.ts";
import { assertDeployAuth } from "../src/auth.ts";
import { fakeAuth, setup } from "./harness.ts";

const terms = { ratePerHour: parseUnits("20.00"), granularitySec: 60, maxDurationSec: 3600 };

async function running(t = setup(), maxDurationSec?: number) {
  const { id, url } = await t.create(maxDurationSec);
  const run = await t.client.join(url);
  await run.start();
  const server = () => t.context.meter.get(id);
  return { ...t, id, url, run, server };
}

test("rounding: the cumulative is truncated and the last one equals the deposit", () => {
  assert.deepEqual([1, 2, 3].map((k) => price(terms, k)), [3333333n, 6666666n, 10000000n]);
  assert.equal(price(terms, 60), depositFor(terms));
  assert.equal(formatUnits(depositFor(terms)), "20.0000000");
  assert.throws(() => parseUnits("1.00000001"));
  assert.throws(() => validateTerms({ ...terms, maxDurationSec: 90 }));
});

test("normal flow: three minutes, the payee gets 1 USDC", async () => {
  const s = await running();
  for (let i = 0; i < 3; i++) {
    s.wait(60);
    await s.run.tick();
  }
  s.wait(30); // incomplete minute: not charged
  assert.equal(s.run.total, 10000000n);
  const end = await s.run.stop();
  assert.equal(end.state, "settled");
  assert.equal(s.chainOf(s.run.channel).withdrawn, 10000000n);
  assert.deepEqual(s.errors, []);
});

test("0 minutes: everything is returned with the 0 commitment", async () => {
  const s = await running();
  s.wait(30);
  const end = await s.run.stop();
  assert.equal(end.state, "refunded");
  assert.equal(s.chainOf(s.run.channel).withdrawn, 0n);
  assert.deepEqual(s.fake.closes, ["close-zero"]);
});

test("0 minutes, never started: the payee closes", async () => {
  const s = setup();
  const { id, url } = await s.create();
  await s.client.join(url);
  assert.equal((await s.context.meter.close(id)).state, "refunded");
});

test("deposit used up: closes on its own for the total", async () => {
  const s = await running(setup(), 120);
  s.wait(60);
  await s.run.tick();
  s.wait(65);
  await s.run.tick();
  assert.equal(s.run.session.state, "settled");
  assert.equal(s.chainOf(s.run.channel).withdrawn, price(terms, 2));
});

test("deposit used up without the last signature: closes at N-1", async () => {
  const s = await running(setup(), 120);
  s.wait(60);
  await s.run.tick();
  s.wait(71);
  await s.context.meter.tick();
  assert.equal((await s.server()).state, "settled");
  assert.equal(s.chainOf(s.run.channel).withdrawn, price(terms, 1));
});

test("repeated, lower or forged signature: rejected", async () => {
  const s = await running();
  s.wait(60);
  await s.run.tick();
  const replay = () => s.http(`${s.url}/heartbeat`, { method: "POST", headers: { authorization: s.sent[0] } });
  assert.equal((await (await replay()).json()).error, "not_due");
  s.wait(60);
  assert.equal((await (await replay()).json()).error, "bad_amount"); // lower amount than due

  // Right amount with a made up signature: MPP verification rejects it.
  const decoded = JSON.parse(Buffer.from(s.sent[0].slice(8), "base64url").toString());
  const challenge = await s.http(`${s.url}/heartbeat`, { method: "POST" });
  const { Challenge, Credential } = await import("mppx");
  const forged = Credential.serialize({
    challenge: Challenge.fromResponse(challenge),
    payload: { ...decoded.payload, amount: price(terms, 2).toString(), signature: "ab".repeat(64) },
  });
  const response = await s.http(`${s.url}/heartbeat`, { method: "POST", headers: { authorization: forged } });
  assert.equal(response.status, 402);
  assert.equal((await s.server()).signedIntervals, 1);
});

test("stopping twice: a single close", async () => {
  const s = await running();
  s.wait(60);
  const [a, b] = await Promise.all([s.run.stop(), s.run.stop()]);
  assert.equal(a, b);
  const again = await s.context.meter.close(s.id);
  assert.equal(again.state, "settled");
  assert.deepEqual(s.fake.closes, ["close"]);
});

test("closed tab: pauses at the boundary and closes on abandonment", async () => {
  const s = await running();
  s.wait(60);
  await s.run.tick();
  s.wait(60 + 10); // nobody signs the second minute
  await s.context.meter.tick();
  let state = await s.server();
  assert.equal(state.pauseReason, "missed_heartbeat");
  assert.equal(state.runningMs, 120_000);
  s.wait(300);
  await s.context.meter.tick();
  state = await s.server();
  assert.equal(state.state, "settled");
  assert.equal(s.chainOf(s.run.channel).withdrawn, price(terms, 1));
});

test("a slow session does not block another one, in the same tick or the next", { timeout: 5000 }, async () => {
  const s = setup();
  const slow = await running(s);
  const fast = await running(s);
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const read = s.fake.chain.readChannel;
  let slowReads = 0;
  s.fake.chain.readChannel = async (channel) => {
    if (channel === slow.run.channel) {
      slowReads++;
      await gate;
    }
    return read(channel);
  };
  const until = async (done: () => Promise<boolean>) => {
    while (!(await done())) await new Promise((resolve) => setImmediate(resolve));
  };
  s.wait(70); // neither one signed the first minute
  const first = s.context.meter.tick(); // stays open on the slow session, listed first
  await until(async () => (await fast.server()).state === "paused");
  assert.equal((await slow.server()).state, "running");
  s.wait(300);
  await s.context.meter.tick(); // completes while the first one is still waiting
  assert.equal((await fast.server()).state, "refunded"); // nothing was signed
  assert.equal(slowReads, 1);
  release();
  await first;
  assert.equal((await slow.server()).state, "paused");
});

test("late heartbeat: sign and resume", async () => {
  const s = await running();
  s.wait(75);
  await s.context.meter.tick();
  assert.equal((await s.server()).state, "paused");
  await s.run.tick();
  await assert.doesNotReject(s.run.resume());
  assert.equal((await s.server()).state, "running");
});

test("server restart: pauses at what was signed and keeps the charge", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "meter-")), "store.json");
  const s = await running(setup({ store: fileStore(path) }));
  s.wait(60);
  await s.run.tick();
  s.wait(40);
  await s.restart();
  const state = await s.server();
  assert.equal(state.pauseReason, "server_restart");
  assert.equal(state.runningMs, 60_000);
  const end = await s.run.stop();
  assert.equal(end.state, "settled");
  assert.equal(s.chainOf(s.run.channel).withdrawn, price(terms, 1));
});

test("payer starts close_start: the server closes with what was signed", async () => {
  const s = await running();
  s.wait(60);
  await s.run.tick();
  s.chainOf(s.run.channel).closeStarted = true;
  s.wait(16);
  await s.context.meter.tick();
  assert.equal((await s.server()).state, "settled");
});

test("payer already refunded: the session ends as refunded", async () => {
  const s = await running();
  Object.assign(s.chainOf(s.run.channel), { closeStarted: true, balance: 0n });
  await s.context.meter.tick();
  assert.equal((await s.server()).state, "refunded");
});

test("the client does not sign early by its own clock", async () => {
  const s = setup();
  const local = { time: 0 };
  s.client = createClient({ ...s.clientOptions, now: () => local.time });
  const r = await running(s);
  s.wait(600); // server clock running ahead
  await r.run.tick();
  assert.equal(r.sent.length, 0);
});

test("the client rejects unexpected rates and authorizations", async () => {
  const s = setup();
  const { url } = await s.create();
  const strict = createClient({ ...s.clientOptions, maxRatePerHour: "10.00" });
  await assert.rejects(strict.join(url), /Rate higher/);

  const { deployOperation, CHANNEL_WASM_HASH, USDC_CONTRACT } = await import("../../protocol/src/index.ts");
  const op = deployOperation({
    funder: s.funder, payee: s.payee.publicKey(), token: USDC_CONTRACT, wasmHash: CHANNEL_WASM_HASH,
    commitmentKey: Buffer.alloc(32, 1), deposit: 100n, refundWaitingPeriod: 720, salt: Buffer.alloc(32, 2),
    operator: s.payee.publicKey(), feeBps: 0, feeRecipient: s.payee.publicKey(),
  });
  const { entry, channel } = fakeAuth(op);
  const expected = { funder: s.funder, channel, token: USDC_CONTRACT, deposit: 100n };
  assert.doesNotThrow(() => assertDeployAuth([entry], expected));
  assert.throws(() => assertDeployAuth([entry], { ...expected, deposit: 99n }));
  assert.throws(() => assertDeployAuth([entry, entry], expected));
});

test("the client refuses a refund window that would lock the deposit too long, before depositing", async () => {
  const s = setup();
  const { url } = await s.create();
  const proposing = (refundWaitingPeriod: number, max?: number) => createClient({
    ...s.clientOptions, maxRefundWaitingPeriod: max,
    fetch: async (input, init) => {
      const response = await s.clientOptions.fetch!(input, init);
      return Response.json({ ...await response.json(), refundWaitingPeriod }, { status: response.status });
    },
  });
  const pending: unknown[] = [];
  const onPending = (deposit: unknown) => pending.push(deposit);
  await assert.rejects(proposing(17_281).join(url, { onPending }), /Refund window/);
  await assert.rejects(proposing(720, 100).join(url, { onPending }), /Refund window/);
  assert.equal(pending.length, 0);
});

test("the server does not sponsor a different deploy or accept a repeated seq", async () => {
  const s = setup();
  const { url } = await s.create();
  let body = "";
  s.client = createClient({
    ...s.clientOptions,
    fetch: async (input, init) => {
      if (String(input).endsWith("/channel")) {
        body = init!.body as string;
        const message = JSON.parse(body);
        message.commitmentKey = "11".repeat(32); // does not match func
        return s.http(input, { ...init, body: JSON.stringify(message) });
      }
      return s.http(input, init);
    },
  });
  await assert.rejects(s.client.join(url), /does not match/);

  const ok = await running();
  let control = "";
  const spy = createClient({
    ...ok.clientOptions,
    fetch: async (input, init) => {
      if (String(input).endsWith("/control")) control = init!.body as string;
      return ok.http(input, init);
    },
  });
  const run = await spy.join(ok.url);
  await run.pause();
  const replay = await ok.http(`${ok.url}/control`, { method: "POST", body: control });
  assert.equal((await replay.json()).error, "bad_seq");
});

test("payee cuts off and resumes: the client signs again", async () => {
  const s = await running();
  s.wait(30);
  await s.context.meter.pause(s.id);
  s.wait(3);
  await s.run.tick(); // the client learns about the pause
  s.wait(20);
  await s.context.meter.resume(s.id);
  s.wait(2);
  await s.run.tick(); // and that it resumed
  s.wait(30);
  await s.run.tick();
  assert.equal((await s.server()).signedIntervals, 1);
});

test("nobody resumes the other side's pause", async () => {
  const s = await running();
  await s.run.pause();
  await assert.rejects(s.context.meter.resume(s.id), /Paused by the payer/);
  await s.run.resume();
  await s.context.meter.pause(s.id);
  await assert.rejects(s.run.resume(), /Paused by the payee/);
});

test("deposit leaves but the payee does not confirm: the channel is known and no second deposit happens", async () => {
  const t = setup();
  const { url } = await t.create();
  const deploy = t.fake.chain.deploy;
  let deploys = 0;
  t.fake.chain.deploy = async (func, auth) => {
    deploys++;
    await deploy(func, auth); // the money already left
    throw new Error("cut off before confirming");
  };
  let pending: PendingDeposit | null = null;
  await assert.rejects(t.client.join(url, { onPending: (p) => (pending = p) }));
  assert.equal(t.chainOf(pending!.channel).balance, depositFor(terms));

  // Another tab (no sessionStorage) cannot open a second channel, not even after expiry.
  t.ledger.now = 1000;
  const otra = createClient({ ...t.clientOptions, storage: undefined });
  await assert.rejects(otra.join(url, { pending }), { code: "pending_deposit" });

  // The same tab, reloaded, resends the same message.
  const run = await createClient(t.clientOptions).join(url, { pending });
  assert.equal(run.channel, pending!.channel);
  assert.equal(run.session.state, "funded");
  assert.equal(deploys, 1);
});

test("if the deposit never left, it can be retried once the signature expires", async () => {
  const t = setup();
  const { url } = await t.create();
  const deploy = t.fake.chain.deploy;
  t.fake.chain.deploy = async () => {
    throw new Error("the network rejected the submission");
  };
  let first: PendingDeposit | null = null;
  await assert.rejects(t.client.join(url, { onPending: (p) => (first = p) }));
  t.fake.chain.deploy = deploy;
  t.ledger.now = 1000;
  const run = await t.client.join(url, { pending: first });
  assert.notEqual(run.channel, first!.channel);
  assert.equal(run.session.state, "funded");
});
