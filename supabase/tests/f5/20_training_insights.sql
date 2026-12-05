-- GENESIS F5 · Volumen ejecutado, e1RM y tendencias, referencias del coach, contexto energético y alertas en la cola de F4
-- (migración 20261205020000). Requiere F5.1. Se ejecuta con el arnés de F0 (cuentas f0-*@example.test, transacción ÚNICA que
-- siempre se revierte). Las sesiones históricas se insertan con la misma forma que guarda la RPC (fechas pasadas no se pueden
-- registrar desde la RPC, que fija la fecha del servidor). Sin la migración: las tarjetas de «Hoy» no aparecen (garantía
-- ausente en la cola real de F4) y la lectura y las referencias no existen.

create function pg_temp.f5i(p_uid uuid, p_action text, p_payload jsonb) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_training_insights(%L, %L::jsonb)::text', p_action, p_payload));
$$;
create function pg_temp.f5ij(p_out text) returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;
create function pg_temp.f5t(p_uid uuid, p_action text, p_payload jsonb) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', p_action, p_payload));
$$;
-- Tarjetas abiertas (o en el estado pedido) de un atleta en la cola real de F4.
create function pg_temp.f5cards(p_uid uuid, p_athlete uuid, p_state text default 'OPEN') returns jsonb language sql as $$
  select coalesce((select jsonb_agg(c) from jsonb_array_elements(pg_temp.f5ij(pg_temp.f5t(p_uid, 'READ',
    jsonb_build_object('athlete_id', p_athlete, 'state', p_state))) -> 'cards') c
    where c ->> 'category' in ('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL')), '[]'::jsonb);
$$;
create function pg_temp.f5card(p_cards jsonb, p_category text) returns jsonb language sql immutable as $$
  select (select c from jsonb_array_elements(p_cards) c where c ->> 'category' = p_category order by c ->> 'key' limit 1);
$$;
create function pg_temp.f5ref(p_uid uuid, p_payload jsonb, p_action text default 'SET_REFERENCE') returns text language sql as $$
  select pg_temp.f5i(p_uid, p_action, jsonb_build_object('request_id', gen_random_uuid()) || p_payload);
$$;
-- Ejercicio de la instantánea.
create function pg_temp.f5x(p_name text, p_muscle text, p_catalog text default null, p_equipment text default null,
  p_reps text default '8-10') returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object('name', p_name, 'muscle', p_muscle, 'catalog_id', p_catalog, 'equipment', p_equipment,
    'sets', 3, 'reps', p_reps, 'rir', '2'));
$$;
-- Serie completada / omitida (forma guardada de v2).
create function pg_temp.f5set(p_n integer, p_weight numeric, p_reps integer, p_rir numeric) returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object('set_number', p_n, 'weight', p_weight, 'reps', p_reps, 'rir', p_rir, 'status', 'COMPLETED'));
$$;
-- Sesión guardada directamente (misma forma que la RPC), con fecha local y hora pasadas.
create function pg_temp.f5s(p_athlete uuid, p_program uuid, p_date date, p_day integer, p_snapshot jsonb, p_perf jsonb,
  p_at timestamptz default null)
returns uuid language sql as $$
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, performance_data, completed_at)
  select p_program, p_athlete, ap.coach_id, p_day, p_date, 'UTC',
    jsonb_build_object('day', p_day, 'title', 'Día ' || p_day, 'exercises', p_snapshot), p_perf,
    coalesce(p_at, least(p_date::timestamp at time zone 'UTC' + interval '18 hours', now() - interval '1 minute'))
  from public.athletes_profile ap where ap.id = p_athlete
  returning id;
$$;
create function pg_temp.f5v2(p_exercises jsonb, p_unit text default 'KG', p_f5 boolean default false) returns jsonb
language sql immutable as $$
  select jsonb_build_object('schema_version', 2, 'weight_unit', p_unit, 'exercises', p_exercises)
    || case when p_f5 then '{"contract_revision": "f5-execution-1"}'::jsonb else '{}'::jsonb end;
