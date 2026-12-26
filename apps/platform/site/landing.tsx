import { Page } from "./layout.tsx";

// Ejemplo de la portada: 60 USDC/h cobrados cada 60 s, igual que el cobro real.
const START = 24 * 60 + 18;
const DOTS = 28;

const CURL = `curl https://maria-protocol.up.railway.app/api/v1/sessions \\
  -H "authorization: Bearer $MARIA_API_KEY" \\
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

/** Perilla del paso 1: la duración máxima de la sesión. */
const Dial = () => (
  <svg viewBox="0 0 220 180" className="dibujo control" id="perilla" role="slider" tabIndex={0}
    aria-label="Maximum duration in minutes" aria-valuemin={5} aria-valuemax={60} aria-valuenow={60}>
    {Array.from({ length: 29 }, (_, i) => (
      <line key={i} x1="110" y1="8" x2="110" y2={i % 4 ? 15 : 20} stroke="#0006" strokeWidth={i % 4 ? 1 : 2}
        transform={`rotate(${-130 + i * (260 / 28)} 110 100)`} />
    ))}
    <circle cx="110" cy="100" r="66" fill="#d61f26" />
    <circle cx="110" cy="100" r="53" fill="none" stroke="#fff6" />
    <line id="aguja" x1="110" y1="42" x2="110" y2="62" stroke="#fff" strokeWidth="4" strokeLinecap="round" transform="rotate(130 110 100)" />
  </svg>
);

/** Deslizador del paso 2: el tiempo que corre. */
const Fader = () => (
  <svg viewBox="0 0 220 180" className="dibujo control" id="deslizador" role="slider" tabIndex={0}
    aria-label="Elapsed time" aria-valuemin={0} aria-valuemax={3600} aria-valuenow={0}>
    {Array.from({ length: 17 }, (_, i) => [66, 140].map((x) => (
      <line key={`${x}.${i}`} x1={x} x2={x + (i % 4 ? 8 : 14)} y1={12 + i * 10} y2={12 + i * 10} stroke="#0006" />
    )))}
    <rect x="105" y="8" width="10" height="168" rx="5" fill="#fff" stroke="#0004" />
    <rect id="relleno" x="105" y="176" width="10" height="0" rx="5" fill="#d61f2655" />
    <g id="tirador" transform="translate(0 124)">
      <rect x="84" y="8" width="52" height="36" rx="6" fill="#d61f26" />
      <line x1="90" x2="130" y1="26" y2="26" stroke="#fff" strokeWidth="3" />
    </g>
  </svg>
);

/** El techo de un taxi rojo de Costa Rica, con su rótulo amarillo. */
const Taxi = () => (
  <div className="calle" aria-hidden="true">
    <svg viewBox="0 0 800 250" className="carro">
      <defs>
        <pattern id="trama" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill="#fff" /></pattern>
        <linearGradient id="brillo" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".34" /><stop offset=".55" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g className="rotulo-taxi">
        <path d="M355 24 Q358 14 370 14 H430 Q442 14 445 24 L458 74 H342 Z" fill="#ffc400" />
        <text x="400" y="57" textAnchor="middle" fontSize="30" fontWeight="700" letterSpacing="3" fill="#000">TAXI</text>
      </g>
      <path id="techo" d="M62 250 L106 214 Q128 200 160 196 L234 106 Q258 76 300 73 Q400 64 500 73 Q542 76 566 106 L640 196 Q672 200 694 214 L738 250 Z" fill="#d61f26" />
      <path d="M160 196 L234 106 Q258 76 300 73 Q400 64 500 73 Q542 76 566 106 L640 196 Z" fill="url(#brillo)" />
      <path d="M62 250 L106 214 Q128 200 160 196 L234 106 Q258 76 300 73 Q400 64 500 73 Q542 76 566 106 L640 196 Q672 200 694 214 L738 250 Z" fill="url(#trama)" opacity=".14" />
      <path d="M200 196 L258 122 Q268 108 290 106 L388 102 V196 Z M412 102 L510 106 Q532 108 542 122 L600 196 H412 Z" fill="#0b0b0b" />
      <path d="M228 184 L280 118 H318 L262 184 Z M440 118 H470 L424 184 H398 Z" fill="#fff" opacity=".09" />
      <path d="M160 196 H640" stroke="#fff" strokeOpacity=".3" strokeWidth="2" />
      <path d="M150 190 q-34 -4 -38 16 q22 10 44 2 Z M650 190 q34 -4 38 16 q-22 10 -44 2 Z" fill="#b3141c" />
    </svg>
    <div className="carretera" />
  </div>
);

const FAQ = [
  ["Why is it called Maria?", "In Costa Rica, a red taxi's meter is called \"la maría\". It starts when the ride begins, charges only for the real trip, and stops the moment you get out. Maria Protocol brings that same honest, transparent meter to internet time, using USDC on Stellar."],
  ["Is this real money?", "No. Maria runs on Stellar Testnet, so the USDC you use is test money you can get for free inside the app."],
  ["How am I charged?", "The payee sets an hourly rate and a maximum duration. You set aside the maximum, you are charged only for the time the clock runs, and the rest goes back to your wallet when the session settles."],
  ["Do I need a crypto wallet?", "No. You can create a passkey smart wallet with your fingerprint or face. If you already use Freighter, you can pay and charge with it."],
  ["What happens if I close the tab?", "The clock pauses once your browser stops signing. Open the same link, choose Continue with my passkey, and recover your deposit."],
  ["Can I use my account on another device?", "Yes, if your passkey is synced there, for example through iCloud Keychain or Google Password Manager. Choose to sign in with your passkey."],
  ["Does Maria hold my money?", "No. The deposit sits in a payment channel contract on Stellar. That contract is our fork of a one-way channel and has not been audited."],
  ["What does it cost?", "The fee is shown before you accept a session and comes out of what the payee receives."],
  ["How do I integrate it?", "Create a project in the developer console, get an API key, create sessions from your server and receive signed webhooks."],
];

export function Landing() {
  const filled = Math.round((START / 3600) * DOTS);
  return (
    <Page landing path="/" title="Maria Protocol: metered-time payments on Stellar" script="/landing.js"
      description="Pay by the minute in USDC, pause anytime, keep the change. Open-source Stellar MPP payment channels. Testnet."
      cta={
        <section className="cierre" aria-labelledby="cierre">
          <h2 id="cierre">Start the meter.</h2>
          <p>Create a session in a minute, with test USDC on Stellar Testnet.</p>
          <div className="botones">
            <a className="pildora blanca" href="/app/">Sign up / Log in</a>
            <a className="pildora vidrio" href="/docs/api/">Read API docs</a>
          </div>
        </section>
      }>
      <div className="heroe">
        <h1>The <span className="junto">metered-time</span> payment protocol on Stellar.</h1>
        <p className="bajada">Pay by the minute in USDC, pause anytime, keep the change.<span className="largo"> Open-source Stellar MPP payment channels, passkeys, React SDK, and hosted REST API.</span></p>
        <div className="botones">
          <a className="pildora blanca" href="/app/">Sign up / Log in →</a>
          <a className="pildora vidrio" href="/docs/api/">Read API docs</a>
        </div>
        <Taxi />
      </div>

      <section className="metodo" id="how">
        <div className="ancho">
          <div className="vistazo">
            <div>
              <p className="seccion">01 · HOW IT WORKS</p>
              <p className="lema"><b>Maria</b> turns internet time into a precision meter. Open a channel with a passkey, pay only for the time that runs, and settle the receipt on Stellar.</p>
              <ul className="datos">
                <li>1 signature to open</li>
                <li>0 gas per minute</li>
                <li>automatic refund</li>
              </ul>
            </div>
            <div aria-label="Meter preview" role="group">
        <div className="taxi" id="taxi" data-start={START}>
          <div className="fila">
            <span className="mono"><img src="/maria-isotype-32.svg" alt="" width="24" height="24" className="largo" /><span className="largo">maria · </span>live session · $60/hr</span>
            <span className="bandera" data-state="running">running</span>
          </div>
          <div className="fila">
            <span className="cifra" id="reloj">00:24:18</span>
            <span className="monto"><b><span id="monto">$24.00</span><span className="largo"> USDC</span></b><small className="largo">cap $60.00 · $1.00/min</small></span>
          </div>
          <div className="puntos control" id="puntos" role="slider" tabIndex={0}
            aria-label="Preview session time" aria-valuemin={0} aria-valuemax={3600} aria-valuenow={START}>
            {Array.from({ length: DOTS }, (_, i) => <i key={i} data-on={i < filled ? "" : undefined} />)}
          </div>
          <div className="fila controles">
            <span className="mono tenue largo">passkey channel · 0 gas per tick · demo preview</span>
            <span className="mandos">
              <button type="button" id="abrir">open</button>
              <button type="button" id="pausa" aria-pressed="false">pause</button>
              <button type="button" id="liquidar">settle</button>
            </span>
          </div>
        </div>
            </div>
          </div>

          <div className="tres" id="historia">
            <article className="paso">
              <span className="rotulo">OPEN &amp; CAP</span>
              <Dial />
              <span className="leyenda">$60/HR · CAP $<span data-tope>60</span> USDC · <span data-tope>60</span> MIN</span>
              <h3>Open &amp; Cap</h3>
              <p>See the rate and the most it can cost before accepting. Turn the dial to change the cap.</p>
            </article>
            <article className="paso">
              <span className="rotulo">LIVE METER · DEMO AT 20×</span>
              <b className="cifra" data-reloj>00:32:00</b>
              <Fader />
              <span className="leyenda rojo">$<span data-cobrado>32</span>.00 OF $<span data-tope>60</span>.00 · $1.00/MIN</span>
              <button type="button" className="boton liquidar" id="cerrar">End &amp; settle</button>
              <h3>Tick Off-Chain</h3>
              <p>Each full interval, 10 s or 60 s, is signed in your browser. Drag the slider to move time.</p>
            </article>
            <article className="paso">
              <span className="rotulo">INSTANT SETTLE</span>
              <div className="recibito">
                <div className="fila"><span className="mono tenue">RECEIPT · EXAMPLE</span><span className="bandera" id="estado" data-state="running">running</span></div>
                <b className="cifra" data-reloj>00:32:00</b>
                <div className="reparto" aria-hidden="true"><i id="parte" /></div>
                <div className="fila"><span className="mono tenue">charged</span><b className="mono">$<span data-cobrado>32</span>.00 USDC</b></div>
                <div className="fila"><span className="mono tenue">returned to wallet</span><b className="mono rojo">$<span data-devuelto>28</span>.00 USDC</b></div>
              </div>
              <h3>Settle &amp; Refund</h3>
              <p>Close the session and the unused USDC goes back to your wallet.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="desarrollo" id="developers">
        <div className="ancho">
          <p className="seccion">02 · DEVELOPERS</p>
          <h2>Drop in a meter in five lines.</h2>
          <p className="intro">Use the hosted REST API from any backend, or embed the self-hosted React SDK directly in your product.</p>
          <div className="codigos">
            <div className="codigo">
              <div className="barra-codigo"><span>terminal · curl</span><button type="button" className="copiar">Copy</button></div>
              <div className="fila"><h3>Hosted REST API</h3><a className="ficha" href="/docs/api/">POST /api/v1/sessions</a></div>
              <pre>{CURL}</pre>
            </div>
            <div className="codigo oscuro">
              <div className="barra-codigo"><span>app.tsx</span><button type="button" className="copiar">Copy</button></div>
              <div className="fila"><h3>Self-hosted React SDK</h3><a className="ficha" href="/docs/react/">&lt;TimeMeter /&gt;</a></div>
              <pre>{REACT}</pre>
            </div>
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

      <section className="preguntas" id="faq">
        <div className="ancho">
          <h2>Questions people ask</h2>
          <div>
            {FAQ.map(([question, answer]) => (
              <details key={question}><summary>{question}</summary><p>{answer}</p></details>
            ))}
          </div>
        </div>
      </section>

    </Page>
  );
}
