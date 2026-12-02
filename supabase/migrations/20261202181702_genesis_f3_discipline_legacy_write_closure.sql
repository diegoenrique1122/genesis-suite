-- GENESIS OS — F3.1 (lote de actualización, dic 2026) · Cierre del camino antiguo de escritura de Disciplina.
--
-- Verificación adversarial con sesiones authenticated reales (tools/review/f3-legacy-paths.mjs, antes de esta migración):
--   · un atleta no Élite escribía su registro diario por INSERT/UPDATE directo y por save_daily_discipline_checkin;
--   · un INSERT con user_id ajeno se reescribía al propio y creaba una fila;
--   · comidas versionadas «YES» de hace 5 días (o una fecha «mañana» eligiendo la zona en el RPC antiguo) llegaban a las
--     métricas del coach y a la exportación, fuera de la ventana hoy/ayer de F3;
--   · un cuerpo HTTP crudo con "schema_version": 5.0 eludía la guarda de F3 (comparaba el texto '5'): estados inventados,
--     «YES», agua 99 y una foto ajena llegaban como si fueran un registro F3;
--   · en carreras, la escritura antigua entraba primero y acababa dentro del registro F3;
--   · el atleta falseaba el resumen privado escribiendo athletes_profile.discipline_metrics.
--
-- Qué cambia (contrato: SOLO public.genesis_discipline escribe el registro diario de Disciplina):
--   1. public.save_daily_discipline_checkin queda RETIRADO: misma firma y permisos, responde GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED.
--   2. public.daily_logs: se retiran INSERT y UPDATE a authenticated y service_role (lectura y borrado sin cambios).
--   3. La guarda trg_genesis_discipline_guard_record exige la marca del RPC de F3 en TODA alta o modificación (cualquier
--      versión de esquema): ningún otro camino, ni siquiera una función o una sesión de mantenimiento sin la marca explícita.
--   4. athletes_profile.discipline_metrics ya no se puede escribir (su único escritor era el RPC retirado; F3 escribe el
--      resumen privado directamente).
--
-- Qué NO cambia: ningún dato (comprobado al final), la ventana hoy/ayer, el calendario semanal mínimo, el RPC de F3, la lectura
-- (RLS de daily_logs), el borrado de cuentas (DELETE en cascada) y las migraciones instaladas.
-- Reversión: supabase/rollbacks/20261202181702_genesis_f3_discipline_legacy_write_closure.revert.sql.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_discipline(text,uuid,date,jsonb)') is null
     or to_regprocedure('private.genesis_discipline_guard_record()') is null
     or to_regprocedure('public.save_daily_discipline_checkin(jsonb)') is null
     or to_regprocedure('private.genesis_archive_discipline_snapshot()') is null then
    raise exception 'GENESIS_F3_1_REQUIRES_F3';
  end if;
  if coalesce(obj_description('public.save_daily_discipline_checkin(jsonb)'::regprocedure, 'pg_proc'), '') like 'F3.1%' then
    raise exception 'GENESIS_F3_1_ALREADY_APPLIED';
  end if;
  -- Un registro con forma de F3 que no escribió F3 (versión de esquema 5 escrita como otro número) exige revisión manual.
  if exists (select 1 from public.daily_logs d
             where jsonb_typeof(d.habits_data -> 'schema_version') = 'number'
               and d.habits_data -> 'schema_version' = '5'::jsonb
               and d.habits_data ->> 'schema_version' <> '5') then
    raise exception 'GENESIS_F3_1_ANOMALOUS_SCHEMA_ROWS';
  end if;
end
$preflight$;

create temp table f3_1_before on commit drop as
select (select count(*) from public.daily_logs) as logs,
  (select md5(coalesce(string_agg(id::text || ':' || coalesce(habits_data::text, '') || ':' || coalesce(compliance_score::text, ''), ',' order by id), '')) from public.daily_logs) as logs_hash,
  (select md5(coalesce(string_agg(athlete_id::text || ':' || payload::text, ',' order by athlete_id), '')) from private.athlete_discipline_snapshots) as snap_hash,
  (select md5(coalesce(string_agg(id::text || ':' || coalesce(discipline_metrics::text, ''), ',' order by id), '')) from public.athletes_profile) as profile_hash;

