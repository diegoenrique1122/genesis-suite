-- GENESIS OS — F8 de diciembre · Motor de correos y campañas: cola privada, automatizaciones, campañas y baja, en SIMULACIÓN.
-- Requiere F0 (topes por plan), F4 (inactividad y zonas), F6 (preferencias de correo), F7.2 (hitos S4/S8/S10), F7.4
-- (insignias) y F7.6 (base de revisión, historial 108). Necesita pgcrypto en el esquema extensions (ya instalado).
--
-- Qué hace:
--   1. Ajustes (private.email_settings, una fila): procesamiento y pausa global, modo de entrega SOLO «sandbox» (una
--      restricción CHECK impide «live» en este lote), cuotas diaria y mensual globales, cuota diaria por propietario, límites
--      de frecuencia por destinatario, lote, intentos, arriendo y ventana de idempotencia del proveedor.
--   2. Consentimiento con ámbito de coach (private.email_coach_consents y su historial), aditivo a F6: «seguimiento» y
--      «artículos y ofertas» del coach ACTUAL. El seguimiento exige además la categoría COACH_FOLLOW_UP de F6; la elección
--      de F6 sin ámbito no autoriza a ningún coach (no hay historial de asignaciones con el que probarlo). Una reasignación
--      cierra los consentimientos con el coach anterior y omite sus envíos pendientes (disparador AFTER UPDATE OF coach_id).
--   3. Reglas por propietario (private.email_rules): bienvenida del coach (plataforma, aviso operativo) y, para coaches Élite,
--      programa activado, 72 h sin registros (F4), hitos S4/S8/S10 (F7.2) e insignia otorgada (F7.4). Nacen apagadas; al
--      activarlas solo cuentan los hechos posteriores (marca de agua) y recientes, nunca la cartera antigua.
--   4. Campañas versionadas (private.email_campaigns y _revisions): borrador editable; programar congela contenido y criterio
--      de audiencia; pausar, reanudar, cancelar y duplicar (crea borrador). Plataforma → coaches con «artículos y ofertas» de
--      F6 (los atletas quedan fuera); coach Élite → sus atletas actuales con el consentimiento de ofertas de ESE coach.
--   5. Cola privada (private.email_outbox): clave de deduplicación (propietario, hecho o revisión, destinatario y propósito),
--      id de envío estable (clave de idempotencia del proveedor), arriendo con caducidad, reintentos con espera, cuotas y
--      frecuencia reservadas al reclamar; registro de eventos, auditoría mínima, supresiones por rebote o queja, eventos del
--      proveedor deduplicados y tokens de baja (solo el hash; el token se deriva con HMAC del id de envío, así cada
--      reintento produce exactamente el mismo mensaje).
--   6. RPC: public.genesis_email_studio (Centro de mando: coach Élite y Super Admin), public.genesis_email_consents (Ajustes)
--      y, solo service_role, public.genesis_email_worker (escanear, reclamar y liquidar), public.genesis_email_unsubscribe
--      (describir y aplicar la baja) y public.genesis_email_provider_event (webhook ya verificado).
--
-- Tablas que toca: CREA private.email_settings, email_token_keys, email_coach_consents, email_coach_consent_events,
-- email_rules, email_scan_state, email_campaigns, email_campaign_revisions, email_outbox, email_events, email_audit,
-- email_suppressions, email_unsubscribe_tokens, email_provider_events y email_quota_usage (RLS activada, sin políticas ni
-- permisos de cliente). AÑADE el disparador trg_genesis_email_coach_change (AFTER UPDATE OF coach_id) a
-- public.athletes_profile. No modifica tablas, funciones ni filas de F6 al instalarse: escribe en private.email_preferences y
-- private.email_preference_events solo cuando una persona se da de baja (mismas reglas que F6, origen UNSUBSCRIBE).
-- No lee datos de Women's Performance, fotos, historial clínico, lesiones ni notas.
-- El disparo periódico (cron) está en la migración siguiente; el procesamiento nace DESACTIVADO.
--
-- Reversión: supabase/rollbacks/20261210010000_genesis_f8_email_engine.revert.sql (si hay datos de F8, los archiva en
-- private.f8_archive_* y reaplicar esta migración los recupera).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regclass('private.email_outbox') is not null then
    raise exception 'GENESIS_F8_ALREADY_APPLIED';
  end if;
  if to_regclass('private.email_preferences') is null or to_regclass('private.email_preference_events') is null
     or to_regprocedure('public.genesis_email_preferences(text,jsonb)') is null then
    raise exception 'GENESIS_F8_REQUIRES_F6';
  end if;
  if to_regprocedure('private.genesis_triage_inactivity(uuid,text,timestamp with time zone)') is null
     or to_regprocedure('private.genesis_triage_zones(uuid[])') is null
     or to_regprocedure('private.genesis_triage_params()') is null then
    raise exception 'GENESIS_F8_REQUIRES_F4';
  end if;
  if to_regprocedure('private.genesis_ca_params()') is null then
    raise exception 'GENESIS_F8_REQUIRES_F72';
  end if;
  if to_regclass('private.coach_badge_awards') is null then
    raise exception 'GENESIS_F8_REQUIRES_F74';
  end if;
  if to_regprocedure('private.genesis_coach_active_athlete_count(uuid,uuid)') is null
     or to_regprocedure('private.genesis_coach_plan_athlete_cap(text)') is null
     or to_regprocedure('private.genesis_requester_active()') is null then
    raise exception 'GENESIS_F8_REQUIRES_F0';
  end if;
  if to_regclass('private.program_draft_tasks') is null then
    raise exception 'GENESIS_F8_REQUIRES_F76';
  end if;
  if to_regprocedure('extensions.hmac(bytea,bytea,text)') is null or to_regprocedure('extensions.digest(bytea,text)') is null
     or to_regprocedure('extensions.gen_random_bytes(integer)') is null then
    raise exception 'GENESIS_F8_REQUIRES_PGCRYPTO';
  end if;
  if exists (select 1 from pg_catalog.pg_trigger t where t.tgname = 'trg_genesis_email_coach_change') then
    raise exception 'GENESIS_F8_TRIGGER_EXISTS';
  end if;
end
$preflight$;

-- Reaplicar tras una reversión con datos: las tablas archivadas vuelven con su contenido (todas o ninguna).
do $restore$
declare
  t text;
  v_found integer := 0;
  v_names text[] := array['email_settings', 'email_token_keys', 'email_coach_consents', 'email_coach_consent_events',
    'email_rules', 'email_scan_state', 'email_campaigns', 'email_campaign_revisions', 'email_outbox', 'email_events',
    'email_audit', 'email_suppressions', 'email_unsubscribe_tokens', 'email_provider_events', 'email_quota_usage'];
begin
  foreach t in array v_names loop
    if to_regclass('private.f8_archive_' || t) is not null then
      v_found := v_found + 1;
    end if;
  end loop;
  if v_found not in (0, pg_catalog.array_length(v_names, 1)) then
    raise exception 'GENESIS_F8_ARCHIVE_INCOMPLETE %', v_found;
  end if;
  if v_found > 0 then
    foreach t in array v_names loop
      execute pg_catalog.format('alter table private.%I rename to %I', 'f8_archive_' || t, t);
    end loop;
    -- Lo recuperado vuelve en reposo (ver el bloque «tras recuperar» al final).
    perform pg_catalog.set_config('genesis.f8_restored', 'on', true);
  end if;
end
$restore$;

-- ------------------------------------------------------------------------------------------------- 1. tablas
create table if not exists private.email_settings (
  id boolean primary key default true check (id),
  processing_enabled boolean not null default false,
  global_pause boolean not null default false,
  delivery_mode text not null default 'sandbox',
  global_daily_quota integer not null default 100 check (global_daily_quota between 0 and 100000),
  global_monthly_quota integer not null default 3000 check (global_monthly_quota between 0 and 3000000),
  owner_daily_quota integer not null default 100 check (owner_daily_quota between 0 and 100000),
  recipient_daily_limit integer not null default 2 check (recipient_daily_limit between 0 and 50),
  recipient_weekly_limit integer not null default 6 check (recipient_weekly_limit between 0 and 200),
  batch_size integer not null default 10 check (batch_size between 1 and 50),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  lease_seconds integer not null default 120 check (lease_seconds between 30 and 900),
  idempotency_window_hours integer not null default 23 check (idempotency_window_hours between 1 and 23),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users_master(id) on delete set null,
  -- Este lote solo simula: pasar a «live» exige una migración nueva y aprobada (EMAIL_DELIVERABILITY_CLOUDFLARE_CHECKLIST.md).
  constraint email_settings_sandbox_only check (delivery_mode = 'sandbox')
);
insert into private.email_settings (id) values (true) on conflict (id) do nothing;

-- Clave para derivar tokens de baja (HMAC del id de envío). No sale de la base: solo se entregan tokens derivados.
create table if not exists private.email_token_keys (
  id boolean primary key default true check (id),
  secret bytea not null check (octet_length(secret) = 32),
  created_at timestamptz not null default now()
);
insert into private.email_token_keys (id, secret) values (true, extensions.gen_random_bytes(32)) on conflict (id) do nothing;

create table if not exists private.email_coach_consents (
  athlete_user_id uuid not null references public.users_master(id) on delete cascade,
  coach_id uuid not null references public.coaches_profile(id) on delete cascade,
  purpose text not null check (purpose in ('COACH_FOLLOW_UP', 'COACH_OFFERS')),
  granted boolean not null,
  locale text not null check (locale in ('es', 'en')),
  text_version text not null check (text_version ~ '^[a-z0-9.-]{3,40}$'),
  source text not null check (source in ('SETTINGS', 'UNSUBSCRIBE', 'REASSIGNMENT')),
  decided_at timestamptz not null default now(),
  revision integer not null default 1 check (revision between 1 and 1000000000),
  primary key (athlete_user_id, coach_id, purpose)
);

create table if not exists private.email_coach_consent_events (
  id bigint generated always as identity primary key,
  athlete_user_id uuid not null references public.users_master(id) on delete cascade,
  coach_id uuid not null references public.coaches_profile(id) on delete cascade,
  purpose text not null,
  granted boolean not null,
  locale text not null,
  text_version text not null,
  source text not null,
  created_at timestamptz not null default now()
);
create index if not exists email_coach_consent_events_user_idx on private.email_coach_consent_events (athlete_user_id, created_at desc);

create table if not exists private.email_rules (
  id uuid primary key default gen_random_uuid(),
  owner_kind text not null check (owner_kind in ('PLATFORM', 'COACH')),
  coach_id uuid references public.coaches_profile(id) on delete cascade,
  trigger_key text not null check (trigger_key in ('COACH_WELCOME', 'PROGRAM_ACTIVATED', 'INACTIVITY_72H', 'MILESTONE_S4',
    'MILESTONE_S8', 'MILESTONE_S10', 'BADGE_AWARDED')),
  enabled boolean not null default false,
  activated_at timestamptz,
  version integer not null default 1 check (version between 1 and 1000000000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users_master(id) on delete set null,
  constraint email_rules_owner_chk check ((owner_kind = 'PLATFORM' and coach_id is null and trigger_key = 'COACH_WELCOME')
    or (owner_kind = 'COACH' and coach_id is not null and trigger_key <> 'COACH_WELCOME')),
  constraint email_rules_enabled_chk check (not enabled or activated_at is not null)
);
create unique index if not exists email_rules_owner_trigger_key
  on private.email_rules (owner_kind, coalesce(coach_id, '00000000-0000-0000-0000-000000000000'::uuid), trigger_key);

create table if not exists private.email_scan_state (
  rule_id uuid primary key references private.email_rules(id) on delete cascade,
  last_scan_at timestamptz not null
);

create table if not exists private.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  owner_kind text not null check (owner_kind in ('PLATFORM', 'COACH')),
  coach_id uuid references public.coaches_profile(id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80 and name !~ '[[:cntrl:]]'),
  status text not null default 'DRAFT' check (status in ('DRAFT', 'SCHEDULED', 'SENDING', 'PAUSED', 'COMPLETED', 'CANCELLED')),
  draft jsonb not null default '{}'::jsonb check (pg_column_size(draft) <= 24000),
  draft_version integer not null default 1 check (draft_version between 1 and 1000000000),
  scheduled_revision_id uuid,
  scheduled_for timestamptz,
  materialized_at timestamptz,
  pause_reason text check (pause_reason is null or pause_reason ~ '^[A-Z_]{3,40}$'),
  paused_at timestamptz,
  cancelled_at timestamptz,
  completed_at timestamptz,
  duplicated_from uuid references private.email_campaigns(id) on delete set null,
  created_by uuid references public.users_master(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint email_campaigns_owner_chk check ((owner_kind = 'PLATFORM') = (coach_id is null)),
  constraint email_campaigns_scheduled_chk check (status = 'DRAFT' or (scheduled_revision_id is not null and scheduled_for is not null))
);
create index if not exists email_campaigns_owner_idx on private.email_campaigns (owner_kind, coach_id, updated_at desc);
create index if not exists email_campaigns_due_idx on private.email_campaigns (scheduled_for) where status = 'SCHEDULED';

create table if not exists private.email_campaign_revisions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references private.email_campaigns(id) on delete cascade,
  revision_no integer not null check (revision_no between 1 and 10000),
  purpose text not null check (purpose in ('ARTICLES_OFFERS', 'COACH_OFFERS')),
  content jsonb not null check (pg_column_size(content) <= 24000),
  audience jsonb not null check (pg_column_size(audience) <= 1024),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  frozen_at timestamptz not null default now(),
  frozen_by uuid references public.users_master(id) on delete set null,
  unique (campaign_id, revision_no)
);

do $fk$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conname = 'email_campaigns_revision_fk') then
    alter table private.email_campaigns add constraint email_campaigns_revision_fk
      foreign key (scheduled_revision_id) references private.email_campaign_revisions(id);
  end if;
end
$fk$;

create table if not exists private.email_outbox (
  id bigint generated always as identity primary key,
  send_id uuid not null unique default gen_random_uuid(),
  dedupe_key text not null unique check (char_length(dedupe_key) <= 400),
  owner_kind text not null check (owner_kind in ('PLATFORM', 'COACH')),
  coach_id uuid references public.coaches_profile(id) on delete cascade,
  source_kind text not null check (source_kind in ('RULE', 'CAMPAIGN')),
  rule_id uuid references private.email_rules(id) on delete set null,
  rule_version integer,
  campaign_id uuid references private.email_campaigns(id) on delete cascade,
  revision_id uuid references private.email_campaign_revisions(id) on delete cascade,
  template_key text not null check (template_key ~ '^[A-Z0-9_]{3,40}$'),
  event_key text check (event_key is null or char_length(event_key) <= 200),
  event_at timestamptz,
  recipient_id uuid not null references public.users_master(id) on delete cascade,
  athlete_id uuid references public.athletes_profile(id) on delete cascade,
  purpose text not null check (purpose in ('OPERATIONAL', 'COACH_FOLLOW_UP', 'COACH_OFFERS', 'ARTICLES_OFFERS')),
  mode text not null default 'sandbox' check (mode in ('sandbox', 'live')),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sandbox_logged', 'accepted', 'delivered',
    'bounced', 'complained', 'failed', 'skipped', 'uncertain')),
  reason text check (reason is null or reason ~ '^[A-Z0-9_]{2,60}$'),
  attempts integer not null default 0 check (attempts between 0 and 100),
  available_at timestamptz not null default now(),
  expires_at timestamptz not null,
  lease_id uuid,
  lease_expires_at timestamptz,
  first_attempt_at timestamptz,
  last_attempt_at timestamptz,
  vars jsonb not null default '{}'::jsonb check (pg_column_size(vars) <= 512),
  email_hash text check (email_hash is null or email_hash ~ '^[0-9a-f]{64}$'),
  -- Entradas del mensaje congeladas en el primer intento (mismo contenido en cada reintento); se vacían al cerrar.
  snapshot jsonb check (snapshot is null or pg_column_size(snapshot) <= 30000),
  provider_message_id text check (provider_message_id is null or provider_message_id ~ '^[A-Za-z0-9._:-]{1,120}$'),
  settled_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint email_outbox_source_chk check ((source_kind = 'RULE' and rule_id is not null or source_kind = 'RULE' and status <> 'queued')
    or (source_kind = 'CAMPAIGN' and campaign_id is not null and revision_id is not null)),
  constraint email_outbox_owner_chk check ((owner_kind = 'PLATFORM') = (coach_id is null)),
  constraint email_outbox_lease_chk check (status <> 'sending' or (lease_id is not null and lease_expires_at is not null))
);
create index if not exists email_outbox_ready_idx on private.email_outbox (available_at, id) where status = 'queued';
create index if not exists email_outbox_leased_idx on private.email_outbox (lease_expires_at) where status = 'sending';
create index if not exists email_outbox_recipient_recent_idx on private.email_outbox (recipient_id, last_attempt_at)
  where last_attempt_at is not null;
