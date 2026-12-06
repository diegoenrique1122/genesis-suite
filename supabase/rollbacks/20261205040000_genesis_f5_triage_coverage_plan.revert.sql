-- GENESIS OS — Reversión de F5.7 (20261205040000_genesis_f5_triage_coverage_plan). Generada por
-- scripts/lab/f5-build-coverage-migration.mjs (no editar a mano).
-- Reinstala private.genesis_triage_coverage_days con el texto EXACTO de F4 (función SQL; md5 048bc665e36f30d4e6f5068b91b37e64).
-- Tablas que toca: ninguna. Comprueba en la misma transacción que la salida (cobertura y tarjetas), los datos y los permisos
-- no cambian. Orden inverso del lote: ejecutar antes que la reversión de F5.2b.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regprocedure('private.genesis_triage_coverage_days(uuid,date,date)') is null
     or md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure), chr(13), '')) <> '957beb27a9f7aa393259c61705f00dc9' then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_NOT_APPLIED';
  end if;
end
$preflight$;

create temporary table f5_coverage_revert_data_before on commit drop as
select
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text, ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
  (select count(*) from private.discipline_day_contexts) as contexts,
  (select count(*) from private.discipline_day_events) as day_events,
  (select count(*) from private.discipline_training_schedules) as schedules,
  (select count(*) from public.daily_logs) as daily_logs,
  (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d) as decisions_hash,
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash;

create temporary table f5_coverage_revert_acl_before on commit drop as
select p.proacl::text as acl, p.proowner::regrole::text as owner, p.provolatile, p.prosecdef, p.proconfig::text as config
from pg_catalog.pg_proc p where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure;

create temporary table f5_coverage_revert_outputs_before on commit drop as
with z as (
  select z.athlete_id, z.zone, (now() at time zone z.zone)::date as today
  from private.genesis_triage_zones(array(select ap.id from public.athletes_profile ap)) z
), w as (
  select z.athlete_id, v.k, v.f, v.t
  from z cross join lateral (values
    ('weeks', z.today - (extract(isodow from z.today)::integer - 1) - 14, z.today - (extract(isodow from z.today)::integer - 1) - 1),
    ('d60', z.today - 60, z.today - 1),
    ('cross', z.today - 7, z.today + 7)) v(k, f, t)
)
select 'DAYS'::text as kind, w.athlete_id::text || ':' || w.k as key,
  (select md5(coalesce(string_agg(to_jsonb(c)::text, '#' order by c.local_date), ''))
   from private.genesis_triage_coverage_days(w.athlete_id, w.f, w.t) c) as h
from w
union all
select 'CARDS', cp.id::text,
  (select md5(coalesce(string_agg(to_jsonb(x)::text, '#' order by x.card_key), ''))
   from private.genesis_triage_cards(cp.id, cp.user_id, cp.b2b_plan, now(), null) x)
from public.coaches_profile cp
where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id);

create or replace function private.genesis_triage_coverage_days(p_athlete uuid, p_from date, p_to date)
returns table (local_date date, nutrition_planning text, nutrition_planned integer, nutrition_registered integer,
  training_planning text, training_planned integer, training_registered integer)
