// Modo plataforma: el servidor cierra como operador y no tiene la llave del cobrador.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { createMeter } from "../../server/src/index.ts";
import { createClient } from "../src/index.ts";
import { feeOf } from "../../protocol/src/index.ts";
import { setup } from "./harness.ts";

function platform(bps = 250) {
  const operator = Keypair.random();
  const recipient = Keypair.random().publicKey();
  const t = setup({ payee: undefined, operator, fee: { bps, recipient } });
  return { ...t, operator, recipient };
}
const session = (t: ReturnType<typeof platform>, payee = Keypair.random().publicKey()) =>
  t.context.meter.createSession({ payee, ratePerHour: "20.00", granularitySec: 60, maxDurationSec: 3600 });

test("cada sesión paga a su cobrador, con la comisión fijada al crearla", async () => {
  const t = platform();
  const payee = Keypair.random().publicKey();
  const { id, url } = await session(t, payee);
  const run = await t.client.join(url);
  const d = run.session;
  assert.deepEqual([d.payee, d.operator, d.feeBps, d.feeRecipient],
    [payee, t.operator.publicKey(), 250, t.recipient]);
  assert.equal(t.chainOf(run.channel).to, payee);
  await run.start();
  t.wait(180);
  await run.tick();
  await run.stop();
  const end = await t.context.meter.get(id);
  assert.equal(end.state, "settled");
  assert.equal(end.settledAmount, "10000000");
  assert.ok(end.endedAt! >= end.createdAt);
  assert.equal(feeOf(BigInt(end.settledAmount!), end.feeBps), 250_000n);
});

test("el pagador puede poner un tope a la comisión", async () => {
  const t = platform(500);
  const { url } = await session(t);
  await assert.rejects(createClient({ ...t.clientOptions, maxFeeBps: 100 }).join(url), /Comisión mayor/);
});

test("no se acepta un canal ya desplegado con otro operador o sin comisión", async () => {
  for (const change of [{ operator: "otro" }, { feeBps: 0 }, { feeRecipient: "otro" }]) {
    const t = platform();
    const deploy = t.fake.chain.deploy;
    t.fake.chain.deploy = async (func, auth) => {
      const tx = await deploy(func, auth);
      const channel = await t.fake.chain.channelAddress(func);
      Object.assign(t.chainOf(channel), change);
      return tx;
    };
    const { url } = await session(t);
    await assert.rejects(t.client.join(url), /no coincide/, JSON.stringify(change));
  }
});

test("comisión sobre el tope y medidor sin llave: no arrancan", () => {
  assert.throws(() => platform(1001), /comisión/);
  assert.throws(() => createMeter({ baseUrl: "http://x.test", store: {} as never }), /payee|operator/);
});

test("en modo propio solo se cobra para la cuenta de la llave", async () => {
  const t = setup();
  await assert.rejects(t.context.meter.createSession({
    payee: Keypair.random().publicKey(), ratePerHour: "20.00", granularitySec: 60, maxDurationSec: 3600,
  }), /payee/);
});