create index if not exists email_outbox_campaign_idx on private.email_outbox (campaign_id, status) where campaign_id is not null;
create index if not exists email_outbox_rule_idx on private.email_outbox (rule_id, status) where rule_id is not null;
create index if not exists email_outbox_pending_recipient_idx on private.email_outbox (recipient_id, purpose)
  where status = 'queued';
create index if not exists email_outbox_provider_msg_idx on private.email_outbox (provider_message_id)
  where provider_message_id is not null;

create table if not exists private.email_events (
  id bigint generated always as identity primary key,
  outbox_id bigint references private.email_outbox(id) on delete cascade,
  kind text not null check (kind ~ '^[A-Z_]{3,40}$'),
  reason text check (reason is null or reason ~ '^[A-Z0-9_]{2,60}$'),
  detail jsonb check (detail is null or pg_column_size(detail) <= 2048),
  created_at timestamptz not null default now()
);
create index if not exists email_events_outbox_idx on private.email_events (outbox_id, id);

create table if not exists private.email_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references public.users_master(id) on delete set null,
  actor_role text not null check (actor_role in ('COACH', 'SUPER_ADMIN', 'SYSTEM')),
  action text not null check (action ~ '^[A-Z_]{3,40}$'),
  entity text not null check (entity in ('RULE', 'CAMPAIGN', 'SETTINGS')),
  entity_id uuid,
  detail jsonb check (detail is null or pg_column_size(detail) <= 1024),
  created_at timestamptz not null default now()
);
create index if not exists email_audit_entity_idx on private.email_audit (entity, entity_id, id);

create table if not exists private.email_suppressions (
  email_hash text primary key check (email_hash ~ '^[0-9a-f]{64}$'),
  reason text not null check (reason in ('HARD_BOUNCE', 'COMPLAINT')),
  source text not null check (source in ('PROVIDER_WEBHOOK')),
  outbox_id bigint references private.email_outbox(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists private.email_unsubscribe_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  outbox_id bigint references private.email_outbox(id) on delete cascade,
  user_id uuid not null references public.users_master(id) on delete cascade,
  purpose text not null check (purpose in ('COACH_FOLLOW_UP', 'COACH_OFFERS', 'ARTICLES_OFFERS')),
  coach_id uuid references public.coaches_profile(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  constraint email_unsubscribe_tokens_scope_chk check ((purpose = 'ARTICLES_OFFERS') = (coach_id is null))
);
create index if not exists email_unsubscribe_tokens_user_idx on private.email_unsubscribe_tokens (user_id);

create table if not exists private.email_provider_events (
  provider text not null check (provider in ('sandbox', 'resend')),
  event_id text not null check (event_id ~ '^[A-Za-z0-9_.:-]{1,200}$'),
  event_type text not null check (event_type ~ '^[a-z_.]{3,60}$'),
  outbox_id bigint references private.email_outbox(id) on delete set null,
  effect text not null check (effect ~ '^[A-Z_]{3,40}$'),
  occurred_at timestamptz,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

create table if not exists private.email_quota_usage (
  scope text not null check (scope ~ '^(GLOBAL|PLATFORM|COACH:[0-9a-f-]{36})$'),
  period text not null check (period in ('DAY', 'MONTH')),
  period_start date not null,
  used integer not null default 0 check (used >= 0),
  primary key (scope, period, period_start)
);

alter table private.email_settings enable row level security;
alter table private.email_token_keys enable row level security;
alter table private.email_coach_consents enable row level security;
alter table private.email_coach_consent_events enable row level security;
alter table private.email_rules enable row level security;
alter table private.email_scan_state enable row level security;
alter table private.email_campaigns enable row level security;
alter table private.email_campaign_revisions enable row level security;
alter table private.email_outbox enable row level security;
alter table private.email_events enable row level security;
alter table private.email_audit enable row level security;
alter table private.email_suppressions enable row level security;
alter table private.email_unsubscribe_tokens enable row level security;
alter table private.email_provider_events enable row level security;
alter table private.email_quota_usage enable row level security;
revoke all on table private.email_settings, private.email_token_keys, private.email_coach_consents,
  private.email_coach_consent_events, private.email_rules, private.email_scan_state, private.email_campaigns,
  private.email_campaign_revisions, private.email_outbox, private.email_events, private.email_audit, private.email_suppressions,
  private.email_unsubscribe_tokens, private.email_provider_events, private.email_quota_usage
  from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------- 2. contrato y utilidades
create or replace function private.genesis_email_params()
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select pg_catalog.jsonb_build_object(
    'rules_version', 'f8-email-1',
    'consent_text_version', 'email-f8-2026-12-v1',
    'unsubscribe_text_version', 'unsub-f8-2026-12-v1',
    'token_ttl_days', 90,
    'event_max_age_hours', pg_catalog.jsonb_build_object('COACH_WELCOME', 168, 'PROGRAM_ACTIVATED', 72, 'INACTIVITY_72H', 72,
      'MILESTONE_S4', 72, 'MILESTONE_S8', 72, 'MILESTONE_S10', 72, 'BADGE_AWARDED', 72),
    'scan_every_minutes', pg_catalog.jsonb_build_object('INACTIVITY_72H', 30, 'MILESTONE_S4', 30, 'MILESTONE_S8', 30,
      'MILESTONE_S10', 30),
    'scan_limit', 500,
    'campaign_window_days', 7,
    'schedule_max_days', 60,
    'backoff_seconds', pg_catalog.jsonb_build_array(60, 300, 900, 3600, 10800),
    'platform_triggers', pg_catalog.jsonb_build_array('COACH_WELCOME'),
    'coach_triggers', pg_catalog.jsonb_build_array('PROGRAM_ACTIVATED', 'INACTIVITY_72H', 'MILESTONE_S4', 'MILESTONE_S8',
      'MILESTONE_S10', 'BADGE_AWARDED'),
    'platform_segments', pg_catalog.jsonb_build_array('ALL_COACHES', 'PLAN_IGNICION', 'PLAN_EVOLUCION', 'PLAN_ELITE',
      'NEAR_CAPACITY', 'AT_CAPACITY'),
    'coach_segments', pg_catalog.jsonb_build_array('ALL_ATHLETES', 'ACTIVE_PROGRAM'),
    'near_capacity_ratio', 0.8);
$$;

create or replace function private.genesis_email_hash(p_email text)
returns text
language sql
immutable
set search_path to ''
as $$
  select pg_catalog.encode(extensions.digest(pg_catalog.convert_to(pg_catalog.lower(pg_catalog.btrim(p_email)), 'UTF8'), 'sha256'), 'hex');
$$;

create or replace function private.genesis_email_token_hash(p_token text)
returns text
language sql
immutable
set search_path to ''
as $$
  select pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
$$;

create or replace function private.genesis_email_log(p_outbox bigint, p_kind text, p_reason text, p_detail jsonb)
returns void
language sql
volatile
security definer
set search_path to ''
as $$
  insert into private.email_events (outbox_id, kind, reason, detail) values (p_outbox, p_kind, p_reason, p_detail);
$$;

create or replace function private.genesis_email_audit(p_actor uuid, p_role text, p_action text, p_entity text, p_entity_id uuid,
  p_detail jsonb)
returns void
language sql
volatile
security definer
set search_path to ''
as $$
  insert into private.email_audit (actor_id, actor_role, action, entity, entity_id, detail)
  values (p_actor, p_role, p_action, p_entity, p_entity_id, p_detail);
$$;

-- Coach con licencia Élite y cuenta activa (la misma regla que private.genesis_current_coach_is_elite de F0, por id).
create or replace function private.genesis_email_coach_elite(p_coach uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(exists (
    select 1 from public.coaches_profile cp join public.users_master u on u.id = cp.user_id
    where cp.id = p_coach and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE' and cp.b2b_plan = 'ELITE'), false);
$$;

-- Marca visible del remitente: Genesis para la plataforma; nombre de la marca Élite (F7.2b: coaches_profile.full_name), su
-- preajuste de tema y su Instagram (lo valida el renderizador con normalizeInstagramHandle). Sin datos del atleta.
create or replace function private.genesis_email_brand(p_coach uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select case when p_coach is null then
      pg_catalog.jsonb_build_object('kind', 'PLATFORM', 'name', 'Genesis', 'themeId', 'dark', 'instagram', null)
    else (
      select pg_catalog.jsonb_build_object('kind', 'COACH',
        'name', pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(nullif(pg_catalog.btrim(cp.full_name), ''),
          nullif(pg_catalog.btrim(u.full_name::text), ''), 'Coach'), '[[:cntrl:]<>"\\]', '', 'g')), 60),
        'themeId', coalesce(nullif(cp.theme_id, ''), 'dark'),
        'instagram', nullif(pg_catalog.btrim(cp.instagram_handle), ''))
      from public.coaches_profile cp join public.users_master u on u.id = cp.user_id
      where cp.id = p_coach)
  end;
$$;

-- Nombre de pila para el saludo (sin apellidos ni otros datos del perfil).
create or replace function private.genesis_email_first_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path to ''
as $$
  select nullif(pg_catalog.left(pg_catalog.split_part(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(
      (select nullif(pg_catalog.btrim(ap.full_name), '') from public.athletes_profile ap where ap.user_id = p_user),
      (select nullif(pg_catalog.btrim(cp.full_name), '') from public.coaches_profile cp where cp.user_id = p_user),
      (select nullif(pg_catalog.btrim(um.full_name::text), '') from public.users_master um where um.id = p_user), ''),
    '[[:cntrl:]<>"\\]', '', 'g')), ' ', 1), 40), '');
$$;

-- Comprobación única de un destinatario en el instante actual (al encolar, al previsualizar la audiencia y al reclamar).
-- Orden: cuenta → licencia y relación → propósito y consentimiento → correo verificado → supresión. Devuelve {ok, reason} o
-- {ok, email, email_hash, locale, first_name, athlete_id}. El correo nunca sale hacia el navegador (solo el procesador).
create or replace function private.genesis_email_recipient_check(p_recipient uuid, p_coach uuid, p_purpose text,
  p_athlete uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_role text;
  v_status text;
  v_ap_id uuid;
  v_ap_coach uuid;
  v_email text;
  v_confirmed timestamptz;
  v_hash text;
  v_locale text;
begin
  select um.role::text, um.account_status::text into v_role, v_status from public.users_master um where um.id = p_recipient;
  if v_role is null then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'RECIPIENT_NOT_FOUND');
  end if;
  if v_status <> 'ACTIVE' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'ACCOUNT_INACTIVE');
  end if;
  if p_coach is null then
    -- Plataforma: solo coaches. Los atletas (asignados o no) quedan fuera de lo comercial y de las automatizaciones.
    if v_role <> 'COACH' then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'RECIPIENT_NOT_ALLOWED');
    end if;
  else
    if not private.genesis_email_coach_elite(p_coach) then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'LICENSE_NOT_ELITE');
    end if;
    if v_role <> 'ATHLETE' then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'RECIPIENT_NOT_ALLOWED');
    end if;
    select ap.id, ap.coach_id into v_ap_id, v_ap_coach from public.athletes_profile ap where ap.user_id = p_recipient;
    if v_ap_id is null or v_ap_coach is distinct from p_coach or (p_athlete is not null and v_ap_id <> p_athlete) then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'RELATIONSHIP_CHANGED');
    end if;
  end if;

  if p_purpose = 'OPERATIONAL' then
    if p_coach is not null then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'PURPOSE_NOT_ALLOWED');
    end if;
    if exists (select 1 from private.email_preferences ep where ep.user_id = p_recipient and ep.category = 'OPERATIONAL'
               and not ep.granted) then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'NO_CONSENT');
    end if;
  elsif p_purpose = 'ARTICLES_OFFERS' then
    -- «Artículos y ofertas» de F6 habla de Genesis: nunca autoriza a un coach.
    if p_coach is not null then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'PURPOSE_NOT_ALLOWED');
    end if;
    if not exists (select 1 from private.email_preferences ep where ep.user_id = p_recipient and ep.category = 'ARTICLES_OFFERS'
                   and ep.granted) then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'NO_CONSENT');
    end if;
  elsif p_purpose = 'COACH_FOLLOW_UP' then
    if p_coach is null then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'PURPOSE_NOT_ALLOWED');
    end if;
    if not exists (select 1 from private.email_preferences ep where ep.user_id = p_recipient and ep.category = 'COACH_FOLLOW_UP'
                   and ep.granted) then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'NO_CONSENT');
    end if;
    if not exists (select 1 from private.email_coach_consents c where c.athlete_user_id = p_recipient and c.coach_id = p_coach
                   and c.purpose = 'COACH_FOLLOW_UP' and c.granted) then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'NO_COACH_SCOPE');
    end if;
  elsif p_purpose = 'COACH_OFFERS' then
    if p_coach is null then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'PURPOSE_NOT_ALLOWED');
    end if;
    if not exists (select 1 from private.email_coach_consents c where c.athlete_user_id = p_recipient and c.coach_id = p_coach
                   and c.purpose = 'COACH_OFFERS' and c.granted) then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'NO_CONSENT');
    end if;
  else
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'PURPOSE_NOT_ALLOWED');
  end if;

  -- Correo vigente y verificado en Auth (durante un cambio pendiente, Auth conserva la dirección confirmada anterior).
  select u.email::text, u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = p_recipient;
  if v_email is null or v_confirmed is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'EMAIL_UNVERIFIED');
  end if;
  v_hash := private.genesis_email_hash(v_email);
  if exists (select 1 from private.email_suppressions s where s.email_hash = v_hash) then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'SUPPRESSED');
  end if;
  select up.preferred_locale into v_locale from public.user_preferences up where up.user_id = p_recipient;
  return pg_catalog.jsonb_build_object('ok', true, 'email', v_email, 'email_hash', v_hash, 'locale', coalesce(v_locale, 'es'),
    'first_name', private.genesis_email_first_name(p_recipient), 'athlete_id', v_ap_id);
end;
$$;

