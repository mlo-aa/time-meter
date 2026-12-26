import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Descriptor, State } from "../../protocol/src/index.ts";
import { TimeMeterView, type ViewProps } from "../dist/index.js";

const session = (state: State, extra: Partial<Descriptor> = {}): Descriptor => ({
  v: "time-meter/2", sessionId: "x", network: "stellar:testnet", payee: "G", token: "C",
  operator: "G", feeBps: 0, feeRecipient: "G", settledAmount: null, createdAt: 0, endedAt: null,
  channelWasmHash: "00", ratePerHour: "200000000", granularitySec: 60, maxDurationSec: 3600,
  deposit: "200000000", graceSec: 10, abandonSec: 300, refundWaitingPeriod: 720, state,
  pauseReason: null, channel: state === "created" ? null : "C", runningMs: 0, signedIntervals: 0,
  signedAmount: "0", settlementTx: null, ...extra,
});
const nothing = () => {};
const render = (props: Partial<ViewProps>) => renderToStaticMarkup(createElement(TimeMeterView, {
  session: session("funded"), runningMs: 0, total: 0n, controllable: true, unreachable: false,
  busy: false, message: null, refund: { step: "idle" }, now: 0, onDeposit: nothing, onStart: nothing,
  onPause: nothing, onResume: nothing, onStop: nothing, onStartRefund: nothing, onRefund: nothing,
  ...props,
}));
const RECOVER = "Recover my deposit";

test("recuperar: solo con depósito sin iniciar, en pausa o sin servidor", () => {
  for (const state of ["funded", "paused"] as const) {
    const html = render({ session: session(state) });
    assert.ok(html.includes(RECOVER), state);
    assert.ok(html.includes("60 min apart"), "explica la espera");
  }
  for (const state of ["created", "running", "closing", "settled", "refunded"] as const) {
    assert.ok(!render({ session: session(state) }).includes(RECOVER), state);
  }
  assert.ok(render({ session: session("running"), unreachable: true }).includes(RECOVER));
});

test("muestra tarifa, tiempo y total; al final, cobrado y devuelto", () => {
  const live = render({ session: session("running"), runningMs: 125_000, total: 6666666n });
  for (const text of ['title="20.00 USDC">20.00</span> USDC/h', "02:05", 'title="0.6666666 USDC">0.6667 USDC</span>', "Pause", "End &amp; settle"]) {
    assert.ok(live.includes(text), text);
  }
  assert.ok(!live.includes(">0.6666666"), "en pantalla se redondea; el exacto queda en title");
  const end = render({ session: session("settled", { signedAmount: "10000000" }) });
  assert.ok(end.includes("Charged") && end.includes("19.00 USDC") && !end.includes("End &amp; settle"));
});

test("la espera del reembolso bloquea el botón; una pausa del cobrador no se reanuda", () => {
  const waiting = render({ refund: { step: "waiting", readyAt: 90_000 } });
  assert.match(waiting, /disabled="">Available in 01:30/);
  assert.ok(!render({ session: session("paused", { pauseReason: "payee" }) }).includes("Resume"));
});

test("sin servidor se bloquea todo menos recuperar; al terminar no dice que no responde", () => {
  const html = render({ unreachable: true });
  assert.match(html, /disabled="">Start/);
  assert.match(html, /disabled="">End &amp; settle/);
  assert.match(html, /<button type="button">Recover my deposit/);
  assert.ok(!render({ session: session("refunded"), unreachable: true }).includes("not responding"));
});

test("depósito sin confirmar: aparece recuperar y no se ofrece depositar otra vez", () => {
  const html = render({ session: session("created"), controllable: false, pending: true });
  assert.ok(html.includes(RECOVER) && html.includes("Retry the confirmation"));
  assert.ok(!html.includes("Deposit 20.00"));
});
