-- tero.bot — schema
-- Run in Supabase SQL editor (or via supabase CLI) on a fresh project.

-- Roles enum
--
-- WIK-74: `limpieza` quedó DEPRECADO y unificado en `mantenimiento`. El valor
-- sigue presente en el enum porque Postgres no permite removerlo sin
-- recrear todas las columnas que lo usan; en cambio, hay un CHECK
-- constraint en `profiles` que bloquea nuevas escrituras del valor viejo
-- (ver más abajo). Los profiles existentes con role=limpieza fueron
-- migrados a mantenimiento.
do $$ begin
  create type user_role as enum ('admin', 'gestor', 'limpieza', 'mantenimiento');
exception when duplicate_object then null; end $$;

-- WIK-310: rol `guest` — usuario sin acceso al dashboard (sin password
-- usable) que sólo interactúa con el bot de WhatsApp (comandos `ambientes`
-- y `ayuda`). `add value if not exists` es idempotente. Importante: NO usar
-- el literal 'guest' en ningún statement del schema (RLS policies,
-- constraints) — Postgres prohíbe usar un valor de enum recién agregado en
-- la MISMA transacción que el `ADD VALUE`, y `db-apply` corre todo el
-- archivo en un único BEGIN/COMMIT. El gating del rol guest vive en el
-- código de la app (service-role client, que bypassea RLS), no en SQL.
alter type user_role add value if not exists 'guest';
alter type public.user_role add value if not exists 'proveedor';

do $$ begin
  create type reservation_source as enum ('airbnb', 'booking', 'manual');
exception when duplicate_object then null; end $$;

do $$ begin
  create type task_kind as enum ('limpieza', 'mantenimiento', 'insumos', 'otro');
exception when duplicate_object then null; end $$;

do $$ begin
  create type task_status as enum ('pending', 'in_progress', 'done');
exception when duplicate_object then null; end $$;

-- Profiles (extends auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text,
  role user_role not null default 'gestor',
  whatsapp text,
  created_at timestamptz not null default now()
);

-- WIK-74: bloquea el valor 'limpieza' (deprecado, unificado en mantenimiento).
alter table public.profiles
  drop constraint if exists profiles_role_not_limpieza;
alter table public.profiles
  add constraint profiles_role_not_limpieza
  check (role::text <> 'limpieza');

-- WIK-151: idioma preferido del usuario. Controla:
--   - UI del dashboard (next-intl resuelve este valor en cada request)
--   - mensajes WhatsApp dirigidos a este usuario (commands.ts +
--     templates dinámicas por language code)
-- Default 'en' (consistente con el default de la app). Si tu browser
-- está en español al login, el server action de set-language lo
-- cambia automáticamente a 'es'.
alter table public.profiles
  add column if not exists language text not null default 'en';
alter table public.profiles
  drop constraint if exists profiles_language_supported;
alter table public.profiles
  add constraint profiles_language_supported
  check (language in ('en', 'es'));

-- ────────────────────────────────────────────────────────────────────────
-- WIK-285: tero_ops_bot — bot de Telegram de OPERACIÓN (multi-usuario).
-- Distinto del bot de dev privado (WIK-97, un solo admin chat_id). Este es
-- para que admin/gestor operen las casas desde Telegram (alarmas, reportes,
-- tareas), incluso en grupos. Mapeamos cada profile a su chat_id de Telegram
-- para autorizar por ROL (no por un único chat_id hardcodeado).
alter table public.profiles
  add column if not exists telegram_chat_id bigint;
-- Preserve delivery for existing linked profiles; new links opt in via Users.
alter table public.profiles add column if not exists telegram_alerts boolean not null default true;
alter table public.profiles alter column telegram_alerts set default false;
alter table public.profiles
  drop constraint if exists profiles_telegram_chat_id_unique;
alter table public.profiles
  add constraint profiles_telegram_chat_id_unique unique (telegram_chat_id);

-- IMPORTANT: do NOT read `role` from raw_user_meta_data here. That field is
-- attacker-controlled at signup time (Supabase's public signup endpoint accepts
-- arbitrary metadata with only the anon key). Allowing it would let anyone
-- self-register as 'admin'. Roles are always assigned by an admin server action
-- via the service-role client AFTER the auth user is created — see
-- src/app/admin/users/actions.ts.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', null),
    'gestor'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Properties
create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  airbnb_ical_url text,
  booking_ical_url text,
  currency text not null default 'UYU' check (currency ~ '^[A-Z]{3}$'),
  tariff_per_kwh numeric,
  created_at timestamptz not null default now()
);

-- Backfill columns for projects that had `properties` from before WIK-41:
alter table public.properties
  add column if not exists currency text not null default 'UYU'
    check (currency ~ '^[A-Z]{3}$'),
  add column if not exists tariff_per_kwh numeric;

-- ─── Plano de la casa (WIK: floor plan en la pagina de property) ───
-- URL publica (bucket property-thumbnails) del plano recortado de la casa.
alter table public.properties
  add column if not exists floor_plan_url text;

-- Reservations
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  guest_name text,
  guest_phone text,
  check_in date not null,
  check_out date not null,
  source reservation_source not null default 'manual',
  external_id text,
  notes text,
  created_at timestamptz not null default now(),
  unique (source, external_id)
);

create index if not exists reservations_check_in_idx on public.reservations(check_in);
create index if not exists reservations_check_out_idx on public.reservations(check_out);

-- Tasks (cleaning, maintenance, supplies)
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  kind task_kind not null,
  status task_status not null default 'pending',
  title text not null,
  description text,
  assigned_to uuid references public.profiles(id) on delete set null,
  reported_by uuid references public.profiles(id) on delete set null,
  due_date date,
  created_at timestamptz not null default now()
);

create index if not exists tasks_property_idx on public.tasks(property_id);
create index if not exists tasks_assigned_idx on public.tasks(assigned_to);

-- Helper: current user's role
create or replace function public.current_role()
returns user_role
language sql stable security definer set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.properties enable row level security;
alter table public.reservations enable row level security;
alter table public.tasks enable row level security;

-- profiles
drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read on public.profiles
  for select using (auth.uid() = id or public.current_role() = 'admin');

drop policy if exists profiles_admin_write on public.profiles;
create policy profiles_admin_write on public.profiles
  for all using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

-- properties: admin/gestor read+write. Limpieza/mantenimiento don't read
-- properties directly (avoids leaking iCal URLs); they get property name via
-- the tasks they're assigned to (denormalized when needed).
drop policy if exists properties_read on public.properties;
create policy properties_read on public.properties
  for select using (public.current_role() in ('admin', 'gestor'));

drop policy if exists properties_write on public.properties;
create policy properties_write on public.properties
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- ─── Staff agenda reservation privacy ───
-- Staff receives only the scoped operational projection from the server.
drop policy if exists reservations_read on public.reservations;
create policy reservations_read on public.reservations
  for select using (public.current_role() in ('admin', 'gestor'));

-- ─── Reservation writes and task policies ───
drop policy if exists reservations_write on public.reservations;
create policy reservations_write on public.reservations
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- tasks: admin/gestor full; limpieza/mantenimiento can read+update tasks assigned to them
drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks
  for select using (
    public.current_role() in ('admin', 'gestor')
    or assigned_to = auth.uid()
    or reported_by = auth.uid()
  );

drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks
  for insert with check (
    public.current_role() in ('admin', 'gestor')
    or reported_by = auth.uid()
  );

drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks
  for update using (
    public.current_role() in ('admin', 'gestor') or assigned_to = auth.uid()
  );

drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks
  for delete using (public.current_role() = 'admin');

-- ────────────────────────────────────────────────────────────────────────
-- WhatsApp persistence (added 2026-05-01). The webhook at /api/whatsapp
-- writes here using the service-role client (bypasses RLS); reading is
-- restricted to admin/gestor.

create table if not exists public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  phone_number text not null unique,
  display_name text,
  audience text not null default 'unknown'
    check (audience in ('guest', 'staff', 'unknown')),
  profile_id uuid references public.profiles(id) on delete set null,
  last_message_at timestamptz,
  last_message_text text,
  last_message_direction text
    check (last_message_direction in ('inbound', 'outbound')),
  unread_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists whatsapp_conversations_last_message_idx
  on public.whatsapp_conversations(last_message_at desc nulls last);

create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.whatsapp_conversations(id)
    on delete cascade,
  external_id text unique,
  direction text not null check (direction in ('inbound', 'outbound')),
  type text not null default 'text',
  body text,
  media_url text,
  template_name text,
  status text,
  raw jsonb,
  sent_at timestamptz not null default now()
);

create index if not exists whatsapp_messages_conversation_idx
  on public.whatsapp_messages(conversation_id, sent_at desc);

alter table public.whatsapp_conversations enable row level security;
alter table public.whatsapp_messages enable row level security;

drop policy if exists whatsapp_conversations_read on public.whatsapp_conversations;
create policy whatsapp_conversations_read on public.whatsapp_conversations
  for select using (public.current_role() in ('admin', 'gestor'));

drop policy if exists whatsapp_conversations_write on public.whatsapp_conversations;
create policy whatsapp_conversations_write on public.whatsapp_conversations
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

drop policy if exists whatsapp_messages_read on public.whatsapp_messages;
create policy whatsapp_messages_read on public.whatsapp_messages
  for select using (public.current_role() in ('admin', 'gestor'));

drop policy if exists whatsapp_messages_write on public.whatsapp_messages;
create policy whatsapp_messages_write on public.whatsapp_messages
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- ────────────────────────────────────────────────────────────────────────
-- Property ↔ Tuya device mapping (added 2026-05-07). Lets us know which
-- physical device serves which property — e.g. "Puerta Principal" lock is
-- the primary lock for property "Casa A". One Tuya device belongs to
-- at most one property; a property can have many devices of different
-- kinds, but only one primary per kind.