-- ¿Recibe hoy correo de este propósito? (para la página de baja: «ya estabas dado de baja»).
create or replace function private.genesis_email_consent_granted(p_user uuid, p_coach uuid, p_purpose text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select case
    when p_purpose = 'ARTICLES_OFFERS' then exists (select 1 from private.email_preferences ep where ep.user_id = p_user
      and ep.category = 'ARTICLES_OFFERS' and ep.granted)
    else exists (select 1 from private.email_coach_consents c where c.athlete_user_id = p_user and c.coach_id = p_coach
      and c.purpose = p_purpose and c.granted)
  end;
$$;

-- Decisión en las preferencias de F6 con la MISMA semántica que public.genesis_email_preferences: solo un cambio real se
-- registra (fila y evento), con idioma, versión del texto y origen. Devuelve true si cambió algo.
create or replace function private.genesis_email_f6_set(p_user uuid, p_category text, p_granted boolean, p_locale text,
  p_version text, p_source text)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_role text;
  v_audience text;
begin
  select um.role::text into v_role from public.users_master um where um.id = p_user;
  v_audience := case v_role when 'ATHLETE' then 'B2B2C' when 'COACH' then 'B2B' end;
  if v_audience is null or (p_category = 'COACH_FOLLOW_UP' and v_audience <> 'B2B2C')
     or p_category not in ('OPERATIONAL', 'COACH_FOLLOW_UP', 'ARTICLES_OFFERS') then
    return false;
  end if;
  if exists (select 1 from private.email_preferences ep where ep.user_id = p_user and ep.category = p_category
             and ep.granted = p_granted) then
    return false;
  end if;
  insert into private.email_preferences as ep (user_id, category, granted, audience, locale, text_version, source)
  values (p_user, p_category, p_granted, v_audience, p_locale, p_version, p_source)
  on conflict (user_id, category) do update set granted = excluded.granted, audience = excluded.audience,
    locale = excluded.locale, text_version = excluded.text_version, source = excluded.source, decided_at = now(),
    revision = ep.revision + 1;
  insert into private.email_preference_events (user_id, category, granted, audience, locale, text_version, source)
  values (p_user, p_category, p_granted, v_audience, p_locale, p_version, p_source);
  return true;
end;
$$;

-- Consentimiento con ámbito de coach: misma semántica (solo cambios reales; revocar algo nunca concedido no deja rastro).
create or replace function private.genesis_email_scoped_set(p_user uuid, p_coach uuid, p_purpose text, p_granted boolean,
  p_locale text, p_version text, p_source text)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $$
begin
  if exists (select 1 from private.email_coach_consents c where c.athlete_user_id = p_user and c.coach_id = p_coach
             and c.purpose = p_purpose and c.granted = p_granted) then
    return false;
  end if;
  if not p_granted and not exists (select 1 from private.email_coach_consents c where c.athlete_user_id = p_user
                                   and c.coach_id = p_coach and c.purpose = p_purpose) then
    return false;
  end if;
  insert into private.email_coach_consents as c (athlete_user_id, coach_id, purpose, granted, locale, text_version, source)
  values (p_user, p_coach, p_purpose, p_granted, p_locale, p_version, p_source)
  on conflict (athlete_user_id, coach_id, purpose) do update set granted = excluded.granted, locale = excluded.locale,
    text_version = excluded.text_version, source = excluded.source, decided_at = now(), revision = c.revision + 1;
  insert into private.email_coach_consent_events (athlete_user_id, coach_id, purpose, granted, locale, text_version, source)
  values (p_user, p_coach, p_purpose, p_granted, p_locale, p_version, p_source);
  return true;
end;
$$;

-- Una revocación bloquea lo pendiente (lo que ya está en manos del proveedor no se puede retirar).
create or replace function private.genesis_email_skip_for_consent(p_user uuid, p_coach uuid, p_purposes text[], p_any_coach boolean,
  p_reason text)
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_n integer;
begin
  with s as (
    update private.email_outbox o set status = 'skipped', reason = p_reason, settled_at = now(), updated_at = now(), snapshot = null
    where o.recipient_id = p_user and o.status = 'queued' and o.purpose = any (p_purposes)
      and (p_any_coach or o.coach_id is not distinct from p_coach)
    returning o.id)
  insert into private.email_events (outbox_id, kind, reason) select s.id, 'SKIPPED', p_reason from s;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Validación del contenido de una campaña ({es, en} con asunto, preencabezado, cuerpo en texto y botón opcional con enlace
-- HTTPS). p_complete = false admite un borrador a medias (pero valida formatos y enlaces); true exige lo necesario para
-- programar. Devuelve NULL o el campo con error. Misma regla que src/utils/emailTemplates.js (validateCampaignContent).
create or replace function private.genesis_email_content_error(p_content jsonb, p_complete boolean)
returns text
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_loc text;
  v_c jsonb;
  v_n integer := 0;
  v_text text;
  v_label text;
  v_url text;
  v_field text;
begin
  if p_content is null or pg_catalog.jsonb_typeof(p_content) <> 'object' then
    return 'content';
  end if;
  if exists (select 1 from pg_catalog.jsonb_object_keys(p_content) k where k not in ('es', 'en')) then
    return 'locale';
  end if;
  foreach v_loc in array array['es', 'en'] loop
    v_c := p_content -> v_loc;
    if v_c is null or pg_catalog.jsonb_typeof(v_c) = 'null' then
      continue;
    end if;
    if pg_catalog.jsonb_typeof(v_c) <> 'object' then
      return v_loc;
    end if;
    if exists (select 1 from pg_catalog.jsonb_object_keys(v_c) k where k not in ('subject', 'preheader', 'body', 'cta_label', 'cta_url')) then
      return v_loc || '.field';
    end if;
    foreach v_field in array array['subject', 'preheader', 'body', 'cta_label', 'cta_url'] loop
      if v_c ? v_field and pg_catalog.jsonb_typeof(v_c -> v_field) not in ('string', 'null') then
        return v_loc || '.' || v_field;
      end if;
    end loop;
    v_text := coalesce(v_c ->> 'subject', '');
    if v_text <> pg_catalog.btrim(v_text) or pg_catalog.char_length(v_text) > 120 or v_text ~ '[[:cntrl:]]'
       or (p_complete and pg_catalog.char_length(v_text) = 0) then
      return v_loc || '.subject';
    end if;
    v_text := coalesce(v_c ->> 'preheader', '');
    if v_text <> pg_catalog.btrim(v_text) or pg_catalog.char_length(v_text) > 140 or v_text ~ '[[:cntrl:]]' then
      return v_loc || '.preheader';
    end if;
    v_text := coalesce(v_c ->> 'body', '');
    if pg_catalog.char_length(v_text) > 5000 or pg_catalog.replace(v_text, pg_catalog.chr(10), '') ~ '[[:cntrl:]]'
       or (p_complete and pg_catalog.char_length(pg_catalog.btrim(v_text)) = 0) then
      return v_loc || '.body';
    end if;
    v_label := coalesce(v_c ->> 'cta_label', '');
    v_url := coalesce(v_c ->> 'cta_url', '');
    if v_label <> pg_catalog.btrim(v_label) or pg_catalog.char_length(v_label) > 40 or v_label ~ '[[:cntrl:]]' then
      return v_loc || '.cta_label';
    end if;
    if v_url <> '' and (pg_catalog.char_length(v_url) > 500
        or v_url !~ '^https://[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+(:[0-9]{1,5})?(/[^[:space:][:cntrl:]<>"''`\\]*)?$') then
      return v_loc || '.cta_url';
    end if;
    if (v_label = '') <> (v_url = '') and (p_complete or v_url <> '') then
      return v_loc || '.cta';
    end if;
    if pg_catalog.char_length(coalesce(v_c ->> 'subject', '')) > 0 or pg_catalog.char_length(coalesce(v_c ->> 'body', '')) > 0 then
      v_n := v_n + 1;
    end if;
  end loop;
  if p_complete and v_n = 0 then
    return 'empty';
  end if;
  return null;
end;
$$;

-- ------------------------------------------------------------------------------------------------- 3. audiencia y hechos
-- Miembros de un segmento en el instante actual (sin consentimiento: eso lo decide genesis_email_recipient_check).
create or replace function private.genesis_email_segment_members(p_kind text, p_coach uuid, p_segment text, p_now timestamptz)
returns table (user_id uuid, athlete_id uuid)
language sql
stable
security definer
set search_path to ''
as $$
  select ap.user_id, ap.id
  from public.athletes_profile ap
  where p_kind = 'COACH' and ap.coach_id = p_coach
    and (p_segment = 'ALL_ATHLETES'
      or (p_segment = 'ACTIVE_PROGRAM' and exists (select 1 from public.athlete_programs p where p.athlete_id = ap.id
          and p.coach_id = p_coach and p.status = 'ACTIVE' and p.ends_at > p_now)))
  union all
  select cp.user_id, null::uuid
  from public.coaches_profile cp
  join public.users_master u on u.id = cp.user_id
  where p_kind = 'PLATFORM' and u.role::text = 'COACH'
    and (p_segment = 'ALL_COACHES'
      or (p_segment = 'PLAN_IGNICION' and cp.b2b_plan = 'IGNICION')
      or (p_segment = 'PLAN_EVOLUCION' and cp.b2b_plan = 'EVOLUCION')
      or (p_segment = 'PLAN_ELITE' and cp.b2b_plan = 'ELITE')
      -- Capacidad (F0: 5/15/149 atletas con plaza ocupada): estado ACTUAL, revalidado al enviar; no es un hecho histórico.
      or (p_segment in ('NEAR_CAPACITY', 'AT_CAPACITY') and private.genesis_coach_plan_athlete_cap(cp.b2b_plan) > 0
        and private.genesis_coach_active_athlete_count(cp.id, null) >= case when p_segment = 'AT_CAPACITY'
          then private.genesis_coach_plan_athlete_cap(cp.b2b_plan)
          else pg_catalog.ceil(private.genesis_coach_plan_athlete_cap(cp.b2b_plan)
            * (private.genesis_email_params() ->> 'near_capacity_ratio')::numeric)::integer end));
$$;

-- Audiencia agregada: total del segmento, elegibles y exclusiones por motivo (sin nombres ni direcciones).
create or replace function private.genesis_email_audience(p_kind text, p_coach uuid, p_segment text, p_now timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  r record;
  v_check jsonb;
  v_total integer := 0;
  v_ok integer := 0;
  v_reasons jsonb := '{}'::jsonb;
  v_reason text;
  v_purpose text := case p_kind when 'PLATFORM' then 'ARTICLES_OFFERS' else 'COACH_OFFERS' end;
begin
  for r in select m.user_id, m.athlete_id from private.genesis_email_segment_members(p_kind, p_coach, p_segment, p_now) m loop
    v_total := v_total + 1;
    v_check := private.genesis_email_recipient_check(r.user_id, p_coach, v_purpose, r.athlete_id);
    if (v_check ->> 'ok')::boolean then
      v_ok := v_ok + 1;
    else
      v_reason := v_check ->> 'reason';
      v_reasons := pg_catalog.jsonb_set(v_reasons, array[v_reason], pg_catalog.to_jsonb(coalesce((v_reasons ->> v_reason)::integer, 0) + 1));
    end if;
  end loop;
  return pg_catalog.jsonb_build_object('segment', p_segment, 'purpose', v_purpose, 'total', v_total, 'eligible', v_ok,
    'excluded', v_reasons);
end;
$$;

-- ¿Sigue vigente el hecho que originó un envío automático? NULL si sí; si no, el motivo.
create or replace function private.genesis_email_event_check(p_template text, p_event_key text, p_coach uuid, p_athlete uuid,
  p_now timestamptz)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_id uuid;
  v_f jsonb;
begin
  if p_template = 'COACH_WELCOME' then
    return null;
  elsif p_template = 'PROGRAM_ACTIVATED' then
    v_id := pg_catalog.split_part(p_event_key, ':', 2)::uuid;
    if not exists (select 1 from public.athlete_programs p where p.id = v_id and p.coach_id = p_coach and p.athlete_id = p_athlete
                   and p.status in ('ACTIVE', 'SCHEDULED') and p.ends_at > p_now) then
      return 'EVENT_NO_LONGER_VALID';
    end if;
  elsif p_template = 'BADGE_AWARDED' then
    v_id := pg_catalog.split_part(p_event_key, ':', 2)::uuid;
    if not exists (select 1 from private.coach_badge_awards a where a.id = v_id and a.issuer_coach_id = p_coach
                   and a.athlete_id = p_athlete) then
      return 'EVENT_NO_LONGER_VALID';
    end if;
  elsif p_template in ('MILESTONE_S4', 'MILESTONE_S8', 'MILESTONE_S10') then
    v_id := pg_catalog.split_part(p_event_key, ':', 2)::uuid;
    if not exists (select 1 from public.athlete_programs p where p.id = v_id and p.coach_id = p_coach and p.athlete_id = p_athlete
                   and p.status = 'ACTIVE' and p.ends_at > p_now) then
      return 'EVENT_NO_LONGER_VALID';
    end if;
  elsif p_template = 'INACTIVITY_72H' then
    v_f := private.genesis_triage_inactivity(p_athlete,
      (select z.zone from private.genesis_triage_zones(array[p_athlete]) z), p_now);
    if v_f ->> 'status' is distinct from 'INACTIVE'
       or pg_catalog.split_part(p_event_key, ':', 3)
          <> (pg_catalog.floor(extract(epoch from (v_f ->> 'anchor')::timestamptz) * 1000000))::bigint::text then
      return 'EVENT_NO_LONGER_VALID';
    end if;
  else
    return 'EVENT_UNKNOWN';
  end if;
  return null;
end;
$$;

-- Encola con deduplicación. Comprueba al destinatario ANTES de encolar: si no es elegible deja la fila omitida con su motivo
-- (visible en los agregados) y la misma clave impide repetirla.
create or replace function private.genesis_email_enqueue(p_source text, p_rule_id uuid, p_rule_version integer, p_campaign uuid,
  p_revision uuid, p_coach uuid, p_template text, p_event_key text, p_event_at timestamptz, p_recipient uuid, p_athlete uuid,
  p_purpose text, p_vars jsonb, p_expires_at timestamptz, p_now timestamptz)
returns text
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_key text;
  v_check jsonb;
  v_id bigint;
  v_ok boolean;
begin
  v_key := case p_source
    when 'RULE' then pg_catalog.concat_ws(':', 'R', coalesce(p_coach::text, 'PLATFORM'), p_template, p_event_key, p_recipient::text, p_purpose)
    else pg_catalog.concat_ws(':', 'C', coalesce(p_coach::text, 'PLATFORM'), p_campaign::text, p_revision::text, p_recipient::text, p_purpose)
  end;
  if exists (select 1 from private.email_outbox o where o.dedupe_key = v_key) then
    return 'DUPLICATE';
  end if;
  v_check := private.genesis_email_recipient_check(p_recipient, p_coach, p_purpose, p_athlete);
  v_ok := (v_check ->> 'ok')::boolean;
  insert into private.email_outbox (dedupe_key, owner_kind, coach_id, source_kind, rule_id, rule_version, campaign_id, revision_id,
    template_key, event_key, event_at, recipient_id, athlete_id, purpose, mode, status, reason, available_at, expires_at, vars,
    email_hash, settled_at, created_at, updated_at)
  values (v_key, case when p_coach is null then 'PLATFORM' else 'COACH' end, p_coach, p_source, p_rule_id, p_rule_version,
    p_campaign, p_revision, p_template, p_event_key, p_event_at, p_recipient, p_athlete, p_purpose,
    (select s.delivery_mode from private.email_settings s where s.id),
    case when v_ok then 'queued' else 'skipped' end, case when v_ok then null else v_check ->> 'reason' end,
    p_now, p_expires_at, coalesce(p_vars, '{}'::jsonb), v_check ->> 'email_hash', case when v_ok then null else p_now end, p_now, p_now)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  if v_id is null then
    return 'DUPLICATE';
  end if;
  perform private.genesis_email_log(v_id, case when v_ok then 'ENQUEUED' else 'SKIPPED' end,
    case when v_ok then null else v_check ->> 'reason' end, null);
  return case when v_ok then 'QUEUED' else 'SKIPPED' end;
end;
$$;

-- Materializa una campaña programada cuyo momento llegó: congela la lista a partir del criterio congelado y encola (cada
-- destinatario se revalida igualmente al enviar).
create or replace function private.genesis_email_materialize(p_campaign uuid, p_now timestamptz)
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_c private.email_campaigns;
  v_rev private.email_campaign_revisions;
  v_expires timestamptz;
  v_n integer := 0;
  r record;
begin
  select * into v_c from private.email_campaigns c where c.id = p_campaign for update skip locked;
  if v_c.id is null or v_c.status <> 'SCHEDULED' or v_c.scheduled_for > p_now then
    return 0;
  end if;
  if v_c.owner_kind = 'COACH' and not private.genesis_email_coach_elite(v_c.coach_id) then
    update private.email_campaigns set status = 'PAUSED', pause_reason = 'LICENSE_NOT_ELITE', paused_at = p_now, updated_at = p_now
    where id = v_c.id;
    perform private.genesis_email_audit(null, 'SYSTEM', 'CAMPAIGN_PAUSE', 'CAMPAIGN', v_c.id,
      pg_catalog.jsonb_build_object('reason', 'LICENSE_NOT_ELITE'));
    return 0;
  end if;
  select * into v_rev from private.email_campaign_revisions rv where rv.id = v_c.scheduled_revision_id;
  v_expires := p_now + pg_catalog.make_interval(days => (private.genesis_email_params() ->> 'campaign_window_days')::integer);
  update private.email_campaigns set status = 'SENDING', materialized_at = p_now, updated_at = p_now where id = v_c.id;
  for r in select m.user_id, m.athlete_id
           from private.genesis_email_segment_members(v_c.owner_kind, v_c.coach_id, v_rev.audience ->> 'segment', p_now) m
           order by m.user_id loop
    perform private.genesis_email_enqueue('CAMPAIGN', null, null, v_c.id, v_rev.id, v_c.coach_id, 'CAMPAIGN', null, p_now,
      r.user_id, r.athlete_id, v_rev.purpose, '{}'::jsonb, v_expires, p_now);
    v_n := v_n + 1;
  end loop;
  perform private.genesis_email_audit(null, 'SYSTEM', 'CAMPAIGN_MATERIALIZE', 'CAMPAIGN', v_c.id,
    pg_catalog.jsonb_build_object('revision', v_rev.revision_no, 'recipients', v_n));
  return v_n;
end;
$$;

-- Escaneo acotado: reglas activas (solo hechos posteriores a su activación y recientes) y campañas que tocan. Sin efectos si
-- el procesamiento está apagado o en pausa global. Lo llama el disparo periódico y, en pruebas, el procesador (SCAN).
create or replace function private.genesis_email_scan(p_now timestamptz default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.clock_timestamp());
  v_prm jsonb := private.genesis_email_params();
  v_days_map jsonb := private.genesis_ca_params() -> 'milestone_days';
  v_inactive_hours integer := (private.genesis_triage_params() ->> 'inactivity_hours')::integer;
  v_limit integer := (private.genesis_email_params() ->> 'scan_limit')::integer;
  v_rule private.email_rules;
  v_from timestamptz;
  v_hours integer;
  v_every integer;
  v_days integer;
  v_code text;
  v_at timestamptz;
  v_res text;
  v_f jsonb;
  v_queued integer := 0;
  v_skipped integer := 0;
  v_rules integer := 0;
  v_campaigns integer := 0;
  v_completed integer := 0;
  r record;
begin
  if not exists (select 1 from private.email_settings s where s.id and s.processing_enabled and not s.global_pause) then
    return pg_catalog.jsonb_build_object('ok', true, 'scanned', false);
  end if;
  -- Un solo escaneo a la vez (el disparo y una llamada manual pueden coincidir).
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('genesis_email_scan', 0)) then
    return pg_catalog.jsonb_build_object('ok', true, 'scanned', false, 'busy', true);
  end if;

  for v_rule in select er.* from private.email_rules er where er.enabled order by er.id loop
    if v_rule.owner_kind = 'COACH' and not private.genesis_email_coach_elite(v_rule.coach_id) then
      continue;
    end if;
    v_every := (v_prm -> 'scan_every_minutes' ->> v_rule.trigger_key)::integer;
    if v_every is not null and exists (select 1 from private.email_scan_state ss where ss.rule_id = v_rule.id
                                       and ss.last_scan_at > v_now - pg_catalog.make_interval(mins => v_every)) then
      continue;
    end if;
    v_hours := (v_prm -> 'event_max_age_hours' ->> v_rule.trigger_key)::integer;
    v_from := greatest(v_rule.activated_at, v_now - pg_catalog.make_interval(hours => v_hours));
    v_rules := v_rules + 1;

    if v_rule.trigger_key = 'COACH_WELCOME' then
      -- Alta aprobada de un coach (auditoría ACCOUNT_APPROVED de F0/C1); una bienvenida por coach.
      for r in select x.target, x.created_at from (
                 select pg_catalog.substring(a.details, '"target_user_id": "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"')::uuid as target,
                   pg_catalog.substring(a.details, '"target_role": "([A-Z_]+)"') as target_role, a.created_at
                 from public.audit_logs a
                 where a.event_type = 'ACCOUNT_APPROVED' and a.created_at >= v_from and a.created_at <= v_now) x
               where x.target is not null and x.target_role = 'COACH'
                 -- Solo lo aún no encolado (misma clave que genesis_email_enqueue): con más de scan_limit hechos en la ventana,
                 -- cada vuelta avanza en lugar de releer los mismos.
                 and not exists (select 1 from private.email_outbox o where o.dedupe_key = pg_catalog.concat_ws(':', 'R', 'PLATFORM',
                   'COACH_WELCOME', 'APPROVED:' || x.target::text, x.target::text, 'OPERATIONAL'))
               order by x.created_at limit v_limit loop
        v_res := private.genesis_email_enqueue('RULE', v_rule.id, v_rule.version, null, null, null, 'COACH_WELCOME',
          'APPROVED:' || r.target::text, r.created_at, r.target, null, 'OPERATIONAL', '{}'::jsonb,
          r.created_at + pg_catalog.make_interval(hours => v_hours + 24), v_now);
        v_queued := v_queued + (v_res = 'QUEUED')::integer;
        v_skipped := v_skipped + (v_res = 'SKIPPED')::integer;
      end loop;

    elsif v_rule.trigger_key = 'PROGRAM_ACTIVATED' then
      -- Fila creada por la activación del coach (genesis_coach_activate_athlete_program): created_at = instante de activación.
      for r in select p.id, p.created_at, ap.id as athlete_id, ap.user_id
               from public.athlete_programs p
               join public.athletes_profile ap on ap.id = p.athlete_id
               where p.coach_id = v_rule.coach_id and ap.coach_id = v_rule.coach_id
                 and p.created_at >= v_from and p.created_at <= v_now
                 and p.status in ('ACTIVE', 'SCHEDULED') and p.starts_at is not null and p.created_by is not null
                 and not exists (select 1 from private.email_outbox o where o.dedupe_key = pg_catalog.concat_ws(':', 'R',
                   v_rule.coach_id::text, 'PROGRAM_ACTIVATED', 'PROGRAM:' || p.id::text, ap.user_id::text, 'COACH_FOLLOW_UP'))
               order by p.created_at limit v_limit loop
        v_res := private.genesis_email_enqueue('RULE', v_rule.id, v_rule.version, null, null, v_rule.coach_id, 'PROGRAM_ACTIVATED',
          'PROGRAM:' || r.id::text, r.created_at, r.user_id, r.athlete_id, 'COACH_FOLLOW_UP', '{}'::jsonb,
          r.created_at + pg_catalog.make_interval(hours => v_hours + 24), v_now);
        v_queued := v_queued + (v_res = 'QUEUED')::integer;
        v_skipped := v_skipped + (v_res = 'SKIPPED')::integer;
      end loop;

    elsif v_rule.trigger_key = 'BADGE_AWARDED' then
      for r in select a.id, a.awarded_at, a.title, ap.id as athlete_id, ap.user_id
               from private.coach_badge_awards a
               join public.athletes_profile ap on ap.id = a.athlete_id
               where a.issuer_coach_id = v_rule.coach_id and ap.coach_id = v_rule.coach_id
                 and a.awarded_at >= v_from and a.awarded_at <= v_now
                 and not exists (select 1 from private.email_outbox o where o.dedupe_key = pg_catalog.concat_ws(':', 'R',
                   v_rule.coach_id::text, 'BADGE_AWARDED', 'BADGE:' || a.id::text, ap.user_id::text, 'COACH_FOLLOW_UP'))
               order by a.awarded_at limit v_limit loop
        v_res := private.genesis_email_enqueue('RULE', v_rule.id, v_rule.version, null, null, v_rule.coach_id, 'BADGE_AWARDED',
          'BADGE:' || r.id::text, r.awarded_at, r.user_id, r.athlete_id, 'COACH_FOLLOW_UP',
          pg_catalog.jsonb_build_object('badge_title', r.title),
          r.awarded_at + pg_catalog.make_interval(hours => v_hours + 24), v_now);
        v_queued := v_queued + (v_res = 'QUEUED')::integer;
        v_skipped := v_skipped + (v_res = 'SKIPPED')::integer;
      end loop;

    elsif v_rule.trigger_key in ('MILESTONE_S4', 'MILESTONE_S8', 'MILESTONE_S10') then
      -- Hito = días completos desde la fecha local de inicio (F7.2: S4 28, S8 56, S10 70) en un programa ACTIVO que dura más.
      v_code := pg_catalog.substr(v_rule.trigger_key, 11);
      v_days := (v_days_map ->> v_code)::integer;
      for r in with progs as (
                 select p.id, p.starts_at, p.ends_at, ap.id as athlete_id, ap.user_id
                 from public.athlete_programs p
                 join public.athletes_profile ap on ap.id = p.athlete_id
                 where p.coach_id = v_rule.coach_id and ap.coach_id = v_rule.coach_id and p.status = 'ACTIVE'
                   and p.starts_at <= v_now and p.ends_at > v_now
                 order by p.id limit v_limit)
               select g.*, z.zone from progs g
               join private.genesis_triage_zones(array(select g2.athlete_id from progs g2)) z on z.athlete_id = g.athlete_id loop
        v_at := (((r.starts_at at time zone r.zone)::date + v_days)::timestamp at time zone r.zone);
        if ((r.ends_at at time zone r.zone)::date - (r.starts_at at time zone r.zone)::date) > v_days
           and v_at >= v_from and v_at <= v_now then
          v_res := private.genesis_email_enqueue('RULE', v_rule.id, v_rule.version, null, null, v_rule.coach_id, v_rule.trigger_key,
            'MILESTONE:' || r.id::text || ':' || v_code, v_at, r.user_id, r.athlete_id, 'COACH_FOLLOW_UP',
            pg_catalog.jsonb_build_object('milestone', v_code, 'weeks', v_days / 7),
            v_at + pg_catalog.make_interval(hours => v_hours + 24), v_now);
          v_queued := v_queued + (v_res = 'QUEUED')::integer;
          v_skipped := v_skipped + (v_res = 'SKIPPED')::integer;
        end if;
      end loop;

    elsif v_rule.trigger_key = 'INACTIVITY_72H' then
      -- Señal de F4 (private.genesis_triage_inactivity): solo cuando es evaluable y vale INACTIVE. Un episodio por ancla.
      for r in with ath as (
                 select ap.id, ap.user_id
                 from public.athletes_profile ap
                 join public.users_master u on u.id = ap.user_id
                 where ap.coach_id = v_rule.coach_id and u.account_status::text = 'ACTIVE'
                   and upper(pg_catalog.btrim(coalesce(ap.b2c_plan, ''))) = 'ELITE'
                 order by ap.id limit v_limit)
               select a.id as athlete_id, a.user_id, z.zone from ath a
               join private.genesis_triage_zones(array(select a2.id from ath a2)) z on z.athlete_id = a.id loop
        v_f := private.genesis_triage_inactivity(r.athlete_id, r.zone, v_now);
        if v_f ->> 'status' = 'INACTIVE' then
          v_at := (v_f ->> 'anchor')::timestamptz + pg_catalog.make_interval(hours => v_inactive_hours);
          if v_at >= v_from then
            v_res := private.genesis_email_enqueue('RULE', v_rule.id, v_rule.version, null, null, v_rule.coach_id, 'INACTIVITY_72H',
              'INACTIVE:' || r.athlete_id::text || ':'
                || (pg_catalog.floor(extract(epoch from (v_f ->> 'anchor')::timestamptz) * 1000000))::bigint::text,
              v_at, r.user_id, r.athlete_id, 'COACH_FOLLOW_UP', '{}'::jsonb,
              v_at + pg_catalog.make_interval(hours => v_hours + 24), v_now);
            v_queued := v_queued + (v_res = 'QUEUED')::integer;
            v_skipped := v_skipped + (v_res = 'SKIPPED')::integer;
          end if;
        end if;
      end loop;
    end if;

    insert into private.email_scan_state (rule_id, last_scan_at) values (v_rule.id, v_now)
    on conflict (rule_id) do update set last_scan_at = excluded.last_scan_at;
  end loop;

  for r in select c.id from private.email_campaigns c where c.status = 'SCHEDULED' and c.scheduled_for <= v_now
           order by c.scheduled_for, c.id limit 20 loop
    perform private.genesis_email_materialize(r.id, v_now);
    v_campaigns := v_campaigns + 1;
  end loop;

  with done as (
    update private.email_campaigns c set status = 'COMPLETED', completed_at = v_now, updated_at = v_now
    where c.status = 'SENDING'
      and not exists (select 1 from private.email_outbox o where o.campaign_id = c.id and o.status in ('queued', 'sending'))
    returning c.id)
  select count(*) into v_completed from done;

  return pg_catalog.jsonb_build_object('ok', true, 'scanned', true, 'rules', v_rules, 'queued', v_queued, 'skipped', v_skipped,
    'campaigns', v_campaigns, 'completed', v_completed);
end;
$$;

-- ------------------------------------------------------------------------------------------------- 4. cuotas
-- Reserva una unidad en la cuota diaria global, la mensual global y la diaria del propietario, siempre en ese orden (las
-- filas bloqueadas serializan reclamaciones concurrentes sin interbloqueos). NULL si se reservó; si no, el motivo.
create or replace function private.genesis_email_quota_reserve(p_coach uuid, p_now timestamptz)
returns text
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_s private.email_settings;
  v_day date := (p_now at time zone 'UTC')::date;
  v_month date := pg_catalog.date_trunc('month', p_now at time zone 'UTC')::date;
  v_scope text := case when p_coach is null then 'PLATFORM' else 'COACH:' || p_coach::text end;
begin
  select * into v_s from private.email_settings s where s.id;
  insert into private.email_quota_usage (scope, period, period_start)
  values ('GLOBAL', 'DAY', v_day), ('GLOBAL', 'MONTH', v_month), (v_scope, 'DAY', v_day)
  on conflict do nothing;
  update private.email_quota_usage q set used = q.used + 1
  where q.scope = 'GLOBAL' and q.period = 'DAY' and q.period_start = v_day and q.used < v_s.global_daily_quota;
  if not found then
    return 'QUOTA_GLOBAL_DAILY';
  end if;
  update private.email_quota_usage q set used = q.used + 1
  where q.scope = 'GLOBAL' and q.period = 'MONTH' and q.period_start = v_month and q.used < v_s.global_monthly_quota;
  if not found then
    update private.email_quota_usage q set used = q.used - 1 where q.scope = 'GLOBAL' and q.period = 'DAY' and q.period_start = v_day;
    return 'QUOTA_GLOBAL_MONTHLY';
  end if;
  update private.email_quota_usage q set used = q.used + 1
  where q.scope = v_scope and q.period = 'DAY' and q.period_start = v_day and q.used < v_s.owner_daily_quota;
  if not found then
    update private.email_quota_usage q set used = q.used - 1 where q.scope = 'GLOBAL' and q.period = 'DAY' and q.period_start = v_day;
    update private.email_quota_usage q set used = q.used - 1 where q.scope = 'GLOBAL' and q.period = 'MONTH' and q.period_start = v_month;
    return 'QUOTA_OWNER_DAILY';
  end if;
  return null;
end;
$$;

-- Devuelve la unidad de un intento que el proveedor no aceptó (fallo transitorio, rechazo, plantilla inválida).
create or replace function private.genesis_email_quota_release(p_coach uuid, p_at timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_day date := (p_at at time zone 'UTC')::date;
  v_month date := pg_catalog.date_trunc('month', p_at at time zone 'UTC')::date;
  v_scope text := case when p_coach is null then 'PLATFORM' else 'COACH:' || p_coach::text end;
begin
  update private.email_quota_usage q set used = greatest(q.used - 1, 0)
  where q.scope = 'GLOBAL' and q.period = 'DAY' and q.period_start = v_day;
  update private.email_quota_usage q set used = greatest(q.used - 1, 0)
  where q.scope = 'GLOBAL' and q.period = 'MONTH' and q.period_start = v_month;
  update private.email_quota_usage q set used = greatest(q.used - 1, 0)
  where q.scope = v_scope and q.period = 'DAY' and q.period_start = v_day;
end;
$$;

-- ------------------------------------------------------------------------------------------------- 5. procesador
-- Reclamo atómico: recupera arriendos vencidos (dentro de la ventana de idempotencia del proveedor se reintenta con el MISMO
-- id de envío; fuera, queda «uncertain»), revalida cada envío (caducidad, origen, hecho, segmento, destinatario, dirección),
-- aplica frecuencia y cuotas y entrega al procesador lo justo para componer el mensaje. La llamada HTTP queda FUERA de esta
-- transacción.
create or replace function private.genesis_email_claim(p_lease uuid, p_limit integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_s private.email_settings;
  v_prm jsonb := private.genesis_email_params();
  v_key bytea;
  v_limit integer;
  r private.email_outbox;
  v_c private.email_campaigns;
  v_rev private.email_campaign_revisions;
  v_rule private.email_rules;
  v_check jsonb;
  v_reason text;
  v_items jsonb := '[]'::jsonb;
  v_claimed integer := 0;
  v_recovered integer := 0;
  v_deferred integer := 0;
  v_skipped integer := 0;
  v_day integer;
  v_week integer;
  v_first_day timestamptz;
  v_first_week timestamptz;
  v_until timestamptz;
  v_quota text;
  v_token text;
  v_snapshot jsonb;
  v_locale text;
  v_other text;
  v_content jsonb;
  v_stop text;
begin
  select * into v_s from private.email_settings s where s.id;
  if not coalesce(v_s.processing_enabled, false) then
    return pg_catalog.jsonb_build_object('ok', true, 'items', '[]'::jsonb, 'stopped', 'PROCESSING_DISABLED', 'mode', v_s.delivery_mode);
  end if;
  if v_s.global_pause then
    return pg_catalog.jsonb_build_object('ok', true, 'items', '[]'::jsonb, 'stopped', 'GLOBAL_PAUSE', 'mode', v_s.delivery_mode);
  end if;
  v_limit := least(greatest(coalesce(p_limit, v_s.batch_size), 1), v_s.batch_size);
  select k.secret into v_key from private.email_token_keys k where k.id;

  -- 1. Arriendos vencidos (proceso caído entre el envío y su registro).
  for r in select o.* from private.email_outbox o where o.status = 'sending' and o.lease_expires_at < v_now
           order by o.lease_expires_at limit 50 for update skip locked loop
    if r.first_attempt_at > v_now - pg_catalog.make_interval(hours => v_s.idempotency_window_hours) and r.attempts < v_s.max_attempts then
      update private.email_outbox set status = 'queued', lease_id = null, lease_expires_at = null, reason = 'LEASE_EXPIRED_RETRY',
        available_at = v_now, updated_at = v_now where id = r.id;
      perform private.genesis_email_log(r.id, 'LEASE_EXPIRED', 'LEASE_EXPIRED_RETRY', null);
    else
      update private.email_outbox set status = 'uncertain', lease_id = null, lease_expires_at = null, reason = 'LEASE_EXPIRED',
        settled_at = v_now, updated_at = v_now, snapshot = null where id = r.id;
      perform private.genesis_email_log(r.id, 'UNCERTAIN', 'LEASE_EXPIRED', null);
    end if;
    v_recovered := v_recovered + 1;
  end loop;

  -- 2. Envíos listos.
  for r in select o.* from private.email_outbox o
           where o.status = 'queued' and o.available_at <= v_now
             and (o.campaign_id is null or not exists (select 1 from private.email_campaigns c
                                                       where c.id = o.campaign_id and c.status = 'PAUSED'))
           order by o.available_at, o.id
           limit v_limit * 4
           for update of o skip locked loop
    exit when v_claimed >= v_limit;
    v_reason := null;
    v_check := null;
    if v_now > r.expires_at then
      v_reason := 'EXPIRED';
    end if;
    if v_reason is null and r.source_kind = 'CAMPAIGN' then
      select * into v_c from private.email_campaigns c where c.id = r.campaign_id;
      select * into v_rev from private.email_campaign_revisions rv where rv.id = r.revision_id;
      if v_c.id is null or v_c.status = 'CANCELLED' then
        v_reason := 'CAMPAIGN_CANCELLED';
      elsif v_c.status <> 'SENDING' then
        v_reason := 'CAMPAIGN_NOT_SENDING';
      elsif not exists (select 1 from private.genesis_email_segment_members(r.owner_kind, r.coach_id, v_rev.audience ->> 'segment', v_now) m
                        where m.user_id = r.recipient_id) then
        v_reason := 'SEGMENT_CHANGED';
      end if;
    elsif v_reason is null and r.source_kind = 'RULE' then
      select * into v_rule from private.email_rules er where er.id = r.rule_id;
      if v_rule.id is null or not v_rule.enabled or r.event_at < v_rule.activated_at then
        v_reason := 'RULE_DISABLED';
      else
        v_reason := private.genesis_email_event_check(r.template_key, r.event_key, r.coach_id, r.athlete_id, v_now);
      end if;
    end if;
    if v_reason is null then
      v_check := private.genesis_email_recipient_check(r.recipient_id, r.coach_id, r.purpose, r.athlete_id);
      if not (v_check ->> 'ok')::boolean then
        v_reason := v_check ->> 'reason';
      end if;
    end if;
    -- Un reintento nunca cambia de dirección: si el correo verificado cambió, se cierra (incierto si el intento anterior
    -- pudo llegar al proveedor).
    if v_reason is null and r.snapshot is not null and (r.snapshot ->> 'email_hash') is distinct from (v_check ->> 'email_hash') then
      v_reason := 'EMAIL_CHANGED';
    end if;
    if v_reason is not null then
      update private.email_outbox
      set status = case when r.reason in ('UNCERTAIN_RECONCILE', 'LEASE_EXPIRED_RETRY') then 'uncertain' else 'skipped' end,
        reason = v_reason, settled_at = v_now, updated_at = v_now, snapshot = null
      where id = r.id;
      perform private.genesis_email_log(r.id,
        case when r.reason in ('UNCERTAIN_RECONCILE', 'LEASE_EXPIRED_RETRY') then 'UNCERTAIN' else 'SKIPPED' end, v_reason, null);
      v_skipped := v_skipped + 1;
      continue;
    end if;
    -- El mismo destinatario en otro proceso a la vez: se deja para la siguiente vuelta (sin esperas ni interbloqueos).
    if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('genesis_email_rcpt:' || r.recipient_id::text, 0)) then
      continue;
    end if;
    -- Frecuencia por destinatario (no aplica a los avisos operativos ni a los reintentos).
    if r.purpose <> 'OPERATIONAL' and r.attempts = 0 then
      select count(*) filter (where o.last_attempt_at > v_now - interval '24 hours'), count(*),
             min(o.last_attempt_at) filter (where o.last_attempt_at > v_now - interval '24 hours'), min(o.last_attempt_at)
        into v_day, v_week, v_first_day, v_first_week
      from private.email_outbox o
      where o.recipient_id = r.recipient_id and o.id <> r.id and o.purpose <> 'OPERATIONAL'
        and o.status in ('sending', 'sandbox_logged', 'accepted', 'delivered', 'bounced', 'complained', 'uncertain')
        and o.last_attempt_at > v_now - interval '7 days';
      v_until := null;
      if v_day >= v_s.recipient_daily_limit then
        v_until := coalesce(v_first_day, v_now) + interval '24 hours';
      end if;
      if v_week >= v_s.recipient_weekly_limit then
        v_until := greatest(v_until, coalesce(v_first_week, v_now) + interval '7 days');
      end if;
      if v_until is not null then
        if v_until > r.expires_at then
          update private.email_outbox set status = 'skipped', reason = 'FREQUENCY_LIMIT', settled_at = v_now, updated_at = v_now
          where id = r.id;
          perform private.genesis_email_log(r.id, 'SKIPPED', 'FREQUENCY_LIMIT', null);
          v_skipped := v_skipped + 1;
        else
          update private.email_outbox set available_at = v_until, reason = 'FREQUENCY_LIMIT', updated_at = v_now where id = r.id;
          perform private.genesis_email_log(r.id, 'DEFERRED', 'FREQUENCY_LIMIT', null);
          v_deferred := v_deferred + 1;
        end if;
        continue;
      end if;
    end if;
    -- Cuotas (lo que excede espera al siguiente periodo o se omite si caduca antes; sin coste). Agotada una cuota global, el
    -- resto de lo revisado en esta vuelta se aplaza también con su motivo (visible en el Centro de mando), sin más reservas.
    if v_stop is not null then
      v_quota := v_stop;
    else
      v_quota := private.genesis_email_quota_reserve(r.coach_id, v_now);
    end if;
    if v_quota is not null then
      v_until := case v_quota
        when 'QUOTA_GLOBAL_MONTHLY' then (pg_catalog.date_trunc('month', v_now at time zone 'UTC') + interval '1 month') at time zone 'UTC'
        else (pg_catalog.date_trunc('day', v_now at time zone 'UTC') + interval '1 day') at time zone 'UTC' end;
      if v_until > r.expires_at then
        update private.email_outbox set status = 'skipped', reason = v_quota, settled_at = v_now, updated_at = v_now where id = r.id;
        perform private.genesis_email_log(r.id, 'SKIPPED', v_quota, null);
        v_skipped := v_skipped + 1;
      else
        update private.email_outbox set available_at = v_until, reason = v_quota, updated_at = v_now where id = r.id;
        perform private.genesis_email_log(r.id, 'DEFERRED', v_quota, null);
        v_deferred := v_deferred + 1;
      end if;
      if v_quota <> 'QUOTA_OWNER_DAILY' then
        v_stop := v_quota;
      end if;
      continue;
    end if;
    -- Reclamar: entradas congeladas en el primer intento.
    if r.snapshot is null then
      v_locale := coalesce(v_check ->> 'locale', 'es');
      v_content := null;
      if r.source_kind = 'CAMPAIGN' then
        v_other := case v_locale when 'es' then 'en' else 'es' end;
        if v_rev.content -> v_locale is null or pg_catalog.jsonb_typeof(v_rev.content -> v_locale) <> 'object' then
          v_locale := v_other;
        end if;
        v_content := v_rev.content -> v_locale;
      end if;
      v_snapshot := pg_catalog.jsonb_build_object('to', v_check ->> 'email', 'email_hash', v_check ->> 'email_hash', 'locale', v_locale,
        'vars', coalesce(r.vars, '{}'::jsonb) || pg_catalog.jsonb_build_object('first_name', v_check ->> 'first_name'),
        'brand', private.genesis_email_brand(r.coach_id), 'content', v_content);
    else
      v_snapshot := r.snapshot;
    end if;
    update private.email_outbox
    set status = 'sending', lease_id = p_lease, lease_expires_at = v_now + pg_catalog.make_interval(secs => v_s.lease_seconds),
      attempts = attempts + 1, first_attempt_at = coalesce(first_attempt_at, v_now), last_attempt_at = v_now,
      snapshot = v_snapshot, email_hash = v_snapshot ->> 'email_hash', reason = null, updated_at = v_now
    where id = r.id;
    v_token := null;
    if r.purpose <> 'OPERATIONAL' then
      v_token := pg_catalog.translate(pg_catalog.rtrim(pg_catalog.encode(extensions.hmac(
        pg_catalog.convert_to('genesis-unsub:' || r.send_id::text, 'UTF8'), v_key, 'sha256'), 'base64'), '='), '+/', '-_');
      insert into private.email_unsubscribe_tokens (token_hash, outbox_id, user_id, purpose, coach_id, expires_at)
      values (private.genesis_email_token_hash(v_token), r.id, r.recipient_id, r.purpose, r.coach_id,
        v_now + pg_catalog.make_interval(days => (v_prm ->> 'token_ttl_days')::integer))
      on conflict (token_hash) do nothing;
    end if;
    perform private.genesis_email_log(r.id, 'CLAIMED', null, pg_catalog.jsonb_build_object('attempt', r.attempts + 1));
    v_items := v_items || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'send_id', r.send_id, 'mode', r.mode, 'attempt', r.attempts + 1, 'template', r.template_key, 'purpose', r.purpose,
      'to', v_snapshot ->> 'to', 'locale', v_snapshot ->> 'locale', 'vars', v_snapshot -> 'vars', 'brand', v_snapshot -> 'brand',
      'content', v_snapshot -> 'content',
      'unsubscribe', case when v_token is not null then pg_catalog.jsonb_build_object('token', v_token) end));
    v_claimed := v_claimed + 1;
  end loop;

  return pg_catalog.jsonb_build_object('ok', true, 'items', v_items, 'mode', v_s.delivery_mode, 'recovered', v_recovered,
    'deferred', v_deferred, 'skipped', v_skipped, 'stopped', v_stop);
