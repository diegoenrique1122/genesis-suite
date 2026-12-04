-- D13 · Catálogo propio de nombres de zona horaria (corrección posterior a la migración a Cloudflare, diciembre de 2026).
--
-- Causa medida: cada lectura de la bandeja «Hoy» (public.genesis_coach_triage), de los recordatorios del atleta
-- (public.genesis_athlete_reminders) y de Disciplina F3 (public.genesis_discipline) recorría la vista
-- pg_catalog.pg_timezone_names para validar zonas. Esa vista carga y analiza en cada llamada los 1 196 archivos de zona del
-- servidor: en revisión tarda unos 38 ms en caliente, 433 ms en frío y hasta 2,97 s en la cola. F3 la recorre una vez por
-- validación (hasta 5 por resolución de zona). Las tres RPC eran las más lentas del proyecto (medias de 403, 316 y 225 ms,
-- máximos de 4,9, 3,0 y 2,7 s) y una lectura de la bandeja superó el límite de 8 s del rol authenticated (57014).
--
-- Qué cambia (nada se edita de migraciones instaladas; sin cambios de datos existentes):
--   · private.genesis_time_zone_names: copia de los nombres de pg_timezone_names, cargada al aplicar.
--   · private.genesis_time_zone_valid(text): MISMA regla que F3 (no nula, longitud 1–100 y presente en pg_timezone_names),
--     pero busca primero en la copia (índice) y solo recorre pg_timezone_names si el nombre no está en ella. Así, una zona
--     añadida por una actualización posterior de tzdata sigue siendo válida sin esperar a refrescar la copia.
--   · private.genesis_discipline_zone_valid(text) (F3) y private.genesis_triage_zones(uuid[]) (F4) usan esa función. Mismo
--     orden de fuentes, misma validación, mismos resultados; sin cambios de permisos, reglas, umbrales ni versión de reglas.
--   · private.genesis_time_zone_names_refresh(): mantenimiento tras una actualización de Postgres (añade y retira nombres
--     para que la copia vuelva a ser exactamente pg_timezone_names). Solo para el propietario; nadie más puede llamarla.
--
-- No sube ningún límite de tiempo, no oculta errores y no cambia la lógica de tarjetas, permisos ni acciones.
-- Reversión: supabase/rollbacks/20261204031242_genesis_time_zone_catalog_d13.revert.sql (restaura los cuerpos exactos de F3/F4).
begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- --------------------------------------------------------------------------------------------- 0. comprobación previa
do $preflight$
begin
  if to_regprocedure('private.genesis_discipline_zone_valid(text)') is null then
    raise exception 'GENESIS_D13_PREFLIGHT_F3_MISSING';
  end if;
  if to_regprocedure('private.genesis_triage_zones(uuid[])') is null
     or to_regprocedure('public.genesis_coach_triage(text,jsonb)') is null then
    raise exception 'GENESIS_D13_PREFLIGHT_F4_MISSING';
  end if;
  if to_regclass('private.genesis_time_zone_names') is not null
     or to_regprocedure('private.genesis_time_zone_valid(text)') is not null then
    raise exception 'GENESIS_D13_PREFLIGHT_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- Nombres vigentes leídos UNA sola vez durante la migración (para cargar la copia y para las comprobaciones finales).
create temporary table d13_live_names on commit drop as select tz.name from pg_catalog.pg_timezone_names tz;

-- --------------------------------------------------------------------------------------------- 1. copia de nombres
create table private.genesis_time_zone_names (
  name text primary key check (pg_catalog.char_length(name) between 1 and 100)
);
comment on table private.genesis_time_zone_names is
  'D13: copia de pg_catalog.pg_timezone_names para validar zonas sin recorrer la vista en cada llamada. Refrescar con private.genesis_time_zone_names_refresh() tras actualizar Postgres.';
alter table private.genesis_time_zone_names enable row level security;
revoke all on table private.genesis_time_zone_names from public, anon, authenticated, service_role;

insert into private.genesis_time_zone_names (name)
select l.name from d13_live_names l where pg_catalog.char_length(l.name) between 1 and 100;

-- --------------------------------------------------------------------------------------------- 2. validación
-- Regla de F3 sin cambios: no nula, longitud 1–100 y presente en pg_timezone_names. La copia es un subconjunto exacto de la
-- vista (se carga de ella y el refresco retira lo que ya no exista), así que un acierto en la copia equivale a un acierto en
-- la vista; solo un fallo en la copia consulta la vista. CASE evalúa en orden: la vista no se recorre si hay acierto.
create or replace function private.genesis_time_zone_valid(p_zone text)
returns boolean
language sql
stable
set search_path to ''
as $$
  select case
    when p_zone is null or pg_catalog.length(p_zone) not between 1 and 100 then false
    when exists (select 1 from private.genesis_time_zone_names n where n.name = p_zone) then true
    else exists (select 1 from pg_catalog.pg_timezone_names tz where tz.name = p_zone)
  end;
