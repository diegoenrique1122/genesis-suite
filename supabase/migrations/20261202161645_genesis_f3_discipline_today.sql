-- GENESIS OS — F3 (lote de actualización, dic 2026) · Disciplina «Hoy»: planificación, registros y seguimiento.
--
-- Qué añade (sin crear otra fuente diaria: el registro del día sigue siendo public.daily_logs):
--   1. private.discipline_training_schedules: calendario MÍNIMO y explícito de entreno/descanso por día de la semana, que
--      define el coach Élite asignado, con fecha de inicio (hoy o futura: nunca retroactivo), zona, autor y fecha. Solo se
--      añaden filas (traza). Sin patrón, la planificación es DESCONOCIDA: no se infiere de la rutina ni de «día 1».
--   2. private.discipline_day_contexts: lo PREVISTO para una fecha (tipo de día y su fuente, versión nutricional, variante,
--      comidas prescritas), capturado al leer o escribir el día ABIERTO y solo cuando cambia. Conserva los cambios de plan
--      durante el día y permite reconstruir el día después. No se rellena el pasado.
--   3. private.discipline_day_events: registro de cada escritura (antes/después, revisión, autor) y clave de idempotencia
--      (request_id único). Repetir una petición no duplica nada.
--   4. public.genesis_discipline(acción, atleta, fecha, datos): lectura del día y de un rango, y escrituras POR ÍTEM con
--      revisión esperada (conflicto visible), fecha local explícita (hoy o ayer en la zona del día) y vacío = NULL.
--      Permisos en servidor: atleta dueño con plan Élite; coach asignado con plan Élite (lectura y calendario); Super Admin
--      solo lectura; el resto, rechazado.
--   5. Guarda de compatibilidad en daily_logs: un registro F3 (schema_version 5) solo lo modifica el RPC de F3. El RPC
--      anterior (save_daily_discipline_checkin) sigue disponible para días sin registro F3 (regresión F2) y no se edita.
--   6. Fotos de comidas: política DELETE estrecha para que el atleta limpie SOLO un objeto propio de daily_meals subido hace
--      menos de 24 h y no referenciado por ningún registro, evento o resumen (subida fallida). Nunca evidencia histórica.
--
-- Qué NO cambia: ningún dato existente (comprobado al final), migraciones instaladas, Trainer Pro (solo se LEEN sesiones),
-- El Arquitecto (se reutiliza su resolutor: private.genesis_nutrition_read_weekly), Women's (no se lee), insignias.
-- Reversión: supabase/rollbacks/20261202161645_genesis_f3_discipline_today.revert.sql.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('private.genesis_nutrition_read_weekly(uuid,text)') is null
     or to_regprocedure('private.genesis_nutrition_effective_version_id(uuid,timestamp with time zone)') is null
     or to_regclass('private.nutrition_version_schedule') is null
     or to_regprocedure('private.genesis_nutrition_plan_time_zone(uuid)') is null
     or to_regprocedure('private.genesis_current_coach_is_elite()') is null
     or to_regclass('private.athlete_discipline_snapshots') is null
     or to_regprocedure('public.save_daily_discipline_checkin(jsonb)') is null
     or to_regclass('public.athlete_training_sessions') is null
     or to_regprocedure('private.athlete_id_from_evidence_object_name(text)') is null then
    raise exception 'GENESIS_F3_PREREQUISITES_MISSING';
  end if;
  if to_regprocedure('public.genesis_discipline(text,uuid,date,jsonb)') is not null then
    raise exception 'GENESIS_F3_ALREADY_APPLIED';
  end if;
  -- Una reversión con datos conserva las tablas de F3 (inertes): reaplicar las reutiliza sin tocar sus filas.
end
$preflight$;

-- Ningún dato existente puede cambiar al aplicar: foto de los registros diarios y del archivo de Disciplina.
create temp table f3_data_before on commit drop as
select
  (select count(*) from public.daily_logs) as logs,
  (select md5(coalesce(string_agg(id::text || ':' || coalesce(habits_data::text, '') || ':' || coalesce(compliance_score::text, ''), ',' order by id), '')) from public.daily_logs) as logs_hash,
  (select md5(coalesce(string_agg(athlete_id::text || ':' || payload::text, ',' order by athlete_id), '')) from private.athlete_discipline_snapshots) as snap_hash,
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select count(*) from storage.objects where bucket_id = 'athlete_evidence') as evidence_objects;
create temp table f3_kept_before on commit drop as
select
  coalesce((xpath('/row/n/text()', query_to_xml('select count(*) as n from private.discipline_training_schedules', false, true, '')))[1]::text::bigint, 0) as schedules,
  coalesce((xpath('/row/n/text()', query_to_xml('select count(*) as n from private.discipline_day_contexts', false, true, '')))[1]::text::bigint, 0) as contexts,
  coalesce((xpath('/row/n/text()', query_to_xml('select count(*) as n from private.discipline_day_events', false, true, '')))[1]::text::bigint, 0) as events
where to_regclass('private.discipline_day_events') is not null
union all
select 0, 0, 0 where to_regclass('private.discipline_day_events') is null;

-- ------------------------------------------------------------------------------------------------ tablas privadas
create table if not exists private.discipline_training_schedules (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  effective_from date not null,
  time_zone text not null check (pg_catalog.btrim(time_zone) <> '' and pg_catalog.length(time_zone) <= 100),
  training_days smallint[] not null default '{}',
  rest_days smallint[] not null default '{}',
  note text check (note is null or pg_catalog.length(note) <= 300),
  created_by uuid references public.users_master(id) on delete set null,
  created_by_role text not null check (created_by_role in ('COACH')),
  created_at timestamptz not null default clock_timestamp(),
  replaces uuid references private.discipline_training_schedules(id) on delete set null,
  constraint discipline_training_schedules_days_chk check (
    training_days <@ array[1,2,3,4,5,6,7]::smallint[]
    and rest_days <@ array[1,2,3,4,5,6,7]::smallint[]
    and not (training_days && rest_days)
    and cardinality(training_days) + cardinality(rest_days) between 1 and 7)
);
create index if not exists discipline_training_schedules_athlete_idx
  on private.discipline_training_schedules (athlete_id, effective_from desc, created_at desc);
create index if not exists discipline_training_schedules_created_by_idx
  on private.discipline_training_schedules (created_by) where created_by is not null;
create index if not exists discipline_training_schedules_replaces_idx
  on private.discipline_training_schedules (replaces) where replaces is not null;
comment on table private.discipline_training_schedules is
  'F3 · Calendario mínimo explícito: días de la semana de entreno y de descanso desde effective_from (zona time_zone). '
  'Solo se añaden filas; rige la de effective_from más reciente que ya empezó (y la más nueva si coinciden). Un día que '
  'no figura en ninguna lista queda con planificación desconocida.';

create table if not exists private.discipline_day_contexts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  local_date date not null,
  time_zone text not null,
  captured_at timestamptz not null default clock_timestamp(),
  captured_by uuid references public.users_master(id) on delete set null,
  day_type text check (day_type in ('TRAINING', 'REST')),
  day_type_source text not null check (day_type_source in ('SCHEDULE', 'ATHLETE_DECLARED', 'UNKNOWN')),
  schedule_id uuid references private.discipline_training_schedules(id) on delete set null,
  training_applicable boolean not null,
  nutrition jsonb not null check (jsonb_typeof(nutrition) = 'object'),
  fingerprint text not null
);
create index if not exists discipline_day_contexts_day_idx on private.discipline_day_contexts (athlete_id, local_date, captured_at desc);
create index if not exists discipline_day_contexts_captured_by_idx on private.discipline_day_contexts (captured_by) where captured_by is not null;
create index if not exists discipline_day_contexts_schedule_idx on private.discipline_day_contexts (schedule_id) where schedule_id is not null;
comment on table private.discipline_day_contexts is
  'F3 · Lo previsto para una fecha (tipo de día y fuente, versión y comidas resueltas por el resolutor de F2). Se captura '
  'para el día abierto cuando cambia; nunca se reconstruye el pasado con el plan de hoy.';

