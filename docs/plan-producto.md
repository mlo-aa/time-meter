# Time Meter como producto: plan para aprobar

Testnet. Nada de esto está construido ni probado todavía.

## 0. La decisión que manda sobre el resto

El contrato actual exige la firma del cobrador (`to.require_auth()`) en `close` y `settle`.
Hoy funciona porque el servidor de la demo **tiene la llave del cobrador**. Si la plata va a la
wallet del cobrador y no la custodiamos, el servidor ya no puede cerrar solo.

| Opción | Cómo se cierra | A favor | En contra |
|---|---|---|---|
| A. Contrato sin cambios | El cobrador firma cada cierre desde su wallet | Nada nuevo en la cadena | La plata sin usar del pagador queda trabada hasta que el cobrador firme. Si no firma antes del plazo de reembolso, pierde el cobro |
| **B. Contrato con operador (recomendada)** | El cobrador **o** un operador fijado al crear el canal | Cierre automático sin custodia | Contrato propio y sin auditar. El operador puede cerrar por **menos** de lo firmado |

En B, el operador nunca puede mandar plata a otro lado: `to`, `fee_recipient` y `from` quedan
fijos. Tiene que existir un permiso, porque sin él el pagador podría cerrar con la firma de 0.
B implica que el cambio de contrato no es solo de la comisión: `/app` depende de él.

## 1. Arquitectura

```
Navegador                        Plataforma (un proceso Node)          Stellar Testnet
  landing, /docs  (estático)  ─▶  web + API                        ─▶  contrato de canal
  /app  cobrador  ─ cookie    ─▶  cuentas, sesiones, permisos          USDC (SAC)
  /s/:id pagador  ─ firmas    ─▶  medidor (@time-meter/server)         smart wallets
  /dashboard      ─ cookie    ─▶  webhooks (cola), auditoría
Integrador        ─ API key   ─▶  API v1
                                  Postgres
```

- Los paquetes actuales siguen siendo la única lógica de dinero y reloj.
- `@time-meter/server` cambia: cobrador **por sesión**, firmante reemplazable y almacén Postgres.
  El modo actual (integrador que opera su servidor con su llave) se conserva.
- `apps/platform/` (web y API) y `contracts/channel/` (copia del contrato, Apache-2.0, con avisos).
- React y esbuild, como hoy. Landing y docs se generan como HTML estático.
- La red se define en un solo módulo. `mainnet` exige una variable explícita **y** el hash de un
  WASM auditado; Friendbot y la passkey de prueba viven en módulos que no se cargan en mainnet.
- El protocolo pasa a `time-meter/2` (agrega comisión, operador y cobrador por sesión).

## 2. Quién firma y quién custodia

| Llave | La guarda | Firma | Si la roban |
|---|---|---|---|
| Passkey (cobrador o pagador) | El dispositivo de la persona | Acceso, depósito, recuperación, cierre manual | La cuenta de esa persona |
| Wallet Stellar (Freighter u otra) | La extensión de la persona | Lo mismo que la passkey | La cuenta de esa persona |
| Llave de sesión ed25519 | `sessionStorage` del pagador | Latidos y controles | Pagos a ese cobrador, hasta el depósito |
| Operador | Servidor, cifrada | `operator_close` / `operator_settle` | Cierres por menos de lo firmado. No desvía plata |
| Patrocinador | Servidor, cifrada, solo XLM | Comisiones de red | El XLM de esa cuenta |
| Destino de comisión | **Fuera del servidor** (solo la dirección pública) | Nada en la plataforma | No aplica al servidor |
| Secreto de webhook (por proyecto) | Postgres, cifrado | HMAC de cada envío | Webhooks falsos a ese integrador |
| API key | El integrador; nosotros solo el hash | No firma | Acceso a ese proyecto hasta revocarla |
| Llave maestra de cifrado | Variable de entorno del hosting | Cifra las de arriba | Junto con la base, todas las llaves del servidor. En mainnet: KMS |

El reto de acceso es de un solo uso y vence en minutos. Passkey: se verifica la afirmación
WebAuthn contra la llave registrada en la smart wallet. Wallet: mensaje firmado (SEP-53).

## 3. Modelo de datos (Postgres, migraciones en SQL)

| Tabla | Campos principales |
|---|---|
| `accounts` | id, nombre, wallet_address (única), tipo (`passkey`/`wallet`), es_admin |
| `credentials` | account_id, credential_id, public_key |
| `auth_challenges` | nonce, propósito, vence, usado |
| `web_sessions` | hash del token, account_id, vence |
| `projects` | id, account_id, nombre, cobrador, webhook_url, secreto cifrado |
| `api_keys` | project_id, prefijo, hash, creada, último uso, revocada |
| `meter_sessions` | id, account_id, project_id?, nombre, payee, tarifa, granularidad, duración, fee_bps, fee_recipient, operador, canal, funder, estado, motivo, reloj, seq, desactivada |
| `vouchers` | canal, monto acumulado, firma |
| `settlements` | session_id, tx (única), bruto, comisión, neto, devuelto |
| `webhook_events` / `webhook_deliveries` | evento, intento, próximo intento, respuesta |
| `audit_log` | quién, qué, sobre qué, cuándo, IP (solo inserción) |
| `kv` | almacén de MPP |