$$;

-- Mantenimiento: deja la copia exactamente igual a pg_timezone_names. Devuelve cuántos nombres añadió y retiró.
create or replace function private.genesis_time_zone_names_refresh()
returns jsonb
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_added integer;
  v_removed integer;
begin
  create temporary table if not exists d13_refresh_names (name text primary key) on commit drop;
  truncate pg_temp.d13_refresh_names;
  insert into pg_temp.d13_refresh_names (name)
  select tz.name from pg_catalog.pg_timezone_names tz where pg_catalog.char_length(tz.name) between 1 and 100
  on conflict do nothing;
  insert into private.genesis_time_zone_names (name) select r.name from pg_temp.d13_refresh_names r on conflict do nothing;
  get diagnostics v_added = row_count;
  delete from private.genesis_time_zone_names n where not exists (select 1 from pg_temp.d13_refresh_names r where r.name = n.name);
  get diagnostics v_removed = row_count;
  return pg_catalog.jsonb_build_object('added', v_added, 'removed', v_removed,
    'total', (select count(*) from private.genesis_time_zone_names));
end;
$$;

-- --------------------------------------------------------------------------------------------- 3. F3 y F4
-- F3: misma firma, misma regla; ahora sin recorrer la vista en cada validación.
create or replace function private.genesis_discipline_zone_valid(p_zone text)
returns boolean
language sql
stable
set search_path to ''
as $$
  select private.genesis_time_zone_valid(p_zone);
$$;

-- F4: mismo orden de fuentes (plan nutricional → calendario → último registro F3) y la misma validación que F3; sin ninguna
-- válida, UTC. Antes materializaba pg_timezone_names completa en cada llamada.
create or replace function private.genesis_triage_zones(p_athletes uuid[])
returns table (athlete_id uuid, zone text)
language sql
stable
set search_path to ''
as $$
  with c as (
    select ap.id,
      (select v.time_zone from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans n on n.id = v.plan_id
        where n.athlete_id = ap.id order by v.created_at desc, v.version_number desc limit 1) as z_plan,
      (select s.time_zone from private.discipline_training_schedules s where s.athlete_id = ap.id order by s.created_at desc limit 1) as z_schedule,
      (select d.habits_data ->> 'time_zone' from public.daily_logs d where d.user_id = ap.user_id and d.habits_data ->> 'schema_version' = '5'
        order by d.log_date desc limit 1) as z_record
    from public.athletes_profile ap where ap.id = any (p_athletes)
  )
  select c.id, coalesce(
    case when private.genesis_time_zone_valid(c.z_plan) then c.z_plan end,
    case when private.genesis_time_zone_valid(c.z_schedule) then c.z_schedule end,
    case when private.genesis_time_zone_valid(c.z_record) then c.z_record end,
    private.genesis_triage_params() ->> 'time_zone_fallback')
  from c;
$$;

revoke all on function private.genesis_time_zone_valid(text) from public, anon, authenticated;
revoke all on function private.genesis_time_zone_names_refresh() from public, anon, authenticated, service_role;
revoke all on function private.genesis_discipline_zone_valid(text) from public, anon, authenticated;
revoke all on function private.genesis_triage_zones(uuid[]) from public, anon, authenticated;

-- --------------------------------------------------------------------------------------------- 4. comprobación final
-- La copia es exactamente la vista, y la validación nueva da el mismo resultado que la regla de F3 para todos los nombres de
-- la vista y para casos límite (nulo, vacío, mayúsculas, abreviaturas, especificaciones POSIX, inexistentes, > 100).
do $check$
declare
  v_mismatch integer;
begin
  if exists (select l.name from d13_live_names l except select n.name from private.genesis_time_zone_names n)
     or exists (select n.name from private.genesis_time_zone_names n except select l.name from d13_live_names l) then
    raise exception 'GENESIS_D13_CATALOG_MISMATCH';
  end if;
  select count(*) into v_mismatch
  from (select l.name as z from d13_live_names l
        union all
        select x from pg_catalog.unnest(array[null, '', ' ', 'UTC', 'utc', 'Etc/UTC', 'GMT', 'America/Bogota', 'america/bogota',
          'Europe/Madrid', 'EST5EDT', 'UTC+5', 'PST', 'posixrules', 'localtime', 'No/Existe', pg_catalog.repeat('A', 101)]) x) t
  where private.genesis_time_zone_valid(t.z) is distinct from
    (t.z is not null and pg_catalog.length(t.z) between 1 and 100 and t.z in (select l.name from d13_live_names l));
  if v_mismatch <> 0 then
    raise exception 'GENESIS_D13_VALIDATOR_MISMATCH %', v_mismatch;
  end if;
end
$check$;

commit;
