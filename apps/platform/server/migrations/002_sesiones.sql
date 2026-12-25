-- Almacén del medidor y de MPP (clave -> JSON). El estado de cada sesión vive acá.
create table kv (key text primary key, value jsonb not null);

-- Solo lo que el medidor no sabe: de quién es la sesión y cómo se llama.
create table meter_sessions (
  id text primary key,
  account_id uuid not null references accounts,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);
create index on meter_sessions (account_id, created_at desc);
