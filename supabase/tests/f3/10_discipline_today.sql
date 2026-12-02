-- GENESIS F3 · Disciplina «Hoy» (integración con el resolutor de F2, Trainer Pro, Storage y permisos). Lo ejecuta
--   GENESIS_LAB=genesis-f3 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f3 [--with-migration ...]
-- con el arnés de F0 (cuentas f0-*@example.test, transacción ÚNICA que siempre se revierte). Requiere F0, F1, F2 y
-- 20261202161645_genesis_f3_discipline_today (instalada o antepuesta con --with-migration).
-- La concurrencia real entre dos sesiones se prueba aparte (scripts/lab/f3-concurrency.mjs).

create function pg_temp.f3(p_uid uuid, p_action text, p_athlete uuid, p_date date, p_payload jsonb default '{}'::jsonb)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_discipline(%L, %L::uuid, %L::date, %L::jsonb)::text',
    p_action, p_athlete, p_date, p_payload));
$$;

create function pg_temp.f3j(p_out text) returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;

-- Escritura con petición nueva (request_id) y revisión esperada.
create function pg_temp.f3w(p_uid uuid, p_action text, p_date date, p_expected integer, p_payload jsonb, p_req uuid default null)
returns text language sql as $$
  select pg_temp.f3(p_uid, p_action, null, p_date,
    p_payload || jsonb_build_object('request_id', coalesce(p_req, gen_random_uuid()), 'expected_revision', p_expected));
$$;

-- Versión APROBADA como fixture (DRAFT → PENDING_REVIEW → APPROVED). p_spec: [{"week_day":0,"day_type":"EVERY_DAY","meals":3}, …]
create function pg_temp.f3_version(p_plan uuid, p_author uuid, p_title text, p_starts date, p_tz text, p_spec jsonb)
returns uuid language plpgsql as $$
declare v uuid; n integer; s jsonb;
begin
  select coalesce(max(version_number), 0) + 1 into n from public.athlete_nutrition_plan_versions where plan_id = p_plan;
  insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on, ends_on,
    target_calories_kcal, target_protein_g, target_carbs_g, target_fat_g, authored_by)
  values (p_plan, n, p_title, p_tz, p_starts, null, 2100, 150, 230, 65, p_author) returning id into v;
  for s in select value from jsonb_array_elements(p_spec) loop
    insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title)
    select v, (s ->> 'week_day')::smallint, s ->> 'day_type', m, p_title || ' · ' || (s ->> 'day_type') || ' · ' || m
    from generate_series(1, (s ->> 'meals')::integer) m;
  end loop;
  insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
  select id, 1, 'Alimento ' || meal_number, 100, 'G' from public.athlete_nutrition_meals where version_id = v;
  update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp() where id = v;
  update public.athlete_nutrition_plan_versions set status = 'APPROVED', reviewed_by = p_author, reviewed_at = clock_timestamp(),
    review_note = 'Fixture F3' where id = v;
  return v;
end;
$$;

create function pg_temp.f3_today(p_tz text) returns date language sql stable as $$
  select (statement_timestamp() at time zone p_tz)::date;
$$;

create function pg_temp.f3_meal(p_version uuid, p_day_type text, p_number integer) returns uuid language sql stable as $$
  select id from public.athlete_nutrition_meals where version_id = p_version and day_type = p_day_type and meal_number = p_number
  order by week_day desc limit 1;
$$;

-- Atleta Élite con coach Élite, programa BOTH y plan nutricional con una versión seleccionada.
create function pg_temp.f3_athlete(p_coach uuid, p_tag text, p_tz text, p_spec jsonb, out athlete uuid, out uid uuid,
  out program uuid, out plan uuid, out version uuid)
language plpgsql as $$
declare v_out text;
begin
  athlete := pg_temp.f0_athlete(p_coach, 'ELITE', p_tag);
  uid := pg_temp.f0_athlete_uid(athlete);
  program := pg_temp.f0_seat(athlete);
  if p_spec is not null then
    insert into public.athlete_nutrition_plans (athlete_id, program_id) values (athlete, program) returning id into plan;
    version := pg_temp.f3_version(plan, p_coach, 'Plan ' || p_tag, pg_temp.f3_today(p_tz) - 1, p_tz, p_spec);
    v_out := pg_temp.f0_as(p_coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', program, version));
    if v_out not like 'OK:%' then raise exception 'fixture select: %', v_out; end if;
  end if;
end;
$$;

create function pg_temp.f3_session(p_athlete uuid, p_program uuid, p_date date, p_tz text, p_day integer, p_perf jsonb default '{}'::jsonb)
returns uuid language sql as $$
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, performance_data)
  select p_program, p_athlete, ap.coach_id, p_day, p_date, p_tz,
    jsonb_build_object('title', 'Día ' || p_day, 'exercises', jsonb_build_array(jsonb_build_object('name', 'Sentadilla', 'sets', 3, 'reps', '8'))),
    p_perf
  from public.athletes_profile ap where ap.id = p_athlete
  returning id;
$$;

do $f3$
declare
  tz text := 'America/Bogota';
  today date := pg_temp.f3_today('America/Bogota');
  ce uuid; cv uuid; ci uuid; cx uuid; sa uuid;
  a1 record; a3 record; a4 record; a5 record; a6 record; a8 record; a9 uuid; a9u uuid;
  a2 uuid; a2u uuid; ai uuid; a7 uuid; a7u uuid;
  out text; j jsonb; r jsonb; req uuid; m1 uuid; m2 uuid; v2 uuid; v3 uuid; s1 uuid; s2 uuid;
  n integer; events_before integer; rev integer; obj text; obj2 text; other_obj text;
