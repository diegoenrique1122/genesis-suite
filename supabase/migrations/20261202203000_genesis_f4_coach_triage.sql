-- F4 · Decisiones de hoy y recordatorios de continuidad (lote de actualización de diciembre de 2026).
--
-- Qué añade (nada se edita de migraciones instaladas; sin cambios de datos):
--   · private.triage_decisions y private.triage_events: decisiones privadas por actor (aplazar, pedir información,
--     descartar, reabrir) con revisión esperada, e idempotencia por request_id. Nunca se copian textos de mensajes,
--     diarios ni datos de Women's Performance: solo claves, sellos y estados.
--   · Reglas puras con «ahora» explícito (solo en el esquema private; nunca se expone un parámetro público de «ahora»).
--   · Hechos agregados en servidor por coach (private.genesis_triage_cards): cuatro colas
--       CONTACT     (contacto y seguimiento inicial), REVIEWS (revisiones de trabajo),
--       CONTINUITY  (continuidad, vencimiento e hitos), RECORDS (registros y tendencias).
--   · public.genesis_coach_triage(action, payload): lectura paginada (≤ 25 tarjetas, contadores por cola y estado, cursor
--     estable) y mutaciones de estado de tarjeta. Nunca aprueba, rechaza, envía mensajes ni cambia prescripciones.
--   · public.genesis_athlete_reminders(action, payload): recordatorios propios del atleta (renovación, hito, retorno),
--     descartables e independientes del estado del coach.
--   · public.genesis_referred_coaches(): lector canónico (F0) de la capacidad de los coaches referidos; las columnas
--     heredadas max_clients_limit y active_clients_count quedan marcadas como LEGACY (sin borrado ni relleno).
--   · Índices parciales para que la lectura no recorra el historial completo del chat ni de los eventos F3.
--
-- Cálculo en apertura/refresco: no hay cron. La lectura NO materializa nada (ni contextos F3, ni avisos, ni filas de estado).
begin;

-- --------------------------------------------------------------------------------------------- 0. comprobación previa
do $preflight$
begin
  if to_regprocedure('public.genesis_discipline(text,uuid,date,jsonb)') is null then
    raise exception 'GENESIS_F4_PREFLIGHT_F3_MISSING';
  end if;
  if not exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'save_daily_discipline_checkin'
        and p.prosrc like '%GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED%') then
    raise exception 'GENESIS_F4_PREFLIGHT_F31_MISSING';
  end if;
  if to_regprocedure('public.genesis_coach_triage(text,jsonb)') is not null then
    raise exception 'GENESIS_F4_PREFLIGHT_ALREADY_APPLIED';
  end if;
  -- Una reversión con datos conserva las dos tablas (inertes): se reutilizan si las dos existen; nunca una sola.
  if (to_regclass('private.triage_decisions') is null) <> (to_regclass('private.triage_events') is null) then
    raise exception 'GENESIS_F4_PREFLIGHT_PARTIAL_TABLES';
  end if;
  if to_regprocedure('private.genesis_coach_active_athlete_count(uuid,uuid)') is null
     or to_regprocedure('private.genesis_coach_plan_athlete_cap(text)') is null then
    raise exception 'GENESIS_F4_PREFLIGHT_F0_CAPACITY_MISSING';
  end if;
end
$preflight$;

-- Huella de datos antes de la migración: debe ser idéntica al final (la migración no cambia datos existentes).
create temporary table f4_data_before on commit drop as
select (select count(*) from public.athletes_profile) as athletes, (select count(*) from public.coaches_profile) as coaches,
  (select count(*) from public.athlete_programs) as programs, (select count(*) from public.chat_messages) as messages,
  (select count(*) from public.system_notifications) as notifications, (select count(*) from public.daily_logs) as logs,
  (select count(*) from private.nutrition_proposals) as proposals,
  pg_catalog.md5('') as triage_kept,
  (select pg_catalog.md5(coalesce(pg_catalog.string_agg(cp.id::text || ':' || coalesce(cp.max_clients_limit::text, '-') || ':'
      || coalesce(cp.active_clients_count::text, '-'), ',' order by cp.id), '')) from public.coaches_profile cp) as legacy_capacity;
-- Decisiones conservadas por una reversión anterior (si las hay): deben quedar intactas.
do $kept$
begin
  if to_regclass('private.triage_decisions') is not null then
    execute $q$update f4_data_before set triage_kept = (select pg_catalog.md5(coalesce(pg_catalog.string_agg(to_jsonb(d)::text,
      ',' order by to_jsonb(d)::text), '')) from private.triage_decisions d)$q$;
  end if;
end
$kept$;

-- --------------------------------------------------------------------------------------------- 1. estado de tarjetas
-- Una fila por actor y tarjeta. OPEN es la ausencia de decisión vigente: también lo es una fila cuyo sello ya no coincide
-- con el hecho (hubo un cambio) o cuyo aplazamiento venció. La decisión es privada del actor: una reasignación no la
-- transfiere al nuevo coach (otro actor) y el atleta tiene las suyas.
create table if not exists private.triage_decisions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.users_master(id) on delete cascade,
  actor_role text not null check (actor_role in ('COACH', 'ATHLETE')),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  card_key text not null check (pg_catalog.char_length(card_key) between 3 and 200 and card_key ~ '^[a-z_]+(:[0-9A-Za-z._-]+){1,4}$'),
  category text not null check (category in ('CHAT', 'WOMENS', 'INACTIVITY', 'PROPOSAL', 'ROUTINE', 'GOAL_CHANGE',
    'REASSESSMENT', 'GOAL_AMBIGUOUS', 'RENEWAL', 'EXPIRED', 'MILESTONE', 'NUTRITION_END', 'COVERAGE', 'RETURN')),
  fact_stamp text not null check (pg_catalog.char_length(fact_stamp) between 1 and 200),
  state text not null check (state in ('OPEN', 'SNOOZED', 'INFO_REQUESTED', 'DISMISSED')),
  reason text check (reason is null or reason in ('HANDLED', 'NOT_RELEVANT', 'ACKNOWLEDGED', 'CONGRATULATED',
    'INFO_REQUESTED', 'RENEWAL_COORDINATION')),
  snooze_until timestamptz,
  revision integer not null default 1 check (revision between 1 and 1000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint triage_decisions_actor_card_key unique (actor_id, card_key),
  constraint triage_decisions_snooze_chk check ((state = 'SNOOZED') = (snooze_until is not null))
);
create index if not exists triage_decisions_athlete_idx on private.triage_decisions (athlete_id);

