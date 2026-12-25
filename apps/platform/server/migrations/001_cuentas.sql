create table accounts (
  id uuid primary key default gen_random_uuid(),
  address text not null unique,
  kind text not null check (kind in ('passkey', 'wallet')),
  created_at timestamptz not null default now()
);

create table auth_challenges (
  id text primary key,
  address text not null,
  value text not null,
  expires_at timestamptz not null
);

create table web_sessions (
  token_hash text primary key,
  account_id uuid not null references accounts on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts,
  name text not null check (char_length(name) between 1 and 80),
  payee text not null,
  created_at timestamptz not null default now()
);
create index on projects (account_id);

create table api_keys (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  prefix text not null,
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index on api_keys (project_id);

-- Registro de auditoría: solo se agrega. Sin llave foránea, para que sobreviva a la cuenta.
create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  account_id uuid,
  action text not null,
  target text,
  ip text
);
create function audit_log_inmutable() returns trigger language plpgsql as $$
begin
  raise exception 'audit_log solo admite inserciones';
end $$;
create trigger audit_log_sin_cambios before update or delete or truncate on audit_log
  for each statement execute function audit_log_inmutable();