begin
  ce := pg_temp.f0_coach('ELITE', 'f3-ce');
  cv := pg_temp.f0_coach('EVOLUCION', 'f3-cv');
  ci := pg_temp.f0_coach('IGNICION', 'f3-ci');
  cx := pg_temp.f0_coach('ELITE', 'f3-cx');
  sa := pg_temp.f0_super_admin('f3-sa');
  a1 := pg_temp.f3_athlete(ce, 'f3-a1', tz, '[{"week_day":0,"day_type":"EVERY_DAY","meals":3}]');
  a2 := pg_temp.f0_athlete(cv, 'EVOLUCION', 'f3-a2'); a2u := pg_temp.f0_athlete_uid(a2); perform pg_temp.f0_seat(a2);
  ai := pg_temp.f0_athlete(ci, 'IGNICION', 'f3-ai'); perform pg_temp.f0_seat(ai);

  -- ---------------------------------------------------------------------------------------------- permisos
  out := pg_temp.f3(a1.uid, 'READ', null, null); j := pg_temp.f3j(out);
  perform pg_temp.f0_record('D.01', 'Atleta Élite: lee su día abierto (zona del plan, fecha local, escribible)',
    j ->> 'actor_role' = 'ATHLETE' and (j ->> 'can_write')::boolean and j ->> 'time_zone' = tz
    and j ->> 'time_zone_source' = 'NUTRITION_PLAN' and (j ->> 'local_date')::date = today and j ->> 'day_status' = 'OPEN', left(out, 300));
  j := pg_temp.f3j(pg_temp.f3(ce, 'READ', a1.athlete, today));
  perform pg_temp.f0_record('D.02', 'Coach Élite asignado: lee el día del atleta, sin escribir',
    j ->> 'actor_role' = 'COACH' and not (j ->> 'can_write')::boolean and jsonb_typeof(j -> 'schedules') = 'array');
  j := pg_temp.f3j(pg_temp.f3(sa, 'READ', a1.athlete, today));
  perform pg_temp.f0_record('D.03', 'Super Admin: lectura (contrato vigente), sin escritura',
    j ->> 'actor_role' = 'SUPER_ADMIN' and not (j ->> 'can_write')::boolean);
  perform pg_temp.f0_expect('D.04', 'Coach Evolución asignado: sin acceso a Disciplina', pg_temp.f3(cv, 'READ', a2, today), 'GENESIS_DISCIPLINE_ACCESS_DENIED');
  perform pg_temp.f0_expect('D.05', 'Coach Ignición asignado: sin acceso a Disciplina', pg_temp.f3(ci, 'READ', ai, today), 'GENESIS_DISCIPLINE_ACCESS_DENIED');
  perform pg_temp.f0_expect('D.06', 'Coach Élite ajeno: sin acceso', pg_temp.f3(cx, 'READ', a1.athlete, today), 'GENESIS_DISCIPLINE_ACCESS_DENIED');
  perform pg_temp.f0_expect('D.07', 'Atleta Evolución: Disciplina no elegible (rechazo del servidor)', pg_temp.f3(a2u, 'READ', null, null), 'GENESIS_DISCIPLINE_NOT_ELIGIBLE');
  perform pg_temp.f0_expect('D.08', 'Atleta: no lee a otro atleta', pg_temp.f3(a1.uid, 'READ', a2, today), 'GENESIS_DISCIPLINE_ACCESS_DENIED');
  perform pg_temp.f0_record('D.09', 'Coach y Super Admin no declaran por el atleta; atleta y Super Admin no fijan calendario',
    pg_temp.f3(ce, 'DECLARE_MEAL', a1.athlete, today, '{"request_id":"00000000-0000-4000-8000-000000000001","expected_revision":0}') ~ 'GENESIS_DISCIPLINE_WRITE_FORBIDDEN'
    and pg_temp.f3(sa, 'SET_SCHEDULE', a1.athlete, null, '{}') ~ 'GENESIS_DISCIPLINE_WRITE_FORBIDDEN'
    and pg_temp.f3(a1.uid, 'SET_SCHEDULE', null, null, '{}') ~ 'GENESIS_DISCIPLINE_WRITE_FORBIDDEN');
  perform pg_temp.f0_expect('D.10', 'Sin identidad: rechazado', pg_temp.f3(null, 'READ', a1.athlete, today), 'GENESIS_DISCIPLINE_AUTH_REQUIRED');

  -- ---------------------------------------------------------------------------------------------- previsto y calendario
  j := pg_temp.f3j(pg_temp.f3(a1.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.11', 'Sin calendario: tipo de día DESCONOCIDO (no se infiere de «día 1» ni de la fecha)',
    j #>> '{day_type,source}' = 'UNKNOWN' and j #>> '{day_type,value}' is null and j #>> '{context,day_type_source}' = 'UNKNOWN', left(j::text, 300));
  perform pg_temp.f0_record('D.12', 'Sin variantes: EVERY_DAY genérico con las 3 comidas prescritas de la versión vigente',
    j #>> '{context,nutrition,state}' = 'PLANNED' and j #>> '{context,nutrition,resolution}' = 'EVERY_DAY'
    and jsonb_array_length(j #> '{context,nutrition,meals}') = 3 and j #>> '{context,nutrition,version_id}' = a1.version::text);
  perform pg_temp.f3(a1.uid, 'READ', null, today);
  perform pg_temp.f0_record('D.13', 'Leer otra vez sin cambios no duplica el contexto previsto (1 instantánea)',
    (select count(*) from private.discipline_day_contexts where athlete_id = a1.athlete and local_date = today) = 1);
  perform pg_temp.f0_record('D.14', 'Leer no crea un registro diario ni declara nada',
    not exists (select 1 from public.daily_logs where user_id = a1.uid));
  perform pg_temp.f0_expect('D.15', 'Calendario retroactivo rechazado', pg_temp.f3(ce, 'SET_SCHEDULE', a1.athlete, null,
    jsonb_build_object('request_id', gen_random_uuid(), 'expected_schedule_id', null, 'time_zone', tz,
      'effective_from', today - 1, 'training_days', jsonb_build_array(extract(isodow from today)::int), 'rest_days', '[]'::jsonb)),
    'GENESIS_DISCIPLINE_SCHEDULE_RETROACTIVE');
  req := gen_random_uuid();
  r := jsonb_build_object('request_id', req, 'expected_schedule_id', null, 'time_zone', tz, 'effective_from', today,
    'training_days', jsonb_build_array(extract(isodow from today)::int), 'rest_days', jsonb_build_array(extract(isodow from today + 1)::int),
    'note', 'Semana base');
  out := pg_temp.f3(ce, 'SET_SCHEDULE', a1.athlete, null, r);
  j := pg_temp.f3j(pg_temp.f3(ce, 'SET_SCHEDULE', a1.athlete, null, r));
  perform pg_temp.f0_record('D.16', 'Calendario del coach Élite: creado con autor y zona; repetir la petición no lo duplica',
    pg_temp.f3j(out) ->> 'replayed' = 'false' and (j ->> 'replayed')::boolean
    and (select count(*) from private.discipline_training_schedules where athlete_id = a1.athlete) = 1
    and (select created_by = ce and created_by_role = 'COACH' and time_zone = tz from private.discipline_training_schedules where athlete_id = a1.athlete), left(out, 300));
  perform pg_temp.f0_expect('D.17', 'Calendario con revisión obsoleta: conflicto', pg_temp.f3(ce, 'SET_SCHEDULE', a1.athlete, null,
    r || jsonb_build_object('request_id', gen_random_uuid())), 'GENESIS_DISCIPLINE_CONFLICT');
  j := pg_temp.f3j(pg_temp.f3(a1.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.18', 'Con calendario: HOY entreno (fuente SCHEDULE); nuevo contexto; sin variantes cae a EVERY_DAY (precedencia de F2)',
    j #>> '{day_type,value}' = 'TRAINING' and j #>> '{day_type,source}' = 'SCHEDULE'
    and j #>> '{context,nutrition,resolution}' = 'EVERY_DAY_FALLBACK' and jsonb_array_length(j -> 'contexts') = 2
    and (j -> 'schedule') ? 'training_days' and not (j -> 'schedule') ? 'created_by', left(j #>> '{context}', 300));
  perform pg_temp.f0_expect('D.19', 'El atleta no declara el tipo de un día que el calendario ya define',
    pg_temp.f3w(a1.uid, 'DECLARE_DAY_TYPE', today, 0, '{"value":"REST"}'), 'GENESIS_DISCIPLINE_DAY_TYPE_SCHEDULED');

  -- ---------------------------------------------------------------------------------------------- variantes TRAINING/REST
  a3 := pg_temp.f3_athlete(ce, 'f3-a3', tz,
    '[{"week_day":0,"day_type":"TRAINING_DAY","meals":2},{"week_day":0,"day_type":"REST_DAY","meals":1}]');
  j := pg_temp.f3j(pg_temp.f3(a3.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.20', 'Solo variantes y tipo desconocido: DAY_TYPE_REQUIRED (se pide el dato), sin comidas vacías como descanso',
    j #>> '{context,nutrition,state}' = 'DAY_TYPE_REQUIRED' and not (j #> '{context,nutrition}') ? 'meals', left(j #>> '{context}', 300));
  perform pg_temp.f0_expect('D.21', 'Sin variante resuelta no se declara ninguna comida',
    pg_temp.f3w(a3.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a3.version, 'meal_id',
      pg_temp.f3_meal(a3.version, 'TRAINING_DAY', 1), 'status', 'REALIZADO')), 'GENESIS_DISCIPLINE_MEAL_NOT_PLANNED');
  out := pg_temp.f3w(a3.uid, 'DECLARE_DAY_TYPE', today, 0, '{"value":"TRAINING"}');
  j := pg_temp.f3j(pg_temp.f3(a3.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.22', 'Tipo declarado por el atleta (ATHLETE_DECLARED): variante TRAINING_DAY con sus 2 comidas',
    out like 'OK:%' and j #>> '{day_type,source}' = 'ATHLETE_DECLARED' and j #>> '{context,nutrition,resolution}' = 'VARIANT'
    and j #>> '{context,nutrition,resolved_day_type}' = 'TRAINING_DAY' and jsonb_array_length(j #> '{context,nutrition,meals}') = 2, left(out, 300));
  m1 := pg_temp.f3_meal(a3.version, 'TRAINING_DAY', 1);
  out := pg_temp.f3w(a3.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a3.version, 'meal_id', m1, 'status', 'REALIZADO'));
  perform pg_temp.f3w(a3.uid, 'DECLARE_DAY_TYPE', today, 1, '{"value":"REST"}');
  j := pg_temp.f3j(pg_temp.f3(a3.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.23', 'Cambiar la declaración a descanso: variante REST_DAY (1 comida); la declaración anterior se conserva',
    j #>> '{context,nutrition,resolved_day_type}' = 'REST_DAY' and jsonb_array_length(j #> '{context,nutrition,meals}') = 1
    and exists (select 1 from jsonb_array_elements(j #> '{record,meals}') e where e ->> 'meal_id' = m1::text and e ->> 'status' = 'REALIZADO'), left(out, 200));
  perform pg_temp.f0_expect('D.24', 'Una comida de la variante ya no vigente no se vuelve a declarar (superada, no remapeada)',
    pg_temp.f3w(a3.uid, 'DECLARE_MEAL', today, 1, jsonb_build_object('plan_version_id', a3.version, 'meal_id', m1, 'status', 'NO_REALIZADO')),
    'GENESIS_DISCIPLINE_MEAL_SUPERSEDED');
  a4 := pg_temp.f3_athlete(ce, 'f3-a4', tz, '[{"week_day":0,"day_type":"EVERY_DAY","meals":2},{"week_day":0,"day_type":"TRAINING_DAY","meals":3}]');
  perform pg_temp.f3(ce, 'SET_SCHEDULE', a4.athlete, null, jsonb_build_object('request_id', gen_random_uuid(), 'expected_schedule_id', null,
    'time_zone', tz, 'effective_from', today, 'training_days', '[]'::jsonb, 'rest_days', jsonb_build_array(extract(isodow from today)::int)));
  j := pg_temp.f3j(pg_temp.f3(a4.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.25', 'Variante y genérico conviven: descanso sin variante REST_DAY → EVERY_DAY (2 comidas, EVERY_DAY_FALLBACK)',
    j #>> '{context,nutrition,resolution}' = 'EVERY_DAY_FALLBACK' and jsonb_array_length(j #> '{context,nutrition,meals}') = 2
    and j #>> '{day_type,value}' = 'REST', left(j #>> '{context}', 300));
  a5 := pg_temp.f3_athlete(ce, 'f3-a5', tz, (select jsonb_agg(jsonb_build_object('week_day', d, 'day_type', 'EVERY_DAY', 'meals', 2))
    from generate_series(1, 7) d where d <> extract(isodow from today)::int));
  j := pg_temp.f3j(pg_temp.f3(a5.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.26', 'Plan sin comidas para el día de hoy: NO_MEALS (ausencia conocida), no un error',
    j #>> '{context,nutrition,state}' = 'NO_MEALS', left(j #>> '{context}', 300));

  -- ---------------------------------------------------------------------------------------------- declaraciones de comidas
  m1 := pg_temp.f3_meal(a1.version, 'EVERY_DAY', 1);
  m2 := pg_temp.f3_meal(a1.version, 'EVERY_DAY', 2);
  req := gen_random_uuid();
  out := pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m1, 'status', 'REALIZADO'), req);
  j := pg_temp.f3j(out);
  perform pg_temp.f0_record('D.27', 'Comida declarada sin foto: REALIZADO, revisión 1, versión e identidad conservadas, registro schema 5',
    j #>> '{item,status}' = 'REALIZADO' and (j #>> '{item,revision}')::int = 1 and (j ->> 'day_revision')::int = 1
    and j #>> '{item,plan_version_id}' = a1.version::text and j #>> '{item,meal_id}' = m1::text and not (j -> 'item') ? 'photo_path'
    and j #>> '{record,schema_version}' = '5' and j #>> '{record,time_zone}' = tz and (j #>> '{item,version_number}')::int = 1, left(out, 300));
  events_before := (select count(*) from private.discipline_day_events where athlete_id = a1.athlete and local_date = today);
  j := pg_temp.f3j(pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m1, 'status', 'REALIZADO'), req));
  perform pg_temp.f0_record('D.28', 'Doble clic / reintento (mismo request_id): se devuelve sin aplicar otra vez',
    (j ->> 'replayed')::boolean and (j ->> 'day_revision')::int = 1
    and (select count(*) from private.discipline_day_events where athlete_id = a1.athlete and local_date = today) = events_before);
  out := pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m1, 'status', 'NO_REALIZADO'));
  perform pg_temp.f0_record('D.29', 'Edición obsoleta (revisión esperada 0 con el ítem ya en 1): conflicto visible, nada cambia',
    out ~ 'GENESIS_DISCIPLINE_CONFLICT' and (select habits_data #>> '{meals,0,status}' from public.daily_logs where user_id = a1.uid and log_date = today) = 'REALIZADO', left(out, 300));
  j := pg_temp.f3j(pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 1, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m1, 'status', 'PARCIAL')));
  perform pg_temp.f0_record('D.30', 'Segundo cambio legítimo (revisión 1): PARCIAL, revisión 2',
    j #>> '{item,status}' = 'PARCIAL' and (j #>> '{item,revision}')::int = 2 and (j ->> 'day_revision')::int = 2);
  perform pg_temp.f0_expect('D.31', 'Mismo request_id para otro ítem: rechazado (no es un reintento)',
    pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m2, 'status', 'REALIZADO'), req),
    'GENESIS_DISCIPLINE_REQUEST_REUSED');
  perform pg_temp.f0_record('D.32', 'Estados persistidos solo canónicos (YES u otra etiqueta rechazados) y comida ajena al plan rechazada',
    pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m2, 'status', 'YES')) ~ 'GENESIS_DISCIPLINE_STATUS_INVALID'
    and pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', gen_random_uuid(), 'status', 'REALIZADO')) ~ 'GENESIS_DISCIPLINE_MEAL_NOT_PLANNED'
    and pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m2, 'status', 'Realizada')) ~ 'GENESIS_DISCIPLINE_STATUS_INVALID');
  perform pg_temp.f0_record('D.33', 'Ninguna comida sin respuesta queda como realizada: solo 1 de 3 declarada',
    (select jsonb_array_length(habits_data -> 'meals') from public.daily_logs where user_id = a1.uid and log_date = today) = 1);
  perform pg_temp.f0_record('D.34', 'Fecha operativa: ayer escribible; anteayer y mañana rechazados; sin request_id rechazado',
    pg_temp.f3w(a1.uid, 'SAVE_HABITS', today - 1, 0, '{"water":"1.5"}') like 'OK:%'
    and pg_temp.f3w(a1.uid, 'SAVE_HABITS', today - 2, 0, '{"water":"1.5"}') ~ 'GENESIS_DISCIPLINE_DATE_NOT_WRITABLE'
    and pg_temp.f3w(a1.uid, 'SAVE_HABITS', today + 1, 0, '{"water":"1.5"}') ~ 'GENESIS_DISCIPLINE_DATE_NOT_WRITABLE'
    and pg_temp.f3(a1.uid, 'SAVE_HABITS', null, today, '{"expected_revision":0}') ~ 'GENESIS_DISCIPLINE_REQUEST_ID_REQUIRED');
  perform pg_temp.f0_expect('D.35', 'Ayer sin contexto previsto capturado: no se declaran comidas (no se reconstruye con el plan de hoy)',
    pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today - 1, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m2, 'status', 'REALIZADO')),
    'GENESIS_DISCIPLINE_MEAL_NOT_PLANNED');

  -- ---------------------------------------------------------------------------------------------- fotos opcionales
  obj := a1.athlete::text || '/daily_meals/' || today::text || '/meal_' || gen_random_uuid() || '.webp';
  obj2 := a1.athlete::text || '/daily_meals/' || today::text || '/meal_' || gen_random_uuid() || '.webp';
  other_obj := a3.athlete::text || '/daily_meals/x_' || gen_random_uuid() || '.webp';
  insert into storage.objects (bucket_id, name, owner_id, metadata) values
    ('athlete_evidence', obj, a1.uid::text, '{"mimetype":"image/webp"}'),
    ('athlete_evidence', obj2, a1.uid::text, '{"mimetype":"image/webp"}'),
    ('athlete_evidence', other_obj, a3.uid::text, '{"mimetype":"image/webp"}');
  perform pg_temp.f0_record('D.36', 'Foto: ajena, inexistente o fuera de daily_meals rechazadas',
    pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m2, 'status', 'REALIZADO', 'photo_path', other_obj)) ~ 'GENESIS_DISCIPLINE_PHOTO_OUT_OF_SCOPE'
    and pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m2, 'status', 'REALIZADO', 'photo_path', obj || 'x')) ~ 'GENESIS_DISCIPLINE_PHOTO_NOT_FOUND'
    and pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m2, 'status', 'REALIZADO', 'photo_path', a1.athlete::text || '/onboarding/x.webp')) ~ 'GENESIS_DISCIPLINE_PHOTO_PATH_INVALID');
  j := pg_temp.f3j(pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m2, 'status', 'NO_REALIZADO', 'photo_path', obj)));
  perform pg_temp.f0_record('D.37', 'Foto propia opcional adjunta como contexto; el estado sigue siendo el declarado (NO_REALIZADO con foto)',
    j #>> '{item,photo_path}' = obj and j #>> '{item,status}' = 'NO_REALIZADO');
  -- La política DELETE evalúa esta función con el rol de quien borra (la API de Storage borra con ese rol).
  perform pg_temp.f0_record('D.38', 'Limpieza de fotos: solo un objeto propio, reciente y NO referenciado se puede borrar',
    pg_temp.f0_as(a1.uid, format('select private.genesis_discipline_can_delete_meal_object(%L, %L, now())::text', obj2, a1.uid)) = 'OK:true'
    and pg_temp.f0_as(a1.uid, format('select private.genesis_discipline_can_delete_meal_object(%L, %L, now())::text', obj, a1.uid)) = 'OK:false'
    and pg_temp.f0_as(a1.uid, format('select private.genesis_discipline_can_delete_meal_object(%L, %L, now())::text', other_obj, a3.uid)) = 'OK:false'
    and pg_temp.f0_as(a3.uid, format('select private.genesis_discipline_can_delete_meal_object(%L, %L, now() - interval ''2 days'')::text', other_obj, a3.uid)) = 'OK:false'
    and pg_temp.f0_as(ce, format('select private.genesis_discipline_can_delete_meal_object(%L, %L, now())::text', obj2, ce)) = 'OK:false'
    and pg_temp.f0_as(a1.uid, format('select private.genesis_discipline_can_delete_meal_object(%L, %L, now())::text', obj2, ce)) = 'OK:false');

  -- ---------------------------------------------------------------------------------------------- hábitos (vacío = null)
  j := pg_temp.f3j(pg_temp.f3w(a1.uid, 'SAVE_HABITS', today, 0, '{"water":"","sleep":null,"note":""}'));
  perform pg_temp.f0_record('D.39', 'Hábitos vacíos se guardan como null (nunca 0)',
    j #> '{item,water}' = 'null'::jsonb and j #> '{item,sleep}' = 'null'::jsonb and j #> '{item,steps}' = 'null'::jsonb
    and j #> '{item,note}' = 'null'::jsonb, left(j::text, 300));
  j := pg_temp.f3j(pg_temp.f3w(a1.uid, 'SAVE_HABITS', today, 1, '{"water":2.5,"steps":"8000"}'));
  perform pg_temp.f0_record('D.40', 'Hábitos con valores: 2,5 L y 8000 pasos; sueño sin dato sigue null; rangos validados',
    (j #>> '{item,water}')::numeric = 2.5 and (j #>> '{item,steps}')::int = 8000 and j #> '{item,sleep}' = 'null'::jsonb
    and pg_temp.f3w(a1.uid, 'SAVE_HABITS', today, 2, '{"water":"25"}') ~ 'GENESIS_DISCIPLINE_RANGE_WATER'
    and pg_temp.f3w(a1.uid, 'SAVE_HABITS', today, 2, '{"steps":"abc"}') ~ 'GENESIS_DISCIPLINE_INVALID_STEPS');

  -- ---------------------------------------------------------------------------------------------- entrenamiento
  out := pg_temp.f3w(a1.uid, 'DECLARE_TRAINING', today, 0, '{"status":"REALIZADO","note":"Sin molestias"}');
  perform pg_temp.f0_record('D.41', 'Sin sesión de Trainer Pro: autorreporte explícito de entrenamiento',
    pg_temp.f3j(out) #>> '{item,status}' = 'REALIZADO', left(out, 200));
  s1 := pg_temp.f3_session(a1.athlete, a1.program, today, tz, 1);
  s2 := pg_temp.f3_session(a1.athlete, a1.program, today, tz, 2, '{"schema_version":1,"weight_unit":"KG","exercises":[{"exercise_index":0,"sets":[{"set_number":1,"weight":60,"reps":8}]}]}');
  perform pg_temp.f0_expect('D.42', 'Con sesión de Trainer Pro registrada no se acepta otra declaración equivalente',
    pg_temp.f3w(a1.uid, 'DECLARE_TRAINING', today, 1, '{"status":"NO_REALIZADO"}'), 'GENESIS_DISCIPLINE_TRAINING_SESSION_RECORDED');
  j := pg_temp.f3j(pg_temp.f3(ce, 'READ', a1.athlete, today));
  perform pg_temp.f0_record('D.43', 'Dos sesiones del mismo día: ambas con su identidad; el autorreporte anterior se conserva como histórico',
    jsonb_array_length(j -> 'sessions') = 2 and j #>> '{sessions,0,id}' <> j #>> '{sessions,1,id}'
    and j #>> '{record,training_declaration,status}' = 'REALIZADO'
    and (select count(*) from public.athlete_training_sessions where athlete_id = a1.athlete) = 2);

  -- ---------------------------------------------------------------------------------------------- cambio de plan durante el día
  v2 := pg_temp.f3_version(a1.plan, ce, 'Plan nuevo', today - 1, tz, '[{"week_day":0,"day_type":"EVERY_DAY","meals":2}]');
  out := pg_temp.f0_as(ce, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 1)::text', a1.program, v2));
  j := pg_temp.f3j(pg_temp.f3(a1.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.44', 'Cambio de plan el mismo día: nuevo contexto con la versión 2 (2 comidas); los registros de la versión 1 se conservan',
    out like 'OK:%' and j #>> '{context,nutrition,version_id}' = v2::text and jsonb_array_length(j #> '{context,nutrition,meals}') = 2
    and (select count(*) from jsonb_array_elements(j #> '{record,meals}') e where e ->> 'plan_version_id' = a1.version::text) = 2
    and jsonb_array_length(j -> 'contexts') = 3, left(out, 200));
  perform pg_temp.f0_expect('D.45', 'Una comida de la versión anterior no se puede volver a declarar tras el cambio',
    pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 2, jsonb_build_object('plan_version_id', a1.version, 'meal_id', m1, 'status', 'REALIZADO')),
    'GENESIS_DISCIPLINE_MEAL_SUPERSEDED');
  j := pg_temp.f3j(pg_temp.f3w(a1.uid, 'DECLARE_MEAL', today, 0, jsonb_build_object('plan_version_id', v2, 'meal_id', pg_temp.f3_meal(v2, 'EVERY_DAY', 1), 'status', 'REALIZADO')));
  perform pg_temp.f0_record('D.46', 'Comida de la versión vigente: se declara con su versión (2); las de la versión 1 siguen en el registro',
    (j #>> '{item,version_number}')::int = 2 and jsonb_array_length(j #> '{record,meals}') = 3);

  -- ---------------------------------------------------------------------------------------------- cola futura de F2
  v3 := pg_temp.f3_version(a1.plan, ce, 'Plan mañana', today + 1, tz, '[{"week_day":0,"day_type":"EVERY_DAY","meals":4}]');
  out := pg_temp.f0_as(ce, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 2)::text', a1.program, v3));
  j := pg_temp.f3j(pg_temp.f3(a1.uid, 'READ', null, today));
  perform pg_temp.f0_record('D.47', 'Versión aprobada para mañana: queda programada; HOY sigue la versión 2 (aprobada ≠ vigente)',
    out like 'OK:%' and j #>> '{context,nutrition,version_id}' = v2::text and j #>> '{context,nutrition,scheduled_version_id}' = v3::text, left(out, 200));

  -- ---------------------------------------------------------------------------------------------- históricos y compatibilidad
  a6 := pg_temp.f3_athlete(ce, 'f3-a6', tz, '[{"week_day":0,"day_type":"EVERY_DAY","meals":2}]');
  -- Registro anterior a F3 (como los ya existentes): con F3.1 solo se crea como mantenimiento explícito (marca de la guarda).
  perform set_config('genesis.discipline_writer', 'f3', true);
  insert into public.daily_logs (user_id, log_date, habits_data) values (a6.uid, today - 1, jsonb_build_object(
    'schema_version', 4, 'source', 'MANUAL_DISCIPLINE', 'time_zone', 'America/Lima',
    'metrics', jsonb_build_object('water', 2, 'sleep', 7, 'steps', 9000), 'training', jsonb_build_object('completed', 'YES'),
    'meals', jsonb_build_array(jsonb_build_object('meal_num', 1, 'status', 'YES'), jsonb_build_object('meal_num', 2, 'status', 'PENDING'))));
  perform set_config('genesis.discipline_writer', '', true);
  j := pg_temp.f3j(pg_temp.f3(a6.uid, 'READ', null, today - 1));
  perform pg_temp.f0_record('D.48', 'Registro anterior a F3 se lee tal cual (sin convertir YES en hecho verificado) y con su zona original',
    j #>> '{record,schema_version}' = '4' and j #>> '{record,training,completed}' = 'YES' and j ->> 'time_zone' = 'America/Lima'
    and j ->> 'time_zone_source' = 'DAY_RECORD');
  j := pg_temp.f3j(pg_temp.f3w(a6.uid, 'SAVE_HABITS', today - 1, 0, '{"sleep":"6"}'));
  perform pg_temp.f0_record('D.49', 'Escribir en un día anterior a F3 lo pasa a schema 5 conservando el registro antiguo intacto en «legacy»',
    j #>> '{record,schema_version}' = '5' and j #>> '{record,legacy,training,completed}' = 'YES'
    and j #> '{record,legacy,meals}' = (select habits_data -> 'legacy' -> 'meals' from public.daily_logs where user_id = a6.uid and log_date = today - 1)
    and j #>> '{record,time_zone}' = 'America/Lima' and (j #>> '{item,sleep}')::numeric = 6, left(j::text, 300));
  out := pg_temp.f0_as(a1.uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', jsonb_build_object('time_zone', tz,
    'metrics', jsonb_build_object('water', '2', 'sleep', '7', 'steps', '8000'), 'training', jsonb_build_object('completed', 'YES'),
    'meals', jsonb_build_array(jsonb_build_object('meal_num', 1, 'status', 'YES')))));
  perform pg_temp.f0_record('D.50', 'El RPC anterior (retirado en F3.1) no sobrescribe un día F3; el registro F3 queda intacto',
    out ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED'
    and (select habits_data ->> 'schema_version' from public.daily_logs where user_id = a1.uid and log_date = today) = '5', left(out, 200));
  a7 := pg_temp.f0_athlete(ce, 'ELITE', 'f3-a7'); a7u := pg_temp.f0_athlete_uid(a7); perform pg_temp.f0_seat(a7);
  out := pg_temp.f0_as(a7u, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', jsonb_build_object('time_zone', tz,
    'metrics', jsonb_build_object('water', '2', 'sleep', '7', 'steps', '8000'), 'training', jsonb_build_object('completed', 'NO'),
    'meals', jsonb_build_array(jsonb_build_object('meal_num', 1, 'status', 'PENDING')))));
  perform pg_temp.f0_record('D.51', 'El RPC anterior tampoco escribe en un día sin registro F3 (F3.1: ningún camino eludiría la ventana, la revisión ni la elegibilidad)',
    out ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED' and not exists (select 1 from public.daily_logs where user_id = a7u), left(out, 200));
  out := pg_temp.f0_as(a1.uid, format('update public.daily_logs set habits_data = habits_data || ''{"revision":99}'' where user_id = %L and log_date = %L returning 1', a1.uid, today));
  perform pg_temp.f0_record('D.52', 'Escritura directa del navegador sobre un registro F3: rechazada (sin permiso de UPDATE) y registro intacto',
    out ~ '^ERR:42501' and (select habits_data ->> 'revision' from public.daily_logs where user_id = a1.uid and log_date = today) <> '99', left(out, 200));

  -- ---------------------------------------------------------------------------------------------- cambio de coach y elegibilidad
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(cx) where id = a1.athlete;
  j := pg_temp.f3j(pg_temp.f3(cx, 'READ', a1.athlete, today));
  perform pg_temp.f0_record('D.53', 'Cambio de coach (contrato vigente): el nuevo coach Élite asignado lee el histórico; el anterior pierde el acceso',
    j #>> '{record,schema_version}' = '5' and jsonb_array_length(j #> '{record,meals}') = 3
    and pg_temp.f3(ce, 'READ', a1.athlete, today) ~ 'GENESIS_DISCIPLINE_ACCESS_DENIED');
  update public.coaches_profile set b2b_plan = 'EVOLUCION' where user_id = cx;
  perform pg_temp.f0_record('D.54', 'El coach deja de ser Élite: sin acceso; el atleta Élite sigue leyendo su registro intacto',
    pg_temp.f3(cx, 'READ', a1.athlete, today) ~ 'GENESIS_DISCIPLINE_ACCESS_DENIED'
    and pg_temp.f3j(pg_temp.f3(a1.uid, 'READ', null, today)) #>> '{record,revision}' = (select habits_data ->> 'revision' from public.daily_logs where user_id = a1.uid and log_date = today));
  update public.athletes_profile set b2c_plan = 'EVOLUCION' where id = a1.athlete;
  perform pg_temp.f0_record('D.55', 'El atleta deja de ser Élite: Disciplina no elegible, sin borrar su histórico',
    pg_temp.f3(a1.uid, 'READ', null, today) ~ 'GENESIS_DISCIPLINE_NOT_ELIGIBLE'
    and exists (select 1 from public.daily_logs where user_id = a1.uid and log_date = today and habits_data ->> 'schema_version' = '5'));

  -- ---------------------------------------------------------------------------------------------- zona, medianoche y horario de verano
  perform pg_temp.f0_record('D.56', 'Fecha local en la zona: medianoche de Bogotá y cambios de horario de Nueva York (marzo y noviembre)',
    private.genesis_discipline_local_date('America/Bogota', '2026-12-03 04:59:59+00') = '2026-12-02'
    and private.genesis_discipline_local_date('America/Bogota', '2026-12-03 05:00:00+00') = '2026-12-03'
    and private.genesis_discipline_local_date('America/New_York', '2026-03-08 06:59:59+00') = '2026-03-08'
    and private.genesis_discipline_local_date('America/New_York', '2026-03-08 07:00:00+00') = '2026-03-08'
    and private.genesis_discipline_local_date('America/New_York', '2026-03-09 03:59:59+00') = '2026-03-08'
    and private.genesis_discipline_local_date('America/New_York', '2026-11-02 04:59:59+00') = '2026-11-01'
    and private.genesis_discipline_local_date('America/New_York', '2026-11-02 05:00:00+00') = '2026-11-02');
  a8 := pg_temp.f3_athlete(ce, 'f3-a8', tz, null);
  out := pg_temp.f3w(a8.uid, 'SAVE_HABITS', pg_temp.f3_today('Pacific/Kiritimati'), 0,
    '{"water":"1","device_time_zone":"Pacific/Kiritimati"}');
  j := pg_temp.f3j(pg_temp.f3(a8.uid, 'READ', null, pg_temp.f3_today('Pacific/Kiritimati'), '{"device_time_zone":"Pacific/Pago_Pago"}'));
  perform pg_temp.f0_record('D.57', 'Sin plan: zona del dispositivo explícita; viajar después no cambia la fecha ni la zona del día guardado',
    out like 'OK:%' and j #>> '{record,time_zone}' = 'Pacific/Kiritimati' and j ->> 'time_zone' = 'Pacific/Kiritimati'
    and (select count(*) from public.daily_logs where user_id = a8.uid) = 1
    and (select log_date from public.daily_logs where user_id = a8.uid) = pg_temp.f3_today('Pacific/Kiritimati'), left(out, 200));
  j := pg_temp.f3j(pg_temp.f3(a8.uid, 'READ', null, null, '{"device_time_zone":"Pacific/Pago_Pago"}'));
  perform pg_temp.f0_record('D.58', 'Programa con nutrición pero sin plan: NO_PLAN (sin comidas previstas, no un descanso); la zona sigue la del último registro',
    j #>> '{context,nutrition,state}' = 'NO_PLAN' and j ->> 'time_zone_source' = 'DISCIPLINE_RECORD', left(j::text, 300));
  a9 := pg_temp.f0_athlete(ce, 'ELITE', 'f3-a9'); a9u := pg_temp.f0_athlete_uid(a9);
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select a9, coach_id, 'ELITE', 'PENDING', null, null, null, null, 'PENDING_ACTIVATION'
  from public.athletes_profile where id = a9;
  j := pg_temp.f3j(pg_temp.f3(a9u, 'READ', null, null, '{"device_time_zone":"America/Bogota"}'));
  perform pg_temp.f0_record('D.58b', 'Programa pendiente de activación: nutrición y entrenamiento «no aplican» (elegibilidad, fuera de las métricas)',
    j #>> '{context,nutrition,state}' = 'NOT_APPLICABLE' and not (j ->> 'nutrition_applicable')::boolean
    and not (j ->> 'training_applicable')::boolean and not (j #>> '{context,training_applicable}')::boolean
    and j ->> 'time_zone_source' = 'DEVICE', left(j::text, 300));

  -- ---------------------------------------------------------------------------------------------- rango semanal
  j := pg_temp.f3j(pg_temp.f3(sa, 'RANGE', a3.athlete, today, '{"days":7}'));
  perform pg_temp.f0_record('D.59', 'Rango de 7 días: fechas consecutivas, hoy ABIERTO y pasados CERRADOS, sin contexto inventado para días sin captura',
    jsonb_array_length(j -> 'days') = 7 and (j #>> '{days,6,local_date}')::date = today and j #>> '{days,6,day_status}' = 'OPEN'
    and j #>> '{days,0,day_status}' = 'CLOSED' and j #> '{days,0,context}' = 'null'::jsonb and j #> '{days,6,context}' <> 'null'::jsonb
    and pg_temp.f3(sa, 'RANGE', a3.athlete, today, '{"days":15}') ~ 'GENESIS_DISCIPLINE_RANGE_INVALID');

  -- ---------------------------------------------------------------------------------------------- privilegios y trazas
  perform pg_temp.f0_record('D.60', 'Tablas de F3 sin acceso directo; RPC solo para authenticated; guarda y política DELETE presentes',
    not has_table_privilege('authenticated', 'private.discipline_day_events', 'select')
    and not has_table_privilege('authenticated', 'private.discipline_training_schedules', 'insert')
    and not has_table_privilege('authenticated', 'private.discipline_day_contexts', 'select')
    and not has_function_privilege('anon', 'public.genesis_discipline(text,uuid,date,jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_discipline_nutrition_today(uuid,date,text)', 'execute')
    and exists (select 1 from pg_trigger where tgname = 'trg_genesis_discipline_guard_record')
    and exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'storage_athlete_evidence_delete_unreferenced_meal' and cmd = 'DELETE'));
  perform pg_temp.f0_record('D.61', 'Cada escritura aplicada deja un evento con antes/después y revisión; conflictos y repeticiones no',
    (select count(*) from private.discipline_day_events where athlete_id = a1.athlete and local_date = today)
      = (select (habits_data ->> 'revision')::int from public.daily_logs where user_id = a1.uid and log_date = today)
    and (select bool_and(item_revision >= 1 and actor_role = 'ATHLETE') from private.discipline_day_events where athlete_id = a1.athlete and local_date = today));
end
$f3$;