-- Registro de mutaciones (idempotencia por request_id y auditoría mínima, sin contenido de mensajes).
create table if not exists private.triage_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  actor_id uuid not null references public.users_master(id) on delete cascade,
  actor_role text not null check (actor_role in ('COACH', 'ATHLETE')),
  action text not null check (action in ('SNOOZE', 'DISMISS', 'REQUEST_INFO', 'REOPEN', 'BATCH')),
  athlete_id uuid references public.athletes_profile(id) on delete cascade,
  card_key text,
  fingerprint text not null check (pg_catalog.char_length(fingerprint) = 32),
  result jsonb not null check (jsonb_typeof(result) = 'object' and pg_catalog.pg_column_size(result) <= 32768),
  created_at timestamptz not null default now()
);
create index if not exists triage_events_actor_idx on private.triage_events (actor_id, created_at desc);
create index if not exists triage_events_athlete_idx on private.triage_events (athlete_id) where athlete_id is not null;

alter table private.triage_decisions enable row level security;
alter table private.triage_events enable row level security;
revoke all on table private.triage_decisions from public, anon, authenticated, service_role;
revoke all on table private.triage_events from public, anon, authenticated, service_role;

-- Índices de lectura (medidos con 105 y 149 atletas: sin ellos la lectura recorre todo el historial del par o del atleta).
create index chat_messages_private_pair_idx on public.chat_messages (sender_id, recipient_id, created_at desc)
  where channel_type = 'PRIVATE';
create index discipline_day_events_record_idx on private.discipline_day_events (athlete_id, created_at desc)
  where action in ('DECLARE_MEAL', 'DECLARE_TRAINING');

-- --------------------------------------------------------------------------------------------- 2. parámetros y reglas
-- Parámetros versionados. Cambiar un umbral exige una migración nueva con otra versión de reglas.
create or replace function private.genesis_triage_params()
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select pg_catalog.jsonb_build_object(
    'rules_version', 'f4-triage-1',
    'inactivity_hours', 72,
    'startup_days', 14,
    'renewal_long_min_days', 70,
    'renewal_long_lead_days', 14,
    'renewal_short_fraction', 0.8,
    'expired_window_days', 14,
    'milestone_days', pg_catalog.jsonb_build_array(28, 56),
    'milestone_window_days', 14,
    'coverage_rule', 'f4-coverage-drop-1',
    'coverage_drop_points', 20,
    'coverage_min_planned', 5,
    'nutrition_end_lead_days', 14,
    'expectation_lookback_days', 60,
    'page_size', 25,
    'snooze_days', pg_catalog.jsonb_build_array(1, 3, 7),
    'time_zone_fallback', 'UTC');
$$;

-- Zona operativa de varios atletas a la vez, con el MISMO orden y la MISMA validación que F3
-- (private.genesis_discipline_zone sin fecha ni dispositivo: plan nutricional → calendario → último registro F3); sin
-- ninguna válida, UTC. Una sola lectura de pg_timezone_names por llamada (F3 la recorre en cada validación).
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

create or replace function private.genesis_triage_zone(p_athlete uuid)
returns text
language sql
stable
set search_path to ''
as $$
  select coalesce((select z.zone from private.genesis_triage_zones(array[p_athlete]) z),
    private.genesis_triage_params() ->> 'time_zone_fallback');
$$;

-- Día del programa en una zona: Día 1 = fecha local de inicio. Antes del inicio devuelve ≤ 0.
create or replace function private.genesis_triage_program_day(p_starts_at timestamptz, p_zone text, p_now timestamptz)
returns integer
language sql
stable
set search_path to ''
as $$
  select ((p_now at time zone p_zone)::date - (p_starts_at at time zone p_zone)::date) + 1;
$$;

-- Inicio de la ventana de renovación, como instante exacto en segundos (independiente de la zona de la sesión): programas de ≥ 10 semanas efectivas
-- (fin − inicio ≥ 70 días) → fin − 14 días; más cortos → inicio + 80 % de la duración efectiva. La pausa no mueve fechas.
create or replace function private.genesis_triage_renewal_from(p_starts_at timestamptz, p_ends_at timestamptz)
returns timestamptz
language sql
immutable
set search_path to ''
as $$
  select case
    when p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then null
    when extract(epoch from p_ends_at) - extract(epoch from p_starts_at)
        >= (private.genesis_triage_params() ->> 'renewal_long_min_days')::numeric * 86400
      then pg_catalog.to_timestamp((extract(epoch from p_ends_at)
        - (private.genesis_triage_params() ->> 'renewal_long_lead_days')::numeric * 86400)::double precision)
    else pg_catalog.to_timestamp((extract(epoch from p_starts_at) + (extract(epoch from p_ends_at) - extract(epoch from p_starts_at))
        * (private.genesis_triage_params() ->> 'renewal_short_fraction')::numeric)::double precision)
  end;
$$;

-- Hito vigente: el mayor de 28/56 días COMPLETOS (fecha local de hoy − fecha local de inicio) que la duración del programa
-- permite (duración en días > hito) y que sigue dentro de su ventana de 14 días. NULL si no hay ninguno.
create or replace function private.genesis_triage_milestone(p_starts_at timestamptz, p_ends_at timestamptz, p_zone text,
  p_now timestamptz)
returns integer
language sql
stable
set search_path to ''
as $$
  select max(m.days)
  from (select (p_now at time zone p_zone)::date - (p_starts_at at time zone p_zone)::date as complete_days,
      (p_ends_at at time zone p_zone)::date - (p_starts_at at time zone p_zone)::date as duration_days,
      private.genesis_triage_params() as prm) d
  cross join lateral (select v::integer as days from pg_catalog.jsonb_array_elements_text(d.prm -> 'milestone_days') v) m
  where p_now >= p_starts_at and p_now < p_ends_at
    and d.complete_days >= m.days
    and d.duration_days > m.days
    and d.complete_days - m.days < (d.prm ->> 'milestone_window_days')::integer;
$$;

-- Inactividad: ≥ 72 h exactas entre el ancla (último registro elegible o inicio efectivo) y el instante del servidor.
create or replace function private.genesis_triage_inactive(p_anchor timestamptz, p_now timestamptz)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select p_anchor is not null and p_now - p_anchor
    >= pg_catalog.make_interval(hours => (private.genesis_triage_params() ->> 'inactivity_hours')::integer);
$$;

-- Caída de cobertura entre dos semanas completas consecutivas, ambas evaluables (≥ 5 previstos cada una): la cobertura de
-- la última cae ≥ 20 puntos porcentuales. Aritmética entera exacta (sin redondeos).
create or replace function private.genesis_triage_coverage_drop(p_prev_planned integer, p_prev_registered integer,
  p_last_planned integer, p_last_registered integer)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select coalesce(p_prev_planned >= (private.genesis_triage_params() ->> 'coverage_min_planned')::integer
    and p_last_planned >= (private.genesis_triage_params() ->> 'coverage_min_planned')::integer
    and (p_prev_registered::bigint * p_last_planned - p_last_registered::bigint * p_prev_planned) * 100
      >= (private.genesis_triage_params() ->> 'coverage_drop_points')::bigint * p_prev_planned * p_last_planned, false);