end;
$$;

-- Liquidación de UN envío. Solo con el arriendo vigente; una respuesta tardía solo sirve para no dejar como incierto algo que
-- el proveedor sí aceptó. Simulación y envío real no se mezclan nunca.
create or replace function private.genesis_email_settle(p_lease uuid, p_result jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_s private.email_settings;
  r private.email_outbox;
  v_send uuid;
  v_outcome text := upper(coalesce(p_result ->> 'outcome', ''));
  v_code text := upper(coalesce(p_result ->> 'code', ''));
  v_msg text := nullif(p_result ->> 'provider_message_id', '');
  v_retry integer;
  v_detail jsonb;
  v_backoff jsonb := private.genesis_email_params() -> 'backoff_seconds';
  v_status text;
  v_reason text;
  v_until timestamptz;
  v_release boolean := false;
begin
  if p_result is null or pg_catalog.jsonb_typeof(p_result) <> 'object'
     or coalesce(p_result ->> 'send_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'GENESIS_EMAIL_SETTLE_INVALID' using errcode = '22023';
  end if;
  if v_outcome not in ('SANDBOX_LOGGED', 'ACCEPTED', 'RETRY', 'QUOTA_PROVIDER', 'UNCERTAIN', 'FAILED', 'RENDER_FAILED',
                       'IDEMPOTENCY_CONFLICT') then
    raise exception 'GENESIS_EMAIL_SETTLE_INVALID' using errcode = '22023';
  end if;
  v_send := (p_result ->> 'send_id')::uuid;
  if v_code !~ '^[A-Z0-9_]{2,60}$' then
    v_code := null;
  end if;
  if v_msg is not null and v_msg !~ '^[A-Za-z0-9._:-]{1,120}$' then
    v_msg := null;
  end if;
  v_retry := case when coalesce(p_result ->> 'retry_after_seconds', '') ~ '^[0-9]{1,6}$'
    then least((p_result ->> 'retry_after_seconds')::integer, 86400) else 0 end;
  v_detail := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'transport', case when p_result -> 'detail' ->> 'transport' in ('sandbox', 'http') then p_result -> 'detail' ->> 'transport' end,
    'html_bytes', case when coalesce(p_result -> 'detail' ->> 'html_bytes', '') ~ '^[0-9]{1,7}$' then (p_result -> 'detail' ->> 'html_bytes')::integer end,
    'text_bytes', case when coalesce(p_result -> 'detail' ->> 'text_bytes', '') ~ '^[0-9]{1,7}$' then (p_result -> 'detail' ->> 'text_bytes')::integer end,
    'list_unsubscribe', case when p_result -> 'detail' -> 'list_unsubscribe' in ('true'::jsonb, 'false'::jsonb) then p_result -> 'detail' -> 'list_unsubscribe' end,
    'live_blocked', case when p_result -> 'detail' -> 'live_blocked' in ('true'::jsonb, 'false'::jsonb) then p_result -> 'detail' -> 'live_blocked' end,
    'code', v_code));

  select * into v_s from private.email_settings s where s.id;
  select * into r from private.email_outbox o where o.send_id = v_send for update;
  if r.id is null then
    return pg_catalog.jsonb_build_object('send_id', v_send, 'applied', false, 'code', 'NOT_FOUND');
  end if;
  if (v_outcome = 'SANDBOX_LOGGED' and r.mode <> 'sandbox') or (v_outcome = 'ACCEPTED' and r.mode <> 'live') then
    raise exception 'GENESIS_EMAIL_SETTLE_MODE_MISMATCH' using errcode = '22023';
  end if;

  if r.status <> 'sending' or r.lease_id is distinct from p_lease then
    if v_outcome in ('ACCEPTED', 'SANDBOX_LOGGED') and r.status in ('queued', 'uncertain') then
      update private.email_outbox
      set status = lower(v_outcome), provider_message_id = coalesce(v_msg, provider_message_id), reason = 'LATE_SETTLE',
        lease_id = null, lease_expires_at = null, settled_at = v_now, updated_at = v_now, snapshot = null
      where id = r.id;
      perform private.genesis_email_log(r.id, v_outcome, 'LATE_SETTLE', v_detail);
      return pg_catalog.jsonb_build_object('send_id', v_send, 'applied', true, 'late', true, 'status', lower(v_outcome));
    end if;
    perform private.genesis_email_log(r.id, 'LATE_SETTLE_IGNORED', null, pg_catalog.jsonb_build_object('outcome', v_outcome));
    return pg_catalog.jsonb_build_object('send_id', v_send, 'applied', false, 'code', 'LEASE_LOST', 'status', r.status);
  end if;

  if v_outcome = 'SANDBOX_LOGGED' then
    v_status := 'sandbox_logged';
  elsif v_outcome = 'ACCEPTED' then
    v_status := 'accepted';
  elsif v_outcome = 'RETRY' then
    v_release := true;
    if r.attempts >= v_s.max_attempts then
      v_status := 'failed';
      v_reason := 'MAX_ATTEMPTS';
    else
      v_status := 'queued';
      v_reason := coalesce(v_code, 'TRANSIENT_ERROR');
      v_until := v_now + pg_catalog.make_interval(secs => greatest(v_retry,
        (v_backoff ->> least(greatest(r.attempts - 1, 0), pg_catalog.jsonb_array_length(v_backoff) - 1))::integer));
    end if;
  elsif v_outcome = 'QUOTA_PROVIDER' then
    v_release := true;
    v_status := 'queued';
    v_reason := 'QUOTA_PROVIDER';
    v_until := case when v_code = 'MONTHLY_QUOTA_EXCEEDED'
      then (pg_catalog.date_trunc('month', v_now at time zone 'UTC') + interval '1 month') at time zone 'UTC'
      else (pg_catalog.date_trunc('day', v_now at time zone 'UTC') + interval '1 day') at time zone 'UTC' end;
    if v_until > r.expires_at then
      v_status := 'skipped';
      v_until := null;
    end if;
  elsif v_outcome = 'UNCERTAIN' then
    -- Respuesta perdida: dentro de la ventana de idempotencia, reintentar con el mismo id ES la reconciliación (el proveedor
    -- devuelve el resultado original sin enviar otra vez). Fuera de la ventana no se reintenta.
    if r.first_attempt_at > v_now - pg_catalog.make_interval(hours => v_s.idempotency_window_hours) and r.attempts < v_s.max_attempts then
      v_status := 'queued';
      v_reason := 'UNCERTAIN_RECONCILE';
      v_until := v_now + pg_catalog.make_interval(secs => greatest(v_retry, 60));
    else
      v_status := 'uncertain';
      v_reason := coalesce(v_code, 'UNCERTAIN');
    end if;
  elsif v_outcome = 'FAILED' then
    v_release := true;
    v_status := 'failed';
    v_reason := coalesce(v_code, 'PROVIDER_REJECTED');
  elsif v_outcome = 'RENDER_FAILED' then
    v_release := true;
    v_status := 'failed';
    v_reason := 'TEMPLATE_INVALID';
  else
    v_status := 'uncertain';
    v_reason := 'IDEMPOTENCY_CONFLICT';
  end if;

  update private.email_outbox
  set status = v_status, reason = v_reason,
    provider_message_id = case when v_status = 'accepted' then coalesce(v_msg, provider_message_id) else provider_message_id end,
    available_at = coalesce(v_until, available_at), lease_id = null, lease_expires_at = null,
    attempts = case when v_outcome = 'QUOTA_PROVIDER' then greatest(attempts - 1, 0) else attempts end,
    settled_at = case when v_status = 'queued' then null else v_now end,
    snapshot = case when v_status = 'queued' then snapshot else null end,
    updated_at = v_now
  where id = r.id;
  if v_release then
    perform private.genesis_email_quota_release(r.coach_id, r.last_attempt_at);
  end if;
  perform private.genesis_email_log(r.id, case v_status
      when 'queued' then case when v_outcome = 'UNCERTAIN' then 'RECONCILE_RETRY' else 'RETRY' end
      else upper(v_status) end, v_reason, v_detail);
  return pg_catalog.jsonb_build_object('send_id', v_send, 'applied', true, 'status', v_status, 'reason', v_reason);
