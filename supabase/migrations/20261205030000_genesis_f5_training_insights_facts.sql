-- GENESIS OS — F5.2b · Hechos de entrenamiento derivados al registrar la sesión (rendimiento de la cola «Hoy» y de la
-- lectura F5). Lote de diciembre, 5 dic 2026. Requiere F5.2 (20261205020000) sin cambios. Generada por
-- scripts/lab/f5-build-facts-migration.mjs (no editar a mano).
--
-- Por qué: la aceptación acotada en revisión (F5.5) midió la cola de «Hoy» de un coach Élite con 149 atletas y Trainer Pro
-- detallado en 2,2 s de media en el servidor (F4 sola: 1,0 s). La lectura F5 expandía en cada lectura el JSON de todas las
-- sesiones de la ventana de 8 semanas. Las sesiones son inmutables (solo inserción), así que esa derivación se hace una vez.
--
-- Tablas que toca:
-- - CREA private.training_exercise_facts (un registro por ejercicio prescrito de cada sesión) y
--   private.training_exercise_occurrences (apariciones por identidad comparable y sesión). Derivadas, privadas, sin acceso de
--   clientes, con borrado en cascada desde la sesión. Se rellenan con las sesiones existentes en esta misma transacción.
-- - AÑADE a public.athlete_training_sessions dos disparadores por sentencia: AFTER INSERT (deriva las filas de las sesiones
--   nuevas) y AFTER UPDATE (las rehace si un administrador cambiara una sesión con SQL; los clientes no pueden). No validan,
--   no cambian la sesión ni la RPC de escritura (misma vía, misma validación de F5.1).
-- - LEE (sin escribir) sesiones, el catálogo F5.1 y los parámetros de F5.2.
-- Funciones: crea private.genesis_training_exercise_facts(uuid[]), private.genesis_training_exercise_occurrences(uuid[]) y
-- private.genesis_training_exercise_facts_capture(); redefine private.genesis_training_insight_rows (misma firma, mismos
-- permisos, misma salida: se comprueba en esta transacción para todos los atletas con sesiones y todos los coaches).
-- Reglas sin cambios (f5-insights-1, f5-muscle-groups-1, f5-catalog-1). Un cambio de reglas o de catálogo exige una migración
-- que vuelva a derivar las filas (las filas guardan la versión con la que se derivaron y la lectura filtra por ella).
--
-- Reversión: supabase/rollbacks/20261205030000_genesis_f5_training_insights_facts.revert.sql (reinstala el texto exacto de
-- F5.2 y retira lo derivado; sesiones, referencias y decisiones intactas; misma salida).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regprocedure('private.genesis_training_insights_params()') is null
     or to_regclass('private.training_volume_references') is null
     or to_regclass('private.training_exercise_catalog') is null then
    raise exception 'GENESIS_F5_FACTS_REQUIRES_F52';
  end if;
  if to_regclass('private.training_exercise_facts') is not null
     or to_regclass('private.training_exercise_occurrences') is not null
     or exists (select 1 from pg_catalog.pg_trigger
                where tgname in ('genesis_f5_training_exercise_facts', 'genesis_f5_training_exercise_facts_refresh')) then
    raise exception 'GENESIS_F5_FACTS_ALREADY_APPLIED';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_training_insight_rows(uuid[],uuid,timestamptz,text)'::regprocedure), chr(13), '')) <> 'a2e31664376ba7dc52cb8757e8c987e9' then
    raise exception 'GENESIS_F5_FACTS_BASELINE_MISMATCH insight_rows';
  end if;
end
$preflight$;

create temporary table f5_facts_data_before on commit drop as
select
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
    ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
  (select md5(coalesce(string_agg(to_jsonb(r)::text, ',' order by r.id), '')) from private.training_volume_references r) as references_hash,
  (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d) as decisions_hash,
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash;

-- Salida de la lectura de F5.2 antes de cambiar nada (mismo instante: now() es fijo en la transacción).
create temporary table f5_facts_outputs_before on commit drop as
select k.mode, k.key,
  (select md5(coalesce(string_agg(r.athlete_id::text || r.kind || r.payload::text, '#' order by r.athlete_id, r.kind, r.payload::text), ''))
   from private.genesis_training_insight_rows(k.athletes, k.coach, now(), k.mode) r) as h
from (
  select 'READ'::text as mode, ap.id as key, array[ap.id] as athletes, ap.coach_id as coach
  from public.athletes_profile ap
  where exists (select 1 from public.athlete_training_sessions s where s.athlete_id = ap.id)
  union all
  select 'CARDS', cp.id, array(select ap.id from public.athletes_profile ap where ap.coach_id = cp.id order by ap.id), cp.id
  from public.coaches_profile cp
  where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id)
) k;

-- ------------------------------------------------------------------------------------------------ tablas derivadas
create table private.training_exercise_facts (
  session_id uuid not null references public.athlete_training_sessions (id) on delete cascade,
  ord integer not null,
  athlete_id uuid not null,
  local_date date not null,
  completed_at timestamptz not null,
  week_start date not null,
  -- Nulo cuando la sesión no tiene la clave «exercises» (p. ej. '{}'): misma semántica de tres valores que la lectura de F5.2.
  has_detail boolean,
  idx integer not null,
  rx_name text,
  rx_label text,
  rx_equipment text,
  rx_prescription text not null,
  rx_pattern text,
  rx_identity text,
  rx_identity_source text not null,
  rx_group text,
  recorded boolean not null,
  sub jsonb,
  om jsonb,
  done integer not null,
  skipped integer not null,
  b_0_4 integer not null,
  b_5 integer not null,
  b_gt_5 integer not null,
  b_unrec integer not null,
  eligible integer not null,
  best jsonb,
  rules_version text not null,
  catalog_version text not null,
  primary key (session_id, ord)
);
create index training_exercise_facts_athlete_date_idx on private.training_exercise_facts (athlete_id, local_date);
alter table private.training_exercise_facts enable row level security;
revoke all on table private.training_exercise_facts from public, anon, authenticated, service_role;
comment on table private.training_exercise_facts is
  'F5.2b · Hechos por ejercicio prescrito de cada sesión de Trainer Pro (identidad, grupo, sustitución, omisión y series '
  'agregadas por categoría de RIR y e1RM representativo), derivados UNA vez al registrar la sesión, que es inmutable. '
  'Derivados, no auditoría: la fuente sigue siendo public.athlete_training_sessions. Sin acceso de clientes.';