$$;

-- --------------------------------------------------------------------------------------------- 3. hechos por atleta
-- Cobertura F3 por día CERRADO, idéntica a buildDayView/scopeMetrics (src/utils/disciplineToday.js) sobre los mismos hechos
-- que devuelve RANGE: solo cuentan los días con planificación conocida; LEGACY, desconocidos y no aplicables no aportan
-- denominador. No captura contextos (la lectura no escribe).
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

-- Último programa del atleta (por creación; a igualdad, el de inicio más tardío, uno pendiente de activación primero, y el
-- id). Las reglas de continuidad solo miran el último: si es posterior a otro, el anterior quedó renovado o sustituido.
create or replace function private.genesis_triage_latest_program(p_athlete uuid)
returns public.athlete_programs
language sql
stable
set search_path to ''
as $$
  select p.* from public.athlete_programs p where p.athlete_id = p_athlete
  order by p.created_at desc, coalesce(p.starts_at, 'infinity'::timestamptz) desc, p.id desc limit 1;
$$;

-- Inactividad de un atleta Élite con programa ACTIVO e iniciado. Registros elegibles: sesión de Trainer Pro (completed_at lo
-- fija el servidor) y declaración explícita de comida o de entrenamiento en F3 (DECLARE_MEAL / DECLARE_TRAINING con estado
-- REALIZADO, PARCIAL o NO_REALIZADO; created_at del servidor). No cuentan: foto sola, comida extra, abrir la app, lecturas,
-- contextos, calendario, hábitos ni tareas. Sin registros previos, el ancla es el inicio del programa.
-- Solo es evaluable si en los días cerrados del hueco había algo previsto: día de entrenamiento del calendario del coach o
-- plan nutricional en vigor. Un descanso explícito sin plan nutricional no alerta.
-- Devuelve {status: ACTIVE | INACTIVE | NOT_EVALUABLE | NOT_APPLICABLE, reason, anchor, ...}.
create or replace function private.genesis_triage_inactivity(p_athlete uuid, p_zone text, p_now timestamptz)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_plan text;
  v_program public.athlete_programs;
  v_last_session timestamptz;
  v_last_declaration timestamptz;
  v_anchor timestamptz;
  v_kind text;
  v_today date;
  v_from date;
  v_training boolean := false;
  v_nutrition boolean := false;
  v_day integer;
begin
  select upper(pg_catalog.btrim(coalesce(ap.b2c_plan, ''))) into v_plan from public.athletes_profile ap where ap.id = p_athlete;
  v_program := private.genesis_triage_latest_program(p_athlete);
  if v_program.id is null or v_program.status not in ('ACTIVE', 'PAUSED') or v_program.starts_at > p_now
     or v_program.ends_at <= p_now then
    return pg_catalog.jsonb_build_object('status', 'NOT_APPLICABLE', 'reason', 'NO_ACTIVE_PROGRAM');
  end if;
  if v_program.status = 'PAUSED' then
    return pg_catalog.jsonb_build_object('status', 'NOT_APPLICABLE', 'reason', 'PAUSED', 'program_id', v_program.id);
  end if;
  if v_plan <> 'ELITE' then
    return pg_catalog.jsonb_build_object('status', 'NOT_EVALUABLE', 'reason', 'NO_AUTHORIZED_CADENCE', 'program_id', v_program.id);
  end if;

  select max(s.completed_at) into v_last_session from public.athlete_training_sessions s
  where s.athlete_id = p_athlete and s.completed_at <= p_now;
  select max(e.created_at) into v_last_declaration from private.discipline_day_events e
  where e.athlete_id = p_athlete and e.action in ('DECLARE_MEAL', 'DECLARE_TRAINING') and e.actor_role = 'ATHLETE'
    and e.after ->> 'status' in ('REALIZADO', 'PARCIAL', 'NO_REALIZADO') and e.created_at <= p_now;
  v_anchor := greatest(v_program.starts_at, v_last_session, v_last_declaration);
  v_kind := case when v_anchor = v_last_session then 'TRAINER_PRO_SESSION'
    when v_anchor = v_last_declaration then 'F3_DECLARATION' else 'PROGRAM_START' end;
  v_day := private.genesis_triage_program_day(v_program.starts_at, p_zone, p_now);

  if not private.genesis_triage_inactive(v_anchor, p_now) then
    return pg_catalog.jsonb_build_object('status', 'ACTIVE', 'anchor', v_anchor, 'anchor_kind', v_kind,
      'program_id', v_program.id, 'program_day', v_day);
  end if;

  -- ¿Había algo previsto en los días CERRADOS del hueco? Si el ancla es un registro, su día ya tuvo registro: el hueco
  -- empieza al día siguiente. Si es el inicio del programa, el Día 1 ya cuenta.
  v_today := (p_now at time zone p_zone)::date;
  v_from := greatest((v_anchor at time zone p_zone)::date + case when v_kind = 'PROGRAM_START' then 0 else 1 end,
    v_today - (private.genesis_triage_params() ->> 'expectation_lookback_days')::integer);
  select exists (
    select 1 from public.athlete_nutrition_plans pl
    join public.athlete_nutrition_plan_versions v on v.id = pl.active_version_id and v.plan_id = pl.id
    where pl.athlete_id = p_athlete and pl.program_id = v_program.id and v.status = 'APPROVED'
      and (v.starts_on is null or v.starts_on <= (p_now at time zone v.time_zone)::date - 1)
      and (v.ends_on is null or v.ends_on >= v_from)
  ) into v_nutrition;
  if v_from <= v_today - 1 then
    select exists (
      select 1 from pg_catalog.generate_series(v_from::timestamp, (v_today - 1)::timestamp, interval '1 day') g
      where (private.genesis_discipline_day_type(p_athlete, g::date, null) ->> 'source') = 'SCHEDULE'
        and (private.genesis_discipline_day_type(p_athlete, g::date, null) ->> 'value') = 'TRAINING'
    ) into v_training;
  end if;
  if not v_nutrition and not v_training then
    return pg_catalog.jsonb_build_object('status', 'NOT_EVALUABLE', 'reason', 'NO_EXPECTED_ACTIVITY', 'anchor', v_anchor,
      'anchor_kind', v_kind, 'program_id', v_program.id, 'program_day', v_day);
  end if;
  return pg_catalog.jsonb_build_object('status', 'INACTIVE', 'anchor', v_anchor, 'anchor_kind', v_kind,
    'hours', floor(extract(epoch from (p_now - v_anchor)) / 3600)::integer,
    'last_training_at', v_last_session, 'last_declaration_at', v_last_declaration,
    'expected', pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'training_schedule', case when v_training then true end, 'nutrition_plan', case when v_nutrition then true end)),
    'program_id', v_program.id, 'program_day', v_day,
    'startup', v_day <= (private.genesis_triage_params() ->> 'startup_days')::integer,
    'zone', p_zone);
