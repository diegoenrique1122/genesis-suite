-- GENESIS OS — F7.2 de diciembre · Analítica comercial: embudos y cohortes (lote de diciembre, 7 dic 2026).
-- Requiere D13 (catálogo de zonas) y F6 (métricas del piloto). Contrato: docs/F7_2_METRICS_CONTRACT.md.
--
-- Qué hace (solo lectura, agregación en PostgreSQL):
--   public.genesis_commercial_analytics(p_action, p_payload) con tres acciones:
--     FUNNEL  embudo del periodo (30, 90, 180 días o «Todo») y comparación con el periodo anterior equivalente;
--     COHORT  cohortes por mes (Coach: inicio del programa de origen, S0–S12; Super Admin: registro del coach, M0–M6);
--     DETAIL  detalle paginado (25) de una etapa o celda, solo con campos operativos mínimos.
--   La identidad, el rol, el plan y la asignación se validan en cada llamada: Coach Élite activo (solo su cartera actual) o
--   Super Admin activo (métricas de coaches). Ignición, Evolución, atletas y anónimos reciben 42501.
--
-- Tablas que toca: NINGUNA se crea ni se modifica. Lee athletes_profile, athlete_programs, athlete_training_sessions,
-- athlete_nutrition_plans, athlete_nutrition_plan_versions, coach_athlete_invitations, coaches_profile, users_master,
-- audit_logs (eventos de licencia), private.nutrition_survey_answers, private.discipline_day_events, private.triage_events,
-- private.protocol_reassessment_requests y private.discipline_training_schedules. No lee diarios, síntomas, fotos, Women's ni
-- chat. Crea 7 funciones (1 pública y 6 privadas). No cambia ninguna fila ni ninguna función existente.
--
-- Reversión: supabase/rollbacks/20261207010000_genesis_f7_2_commercial_analytics.revert.sql (borra solo estas funciones).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_pilot_metrics(date,date)') is null then
    raise exception 'GENESIS_F72_REQUIRES_F6';
  end if;
  if to_regprocedure('private.genesis_time_zone_valid(text)') is null then
    raise exception 'GENESIS_F72_REQUIRES_D13';
  end if;
  if to_regprocedure('public.genesis_commercial_analytics(text,jsonb)') is not null then
    raise exception 'GENESIS_F72_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ parámetros del contrato
create function private.genesis_ca_params()
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select pg_catalog.jsonb_build_object(
    'rules_version', 'f72-commercial-1',
    'ranges', pg_catalog.jsonb_build_object('30', 30, '90', 90, '180', 180),
    'milestone_days', pg_catalog.jsonb_build_object('S4', 28, 'S8', 56, 'S10', 70),
    'cohort_weeks', pg_catalog.jsonb_build_array(0, 1, 2, 4, 8, 10, 12),
    'admin_months', 7,
    'month_days', 30,
    'renewal_gap_days', 14,
    'min_sample', 5,
    'min_coverage', 0.8,
    'page_size', 25,
    'max_page', 400,
    'max_cohorts', 24,
    'traction', pg_catalog.jsonb_build_array(5, 15),
    'time_zone_fallback', 'UTC');
$$;

-- ------------------------------------------------------------------------------------------------ coach: una fila por atleta
-- Cartera ACTUAL del coach (la asignación vigente decide el acceso). Hechos con su fecha y atribuidos por el coach_id que
-- llevan. «attributable» = el atleta no tiene programas ni sesiones de otro coach (o sin coach): si los tiene, su fila se
-- omite de los cálculos y se informa como atribución no reconstruible. Todo lo fechado se filtra a <= p_cut.
create function private.genesis_ca_coach_athletes(p_coach uuid, p_cut timestamptz)
returns table (
  athlete_id uuid, user_id uuid, full_name text, plan text, registered_at timestamptz, attributable boolean,
  program_id uuid, program_start timestamptz, program_end timestamptz, program_focus text, program_package text,
  plan_at timestamptz, survey_at timestamptz, chain_end timestamptz, chain_unknown boolean,
  renewed_at timestamptz, renewal_gap_days numeric)
language sql
stable
security definer
set search_path to ''
as $$
  with recursive ath as (
    select ap.id, ap.user_id, ap.full_name, ap.b2c_plan, ap.created_at
    from public.athletes_profile ap
    where ap.coach_id = p_coach and ap.created_at <= p_cut
  ),
  foreign_ath as (
    select p.athlete_id from public.athlete_programs p
    where p.athlete_id in (select a.id from ath a) and p.coach_id is distinct from p_coach
    union
    select s.athlete_id from public.athlete_training_sessions s
    where s.athlete_id in (select a.id from ath a) and s.coach_id is distinct from p_coach
  ),
  prog as (
    select p.id, p.athlete_id, p.starts_at, p.ends_at, p.status, p.service_focus, p.package_tier, p.created_at, p.updated_at
    from public.athlete_programs p
    where p.athlete_id in (select a.id from ath a) and p.coach_id = p_coach
      and p.starts_at is not null and p.starts_at <= p_cut and p.created_at <= p_cut
  ),
  fp as (
    select distinct on (p.athlete_id) p.* from prog p order by p.athlete_id, p.starts_at, p.created_at, p.id
  ),
  link as (
    select a.id as prev_id, b.id as next_id, b.created_at as renewed_at,
      extract(epoch from (b.starts_at - a.ends_at)) / 86400.0 as gap_days
    from prog a
    join prog b on b.athlete_id = a.athlete_id and b.id <> a.id and a.status = 'EXPIRED' and a.updated_at = b.created_at
  ),
  chain as (
    select f.id as origin_id, f.id as member_id, 0 as depth from fp f
    union all
    select c.origin_id, l.next_id, c.depth + 1
    from chain c join link l on l.prev_id = c.member_id
    where l.gap_days <= (private.genesis_ca_params() ->> 'renewal_gap_days')::numeric and c.depth < 24
  ),
  chain_agg as (
    select c.origin_id, max(p.ends_at) as chain_end, bool_or(p.status in ('PAUSED', 'CANCELLED')) as chain_unknown
    from chain c join prog p on p.id = c.member_id
    group by c.origin_id
  )
  select a.id, a.user_id, a.full_name, a.b2c_plan, a.created_at,
    not exists (select 1 from foreign_ath x where x.athlete_id = a.id),
    f.id, f.starts_at, f.ends_at, f.service_focus, f.package_tier,
    -- least/greatest ignoran nulos: sin aprobación ni sesión, plan_at queda nulo (nunca el inicio del programa).
    case when pe.evidence_at is null then null else greatest(f.starts_at, pe.evidence_at) end,
    (select min(q.answered_at) from private.nutrition_survey_answers q where q.athlete_id = a.id and q.answered_at <= p_cut),
    ca.chain_end, coalesce(ca.chain_unknown, false),
    l.renewed_at, round(l.gap_days::numeric, 2)
  from ath a
  left join fp f on f.athlete_id = a.id
  left join lateral (
    select least(
      (select min(v.reviewed_at) from public.athlete_nutrition_plans n
         join public.athlete_nutrition_plan_versions v on v.plan_id = n.id
       where n.program_id = f.id and v.status = 'APPROVED' and v.reviewed_at <= p_cut),
      (select min(s.completed_at) from public.athlete_training_sessions s
       where s.program_id = f.id and s.completed_at <= p_cut)) as evidence_at
  ) pe on true
  left join chain_agg ca on ca.origin_id = f.id
  -- Una sola renovación por programa de origen (la primera), para no duplicar filas.
  left join lateral (
    select k.renewed_at, k.gap_days from link k where k.prev_id = f.id order by k.renewed_at, k.next_id limit 1
  ) l on true;
$$;

-- ------------------------------------------------------------------------------------------------ coach: semanas por unidad
-- Unidad = programa de origen (no es sucesor de una renovación enlazada con interrupción <= renewal_gap_days) y sus
-- renovaciones enlazadas. Semana w = días locales del atleta [7w, 7w+6] desde el inicio del origen (zona propia, sin diarios).
--   in_force    algún programa de la unidad está vigente algún día de la semana;
--   observable  vigente y con fuente elegible cubierta (sesiones si el foco incluye entrenamiento; Disciplina si el paquete
--               es Élite) desde el primer registro de esa fuente en la instancia;
--   active      al menos una sesión ejecutada o un registro confirmado de Disciplina (elegible) en la semana;
--   vig         estado a la fecha inicio + 7w días (null si la unidad tiene un estado sin fecha: PAUSED o CANCELLED);
--   cont        vigencia sin interrupción hasta el día 7w y actividad en cada semana vigente 0..w (null si falta cobertura).
create function private.genesis_ca_coach_weeks(p_coach uuid, p_cut timestamptz)
returns table (
  unit_id uuid, athlete_id uuid, origin_start timestamptz, week integer, elapsed boolean, in_force boolean,
  observable boolean, active boolean, vig_due boolean, vig boolean, cont boolean)