language sql
stable
set search_path to ''
as $$
  -- Programas, calendarios, contextos y sesiones del atleta se leen una vez para todo el rango. Reglas por día idénticas a F3:
  --   genesis_discipline_program_for (programa que cubre la fecha, sin CANCELLED ni PENDING_ACTIVATION, fechas UTC con un día
  --   de margen inicial), genesis_discipline_schedule_for (effective_from más reciente ya vigente; a igualdad, el más nuevo) y
  --   tipo de día del calendario (solo la fuente SCHEDULE hace previsto un entreno; la declaración del atleta no lo hace).
  with days as (
    select g::date as d from pg_catalog.generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g
  ), progs as materialized (
    select p.service_focus, (p.starts_at at time zone 'UTC')::date - 1 as first_day, (p.ends_at at time zone 'UTC')::date as last_day
    from public.athlete_programs p
    where p.athlete_id = p_athlete and coalesce(p.status, '') not in ('CANCELLED', 'PENDING_ACTIVATION')
      and p.starts_at is not null and p.ends_at is not null
  ), schedules as materialized (
    select s.effective_from, s.created_at, s.training_days, s.rest_days
    from private.discipline_training_schedules s where s.athlete_id = p_athlete and s.effective_from <= p_to
  ), ctx as materialized (
    select distinct on (c.local_date) c.local_date, c.nutrition
    from private.discipline_day_contexts c
    where c.athlete_id = p_athlete and c.local_date between p_from and p_to
    order by c.local_date, c.captured_at desc, c.id desc
  ), sessions as materialized (
    select distinct s.local_date from public.athlete_training_sessions s
    where s.athlete_id = p_athlete and s.local_date between p_from and p_to
  ), base as (
    select days.d, r.habits_data as rec, ctx.nutrition as n,
      exists (select 1 from progs p where p.service_focus in ('NUTRITION', 'BOTH') and days.d between p.first_day and p.last_day)
        as nutrition_applicable,
      exists (select 1 from progs p where p.service_focus in ('TRAINING', 'BOTH') and days.d between p.first_day and p.last_day)
        as training_applicable,
      (select case when extract(isodow from days.d)::smallint = any (s.training_days) then 'TRAINING'
          when extract(isodow from days.d)::smallint = any (s.rest_days) then 'REST' end
        from schedules s where s.effective_from <= days.d order by s.effective_from desc, s.created_at desc limit 1) as scheduled,
      exists (select 1 from sessions x where x.local_date = days.d) as has_session
    from days
    left join public.athletes_profile ap on ap.id = p_athlete
    left join public.daily_logs r on r.user_id = ap.user_id and r.log_date = days.d
    left join ctx on ctx.local_date = days.d
  ), shaped as (
    select b.*,
      case when jsonb_typeof(b.n) = 'object' then b.n end as nut,
      (jsonb_typeof(b.rec) = 'object' and b.rec ->> 'schema_version' = '5') as v5,
      case when jsonb_typeof(b.rec) <> 'object' then null
        when b.rec ->> 'schema_version' = '5' then case when jsonb_typeof(b.rec -> 'legacy') = 'object' then b.rec -> 'legacy' end
        else b.rec end as legacy
    from base b
  ), counted as (
    select s.*,
      case when s.v5 and jsonb_typeof(s.rec -> 'meals') = 'array'
        then (select count(*) from jsonb_array_elements(s.rec -> 'meals') e where jsonb_typeof(e) = 'object') else 0 end
        as declarations,
      case when jsonb_typeof(s.legacy -> 'meals') = 'array'
        then (select count(*) from jsonb_array_elements(s.legacy -> 'meals') e where jsonb_typeof(e) = 'object') else 0 end
        as legacy_meals,
      case when s.v5 and jsonb_typeof(s.rec -> 'training_declaration') = 'object'
        then nullif(s.rec #>> '{training_declaration,status}', '') end as training_status
    from shaped s
  ), planning as (
    select c.*,
      case
        when c.nut is null and not c.nutrition_applicable and c.declarations = 0 and c.legacy_meals = 0 then 'NOT_APPLICABLE'
        when c.nut ->> 'state' = 'PLANNED' then 'KNOWN'
        when c.nut ->> 'state' = 'NO_MEALS' then 'NONE'
        when c.nut ->> 'state' = 'DAY_TYPE_REQUIRED' then 'DAY_TYPE_REQUIRED'
        when c.nut ->> 'state' = 'NOT_APPLICABLE' then 'NOT_APPLICABLE'
        when c.nut ->> 'state' in ('NO_PLAN', 'NO_SELECTION', 'VERSION_SCHEDULED', 'VERSION_EXPIRED', 'PROGRAM_NOT_NUTRITION',
          'PROGRAM_CANCELLED', 'PROGRAM_EXPIRED', 'PROGRAM_PAUSED', 'PROGRAM_PENDING', 'PROGRAM_SCHEDULED', 'PROGRAM_UNAVAILABLE')
          then 'NO_PLAN'
        when c.nut is null and c.legacy_meals > 0 then 'LEGACY'
        else 'UNKNOWN'
      end as n_planning,
      case
        when not c.training_applicable then 'NOT_APPLICABLE'
        when c.scheduled = 'TRAINING' then 'PLANNED'
        when c.scheduled = 'REST' then 'REST'
        else 'UNKNOWN'
      end as t_planning
    from counted c
  )
  select p.d, p.n_planning,
    case when p.n_planning = 'KNOWN' then coalesce(jsonb_array_length(case when jsonb_typeof(p.nut -> 'meals') = 'array'
      then p.nut -> 'meals' end), 0) else 0 end,
    case when p.n_planning = 'KNOWN' then (
      select count(*)::integer from jsonb_array_elements(case when jsonb_typeof(p.nut -> 'meals') = 'array'
        then p.nut -> 'meals' else '[]'::jsonb end) meal
      where coalesce((
        select nullif(x.de ->> 'status', '') from jsonb_array_elements(case when p.v5 and jsonb_typeof(p.rec -> 'meals') = 'array'
          then p.rec -> 'meals' else '[]'::jsonb end) with ordinality x(de, i)
        where jsonb_typeof(x.de) = 'object'
          and x.de ->> 'key' = 'meal:' || coalesce(p.nut ->> 'version_id', '') || ':' || coalesce(meal ->> 'meal_id', '')
        order by x.i desc limit 1), 'SIN_REGISTRAR') not in ('SIN_REGISTRAR', 'NO_PROGRAMADO')
    ) else 0 end,
    p.t_planning,
    case when p.t_planning = 'PLANNED' and (p.has_session or coalesce(p.training_status, '') <> 'NO_PROGRAMADO') then 1 else 0 end,
    case when p.t_planning = 'PLANNED' and (p.has_session
      or (p.training_status is not null and p.training_status not in ('SIN_REGISTRAR', 'NO_PROGRAMADO'))) then 1 else 0 end
  from planning p
  order by p.d;
$$;

revoke all on function private.genesis_triage_coverage_days(uuid, date, date) from public, anon, authenticated;

create temporary table f5_coverage_revert_outputs_after on commit drop as
with z as (
  select z.athlete_id, z.zone, (now() at time zone z.zone)::date as today
  from private.genesis_triage_zones(array(select ap.id from public.athletes_profile ap)) z
), w as (
  select z.athlete_id, v.k, v.f, v.t
  from z cross join lateral (values
    ('weeks', z.today - (extract(isodow from z.today)::integer - 1) - 14, z.today - (extract(isodow from z.today)::integer - 1) - 1),
    ('d60', z.today - 60, z.today - 1),
    ('cross', z.today - 7, z.today + 7)) v(k, f, t)
)
select 'DAYS'::text as kind, w.athlete_id::text || ':' || w.k as key,
  (select md5(coalesce(string_agg(to_jsonb(c)::text, '#' order by c.local_date), ''))
   from private.genesis_triage_coverage_days(w.athlete_id, w.f, w.t) c) as h
from w
union all
select 'CARDS', cp.id::text,
  (select md5(coalesce(string_agg(to_jsonb(x)::text, '#' order by x.card_key), ''))
   from private.genesis_triage_cards(cp.id, cp.user_id, cp.b2b_plan, now(), null) x)
from public.coaches_profile cp
where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id);