create table private.training_exercise_occurrences (
  session_id uuid not null references public.athlete_training_sessions (id) on delete cascade,
  identity text not null,
  athlete_id uuid not null,
  local_date date not null,
  completed_at timestamptz not null,
  in_session integer not null,
  idx integer not null,
  pre_gap text,
  role text not null,
  equipment text,
  prescription text,
  source text not null,
  done integer not null,
  eligible integer not null,
  best jsonb,
  rules_version text not null,
  catalog_version text not null,
  primary key (session_id, identity)
);
create index training_exercise_occurrences_rank_idx on private.training_exercise_occurrences
  (athlete_id, identity, local_date desc, completed_at desc, session_id desc);
alter table private.training_exercise_occurrences enable row level security;
revoke all on table private.training_exercise_occurrences from public, anon, authenticated, service_role;
comment on table private.training_exercise_occurrences is
  'F5.2b · Apariciones por identidad comparable y sesión (prescrito o sustituto con catálogo), derivadas de '
  'private.training_exercise_facts al registrar la sesión. Base de las tendencias. Sin acceso de clientes.';

-- ------------------------------------------------------------------------------------------------ derivación (una vez)
-- F5.2b · Derivación de hechos por ejercicio y de apariciones por identidad (la usa scripts/lab/f5-build-facts-migration.mjs).
-- Es la MISMA derivación que hacía private.genesis_training_insight_rows de F5.2 en cada lectura (prm/cat/grp/names/s/rx/px/ex/st/sa/sb
-- y la agrupación «occ»), aplicada a un conjunto de sesiones. No editar sin regenerar y volver a probar la equivalencia.
create function private.genesis_training_exercise_facts(p_sessions uuid[])
returns table (session_id uuid, ord integer, athlete_id uuid, local_date date, completed_at timestamptz, week_start date,
  has_detail boolean, idx integer, rx_name text, rx_label text, rx_equipment text, rx_prescription text, rx_pattern text,
  rx_identity text, rx_identity_source text, rx_group text, recorded boolean, sub jsonb, om jsonb, done integer,
  skipped integer, b_0_4 integer, b_5 integer, b_gt_5 integer, b_unrec integer, eligible integer, best jsonb,
  rules_version text, catalog_version text)
