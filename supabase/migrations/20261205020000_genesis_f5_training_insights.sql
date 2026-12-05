-- GENESIS OS — F5.2 · Volumen ejecutado, e1RM y tendencias, referencias del coach, contexto energético y alertas en «Hoy»
-- (lote de diciembre, 5 dic 2026). Requiere F5.1 (20261205010000) y F4 (20261202203000) sin cambios. Contrato:
-- docs/F5_CHECKPOINT.md, secciones 2 a 6. Generada por scripts/lab/f5-build-insights-migration.mjs (no editar a mano).
--
-- Tablas que toca:
-- - CREA private.training_volume_references (referencias MV/MEV/MRV del coach: solo inserción, revisión, autor, fecha y
--   ámbito ATHLETE o COACH_DEFAULT; sin acceso directo de clientes).
-- - AMPLÍA la restricción de categorías de private.triage_decisions con PERFORMANCE_TREND, VOLUME_REFERENCE y PAIN_SIGNAL
--   (ninguna fila existente cambia).
-- - LEE (sin escribir) public.athlete_training_sessions, public.athletes_profile, public.athlete_programs,
--   public.athlete_nutrition_plans, public.athlete_nutrition_plan_versions, private.nutrition_proposals y
--   private.training_exercise_catalog.
-- - Solo si existe private.f5_insights_archive (reinstalación tras una reversión con datos): devuelve sus filas a
--   private.training_volume_references y private.triage_decisions y retira el archivo vacío.
-- Funciones: crea private.genesis_training_insights_params(), private.genesis_training_insight_rows(...) y
-- public.genesis_training_insights(text, jsonb) (authenticated); amplía private.genesis_triage_cards, _actions, _link y
-- _apply de F4 (mismas firmas y permisos). Nada cambia rutinas, nutrición ni sesiones; no hay push, correo ni mensajes.
--
-- Reversión: supabase/rollbacks/20261205020000_genesis_f5_training_insights.revert.sql (reinstala el texto exacto de F4;
-- las referencias y decisiones F5 que existan se guardan en un archivo privado; si no hay ninguna, huella exacta).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

create temporary table f5_insights_before on commit drop as
select
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
    ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash,
  (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d
     where d.category not in ('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL')) as decisions_hash,
  (select md5(coalesce(string_agg(a.id::text || ':' || md5(coalesce(a.training_plan::text, '')) || ':' || coalesce(a.goal::text, ''),
    ',' order by a.id), '')) from public.athletes_profile a) as athletes_hash;

do $preflight$
begin
  if to_regprocedure('private.genesis_training_insights_params()') is not null
     or to_regclass('private.training_volume_references') is not null then
    raise exception 'GENESIS_F5_INSIGHTS_ALREADY_APPLIED';
  end if;
  if to_regclass('private.training_exercise_catalog') is null or to_regprocedure('private.genesis_f5_execution_params()') is null then
    raise exception 'GENESIS_F5_INSIGHTS_REQUIRES_F51';
  end if;
  if to_regclass('private.triage_decisions') is null or to_regprocedure('private.genesis_triage_cards(uuid, uuid, text, timestamp with time zone, uuid)') is null then
    raise exception 'GENESIS_F5_INSIGHTS_REQUIRES_F4';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_cards(uuid, uuid, text, timestamp with time zone, uuid)'::regprocedure), chr(13), '')) <> 'e458e44401a4bba3efd1b8a485280fe6' then
    raise exception 'GENESIS_F5_INSIGHTS_BASELINE_MISMATCH cards';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_actions(text)'::regprocedure), chr(13), '')) <> '8d103e3859afe7478db8120728beb77f' then
    raise exception 'GENESIS_F5_INSIGHTS_BASELINE_MISMATCH actions';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_link(text, uuid, uuid)'::regprocedure), chr(13), '')) <> '9b42a3250c161595cf3ea45546e756ad' then
    raise exception 'GENESIS_F5_INSIGHTS_BASELINE_MISMATCH link';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_apply(uuid, uuid, text, timestamp with time zone, text, jsonb, boolean)'::regprocedure), chr(13), '')) <> '67d0abc083081afdcc6206bc25ae1cac' then
    raise exception 'GENESIS_F5_INSIGHTS_BASELINE_MISMATCH apply';
  end if;
  if (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
      where c.conrelid = 'private.triage_decisions'::regclass and c.conname = 'triage_decisions_category_check')
     is distinct from $def$CHECK ((category = ANY (ARRAY['CHAT'::text, 'WOMENS'::text, 'INACTIVITY'::text, 'PROPOSAL'::text, 'ROUTINE'::text, 'GOAL_CHANGE'::text, 'REASSESSMENT'::text, 'GOAL_AMBIGUOUS'::text, 'RENEWAL'::text, 'EXPIRED'::text, 'MILESTONE'::text, 'NUTRITION_END'::text, 'COVERAGE'::text, 'RETURN'::text])))$def$ then
    raise exception 'GENESIS_F5_INSIGHTS_BASELINE_MISMATCH category_check';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ referencias del coach
