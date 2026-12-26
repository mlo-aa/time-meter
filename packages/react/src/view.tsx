// Lo que se ve. Sin estado propio: todo llega por props.
import { formatUnits, isFinal, price, type Descriptor, type State } from "@time-meter/protocol";
import { MARK_32 } from "./mark.ts";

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

/** Solo para mostrar: dos decimales, y hasta cuatro cuando hacen falta. El valor exacto va en `title`. */
export function moneyDisplay(units: bigint) {
  const sign = units < 0n ? "-" : "";
  const shown = ((units < 0n ? -units : units) + 500n) / 1000n;
  const decimals = String(shown % 10000n).padStart(4, "0").replace(/0{1,2}$/, "");
  return `${sign}${shown / 10000n}.${decimals}`;
}

/** Un monto en pantalla, con el exacto al pasar el puntero. */
export const Amount = ({ units, unit = "USDC" }: { units: bigint; unit?: string }) => (
  <span className="tm-money" title={`${money(units)} USDC`}>{moneyDisplay(units)}{unit && ` ${unit}`}</span>
);

export function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  const mmss = `${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mmss}` : mmss;
}

/** ~5 s por ledger en Stellar. */
export const waitMinutes = (ledgers: number) => Math.max(1, Math.ceil((ledgers * 5) / 60));

const LABEL: Record<State, string> = {
  created: "No deposit", funded: "Ready to start", running: "Running", paused: "Paused",
  closing: "Closing…", settled: "Settled", refunded: "Refunded", expired: "Expired",
};
const PAUSE = {
  payer: "", payee: "Paused by the payee.",
  missed_heartbeat: "Paused because a signature was missing.",
  server_restart: "Paused because the server restarted.",
} as const;

const CSS = `
.tm{box-sizing:border-box;max-width:24rem;background:#fff;color:#000;border:1px solid rgba(0,0,0,.14);border-radius:18px;box-shadow:0 18px 45px #0000001a;overflow:hidden;font:15px/1.4 Inter,-apple-system,BlinkMacSystemFont,sans-serif;text-align:left}
.tm *{box-sizing:border-box}
.tm-money{white-space:nowrap}
.tm-head{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.9rem 1.25rem;border-bottom:1px solid rgba(0,0,0,.14)}
.tm-brand{display:flex;align-items:center;gap:.55rem;font-weight:700;font-size:1.1rem;letter-spacing:-.02em}
.tm-state{display:inline-flex;align-items:center;gap:.4rem;margin:0;padding:.25rem .7rem;border:1px solid rgba(0,0,0,.3);border-radius:99px;font:600 .75rem "IBM Plex Mono",ui-monospace,SFMono-Regular,monospace}
.tm-state[data-state=running]{background:#ffc400;border-color:#ffc400}
.tm-state[data-state=running]::before{content:"";width:7px;height:7px;border-radius:50%;background:#d61f26;animation:tm-pulse 1.4s ease-in-out infinite}
.tm-state[data-state=paused],.tm-state[data-state=closing],.tm-state[data-state=refunded]{background:#f6f6f6;border-color:rgba(0,0,0,.14)}
.tm-state[data-state=settled]{background:#000;border-color:#000;color:#fff}
@keyframes tm-pulse{50%{opacity:.25}}
@media(prefers-reduced-motion:reduce){.tm-state::before{animation:none!important}}
.tm-body{padding:1.25rem}
.tm-label{margin:0;font:500 .75rem "IBM Plex Mono",ui-monospace,monospace;color:rgba(0,0,0,.58)}
.tm-time,.tm-amount,.tm-boxes dd,.tm-rate,.tm-tx{font-family:"IBM Plex Mono",ui-monospace,SFMono-Regular,monospace;font-variant-numeric:tabular-nums}
.tm-time{margin:.2rem 0 .8rem;font-size:3.1rem;line-height:1.1;font-weight:600;letter-spacing:-.05em}
.tm-bar{display:flex;gap:4px;margin-bottom:1.1rem}
.tm-bar i{flex:1;height:9px;border-radius:99px;background:#e6e6e6}
.tm-bar i[data-on]{background:#d61f26}
.tm[data-state=paused] .tm-bar i[data-on]{background:#000}
.tm-boxes{display:grid;grid-template-columns:1fr 1fr;margin:0 0 1rem;border:1px solid rgba(0,0,0,.14);border-radius:12px}
.tm-boxes div{padding:.7rem .9rem;min-width:0}
.tm-boxes div+div{border-left:1px solid rgba(0,0,0,.14)}
.tm-boxes dt{font:500 .72rem "IBM Plex Mono",ui-monospace,monospace;color:rgba(0,0,0,.58)}
.tm-boxes dd{margin:.15rem 0 0;font-size:clamp(.95rem,4.4vw,1.2rem);font-weight:600}
.tm-boxes p{margin:0}
.tm-amount{color:#d61f26}
.tm-rate,.tm-tx{margin:0 0 .75rem;font-size:.78rem;color:rgba(0,0,0,.58)}
.tm-tx a{color:#d61f26;font-weight:600}
.tm-actions{display:flex;flex-wrap:wrap;gap:.6rem}
.tm-actions button{flex:1 1 8rem}
.tm button{min-height:2.75rem;padding:.6rem 1.1rem;border:1px solid rgba(0,0,0,.3);border-radius:99px;background:#fff;color:#000;font:600 .93rem Inter,-apple-system,sans-serif;cursor:pointer}
.tm button.tm-main{background:#000;border-color:#000;color:#fff}
.tm button.tm-settle{background:#d61f26;border-color:#d61f26;color:#fff}
.tm button:disabled{opacity:.45;cursor:default}
.tm-note{margin:.75rem 0 0;font-size:.82rem;color:rgba(0,0,0,.66);overflow-wrap:anywhere}
.tm-recover{margin-top:1rem;padding-top:.75rem;border-top:1px solid rgba(0,0,0,.14)}
.tm-recover button{width:100%}
`;