language sql
stable
set search_path to ''
as $$
  with prm as materialized (
    select private.genesis_training_insights_params() as p
  ),
  cat as materialized (
    select c.catalog_id, c.muscle_label_es, c.muscle_group, c.aliases, c.name_es
    from private.training_exercise_catalog c
    where c.catalog_version = (select prm.p ->> 'catalog_version' from prm)
  ),
  grp as materialized (
    select distinct c.muscle_label_es as label, c.muscle_group as code from cat c
  ),
  names as materialized (
    select n.name, n.label, min(n.catalog_id) as catalog_id
    from (
      select c.name_es as name, c.muscle_label_es as label, c.catalog_id from cat c
      union all
      select a.alias, c.muscle_label_es, c.catalog_id from cat c cross join lateral pg_catalog.unnest(c.aliases) a(alias)
    ) n
    group by n.name, n.label
    having count(distinct n.catalog_id) = 1
  ),
  s as materialized (
    select s.id, s.athlete_id, s.local_date, s.completed_at, s.workout_snapshot as snap, s.performance_data as perf,
      case when s.performance_data ->> 'weight_unit' = 'LB' then (select (prm.p ->> 'lb_to_kg')::numeric from prm)
        else 1::numeric end as to_kg,
      pg_catalog.jsonb_typeof(s.performance_data -> 'exercises') = 'array' as has_detail,
      pg_catalog.date_trunc('week', s.local_date::timestamp)::date as week_start
    from public.athlete_training_sessions s
    where s.id = any(p_sessions)
  ),
  rx as materialized (
    select s.id as session_id, s.athlete_id, s.local_date, s.completed_at, s.week_start, s.has_detail,
      (e.ord - 1)::integer as idx,
      nullif(pg_catalog.btrim(e.value ->> 'name'), '') as rx_name,
      nullif(pg_catalog.btrim(e.value ->> 'catalog_id'), '') as rx_catalog_id,
      nullif(pg_catalog.btrim(e.value ->> 'muscle'), '') as rx_label,
      upper(nullif(pg_catalog.btrim(e.value ->> 'equipment'), '')) as rx_equipment,
      coalesce(e.value ->> 'reps', '') || '|' || coalesce(e.value ->> 'rir', '') as rx_prescription,
      nullif(pg_catalog.btrim(coalesce(e.value ->> 'movement_pattern', e.value ->> 'pattern')), '') as rx_pattern
    from s
    cross join lateral pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(s.snap -> 'exercises') = 'array'
      then s.snap -> 'exercises' else '[]'::jsonb end) with ordinality e(value, ord)
    where pg_catalog.jsonb_typeof(e.value) = 'object'
  ),
  px as materialized (
    select s.id as session_id, (pe.value ->> 'exercise_index')::integer as idx, pe.value -> 'substitution' as sub,
      pe.value -> 'omission' as om,
      case when pg_catalog.jsonb_typeof(pe.value -> 'sets') = 'array' then pe.value -> 'sets' else '[]'::jsonb end as sets, s.to_kg
    from s
    cross join lateral pg_catalog.jsonb_array_elements(case when s.has_detail then s.perf -> 'exercises' else '[]'::jsonb end) pe(value)
  ),
  ex as materialized (
    select rx.athlete_id, rx.session_id, rx.local_date, rx.completed_at, rx.week_start, rx.has_detail, rx.idx,
      rx.rx_name, rx.rx_label, rx.rx_equipment, rx.rx_prescription, rx.rx_pattern,
      coalesce(cid.catalog_id, nm.catalog_id) as rx_identity,
      case when rx.rx_catalog_id is not null then case when cid.catalog_id is not null then 'CATALOG' else 'UNKNOWN_CATALOG_ID' end
        when nm.catalog_id is not null then 'NAME_EXACT' else 'CUSTOM' end as rx_identity_source,
      g.code as rx_group, px.session_id is not null as recorded, px.sub, px.om
    from rx
    left join cat cid on cid.catalog_id = rx.rx_catalog_id
    left join names nm on rx.rx_catalog_id is null and nm.name = rx.rx_name and nm.label = rx.rx_label
    left join grp g on g.label = rx.rx_label
    left join px on px.session_id = rx.session_id and px.idx = rx.idx
  ),
  st as materialized (
    select v.session_id, v.idx, v.to_kg, v.set_number, v.status, v.weight, v.reps, v.rir,
      v.status = 'COMPLETED' and v.weight > 0 and v.reps between 2 and 10 and v.rir is not null
        and v.rir = pg_catalog.trunc(v.rir) and v.rir between 0 and 2 as ok
    from (
      select px.session_id, px.idx, px.to_kg, (x.value ->> 'set_number')::integer as set_number,
        coalesce(x.value ->> 'status', 'COMPLETED') as status, (x.value ->> 'weight')::numeric as weight,
        (x.value ->> 'reps')::integer as reps, (x.value ->> 'rir')::numeric as rir
      from px
      cross join lateral pg_catalog.jsonb_array_elements(px.sets) x(value)
      offset 0
    ) v
  ),
  sa as materialized (
    select st.session_id, st.idx, st.to_kg,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1))::integer as done,
      (count(*) filter (where st.status = 'SKIPPED'))::integer as skipped,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1 and st.rir <= 4))::integer as b_0_4,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1 and st.rir > 4 and st.rir <= 5))::integer as b_5,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1 and st.rir > 5))::integer as b_gt_5,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1 and st.rir is null))::integer as b_unrec,
      (count(*) filter (where st.ok))::integer as eligible,
      max(array[st.weight * (1 + st.reps / 30.0), -st.set_number, st.weight, st.reps, st.rir]) filter (where st.ok) as best_key
    from st
    group by st.session_id, st.idx, st.to_kg
  ),
  sb as materialized (
    select sa.session_id, sa.idx, sa.done, sa.skipped, sa.b_0_4, sa.b_5, sa.b_gt_5, sa.b_unrec, sa.eligible,
      case when sa.best_key is not null then pg_catalog.jsonb_build_object('set_number', (-sa.best_key[2])::integer,
        'weight', sa.best_key[3], 'reps', sa.best_key[4]::integer, 'rir', sa.best_key[5],
        'e1rm_kg', pg_catalog.round(sa.best_key[3] * sa.to_kg * (1 + sa.best_key[4] / 30.0), 1)) end as best
    from sa
  )
  select ex.session_id, (pg_catalog.row_number() over (partition by ex.session_id order by ex.idx))::integer,
    ex.athlete_id, ex.local_date, ex.completed_at, ex.week_start, ex.has_detail, ex.idx,
    ex.rx_name, ex.rx_label, ex.rx_equipment, ex.rx_prescription, ex.rx_pattern, ex.rx_identity, ex.rx_identity_source,
    ex.rx_group, ex.recorded, ex.sub, ex.om,
    coalesce(sb.done, 0), coalesce(sb.skipped, 0), coalesce(sb.b_0_4, 0), coalesce(sb.b_5, 0), coalesce(sb.b_gt_5, 0),
    coalesce(sb.b_unrec, 0), coalesce(sb.eligible, 0), sb.best,
    (select prm.p ->> 'rules_version' from prm), (select prm.p ->> 'catalog_version' from prm)
  from ex
  left join sb on sb.session_id = ex.session_id and sb.idx = ex.idx;
$$;
comment on function private.genesis_training_exercise_facts(uuid[]) is
  'F5.2b · Hechos por ejercicio prescrito de las sesiones dadas (misma derivación que la lectura F5.2). Sin acceso de clientes.';

-- Apariciones por identidad y sesión (misma agrupación que «occ» de F5.2; depende solo de la sesión).
create function private.genesis_training_exercise_occurrences(p_sessions uuid[])
returns table (session_id uuid, identity text, athlete_id uuid, local_date date, completed_at timestamptz, in_session integer,
  idx integer, pre_gap text, role text, equipment text, prescription text, source text, done integer, eligible integer,
  best jsonb, rules_version text, catalog_version text)
language sql
stable
set search_path to ''
as $$
  select o.session_id, o.identity, min(o.athlete_id::text)::uuid, min(o.local_date), min(o.completed_at),
    count(*)::integer, min(o.idx), min(o.pre_gap), min(o.role), min(o.equipment), min(o.prescription), min(o.source),
    max(o.done), max(o.eligible), (pg_catalog.array_agg(o.best))[1], min(o.rules_version), min(o.catalog_version)
  from (
    select f.athlete_id, f.rx_identity as identity, f.session_id, f.idx, f.local_date, f.completed_at, 'PRESCRIBED' as role,
      f.rx_equipment as equipment, f.rx_prescription as prescription, f.rx_identity_source as source,
      case when not f.has_detail then 'NO_DETAIL' when f.sub is not null then 'SUBSTITUTED'
        when not f.recorded then 'NOT_RECORDED' end as pre_gap, f.done, f.eligible, f.best, f.rules_version, f.catalog_version
    from private.training_exercise_facts f where f.session_id = any(p_sessions) and f.rx_identity is not null
    union all
    select f.athlete_id, f.sub ->> 'executed_catalog_id', f.session_id, f.idx, f.local_date, f.completed_at, 'SUBSTITUTE',
      f.sub ->> 'executed_equipment', f.rx_prescription, 'CATALOG', null::text, f.done, f.eligible, f.best, f.rules_version,
      f.catalog_version
    from private.training_exercise_facts f
    where f.session_id = any(p_sessions) and f.sub ? 'executed_catalog_id' and f.sub ->> 'executed_catalog_id' is not null
  ) o
  group by o.session_id, o.identity;