create table private.training_volume_references (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.coaches_profile(id) on delete cascade,
  athlete_id uuid references public.athletes_profile(id) on delete cascade,
  scope text not null check (scope in ('ATHLETE', 'COACH_DEFAULT')),
  classification_version text not null check (classification_version = 'f5-muscle-groups-1'),
  muscle_group text not null check (muscle_group in ('CHEST', 'BACK', 'SHOULDERS', 'BICEPS', 'TRICEPS', 'FOREARMS', 'QUADRICEPS', 'HAMSTRINGS', 'GLUTES', 'ADDUCTORS', 'ABDUCTORS', 'CALVES', 'CORE')),
  mv integer check (mv between 0 and 100),
  mev integer check (mev between 0 and 100),
  mrv integer check (mrv between 0 and 100),
  revision integer not null check (revision between 1 and 1000000000),
  request_id uuid not null unique,
  author_user_id uuid not null references public.users_master(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint training_volume_references_scope_chk check ((scope = 'ATHLETE') = (athlete_id is not null)),
  constraint training_volume_references_coherent_chk check ((mv is null or mev is null or mv <= mev)
    and (mev is null or mrv is null or mev <= mrv) and (mv is null or mrv is null or mv <= mrv)),
  constraint training_volume_references_revision_key unique nulls not distinct (coach_id, scope, athlete_id, muscle_group, revision)
);
create index training_volume_references_athlete_idx on private.training_volume_references (athlete_id) where athlete_id is not null;
alter table private.training_volume_references enable row level security;
revoke all on table private.training_volume_references from public, anon, authenticated, service_role;
comment on table private.training_volume_references is
  'F5 · Referencias semanales MV/MEV/MRV configuradas por el coach (series RIR 0–4 por grupo principal). Solo inserción: cada '
  'cambio es una revisión nueva con autor, fecha del servidor y ámbito; borrar es una revisión vacía. Sin valores '
  'predeterminados. Son criterios del coach, no prueba fisiológica.';

create or replace function private.genesis_f5_reference_append_only()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  raise exception 'GENESIS_TRAINING_REFERENCE_APPEND_ONLY' using errcode = '42501';
end;
$$;
create trigger training_volume_references_append_only
  before update on private.training_volume_references
  for each row execute function private.genesis_f5_reference_append_only();

-- ------------------------------------------------------------------------------------------------ categorías de la cola
alter table private.triage_decisions drop constraint triage_decisions_category_check;
alter table private.triage_decisions add constraint triage_decisions_category_check
  check (category in ('CHAT', 'WOMENS', 'INACTIVITY', 'PROPOSAL', 'ROUTINE', 'GOAL_CHANGE', 'REASSESSMENT', 'GOAL_AMBIGUOUS', 'RENEWAL', 'EXPIRED', 'MILESTONE', 'NUTRITION_END', 'COVERAGE', 'RETURN', 'PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL'));

-- ------------------------------------------------------------------------------------------------ reglas y hechos
create or replace function private.genesis_training_insights_params()
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select pg_catalog.jsonb_build_object(
    'rules_version', 'f5-insights-1',
    'classification_version', 'f5-muscle-groups-1',
    'catalog_version', 'f5-catalog-1',
    'muscle_groups', pg_catalog.jsonb_build_array('CHEST', 'BACK', 'SHOULDERS', 'BICEPS', 'TRICEPS', 'FOREARMS', 'QUADRICEPS', 'HAMSTRINGS', 'GLUTES', 'ADDUCTORS', 'ABDUCTORS', 'CALVES', 'CORE'),
    'window_weeks', 8,
    'week_start', 'MONDAY',
    'counted_set', 'COMPLETED_WITH_REPS',
    'attribution', 'PRIMARY_GROUP_ONCE',
    'rir_categories', pg_catalog.jsonb_build_array('RIR_0_4', 'RIR_5', 'RIR_GT_5', 'UNRECORDED'),
    'reference_compared_category', 'RIR_0_4',
    'e1rm', pg_catalog.jsonb_build_object('formula', 'EPLEY', 'expression', 'load_kg * (1 + reps / 30)', 'min_reps', 2,
      'max_reps', 10, 'rir_min', 0, 'rir_max', 2, 'rir_integer', true, 'load_kg_greater_than', 0,
      'representative', 'MAX_E1RM_LOWEST_SET_ON_TIE', 'rounding_kg', 0.1),
    'lb_to_kg', 0.45359237,
    'trend_observations', 3,
    'trend_rule', 'STRICT_DECREASE_OF_ROUNDED_VALUES',
    'reference_min', 0,
    'reference_max', 100,
    'pain_card_days', 14,
    'volume_card_weeks', 2,
    'unverifiable_conditions', pg_catalog.jsonb_build_array('REST', 'TEMPO', 'RANGE_OF_MOTION', 'EXERCISE_ORDER', 'TECHNIQUE'));
$$;
comment on function private.genesis_training_insights_params() is
  'F5 · Reglas versionadas de volumen ejecutado, e1RM, tendencia, referencias del coach y alertas. Cambiar una regla exige otra '
  'versión en una migración nueva.';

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
  -- Nombre exacto (o alias histórico exacto) + grupo de la rutina = una única entrada del catálogo. Si no, no se identifica.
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
      pg_catalog.date_trunc('week', s.local_date::timestamp)::date as week_start, w.cur_week
    from public.athlete_training_sessions s
    join win w on w.athlete_id = s.athlete_id
    where s.athlete_id = any(p_athletes)
      and s.completed_at >= p_now - pg_catalog.make_interval(days => 7 * (select (prm.p ->> 'window_weeks')::integer from prm) + 7)
      and s.local_date >= w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1)
  ),
  rx as materialized (
    select s.id as session_id, s.athlete_id, s.local_date, s.completed_at, s.week_start, s.has_detail, s.cur_week,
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
  -- Ejercicio prescrito: identidad (catálogo, nombre exacto o no comparable), grupo y lo registrado (sin datos de series).
  ex as materialized (
    select rx.athlete_id, rx.session_id, rx.local_date, rx.completed_at, rx.week_start, rx.has_detail, rx.cur_week, rx.idx,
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
  -- Apariciones por identidad: el prescrito (interrumpido si se sustituyó) y el sustituto con catálogo (su propia serie).
  -- El orden y el número de apariciones no dependen de las series; los huecos que sí dependen se completan en «top».
  occ as materialized (
    select o.athlete_id, o.identity, o.session_id, min(o.local_date) as local_date, min(o.completed_at) as completed_at,
      count(*)::integer as in_session, min(o.idx) as idx, min(o.pre_gap) as pre_gap,
      min(o.role) as role, min(o.equipment) as equipment, min(o.prescription) as prescription, min(o.source) as source
    from (
      select ex.athlete_id, ex.rx_identity as identity, ex.session_id, ex.idx, ex.local_date, ex.completed_at, 'PRESCRIBED' as role,
        ex.rx_equipment as equipment, ex.rx_prescription as prescription, ex.rx_identity_source as source,
        case when not ex.has_detail then 'NO_DETAIL' when ex.sub is not null then 'SUBSTITUTED'
          when not ex.recorded then 'NOT_RECORDED' end as pre_gap
      from ex where ex.rx_identity is not null
      union all
      select ex.athlete_id, ex.sub ->> 'executed_catalog_id', ex.session_id, ex.idx, ex.local_date, ex.completed_at, 'SUBSTITUTE',
        ex.sub ->> 'executed_equipment', ex.rx_prescription, 'CATALOG', null::text
      from ex where ex.sub ? 'executed_catalog_id'
    ) o
    group by o.athlete_id, o.identity, o.session_id
  ),
  ranked as materialized (
    select o.*,
      pg_catalog.row_number() over (partition by o.athlete_id, o.identity
        order by o.local_date desc, o.completed_at desc, o.session_id desc) as rn,
      count(*) over (partition by o.athlete_id, o.identity) as n
    from occ o
  ),
  -- Ejercicios cuyas series hacen falta: todos en lectura; en tarjetas, solo los que usa alguna alerta (las dos semanas de las
  -- referencias, las tres últimas apariciones de cada identidad y el dolor reciente). Mismo resultado con menos trabajo.
  need as materialized (
    select ex.session_id, ex.idx from ex
    where p_mode <> 'READ' and (ex.week_start >= ex.cur_week - 7
      or ((ex.sub ->> 'reason' = 'PAIN_OR_DISCOMFORT' or ex.om ->> 'reason' = 'PAIN_OR_DISCOMFORT')
        and ex.completed_at >= p_now - pg_catalog.make_interval(days => (select (prm.p ->> 'pain_card_days')::integer from prm))))
    union
    select r.session_id, r.idx from ranked r where p_mode <> 'READ' and r.rn <= 3 and r.in_session = 1
  ),
  -- Por ejercicio: series ejecutadas (COMPLETED con repeticiones), su categoría de RIR y la serie representativa del e1RM
  -- (mayor e1RM; empate: menor número de serie). max() sobre un arreglo ordena igual que «e1RM desc, serie asc» sin ordenar
  -- todas las series de la ventana.
  -- Cada serie se lee una sola vez (CTE materializada) y solo de los ejercicios necesarios.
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
      where p_mode = 'READ' or (px.session_id, px.idx) in (select n.session_id, n.idx from need n)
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
  ),
  ef as materialized (
    select ex.athlete_id, ex.session_id, ex.local_date, ex.completed_at, ex.week_start, ex.has_detail, ex.cur_week, ex.idx,
      ex.rx_name, ex.rx_label, ex.rx_equipment, ex.rx_prescription, ex.rx_pattern, ex.rx_identity, ex.rx_identity_source,
      ex.rx_group, ex.recorded, ex.sub, ex.om,
      coalesce(sb.done, 0) as done, coalesce(sb.skipped, 0) as skipped, coalesce(sb.b_0_4, 0) as b_0_4,
      coalesce(sb.b_5, 0) as b_5, coalesce(sb.b_gt_5, 0) as b_gt_5, coalesce(sb.b_unrec, 0) as b_unrec,
      coalesce(sb.eligible, 0) as eligible, sb.best
    from ex
    left join sb on sb.session_id = ex.session_id and sb.idx = ex.idx
    where p_mode = 'READ' or (ex.session_id, ex.idx) in (select n.session_id, n.idx from need n)
  ),
  -- Las tres últimas apariciones con sus huecos (los que dependen de las series) y la observación representativa.
  top as materialized (
    select r.athlete_id, r.identity, r.session_id, r.local_date, r.completed_at, r.role, r.equipment, r.prescription, r.source,
      r.rn, r.n,
      case when r.in_session > 1 then 'REPEATED_IN_SESSION' when r.pre_gap is not null then r.pre_gap
        when coalesce(sb.done, 0) = 0 then 'OMITTED' when coalesce(sb.eligible, 0) = 0 then 'NO_ELIGIBLE_SET' end as gap,
      case when r.in_session = 1 then sb.best end as best
    from ranked r
    left join sb on sb.session_id = r.session_id and sb.idx = r.idx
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
      max(r.completed_at) as occurred_at,
      pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('session_id', r.session_id, 'local_date', r.local_date, 'role', r.role,
        'comparable', r.gap is null, 'reason', r.gap, 'equipment', r.equipment, 'observation',
        case when r.gap is null then r.best end) order by r.rn desc) as observations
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
    'values_kg', pg_catalog.jsonb_build_array(t.a, t.b, t.c), 'observations', t.observations,
    'limitations', pg_catalog.to_jsonb(pg_catalog.array_remove(array[
      case when t.by_name then 'IDENTIFIED_BY_NAME' end,
      case when t.equipment_unknown then 'EQUIPMENT_UNSPECIFIED' end,
      'E1RM_IS_AN_ESTIMATE', 'UNVERIFIED_CONDITIONS'], null)),
    'stamp', (select prm.p ->> 'rules_version' from prm) || ':' || t.sessions, 'occurred_at', t.occurred_at)
  from trend_status t
  join cat c on c.catalog_id = t.identity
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