end;
$$;

-- Continuidad del último programa: ventana de renovación, vencimiento reciente o hito. Devuelve un objeto por hecho.
create or replace function private.genesis_triage_program_facts(p_athlete uuid, p_zone text, p_now timestamptz)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_program public.athlete_programs;
  v_prm jsonb := private.genesis_triage_params();
  v_today date := (p_now at time zone p_zone)::date;
  v_start date;
  v_end date;
  v_renewal_from timestamptz;
  v_milestone integer;
  v_out jsonb := '[]'::jsonb;
  v_sessions integer;
  v_record_days integer;
begin
  v_program := private.genesis_triage_latest_program(p_athlete);
  if v_program.id is null or v_program.starts_at is null or v_program.ends_at is null then
    return v_out;
  end if;
  v_start := (v_program.starts_at at time zone p_zone)::date;
  v_end := (v_program.ends_at at time zone p_zone)::date;

  if v_program.status in ('ACTIVE', 'PAUSED') and v_program.starts_at <= p_now and v_program.ends_at > p_now then
    v_renewal_from := private.genesis_triage_renewal_from(v_program.starts_at, v_program.ends_at);
    if p_now >= v_renewal_from then
      v_out := v_out || pg_catalog.jsonb_build_object('category', 'RENEWAL', 'program_id', v_program.id,
        'stamp', v_program.id::text || ':' || floor(extract(epoch from v_program.ends_at))::bigint,
        'occurred_at', v_renewal_from, 'program_status', v_program.status,
        'starts_on', v_start, 'ends_on', v_end, 'ends_at', v_program.ends_at, 'window_from', v_renewal_from,
        'window_from_on', (v_renewal_from at time zone p_zone)::date, 'remaining_days', v_end - v_today,
        'duration_days', v_end - v_start, 'long_program',
        extract(epoch from v_program.ends_at) - extract(epoch from v_program.starts_at)
          >= (v_prm ->> 'renewal_long_min_days')::numeric * 86400,
        'zone', p_zone);
    end if;
    if v_program.status = 'ACTIVE' then
      v_milestone := private.genesis_triage_milestone(v_program.starts_at, v_program.ends_at, p_zone, p_now);
      if v_milestone is not null then
        select count(*)::integer into v_sessions from public.athlete_training_sessions s
        where s.athlete_id = p_athlete and s.program_id = v_program.id and s.completed_at <= p_now;
        select count(*)::integer into v_record_days from (
          select s.local_date from public.athlete_training_sessions s
          where s.athlete_id = p_athlete and s.program_id = v_program.id and s.local_date between v_start and v_today
            and s.completed_at <= p_now
          union
          select e.local_date from private.discipline_day_events e
          where e.athlete_id = p_athlete and e.action in ('DECLARE_MEAL', 'DECLARE_TRAINING') and e.actor_role = 'ATHLETE'
            and e.after ->> 'status' in ('REALIZADO', 'PARCIAL', 'NO_REALIZADO')
            and e.local_date between v_start and v_today and e.created_at >= v_program.starts_at and e.created_at <= p_now
        ) x;
        v_out := v_out || pg_catalog.jsonb_build_object('category', 'MILESTONE', 'program_id', v_program.id,
          'milestone', v_milestone, 'stamp', v_program.id::text || ':' || v_milestone,
          'occurred_at', (v_start + v_milestone)::timestamp at time zone p_zone,
          'complete_days', v_today - v_start, 'starts_on', v_start, 'ends_on', v_end,
          'sessions_recorded', v_sessions, 'days_with_records', v_record_days, 'zone', p_zone);
      end if;
    end if;
  elsif (v_program.status = 'EXPIRED' or (v_program.status in ('ACTIVE', 'PAUSED') and v_program.ends_at <= p_now))
      and p_now < v_program.ends_at + pg_catalog.make_interval(hours => 24 * (v_prm ->> 'expired_window_days')::integer) then
    v_out := v_out || pg_catalog.jsonb_build_object('category', 'EXPIRED', 'program_id', v_program.id,
      'stamp', v_program.id::text || ':' || floor(extract(epoch from v_program.ends_at))::bigint,
      'occurred_at', v_program.ends_at, 'program_status', v_program.status, 'starts_on', v_start, 'ends_on', v_end,
      'ends_at', v_program.ends_at, 'days_since', v_today - v_end, 'window_days', (v_prm ->> 'expired_window_days')::integer,
      'zone', p_zone);
  end if;
  return v_out;
end;
$$;

-- Tendencia de cobertura F3 (Élite con programa ACTIVO): dos semanas ISO completas y consecutivas en la zona del atleta,
-- por ámbito (nutrición y entrenamiento por separado). Devuelve las caídas que cumplen la regla, con sus denominadores.
create or replace function private.genesis_triage_coverage_trend(p_athlete uuid, p_zone text, p_now timestamptz)
returns jsonb
language sql
stable
set search_path to ''
as $$
  with w as (
    select (p_now at time zone p_zone)::date as today,
      (p_now at time zone p_zone)::date - (extract(isodow from (p_now at time zone p_zone)::date)::integer - 1) as this_monday
  ), days as (
    select c.*, case when c.local_date >= w.this_monday - 7 then 'LAST' else 'PREV' end as week
    from w cross join lateral private.genesis_triage_coverage_days(p_athlete, w.this_monday - 14, w.this_monday - 1) c
  ), agg as (
    select s.scope,
      sum(case when d.week = 'PREV' then case s.scope when 'NUTRITION' then d.nutrition_planned else d.training_planned end else 0 end)::integer as prev_planned,
      sum(case when d.week = 'PREV' then case s.scope when 'NUTRITION' then d.nutrition_registered else d.training_registered end else 0 end)::integer as prev_registered,
      sum(case when d.week = 'LAST' then case s.scope when 'NUTRITION' then d.nutrition_planned else d.training_planned end else 0 end)::integer as last_planned,
      sum(case when d.week = 'LAST' then case s.scope when 'NUTRITION' then d.nutrition_registered else d.training_registered end else 0 end)::integer as last_registered,
      sum(case when (case s.scope when 'NUTRITION' then d.nutrition_planning else d.training_planning end) in ('UNKNOWN', 'DAY_TYPE_REQUIRED', 'LEGACY') then 1 else 0 end)::integer as unknown_days
    from days d cross join (values ('NUTRITION'), ('TRAINING')) s(scope)
    group by s.scope
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('scope', a.scope,
      'prev_week', w.this_monday - 14, 'last_week', w.this_monday - 7,
      'prev_planned', a.prev_planned, 'prev_registered', a.prev_registered,
      'last_planned', a.last_planned, 'last_registered', a.last_registered, 'unknown_days', a.unknown_days,
      'rule', private.genesis_triage_params() ->> 'coverage_rule', 'zone', p_zone) order by a.scope), '[]'::jsonb)
  from agg a cross join w
  where private.genesis_triage_coverage_drop(a.prev_planned, a.prev_registered, a.last_planned, a.last_registered);