end;
$$;

create or replace function public.genesis_email_worker(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_action text := upper(pg_catalog.btrim(coalesce(p_action, '')));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_lease uuid;
begin
  if pg_catalog.jsonb_typeof(v_payload) <> 'object' or pg_catalog.pg_column_size(v_payload) > 16384 then
    raise exception 'GENESIS_EMAIL_WORKER_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  if v_action = 'SCAN' then
    return private.genesis_email_scan(null);
  end if;
  if coalesce(v_payload ->> 'lease_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'GENESIS_EMAIL_WORKER_LEASE_REQUIRED' using errcode = '22023';
  end if;
  v_lease := (v_payload ->> 'lease_id')::uuid;
  if v_action = 'CLAIM' then
    return private.genesis_email_claim(v_lease, case when coalesce(v_payload ->> 'limit', '') ~ '^[0-9]{1,3}$'
      then (v_payload ->> 'limit')::integer end);
  elsif v_action = 'SETTLE' then
    return private.genesis_email_settle(v_lease, v_payload -> 'result');
  end if;
  raise exception 'GENESIS_EMAIL_WORKER_ACTION_INVALID' using errcode = '22023';
end;
$$;

-- ------------------------------------------------------------------------------------------------- 6. baja y webhook
-- Baja por token (sin sesión). DESCRIBE no cambia nada (lo usa la página de confirmación); APPLY retira el consentimiento del
-- propósito y remitente del token una sola vez (idempotente) y omite lo pendiente. Nunca devuelve direcciones ni ids.
create or replace function public.genesis_email_unsubscribe(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_action text := upper(pg_catalog.btrim(coalesce(p_action, '')));
  v_token text := coalesce(p_payload ->> 'token', '');
  v_channel text := upper(coalesce(p_payload ->> 'channel', ''));
  v_t private.email_unsubscribe_tokens;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_brand jsonb;
  v_locale text;
  v_version text := private.genesis_email_params() ->> 'unsubscribe_text_version';
  v_changed boolean := false;
begin
  if v_token !~ '^[A-Za-z0-9_-]{43}$' then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'TOKEN_INVALID');
  end if;
  select * into v_t from private.email_unsubscribe_tokens t where t.token_hash = private.genesis_email_token_hash(v_token) for update;
  if v_t.token_hash is null or v_t.revoked_at is not null then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'TOKEN_INVALID');
  end if;
  if v_t.expires_at < v_now then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'TOKEN_EXPIRED');
  end if;
  -- Revocación: un enlace solo vale mientras la cuenta conserve la dirección a la que se envió (tras un cambio de correo, el
  -- buzón anterior ya no decide). DESCRIBE no escribe nada; APPLY deja el token revocado.
  if (select o.email_hash from private.email_outbox o where o.id = v_t.outbox_id) is distinct from
     (select private.genesis_email_hash(u.email::text) from auth.users u where u.id = v_t.user_id) then
    if v_action = 'APPLY' then
      update private.email_unsubscribe_tokens set revoked_at = v_now where token_hash = v_t.token_hash;
    end if;
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'TOKEN_INVALID');
  end if;
  v_brand := private.genesis_email_brand(v_t.coach_id);
  if v_action = 'DESCRIBE' then
    return pg_catalog.jsonb_build_object('ok', true, 'purpose', v_t.purpose, 'sender', v_brand ->> 'name',
      'senderKind', v_brand ->> 'kind', 'alreadyApplied', not private.genesis_email_consent_granted(v_t.user_id, v_t.coach_id, v_t.purpose));
  elsif v_action <> 'APPLY' then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'ACTION_INVALID');
  end if;
  if v_channel not in ('ONE_CLICK', 'PAGE') then
    return pg_catalog.jsonb_build_object('ok', false, 'code', 'CHANNEL_INVALID');
  end if;
  select up.preferred_locale into v_locale from public.user_preferences up where up.user_id = v_t.user_id;
  v_locale := coalesce(v_locale, 'es');
  if v_t.purpose = 'ARTICLES_OFFERS' then
    v_changed := private.genesis_email_f6_set(v_t.user_id, 'ARTICLES_OFFERS', false, v_locale, v_version, 'UNSUBSCRIBE');
  else
    v_changed := private.genesis_email_scoped_set(v_t.user_id, v_t.coach_id, v_t.purpose, false, v_locale, v_version, 'UNSUBSCRIBE');
  end if;
  update private.email_unsubscribe_tokens set used_at = coalesce(used_at, v_now) where token_hash = v_t.token_hash;
  perform private.genesis_email_skip_for_consent(v_t.user_id, v_t.coach_id, array[v_t.purpose], false, 'CONSENT_REVOKED');
  if v_changed then
    perform private.genesis_email_log(v_t.outbox_id, 'UNSUBSCRIBED', v_channel, null);
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'applied', v_changed, 'purpose', v_t.purpose, 'sender', v_brand ->> 'name',
    'senderKind', v_brand ->> 'kind');