create or replace function public.genesis_training_insights(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_action text := upper(pg_catalog.btrim(coalesce(p_action, '')));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_params jsonb := private.genesis_training_insights_params();
  v_admin boolean;
  v_coach uuid;
  v_plan text;
  v_athlete uuid;
  v_athlete_coach uuid;
  v_scope text;
  v_group text;
  v_key text;
  v_value jsonb;
  v_mv integer;
  v_mev integer;
  v_mrv integer;
  v_expected integer;
  v_req uuid;
  v_current private.training_volume_references%rowtype;
  v_row private.training_volume_references%rowtype;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'GENESIS_TRAINING_INSIGHTS_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.genesis_requester_active() then
    raise exception 'GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED' using errcode = '42501';
  end if;
  if jsonb_typeof(v_payload) <> 'object' or pg_catalog.pg_column_size(v_payload) > 4096 then
    raise exception 'GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  v_admin := coalesce(private.is_super_admin(), false);
  select cp.id, cp.b2b_plan into v_coach, v_plan
  from public.coaches_profile cp
  join public.users_master u on u.id = cp.user_id
  where cp.user_id = v_uid and u.role = 'COACH'::public.user_role and u.account_status = 'ACTIVE'::public.account_status;

  -- ------------------------------------------------------------------------------------------ lectura
  if v_action = 'READ' then
    if exists (select 1 from jsonb_object_keys(v_payload) k where k not in ('athlete_id')) then
      raise exception 'GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    begin
      v_athlete := (v_payload ->> 'athlete_id')::uuid;
    exception when others then
      raise exception 'GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID' using errcode = '22023';
    end;
    if v_athlete is null then
      raise exception 'GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    select ap.coach_id into v_athlete_coach from public.athletes_profile ap where ap.id = v_athlete;
    -- Solo el coach asignado (cualquier plan: lee lo mismo que ya ve en Historial) o Super Admin (solo lectura).
    if not found or not (v_admin or (v_coach is not null and v_athlete_coach = v_coach)) then
      raise exception 'GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED' using errcode = '42501';
    end if;
    with r as materialized (
      select x.kind, x.payload from private.genesis_training_insight_rows(array[v_athlete], v_athlete_coach, v_now, 'READ') x
    )
    select pg_catalog.jsonb_build_object(
      'ok', true,
      'server_time', v_now,
      'athlete_id', v_athlete,
      'rules_version', v_params ->> 'rules_version',
      'classification_version', v_params ->> 'classification_version',
      'catalog_version', v_params ->> 'catalog_version',
      'params', v_params,
      'can_edit_references', not v_admin and v_coach is not null and v_athlete_coach = v_coach
        and coalesce(v_plan in ('EVOLUCION', 'ELITE'), false),
      'window', (select r.payload from r where r.kind = 'WINDOW'),
      'energy', (select r.payload from r where r.kind = 'ENERGY'),
      'volume', coalesce((select pg_catalog.jsonb_agg(r.payload order by r.payload ->> 'week_start' desc, r.payload ->> 'group')
        from r where r.kind = 'VOLUME'), '[]'::jsonb),
      'patterns', coalesce((select pg_catalog.jsonb_agg(r.payload order by (r.payload ->> 'total')::integer desc,
        r.payload ->> 'pattern') from r where r.kind = 'PATTERN'), '[]'::jsonb),
      'references', coalesce((select pg_catalog.jsonb_agg(r.payload order by r.payload ->> 'group')
        from r where r.kind = 'REFERENCE'), '[]'::jsonb),
      'reference_status', coalesce((select pg_catalog.jsonb_agg(r.payload order by r.payload ->> 'week_start' desc,
        r.payload ->> 'group') from r where r.kind = 'REFERENCE_STATUS'), '[]'::jsonb),
      'trends', coalesce((select pg_catalog.jsonb_agg(r.payload order by case r.payload ->> 'status' when 'DECLINING' then 0
          when 'NOT_DECLINING' then 1 when 'NOT_EVALUABLE' then 2 else 3 end, r.payload ->> 'name')
        from r where r.kind = 'TREND'), '[]'::jsonb),
      'not_comparable', coalesce((select pg_catalog.jsonb_agg(r.payload order by r.payload ->> 'reason', r.payload ->> 'name')
        from r where r.kind = 'NOT_COMPARABLE'), '[]'::jsonb),
      'pain_signals', coalesce((select pg_catalog.jsonb_agg(r.payload order by r.payload ->> 'local_date' desc,
        r.payload ->> 'completed_at' desc) from r where r.kind = 'PAIN'), '[]'::jsonb))
    into v_result;
    return v_result;
  end if;

  -- ------------------------------------------------------------------------------------------ referencias del coach
  if v_action not in ('SET_REFERENCE', 'CLEAR_REFERENCE') then
    raise exception 'GENESIS_TRAINING_INSIGHTS_ACTION_INVALID' using errcode = '22023';
  end if;
  if v_coach is null or v_admin then
    raise exception 'GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED' using errcode = '42501';
  end if;
  if coalesce(v_plan not in ('EVOLUCION', 'ELITE'), true) then
    raise exception 'GENESIS_TRAINING_INSIGHTS_PLAN_REQUIRED' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_object_keys(v_payload) k where k not in ('request_id', 'scope', 'athlete_id', 'muscle_group',
       'expected_revision', 'mv', 'mev', 'mrv'))
     or (v_action = 'CLEAR_REFERENCE' and (v_payload ?| array['mv', 'mev', 'mrv'])) then
    raise exception 'GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  begin
    v_req := (v_payload ->> 'request_id')::uuid;
  exception when others then
    raise exception 'GENESIS_TRAINING_INSIGHTS_REQUEST_ID_REQUIRED' using errcode = '22023';
  end;
  if v_req is null then
    raise exception 'GENESIS_TRAINING_INSIGHTS_REQUEST_ID_REQUIRED' using errcode = '22023';
  end if;
  v_scope := upper(pg_catalog.btrim(coalesce(v_payload ->> 'scope', '')));
  v_group := upper(pg_catalog.btrim(coalesce(v_payload ->> 'muscle_group', '')));
  if v_scope not in ('ATHLETE', 'COACH_DEFAULT') or not ((v_params -> 'muscle_groups') ? v_group)
     or jsonb_typeof(v_payload -> 'expected_revision') is distinct from 'number'
     or (v_payload ->> 'expected_revision') !~ '^[0-9]{1,9}$' then
    raise exception 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID' using errcode = '22023';
  end if;
  v_expected := (v_payload ->> 'expected_revision')::integer;
  if v_scope = 'ATHLETE' then
    begin
      v_athlete := (v_payload ->> 'athlete_id')::uuid;
    exception when others then
      raise exception 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID' using errcode = '22023';
    end;
    if v_athlete is null or not exists (select 1 from public.athletes_profile ap where ap.id = v_athlete and ap.coach_id = v_coach) then
      raise exception 'GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED' using errcode = '42501';
    end if;
  elsif v_payload ? 'athlete_id' then
    raise exception 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID' using errcode = '22023';
  end if;
  if v_action = 'SET_REFERENCE' then
    foreach v_key in array array['mv', 'mev', 'mrv'] loop
      v_value := v_payload -> v_key;
      if v_value is not null and jsonb_typeof(v_value) <> 'null' and (jsonb_typeof(v_value) <> 'number'
         or (v_value #>> '{}') !~ '^[0-9]{1,3}$' or (v_value #>> '{}')::integer > (v_params ->> 'reference_max')::integer) then
        raise exception 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID' using errcode = '22023';
      end if;
    end loop;
    v_mv := nullif(v_payload ->> 'mv', '')::integer;
    v_mev := nullif(v_payload ->> 'mev', '')::integer;
    v_mrv := nullif(v_payload ->> 'mrv', '')::integer;
    if pg_catalog.num_nonnulls(v_mv, v_mev, v_mrv) = 0 then
      raise exception 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID' using errcode = '22023';
    end if;
    if v_mv > v_mev or v_mev > v_mrv or v_mv > v_mrv then
      raise exception 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INCOHERENT' using errcode = '22023';
    end if;
  end if;

  -- Idempotencia: la misma petición devuelve el mismo resultado; reutilizar el id para otra cosa es un error.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_training_reference_request:' || v_req::text, 0));
  select * into v_row from private.training_volume_references r where r.request_id = v_req;
  if found then
    if v_row.author_user_id = v_uid and v_row.coach_id = v_coach and v_row.scope = v_scope
       and v_row.athlete_id is not distinct from v_athlete and v_row.muscle_group = v_group
       and v_row.mv is not distinct from v_mv and v_row.mev is not distinct from v_mev and v_row.mrv is not distinct from v_mrv then
      return pg_catalog.jsonb_build_object('ok', true, 'status', 'APPLIED', 'replayed', true, 'server_time', v_now,
        'reference', pg_catalog.jsonb_build_object('id', v_row.id, 'scope', v_row.scope, 'athlete_id', v_row.athlete_id,
          'muscle_group', v_row.muscle_group, 'mv', v_row.mv, 'mev', v_row.mev, 'mrv', v_row.mrv, 'revision', v_row.revision,
          'set_at', v_row.created_at, 'set_by_role', 'COACH'));
    end if;
    raise exception 'GENESIS_TRAINING_INSIGHTS_REQUEST_REUSED' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_training_reference:' || v_coach::text || ':'
    || v_scope || ':' || coalesce(v_athlete::text, '-') || ':' || v_group, 0));
  select * into v_current from private.training_volume_references r
  where r.coach_id = v_coach and r.scope = v_scope and r.athlete_id is not distinct from v_athlete and r.muscle_group = v_group
  order by r.revision desc
  limit 1;
  if coalesce(v_current.revision, 0) <> v_expected then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'CONFLICT', 'current_revision', coalesce(v_current.revision, 0),
      'server_time', v_now);
  end if;
  if (v_action = 'CLEAR_REFERENCE' and pg_catalog.num_nonnulls(v_current.mv, v_current.mev, v_current.mrv) = 0)
     or (v_action = 'SET_REFERENCE' and v_current.id is not null and v_current.mv is not distinct from v_mv
       and v_current.mev is not distinct from v_mev and v_current.mrv is not distinct from v_mrv) then
    return pg_catalog.jsonb_build_object('ok', true, 'status', 'UNCHANGED', 'current_revision', coalesce(v_current.revision, 0),
      'server_time', v_now);
  end if;
  insert into private.training_volume_references (coach_id, athlete_id, scope, classification_version, muscle_group, mv, mev,
    mrv, revision, request_id, author_user_id, created_at)
  values (v_coach, v_athlete, v_scope, v_params ->> 'classification_version', v_group, v_mv, v_mev, v_mrv,
    coalesce(v_current.revision, 0) + 1, v_req, v_uid, v_now)
  returning * into v_row;
  return pg_catalog.jsonb_build_object('ok', true, 'status', 'APPLIED', 'replayed', false, 'server_time', v_now,
    'reference', pg_catalog.jsonb_build_object('id', v_row.id, 'scope', v_row.scope, 'athlete_id', v_row.athlete_id,
      'muscle_group', v_row.muscle_group, 'mv', v_row.mv, 'mev', v_row.mev, 'mrv', v_row.mrv, 'revision', v_row.revision,
      'set_at', v_row.created_at, 'set_by_role', 'COACH'));