$$;
comment on function private.genesis_training_exercise_occurrences(uuid[]) is
  'F5.2b · Apariciones por identidad comparable (prescrito o sustituto con catálogo) de las sesiones dadas, desde sus hechos.';

-- ------------------------------------------------------------------------------------------------ captura al registrar
create or replace function private.genesis_training_exercise_facts_capture()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_ids uuid[];
begin
  select pg_catalog.array_agg(n.id) into v_ids from changed_sessions n;
  if v_ids is null then
    return null;
  end if;
  -- Las sesiones son de solo inserción para los clientes (RPC). Si un administrador cambiara una con SQL, sus filas
  -- derivadas se rehacen aquí para que nunca queden desfasadas.
  if tg_op = 'UPDATE' then
    delete from private.training_exercise_occurrences o where o.session_id = any(v_ids);
    delete from private.training_exercise_facts f where f.session_id = any(v_ids);
  end if;
  insert into private.training_exercise_facts (session_id, ord, athlete_id, local_date, completed_at, week_start, has_detail, idx, rx_name, rx_label, rx_equipment, rx_prescription, rx_pattern, rx_identity, rx_identity_source, rx_group, recorded, sub, om, done, skipped, b_0_4, b_5, b_gt_5, b_unrec, eligible, best, rules_version, catalog_version)
  select f.session_id, f.ord, f.athlete_id, f.local_date, f.completed_at, f.week_start, f.has_detail, f.idx, f.rx_name, f.rx_label, f.rx_equipment, f.rx_prescription, f.rx_pattern, f.rx_identity, f.rx_identity_source, f.rx_group, f.recorded, f.sub, f.om, f.done, f.skipped, f.b_0_4, f.b_5, f.b_gt_5, f.b_unrec, f.eligible, f.best, f.rules_version, f.catalog_version from private.genesis_training_exercise_facts(v_ids) f;
  insert into private.training_exercise_occurrences (session_id, identity, athlete_id, local_date, completed_at, in_session, idx, pre_gap, role, equipment, prescription, source, done, eligible, best, rules_version, catalog_version)
  select o.session_id, o.identity, o.athlete_id, o.local_date, o.completed_at, o.in_session, o.idx, o.pre_gap, o.role, o.equipment, o.prescription, o.source, o.done, o.eligible, o.best, o.rules_version, o.catalog_version from private.genesis_training_exercise_occurrences(v_ids) o;
  return null;
end;
$$;
comment on function private.genesis_training_exercise_facts_capture() is
  'F5.2b · Deriva hechos y apariciones de las sesiones insertadas (o rehace las de las actualizadas), por sentencia. '
  'No valida ni modifica la sesión: la validación sigue siendo la de la RPC de Trainer Pro.';

create trigger genesis_f5_training_exercise_facts
after insert on public.athlete_training_sessions
referencing new table as changed_sessions
for each statement execute function private.genesis_training_exercise_facts_capture();

create trigger genesis_f5_training_exercise_facts_refresh
after update on public.athlete_training_sessions
referencing new table as changed_sessions
for each statement execute function private.genesis_training_exercise_facts_capture();

-- ------------------------------------------------------------------------------------------------ relleno de lo existente
insert into private.training_exercise_facts (session_id, ord, athlete_id, local_date, completed_at, week_start, has_detail, idx, rx_name, rx_label, rx_equipment, rx_prescription, rx_pattern, rx_identity, rx_identity_source, rx_group, recorded, sub, om, done, skipped, b_0_4, b_5, b_gt_5, b_unrec, eligible, best, rules_version, catalog_version)
select f.session_id, f.ord, f.athlete_id, f.local_date, f.completed_at, f.week_start, f.has_detail, f.idx, f.rx_name, f.rx_label, f.rx_equipment, f.rx_prescription, f.rx_pattern, f.rx_identity, f.rx_identity_source, f.rx_group, f.recorded, f.sub, f.om, f.done, f.skipped, f.b_0_4, f.b_5, f.b_gt_5, f.b_unrec, f.eligible, f.best, f.rules_version, f.catalog_version
from private.genesis_training_exercise_facts(array(select s.id from public.athlete_training_sessions s)) f;
insert into private.training_exercise_occurrences (session_id, identity, athlete_id, local_date, completed_at, in_session, idx, pre_gap, role, equipment, prescription, source, done, eligible, best, rules_version, catalog_version)
select o.session_id, o.identity, o.athlete_id, o.local_date, o.completed_at, o.in_session, o.idx, o.pre_gap, o.role, o.equipment, o.prescription, o.source, o.done, o.eligible, o.best, o.rules_version, o.catalog_version
from private.genesis_training_exercise_occurrences(array(select s.id from public.athlete_training_sessions s)) o;
-- Estadísticas del planificador para las tablas recién rellenadas (sin ellas la nueva lectura elige planes peores).
analyze private.training_exercise_facts;
analyze private.training_exercise_occurrences;

-- ------------------------------------------------------------------------------------------------ lectura desde los hechos
create or replace function private.genesis_training_insight_rows(p_athletes uuid[], p_coach uuid, p_now timestamptz,
  p_mode text default 'READ')