$$;

-- --------------------------------------------------------------------------------------------- 4. tarjetas del coach
-- Todas las tarjetas de un coach (o de uno de sus atletas). Solo atletas asignados HOY al coach y con cuenta activa.
-- Capacidades por plan del coach (y del atleta): Élite todo; Evolución sin Disciplina ni Women's; Ignición sin acciones
-- nutricionales versionadas. Filas con queue = 'INFO' son resúmenes (seguimiento no evaluable), no tarjetas.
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
  )
  select c.card_key, c.athlete_id, a.user_id, a.name, a.plan, c.category, c.kind, c.queue, c.priority, c.fact_stamp,
    c.occurred_at, c.program_id, c.evidence
  from cards c join ath a on a.id = c.athlete_id;
$$;

-- Acciones que ofrece cada categoría (la interfaz no inventa otras). REVIEW abre el enlace; las de chat solo rellenan un
-- borrador editable: el envío exige confirmación explícita y lo revalida el propio chat.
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
    else '[]'
  end::jsonb;
$$;

-- Destino autorizado de cada tarjeta (la ficha y el chat revalidan permisos al abrirse).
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
      when p_category = 'ROUTINE' then 'training'
      when p_category in ('INACTIVITY', 'COVERAGE') then 'discipline'
      else 'overview' end, 'athlete_user_id', p_athlete_user)
  end;
$$;

-- --------------------------------------------------------------------------------------------- 5. RPC del coach
create or replace function public.genesis_coach_triage(p_action text, p_payload jsonb default '{}'::jsonb)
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
  v_coach uuid;
  v_plan text;
  v_queue text;
  v_state text;
  v_search text;
  v_pattern text;
  v_athlete uuid;
  v_limit integer;
  v_cursor jsonb;
  v_cur_priority integer;
  v_cur_at timestamptz;
  v_cur_key text;
  v_result jsonb;
  v_req uuid;
  v_fp text;
  v_event private.triage_events%rowtype;
  v_items jsonb;
  v_item jsonb;
  v_out jsonb := '[]'::jsonb;
  v_batch_action text;