create table if not exists private.discipline_day_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  local_date date,
  action text not null,
  item_key text not null,
  actor_id uuid references public.users_master(id) on delete set null,
  actor_role text not null,
  item_revision integer not null,
  day_revision integer,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists discipline_day_events_day_idx on private.discipline_day_events (athlete_id, local_date, created_at);
create index if not exists discipline_day_events_actor_idx on private.discipline_day_events (actor_id) where actor_id is not null;
comment on table private.discipline_day_events is
  'F3 · Una fila por escritura aplicada de Disciplina (antes/después, revisión del ítem y del día, autor). request_id único '
  '= idempotencia: repetir la misma petición no vuelve a aplicarla.';

alter table private.discipline_training_schedules enable row level security;
alter table private.discipline_day_contexts enable row level security;
alter table private.discipline_day_events enable row level security;
revoke all on table private.discipline_training_schedules from public, anon, authenticated, service_role;
revoke all on table private.discipline_day_contexts from public, anon, authenticated, service_role;
revoke all on table private.discipline_day_events from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ auxiliares
-- Fecha local de un instante en una zona IANA (la usa también la suite para medianoche y horario de verano).
create or replace function private.genesis_discipline_local_date(p_zone text, p_at timestamptz)
returns date
language sql
stable
set search_path to ''
as $$
  select (p_at at time zone p_zone)::date;
$$;

create or replace function private.genesis_discipline_zone_valid(p_zone text)
returns boolean
language sql
stable
set search_path to ''
as $$
  select p_zone is not null and pg_catalog.length(p_zone) between 1 and 100
    and exists (select 1 from pg_catalog.pg_timezone_names tz where tz.name = p_zone);
$$;

-- Zona operativa del atleta, en este orden: la del registro del día (nunca se cambia después), la de su plan nutricional
-- (contrato de F2), la de su calendario, la de su último registro F3 y, solo si no hay ninguna, la del dispositivo enviada
-- de forma explícita. Devuelve {zone, source}; zone NULL si no hay ninguna válida.
create or replace function private.genesis_discipline_zone(p_athlete uuid, p_local_date date, p_device_zone text)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_user uuid;
  v_zone text;
begin
  select ap.user_id into v_user from public.athletes_profile ap where ap.id = p_athlete;
  if p_local_date is not null then
    select d.habits_data ->> 'time_zone' into v_zone from public.daily_logs d
    where d.user_id = v_user and d.log_date = p_local_date;
    if private.genesis_discipline_zone_valid(v_zone) then
      return jsonb_build_object('zone', v_zone, 'source', 'DAY_RECORD');
    end if;
  end if;
  v_zone := private.genesis_nutrition_plan_time_zone(p_athlete);
  if private.genesis_discipline_zone_valid(v_zone) then
    return jsonb_build_object('zone', v_zone, 'source', 'NUTRITION_PLAN');
  end if;
  select s.time_zone into v_zone from private.discipline_training_schedules s
  where s.athlete_id = p_athlete order by s.created_at desc limit 1;
  if private.genesis_discipline_zone_valid(v_zone) then
    return jsonb_build_object('zone', v_zone, 'source', 'TRAINING_SCHEDULE');
  end if;
  select d.habits_data ->> 'time_zone' into v_zone from public.daily_logs d
  where d.user_id = v_user and d.habits_data ->> 'schema_version' = '5'
  order by d.log_date desc limit 1;
  if private.genesis_discipline_zone_valid(v_zone) then
    return jsonb_build_object('zone', v_zone, 'source', 'DISCIPLINE_RECORD');
  end if;
  if private.genesis_discipline_zone_valid(p_device_zone) then
    return jsonb_build_object('zone', p_device_zone, 'source', 'DEVICE');
  end if;
  return jsonb_build_object('zone', null, 'source', 'UNKNOWN');
end;
$$;

-- Calendario que rige una fecha: effective_from más reciente que ya empezó; si coinciden, el más nuevo.
create or replace function private.genesis_discipline_schedule_for(p_athlete uuid, p_local_date date)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select to_jsonb(s) from private.discipline_training_schedules s
  where s.athlete_id = p_athlete and s.effective_from <= p_local_date
  order by s.effective_from desc, s.created_at desc
  limit 1;
$$;

-- Tipo de día de una fecha: calendario del coach; si el calendario no define ese día, la declaración del atleta guardada en
-- el registro del día; si no, desconocido. Una sesión registrada NUNCA cambia el tipo de día.
create or replace function private.genesis_discipline_day_type(p_athlete uuid, p_local_date date, p_record jsonb)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_schedule jsonb := private.genesis_discipline_schedule_for(p_athlete, p_local_date);
  v_dow smallint := extract(isodow from p_local_date)::smallint;
  v_declared text;
begin
  if v_schedule is not null then
    if v_dow = any (array(select jsonb_array_elements_text(v_schedule -> 'training_days')::smallint)) then
      return jsonb_build_object('value', 'TRAINING', 'source', 'SCHEDULE', 'schedule_id', v_schedule ->> 'id');
    elsif v_dow = any (array(select jsonb_array_elements_text(v_schedule -> 'rest_days')::smallint)) then
      return jsonb_build_object('value', 'REST', 'source', 'SCHEDULE', 'schedule_id', v_schedule ->> 'id');
    end if;
  end if;
  if coalesce(p_record ->> 'schema_version', '') = '5' then
    v_declared := p_record #>> '{day_type_declaration,value}';
    if v_declared in ('TRAINING', 'REST') then
      return jsonb_build_object('value', v_declared, 'source', 'ATHLETE_DECLARED', 'schedule_id', v_schedule ->> 'id');
    end if;
  end if;
  return jsonb_build_object('value', null, 'source', 'UNKNOWN', 'schedule_id', v_schedule ->> 'id');
end;
$$;

-- Programa del atleta que cubre una fecha para un ámbito (TRAINING o NUTRITION). Un programa cancelado o pendiente de
-- activación no cubre nada. No tener programa es una condición de elegibilidad, no un descanso.
create or replace function private.genesis_discipline_program_for(p_athlete uuid, p_scope text, p_local_date date)
returns uuid
language sql
stable
set search_path to ''
as $$
  select p.id from public.athlete_programs p
  where p.athlete_id = p_athlete
    and p.service_focus in (p_scope, 'BOTH')
    and coalesce(p.status, '') not in ('CANCELLED', 'PENDING_ACTIVATION')
    and p.starts_at is not null and p.ends_at is not null
    and p_local_date between (p.starts_at at time zone 'UTC')::date - 1 and (p.ends_at at time zone 'UTC')::date
  order by p.created_at desc
  limit 1;
$$;

-- Nutrición prevista para HOY con el resolutor de F2 (private.genesis_nutrition_read_weekly). Solo se usa el día abierto:
-- la lectura de F2 resuelve «ahora». Reglas:
--   · tipo de día conocido → variante TRAINING_DAY/REST_DAY o, si no existe, EVERY_DAY (precedencia de F2, sin mezclar);
--   · tipo desconocido y sin variantes para el día → EVERY_DAY (genérico);
--   · tipo desconocido y con variantes → DAY_TYPE_REQUIRED (se pide el dato; nunca comidas vacías como descanso);
--   · plan sin comidas ese día con el tipo resuelto → NO_MEALS (ausencia conocida);
--   · fecha del plan distinta de la fecha local del día (zonas en fechas distintas) → ZONE_DATE_MISMATCH (desconocido);
--   · error de lectura → READ_FAILED (nunca se oculta como «sin comidas»).
create or replace function private.genesis_discipline_nutrition_today(p_athlete uuid, p_local_date date, p_day_type text)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_program uuid := private.genesis_discipline_program_for(p_athlete, 'NUTRITION', p_local_date);
  v_base jsonb;
  v_read jsonb;
  v_version uuid;
  v_zone text;
  v_wd smallint;
  v_variants boolean;
  v_requested text;
  v_resolution text;
  v_meals jsonb;