returns table (athlete_id uuid, kind text, payload jsonb)
language sql
stable
set search_path to ''
as $$
  with prm as materialized (
    select private.genesis_training_insights_params() as p
  ),
  win as materialized (
    select z.athlete_id, z.zone, (p_now at time zone z.zone)::date as today,
      pg_catalog.date_trunc('week', ((p_now at time zone z.zone)::date)::timestamp)::date as cur_week
    from private.genesis_triage_zones(p_athletes) z
  ),
  cat as materialized (
    select c.catalog_id, c.name_es, c.name_en, c.muscle_group, c.muscle_label_es, c.equipment, c.movement_pattern, c.aliases
    from private.training_exercise_catalog c
    where c.catalog_version = (select prm.p ->> 'catalog_version' from prm)
  ),
  grp as materialized (
    select distinct c.muscle_label_es as label, c.muscle_group as code from cat c
  ),
  -- Sesiones de la ventana: solo para el resumen WINDOW de la lectura (recuentos); no se expande su JSON.
  s as materialized (
    select s.athlete_id, pg_catalog.jsonb_typeof(s.performance_data -> 'exercises') = 'array' as has_detail
    from public.athlete_training_sessions s
    join win w on w.athlete_id = s.athlete_id
    where p_mode = 'READ' and s.athlete_id = any(p_athletes)
      and s.completed_at >= p_now - pg_catalog.make_interval(days => 7 * (select (prm.p ->> 'window_weeks')::integer from prm) + 7)
      and s.local_date >= w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1)
  ),
  -- Ejercicio prescrito con su identidad, grupo y series ya agregadas: hechos derivados al registrar la sesión
  -- (private.genesis_training_exercise_facts, misma derivación que hacía esta función en lectura) con la misma ventana.
  ex as materialized (
    select f.athlete_id, f.session_id, f.local_date, f.completed_at, f.week_start, f.has_detail, w.cur_week, f.idx,
      f.rx_name, f.rx_label, f.rx_equipment, f.rx_prescription, f.rx_pattern, f.rx_identity, f.rx_identity_source,
      f.rx_group, f.recorded, f.sub, f.om, f.done, f.skipped, f.b_0_4, f.b_5, f.b_gt_5, f.b_unrec, f.eligible, f.best
    from private.training_exercise_facts f
    join win w on w.athlete_id = f.athlete_id
    where f.athlete_id = any(p_athletes)
      and f.completed_at >= p_now - pg_catalog.make_interval(days => 7 * (select (prm.p ->> 'window_weeks')::integer from prm) + 7)
      and f.local_date >= w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1)
      and f.rules_version = (select prm.p ->> 'rules_version' from prm)
      and f.catalog_version = (select prm.p ->> 'catalog_version' from prm)
      and (p_mode = 'READ' or f.local_date >= w.cur_week - 7
        or f.completed_at >= p_now - pg_catalog.make_interval(days => (select (prm.p ->> 'pain_card_days')::integer from prm)))
  ),
  -- Apariciones por identidad (derivadas al registrar la sesión, misma agrupación por sesión) dentro de la ventana: orden y
  -- recuento con columnas estrechas; el detalle solo de las tres últimas (fecha local, instante y sesión descendentes).
  occw as materialized (
    select o.athlete_id, o.identity, o.session_id,
      pg_catalog.row_number() over (partition by o.athlete_id, o.identity
        order by o.local_date desc, o.completed_at desc, o.session_id desc) as rn,
      count(*) over (partition by o.athlete_id, o.identity) as n
    from private.training_exercise_occurrences o
    join win w on w.athlete_id = o.athlete_id
    where o.athlete_id = any(p_athletes)
      and o.completed_at >= p_now - pg_catalog.make_interval(days => 7 * (select (prm.p ->> 'window_weeks')::integer from prm) + 7)
        and o.local_date >= w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1)
        and o.rules_version = (select prm.p ->> 'rules_version' from prm)
        and o.catalog_version = (select prm.p ->> 'catalog_version' from prm)
  ),
  ranked as materialized (
    select o.athlete_id, o.identity, o.session_id, o.local_date, o.completed_at, o.in_session, o.idx, o.pre_gap, o.role,
      o.equipment, o.prescription, o.source, o.done, o.eligible, o.best, x.rn, x.n
    from occw x
    join private.training_exercise_occurrences o on o.session_id = x.session_id and o.identity = x.identity
    where x.rn <= 3
  ),
  ef as (
    select ex.* from ex
  ),
  -- Las tres últimas apariciones con sus huecos (los que dependen de las series) y la observación representativa.
  top as materialized (
    select r.athlete_id, r.identity, r.session_id, r.local_date, r.completed_at, r.role, r.equipment, r.prescription, r.source,
      r.rn, r.n,
      case when r.in_session > 1 then 'REPEATED_IN_SESSION' when r.pre_gap is not null then r.pre_gap
        when coalesce(r.done, 0) = 0 then 'OMITTED' when coalesce(r.eligible, 0) = 0 then 'NO_ELIGIBLE_SET' end as gap,
      case when r.in_session = 1 then r.best end as best
    from ranked r
    where r.rn <= 3
  ),
  trend as materialized (
    select r.athlete_id, r.identity, max(r.n)::integer as occurrences,
      bool_or(r.source = 'NAME_EXACT') as by_name,
      bool_or(r.equipment is null) as equipment_unknown,
      (count(distinct r.equipment))::integer as equipments,
      (count(distinct r.prescription))::integer as prescriptions,
      (pg_catalog.array_agg(r.gap order by r.rn) filter (where r.gap is not null))[1] as first_gap,
      max((r.best ->> 'e1rm_kg')::numeric) filter (where r.rn = 3 and r.gap is null) as a,
      max((r.best ->> 'e1rm_kg')::numeric) filter (where r.rn = 2 and r.gap is null) as b,
      max((r.best ->> 'e1rm_kg')::numeric) filter (where r.rn = 1 and r.gap is null) as c,
      pg_catalog.string_agg(r.session_id::text, ',' order by r.rn desc) as sessions,
      max(r.completed_at) as occurred_at
    from top r
    group by r.athlete_id, r.identity
  ),
  trend_status as materialized (
    select t.*,
      case when t.occurrences < 3 then 'INSUFFICIENT'
        when t.first_gap is not null or t.equipments > 1 or t.prescriptions > 1 then 'NOT_EVALUABLE'
        when t.a > t.b and t.b > t.c then 'DECLINING'
        else 'NOT_DECLINING' end as status,
      case when t.occurrences < 3 then 'FEWER_THAN_3_OCCURRENCES'
        when t.first_gap is not null then t.first_gap
        when t.equipments > 1 then 'EQUIPMENT_CHANGED'
        when t.prescriptions > 1 then 'PRESCRIPTION_CHANGED' end as reason
    from trend t
  ),
  obs as materialized (
    select r.athlete_id, r.identity,
      pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('session_id', r.session_id, 'local_date', r.local_date, 'role', r.role,
        'comparable', r.gap is null, 'reason', r.gap, 'equipment', r.equipment, 'observation',
        case when r.gap is null then r.best end) order by r.rn desc) as observations
    from top r
    join trend_status t on t.athlete_id = r.athlete_id and t.identity = r.identity
    where p_mode = 'READ' or t.status = 'DECLINING'
    group by r.athlete_id, r.identity
  ),
  vol as materialized (
    select ef.athlete_id, ef.week_start,
      coalesce(case when ef.sub is not null then ef.sub ->> 'executed_muscle_group' else ef.rx_group end, 'UNCLASSIFIED') as grp,
      sum(ef.b_0_4)::integer as rir_0_4, sum(ef.b_5)::integer as rir_5, sum(ef.b_gt_5)::integer as rir_gt_5,
      sum(ef.b_unrec)::integer as unrecorded, sum(ef.done)::integer as total
    from ef
    where ef.done > 0 and (p_mode = 'READ' or ef.week_start >= ef.cur_week - 7)
    group by ef.athlete_id, ef.week_start, 3
  ),
  ref_latest as materialized (
    select distinct on (r.scope, r.athlete_id, r.muscle_group) r.id, r.scope, r.athlete_id, r.muscle_group, r.mv, r.mev, r.mrv,
      r.revision, r.created_at, pg_catalog.num_nonnulls(r.mv, r.mev, r.mrv) > 0 as active
    from private.training_volume_references r
    where p_coach is not null and r.coach_id = p_coach and (r.scope = 'COACH_DEFAULT' or r.athlete_id = any(p_athletes))
    order by r.scope, r.athlete_id, r.muscle_group, r.revision desc
  ),
  -- Referencia efectiva por grupo: la del atleta si está configurada; si no, la general del coach; si no, ninguna.
  refs as materialized (
    select w.athlete_id, g.code as grp,
      case when ra.active then ra.id when rd.active then rd.id end as eff_id,
      case when ra.active then 'ATHLETE' when rd.active then 'COACH_DEFAULT' end as eff_scope,
      case when ra.active then ra.mv when rd.active then rd.mv end as mv,
      case when ra.active then ra.mev when rd.active then rd.mev end as mev,
      case when ra.active then ra.mrv when rd.active then rd.mrv end as mrv,
      case when ra.active then ra.revision when rd.active then rd.revision end as eff_revision,
      case when ra.active then ra.created_at when rd.active then rd.created_at end as eff_at,
      case when ra.id is not null then pg_catalog.jsonb_build_object('id', ra.id, 'revision', ra.revision, 'mv', ra.mv,
        'mev', ra.mev, 'mrv', ra.mrv, 'set_at', ra.created_at, 'cleared', not ra.active) end as athlete_ref,
      case when rd.id is not null then pg_catalog.jsonb_build_object('id', rd.id, 'revision', rd.revision, 'mv', rd.mv,
        'mev', rd.mev, 'mrv', rd.mrv, 'set_at', rd.created_at, 'cleared', not rd.active) end as default_ref
    from win w
    cross join (select distinct g0.code from grp g0) g
    left join ref_latest ra on ra.scope = 'ATHLETE' and ra.athlete_id = w.athlete_id and ra.muscle_group = g.code
    left join ref_latest rd on rd.scope = 'COACH_DEFAULT' and rd.muscle_group = g.code
  ),
  refstat as materialized (
    select w.athlete_id, wk.week_start, wk.is_current, rf.grp, rf.mv, rf.mev, rf.mrv, rf.eff_id, rf.eff_scope, rf.eff_revision,
      rf.eff_at, coalesce(v.rir_0_4, 0) as rir_0_4, coalesce(v.rir_5, 0) as rir_5, coalesce(v.rir_gt_5, 0) as rir_gt_5,
      coalesce(v.unrecorded, 0) as unrecorded, wk.week_start::timestamp at time zone w.zone as occurred_at
    from win w
    cross join lateral (values (w.cur_week, true), (w.cur_week - 7, false)) wk(week_start, is_current)
    join refs rf on rf.athlete_id = w.athlete_id
    left join vol v on v.athlete_id = w.athlete_id and v.week_start = wk.week_start and v.grp = rf.grp
    where rf.eff_id is not null or v.total > 0
  ),
  pain as materialized (
    select ef.athlete_id, ef.session_id, ef.local_date, ef.completed_at,
      pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('exercise_index', ef.idx,
        'exercise', ef.rx_name,
        'substitution', case when ef.sub ->> 'reason' = 'PAIN_OR_DISCOMFORT' then pg_catalog.jsonb_build_object(
          'executed_name', ef.sub ->> 'executed_name', 'note', case when p_mode = 'READ' then ef.sub ->> 'note' end) end,
        'omission', case when ef.om ->> 'reason' = 'PAIN_OR_DISCOMFORT' then pg_catalog.jsonb_build_object(
          'skipped_sets', ef.skipped, 'note', case when p_mode = 'READ' then ef.om ->> 'note' end) end)) order by ef.idx) as items
    from ef
    where (ef.sub ->> 'reason' = 'PAIN_OR_DISCOMFORT' or ef.om ->> 'reason' = 'PAIN_OR_DISCOMFORT')
      and (p_mode = 'READ' or ef.completed_at >= p_now - pg_catalog.make_interval(days =>
        (select (prm.p ->> 'pain_card_days')::integer from prm)))
    group by ef.athlete_id, ef.session_id, ef.local_date, ef.completed_at
  ),
  -- Contexto energético: objetivo vigente, kcal de la versión efectiva HOY y mantenimiento estimado por F2. Consumo real: desconocido.
  energy as materialized (
    select w.athlete_id, private.genesis_goal_code(ap.goal::text) as goal, ver.id as version_id,
      case when ver.target_calories_kcal > 0 then ver.target_calories_kcal end as plan_kcal,
      case when mt.kcal > 0 then mt.kcal end as maintenance_kcal
    from win w
    join public.athletes_profile ap on ap.id = w.athlete_id
    left join lateral private.genesis_triage_latest_program(w.athlete_id) lp on true
    left join public.athlete_nutrition_plans pl on pl.program_id = lp.id and pl.athlete_id = w.athlete_id
    left join public.athlete_nutrition_plan_versions ver
      on ver.id = private.genesis_nutrition_effective_version_id(pl.id, p_now) and ver.status = 'APPROVED'
    left join lateral (
      select case when pg_catalog.jsonb_typeof(np.rationale -> 'energy' -> 'maintenanceKcal') = 'number'
        then (np.rationale -> 'energy' ->> 'maintenanceKcal')::numeric end as kcal
      from private.nutrition_proposals np
      where ver.id is not null and np.version_id = ver.id
      order by np.updated_at desc, np.id desc
      limit 1
    ) mt on true
  )
  select w.athlete_id, 'WINDOW'::text, pg_catalog.jsonb_build_object('zone', w.zone, 'today', w.today, 'current_week', w.cur_week,
    'from_week', w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1),
    'weeks', (select (prm.p ->> 'window_weeks')::integer from prm),
    'sessions', (select count(*) from s where s.athlete_id = w.athlete_id),
    'sessions_without_detail', (select count(*) from s where s.athlete_id = w.athlete_id and not s.has_detail))
  from win w where p_mode = 'READ'
  union all
  select e.athlete_id, 'ENERGY', pg_catalog.jsonb_build_object('goal', e.goal, 'plan_version_id', e.version_id,
    'plan_kcal', e.plan_kcal, 'maintenance_kcal', e.maintenance_kcal,
    'maintenance_source', case when e.maintenance_kcal is not null then 'F2_PROPOSAL_ESTIMATE' end,
    'planned_balance_kcal', case when e.plan_kcal is not null and e.maintenance_kcal is not null
      then pg_catalog.round(e.plan_kcal - e.maintenance_kcal) end,
    'planned_deficit', case when e.plan_kcal is not null and e.maintenance_kcal is not null
      then e.plan_kcal < e.maintenance_kcal end,
    'intake', 'UNKNOWN',
    'safeguard', coalesce(e.goal = 'FAT_LOSS', false) or coalesce(e.plan_kcal < e.maintenance_kcal, false),
    'safeguard_reason', case when e.goal = 'FAT_LOSS' then 'FAT_LOSS_GOAL'
      when e.plan_kcal < e.maintenance_kcal then 'PLANNED_DEFICIT' end,
    'status', case when e.goal is not null and e.plan_kcal is not null and e.maintenance_kcal is not null then 'COMPLETE'
      when e.goal is null and e.plan_kcal is null and e.maintenance_kcal is null then 'UNKNOWN' else 'PARTIAL' end)
  from energy e
  union all
  select v.athlete_id, 'VOLUME', pg_catalog.jsonb_build_object('week_start', v.week_start, 'group', v.grp, 'rir_0_4', v.rir_0_4,
    'rir_5', v.rir_5, 'rir_gt_5', v.rir_gt_5, 'unrecorded', v.unrecorded, 'total', v.total)
  from vol v where p_mode = 'READ'
  union all
  select x.athlete_id, 'PATTERN', pg_catalog.jsonb_build_object('pattern', x.pattern, 'rir_0_4', x.rir_0_4, 'rir_5', x.rir_5,
    'rir_gt_5', x.rir_gt_5, 'unrecorded', x.unrecorded, 'total', x.total)
  from (
    select ef.athlete_id,
      coalesce(case when ef.sub is not null then sc.movement_pattern else ef.rx_pattern end, 'UNCLASSIFIED') as pattern,
      sum(ef.b_0_4)::integer as rir_0_4, sum(ef.b_5)::integer as rir_5, sum(ef.b_gt_5)::integer as rir_gt_5,
      sum(ef.b_unrec)::integer as unrecorded, sum(ef.done)::integer as total
    from ef
    left join private.training_exercise_catalog sc
      on sc.catalog_version = ef.sub ->> 'catalog_version' and sc.catalog_id = ef.sub ->> 'executed_catalog_id'
    where ef.done > 0 and p_mode = 'READ'
    group by ef.athlete_id, 2
  ) x
  union all
  select r.athlete_id, 'REFERENCE', pg_catalog.jsonb_build_object('group', r.grp,
    'effective', case when r.eff_id is not null then pg_catalog.jsonb_build_object('id', r.eff_id, 'scope', r.eff_scope,
      'mv', r.mv, 'mev', r.mev, 'mrv', r.mrv, 'revision', r.eff_revision, 'set_at', r.eff_at, 'set_by_role', 'COACH') end,
    'athlete', r.athlete_ref, 'coach_default', r.default_ref)
  from refs r where p_mode = 'READ'
  union all
  select r.athlete_id, 'REFERENCE_STATUS', pg_catalog.jsonb_build_object('week_start', r.week_start, 'is_current', r.is_current,
    'group', r.grp, 'rir_0_4', r.rir_0_4, 'rir_5', r.rir_5, 'rir_gt_5', r.rir_gt_5, 'unrecorded', r.unrecorded,
    'incomplete', r.unrecorded > 0, 'mv', r.mv, 'mev', r.mev, 'mrv', r.mrv, 'reference_id', r.eff_id,
    'reference_scope', r.eff_scope, 'reference_revision', r.eff_revision, 'reference_set_at', r.eff_at,
    'status', x.status, 'occurred_at', r.occurred_at)
  from refstat r
  cross join lateral (select case when r.eff_id is null then 'NO_REFERENCE'
      when r.mrv is not null and r.rir_0_4 > r.mrv then 'ABOVE_MRV'
      when r.mv is not null and r.rir_0_4 < r.mv then 'BELOW_MV'
      when r.mev is not null and r.rir_0_4 < r.mev then 'BELOW_MEV'
      else 'WITHIN_REFERENCES' end as status) x
  where p_mode = 'READ' or x.status = 'ABOVE_MRV'
  union all
  select t.athlete_id, 'TREND', pg_catalog.jsonb_build_object('identity', t.identity, 'name', c.name_es, 'name_en', c.name_en,
    'muscle_group', c.muscle_group, 'status', t.status, 'reason', t.reason, 'occurrences', t.occurrences,
    'values_kg', pg_catalog.jsonb_build_array(t.a, t.b, t.c), 'observations', o.observations,
    'limitations', pg_catalog.to_jsonb(pg_catalog.array_remove(array[
      case when t.by_name then 'IDENTIFIED_BY_NAME' end,
      case when t.equipment_unknown then 'EQUIPMENT_UNSPECIFIED' end,
      'E1RM_IS_AN_ESTIMATE', 'UNVERIFIED_CONDITIONS'], null)),
    'stamp', (select prm.p ->> 'rules_version' from prm) || ':' || t.sessions, 'occurred_at', t.occurred_at)
  from trend_status t
  join cat c on c.catalog_id = t.identity
  join obs o on o.athlete_id = t.athlete_id and o.identity = t.identity
  where p_mode = 'READ' or t.status = 'DECLINING'
  union all
  select x.athlete_id, 'NOT_COMPARABLE', pg_catalog.jsonb_build_object('name', x.name, 'reason', x.reason,
    'occurrences', x.occurrences, 'last_date', x.last_date)
  from (
    select ef.athlete_id, coalesce(ef.rx_name, '') as name, ef.rx_identity_source as reason, count(*)::integer as occurrences,
      max(ef.local_date) as last_date
    from ef where ef.rx_identity is null and p_mode = 'READ'
    group by ef.athlete_id, 2, 3
    union all
    select ef.athlete_id, coalesce(ef.sub ->> 'executed_name', ''), 'SUBSTITUTE_WITHOUT_CATALOG_ID', count(*)::integer,
      max(ef.local_date)
    from ef where ef.sub is not null and not (ef.sub ? 'executed_catalog_id') and p_mode = 'READ'
    group by ef.athlete_id, 2, 3
  ) x
  union all
  select p.athlete_id, 'PAIN', pg_catalog.jsonb_build_object('session_id', p.session_id, 'local_date', p.local_date,
    'completed_at', p.completed_at, 'items', p.items, 'exercises', pg_catalog.jsonb_array_length(p.items))
  from pain p;