const SEGMENTS = 20;

function Head({ state, label }: { state?: State; label?: string }) {
  return (
    <header className="tm-head">
      <span className="tm-brand">
        <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" dangerouslySetInnerHTML={{ __html: MARK_32 }} />
        maria
      </span>
      {label && <p className="tm-state" role="status" data-state={state}>{label}</p>}
    </header>
  );
}

export function TimeMeterView(p: ViewProps) {
  const s = p.session;
  if (!s) {
    return (
      <section className={`tm ${p.className ?? ""}`}>
        <style>{CSS}</style>
        <Head label={p.message ?? "Loading…"} />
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

  const ms = final ? s.runningMs : p.runningMs;
  const filled = Math.min(SEGMENTS, Math.round((ms / (s.maxDurationSec * 1000)) * SEGMENTS));
  const lost = p.unreachable && !final;

  return (
    <section className={`tm ${p.className ?? ""}`} data-state={s.state}>
      <style>{CSS}</style>
      <Head state={lost ? undefined : s.state} label={lost ? "The payee is not responding" : LABEL[s.state]} />
      <div className="tm-body">
      <p className="tm-label">{s.state === "settled" ? "settled on Stellar" : "elapsed time"}</p>
      <p className="tm-time">{clock(ms)}</p>
      <div className="tm-bar" aria-hidden="true">
        {Array.from({ length: SEGMENTS }, (_, i) => <i key={i} data-on={i < filled ? "" : undefined} />)}
      </div>
      <dl className="tm-boxes">
        <div>
          <dt>{final ? "Charged" : "accrued"}</dt>
          <dd><p className="tm-amount"><Amount units={final ? charged : p.total} /></p></dd>
        </div>
        <div>
          <dt>{final ? "Returned" : "deposit"}</dt>
          <dd><Amount units={final ? deposit - charged : deposit} /></dd>
        </div>
      </dl>
      <p className="tm-rate">rate: <Amount units={terms.ratePerHour} unit="" /> USDC/h · every {s.granularitySec} s</p>
      {s.settlementTx && (
        <p className="tm-tx">
          <a href={`https://stellar.expert/explorer/testnet/tx/${s.settlementTx}`} target="_blank" rel="noopener noreferrer">
            tx: {s.settlementTx.slice(0, 4)}…{s.settlementTx.slice(-4)} · stellar.expert ↗
          </a>
        </p>
      )}

      {unconfirmed && (
        <p className="tm-note">Your deposit may have been sent, but the payee did not confirm it.</p>
      )}
      {s.state === "created" && p.refund.step === "idle" && (
        <>
          <button type="button" className="tm-main" disabled={offline} onClick={p.onDeposit} title={`${money(deposit)} USDC`}>
            {unconfirmed ? "Retry the confirmation" : `Deposit ${moneyDisplay(deposit)} USDC`}
          </button>
          <p className="tm-note">
            Charged every full {s.granularitySec} s (<Amount units={interval} />). What you do not use goes back to your wallet.
          </p>
        </>
      )}
      {p.controllable && (s.state === "funded" || s.state === "running" || s.state === "paused") && (
        <div className="tm-actions">
          {s.state === "funded" && (
            <button type="button" className="tm-main" disabled={offline} onClick={p.onStart}>Start</button>
          )}
          {s.state === "running" && <button type="button" disabled={offline} onClick={p.onPause}>Pause</button>}
          {s.state === "paused" && s.pauseReason !== "payee" && (
            <button type="button" className="tm-main" disabled={offline} onClick={p.onResume}>Resume</button>
          )}
          <button type="button" className={s.state === "funded" ? undefined : "tm-settle"} disabled={offline} onClick={p.onStop}>
            End &amp; settle
          </button>
        </div>
      )}
      {s.pauseReason && PAUSE[s.pauseReason] && <p className="tm-note">{PAUSE[s.pauseReason]}</p>}

      {recoverable && (
        <div className="tm-recover">
          {p.refund.step === "idle" && (
            <>
              <button type="button" disabled={p.busy} onClick={p.onStartRefund}>Recover my deposit</button>
              <p className="tm-note">
                Use this if the payee does not respond. It takes two passkey confirmations, about
                {" "}{waitMinutes(s.refundWaitingPeriod)} min apart.
                {p.controllable && !p.unreachable &&
                  " If the payee responds, “End & settle” returns the unused amount right away."}
                {" "}What you already signed can still be paid to the payee.
              </p>
            </>
          )}
          {p.refund.step === "waiting" && (
            <>
              <button type="button" disabled={p.busy || p.now < p.refund.readyAt} onClick={p.onRefund}>
                {p.now < p.refund.readyAt
                  ? `Available in ${clock(p.refund.readyAt - p.now)}`
                  : "Claim the deposit"}
              </button>
              <p className="tm-note">Request sent. You can close the page and come back in this same browser.</p>
            </>
          )}
        </div>
      )}

      {p.message && <p className="tm-note" role="alert">{p.message}</p>}
      </div>
    </section>
  );
}