end;
$$;
comment on function public.genesis_training_insights(text, jsonb) is
  'F5 · Lectura del coach asignado (READ: volumen ejecutado, e1RM y tendencias, referencias, dolor y contexto energético; '
  'Super Admin solo lectura) y referencias MV/MEV/MRV del coach Evolución o Élite (SET_REFERENCE, CLEAR_REFERENCE: solo '
  'inserción con revisión esperada e idempotencia por request_id). No modifica rutinas, nutrición ni sesiones.';

-- ------------------------------------------------------------------------------------------------ cola de F4 ampliada
create or replace function private.genesis_triage_cards(p_coach uuid, p_coach_user uuid, p_plan text, p_now timestamptz,
  p_athlete uuid default null)
returns table (card_key text, athlete_id uuid, athlete_user_id uuid, athlete_name text, athlete_plan text, category text,
  kind text, queue text, priority integer, fact_stamp text, occurred_at timestamptz, program_id uuid, evidence jsonb)
language sql
stable
set search_path to ''
as $$
  with base as materialized (
    select ap.id, ap.user_id, coalesce(nullif(pg_catalog.btrim(ap.full_name), ''), nullif(pg_catalog.btrim(u.full_name), '')) as name,
      upper(pg_catalog.btrim(coalesce(ap.b2c_plan, ''))) as plan, ap.goal, ap.routine_status, ap.training_plan
    from public.athletes_profile ap
    join public.users_master u on u.id = ap.user_id
    where ap.coach_id = p_coach and (p_athlete is null or ap.id = p_athlete)
      and u.role::text = 'ATHLETE' and u.account_status::text = 'ACTIVE'
  ),
  ath as materialized (
    select b.*, z.zone from base b
    join private.genesis_triage_zones(array(select b2.id from base b2)) z on z.athlete_id = b.id
  ),
  -- Conversación directa pendiente: mensajes del atleta posteriores a la última respuesta del coach. Sin texto.
  chat as (
    select a.id as athlete_id, x.n, x.first_at, x.last_at, x.first_id, x.last_id
    from ath a
    cross join lateral (select max(m.created_at) as at from public.chat_messages m
      where m.channel_type = 'PRIVATE' and m.sender_id = p_coach_user and m.recipient_id = a.user_id) cl
    cross join lateral (select count(*)::integer as n, min(m.created_at) as first_at, max(m.created_at) as last_at,
        (pg_catalog.array_agg(m.id order by m.created_at, m.id))[1] as first_id,
        (pg_catalog.array_agg(m.id order by m.created_at desc, m.id desc))[1] as last_id
      from public.chat_messages m
      where m.channel_type = 'PRIVATE' and m.sender_id = a.user_id and m.recipient_id = p_coach_user
        and (cl.at is null or m.created_at > cl.at)) x
    where x.n > 0
  ),
  womens as (
    select a.id as athlete_id, s.request_id, s.focus, s.shared_at
    from ath a
    join public.athletes_profile ap on ap.id = a.id
    join private.womens_performance_shares s on s.athlete_id = a.id
    where p_plan = 'ELITE' and s.coach_id = p_coach and s.revoked_at is null and s.responded_at is null
      and private.womens_performance_eligible(ap)
  ),
  inact as (
    select a.id as athlete_id, private.genesis_triage_inactivity(a.id, a.zone, p_now) as f
    from ath a
  ),
  proposal as (
    select a.id as athlete_id, j.id, j.state, j.block_reason, j.engine_status, j.revision, j.survey_revision, j.updated_at,
      j.version_id, j.program_id,
      (j.version_id is not null and exists (select 1 from public.athlete_nutrition_meals m where m.version_id = j.version_id)) as has_menu
    from ath a
    cross join lateral (select np.* from private.nutrition_proposals np where np.athlete_id = a.id
      order by np.survey_revision desc limit 1) j
    where p_plan in ('EVOLUCION', 'ELITE') and j.state in ('PENDING', 'READY', 'REVIEW_REQUIRED', 'BLOCKED', 'IN_REVIEW')
  ),
  progf as (
    select a.id as athlete_id, f.value as f
    from ath a cross join lateral pg_catalog.jsonb_array_elements(private.genesis_triage_program_facts(a.id, a.zone, p_now)) f
  ),
  nutrition_end as (
    select a.id as athlete_id, v.id as version_id, v.version_number, v.ends_on, v.time_zone, p.id as program_id,
      v.ends_on - (p_now at time zone v.time_zone)::date as remaining_days
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    join public.athlete_nutrition_plans pl on pl.program_id = p.id and pl.athlete_id = a.id
    join public.athlete_nutrition_plan_versions v on v.id = pl.active_version_id and v.plan_id = pl.id
    where p_plan in ('EVOLUCION', 'ELITE') and p.status in ('ACTIVE', 'PAUSED') and p.ends_at > p_now
      and v.status = 'APPROVED' and v.ends_on is not null
      and (p_now at time zone v.time_zone)::date between v.ends_on - (private.genesis_triage_params() ->> 'nutrition_end_lead_days')::integer
        and v.ends_on
      and private.genesis_nutrition_next_scheduled(pl.id, p_now) is null
  ),
  coverage as (
    select a.id as athlete_id, t.value as f
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    cross join lateral pg_catalog.jsonb_array_elements(private.genesis_triage_coverage_trend(a.id, a.zone, p_now)) t
    where p_plan = 'ELITE' and a.plan = 'ELITE' and p.status = 'ACTIVE'
  ),
  -- F5: tendencias, referencias de volumen y señales de dolor (solo atletas con programa de entrenamiento ACTIVO).
  f5ath as materialized (
    select a.id as athlete_id, p.id as program_id
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    where p.status = 'ACTIVE' and p.service_focus in ('TRAINING', 'BOTH') and p.starts_at <= p_now and p.ends_at > p_now
  ),
  f5 as materialized (
    select r.athlete_id, r.kind, r.payload, f.program_id
    from private.genesis_training_insight_rows(array(select f0.athlete_id from f5ath f0), p_coach, p_now, 'CARDS') r
    join f5ath f on f.athlete_id = r.athlete_id
  ),
  cards as (
    select 'chat:' || c.athlete_id || ':' || c.first_id as card_key, c.athlete_id, 'CHAT' as category, 'UNANSWERED' as kind,
      'CONTACT' as queue, 10 as priority, c.last_id::text as fact_stamp, c.first_at as occurred_at, null::uuid as program_id,
      pg_catalog.jsonb_build_object('messages', c.n, 'first_at', c.first_at, 'last_at', c.last_at) as evidence
    from chat c
    union all
    select 'womens:' || w.request_id, w.athlete_id, 'WOMENS', 'SHARED', 'CONTACT', 10,
      w.request_id::text || ':' || floor(extract(epoch from w.shared_at) * 1000)::bigint, w.shared_at, null::uuid,
      pg_catalog.jsonb_build_object('focus', w.focus, 'shared_at', w.shared_at)
    from womens w
    union all
    select 'inactivity:' || i.athlete_id || ':' || floor(extract(epoch from (i.f ->> 'anchor')::timestamptz) * 1000)::bigint,
      i.athlete_id, 'INACTIVITY', case when (i.f ->> 'startup')::boolean then 'STARTUP' else 'ONGOING' end,
      case when (i.f ->> 'startup')::boolean then 'CONTACT' else 'RECORDS' end,
      case when (i.f ->> 'startup')::boolean then 20 else 40 end,
      floor(extract(epoch from (i.f ->> 'anchor')::timestamptz) * 1000)::bigint::text, (i.f ->> 'anchor')::timestamptz,
      (i.f ->> 'program_id')::uuid, i.f - 'status' - 'program_id'
    from inact i where i.f ->> 'status' = 'INACTIVE' and p_plan = 'ELITE'
    union all
    select 'info:' || i.athlete_id, i.athlete_id, 'INACTIVITY', i.f ->> 'reason', 'INFO', 1000, i.f ->> 'reason', null,
      (i.f ->> 'program_id')::uuid, pg_catalog.jsonb_build_object('reason', i.f ->> 'reason')
    from inact i
    where i.f ->> 'status' = 'NOT_EVALUABLE' or (i.f ->> 'status' = 'NOT_APPLICABLE' and i.f ->> 'reason' = 'PAUSED')
    union all
    select 'proposal:' || p.id, p.athlete_id, 'PROPOSAL',
      case p.state when 'READY' then case when p.has_menu then 'DRAFT_READY' else 'DRAFT_WITHOUT_MENU' end
        when 'PENDING' then 'PENDING_CALCULATION' when 'REVIEW_REQUIRED' then 'NEEDS_INFO'
        when 'BLOCKED' then 'ELIGIBILITY_BLOCK' else 'IN_REVIEW' end,
      'REVIEWS',
      case p.state when 'IN_REVIEW' then 25 when 'READY' then 30 when 'REVIEW_REQUIRED' then 35 when 'PENDING' then 40 else 45 end,
      p.state || ':' || p.revision, p.updated_at, p.program_id,
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('state', p.state, 'block_reason', p.block_reason,
        'engine_status', p.engine_status, 'has_menu', p.has_menu, 'survey_revision', p.survey_revision))
    from proposal p
    union all
    select 'routine:' || a.id, a.id, 'ROUTINE', 'PENDING_AUDIT', 'REVIEWS', 30,
      pg_catalog.md5(coalesce(a.training_plan::text, '')),
      (select max(n.created_at) from public.system_notifications n where n.recipient_id = p_coach_user
        and n.type = 'ROUTINE_REVIEW' and n.resource_id = a.id), null::uuid,
      '{}'::jsonb
    from ath a where a.routine_status = 'PENDING_AUDIT'
    union all
    select 'goal_change:' || g.id, g.athlete_id, 'GOAL_CHANGE', 'PENDING_COACH', 'REVIEWS', 30, g.revision::text,
      g.submitted_at, null::uuid, pg_catalog.jsonb_build_object('submitted_at', g.submitted_at)
    from private.athlete_goal_changes g join ath a on a.id = g.athlete_id
    where g.status = 'PENDING_COACH' and g.coach_id = p_coach
    union all
    select 'reassessment:' || r.id, r.athlete_id, 'REASSESSMENT', 'PENDING_COACH', 'REVIEWS', 30, r.revision::text,
      r.submitted_at, null::uuid, pg_catalog.jsonb_build_object('submitted_at', r.submitted_at)
    from private.protocol_reassessment_requests r join ath a on a.id = r.athlete_id
    where r.status = 'PENDING_COACH' and r.coach_id = p_coach
    union all
    select 'goal_ambiguous:' || a.id, a.id, 'GOAL_AMBIGUOUS', 'INHERITED_TEXT', 'CONTINUITY', 60,
      pg_catalog.md5(a.goal::text), null::timestamptz, null::uuid, '{}'::jsonb
    from ath a
    where nullif(pg_catalog.btrim(coalesce(a.goal::text, '')), '') is not null and private.genesis_goal_code(a.goal::text) is null
      and not exists (select 1 from private.athlete_goal_changes g where g.athlete_id = a.id
        and g.status in ('PENDING_ATHLETE', 'PENDING_COACH'))
    union all
    select lower(pf.f ->> 'category') || ':' || (pf.f ->> 'program_id')
        || case when pf.f ->> 'category' = 'MILESTONE' then ':' || (pf.f ->> 'milestone') else '' end,
      pf.athlete_id, pf.f ->> 'category',
      case pf.f ->> 'category' when 'MILESTONE' then 'DAYS_' || (pf.f ->> 'milestone')
        when 'RENEWAL' then case when (pf.f ->> 'program_status') = 'PAUSED' then 'WINDOW_PAUSED' else 'WINDOW' end
        else 'RECENTLY_EXPIRED' end,
      'CONTINUITY',
      case pf.f ->> 'category' when 'EXPIRED' then 45 when 'RENEWAL' then 50 else 70 end,
      pf.f ->> 'stamp', (pf.f ->> 'occurred_at')::timestamptz, (pf.f ->> 'program_id')::uuid,
      pf.f - 'category' - 'stamp' - 'occurred_at' - 'program_id'
    from progf pf
    union all
    select 'nutrition_end:' || n.version_id, n.athlete_id, 'NUTRITION_END', 'NO_SUCCESSOR', 'CONTINUITY', 55,
      n.ends_on::text, n.ends_on::timestamp at time zone n.time_zone, n.program_id,
      pg_catalog.jsonb_build_object('ends_on', n.ends_on, 'remaining_days', n.remaining_days, 'version_number', n.version_number,
        'zone', n.time_zone)
    from nutrition_end n
    union all
    select 'coverage:' || lower(c.f ->> 'scope') || ':' || c.athlete_id || ':' || (c.f ->> 'last_week'), c.athlete_id,
      'COVERAGE', c.f ->> 'scope', 'RECORDS', 60,
      (c.f ->> 'rule') || ':' || (c.f ->> 'prev_registered') || '/' || (c.f ->> 'prev_planned') || ':'
        || (c.f ->> 'last_registered') || '/' || (c.f ->> 'last_planned'),
      ((c.f ->> 'last_week')::date + 7)::timestamp at time zone (c.f ->> 'zone'), null::uuid, c.f
    from coverage c
    union all
    select 'performance_trend:' || t.athlete_id || ':' || (t.payload ->> 'identity'), t.athlete_id, 'PERFORMANCE_TREND',
      case when coalesce((e.payload ->> 'safeguard')::boolean, false) then 'DECLINING_ENERGY_SAFEGUARD' else 'DECLINING' end,
      'RECORDS', 55, t.payload ->> 'stamp', (t.payload ->> 'occurred_at')::timestamptz, t.program_id,
      (t.payload - 'stamp' - 'occurred_at') || pg_catalog.jsonb_build_object('energy', e.payload)
    from f5 t left join f5 e on e.athlete_id = t.athlete_id and e.kind = 'ENERGY'
    where t.kind = 'TREND' and t.payload ->> 'status' = 'DECLINING' and p_plan in ('EVOLUCION', 'ELITE')
    union all
    select 'volume_reference:' || v.athlete_id || ':' || lower(v.payload ->> 'group') || ':' || (v.payload ->> 'week_start'),
      v.athlete_id, 'VOLUME_REFERENCE',
      case when coalesce((e.payload ->> 'safeguard')::boolean, false) then 'ABOVE_MRV_ENERGY_SAFEGUARD' else 'ABOVE_MRV' end,
      'RECORDS', 58, v.payload ->> 'reference_id', (v.payload ->> 'occurred_at')::timestamptz, v.program_id,
      (v.payload - 'occurred_at') || pg_catalog.jsonb_build_object('energy', e.payload)
    from f5 v left join f5 e on e.athlete_id = v.athlete_id and e.kind = 'ENERGY'
    where v.kind = 'REFERENCE_STATUS' and v.payload ->> 'status' = 'ABOVE_MRV' and p_plan in ('EVOLUCION', 'ELITE')
    union all
    select 'pain_signal:' || (p.payload ->> 'session_id'), p.athlete_id, 'PAIN_SIGNAL', 'REPORTED', 'CONTACT', 15,
      p.payload ->> 'session_id', (p.payload ->> 'completed_at')::timestamptz, p.program_id, p.payload - 'completed_at'
    from f5 p
    where p.kind = 'PAIN'
  )
  select c.card_key, c.athlete_id, a.user_id, a.name, a.plan, c.category, c.kind, c.queue, c.priority, c.fact_stamp,
    c.occurred_at, c.program_id, c.evidence
  from cards c join ath a on a.id = c.athlete_id;
