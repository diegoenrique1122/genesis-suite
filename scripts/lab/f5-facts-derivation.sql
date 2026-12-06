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