begin
  if v_uid is null then
    raise exception 'GENESIS_TRIAGE_AUTH_REQUIRED' using errcode = '42501';
  end if;
  select cp.id, cp.b2b_plan into v_coach, v_plan
  from public.coaches_profile cp
  join public.users_master u on u.id = cp.user_id
  where cp.user_id = v_uid and u.role = 'COACH'::public.user_role and u.account_status = 'ACTIVE'::public.account_status;
  -- Super Admin, atletas y cuentas inactivas: sin bandeja (no se abre acceso privado nuevo).
  if v_coach is null or not private.genesis_requester_active() then
    raise exception 'GENESIS_TRIAGE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if jsonb_typeof(v_payload) <> 'object' or pg_catalog.pg_column_size(v_payload) > 16384 then
    raise exception 'GENESIS_TRIAGE_PAYLOAD_INVALID' using errcode = '22023';
  end if;

  -- ------------------------------------------------------------------------------------------ lectura
  if v_action = 'READ' then
    v_queue := nullif(upper(pg_catalog.btrim(coalesce(v_payload ->> 'queue', ''))), '');
    if v_queue is not null and v_queue not in ('CONTACT', 'REVIEWS', 'CONTINUITY', 'RECORDS') then
      raise exception 'GENESIS_TRIAGE_FILTER_INVALID' using errcode = '22023';
    end if;
    v_state := coalesce(nullif(upper(pg_catalog.btrim(coalesce(v_payload ->> 'state', ''))), ''), 'OPEN');
    if v_state not in ('OPEN', 'SNOOZED', 'INFO_REQUESTED', 'DISMISSED') then
      raise exception 'GENESIS_TRIAGE_FILTER_INVALID' using errcode = '22023';
    end if;
    v_search := nullif(pg_catalog.btrim(coalesce(v_payload ->> 'search', '')), '');
    if v_search is not null and pg_catalog.char_length(v_search) > 60 then
      raise exception 'GENESIS_TRIAGE_FILTER_INVALID' using errcode = '22023';
    end if;
    v_pattern := case when v_search is not null
      then '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
    -- Revalidación de un atleta concreto (p. ej. antes de enviar un mensaje preparado desde la bandeja). Solo filtra: un
    -- atleta ajeno no existe para este coach y devuelve una lectura vacía.
    begin
      v_athlete := nullif(pg_catalog.btrim(coalesce(v_payload ->> 'athlete_id', '')), '')::uuid;
    exception when others then
      raise exception 'GENESIS_TRIAGE_FILTER_INVALID' using errcode = '22023';
    end;
    begin
      v_limit := coalesce((v_payload ->> 'limit')::integer, 25);
    exception when others then
      raise exception 'GENESIS_TRIAGE_FILTER_INVALID' using errcode = '22023';
    end;
    if v_limit < 1 or v_limit > (private.genesis_triage_params() ->> 'page_size')::integer then
      raise exception 'GENESIS_TRIAGE_FILTER_INVALID' using errcode = '22023';
    end if;
    v_cursor := v_payload -> 'cursor';
    if v_cursor is not null and jsonb_typeof(v_cursor) <> 'null' then
      begin
        v_cur_priority := (v_cursor ->> 'priority')::integer;
        v_cur_at := coalesce((v_cursor ->> 'occurred_at')::timestamptz, 'infinity'::timestamptz);
        v_cur_key := v_cursor ->> 'key';
      exception when others then
        raise exception 'GENESIS_TRIAGE_CURSOR_INVALID' using errcode = '22023';
      end;
      if jsonb_typeof(v_cursor) <> 'object' or v_cur_priority is null or v_cur_key is null
         or pg_catalog.char_length(v_cur_key) > 200 then
        raise exception 'GENESIS_TRIAGE_CURSOR_INVALID' using errcode = '22023';
      end if;
    end if;

    with c as (
      select * from private.genesis_triage_cards(v_coach, v_uid, v_plan, v_now, v_athlete) x
      where v_pattern is null or x.athlete_name ilike v_pattern
    ), eff as (
      select c.*, coalesce(d.revision, 0) as revision, d.reason, d.updated_at as decided_at,
        case when d.id is null or d.fact_stamp <> c.fact_stamp or d.state = 'OPEN'
          or (d.state = 'SNOOZED' and d.snooze_until <= v_now) then 'OPEN' else d.state end as state,
        case when d.state = 'SNOOZED' and d.fact_stamp = c.fact_stamp and d.snooze_until > v_now then d.snooze_until end
          as snooze_until
      from c left join private.triage_decisions d on d.actor_id = v_uid and d.card_key = c.card_key
      where c.queue <> 'INFO'
    ), counts as (
      select q.queue, pg_catalog.jsonb_build_object(
        'OPEN', count(e.card_key) filter (where e.state = 'OPEN'),
        'SNOOZED', count(e.card_key) filter (where e.state = 'SNOOZED'),
        'INFO_REQUESTED', count(e.card_key) filter (where e.state = 'INFO_REQUESTED'),
        'DISMISSED', count(e.card_key) filter (where e.state = 'DISMISSED')) as n
      from (values ('CONTACT'), ('REVIEWS'), ('CONTINUITY'), ('RECORDS')) q(queue)
      left join eff e on e.queue = q.queue
      group by q.queue
    ), page as (
      select e.* from eff e
      where e.state = v_state and (v_queue is null or e.queue = v_queue)
        and (v_cur_key is null or (e.priority, coalesce(e.occurred_at, 'infinity'::timestamptz), e.card_key)
          > (v_cur_priority, v_cur_at, v_cur_key))
      order by e.priority, coalesce(e.occurred_at, 'infinity'::timestamptz), e.card_key
      limit v_limit + 1
    ), numbered as (
      select p.*, row_number() over (order by p.priority, coalesce(p.occurred_at, 'infinity'::timestamptz), p.card_key) as rn
      from page p
    )
    select pg_catalog.jsonb_build_object(
      'ok', true,
      'server_time', v_now,
      'computed', 'ON_READ',
      'rules_version', private.genesis_triage_params() ->> 'rules_version',
      'plan', v_plan,
      'filters', pg_catalog.jsonb_build_object('queue', v_queue, 'state', v_state, 'search', v_search, 'athlete_id', v_athlete,
        'limit', v_limit),
      'counts', (select pg_catalog.jsonb_object_agg(k.queue, k.n) from counts k),
      'totals', (select pg_catalog.jsonb_build_object(
        'OPEN', count(*) filter (where e.state = 'OPEN'), 'SNOOZED', count(*) filter (where e.state = 'SNOOZED'),
        'INFO_REQUESTED', count(*) filter (where e.state = 'INFO_REQUESTED'),
        'DISMISSED', count(*) filter (where e.state = 'DISMISSED')) from eff e),
      'not_evaluable', (select pg_catalog.jsonb_build_object('total', count(*),
          'reasons', coalesce((select pg_catalog.jsonb_object_agg(r.kind, r.n) from (select x.kind, count(*) as n from c x
            where x.queue = 'INFO' group by x.kind) r), '{}'::jsonb))
        from c where c.queue = 'INFO'),
      'cards', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
          'key', n.card_key, 'stamp', n.fact_stamp, 'revision', n.revision, 'state', n.state, 'reason',
          case when n.state <> 'OPEN' then n.reason end, 'snooze_until', n.snooze_until,
          'decided_at', case when n.state <> 'OPEN' then n.decided_at end,
          'queue', n.queue, 'category', n.category, 'kind', n.kind, 'priority', n.priority, 'occurred_at', n.occurred_at,
          'athlete', pg_catalog.jsonb_build_object('id', n.athlete_id, 'name', n.athlete_name, 'plan', n.athlete_plan),
          'program_id', n.program_id, 'evidence', n.evidence,
          'actions', private.genesis_triage_actions(n.category),
          'link', private.genesis_triage_link(n.category, n.athlete_id, n.athlete_user_id)))
        order by n.rn) from numbered n where n.rn <= v_limit), '[]'::jsonb),
      'next_cursor', (select pg_catalog.jsonb_build_object('priority', n.priority, 'occurred_at', n.occurred_at, 'key', n.card_key)
        from numbered n where n.rn = v_limit and exists (select 1 from numbered m where m.rn = v_limit + 1)),
      'page_size', (private.genesis_triage_params() ->> 'page_size')::integer)
    into v_result;
    return v_result;
  end if;

  -- ------------------------------------------------------------------------------------------ mutaciones
  if v_action not in ('SNOOZE', 'DISMISS', 'REQUEST_INFO', 'REOPEN', 'BATCH') then
    raise exception 'GENESIS_TRIAGE_ACTION_INVALID' using errcode = '22023';
  end if;
  begin
    v_req := (v_payload ->> 'request_id')::uuid;
  exception when others then
    raise exception 'GENESIS_TRIAGE_REQUEST_ID_REQUIRED' using errcode = '22023';
  end;
  if v_req is null then
    raise exception 'GENESIS_TRIAGE_REQUEST_ID_REQUIRED' using errcode = '22023';
  end if;
  v_fp := pg_catalog.md5(v_action || ':' || (v_payload - 'request_id')::text);
  -- Idempotencia: la misma petición repetida devuelve el mismo resultado; reutilizar el id para otra cosa es un error.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_triage_request:' || v_req::text, 0));
  select * into v_event from private.triage_events e where e.request_id = v_req;
  if found then
    if v_event.actor_id <> v_uid or v_event.fingerprint <> v_fp then
      raise exception 'GENESIS_TRIAGE_REQUEST_REUSED' using errcode = '22023';
    end if;
    return v_event.result || pg_catalog.jsonb_build_object('replayed', true);
  end if;

  if v_action = 'BATCH' then
    v_batch_action := upper(pg_catalog.btrim(coalesce(v_payload ->> 'action', '')));
    v_items := v_payload -> 'items';
    if v_batch_action not in ('SNOOZE', 'DISMISS') or jsonb_typeof(v_items) <> 'array'
       or jsonb_array_length(v_items) < 1 or jsonb_array_length(v_items) > 25 then
      raise exception 'GENESIS_TRIAGE_BATCH_INVALID' using errcode = '22023';
    end if;
    for v_item in select x from jsonb_array_elements(v_items) x loop
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'GENESIS_TRIAGE_BATCH_INVALID' using errcode = '22023';
      end if;
      v_out := v_out || private.genesis_triage_apply(v_uid, v_coach, v_plan, v_now, v_batch_action,
        v_item || pg_catalog.jsonb_build_object('days', v_payload -> 'days', 'reason', v_payload -> 'reason'), true);
    end loop;
    v_result := pg_catalog.jsonb_build_object('ok', true, 'replayed', false, 'action', 'BATCH', 'batch_action', v_batch_action,
      'items', v_out, 'server_time', v_now);
  else
    v_result := private.genesis_triage_apply(v_uid, v_coach, v_plan, v_now, v_action, v_payload, false)
      || pg_catalog.jsonb_build_object('replayed', false, 'action', v_action, 'server_time', v_now);
  end if;
  insert into private.triage_events (request_id, actor_id, actor_role, action, athlete_id, card_key, fingerprint, result)
  values (v_req, v_uid, 'COACH', v_action,
    case when v_action <> 'BATCH' then (v_result ->> 'athlete_id')::uuid end,
    case when v_action <> 'BATCH' then v_result ->> 'key' end, v_fp, v_result - 'replayed');
  return v_result;