$$;

create or replace function private.genesis_triage_actions(p_category text)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case p_category
    when 'CHAT' then '["REPLY","SNOOZE","DISMISS"]'
    when 'WOMENS' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'INACTIVITY' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    when 'PROPOSAL' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'ROUTINE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'GOAL_CHANGE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'REASSESSMENT' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'GOAL_AMBIGUOUS' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    when 'RENEWAL' then '["COORDINATE_RENEWAL","REVIEW","SNOOZE","DISMISS"]'
    when 'EXPIRED' then '["COORDINATE_RENEWAL","REVIEW","DISMISS"]'
    when 'MILESTONE' then '["CONGRATULATE","DISMISS"]'
    when 'NUTRITION_END' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'COVERAGE' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    when 'PERFORMANCE_TREND' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'VOLUME_REFERENCE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'PAIN_SIGNAL' then '["REVIEW","SNOOZE","DISMISS"]'
    else '[]'
  end::jsonb;
$$;

create or replace function private.genesis_triage_link(p_category text, p_athlete uuid, p_athlete_user uuid)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case
    when p_category = 'CHAT' then pg_catalog.jsonb_build_object('path', '/chat', 'athlete_user_id', p_athlete_user)
    else pg_catalog.jsonb_build_object('path', '/coach/client/' || p_athlete, 'tab', case
      when p_category in ('PROPOSAL', 'NUTRITION_END') then 'nutrition'
      when p_category in ('ROUTINE', 'VOLUME_REFERENCE') then 'training'
      when p_category in ('INACTIVITY', 'COVERAGE') then 'discipline'
      when p_category in ('PERFORMANCE_TREND', 'PAIN_SIGNAL') then 'history'
      else 'overview' end, 'athlete_user_id', p_athlete_user)
  end;