$$;
-- Recuento de filas de una tabla que puede no existir (sin la migración devuelve -1 en lugar de abortar la suite).
create function pg_temp.f5count(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin
  execute p_sql into n;
  return n;
exception when others then
  return -1;
end;
$$;
create function pg_temp.f5audit(p_reason text, p_note text default null) returns jsonb language sql stable as $$
  select jsonb_strip_nulls(jsonb_build_object('reason', p_reason, 'note', p_note, 'recorded_by_role', 'ATHLETE',
    'recorded_at', now() - interval '2 minutes'));
$$;

do $f5$
declare
  installed boolean := to_regprocedure('private.genesis_training_insights_params()') is not null;
  today date := (now() at time zone 'UTC')::date;
  wk date := date_trunc('week', (now() at time zone 'UTC')::date::timestamp)::date;
  co uuid; co_pid uuid; coE uuid; coI uuid; co2 uuid; sa uuid;
  a1 uuid; a1u uuid; p1 uuid; a2 uuid; p2 uuid; a3 uuid; p3 uuid; a4 uuid; p4 uuid; a5 uuid; p5 uuid; a6 uuid; p6 uuid;
  bench jsonb := pg_temp.f5x('Press de Banca', 'Pecho', 'exercise-press-de-banca', 'BARBELL');
  lat_raise jsonb := pg_temp.f5x('Elevaciones Laterales', 'Hombros');
  custom jsonb := pg_temp.f5x('Mi ejercicio', 'Personalizado');
  squat jsonb := pg_temp.f5x('Sentadilla Libre', 'Cuádriceps', 'exercise-sentadilla-libre', 'BARBELL', '5');
  out text; j jsonb; r jsonb; x jsonb; cards jsonb; c jsonb; req uuid; s_today uuid; n integer; before_hash text;
begin
  co := pg_temp.f0_coach('ELITE', 'f5i-co');
  co_pid := pg_temp.f0_coach_pid(co);
  coE := pg_temp.f0_coach('EVOLUCION', 'f5i-coe');
  coI := pg_temp.f0_coach('IGNICION', 'f5i-coi');
  co2 := pg_temp.f0_coach('ELITE', 'f5i-co2');
  sa := pg_temp.f0_super_admin('f5i-sa');

  -- A1 (coach Élite, objetivo pérdida de grasa, sin plan nutricional): tendencia a la baja en Press de Banca, volumen con las
  -- cuatro categorías de RIR, ejercicio identificado por nombre, personalizado, omisión por dolor y sustituciones.
  a1 := pg_temp.f0_athlete(co, 'ELITE', 'f5i-a1');
  a1u := pg_temp.f0_athlete_uid(a1);
  p1 := pg_temp.f0_seat(a1);
  update public.athletes_profile set goal = 'FAT_LOSS' where id = a1;
  perform pg_temp.f5s(a1, p1, wk - 12, 1, jsonb_build_array(bench, lat_raise, custom), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 100, 8, 2), pg_temp.f5set(2, 90, 8, 2))),
    jsonb_build_object('exercise_index', 1, 'sets', jsonb_build_array(pg_temp.f5set(1, 8, 12, 2))))));
  perform pg_temp.f5s(a1, p1, wk - 5, 1, jsonb_build_array(bench, lat_raise, custom), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 97.5, 8, 2))),
    jsonb_build_object('exercise_index', 1, 'sets', jsonb_build_array(pg_temp.f5set(1, 8, 12, 2))),
    -- D4: sustitución sin catálogo (no comparable, volumen sin clasificar)
    jsonb_build_object('exercise_index', 2, 'substitution', jsonb_build_object('executed_name', 'Plancha con disco'),
      'sets', jsonb_build_array(pg_temp.f5set(1, null, 30, 3))))));
  s_today := pg_temp.f5s(a1, p1, today, 1, jsonb_build_array(bench, lat_raise, custom), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(
      pg_temp.f5set(1, 95, 8, 2), pg_temp.f5set(2, 90, 8, 3), pg_temp.f5set(3, 90, 8, 4), pg_temp.f5set(4, 80, 8, 5),
      pg_temp.f5set(5, 80, 8, 4.5), pg_temp.f5set(6, 70, 8, 6), pg_temp.f5set(7, 70, 8, null), pg_temp.f5set(8, 70, 0, 2),
      jsonb_build_object('set_number', 9, 'status', 'SKIPPED'))),
    jsonb_build_object('exercise_index', 1, 'substitution', jsonb_build_object('executed_name', 'Elevaciones laterales en polea',
      'executed_catalog_id', 'exercise-elevaciones-laterales-en-polea', 'catalog_version', 'f5-catalog-1',
      'executed_muscle_group', 'SHOULDERS', 'executed_equipment', 'CABLE') || pg_temp.f5audit('EQUIPMENT_UNAVAILABLE'),
      'sets', jsonb_build_array(pg_temp.f5set(1, 5, 15, 2), pg_temp.f5set(2, 5, 15, 2))),
    jsonb_build_object('exercise_index', 2, 'omission', pg_temp.f5audit('PAIN_OR_DISCOMFORT', 'molestia en la rodilla'),
      'sets', jsonb_build_array(pg_temp.f5set(1, null, 10, null), jsonb_build_object('set_number', 2, 'status', 'SKIPPED')))),
    'KG', true));

  -- A2 (coach Élite, plan nutricional con mantenimiento estimado): sustitución que interrumpe, cambio de equipo, igualdad.
  a2 := pg_temp.f0_athlete(co, 'ELITE', 'f5i-a2');
  p2 := pg_temp.f0_seat(a2);
  update public.athletes_profile set goal = 'MUSCLE_GAIN' where id = a2;
  perform pg_temp.f5s(a2, p2, wk - 19, 1, jsonb_build_array(bench, squat), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 100, 8, 2))),
    jsonb_build_object('exercise_index', 1, 'omission', pg_temp.f5audit('PAIN_OR_DISCOMFORT'),
      'sets', jsonb_build_array(pg_temp.f5set(1, 100, 5, 2), jsonb_build_object('set_number', 2, 'status', 'SKIPPED')))), 'KG', true));
  perform pg_temp.f5s(a2, p2, wk - 12, 1, jsonb_build_array(bench, squat), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 100, 8, 2))),
    jsonb_build_object('exercise_index', 1, 'sets', jsonb_build_array(pg_temp.f5set(1, 100, 5, 2))))));
  perform pg_temp.f5s(a2, p2, wk - 5, 1, jsonb_build_array(bench, jsonb_set(squat, '{equipment}', '"DUMBBELL"')), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'substitution', jsonb_build_object('executed_name', 'Press inclinado con mancuernas',
      'executed_catalog_id', 'exercise-press-inclinado-con-mancuernas', 'catalog_version', 'f5-catalog-1',
      'executed_muscle_group', 'CHEST', 'executed_equipment', 'DUMBBELL') || pg_temp.f5audit('EQUIPMENT_UNAVAILABLE'),
      'sets', jsonb_build_array(pg_temp.f5set(1, 30, 10, 2))),
    jsonb_build_object('exercise_index', 1, 'sets', jsonb_build_array(pg_temp.f5set(1, 40, 8, 2)))), 'KG', true));
  perform pg_temp.f5s(a2, p2, today, 1, jsonb_build_array(bench, squat), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 90, 8, 2))),
    jsonb_build_object('exercise_index', 1, 'sets', jsonb_build_array(pg_temp.f5set(1, 100, 5, 2))))));
  -- Plan nutricional APROBADO (2100 kcal) y propuesta F2 con mantenimiento estimado 2500 kcal.
  declare pl uuid; v uuid; sel text;
  begin
    insert into public.athlete_nutrition_plans (athlete_id, program_id) values (a2, p2) returning id into pl;
    insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on, target_calories_kcal,
      target_protein_g, target_carbs_g, target_fat_g, authored_by) values (pl, 1, 'Plan F5', 'UTC', today - 3, 2100, 150, 230, 65, co)
      returning id into v;
    insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title) values (v, 0, 'EVERY_DAY', 1, 'Comida');
    insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
      select id, 1, 'Alimento', 100, 'G' from public.athlete_nutrition_meals where version_id = v;
    update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp() where id = v;
    update public.athlete_nutrition_plan_versions set status = 'APPROVED', reviewed_by = co, reviewed_at = clock_timestamp(),
      review_note = 'Fixture F5' where id = v;
    sel := pg_temp.f0_as(co, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', p2, v));
    if sel not like 'OK:%' then raise exception 'fixture select: %', sel; end if;
    insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, program_id, coach_id, state, version_id, rationale)
      values (a2, 'SURVEY:1', 1, p2, co_pid, 'CLOSED', v, '{"energy": {"maintenanceKcal": 2500}}');
  end;

  -- A3 (coach Evolución): tendencia a la baja en libras (conversión) y empate de la serie representativa; dolor en sustitución.
  a3 := pg_temp.f0_athlete(coE, 'EVOLUCION', 'f5i-a3');
  p3 := pg_temp.f0_seat(a3);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = a3;
  perform pg_temp.f5s(a3, p3, wk - 12, 1, jsonb_build_array(bench, lat_raise), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 225, 8, 2), pg_temp.f5set(2, 225, 8, 2)))), 'LB'));
  perform pg_temp.f5s(a3, p3, wk - 5, 1, jsonb_build_array(bench, lat_raise), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 215, 8, 2), pg_temp.f5set(2, 200, 10, 1)))), 'LB'));
  perform pg_temp.f5s(a3, p3, today, 1, jsonb_build_array(bench, lat_raise), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 205, 8, 2))),
    jsonb_build_object('exercise_index', 1, 'substitution', jsonb_build_object('executed_name', 'Pájaros') || pg_temp.f5audit('PAIN_OR_DISCOMFORT'),
      'sets', jsonb_build_array(pg_temp.f5set(1, 4, 12, 2)))), 'LB', true));

  -- A4 (coach Ignición): tendencia a la baja y dolor. A5 (coach Élite): programa en pausa. A6 (coach Élite): cuenta suspendida.
  a4 := pg_temp.f0_athlete(coI, 'IGNICION', 'f5i-a4');
  p4 := pg_temp.f0_seat(a4);
  a5 := pg_temp.f0_athlete(co, 'ELITE', 'f5i-a5');
  p5 := pg_temp.f0_seat(a5);
  a6 := pg_temp.f0_athlete(co, 'ELITE', 'f5i-a6');
  p6 := pg_temp.f0_seat(a6);
  for x in select value from jsonb_array_elements(jsonb_build_array(jsonb_build_array(a4, p4), jsonb_build_array(a5, p5), jsonb_build_array(a6, p6))) loop
    perform pg_temp.f5s((x ->> 0)::uuid, (x ->> 1)::uuid, wk - 12, 1, jsonb_build_array(bench, custom), pg_temp.f5v2(jsonb_build_array(
      jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 60, 8, 2))))));
    perform pg_temp.f5s((x ->> 0)::uuid, (x ->> 1)::uuid, wk - 5, 1, jsonb_build_array(bench, custom), pg_temp.f5v2(jsonb_build_array(
      jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 57.5, 8, 2))))));
    perform pg_temp.f5s((x ->> 0)::uuid, (x ->> 1)::uuid, today, 1, jsonb_build_array(bench, custom), pg_temp.f5v2(jsonb_build_array(
      jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 55, 8, 2))),
      jsonb_build_object('exercise_index', 1, 'omission', pg_temp.f5audit('PAIN_OR_DISCOMFORT'),
        'sets', jsonb_build_array(jsonb_build_object('set_number', 1, 'status', 'SKIPPED')))), 'KG', true));
  end loop;
  update public.athletes_profile set goal = 'MAINTENANCE' where id in (a4, a5, a6);
  update public.athlete_programs set status = 'PAUSED' where id = p5;
  update public.users_master set account_status = 'SUSPENDED' where id = pg_temp.f0_athlete_uid(a6);
  select md5(string_agg(s.id::text || md5(s.performance_data::text), ',' order by s.id)) into before_hash
    from public.athlete_training_sessions s where s.athlete_id in (a1, a2, a3, a4, a5, a6);
  perform pg_temp.f0_record('I.00', 'Fixture: 6 atletas sintéticos con sesiones de 3 semanas; migración F5.2 '
    || case when installed then 'instalada' else 'AUSENTE' end, true);

  -- ------------------------------------------------------------------ cola real de F4: tarjetas
  cards := pg_temp.f5cards(co, a1);
  c := pg_temp.f5card(cards, 'PERFORMANCE_TREND');
  perform pg_temp.f0_record('I.01', 'Coach Élite: «tendencia de rendimiento a la baja» de Press de Banca en la cola real (RECORDS), con salvaguarda por pérdida de grasa',
    c ->> 'key' = 'performance_trend:' || a1 || ':exercise-press-de-banca' and c ->> 'queue' = 'RECORDS'
      and c ->> 'kind' = 'DECLINING_ENERGY_SAFEGUARD' and c -> 'evidence' -> 'values_kg' = '[126.7, 123.5, 120.3]'::jsonb
      and c -> 'actions' = '["REVIEW","SNOOZE","DISMISS"]'::jsonb and c -> 'link' ->> 'tab' = 'history'
      and c -> 'evidence' -> 'energy' ->> 'safeguard_reason' = 'FAT_LOSS_GOAL' and c -> 'evidence' -> 'energy' ->> 'intake' = 'UNKNOWN',
    coalesce(c::text, left(cards::text, 400)));
  c := pg_temp.f5card(cards, 'PAIN_SIGNAL');
  perform pg_temp.f0_record('I.02', 'Señal de dolor (omisión) en Contacto, sin la nota libre del atleta en la tarjeta',
    c ->> 'key' = 'pain_signal:' || s_today and c ->> 'queue' = 'CONTACT' and c -> 'link' ->> 'tab' = 'history'
      and c -> 'evidence' -> 'items' -> 0 -> 'omission' ->> 'skipped_sets' = '1' and position('molestia' in c::text) = 0,
    coalesce(c::text, left(cards::text, 400)));
  perform pg_temp.f0_record('I.03', 'Sin referencia configurada: no hay tarjeta de volumen (sin valores predeterminados)',
    pg_temp.f5card(cards, 'VOLUME_REFERENCE') is null and jsonb_array_length(cards) = 2, left(cards::text, 300));
  cards := pg_temp.f5cards(co, a2);
  perform pg_temp.f0_record('I.04', 'A2: sustitución que interrumpe y cambio de equipo no generan tendencia; el dolor de una sustitución antigua (> 14 días) no genera tarjeta',
    jsonb_array_length(cards) = 0, cards::text);
  cards := pg_temp.f5cards(coE, a3);
  perform pg_temp.f0_record('I.05', 'Coach Evolución: tendencia (en libras convertidas) y señal de dolor de su atleta',
    pg_temp.f5card(cards, 'PERFORMANCE_TREND') ->> 'kind' = 'DECLINING' and pg_temp.f5card(cards, 'PAIN_SIGNAL') is not null
      and pg_temp.f5card(cards, 'PERFORMANCE_TREND') -> 'evidence' -> 'values_kg' = '[129.3, 123.5, 117.8]'::jsonb, cards::text);
  cards := pg_temp.f5cards(coI, a4);
  perform pg_temp.f0_record('I.06', 'Coach Ignición: ve la señal de dolor pero no la tendencia (no puede editar la rutina)',
    pg_temp.f5card(cards, 'PAIN_SIGNAL') is not null and pg_temp.f5card(cards, 'PERFORMANCE_TREND') is null, cards::text);
  perform pg_temp.f0_record('I.07', 'Programa en pausa: sin tarjetas F5',
    jsonb_array_length(pg_temp.f5cards(co, a5)) = 0, pg_temp.f5cards(co, a5)::text);
  perform pg_temp.f0_record('I.08', 'Cuenta del atleta suspendida: sin tarjetas F5',
    jsonb_array_length(pg_temp.f5cards(co, a6)) = 0, pg_temp.f5cards(co, a6)::text);
  perform pg_temp.f0_record('I.09', 'Otro coach no ve tarjetas de un atleta que no es suyo',
    jsonb_array_length(pg_temp.f5cards(co2, a1)) = 0);
  perform pg_temp.f0_expect('I.10', 'Super Admin no tiene cola (regla de F4)', pg_temp.f5t(sa, 'READ', '{}'), 'TRIAGE_ACCESS_DENIED');

  -- ------------------------------------------------------------------ decisiones: misma evidencia no duplica, dato nuevo reabre
  c := pg_temp.f5card(pg_temp.f5cards(co, a1), 'PERFORMANCE_TREND');
  out := pg_temp.f5t(co, 'DISMISS', jsonb_build_object('request_id', gen_random_uuid(), 'athlete_id', a1, 'card_key', c ->> 'key',
    'fact_stamp', c ->> 'stamp', 'expected_revision', 0, 'reason', 'HANDLED'));
  perform pg_temp.f0_record('I.11', 'Descartar la tendencia: APPLIED y deja de estar abierta; aparece en Descartadas',
    pg_temp.f5ij(out) ->> 'status' = 'APPLIED' and pg_temp.f5card(pg_temp.f5cards(co, a1), 'PERFORMANCE_TREND') is null
      and pg_temp.f5card(pg_temp.f5cards(co, a1, 'DISMISSED'), 'PERFORMANCE_TREND') is not null, left(out, 300));
  perform pg_temp.f0_expect('I.12', 'Pedir información no está disponible para estas categorías (solo revisar, aplazar o descartar)',
    pg_temp.f5t(co, 'REQUEST_INFO', jsonb_build_object('request_id', gen_random_uuid(), 'athlete_id', a1,
      'card_key', pg_temp.f5card(pg_temp.f5cards(co, a1), 'PAIN_SIGNAL') ->> 'key',
      'fact_stamp', pg_temp.f5card(pg_temp.f5cards(co, a1), 'PAIN_SIGNAL') ->> 'stamp', 'expected_revision', 0)), 'NOT_ALLOWED');
  out := pg_temp.f5t(co, 'BATCH', jsonb_build_object('request_id', gen_random_uuid(), 'action', 'DISMISS', 'items', jsonb_build_array(
    jsonb_build_object('athlete_id', a1, 'card_key', pg_temp.f5card(pg_temp.f5cards(co, a1), 'PAIN_SIGNAL') ->> 'key',
      'fact_stamp', pg_temp.f5card(pg_temp.f5cards(co, a1), 'PAIN_SIGNAL') ->> 'stamp', 'expected_revision', 0))));
  perform pg_temp.f0_record('I.13', 'Una señal de dolor no se descarta en lote (se atiende una a una)',
    pg_temp.f5ij(out) -> 'items' -> 0 ->> 'status' = 'NOT_ALLOWED' and pg_temp.f5card(pg_temp.f5cards(co, a1), 'PAIN_SIGNAL') is not null,
    left(out, 300));
  -- Dato nuevo: otra sesión hoy (otro día de rutina) con un valor aún menor → nueva terna B > C > D → sello nuevo → reabre.
  perform pg_temp.f5s(a1, p1, today, 2, jsonb_build_array(bench), pg_temp.f5v2(jsonb_build_array(
    jsonb_build_object('exercise_index', 0, 'sets', jsonb_build_array(pg_temp.f5set(1, 92.5, 8, 2))))), now() - interval '30 seconds');
  cards := pg_temp.f5cards(co, a1);
  c := pg_temp.f5card(cards, 'PERFORMANCE_TREND');
  perform pg_temp.f0_record('I.14', 'Evidencia nueva relevante: la misma tarjeta (misma clave) se reabre con otro sello y sin duplicarse',
    c ->> 'state' = 'OPEN' and c -> 'evidence' -> 'values_kg' = '[123.5, 120.3, 117.2]'::jsonb
      and (select count(*) from jsonb_array_elements(cards) y where y ->> 'category' = 'PERFORMANCE_TREND') = 1, coalesce(c::text, cards::text));
  out := pg_temp.f5t(co, 'SNOOZE', jsonb_build_object('request_id', gen_random_uuid(), 'athlete_id', a1, 'card_key', c ->> 'key',
    'fact_stamp', c ->> 'stamp', 'expected_revision', (c ->> 'revision')::integer, 'days', 3));
  perform pg_temp.f0_record('I.15', 'Aplazar 3 días: queda en Aplazadas hasta su fecha',
    pg_temp.f5ij(out) ->> 'status' = 'APPLIED' and pg_temp.f5card(pg_temp.f5cards(co, a1, 'SNOOZED'), 'PERFORMANCE_TREND') is not null, left(out, 300));

  -- ------------------------------------------------------------------ lectura del coach (READ)
  out := pg_temp.f5i(co, 'READ', jsonb_build_object('athlete_id', a1));
  j := pg_temp.f5ij(out);
  perform pg_temp.f0_record('I.20', 'READ del coach asignado: reglas versionadas, ventana de 8 semanas y puede editar referencias (Élite)',
    j ->> 'rules_version' = 'f5-insights-1' and j ->> 'classification_version' = 'f5-muscle-groups-1'
      and (j -> 'window' ->> 'weeks')::integer = 8 and j ->> 'can_edit_references' = 'true' and (j -> 'window' ->> 'sessions')::integer = 4,
    left(out, 400));
  r := (select v from jsonb_array_elements(j -> 'volume') v where v ->> 'week_start' = wk::text and v ->> 'group' = 'CHEST');
  perform pg_temp.f0_record('I.21', 'Volumen de la semana (Pecho): solo series completadas con repeticiones; RIR 0–4 = 4, RIR 5 = 2, > 5 = 1, sin RIR = 1 (no cuentan 0 reps ni omitidas)',
    r = jsonb_build_object('week_start', wk, 'group', 'CHEST', 'rir_0_4', 4, 'rir_5', 2, 'rir_gt_5', 1, 'unrecorded', 1, 'total', 8),
    coalesce(r::text, (j -> 'volume')::text));
  perform pg_temp.f0_record('I.22', 'La sustitución con catálogo cuenta en el grupo del ejercicio ejecutado (Hombros) y el personalizado queda sin clasificar',
    (select (v ->> 'total')::integer from jsonb_array_elements(j -> 'volume') v where v ->> 'week_start' = wk::text and v ->> 'group' = 'SHOULDERS') = 2
      and (select (v ->> 'total')::integer from jsonb_array_elements(j -> 'volume') v where v ->> 'week_start' = wk::text and v ->> 'group' = 'UNCLASSIFIED') = 1,
    (j -> 'volume')::text);
  perform pg_temp.f0_record('I.23', 'Semana anterior: la sustitución D4 sin catálogo queda sin clasificar (no se asigna en silencio)',
    (select (v ->> 'total')::integer from jsonb_array_elements(j -> 'volume') v where v ->> 'week_start' = (wk - 7)::text and v ->> 'group' = 'UNCLASSIFIED') = 1,
    (j -> 'volume')::text);
  r := (select t from jsonb_array_elements(j -> 'trends') t where t ->> 'identity' = 'exercise-press-de-banca');
  perform pg_temp.f0_record('I.24', 'Tendencia: tres observaciones comparables A > B > C con la serie de mayor e1RM de cada sesión (sin elegir a posteriori)',
    r ->> 'status' = 'DECLINING' and r -> 'values_kg' = '[123.5, 120.3, 117.2]'::jsonb
      and r -> 'observations' -> 1 -> 'observation' ->> 'set_number' = '1' and r -> 'limitations' ? 'UNVERIFIED_CONDITIONS',
    coalesce(r::text, (j -> 'trends')::text));
  r := (select t from jsonb_array_elements(j -> 'trends') t where t ->> 'identity' = 'exercise-elevaciones-laterales');
  perform pg_temp.f0_record('I.25', 'Identificado por nombre exacto (marcado) y la sustitución interrumpe su serie',
    r ->> 'status' = 'NOT_EVALUABLE' and r ->> 'reason' = 'SUBSTITUTED' and r -> 'limitations' ? 'IDENTIFIED_BY_NAME', coalesce(r::text, (j -> 'trends')::text));
  r := (select t from jsonb_array_elements(j -> 'trends') t where t ->> 'identity' = 'exercise-elevaciones-laterales-en-polea');
  perform pg_temp.f0_record('I.26', 'El sustituto con catálogo tiene su propia serie (1 aparición: insuficiente)',
    r ->> 'status' = 'INSUFFICIENT' and (r ->> 'occurrences')::integer = 1, coalesce(r::text, (j -> 'trends')::text));
  perform pg_temp.f0_record('I.27', 'Personalizado y sustitución sin catálogo: «no comparables», nunca asignados a una entrada del catálogo',
    exists (select 1 from jsonb_array_elements(j -> 'not_comparable') v where v ->> 'name' = 'Mi ejercicio' and v ->> 'reason' = 'CUSTOM')
      and exists (select 1 from jsonb_array_elements(j -> 'not_comparable') v where v ->> 'name' = 'Plancha con disco'
        and v ->> 'reason' = 'SUBSTITUTE_WITHOUT_CATALOG_ID'), (j -> 'not_comparable')::text);
  perform pg_temp.f0_record('I.28', 'Señales de dolor en la lectura del coach: con la nota del atleta y fecha',
    j -> 'pain_signals' -> 0 ->> 'session_id' = s_today::text and j -> 'pain_signals' -> 0 -> 'items' -> 0 -> 'omission' ->> 'note' = 'molestia en la rodilla',
    (j -> 'pain_signals')::text);
  perform pg_temp.f0_record('I.29', 'Contexto energético sin plan: objetivo FAT_LOSS (salvaguarda), kcal desconocidas, consumo desconocido',
    j -> 'energy' ->> 'goal' = 'FAT_LOSS' and j -> 'energy' ->> 'status' = 'PARTIAL' and j -> 'energy' -> 'plan_kcal' = 'null'::jsonb
      and j -> 'energy' -> 'planned_deficit' = 'null'::jsonb and j -> 'energy' ->> 'intake' = 'UNKNOWN' and j -> 'energy' ->> 'safeguard' = 'true',
    (j -> 'energy')::text);
  perform pg_temp.f0_record('I.30', 'Sin referencias: «Sin referencia configurada» en todos los grupos (ninguna cifra inventada)',
    not exists (select 1 from jsonb_array_elements(j -> 'references') v where v -> 'effective' <> 'null'::jsonb)
      and (select v ->> 'status' from jsonb_array_elements(j -> 'reference_status') v where v ->> 'week_start' = wk::text and v ->> 'group' = 'CHEST') = 'NO_REFERENCE',
    (j -> 'reference_status')::text);

  j := pg_temp.f5ij(pg_temp.f5i(co, 'READ', jsonb_build_object('athlete_id', a2)));
  perform pg_temp.f0_record('I.31', 'Contexto energético con plan efectivo hoy (2100) y mantenimiento estimado F2 (2500): déficit planificado de 400 kcal; consumo desconocido',
    j -> 'energy' ->> 'status' = 'COMPLETE' and (j -> 'energy' ->> 'planned_balance_kcal')::numeric = -400
      and j -> 'energy' ->> 'planned_deficit' = 'true' and j -> 'energy' ->> 'safeguard_reason' = 'PLANNED_DEFICIT'
      and j -> 'energy' ->> 'maintenance_source' = 'F2_PROPOSAL_ESTIMATE' and j -> 'energy' ->> 'intake' = 'UNKNOWN', (j -> 'energy')::text);
  perform pg_temp.f0_record('I.32', 'Sustitución que interrumpe la comparación del prescrito y cambio de equipo que la impide',
    (select t ->> 'reason' from jsonb_array_elements(j -> 'trends') t where t ->> 'identity' = 'exercise-press-de-banca') = 'SUBSTITUTED'
      and (select t ->> 'reason' from jsonb_array_elements(j -> 'trends') t where t ->> 'identity' = 'exercise-sentadilla-libre') = 'EQUIPMENT_CHANGED',
    (j -> 'trends')::text);
  j := pg_temp.f5ij(pg_temp.f5i(coE, 'READ', jsonb_build_object('athlete_id', a3)));
  r := (select t from jsonb_array_elements(j -> 'trends') t where t ->> 'identity' = 'exercise-press-de-banca');
  perform pg_temp.f0_record('I.33', 'Libras convertidas a kg (0,45359237) y empate de e1RM resuelto por la serie de menor número',
    r -> 'values_kg' = '[129.3, 123.5, 117.8]'::jsonb and r -> 'observations' -> 0 -> 'observation' ->> 'set_number' = '1'
      and r -> 'observations' -> 1 -> 'observation' ->> 'set_number' = '1', coalesce(r::text, (j -> 'trends')::text));
  perform pg_temp.f0_record('I.34', 'Coach Evolución puede editar referencias; Ignición no',
    j ->> 'can_edit_references' = 'true'
      and pg_temp.f5ij(pg_temp.f5i(coI, 'READ', jsonb_build_object('athlete_id', a4))) ->> 'can_edit_references' = 'false');
  j := pg_temp.f5ij(pg_temp.f5i(sa, 'READ', jsonb_build_object('athlete_id', a1)));
  perform pg_temp.f0_record('I.35', 'Super Admin: lectura sí, edición de referencias no', j ->> 'ok' = 'true' and j ->> 'can_edit_references' = 'false');
  perform pg_temp.f0_expect('I.36', 'Otro coach no lee al atleta', pg_temp.f5i(co2, 'READ', jsonb_build_object('athlete_id', a1)), 'INSIGHTS_ACCESS_DENIED');
  perform pg_temp.f0_expect('I.37', 'El propio atleta no usa esta lectura del coach', pg_temp.f5i(a1u, 'READ', jsonb_build_object('athlete_id', a1)), 'INSIGHTS_ACCESS_DENIED');
  perform pg_temp.f0_expect('I.38', 'Sin sesión: AUTH_REQUIRED', pg_temp.f5i(null, 'READ', jsonb_build_object('athlete_id', a1)), 'INSIGHTS_AUTH_REQUIRED');
  perform pg_temp.f0_expect('I.39', 'Claves desconocidas: PAYLOAD_INVALID', pg_temp.f5i(co, 'READ', jsonb_build_object('athlete_id', a1, 'weeks', 52)), 'PAYLOAD_INVALID');

  -- ------------------------------------------------------------------ referencias MV/MEV/MRV del coach
  req := gen_random_uuid();
  out := pg_temp.f5i(co, 'SET_REFERENCE', jsonb_build_object('request_id', req, 'scope', 'ATHLETE', 'athlete_id', a1,
    'muscle_group', 'CHEST', 'mv', 1, 'mev', 2, 'mrv', 2, 'expected_revision', 0));
  perform pg_temp.f0_record('I.40', 'Coach Élite fija una referencia del atleta (Pecho 1/2/2): revisión 1 con autor COACH y fecha del servidor',
    pg_temp.f5ij(out) ->> 'status' = 'APPLIED' and pg_temp.f5ij(out) -> 'reference' ->> 'revision' = '1'
      and pg_temp.f5ij(out) -> 'reference' ->> 'set_by_role' = 'COACH', left(out, 300));
  out := pg_temp.f5i(co, 'SET_REFERENCE', jsonb_build_object('request_id', req, 'scope', 'ATHLETE', 'athlete_id', a1,
    'muscle_group', 'CHEST', 'mv', 1, 'mev', 2, 'mrv', 2, 'expected_revision', 0));
  perform pg_temp.f0_record('I.41', 'Misma petición repetida: mismo resultado (replayed), sin revisión nueva',
    pg_temp.f5ij(out) ->> 'replayed' = 'true'
      and pg_temp.f5count(format('select count(*) from private.training_volume_references where athlete_id = %L', a1)) = 1, left(out, 300));
  perform pg_temp.f0_expect('I.42', 'Reutilizar el id de petición para otra cosa: REQUEST_REUSED',
    pg_temp.f5i(co, 'SET_REFERENCE', jsonb_build_object('request_id', req, 'scope', 'ATHLETE', 'athlete_id', a1,
      'muscle_group', 'CHEST', 'mv', 1, 'mev', 2, 'mrv', 3, 'expected_revision', 0)), 'REQUEST_REUSED');
  out := pg_temp.f5ref(co, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a1, 'muscle_group', 'CHEST', 'mrv', 9, 'expected_revision', 0));
  perform pg_temp.f0_record('I.43', 'Revisión esperada obsoleta: CONFLICT con la revisión vigente (no se sobrescribe)',
    pg_temp.f5ij(out) ->> 'status' = 'CONFLICT' and pg_temp.f5ij(out) ->> 'current_revision' = '1', left(out, 300));
  perform pg_temp.f0_expect('I.44', 'Incoherente (MV > MEV): REFERENCE_INCOHERENT',
    pg_temp.f5ref(co, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a1, 'muscle_group', 'BACK', 'mv', 8, 'mev', 6, 'expected_revision', 0)),
    'REFERENCE_INCOHERENT');
  perform pg_temp.f0_expect('I.45', 'Fuera de rango (101) o decimal: REFERENCE_INVALID',
    pg_temp.f5ref(co, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a1, 'muscle_group', 'BACK', 'mrv', 101, 'expected_revision', 0)),
    'REFERENCE_INVALID');
  perform pg_temp.f0_expect('I.46', 'Decimal: REFERENCE_INVALID',
    pg_temp.f5ref(co, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a1, 'muscle_group', 'BACK', 'mrv', 10.5, 'expected_revision', 0)),
    'REFERENCE_INVALID');
  perform pg_temp.f0_expect('I.47', 'Grupo inexistente o vacío: REFERENCE_INVALID',
    pg_temp.f5ref(co, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a1, 'muscle_group', 'NECK', 'mrv', 10, 'expected_revision', 0)),
    'REFERENCE_INVALID');
  perform pg_temp.f0_expect('I.48', 'Coach Ignición no configura referencias: PLAN_REQUIRED',
    pg_temp.f5ref(coI, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a4, 'muscle_group', 'CHEST', 'mrv', 10, 'expected_revision', 0)),
    'PLAN_REQUIRED');
  perform pg_temp.f0_expect('I.49', 'Otro coach no configura referencias de un atleta ajeno',
    pg_temp.f5ref(co2, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a1, 'muscle_group', 'CHEST', 'mrv', 10, 'expected_revision', 0)),
    'INSIGHTS_ACCESS_DENIED');
  perform pg_temp.f0_expect('I.50', 'Super Admin no configura referencias',
    pg_temp.f5ref(sa, jsonb_build_object('scope', 'COACH_DEFAULT', 'muscle_group', 'CHEST', 'mrv', 10, 'expected_revision', 0)),
    'INSIGHTS_ACCESS_DENIED');
  cards := pg_temp.f5cards(co, a1);
  c := pg_temp.f5card(cards, 'VOLUME_REFERENCE');
  perform pg_temp.f0_record('I.51', 'Con MRV configurado y 4 series RIR 0–4 > 2: tarjeta de volumen en Registros, enlazada a Entreno, con salvaguarda',
    c ->> 'key' = 'volume_reference:' || a1 || ':chest:' || wk and c ->> 'kind' = 'ABOVE_MRV_ENERGY_SAFEGUARD'
      and c -> 'link' ->> 'tab' = 'training' and (c -> 'evidence' ->> 'rir_0_4')::integer = 4 and (c -> 'evidence' ->> 'mrv')::integer = 2
      and c -> 'evidence' ->> 'incomplete' = 'true', coalesce(c::text, cards::text));
  out := pg_temp.f5ref(co, jsonb_build_object('scope', 'COACH_DEFAULT', 'muscle_group', 'SHOULDERS', 'mev', 4, 'mrv', 20, 'expected_revision', 0));
  j := pg_temp.f5ij(pg_temp.f5i(co, 'READ', jsonb_build_object('athlete_id', a1)));
  perform pg_temp.f0_record('I.52', 'Referencia general del coach aplicada al atleta (Hombros) y estado por debajo de MEV en la semana',
    pg_temp.f5ij(out) ->> 'status' = 'APPLIED'
      and (select v -> 'effective' ->> 'scope' from jsonb_array_elements(j -> 'references') v where v ->> 'group' = 'SHOULDERS') = 'COACH_DEFAULT'
      and (select v ->> 'status' from jsonb_array_elements(j -> 'reference_status') v where v ->> 'week_start' = wk::text and v ->> 'group' = 'SHOULDERS') = 'BELOW_MEV',
    (j -> 'reference_status')::text);
  out := pg_temp.f5ref(co, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a1, 'muscle_group', 'CHEST', 'expected_revision', 1), 'CLEAR_REFERENCE');
  perform pg_temp.f0_record('I.53', 'Borrar = revisión nueva vacía (se conserva la anterior); la tarjeta de volumen desaparece',
    pg_temp.f5ij(out) ->> 'status' = 'APPLIED' and pg_temp.f5ij(out) -> 'reference' ->> 'revision' = '2'
      and pg_temp.f5count(format('select count(*) from private.training_volume_references where athlete_id = %L and muscle_group = %L', a1, 'CHEST')) = 2
      and pg_temp.f5card(pg_temp.f5cards(co, a1), 'VOLUME_REFERENCE') is null, left(out, 300));
  out := pg_temp.f5ref(co, jsonb_build_object('scope', 'ATHLETE', 'athlete_id', a1, 'muscle_group', 'CHEST', 'expected_revision', 2), 'CLEAR_REFERENCE');
  perform pg_temp.f0_record('I.54', 'Borrar algo ya vacío: UNCHANGED (sin revisión nueva)', pg_temp.f5ij(out) ->> 'status' = 'UNCHANGED', left(out, 300));
  perform pg_temp.f0_expect('I.55', 'service_role no puede modificar referencias (sin permisos sobre la tabla)',
    pg_temp.f0_as_service('update private.training_volume_references set mrv = 50 returning 1'), '^ERR:');
  begin
    update private.training_volume_references set mrv = 50;
    perform pg_temp.f0_record('I.56', 'UPDATE directo como propietario bloqueado por el disparador', false);
  exception when others then
    perform pg_temp.f0_record('I.56', 'UPDATE directo como propietario bloqueado por el disparador', sqlerrm = 'GENESIS_TRAINING_REFERENCE_APPEND_ONLY', sqlerrm);
  end;
  perform pg_temp.f0_expect('I.57', 'La tabla de referencias no es legible por clientes autenticados',
    pg_temp.f0_as(co, 'select count(*)::text from private.training_volume_references'), '^ERR:42501');
  perform pg_temp.f0_expect('I.58', 'Las filas de hechos no son ejecutables por clientes autenticados',
    pg_temp.f0_as(co, format('select count(*)::text from private.genesis_training_insight_rows(array[%L::uuid], null, now(), %L)', a1, 'READ')),
    '^ERR:42501');

  -- ------------------------------------------------------------------ reasignación
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(co2) where id = a1;
  update public.athlete_programs set coach_id = pg_temp.f0_coach_pid(co2) where id = p1;
  cards := pg_temp.f5cards(co2, a1);
  perform pg_temp.f0_record('I.60', 'Reasignación: el coach nuevo empieza en limpio (tarjetas abiertas, sin decisiones ni referencias del anterior)',
    pg_temp.f5card(cards, 'PERFORMANCE_TREND') ->> 'state' = 'OPEN' and pg_temp.f5card(cards, 'PERFORMANCE_TREND') ->> 'revision' = '0'
      and pg_temp.f5card(cards, 'VOLUME_REFERENCE') is null and jsonb_array_length(pg_temp.f5cards(co, a1)) = 0
      and pg_temp.f5ij(pg_temp.f5i(co2, 'READ', jsonb_build_object('athlete_id', a1))) -> 'references' -> 0 -> 'coach_default' = 'null'::jsonb,
    cards::text);
  perform pg_temp.f0_expect('I.61', 'El coach anterior ya no lee al atleta', pg_temp.f5i(co, 'READ', jsonb_build_object('athlete_id', a1)), 'INSIGHTS_ACCESS_DENIED');

  -- ------------------------------------------------------------------ nada se modifica automáticamente
  select count(*) into n from public.athlete_training_sessions s where s.athlete_id in (a1, a2, a3, a4, a5, a6);
  perform pg_temp.f0_record('I.62', 'Leer, decidir y configurar no cambia sesiones, rutinas ni nutrición (solo la sesión añadida por la prueba)',
    n = 20 and (select md5(string_agg(s.id::text || md5(s.performance_data::text), ',' order by s.id)) from public.athlete_training_sessions s
      where s.athlete_id in (a1, a2, a3, a4, a5, a6) and not (s.athlete_id = a1 and s.routine_day = 2)) = before_hash, n::text);
end
$f5$;