create table if not exists public.property_devices (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  tuya_device_id text not null unique,
  tuya_device_name text,
  device_kind text not null check (
    device_kind in ('lock', 'thermostat', 'light', 'switch', 'camera', 'other')
  ),
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists property_devices_property_idx
  on public.property_devices(property_id);
create index if not exists property_devices_kind_idx
  on public.property_devices(device_kind);

-- Only one primary device per (property, kind).
create unique index if not exists property_devices_primary_idx
  on public.property_devices(property_id, device_kind)
  where is_primary;

-- ─── Calibración de medidor vs factura (WIK-343) ───
-- Algunos breakers Tuya reportan un consumo que no coincide con el medidor
-- de la distribuidora (ej. 14 de Julio: el breaker mide ~2.6x de más vs
-- EDENOR). `calibration_factor` es un multiplicador aplicado al consumo Tuya
-- crudo para llevarlo a valores reales:  kWh_real = kWh_tuya * factor.
-- Default 1.0 = sin calibración. Para 14 de Julio se setea ~0.3846 (1/2.6).
alter table public.property_devices
  add column if not exists calibration_factor numeric not null default 1.0
    check (calibration_factor > 0);

alter table public.property_devices enable row level security;

drop policy if exists property_devices_read on public.property_devices;
create policy property_devices_read on public.property_devices
  for select using (public.current_role() in ('admin', 'gestor'));

drop policy if exists property_devices_write on public.property_devices;
create policy property_devices_write on public.property_devices
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- ────────────────────────────────────────────────────────────────────────
-- Lock temp passwords (added 2026-05-07). Tuya doesn't expose a GET
-- endpoint to list offline temp passwords on a lock — we have to keep
-- our own ledger. Each row records what we created via Tuya so we can
-- show active codes, link them to reservations, and revoke them later.

create table if not exists public.lock_passwords (
  id uuid primary key default gen_random_uuid(),
  property_device_id uuid not null
    references public.property_devices(id) on delete cascade,
  reservation_id uuid references public.reservations(id) on delete set null,
  name text not null,
  password text not null,
  tuya_password_id text not null,
  effective_time timestamptz not null,
  invalid_time timestamptz not null,
  status text not null default 'active'
    check (status in ('active', 'revoked', 'expired')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists lock_passwords_device_idx
  on public.lock_passwords(property_device_id);
create index if not exists lock_passwords_reservation_idx
  on public.lock_passwords(reservation_id);
create index if not exists lock_passwords_status_idx
  on public.lock_passwords(status, invalid_time);

alter table public.lock_passwords enable row level security;

drop policy if exists lock_passwords_read on public.lock_passwords;
create policy lock_passwords_read on public.lock_passwords
  for select using (public.current_role() in ('admin', 'gestor'));

drop policy if exists lock_passwords_write on public.lock_passwords;
create policy lock_passwords_write on public.lock_passwords
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- ────────────────────────────────────────────────────────────────────────
-- Energy snapshots (added 2026-05-07). Hourly captures of each property
-- device's instantaneous reading + cumulative kWh. Lets us compute real
-- daily/weekly consumption (not just projections from current power).

create table if not exists public.energy_snapshots (
  id uuid primary key default gen_random_uuid(),
  property_device_id uuid not null
    references public.property_devices(id) on delete cascade,
  power_w numeric,
  total_energy_kwh numeric,
  voltage_v numeric,
  current_a numeric,
  taken_at timestamptz not null default now()
);

create index if not exists energy_snapshots_device_taken_idx
  on public.energy_snapshots(property_device_id, taken_at desc);

-- Idempotency: at most one snapshot per device per hour.
-- date_trunc on timestamptz is NOT marked IMMUTABLE in modern Postgres
-- (because it depends on session timezone). Pinning to UTC explicitly
-- via `timezone('UTC', taken_at)` makes the expression deterministic
-- and indexable. Otherwise the CREATE INDEX fails with 42P17.
create unique index if not exists energy_snapshots_unique_hourly
  on public.energy_snapshots(
    property_device_id,
    (date_trunc('hour', timezone('UTC', taken_at)))
  );

alter table public.energy_snapshots enable row level security;

drop policy if exists energy_snapshots_read on public.energy_snapshots;
create policy energy_snapshots_read on public.energy_snapshots
  for select using (public.current_role() in ('admin', 'gestor'));

drop policy if exists energy_snapshots_write on public.energy_snapshots;
create policy energy_snapshots_write on public.energy_snapshots
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- ────────────────────────────────────────────────────────────────────────
-- Airbnb inbound email enrichment (added 2026-05-12). The iCal feed only
-- gives dates + a reservation code (HM…); confirmation emails carry the
-- rest (guest name, count, payout). A Postmark Inbound webhook at
-- /api/inbound/airbnb parses these and writes into the columns below.

do $$ begin
  create type reservation_status as enum ('confirmed','cancelled','altered');
exception when duplicate_object then null; end $$;

alter table public.reservations
  add column if not exists reservation_code text,
  add column if not exists guest_count int,
  add column if not exists payout_amount numeric,
  add column if not exists payout_currency text
    check (payout_currency is null or payout_currency ~ '^[A-Z]{3}$'),
  add column if not exists guest_message text,
  add column if not exists status reservation_status not null default 'confirmed';

create index if not exists reservations_code_idx
  on public.reservations(reservation_code);

-- Raw inbound payload retention for debug + replay. Purged at 30 days by
-- /api/cron/inbound-purge so we don't accumulate PII.
create table if not exists public.airbnb_inbound_emails (
  id uuid primary key default gen_random_uuid(),
  message_id text unique,
  reservation_id uuid references public.reservations(id) on delete set null,
  parsed_kind text,
  parsed jsonb,
  raw jsonb,
  received_at timestamptz not null default now()
);

create index if not exists airbnb_inbound_emails_received_at_idx
  on public.airbnb_inbound_emails(received_at desc);

alter table public.airbnb_inbound_emails enable row level security;

drop policy if exists airbnb_inbound_emails_admin_read
  on public.airbnb_inbound_emails;
create policy airbnb_inbound_emails_admin_read
  on public.airbnb_inbound_emails
  for select using (public.current_role() in ('admin','gestor'));

-- No write policy: only the service-role client (route handler) writes here.

-- ────────────────────────────────────────────────────────────────────────
-- Airbnb listing matching + guest photo (added 2026-05-12 follow-up).
-- Lets the inbound email parser match a reservation to a property by the
-- numeric Airbnb listing id (more stable than fuzzy-matching the display
-- name), and lets us render the guest's Airbnb profile photo on the
-- reservation detail page.

alter table public.properties
  add column if not exists airbnb_listing_id text;

create index if not exists properties_airbnb_listing_id_idx
  on public.properties(airbnb_listing_id);

alter table public.reservations
  add column if not exists guest_photo_url text;

-- ────────────────────────────────────────────────────────────────────────
-- Richer Airbnb reservation data (added 2026-05-12 second follow-up).
-- Lets the dashboard render guest verification status, location, the full
-- adult/child/infant breakdown, and the check-in / check-out times that
-- Airbnb advertises (which the admin can override if the guest arranged
-- a different schedule).

alter table public.reservations
  add column if not exists guest_identity_verified boolean,
  add column if not exists guest_location text,
  add column if not exists guest_adults int,
  add column if not exists guest_children int,
  add column if not exists guest_infants int,
  add column if not exists check_in_time text
    check (check_in_time is null or check_in_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  add column if not exists check_out_time text
    check (check_out_time is null or check_out_time ~ '^[0-2][0-9]:[0-5][0-9]$');

-- ────────────────────────────────────────────────────────────────────────
-- Utility bills (WIK-62, added 2026-05-14). Forward facturas de luz/agua/
-- internet/alarma a bills@<inbound-domain> → Postmark inbound
-- → /api/inbound (router) → /api/inbound/bills (handler). El parser hace
-- best-effort por proveedor (UTE/OSE/Antel/Prosegur/Edenor/AySA/Telecentro)
-- y deja el resto editable manual en /bills.

do $$ begin
  create type utility_type as enum (
    'luz', 'agua', 'internet', 'alarma', 'otro'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type bill_status as enum (
    'pending', 'paid', 'overdue', 'cancelled'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.bill_inbound_emails (
  id uuid primary key default gen_random_uuid(),
  message_id text unique,
  parsed_kind text,         -- 'matched' | 'partial' | 'unknown'
  provider_hint text,       -- detectado por sender domain (ute, ose, antel, ...)
  utility_type_hint text,
  property_hint uuid references public.properties(id) on delete set null,
  parsed jsonb,
  raw jsonb,
  attachment_paths jsonb,   -- ["bills/<uuid>/factura.pdf", ...] en Storage
  /** Texto crudo extraído de los PDFs adjuntos (concatenado), para
   *  iterar regex landmarks contra samples reales sin tener que
   *  descargar los PDFs uno por uno. Nullable porque rows viejas
   *  no lo tienen. */
  pdf_text_extract text,
  received_at timestamptz not null default now()
);

alter table public.bill_inbound_emails
  add column if not exists pdf_text_extract text;

create index if not exists bill_inbound_emails_received_at_idx
  on public.bill_inbound_emails(received_at desc);

create table if not exists public.utility_bills (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  utility_type utility_type not null,
  provider text not null,        -- 'UTE', 'OSE', 'Antel', 'Prosegur', 'Edenor', 'AySA', 'Telecentro', 'Otro'
  amount numeric,                -- nullable hasta que se complete manual
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  period_from date,
  period_to date,
  issue_date date,
  due_date date,
  paid_at date,
  status bill_status not null default 'pending',
  kwh_billed numeric,            -- solo aplica a luz
  m3_billed numeric,             -- solo aplica a agua
  account_number text,           -- nº de cuenta / contrato del proveedor
  invoice_number text,           -- nº de factura
  inbound_email_id uuid references public.bill_inbound_emails(id) on delete set null,
  pdf_path text,                 -- path en Storage (bucket 'bill-attachments')
  document_hash text,            -- SHA-256 del PDF para deduplicación por propiedad
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.utility_bills
  add column if not exists document_hash text;

create index if not exists utility_bills_property_idx
  on public.utility_bills(property_id, period_to desc nulls last);
create index if not exists utility_bills_type_idx
  on public.utility_bills(utility_type);
create index if not exists utility_bills_status_idx
  on public.utility_bills(status, due_date);

-- ─── Bills: duplicate protection (WIK-351) ────────────────────────────────
-- A provider may send the same invoice more than once with a different email
-- MessageID. Keep the database as the final guard (the inbound handler also
-- merges these rows before inserting) so concurrent webhook deliveries and
-- manual reprocessing cannot create duplicate bills.
drop index if exists public.utility_bills_document_hash_uidx;
create unique index utility_bills_document_hash_uidx
  on public.utility_bills(property_id, document_hash)
  where document_hash is not null;

create unique index if not exists utility_bills_invoice_identity_uidx
  on public.utility_bills(property_id, provider, invoice_number)
  where invoice_number is not null and btrim(invoice_number) <> '';

-- A single property can have multiple UTE accounts, each with the same
-- billing period. Account is therefore part of the period identity whenever
-- the parser managed to extract it.
create unique index if not exists utility_bills_period_account_identity_uidx
  on public.utility_bills(property_id, provider, account_number, period_to)
  where period_to is not null and account_number is not null;

create unique index if not exists utility_bills_period_no_account_identity_uidx
  on public.utility_bills(property_id, provider, period_to)
  where period_to is not null and account_number is null;

create unique index if not exists utility_bills_fallback_identity_uidx
  on public.utility_bills(
    property_id,
    provider,
    utility_type,
    coalesce(currency, ''),
    amount,
    coalesce(account_number, ''),
    coalesce(issue_date, due_date)
  )
  where invoice_number is null
    and period_to is null
    and amount is not null
    and coalesce(issue_date, due_date) is not null;

create or replace function public.utility_bills_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists utility_bills_updated_at_trg on public.utility_bills;
create trigger utility_bills_updated_at_trg
  before update on public.utility_bills
  for each row execute function public.utility_bills_set_updated_at();

alter table public.bill_inbound_emails enable row level security;
alter table public.utility_bills enable row level security;

drop policy if exists bill_inbound_emails_admin_read on public.bill_inbound_emails;
create policy bill_inbound_emails_admin_read on public.bill_inbound_emails
  for select using (public.current_role() in ('admin', 'gestor'));

drop policy if exists utility_bills_read on public.utility_bills;
create policy utility_bills_read on public.utility_bills
  for select using (public.current_role() in ('admin', 'gestor'));

drop policy if exists utility_bills_write on public.utility_bills;
create policy utility_bills_write on public.utility_bills
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- Storage bucket para adjuntos (PDFs). Crear manualmente en Supabase
-- Studio si esta línea falla (versiones viejas no exponen storage.buckets
-- desde SQL editor):
insert into storage.buckets (id, name, public)
values ('bill-attachments', 'bill-attachments', false)
on conflict (id) do nothing;

-- Solo admin/gestor pueden bajar adjuntos.
drop policy if exists bill_attachments_read on storage.objects;
create policy bill_attachments_read on storage.objects
  for select using (
    bucket_id = 'bill-attachments'
    and public.current_role() in ('admin', 'gestor')
  );

-- ────────────────────────────────────────────────────────────────────────
-- Provider account mapping (WIK-65). Cuando hay múltiples propiedades con
-- la misma currency (5 propiedades UYU, p. ej.), no podemos desambiguar
-- la propiedad por currency sola. Cada proveedor da un número de cuenta /
-- cliente único por propiedad — mapeamos provider → account_number aquí,
-- y el inbound handler lo consulta para asignar la factura a la propiedad
-- correcta. Forma: {"UTE": "4131911000", "OSE": "12345", ...}.
alter table public.properties
  add column if not exists provider_accounts jsonb not null default '{}'::jsonb;

create index if not exists properties_provider_accounts_idx
  on public.properties using gin (provider_accounts);

-- ────────────────────────────────────────────────────────────────────────
-- Property sort order (WIK-64). Permite al admin reordenar manualmente
-- las propiedades en /admin/properties. Default 0; al insertar via UI
-- se asigna max(sort_order)+1 para que las nuevas queden al final.
alter table public.properties
  add column if not exists sort_order int not null default 0;

-- ────────────────────────────────────────────────────────────────────────
-- WIK-82: Sensores Tuya T/H por ambiente + histórico + alarmas.
--
-- Esquema mínimo para el feature de sensores de temperatura/humedad.
-- Mirror del patrón de energy_snapshots (Fase 1 del WIK-82):
--
--   - rooms: ambientes por propiedad (sembrados desde Tuya rooms,
--     editables manualmente desde admin).
--   - property_devices.room_id: opcional, vincula un device a un room.
--   - sensor_snapshots: capturas horarias de T/H/battery.
--   - alarm_rules: thresholds configurables (scope property/room/device).
--   - alarm_events: incidencias firing/resolved.
--
-- También se extiende el check constraint de property_devices.device_kind
-- para incluir 'sensor' y 'breaker' (este último era category implícita
-- pero nunca estaba en el enum).

-- Permitir kind='sensor' y 'breaker' en property_devices.
alter table public.property_devices
  drop constraint if exists property_devices_device_kind_check;
alter table public.property_devices
  add constraint property_devices_device_kind_check
  check (device_kind in (
    'lock', 'thermostat', 'light', 'switch',
    'camera', 'sensor', 'breaker', 'other'
  ));

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  name text not null,
  tuya_room_id text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (property_id, name)
);
create index if not exists rooms_property_idx on public.rooms(property_id);

alter table public.property_devices
  add column if not exists room_id uuid references public.rooms(id) on delete set null;
create index if not exists property_devices_room_idx
  on public.property_devices(room_id);

-- ─── Posicion del device sobre el plano (WIK: floor plan pins) ───
-- pin_x / pin_y en % (0-100) del ancho/alto del plano. Null = no se dibuja.
alter table public.property_devices
  add column if not exists pin_x numeric,
  add column if not exists pin_y numeric;

create table if not exists public.sensor_snapshots (
  id uuid primary key default gen_random_uuid(),
  property_device_id uuid not null references public.property_devices(id) on delete cascade,
  taken_at timestamptz not null default now(),
  temperature_c numeric(5,2),
  humidity_pct numeric(5,2),
  battery_pct int,
  raw_dps jsonb,
  unique (property_device_id, taken_at)
);
create index if not exists sensor_snapshots_device_time_idx
  on public.sensor_snapshots(property_device_id, taken_at desc);

create table if not exists public.alarm_rules (
  id uuid primary key default gen_random_uuid(),
  -- Scope: alguno de los 3 (validado en app code).
  property_id uuid references public.properties(id) on delete cascade,
  room_id uuid references public.rooms(id) on delete cascade,
  property_device_id uuid references public.property_devices(id) on delete cascade,
  -- WIK-280: 'power_outage' detecta corte de luz por el estado online de
  -- los breakers (dlq). Para ese tipo, operator/threshold no aplican (null).
  metric text not null check (metric in ('temperature_c', 'humidity_pct', 'power_outage')),
  operator text check (operator is null or operator in ('gt', 'lt')),
  threshold numeric(5,2),
  debounce_minutes int not null default 15,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.alarm_events (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid not null references public.alarm_rules(id) on delete cascade,
  property_device_id uuid not null references public.property_devices(id) on delete cascade,
  fired_at timestamptz not null,
  resolved_at timestamptz,
  -- WIK-280: nullable — los eventos de corte de luz no tienen un valor
  -- numérico de trigger (es estado online/offline, no una métrica).
  trigger_value numeric(5,2),
  notified_via_whatsapp boolean not null default false
);
create index if not exists alarm_events_active_idx
  on public.alarm_events(resolved_at) where resolved_at is null;

-- WIK-280: migración para DBs existentes (las tablas ya existen, el
-- `create table if not exists` de arriba no las altera). Relaja
-- operator/threshold/trigger_value a nullable y agrega 'power_outage'
-- al CHECK de metric.
alter table public.alarm_rules
  drop constraint if exists alarm_rules_metric_check;
alter table public.alarm_rules
  add constraint alarm_rules_metric_check
  check (metric in ('temperature_c', 'humidity_pct', 'power_outage'));
alter table public.alarm_rules
  drop constraint if exists alarm_rules_operator_check;
alter table public.alarm_rules
  add constraint alarm_rules_operator_check
  check (operator is null or operator in ('gt', 'lt'));
alter table public.alarm_rules alter column operator drop not null;
alter table public.alarm_rules alter column threshold drop not null;
alter table public.alarm_events alter column trigger_value drop not null;

-- RLS: lectura admin/gestor/mantenimiento; escritura admin/gestor.
alter table public.rooms enable row level security;
alter table public.sensor_snapshots enable row level security;
alter table public.alarm_rules enable row level security;
alter table public.alarm_events enable row level security;

drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select
  using (public.current_role() in ('admin', 'gestor', 'mantenimiento'));
drop policy if exists rooms_write on public.rooms;
create policy rooms_write on public.rooms for all
  using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

drop policy if exists sensor_snapshots_read on public.sensor_snapshots;
create policy sensor_snapshots_read on public.sensor_snapshots for select
  using (public.current_role() in ('admin', 'gestor', 'mantenimiento'));

drop policy if exists alarm_rules_read on public.alarm_rules;
create policy alarm_rules_read on public.alarm_rules for select
  using (public.current_role() in ('admin', 'gestor', 'mantenimiento'));
drop policy if exists alarm_rules_write on public.alarm_rules;
create policy alarm_rules_write on public.alarm_rules for all
  using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

drop policy if exists alarm_events_read on public.alarm_events;
create policy alarm_events_read on public.alarm_events for select
  using (public.current_role() in ('admin', 'gestor', 'mantenimiento'));

-- ────────────────────────────────────────────────────────────────────────
-- WIK-275: destinatarios por regla de alarma.
--
-- Hasta ahora una alarma notificaba a TODOS los admin/gestor con whatsapp.
-- Ahora cada regla puede tener una lista explícita de profiles asignados
-- (checkbox group en el dialog de la regla). Si una regla NO tiene filas
-- acá (reglas legacy o sin asignar), notify.ts cae al comportamiento
-- anterior: todos los admin/gestor con whatsapp.

create table if not exists public.alarm_rule_recipients (
  rule_id uuid not null references public.alarm_rules(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (rule_id, profile_id)
);
create index if not exists alarm_rule_recipients_rule_idx
  on public.alarm_rule_recipients(rule_id);

alter table public.alarm_rule_recipients enable row level security;
drop policy if exists alarm_rule_recipients_read on public.alarm_rule_recipients;
create policy alarm_rule_recipients_read on public.alarm_rule_recipients for select
  using (public.current_role() in ('admin', 'gestor', 'mantenimiento'));
drop policy if exists alarm_rule_recipients_write on public.alarm_rule_recipients;
create policy alarm_rule_recipients_write on public.alarm_rule_recipients for all
  using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- ────────────────────────────────────────────────────────────────────────
-- WIK-94: scope por property para roles gestor / mantenimiento.
--
-- Admin tiene acceso global (no se mete en esta tabla — la lógica en
-- el código TS asume "sin filas = admin scope = todas las properties").
-- Gestor / mantenimiento solo ven/manejan las properties que un admin
-- les asigna en esta tabla.
--
-- El filtro se aplica en lib/auth/scope.ts:getAllowedPropertyIds y se
-- inyecta en cada query relevante con `.in("property_id", allowedIds)`.

create table if not exists public.profile_properties (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, property_id)
);
create index if not exists profile_properties_profile_idx
  on public.profile_properties(profile_id);
create index if not exists profile_properties_property_idx
  on public.profile_properties(property_id);

alter table public.profile_properties enable row level security;

-- Lectura: admin/gestor/mantenimiento (la app filtra por profile_id).
drop policy if exists profile_properties_read on public.profile_properties;
create policy profile_properties_read on public.profile_properties for select
  using (public.current_role() in ('admin', 'gestor', 'mantenimiento'));

-- Escritura: solo admin asigna scopes.
drop policy if exists profile_properties_write on public.profile_properties;
create policy profile_properties_write on public.profile_properties for all
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

-- ────────────────────────────────────────────────────────────────────────
-- WIK-95: overrides manuales home Tuya → property.
--
-- Por default, el sync de /api/admin/tuya/sync-rooms matchea cada home
-- de Smart Life con una property por nombre (substring case-insensitive).
-- Funciona cuando hay 1 home Tuya = 1 property con nombres consistentes.
--
-- Cuando NO matchea (ej. un home de Smart Life que agrupa devices de
-- varias casas físicas), el admin define un override manual acá.
--   - property_id set → ese home mapea explícitamente a esa property.
--   - property_id null → "ignorar este home" (skip silencioso, sin
--     warning en el sync).

create table if not exists public.tuya_home_overrides (
  tuya_home_id text primary key,
  property_id uuid references public.properties(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tuya_home_overrides_property_idx
  on public.tuya_home_overrides(property_id);

alter table public.tuya_home_overrides enable row level security;

drop policy if exists tuya_home_overrides_read on public.tuya_home_overrides;
create policy tuya_home_overrides_read on public.tuya_home_overrides for select
  using (public.current_role() in ('admin', 'gestor'));

drop policy if exists tuya_home_overrides_write on public.tuya_home_overrides;
create policy tuya_home_overrides_write on public.tuya_home_overrides for all
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

-- ─── WhatsApp alarm reminders (WIK-124) ────────────────────────────────
--
-- El cron `/api/cron/alarm-reminders` (cada 15min en Vercel Pro) busca
-- tasks y reservations que tienen `alarm_hours_before` seteado, y manda
-- un WhatsApp con el template `task_reminder` / `reservation_checkin_reminder`
-- aproximadamente esa cantidad de horas antes del vencimiento. La tabla
-- `alarm_notifications_sent` evita que se mande 2 veces para el mismo
-- ítem (idempotencia entre runs del cron + entre reruns manuales).

alter table public.tasks
  add column if not exists due_time time,
  add column if not exists alarm_hours_before int;
-- Sanity: si hay alarma configurada debe haber due_date. (No exigimos
-- due_time porque podés alarma "el día antes" sin hora específica — el
-- cron usa medianoche local como fallback.)
do $$ begin
  alter table public.tasks
    add constraint tasks_alarm_requires_due_date
    check (alarm_hours_before is null or due_date is not null);
exception when duplicate_object then null; end $$;

alter table public.reservations
  add column if not exists alarm_hours_before int;

-- Polymorphic: exactamente UNA de las dos columnas no-null. El unique
-- por columna garantiza que cada task/reserva solo dispara una alarma.
create table if not exists public.alarm_notifications_sent (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks(id) on delete cascade,
  reservation_id uuid references public.reservations(id) on delete cascade,
  whatsapp_template text not null,
  sent_at timestamptz not null default now(),
  -- Snapshot del número al que se mandó — útil para auditar y para
  -- detectar casos donde el assignee cambió después de mandado.
  sent_to_phone text,
  constraint alarm_notifications_one_target check (
    (task_id is not null)::int + (reservation_id is not null)::int = 1
  )
);
create unique index if not exists alarm_notifications_task_unique
  on public.alarm_notifications_sent(task_id)
  where task_id is not null;
create unique index if not exists alarm_notifications_reservation_unique
  on public.alarm_notifications_sent(reservation_id)
  where reservation_id is not null;
create index if not exists alarm_notifications_sent_at_idx
  on public.alarm_notifications_sent(sent_at desc);

alter table public.alarm_notifications_sent enable row level security;
drop policy if exists alarm_notifications_admin_read
  on public.alarm_notifications_sent;
create policy alarm_notifications_admin_read
  on public.alarm_notifications_sent
  for select using (public.current_role() in ('admin', 'gestor'));
-- Write solo via service-role (el cron). Sin policy de insert para
-- otros roles → bloqueado por RLS default-deny.

-- ─── Pre-checkin climate conditioning (WIK-125) ────────────────────────
--
-- El cron `/api/cron/pre-checkin-conditioning` (cada 15min) detecta
-- check-ins próximos en una ventana T-2h, lee la temperatura promedio
-- actual de la property via sensor_snapshots, compara con el target
-- range configurado, y manda alerta WhatsApp al gestor con buttons
-- Quick Reply (SI / NO). Si el gestor acepta, el bot dispara la
-- Tuya scene configurada (cool_scene_id o heat_scene_id).
--
-- Quiet hours: el cron evita mandar entre 22:00 y 08:00 hora UY (UTC-3).

alter table public.properties
  add column if not exists target_temp_min_c numeric default 20,
  add column if not exists target_temp_max_c numeric default 25,
  -- Tuya scene IDs (de tap-to-run scenes). Vacío en cualquiera de los
  -- dos = la property no puede auto-acondicionar en esa dirección.
  add column if not exists cool_scene_id text,
  add column if not exists heat_scene_id text;

-- Una row por reservation que entra al flow (incluso si el resultado
-- termina siendo "no acción"). El unique index garantiza que cada
-- reserva entra al flow una sola vez (idempotencia del cron).
create table if not exists public.pre_checkin_conditioning (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  -- Estados del flow:
  --   'no_action_needed'    → la temp ya está en rango, no se notifica al gestor
  --   'alert_sent_2h'       → alerta inicial enviada, esperando respuesta
  --   'gestor_responded_no' → gestor respondió NO, no se hace nada
  --   'started'             → gestor respondió SI, scene disparada
  --   'check_1h_done'       → cron check 1h-antes hecho
  --   'check_0h_done'       → cron check final hecho
  --   'cancelled'           → reserva cancelada después del start del flow
  --   'no_response'         → no hubo respuesta del gestor antes del T-30m
  --   'quiet_hours_skipped' → la ventana T-2h cayó en horario nocturno
  stage text not null,
  -- Dirección del acondicionamiento elegida:
  --   'cool' | 'heat' | 'no_action' | null (pendiente)
  decision text,
  decision_by uuid references public.profiles(id) on delete set null,
  decision_at timestamptz,
  -- Tracking del Tuya scene disparado.
  scene_triggered_id text,
  scene_triggered_at timestamptz,
  -- Snapshot de la temp al momento del primer alerta — sirve para
  -- mostrar progreso ("temp inicial X°C → ahora Y°C") en los checks
  -- posteriores y en la UI del dashboard.
  initial_temp_c numeric,
  -- Notes para debug / audit (ej. "sensor offline en T-2h, sin alerta").
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists pre_checkin_conditioning_reservation_unique
  on public.pre_checkin_conditioning(reservation_id);
create index if not exists pre_checkin_conditioning_stage_idx
  on public.pre_checkin_conditioning(stage);

alter table public.pre_checkin_conditioning enable row level security;
drop policy if exists pre_checkin_conditioning_admin_read
  on public.pre_checkin_conditioning;
create policy pre_checkin_conditioning_admin_read
  on public.pre_checkin_conditioning
  for select using (public.current_role() in ('admin', 'gestor'));
-- Update permitido a admin/gestor para que el bot router (running con
-- service-role bypass) y el override manual (server action con
-- requireRole admin/gestor) puedan modificar el state. Insert también.
drop policy if exists pre_checkin_conditioning_admin_write
  on public.pre_checkin_conditioning;
create policy pre_checkin_conditioning_admin_write
  on public.pre_checkin_conditioning
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));

-- ─── WIK-155: idioma preferido del huésped (en reservas) ─────────────
-- Default 'en' (consistente con el resto del sistema). El bot usa este
-- valor para mandar templates al guest_phone (recordatorios de check-in/
-- out, etc.). Cuando un admin crea/edita una reserva, el dialog tiene
-- un selector EN/ES — sino queda en 'en'.
alter table public.reservations
  add column if not exists guest_language text not null default 'en';
alter table public.reservations
  drop constraint if exists reservations_guest_language_supported;
alter table public.reservations
  add constraint reservations_guest_language_supported
  check (guest_language in ('en', 'es'));

-- ─── WIK-281: cursor de polling de device logs de Tuya ──────────────
-- La detección de corte de luz (power-outage.ts) lee el DP `fault` de los
-- breakers vía /v1.0/devices/{id}/logs, que devuelve el historial de eventos
-- con timestamp exacto (capta micro-cortes de ~5s entre polls, retroactivo).
-- Guardamos por breaker el `event_time` (ms epoch) del último log procesado
-- para no re-escanear ni re-disparar en la próxima corrida del cron.
create table if not exists public.tuya_log_cursors (
  tuya_device_id text primary key,
  last_event_time_ms bigint not null,
  updated_at timestamptz not null default now()
);
alter table public.tuya_log_cursors enable row level security;
-- Sin policies: solo el cron (service-role, bypassea RLS) lo lee/escribe.

-- ─── WIK-311: Push subscriptions (Web Push / PWA) ───────────────────
-- Suscripciones de Web Push por usuario. Opt-in: una fila por cada
-- (navegador/dispositivo) que el usuario habilitó las notificaciones push
-- desde "Mi perfil". El endpoint es la URL única del push service del
-- browser (FCM / Mozilla / WNS); lo usamos como clave natural para dedupe
-- y para borrar suscripciones muertas (410/404) al enviar.
--
-- `p256dh` + `auth` son las claves de cifrado del cliente (de
-- PushSubscription.toJSON().keys) que `web-push` necesita para cifrar el
-- payload. Se guardan tal cual las manda el browser (base64url).
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_profile_idx
  on public.push_subscriptions (profile_id);

alter table public.push_subscriptions enable row level security;
-- Cada usuario gestiona SOLO sus propias suscripciones (insert/select/
-- delete desde las API routes con su sesión). El envío de push corre con
-- service-role (cron / notify), que bypassea RLS.
drop policy if exists push_self_all on public.push_subscriptions;
create policy push_self_all on public.push_subscriptions
  for all using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

-- ─── WIK-223: GRANTs default para tablas futuras en public ──────────
-- Supabase deprecó el comportamiento de "auto-grant on CREATE TABLE" en el
-- schema public. Fechas:
--   • 30 mayo 2026: aplica a proyectos nuevos
--   • 30 oct 2026:  aplica a proyectos existentes (incluido éste)
--
-- Después del 30/10, cualquier `CREATE TABLE public.X` produce una tabla
-- que NO es accesible vía la Data API (PostgREST / GraphQL / supabase-js)
-- hasta que se agregue un GRANT explícito. Sin estas defaults, un
-- `npm run db:apply` crearía la tabla silenciosamente y la app fallaría
-- al leerla con `permission denied for table X`.
--
-- ALTER DEFAULT PRIVILEGES hace que las tablas futuras creadas por el
-- role `postgres` en `public` reciban los mismos grants que antes eran
-- implícitos. RLS sigue gobernando el acceso por fila — los grants son
-- una capa separada (acceso a la tabla en sí).
--
-- Idempotente: correr varias veces no rompe nada.
-- Ref: https://github.com/orgs/supabase/discussions/45329

alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables
  to anon, authenticated, service_role;

alter default privileges for role postgres in schema public
  grant usage, select on sequences
  to anon, authenticated, service_role;

alter default privileges for role postgres in schema public
  grant execute on functions
  to anon, authenticated, service_role;

-- ─── Cámaras por propiedad ───────────────────────────────────────────────
-- Inventario operativo independiente de Tuya: soporta cámaras cloud cerradas
-- hoy, y URLs RTSP/ONVIF o snapshots cuando un proveedor lo permita mañana.
create table if not exists public.property_cameras (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  name text not null,
  location text,
  provider text not null default 'Cloud Plus',
  access_url text,
  stream_url text,
  snapshot_url text,
  notes text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (access_url is null or access_url ~ '^https?://'),
  check (stream_url is null or stream_url ~ '^(https?|rtsp)://'),
  check (snapshot_url is null or snapshot_url ~ '^https?://')
);
alter table public.property_cameras
  add column if not exists capture_requested_at timestamptz;
create index if not exists property_cameras_property_idx
  on public.property_cameras(property_id, sort_order, name);
alter table public.property_cameras enable row level security;
drop policy if exists property_cameras_read on public.property_cameras;
create policy property_cameras_read on public.property_cameras
  for select using (public.current_role() in ('admin', 'gestor'));
drop policy if exists property_cameras_write on public.property_cameras;
create policy property_cameras_write on public.property_cameras
  for all using (public.current_role() in ('admin', 'gestor'))
  with check (public.current_role() in ('admin', 'gestor'));
-- ─── Gastos operativos (Casa Bosque) ───────────────────────────────────
-- Comprobantes cotidianos, separados de utility_bills y de certificados.
do $$ begin
  create type expense_category as enum ('combustible', 'ferreteria', 'materiales', 'herramientas', 'transporte', 'comidas', 'servicios', 'honorarios', 'otro');
exception when duplicate_object then null; end $$;
do $$ begin
  create type expense_review_status as enum ('draft', 'pending_review', 'reviewed', 'exported');
exception when duplicate_object then null; end $$;
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_date date not null default current_date, vendor text, amount numeric(14,2),
  currency text not null default 'UYU' check (currency ~ '^[A-Z]{3}$'),
  category expense_category not null default 'otro', payment_method text, description text,
  receipt_url text, source text not null default 'manual' check (source in ('whatsapp', 'manual', 'import')),
  source_message_id text unique, recorded_by uuid references public.profiles(id) on delete set null,
  review_status expense_review_status not null default 'pending_review', reviewed_at timestamptz,
  exported_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (amount is null or amount >= 0)
);
create index if not exists expenses_date_idx on public.expenses(expense_date desc);
create index if not exists expenses_review_status_idx on public.expenses(review_status, expense_date desc);
alter table public.expenses enable row level security;
drop policy if exists expenses_admin_gestor_read on public.expenses;
create policy expenses_admin_gestor_read on public.expenses for select using (public.current_role() in ('admin', 'gestor'));
drop policy if exists expenses_admin_gestor_write on public.expenses;
create policy expenses_admin_gestor_write on public.expenses for all using (public.current_role() in ('admin', 'gestor')) with check (public.current_role() in ('admin', 'gestor'));

-- ─── País operativo y contactos comerciales ────────────────────────────
alter table public.properties add column if not exists country text not null default 'UY' check (country in ('AR', 'UY'));
-- `padron` es el padrón catastral que usan las facturas de servicios.
-- Los valores son datos operativos: se cargan desde /admin/properties y no
-- se versionan acá. Este archivo define la columna, no su contenido.
alter table public.properties add column if not exists padron text;
update public.properties set country = 'AR' where lower(name) = '14 de julio';
alter table public.expenses
  add column if not exists country text not null default 'UY' check (country in ('AR', 'UY')),
  add column if not exists property_id uuid references public.properties(id) on delete set null;
create index if not exists expenses_country_date_idx on public.expenses(country, expense_date desc);
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  country text not null default 'UY' check (country in ('AR', 'UY')),
  property_id uuid references public.properties(id) on delete set null,
  first_name text not null, last_name text, phone text, email text,
  check_in date, check_out date,
  guest_count integer check (guest_count is null or guest_count > 0),
  status text not null default 'new' check (status in ('new', 'contacted', 'follow_up', 'booked', 'lost')),
  follow_up_at date, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists leads_country_status_idx on public.leads(country, status, follow_up_at);
alter table public.leads enable row level security;
drop policy if exists leads_admin_gestor_all on public.leads;
create policy leads_admin_gestor_all on public.leads for all
  using (public.current_role() in ('admin', 'gestor'));
-- ─── Camera snapshots (fotos automáticas desde Home Assistant) ───────────
-- Un proceso local (tero-cam-sync) saca una foto de cada cámara de Home
-- Assistant cada pocos minutos y la sube al bucket público 'camera-snapshots'.
-- `ha_entity_id` mapea la fila con la entidad de HA; `last_snapshot_at` guarda
-- cuándo se actualizó, para mostrar frescura y romper caché en la UI.
alter table public.property_cameras
  add column if not exists ha_entity_id text,
  add column if not exists last_snapshot_at timestamptz;
insert into storage.buckets (id, name, public)
  values ('camera-snapshots', 'camera-snapshots', true)
  on conflict (id) do update set public = true;
drop policy if exists camera_snapshots_read on storage.objects;
create policy camera_snapshots_read on storage.objects
  for select using (bucket_id = 'camera-snapshots');

-- ────────────────────────────────────────────────────────────────────────
-- Airbnb payout ledger: actual installments, idempotent across forwards.
create table if not exists public.airbnb_payouts (
  payout_key text primary key,
  paid_on date not null,
  deposit_amount numeric(14,2) not null,
  deposit_currency text not null check (deposit_currency ~ '^[A-Z]{3}$'),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists public.airbnb_payout_items (
  payout_key text not null references public.airbnb_payouts(payout_key),
  reservation_id uuid not null references public.reservations(id),
  amount numeric(14,2) not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  primary key (payout_key, reservation_id)
);
alter table public.airbnb_payouts enable row level security;
alter table public.airbnb_payout_items enable row level security;
-- Financial ledger is service-role only; existing reservation RLS governs dashboard reads.
create or replace function public.protect_airbnb_actual_payout()
returns trigger language plpgsql security definer set search_path = public as $$
declare total numeric; curr text; currencies integer;
begin
  select sum(amount), min(currency), count(distinct currency) into total, curr, currencies
  from public.airbnb_payout_items where reservation_id = new.id;
  if currencies > 1 then raise exception 'Mixed earning currencies require review'; end if;
  if currencies = 1 then new.payout_amount := total; new.payout_currency := curr; end if;
  return new;
end $$;
drop trigger if exists protect_airbnb_actual_payout on public.reservations;
create trigger protect_airbnb_actual_payout before update on public.reservations
for each row execute function public.protect_airbnb_actual_payout();

create or replace function public.record_airbnb_payout(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare entry jsonb; prop uuid; rid uuid; result_ids uuid[] := '{}'; old_payload jsonb; n integer;
begin
  -- Serializes payout replays and concurrent notices, including different installments.
  perform pg_advisory_xact_lock(728419205);
  select payload into old_payload from public.airbnb_payouts where payout_key = p->>'key';
  if found then
    if old_payload <> p then raise exception 'Payout identity conflict requires review'; end if;
    return jsonb_build_object('deduped', true);
  end if;
  if jsonb_array_length(p->'items') = 0 then raise exception 'Empty payout'; end if;
  insert into public.airbnb_payouts values (p->>'key', (p->>'paid_on')::date,
    (p->>'deposit_amount')::numeric, p->>'deposit_currency', p, now());
  for entry in select value from jsonb_array_elements(p->'items') loop
    select count(*), min(id::text)::uuid into n, prop from public.properties where airbnb_listing_id = entry->>'listing_id';
    if n <> 1 then raise exception 'Unknown or ambiguous listing'; end if;
    select count(*), min(id::text)::uuid into n, rid from public.reservations
      where source = 'airbnb' and reservation_code = entry->>'reservation_code';
    if n > 1 then raise exception 'Ambiguous reservation'; end if;
    if rid is null then
      insert into public.reservations(property_id, source, external_id, reservation_code, guest_name, check_in, check_out)
      values(prop, 'airbnb', entry->>'reservation_code', entry->>'reservation_code', entry->>'guest_name',
        (entry->>'check_in')::date, (entry->>'check_out')::date) returning id into rid;
    elsif not exists(select 1 from public.reservations where id = rid and property_id = prop) then
      raise exception 'Reservation property mismatch';
    end if;
    if exists(select 1 from public.airbnb_payout_items where reservation_id = rid and currency <> entry->>'currency') then
      raise exception 'Mixed earning currencies require review';
    end if;
    insert into public.airbnb_payout_items values(p->>'key', rid, (entry->>'amount')::numeric, entry->>'currency')
      on conflict(payout_key, reservation_id) do update set amount = public.airbnb_payout_items.amount + excluded.amount;
    result_ids := array_append(result_ids, rid);
  end loop;
  -- The trigger derives net earnings from ledger, never adds a confirmation estimate.
  update public.reservations set payout_amount = payout_amount where id = any(result_ids);
  return jsonb_build_object('deduped', false, 'reservation_ids', to_jsonb(result_ids));
end $$;
revoke all on function public.record_airbnb_payout(jsonb) from public, anon, authenticated;
grant execute on function public.record_airbnb_payout(jsonb) to service_role;

-- ─── Property rental eligibility ───
alter table public.properties
  add column if not exists is_rental boolean not null default true;

-- ─── Camera synchronization status ───
alter table public.property_cameras
  add column if not exists last_synced_at timestamptz;

-- ─── Camera auto-reload ───
-- La integración Meari se traba sola cada varias horas: responde, pero deja de
-- producir imágenes nuevas. El proceso de sync recarga su config entry cuando
-- detecta la captura congelada; `last_reload_at` es el cooldown, para que una
-- cámara irrecuperable no recargue la integración en cada ciclo.
alter table public.property_cameras
  add column if not exists last_reload_at timestamptz;

-- ─── Rental availability ───
-- Service-role reads only; no anonymous policy.
create table if not exists public.rental_listings (id uuid primary key default gen_random_uuid(), property_id uuid not null references public.properties(id) on delete cascade, display_name text not null, max_guests integer not null check(max_guests between 1 and 16), floors integer check(floors in (1,2)), active boolean not null default true, demo_only boolean not null default false, unique(property_id));
create table if not exists public.rental_rate_seasons (id uuid primary key default gen_random_uuid(), listing_id uuid not null references public.rental_listings(id) on delete cascade, label text not null, start_date date not null, end_date date not null, nightly_rate numeric not null check(nightly_rate >= 0), currency text not null default 'USD' check(currency ~ '^[A-Z]{3}$'), check(start_date < end_date));
alter table public.rental_listings add column if not exists floors integer check (floors in (1,2));
alter table public.rental_listings enable row level security; alter table public.rental_rate_seasons enable row level security;
-- RLS does not control table-wide TRUNCATE privileges.
revoke truncate on table public.rental_listings, public.rental_rate_seasons from anon;
-- ─── Rental quote policies ───
alter table public.rental_listings add column if not exists orientation text check (orientation in ('north','east','west','south'));
alter table public.rental_listings add column if not exists weekly_discount_pct numeric not null default 0 check (weekly_discount_pct between 0 and 100);
alter table public.rental_listings add column if not exists fortnight_discount_pct numeric not null default 0 check (fortnight_discount_pct between 0 and 100);
alter table public.rental_listings add column if not exists pet_nightly_fee_usd numeric
  check (pet_nightly_fee_usd >= 0 and pet_nightly_fee_usd < 'Infinity'::numeric);

-- ─── Inbound processing completion ──────────────────────────────────────────
-- Historical rows retain legacy completed semantics; new handlers insert NULL
-- until domain writes succeed. Apply this section before deploying handlers.
alter table public.airbnb_inbound_emails
  add column if not exists processing_completed_at timestamptz default now();
alter table public.bill_inbound_emails
  add column if not exists processing_completed_at timestamptz default now();

-- ─── Wikibot inbox (service-role only) ────────────────────────────────────
create table if not exists public.wikibot_inbound_emails (
  id uuid primary key default gen_random_uuid(),
  message_id text not null unique,
  from_email text,
  from_name text,
  to_email text,
  subject text,
  text_body text,
  html_body text,
  headers jsonb not null default '[]'::jsonb,
  attachment_metadata jsonb not null default '[]'::jsonb,
  processing_status text not null default 'pending'
    check (processing_status in ('pending', 'claimed', 'processed')),
  claimed_at timestamptz,
  claim_token uuid,
  processed_at timestamptz,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.wikibot_inbound_emails
  add column if not exists processing_status text not null default 'pending'
    check (processing_status in ('pending', 'claimed', 'processed')),
  add column if not exists claimed_at timestamptz,
  add column if not exists claim_token uuid,
  add column if not exists processed_at timestamptz;
create index if not exists wikibot_inbound_emails_received_at_idx
  on public.wikibot_inbound_emails(received_at desc);
create index if not exists wikibot_inbound_emails_processing_idx
  on public.wikibot_inbound_emails(processing_status, claimed_at, received_at);
alter table public.wikibot_inbound_emails enable row level security;

create or replace function public.claim_wikibot_inbound_emails(
  p_limit integer default 5,
  p_lease_seconds integer default 300
)
returns table (
  message_id text,
  claim_token uuid,
  from_email text,
  from_name text,
  to_email text,
  subject text,
  text_body text,
  attachment_metadata jsonb,
  received_at timestamptz
)
language plpgsql
set search_path = public
as $$
begin
  return query
  with candidates as (
    select email.id
    from public.wikibot_inbound_emails as email
    where email.processing_status = 'pending'
       or (
         email.processing_status = 'claimed'
         and email.claimed_at < now() - make_interval(
           secs => greatest(60, least(coalesce(p_lease_seconds, 300), 3600))
         )
       )
    order by email.received_at asc
    limit greatest(1, least(coalesce(p_limit, 5), 10))
    for update skip locked
  ), claimed as (
    update public.wikibot_inbound_emails as email
    set processing_status = 'claimed',
        claimed_at = now(),
        claim_token = gen_random_uuid()
    from candidates
    where email.id = candidates.id
    returning email.message_id, email.claim_token, email.from_email,
      email.from_name, email.to_email, email.subject, email.text_body,
      email.attachment_metadata, email.received_at
  )
  select * from claimed;
end;
$$;

create or replace function public.ack_wikibot_inbound_email(
  p_message_id text,
  p_claim_token uuid
)
returns boolean
language sql
set search_path = public
as $$
  with updated as (
    update public.wikibot_inbound_emails as email
    set processing_status = 'processed',
        processed_at = now(),
        claimed_at = null,
        claim_token = null
    where email.message_id = p_message_id
      and email.claim_token = p_claim_token
      and email.processing_status = 'claimed'
    returning 1
  )
  select exists(select 1 from updated);
$$;

revoke all on function public.claim_wikibot_inbound_emails(integer, integer) from public, anon, authenticated;
revoke all on function public.ack_wikibot_inbound_email(text, uuid) from public, anon, authenticated;
grant execute on function public.claim_wikibot_inbound_emails(integer, integer) to service_role;
grant execute on function public.ack_wikibot_inbound_email(text, uuid) to service_role;

-- ─── Telegram expense receipts ──────────────────────────────────────────
alter table public.expenses drop constraint if exists expenses_source_check;
alter table public.expenses add constraint expenses_source_check
  check (source in ('whatsapp', 'telegram', 'manual', 'import'));
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('expense-receipts', 'expense-receipts', false, 10485760,
    array['image/jpeg', 'image/png', 'application/pdf'])
  on conflict (id) do update set public = false,
    file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- Access only via the service role and authenticated receipt route; no public policy.

-- ─── Agency availability ───
-- Enum comparisons below use ::text so this section can run in one transaction.
alter type public.user_role add value if not exists 'agency';
create table if not exists public.agencies (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  name text not null, email text not null, phone text not null,
  active boolean not null default true
);
create table if not exists public.agency_properties (
  profile_id uuid references public.agencies(profile_id) on delete cascade,
  property_id uuid references public.properties(id) on delete cascade,
  primary key(profile_id, property_id)
);
create table if not exists public.seasonal_rates (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  start_date date not null, end_date date not null,
  amount numeric(12,2) not null check(amount > 0),
  currency text not null check(currency in ('USD','UYU','ARS')),
  check(start_date < end_date)
);
create table if not exists public.availability_blocks (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  start_date date not null, end_date date not null,
  check(start_date < end_date)
);
create table if not exists public.availability_imports (
  property_id uuid references public.properties(id) on delete cascade,
  uid text not null, start_date date not null, end_date date not null,
  kind text not null check(kind in ('reservation','block')),
  primary key(property_id,uid), check(start_date < end_date)
);
create table if not exists public.availability_sync (
  property_id uuid primary key references public.properties(id) on delete cascade,
  last_success_at timestamptz, source_hash text, failed boolean not null default true
);
create table if not exists public.availability_feeds (
  property_id uuid primary key references public.properties(id) on delete cascade,
  token_hash text not null unique
);
-- Service-role-only domain. The portal returns an explicit non-PII projection.
do $$ declare tab text; begin
  foreach tab in array array['agencies','agency_properties','seasonal_rates','availability_blocks','availability_imports','availability_sync','availability_feeds'] loop
    execute format('alter table public.%I enable row level security', tab);
    execute format('revoke all on public.%I from anon, authenticated', tab);
    execute format('grant all on public.%I to service_role', tab);
  end loop;
end $$;
-- Restrictive policies override existing permissive policies. No operational
-- table (including tables with broad authenticated access) admits an agency.
do $$ declare tab record; begin
  for tab in select tablename from pg_tables where schemaname='public' and tablename <> 'profiles' loop
    execute format('alter table public.%I enable row level security',tab.tablename);
    execute format('drop policy if exists agency_isolation on public.%I',tab.tablename);
    execute format('create policy agency_isolation on public.%I as restrictive for all to authenticated using (coalesce(public.current_role()::text, '''') <> ''agency'') with check (coalesce(public.current_role()::text, '''') <> ''agency'')',tab.tablename);
  end loop;
end $$;
drop policy if exists agency_profile_read on public.profiles;
create policy agency_profile_read on public.profiles as restrictive for select to authenticated
using (public.current_role()::text <> 'agency' or id=auth.uid());
do $$ declare op text; begin
  foreach op in array array['insert','update','delete'] loop
    execute format('drop policy if exists agency_profile_%s on public.profiles',op);
    if op='insert' then
      execute 'create policy agency_profile_insert on public.profiles as restrictive for insert to authenticated with check (public.current_role()::text <> ''agency'')';
    elsif op='update' then
      execute 'create policy agency_profile_update on public.profiles as restrictive for update to authenticated using (public.current_role()::text <> ''agency'') with check (public.current_role()::text <> ''agency'')';
    else
      execute 'create policy agency_profile_delete on public.profiles as restrictive for delete to authenticated using (public.current_role()::text <> ''agency'')';
    end if;
  end loop;
end $$;
drop policy if exists agency_storage_isolation on storage.objects;
create policy agency_storage_isolation on storage.objects as restrictive for all to authenticated
using (coalesce(public.current_role()::text,'') <> 'agency') with check (coalesce(public.current_role()::text,'') <> 'agency');

-- Serialize local reservations and blocks per property, including writes from
-- other app surfaces. Imported stays remain authoritative and may conflict.
create or replace function public.guard_availability_interval()
returns trigger language plpgsql security definer set search_path=public as $$
declare s date; e date; begin
  perform pg_advisory_xact_lock(hashtextextended(new.property_id::text, 781));
  if tg_table_name='seasonal_rates' then
    if exists(select 1 from seasonal_rates where property_id=new.property_id and id<>new.id and start_date<new.end_date and end_date>new.start_date) then raise exception 'overlap' using errcode='23P01'; end if;
    return new;
  end if;
  if tg_table_name='reservations' then
    if new.source::text <> 'manual' or new.status='cancelled' then return new; end if;
    s:=new.check_in; e:=new.check_out;
  else s:=new.start_date; e:=new.end_date; end if;
  if not exists(select 1 from properties where id=new.property_id and is_rental) then raise exception 'not rental'; end if;
  if exists(select 1 from availability_blocks where property_id=new.property_id and id<>new.id and start_date<e and end_date>s)
    or exists(select 1 from reservations where property_id=new.property_id and id<>new.id and status<>'cancelled' and check_in<e and check_out>s)
    or exists(select 1 from availability_imports where property_id=new.property_id and start_date<e and end_date>s)
    then raise exception 'overlap' using errcode='23P01'; end if;
  return new;
end $$;
drop trigger if exists guard_local_block on public.availability_blocks;
create trigger guard_local_block before insert or update on public.availability_blocks for each row execute function public.guard_availability_interval();
drop trigger if exists guard_local_reservation on public.reservations;
create trigger guard_local_reservation before insert or update of property_id,check_in,check_out,status on public.reservations for each row execute function public.guard_availability_interval();
drop trigger if exists guard_seasonal_rate on public.seasonal_rates;
create trigger guard_seasonal_rate before insert or update on public.seasonal_rates for each row execute function public.guard_availability_interval();

-- Atomic replacement: failed/partial feeds retain the previous snapshot.
create or replace function public.replace_availability_import(p_property uuid, p_events jsonb, p_source_hash text)
returns void language plpgsql set search_path=public as $$ begin
  perform pg_advisory_xact_lock(hashtextextended(p_property::text,781));
  -- Only reconcile events previously observed in a complete feed. Email-only
  -- reservations not yet in iCal remain busy until their source confirms status.
  update reservations r set status='cancelled'
  where r.property_id=p_property and r.source::text='airbnb'
    and exists(select 1 from availability_imports old where old.property_id=p_property and old.uid=r.external_id)
    and not exists(select 1 from jsonb_array_elements(p_events) e where e->>'uid'=r.external_id);
  delete from availability_imports where property_id=p_property;
  insert into availability_imports(property_id,uid,start_date,end_date,kind)
  select p_property,x.uid,x.start_date,x.end_date,x.kind from jsonb_to_recordset(p_events) as x(uid text,start_date date,end_date date,kind text);
  insert into availability_sync(property_id,last_success_at,failed,source_hash) values(p_property,now(),false,p_source_hash)
  on conflict(property_id) do update set last_success_at=excluded.last_success_at,failed=false,source_hash=excluded.source_hash;
end $$;
revoke all on function public.replace_availability_import(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.replace_availability_import(uuid,jsonb,text) to service_role;

create or replace function public.reconcile_airbnb_import(
  p_property uuid, p_reservations jsonb, p_events jsonb, p_source_hash text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare rec record; out_rows jsonb := '[]'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_property::text,781));
  if exists(select 1 from jsonb_to_recordset(p_events) as x(uid text,start_date date,end_date date,kind text)
    where x.uid is null or x.start_date is null or x.end_date is null or x.start_date >= x.end_date
      or x.kind not in ('reservation','block')) then raise exception 'invalid availability snapshot'; end if;
  if exists(select 1 from jsonb_to_recordset(p_reservations) as x(uid text,check_in date,check_out date,notes text,reservation_code text)
    where x.uid is null or x.check_in is null or x.check_out is null or x.check_in >= x.check_out) then raise exception 'invalid reservation snapshot'; end if;
  if exists(select 1 from jsonb_to_recordset(p_reservations) as x(uid text,check_in date,check_out date,notes text,reservation_code text)
    join reservations r on r.source='airbnb' and r.external_id=x.uid and r.property_id<>p_property) then raise exception 'airbnb UID belongs to another property'; end if;
  if exists(select 1 from jsonb_to_recordset(p_reservations) as x(uid text,check_in date,check_out date,notes text,reservation_code text)
    join reservations r on r.source='airbnb' and r.reservation_code=x.reservation_code and r.property_id<>p_property
    where x.reservation_code is not null) then raise exception 'airbnb reservation code belongs to another property'; end if;
  update reservations rr set status='cancelled'
  where rr.property_id=p_property and rr.source='airbnb'
    and exists(select 1 from availability_imports old where old.property_id=p_property and old.uid=rr.external_id)
    and not exists(select 1 from jsonb_array_elements(p_events) e where e->>'uid'=rr.external_id);
  for rec in select * from jsonb_to_recordset(p_reservations)
    as x(uid text, check_in date, check_out date, notes text, reservation_code text) loop
    update reservations set external_id=rec.uid
      where property_id=p_property and source='airbnb' and reservation_code=rec.reservation_code
        and rec.reservation_code is not null and external_id<>rec.uid;
    insert into reservations(property_id,source,external_id,check_in,check_out,notes,reservation_code)
      values(p_property,'airbnb',rec.uid,rec.check_in,rec.check_out,rec.notes,rec.reservation_code)
    on conflict(source,external_id) do update set property_id=excluded.property_id,
      check_in=excluded.check_in, check_out=excluded.check_out, -- preserve internal notes on subsequent imports
      reservation_code=excluded.reservation_code, status='confirmed';
    out_rows := out_rows || jsonb_build_array((select jsonb_build_object('uid',rec.uid,'id',id,'check_out',check_out)
      from reservations where source='airbnb' and external_id=rec.uid));
  end loop;
  delete from availability_imports where property_id=p_property;
  insert into availability_imports(property_id,uid,start_date,end_date,kind)
    select p_property,x.uid,x.start_date,x.end_date,x.kind
    from jsonb_to_recordset(p_events) as x(uid text,start_date date,end_date date,kind text);
  insert into availability_sync(property_id,last_success_at,failed,source_hash) values(p_property,now(),false,p_source_hash)
    on conflict(property_id) do update set last_success_at=excluded.last_success_at,failed=false,source_hash=excluded.source_hash;
  return out_rows;
end $$;
revoke all on function public.reconcile_airbnb_import(uuid,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.reconcile_airbnb_import(uuid,jsonb,jsonb,text) to service_role;

create or replace function public.set_agency_access(p_profile uuid,p_properties uuid[],p_active boolean)
returns void language plpgsql set search_path=public as $$ begin
  perform 1 from agencies where profile_id=p_profile for update;
  if not found then raise exception 'unknown agency'; end if;
  if exists(select 1 from unnest(p_properties) p where not exists(select 1 from properties where id=p and is_rental)) then raise exception 'not rental'; end if;
  update agencies set active=p_active where profile_id=p_profile;
  delete from agency_properties where profile_id=p_profile;
  insert into agency_properties select p_profile,p from (select distinct unnest(p_properties) p) s;
end $$;
revoke all on function public.set_agency_access(uuid,uuid[],boolean) from public,anon,authenticated;
grant execute on function public.set_agency_access(uuid,uuid[],boolean) to service_role;

-- ─── Property guest capacity ───
alter table public.properties add column if not exists max_guests integer check (max_guests between 1 and 100);

-- ─── Unified user agency editing ───
create or replace function public.update_user_profile_admin(p_id uuid,p_patch jsonb,p_properties uuid[] default null)
returns void language plpgsql set search_path=public as $$
declare target public.profiles; next_role text;
begin
  select * into target from profiles where id=p_id for update;
  if not found then raise exception 'unknown profile'; end if;
  next_role=coalesce(p_patch->>'role',target.role::text);
  if next_role not in ('admin','gestor','mantenimiento','guest','agency','proveedor') then raise exception 'invalid role'; end if;
  if next_role='proveedor' then
    if coalesce(cardinality(p_properties),0)=0 then
      raise exception 'Asigná al menos una casa al proveedor';
    end if;
    delete from public.push_subscriptions where profile_id=p_id;
  end if;
  if next_role='proveedor' and p_patch->>'telegram_chat_id' is not null then
    raise exception 'Proveedor solo admite WhatsApp';
  end if;
  if next_role='agency' then
    if coalesce(p_patch->>'whatsapp',target.whatsapp,'')='' then raise exception 'agency phone required'; end if;
    if p_properties is not null and exists(select 1 from unnest(p_properties) p where not exists(select 1 from properties where id=p and is_rental)) then raise exception 'agency requires rental properties'; end if;
  end if;
  update profiles set
    full_name=case when p_patch ? 'full_name' then p_patch->>'full_name' else full_name end,
    whatsapp=case when p_patch ? 'whatsapp' then p_patch->>'whatsapp' else whatsapp end,
    role=next_role::public.user_role,
    language=case when p_patch ? 'language' then p_patch->>'language' else language end,
    telegram_alerts=case
      when next_role not in ('admin','gestor') then false
      when (case when p_patch ? 'telegram_chat_id' then (p_patch->>'telegram_chat_id')::bigint else telegram_chat_id end) is null then false
      else coalesce((p_patch->>'telegram_alerts')::boolean,telegram_alerts) end,
    telegram_chat_id=case when next_role='proveedor' then null when p_patch ? 'telegram_chat_id' then (p_patch->>'telegram_chat_id')::bigint else telegram_chat_id end
  where id=p_id;
  if next_role='agency' then
    insert into agencies(profile_id,name,email,phone)
      select id,full_name,email,whatsapp from profiles where id=p_id
    on conflict(profile_id) do update set name=excluded.name,email=excluded.email,phone=excluded.phone;
    if p_properties is not null then
      perform set_agency_access(p_id,p_properties,(select active from agencies where profile_id=p_id));
    elsif target.role::text<>'agency' then
      perform set_agency_access(p_id,array(select pp.property_id from profile_properties pp join properties p on p.id=pp.property_id where pp.profile_id=p_id and p.is_rental),(select active from agencies where profile_id=p_id));
    end if;
  elsif target.role::text='agency' then
    update agencies set active=false where profile_id=p_id;
    delete from agency_properties where profile_id=p_id;
  end if;
  if p_properties is not null then
    delete from profile_properties where profile_id=p_id;
    insert into profile_properties(profile_id,property_id) select p_id,p from (select distinct unnest(p_properties) p) s;
  end if;
end $$;
revoke all on function public.update_user_profile_admin(uuid,jsonb,uuid[]) from public,anon,authenticated;
grant execute on function public.update_user_profile_admin(uuid,jsonb,uuid[]) to service_role;

-- ─── Admin property drag order ───
-- SECURITY INVOKER preserves RLS. Validate the full set to reject stale clients.
create or replace function public.reorder_properties(ordered_ids uuid[])
returns void language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  lock table public.properties in share row exclusive mode;
  if ordered_ids is null or cardinality(ordered_ids) = 0
     or cardinality(ordered_ids) <> (select count(*) from public.properties)
     or cardinality(ordered_ids) <> (select count(distinct id) from unnest(ordered_ids) as ids(id))
     or exists (select 1 from unnest(ordered_ids) as ids(id) where not exists (select 1 from public.properties p where p.id = ids.id)) then
    raise exception 'Property list changed; refresh and retry';
  end if;
  update public.properties p set sort_order = (ids.position - 1)::integer
    from unnest(ordered_ids) with ordinality as ids(id, position)
    where p.id = ids.id;
end;
$$;
revoke all on function public.reorder_properties(uuid[]) from public, anon;
grant execute on function public.reorder_properties(uuid[]) to authenticated;

-- ─── Property accommodation details ───
-- Unknown values remain NULL until explicitly entered; no guessed defaults.
alter table public.properties add column if not exists bedrooms integer check (bedrooms between 0 and 100);
alter table public.properties add column if not exists pets_allowed boolean;
alter table public.properties add column if not exists floors integer check (floors in (1, 2));

-- ─── Tuya room property mapping ───
-- Rooms are identified within their home. NULL means intentionally unmapped.
create table if not exists public.tuya_room_property_mappings (
  tuya_home_id text not null,
  tuya_room_id text not null,
  property_id uuid references public.properties(id) on delete restrict,
  primary key (tuya_home_id, tuya_room_id)
);
alter table public.tuya_room_property_mappings enable row level security;
drop policy if exists tuya_room_mapping_read on public.tuya_room_property_mappings;
create policy tuya_room_mapping_read on public.tuya_room_property_mappings for select
  using (public.current_role() in ('admin','gestor'));
alter table public.property_devices add column if not exists assignment_manual boolean not null default false;

-- Service-only transaction: never delete device IDs or their historical snapshots.
-- Caller supplies the full, freshly fetched home inventory, never browser device IDs.
create or replace function public.apply_tuya_room_mapping(home_id text, mappings jsonb, devices jsonb)
returns void language plpgsql set search_path = public as $$
declare d jsonb; m jsonb; target uuid; old_device public.property_devices;
begin
  perform pg_advisory_xact_lock(hashtextextended(home_id, 0));
  for d in select value from jsonb_array_elements(devices) loop
    select * into old_device from public.property_devices where tuya_device_id = d->>'id' for update;
    if found and old_device.assignment_manual then continue; end if;
    target := nullif(d->>'property_id','')::uuid;
    if target is null then
      if old_device.id is not null then
        raise exception 'An assigned device has no mapped destination. Map its room or assign it manually first.';
      end if;
      continue;
    end if;
    insert into public.property_devices(tuya_device_id, tuya_device_name, property_id, device_kind, is_primary)
      values(d->>'id', d->>'name', target, d->>'kind', false)
      on conflict(tuya_device_id) do update set
        property_id = excluded.property_id,
        tuya_device_name = excluded.tuya_device_name,
        room_id = case when property_devices.property_id = excluded.property_id then property_devices.room_id else null end,
        is_primary = case when property_devices.property_id = excluded.property_id then property_devices.is_primary else false end
      where not property_devices.assignment_manual;
  end loop;
  delete from public.tuya_room_property_mappings where tuya_home_id = home_id;
  for m in select value from jsonb_array_elements(mappings) loop
    insert into public.tuya_room_property_mappings values(home_id, m->>'room_id', nullif(m->>'property_id','')::uuid);
  end loop;
  -- Disable legacy whole-home inheritance, including when every room is unmapped.
  insert into public.tuya_home_overrides(tuya_home_id,property_id) values(home_id,null)
    on conflict(tuya_home_id) do update set property_id=null, updated_at=now();
end;
$$;
revoke all on function public.apply_tuya_room_mapping(text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.apply_tuya_room_mapping(text,jsonb,jsonb) to service_role;

-- ─── Breaker observations ───
-- Service-only poll state and per-recipient delivery checkpoints.
create table if not exists public.breaker_observations (
  property_device_id uuid primary key references public.property_devices(id) on delete cascade,
  state text,
  observed_at timestamptz,
  delivered jsonb not null default '{}'::jsonb,
  lease_until timestamptz not null default '-infinity',
  lease_token uuid
);
alter table public.breaker_observations enable row level security;

-- ─── TTLock profile links and access history ───
create table if not exists public.gate_links (
  lock_id bigint not null,
  code_id bigint not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  primary key(lock_id, code_id)
);
create table if not exists public.gate_activity (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null,
  profile_id uuid,
  lock_id bigint not null,
  code_id bigint,
  operation text not null check (operation in ('link','unlink','create','change','remove','reveal')),
  outcome text not null default 'pending' check (outcome in ('pending','verified','uncertain')),
  created_at timestamptz not null default now()
);
alter table public.gate_links enable row level security;
alter table public.gate_activity enable row level security;
revoke all on public.gate_links, public.gate_activity from anon, authenticated, public;
grant select, insert, delete on public.gate_links to service_role;
grant select, insert, update on public.gate_activity to service_role;

-- ─── Supplier session isolation ───
-- Evaluate the live role even for JWTs issued before a role change.
do $$ declare tab record; begin
  for tab in select schemaname,tablename from pg_tables
    where rowsecurity and ((schemaname='public' and tablename<>'profiles')
       or (schemaname='storage' and tablename='objects')) loop
    execute format('drop policy if exists supplier_isolation on %I.%I',tab.schemaname,tab.tablename);
    execute format('create policy supplier_isolation on %I.%I as restrictive for all to authenticated using (public.current_role()::text <> ''proveedor'') with check (public.current_role()::text <> ''proveedor'')',tab.schemaname,tab.tablename);
  end loop;
end $$;
drop policy if exists supplier_profile on public.profiles;
create policy supplier_profile on public.profiles as restrictive for all to authenticated
using (public.current_role()::text <> 'proveedor' or id=auth.uid())
with check (public.current_role()::text <> 'proveedor');
drop policy if exists supplier_no_delete on public.profiles;
create policy supplier_no_delete on public.profiles as restrictive for delete to authenticated
using (public.current_role()::text <> 'proveedor');

-- ─── WIK-284 · breaker archive ───
create table if not exists public.breaker_blocks (
  device_id uuid not null references public.property_devices(id) on delete cascade,
  start_ms bigint not null,
  end_ms bigint not null check (end_ms > start_ms and end_ms-start_ms <= 1200000),
  received_at timestamptz not null default now(),
  sample_ms bigint,
  sample_count integer not null check (sample_count >= 0),
  transitions jsonb not null default '[]',
  payload text,
  primary key(device_id,start_ms)
);
create index if not exists breaker_blocks_retention on public.breaker_blocks(end_ms) where payload is not null;
alter table public.breaker_blocks enable row level security;
revoke all on public.breaker_blocks from public, anon, authenticated;
grant select,insert,update,delete on public.breaker_blocks to service_role;

-- ─── Tuya quota alert cooldown ───────────────────────────────────────────
create table if not exists public.cron_alert_cooldowns (
  incident text primary key,
  claimed_at timestamptz not null
);
alter table public.cron_alert_cooldowns enable row level security;
revoke all on public.cron_alert_cooldowns from public, anon, authenticated;
grant select,insert,update,delete on public.cron_alert_cooldowns to service_role;

-- ─── Tuya monthly API meter ───────────────────────────────────────────
create table if not exists public.tuya_api_meter (
  month_start date not null,
  category text not null,
  outcome text not null check (outcome in ('ok','error','quota')),
  requests bigint not null default 0,
  first_seen timestamptz not null default now(),
  primary key (month_start,category,outcome)
);
alter table public.tuya_api_meter enable row level security;
revoke all on public.tuya_api_meter from public, anon, authenticated;
grant select,insert,update on public.tuya_api_meter to service_role;

alter table public.tuya_api_meter add column if not exists last_seen timestamptz;

create or replace function public.count_tuya_request(category_in text, outcome_in text)
returns void language sql security invoker set search_path = '' as $$
  insert into public.tuya_api_meter as meter(month_start,category,outcome,requests,last_seen)
  values (date_trunc('month',now() at time zone 'UTC')::date,category_in,outcome_in,1,now())
  on conflict (month_start,category,outcome)
  do update set requests=meter.requests+1, last_seen=greatest(meter.last_seen,excluded.last_seen);
$$;
revoke all on function public.count_tuya_request(text,text) from public, anon, authenticated;
grant execute on function public.count_tuya_request(text,text) to service_role;

-- Tuya archive filter verification
create table if not exists public.tuya_filter_checks (
  incident_at timestamptz primary key,
  lease_until timestamptz not null default '-infinity',
  started_message bigint,
  results jsonb not null default '{}'::jsonb,
  summary_message bigint
);
alter table public.tuya_filter_checks enable row level security;
revoke all on public.tuya_filter_checks from public, anon, authenticated;
grant select,insert,update on public.tuya_filter_checks to service_role;

-- ─── Internal stay labels ───
-- Private annotations only. Availability remains owned by local and imported blocks.
create table if not exists public.internal_stay_labels (
  property_id uuid not null references public.properties(id) on delete cascade,
  first_night date not null,
  last_night date not null,
  label text not null check (length(trim(label)) between 1 and 200),
  primary key (property_id, first_night, last_night),
  check (first_night <= last_night)
);
alter table public.internal_stay_labels enable row level security;
revoke all on public.internal_stay_labels from public, anon, authenticated;
grant select, insert, update, delete on public.internal_stay_labels to service_role;

-- ─── Internal stay agenda ───
alter table public.internal_stay_labels
  add column if not exists agenda_id uuid not null default gen_random_uuid() unique,
  add column if not exists check_in_time time not null default '16:00',
  add column if not exists check_out_time time not null default '10:00',
  add column if not exists notes text check (length(notes) <= 2000);

-- ─── Converted stays ───
alter table public.internal_stay_labels
  add column if not exists stay_type text not null default 'internal' check(stay_type in ('internal','direct')),
  add column if not exists block_origin text check(block_origin in ('airbnb','local')),
  add column if not exists guest_adults integer check(guest_adults between 1 and 100),
  add column if not exists guest_children integer check(guest_children between 0 and 100),
  add column if not exists guest_infants integer check(guest_infants between 0 and 100),
  add column if not exists photo_path text,
  add column if not exists amount numeric(12,2) check(amount >= 0),
  add column if not exists currency text check(currency in ('USD','UYU','ARS'));

-- Keep the original feed intact. Local stays retain occupancy if the feed changes.
create or replace view public.effective_availability_blocks as
  select id, property_id, start_date, end_date from public.availability_blocks
  union all
  select agenda_id, property_id, first_night, last_night+1 from public.internal_stay_labels;

create or replace view public.converted_stays as
  select s.*, case s.block_origin
    when 'airbnb' then not exists(select 1 from public.availability_imports b where b.property_id=s.property_id
      and b.kind='block' and b.start_date<=s.first_night and b.end_date>s.last_night)
    when 'local' then not exists(select 1 from public.availability_blocks b where b.property_id=s.property_id
      and b.start_date<=s.first_night and b.end_date>s.last_night)
    else false end as missing_block
  from public.internal_stay_labels s;
revoke all on public.effective_availability_blocks, public.converted_stays from public,anon,authenticated;
grant select on public.effective_availability_blocks, public.converted_stays to service_role;

create table if not exists public.local_stay_cancellations (
  kind text not null check(kind in ('stay','manual')),
  stay_id uuid not null, property_id uuid not null, cancelled_by uuid not null,
  cancelled_at timestamptz not null default now(), snapshot jsonb not null,
  primary key(kind,stay_id)
);
alter table public.local_stay_cancellations enable row level security;
revoke all on public.local_stay_cancellations from public,anon,authenticated;
grant select,insert on public.local_stay_cancellations to service_role;

create or replace function public.guard_converted_stay() returns trigger
language plpgsql set search_path=public as $$
begin
  if tg_op='DELETE' then
    perform pg_advisory_xact_lock(hashtextextended(old.property_id::text,781));
    if exists(select 1 from public.local_stay_cancellations c where c.kind='stay'
      and c.stay_id=old.agenda_id and c.property_id=old.property_id and c.snapshot=to_jsonb(old))
      then return old; end if;
    if old.block_origin is null or exists(select from converted_stays where agenda_id=old.agenda_id and missing_block)
      then raise exception 'Original block missing'; end if;
    return old;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.property_id::text,781));
  if tg_table_name='reservations' then
    if new.source='manual' and new.status<>'cancelled' and exists(select from internal_stay_labels
      where property_id=new.property_id and first_night<new.check_out and last_night>=new.check_in)
      then raise exception 'Stay overlap'; end if;
    return new;
  end if;
  if exists(select from availability_blocks where property_id=new.property_id and start_date<=new.first_night and end_date>new.last_night)
    then new.block_origin:='local';
  elsif exists(select from availability_imports where property_id=new.property_id and kind='block' and start_date<=new.first_night and end_date>new.last_night)
    then new.block_origin:='airbnb';
  else raise exception 'Block missing'; end if;
  if exists(select from internal_stay_labels where property_id=new.property_id and agenda_id<>new.agenda_id and first_night<=new.last_night and last_night>=new.first_night)
    or exists(select from reservations where property_id=new.property_id and status<>'cancelled' and check_in<=new.last_night and check_out>new.first_night)
    or exists(select from availability_imports where property_id=new.property_id and kind='reservation' and start_date<=new.last_night and end_date>new.first_night)
    then raise exception 'Stay overlap'; end if;
  return new;
end $$;


create or replace function public.cancel_local_stay(p_kind text,p_id uuid,p_property uuid,p_start date,p_end date,p_actor uuid)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare original jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='admin') then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_property::text,781));
  if p_kind='stay' then
    select to_jsonb(s) into original from public.internal_stay_labels s
      where agenda_id=p_id and property_id=p_property and first_night=p_start
        and last_night=p_end-1 and stay_type in ('internal','direct') for update;
  elsif p_kind='manual' then
    select to_jsonb(r) into original from public.reservations r
      where id=p_id and property_id=p_property and check_in=p_start and check_out=p_end
        and source='manual' and status<>'cancelled' for update;
  else return false;
  end if;
  if original is null then return false; end if;
  insert into public.local_stay_cancellations(kind,stay_id,property_id,cancelled_by,snapshot)
    values(p_kind,p_id,p_property,p_actor,original);
  if p_kind='stay' then
    delete from public.internal_stay_labels where agenda_id=p_id and property_id=p_property;
  else
    update public.reservations set status='cancelled'
      where id=p_id and property_id=p_property and source='manual' and status<>'cancelled';
  end if;
  if not found then raise exception 'Stay changed'; end if;
  return true;
end $$;
revoke all on function public.cancel_local_stay(text,uuid,uuid,date,date,uuid) from public,anon,authenticated;
grant execute on function public.cancel_local_stay(text,uuid,uuid,date,date,uuid) to service_role;
notify pgrst,'reload schema';
drop trigger if exists guard_conversion on public.internal_stay_labels;
create trigger guard_conversion before insert or delete or update of property_id,first_night,last_night on public.internal_stay_labels
for each row execute function public.guard_converted_stay();
drop trigger if exists guard_manual_stay on public.reservations;
create trigger guard_manual_stay before insert or update of property_id,check_in,check_out,status on public.reservations
for each row execute function public.guard_converted_stay();
insert into storage.buckets(id,name,public) values ('internal-stay-photos','internal-stay-photos',false) on conflict do nothing;
notify pgrst,'reload schema';