$$;

create or replace function private.genesis_triage_apply(p_actor uuid, p_coach uuid, p_plan text, p_now timestamptz,
  p_action text, p_item jsonb, p_batch boolean)
returns jsonb
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_athlete uuid;
  v_key text := p_item ->> 'card_key';
  v_stamp text := p_item ->> 'fact_stamp';
  v_expected integer;
  v_card record;
  v_found boolean := false;
  v_dec private.triage_decisions%rowtype;
  v_current integer;
  v_state text;
  v_reason text;
  v_days integer;
  v_until timestamptz;
begin
  begin
    v_athlete := (p_item ->> 'athlete_id')::uuid;
    v_expected := (p_item ->> 'expected_revision')::integer;
  exception when others then
    raise exception 'GENESIS_TRIAGE_PAYLOAD_INVALID' using errcode = '22023';
  end;
  if v_athlete is null or v_key is null or pg_catalog.char_length(v_key) > 200 or v_expected is null or v_expected < 0
     or (p_action <> 'REOPEN' and (v_stamp is null or pg_catalog.char_length(v_stamp) > 200)) then
    raise exception 'GENESIS_TRIAGE_PAYLOAD_INVALID' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_triage_card:' || p_actor::text || ':' || v_key, 0));

  select c.card_key, c.category, c.fact_stamp, c.athlete_id into v_card
  from private.genesis_triage_cards(p_coach, p_actor, p_plan, p_now, v_athlete) c
  where c.card_key = v_key and c.queue <> 'INFO';
  v_found := found;
  if not v_found then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'SOURCE_RESOLVED', 'key', v_key, 'athlete_id', v_athlete);
  end if;
  if p_batch and v_card.category in ('CHAT', 'WOMENS', 'PAIN_SIGNAL') then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'NOT_ALLOWED', 'key', v_key, 'athlete_id', v_athlete);
  end if;
  if p_action <> 'REOPEN' and v_card.fact_stamp <> v_stamp then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'STALE', 'key', v_key, 'athlete_id', v_athlete,
      'current_stamp', v_card.fact_stamp);
  end if;

  select * into v_dec from private.triage_decisions d where d.actor_id = p_actor and d.card_key = v_key for update;
  v_current := coalesce(v_dec.revision, 0);
  if v_current <> v_expected then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'CONFLICT', 'key', v_key, 'athlete_id', v_athlete,
      'current_revision', v_current, 'current_state', case
        when v_dec.id is null or v_dec.fact_stamp <> v_card.fact_stamp or v_dec.state = 'OPEN'
          or (v_dec.state = 'SNOOZED' and v_dec.snooze_until <= p_now) then 'OPEN' else v_dec.state end);
  end if;

  if p_action = 'SNOOZE' then
    begin
      v_days := coalesce((p_item ->> 'days')::integer, 1);
    exception when others then
      raise exception 'GENESIS_TRIAGE_PAYLOAD_INVALID' using errcode = '22023';
    end;
    if not (private.genesis_triage_params() -> 'snooze_days') @> pg_catalog.to_jsonb(v_days) then
      raise exception 'GENESIS_TRIAGE_SNOOZE_INVALID' using errcode = '22023';
    end if;
    v_state := 'SNOOZED';
    v_until := p_now + pg_catalog.make_interval(hours => 24 * v_days);
  elsif p_action = 'DISMISS' then
    v_state := 'DISMISSED';
    v_reason := coalesce(nullif(upper(pg_catalog.btrim(coalesce(p_item ->> 'reason', ''))), ''),
      case when v_card.category = 'CHAT' then 'ACKNOWLEDGED' else 'HANDLED' end);
    if v_reason not in ('HANDLED', 'NOT_RELEVANT', 'ACKNOWLEDGED', 'CONGRATULATED')
       or (v_reason = 'CONGRATULATED' and v_card.category <> 'MILESTONE') then
      return pg_catalog.jsonb_build_object('ok', false, 'status', 'NOT_ALLOWED', 'key', v_key, 'athlete_id', v_athlete);
    end if;
  elsif p_action = 'REQUEST_INFO' then
    v_state := 'INFO_REQUESTED';
    v_reason := coalesce(nullif(upper(pg_catalog.btrim(coalesce(p_item ->> 'reason', ''))), ''),
      case when v_card.category in ('RENEWAL', 'EXPIRED') then 'RENEWAL_COORDINATION' else 'INFO_REQUESTED' end);
    if v_card.category not in ('INACTIVITY', 'GOAL_AMBIGUOUS', 'COVERAGE', 'RENEWAL', 'EXPIRED')
       or v_reason not in ('INFO_REQUESTED', 'RENEWAL_COORDINATION') then
      return pg_catalog.jsonb_build_object('ok', false, 'status', 'NOT_ALLOWED', 'key', v_key, 'athlete_id', v_athlete);
    end if;
  elsif p_action = 'REOPEN' then
    v_state := 'OPEN';
  else
    raise exception 'GENESIS_TRIAGE_ACTION_INVALID' using errcode = '22023';
  end if;

  insert into private.triage_decisions as d (actor_id, actor_role, athlete_id, card_key, category, fact_stamp, state, reason,
    snooze_until, revision, updated_at)
  values (p_actor, 'COACH', v_card.athlete_id, v_key, v_card.category, v_card.fact_stamp, v_state, v_reason, v_until, 1, p_now)
  on conflict (actor_id, card_key) do update
    set fact_stamp = excluded.fact_stamp, state = excluded.state, reason = excluded.reason,
      snooze_until = excluded.snooze_until, revision = d.revision + 1, updated_at = excluded.updated_at,
      athlete_id = excluded.athlete_id, category = excluded.category
  returning * into v_dec;
  return pg_catalog.jsonb_build_object('ok', true, 'status', 'APPLIED', 'key', v_key, 'athlete_id', v_card.athlete_id,
    'state', v_dec.state, 'reason', v_dec.reason, 'snooze_until', v_dec.snooze_until, 'revision', v_dec.revision);
