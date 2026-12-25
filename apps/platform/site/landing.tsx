import { depositFor, price, type Terms } from "@time-meter/protocol";
import { clock, money } from "../../../packages/react/src/view.tsx";
import { Page } from "./layout.tsx";

// La demo usa el mismo cálculo que el cobro real: los cuadros se calculan al compilar.
const TERMS: Terms = { ratePerHour: 200_000_000n, granularitySec: 60, maxDurationSec: 3600 };
const two = (units: bigint) => {
  const [int, dec = ""] = money(units).split(".");
  return `${int}.${dec.padEnd(2, "0").slice(0, 2)}`;
};
const FRAMES = Array.from({ length: 61 }, (_, k) => [clock(k * 60_000), two(price(TERMS, k))]);
const START = 10;

const CASES = [
  ["Tutoring", "The class took 40 minutes instead of an hour: 40 are charged."],
  ["Coworking", "Someone who drops in for a while pays for that while, with no day passes."],
  ["Equipment rental", "The projector is charged while it is on and reserved for someone."],
  ["Consulting", "A short call is not rounded up to an hour."],
];
const FAQ = [
  ["What if I do not use everything I set aside?", "The unused amount goes back to your wallet when the session closes."],
  ["What if the payee disappears?", "You can recover your deposit with your passkey, after a waiting period of about an hour. What you had already authorized can still be paid to them."],
  ["Does Time Meter hold my money?", "No. The deposit sits in a contract on the Stellar network, not in an account of ours."],
  ["Can I use it with real money?", "Not yet. The contract is not audited and the legal review is pending."],
  ["Are partial intervals charged?", "No. Only full intervals; the one in progress is not charged."],
];

export function Landing() {
  return (
    <Page title="Time Meter: charge for the time used" script="/landing.js"
      description="A taximeter for services: the time used is charged and the rest is returned. Test version on Stellar.">
      <section className="franja">
        <div className="ancho portada">
          <div>
            <h1>Charge for the time that is used. Not a minute more.</h1>
            <p>Time Meter is a taximeter for your service: the payer sets aside a maximum, the amount runs while it lasts and the rest goes back.</p>
            <div className="botones">
              <a className="boton" href="/app/">I want to charge</a>
              <a className="boton claro" href="/docs/inicio/">I want to integrate it</a>
            </div>
          </div>
          <div className="taxi" id="taxi" data-frames={JSON.stringify(FRAMES)} data-start={START}>
            <span className="bandera">Running</span>
            <div className="cifra" aria-hidden="true" id="monto">{FRAMES[START][1]}</div>
            <b>USDC · <span id="reloj">{FRAMES[START][0]}</span></b>
            <dl className="recibo">
              <div><dt>Hourly rate</dt><dd>{money(TERMS.ratePerHour)}</dd></div>
              <div><dt>Maximum deposit</dt><dd>{money(depositFor(TERMS))}</dd></div>
            </dl>
            <button type="button" id="pausa" aria-pressed="false">Pause demo</button>
            <p className="nota">Sped-up demo: one minute passes in under half a second.</p>
          </div>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>How it works</h2>
          <ol className="rejilla">
            <li className="tarjeta"><span className="paso">1</span><h3>A maximum is set aside</h3><p>The payer sees the rate and the cap before accepting, and confirms with fingerprint or face.</p></li>
            <li className="tarjeta"><span className="paso">2</span><h3>The meter runs</h3><p>The amount goes up in full intervals. It can be paused, and if the phone stops responding, it pauses itself.</p></li>
            <li className="tarjeta"><span className="paso">3</span><h3>Charge and return</h3><p>At the end, the payee gets what was used and the rest goes back to the payer.</p></li>
          </ol>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>What it is for</h2>
          <ul className="rejilla">
            {CASES.map(([name, text]) => <li className="tarjeta" key={name}><h3>{name}</h3><p>{text}</p></li>)}
          </ul>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>Pick your path</h2>
          <div className="rejilla">
            <div className="tarjeta">
              <h3>I want to charge</h3>
              <p>Sign in with fingerprint or face, create a session, share the link and watch what you earn, no code needed. With test money.</p>
              <a className="boton" href="/app/">Start charging</a>
            </div>
            <div className="tarjeta">
              <h3>I want to integrate it</h3>
              <p>A REST API with per-project keys and webhooks, or the SDK on your own server. Open source.</p>
              <div className="botones">
                <a className="boton" href="/docs/inicio/">Read the quickstart</a>
                <a className="boton claro" href="/dashboard/">Open the dashboard</a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>Pricing</h2>
          <p>Nothing real is charged in this test version.</p>
          <p>The platform fee comes out of what the payee receives: 0% by default (2.5% on this site), capped at 10% by the contract, and shown before accepting.</p>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>FAQ</h2>
          {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>
    </Page>
  );
}
