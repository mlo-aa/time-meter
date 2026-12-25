import { DEMO, Page } from "./layout.tsx";

// Ejemplo de la portada: 60 USDC/h cobrados cada 60 s, igual que el cobro real.
const START = 24 * 60 + 18;
const DOTS = 28;

const CURL = `curl https://time-meter-production.up.railway.app/api/v1/sessions \\
  -H "authorization: Bearer $TIME_METER_KEY" \\
  -d '{"name":"Room 2","rate":"60.00","minutes":60,"granularitySec":60}'

// 201 Created
{ "id": "…", "url": "https://…/s/…", "state": "created", … }`;

const REACT = `import { createClient, smartAccountWallet, testnetSubmit } from "@time-meter/client";
import { TimeMeter } from "@time-meter/react";

const client = createClient({
  wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee,
});

<TimeMeter
  client={client}
  url={sessionUrl}
  refundSubmit={testnetSubmit()}
  onEnd={(session) => console.log(session.settlementTx)}
/>`;

// Iconos de puntos de 5×5; "r" es el punto rojo.
const CASES = [
  ["AI Agents", "Meter an agent's active runtime, with a hard cap on what it can spend.", [".###.", "#.r.#", "#####", "#...#", ".###."]],
  ["Pay-per-minute APIs", "Replace flat monthly subscriptions with USDC billing per interval and a fixed cap.", ["..#..", ".#.#.", "#.r.#", ".#.#.", "..#.."]],
  ["GPU & Compute", "Spin up inference or render nodes and settle only for the intervals that ran.", ["#####", "#...#", "#.r.#", "#...#", "#####"]],
  ["Live Sessions & Coaching", "1:1 mentoring, consultations and studio time, with the unused deposit returned at close.", ["#####", ".###.", "..r..", ".###.", "#####"]],
] as const;

const Icon = ({ rows }: { rows: readonly string[] }) => (
  <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
    {rows.flatMap((row, y) => [...row].map((c, x) => c === "." ? null
      : <circle key={`${x}.${y}`} cx={3 + x * 6} cy={3 + y * 6} r="2.2" fill={c === "r" ? "#d61f26" : "#000"} />))}
  </svg>
);

