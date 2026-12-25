// Lo que se ve. Sin estado propio: todo llega por props.
import { formatUnits, isFinal, price, type Descriptor, type State } from "@time-meter/protocol";

export type RefundPhase =
  | { step: "idle" }
  | { step: "waiting"; readyAt: number };

export interface ViewProps {
  session: Descriptor | null;
  /** Reloj y total según este navegador. */
  runningMs: number;
  total: bigint;
  /** Este navegador abrió el canal y puede manejar el reloj. */
  controllable: boolean;
  /** El servidor del cobrador no responde. */
  unreachable: boolean;
  busy: boolean;
  message: string | null;
  refund: RefundPhase;
  /** Se envió un depósito y el cobrador no lo confirmó. */
  pending?: boolean;
  now: number;
  onDeposit(): void;
  onStart(): void;
  onPause(): void;
  onResume(): void;
  onStop(): void;
  onStartRefund(): void;
  onRefund(): void;
  className?: string;
}

/** "20.0000000" -> "20.00"; conserva los decimales que no sean cero. */
export const money = (units: bigint) => formatUnits(units).replace(/(\.\d\d\d*?)0+$/, "$1");

export function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  const mmss = `${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mmss}` : mmss;
}

/** ~5 s por ledger en Stellar. */
export const waitMinutes = (ledgers: number) => Math.max(1, Math.ceil((ledgers * 5) / 60));

const LABEL: Record<State, string> = {
  created: "Sin depósito", funded: "Lista para empezar", running: "Corriendo", paused: "En pausa",
  closing: "Cerrando…", settled: "Liquidada", refunded: "Reembolsada", expired: "Vencida",
};
const PAUSE = {
  payer: "", payee: "Pausada por el cobrador.",
  missed_heartbeat: "Se pausó porque faltó una firma.",
  server_restart: "Se pausó porque el servidor se reinició.",
} as const;

const CSS = `
.tm{box-sizing:border-box;max-width:22rem;padding:1.25rem;border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:14px;font:inherit;line-height:1.4}
.tm *{box-sizing:border-box}
.tm-state{margin:0;font-size:.85rem;opacity:.7}
.tm-amount{margin:.25rem 0 0;font-size:3.25rem;line-height:1.1;font-weight:700;font-variant-numeric:tabular-nums}
.tm-amount small{font-size:1rem}
.tm-time{margin:0 0 .75rem;font-size:1.25rem;font-weight:600;font-variant-numeric:tabular-nums}
.tm dl{display:grid;grid-template-columns:1fr auto;gap:.25rem 1rem;margin:0 0 1rem}
.tm dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.tm button{width:100%;margin-top:.5rem;padding:.75rem;border:1px solid color-mix(in srgb,currentColor 30%,transparent);border-radius:10px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.tm button.tm-main{background:#1a1a1a;border-color:#1a1a1a;color:#fff}
.tm button:disabled{opacity:.45;cursor:default}
.tm-note{margin:.75rem 0 0;font-size:.85rem;opacity:.8;overflow-wrap:anywhere}
.tm-recover{margin-top:1rem;padding-top:.75rem;border-top:1px solid color-mix(in srgb,currentColor 18%,transparent)}
`;

