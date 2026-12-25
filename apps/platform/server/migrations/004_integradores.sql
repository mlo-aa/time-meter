-- Sesiones creadas por API (con proyecto), montos al cerrar y avisos a integradores.
alter table meter_sessions add column project_id uuid references projects on delete cascade;
alter table meter_sessions add column last_state text not null default 'created';
alter table meter_sessions add column gross bigint;
alter table meter_sessions add column fee bigint;
alter table meter_sessions add column ended_at timestamptz;
create index on meter_sessions (project_id, created_at);
create index on meter_sessions (last_state) where last_state not in ('settled', 'refunded', 'expired');

alter table projects add column webhook_url text;
alter table projects add column webhook_secret jsonb;

-- Un aviso y el estado de su entrega. next_attempt_at nulo: entregado o sin más reintentos.
create table webhook_events (
  id text primary key,
  project_id uuid not null references projects on delete cascade,
  session_id text not null,
  type text not null,
  payload text not null,
  created_at timestamptz not null default now(),
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  delivered_at timestamptz,
  last_status integer,
  last_error text
);
create index on webhook_events (project_id, created_at desc);
create index on webhook_events (next_attempt_at) where next_attempt_at is not null;
