import { depositFor, price, type Terms } from "@time-meter/protocol";
import { clock, money } from "../../../packages/react/src/view.tsx";
import { DEMO, Page } from "./layout.tsx";

// La demo usa el mismo cálculo que el cobro real: los cuadros se calculan al compilar.
const TERMS: Terms = { ratePerHour: 200_000_000n, granularitySec: 60, maxDurationSec: 3600 };
const two = (units: bigint) => {
  const [int, dec = ""] = money(units).split(".");
  return `${int}.${dec.padEnd(2, "0").slice(0, 2)}`;
};
const FRAMES = Array.from({ length: 61 }, (_, k) => [clock(k * 60_000), two(price(TERMS, k))]);
const START = 10;

const CASES = [
  ["Tutorías", "La clase duró 40 minutos en vez de una hora: se cobran 40."],
  ["Coworking", "Quien llega por un rato paga ese rato, sin paquetes por día."],
  ["Alquiler de equipo", "El proyector se cobra mientras está encendido y apartado para alguien."],
  ["Consultorías", "La llamada corta no se redondea a una hora."],
];
const FAQ = [
  ["¿Qué pasa si no uso todo lo que aparté?", "Lo que no se usa vuelve a tu wallet cuando la sesión se cierra."],
  ["¿Y si quien cobra desaparece?", "Podés recuperar lo apartado con tu passkey, después de un plazo de espera de alrededor de una hora. Lo que ya habías autorizado sí se le puede pagar."],
  ["¿Time Meter guarda mi plata?", "No. Lo apartado queda en un contrato en la red Stellar, no en una cuenta nuestra."],
  ["¿Puedo usarlo con dinero real?", "Todavía no. El contrato no está auditado y falta la revisión legal."],
  ["¿Se cobran fracciones de intervalo?", "No. Solo los intervalos completos; el que está en curso no se cobra."],
];

export function Landing() {
  return (
    <Page title="Time Meter: cobrá por el tiempo usado" script="/landing.js"
      description="Un taxímetro para servicios: se cobra el tiempo usado y lo demás se devuelve. Versión de prueba sobre Stellar.">
      <section className="franja">
        <div className="ancho portada">
          <div>
            <h1>Cobrá por el tiempo que se usa. Ni un minuto más.</h1>
            <p>Time Meter es un taxímetro para tu servicio: quien paga aparta un máximo, el monto corre mientras dura y lo que sobra vuelve.</p>
            <div className="botones">
              <a className="boton" href="/app/">Quiero cobrar</a>
              <a className="boton claro" href="/docs/inicio/">Quiero integrarlo</a>
            </div>
          </div>
          <div className="taxi" id="taxi" data-frames={JSON.stringify(FRAMES)} data-start={START}>
            <span className="bandera">Corriendo</span>
            <div className="cifra" aria-hidden="true" id="monto">{FRAMES[START][1]}</div>
            <b>USDC · <span id="reloj">{FRAMES[START][0]}</span></b>
            <dl className="recibo">
              <div><dt>Tarifa por hora</dt><dd>{money(TERMS.ratePerHour)}</dd></div>
              <div><dt>Apartado máximo</dt><dd>{money(depositFor(TERMS))}</dd></div>
            </dl>
            <button type="button" id="pausa" aria-pressed="false">Pausar demostración</button>
            <p className="nota">Demostración acelerada: un minuto pasa en menos de medio segundo.</p>
          </div>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>Cómo funciona</h2>
          <ol className="rejilla">
            <li className="tarjeta"><span className="paso">1</span><h3>Se aparta un máximo</h3><p>Quien paga ve la tarifa y el tope antes de aceptar, y confirma con huella o rostro.</p></li>
            <li className="tarjeta"><span className="paso">2</span><h3>Corre el taxímetro</h3><p>El monto sube por intervalos completos. Se puede pausar, y si el teléfono deja de responder, se pausa solo.</p></li>
            <li className="tarjeta"><span className="paso">3</span><h3>Se cobra y se devuelve</h3><p>Al terminar, quien cobra recibe lo usado y el resto vuelve a quien pagó.</p></li>
          </ol>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>Para qué sirve</h2>
          <ul className="rejilla">
            {CASES.map(([name, text]) => <li className="tarjeta" key={name}><h3>{name}</h3><p>{text}</p></li>)}
          </ul>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>Elegí tu camino</h2>
          <div className="rejilla">
            <div className="tarjeta">
              <h3>Quiero cobrar <span className="pronto">Pronto</span></h3>
              <p>Crear una sesión, compartir el link y ver lo cobrado, sin programar. La app está en construcción; hoy podés probar la demostración.</p>
              <a className="boton" href={DEMO}>Probar la demostración</a>
            </div>
            <div className="tarjeta">
              <h3>Quiero integrarlo</h3>
              <p>SDK de servidor y de navegador, y un componente de React. Código abierto.</p>
              <a className="boton" href="/docs/inicio/">Leer el inicio rápido</a>
            </div>
          </div>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>Precios</h2>
          <p>En esta versión de prueba no se cobra nada.</p>
          <p>Está en construcción una comisión de plataforma que sale de lo que recibe quien cobra: por defecto 0 %, con un tope de 10 % fijado en el contrato, y visible antes de aceptar.</p>
        </div>
      </section>

      <section className="franja">
        <div className="ancho">
          <h2>Preguntas frecuentes</h2>
          {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>
    </Page>
  );
}

export function Soon(p: { title: string; text: string }) {
  return (
    <Page title={`${p.title} · Time Meter`} description={p.text}>
      <section className="franja">
        <div className="ancho">
          <h1>{p.title} <span className="pronto">En construcción</span></h1>
          <p>{p.text}</p>
          <div className="botones">
            <a className="boton" href={DEMO}>Probar la demostración</a>
            <a className="boton claro" href="/docs/">Ver las docs</a>
          </div>
        </div>
      </section>
    </Page>
  );
}
