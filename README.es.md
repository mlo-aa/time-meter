![maria protocol](docs/banner.png)

# <img src="apps/platform/brand/maria-isotype-32.svg" alt="" width="28"> Maria Protocol

**En vivo:** https://maria-protocol.up.railway.app · **Video demo:** https://youtu.be/rE6e1CELMEs · [English](README.md) · **Español**

[![Ver el video demo](https://img.youtube.com/vi/rE6e1CELMEs/maxresdefault.jpg)](https://youtu.be/rE6e1CELMEs)

**Pagos por minuto para sesiones 1:1 en vivo: mentorías, clases y consultas con especialistas.**
La persona que paga aparta un máximo en USDC sobre Stellar Testnet, el medidor corre mientras dura la
sesión y lo que no se usa vuelve. Se llama así por *la maría*, como se le dice en Costa Rica al
taxímetro.

Las plataformas y herramientas integran el mismo medidor por la API REST, el SDK de React o el servidor
MCP. Un agente de IA puede crear, ver, pausar y liquidar sesiones; el tope de gasto siempre lo autoriza
una persona en el navegador, con passkey o Varial.

> El producto se llama **Maria**. El código conserva el primer nombre del proyecto, Time Meter, en
> `<TimeMeter />` y en el encabezado `Time-Meter-Signature`.

> Solo Testnet. El contrato de canal
> [one-way-channel](https://github.com/stellar-experimental/one-way-channel) **no está auditado**.
> No lo usés con dinero real.

**Para agentes de IA:** [docs](https://maria-protocol.up.railway.app/docs/agents/) ·
[llms.txt](https://maria-protocol.up.railway.app/llms.txt) · [servidor MCP](packages/mcp/README.md)

**En vivo, solo Testnet:**

- **Plataforma:** https://maria-protocol.up.railway.app: la app completa: cobrar, pagar,
  recibos, panel y API. Base de datos Postgres. Producción corre con `FEE_BPS=250` (2,5 %); el valor por
  defecto del código es 0.

> El plan gratuito de Railway puede dormir un servicio sin visitas: **la primera carga puede tardar
> unos segundos** (cerca de 10). Si devuelve un error 502, recargá la página.

## Qué hace

El pago por canal no es nuevo: usamos `MPP channel` y el contrato one-way-channel, al que le
agregamos un operador y una comisión ([contracts/](contracts/README.md), sin auditar; es el que usa
la plataforma en vivo). Lo que aportamos es la **capa de tiempo entre personas**:

- reloj, pausa y reanudación, y corte desde el lado del cobrador;
- un latido firmado por intervalo: si falta, la sesión se pausa;
- cierre y devolución de lo no usado, y recuperación del depósito si el cobrador no responde;
- un componente listo para insertar, `<TimeMeter />`.

**Riesgo máximo:** el cobrador pierde un intervalo sin pagar (más 10 s de gracia) y el pagador
no paga más de lo que firmó. Los mensajes, estados y redondeo están en [SPEC.md](SPEC.md) (en inglés).

## La app (solo Testnet)

`npm run site` levanta en `http://localhost:4173` la portada, los docs y:

- `/app`: quien cobra entra con passkey o con Varial, crea sesiones, comparte link y QR, pausa, corta, y ve el
  historial con CSV.
- `/s/:id`: quien paga ve tarifa, máximo y comisión antes de aceptar; taxímetro y recuperación.
- `/r/:id`: recibo compartible.
- `/dashboard`: proyectos, llaves de API (se muestran una vez y se guardan como hash), sesiones,
  ingresos y webhooks firmados con reintentos. API en `/api/v1/sessions`.
- `/health`: `200 {"ok":true}` sin tocar red ni base.
- `/dashboard/admin`: volumen y comisiones, solo para las direcciones de `ADMIN_ADDRESSES`.

Variables: `PUBLIC_URL`, `DATABASE_URL` y `MASTER_KEY` (32 bytes en base64) fuera de localhost;
`FEE_BPS` y `FEE_RECIPIENT` para cobrar comisión. La prueba de punta a punta en navegador es
`npx tsx apps/platform/e2e-browser.ts` (después de `npm run site:build`).

Opcional: `DATABASE_CA_CERT` (PEM o ruta) para verificar el certificado de Postgres.

**Entrar desde otro dispositivo** funciona si la passkey está sincronizada (iCloud, Google) o se usa
desde el teléfono con el QR del navegador. El servidor guarda de cada wallet los datos públicos de
su creación; el navegador los comprueba en la red y pide una firma nueva. No hace falta indexador.

Límites: sin la passkey no hay forma de recuperar la cuenta; una cuenta creada antes de este
registro tiene que entrar una vez desde su dispositivo original; una sesión en curso no se continúa
desde otro dispositivo (su llave vive en la pestaña); las passkeys quedan atadas al dominio; probado
con passkey virtual, no con huella.

**Con Varial** se puede cobrar y pagar. Para cobrar, la cuenta `G…` tiene que tener USDC activado;
a quien paga, "Get test USDC" le crea la cuenta y la trustline. Quien paga firma una vez para abrir el
canal. Probado en Testnet con una extensión simulada que firma con una llave real, no con la real. `@stellar/freighter-api` está marcada
como obsoleta en npm, y `package.json` le fija `semver` 7.8.6 por la alerta GHSA-rfgr-cjwv-66j6.

## Proyectos cercanos

| | Para quién | Diferencia |
|---|---|---|
| [routedock](https://github.com/winsznx/routedock) (MIT) | agentes que pagan APIs, con x402 y MPP | cobra por consumo de datos; no tiene reloj, pausa ni interfaz para servicios entre personas |
| [usagepay](https://github.com/skopolabs/usagepay) (MIT) | máquinas (demo de carga de autos, en Wh) | cobra lecturas de un medidor firmadas; no tiene reloj, pausa ni componente insertable |

No copiamos código de ninguno de los dos.

## Integrarlo

```js
// servidor
const meter = createMeter({ baseUrl, payee, store: fileStore("time-meter.json") });
await meter.start();
app.use("/time", toNodeHandler(meter.handle));
const { url } = await meter.createSession({
  payee: payee.publicKey(), ratePerHour: "20.00", granularitySec: 60, maxDurationSec: 3600,
});
```

```jsx
// navegador
const client = createClient({ wallet: smartAccountWallet(kit), storage: sessionStorage });
<TimeMeter client={client} url={url} refundSubmit={testnetSubmit()} />
```

- **[Guía paso a paso](docs/integracion.md)**, desde un proyecto vacío.
- Todavía no está en mainnet: hoy solo funciona en Testnet.
- **[Dos ejemplos](examples/README.md)** con el mismo SDK: mentoría y alquiler de un proyector.
- Los paquetes están en npm: [`@maria-protocol`](https://www.npmjs.com/org/maria-protocol).

| Paquete | Qué es |
|---|---|
| [`packages/protocol`](packages/protocol) | montos, redondeo y mensajes |
| [`packages/server`](packages/server) | SDK de Node: sesiones, verificación, almacenamiento y liquidación |
| [`packages/client`](packages/client) | SDK de navegador: abre el canal, lleva el reloj y firma |
| [`packages/react`](packages/react) | `<TimeMeter />` |
| [`packages/mcp`](packages/mcp) | servidor MCP sobre la API REST, para agentes de IA |

## Desarrollo

Node 22.23.4 o más nuevo.

```bash
npm install --ignore-scripts
```

| Comando | Qué hace |
|---|---|
| `npm test` | pruebas locales (cadena simulada) |
| `npm run e2e` | punta a punta en Testnet |
| `npm run example:mentoria` / `example:equipo` | ejemplos en los puertos 3001 y 3002 |
| `npm run site` | la plataforma (portada, app, panel y docs) en el puerto 4173 |
| `npm start` | la página de demo; `PUBLIC_URL` y `DATA_DIR` para un hosting |

Las pruebas cubren: 0 minutos, depósito agotado, firma repetida o menor, doble "terminar",
pestaña cerrada, servidor reiniciado, cobrador que no cierra y depósito sin confirmar.

## Comisiones: Friendbot es solo para Testnet

Las comisiones las paga una cuenta temporal fondeada por **Friendbot**, que **no existe en
mainnet**: esto vale para la plataforma, los ejemplos y `testnetSubmit()`, que se usa al recuperar
un depósito. En producción haría falta otro pagador de comisiones (una cuenta propia del
cobrador o un relayer que admita `close_start` y `refund`; el relayer público de la SDF solo
admite desplegar smart wallets).

## Qué es real y qué está simulado

| Real, en Testnet | Simulado |
|---|---|
| smart wallet, canal, depósito, firmas, liquidación y reembolso | el valor del dinero: es USDC de prueba, comprado en el DEX de Testnet con XLM de Friendbot |
| passkey con huella o rostro (probada a mano en computadora y celular, en un despliegue anterior) | las pruebas automáticas usan una passkey por software |
| | en los ejemplos, "abrir la llamada" y "encender el proyector" solo cambian un estado y escriben un registro |

No hay conversión a colones.

## Transacciones de ejemplo

| Caso | Transacción |
|---|---|
| Crear smart wallet | [`a55de4087fe74d442497131044668b463d07dcd2abfe5ee8efd5d3d46b35ad1d`](https://stellar.expert/explorer/testnet/tx/a55de4087fe74d442497131044668b463d07dcd2abfe5ee8efd5d3d46b35ad1d) |
| Desplegar y financiar canal | [`157c5be9019042a3855606162d1ea41598847977961fa4ab4c41cd40be732836`](https://stellar.expert/explorer/testnet/tx/157c5be9019042a3855606162d1ea41598847977961fa4ab4c41cd40be732836) |
| Cerrar con 3 compromisos | [`a85e7c969f2e139a8d0223e54f35e8a9363065e3e52b3d25a011e3b27da88269`](https://stellar.expert/explorer/testnet/tx/a85e7c969f2e139a8d0223e54f35e8a9363065e3e52b3d25a011e3b27da88269) |
| Plataforma publicada: cobro con comisión | [`e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38`](https://stellar.expert/explorer/testnet/tx/e54d8739f9e5134c6a0c4e4c41da169e8d775e79db60433b5a63f949878e2b38) |
| Página mínima (`web/`): 2 latidos | [`de627a0e41f943a0d4dd8c0c8215cd66b83e8d1bcc2a6b2099e324f710bbce54`](https://stellar.expert/explorer/testnet/tx/de627a0e41f943a0d4dd8c0c8215cd66b83e8d1bcc2a6b2099e324f710bbce54) |
| Ejemplo mentoría | [`c3c6118969aa3d1875bc699f05efdd341271081f23a1e86a4b7a7a0bff54740d`](https://stellar.expert/explorer/testnet/tx/c3c6118969aa3d1875bc699f05efdd341271081f23a1e86a4b7a7a0bff54740d) |
| Ejemplo equipo | [`481dc85440b2a2e02165375f4a859a0f80da013a03cda5d449f37e2466021df6`](https://stellar.expert/explorer/testnet/tx/481dc85440b2a2e02165375f4a859a0f80da013a03cda5d449f37e2466021df6) |
| Tras reiniciar el servicio publicado | [`b62e2384741c743dca331a4046e7c37ea52a0a561acd10b3a822a4784ca3ad4d`](https://stellar.expert/explorer/testnet/tx/b62e2384741c743dca331a4046e7c37ea52a0a561acd10b3a822a4784ca3ad4d) |
| Cierre normal | [`24885aa7eff5bb5cf0ee3a01749d70d97a4a021bf4145640fed655827dd3d29e`](https://stellar.expert/explorer/testnet/tx/24885aa7eff5bb5cf0ee3a01749d70d97a4a021bf4145640fed655827dd3d29e) |
| Cero minutos | [`580301e1b19b41aefded2dc39e30a82376eb46711e13a767683e41dbadc4eb87`](https://stellar.expert/explorer/testnet/tx/580301e1b19b41aefded2dc39e30a82376eb46711e13a767683e41dbadc4eb87) |
| Pestaña cerrada y servidor reiniciado | [`caf66021e8ec629ad125fb3e74592f8fdb68d4d06d8efa9a8db4ce54d6a78d60`](https://stellar.expert/explorer/testnet/tx/caf66021e8ec629ad125fb3e74592f8fdb68d4d06d8efa9a8db4ce54d6a78d60) |
| Cobrador no cierra: close_start | [`c5d65edc8f6eada88a75711d18a5e723ccf795027d82281046d18cc20a469e1a`](https://stellar.expert/explorer/testnet/tx/c5d65edc8f6eada88a75711d18a5e723ccf795027d82281046d18cc20a469e1a) |
| Cobrador no cierra: refund | [`d12cf19f62af20253c85bbc086f975f09de555170a1facc8155cef9ef7f3c1e7`](https://stellar.expert/explorer/testnet/tx/d12cf19f62af20253c85bbc086f975f09de555170a1facc8155cef9ef7f3c1e7) |

Dos liquidaciones más, en vivo:

| Quien paga firma con | Liquidación |
|---|---|
| Extensión Varial en el navegador | [`e57ab97b2daad88a3d51ef73c28be76d73bbf728d69856c7e7887a1e33109763`](https://stellar.expert/explorer/testnet/tx/e57ab97b2daad88a3d51ef73c28be76d73bbf728d69856c7e7887a1e33109763) |
| Passkey, pantalla dividida | [`51156b80d6d1f3b836bd6bb74f5125172d0923f1911562a0d28a84a2714fe58c`](https://stellar.expert/explorer/testnet/tx/51156b80d6d1f3b836bd6bb74f5125172d0923f1911562a0d28a84a2714fe58c) |

## Por qué Stellar y no una preautorización con tarjeta

| | Preautorización con tarjeta | Maria Protocol en Stellar (hoy en Testnet) |
|---|---|---|
| Dinero no usado | liberar la retención suele tardar de 5 a 7 días hábiles | vuelve en la misma transacción de liquidación, en unos 5 segundos |
| Costo | normalmente 2,9 % más cambio internacional, con riesgo de contracargos | 2,5 % de comisión, el mismo USDC en todo el mundo |
| Quién guarda el dinero | el emisor y el procesador (custodial) | un canal de pago en Soroban (sin custodia) |
| Medición | un solo monto que se captura al final | un pago firmado por cada intervalo completo, en vivo |

## Límites conocidos

- El servidor es **un solo proceso encendido**: el reloj y los candados viven en él.
  `fileStore` no sirve para varias instancias.
- La llave de sesión vive en `sessionStorage`: al cerrar la pestaña no se puede seguir la
  sesión, pero sí recuperar el depósito con la passkey.
- El operador no puede cobrar más que el compromiso más alto que firmó quien paga. Si nunca cierra, quien
  paga recupera el depósito con `close_start` y `refund` al pasar el plazo, 720 ledgers (cerca de una hora)
  por defecto ([contracts/SECURITY.md](contracts/SECURITY.md)).
- No se ha medido con otro desarrollador que la integración tome menos de 30 minutos.

## Hoja de ruta

1. Pasar el reloj y los candados de la memoria de un proceso a Postgres o Redis, para correr varias instancias.
2. ~~Publicar los paquetes del SDK en npm.~~ Hecho: `@maria-protocol/*` 0.1.0.
3. Auditoría de seguridad externa del contrato derivado de `one-way-channel` antes de Mainnet.
4. Pilotos con plataformas de mentorías y clases 1:1.

## Seguridad de dependencias

`axios` 1.20.0, que `@stellar/stellar-sdk` 17.5.0 fija, tiene alertas en `npm audit`. Este
repositorio lo sube a 1.23.0 con `overrides`. Ese código no entra en la página mínima ni en los
ejemplos (se comprobó en los bundles). El `overrides` **no se hereda**: quien instale los
paquetes verá la alerta hasta que el SDK actualice o agregue el mismo bloque.

## Código de terceros

| Componente | Licencia |
|---|---|
| `@stellar/stellar-sdk`, `smart-account-kit` | Apache-2.0 |
| `@stellar/mpp`, `mppx`, `viem`, `react`, `axios` | MIT |

`vendor/` incluye `@stellar/mpp` compilado sin cambios desde su repositorio oficial
([detalle](vendor/README.md)). El contrato de canal de [contracts/](contracts/README.md) es una copia modificada de
`stellar-experimental/one-way-channel` (Apache-2.0).

## Licencia

[MIT](LICENSE). El paquete incluido en `vendor/` conserva [su propio aviso](vendor/LICENSE-stellar-mpp.txt).
