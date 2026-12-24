# Ejemplos

Dos integraciones del mismo SDK y el mismo `<TimeMeter />`. Solo Testnet.

| | [mentoria](mentoria/) | [equipo](equipo/) |
|---|---|---|
| Qué se cobra | tiempo con una persona | uso de un proyector |
| Tarifa | 20 USDC/h, por minuto, máximo 30 min | 12 USDC/h, cada 30 s, máximo 10 min |
| Lado del cobrador | solo escucha `onStateChange` | además corta, reactiva y recibe (`pause`, `resume`, `close`) |
| Correr | `npm run example:mentoria` → http://localhost:3001 | `npm run example:equipo` → http://localhost:3002 |

Lo propio de cada uno está en su `server.ts` y `app.tsx`. `comun/` tiene lo que no es del SDK:
la wallet con passkey, el USDC de prueba y el proxy del relayer.

Cada arranque crea un cobrador temporal y guarda el estado en memoria: al reiniciar el servidor
las sesiones anteriores se pierden, y el depósito se recupera con "Recuperar mi depósito".