end;
$$;

-- Aplica una decisión del coach sobre una tarjeta tras recalcular el hecho con los permisos de AHORA. No lanza errores por estado:
-- devuelve APPLIED, CONFLICT (revisión distinta), STALE (el hecho cambió: sello distinto), SOURCE_RESOLVED (la tarjeta ya
-- no existe o no es de este actor) o NOT_ALLOWED (acción no disponible para la categoría).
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
  if p_batch and v_card.category in ('CHAT', 'WOMENS') then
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

-- --------------------------------------------------------------------------------------------- 6. recordatorios del atleta
-- Hechos propios del atleta: ventana de renovación, hito vigente y, para Élite con un episodio de inactividad evaluable,
-- un recordatorio amable de retorno. Sin puntuaciones, sin promesas y sin cobros.
create or replace function private.genesis_athlete_reminder_cards(p_athlete uuid, p_now timestamptz)
returns table (key text, athlete_id uuid, category text, stamp text, occurred_at timestamptz, evidence jsonb)
language sql
stable
set search_path to ''
as $$
  with a as materialized (select p_athlete as id, private.genesis_triage_zone(p_athlete) as zone),
  pf as (select f.value as f from a cross join lateral pg_catalog.jsonb_array_elements(private.genesis_triage_program_facts(a.id, a.zone, p_now)) f),
  ia as (select private.genesis_triage_inactivity(a.id, a.zone, p_now) as f from a)
  select lower(pf.f ->> 'category') || ':' || (pf.f ->> 'program_id')
      || case when pf.f ->> 'category' = 'MILESTONE' then ':' || (pf.f ->> 'milestone') else '' end,
    p_athlete, pf.f ->> 'category', pf.f ->> 'stamp', (pf.f ->> 'occurred_at')::timestamptz,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('milestone', pf.f -> 'milestone',
      'complete_days', pf.f -> 'complete_days', 'sessions_recorded', pf.f -> 'sessions_recorded',
      'days_with_records', pf.f -> 'days_with_records', 'ends_on', pf.f -> 'ends_on', 'remaining_days', pf.f -> 'remaining_days',
      'program_status', pf.f -> 'program_status', 'zone', pf.f -> 'zone'))
  from pf where pf.f ->> 'category' in ('RENEWAL', 'MILESTONE')
  union all
  select 'return:' || p_athlete || ':' || floor(extract(epoch from (ia.f ->> 'anchor')::timestamptz) * 1000)::bigint, p_athlete,
    'RETURN', floor(extract(epoch from (ia.f ->> 'anchor')::timestamptz) * 1000)::bigint::text, (ia.f ->> 'anchor')::timestamptz,
    pg_catalog.jsonb_build_object('since', ia.f -> 'anchor')
  from ia where ia.f ->> 'status' = 'INACTIVE';
$$;

create or replace function public.genesis_athlete_reminders(p_action text, p_payload jsonb default '{}'::jsonb)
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
  v_athlete uuid;
  v_req uuid;
  v_fp text;
  v_event private.triage_events%rowtype;
  v_result jsonb;
  v_card record;
  v_dec private.triage_decisions%rowtype;
begin
  if v_uid is null then
    raise exception 'GENESIS_REMINDERS_AUTH_REQUIRED' using errcode = '42501';
  end if;
  select ap.id into v_athlete
  from public.athletes_profile ap
  join public.users_master u on u.id = ap.user_id
  where ap.user_id = v_uid and u.role::text = 'ATHLETE' and u.account_status::text = 'ACTIVE';
  if v_athlete is null or not private.genesis_requester_active() then
    raise exception 'GENESIS_REMINDERS_ACCESS_DENIED' using errcode = '42501';
  end if;
  if jsonb_typeof(v_payload) <> 'object' or pg_catalog.pg_column_size(v_payload) > 4096 then
    raise exception 'GENESIS_REMINDERS_PAYLOAD_INVALID' using errcode = '22023';
  end if;

  if v_action = 'READ' then
    return pg_catalog.jsonb_build_object('ok', true, 'server_time', v_now, 'computed', 'ON_READ',
      'reminders', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', r.key, 'category', r.category,
          'stamp', r.stamp, 'occurred_at', r.occurred_at, 'evidence', r.evidence)
          order by case r.category when 'RENEWAL' then 1 when 'MILESTONE' then 2 else 3 end, r.key)
        from private.genesis_athlete_reminder_cards(v_athlete, v_now) r
        left join private.triage_decisions d on d.actor_id = v_uid and d.card_key = r.key
        where d.id is null or d.fact_stamp <> r.stamp or d.state <> 'DISMISSED'), '[]'::jsonb));
  end if;

  if v_action <> 'DISMISS' then
    raise exception 'GENESIS_REMINDERS_ACTION_INVALID' using errcode = '22023';
  end if;
  begin
    v_req := (v_payload ->> 'request_id')::uuid;
  exception when others then
    raise exception 'GENESIS_REMINDERS_REQUEST_ID_REQUIRED' using errcode = '22023';
  end;
  if v_req is null or v_payload ->> 'key' is null or pg_catalog.char_length(v_payload ->> 'key') > 200 then
    raise exception 'GENESIS_REMINDERS_REQUEST_ID_REQUIRED' using errcode = '22023';
  end if;
  v_fp := pg_catalog.md5('DISMISS:' || (v_payload - 'request_id')::text);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_triage_request:' || v_req::text, 0));
  select * into v_event from private.triage_events e where e.request_id = v_req;
  if found then
    if v_event.actor_id <> v_uid or v_event.fingerprint <> v_fp then
      raise exception 'GENESIS_REMINDERS_REQUEST_REUSED' using errcode = '22023';
    end if;
    return v_event.result || pg_catalog.jsonb_build_object('replayed', true);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_triage_card:' || v_uid::text || ':'
    || (v_payload ->> 'key'), 0));
  select r.* into v_card from private.genesis_athlete_reminder_cards(v_athlete, v_now) r where r.key = v_payload ->> 'key';
  if not found then
    v_result := pg_catalog.jsonb_build_object('ok', false, 'status', 'SOURCE_RESOLVED', 'key', v_payload ->> 'key');
  else
    -- Descartar es idempotente: si ya está descartado con el mismo sello, no cambia nada.
    insert into private.triage_decisions as d (actor_id, actor_role, athlete_id, card_key, category, fact_stamp, state,
      reason, revision, updated_at)
    values (v_uid, 'ATHLETE', v_athlete, v_card.key, v_card.category, v_card.stamp, 'DISMISSED', 'HANDLED', 1, v_now)
    on conflict (actor_id, card_key) do update
      set fact_stamp = excluded.fact_stamp, state = excluded.state, reason = excluded.reason, snooze_until = null,
        revision = d.revision + 1, updated_at = excluded.updated_at
      where d.state <> 'DISMISSED' or d.fact_stamp <> excluded.fact_stamp
    returning * into v_dec;
    if v_dec.id is null then
      select * into v_dec from private.triage_decisions d where d.actor_id = v_uid and d.card_key = v_card.key;
      v_result := pg_catalog.jsonb_build_object('ok', true, 'status', 'ALREADY_DISMISSED', 'key', v_card.key,
        'revision', v_dec.revision);
    else
      v_result := pg_catalog.jsonb_build_object('ok', true, 'status', 'APPLIED', 'key', v_card.key, 'revision', v_dec.revision);
    end if;
  end if;
  insert into private.triage_events (request_id, actor_id, actor_role, action, athlete_id, card_key, fingerprint, result)
  values (v_req, v_uid, 'ATHLETE', 'DISMISS', v_athlete, v_payload ->> 'key', v_fp, v_result);
  return v_result || pg_catalog.jsonb_build_object('replayed', false, 'server_time', v_now);
