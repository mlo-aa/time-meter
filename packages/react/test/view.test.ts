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
const RECOVER = "Recuperar mi depósito";

test("recuperar: solo con depósito sin iniciar, en pausa o sin servidor", () => {
  for (const state of ["funded", "paused"] as const) {
    const html = render({ session: session(state) });
    assert.ok(html.includes(RECOVER), state);
    assert.ok(html.includes("60 min."), "explica la espera");
  }
  for (const state of ["created", "running", "closing", "settled", "refunded"] as const) {
    assert.ok(!render({ session: session(state) }).includes(RECOVER), state);
  }
  assert.ok(render({ session: session("running"), unreachable: true }).includes(RECOVER));
});

test("muestra tarifa, tiempo y total; al final, cobrado y devuelto", () => {
  const live = render({ session: session("running"), runningMs: 125_000, total: 6666666n });
  for (const text of ["20.00 USDC/h", "02:05", "0.6666666 <small>USDC</small>", "Pausar", "Terminar"]) {
    assert.ok(live.includes(text), text);
  }
  const end = render({ session: session("settled", { signedAmount: "10000000" }) });
  assert.ok(end.includes("Cobrado") && end.includes("19.00 USDC") && !end.includes("Terminar"));
});

test("la espera del reembolso bloquea el botón; una pausa del cobrador no se reanuda", () => {
  const waiting = render({ refund: { step: "waiting", readyAt: 90_000 } });
  assert.match(waiting, /disabled="">Disponible en 01:30/);
  assert.ok(!render({ session: session("paused", { pauseReason: "payee" }) }).includes("Reanudar"));
});

test("sin servidor se bloquea todo menos recuperar; al terminar no dice que no responde", () => {
  const html = render({ unreachable: true });
  assert.match(html, /disabled="">Empezar/);
  assert.match(html, /disabled="">Terminar/);
  assert.match(html, /<button type="button">Recuperar mi depósito/);
  assert.ok(!render({ session: session("refunded"), unreachable: true }).includes("no responde"));
});

test("depósito sin confirmar: aparece recuperar y no se ofrece depositar otra vez", () => {
  const html = render({ session: session("created"), controllable: false, pending: true });
  assert.ok(html.includes(RECOVER) && html.includes("Reintentar la confirmación"));
  assert.ok(!html.includes("Depositar 20.00"));
});