language sql
stable
security definer
set search_path to ''
as $$
  with recursive ath as (
    select ap.id from public.athletes_profile ap where ap.coach_id = p_coach and ap.created_at <= p_cut
  ),
  foreign_ath as (
    select p.athlete_id from public.athlete_programs p
    where p.athlete_id in (select a.id from ath a) and p.coach_id is distinct from p_coach
    union
    select s.athlete_id from public.athlete_training_sessions s
    where s.athlete_id in (select a.id from ath a) and s.coach_id is distinct from p_coach
  ),
  prog as (
    select p.id, p.athlete_id, p.starts_at, p.ends_at, p.status, p.service_focus, p.package_tier, p.created_at, p.updated_at
    from public.athlete_programs p
    where p.athlete_id in (select a.id from ath a) and p.athlete_id not in (select x.athlete_id from foreign_ath x)
      and p.coach_id = p_coach and p.starts_at is not null and p.starts_at <= p_cut and p.created_at <= p_cut
  ),
  link as (
    select a.id as prev_id, b.id as next_id
    from prog a
    join prog b on b.athlete_id = a.athlete_id and b.id <> a.id and a.status = 'EXPIRED' and a.updated_at = b.created_at
    where extract(epoch from (b.starts_at - a.ends_at)) / 86400.0 <= (private.genesis_ca_params() ->> 'renewal_gap_days')::numeric
  ),
  origin as (
    select p.* from prog p where not exists (select 1 from link l where l.next_id = p.id)
  ),
  chain as (
    select o.id as unit_id, o.id as member_id, 0 as depth from origin o
    union all
    select c.unit_id, l.next_id, c.depth + 1 from chain c join link l on l.prev_id = c.member_id where c.depth < 24
  ),
  -- Zona del atleta sin leer diarios: última versión nutricional, último horario de Disciplina o última sesión con zona
  -- válida; si no hay ninguna, UTC.
  zones as (
    select o.athlete_id, coalesce(
      (select v.time_zone from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans n on n.id = v.plan_id
        where n.athlete_id = o.athlete_id and private.genesis_time_zone_valid(v.time_zone)
        order by v.created_at desc, v.version_number desc limit 1),
      (select d.time_zone from private.discipline_training_schedules d
        where d.athlete_id = o.athlete_id and private.genesis_time_zone_valid(d.time_zone) order by d.created_at desc limit 1),
      (select s.time_zone from public.athlete_training_sessions s
        where s.athlete_id = o.athlete_id and private.genesis_time_zone_valid(s.time_zone) order by s.completed_at desc limit 1),
      private.genesis_ca_params() ->> 'time_zone_fallback') as zone
    from (select distinct x.athlete_id from origin x) o
  ),
  members as (
    select c.unit_id, p.id, p.athlete_id, p.starts_at, p.ends_at, p.status, p.service_focus, p.package_tier,
      (p.starts_at at time zone z.zone)::date as s_local, (p.ends_at at time zone z.zone)::date as e_local
    from chain c join prog p on p.id = c.member_id join zones z on z.athlete_id = p.athlete_id
  ),
  unit as (
    select o.id as unit_id, o.athlete_id, o.starts_at as origin_start,
      (o.starts_at at time zone z.zone)::date as s_local, (p_cut at time zone z.zone)::date as today_local,
      max(m.ends_at) as chain_end, bool_or(m.status in ('PAUSED', 'CANCELLED')) as unknown
    from origin o join zones z on z.athlete_id = o.athlete_id join members m on m.unit_id = o.id
    group by o.id, o.athlete_id, o.starts_at, z.zone
  ),
  cov as (
    select (select min(s.local_date) from public.athlete_training_sessions s) as sess_from,
      (select min(e.local_date) from private.discipline_day_events e
       where e.action in ('DECLARE_MEAL', 'DECLARE_TRAINING') and e.actor_role = 'ATHLETE') as disc_from
  ),
  wk as (
    select u.unit_id, u.athlete_id, u.origin_start, u.chain_end, u.unknown, w.w,
      u.s_local + 7 * w.w as d0, u.s_local + 7 * w.w + 6 as d1, u.s_local + 7 * w.w + 6 < u.today_local as elapsed,
      u.origin_start + pg_catalog.make_interval(days => 7 * w.w) as t_state
    from unit u cross join pg_catalog.generate_series(0, 12) as w(w)
  ),
  -- Una sola agregación por unidad y semana sobre la unión de: vigencia de cada programa de la unidad, semanas (0..12) con
  -- alguna sesión ejecutada de un programa de la unidad y semanas con un registro confirmado de Disciplina dentro de un
  -- programa Élite de la unidad. Sin uniones correlacionadas: cada fuente se lee una vez por índice.
  mf as materialized (
    select x.unit_id, x.w, bool_or(x.f_in) as in_force, bool_or(x.f_tr) as in_force_training, bool_or(x.f_el) as in_force_elite,
      bool_or(x.f_vig) as vig_now, bool_or(x.f_at) as act_training, bool_or(x.f_ad) as act_disc
    from (
      select wk.unit_id, wk.w,
        m.s_local <= wk.d1 and m.e_local > wk.d0 as f_in,
        m.s_local <= wk.d1 and m.e_local > wk.d0 and m.service_focus in ('TRAINING', 'BOTH') as f_tr,
        m.s_local <= wk.d1 and m.e_local > wk.d0 and m.package_tier = 'ELITE' as f_el,
        m.starts_at <= wk.t_state and m.ends_at > wk.t_state as f_vig, false as f_at, false as f_ad
      from wk join members m on m.unit_id = wk.unit_id
      union all
      select m.unit_id, (s.local_date - u.s_local) / 7, false, false, false, false, true, false
      from members m join unit u on u.unit_id = m.unit_id
      join public.athlete_training_sessions s on s.athlete_id = m.athlete_id and s.program_id = m.id
      where s.completed_at <= p_cut and s.local_date >= u.s_local and s.local_date < u.s_local + 91
      union all
      select m.unit_id, (e.local_date - u.s_local) / 7, false, false, false, false, false, true
      from members m join unit u on u.unit_id = m.unit_id
      join private.discipline_day_events e on e.athlete_id = m.athlete_id and e.local_date >= m.s_local and e.local_date < m.e_local
      where m.package_tier = 'ELITE' and e.action in ('DECLARE_MEAL', 'DECLARE_TRAINING') and e.actor_role = 'ATHLETE'
        and e.after ->> 'status' in ('REALIZADO', 'PARCIAL', 'NO_REALIZADO') and e.created_at <= p_cut
        and e.local_date >= u.s_local and e.local_date < u.s_local + 91
    ) x
    group by x.unit_id, x.w
  ),
  scored as (
    select wk.unit_id, wk.athlete_id, wk.origin_start, wk.w, wk.elapsed, wk.unknown, wk.chain_end, wk.t_state,
      mf.in_force, mf.vig_now,
      mf.in_force_training and coalesce(cov.sess_from <= wk.d0, false) as obs_training,
      mf.in_force_elite and coalesce(cov.disc_from <= wk.d0, false) as obs_disc,
      mf.act_training, mf.act_disc
    from wk join mf on mf.unit_id = wk.unit_id and mf.w = wk.w
    cross join cov
  ),
  flags as (
    select s.*, s.in_force and (s.obs_training or s.obs_disc) as observable,
      s.in_force and (s.obs_training or s.obs_disc) and (s.act_training or (s.obs_disc and s.act_disc)) as active
    from scored s
  )
  select f.unit_id, f.athlete_id, f.origin_start, f.w, f.elapsed, f.in_force, f.observable, f.active,
    f.t_state <= p_cut,
    case when f.unknown then null else f.vig_now end,
    case
      when not f.elapsed or f.unknown then null
      when f.chain_end <= f.t_state then false
      when bool_or(f.in_force and not f.observable) over w then null
      else bool_and(not f.in_force or f.active) over w
    end
  from flags f
  window w as (partition by f.unit_id order by f.w rows between unbounded preceding and current row);
$$;

-- ------------------------------------------------------------------------------------------------ Super Admin: una fila por coach
-- Licencia: eventos auditados ACCOUNT_APPROVED / ACCOUNT_SUSPENDED / ACCOUNT_REACTIVATED (detalle con target_user_id y
-- target_status). La secuencia solo se acepta si su último estado coincide con el account_status actual (o si no hay eventos
-- y el coach sigue PENDING). Plan = plan actual (no hay historial). Acciones operativas fechadas del coach por mes Mk.
create function private.genesis_ca_admin_coaches(p_cut timestamptz)
returns table (
  coach_id uuid, user_id uuid, full_name text, plan text, registered_at timestamptz, status_now text,
  history_known boolean, activation_at timestamptz, suspended_at timestamptz[], reactivated_at timestamptz[],
  first_athlete_at timestamptz, fifth_athlete_at timestamptz, fifteenth_athlete_at timestamptz, action_months integer[])