$$;
comment on function private.genesis_training_insight_rows(uuid[], uuid, timestamptz, text) is
  'F5 · Hechos de entrenamiento de las últimas semanas (volumen ejecutado por grupo y categoría de RIR, e1RM y tendencia, '
  'referencias del coach, señales de dolor y contexto energético). Única fuente para Entreno, Historial y la cola de F4.';

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_training_exercise_facts(uuid[]) from public, anon, authenticated;
revoke all on function private.genesis_training_exercise_occurrences(uuid[]) from public, anon, authenticated;
revoke all on function private.genesis_training_exercise_facts_capture() from public, anon, authenticated;
revoke all on function private.genesis_training_insight_rows(uuid[], uuid, timestamptz, text) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ aserciones
create temporary table f5_facts_outputs_after on commit drop as
select k.mode, k.key,
  (select md5(coalesce(string_agg(r.athlete_id::text || r.kind || r.payload::text, '#' order by r.athlete_id, r.kind, r.payload::text), ''))
   from private.genesis_training_insight_rows(k.athletes, k.coach, now(), k.mode) r) as h
from (
  select 'READ'::text as mode, ap.id as key, array[ap.id] as athletes, ap.coach_id as coach
  from public.athletes_profile ap
  where exists (select 1 from public.athlete_training_sessions s where s.athlete_id = ap.id)
  union all
  select 'CARDS', cp.id, array(select ap.id from public.athletes_profile ap where ap.coach_id = cp.id order by ap.id), cp.id
  from public.coaches_profile cp
  where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id)
) k;

