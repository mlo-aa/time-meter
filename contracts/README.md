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

Con Rust 1.101.0 el WASM tiene SHA-256 `a3189d09941a506dc59d282fac987645f3fc96b175521e2c8828f7a6a8faa482`. No se ha subido a
ninguna red.

El WASM publicado en Testnet que usa hoy el protocolo (`53d78c2e…`) no se reprodujo desde este
código fuente: compilar el original dio `489f98dd…`.
