-- GENESIS OS — Reversión de 20261210010000_genesis_f8_email_engine.sql (F8 · motor de correos y campañas).
-- Antes hay que revertir 20261210010100_genesis_f8_email_dispatch.sql (cron y disparo).
--
-- Qué hace:
--   1. Si F8 tiene datos (reglas, campañas, cola, eventos, auditoría, consentimientos con ámbito de coach, supresiones, tokens,
--      eventos del proveedor, cuotas usadas o ajustes distintos de los de fábrica), RENOMBRA sus 15 tablas a
--      private.f8_archive_* tal cual (reaplicar la migración las recupera, con la misma clave de tokens). Si no, las elimina.
--   2. Retira el disparador trg_genesis_email_coach_change de public.athletes_profile y todas las funciones de F8.
-- No toca F6: las bajas que F8 registró en private.email_preferences / email_preference_events son decisiones de la persona y
-- se conservan. No toca perfiles, programas ni insignias.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regclass('private.email_outbox') is null then
    raise exception 'GENESIS_F8_REVERT_NOT_APPLIED';
  end if;
  if to_regprocedure('private.genesis_email_tick()') is not null then
    raise exception 'GENESIS_F8_REVERT_DISPATCH_FIRST';
  end if;
  if to_regclass('private.f8_archive_email_outbox') is not null then
    raise exception 'GENESIS_F8_REVERT_ARCHIVE_EXISTS';
  end if;
end
$preflight$;

drop trigger if exists trg_genesis_email_coach_change on public.athletes_profile;

drop function if exists public.genesis_email_studio(text, jsonb);
drop function if exists public.genesis_email_consents(text, jsonb);
drop function if exists public.genesis_email_worker(text, jsonb);
drop function if exists public.genesis_email_unsubscribe(text, jsonb);
drop function if exists public.genesis_email_provider_event(jsonb);
drop function if exists private.genesis_email_overview(text, uuid, timestamptz);
drop function if exists private.genesis_email_campaign_json(uuid, boolean);
drop function if exists private.genesis_email_on_coach_change();
drop function if exists private.genesis_email_settle(uuid, jsonb);
drop function if exists private.genesis_email_claim(uuid, integer);
drop function if exists private.genesis_email_quota_release(uuid, timestamptz);
drop function if exists private.genesis_email_quota_reserve(uuid, timestamptz);
drop function if exists private.genesis_email_scan(timestamptz);
drop function if exists private.genesis_email_materialize(uuid, timestamptz);
drop function if exists private.genesis_email_enqueue(text, uuid, integer, uuid, uuid, uuid, text, text, timestamptz, uuid, uuid, text, jsonb, timestamptz, timestamptz);
drop function if exists private.genesis_email_event_check(text, text, uuid, uuid, timestamptz);
drop function if exists private.genesis_email_audience(text, uuid, text, timestamptz);
drop function if exists private.genesis_email_segment_members(text, uuid, text, timestamptz);
drop function if exists private.genesis_email_content_error(jsonb, boolean);
drop function if exists private.genesis_email_skip_for_consent(uuid, uuid, text[], boolean, text);
drop function if exists private.genesis_email_scoped_set(uuid, uuid, text, boolean, text, text, text);
drop function if exists private.genesis_email_f6_set(uuid, text, boolean, text, text, text);
drop function if exists private.genesis_email_consent_granted(uuid, uuid, text);
drop function if exists private.genesis_email_recipient_check(uuid, uuid, text, uuid);
drop function if exists private.genesis_email_first_name(uuid);
drop function if exists private.genesis_email_brand(uuid);
drop function if exists private.genesis_email_coach_elite(uuid);
drop function if exists private.genesis_email_audit(uuid, text, text, text, uuid, jsonb);
drop function if exists private.genesis_email_log(bigint, text, text, jsonb);
drop function if exists private.genesis_email_token_hash(text);
drop function if exists private.genesis_email_hash(text);
drop function if exists private.genesis_email_params();

do $archive$
declare
  t text;
  v_names text[] := array['email_settings', 'email_token_keys', 'email_coach_consents', 'email_coach_consent_events',
    'email_rules', 'email_scan_state', 'email_campaigns', 'email_campaign_revisions', 'email_outbox', 'email_events',
    'email_audit', 'email_suppressions', 'email_unsubscribe_tokens', 'email_provider_events', 'email_quota_usage'];
  v_data boolean;
begin
  select exists (select 1 from private.email_rules) or exists (select 1 from private.email_campaigns)
      or exists (select 1 from private.email_outbox) or exists (select 1 from private.email_events)
      or exists (select 1 from private.email_audit) or exists (select 1 from private.email_coach_consents)
      or exists (select 1 from private.email_coach_consent_events) or exists (select 1 from private.email_suppressions)
      or exists (select 1 from private.email_unsubscribe_tokens) or exists (select 1 from private.email_provider_events)
      or exists (select 1 from private.email_quota_usage where used > 0)
      or exists (select 1 from private.email_settings s where s.processing_enabled or s.global_pause
        or s.global_daily_quota <> 100 or s.global_monthly_quota <> 3000 or s.owner_daily_quota <> 100
        or s.recipient_daily_limit <> 2 or s.recipient_weekly_limit <> 6 or s.batch_size <> 10 or s.max_attempts <> 5
        or s.lease_seconds <> 120 or s.idempotency_window_hours <> 23)
  into v_data;
  if v_data then
    foreach t in array v_names loop
      execute pg_catalog.format('alter table private.%I rename to %I', t, 'f8_archive_' || t);
    end loop;
    -- Las tablas archivadas siguen sin acceso de cliente (RLS activada y sin permisos, como antes).
  else
    drop table private.email_quota_usage, private.email_provider_events, private.email_unsubscribe_tokens,
      private.email_suppressions, private.email_audit, private.email_events, private.email_outbox, private.email_scan_state,
      private.email_rules, private.email_campaigns, private.email_campaign_revisions, private.email_coach_consent_events,
      private.email_coach_consents, private.email_token_keys, private.email_settings cascade;
  end if;
end
$archive$;

do $postflight$
begin
  if to_regclass('private.email_outbox') is not null
     or exists (select 1 from pg_catalog.pg_trigger where tgname = 'trg_genesis_email_coach_change')
     or exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('public', 'private') and p.proname like 'genesis\_email\_%'
                  and p.proname <> 'genesis_email_preferences') then
    raise exception 'GENESIS_F8_REVERT_INCOMPLETE';
  end if;
  if to_regclass('private.email_preferences') is null or to_regprocedure('public.genesis_email_preferences(text,jsonb)') is null then
    raise exception 'GENESIS_F8_REVERT_TOUCHED_F6';
  end if;
end
$postflight$;

commit;
