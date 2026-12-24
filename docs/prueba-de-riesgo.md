# Prueba de riesgo (Testnet, 2026-12-24)

Reproducir: `npm run risk-test`. Passkey simulada por software; la comisión del canal la paga una cuenta propia.

```
1. Cuentas de Testnet fondeadas por Friendbot
  tx trustline operador: 1073de453dd2b0fd56be9101f10df2b4c79f768e10d6084e197e391cf4371dc9
  tx compra 25 USDC: 3c0ea2e0156988404eeecc7e98c16d25add24100585732af4e8a9c366f95702c
  tx trustline cobrador: d868ba282913a68b111c039f583605714b21495bd8e8eaca296f61193ac826b9
2. Smart wallet con passkey (software), comisiones patrocinadas
  tx crear smart wallet: a55de4087fe74d442497131044668b463d07dcd2abfe5ee8efd5d3d46b35ad1d
  wallet CDRJ7DKIHYOT7M3PIGTJGJGWTV4DPQNBSDSMBT3WARMDGIIOIBE5G5LS
  tx fondear wallet 20 USDC: f05b0d07f12a00db10c63d7c88ad868d4136cd7571a44924711ed4f0fa9b75d2
3. Desplegar canal con la smart wallet como funder
  tx desplegar y financiar canal: 157c5be9019042a3855606162d1ea41598847977961fa4ab4c41cd40be732836
4. Tres compromisos acumulados (cliente y servidor MPP)
  minuto 1: acumulado 0.3333333 USDC, aceptado
  minuto 2: acumulado 0.6666666 USDC, aceptado
  minuto 3: acumulado 1.0000000 USDC, aceptado
  firma repetida: rechazada
5. Cerrar con el compromiso guardado por el servidor
  tx cerrar canal: a85e7c969f2e139a8d0223e54f35e8a9363065e3e52b3d25a011e3b27da88269
  segundo cierre: no envía nada

Saldos USDC: cobrador 1.0000000, wallet 19.0000000, canal 0.0000000

6. Caso de 0 minutos: cerrar con un compromiso de 0
  tx fondear wallet 1 USDC: d8e4213cdda15213c2e3a4edb5b69e0d69c7edc705ce0ac34251532f6a5e2198
  tx desplegar canal (0 minutos): 240f19192abea1156b837dee42e7f3854b99172257197cf68c027c643acac53a
  tx cerrar canal en 0: c184a7b065c85254d3a6c0f9ec90d4e0002094731f1586fbbe0f590e815c9efb
  se devolvió el depósito completo

OK: la prueba de riesgo pasó.
{
  "wallet": "CDRJ7DKIHYOT7M3PIGTJGJGWTV4DPQNBSDSMBT3WARMDGIIOIBE5G5LS",
  "channelId": "CDCOUVJ4ERLK3CHOIWYC3HQCXUR5JGVRLFLIVT3JC5GAYX4JAZFH3FXK",
  "payee": "GCSAIOGBXXKZNZORNKZLT4KEL6K7UA3RSHQ32AMF2PHVFCXKDBB4JO3L",
  "txs": [
    [
      "trustline operador",
      "1073de453dd2b0fd56be9101f10df2b4c79f768e10d6084e197e391cf4371dc9"
    ],
    [
      "compra 25 USDC",
      "3c0ea2e0156988404eeecc7e98c16d25add24100585732af4e8a9c366f95702c"
    ],
    [
      "trustline cobrador",
      "d868ba282913a68b111c039f583605714b21495bd8e8eaca296f61193ac826b9"
    ],
    [
      "crear smart wallet",
      "a55de4087fe74d442497131044668b463d07dcd2abfe5ee8efd5d3d46b35ad1d"
    ],
    [
      "fondear wallet 20 USDC",
      "f05b0d07f12a00db10c63d7c88ad868d4136cd7571a44924711ed4f0fa9b75d2"
    ],
    [
      "desplegar y financiar canal",
      "157c5be9019042a3855606162d1ea41598847977961fa4ab4c41cd40be732836"
    ],
    [
      "cerrar canal",
      "a85e7c969f2e139a8d0223e54f35e8a9363065e3e52b3d25a011e3b27da88269"
    ],
    [
      "fondear wallet 1 USDC",
      "d8e4213cdda15213c2e3a4edb5b69e0d69c7edc705ce0ac34251532f6a5e2198"
    ],
    [
      "desplegar canal (0 minutos)",
      "240f19192abea1156b837dee42e7f3854b99172257197cf68c027c643acac53a"
    ],
    [
      "cerrar canal en 0",
      "c184a7b065c85254d3a6c0f9ec90d4e0002094731f1586fbbe0f590e815c9efb"
    ]
  ]
}
```