begin
  if v_program is null then
    return jsonb_build_object('state', 'NOT_APPLICABLE');
  end if;
  begin
    v_base := private.genesis_nutrition_read_weekly(v_program, 'EVERY_DAY');
  exception when others then
    return jsonb_build_object('state', 'READ_FAILED', 'program_id', v_program, 'error', sqlerrm);
  end;
  if coalesce(v_base ->> 'state', '') not in ('EFFECTIVE', 'NO_MEALS_FOR_DAY') then
    return jsonb_build_object('state', coalesce(v_base ->> 'state', 'UNKNOWN'), 'program_id', v_program,
      'plan_id', v_base ->> 'plan_id', 'scheduled_version_id', v_base ->> 'scheduled_version_id',
      'scheduled_starts_on', v_base ->> 'scheduled_starts_on');
  end if;
  v_version := (v_base ->> 'selected_version_id')::uuid;
  v_zone := v_base ->> 'selected_time_zone';
  if private.genesis_discipline_local_date(v_zone, statement_timestamp()) <> p_local_date then
    return jsonb_build_object('state', 'ZONE_DATE_MISMATCH', 'program_id', v_program, 'version_id', v_version,
      'version_time_zone', v_zone, 'version_local_date', private.genesis_discipline_local_date(v_zone, statement_timestamp()));
  end if;
  v_wd := extract(isodow from p_local_date)::smallint;
  select exists (select 1 from public.athlete_nutrition_meals m
    where m.version_id = v_version and m.week_day in (v_wd, 0) and m.day_type in ('TRAINING_DAY', 'REST_DAY'))
    into v_variants;

  if p_day_type in ('TRAINING', 'REST') then
    v_requested := case p_day_type when 'TRAINING' then 'TRAINING_DAY' else 'REST_DAY' end;
    begin
      v_read := private.genesis_nutrition_read_weekly(v_program, v_requested);
    exception when others then
      return jsonb_build_object('state', 'READ_FAILED', 'program_id', v_program, 'error', sqlerrm);
    end;
  elsif v_variants then
    return jsonb_build_object('state', 'DAY_TYPE_REQUIRED', 'program_id', v_program, 'plan_id', v_base ->> 'plan_id',
      'version_id', v_version, 'version_number', (select v.version_number from public.athlete_nutrition_plan_versions v where v.id = v_version),
      'version_time_zone', v_zone, 'scheduled_version_id', v_base ->> 'scheduled_version_id',
      'scheduled_starts_on', v_base ->> 'scheduled_starts_on');
  else
    v_requested := 'EVERY_DAY';
    v_read := v_base;
  end if;

  if v_read ->> 'state' = 'NO_MEALS_FOR_DAY' then
    return jsonb_build_object('state', 'NO_MEALS', 'program_id', v_program, 'plan_id', v_read ->> 'plan_id',
      'version_id', v_version, 'version_number', (select v.version_number from public.athlete_nutrition_plan_versions v where v.id = v_version),
      'version_time_zone', v_zone, 'requested_day_type', v_requested,
      'scheduled_version_id', v_read ->> 'scheduled_version_id', 'scheduled_starts_on', v_read ->> 'scheduled_starts_on');
  end if;
  if v_read ->> 'state' <> 'EFFECTIVE' then
    return jsonb_build_object('state', coalesce(v_read ->> 'state', 'UNKNOWN'), 'program_id', v_program);
  end if;
  v_resolution := case when v_read #>> '{effective_plan,resolved_day_type}' = 'EVERY_DAY'
    then (case when v_requested = 'EVERY_DAY' then 'EVERY_DAY' else 'EVERY_DAY_FALLBACK' end) else 'VARIANT' end;
  select coalesce(jsonb_agg(jsonb_build_object('meal_id', m ->> 'id', 'meal_number', (m ->> 'meal_number')::integer,
      'title', m ->> 'title', 'local_time', m ->> 'local_time') order by (m ->> 'meal_number')::integer), '[]'::jsonb)
    into v_meals
  from jsonb_array_elements(v_read #> '{effective_plan,meals}') m;
  return jsonb_build_object('state', 'PLANNED', 'program_id', v_program, 'plan_id', v_read ->> 'plan_id',
    'version_id', v_read #>> '{effective_plan,version_id}',
    'version_number', (v_read #>> '{effective_plan,version_number}')::integer,
    'version_title', v_read #>> '{effective_plan,title}',
    'version_time_zone', v_zone,
    'version_local_date', v_read #>> '{effective_plan,local_date}',
    'resolved_week_day', (v_read #>> '{effective_plan,resolved_week_day}')::integer,
    'resolved_day_type', v_read #>> '{effective_plan,resolved_day_type}',
    'requested_day_type', v_requested,
    'resolution', v_resolution,
    'selected_from_schedule', v_read -> 'selected_from_schedule',
    'scheduled_version_id', v_read ->> 'scheduled_version_id',
    'scheduled_starts_on', v_read ->> 'scheduled_starts_on',
    'meals', v_meals);
end;
$$;

-- Captura (si cambió) y devuelve el contexto previsto más reciente de una fecha. Solo se captura el día ABIERTO (hoy en
-- la zona del día): el pasado nunca se reconstruye con el plan de hoy. Una lectura fallida no se guarda.
create or replace function private.genesis_discipline_capture_context(p_athlete uuid, p_local_date date, p_zone text,
  p_record jsonb, p_actor uuid)
returns jsonb
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_day_type jsonb;
  v_training boolean;
  v_nutrition jsonb;
  v_fp text;
  v_last_fp text;
begin
  if p_zone is not null and p_local_date = private.genesis_discipline_local_date(p_zone, statement_timestamp()) then
    -- Una sola captura a la vez por atleta y fecha (dos lecturas simultáneas no duplican el contexto).
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_discipline_ctx:' || p_athlete::text || ':' || p_local_date::text, 0));
    v_day_type := private.genesis_discipline_day_type(p_athlete, p_local_date, p_record);
    v_training := private.genesis_discipline_program_for(p_athlete, 'TRAINING', p_local_date) is not null;
    v_nutrition := private.genesis_discipline_nutrition_today(p_athlete, p_local_date, v_day_type ->> 'value');
    if v_nutrition ->> 'state' <> 'READ_FAILED' then
      v_fp := md5(jsonb_build_array(v_day_type ->> 'value', v_day_type ->> 'source', v_day_type ->> 'schedule_id',
        v_training, v_nutrition)::text);
      select c.fingerprint into v_last_fp from private.discipline_day_contexts c
      where c.athlete_id = p_athlete and c.local_date = p_local_date
      order by c.captured_at desc, c.id desc limit 1;
      if v_last_fp is null or v_last_fp is distinct from v_fp then
        insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_by, day_type,
          day_type_source, schedule_id, training_applicable, nutrition, fingerprint)
        values (p_athlete, p_local_date, p_zone, p_actor, v_day_type ->> 'value', v_day_type ->> 'source',
          (v_day_type ->> 'schedule_id')::uuid, v_training, v_nutrition, v_fp);
      end if;
    else
      return jsonb_build_object('read_failed', true, 'nutrition', v_nutrition, 'day_type', v_day_type,
        'training_applicable', v_training, 'latest', (select to_jsonb(c) - 'fingerprint' from private.discipline_day_contexts c
          where c.athlete_id = p_athlete and c.local_date = p_local_date order by c.captured_at desc, c.id desc limit 1));
    end if;
  end if;
  return jsonb_build_object('read_failed', false, 'latest', (select to_jsonb(c) - 'fingerprint'
    from private.discipline_day_contexts c where c.athlete_id = p_athlete and c.local_date = p_local_date
    order by c.captured_at desc, c.id desc limit 1));
end;
$$;

-- Registro F3 vacío para una fecha (schema_version 5). Si ya había un registro anterior a F3, se conserva TAL CUAL en
-- «legacy» (sus declaraciones siguen siendo declaraciones de su época, con su procedencia).
create or replace function private.genesis_discipline_new_record(p_local_date date, p_zone text, p_legacy jsonb)
returns jsonb
language sql
volatile
set search_path to ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'schema_version', 5, 'source', 'MANUAL_DISCIPLINE',
    'time_zone', coalesce(nullif(p_legacy ->> 'time_zone', ''), p_zone),
    'local_date', p_local_date, 'revision', 0, 'created_at', clock_timestamp(), 'last_updated', clock_timestamp(),
    'meals', '[]'::jsonb, 'extras', '[]'::jsonb,
    'legacy', p_legacy));
