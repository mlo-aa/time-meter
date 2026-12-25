-- Nacimiento de cada wallet con passkey: datos públicos de la red, para reconectar desde otro
-- dispositivo sin indexador. No prueba nada: el navegador lo comprueba en la red y pide la passkey.
create table wallet_births (
  credential_id text primary key,
  contract_id text not null,
  birth_wasm_hash text not null,
  creation_tx_hash text not null,
  creation_ledger integer not null,
  created_at timestamptz not null default now()
);