language sql
stable
security definer
set search_path to ''
as $$
  with co as (
    select c.id as coach_id, u.id as user_id, coalesce(nullif(pg_catalog.btrim(c.full_name), ''), u.full_name::text) as full_name,
      c.b2b_plan as plan, u.created_at as registered_at, u.account_status::text as status_now
    from public.users_master u join public.coaches_profile c on c.user_id = u.id
    where u.role::text = 'COACH' and u.created_at <= p_cut
  ),
  ev as (
    select x.target, x.event_type, x.created_at, x.target_status, x.previous_status
    from (
      select pg_catalog.substring(a.details, '"target_user_id": "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"')::uuid as target,
        a.event_type, a.created_at,
        pg_catalog.substring(a.details, '"target_status": "([A-Z_]+)"') as target_status,
        pg_catalog.substring(a.details, '"previous_status": "([A-Z_]+)"') as previous_status
      from public.audit_logs a
      where a.event_type in ('ACCOUNT_APPROVED', 'ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED')
    ) x
    where x.target in (select co.user_id from co)
  ),
  hist as (
    select co.user_id,
      (select e.target_status from ev e where e.target = co.user_id order by e.created_at desc, e.event_type desc limit 1) as last_status,
      (select e.previous_status from ev e where e.target = co.user_id order by e.created_at, e.event_type limit 1) as first_previous,
      (select min(e.created_at) from ev e where e.target = co.user_id and e.event_type = 'ACCOUNT_APPROVED' and e.created_at <= p_cut) as activation_at,
      (select pg_catalog.array_agg(e.created_at order by e.created_at) from ev e
        where e.target = co.user_id and e.event_type = 'ACCOUNT_SUSPENDED' and e.created_at <= p_cut) as suspended_at,
      (select pg_catalog.array_agg(e.created_at order by e.created_at) from ev e
        where e.target = co.user_id and e.event_type = 'ACCOUNT_REACTIVATED' and e.created_at <= p_cut) as reactivated_at
    from co
  ),
  firsts as (
    select p.coach_id, p.athlete_id, min(p.starts_at) as first_start
    from public.athlete_programs p
    where p.coach_id in (select co.coach_id from co) and p.starts_at is not null and p.starts_at <= p_cut and p.created_at <= p_cut
    group by p.coach_id, p.athlete_id
  ),
  ranked as (
    select f.coach_id, f.first_start, pg_catalog.row_number() over (partition by f.coach_id order by f.first_start, f.athlete_id) as n
    from firsts f
  ),
  actions as (
    select p.created_by as actor, p.created_at as at from public.athlete_programs p where p.created_by is not null
    union all select t.actor_id, t.created_at from private.triage_events t where t.actor_role = 'COACH'
    union all select v.reviewed_by, v.reviewed_at from public.athlete_nutrition_plan_versions v where v.reviewed_by is not null and v.reviewed_at is not null
    union all select v.authored_by, v.created_at from public.athlete_nutrition_plan_versions v where v.authored_by is not null
    union all select i.created_by, i.created_at from public.coach_athlete_invitations i where i.created_by is not null
    union all select cp.user_id, r.requested_at from private.protocol_reassessment_requests r join public.coaches_profile cp on cp.id = r.coach_id
    union all select d.created_by, d.created_at from private.discipline_training_schedules d where d.created_by_role = 'COACH'
  ),
  months as (
    select co.user_id, pg_catalog.array_agg(distinct floor(extract(epoch from (a.at - co.registered_at)) / (86400.0 * (private.genesis_ca_params() ->> 'month_days')::numeric))::integer) as action_months
    from co join actions a on a.actor = co.user_id
    where a.at >= co.registered_at and a.at <= p_cut
      and a.at < co.registered_at + pg_catalog.make_interval(days => (private.genesis_ca_params() ->> 'month_days')::integer * (private.genesis_ca_params() ->> 'admin_months')::integer)
    group by co.user_id
  )
  select co.coach_id, co.user_id, co.full_name, co.plan, co.registered_at, co.status_now,
    case
      when h.last_status is null then co.status_now = 'PENDING'
      else h.last_status = co.status_now and h.first_previous = 'PENDING'
    end,
    h.activation_at, h.suspended_at, h.reactivated_at,
    (select r.first_start from ranked r where r.coach_id = co.coach_id and r.n = 1),
    (select r.first_start from ranked r where r.coach_id = co.coach_id and r.n = 5),
    (select r.first_start from ranked r where r.coach_id = co.coach_id and r.n = 15),
    coalesce(m.action_months, '{}'::integer[])
  from co join hist h on h.user_id = co.user_id left join months m on m.user_id = co.user_id;
$$;

-- ------------------------------------------------------------------------------------------------ utilidades de agregación
-- Tasa con estado: null si no hay denominador (nunca 0 % sin casos medidos).
create function private.genesis_ca_rate(p_num bigint, p_den bigint)
returns numeric
language sql
immutable
set search_path to ''
as $$
  select case when coalesce(p_den, 0) > 0 then round(p_num::numeric * 100 / p_den, 1) else null end;
$$;

-- Estado de una celda: EMPTY (sin unidades), FUTURE (nada cumplido aún), OUT_OF_FORCE (cumplidas, ninguna con programa
-- vigente en la ventana: solo actividad), NO_EVIDENCE (elegibles sin ninguna medible), MEASURED (denominador > 0).
create function private.genesis_ca_cell_state(p_units bigint, p_due bigint, p_eligible bigint, p_measured bigint)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when coalesce(p_units, 0) = 0 then 'EMPTY' when coalesce(p_due, 0) = 0 then 'FUTURE'
    when coalesce(p_eligible, 0) = 0 then 'OUT_OF_FORCE' when coalesce(p_measured, 0) = 0 then 'NO_EVIDENCE' else 'MEASURED' end;
$$;