end;
$$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_training_insights_params() from public, anon, authenticated;
revoke all on function private.genesis_training_insight_rows(uuid[], uuid, timestamptz, text) from public, anon, authenticated;
revoke all on function private.genesis_f5_reference_append_only() from public, anon, authenticated;
revoke all on function public.genesis_training_insights(text, jsonb) from public, anon;
grant execute on function public.genesis_training_insights(text, jsonb) to authenticated;

-- ------------------------------------------------------------------------------------------------ reinstalación tras una reversión con datos
do $restore$
begin
  if to_regclass('private.f5_insights_archive') is not null then
    insert into private.training_volume_references
    select (pg_catalog.jsonb_populate_record(null::private.training_volume_references, a.row_data)).*
    from private.f5_insights_archive a
    where a.source = 'training_volume_references'
      and exists (select 1 from public.coaches_profile c where c.id = (a.row_data ->> 'coach_id')::uuid)
      and exists (select 1 from public.users_master u where u.id = (a.row_data ->> 'author_user_id')::uuid)
      and (a.row_data ->> 'athlete_id' is null
        or exists (select 1 from public.athletes_profile p where p.id = (a.row_data ->> 'athlete_id')::uuid))
    order by a.id;
    insert into private.triage_decisions
    select (pg_catalog.jsonb_populate_record(null::private.triage_decisions, a.row_data)).*
    from private.f5_insights_archive a
    where a.source = 'triage_decisions'
      and exists (select 1 from public.users_master u where u.id = (a.row_data ->> 'actor_id')::uuid)
      and exists (select 1 from public.athletes_profile p where p.id = (a.row_data ->> 'athlete_id')::uuid)
    order by a.id;
    delete from private.f5_insights_archive a
    where (a.source = 'training_volume_references'
        and exists (select 1 from private.training_volume_references r where r.id = (a.row_data ->> 'id')::uuid))
      or (a.source = 'triage_decisions'
        and exists (select 1 from private.triage_decisions d where d.id = (a.row_data ->> 'id')::uuid));
    if not exists (select 1 from private.f5_insights_archive) then
      execute 'drop table private.f5_insights_archive';
    end if;
  end if;