export function TimeMeterView(p: ViewProps) {
  const s = p.session;
  if (!s) {
    return (
      <section className={`tm ${p.className ?? ""}`}>
        <style>{CSS}</style>
        <p className="tm-state" role="status">{p.message ?? "Cargando…"}</p>
      </section>
    );
  }
  const terms = {
    ratePerHour: BigInt(s.ratePerHour), granularitySec: s.granularitySec, maxDurationSec: s.maxDurationSec,
  };
  const final = isFinal(s.state);
  const deposit = BigInt(s.deposit);
  const charged = BigInt(s.signedAmount);
  // Sin depósito en juego no hay nada que recuperar.
  const unconfirmed = s.state === "created" && !!p.pending;
  const recoverable = !final && (unconfirmed || (!!s.channel &&
    (s.state === "funded" || s.state === "paused" || p.unreachable || p.refund.step !== "idle")));
  const interval = price(terms, 1);
  // Todo menos la recuperación necesita al servidor.
  const offline = p.busy || p.unreachable;

  return (
    <section className={`tm ${p.className ?? ""}`}>
      <style>{CSS}</style>
      <p className="tm-state" role="status">
        {p.unreachable && !final ? "El cobrador no responde" : LABEL[s.state]}
      </p>
      <p className="tm-amount">{money(final ? charged : p.total)} <small>USDC</small></p>
      <p className="tm-time">{clock(final ? s.runningMs : p.runningMs)}</p>
      <dl>
        <dt>Tarifa</dt><dd>{money(terms.ratePerHour)} USDC/h</dd>
        {final && <><dt>Cobrado</dt><dd>{money(charged)} USDC</dd></>}
        <dt>{final ? "Devuelto" : "Depósito"}</dt><dd>{money(final ? deposit - charged : deposit)} USDC</dd>
      </dl>

      {unconfirmed && (
        <p className="tm-note">Tu depósito pudo haber salido, pero el cobrador no lo confirmó.</p>
      )}
      {s.state === "created" && p.refund.step === "idle" && (
        <>
          <button type="button" className="tm-main" disabled={offline} onClick={p.onDeposit}>
            {unconfirmed ? "Reintentar la confirmación" : `Depositar ${money(deposit)} USDC`}
          </button>
          <p className="tm-note">
            Se cobra cada {s.granularitySec} s completos ({money(interval)} USDC). Lo que no usés vuelve a tu wallet.
          </p>
        </>
      )}
      {p.controllable && s.state === "funded" && (
        <button type="button" className="tm-main" disabled={offline} onClick={p.onStart}>Empezar</button>
      )}
      {p.controllable && s.state === "running" && (
        <button type="button" disabled={offline} onClick={p.onPause}>Pausar</button>
      )}
      {p.controllable && s.state === "paused" && s.pauseReason !== "payee" && (
        <button type="button" disabled={offline} onClick={p.onResume}>Reanudar</button>
      )}
      {p.controllable && (s.state === "funded" || s.state === "running" || s.state === "paused") && (
        <button type="button" className={s.state === "funded" ? undefined : "tm-main"} disabled={offline} onClick={p.onStop}>
          Terminar
        </button>
      )}
      {s.pauseReason && PAUSE[s.pauseReason] && <p className="tm-note">{PAUSE[s.pauseReason]}</p>}

      {recoverable && (
        <div className="tm-recover">
          {p.refund.step === "idle" && (
            <>
              <button type="button" disabled={p.busy} onClick={p.onStartRefund}>Recuperar mi depósito</button>
              <p className="tm-note">
                Usalo si el cobrador no responde. Son dos confirmaciones con tu passkey y entre ellas hay que
                esperar aproximadamente {waitMinutes(s.refundWaitingPeriod)} min.
                {p.controllable && !p.unreachable &&
                  " Si el cobrador responde, «Terminar» te devuelve lo no usado de inmediato."}
                {" "}Lo que ya firmaste se le puede pagar al cobrador.
              </p>
            </>
          )}
          {p.refund.step === "waiting" && (
            <>
              <button type="button" disabled={p.busy || p.now < p.refund.readyAt} onClick={p.onRefund}>
                {p.now < p.refund.readyAt
                  ? `Disponible en ${clock(p.refund.readyAt - p.now)}`
                  : "Reclamar el depósito"}
              </button>
              <p className="tm-note">Pedido enviado. Podés cerrar la página y volver en este mismo navegador.</p>
            </>
          )}
        </div>
      )}

      {s.settlementTx && (
        <p className="tm-note">
          <a href={`https://stellar.expert/explorer/testnet/tx/${s.settlementTx}`} target="_blank" rel="noopener noreferrer">
            Ver la transacción
          </a>
        </p>
      )}
      {p.message && <p className="tm-note" role="alert">{p.message}</p>}
    </section>
  );
}
