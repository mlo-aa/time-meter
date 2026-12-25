import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CHANNEL_WASM_HASH, NETWORK, USDC_CONTRACT, VERSION, type Descriptor } from "@time-meter/protocol";
import { TimeMeterView } from "../../../packages/react/src/view.tsx";

const base: Descriptor = {
  v: VERSION, sessionId: "vista-previa", network: NETWORK, payee: "G…", operator: "G…", feeBps: 0, feeRecipient: "G…",
  settledAmount: null, createdAt: 0, endedAt: null, token: USDC_CONTRACT,
  channelWasmHash: CHANNEL_WASM_HASH, ratePerHour: "200000000", granularitySec: 60, maxDurationSec: 3600,
  deposit: "200000000", graceSec: 10, abandonSec: 300, refundWaitingPeriod: 720, state: "created",
  pauseReason: null, channel: null, runningMs: 0, signedIntervals: 0, signedAmount: "0", settlementTx: null,
};
const used = { channel: "C…", runningMs: 600_000, signedIntervals: 10, signedAmount: "33333333" };
const STATES: Record<string, { session: Descriptor | null; message?: string; unreachable?: boolean }> = {
  Cargando: { session: null },
  "Sin apartado": { session: base },
  Corriendo: { session: { ...base, ...used, state: "running" } },
  "En pausa": { session: { ...base, ...used, state: "paused", pauseReason: "payer" } },
  Terminada: { session: { ...base, ...used, state: "settled" } },
  Error: { session: { ...base, ...used, state: "paused", pauseReason: "missed_heartbeat" }, unreachable: true },
};
const nothing = () => {};

function Preview() {
  const [name, setName] = useState("Corriendo");
  const state = STATES[name];
  return (
    <>
      <div className="selector" role="group" aria-label="Estado de la vista previa">
        {Object.keys(STATES).map((key) => (
          <button type="button" key={key} aria-pressed={key === name} onClick={() => setName(key)}>{key}</button>
        ))}
      </div>
      <TimeMeterView
        session={state.session}
        runningMs={state.session?.runningMs ?? 0}
        total={BigInt(state.session?.signedAmount ?? "0")}
        controllable unreachable={!!state.unreachable} busy={false} message={state.message ?? null}
        refund={{ step: "idle" }} now={0}
        onDeposit={nothing} onStart={nothing} onPause={nothing} onResume={nothing}
        onStop={nothing} onStartRefund={nothing} onRefund={nothing}
      />
    </>
  );
}
createRoot(document.getElementById("vista")!).render(<Preview />);
