# Prueba de punta a punta en Testnet (npm run e2e)

```

Wallet CBLNXDG5WY5RNZBKBDJCM233WW7YXGCNARJHA326HPN4HNWNMPNZPAHX con 10 USDC; cobrador GB3MXUQLPV5NAWSWMOCZ7NQVWDC3CPQXFARZBG246YLXHRFZPG3SGYV6

A. Normal: dos intervalos y terminar (dos veces)
  liquidada, cobrador 2 USDC, wallet 8. tx 24885aa7eff5bb5cf0ee3a01749d70d97a4a021bf4145640fed655827dd3d29e

B. Cero intervalos
  reembolsada completa. tx 580301e1b19b41aefded2dc39e30a82376eb46711e13a767683e41dbadc4eb87

C. Pestaña cerrada y servidor reiniciado
  pausada en 10 s, luego liquidada por 1 USDC. tx caf66021e8ec629ad125fb3e74592f8fdb68d4d06d8efa9a8db4ce54d6a78d60

D. El cobrador no cierra: close_start y refund solo con la passkey
  close_start tx c5d65edc8f6eada88a75711d18a5e723ccf795027d82281046d18cc20a469e1a; esperando 12 ledgers
  reembolso completo. tx d12cf19f62af20253c85bbc086f975f09de555170a1facc8155cef9ef7f3c1e7

OK
{
  "normal": "24885aa7eff5bb5cf0ee3a01749d70d97a4a021bf4145640fed655827dd3d29e",
  "cero": "580301e1b19b41aefded2dc39e30a82376eb46711e13a767683e41dbadc4eb87",
  "abandono": "caf66021e8ec629ad125fb3e74592f8fdb68d4d06d8efa9a8db4ce54d6a78d60",
  "closeStart": "c5d65edc8f6eada88a75711d18a5e723ccf795027d82281046d18cc20a469e1a",
  "refund": "d12cf19f62af20253c85bbc086f975f09de555170a1facc8155cef9ef7f3c1e7"
}
```