end;
$$;

-- --------------------------------------------------------------------------------------------- 7. capacidad heredada
-- Lector canónico de los coaches referidos: el conteo de F0 (atletas con programa ACTIVO, PROGRAMADO o PAUSADO sin vencer y
-- cuenta activa) y el tope del plan (5/15/149). Sustituye la lectura de coaches_profile.active_clients_count.
create or replace function public.genesis_referred_coaches()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_coach uuid;
begin
  if auth.uid() is null then
    raise exception 'GENESIS_CAPACITY_AUTH_REQUIRED' using errcode = '42501';
  end if;
  select cp.id into v_coach
  from public.coaches_profile cp
  join public.users_master u on u.id = cp.user_id
  where cp.user_id = auth.uid() and u.role = 'COACH'::public.user_role and u.account_status = 'ACTIVE'::public.account_status;
  if v_coach is null then
    raise exception 'GENESIS_CAPACITY_COACH_REQUIRED' using errcode = '42501';
  end if;
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', cp.id, 'full_name', cp.full_name,
      'plan', cp.b2b_plan, 'created_at', cp.created_at,
      'active_athletes', private.genesis_coach_active_athlete_count(cp.id, null),
      'limit', private.genesis_coach_plan_athlete_cap(cp.b2b_plan)) order by cp.created_at desc, cp.id)
    from public.coaches_profile cp where cp.referred_by_coach_id = v_coach), '[]'::jsonb);
end;
$$;

comment on column public.coaches_profile.max_clients_limit is
  'LEGACY (F4): sin mantenimiento ni lectores. Capacidad canónica: private.genesis_coach_plan_athlete_cap (F0, 5/15/149).';
comment on column public.coaches_profile.active_clients_count is
  'LEGACY (F4): sin mantenimiento ni lectores. Conteo canónico: private.genesis_coach_active_athlete_count (F0).';

-- --------------------------------------------------------------------------------------------- 8. permisos
revoke all on function private.genesis_triage_params() from public, anon, authenticated;
revoke all on function private.genesis_triage_zones(uuid[]) from public, anon, authenticated;
revoke all on function private.genesis_triage_zone(uuid) from public, anon, authenticated;
revoke all on function private.genesis_triage_program_day(timestamptz, text, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_triage_renewal_from(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_triage_milestone(timestamptz, timestamptz, text, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_triage_inactive(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_triage_coverage_drop(integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function private.genesis_triage_coverage_days(uuid, date, date) from public, anon, authenticated;
revoke all on function private.genesis_triage_latest_program(uuid) from public, anon, authenticated;
revoke all on function private.genesis_triage_inactivity(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_triage_program_facts(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_triage_coverage_trend(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_triage_cards(uuid, uuid, text, timestamptz, uuid) from public, anon, authenticated;
revoke all on function private.genesis_triage_actions(text) from public, anon, authenticated;
revoke all on function private.genesis_triage_link(text, uuid, uuid) from public, anon, authenticated;
revoke all on function private.genesis_triage_apply(uuid, uuid, text, timestamptz, text, jsonb, boolean) from public, anon, authenticated;
revoke all on function private.genesis_athlete_reminder_cards(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.genesis_coach_triage(text, jsonb) from public, anon;
grant execute on function public.genesis_coach_triage(text, jsonb) to authenticated;
revoke all on function public.genesis_athlete_reminders(text, jsonb) from public, anon;
grant execute on function public.genesis_athlete_reminders(text, jsonb) to authenticated;
revoke all on function public.genesis_referred_coaches() from public, anon;
grant execute on function public.genesis_referred_coaches() to authenticated;

-- --------------------------------------------------------------------------------------------- 9. comprobación final
do $final$
declare
  v_before record;
begin
  select * into v_before from f4_data_before;
  if v_before.athletes <> (select count(*) from public.athletes_profile)
     or v_before.coaches <> (select count(*) from public.coaches_profile)
     or v_before.programs <> (select count(*) from public.athlete_programs)
     or v_before.messages <> (select count(*) from public.chat_messages)
     or v_before.notifications <> (select count(*) from public.system_notifications)
     or v_before.logs <> (select count(*) from public.daily_logs)
     or v_before.proposals <> (select count(*) from private.nutrition_proposals)
     or v_before.legacy_capacity <> (select pg_catalog.md5(coalesce(pg_catalog.string_agg(cp.id::text || ':'
          || coalesce(cp.max_clients_limit::text, '-') || ':' || coalesce(cp.active_clients_count::text, '-'), ',' order by cp.id), ''))
        from public.coaches_profile cp) then
    raise exception 'GENESIS_F4_DATA_CHANGED';
  end if;
  if v_before.triage_kept <> (select pg_catalog.md5(coalesce(pg_catalog.string_agg(to_jsonb(d)::text, ',' order by to_jsonb(d)::text), ''))
      from private.triage_decisions d) then
    raise exception 'GENESIS_F4_DATA_CHANGED';
  end if;
  if has_function_privilege('anon', 'public.genesis_coach_triage(text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.genesis_athlete_reminders(text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_triage_cards(uuid,uuid,text,timestamptz,uuid)', 'execute')
     or has_table_privilege('authenticated', 'private.triage_decisions', 'select') then
    raise exception 'GENESIS_F4_GRANTS_INVALID';
  end if;
end
$final$;

commit;
