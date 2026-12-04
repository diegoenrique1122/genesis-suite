-- D13 · Reversión de 20261204031242_genesis_time_zone_catalog_d13 (catálogo propio de nombres de zona horaria).
--
-- Restaura EXACTAMENTE los cuerpos de private.genesis_discipline_zone_valid (F3, 20261202161645) y
-- private.genesis_triage_zones (F4, 20261202203000), y retira la copia de nombres, su validación y su refresco.
-- No toca datos de personas: la copia solo contiene nombres de zona de pg_timezone_names.
-- Efecto: vuelve el coste anterior (pg_timezone_names en cada validación). Sin otra consecuencia funcional.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if to_regclass('private.genesis_time_zone_names') is null
     or to_regprocedure('private.genesis_time_zone_valid(text)') is null then
    raise exception 'GENESIS_D13_NOT_APPLIED';
  end if;
end
$preflight$;

create or replace function private.genesis_discipline_zone_valid(p_zone text)
returns boolean
language sql
stable
set search_path to ''
as $$
  select p_zone is not null and pg_catalog.length(p_zone) between 1 and 100
    and exists (select 1 from pg_catalog.pg_timezone_names tz where tz.name = p_zone);
$$;

create or replace function private.genesis_triage_zones(p_athletes uuid[])
returns table (athlete_id uuid, zone text)
language sql
stable
set search_path to ''
as $$
  with names as materialized (select tz.name from pg_catalog.pg_timezone_names tz),
  c as (
    select ap.id,
      (select v.time_zone from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans n on n.id = v.plan_id
        where n.athlete_id = ap.id order by v.created_at desc, v.version_number desc limit 1) as z_plan,
      (select s.time_zone from private.discipline_training_schedules s where s.athlete_id = ap.id order by s.created_at desc limit 1) as z_schedule,
      (select d.habits_data ->> 'time_zone' from public.daily_logs d where d.user_id = ap.user_id and d.habits_data ->> 'schema_version' = '5'
        order by d.log_date desc limit 1) as z_record
    from public.athletes_profile ap where ap.id = any (p_athletes)
  )
  select c.id, coalesce(
    case when pg_catalog.length(c.z_plan) between 1 and 100 and c.z_plan in (select n.name from names n) then c.z_plan end,
    case when pg_catalog.length(c.z_schedule) between 1 and 100 and c.z_schedule in (select n.name from names n) then c.z_schedule end,
    case when pg_catalog.length(c.z_record) between 1 and 100 and c.z_record in (select n.name from names n) then c.z_record end,
    private.genesis_triage_params() ->> 'time_zone_fallback')
  from c;
$$;

revoke all on function private.genesis_discipline_zone_valid(text) from public, anon, authenticated;
revoke all on function private.genesis_triage_zones(uuid[]) from public, anon, authenticated;

drop function private.genesis_time_zone_names_refresh();
drop function private.genesis_time_zone_valid(text);
drop table private.genesis_time_zone_names;

commit;