end;
$$;

-- Evento de entrega ya verificado por la función Edge (firma sobre el cuerpo original). Se deduplica por id de evento ANTES de
-- tocar estados; los estados solo avanzan (aceptado < entregado < rebote < queja). Un evento del modo simulado solo afecta a
-- envíos simulados y uno real solo a envíos reales. Rebote definitivo o queja → supresión de la dirección (por hash).
create or replace function public.genesis_email_provider_event(p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_provider text := lower(coalesce(p_payload ->> 'provider', ''));
  v_event_id text := coalesce(p_payload ->> 'event_id', '');
  v_type text := lower(coalesce(p_payload ->> 'type', ''));
  v_send uuid;
  v_msg text := nullif(p_payload ->> 'provider_message_id', '');
  v_bounce text := lower(coalesce(p_payload ->> 'bounce_type', ''));
  v_at timestamptz;
  v_inserted boolean;
  r private.email_outbox;
  v_new text;
  v_rank_old integer;
  v_rank_new integer;
  v_effect text := 'NO_STATE_CHANGE';
begin
  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' or v_provider not in ('sandbox', 'resend')
     or v_event_id !~ '^[A-Za-z0-9_.:-]{1,200}$' or v_type !~ '^[a-z_.]{3,60}$' then
    raise exception 'GENESIS_EMAIL_PROVIDER_EVENT_INVALID' using errcode = '22023';
  end if;
  if coalesce(p_payload ->> 'send_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_send := (p_payload ->> 'send_id')::uuid;
  end if;
  if v_msg is not null and v_msg !~ '^[A-Za-z0-9._:-]{1,120}$' then
    v_msg := null;
  end if;
  if coalesce(p_payload ->> 'occurred_at', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9:.]+(Z|[+-][0-9:]+)?$' then
    v_at := (p_payload ->> 'occurred_at')::timestamptz;
  end if;
  insert into private.email_provider_events (provider, event_id, event_type, occurred_at, effect)
  values (v_provider, v_event_id, v_type, v_at, 'PENDING')
  on conflict (provider, event_id) do nothing
  returning true into v_inserted;
  if v_inserted is null then
    return pg_catalog.jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  select * into r from private.email_outbox o
  where (v_send is not null and o.send_id = v_send) or (v_send is null and v_msg is not null and o.provider_message_id = v_msg)
  order by o.id limit 1 for update;
  if r.id is null then
    v_effect := 'UNMATCHED';
  elsif (v_provider = 'sandbox') <> (r.mode = 'sandbox') then
    v_effect := 'MODE_MISMATCH';
  else
    v_new := case v_type
      when 'email.sent' then 'accepted'
      when 'email.delivered' then 'delivered'
      when 'email.bounced' then case when v_bounce in ('permanent', 'hard') then 'bounced' end
      when 'email.complained' then 'complained'
      when 'email.failed' then 'failed'
      else null end;
    v_rank_old := case r.status when 'queued' then 0 when 'sending' then 0 when 'uncertain' then 0 when 'accepted' then 1
      when 'sandbox_logged' then 1 when 'delivered' then 2 when 'failed' then 2 when 'bounced' then 3 when 'complained' then 4
      else 99 end;
    v_rank_new := case v_new when 'accepted' then 1 when 'delivered' then 2 when 'failed' then 2 when 'bounced' then 3
      when 'complained' then 4 end;
    if v_new is not null and v_rank_new > v_rank_old then
      update private.email_outbox
      set status = v_new, provider_message_id = coalesce(provider_message_id, v_msg),
        delivered_at = case when v_new = 'delivered' then coalesce(v_at, pg_catalog.now()) else delivered_at end,
        reason = case when r.status in ('queued', 'sending', 'uncertain') then 'RECONCILED_BY_WEBHOOK' else reason end,
        lease_id = null, lease_expires_at = null, snapshot = null, settled_at = coalesce(settled_at, pg_catalog.now()),
        updated_at = pg_catalog.now()
      where id = r.id;
      v_effect := upper(v_new);
      if v_new in ('bounced', 'complained') and r.email_hash is not null then
        insert into private.email_suppressions (email_hash, reason, source, outbox_id)
        values (r.email_hash, case v_new when 'bounced' then 'HARD_BOUNCE' else 'COMPLAINT' end, 'PROVIDER_WEBHOOK', r.id)
        on conflict (email_hash) do nothing;
        v_effect := v_effect || '_SUPPRESSED';
      end if;
      perform private.genesis_email_log(r.id, upper(v_new), 'WEBHOOK', pg_catalog.jsonb_build_object('provider', v_provider));
    end if;
  end if;
  update private.email_provider_events set outbox_id = r.id, effect = v_effect where provider = v_provider and event_id = v_event_id;
  return pg_catalog.jsonb_build_object('ok', true, 'duplicate', false, 'effect', v_effect);
end;
$$;

-- ------------------------------------------------------------------------------------------------- 7. reasignación
-- Al cambiar el coach de un atleta: los consentimientos con el coach anterior se cierran (no se presumen para el nuevo) y sus
-- envíos pendientes se omiten. Lo que ya estaba en manos del proveedor no se puede retirar.
create or replace function private.genesis_email_on_coach_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_version text := private.genesis_email_params() ->> 'consent_text_version';
begin
  if old.coach_id is not distinct from new.coach_id or old.coach_id is null or new.user_id is null then
    return null;
  end if;
  with closed as (
    update private.email_coach_consents c set granted = false, source = 'REASSIGNMENT', text_version = v_version,
      decided_at = pg_catalog.now(), revision = c.revision + 1
    where c.athlete_user_id = new.user_id and c.coach_id = old.coach_id and c.granted
    returning c.athlete_user_id, c.coach_id, c.purpose, c.locale)
  insert into private.email_coach_consent_events (athlete_user_id, coach_id, purpose, granted, locale, text_version, source)
  select closed.athlete_user_id, closed.coach_id, closed.purpose, false, closed.locale, v_version, 'REASSIGNMENT' from closed;
  perform private.genesis_email_skip_for_consent(new.user_id, old.coach_id,
    array['COACH_FOLLOW_UP', 'COACH_OFFERS'], false, 'RELATIONSHIP_CHANGED');
  return null;
end;
$$;

create trigger trg_genesis_email_coach_change
after update of coach_id on public.athletes_profile
for each row
execute function private.genesis_email_on_coach_change();

-- ------------------------------------------------------------------------------------------------- 8. Centro de mando
create or replace function private.genesis_email_campaign_json(p_id uuid, p_full boolean)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select pg_catalog.jsonb_build_object('id', c.id, 'name', c.name, 'status', c.status, 'draftVersion', c.draft_version,
      'scheduledFor', c.scheduled_for, 'materializedAt', c.materialized_at, 'pauseReason', c.pause_reason,
      'createdAt', c.created_at, 'updatedAt', c.updated_at, 'duplicatedFrom', c.duplicated_from,
      'segment', coalesce((select rv.audience ->> 'segment' from private.email_campaign_revisions rv where rv.id = c.scheduled_revision_id),
        c.draft -> 'audience' ->> 'segment'),
      'revision', (select pg_catalog.jsonb_build_object('no', rv.revision_no, 'purpose', rv.purpose, 'frozenAt', rv.frozen_at,
          'segment', rv.audience ->> 'segment', 'sha256', rv.content_sha256)
          || case when p_full then pg_catalog.jsonb_build_object('content', rv.content) else '{}'::jsonb end
        from private.email_campaign_revisions rv where rv.id = c.scheduled_revision_id),
      'stats', (select coalesce(pg_catalog.jsonb_object_agg(s.status, s.n), '{}'::jsonb)
        from (select o.status, count(*) as n from private.email_outbox o where o.campaign_id = c.id group by o.status) s),
      'skippedReasons', (select coalesce(pg_catalog.jsonb_object_agg(s.reason, s.n), '{}'::jsonb)
        from (select o.reason, count(*) as n from private.email_outbox o where o.campaign_id = c.id and o.status = 'skipped'
              and o.reason is not null group by o.reason) s),
      -- Lo que sigue en cola con motivo (cuota, frecuencia o reintento): por qué espera, visible en el Centro de mando.
      'deferredReasons', (select coalesce(pg_catalog.jsonb_object_agg(s.reason, s.n), '{}'::jsonb)
        from (select o.reason, count(*) as n from private.email_outbox o where o.campaign_id = c.id and o.status = 'queued'
              and o.reason is not null group by o.reason) s))
    || case when p_full then pg_catalog.jsonb_build_object('draft', c.draft) else '{}'::jsonb end
  from private.email_campaigns c where c.id = p_id;
$$;

create or replace function private.genesis_email_overview(p_kind text, p_coach uuid, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with s as (select * from private.email_settings where id),
  q as (
    select
      coalesce((select u.used from private.email_quota_usage u where u.scope = 'GLOBAL' and u.period = 'DAY'
        and u.period_start = (p_now at time zone 'UTC')::date), 0) as global_day,
      coalesce((select u.used from private.email_quota_usage u where u.scope = 'GLOBAL' and u.period = 'MONTH'
        and u.period_start = pg_catalog.date_trunc('month', p_now at time zone 'UTC')::date), 0) as global_month,
      coalesce((select u.used from private.email_quota_usage u
        where u.scope = case when p_coach is null then 'PLATFORM' else 'COACH:' || p_coach::text end and u.period = 'DAY'
          and u.period_start = (p_now at time zone 'UTC')::date), 0) as owner_day)
  select pg_catalog.jsonb_build_object(
    'owner', pg_catalog.jsonb_build_object('kind', p_kind, 'brand', private.genesis_email_brand(p_coach)),
    'mode', 'SANDBOX',
    'processing', (select pg_catalog.jsonb_build_object('enabled', s.processing_enabled, 'globalPause', s.global_pause) from s),
    'limits', (select pg_catalog.jsonb_build_object('globalDaily', s.global_daily_quota, 'globalMonthly', s.global_monthly_quota,
        'ownerDaily', s.owner_daily_quota, 'recipientDaily', s.recipient_daily_limit, 'recipientWeekly', s.recipient_weekly_limit,
        'usedToday', pg_catalog.jsonb_build_object('global', q.global_day, 'owner', q.owner_day),
        'usedMonth', pg_catalog.jsonb_build_object('global', q.global_month))
      from s, q),
    'rules', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('trigger', t.k,
          'enabled', coalesce(er.enabled, false), 'activatedAt', er.activated_at, 'version', coalesce(er.version, 0),
          'stats', (select coalesce(pg_catalog.jsonb_object_agg(x.status, x.n), '{}'::jsonb)
            from (select o.status, count(*) as n from private.email_outbox o
                  where o.rule_id = er.id and o.created_at > p_now - interval '30 days' group by o.status) x),
          'skippedReasons', (select coalesce(pg_catalog.jsonb_object_agg(x.reason, x.n), '{}'::jsonb)
            from (select o.reason, count(*) as n from private.email_outbox o
                  where o.rule_id = er.id and o.status = 'skipped' and o.reason is not null
                    and o.created_at > p_now - interval '30 days' group by o.reason) x),
          'deferredReasons', (select coalesce(pg_catalog.jsonb_object_agg(x.reason, x.n), '{}'::jsonb)
            from (select o.reason, count(*) as n from private.email_outbox o
                  where o.rule_id = er.id and o.status = 'queued' and o.reason is not null
                    and o.created_at > p_now - interval '30 days' group by o.reason) x))
        order by t.ord), '[]'::jsonb)
      from pg_catalog.jsonb_array_elements_text(private.genesis_email_params()
             -> (case p_kind when 'PLATFORM' then 'platform_triggers' else 'coach_triggers' end)) with ordinality t(k, ord)
      left join private.email_rules er on er.owner_kind = p_kind and er.coach_id is not distinct from p_coach
        and er.trigger_key = t.k),
    'campaigns', (select coalesce(pg_catalog.jsonb_agg(private.genesis_email_campaign_json(c.id, false)
        order by c.updated_at desc, c.id), '[]'::jsonb)
      from private.email_campaigns c where c.owner_kind = p_kind and c.coach_id is not distinct from p_coach),
    'segments', private.genesis_email_params() -> (case p_kind when 'PLATFORM' then 'platform_segments' else 'coach_segments' end),
    'settings', case when p_kind = 'PLATFORM' then (select pg_catalog.to_jsonb(s) - 'id' - 'updated_by' - 'delivery_mode' from s) end);
