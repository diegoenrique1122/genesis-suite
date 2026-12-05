-- F5.2 · Evidencia: texto de private.genesis_training_insight_rows ANTERIOR a la optimización de escala (nunca instalado fuera
-- de Docker). Solo para scripts/lab/f5-insights-equivalence.mjs, que compara su resultado con el de la migración versionada.
-- No es una migración: no ejecutar.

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
      pg_catalog.date_trunc('week', s.local_date::timestamp)::date as week_start
    from public.athlete_training_sessions s
    join win w on w.athlete_id = s.athlete_id
    where s.athlete_id = any(p_athletes)
      and s.completed_at >= p_now - pg_catalog.make_interval(days => 7 * (select (prm.p ->> 'window_weeks')::integer from prm) + 7)
      and s.local_date >= w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1)
  ),
  rx as materialized (
    select s.id as session_id, (e.ord - 1)::integer as idx,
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
    select s.id as session_id, (pe.value ->> 'exercise_index')::integer as idx, pe.value as perf
    from s
    cross join lateral pg_catalog.jsonb_array_elements(case when s.has_detail then s.perf -> 'exercises' else '[]'::jsonb end) pe(value)
  ),
  st as materialized (
    select px.session_id, px.idx, (x.value ->> 'set_number')::integer as set_number,
      coalesce(x.value ->> 'status', 'COMPLETED') as status, (x.value ->> 'weight')::numeric as weight,
      (x.value ->> 'reps')::integer as reps, (x.value ->> 'rir')::numeric as rir
    from px
    cross join lateral pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(px.perf -> 'sets') = 'array'
      then px.perf -> 'sets' else '[]'::jsonb end) x(value)
  ),
  -- Por ejercicio: series ejecutadas (COMPLETED con repeticiones), su categoría de RIR y la serie representativa del e1RM.
  sa as materialized (
    select st.session_id, st.idx,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1))::integer as done,
      (count(*) filter (where st.status = 'SKIPPED'))::integer as skipped,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1 and st.rir <= 4))::integer as b_0_4,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1 and st.rir > 4 and st.rir <= 5))::integer as b_5,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1 and st.rir > 5))::integer as b_gt_5,
      (count(*) filter (where st.status = 'COMPLETED' and st.reps >= 1 and st.rir is null))::integer as b_unrec,
      (count(*) filter (where el.ok))::integer as eligible,
      (pg_catalog.array_agg(pg_catalog.jsonb_build_object('set_number', st.set_number, 'weight', st.weight, 'reps', st.reps,
          'rir', st.rir, 'e1rm_kg', pg_catalog.round(st.weight * s.to_kg * (1 + st.reps / 30.0), 1))
        order by st.weight * (1 + st.reps / 30.0) desc, st.set_number) filter (where el.ok))[1] as best
    from st
    join s on s.id = st.session_id
    cross join lateral (select st.status = 'COMPLETED' and st.weight > 0 and st.reps between 2 and 10 and st.rir is not null
      and st.rir = pg_catalog.trunc(st.rir) and st.rir between 0 and 2 as ok) el
    group by st.session_id, st.idx
  ),
  ef as materialized (
    select s.athlete_id, s.id as session_id, s.local_date, s.completed_at, s.week_start, s.has_detail, rx.idx, rx.rx_name,
      rx.rx_label, rx.rx_equipment, rx.rx_prescription, rx.rx_pattern,
      coalesce(cid.catalog_id, nm.catalog_id) as rx_identity,
      case when rx.rx_catalog_id is not null then case when cid.catalog_id is not null then 'CATALOG' else 'UNKNOWN_CATALOG_ID' end
        when nm.catalog_id is not null then 'NAME_EXACT' else 'CUSTOM' end as rx_identity_source,
      g.code as rx_group, px.perf is not null as recorded, px.perf -> 'substitution' as sub, px.perf -> 'omission' as om,
      coalesce(sa.done, 0) as done, coalesce(sa.skipped, 0) as skipped, coalesce(sa.b_0_4, 0) as b_0_4,
      coalesce(sa.b_5, 0) as b_5, coalesce(sa.b_gt_5, 0) as b_gt_5, coalesce(sa.b_unrec, 0) as b_unrec,
      coalesce(sa.eligible, 0) as eligible, sa.best
    from rx
    join s on s.id = rx.session_id
    left join cat cid on cid.catalog_id = rx.rx_catalog_id
    left join names nm on rx.rx_catalog_id is null and nm.name = rx.rx_name and nm.label = rx.rx_label
    left join grp g on g.label = rx.rx_label
    left join px on px.session_id = rx.session_id and px.idx = rx.idx
    left join sa on sa.session_id = rx.session_id and sa.idx = rx.idx
  ),
  -- Apariciones por identidad: el prescrito (interrumpido si se sustituyó) y el sustituto con catálogo (su propia serie).
  occ as materialized (
    select o.athlete_id, o.identity, o.session_id, min(o.local_date) as local_date, min(o.completed_at) as completed_at,
      case when count(*) > 1 then 'REPEATED_IN_SESSION' else min(o.gap) end as gap,
      min(o.role) as role, min(o.equipment) as equipment, min(o.prescription) as prescription, min(o.source) as source,
      (pg_catalog.array_agg(o.best))[1] as best
    from (
      select ef.athlete_id, ef.rx_identity as identity, ef.session_id, ef.local_date, ef.completed_at, 'PRESCRIBED' as role,
        ef.rx_equipment as equipment, ef.rx_prescription as prescription, ef.rx_identity_source as source,
        case when not ef.has_detail then 'NO_DETAIL' when ef.sub is not null then 'SUBSTITUTED'
          when not ef.recorded then 'NOT_RECORDED' when ef.done = 0 then 'OMITTED'
          when ef.eligible = 0 then 'NO_ELIGIBLE_SET' end as gap,
        ef.best
      from ef where ef.rx_identity is not null
      union all
      select ef.athlete_id, ef.sub ->> 'executed_catalog_id', ef.session_id, ef.local_date, ef.completed_at, 'SUBSTITUTE',
        ef.sub ->> 'executed_equipment', ef.rx_prescription, 'CATALOG',
        case when ef.done = 0 then 'OMITTED' when ef.eligible = 0 then 'NO_ELIGIBLE_SET' end, ef.best
      from ef where ef.sub ? 'executed_catalog_id'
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
    from ranked r
    where r.rn <= 3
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
    where ef.done > 0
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
