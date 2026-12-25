# Contrato de canal de Time Meter

**Sin auditar. Solo Testnet.**

Copia modificada de [stellar-experimental/one-way-channel](https://github.com/stellar-experimental/one-way-channel),
commit `25dea1b`, licencia Apache-2.0 ([LICENSE](LICENSE)). `Cargo.lock` parte del original.

## Cambios

- El constructor recibe además `operator`, `fee_bps` (0 a 1000) y `fee_recipient`; quedan fijos
  y los cubre la autorización de quien paga.
- `operator_close` y `operator_settle`: lo mismo que `close` y `settle`, autorizado por el operador.
- La comisión es `floor(acumulado × fee_bps / 10000)`; cada cierre envía la diferencia. Si no se
  puede entregar, va al cobrador. `refund` no cobra.
- Evento `Fee`, error `FeeTooHigh` y lectura de `operator`, `fee_bps`, `fee_recipient`.
- El formato del compromiso no cambia.

## Qué puede hacer el operador

Cerrar en cualquier momento, con cualquier compromiso firmado, incluido el de 0: puede perjudicar
al cobrador cobrando menos. No puede cobrar más de lo firmado ni mandar dinero a otra cuenta.

## Compilar y probar

```bash
cargo test -p channel
cargo build --release --target wasm32v1-none -p channel
```

Con Rust 1.101.0 el WASM tiene SHA-256 `a3189d09941a506dc59d282fac987645f3fc96b175521e2c8828f7a6a8faa482`.

## En Testnet

Subido el 24 dic 2026 con ese mismo hash. Los SDK, la app y la demo de esta rama ya lo usan. Para repetir la prueba:

```bash
npx tsx scripts/e2e-contrato.ts
```

| Probado con canales reales | Transacción |
|---|---|
| Subida del WASM | `94e6d13dae908294f3e8bec0881ad73829d2b52d2e390602e6b4fac5b7eaf8f1` |
| `operator_settle` parcial, comisión 2,5 % | `15966dd6eadd647d8482db84ed1e43856cd471df236da894323a1878a1faa320` |
| `operator_close` con monto que redondea | `5bade6b0a4ce116f4ee31b75778b100529868084046ea04cd8bb9eacf0912dae` |
| `close` de un extraño, rechazado | `b2a997d2e8ba3ed276904a7192f53c6a067330ad69b2f3ccda94b85805af4bf6` |
| `close` del cobrador | `fbac98a1bcdf0bad5d8e6b34703a63cfc4b9c4dfbc731fa6a19f7a515a17b6df` |
| Comisión que no se puede entregar | `f581cf6e00c58a22441a1d20ddc0bea3098441965ca1bd0cb82a646e848cb513` |
| `refund` sin comisión | `b19b0d60675b87cf6ed97da14b93452ef77b5aa39441f51b685740272036171c` |

Una comisión de 1001 se rechaza al abrir; la red responde `InvalidAction`, sin el código `FeeTooHigh`.

El WASM original publicado en Testnet (`53d78c2e…`), el que usa `main`, no se reprodujo desde este
código fuente: compilar el original dio `489f98dd…`.