$$;

-- Número decimal opcional: NULL, vacío o JSON null = sin dato (nunca 0).
create or replace function private.genesis_discipline_optional_number(p_value jsonb, p_label text, p_min numeric,
  p_max numeric, p_integer boolean)
returns numeric
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_text text;
  v_number numeric;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return null; end if;
  if jsonb_typeof(p_value) not in ('number', 'string') then
    raise exception 'GENESIS_DISCIPLINE_INVALID_%', p_label;
  end if;
  v_text := pg_catalog.btrim(p_value #>> '{}');
  if v_text = '' then return null; end if;
  if (p_integer and v_text !~ '^[0-9]+$') or (not p_integer and v_text !~ '^[0-9]+([.][0-9]+)?$') then
    raise exception 'GENESIS_DISCIPLINE_INVALID_%', p_label;
  end if;
  v_number := v_text::numeric;
  if v_number < p_min or v_number > p_max then
    raise exception 'GENESIS_DISCIPLINE_RANGE_%', p_label;
  end if;
  return v_number;
end;
$$;

-- Foto de comida opcional: ruta propia bajo daily_meals y objeto existente (mismas reglas que antes de F3).
create or replace function private.genesis_discipline_photo(p_athlete uuid, p_path text)
returns text
language plpgsql
stable
set search_path to ''
as $$
declare
  v_path text := nullif(pg_catalog.btrim(coalesce(p_path, '')), '');
begin
  if v_path is null then return null; end if;
  if pg_catalog.length(v_path) > 1024 or v_path like '%://%' or v_path like '/%' or v_path like '%..%'
     or split_part(v_path, '/', 2) <> 'daily_meals' then
    raise exception 'GENESIS_DISCIPLINE_PHOTO_PATH_INVALID';
  end if;
  if private.athlete_id_from_evidence_object_name(v_path) is distinct from p_athlete then
    raise exception 'GENESIS_DISCIPLINE_PHOTO_OUT_OF_SCOPE';
  end if;
  if not exists (select 1 from storage.objects so where so.bucket_id = 'athlete_evidence' and so.name = v_path) then
    raise exception 'GENESIS_DISCIPLINE_PHOTO_NOT_FOUND';
  end if;
  return v_path;
end;
$$;

-- Ítem actual del registro por clave (comidas y extras viven en listas; el resto, en objetos).
create or replace function private.genesis_discipline_item(p_record jsonb, p_key text)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case
    when p_key like 'meal:%' then (select e from jsonb_array_elements(coalesce(p_record -> 'meals', '[]'::jsonb)) e where e ->> 'key' = p_key limit 1)
    when p_key like 'extra:%' then (select e from jsonb_array_elements(coalesce(p_record -> 'extras', '[]'::jsonb)) e where e ->> 'key' = p_key limit 1)
    when p_key = 'training' then p_record -> 'training_declaration'
    when p_key = 'habits' then p_record -> 'habits'
    when p_key = 'day_type' then p_record -> 'day_type_declaration'
  end;
$$;

-- Sustituye (o añade) un ítem de una lista por su clave, conservando el orden.
create or replace function private.genesis_discipline_put(p_list jsonb, p_item jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case
    when exists (select 1 from jsonb_array_elements(coalesce(p_list, '[]'::jsonb)) e where e ->> 'key' = p_item ->> 'key')
      then (select jsonb_agg(case when e ->> 'key' = p_item ->> 'key' then p_item else e end order by ord)
            from jsonb_array_elements(p_list) with ordinality t(e, ord))
    else coalesce(p_list, '[]'::jsonb) || jsonb_build_array(p_item)
  end;
$$;

-- Sesiones de Trainer Pro del atleta con esa fecha local registrada (todas: no se deduplican).
create or replace function private.genesis_discipline_sessions(p_athlete uuid, p_local_date date)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'program_id', s.program_id, 'routine_day', s.routine_day,
      'local_date', s.local_date, 'time_zone', s.time_zone, 'completed_at', s.completed_at,
      'workout_snapshot', s.workout_snapshot, 'performance_data', s.performance_data) order by s.completed_at, s.id), '[]'::jsonb)
  from public.athlete_training_sessions s
  where s.athlete_id = p_athlete and s.local_date = p_local_date;
$$;

