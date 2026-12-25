# Paso a mainnet

Escrito el 25 dic 2026. **Hoy Time Meter no puede operar en mainnet, y el servidor se niega a
arrancar ahí** (`apps/platform/server/config.ts`). Este documento dice qué falta. No es asesoría
legal ni una auditoría.

## Antes de tocar código: tres decisiones

1. **Dominio definitivo.** Las passkeys quedan atadas al dominio. Si cambia después, nadie puede
   abrir su wallet desde la app nueva.
2. **¿Se cobra comisión?** Cambia el análisis legal y fiscal. Hoy es `FEE_BPS=0` por defecto.
3. **¿Plataforma o solo SDK?** Publicar el SDK para que cada cobrador lo opere con su llave
   implica mucho menos riesgo que operar la plataforma (llave de operador, comisión, datos).

## 1. Revisión legal en Costa Rica

Según fuentes secundarias (no leí el texto oficial), la
[Ley 10961](https://www.imprentanacional.go.cr/pub/2026/06/19/ALCA78_19_06_2026.pdf) reformó la
Ley 7786, rige desde el 19 set 2026 y obliga a inscribirse ante SUGEF a quien preste, como
negocio, servicios con activos virtuales: intercambio, transferencia, custodia o administración,
y servicios financieros ligados a su emisión u oferta. Al 26 nov 2026 no había procedimiento de
inscripción publicado; no encontré nada posterior
([Corporación GC](https://www.corporaciongc.com/articulos/costa-rica-vasp-registration-sugef),
[TLS](https://tls.cr/noticias/registro-vasp-en-costa-rica/)).

Time Meter no guarda el dinero, pero sí envía los cierres con su llave de operador y puede cobrar
comisión. **No sé si eso cuenta como "transferencia" o "administración": es la primera pregunta
para una persona abogada**, antes de lanzar. Las demás:

- Inscripción, prevención de lavado (Acuerdo SUGEF 13-19) e identificación de usuarios.
- Protección de datos (Ley 8968): se guardan direcciones, direcciones IP en la auditoría y los
  nombres que cada quien pone a sus sesiones. No hay política de privacidad ni borrado de cuenta.
- Términos de uso, devoluciones y reclamos.
- Con una persona contadora: impuestos y factura electrónica sobre la comisión.
- Reglas de cada país donde estén quienes paguen o cobren.

## 2. Auditoría del contrato

`contracts/channel` es una copia modificada de `one-way-channel` (operador y comisión). **Sin
auditar**, ni el original modificado ni nuestros cambios. Que la auditoría cubra al menos:

- Las autorizaciones de `operator_close` y `operator_settle`, y el reparto de la comisión.
- **Que el operador puede cerrar con cualquier compromiso firmado, incluido 0**: no puede robar,
  pero sí dejar sin cobrar a quien cobra. Valorar que el contrato exija el último monto.
- Que una comisión que no se puede entregar va al cobrador, sin aviso al panel.
- El contrato no extiende su TTL. Un canal olvidado puede quedar
  [archivado](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival)
  y habrá que restaurarlo (con costo) antes de cerrarlo o reembolsarlo. Probarlo.
- El plazo de reembolso (720 ledgers, cerca de 1 h): durante ese tiempo el servidor tiene que
  poder cobrar. Una caída más larga permite recuperar todo sin pagar lo usado.

Revisar aparte, o exigir auditoría publicada de, el código de las smart wallets y del verificador
de passkeys (`ACCOUNT_WASM_HASH`, `WEBAUTHN_VERIFIER`), y el adaptador `@stellar/mpp` de `vendor/`.

## 3. Custodia de las llaves del servidor

| Llave | Hoy | Para mainnet |
|---|---|---|
| Operador | Una, cifrada en la base | Firma en un KMS o HSM; la llave privada no sale de ahí |
| Maestra (`MASTER_KEY`) | Variable de entorno | En el KMS; con rotación y copia fuera de línea |
| Receptor de comisión | Una dirección | Multifirma, separada del operador, con trustline de USDC |
| Secretos de webhook | Cifrados con la maestra | Igual, con rotación de la maestra |

El operador queda fijo en cada canal: **no se puede rotar para canales ya abiertos**. Definir qué
hacer si se filtra (dejar de crear canales, cerrar los abiertos de inmediato, avisar). Si se
pierde, el contrato deja que cada cobrador cierre con su wallet, pero para eso necesita el último
compromiso firmado, que está en nuestra base, y no hay pantalla que lo haga: construirla antes.

## 4. Pagador de las comisiones de red

En Testnet la cuenta operadora se funda con Friendbot y paga todo. En mainnet:

- Fondear con XLM una cuenta `sponsor` **distinta del operador** (el SDK ya lo permite:
  opción `sponsor` de `createMeter`; la plataforma no la pasa todavía).
- Alerta de saldo bajo y límite de gasto diario. Hoy solo hay un tope por transacción (2 XLM) y
  cualquiera con una cuenta puede crear sesiones que gasten comisiones.
- Se envía una transacción a la vez por cuenta. Con varios cierres juntos se hace cola: usar
  cuentas de canal o un servicio.
- La creación de wallets pasa por un relayer público de Testnet. Reemplazarlo, por ejemplo por
  [OpenZeppelin Channels](https://docs.openzeppelin.com/relayer/plugins/channels), que paga
  comisiones con un límite por llave. **No confirmé que sirva para estas smart wallets.**

## 5. Monitoreo

No hay ninguno: solo `console.error`. Mínimo, con alerta a una persona:

- Proceso caído (cada minuto). Es lo más urgente: sin servidor no corre el reloj ni se cobra.
- Canales con reembolso iniciado y sin cerrar.
- Cierres fallidos y sesiones detenidas en `closing`.
- Saldo del pagador de comisiones; errores del RPC; cola de webhooks abandonados.
- Cuadre diario entre la base (cobrado y comisión) y la red. La comisión del panel es calculada.

## 6. Respaldos y disponibilidad

- Postgres administrado, con recuperación a un punto en el tiempo. **La plataforma nunca se probó
  contra un Postgres real**; solo con PGlite. Hacerlo antes que nada.
- La base contiene los compromisos firmados: perderla es perder cobros. Respaldar la llave
  maestra aparte; sin ella la base no sirve.
- Probar una restauración completa, no solo que el respaldo exista.
- Es un solo proceso: reloj, candados y límites de pedidos viven en memoria. Para varias
  instancias hay que rediseñar eso; para una, tener reinicio automático.
- Dos proveedores de [RPC de mainnet](https://developers.stellar.org/docs/data/apis/rpc/providers),
  con cambio automático.

## 7. Cambios en el código

1. `packages/protocol/src/index.ts`: red, passphrase, RPC, emisor de USDC (confirmarlo en la
   página de Circle) y hash del contrato subido a mainnet.
2. `apps/platform/network.ts`: Horizon, relayer, hashes de wallet y verificador; quitar Friendbot
   (`server/main.ts` lo usa al arrancar).
3. `apps/platform/server/config.ts`: aceptar `mainnet` solo con una segunda variable explícita.
4. Quitar de la interfaz el aviso de Testnet y los botones de dinero de prueba.
5. La demo (`web/`) y `examples/` tienen la red escrita a mano: que sigan siendo solo Testnet.
6. API: `Idempotency-Key` al crear sesiones y reenvío manual de webhooks.
7. Topes por sesión, por cuenta y por día mientras el volumen sea bajo.
8. Conexión a Postgres verificada con el certificado del proveedor. El soporte ya está: definir
   `DATABASE_CA_CERT` (el PEM o la ruta a un archivo; en Supabase se descarga en
   Database Settings → SSL Configuration). Con la variable, se comprueban la cadena y el nombre del
   servidor y se ignoran los parámetros `ssl*` de `DATABASE_URL`. El despliegue de Testnet todavía
   usa `sslmode=no-verify` (cifrada, sin comprobar el servidor) hasta que se cargue la variable.

## 8. Lo que no está probado ni en Testnet

Teléfono y huella reales, Safari y Firefox, la extensión Freighter real, webhooks
a un servidor en internet, carga con muchas sesiones a la vez, lector de pantalla y contraste.

## Orden propuesto

1. Consulta legal.
2. Postgres real, monitoreo y pruebas en dispositivos reales, todavía en Testnet.
3. Auditoría del contrato; custodia y pagador de comisiones.
4. Mainnet cerrado: pocas personas conocidas, topes bajos y sin comisión.
5. Abrir y, si la revisión legal lo permite, activar la comisión.