-- 1. RPC anterior retirado (misma firma, mismos permisos; un cliente antiguo recibe un error claro, nunca una escritura).
create or replace function public.save_daily_discipline_checkin(p_payload jsonb)
returns table (log_date date, saved_at timestamptz, athlete_profile_id uuid, saved_payload jsonb)
language plpgsql
set search_path to ''
as $$
begin
  raise exception 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED'
    using errcode = '42501', hint = 'Disciplina se registra con public.genesis_discipline (F3).';
end;
$$;
comment on function public.save_daily_discipline_checkin(jsonb) is
  'F3.1 · Retirado. El registro diario de Disciplina solo se escribe con public.genesis_discipline (ventana hoy/ayer, '
  'revisión por ítem, idempotencia y elegibilidad Élite en servidor).';

-- 2. Sin escritura directa del registro diario desde la API (lectura por RLS y borrado sin cambios).
revoke insert, update on table public.daily_logs from authenticated, service_role;

-- 3. Guarda estricta: toda alta o modificación del registro diario exige la marca del RPC de F3.
create or replace function private.genesis_discipline_guard_record()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  -- F3.1: solo public.genesis_discipline escribe el registro diario (marca transaccional que pone y retira ese RPC).
  if coalesce(current_setting('genesis.discipline_writer', true), '') <> 'f3' then
    raise exception 'GENESIS_DISCIPLINE_RECORD_REQUIRES_F3' using errcode = '55000';
  end if;
  return new;
end;
$$;

-- 4. Resumen privado: athletes_profile.discipline_metrics ya no se escribe (F3 escribe private.athlete_discipline_snapshots).
create or replace function private.genesis_archive_discipline_snapshot()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.discipline_metrics is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'GENESIS_DISCIPLINE_SNAPSHOT_PRIVATE' using errcode = '42501';
  end if;

  -- F3.1: su único escritor era el RPC retirado; nadie puede sustituir el resumen desde el perfil.
  raise exception 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED' using errcode = '42501';
end;
$$;

-- ------------------------------------------------------------------------------------------------ comprobación final
do $final$
declare
  v_before record;
  v_retired boolean := false;
begin
  select * into v_before from f3_1_before;
  if v_before.logs <> (select count(*) from public.daily_logs)
     or v_before.logs_hash <> (select md5(coalesce(string_agg(id::text || ':' || coalesce(habits_data::text, '') || ':' || coalesce(compliance_score::text, ''), ',' order by id), '')) from public.daily_logs)
     or v_before.snap_hash <> (select md5(coalesce(string_agg(athlete_id::text || ':' || payload::text, ',' order by athlete_id), '')) from private.athlete_discipline_snapshots)
     or v_before.profile_hash <> (select md5(coalesce(string_agg(id::text || ':' || coalesce(discipline_metrics::text, ''), ',' order by id), '')) from public.athletes_profile) then
    raise exception 'GENESIS_F3_1_DATA_CHANGED';
  end if;
  begin
    perform public.save_daily_discipline_checkin('{}'::jsonb);
  exception when others then
    v_retired := sqlerrm = 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED';
  end;
  if not v_retired
     or has_table_privilege('authenticated', 'public.daily_logs', 'insert')
     or has_table_privilege('authenticated', 'public.daily_logs', 'update')
     or has_table_privilege('service_role', 'public.daily_logs', 'insert')
     or has_table_privilege('service_role', 'public.daily_logs', 'update')
     or not has_table_privilege('authenticated', 'public.daily_logs', 'select')
     or not has_function_privilege('authenticated', 'public.genesis_discipline(text,uuid,date,jsonb)', 'execute')
     or (select count(*) from pg_trigger where tgname = 'trg_genesis_discipline_guard_record') <> 1 then
    raise exception 'GENESIS_F3_1_FINAL_CHECK_FAILED';
  end if;
end
$final$;

commit;