$$;

create or replace function public.genesis_email_studio(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_plan text;
  v_coach uuid;
  v_kind text;
  v_action text := upper(pg_catalog.btrim(coalesce(p_action, '')));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_prm jsonb := private.genesis_email_params();
  v_trigger text;
  v_enabled boolean;
  v_rule private.email_rules;
  v_camp private.email_campaigns;
  v_id uuid;
  v_err text;
  v_content jsonb;
  v_segment text;
  v_name text;
  v_when timestamptz;
  v_purpose text;
  v_rev_id uuid;
  v_no integer;
  v_audience jsonb;
  v_expected integer;
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_val integer;
  v_n integer;
begin
  select um.role::text into v_role from public.users_master um where um.id = v_uid and um.account_status::text = 'ACTIVE';
  if v_uid is null or v_role is null or not private.genesis_requester_active() then
    raise exception 'GENESIS_EMAIL_STUDIO_ACCESS_DENIED' using errcode = '42501';
  end if;
  if v_role = 'SUPER_ADMIN' then
    v_kind := 'PLATFORM';
  elsif v_role = 'COACH' then
    select cp.id, cp.b2b_plan into v_coach, v_plan from public.coaches_profile cp where cp.user_id = v_uid;
    -- Ignición y Evolución no tienen el módulo (su comunicación operativa sigue por sus canales de siempre).
    if v_coach is null or v_plan is distinct from 'ELITE' then
      raise exception 'GENESIS_EMAIL_STUDIO_PLAN_REQUIRED' using errcode = '42501';
    end if;
    v_kind := 'COACH';
  else
    raise exception 'GENESIS_EMAIL_STUDIO_ACCESS_DENIED' using errcode = '42501';
  end if;
  if pg_catalog.jsonb_typeof(v_payload) <> 'object' or pg_catalog.pg_column_size(v_payload) > 32768 then
    raise exception 'GENESIS_EMAIL_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  if v_payload ? 'campaign_id' then
    if coalesce(v_payload ->> 'campaign_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'GENESIS_EMAIL_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    v_id := (v_payload ->> 'campaign_id')::uuid;
    select * into v_camp from private.email_campaigns c
    where c.id = v_id and c.owner_kind = v_kind and c.coach_id is not distinct from v_coach for update;
    -- Una campaña ajena responde igual que una inexistente.
    if v_camp.id is null then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_NOT_FOUND' using errcode = 'P0002';
    end if;
  end if;
  if v_payload ? 'expected_version' then
    if coalesce(v_payload ->> 'expected_version', '') !~ '^[0-9]{1,9}$' then
      raise exception 'GENESIS_EMAIL_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    v_expected := (v_payload ->> 'expected_version')::integer;
  end if;

  if v_action = 'OVERVIEW' then
    return private.genesis_email_overview(v_kind, v_coach, v_now);

  elsif v_action = 'RULE_SET' then
    v_trigger := upper(coalesce(v_payload ->> 'trigger', ''));
    if not ((v_prm -> (case v_kind when 'PLATFORM' then 'platform_triggers' else 'coach_triggers' end)) ? v_trigger)
       or pg_catalog.jsonb_typeof(v_payload -> 'enabled') is distinct from 'boolean' then
      raise exception 'GENESIS_EMAIL_RULE_INVALID' using errcode = '22023';
    end if;
    v_enabled := (v_payload ->> 'enabled')::boolean;
    insert into private.email_rules (owner_kind, coach_id, trigger_key, updated_by)
    values (v_kind, v_coach, v_trigger, v_uid)
    on conflict (owner_kind, coalesce(coach_id, '00000000-0000-0000-0000-000000000000'::uuid), trigger_key) do nothing;
    select * into v_rule from private.email_rules er
    where er.owner_kind = v_kind and er.coach_id is not distinct from v_coach and er.trigger_key = v_trigger for update;
    if v_rule.enabled is distinct from v_enabled then
      -- Activar fija la marca de agua: solo cuentan los hechos desde ahora (nunca la cartera antigua).
      update private.email_rules
      set enabled = v_enabled, activated_at = case when v_enabled then v_now else activated_at end,
        version = case when v_rule.activated_at is null and v_enabled then version else version + 1 end,
        updated_at = v_now, updated_by = v_uid
      where id = v_rule.id;
      if not v_enabled then
        with s as (
          update private.email_outbox o set status = 'skipped', reason = 'RULE_DISABLED', settled_at = v_now, updated_at = v_now,
            snapshot = null
          where o.rule_id = v_rule.id and o.status = 'queued'
          returning o.id)
        insert into private.email_events (outbox_id, kind, reason) select s.id, 'SKIPPED', 'RULE_DISABLED' from s;
      end if;
      perform private.genesis_email_audit(v_uid, v_role, case when v_enabled then 'RULE_ENABLE' else 'RULE_DISABLE' end, 'RULE',
        v_rule.id, pg_catalog.jsonb_build_object('trigger', v_trigger));
    end if;
    return private.genesis_email_overview(v_kind, v_coach, v_now);

  elsif v_action = 'CAMPAIGN_SAVE' then
    v_name := pg_catalog.btrim(coalesce(v_payload ->> 'name', ''));
    if pg_catalog.char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_NAME_INVALID' using errcode = '22023';
    end if;
    v_content := coalesce(v_payload -> 'content', '{}'::jsonb);
    v_err := private.genesis_email_content_error(v_content, false);
    if v_err is not null then
      raise exception 'GENESIS_EMAIL_CONTENT_INVALID' using errcode = '22023', detail = v_err;
    end if;
    v_segment := upper(coalesce(v_payload -> 'audience' ->> 'segment', case v_kind when 'PLATFORM' then 'ALL_COACHES' else 'ALL_ATHLETES' end));
    if not ((v_prm -> (case v_kind when 'PLATFORM' then 'platform_segments' else 'coach_segments' end)) ? v_segment) then
      raise exception 'GENESIS_EMAIL_AUDIENCE_INVALID' using errcode = '22023';
    end if;
    if v_camp.id is null then
      insert into private.email_campaigns (owner_kind, coach_id, name, draft, created_by)
      values (v_kind, v_coach, v_name, pg_catalog.jsonb_build_object('content', v_content,
        'audience', pg_catalog.jsonb_build_object('segment', v_segment)), v_uid)
      returning id into v_id;
    else
      if v_camp.status <> 'DRAFT' then
        raise exception 'GENESIS_EMAIL_CAMPAIGN_NOT_EDITABLE' using errcode = '55000';
      end if;
      if v_expected is null or v_expected <> v_camp.draft_version then
        raise exception 'GENESIS_EMAIL_CAMPAIGN_CONFLICT' using errcode = '40001';
      end if;
      update private.email_campaigns
      set name = v_name, draft = pg_catalog.jsonb_build_object('content', v_content,
          'audience', pg_catalog.jsonb_build_object('segment', v_segment)),
        draft_version = draft_version + 1, updated_at = v_now
      where id = v_camp.id;
      v_id := v_camp.id;
    end if;
    return private.genesis_email_campaign_json(v_id, true);

  elsif v_action = 'CAMPAIGN_GET' then
    if v_camp.id is null then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_NOT_FOUND' using errcode = 'P0002';
    end if;
    return private.genesis_email_campaign_json(v_camp.id, true);

  elsif v_action = 'CAMPAIGN_AUDIENCE' then
    if v_camp.id is not null then
      v_segment := coalesce((select rv.audience ->> 'segment' from private.email_campaign_revisions rv
        where rv.id = v_camp.scheduled_revision_id), v_camp.draft -> 'audience' ->> 'segment');
    else
      v_segment := upper(coalesce(v_payload ->> 'segment', ''));
    end if;
    if not ((v_prm -> (case v_kind when 'PLATFORM' then 'platform_segments' else 'coach_segments' end)) ? coalesce(v_segment, '')) then
      raise exception 'GENESIS_EMAIL_AUDIENCE_INVALID' using errcode = '22023';
    end if;
    v_audience := private.genesis_email_audience(v_kind, v_coach, v_segment, v_now);
    return v_audience || pg_catalog.jsonb_build_object('limits', private.genesis_email_overview(v_kind, v_coach, v_now) -> 'limits',
      'simulated', true);

  elsif v_action = 'CAMPAIGN_SCHEDULE' then
    if v_camp.id is null then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_NOT_FOUND' using errcode = 'P0002';
    end if;
    if v_camp.status <> 'DRAFT' then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_NOT_EDITABLE' using errcode = '55000';
    end if;
    if v_expected is null or v_expected <> v_camp.draft_version then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_CONFLICT' using errcode = '40001';
    end if;
    -- Confirmación explícita tras ver límites y audiencia.
    if (v_payload -> 'confirm') is distinct from 'true'::jsonb then
      raise exception 'GENESIS_EMAIL_CONFIRM_REQUIRED' using errcode = '22023';
    end if;
    v_when := v_now;
    if coalesce(v_payload ->> 'scheduled_for', '') <> '' then
      begin
        v_when := (v_payload ->> 'scheduled_for')::timestamptz;
      exception when others then
        raise exception 'GENESIS_EMAIL_SCHEDULE_INVALID' using errcode = '22023';
      end;
    end if;
    if v_when < v_now - interval '5 minutes' or v_when > v_now + pg_catalog.make_interval(days => (v_prm ->> 'schedule_max_days')::integer) then
      raise exception 'GENESIS_EMAIL_SCHEDULE_INVALID' using errcode = '22023';
    end if;
    v_when := greatest(v_when, v_now);
    v_content := v_camp.draft -> 'content';
    v_err := private.genesis_email_content_error(v_content, true);
    if v_err is not null then
      raise exception 'GENESIS_EMAIL_CONTENT_INVALID' using errcode = '22023', detail = v_err;
    end if;
    v_segment := v_camp.draft -> 'audience' ->> 'segment';
    if not ((v_prm -> (case v_kind when 'PLATFORM' then 'platform_segments' else 'coach_segments' end)) ? coalesce(v_segment, '')) then
      raise exception 'GENESIS_EMAIL_AUDIENCE_INVALID' using errcode = '22023';
    end if;
    v_purpose := case v_kind when 'PLATFORM' then 'ARTICLES_OFFERS' else 'COACH_OFFERS' end;
    v_no := coalesce((select max(rv.revision_no) from private.email_campaign_revisions rv where rv.campaign_id = v_camp.id), 0) + 1;
    insert into private.email_campaign_revisions (campaign_id, revision_no, purpose, content, audience, content_sha256, frozen_by)
    values (v_camp.id, v_no, v_purpose, v_content, pg_catalog.jsonb_build_object('segment', v_segment),
      pg_catalog.encode(extensions.digest(pg_catalog.convert_to(v_content::text, 'UTF8'), 'sha256'), 'hex'), v_uid)
    returning id into v_rev_id;
    update private.email_campaigns
    set status = 'SCHEDULED', scheduled_revision_id = v_rev_id, scheduled_for = v_when, updated_at = v_now
    where id = v_camp.id;
    v_audience := private.genesis_email_audience(v_kind, v_coach, v_segment, v_now);
    perform private.genesis_email_audit(v_uid, v_role, 'CAMPAIGN_SCHEDULE', 'CAMPAIGN', v_camp.id,
      pg_catalog.jsonb_build_object('revision', v_no, 'scheduledFor', v_when, 'segment', v_segment,
        'eligible', v_audience -> 'eligible', 'total', v_audience -> 'total'));
    return private.genesis_email_campaign_json(v_camp.id, true);

  elsif v_action = 'CAMPAIGN_PAUSE' then
    if v_camp.id is null or v_camp.status not in ('SCHEDULED', 'SENDING') then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_STATE_INVALID' using errcode = '55000';
    end if;
    update private.email_campaigns set status = 'PAUSED', pause_reason = 'OWNER', paused_at = v_now, updated_at = v_now
    where id = v_camp.id;
    perform private.genesis_email_audit(v_uid, v_role, 'CAMPAIGN_PAUSE', 'CAMPAIGN', v_camp.id, null);
    return private.genesis_email_campaign_json(v_camp.id, true);

  elsif v_action = 'CAMPAIGN_RESUME' then
    if v_camp.id is null or v_camp.status <> 'PAUSED' then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_STATE_INVALID' using errcode = '55000';
    end if;
    update private.email_campaigns
    set status = case when materialized_at is null then 'SCHEDULED' else 'SENDING' end, pause_reason = null, paused_at = null,
      updated_at = v_now
    where id = v_camp.id;
    perform private.genesis_email_audit(v_uid, v_role, 'CAMPAIGN_RESUME', 'CAMPAIGN', v_camp.id, null);
    return private.genesis_email_campaign_json(v_camp.id, true);

  elsif v_action = 'CAMPAIGN_CANCEL' then
    if v_camp.id is null or v_camp.status not in ('SCHEDULED', 'SENDING', 'PAUSED') then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_STATE_INVALID' using errcode = '55000';
    end if;
    update private.email_campaigns set status = 'CANCELLED', cancelled_at = v_now, updated_at = v_now where id = v_camp.id;
    with s as (
      update private.email_outbox o set status = 'skipped', reason = 'CAMPAIGN_CANCELLED', settled_at = v_now, updated_at = v_now,
        snapshot = null
      where o.campaign_id = v_camp.id and o.status = 'queued'
      returning o.id)
    insert into private.email_events (outbox_id, kind, reason) select s.id, 'SKIPPED', 'CAMPAIGN_CANCELLED' from s;
    get diagnostics v_n = row_count;
    perform private.genesis_email_audit(v_uid, v_role, 'CAMPAIGN_CANCEL', 'CAMPAIGN', v_camp.id,
      pg_catalog.jsonb_build_object('skipped', v_n));
    return private.genesis_email_campaign_json(v_camp.id, true);

  elsif v_action = 'CAMPAIGN_DUPLICATE' then
    if v_camp.id is null then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_NOT_FOUND' using errcode = 'P0002';
    end if;
    v_name := pg_catalog.btrim(coalesce(v_payload ->> 'name', ''));
    if v_name = '' then
      v_name := pg_catalog.left(v_camp.name, 76) || ' (2)';
    end if;
    if pg_catalog.char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_NAME_INVALID' using errcode = '22023';
    end if;
    insert into private.email_campaigns (owner_kind, coach_id, name, draft, duplicated_from, created_by)
    select v_kind, v_coach, v_name,
      coalesce((select pg_catalog.jsonb_build_object('content', rv.content, 'audience', rv.audience)
        from private.email_campaign_revisions rv where rv.id = v_camp.scheduled_revision_id), v_camp.draft),
      v_camp.id, v_uid
    returning id into v_id;
    perform private.genesis_email_audit(v_uid, v_role, 'CAMPAIGN_DUPLICATE', 'CAMPAIGN', v_id,
      pg_catalog.jsonb_build_object('from', v_camp.id));
    return private.genesis_email_campaign_json(v_id, true);

  elsif v_action = 'CAMPAIGN_DELETE' then
    if v_camp.id is null or v_camp.status <> 'DRAFT' or v_camp.scheduled_revision_id is not null then
      raise exception 'GENESIS_EMAIL_CAMPAIGN_STATE_INVALID' using errcode = '55000';
    end if;
    delete from private.email_campaigns where id = v_camp.id;
    perform private.genesis_email_audit(v_uid, v_role, 'CAMPAIGN_DELETE', 'CAMPAIGN', v_camp.id, null);
    return private.genesis_email_overview(v_kind, v_coach, v_now);

  elsif v_action = 'SETTINGS_SET' then
    if v_kind <> 'PLATFORM' then
      raise exception 'GENESIS_EMAIL_STUDIO_ADMIN_ONLY' using errcode = '42501';
    end if;
    if v_payload ? 'global_pause' then
      if pg_catalog.jsonb_typeof(v_payload -> 'global_pause') <> 'boolean' then
        raise exception 'GENESIS_EMAIL_SETTINGS_INVALID' using errcode = '22023';
      end if;
      update private.email_settings set global_pause = (v_payload ->> 'global_pause')::boolean, updated_at = v_now, updated_by = v_uid
      where id and global_pause is distinct from (v_payload ->> 'global_pause')::boolean;
      if found then
        v_changes := v_changes || pg_catalog.jsonb_build_object('global_pause', v_payload -> 'global_pause');
      end if;
    end if;
    foreach v_key in array array['global_daily_quota', 'global_monthly_quota', 'owner_daily_quota', 'recipient_daily_limit',
                                 'recipient_weekly_limit'] loop
      if v_payload ? v_key then
        if coalesce(v_payload ->> v_key, '') !~ '^[0-9]{1,7}$' then
          raise exception 'GENESIS_EMAIL_SETTINGS_INVALID' using errcode = '22023', detail = v_key;
        end if;
        v_val := (v_payload ->> v_key)::integer;
        begin
          execute pg_catalog.format('update private.email_settings set %I = $1, updated_at = $2, updated_by = $3 where id and %I is distinct from $1',
            v_key, v_key) using v_val, v_now, v_uid;
          get diagnostics v_n = row_count;
        exception when check_violation then
          raise exception 'GENESIS_EMAIL_SETTINGS_INVALID' using errcode = '22023', detail = v_key;
        end;
        if v_n > 0 then
          v_changes := v_changes || pg_catalog.jsonb_build_object(v_key, v_val);
        end if;
      end if;
    end loop;
    if v_changes <> '{}'::jsonb then
      perform private.genesis_email_audit(v_uid, v_role, 'SETTINGS_UPDATE', 'SETTINGS', null, v_changes);
    end if;
    return private.genesis_email_overview(v_kind, v_coach, v_now);
  end if;

  raise exception 'GENESIS_EMAIL_STUDIO_ACTION_INVALID' using errcode = '22023';
end;
$$;

-- ------------------------------------------------------------------------------------------------- 9. Ajustes (consentimientos)
create or replace function public.genesis_email_consents(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_action text := upper(pg_catalog.btrim(coalesce(p_action, '')));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_coach uuid;
  v_elite boolean := false;
  v_purpose text;
  v_granted boolean;
  v_locale text;
  v_version text := private.genesis_email_params() ->> 'consent_text_version';
  v_category text;
  r record;
begin
  select um.role::text into v_role from public.users_master um where um.id = v_uid and um.account_status::text = 'ACTIVE';
  if v_uid is null or v_role is null or not private.genesis_requester_active() then
    raise exception 'GENESIS_EMAIL_CONSENTS_ACCESS_DENIED' using errcode = '42501';
  end if;
  if v_role not in ('ATHLETE', 'COACH') then
    raise exception 'GENESIS_EMAIL_CONSENTS_NOT_APPLICABLE' using errcode = '42501';
  end if;
  if pg_catalog.jsonb_typeof(v_payload) <> 'object' or pg_catalog.pg_column_size(v_payload) > 2048 then
    raise exception 'GENESIS_EMAIL_CONSENTS_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  if v_role = 'ATHLETE' then
    select ap.coach_id into v_coach from public.athletes_profile ap where ap.user_id = v_uid;
    v_elite := v_coach is not null and private.genesis_email_coach_elite(v_coach);
  end if;

  if v_action in ('SET', 'UNSUBSCRIBE_ALL') then
    v_locale := lower(coalesce(v_payload ->> 'locale', ''));
    if v_locale not in ('es', 'en') then
      raise exception 'GENESIS_EMAIL_CONSENTS_PAYLOAD_INVALID' using errcode = '22023';
    end if;
  end if;

  if v_action = 'SET' then
    if v_role <> 'ATHLETE' then
      raise exception 'GENESIS_EMAIL_CONSENTS_NOT_APPLICABLE' using errcode = '42501';
    end if;
    v_purpose := upper(coalesce(v_payload ->> 'purpose', ''));
    if v_purpose not in ('COACH_FOLLOW_UP', 'COACH_OFFERS') or pg_catalog.jsonb_typeof(v_payload -> 'granted') is distinct from 'boolean' then
      raise exception 'GENESIS_EMAIL_CONSENTS_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    v_granted := (v_payload ->> 'granted')::boolean;
    -- La pantalla nombra a un coach concreto: si la asignación cambió mientras estaba abierta, no se aplica a otro.
    if v_coach is null or coalesce(v_payload ->> 'coach_id', '') <> v_coach::text then
      raise exception 'GENESIS_EMAIL_CONSENT_COACH_CHANGED' using errcode = '40001';
    end if;
    if v_granted and not v_elite then
      raise exception 'GENESIS_EMAIL_CONSENT_COACH_NOT_ELIGIBLE' using errcode = '42501';
    end if;
    if v_granted and v_purpose = 'COACH_FOLLOW_UP' and not exists (select 1 from private.email_preferences ep
        where ep.user_id = v_uid and ep.category = 'COACH_FOLLOW_UP' and ep.granted) then
      raise exception 'GENESIS_EMAIL_CONSENT_REQUIRES_FOLLOW_UP' using errcode = '22023';
    end if;
    perform private.genesis_email_scoped_set(v_uid, v_coach, v_purpose, v_granted, v_locale, v_version, 'SETTINGS');
    if not v_granted then
      perform private.genesis_email_skip_for_consent(v_uid, v_coach, array[v_purpose], false, 'CONSENT_REVOKED');
    end if;
  elsif v_action = 'UNSUBSCRIBE_ALL' then
    -- «Baja de todo salvo los avisos operativos»: lo promocional de F6 y TODOS los consentimientos con ámbito de coach.
    foreach v_category in array case v_role when 'ATHLETE' then array['COACH_FOLLOW_UP', 'ARTICLES_OFFERS']
                                             else array['ARTICLES_OFFERS'] end loop
      perform private.genesis_email_f6_set(v_uid, v_category, false, v_locale, v_version, 'UNSUBSCRIBE');
    end loop;
    for r in select c.coach_id, c.purpose from private.email_coach_consents c where c.athlete_user_id = v_uid and c.granted loop
      perform private.genesis_email_scoped_set(v_uid, r.coach_id, r.purpose, false, v_locale, v_version, 'UNSUBSCRIBE');
    end loop;
    perform private.genesis_email_skip_for_consent(v_uid, null, array['COACH_FOLLOW_UP', 'COACH_OFFERS', 'ARTICLES_OFFERS'], true,
      'CONSENT_REVOKED');
  elsif v_action <> 'READ' then
    raise exception 'GENESIS_EMAIL_CONSENTS_ACTION_INVALID' using errcode = '22023';
  end if;

  return pg_catalog.jsonb_build_object(
    'role', v_role,
    'textVersion', v_version,
    'coach', case when v_coach is not null then pg_catalog.jsonb_build_object('id', v_coach,
      'name', private.genesis_email_brand(v_coach) ->> 'name', 'eligible', v_elite) end,
    'followUpCategory', exists (select 1 from private.email_preferences ep where ep.user_id = v_uid
      and ep.category = 'COACH_FOLLOW_UP' and ep.granted),
    'consents', case when v_coach is not null then (
      select coalesce(pg_catalog.jsonb_object_agg(p.purpose, coalesce(
          (select pg_catalog.jsonb_build_object('granted', c.granted, 'decidedAt', c.decided_at, 'source', c.source,
              'textVersion', c.text_version)
            from private.email_coach_consents c where c.athlete_user_id = v_uid and c.coach_id = v_coach and c.purpose = p.purpose),
          pg_catalog.jsonb_build_object('granted', false))), '{}'::jsonb)
      from unnest(array['COACH_FOLLOW_UP', 'COACH_OFFERS']) p(purpose)) end);
end;
$$;

-- ------------------------------------------------------------------------------------------------- 10. permisos
revoke all on function private.genesis_email_params(), private.genesis_email_hash(text), private.genesis_email_token_hash(text),
  private.genesis_email_log(bigint, text, text, jsonb), private.genesis_email_audit(uuid, text, text, text, uuid, jsonb),
  private.genesis_email_coach_elite(uuid), private.genesis_email_brand(uuid), private.genesis_email_first_name(uuid),
  private.genesis_email_recipient_check(uuid, uuid, text, uuid), private.genesis_email_consent_granted(uuid, uuid, text),
  private.genesis_email_f6_set(uuid, text, boolean, text, text, text),
  private.genesis_email_scoped_set(uuid, uuid, text, boolean, text, text, text),
  private.genesis_email_skip_for_consent(uuid, uuid, text[], boolean, text), private.genesis_email_content_error(jsonb, boolean),
  private.genesis_email_segment_members(text, uuid, text, timestamptz), private.genesis_email_audience(text, uuid, text, timestamptz),
  private.genesis_email_event_check(text, text, uuid, uuid, timestamptz),
  private.genesis_email_enqueue(text, uuid, integer, uuid, uuid, uuid, text, text, timestamptz, uuid, uuid, text, jsonb, timestamptz, timestamptz),
  private.genesis_email_materialize(uuid, timestamptz), private.genesis_email_scan(timestamptz),
  private.genesis_email_quota_reserve(uuid, timestamptz), private.genesis_email_quota_release(uuid, timestamptz),
  private.genesis_email_claim(uuid, integer), private.genesis_email_settle(uuid, jsonb), private.genesis_email_on_coach_change(),
  private.genesis_email_campaign_json(uuid, boolean), private.genesis_email_overview(text, uuid, timestamptz)
  from public, anon, authenticated, service_role;

revoke all on function public.genesis_email_studio(text, jsonb), public.genesis_email_consents(text, jsonb)
  from public, anon, service_role;
grant execute on function public.genesis_email_studio(text, jsonb), public.genesis_email_consents(text, jsonb) to authenticated;

revoke all on function public.genesis_email_worker(text, jsonb), public.genesis_email_unsubscribe(text, jsonb),
  public.genesis_email_provider_event(jsonb) from public, anon, authenticated;
grant execute on function public.genesis_email_worker(text, jsonb), public.genesis_email_unsubscribe(text, jsonb),
  public.genesis_email_provider_event(jsonb) to service_role;

comment on table private.email_outbox is
  'F8: cola privada de correos (simulación en este lote). Sin acceso de cliente; la usan public.genesis_email_worker y el '
  'Centro de mando en agregados.';
comment on table private.email_coach_consents is
  'F8: consentimiento con ámbito de coach (seguimiento y ofertas del coach actual), aditivo a las preferencias de F6.';
comment on function public.genesis_email_worker(text, jsonb) is
  'F8 · Solo service_role (función Edge genesis-email-dispatch): SCAN, CLAIM y SETTLE. La llamada al proveedor ocurre fuera.';

-- Tras recuperar el archivo de una reversión: el procesamiento vuelve APAGADO (reactivarlo es una decisión aparte) y las
-- reglas activas mueven su marca de agua a este instante (lo ocurrido mientras F8 no estaba instalado no se envía nunca).
-- Cola, campañas, consentimientos, supresiones, tokens y auditoría vuelven tal cual.
do $after_restore$
declare
  v_rules integer;
begin
  if coalesce(pg_catalog.current_setting('genesis.f8_restored', true), '') <> 'on' then
    return;
  end if;
  update private.email_settings set processing_enabled = false, updated_at = pg_catalog.now() where id and processing_enabled;
  update private.email_rules set activated_at = pg_catalog.now(), updated_at = pg_catalog.now() where enabled;
  get diagnostics v_rules = row_count;
  perform private.genesis_email_audit(null, 'SYSTEM', 'RESTORE', 'SETTINGS', null,
    pg_catalog.jsonb_build_object('rules_rewatermarked', v_rules, 'processing_enabled', false));
end
$after_restore$;

do $postflight$
declare
  v_restored boolean := coalesce(pg_catalog.current_setting('genesis.f8_restored', true), '') = 'on';
begin
  if (select processing_enabled or delivery_mode <> 'sandbox' from private.email_settings where id) then
    raise exception 'GENESIS_F8_SETTINGS_MUST_START_DISABLED_SANDBOX';
  end if;
  if not exists (select 1 from private.email_token_keys where id) then
    raise exception 'GENESIS_F8_TOKEN_KEY_MISSING';
  end if;
  -- Instalación nueva: todo nace apagado (sin pausa, reglas ni campañas en curso).
  if not v_restored and ((select global_pause from private.email_settings where id)
     or exists (select 1 from private.email_rules where enabled)
     or exists (select 1 from private.email_campaigns where status in ('SCHEDULED', 'SENDING'))) then
    raise exception 'GENESIS_F8_MUST_START_INACTIVE';
  end if;
  if has_function_privilege('anon', 'public.genesis_email_studio(text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.genesis_email_consents(text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.genesis_email_worker(text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.genesis_email_worker(text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.genesis_email_unsubscribe(text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.genesis_email_unsubscribe(text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.genesis_email_provider_event(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.genesis_email_provider_event(jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.genesis_email_worker(text,jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_email_studio(text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_email_claim(uuid,integer)', 'execute')
     or has_function_privilege('service_role', 'private.genesis_email_claim(uuid,integer)', 'execute') then
    raise exception 'GENESIS_F8_GRANTS_INVALID';
  end if;
  if exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'private' and c.relname like 'email\_%' and c.relkind = 'r'
               and c.relname not in ('email_preferences', 'email_preference_events')
               and (not c.relrowsecurity
                 or has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('anon', c.oid, 'select')
                 or has_table_privilege('service_role', c.oid, 'select'))) then
    raise exception 'GENESIS_F8_TABLE_ACCESS_INVALID';
  end if;
end
$postflight$;

commit;