do $assert$
begin
  if (select (b.sessions, b.sessions_hash, b.references_hash, b.decisions_hash, b.events_hash) from f5_facts_data_before b)
     is distinct from (select (x.sessions, x.sessions_hash, x.references_hash, x.decisions_hash, x.events_hash) from (
       select
         (select count(*) from public.athlete_training_sessions) as sessions,
         (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
           ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
         (select md5(coalesce(string_agg(to_jsonb(r)::text, ',' order by r.id), '')) from private.training_volume_references r) as references_hash,
         (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d) as decisions_hash,
         (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash) x) then
    raise exception 'GENESIS_F5_FACTS_DATA_CHANGED';
  end if;
  if exists (select 1 from f5_facts_outputs_before x full join f5_facts_outputs_after y on y.mode = x.mode and y.key = x.key
             where x.h is distinct from y.h) then
    raise exception 'GENESIS_F5_FACTS_OUTPUT_CHANGED';
  end if;
  -- El relleno es exactamente la derivación de todas las sesiones existentes.
  if (select count(*) from private.training_exercise_facts)
     <> (select count(*) from private.genesis_training_exercise_facts(array(select s.id from public.athlete_training_sessions s)))
     or (select count(*) from private.training_exercise_occurrences)
     <> (select count(*) from private.genesis_training_exercise_occurrences(array(select s.id from public.athlete_training_sessions s))) then
    raise exception 'GENESIS_F5_FACTS_BACKFILL_INCOMPLETE';
  end if;
  if has_table_privilege('authenticated', 'private.training_exercise_facts', 'select')
     or has_table_privilege('anon', 'private.training_exercise_facts', 'select')
     or has_table_privilege('authenticated', 'private.training_exercise_occurrences', 'select')
     or has_table_privilege('anon', 'private.training_exercise_occurrences', 'select')
     or has_function_privilege('authenticated', 'private.genesis_training_exercise_facts(uuid[])', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_training_insight_rows(uuid[],uuid,timestamptz,text)'::regprocedure, 'execute') then
    raise exception 'GENESIS_F5_FACTS_GRANTS';
  end if;
  if (select count(*) from pg_catalog.pg_trigger
      where tgname in ('genesis_f5_training_exercise_facts', 'genesis_f5_training_exercise_facts_refresh')
        and tgrelid = 'public.athlete_training_sessions'::regclass and tgenabled = 'O') <> 2 then
    raise exception 'GENESIS_F5_FACTS_TRIGGER_MISSING';
  end if;
end
$assert$;

commit;
