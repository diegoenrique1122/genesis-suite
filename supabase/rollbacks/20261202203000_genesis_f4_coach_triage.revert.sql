-- GENESIS OS — F4 · Reversión de 20261202203000_genesis_f4_coach_triage (bandeja del coach y recordatorios del atleta).
--
-- 1. Retira los RPC public.genesis_coach_triage, public.genesis_athlete_reminders y public.genesis_referred_coaches, las
--    reglas y hechos privados, los dos índices de lectura y los comentarios LEGACY de coaches_profile.
-- 2. Tablas de F4 (decisiones y eventos de la bandeja): si las DOS están vacías se retiran y la reversión es exacta.
--    Si alguna tiene filas, se CONSERVAN ambas (inertes sin la migración): no se borran decisiones de coaches ni
--    descartes de atletas para fabricar una reversión exacta. Reaplicar la migración las reutiliza.
-- 3. No toca datos de origen (chat, programas, propuestas, F3, Women's): la bandeja solo los leía.
--
-- Cuándo NO revertir: con la interfaz de F4 publicada (la pestaña «Hoy» y los recordatorios del atleta llamarían a RPC
-- inexistentes) o con coaches usando aplazamientos y descartes. En ese caso se corrige hacia delante con una migración nueva.
-- La lista de coaches referidos vuelve a necesitar la lectura heredada: revertir exige revertir también esa interfaz.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if to_regprocedure('public.genesis_coach_triage(text,jsonb)') is null then
    raise exception 'GENESIS_F4_NOT_APPLIED';
  end if;
end
$preflight$;

create temp table f4_revert_before on commit drop as
select (select count(*) from private.triage_decisions) as decisions, (select count(*) from private.triage_events) as events,
  (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d) as decisions_hash,
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash,
  (select count(*) from public.chat_messages) as messages, (select count(*) from public.athlete_programs) as programs;

drop function if exists public.genesis_coach_triage(text, jsonb);
drop function if exists public.genesis_athlete_reminders(text, jsonb);
drop function if exists public.genesis_referred_coaches();
drop function if exists private.genesis_triage_apply(uuid, uuid, text, timestamptz, text, jsonb, boolean);
drop function if exists private.genesis_athlete_reminder_cards(uuid, timestamptz);
drop function if exists private.genesis_triage_cards(uuid, uuid, text, timestamptz, uuid);
drop function if exists private.genesis_triage_link(text, uuid, uuid);
drop function if exists private.genesis_triage_actions(text);
drop function if exists private.genesis_triage_coverage_trend(uuid, text, timestamptz);
drop function if exists private.genesis_triage_program_facts(uuid, text, timestamptz);
drop function if exists private.genesis_triage_inactivity(uuid, text, timestamptz);
drop function if exists private.genesis_triage_latest_program(uuid);
drop function if exists private.genesis_triage_coverage_days(uuid, date, date);
drop function if exists private.genesis_triage_coverage_drop(integer, integer, integer, integer);
drop function if exists private.genesis_triage_inactive(timestamptz, timestamptz);
drop function if exists private.genesis_triage_milestone(timestamptz, timestamptz, text, timestamptz);
drop function if exists private.genesis_triage_renewal_from(timestamptz, timestamptz);
drop function if exists private.genesis_triage_program_day(timestamptz, text, timestamptz);
drop function if exists private.genesis_triage_zone(uuid);
drop function if exists private.genesis_triage_zones(uuid[]);
drop function if exists private.genesis_triage_params();

drop index if exists public.chat_messages_private_pair_idx;
drop index if exists private.discipline_day_events_record_idx;

comment on column public.coaches_profile.max_clients_limit is null;
comment on column public.coaches_profile.active_clients_count is null;

do $tables$
declare
  v_rows bigint;
begin
  select decisions + events into v_rows from f4_revert_before;
  if v_rows = 0 then
    drop table private.triage_events;
    drop table private.triage_decisions;
  else
    raise warning 'GENESIS_F4_REVERT_KEEPS_DATA: % decisiones y % eventos de la bandeja se conservan (inertes).',
      (select decisions from f4_revert_before), (select events from f4_revert_before);
  end if;
end
$tables$;

do $final$
declare
  v_before record;
  v_decisions text;
  v_events text;
begin
  select * into v_before from f4_revert_before;
  if v_before.messages <> (select count(*) from public.chat_messages)
     or v_before.programs <> (select count(*) from public.athlete_programs) then
    raise exception 'GENESIS_F4_REVERT_DATA_CHANGED';
  end if;
  -- Tablas conservadas: sus filas deben quedar idénticas (consulta dinámica: sin datos, las tablas ya no existen).
  if to_regclass('private.triage_decisions') is not null then
    execute $q$select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d$q$ into v_decisions;
    execute $q$select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e$q$ into v_events;
    if v_before.decisions_hash <> v_decisions or v_before.events_hash <> v_events then
      raise exception 'GENESIS_F4_REVERT_DATA_CHANGED';
    end if;
  end if;
end
$final$;

commit;
