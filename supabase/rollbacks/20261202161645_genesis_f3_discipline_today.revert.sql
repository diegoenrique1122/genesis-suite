-- GENESIS OS — F3 · Reversión de 20261202161645_genesis_f3_discipline_today (Disciplina «Hoy»).
--
-- 1. Retira el RPC public.genesis_discipline y sus auxiliares, la guarda de compatibilidad de daily_logs y la política DELETE
--    estrecha de fotos temporales (storage.objects vuelve a sus políticas anteriores).
-- 2. Tablas de F3 (calendario, contexto previsto y eventos): si las TRES están vacías se retiran y la reversión es exacta.
--    Si alguna tiene filas, se CONSERVAN todas (inertes sin la migración): no se borran datos para fabricar una reversión
--    exacta. Reaplicar la migración las reutiliza.
-- 3. Los registros del día escritos por F3 (daily_logs con schema_version 5) se conservan tal cual. Sin la guarda, el RPC
--    anterior podría sobrescribir el día completo: por eso, con datos de F3 en uso, se corrige hacia delante en vez de revertir.
--
-- Cuándo NO revertir: con atletas registrando en F3 (eventos o registros schema_version 5) o con calendarios definidos por
-- coaches. La pantalla de Disciplina anterior no interpreta los estados canónicos de F3.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if to_regprocedure('public.genesis_discipline(text,uuid,date,jsonb)') is null then
    raise exception 'GENESIS_F3_NOT_APPLIED';
  end if;
end
$preflight$;

create temp table f3_revert_before on commit drop as
select (select count(*) from public.daily_logs) as logs,
  (select md5(coalesce(string_agg(id::text || ':' || coalesce(habits_data::text, ''), ',' order by id), '')) from public.daily_logs) as logs_hash,
  (select count(*) from private.discipline_training_schedules) as schedules,
  (select count(*) from private.discipline_day_contexts) as contexts,
  (select count(*) from private.discipline_day_events) as events;

drop policy if exists storage_athlete_evidence_delete_unreferenced_meal on storage.objects;
drop trigger if exists trg_genesis_discipline_guard_record on public.daily_logs;

drop function if exists public.genesis_discipline(text, uuid, date, jsonb);
drop function if exists private.genesis_discipline_can_delete_meal_object(text, text, timestamptz);
drop function if exists private.genesis_discipline_guard_record();
drop function if exists private.genesis_discipline_sessions(uuid, date);
drop function if exists private.genesis_discipline_put(jsonb, jsonb);
drop function if exists private.genesis_discipline_item(jsonb, text);
drop function if exists private.genesis_discipline_photo(uuid, text);
drop function if exists private.genesis_discipline_optional_number(jsonb, text, numeric, numeric, boolean);
drop function if exists private.genesis_discipline_new_record(date, text, jsonb);
drop function if exists private.genesis_discipline_capture_context(uuid, date, text, jsonb, uuid);
drop function if exists private.genesis_discipline_nutrition_today(uuid, date, text);
drop function if exists private.genesis_discipline_program_for(uuid, text, date);
drop function if exists private.genesis_discipline_day_type(uuid, date, jsonb);
drop function if exists private.genesis_discipline_schedule_for(uuid, date);
drop function if exists private.genesis_discipline_zone(uuid, date, text);
drop function if exists private.genesis_discipline_zone_valid(text);
drop function if exists private.genesis_discipline_local_date(text, timestamptz);

do $tables$
declare
  v_rows bigint;
begin
  select schedules + contexts + events into v_rows from f3_revert_before;
  if v_rows = 0 then
    drop table private.discipline_day_events;
    drop table private.discipline_day_contexts;
    drop table private.discipline_training_schedules;
  else
    raise notice 'GENESIS_F3_REVERT_KEEPS_DATA: % filas de F3 conservadas (calendario, contexto y eventos)', v_rows;
  end if;
end
$tables$;

do $final$
declare
  v_before record;
begin
  select * into v_before from f3_revert_before;
  if v_before.logs <> (select count(*) from public.daily_logs)
     or v_before.logs_hash <> (select md5(coalesce(string_agg(id::text || ':' || coalesce(habits_data::text, ''), ',' order by id), '')) from public.daily_logs) then
    raise exception 'GENESIS_F3_REVERT_DATA_CHANGED';
  end if;
  if to_regprocedure('public.genesis_discipline(text,uuid,date,jsonb)') is not null
     or exists (select 1 from pg_trigger where tgname = 'trg_genesis_discipline_guard_record')
     or exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
       and policyname = 'storage_athlete_evidence_delete_unreferenced_meal')
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and p.proname like 'genesis_discipline\_%' and p.proname <> 'genesis_discipline_snapshot') then
    raise exception 'GENESIS_F3_REVERT_INCOMPLETE';
  end if;
end
$final$;

commit;