end
$restore$;

-- ------------------------------------------------------------------------------------------------ aserciones
do $assert$
begin
  if (select (b.sessions, b.sessions_hash, b.events_hash, b.decisions_hash, b.athletes_hash) from f5_insights_before b)
     is distinct from (select (x.sessions, x.sessions_hash, x.events_hash, x.decisions_hash, x.athletes_hash) from (
       select
         (select count(*) from public.athlete_training_sessions) as sessions,
         (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
           ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
         (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash,
         (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d
            where d.category not in ('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL')) as decisions_hash,
         (select md5(coalesce(string_agg(a.id::text || ':' || md5(coalesce(a.training_plan::text, '')) || ':' || coalesce(a.goal::text, ''),
           ',' order by a.id), '')) from public.athletes_profile a) as athletes_hash) x) then
    raise exception 'GENESIS_F5_INSIGHTS_DATA_CHANGED';
  end if;
  if (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
      where c.conrelid = 'private.triage_decisions'::regclass and c.conname = 'triage_decisions_category_check')
     is distinct from $def$CHECK ((category = ANY (ARRAY['CHAT'::text, 'WOMENS'::text, 'INACTIVITY'::text, 'PROPOSAL'::text, 'ROUTINE'::text, 'GOAL_CHANGE'::text, 'REASSESSMENT'::text, 'GOAL_AMBIGUOUS'::text, 'RENEWAL'::text, 'EXPIRED'::text, 'MILESTONE'::text, 'NUTRITION_END'::text, 'COVERAGE'::text, 'RETURN'::text, 'PERFORMANCE_TREND'::text, 'VOLUME_REFERENCE'::text, 'PAIN_SIGNAL'::text])))$def$ then
    raise exception 'GENESIS_F5_INSIGHTS_CATEGORY_CHECK';
  end if;
  if has_function_privilege('anon', 'public.genesis_training_insights(text, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_training_insights(text, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_training_insight_rows(uuid[], uuid, timestamptz, text)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_training_insights_params()', 'execute')
     or has_table_privilege('authenticated', 'private.training_volume_references', 'select')
     or has_table_privilege('anon', 'private.training_volume_references', 'select')
     or has_function_privilege('authenticated', 'private.genesis_triage_cards(uuid, uuid, text, timestamp with time zone, uuid)', 'execute') then
    raise exception 'GENESIS_F5_INSIGHTS_GRANTS';
  end if;
end
$assert$;

commit;