do $assert$
begin
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure), chr(13), '')) <> '048bc665e36f30d4e6f5068b91b37e64' then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_REVERT_NOT_F4';
  end if;
  if (select to_jsonb(b) from f5_coverage_revert_acl_before b) is distinct from (select to_jsonb(x) from (select p.proacl::text as acl, p.proowner::regrole::text as owner, p.provolatile, p.prosecdef, p.proconfig::text as config
    from pg_catalog.pg_proc p where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure) x) then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_REVERT_ACL_CHANGED';
  end if;
  if (select to_jsonb(b) from f5_coverage_revert_data_before b) is distinct from (select to_jsonb(x) from (select
      (select count(*) from public.athlete_training_sessions) as sessions,
      (select md5(coalesce(string_agg(s.id::text, ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
      (select count(*) from private.discipline_day_contexts) as contexts,
      (select count(*) from private.discipline_day_events) as day_events,
      (select count(*) from private.discipline_training_schedules) as schedules,
      (select count(*) from public.daily_logs) as daily_logs,
      (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d) as decisions_hash,
      (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash) x) then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_REVERT_DATA_CHANGED';
  end if;
  if exists (select 1 from f5_coverage_revert_outputs_before x full join f5_coverage_revert_outputs_after y on y.kind = x.kind and y.key = x.key
             where x.h is distinct from y.h) then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_REVERT_OUTPUT_CHANGED';
  end if;
end
$assert$;

commit;