-- ------------------------------------------------------------------------------------------------ RPC pública
create function public.genesis_commercial_analytics(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_coach uuid;
  v_plan_coach text;
  v_scope text;
  v_prm jsonb := private.genesis_ca_params();
  v_action text := upper(coalesce(p_action, ''));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_range text;
  v_days integer;
  v_zone text;
  v_plan text;
  v_cut timestamptz := pg_catalog.now();
  v_from timestamptz;
  v_prev_cut timestamptz;
  v_prev_from timestamptz;
  v_view text;
  v_key text;
  v_status text;
  v_month text;
  v_column text;
  v_measure text;
  v_page integer;
  v_size integer := (v_prm ->> 'page_size')::integer;
  v_cov jsonb;
  v_out jsonb;
  v_cur jsonb;
  v_prev jsonb;
  v_reason text;
  v_floor timestamptz;
begin
  -- Identidad, rol, plan y cuenta activa en cada llamada (agregado y detalle por igual).
  if v_uid is null then
    raise exception 'GENESIS_ANALYTICS_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.genesis_requester_active() then
    raise exception 'GENESIS_ANALYTICS_ACCESS_DENIED' using errcode = '42501';
  end if;
  select u.role::text into v_role from public.users_master u where u.id = v_uid;
  if v_role = 'SUPER_ADMIN' then
    v_scope := 'ADMIN';
  elsif v_role = 'COACH' then
    select c.id, c.b2b_plan into v_coach, v_plan_coach from public.coaches_profile c where c.user_id = v_uid limit 1;
    if v_coach is null then
      raise exception 'GENESIS_ANALYTICS_ACCESS_DENIED' using errcode = '42501';
    end if;
    if v_plan_coach is distinct from 'ELITE' then
      raise exception 'GENESIS_ANALYTICS_PLAN_REQUIRED' using errcode = '42501';
    end if;
    v_scope := 'COACH';
  else
    raise exception 'GENESIS_ANALYTICS_ACCESS_DENIED' using errcode = '42501';
  end if;

  -- Parámetros: se validan como texto antes de convertirlos.
  if v_action not in ('FUNNEL', 'COHORT', 'DETAIL') then
    raise exception 'GENESIS_ANALYTICS_ACTION_INVALID' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(v_payload) <> 'object' or pg_catalog.length(v_payload::text) > 1000
     or exists (select 1 from pg_catalog.jsonb_each(v_payload) k
                where k.key not in ('range', 'zone', 'plan', 'view', 'stage', 'status', 'month', 'column', 'measure', 'page')
                   or pg_catalog.jsonb_typeof(k.value) <> 'string') then
    raise exception 'GENESIS_ANALYTICS_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  v_range := coalesce(v_payload ->> 'range', '90');
  if v_range not in ('30', '90', '180', 'ALL') then
    raise exception 'GENESIS_ANALYTICS_RANGE_INVALID' using errcode = '22023';
  end if;
  v_days := case when v_range = 'ALL' then null else v_range::integer end;
  v_zone := coalesce(v_payload ->> 'zone', v_prm ->> 'time_zone_fallback');
  if not private.genesis_time_zone_valid(v_zone) then
    raise exception 'GENESIS_ANALYTICS_ZONE_INVALID' using errcode = '22023';
  end if;
  v_plan := coalesce(v_payload ->> 'plan', 'ALL');
  if v_plan not in ('ALL', 'IGNICION', 'EVOLUCION', 'ELITE') or (v_scope = 'COACH' and v_plan <> 'ALL') then
    raise exception 'GENESIS_ANALYTICS_PLAN_FILTER_INVALID' using errcode = '22023';
  end if;
  v_from := case when v_days is null then '-infinity'::timestamptz else v_cut - pg_catalog.make_interval(days => v_days) end;
  v_prev_cut := case when v_days is null then null else v_cut - pg_catalog.make_interval(days => v_days) end;
  v_prev_from := case when v_days is null then null else v_cut - pg_catalog.make_interval(days => 2 * v_days) end;

  -- Cobertura por fuente: primer registro de cada fuente en la instancia (antes no hay evidencia histórica).
  v_cov := pg_catalog.jsonb_build_object(
    'programs', (select min(p.created_at) from public.athlete_programs p where p.starts_at is not null),
    'sessions', (select min(s.completed_at) from public.athlete_training_sessions s),
    'nutritionApprovals', (select min(v.reviewed_at) from public.athlete_nutrition_plan_versions v where v.status = 'APPROVED'),
    'discipline', (select min(e.created_at) from private.discipline_day_events e
                   where e.action in ('DECLARE_MEAL', 'DECLARE_TRAINING') and e.actor_role = 'ATHLETE'),
    'surveys', (select min(q.answered_at) from private.nutrition_survey_answers q),
    'invitations', (select min(i.created_at) from public.coach_athlete_invitations i),
    'licenseEvents', (select min(a.created_at) from public.audit_logs a where a.event_type = 'ACCOUNT_APPROVED'));

  if v_action = 'DETAIL' then
    v_view := v_payload ->> 'view';
    if v_view not in ('FUNNEL', 'COHORT') then
      raise exception 'GENESIS_ANALYTICS_VIEW_INVALID' using errcode = '22023';
    end if;
    if coalesce(v_payload ->> 'page', '0') !~ '^[0-9]{1,3}$' or (coalesce(v_payload ->> 'page', '0'))::integer > (v_prm ->> 'max_page')::integer then
      raise exception 'GENESIS_ANALYTICS_PAGE_INVALID' using errcode = '22023';
    end if;
    v_page := (coalesce(v_payload ->> 'page', '0'))::integer;
    if v_view = 'FUNNEL' then
      v_key := v_payload ->> 'stage';
      v_status := coalesce(v_payload ->> 'status', 'REACHED');
      if v_status not in ('REACHED', 'NOT_REACHED', 'FUTURE', 'UNKNOWN') then
        raise exception 'GENESIS_ANALYTICS_STATUS_INVALID' using errcode = '22023';
      end if;
      if (v_scope = 'COACH' and coalesce(v_key, '') not in ('ENTRY', 'PROGRAM', 'PLAN', 'S4', 'S8', 'S10', 'RENEWAL', 'SURVEY'))
         or (v_scope = 'ADMIN' and coalesce(v_key, '') not in ('ENTRY', 'LICENSE', 'FIRST_ATHLETE', 'TRACTION_5', 'TRACTION_15')) then
        raise exception 'GENESIS_ANALYTICS_STAGE_INVALID' using errcode = '22023';
      end if;
    else
      v_month := v_payload ->> 'month';
      v_column := v_payload ->> 'column';
      v_measure := v_payload ->> 'measure';
      if coalesce(v_month, '') !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then
        raise exception 'GENESIS_ANALYTICS_MONTH_INVALID' using errcode = '22023';
      end if;
      if (v_scope = 'COACH' and coalesce(v_column, '') not in ('S0', 'S1', 'S2', 'S4', 'S8', 'S10', 'S12'))
         or (v_scope = 'ADMIN' and coalesce(v_column, '') !~ '^M[0-6]$') then
        raise exception 'GENESIS_ANALYTICS_COLUMN_INVALID' using errcode = '22023';
      end if;
      if coalesce(v_measure, '') not in ('ACTIVITY', 'VIGENCY', 'CONTINUITY') then
        raise exception 'GENESIS_ANALYTICS_MEASURE_INVALID' using errcode = '22023';
      end if;
    end if;
  elsif exists (select 1 from pg_catalog.jsonb_object_keys(v_payload) k where k in ('view', 'stage', 'status', 'month', 'column', 'measure', 'page')) then
    raise exception 'GENESIS_ANALYTICS_PAYLOAD_INVALID' using errcode = '22023';
  end if;

  -- ============================================================================================ COACH ÉLITE
  if v_scope = 'COACH' then
    if v_action = 'FUNNEL' then
      -- Etapas del periodo con el corte indicado; se llama dos veces (actual y anterior desplazado).
      select pg_catalog.jsonb_build_object(
          'entries', count(*) filter (where r.attributable),
          'omittedAttribution', count(*) filter (where not r.attributable),
          'program', count(*) filter (where r.attributable and r.program_id is not null),
          'plan', count(*) filter (where r.attributable and r.plan_at is not null),
          's4', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '28 days' and r.program_start + interval '28 days' <= v_cut),
          's4Due', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.program_start + interval '28 days' <= v_cut),
          's4Future', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.program_start + interval '28 days' > v_cut),
          's4Unknown', count(*) filter (where r.attributable and r.plan_at is not null and r.chain_unknown),
          's8', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '56 days' and r.program_start + interval '56 days' <= v_cut),
          's8Due', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '28 days' and r.program_start + interval '56 days' <= v_cut),
          's8Future', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '28 days' and r.program_start + interval '28 days' <= v_cut and r.program_start + interval '56 days' > v_cut),
          's10', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '70 days' and r.program_start + interval '70 days' <= v_cut),
          's10Due', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '56 days' and r.program_start + interval '70 days' <= v_cut),
          's10Future', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '56 days' and r.program_start + interval '56 days' <= v_cut and r.program_start + interval '70 days' > v_cut),
          'surveyEligible', count(*) filter (where r.attributable and r.program_focus in ('NUTRITION', 'BOTH')),
          'survey', count(*) filter (where r.attributable and r.program_focus in ('NUTRITION', 'BOTH') and r.survey_at is not null),
          'renewalDue', count(*) filter (where r.attributable and r.program_id is not null and (r.renewed_at is not null or r.program_end + interval '14 days' <= v_cut)),
          'renewalFuture', count(*) filter (where r.attributable and r.program_id is not null and r.renewed_at is null and r.program_end + interval '14 days' > v_cut),
          'renewed', count(*) filter (where r.attributable and r.renewed_at is not null),
          'renewedGapOver', count(*) filter (where r.attributable and r.renewed_at is not null and r.renewal_gap_days > (v_prm ->> 'renewal_gap_days')::numeric))
        into v_cur
      from private.genesis_ca_coach_athletes(v_coach, v_cut) r
      where r.registered_at > v_from and r.registered_at <= v_cut;

      if v_days is not null then
        select pg_catalog.jsonb_build_object(
            'entries', count(*) filter (where r.attributable),
            'program', count(*) filter (where r.attributable and r.program_id is not null),
            'plan', count(*) filter (where r.attributable and r.plan_at is not null),
            's4', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '28 days' and r.program_start + interval '28 days' <= v_prev_cut),
            's4Due', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.program_start + interval '28 days' <= v_prev_cut),
            's8', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '56 days' and r.program_start + interval '56 days' <= v_prev_cut),
            's8Due', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '28 days' and r.program_start + interval '56 days' <= v_prev_cut),
            's10', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '70 days' and r.program_start + interval '70 days' <= v_prev_cut),
            's10Due', count(*) filter (where r.attributable and r.plan_at is not null and not r.chain_unknown and r.chain_end >= r.program_start + interval '56 days' and r.program_start + interval '70 days' <= v_prev_cut))
          into v_prev
        from private.genesis_ca_coach_athletes(v_coach, v_prev_cut) r
        where r.registered_at > v_prev_from and r.registered_at <= v_prev_cut;
        -- Cobertura del periodo anterior: programas y pruebas de plan (sesiones o aprobaciones) deben existir ya.
        v_floor := greatest((v_cov ->> 'programs')::timestamptz,
          least((v_cov ->> 'sessions')::timestamptz, (v_cov ->> 'nutritionApprovals')::timestamptz));
        v_reason := case
          when v_floor is null or v_prev_from < v_floor then 'COVERAGE'
          when (v_cur ->> 'entries')::integer < (v_prm ->> 'min_sample')::integer
            or (v_prev ->> 'entries')::integer < (v_prm ->> 'min_sample')::integer then 'SAMPLE'
          else null end;
      else
        v_reason := 'ALL_RANGE';
      end if;

      return pg_catalog.jsonb_build_object(
        'scope', 'COACH', 'view', 'FUNNEL', 'rulesVersion', v_prm ->> 'rules_version', 'range', v_range, 'zone', v_zone,
        'cut', v_cut, 'window', pg_catalog.jsonb_build_object('from', case when v_days is null then null else v_from end, 'to', v_cut),
        'population', pg_catalog.jsonb_build_object(
          'portfolio', (select count(*) from public.athletes_profile ap where ap.coach_id = v_coach),
          'entries', (v_cur ->> 'entries')::integer, 'omittedAttribution', (v_cur ->> 'omittedAttribution')::integer),
        'stages', pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object('id', 'ENTRY', 'count', (v_cur ->> 'entries')::integer, 'eligible', (v_cur ->> 'entries')::integer,
            'future', 0, 'unknown', 0, 'rateGlobal', null, 'rateStep', null),
          pg_catalog.jsonb_build_object('id', 'PROGRAM', 'count', (v_cur ->> 'program')::integer, 'eligible', (v_cur ->> 'entries')::integer,
            'future', 0, 'unknown', 0,
            'rateGlobal', private.genesis_ca_rate((v_cur ->> 'program')::bigint, (v_cur ->> 'entries')::bigint),
            'rateStep', private.genesis_ca_rate((v_cur ->> 'program')::bigint, (v_cur ->> 'entries')::bigint)),
          pg_catalog.jsonb_build_object('id', 'PLAN', 'count', (v_cur ->> 'plan')::integer, 'eligible', (v_cur ->> 'program')::integer,
            'future', 0, 'unknown', 0,
            'rateGlobal', private.genesis_ca_rate((v_cur ->> 'plan')::bigint, (v_cur ->> 'entries')::bigint),
            'rateStep', private.genesis_ca_rate((v_cur ->> 'plan')::bigint, (v_cur ->> 'program')::bigint)),
          pg_catalog.jsonb_build_object('id', 'S4', 'count', (v_cur ->> 's4')::integer, 'eligible', (v_cur ->> 's4Due')::integer,
            'future', (v_cur ->> 's4Future')::integer, 'unknown', (v_cur ->> 's4Unknown')::integer,
            'rateGlobal', case when (v_cur ->> 's4Future')::integer = 0 and (v_cur ->> 's4Unknown')::integer = 0
              then private.genesis_ca_rate((v_cur ->> 's4')::bigint, (v_cur ->> 'entries')::bigint) end,
            'rateStep', private.genesis_ca_rate((v_cur ->> 's4')::bigint, (v_cur ->> 's4Due')::bigint)),
          pg_catalog.jsonb_build_object('id', 'S8', 'count', (v_cur ->> 's8')::integer, 'eligible', (v_cur ->> 's8Due')::integer,
            'future', (v_cur ->> 's8Future')::integer, 'unknown', (v_cur ->> 's4Unknown')::integer,
            'rateGlobal', case when (v_cur ->> 's4Future')::integer = 0 and (v_cur ->> 's8Future')::integer = 0 and (v_cur ->> 's4Unknown')::integer = 0
              then private.genesis_ca_rate((v_cur ->> 's8')::bigint, (v_cur ->> 'entries')::bigint) end,
            'rateStep', private.genesis_ca_rate((v_cur ->> 's8')::bigint, (v_cur ->> 's8Due')::bigint)),
          pg_catalog.jsonb_build_object('id', 'S10', 'count', (v_cur ->> 's10')::integer, 'eligible', (v_cur ->> 's10Due')::integer,
            'future', (v_cur ->> 's10Future')::integer, 'unknown', (v_cur ->> 's4Unknown')::integer,
            'rateGlobal', case when (v_cur ->> 's4Future')::integer = 0 and (v_cur ->> 's8Future')::integer = 0
                and (v_cur ->> 's10Future')::integer = 0 and (v_cur ->> 's4Unknown')::integer = 0
              then private.genesis_ca_rate((v_cur ->> 's10')::bigint, (v_cur ->> 'entries')::bigint) end,
            'rateStep', private.genesis_ca_rate((v_cur ->> 's10')::bigint, (v_cur ->> 's10Due')::bigint))),
        'indicators', pg_catalog.jsonb_build_object(
          'renewal', pg_catalog.jsonb_build_object('eligible', (v_cur ->> 'renewalDue')::integer, 'renewed', (v_cur ->> 'renewed')::integer,
            'future', (v_cur ->> 'renewalFuture')::integer, 'gapOverDays', (v_cur ->> 'renewedGapOver')::integer,
            'gapDays', (v_prm ->> 'renewal_gap_days')::integer,
            'rate', private.genesis_ca_rate((v_cur ->> 'renewed')::bigint, (v_cur ->> 'renewalDue')::bigint)),
          'survey', pg_catalog.jsonb_build_object('eligible', (v_cur ->> 'surveyEligible')::integer, 'completed', (v_cur ->> 'survey')::integer,
            'rate', private.genesis_ca_rate((v_cur ->> 'survey')::bigint, (v_cur ->> 'surveyEligible')::bigint)),
          'invitations', (
            select pg_catalog.jsonb_build_object('issued', count(*),
              'resolved', count(*) filter (where i.status in ('ACCEPTED', 'REVOKED', 'EXPIRED') or (i.status = 'PENDING' and i.expires_at <= v_cut)),
              'accepted', count(*) filter (where i.status = 'ACCEPTED'
                and exists (select 1 from public.athletes_profile ap where ap.id = i.accepted_athlete_id and ap.coach_id = v_coach)),
              'pending', count(*) filter (where i.status = 'PENDING' and i.expires_at > v_cut),
              'rate', private.genesis_ca_rate(
                count(*) filter (where i.status = 'ACCEPTED'
                  and exists (select 1 from public.athletes_profile ap where ap.id = i.accepted_athlete_id and ap.coach_id = v_coach)),
                count(*) filter (where i.status in ('ACCEPTED', 'REVOKED', 'EXPIRED') or (i.status = 'PENDING' and i.expires_at <= v_cut))))
            from public.coach_athlete_invitations i
            where i.coach_id = v_coach and i.created_at > v_from and i.created_at <= v_cut),
          'activity', (
            select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.id, 'week', x.wk,
                'eligible', x.eligible, 'observable', x.observable, 'active', x.active, 'uncovered', x.eligible - x.observable,
                'future', x.future, 'outOfForce', x.out_of_force,
                'state', private.genesis_ca_cell_state(x.units, x.elapsed, x.eligible, x.observable),
                'rate', private.genesis_ca_rate(x.active, x.observable)) order by x.wk)
            from (
              -- Semana previa a cada hito (S4: días 21–27; S8: 49–55; S10: 63–69) del programa de origen con plan verificable.
              select m.id, m.wk,
                count(w.unit_id) as units,
                count(w.unit_id) filter (where w.elapsed) as elapsed,
                -- Elegible = semana cumplida con algún programa de la unidad vigente; sin programa vigente se informa aparte.
                count(w.unit_id) filter (where w.elapsed and w.in_force) as eligible,
                count(w.unit_id) filter (where w.elapsed and not w.in_force) as out_of_force,
                count(w.unit_id) filter (where w.elapsed and w.observable) as observable,
                count(w.unit_id) filter (where w.elapsed and w.active) as active,
                count(w.unit_id) filter (where not w.elapsed) as future
              from (values ('S4', 3), ('S8', 7), ('S10', 9)) as m(id, wk)
              left join (
                select wk.* from private.genesis_ca_coach_weeks(v_coach, v_cut) wk
                where wk.week in (3, 7, 9) and wk.unit_id in (
                  select r.program_id from private.genesis_ca_coach_athletes(v_coach, v_cut) r
                  where r.attributable and r.registered_at > v_from and r.registered_at <= v_cut and r.plan_at is not null)
              ) w on w.week = m.wk
              group by m.id, m.wk
            ) x)),
        'comparison', case when v_reason is null then pg_catalog.jsonb_build_object('available', true,
            'window', pg_catalog.jsonb_build_object('from', v_prev_from, 'to', v_prev_cut), 'cut', v_prev_cut,
            'stages', pg_catalog.jsonb_build_array(
              pg_catalog.jsonb_build_object('id', 'ENTRY', 'count', (v_prev ->> 'entries')::integer),
              pg_catalog.jsonb_build_object('id', 'PROGRAM', 'count', (v_prev ->> 'program')::integer,
                'rateStep', private.genesis_ca_rate((v_prev ->> 'program')::bigint, (v_prev ->> 'entries')::bigint)),
              pg_catalog.jsonb_build_object('id', 'PLAN', 'count', (v_prev ->> 'plan')::integer,
                'rateStep', private.genesis_ca_rate((v_prev ->> 'plan')::bigint, (v_prev ->> 'program')::bigint)),
              pg_catalog.jsonb_build_object('id', 'S4', 'count', (v_prev ->> 's4')::integer, 'eligible', (v_prev ->> 's4Due')::integer,
                'rateStep', private.genesis_ca_rate((v_prev ->> 's4')::bigint, (v_prev ->> 's4Due')::bigint)),
              pg_catalog.jsonb_build_object('id', 'S8', 'count', (v_prev ->> 's8')::integer, 'eligible', (v_prev ->> 's8Due')::integer,
                'rateStep', private.genesis_ca_rate((v_prev ->> 's8')::bigint, (v_prev ->> 's8Due')::bigint)),
              pg_catalog.jsonb_build_object('id', 'S10', 'count', (v_prev ->> 's10')::integer, 'eligible', (v_prev ->> 's10Due')::integer,
                'rateStep', private.genesis_ca_rate((v_prev ->> 's10')::bigint, (v_prev ->> 's10Due')::bigint))))
          else pg_catalog.jsonb_build_object('available', false, 'reason', v_reason) end,
        'coverage', v_cov,
        'parameters', pg_catalog.jsonb_build_object('milestoneDays', v_prm -> 'milestone_days', 'renewalGapDays', v_prm -> 'renewal_gap_days',
          'minSample', v_prm -> 'min_sample'));

    elsif v_action = 'COHORT' then
      with u as (
        select w.*, pg_catalog.to_char(w.origin_start at time zone v_zone, 'YYYY-MM') as month,
          pg_catalog.dense_rank() over (partition by w.athlete_id, pg_catalog.to_char(w.origin_start at time zone v_zone, 'YYYY-MM')
            order by w.origin_start, w.unit_id) as rk
        from private.genesis_ca_coach_weeks(v_coach, v_cut) w
        where v_days is null
           or w.origin_start >= pg_catalog.date_trunc('month', (v_cut - pg_catalog.make_interval(days => v_days)) at time zone v_zone) at time zone v_zone
      ),
      months as (
        select m.month from (select distinct u.month from u where u.rk = 1) m order by m.month desc limit (v_prm ->> 'max_cohorts')::integer
      ),
      cells as (
        select u.month, c.col, c.wk,
          count(*) as units,
          count(*) filter (where u.elapsed) as elapsed_n,
          count(*) filter (where u.elapsed and u.in_force) as act_due, count(*) filter (where u.elapsed and not u.in_force) as act_out,
          count(*) filter (where u.elapsed and u.observable) as act_obs,
          count(*) filter (where u.elapsed and u.active) as act_yes,
          count(*) filter (where u.vig_due) as vig_due, count(*) filter (where u.vig_due and u.vig is not null) as vig_known,
          count(*) filter (where u.vig_due and u.vig) as vig_yes,
          count(*) filter (where u.elapsed) as cont_due, count(*) filter (where u.elapsed and u.cont is not null) as cont_known,
          count(*) filter (where u.elapsed and u.cont) as cont_yes
        from u
        join (values ('S0', 0), ('S1', 1), ('S2', 2), ('S4', 4), ('S8', 8), ('S10', 10), ('S12', 12)) as c(col, wk) on c.wk = u.week
        where u.rk = 1 and u.month in (select months.month from months)
        group by u.month, c.col, c.wk
      ),
      cell_json as (
        select c.month, c.col, c.wk, c.units, c.act_obs, c.act_yes, c.act_due, c.act_out,
          pg_catalog.jsonb_build_object(
            'activity', pg_catalog.jsonb_build_object('state', private.genesis_ca_cell_state(c.units, c.elapsed_n, c.act_due, c.act_obs),
              'eligible', c.act_due, 'observable', c.act_obs, 'active', c.act_yes, 'uncovered', c.act_due - c.act_obs,
              'outOfForce', c.act_out, 'future', c.units - c.elapsed_n, 'rate', private.genesis_ca_rate(c.act_yes, c.act_obs)),
            'vigency', pg_catalog.jsonb_build_object('state', private.genesis_ca_cell_state(c.units, c.vig_due, c.vig_due, c.vig_known),
              'eligible', c.vig_due, 'known', c.vig_known, 'vigent', c.vig_yes, 'unknown', c.vig_due - c.vig_known,
              'future', c.units - c.vig_due, 'rate', private.genesis_ca_rate(c.vig_yes, c.vig_known)),
            'continuity', pg_catalog.jsonb_build_object('state', private.genesis_ca_cell_state(c.units, c.cont_due, c.cont_due, c.cont_known),
              'eligible', c.cont_due, 'known', c.cont_known, 'continuous', c.cont_yes, 'unknown', c.cont_due - c.cont_known,
              'future', c.units - c.cont_due, 'rate', private.genesis_ca_rate(c.cont_yes, c.cont_known))) as cell
        from cells c
      ),
      ind as (
        select c.col, sum(c.units)::bigint as units, sum(c.act_due)::bigint as due, sum(c.act_out)::bigint as out_n,
          sum(c.act_obs)::bigint as obs, sum(c.act_yes)::bigint as yes
        from cell_json c where c.col in ('S2', 'S4', 'S10') group by c.col
      ),
      best as (
        select distinct on (c.col) c.col, c.month, private.genesis_ca_rate(c.act_yes, c.act_obs) as rate, c.act_obs
        from cell_json c
        where c.col in ('S2', 'S4', 'S10') and c.act_obs >= (v_prm ->> 'min_sample')::integer
          and c.act_due > 0 and c.act_obs::numeric / c.act_due >= (v_prm ->> 'min_coverage')::numeric
        order by c.col, private.genesis_ca_rate(c.act_yes, c.act_obs) desc, c.month desc
      )
      select pg_catalog.jsonb_build_object(
          'scope', 'COACH', 'view', 'COHORT', 'rulesVersion', v_prm ->> 'rules_version', 'range', v_range, 'zone', v_zone, 'cut', v_cut,
          'columns', pg_catalog.jsonb_build_array('S0', 'S1', 'S2', 'S4', 'S8', 'S10', 'S12'),
          'cohorts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('month', mm.month,
              'units', (select max(cj.units) from cell_json cj where cj.month = mm.month and cj.col = 'S0'),
              'cells', (select pg_catalog.jsonb_object_agg(cj.col, cj.cell) from cell_json cj where cj.month = mm.month)) order by mm.month desc)
            from months mm), '[]'::jsonb),
          'indicators', coalesce((select pg_catalog.jsonb_object_agg(i.col, pg_catalog.jsonb_build_object('units', i.units, 'eligible', i.due,
              'observable', i.obs, 'active', i.yes, 'uncovered', i.due - i.obs, 'outOfForce', i.out_n, 'rate', private.genesis_ca_rate(i.yes, i.obs),
              'coverage', private.genesis_ca_rate(i.obs, i.due))) from ind i), '{}'::jsonb),
          'best', coalesce((select pg_catalog.jsonb_object_agg(b.col, pg_catalog.jsonb_build_object('month', b.month, 'rate', b.rate, 'observable', b.act_obs))
            from best b), '{}'::jsonb),
          'truncated', (select count(distinct u.month) from u where u.rk = 1) > (v_prm ->> 'max_cohorts')::integer,
          'coverage', v_cov,
          'parameters', pg_catalog.jsonb_build_object('minSample', v_prm -> 'min_sample', 'minCoverage', v_prm -> 'min_coverage',
            'renewalGapDays', v_prm -> 'renewal_gap_days'))
        into v_out;
      return v_out;

    else -- DETAIL
      if v_view = 'FUNNEL' then
        with r as (
          select a.*,
            case v_key
              when 'ENTRY' then case when a.attributable then 'REACHED' else 'UNKNOWN' end
              when 'PROGRAM' then case when not a.attributable then 'UNKNOWN' when a.program_id is not null then 'REACHED' else 'NOT_REACHED' end
              when 'PLAN' then case when not a.attributable or a.program_id is null then null when a.plan_at is not null then 'REACHED' else 'NOT_REACHED' end
              when 'SURVEY' then case when not a.attributable or coalesce(a.program_focus, '') not in ('NUTRITION', 'BOTH') then null
                when a.survey_at is not null then 'REACHED' else 'NOT_REACHED' end
              when 'RENEWAL' then case when not a.attributable or a.program_id is null then null when a.renewed_at is not null then 'REACHED'
                when a.program_end + interval '14 days' > v_cut then 'FUTURE' else 'NOT_REACHED' end
              -- Hitos: solo entra quien alcanzó el hito anterior (S8 exige S4; S10 exige S8), como en el agregado.
              else case when not a.attributable or a.plan_at is null then null when a.chain_unknown then 'UNKNOWN'
                when v_key <> 'S4' and not (
                  a.chain_end >= a.program_start + pg_catalog.make_interval(days => case v_key when 'S8' then 28 else 56 end)
                  and a.program_start + pg_catalog.make_interval(days => case v_key when 'S8' then 28 else 56 end) <= v_cut) then null
                when a.program_start + pg_catalog.make_interval(days => (v_prm -> 'milestone_days' ->> v_key)::integer) > v_cut then 'FUTURE'
                when a.chain_end >= a.program_start + pg_catalog.make_interval(days => (v_prm -> 'milestone_days' ->> v_key)::integer) then 'REACHED'
                else 'NOT_REACHED' end
            end as st
          from private.genesis_ca_coach_athletes(v_coach, v_cut) a
          where a.registered_at > v_from and a.registered_at <= v_cut
        )
        select pg_catalog.jsonb_build_object('scope', 'COACH', 'view', 'FUNNEL', 'stage', v_key, 'status', v_status, 'page', v_page,
            'pageSize', v_size, 'total', (select count(*) from r where r.st = v_status),
            'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('athleteId', x.athlete_id, 'userId', x.user_id,
                'name', x.full_name, 'plan', x.plan, 'registeredAt', x.registered_at, 'programStart', x.program_start,
                'programEnd', x.program_end, 'planAt', x.plan_at, 'renewedAt', x.renewed_at) order by x.full_name, x.athlete_id)
              from (select * from r where r.st = v_status order by r.full_name, r.athlete_id offset v_page * v_size limit v_size) x), '[]'::jsonb))
          into v_out;
      else
        with u as (
          select w.*, pg_catalog.to_char(w.origin_start at time zone v_zone, 'YYYY-MM') as month,
            pg_catalog.dense_rank() over (partition by w.athlete_id, pg_catalog.to_char(w.origin_start at time zone v_zone, 'YYYY-MM')
              order by w.origin_start, w.unit_id) as rk
          from private.genesis_ca_coach_weeks(v_coach, v_cut) w
          where w.week = substr(v_column, 2)::integer
        ),
        r as (
          select u.*, ap.user_id, ap.full_name, ap.b2c_plan,
            case v_measure
              when 'ACTIVITY' then case when not u.elapsed then 'FUTURE' when not u.in_force then 'OUT_OF_FORCE'
                when not u.observable then 'UNCOVERED' when u.active then 'ACTIVE' else 'INACTIVE' end
              when 'VIGENCY' then case when not u.vig_due then 'FUTURE' when u.vig is null then 'UNKNOWN' when u.vig then 'VIGENT' else 'NOT_VIGENT' end
              else case when not u.elapsed then 'FUTURE' when u.cont is null then 'UNKNOWN' when u.cont then 'CONTINUOUS' else 'BROKEN' end
            end as st
          from u join public.athletes_profile ap on ap.id = u.athlete_id and ap.coach_id = v_coach
          where u.rk = 1 and u.month = v_month
        )
        select pg_catalog.jsonb_build_object('scope', 'COACH', 'view', 'COHORT', 'month', v_month, 'column', v_column, 'measure', v_measure,
            'page', v_page, 'pageSize', v_size, 'total', (select count(*) from r),
            'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('athleteId', x.athlete_id, 'userId', x.user_id,
                'name', x.full_name, 'plan', x.b2c_plan, 'programStart', x.origin_start, 'status', x.st) order by x.full_name, x.athlete_id)
              from (select * from r order by r.full_name, r.athlete_id offset v_page * v_size limit v_size) x), '[]'::jsonb))
          into v_out;
      end if;
      return v_out;
    end if;
  end if;

  -- ============================================================================================ SUPER ADMIN
  if v_action = 'FUNNEL' then
    select pg_catalog.jsonb_build_object(
        'entries', count(*),
        'licenseUnknown', count(*) filter (where c.activation_at is null and c.status_now <> 'PENDING'),
        'license', count(*) filter (where c.activation_at is not null),
        'first', count(*) filter (where c.activation_at is not null and c.first_athlete_at is not null),
        'five', count(*) filter (where c.activation_at is not null and c.first_athlete_at is not null and c.fifth_athlete_at is not null),
        'fifteen', count(*) filter (where c.activation_at is not null and c.fifteenth_athlete_at is not null),
        'elite', count(*) filter (where c.plan = 'ELITE'))
      into v_cur
    from private.genesis_ca_admin_coaches(v_cut) c
    where c.registered_at > v_from and c.registered_at <= v_cut and (v_plan = 'ALL' or c.plan = v_plan);

    if v_days is not null then
      select pg_catalog.jsonb_build_object('entries', count(*),
          'licenseUnknown', count(*) filter (where c.activation_at is null and c.status_now <> 'PENDING'),
          'license', count(*) filter (where c.activation_at is not null),
          'first', count(*) filter (where c.activation_at is not null and c.first_athlete_at is not null),
          'five', count(*) filter (where c.activation_at is not null and c.first_athlete_at is not null and c.fifth_athlete_at is not null))
        into v_prev
      from private.genesis_ca_admin_coaches(v_prev_cut) c
      where c.registered_at > v_prev_from and c.registered_at <= v_prev_cut and (v_plan = 'ALL' or c.plan = v_plan);
      v_floor := greatest((v_cov ->> 'licenseEvents')::timestamptz, (v_cov ->> 'programs')::timestamptz);
      v_reason := case
        when v_floor is null or v_prev_from < v_floor then 'COVERAGE'
        when (v_cur ->> 'entries')::integer < (v_prm ->> 'min_sample')::integer
          or (v_prev ->> 'entries')::integer < (v_prm ->> 'min_sample')::integer then 'SAMPLE'
        else null end;
    else
      v_reason := 'ALL_RANGE';
    end if;

    return pg_catalog.jsonb_build_object(
      'scope', 'ADMIN', 'view', 'FUNNEL', 'rulesVersion', v_prm ->> 'rules_version', 'range', v_range, 'zone', v_zone, 'plan', v_plan,
      'planBasis', 'CURRENT', 'cut', v_cut,
      'window', pg_catalog.jsonb_build_object('from', case when v_days is null then null else v_from end, 'to', v_cut),
      'population', pg_catalog.jsonb_build_object('entries', (v_cur ->> 'entries')::integer, 'licenseUnknown', (v_cur ->> 'licenseUnknown')::integer),
      'stages', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('id', 'ENTRY', 'count', (v_cur ->> 'entries')::integer, 'eligible', (v_cur ->> 'entries')::integer,
          'unknown', 0, 'rateGlobal', null, 'rateStep', null),
        pg_catalog.jsonb_build_object('id', 'LICENSE', 'count', (v_cur ->> 'license')::integer,
          'eligible', (v_cur ->> 'entries')::integer - (v_cur ->> 'licenseUnknown')::integer, 'unknown', (v_cur ->> 'licenseUnknown')::integer,
          'rateGlobal', case when (v_cur ->> 'licenseUnknown')::integer = 0 then private.genesis_ca_rate((v_cur ->> 'license')::bigint, (v_cur ->> 'entries')::bigint) end,
          'rateStep', private.genesis_ca_rate((v_cur ->> 'license')::bigint, (v_cur ->> 'entries')::bigint - (v_cur ->> 'licenseUnknown')::bigint)),
        pg_catalog.jsonb_build_object('id', 'FIRST_ATHLETE', 'count', (v_cur ->> 'first')::integer, 'eligible', (v_cur ->> 'license')::integer, 'unknown', 0,
          'rateGlobal', case when (v_cur ->> 'licenseUnknown')::integer = 0 then private.genesis_ca_rate((v_cur ->> 'first')::bigint, (v_cur ->> 'entries')::bigint) end,
          'rateStep', private.genesis_ca_rate((v_cur ->> 'first')::bigint, (v_cur ->> 'license')::bigint)),
        pg_catalog.jsonb_build_object('id', 'TRACTION_5', 'count', (v_cur ->> 'five')::integer, 'eligible', (v_cur ->> 'first')::integer, 'unknown', 0,
          'rateGlobal', case when (v_cur ->> 'licenseUnknown')::integer = 0 then private.genesis_ca_rate((v_cur ->> 'five')::bigint, (v_cur ->> 'entries')::bigint) end,
          'rateStep', private.genesis_ca_rate((v_cur ->> 'five')::bigint, (v_cur ->> 'first')::bigint))),
      'indicators', pg_catalog.jsonb_build_object(
        'traction15', pg_catalog.jsonb_build_object('count', (v_cur ->> 'fifteen')::integer, 'eligible', (v_cur ->> 'license')::integer,
          'rate', private.genesis_ca_rate((v_cur ->> 'fifteen')::bigint, (v_cur ->> 'license')::bigint)),
        'elitePlan', pg_catalog.jsonb_build_object('count', (v_cur ->> 'elite')::integer, 'eligible', (v_cur ->> 'entries')::integer,
          'basis', 'CURRENT', 'rate', private.genesis_ca_rate((v_cur ->> 'elite')::bigint, (v_cur ->> 'entries')::bigint))),
      'comparison', case when v_reason is null then pg_catalog.jsonb_build_object('available', true,
          'window', pg_catalog.jsonb_build_object('from', v_prev_from, 'to', v_prev_cut), 'cut', v_prev_cut,
          'stages', pg_catalog.jsonb_build_array(
            pg_catalog.jsonb_build_object('id', 'ENTRY', 'count', (v_prev ->> 'entries')::integer),
            pg_catalog.jsonb_build_object('id', 'LICENSE', 'count', (v_prev ->> 'license')::integer,
              'rateStep', private.genesis_ca_rate((v_prev ->> 'license')::bigint, (v_prev ->> 'entries')::bigint - (v_prev ->> 'licenseUnknown')::bigint)),
            pg_catalog.jsonb_build_object('id', 'FIRST_ATHLETE', 'count', (v_prev ->> 'first')::integer,
              'rateStep', private.genesis_ca_rate((v_prev ->> 'first')::bigint, (v_prev ->> 'license')::bigint)),
            pg_catalog.jsonb_build_object('id', 'TRACTION_5', 'count', (v_prev ->> 'five')::integer,
              'rateStep', private.genesis_ca_rate((v_prev ->> 'five')::bigint, (v_prev ->> 'first')::bigint))))
        else pg_catalog.jsonb_build_object('available', false, 'reason', v_reason) end,
      'coverage', v_cov,
      'parameters', pg_catalog.jsonb_build_object('traction', v_prm -> 'traction', 'minSample', v_prm -> 'min_sample'));

  elsif v_action = 'COHORT' then
    with c as (
      select x.*, pg_catalog.to_char(x.registered_at at time zone v_zone, 'YYYY-MM') as month
      from private.genesis_ca_admin_coaches(v_cut) x
      where (v_plan = 'ALL' or x.plan = v_plan)
        and (v_days is null
          or x.registered_at >= pg_catalog.date_trunc('month', (v_cut - pg_catalog.make_interval(days => v_days)) at time zone v_zone) at time zone v_zone)
    ),
    months as (
      select m.month from (select distinct c.month from c) m order by m.month desc limit (v_prm ->> 'max_cohorts')::integer
    ),
    grid as (
      select c.*, k.k,
        c.registered_at + pg_catalog.make_interval(days => (v_prm ->> 'month_days')::integer * (k.k + 1)) as t_end,
        c.registered_at + pg_catalog.make_interval(days => (v_prm ->> 'month_days')::integer * k.k) as t_start
      from c cross join pg_catalog.generate_series(0, (v_prm ->> 'admin_months')::integer - 1) as k(k)
      where c.month in (select months.month from months)
    ),
    scored as (
      select g.*, g.t_end <= v_cut as due,
        -- Actividad operativa: ventana cubierta si empieza después del primer programa de la instancia.
        g.t_start >= (v_cov ->> 'programs')::timestamptz as observable,
        g.k = any (g.action_months) as active,
        -- Vigencia al cierre de Mk (estado a una fecha) según la secuencia de eventos aceptada.
        case
          when not g.history_known then null
          when g.activation_at is null or g.activation_at >= g.t_end then false
          else (select coalesce(max(s) filter (where s < g.t_end), '-infinity'::timestamptz) from unnest(g.suspended_at) s)
            <= (select coalesce(max(r) filter (where r < g.t_end), '-infinity'::timestamptz) from unnest(g.reactivated_at) r)
        end as vig,
        -- Continuidad: activa desde la activación hasta el cierre de Mk, sin suspensiones.
        case
          when not g.history_known then null
          when g.activation_at is null or g.activation_at >= g.t_end then false
          else not exists (select 1 from unnest(g.suspended_at) s where s >= g.activation_at and s < g.t_end)
        end as cont
      from grid g
    ),
    cells as (
      select s.month, 'M' || s.k as col, s.k,
        count(*) as units,
        count(*) filter (where s.due) as act_due, count(*) filter (where s.due and s.observable) as act_obs,
        count(*) filter (where s.due and s.observable and s.active) as act_yes,
        count(*) filter (where s.due and s.vig is not null) as vig_known, count(*) filter (where s.due and s.vig) as vig_yes,
        count(*) filter (where s.due and s.cont is not null) as cont_known, count(*) filter (where s.due and s.cont) as cont_yes
      from scored s group by s.month, s.k
    )
    select pg_catalog.jsonb_build_object(
        'scope', 'ADMIN', 'view', 'COHORT', 'rulesVersion', v_prm ->> 'rules_version', 'range', v_range, 'zone', v_zone, 'plan', v_plan,
        'planBasis', 'CURRENT', 'cut', v_cut,
        'columns', (select pg_catalog.jsonb_agg('M' || k order by k) from pg_catalog.generate_series(0, (v_prm ->> 'admin_months')::integer - 1) k),
        'monthDays', (v_prm ->> 'month_days')::integer,
        'cohorts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('month', mm.month,
            'units', (select count(*) from c where c.month = mm.month),
            'cells', (select pg_catalog.jsonb_object_agg(cl.col, pg_catalog.jsonb_build_object(
                'activity', pg_catalog.jsonb_build_object('state', private.genesis_ca_cell_state(cl.units, cl.act_due, cl.act_due, cl.act_obs),
                  'eligible', cl.act_due, 'observable', cl.act_obs, 'active', cl.act_yes, 'uncovered', cl.act_due - cl.act_obs,
                  'future', cl.units - cl.act_due, 'rate', private.genesis_ca_rate(cl.act_yes, cl.act_obs)),
                'vigency', pg_catalog.jsonb_build_object('state', private.genesis_ca_cell_state(cl.units, cl.act_due, cl.act_due, cl.vig_known),
                  'eligible', cl.act_due, 'known', cl.vig_known, 'vigent', cl.vig_yes, 'unknown', cl.act_due - cl.vig_known,
                  'future', cl.units - cl.act_due, 'rate', private.genesis_ca_rate(cl.vig_yes, cl.vig_known)),
                'continuity', pg_catalog.jsonb_build_object('state', private.genesis_ca_cell_state(cl.units, cl.act_due, cl.act_due, cl.cont_known),
                  'eligible', cl.act_due, 'known', cl.cont_known, 'continuous', cl.cont_yes, 'unknown', cl.act_due - cl.cont_known,
                  'future', cl.units - cl.act_due, 'rate', private.genesis_ca_rate(cl.cont_yes, cl.cont_known))))
              from cells cl where cl.month = mm.month)) order by mm.month desc)
          from months mm), '[]'::jsonb),
        'truncated', (select count(distinct c.month) from c) > (v_prm ->> 'max_cohorts')::integer,
        'coverage', v_cov,
        'parameters', pg_catalog.jsonb_build_object('monthDays', v_prm -> 'month_days', 'minSample', v_prm -> 'min_sample'))
      into v_out;
    return v_out;

  else -- DETAIL (Super Admin)
    if v_view = 'FUNNEL' then
      with r as (
        select c.*,
          case v_key
            when 'ENTRY' then 'REACHED'
            when 'LICENSE' then case when c.activation_at is not null then 'REACHED' when c.status_now <> 'PENDING' then 'UNKNOWN' else 'NOT_REACHED' end
            when 'FIRST_ATHLETE' then case when c.activation_at is null then null when c.first_athlete_at is not null then 'REACHED' else 'NOT_REACHED' end
            when 'TRACTION_5' then case when c.activation_at is null or c.first_athlete_at is null then null when c.fifth_athlete_at is not null then 'REACHED' else 'NOT_REACHED' end
            else case when c.activation_at is null then null when c.fifteenth_athlete_at is not null then 'REACHED' else 'NOT_REACHED' end
          end as st
        from private.genesis_ca_admin_coaches(v_cut) c
        where c.registered_at > v_from and c.registered_at <= v_cut and (v_plan = 'ALL' or c.plan = v_plan)
      )
      select pg_catalog.jsonb_build_object('scope', 'ADMIN', 'view', 'FUNNEL', 'stage', v_key, 'status', v_status, 'page', v_page,
          'pageSize', v_size, 'total', (select count(*) from r where r.st = v_status),
          'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('coachId', x.coach_id, 'userId', x.user_id,
              'name', x.full_name, 'plan', x.plan, 'registeredAt', x.registered_at, 'licenseAt', x.activation_at,
              'firstAthleteAt', x.first_athlete_at, 'fifthAthleteAt', x.fifth_athlete_at) order by x.full_name, x.coach_id)
            from (select * from r where r.st = v_status order by r.full_name, r.coach_id offset v_page * v_size limit v_size) x), '[]'::jsonb))
        into v_out;
    else
      with r as (
        select c.*,
          c.registered_at + pg_catalog.make_interval(days => (v_prm ->> 'month_days')::integer * (substr(v_column, 2)::integer + 1)) as t_end,
          c.registered_at + pg_catalog.make_interval(days => (v_prm ->> 'month_days')::integer * substr(v_column, 2)::integer) as t_start
        from private.genesis_ca_admin_coaches(v_cut) c
        where (v_plan = 'ALL' or c.plan = v_plan) and pg_catalog.to_char(c.registered_at at time zone v_zone, 'YYYY-MM') = v_month
      ),
      s as (
        select r.*,
          case v_measure
            when 'ACTIVITY' then case when r.t_end > v_cut then 'FUTURE' when r.t_start < (v_cov ->> 'programs')::timestamptz then 'UNCOVERED'
              when substr(v_column, 2)::integer = any (r.action_months) then 'ACTIVE' else 'INACTIVE' end
            when 'VIGENCY' then case when r.t_end > v_cut then 'FUTURE' when not r.history_known then 'UNKNOWN'
              when r.activation_at is null or r.activation_at >= r.t_end then 'NOT_VIGENT'
              when (select coalesce(max(x) filter (where x < r.t_end), '-infinity'::timestamptz) from unnest(r.suspended_at) x)
                <= (select coalesce(max(y) filter (where y < r.t_end), '-infinity'::timestamptz) from unnest(r.reactivated_at) y) then 'VIGENT'
              else 'NOT_VIGENT' end
            else case when r.t_end > v_cut then 'FUTURE' when not r.history_known then 'UNKNOWN'
              when r.activation_at is null or r.activation_at >= r.t_end then 'BROKEN'
              when exists (select 1 from unnest(r.suspended_at) x where x >= r.activation_at and x < r.t_end) then 'BROKEN'
              else 'CONTINUOUS' end
          end as st
        from r
      )
      select pg_catalog.jsonb_build_object('scope', 'ADMIN', 'view', 'COHORT', 'month', v_month, 'column', v_column, 'measure', v_measure,
          'page', v_page, 'pageSize', v_size, 'total', (select count(*) from s),
          'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('coachId', x.coach_id, 'userId', x.user_id,
              'name', x.full_name, 'plan', x.plan, 'registeredAt', x.registered_at, 'licenseAt', x.activation_at, 'status', x.st)
              order by x.full_name, x.coach_id)
            from (select * from s order by s.full_name, s.coach_id offset v_page * v_size limit v_size) x), '[]'::jsonb))
        into v_out;
    end if;
    return v_out;
  end if;
