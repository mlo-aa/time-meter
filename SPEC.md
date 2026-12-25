# time-meter/2: cobro por tiempo sobre canales de pago de Stellar

Estado: **versión 2**. Alcance: Testnet.

Es una capa de tiempo (reloj, pausa, corte, devolución) sobre MPP `channel` y una copia modificada
del contrato [one-way-channel](https://github.com/stellar-experimental/one-way-channel), que agrega
un operador y una comisión ([contracts/](contracts/README.md), sin auditar).
La versión 2 no lee sesiones de la versión 1: antes de actualizar hay que cerrar las abiertas.

## 1. Partes

- **Pagador**: navegador con una smart wallet (passkey). Es el `from` del canal.
- **Cobrador**: el `to` del canal. Presta el servicio.
- **Servidor**: lleva el reloj oficial, verifica, guarda y liquida.
- **Operador**: cuenta del servidor fijada al abrir el canal; cierra con `operator_close`. No puede
  cobrar más de lo firmado ni mandar dinero a otra cuenta; sí podría cerrar por menos.
  En **modo propio** el operador es el mismo cobrador. En **modo plataforma** cada sesión tiene su
  cobrador y el servidor no tiene su llave.
- **Patrocinador**: cuenta que paga las comisiones de red. Por defecto, el operador.

### Comisión

`feeBps` (0 a 1000) y `feeRecipient` se fijan al abrir y los cubre la autorización del pagador.
La comisión es `floor(acumulado × feeBps / 10000)` y sale de lo que recibe el cobrador; la
devolución al pagador no la paga. Si no se puede entregar, va al cobrador.

## 2. Dinero y redondeo

Todo monto es un entero en unidades base del token (USDC: 7 decimales), enviado como texto decimal.
No se usan números de coma flotante.

| Símbolo | Significado |
|---|---|
| `R` | tarifa por hora en unidades base (`"20.00"` → `200000000`) |
| `G` | `granularitySec` |
| `D` | `maxDurationSec`, múltiplo de `G`; `N = D / G` |

- **Acumulado** tras `k` intervalos completos: `price(k) = floor(R × k × G / 3600)`.
- Se redondea el acumulado, nunca cada incremento: no hay deriva y `price(N)` es el depósito.
- **Depósito** = `price(N)` = tarifa × duración máxima.
- Se exige `price(1) ≥ 1`.
- **Solo se cobran intervalos completos** de tiempo corriendo. El intervalo en curso no se cobra.
  El tiempo corriendo se acumula a través de las pausas.

Ejemplo (`R` = 20 USDC, `G` = 60): `price(1..3)` = `3333333`, `6666666`, `10000000`.

## 3. Estados

| Estado | Significado |
|---|---|
| `created` (creada) | existe la sesión, sin canal |
| `funded` (financiada) | canal verificado en la cadena, con depósito |
| `running` (corriendo) | el reloj avanza |
| `paused` (pausada) | reloj detenido; `pauseReason`: `payer`, `payee`, `missed_heartbeat`, `server_restart` |
| `closing` (cerrando) | no acepta compromisos; hay un cierre en curso |
| `settled` (liquidada) | cerrado; el cobrador recibió más de 0 y el resto volvió al pagador |
| `refunded` (reembolsada) | cerrado; todo el depósito volvió al pagador |
| `expired` | nunca se financió |

```
created → funded → running ⇄ paused
created → expired
funded | running | paused → closing → settled | refunded
```

`settled`, `refunded` y `expired` son finales.

## 4. Mensajes

HTTP con JSON. `url` = `https://<host>/time/s/<sessionId>`, con `sessionId` de 128 bits aleatorios.
Todo cuerpo lleva `"v": "time-meter/2"`; una versión desconocida se rechaza.

### 4.1 Consultar: `GET url`

```json
{
  "v": "time-meter/2",
  "sessionId": "q3J9…",
  "network": "stellar:testnet",
  "payee": "G…",
  "operator": "G…",
  "feeBps": 0,
  "feeRecipient": "G…",
  "token": "C…",
  "channelWasmHash": "a3189d09…a482",
  "ratePerHour": "200000000",
  "granularitySec": 60,
  "maxDurationSec": 3600,
  "deposit": "200000000",
  "graceSec": 10,
  "abandonSec": 300,
  "refundWaitingPeriod": 720,
  "state": "running",
  "pauseReason": null,
  "channel": "C…",
  "runningMs": 125000,
  "signedIntervals": 2,
  "signedAmount": "6666666",
  "settlementTx": null,
  "settledAmount": null,
  "createdAt": 1800000000000,
  "endedAt": null
}
```

### 4.2 Abrir el canal: `POST url/channel`

El navegador arma el despliegue (el servidor no decide qué firma la passkey), calcula la
dirección del canal y envía:

```json
{
  "v": "time-meter/2",
  "funder": "C…",
  "commitmentKey": "<ed25519 pública, 64 hex>",
  "func": "<HostFunction XDR, base64>",
  "auth": ["<SorobanAuthorizationEntry XDR, base64>"],
  "zeroSignature": "<firma del compromiso de 0, 128 hex>"
}
```

Antes de patrocinar, el servidor exige que `func` sea exactamente el despliegue de
`channelWasmHash` con los datos de la sesión. Después verifica **en la cadena**: hash del WASM,
`token`, `from`, `to`, `commitment_key`, operador, comisión y su destino, plazo de reembolso, `balance ≥ deposit`,
`withdrawn = 0` y que no haya cierre iniciado. Solo entonces pasa a `funded`.

`zeroSignature` permite cerrar y devolver todo aunque no se cobre nada. Va fuera de MPP porque
MPP rechaza montos de 0; el contrato sí los acepta (probado en Testnet).

### 4.3 Control: `POST url/control`

```json
{ "v": "time-meter/2", "action": "start", "seq": 1, "signature": "<128 hex>" }
```

`action`: `start` | `pause` | `resume` | `stop`. La llave de sesión firma el texto UTF-8:

```
time-meter/2\n<sessionId>\n<action>\n<seq>
```

`seq` es un entero estrictamente creciente. Un `seq` repetido o menor se rechaza.
`stop` sobre una sesión que ya está en `closing` o es final responde el mismo resultado, sin
enviar otra transacción. El cobrador pausa o cierra desde el SDK de servidor, no por HTTP.
La respuesta es el objeto de 4.1.

### 4.4 Latido: `POST url/heartbeat`

Es el flujo estándar de MPP `channel`, sin cambios:

1. Sin credencial → `402` con el reto en `WWW-Authenticate: Payment …`;
   `amount = price(k) − price(k−1)`, más `channel` y `methodDetails.cumulativeAmount`.
2. Con `Authorization: Payment …` (`action: "voucher"`, `amount` = acumulado, `signature`)
   → `200` con el recibo y el objeto de 4.1.

Si no hay latido pendiente: `409` `{ "v", "error": "not_due", "dueInMs" }`.

El compromiso firmado son los bytes XDR de `ScVal::Map`
`{ amount: i128, channel: Address, domain: "chancmmt", network: BytesN<32> }`, con firma ed25519.

### 4.5 Errores

`{ "v", "error": "<código>", "message" }` con códigos `bad_version`, `bad_signature`, `bad_seq`,
`bad_state`, `bad_channel`, `bad_amount` (el latido no firma exactamente `price(k)`), `bad_request`,
`not_found`, `not_due`.

## 5. Latidos y reloj

- El reloj oficial es el del servidor (monótono). El intervalo `k` termina en `runningMs = k × G`.
- Al terminar cada intervalo el cliente firma `price(k)`.
- El cliente lleva su propio reloj y **se niega a firmar** un monto mayor que
  `price(floor((su tiempo corriendo + 2 s) / G))`.
- Si la firma de `k` no llega en `graceSec`, el servidor pasa a `paused`
  (`missed_heartbeat`), congela el reloj en `k × G` y avisa al cobrador (`onStateChange`),
  que corta el servicio. Para reanudar, primero debe llegar esa firma.
- Con `k = N` el depósito está agotado: el reloj se detiene y el servidor cierra.

Una pausa solo la levanta quien la puso: el cobrador reanuda la suya (`payee`) desde el SDK, y el
pagador las demás. Cuando el cobrador reanuda, el cliente vuelve a arrancar su reloj.

## 6. Riesgo de cada parte

| Parte | Máximo que puede perder |
|---|---|
| Pagador | lo que firmó; el contrato no paga más. No firma más que su propio reloj |
| Cobrador | un intervalo más `graceSec` de servicio sin firma |

Supuestos que rompen el límite del cobrador:

- Si el pagador inicia `close_start` y el servidor está caído durante **todo** el plazo de
  reembolso, el pagador puede recuperar el depósito completo, incluido lo firmado.
- Si el cobrador pierde su almacenamiento, pierde las firmas y por lo tanto el cobro.

La llave de sesión vive en `sessionStorage`. Si la roban, solo sirve para autorizar pagos al
cobrador, hasta el depósito.

## 7. Cierres

| Caso | Qué pasa |
|---|---|
| Normal | el cliente firma los intervalos completos que falten y envía `stop`; el servidor cierra con el último compromiso (o el de 0) |
| Pestaña cerrada | falta el latido → `paused`; tras `abandonSec`, el servidor cierra. Aplica a `missed_heartbeat` y `server_restart`; una pausa manual o una sesión financiada sin iniciar no se cierran solas (las cierra el cobrador, o el pagador con `close_start`) |
| Depósito agotado | el servidor cierra por `price(N)`; si falta la última firma, por `price(N−1)` |
| Cobrador que no cierra | el pagador llama `close_start` con su passkey, espera `refundWaitingPeriod` ledgers y llama `refund`. No necesita la llave de sesión ni el servidor, pero sí una cuenta que pague la comisión (en Testnet, una temporal de Friendbot; el relayer público no admite estas llamadas) |
| `close_start` con servidor activo | el servidor lo detecta y cierra de inmediato con lo firmado |
| Falla el envío del cierre | queda en `closing` y reintenta; `close` se puede repetir sin pagar dos veces |

## 8. Persistencia y reinicio

El almacenamiento es una interfaz reemplazable con actualización atómica. Guarda la sesión, el
`seq`, el acumulado más alto y su firma, y la firma de 0.
Al reiniciar, las sesiones `running` pasan a `paused` (`server_restart`) con el reloj en el
último intervalo firmado; las `closing` reintentan el cierre.

## 9. Pruebas obligatorias

0 minutos · depósito agotado · firma repetida o menor · doble `stop` · pestaña cerrada ·
servidor reiniciado · cobrador que no cierra.

## 10. Fuera de alcance

Perfiles, búsqueda, agenda, calificaciones, video, mainnet, recargas (`top_up`) y liquidaciones
parciales (`settle` / `operator_settle`: el contrato las tiene, el medidor no las usa).