/** Perilla del paso 1. */
const Dial = () => (
  <svg viewBox="0 0 220 180" className="dibujo" aria-hidden="true">
    {Array.from({ length: 29 }, (_, i) => (
      <line key={i} x1="110" y1="8" x2="110" y2={i % 4 ? 15 : 20} stroke="#0006" strokeWidth={i % 4 ? 1 : 2}
        transform={`rotate(${-130 + i * (260 / 28)} 110 100)`} />
    ))}
    <circle cx="110" cy="100" r="66" fill="#d61f26" />
    <circle cx="110" cy="100" r="53" fill="none" stroke="#fff6" />
    <line x1="80" y1="64" x2="92" y2="78" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

/** Deslizador del paso 2. */
const Fader = () => (
  <svg viewBox="0 0 220 180" className="dibujo" aria-hidden="true">
    {Array.from({ length: 17 }, (_, i) => [66, 140].map((x) => (
      <line key={`${x}.${i}`} x1={x} x2={x + (i % 4 ? 8 : 14)} y1={12 + i * 10} y2={12 + i * 10} stroke="#0006" />
    )))}
    <rect x="105" y="8" width="10" height="168" rx="5" fill="#fff" stroke="#0004" />
    <rect x="105" y="70" width="10" height="106" rx="5" fill="#d61f2633" />
    <rect x="90" y="52" width="40" height="52" rx="5" fill="#d61f26" />
    <line x1="94" x2="126" y1="78" y2="78" stroke="#fff" strokeWidth="3" />
  </svg>
);

export function Landing() {
  const filled = Math.round((START / 3600) * DOTS);
  return (
    <Page landing title="Maria Protocol: metered-time payments on Stellar" script="/landing.js"
      description="Pay by the minute in USDC, pause anytime, keep the change. Open-source Stellar MPP payment channels. Testnet.">
      <div className="heroe">
        <p className="capsula"><i />Live on Stellar Testnet<span className="largo"> · Passkeys + MPP channels</span></p>
        <h1>The metered-time payment protocol on Stellar.</h1>
        <p className="bajada">Pay by the minute in USDC, pause anytime, keep the change.<span className="largo"> Open-source Stellar MPP payment channels, passkeys, React SDK, and hosted REST API.</span></p>
        <div className="botones">
          <a className="pildora blanca" href={DEMO}>Try live meter →</a>
          <a className="pildora vidrio largo" href="/docs/api/">Read API docs</a>
        </div>
        <div className="taxi" id="taxi" data-start={START}>
          <div className="fila">
            <span className="mono"><img src="/maria-isotype-32.svg" alt="" width="24" height="24" className="largo" /><span className="largo">maria · </span>live session · $60/hr</span>
            <span className="bandera">running</span>
          </div>
          <div className="fila">
            <span className="cifra" id="reloj">00:24:18</span>
            <span className="monto"><b><span id="monto">$24.00</span><span className="largo"> USDC</span></b><small className="largo">cap $60.00 · $1.00/min</small></span>
          </div>
          <div className="puntos" id="puntos" aria-hidden="true">
            {Array.from({ length: DOTS }, (_, i) => <i key={i} data-on={i < filled ? "" : undefined} />)}
          </div>
          <div className="fila largo">
            <span className="mono tenue">passkey channel · 0 gas per tick · demo preview</span>
            <span className="mandos">
              <button type="button" id="abrir">open</button>
              <button type="button" id="pausa" aria-pressed="false">pause</button>
              <button type="button" id="liquidar">settle</button>
            </span>
          </div>
        </div>
      </div>

      <section className="metodo" id="how">
        <div className="ancho">
          <div className="entrada">
            <p className="seccion">01 · METHOD</p>
            <p className="lema"><b>Maria</b> turns internet time into a precision meter.<span className="largo"> Open a channel with a passkey, pay only for the time that runs, and settle the receipt on Stellar.</span></p>
          </div>
          <ol className="tres">
            <li>
              <span className="rotulo largo">01 · OPEN &amp; CAP</span>
              <Dial />
              <span className="leyenda largo">$60/HR · CAP $60 USDC · 60 MIN</span>
              <h3>Open &amp; Cap</h3>
              <p>See the rate and the most it can cost before accepting. Authorize the deposit with a passkey.</p>
            </li>
            <li>
              <span className="rotulo largo">02 · LIVE METER</span>
              <Fader />
              <span className="leyenda rojo largo">$1.00/MIN · 00:24:18 ELAPSED</span>
              <h3>Live Meter</h3>
              <p>Pay in USDC for each full interval, 10 s or 60 s. Pause anytime with zero friction.</p>
            </li>
            <li>
              <span className="rotulo largo">03 · INSTANT SETTLE</span>
              <div className="recibito">
                <div className="fila"><span className="mono tenue">RECEIPT · EXAMPLE</span><span className="bandera">settled</span></div>
                <b className="cifra">00:32:00</b>
                <div className="fila"><span className="mono tenue">charged</span><b className="mono">$32.00 USDC</b></div>
                <div className="fila"><span className="mono tenue">returned to wallet</span><b className="mono rojo">$28.00 USDC</b></div>
              </div>
              <h3>Instant Settle</h3>
              <p>Close the session. The unused USDC goes back to your wallet.</p>
            </li>
          </ol>
        </div>
      </section>

      <section className="desarrollo" id="developers">
        <div className="ancho">
          <p className="seccion">02 · DEVELOPERS</p>
          <h2 className="largo">Drop in a meter in five lines.</h2>
          <p className="intro largo">Use the hosted REST API from any backend, or embed the self-hosted React SDK directly in your product.</p>
          <div className="codigos largo">
            <div className="codigo">
              <div className="fila"><h3>Hosted REST API</h3><a className="ficha" href="/docs/api/">POST /api/v1/sessions</a></div>
              <pre>{CURL}</pre>
            </div>
            <div className="codigo oscuro">
              <div className="fila"><h3>Self-hosted React SDK</h3><a className="ficha" href="/docs/react/">&lt;TimeMeter /&gt;</a></div>
              <pre>{REACT}</pre>
            </div>
          </div>
          <div className="corto">
            <h2>REST API + &lt;TimeMeter /&gt; SDK</h2>
            <pre>{"POST /api/v1/sessions\n<TimeMeter client={client} url={url}\n  refundSubmit={testnetSubmit()} />"}</pre>
            <a href="/docs/">Read the docs →</a>
          </div>
        </div>
      </section>

      <section className="usos" id="use-cases">
        <div className="ancho">
          <p className="seccion">03 · USE CASES</p>
          <h2>Built for any metered internet session.</h2>
          <ul className="cuatro">
            {CASES.map(([name, text, rows]) => <li key={name}><Icon rows={rows} /><h3>{name}</h3><p>{text}</p></li>)}
          </ul>
        </div>
      </section>

      <div className="ancho">
        <div className="origen">
          <img src="/maria-isotype-32.svg" alt="" width="56" height="56" />
          <div>
            <h3>Named after 'la maría' — what Costa Ricans call a taxi meter.</h3>
            <p>A transparent counter you can watch in real time, rebuilt as open-source metered payment infrastructure on Stellar.</p>
          </div>
        </div>
      </div>
    </Page>
  );
}