end;
$$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_ca_params() from public, anon, authenticated;
revoke all on function private.genesis_ca_coach_athletes(uuid, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_ca_coach_weeks(uuid, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_ca_admin_coaches(timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_ca_rate(bigint, bigint) from public, anon, authenticated;
revoke all on function private.genesis_ca_cell_state(bigint, bigint, bigint, bigint) from public, anon, authenticated;
revoke all on function public.genesis_commercial_analytics(text, jsonb) from public, anon;
grant execute on function public.genesis_commercial_analytics(text, jsonb) to authenticated;

comment on function public.genesis_commercial_analytics(text, jsonb) is
  'F7.2 diciembre: analítica comercial de solo lectura (FUNNEL, COHORT, DETAIL). Coach Élite: su cartera actual; Super Admin: '
  'coaches. Sin diarios, síntomas, fotos, Women''s ni chat. Contrato: docs/F7_2_METRICS_CONTRACT.md.';

do $assert$
begin
  if has_function_privilege('anon', 'public.genesis_commercial_analytics(text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_ca_coach_athletes(uuid,timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_ca_admin_coaches(timestamptz)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_commercial_analytics(text,jsonb)', 'execute') then
    raise exception 'GENESIS_F72_ASSERT';
  end if;
end
$assert$;

commit;
