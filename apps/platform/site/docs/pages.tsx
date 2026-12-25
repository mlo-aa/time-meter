import type { ReactNode } from "react";
import { DEMO, REPO } from "../layout.tsx";

export interface Doc {
  slug: string;
  title: string;
  summary: string;
  body: ReactNode;
  script?: string;
}

const Code = ({ children }: { children: string }) => <pre><code>{children}</code></pre>;
const Table = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  <div className="tabla">
    <table>
      <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{i === 0 ? <code>{c}</code> : c}</td>)}</tr>)}</tbody>
    </table>
  </div>
);

export const DOCS: Doc[] = [
  {
    slug: "", title: "Documentación", summary: "Por dónde empezar.",
    body: <>
      <p>Time Meter cobra por tiempo en USDC sobre Stellar. Quien paga aparta un máximo, el monto corre por intervalos y lo que no se usa vuelve.</p>
      <ul>
        <li><a href="/docs/inicio/">Inicio rápido</a>: de un proyecto vacío a una sesión cobrada.</li>
        <li><a href="/docs/conceptos/">Conceptos</a>: las ideas, sin jerga.</li>
        <li><a href={DEMO}>Demostración publicada</a> y <a href={REPO}>código fuente</a>.</li>
      </ul>
      <p className="aviso">Solo funciona en Stellar Testnet. El contrato de pago no está auditado: no lo usés con dinero real.</p>
    </>,
  },
  {
    slug: "inicio", title: "Inicio rápido", summary: "Instalar, levantar el servidor y cobrar la primera sesión.",
    body: <>
      <p>Necesitás Node 22.23.4 o más nuevo y un navegador con passkeys. Los paquetes <b>todavía no están en npm</b>: se empaquetan desde el repositorio.</p>
      <h2>1. Empaquetar</h2>
      <Code>{`git clone ${REPO}.git
cd time-meter
npm install --ignore-scripts
npm run pack   # deja los paquetes en release/`}</Code>
      <h2>2. Instalar en tu proyecto</h2>
      <p>Copiá <code>release/</code> a tu proyecto.</p>
      <Code>{`npm install --ignore-scripts --legacy-peer-deps ./release/stellar-mpp-0.7.1-main.59a6c8d.tgz ./release/time-meter-protocol-0.1.0.tgz ./release/time-meter-server-0.1.0.tgz ./release/time-meter-client-0.1.0.tgz @stellar/stellar-sdk@17.5.0 mppx@0.13.4 smart-account-kit@0.11.1 viem@2.58.15`}</Code>
      <h2>3. Servidor</h2>
      <Code>{`import { Keypair } from "@stellar/stellar-sdk";
import { createMeter, fileStore, toNodeHandler } from "@time-meter/server";

const payee = Keypair.fromSecret(process.env.PAYEE_SECRET);
const meter = createMeter({
  baseUrl: "http://localhost:3000/time",
  payee,
  store: fileStore("time-meter.json"),
  onStateChange: (s) => console.log(s.sessionId, s.state),
});
await meter.start();
const handler = toNodeHandler(meter.handle); // montalo en /time

const { url } = await meter.createSession({
  payee: payee.publicKey(),
  ratePerHour: "20.00",
  granularitySec: 60,
  maxDurationSec: 3600,
});`}</Code>
      <h2>4. Navegador</h2>
      <p><code>kit</code> es un <code>SmartAccountKit</code> de Testnet ya conectado a la wallet de quien paga.</p>
      <Code>{`import { createClient, smartAccountWallet } from "@time-meter/client";

const client = createClient({
  wallet: smartAccountWallet(kit),
  storage: sessionStorage,
  expectedPayee: payee,
  maxRatePerHour: "20.00",
});
const run = await client.join(url); // confirma con la passkey
await run.start();
// ...
await run.stop(); // cobra lo usado y devuelve el resto`}</Code>
      <p>La <a href={`${REPO}/blob/main/docs/integracion.md`}>guía completa</a> incluye la cuenta del cobrador, el dinero de prueba y la página HTML.</p>
    </>,
  },
  {
    slug: "conceptos", title: "Conceptos", summary: "Sesión, apartado, intervalo, pausa y devolución.",
    body: <>
      <h2>Sesión</h2><p>Un cobro por tiempo, con su tarifa por hora, su intervalo y su duración máxima. Cada una tiene un link.</p>
      <h2>Apartado</h2><p>Lo máximo que puede costar: tarifa por duración máxima. Se aparta antes de empezar y queda en un contrato de la red, no en manos de Time Meter.</p>
      <h2>Intervalo</h2><p>El tiempo se cobra en tramos completos. Con intervalos de 60 segundos, 2 minutos y 50 segundos cuestan 2 minutos.</p>
      <h2>Autorización</h2><p>Al final de cada intervalo, el navegador de quien paga firma el total acumulado. Nunca firma más de lo que marca su propio reloj.</p>
      <h2>Pausa</h2><p>La puede poner cualquiera de las dos partes, y solo la levanta quien la puso. Si falta una autorización, la sesión se pausa sola.</p>
      <h2>Cierre y devolución</h2><p>Al cerrar, quien cobra recibe lo autorizado y el resto vuelve. Si el cobrador no responde, quien paga puede recuperar lo apartado después de un plazo.</p>
    </>,
  },
  {
    slug: "sdk", title: "Referencia del SDK", summary: "createMeter, createClient y sus métodos.",
    body: <>
      <h2>Servidor: <code>createMeter(opciones)</code></h2>
      <Table head={["Opción", "Qué es", "Por defecto"]} rows={[
        ["baseUrl", "URL pública donde se monta el manejador", "obligatoria"],
        ["payee", "Modo propio: llave del cobrador; solo cobra para esa cuenta", "payee u operator"],
        ["operator", "Modo plataforma: cierra por cualquier cobrador, sin poder desviar dinero", "el cobrador"],
        ["fee", "{ bps, recipient }: comisión que sale de lo que recibe el cobrador, máximo 1000", "ninguna"],
        ["createTtlMs", "Cuánto dura una sesión que nadie abre", "1 hora"],
        ["store", "Almacén con actualización atómica, p. ej. fileStore(ruta)", "obligatorio"],
        ["sponsor", "Cuenta que paga las comisiones de red", "el operador"],
        ["graceSec", "Espera antes de pausar por falta de firma", "10"],
        ["abandonSec", "Espera antes de cerrar una sesión abandonada", "300"],
        ["refundWaitingPeriod", "Ledgers que espera un reembolso sin el cobrador", "720"],
        ["onStateChange", "Aviso de cada cambio de estado", "—"],
        ["onError", "Errores de fondo", "—"],
      ]} />
      <Table head={["Método", "Qué hace"]} rows={[
        ["createSession(datos)", "Crea la sesión y devuelve { id, url }"],
        ["get(id)", "Estado actual"],
        ["pause(id) / resume(id)", "Corte y reanudación desde el cobrador"],
        ["close(id)", "Cierra con lo autorizado"],
        ["handle(request)", "Manejador Request → Response"],
        ["start() / stop()", "Arranca o detiene el reloj de fondo"],
      ]} />
      <h2>Navegador: <code>createClient(opciones)</code></h2>
      <Table head={["Opción", "Qué es"]} rows={[
        ["wallet", "smartAccountWallet(kit): quien paga"],
        ["storage", "sessionStorage: ahí vive la llave temporal"],
        ["expectedPayee", "Rechaza otro cobrador"],
        ["maxRatePerHour", "Rechaza una tarifa mayor"],
        ["maxFeeBps", "Rechaza una comisión mayor"],
        ["onUpdate / onError", "Cambios de estado y errores"],
      ]} />
      <Table head={["Método", "Qué hace"]} rows={[
        ["join(url)", "Aparta el máximo y devuelve la sesión en curso"],
        ["run.start() / pause() / resume()", "Maneja el reloj"],
        ["run.stop()", "Cobra lo usado y devuelve el resto"],
        ["run.detach()", "Deja de vigilar sin cerrar"],
        ["startRefund(canal, submit)", "Primer paso para recuperar sin el cobrador"],
        ["refund(canal, submit)", "Segundo paso, cumplido el plazo"],
      ]} />
    </>,
  },
  {
    slug: "api", title: "API HTTP", summary: "Protocolo time-meter/2: consultar, abrir, controlar y latir.",
    body: <>
      <h2>API con llave de proyecto</h2>
      <p>Creá un proyecto y una llave en el <a href="/dashboard/">panel</a>. La llave va solo en tu servidor: nunca en el navegador ni en el código.</p>
      <Table head={["Pedido", "Para qué"]} rows={[
        ["POST /api/v1/sessions", "Crear una sesión"],
        ["GET /api/v1/sessions", "Las últimas 100 del proyecto"],
        ["GET /api/v1/sessions/:id", "Una sesión"],
        ["POST /api/v1/sessions/:id/pause", "Pausar (cobrador)"],
        ["POST /api/v1/sessions/:id/resume", "Reanudar lo que pausaste"],
        ["POST /api/v1/sessions/:id/close", "Cortar y cobrar; sin abrir, desactiva el link"],
      ]} />
      <Code>{`curl https://TU-PLATAFORMA/api/v1/sessions \\
  -H "authorization: Bearer $TIME_METER_KEY" \\
  -d '{"name":"Sala 2","rate":"20.00","minutes":60,"granularitySec":60}'`}</Code>
      <p>Mandale a quien paga el <code>url</code> de la respuesta. Los montos vienen en unidades base (7 decimales). Cobra la dirección del proyecto. Cada proyecto admite 120 pedidos por minuto. Crear no es idempotente: si un pedido se corta, revisá la lista antes de repetirlo.</p>
      <h2>Errores de esta API</h2>
      <p><code>{`{ "error", "message" }`}</code>: <code>llave_invalida</code> (401), <code>dato_invalido</code> (400), <code>no_existe</code> (404), <code>bad_state</code> (409), <code>wallet_sin_usdc</code> (409), <code>demasiados_pedidos</code> (429).</p>
      <h2>API de cada sesión</h2>
      <p>Es la que usa el SDK desde el navegador de quien paga.</p>
      <Table head={["Pedido", "Para qué"]} rows={[
        ["GET /time/s/:id", "Consultar el estado"],
        ["POST /time/s/:id/channel", "Apartar el máximo (despliega el canal)"],
        ["POST /time/s/:id/control", "start, pause, resume o stop, firmado"],
        ["POST /time/s/:id/heartbeat", "Autorizar el acumulado (MPP channel)"],
      ]} />
      <h2>Consultar</h2>
      <Code>{`curl https://tu-servidor.example/time/s/SESSION_ID`}</Code>
      <Code>{`{
  "v": "time-meter/2",
  "state": "running",
  "ratePerHour": "200000000",
  "deposit": "200000000",
  "runningMs": 125000,
  "signedAmount": "6666666",
  "settlementTx": null
}`}</Code>
      <p>Los montos son enteros en unidades base (USDC usa 7 decimales). El formato completo está en <a href={`${REPO}/blob/main/SPEC.md`}>SPEC.md</a>.</p>
      <h2>Control</h2>
      <Code>{`{ "v": "time-meter/2", "action": "pause", "seq": 2, "signature": "<128 hex>" }`}</Code>
    </>,
  },
  {
    slug: "react", title: "Componente React", summary: "<TimeMeter /> con vista previa de cada estado.", script: "/preview.js",
    body: <>
      <Code>{`import { createClient, smartAccountWallet, testnetSubmit } from "@time-meter/client";
import { TimeMeter } from "@time-meter/react";

const client = createClient({ wallet: smartAccountWallet(kit), storage: sessionStorage, expectedPayee: payee });

<TimeMeter client={client} url={url} refundSubmit={testnetSubmit()} onEnd={(s) => console.log(s.state)} />`}</Code>
      <h2>Vista previa</h2>
      <p className="nota">Es la vista real del componente con datos simulados: no mueve dinero.</p>
      <div className="vista" id="vista"><p className="nota">Cargando la vista previa… Necesita JavaScript.</p></div>
    </>,
  },
  {
    slug: "webhooks", title: "Webhooks", summary: "Avisos firmados a tu servidor, con reintentos.",
    body: <>
      <p>Guardá una URL <code>https</code> en el proyecto, dentro del <a href="/dashboard/">panel</a>. Te damos un secreto, una sola vez. Avisamos los cambios de las sesiones creadas con la API de ese proyecto.</p>
      <Table head={["Tipo", "Cuándo"]} rows={[
        ["session.created", "Se creó el link"],
        ["session.funded", "Quien paga apartó el máximo"],
        ["session.running / session.paused", "El reloj arrancó o paró"],
        ["session.closing", "El cobro se está enviando"],
        ["session.settled", "Cobrada"],
        ["session.refunded", "Todo volvió a quien pagó"],
        ["session.expired", "Desactivada o nunca abierta"],
      ]} />
      <h2>Cuerpo</h2>
      <Code>{`{ "id": "evt_…", "type": "session.settled", "createdAt": "2026-12-24T18:00:00.000Z",
  "data": { "projectId": "…", "session": { "id": "…", "state": "settled",
    "total": "10000000", "fee": "0", "net": "10000000", "tx": "…" } } }`}</Code>
      <h2>Verificar la firma</h2>
      <p>La cabecera <code>Time-Meter-Signature</code> trae <code>t=segundos,v1=hex</code>. Calculá el HMAC sobre el cuerpo <b>tal como llegó</b>.</p>
      <Code>{`import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret, header, rawBody) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((part) => part.split("=")));
  const expected = createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;
  return fresh && v1?.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}`}</Code>
      <h2>Reintentos</h2>
      <p>Respondé con un 2xx en menos de 10 segundos. Si no, reintentamos a los 10 segundos, 1 minuto, 5 minutos, 30 minutos, 2 horas y 12 horas; después queda como fallido. No seguimos redirecciones ni llamamos a direcciones internas.</p>
      <p>Un aviso puede llegar <b>más de una vez</b> y <b>fuera de orden</b>: guardá el <code>id</code> para no procesarlo dos veces y consultá la sesión si el orden importa.</p>
    </>,
  },
  {
    slug: "errores", title: "Errores", summary: "Códigos del servidor y del cliente.",
    body: <>
      <p>El servidor responde <code>{`{ "v", "error", "message" }`}</code>.</p>
      <h2>Servidor</h2>
      <Table head={["Código", "Significa"]} rows={[
        ["bad_version", "Versión de protocolo desconocida"],
        ["bad_request", "Mensaje mal formado o error interno"],
        ["bad_signature", "La firma no corresponde a la sesión"],
        ["bad_seq", "Control repetido o viejo"],
        ["bad_state", "No se puede hacer eso en el estado actual"],
        ["bad_channel", "Lo que hay en la red no coincide con la sesión"],
        ["bad_amount", "La autorización no es por el acumulado exacto"],
        ["not_due", "Todavía no toca autorizar"],
        ["not_found", "La sesión no existe"],
      ]} />
      <h2>Cliente (<code>MeterError.code</code>)</h2>
      <Table head={["Código", "Significa"]} rows={[
        ["untrusted_session", "El servidor pidió algo distinto a lo acordado: no se firma"],
        ["pending_deposit", "Hay un apartado sin confirmar; recuperalo antes de repetir"],
        ["foreign_session", "La sesión la abrió otro navegador"],
        ["rejected", "El servidor rechazó la firma"],
      ]} />
    </>,
  },
  {
    slug: "seguridad", title: "Seguridad y límites", summary: "Qué puede perder cada parte y qué no está cubierto.",
    body: <>
      <Table head={["Parte", "Máximo que puede perder"]} rows={[
        ["Quien paga", "Lo que autorizó, y nunca más que lo apartado"],
        ["Quien cobra", "Un intervalo más la espera de gracia sin autorización"],
      ]} />
      <h2>Límites conocidos</h2>
      <ul>
        <li>El contrato de pago no está auditado.</li>
        <li>El servidor es un solo proceso: el reloj y los candados viven en él.</li>
        <li>Si el cobrador pierde su almacenamiento, pierde lo que no haya cobrado.</li>
        <li>Si quien paga pide el reembolso y el servidor está caído durante todo el plazo, puede recuperar el total.</li>
        <li>La llave temporal vive en <code>sessionStorage</code>; si la roban, solo sirve para pagarle a ese cobrador, hasta lo apartado.</li>
        <li>En modo propio el servidor guarda la llave del cobrador. En modo plataforma guarda solo la del operador, que puede cerrar por menos de lo autorizado pero no desviar dinero.</li>
      </ul>
    </>,
  },
  {
    slug: "mainnet", title: "Paso a mainnet", summary: "Lo que falta antes de usar dinero real.",
    body: <>
      <p className="aviso"><b>Hoy no se puede.</b> La red está fija en Testnet.</p>
      <ul>
        <li>Auditoría del contrato.</li>
        <li>Custodia de las llaves del servidor con un servicio de llaves (KMS).</li>
        <li>Una cuenta o servicio que pague las comisiones de red: Friendbot no existe en mainnet.</li>
        <li>Monitoreo, respaldos y varias instancias con almacenamiento atómico.</li>
        <li>Revisión legal en Costa Rica, sobre todo si se cobra comisión.</li>
      </ul>
    </>,
  },
];