-- ------------------------------------------------------------------------------------------------ RPC
create or replace function public.genesis_discipline(p_action text, p_athlete uuid default null, p_local_date date default null,
  p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_action text := upper(pg_catalog.btrim(coalesce(p_action, '')));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_athlete uuid;
  v_athlete_user uuid;
  v_plan text;
  v_eligible boolean;
  v_zone_info jsonb;
  v_zone text;
  v_today date;
  v_date date;
  v_days integer;
  v_row public.daily_logs%rowtype;
  v_record jsonb;
  v_ctx jsonb;
  v_result jsonb;
  v_req uuid;
  v_expected integer;
  v_key text;
  v_item jsonb;
  v_new_item jsonb;
  v_current_rev integer;
  v_event private.discipline_day_events%rowtype;
  v_now timestamptz := clock_timestamp();
  v_status text;
  v_meal jsonb;
  v_photo text;
  v_label text;
  v_note text;
  v_value text;
  v_list jsonb;
  v_schedule jsonb;
  v_training smallint[];
  v_rest smallint[];
  v_from date;
  v_sched_zone text;
  v_new_id uuid;
begin
  if v_uid is null then
    raise exception 'GENESIS_DISCIPLINE_AUTH_REQUIRED' using errcode = '42501';
  end if;
  select um.role::text into v_role from public.users_master um where um.id = v_uid and um.account_status::text = 'ACTIVE';
  if v_role is null or not private.genesis_requester_active() then
    raise exception 'GENESIS_DISCIPLINE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if jsonb_typeof(v_payload) <> 'object' or pg_column_size(v_payload) > 16384 then
    raise exception 'GENESIS_DISCIPLINE_PAYLOAD_INVALID';
  end if;

  -- Quién y sobre qué atleta. El atleta solo actúa sobre sí mismo y con plan Élite (Disciplina es un módulo Élite).
  if v_role = 'ATHLETE' then
    select ap.id, upper(pg_catalog.btrim(coalesce(ap.b2c_plan, ''))) into v_athlete, v_plan
    from public.athletes_profile ap where ap.user_id = v_uid;
    if v_athlete is null or (p_athlete is not null and p_athlete <> v_athlete) then
      raise exception 'GENESIS_DISCIPLINE_ACCESS_DENIED' using errcode = '42501';
    end if;
    if v_plan <> 'ELITE' then
      raise exception 'GENESIS_DISCIPLINE_NOT_ELIGIBLE' using errcode = '42501';
    end if;
  elsif v_role = 'COACH' then
    if p_athlete is null or not private.is_assigned_coach(p_athlete) or not private.genesis_current_coach_is_elite() then
      raise exception 'GENESIS_DISCIPLINE_ACCESS_DENIED' using errcode = '42501';
    end if;
    v_athlete := p_athlete;
  elsif v_role = 'SUPER_ADMIN' then
    if p_athlete is null or not exists (select 1 from public.athletes_profile ap where ap.id = p_athlete) then
      raise exception 'GENESIS_DISCIPLINE_ACCESS_DENIED' using errcode = '42501';
    end if;
    v_athlete := p_athlete;
  else
    raise exception 'GENESIS_DISCIPLINE_ACCESS_DENIED' using errcode = '42501';
  end if;
  select ap.user_id into v_athlete_user from public.athletes_profile ap where ap.id = v_athlete;

  if v_action in ('DECLARE_MEAL', 'LOG_EXTRA_MEAL', 'DECLARE_TRAINING', 'SAVE_HABITS', 'DECLARE_DAY_TYPE') and v_role <> 'ATHLETE' then
    raise exception 'GENESIS_DISCIPLINE_WRITE_FORBIDDEN' using errcode = '42501';
  end if;
  if v_action = 'SET_SCHEDULE' and v_role <> 'COACH' then
    raise exception 'GENESIS_DISCIPLINE_WRITE_FORBIDDEN' using errcode = '42501';
  end if;

  v_zone_info := private.genesis_discipline_zone(v_athlete, p_local_date,
    case when v_role = 'ATHLETE' then nullif(pg_catalog.btrim(coalesce(v_payload ->> 'device_time_zone', '')), '') end);
  v_zone := v_zone_info ->> 'zone';
  -- «Hoy» con el mismo instante que la captura del contexto (inicio de la sentencia): ambos ven la misma fecha.
  v_today := case when v_zone is not null then private.genesis_discipline_local_date(v_zone, statement_timestamp()) end;

  -- ---------------------------------------------------------------------------------------- lecturas
  if v_action = 'READ' then
    v_date := coalesce(p_local_date, v_today);
    if v_date is null then
      return jsonb_build_object('athlete_id', v_athlete, 'actor_role', v_role, 'time_zone', null,
        'time_zone_source', 'UNKNOWN', 'today', null, 'local_date', null, 'server_time', v_now);
    end if;
    select * into v_row from public.daily_logs d where d.user_id = v_athlete_user and d.log_date = v_date;
    v_record := v_row.habits_data;
    v_ctx := private.genesis_discipline_capture_context(v_athlete, v_date, v_zone, v_record, v_uid);
    return jsonb_build_object(
      'athlete_id', v_athlete, 'actor_role', v_role,
      'can_write', v_role = 'ATHLETE' and v_date between v_today - 1 and v_today,
      'time_zone', v_zone, 'time_zone_source', v_zone_info ->> 'source', 'today', v_today, 'local_date', v_date,
      'day_status', case when v_date > v_today then 'FUTURE' when v_date = v_today then 'OPEN' else 'CLOSED' end,
      'record', v_record, 'record_created_at', v_row.created_at,
      'context', v_ctx -> 'latest', 'context_read_failed', (v_ctx ->> 'read_failed')::boolean,
      'live_nutrition', case when (v_ctx ->> 'read_failed')::boolean then v_ctx -> 'nutrition' end,
      'contexts', (select coalesce(jsonb_agg(to_jsonb(c) - 'fingerprint' order by c.captured_at, c.id), '[]'::jsonb)
        from private.discipline_day_contexts c where c.athlete_id = v_athlete and c.local_date = v_date),
      'day_type', private.genesis_discipline_day_type(v_athlete, v_date, v_record),
      'schedule', case when v_role = 'ATHLETE' then private.genesis_discipline_schedule_for(v_athlete, v_date) - 'created_by'
        else private.genesis_discipline_schedule_for(v_athlete, v_date) end,
      'schedules', case when v_role <> 'ATHLETE' then (select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc), '[]'::jsonb)
        from private.discipline_training_schedules s where s.athlete_id = v_athlete) end,
      'sessions', private.genesis_discipline_sessions(v_athlete, v_date),
      'training_applicable', private.genesis_discipline_program_for(v_athlete, 'TRAINING', v_date) is not null,
      'nutrition_applicable', private.genesis_discipline_program_for(v_athlete, 'NUTRITION', v_date) is not null,
      'server_time', v_now);
  end if;

  if v_action = 'RANGE' then
    v_days := coalesce((v_payload ->> 'days')::integer, 7);
    if v_days < 1 or v_days > 14 then
      raise exception 'GENESIS_DISCIPLINE_RANGE_INVALID';
    end if;
    v_date := coalesce(p_local_date, v_today);
    if v_date is null then
      return jsonb_build_object('athlete_id', v_athlete, 'actor_role', v_role, 'time_zone', null, 'today', null,
        'days', '[]'::jsonb, 'server_time', v_now);
    end if;
    -- El día abierto se captura (si cambió) antes de leer el rango.
    if v_today between v_date - (v_days - 1) and v_date then
      perform private.genesis_discipline_capture_context(v_athlete, v_today, v_zone,
        (select d.habits_data from public.daily_logs d where d.user_id = v_athlete_user and d.log_date = v_today), v_uid);
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
        'local_date', g.day,
        'day_status', case when g.day > v_today then 'FUTURE' when g.day = v_today then 'OPEN' else 'CLOSED' end,
        'record', d.habits_data,
        'context', (select to_jsonb(c) - 'fingerprint' from private.discipline_day_contexts c
          where c.athlete_id = v_athlete and c.local_date = g.day order by c.captured_at desc, c.id desc limit 1),
        'contexts_count', (select count(*) from private.discipline_day_contexts c where c.athlete_id = v_athlete and c.local_date = g.day),
        'day_type', private.genesis_discipline_day_type(v_athlete, g.day, d.habits_data),
        'sessions', private.genesis_discipline_sessions(v_athlete, g.day),
        'training_applicable', private.genesis_discipline_program_for(v_athlete, 'TRAINING', g.day) is not null,
        'nutrition_applicable', private.genesis_discipline_program_for(v_athlete, 'NUTRITION', g.day) is not null)
      order by g.day), '[]'::jsonb)
      into v_result
    from generate_series(v_date - (v_days - 1), v_date, interval '1 day') as gs(ts)
    cross join lateral (select gs.ts::date as day) g
    left join public.daily_logs d on d.user_id = v_athlete_user and d.log_date = g.day;
    return jsonb_build_object('athlete_id', v_athlete, 'actor_role', v_role, 'time_zone', v_zone,
      'time_zone_source', v_zone_info ->> 'source', 'today', v_today, 'days', v_result,
      'schedules', case when v_role <> 'ATHLETE' then (select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc), '[]'::jsonb)
        from private.discipline_training_schedules s where s.athlete_id = v_athlete) end,
      'server_time', v_now);
  end if;

  -- ---------------------------------------------------------------------------------------- escrituras (comunes)
  if v_action not in ('DECLARE_MEAL', 'LOG_EXTRA_MEAL', 'DECLARE_TRAINING', 'SAVE_HABITS', 'DECLARE_DAY_TYPE', 'SET_SCHEDULE') then
    raise exception 'GENESIS_DISCIPLINE_ACTION_INVALID';
  end if;
  begin
    v_req := (v_payload ->> 'request_id')::uuid;
  exception when others then
    raise exception 'GENESIS_DISCIPLINE_REQUEST_ID_REQUIRED';
  end;
  if v_req is null then
    raise exception 'GENESIS_DISCIPLINE_REQUEST_ID_REQUIRED';
  end if;

  -- ---------------------------------------------------------------------------------------- calendario (coach Élite)
  if v_action = 'SET_SCHEDULE' then
    -- Un solo cambio de calendario a la vez por atleta.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_discipline_schedule:' || v_athlete::text, 0));
    select * into v_event from private.discipline_day_events e where e.request_id = v_req;
    if found then
      if v_event.athlete_id <> v_athlete or v_event.action <> v_action then
        raise exception 'GENESIS_DISCIPLINE_REQUEST_REUSED';
      end if;
      return jsonb_build_object('ok', true, 'replayed', true, 'schedule', v_event.after,
        'schedules', (select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc), '[]'::jsonb)
          from private.discipline_training_schedules s where s.athlete_id = v_athlete));
    end if;
    v_schedule := (select to_jsonb(s) from private.discipline_training_schedules s where s.athlete_id = v_athlete
      order by s.created_at desc limit 1);
    if (v_schedule ->> 'id') is distinct from nullif(v_payload ->> 'expected_schedule_id', '') then
      raise exception 'GENESIS_DISCIPLINE_CONFLICT' using detail = jsonb_build_object('item_key', 'schedule',
        'current', v_schedule)::text;
    end if;
    if jsonb_typeof(v_payload -> 'training_days') <> 'array' or jsonb_typeof(v_payload -> 'rest_days') <> 'array' then
      raise exception 'GENESIS_DISCIPLINE_SCHEDULE_INVALID';
    end if;
    begin
      v_training := array(select distinct x::smallint from jsonb_array_elements_text(v_payload -> 'training_days') x order by 1);
      v_rest := array(select distinct x::smallint from jsonb_array_elements_text(v_payload -> 'rest_days') x order by 1);
    exception when others then
      raise exception 'GENESIS_DISCIPLINE_SCHEDULE_INVALID';
    end;
    if not (v_training <@ array[1,2,3,4,5,6,7]::smallint[] and v_rest <@ array[1,2,3,4,5,6,7]::smallint[])
       or v_training && v_rest or cardinality(v_training) + cardinality(v_rest) < 1 then
      raise exception 'GENESIS_DISCIPLINE_SCHEDULE_INVALID';
    end if;
    v_sched_zone := coalesce(nullif(pg_catalog.btrim(coalesce(v_payload ->> 'time_zone', '')), ''), v_zone);
    if not private.genesis_discipline_zone_valid(v_sched_zone) then
      raise exception 'GENESIS_DISCIPLINE_TIME_ZONE_REQUIRED';
    end if;
    begin
      v_from := (v_payload ->> 'effective_from')::date;
    exception when others then
      raise exception 'GENESIS_DISCIPLINE_SCHEDULE_INVALID';
    end;
    -- Nunca retroactivo: desde hoy (en la zona del calendario) o una fecha futura.
    if v_from is null or v_from < private.genesis_discipline_local_date(v_sched_zone, statement_timestamp()) then
      raise exception 'GENESIS_DISCIPLINE_SCHEDULE_RETROACTIVE';
    end if;
    v_note := nullif(pg_catalog.btrim(coalesce(v_payload ->> 'note', '')), '');
    if pg_catalog.length(coalesce(v_note, '')) > 300 then
      raise exception 'GENESIS_DISCIPLINE_NOTE_TOO_LONG';
    end if;
    insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days,
      note, created_by, created_by_role, replaces)
    values (v_athlete, v_from, v_sched_zone, v_training, v_rest, v_note, v_uid, 'COACH', (v_schedule ->> 'id')::uuid)
    returning id into v_new_id;
    v_result := (select to_jsonb(s) from private.discipline_training_schedules s where s.id = v_new_id);
    insert into private.discipline_day_events (request_id, athlete_id, local_date, action, item_key, actor_id, actor_role,
      item_revision, day_revision, before, after)
    values (v_req, v_athlete, null, v_action, 'schedule', v_uid, v_role,
      (select count(*) from private.discipline_training_schedules s where s.athlete_id = v_athlete), null, v_schedule, v_result);
    return jsonb_build_object('ok', true, 'replayed', false, 'schedule', v_result,
      'schedules', (select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc), '[]'::jsonb)
        from private.discipline_training_schedules s where s.athlete_id = v_athlete));
  end if;

  -- ---------------------------------------------------------------------------------------- escrituras del atleta
  if v_zone is null then
    raise exception 'GENESIS_DISCIPLINE_TIME_ZONE_REQUIRED';
  end if;
  if p_local_date is null or p_local_date not between v_today - 1 and v_today then
    raise exception 'GENESIS_DISCIPLINE_DATE_NOT_WRITABLE' using detail = jsonb_build_object('today', v_today,
      'time_zone', v_zone)::text;
  end if;
  begin
    v_expected := (v_payload ->> 'expected_revision')::integer;
  exception when others then
    raise exception 'GENESIS_DISCIPLINE_EXPECTED_REVISION_REQUIRED';
  end;
  if v_expected is null or v_expected < 0 then
    raise exception 'GENESIS_DISCIPLINE_EXPECTED_REVISION_REQUIRED';
  end if;
  v_key := case v_action
    when 'DECLARE_MEAL' then 'meal:' || coalesce(v_payload ->> 'plan_version_id', '') || ':' || coalesce(v_payload ->> 'meal_id', '')
    when 'LOG_EXTRA_MEAL' then 'extra:' || coalesce(v_payload ->> 'extra_id', '')
    when 'DECLARE_TRAINING' then 'training'
    when 'SAVE_HABITS' then 'habits'
    when 'DECLARE_DAY_TYPE' then 'day_type' end;

  -- Solo el RPC de F3 escribe un registro F3 (guarda de daily_logs). La marca vive hasta el final de esta llamada.
  perform pg_catalog.set_config('genesis.discipline_writer', 'f3', true);
  insert into public.daily_logs (user_id, log_date, compliance_score, habits_data)
  values (v_athlete_user, p_local_date, null, private.genesis_discipline_new_record(p_local_date, v_zone, null))
  on conflict on constraint daily_logs_user_id_log_date_key do nothing;
  select * into v_row from public.daily_logs d where d.user_id = v_athlete_user and d.log_date = p_local_date for update;

  -- Idempotencia: la misma petición ya aplicada devuelve el estado actual sin volver a aplicarse.
  select * into v_event from private.discipline_day_events e where e.request_id = v_req;
  if found then
    perform pg_catalog.set_config('genesis.discipline_writer', '', true);
    if v_event.athlete_id <> v_athlete or v_event.action <> v_action or v_event.item_key <> v_key
       or v_event.local_date is distinct from p_local_date then
      raise exception 'GENESIS_DISCIPLINE_REQUEST_REUSED';
    end if;
    return jsonb_build_object('ok', true, 'replayed', true, 'local_date', p_local_date, 'item_key', v_key,
      'day_revision', (v_row.habits_data ->> 'revision')::integer,
      'item', private.genesis_discipline_item(v_row.habits_data, v_key), 'record', v_row.habits_data);
  end if;

  v_record := v_row.habits_data;
  if coalesce(v_record ->> 'schema_version', '') <> '5' then
    v_record := private.genesis_discipline_new_record(p_local_date, v_zone, v_record);
  end if;
  v_item := private.genesis_discipline_item(v_record, v_key);
  v_current_rev := coalesce((v_item ->> 'revision')::integer, 0);
  if v_current_rev <> v_expected then
    perform pg_catalog.set_config('genesis.discipline_writer', '', true);
    raise exception 'GENESIS_DISCIPLINE_CONFLICT' using detail = jsonb_build_object('item_key', v_key,
      'current_revision', v_current_rev, 'day_revision', (v_record ->> 'revision')::integer, 'current', v_item)::text;
  end if;

  if v_action = 'DECLARE_MEAL' then
    v_status := upper(pg_catalog.btrim(coalesce(v_payload ->> 'status', '')));
    if v_status not in ('REALIZADO', 'PARCIAL', 'NO_REALIZADO', 'SIN_REGISTRAR') then
      raise exception 'GENESIS_DISCIPLINE_STATUS_INVALID';
    end if;
    -- La comida debe pertenecer a lo PREVISTO más reciente de esa fecha (contexto capturado por el servidor).
    v_ctx := private.genesis_discipline_capture_context(v_athlete, p_local_date, v_zone, v_record, v_uid);
    -- Si hoy no se puede leer el plan, no se declara contra un plan quizá superado.
    if coalesce((v_ctx ->> 'read_failed')::boolean, false) then
      raise exception 'GENESIS_DISCIPLINE_CONTEXT_UNAVAILABLE';
    end if;
    v_ctx := v_ctx -> 'latest';
    select m into v_meal from jsonb_array_elements(coalesce(v_ctx #> '{nutrition,meals}', '[]'::jsonb)) m
    where m ->> 'meal_id' = v_payload ->> 'meal_id' and v_ctx #>> '{nutrition,version_id}' = v_payload ->> 'plan_version_id'
    limit 1;
    if v_meal is null then
      if exists (select 1 from private.discipline_day_contexts c, jsonb_array_elements(coalesce(c.nutrition -> 'meals', '[]'::jsonb)) m
        where c.athlete_id = v_athlete and c.local_date = p_local_date and m ->> 'meal_id' = v_payload ->> 'meal_id'
          and c.nutrition ->> 'version_id' = v_payload ->> 'plan_version_id') then
        raise exception 'GENESIS_DISCIPLINE_MEAL_SUPERSEDED';
      end if;
      raise exception 'GENESIS_DISCIPLINE_MEAL_NOT_PLANNED';
    end if;
    v_photo := case when v_payload ? 'photo_path' then private.genesis_discipline_photo(v_athlete, v_payload ->> 'photo_path')
      else v_item ->> 'photo_path' end;
    v_new_item := jsonb_strip_nulls(jsonb_build_object('key', v_key, 'meal_id', v_meal ->> 'meal_id',
      'plan_version_id', v_ctx #>> '{nutrition,version_id}', 'version_number', (v_ctx #>> '{nutrition,version_number}')::integer,
      'meal_num', (v_meal ->> 'meal_number')::integer, 'meal_title', v_meal ->> 'title',
      'planned_local_time', v_meal ->> 'local_time', 'resolved_day_type', v_ctx #>> '{nutrition,resolved_day_type}',
      'context_id', v_ctx ->> 'id', 'status', v_status, 'photo_path', v_photo,
      'revision', v_current_rev + 1, 'declared_at', v_now));
    v_record := jsonb_set(v_record, '{meals}', private.genesis_discipline_put(v_record -> 'meals', v_new_item));

  elsif v_action = 'LOG_EXTRA_MEAL' then
    begin
      perform (v_payload ->> 'extra_id')::uuid;
    exception when others then
      raise exception 'GENESIS_DISCIPLINE_EXTRA_INVALID';
    end;
    if (v_payload ->> 'extra_id') is null then
      raise exception 'GENESIS_DISCIPLINE_EXTRA_INVALID';
    end if;
    v_label := nullif(pg_catalog.btrim(coalesce(v_payload ->> 'label', '')), '');
    if pg_catalog.length(coalesce(v_label, '')) > 80 then
      raise exception 'GENESIS_DISCIPLINE_EXTRA_INVALID';
    end if;
    v_photo := case when v_payload ? 'photo_path' then private.genesis_discipline_photo(v_athlete, v_payload ->> 'photo_path')
      else v_item ->> 'photo_path' end;
    if v_label is null and v_photo is null and coalesce((v_payload ->> 'removed')::boolean, false) = false then
      raise exception 'GENESIS_DISCIPLINE_EXTRA_INVALID';
    end if;
    v_new_item := jsonb_strip_nulls(jsonb_build_object('key', v_key, 'id', v_payload ->> 'extra_id', 'label', v_label,
      'photo_path', v_photo, 'removed', coalesce((v_payload ->> 'removed')::boolean, false),
      'revision', v_current_rev + 1, 'recorded_at', v_now));
    v_record := jsonb_set(v_record, '{extras}', private.genesis_discipline_put(v_record -> 'extras', v_new_item));

  elsif v_action = 'DECLARE_TRAINING' then
    -- Sin doble declaración: si Trainer Pro ya registró una sesión ese día, no se pide ni se acepta otra declaración.
    if exists (select 1 from public.athlete_training_sessions s where s.athlete_id = v_athlete and s.local_date = p_local_date) then
      raise exception 'GENESIS_DISCIPLINE_TRAINING_SESSION_RECORDED';
    end if;
    v_status := upper(pg_catalog.btrim(coalesce(v_payload ->> 'status', '')));
    if v_status not in ('REALIZADO', 'PARCIAL', 'NO_REALIZADO', 'SIN_REGISTRAR') then
      raise exception 'GENESIS_DISCIPLINE_STATUS_INVALID';
    end if;
    v_note := nullif(pg_catalog.btrim(coalesce(v_payload ->> 'note', '')), '');
    if pg_catalog.length(coalesce(v_note, '')) > 1000 then
      raise exception 'GENESIS_DISCIPLINE_NOTE_TOO_LONG';
    end if;
    v_new_item := jsonb_strip_nulls(jsonb_build_object('status', v_status, 'note', v_note,
      'revision', v_current_rev + 1, 'declared_at', v_now));
    v_record := jsonb_set(v_record, '{training_declaration}', v_new_item);

  elsif v_action = 'SAVE_HABITS' then
    v_note := nullif(pg_catalog.btrim(coalesce(v_payload ->> 'note', '')), '');
    if pg_catalog.length(coalesce(v_note, '')) > 1000 then
      raise exception 'GENESIS_DISCIPLINE_NOTE_TOO_LONG';
    end if;
    -- Vacío = NULL (sin dato). Ningún valor se convierte en «objetivo cumplido»: no hay objetivos de hábitos definidos.
    v_new_item := jsonb_build_object(
      'water', private.genesis_discipline_optional_number(v_payload -> 'water', 'WATER', 0, 20, false),
      'sleep', private.genesis_discipline_optional_number(v_payload -> 'sleep', 'SLEEP', 0, 24, false),
      'steps', private.genesis_discipline_optional_number(v_payload -> 'steps', 'STEPS', 0, 200000, true),
      'note', v_note, 'revision', v_current_rev + 1, 'updated_at', v_now);
    v_record := jsonb_set(v_record, '{habits}', v_new_item);

  elsif v_action = 'DECLARE_DAY_TYPE' then
    -- Solo cuando el calendario no define ese día: es una declaración (para leer una variante nutricional), no un plan.
    if (private.genesis_discipline_day_type(v_athlete, p_local_date, null) ->> 'source') = 'SCHEDULE' then
      raise exception 'GENESIS_DISCIPLINE_DAY_TYPE_SCHEDULED';
    end if;
    v_value := nullif(upper(pg_catalog.btrim(coalesce(v_payload ->> 'value', ''))), '');
    if v_value is not null and v_value not in ('TRAINING', 'REST') then
      raise exception 'GENESIS_DISCIPLINE_DAY_TYPE_INVALID';
    end if;
    v_new_item := jsonb_strip_nulls(jsonb_build_object('value', v_value, 'revision', v_current_rev + 1,
      'declared_at', v_now));
    v_record := jsonb_set(v_record, '{day_type_declaration}', v_new_item);
  end if;

  v_record := jsonb_set(jsonb_set(v_record, '{revision}', to_jsonb(coalesce((v_record ->> 'revision')::integer, 0) + 1)),
    '{last_updated}', to_jsonb(v_now));
  update public.daily_logs d set habits_data = v_record, compliance_score = null where d.id = v_row.id;
  insert into private.discipline_day_events (request_id, athlete_id, local_date, action, item_key, actor_id, actor_role,
    item_revision, day_revision, before, after)
  values (v_req, v_athlete, p_local_date, v_action, v_key, v_uid, v_role, v_current_rev + 1,
    (v_record ->> 'revision')::integer, v_item, private.genesis_discipline_item(v_record, v_key));
  insert into private.athlete_discipline_snapshots (athlete_id, payload, updated_at)
  values (v_athlete, v_record, v_now)
  on conflict (athlete_id) do update set payload = excluded.payload, updated_at = excluded.updated_at;
  -- Un cambio del tipo de día declarado puede cambiar la variante prevista de hoy: se captura en la misma transacción.
  if v_action = 'DECLARE_DAY_TYPE' then
    perform private.genesis_discipline_capture_context(v_athlete, p_local_date, v_zone, v_record, v_uid);
  end if;
  perform pg_catalog.set_config('genesis.discipline_writer', '', true);

  return jsonb_build_object('ok', true, 'replayed', false, 'local_date', p_local_date, 'item_key', v_key,
    'day_revision', (v_record ->> 'revision')::integer, 'item', private.genesis_discipline_item(v_record, v_key),
    'record', v_record);
end;
$$;

comment on function public.genesis_discipline(text, uuid, date, jsonb) is
  'F3 · Disciplina «Hoy». READ/RANGE (atleta Élite dueño, coach Élite asignado, Super Admin); DECLARE_MEAL, LOG_EXTRA_MEAL, '
  'DECLARE_TRAINING, SAVE_HABITS, DECLARE_DAY_TYPE (atleta, hoy o ayer, revisión esperada e idempotencia); SET_SCHEDULE '
  '(coach Élite asignado, nunca retroactivo).';

-- ------------------------------------------------------------------------------------------------ guarda de compatibilidad
create or replace function private.genesis_discipline_guard_record()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if coalesce(current_setting('genesis.discipline_writer', true), '') <> 'f3'
     and (coalesce(new.habits_data ->> 'schema_version', '') = '5'
          or (tg_op = 'UPDATE' and coalesce(old.habits_data ->> 'schema_version', '') = '5')) then
    raise exception 'GENESIS_DISCIPLINE_RECORD_REQUIRES_F3' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger trg_genesis_discipline_guard_record
before insert or update on public.daily_logs
for each row execute function private.genesis_discipline_guard_record();

-- ------------------------------------------------------------------------------------------------ fotos temporales
create or replace function private.genesis_discipline_can_delete_meal_object(p_name text, p_owner_id text, p_created_at timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_athlete uuid;
begin
  if v_uid is null or p_name is null or split_part(p_name, '/', 2) <> 'daily_meals' then
    return false;
  end if;
  v_athlete := private.athlete_id_from_evidence_object_name(p_name);
  if v_athlete is null or not exists (select 1 from public.athletes_profile ap where ap.id = v_athlete and ap.user_id = v_uid) then
    return false;
  end if;
  if p_owner_id is distinct from v_uid::text or p_created_at is null or p_created_at < clock_timestamp() - interval '24 hours' then
    return false;
  end if;
  if exists (select 1 from public.daily_logs d where d.user_id = v_uid and strpos(coalesce(d.habits_data::text, ''), p_name) > 0)
     or exists (select 1 from private.discipline_day_events e where e.athlete_id = v_athlete
       and (strpos(coalesce(e.before::text, ''), p_name) > 0 or strpos(coalesce(e.after::text, ''), p_name) > 0))
     or exists (select 1 from private.athlete_discipline_snapshots s where s.athlete_id = v_athlete
       and strpos(s.payload::text, p_name) > 0) then
    return false;
  end if;
  return true;
end;
$$;

create policy storage_athlete_evidence_delete_unreferenced_meal
on storage.objects
for delete
to authenticated
using (bucket_id = 'athlete_evidence' and private.genesis_discipline_can_delete_meal_object(name, owner_id, created_at));

-- ------------------------------------------------------------------------------------------------ privilegios
revoke all on function private.genesis_discipline_local_date(text, timestamptz) from public, anon, authenticated;
revoke all on function private.genesis_discipline_zone_valid(text) from public, anon, authenticated;
revoke all on function private.genesis_discipline_zone(uuid, date, text) from public, anon, authenticated;
revoke all on function private.genesis_discipline_schedule_for(uuid, date) from public, anon, authenticated;
revoke all on function private.genesis_discipline_day_type(uuid, date, jsonb) from public, anon, authenticated;
revoke all on function private.genesis_discipline_program_for(uuid, text, date) from public, anon, authenticated;
revoke all on function private.genesis_discipline_nutrition_today(uuid, date, text) from public, anon, authenticated;
revoke all on function private.genesis_discipline_capture_context(uuid, date, text, jsonb, uuid) from public, anon, authenticated;
revoke all on function private.genesis_discipline_new_record(date, text, jsonb) from public, anon, authenticated;
revoke all on function private.genesis_discipline_optional_number(jsonb, text, numeric, numeric, boolean) from public, anon, authenticated;
revoke all on function private.genesis_discipline_photo(uuid, text) from public, anon, authenticated;
revoke all on function private.genesis_discipline_item(jsonb, text) from public, anon, authenticated;
revoke all on function private.genesis_discipline_put(jsonb, jsonb) from public, anon, authenticated;
revoke all on function private.genesis_discipline_sessions(uuid, date) from public, anon, authenticated;
revoke all on function private.genesis_discipline_guard_record() from public, anon, authenticated;
-- La política DELETE de storage.objects se evalúa con el rol de quien borra.
revoke all on function private.genesis_discipline_can_delete_meal_object(text, text, timestamptz) from public, anon;
grant execute on function private.genesis_discipline_can_delete_meal_object(text, text, timestamptz) to authenticated;
revoke all on function public.genesis_discipline(text, uuid, date, jsonb) from public, anon;
grant execute on function public.genesis_discipline(text, uuid, date, jsonb) to authenticated;

-- ------------------------------------------------------------------------------------------------ comprobación final
do $final$
declare
  v_before record;
begin
  select * into v_before from f3_data_before;
  if v_before.logs <> (select count(*) from public.daily_logs)
     or v_before.logs_hash <> (select md5(coalesce(string_agg(id::text || ':' || coalesce(habits_data::text, '') || ':' || coalesce(compliance_score::text, ''), ',' order by id), '')) from public.daily_logs)
     or v_before.snap_hash <> (select md5(coalesce(string_agg(athlete_id::text || ':' || payload::text, ',' order by athlete_id), '')) from private.athlete_discipline_snapshots)
     or v_before.sessions <> (select count(*) from public.athlete_training_sessions) then
    raise exception 'GENESIS_F3_DATA_CHANGED';
  end if;
  if v_before.evidence_objects <> (select count(*) from storage.objects where bucket_id = 'athlete_evidence') then
    raise exception 'GENESIS_F3_DATA_CHANGED';
  end if;
  -- Sin datos de F3 previos: 0 filas. Tras una reversión que los conservó: las mismas filas, intactas.
  if (select (schedules, contexts, events) from f3_kept_before) is distinct from (
      (select count(*) from private.discipline_training_schedules), (select count(*) from private.discipline_day_contexts),
      (select count(*) from private.discipline_day_events)) then
    raise exception 'GENESIS_F3_UNEXPECTED_ROWS';
  end if;
  if has_table_privilege('authenticated', 'private.discipline_day_events', 'select')
     or has_function_privilege('anon', 'public.genesis_discipline(text,uuid,date,jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_discipline(text,uuid,date,jsonb)', 'execute')
     or (select count(*) from pg_trigger where tgname = 'trg_genesis_discipline_guard_record') <> 1
     or (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
         and policyname = 'storage_athlete_evidence_delete_unreferenced_meal') <> 1 then
    raise exception 'GENESIS_F3_FINAL_CHECK_FAILED';
  end if;
end
$final$;

commit;