Toda consulta de cuenta filtra por `account_id` en una sola capa de acceso, con pruebas de cruce.
`settlements.tx` única y bloqueo de fila evitan el doble registro.

## 4. Mapa de pantallas

| Ruta | Contenido | Vacío / error principal |
|---|---|---|
| `/` | frase, taxímetro animado, 3 pasos, casos de uso, "Quiero cobrar" / "Quiero integrarlo", precios, preguntas | — |
| `/app/entrar` | passkey o wallet | sin wallet instalada; firma cancelada |
| `/app` | activas, pendientes, terminadas | "Creá tu primera sesión" |
| `/app/nueva` | nombre, tarifa, duración | monto inválido; wallet que no puede recibir USDC |
| `/app/s/:id` | link, QR, cortar, cobrar ahora, desactivar | cierre en reintento |
| `/app/historial` | tiempo, total, comisión, transacción, CSV | sin historial |
| `/s/:id` | tarifa, depósito máximo y comisión; aceptar; taxímetro; recuperar | link desactivado; sin saldo; depósito sin confirmar; sin conexión |
| `/r/:id` | recibo compartible | no existe |
| `/dashboard` | proyectos, keys, sesiones, ingresos, webhooks | sin proyectos; entregas fallidas |
| `/dashboard/admin` | volumen y comisiones | 403 |
| `/docs/*` | navegación, buscador, inicio rápido, conceptos, SDK y API, React, webhooks, errores, seguridad, mainnet | búsqueda sin resultados |

En pantalla: "apartado" (depósito), "cobrado", "devuelto", "recuperar mi plata".

## 5. Comisión

`fee_bps` y `fee_recipient` fijos al crear; por defecto 0; tope propuesto **1000 (10 %)**.
Sale de lo que recibe el cobrador; el pagador paga exactamente lo que ve.

- `comisión(A) = floor(A × fee_bps / 10000)` sobre el **acumulado** `A`. Cada cierre parcial
  envía `comisión(nuevo) − comisión(anterior)`, así la suma siempre cuadra.
- `refund` no cobra.
- Si el envío de la comisión falla (p. ej. sin trustline), va al cobrador; el cierre no se traba.

## 6. Riesgos

1. **Fecha.** La entrega es el 29 de diciembre a las 2 p. m. y esto es mucho más que lo pedido
   para el hackatón. `main` se despliega solo en Railway: se trabaja en ramas y `main` no se toca.
2. **Regla original.** El pedido inicial decía no escribir un contrato de canal propio. Si es una
   regla del hackatón, la opción B no debe entrar en la entrega.
3. **Contrato sin auditar**, y ahora además modificado. No sirve para dinero real.
4. **Legal.** Cobrar comisión y mediar pagos puede requerir registro en Costa Rica. Revisarlo
   antes de mainnet.
5. **Un solo proceso**: reloj y candados en memoria. No escala a varias instancias.
6. **Operador y servidor**: ver sección 2. Si la plataforma desaparece, el cobrador solo puede
   cobrar si tiene las firmas: el CSV y el recibo las incluyen.
7. **Pagador sin USDC.** En Testnet se ofrece dinero de prueba; en mainnet no hay respuesta aún.
8. **Webhooks** hacia URLs ajenas: bloquear direcciones internas y redirecciones.
9. **Suplantación**: un link con nombre engañoso. La pantalla del pagador muestra la dirección
   del cobrador junto al nombre.
10. **Hosting gratuito**: se duerme y los webhooks o cierres pendientes esperan a una visita.

## 7. Fases

1. Marca, landing y docs (no dependen del contrato).
2. Base: Postgres, migraciones, cuentas, acceso, permisos, auditoría, límites.
3. Contrato con operador y comisión (rama `fee`), pruebas y despliegue en Testnet.
4. `/app`, `/s/:id`, recibos.
5. API, `/dashboard`, webhooks, admin.
6. Punta a punta, capturas en celular y compu, `docs/mainnet.md`.

Se puede cortar al final de cualquier fase y queda algo presentable.

## 8. Permisos que voy a necesitar

- Descargar paquetes (con `--ignore-scripts`): `pg` (MIT), `@electric-sql/pglite` (Apache-2.0,
  Postgres para desarrollo sin instalar nada en el sistema), `@simplewebauthn/server` (MIT),
  `@creit.tech/stellar-wallets-kit` (MIT, incluye Freighter), `qrcode` (MIT), `marked` (MIT), las
  dos tipografías elegidas (OFL). Sus dependencias las reviso al instalar.
- Instalar Rust y `stellar-cli` dentro de `.tools/` para compilar el contrato.
- Subir el WASM nuevo a Testnet, hacer push, desplegar y crear el Postgres en el hosting: pido
  cada uno en su momento.
