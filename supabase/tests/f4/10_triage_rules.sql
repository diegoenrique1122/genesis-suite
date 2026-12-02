-- GENESIS F4 · Reglas de la bandeja con «ahora» explícito (solo funciones private; nunca un parámetro público de «ahora»).
--   GENESIS_LAB=genesis-f4 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f4 [--with-migration ...]
-- Arnés de F0: cuentas f0-*@example.test en UNA transacción que siempre se revierte.
-- Casos del encargo: 71:59 frente a 72 h, día 14/15, sin registros previos, programa futuro, pausa, descanso, calendario
-- desconocido, nutrición sin diario, hitos 27/28 y 55/56, renovación exacta y programas cortos, métricas con contexto
-- desconocido, peso sin expectativa y deduplicación por episodio.

-- Lunes 00:00 (Bogotá) de hace 8 semanas: los programas de 12 semanas siguen vigentes el día en que se ejecute la suite.
create function pg_temp.f4_s() returns timestamptz language sql stable as $$
  select (date_trunc('week', statement_timestamp() at time zone 'America/Bogota') - interval '8 weeks') at time zone 'America/Bogota';
$$;

create function pg_temp.f4_program(p_athlete uuid, p_status text, p_starts timestamptz, p_ends timestamptz, p_focus text default null)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit,
    starts_at, ends_at, status)
  select ap.id, ap.coach_id, ap.b2c_plan,
    coalesce(p_focus, case when ap.b2c_plan = 'IGNICION' then 'TRAINING' else 'BOTH' end),
    greatest(1, extract(day from (p_ends - p_starts))::integer), 'DAY', p_starts, p_ends, p_status
  from public.athletes_profile ap where ap.id = p_athlete
  returning id into v;
  return v;
end;
$$;

create function pg_temp.f4_schedule(p_athlete uuid, p_coach uuid, p_from date, p_training smallint[], p_rest smallint[])
returns void language sql as $$
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
  values (p_athlete, p_from, 'America/Bogota', p_training, p_rest, p_coach, 'COACH');
$$;

create function pg_temp.f4_session(p_athlete uuid, p_program uuid, p_at timestamptz, p_day integer default 1)
returns uuid language sql as $$
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, performance_data, completed_at)
  select p_program, p_athlete, ap.coach_id, p_day, (p_at at time zone 'America/Bogota')::date, 'America/Bogota',
    '{"title":"F4","exercises":[]}'::jsonb, '{}'::jsonb, p_at
  from public.athletes_profile ap where ap.id = p_athlete
  returning id;
$$;

create function pg_temp.f4_event(p_athlete uuid, p_action text, p_at timestamptz, p_status text default 'REALIZADO')
returns void language sql as $$
  insert into private.discipline_day_events (request_id, athlete_id, local_date, action, item_key, actor_id, actor_role,
    item_revision, day_revision, after, created_at)
  select gen_random_uuid(), p_athlete, (p_at at time zone 'America/Bogota')::date, p_action,
    case p_action when 'DECLARE_MEAL' then 'meal:x:y' when 'DECLARE_TRAINING' then 'training' else lower(p_action) end,
    ap.user_id, 'ATHLETE', 1, 1,
    case when p_action in ('DECLARE_MEAL', 'DECLARE_TRAINING') then jsonb_build_object('status', p_status) else '{"water":2}'::jsonb end,
    p_at
  from public.athletes_profile ap where ap.id = p_athlete;
$$;

create function pg_temp.f4_inact(p_athlete uuid, p_now timestamptz) returns jsonb language sql stable as $$
  select private.genesis_triage_inactivity(p_athlete, private.genesis_triage_zone(p_athlete), p_now);
$$;

create function pg_temp.f4_facts(p_athlete uuid, p_now timestamptz) returns jsonb language sql stable as $$
  select private.genesis_triage_program_facts(p_athlete, private.genesis_triage_zone(p_athlete), p_now);
$$;

create function pg_temp.f4_cards(p_coach_uid uuid, p_now timestamptz, p_athlete uuid default null)
returns setof jsonb language sql stable as $$
  select to_jsonb(c) from public.coaches_profile cp,
    private.genesis_triage_cards(cp.id, cp.user_id, cp.b2b_plan, p_now, p_athlete) c
  where cp.user_id = p_coach_uid;
$$;

do $f4$
declare
  s timestamptz := pg_temp.f4_s();
  tz text := 'America/Bogota';
  ce uuid; cv uuid; ci uuid;
  a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; a6 uuid; a7 uuid; a8 uuid; a9 uuid; a10 uuid; a11 uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid; p7 uuid; p8 uuid; p9 uuid; p10 uuid;
  j jsonb; k1 text; k2 text; mon date; f jsonb; c jsonb;
  ver uuid := gen_random_uuid(); meal uuid := gen_random_uuid(); d date; i integer;
begin
  -- ---------------------------------------------------------------------------------------------- reglas puras
  perform pg_temp.f0_record('R.01', 'Inactividad: 71:59:59 no alerta; 72 h menos 1 µs no alerta; 72:00:00 exactas sí',
    not private.genesis_triage_inactive(s, s + interval '71:59:59')
    and not private.genesis_triage_inactive(s, s + interval '72 hours' - interval '1 microsecond')
    and private.genesis_triage_inactive(s, s + interval '72 hours') and not private.genesis_triage_inactive(null, s));
  perform pg_temp.f0_record('R.02', 'Día del programa (zona explícita): Día 1 = fecha de inicio; 14 a las 23:59, 15 a las 00:00; antes del inicio ≤ 0',
    private.genesis_triage_program_day(s, tz, s) = 1
    and private.genesis_triage_program_day(s, tz, s + interval '13 days 23:59:59') = 14
    and private.genesis_triage_program_day(s, tz, s + interval '14 days') = 15
    and private.genesis_triage_program_day(s + interval '23 hours 30 minutes', tz, s + interval '1 day') = 2
    and private.genesis_triage_program_day(s, tz, s - interval '1 hour') = 0);
  perform pg_temp.f0_record('R.03', 'Día del programa con cambio de hora (Europe/Madrid, 25 oct 2026): cuenta fechas locales, no bloques de 24 h',
    private.genesis_triage_program_day('2026-10-20 22:00+00', 'Europe/Madrid', '2026-11-03 22:59:59+00') = 14
    and private.genesis_triage_program_day('2026-10-20 22:00+00', 'Europe/Madrid', '2026-11-03 23:00:00+00') = 15);
  perform pg_temp.f0_record('R.04', 'Renovación: 12 semanas → fin − 14 días; 10 semanas exactas → fin − 14 días (≥ 10 semanas)',
    private.genesis_triage_renewal_from(s, s + interval '84 days') = s + interval '70 days'
    and private.genesis_triage_renewal_from(s, s + interval '70 days') = s + interval '56 days');
  perform pg_temp.f0_record('R.05', 'Renovación de programas cortos: 80 % exacto de la duración efectiva (69 d → 55 d 4 h 48 min; 28 d → 22 d 9 h 36 min)',
    private.genesis_triage_renewal_from(s, s + interval '69 days') = s + interval '55 days 4 hours 48 minutes'
    and private.genesis_triage_renewal_from(s, s + interval '28 days') = s + interval '22 days 9 hours 36 minutes'
    and private.genesis_triage_renewal_from(s, s) is null and private.genesis_triage_renewal_from(null, s) is null);
  perform pg_temp.f0_record('R.06', 'Hitos (programa de 12 semanas): 27 días completos no; 28 sí; ventana de 14 días; 55 no; 56 sí; solo el último',
    private.genesis_triage_milestone(s, s + interval '84 days', tz, s + interval '28 days' - interval '1 second') is null
    and private.genesis_triage_milestone(s, s + interval '84 days', tz, s + interval '28 days') = 28
    and private.genesis_triage_milestone(s, s + interval '84 days', tz, s + interval '41 days 23 hours') = 28
    and private.genesis_triage_milestone(s, s + interval '84 days', tz, s + interval '42 days') is null
    and private.genesis_triage_milestone(s, s + interval '84 days', tz, s + interval '56 days' - interval '1 second') is null
    and private.genesis_triage_milestone(s, s + interval '84 days', tz, s + interval '56 days') = 56
    and private.genesis_triage_milestone(s, s + interval '84 days', tz, s + interval '69 days') = 56
    and private.genesis_triage_milestone(s, s + interval '84 days', tz, s + interval '70 days') is null);
  perform pg_temp.f0_record('R.07', 'Hitos solo si la duración lo permite (28 d: ninguno; 30 d: 28; 56 d: 28 pero no 56) y nunca antes del inicio',
    private.genesis_triage_milestone(s, s + interval '28 days', tz, s + interval '27 days') is null
    and private.genesis_triage_milestone(s, s + interval '30 days', tz, s + interval '28 days') = 28
    and private.genesis_triage_milestone(s, s + interval '56 days', tz, s + interval '28 days') = 28
    and private.genesis_triage_milestone(s, s + interval '56 days', tz, s + interval '55 days 23 hours') is null
    and private.genesis_triage_milestone(s + interval '10 days', s + interval '94 days', tz, s) is null);
  perform pg_temp.f0_record('R.08', 'Caída de cobertura: ≥ 20 puntos con ≥ 5 previstos en ambas semanas (aritmética exacta)',
    private.genesis_triage_coverage_drop(5, 5, 5, 4) and private.genesis_triage_coverage_drop(10, 9, 10, 7)
    and private.genesis_triage_coverage_drop(6, 5, 7, 4)
    and not private.genesis_triage_coverage_drop(5, 5, 5, 5) and not private.genesis_triage_coverage_drop(10, 9, 10, 8)
    and not private.genesis_triage_coverage_drop(5, 5, 4, 0) and not private.genesis_triage_coverage_drop(4, 4, 10, 0)
    and not private.genesis_triage_coverage_drop(0, 0, 0, 0));
  perform pg_temp.f0_record('R.09', 'Parámetros versionados (f4-triage-1): 72 h, 14 días de arranque, 14 días de vencido, hitos 28/56, 20 pp y ≥ 5',
    private.genesis_triage_params() @> '{"rules_version":"f4-triage-1","inactivity_hours":72,"startup_days":14,"expired_window_days":14,"milestone_days":[28,56],"coverage_drop_points":20,"coverage_min_planned":5,"page_size":25}');

  -- ---------------------------------------------------------------------------------------------- fixtures
  ce := pg_temp.f0_coach('ELITE', 'f4-ce');
  cv := pg_temp.f0_coach('EVOLUCION', 'f4-cv');
  ci := pg_temp.f0_coach('IGNICION', 'f4-ci');
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a1');
  p1 := pg_temp.f4_program(a1, 'ACTIVE', s, s + interval '84 days');
  perform pg_temp.f4_schedule(a1, ce, (s at time zone tz)::date, '{1,2,3,4,5}', '{6,7}');

  -- ---------------------------------------------------------------------------------------------- inactividad
  perform pg_temp.f0_record('I.01', 'Sin registros previos: el ancla es el inicio del programa (71:59:59 activo; 72 h inactivo)',
    pg_temp.f4_inact(a1, s + interval '71:59:59') ->> 'status' = 'ACTIVE'
    and pg_temp.f4_inact(a1, s + interval '72 hours') @> '{"status":"INACTIVE","anchor_kind":"PROGRAM_START","hours":72}'
    and (pg_temp.f4_inact(a1, s + interval '72 hours') ->> 'anchor')::timestamptz = s);
  perform pg_temp.f4_session(a1, p1, s + interval '20 days 18 hours');
  j := pg_temp.f4_inact(a1, s + interval '23 days 18 hours');
  perform pg_temp.f0_record('I.02', 'Sesión de Trainer Pro: ancla = instante del servidor (completed_at); 72 h después, inactivo',
    j @> '{"status":"INACTIVE","anchor_kind":"TRAINER_PRO_SESSION"}' and (j ->> 'anchor')::timestamptz = s + interval '20 days 18 hours'
    and pg_temp.f4_inact(a1, s + interval '23 days 17 hours 59 minutes') ->> 'status' = 'ACTIVE', j::text);
  perform pg_temp.f4_event(a1, 'SAVE_HABITS', s + interval '21 days 9 hours');
  perform pg_temp.f4_event(a1, 'LOG_EXTRA_MEAL', s + interval '21 days 10 hours');
  perform pg_temp.f4_event(a1, 'DECLARE_DAY_TYPE', s + interval '21 days 11 hours');
  perform pg_temp.f4_event(a1, 'DECLARE_MEAL', s + interval '21 days 12 hours', 'SIN_REGISTRAR');
  insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
  values (a1, ((s + interval '21 days') at time zone tz)::date, tz, s + interval '21 days 13 hours', 'SCHEDULE', true, '{"state":"NO_PLAN"}', 'f4');
  insert into public.athlete_photos (athlete_id, coach_id, week_number, weight_recorded, created_at, front_path)
  select a1, ap.coach_id, 9001, 70.4, s + interval '21 days 14 hours', 'f4/none.jpg' from public.athletes_profile ap where ap.id = a1;
  j := pg_temp.f4_inact(a1, s + interval '23 days 18 hours');
  perform pg_temp.f0_record('I.03', 'No elegibles: hábitos, comida extra, tipo de día, «sin registrar», contexto capturado y foto/pesaje no mueven el ancla',
    j @> '{"status":"INACTIVE","anchor_kind":"TRAINER_PRO_SESSION"}', j::text);
  perform pg_temp.f4_event(a1, 'DECLARE_MEAL', s + interval '22 days 8 hours', 'NO_REALIZADO');
  j := pg_temp.f4_inact(a1, s + interval '23 days 18 hours');
  perform pg_temp.f0_record('I.04', 'NO_REALIZADO declarado cuenta como contacto/registro (no como éxito): ancla F3, activo',
    j @> '{"status":"ACTIVE","anchor_kind":"F3_DECLARATION"}', j::text);
  j := pg_temp.f4_inact(a1, s + interval '25 days 8 hours');
  perform pg_temp.f0_record('I.05', 'Élite: cada dominio por separado (última sesión y última declaración, sin que una pruebe la otra)',
    j ->> 'status' = 'INACTIVE' and (j ->> 'last_training_at')::timestamptz = s + interval '20 days 18 hours'
    and (j ->> 'last_declaration_at')::timestamptz = s + interval '22 days 8 hours', j::text);

  -- descanso explícito, calendario desconocido, programa futuro, pausa, planes sin cadencia
  a2 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a2');
  p2 := pg_temp.f4_program(a2, 'ACTIVE', s, s + interval '84 days');
  perform pg_temp.f4_schedule(a2, ce, (s at time zone tz)::date, '{1}', '{2,3,4,5,6,7}');
  perform pg_temp.f4_session(a2, p2, s + interval '28 days 18 hours');                 -- lunes 18:00 (día de entreno)
  perform pg_temp.f0_record('I.06', 'Descanso explícito: tras el entreno del lunes, martes y miércoles de descanso no alertan (jueves 19:00, 73 h)',
    pg_temp.f4_inact(a2, s + interval '31 days 19 hours') @> '{"status":"NOT_EVALUABLE","reason":"NO_EXPECTED_ACTIVITY"}');
  perform pg_temp.f0_record('I.07', 'Con un día de entreno previsto y cerrado en el hueco (lunes siguiente), sí alerta',
    pg_temp.f4_inact(a2, s + interval '36 days 19 hours') @> '{"status":"INACTIVE","expected":{"training_schedule":true}}');
  a3 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a3');
  p3 := pg_temp.f4_program(a3, 'ACTIVE', s, s + interval '84 days');
  perform pg_temp.f0_record('I.08', 'Calendario desconocido y sin plan nutricional: seguimiento no evaluable (sin alerta de sesión perdida)',
    pg_temp.f4_inact(a3, s + interval '10 days') @> '{"status":"NOT_EVALUABLE","reason":"NO_EXPECTED_ACTIVITY"}');
  a4 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a4');
  p4 := pg_temp.f4_program(a4, 'SCHEDULED', s + interval '30 days', s + interval '114 days');
  perform pg_temp.f0_record('I.09', 'Programa futuro (aún no iniciado): sin alerta ordinaria',
    pg_temp.f4_inact(a4, s + interval '10 days') @> '{"status":"NOT_APPLICABLE"}');
  update public.athlete_programs set status = 'PAUSED' where id = p3;
  perform pg_temp.f0_record('I.10', 'Pausa: sin alertas (y no se cuenta como inactividad)',
    pg_temp.f4_inact(a3, s + interval '10 days') @> '{"status":"NOT_APPLICABLE","reason":"PAUSED"}');
  update public.athlete_programs set status = 'ACTIVE' where id = p3;
  a5 := pg_temp.f0_athlete(cv, 'EVOLUCION', 'f4-a5');
  p5 := pg_temp.f4_program(a5, 'ACTIVE', s, s + interval '84 days');
  a6 := pg_temp.f0_athlete(ci, 'IGNICION', 'f4-a6');
  p6 := pg_temp.f4_program(a6, 'ACTIVE', s, s + interval '84 days', 'NUTRITION');
  perform pg_temp.f0_record('I.11', 'Evolución e Ignición (incluida solo nutrición sin diario): seguimiento no evaluable, nunca inactividad',
    pg_temp.f4_inact(a5, s + interval '40 days') @> '{"status":"NOT_EVALUABLE","reason":"NO_AUTHORIZED_CADENCE"}'
    and pg_temp.f4_inact(a6, s + interval '40 days') @> '{"status":"NOT_EVALUABLE","reason":"NO_AUTHORIZED_CADENCE"}');
  update public.athlete_programs set status = 'CANCELLED' where id = p4;
  perform pg_temp.f0_record('I.12', 'Programa cancelado o vencido: sin alerta ordinaria',
    pg_temp.f4_inact(a4, s + interval '40 days') @> '{"status":"NOT_APPLICABLE","reason":"NO_ACTIVE_PROGRAM"}'
    and pg_temp.f4_inact(a1, s + interval '85 days') @> '{"status":"NOT_APPLICABLE"}');

  -- día 14 → 15: el MISMO episodio cambia de cola y prioridad; nueva actividad lo resuelve; otra inactividad es otro episodio
  perform pg_temp.f4_schedule(a3, ce, (s at time zone tz)::date, '{1,2,3,4,5,6,7}', '{}');
  select c0 into c from pg_temp.f4_cards(ce, s + interval '13 days 12 hours', a3) c0 where c0 ->> 'category' = 'INACTIVITY';
  k1 := c ->> 'card_key';
  perform pg_temp.f0_record('I.13', 'Día 14: episodio de arranque en la cola de contacto (prioridad administrativa 20, no «riesgo»)',
    c ->> 'queue' = 'CONTACT' and (c ->> 'priority')::int = 20 and c ->> 'kind' = 'STARTUP', coalesce(c::text, 'sin tarjeta'));
  select c0 into j from pg_temp.f4_cards(ce, s + interval '14 days 12 hours', a3) c0 where c0 ->> 'category' = 'INACTIVITY';
  perform pg_temp.f0_record('I.14', 'Día 15: misma clave de episodio, ahora en Registros con prioridad 40 (no es una tarjeta nueva)',
    c ->> 'queue' = 'CONTACT' and j ->> 'card_key' = k1 and j ->> 'queue' = 'RECORDS' and (j ->> 'priority')::int = 40,
    coalesce(c::text, '-') || ' / ' || coalesce(j::text, '-'));
  perform pg_temp.f4_session(a3, p3, s + interval '15 days');
  perform pg_temp.f0_record('I.15', 'Nueva actividad resuelve el episodio (sin tarjeta de inactividad)',
    not exists (select 1 from pg_temp.f4_cards(ce, s + interval '15 days 12 hours', a3) c0 where c0 ->> 'category' = 'INACTIVITY'));
  select c0 ->> 'card_key' into k2 from pg_temp.f4_cards(ce, s + interval '19 days', a3) c0 where c0 ->> 'category' = 'INACTIVITY';
  perform pg_temp.f0_record('I.16', 'Una inactividad posterior es un episodio nuevo (otra clave)', k2 is not null and k2 <> k1, k2);

  -- ---------------------------------------------------------------------------------------------- continuidad
  f := pg_temp.f4_facts(a1, s + interval '70 days' - interval '1 second');
  perform pg_temp.f0_record('P.01', 'Renovación (12 semanas): no antes de fin − 14 días',
    not exists (select 1 from jsonb_array_elements(f) x where x ->> 'category' = 'RENEWAL'), f::text);
  select x into j from jsonb_array_elements(pg_temp.f4_facts(a1, s + interval '70 days')) x where x ->> 'category' = 'RENEWAL';
  perform pg_temp.f0_record('P.02', 'Renovación exacta: desde fin − 14 días, con días restantes (14), fecha de fin y zona; sin cobro ni renovación automática',
    (j ->> 'remaining_days')::int = 14 and (j ->> 'ends_on')::date = ((s + interval '84 days') at time zone tz)::date
    and j ->> 'zone' = tz and (j ->> 'long_program')::boolean and (j ->> 'window_from')::timestamptz = s + interval '70 days'
    and (select count(*) from public.athlete_programs where athlete_id = a1) = 1, coalesce(j::text, '-'));
  a7 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a7');
  p7 := pg_temp.f4_program(a7, 'ACTIVE', s, s + interval '28 days');
  perform pg_temp.f0_record('P.03', 'Programa corto (4 semanas): ventana desde el 80 % (22 d 9 h 36 min)',
    not exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a7, s + interval '22 days 9 hours 35 minutes')) x where x ->> 'category' = 'RENEWAL')
    and exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a7, s + interval '22 days 9 hours 36 minutes')) x where x ->> 'category' = 'RENEWAL'));
  update public.athlete_programs set status = 'PAUSED' where id = p7;
  select x into j from jsonb_array_elements(pg_temp.f4_facts(a7, s + interval '25 days')) x where x ->> 'category' = 'RENEWAL';
  perform pg_temp.f0_record('P.04', 'En pausa: la fecha de fin no se amplía (misma ventana y mismo fin) y no hay hito',
    j ->> 'program_status' = 'PAUSED' and (j ->> 'ends_at')::timestamptz = s + interval '28 days'
    and not exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a7, s + interval '25 days')) x where x ->> 'category' = 'MILESTONE'));
  update public.athlete_programs set status = 'EXPIRED' where id = p7;
  perform pg_temp.f0_record('P.05', 'Vencido reciente: ventana configurable de 14 días (día 13 sí, día 14 no)',
    exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a7, s + interval '41 days 23 hours')) x where x ->> 'category' = 'EXPIRED')
    and not exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a7, s + interval '42 days')) x where x ->> 'category' = 'EXPIRED'));
  p8 := pg_temp.f4_program(a7, 'ACTIVE', s + interval '29 days', s + interval '113 days');
  perform pg_temp.f0_record('P.06', 'Renovación confirmada (programa posterior): resuelve el vencido',
    not exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a7, s + interval '30 days')) x where x ->> 'category' = 'EXPIRED'));
  update public.athlete_programs set status = 'CANCELLED' where id = p8;
  perform pg_temp.f0_record('P.07', 'Programa cancelado: sin recordatorio de renovación ni de vencido',
    pg_temp.f4_facts(a7, s + interval '100 days') = '[]'::jsonb);
  perform pg_temp.f0_record('P.08', 'Hito 27/28: sin datos de registro celebra solo el tiempo (0 sesiones, 0 días con registro); con 28 días completos sí',
    not exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a2, s + interval '27 days 23 hours')) x where x ->> 'category' = 'MILESTONE')
    and exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a2, s + interval '28 days')) x
      where x @> '{"category":"MILESTONE","milestone":28,"sessions_recorded":0,"days_with_records":0}'));
  select x into j from jsonb_array_elements(pg_temp.f4_facts(a1, s + interval '56 days')) x where x ->> 'category' = 'MILESTONE';
  perform pg_temp.f0_record('P.09', 'Hito 55/56 con datos: el último pertinente (56) con sesiones y días registrados; ninguno a 55',
    j @> '{"milestone":56,"sessions_recorded":1,"days_with_records":2}'
    and not exists (select 1 from jsonb_array_elements(pg_temp.f4_facts(a1, s + interval '55 days 23 hours')) x where x ->> 'category' = 'MILESTONE'),
    coalesce(j::text, '-'));

  -- ---------------------------------------------------------------------------------------------- cobertura F3 y peso
  a8 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a8');
  p9 := pg_temp.f4_program(a8, 'ACTIVE', s, s + interval '84 days');
  perform pg_temp.f4_schedule(a8, ce, (s at time zone tz)::date, '{1,2,3,4,5,6,7}', '{}');
  mon := (date_trunc('week', statement_timestamp() at time zone tz))::date;
  for i in 1..14 loop
    d := mon - 15 + i;  -- de mon − 14 a mon − 1
    insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
    values (a8, d, tz, (d::timestamp + interval '7 hours') at time zone tz, 'SCHEDULE', true,
      jsonb_build_object('state', 'PLANNED', 'version_id', ver, 'meals', jsonb_build_array(jsonb_build_object('meal_id', meal, 'meal_number', 1))), 'f4');
    -- semana previa: 7/7 comidas y entrenos; última: comidas 5/7 (−28,6 pp), entrenos 6/7 (−14,3 pp)
    if (i <= 7) or (i >= 8 and i <= 12) then
      perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(a8), d, jsonb_build_object('schema_version', 5, 'time_zone', tz,
        'local_date', d, 'revision', 1, 'meals', jsonb_build_array(jsonb_build_object('key', 'meal:' || ver || ':' || meal, 'status',
          case when i = 3 then 'NO_REALIZADO' else 'REALIZADO' end)),
        'training_declaration', case when i <> 14 then jsonb_build_object('status', 'PARCIAL') end));
    elsif i = 13 then
      perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(a8), d, jsonb_build_object('schema_version', 5, 'time_zone', tz,
        'local_date', d, 'revision', 1, 'meals', '[]'::jsonb, 'training_declaration', jsonb_build_object('status', 'REALIZADO')));
    end if;
  end loop;
  j := private.genesis_triage_coverage_trend(a8, tz, statement_timestamp());
  perform pg_temp.f0_record('M.01', 'Tendencia: caída de comidas 7/7 → 5/7 (≥ 20 pp, ≥ 5 previstos) con denominadores visibles; entrenos 7/7 → 6/7 no alerta',
    jsonb_array_length(j) = 1 and j -> 0 @> '{"scope":"NUTRITION","prev_planned":7,"prev_registered":7,"last_planned":7,"last_registered":5,"rule":"f4-coverage-drop-1"}',
    j::text);
  select x into c from pg_temp.f4_cards(ce, statement_timestamp(), a8) x where x ->> 'category' = 'COVERAGE';
  perform pg_temp.f0_record('M.05', 'Tarjeta de tendencia (Élite, coach Élite, programa ACTIVO): Registros, prioridad 60, clave por ámbito y semana',
    c ->> 'queue' = 'RECORDS' and (c ->> 'priority')::int = 60 and c ->> 'kind' = 'NUTRITION'
    and c ->> 'card_key' = 'coverage:nutrition:' || a8 || ':' || (mon - 7), coalesce(c::text, '-'));
  perform pg_temp.f0_record('M.02', 'NO_REALIZADO cuenta como registro en la cobertura (no como realizado)',
    (select sum(nutrition_registered) from private.genesis_triage_coverage_days(a8, mon - 14, mon - 8)) = 7);
  delete from private.discipline_day_contexts where athlete_id = a8 and local_date between mon - 7 and mon - 5;
  j := private.genesis_triage_coverage_trend(a8, tz, statement_timestamp());
  perform pg_temp.f0_record('M.03', 'Contexto desconocido (3 días sin previsto capturado): no aporta denominador; con 4 previstos no hay alerta',
    jsonb_array_length(j) = 0 and (select count(*) from private.genesis_triage_coverage_days(a8, mon - 7, mon - 1)
      where nutrition_planning = 'UNKNOWN') = 3, j::text);
  a9 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a9');
  p10 := pg_temp.f4_program(a9, 'ACTIVE', s, s + interval '84 days');
  perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(a9), mon - 3, '{"meals":[{"meal_num":1,"status":"YES"}],"training":{"completed":"YES"}}');
  perform pg_temp.f0_record('M.04', 'Registro LEGACY: se identifica y no cuenta; el futuro y el día abierto no se evalúan (solo semanas cerradas)',
    (select nutrition_planning = 'LEGACY' and nutrition_planned = 0 from private.genesis_triage_coverage_days(a9, mon - 3, mon - 3))
    and private.genesis_triage_coverage_trend(a9, tz, statement_timestamp()) = '[]'::jsonb);
  -- peso: un pesaje, varios pesajes y ninguna expectativa definida por el coach → nunca hay tarjeta de peso
  insert into public.athlete_photos (athlete_id, coach_id, week_number, weight_recorded, created_at, front_path)
  select a9, ap.coach_id, w, 80 - w, s + make_interval(days => 7 * w), 'f4/w.jpg' from public.athletes_profile ap, generate_series(1, 6) w where ap.id = a9;
  perform pg_temp.f0_record('W.01', 'Peso: sin expectativa medible definida por el coach no hay tarjeta (ni con un pesaje ni con seis semanas comparables)',
    not exists (select 1 from pg_temp.f4_cards(ce, statement_timestamp()) x where x ->> 'category' ilike '%WEIGHT%' or x::text ilike '%weight%'));

  -- ---------------------------------------------------------------------------------------------- deduplicación
  perform pg_temp.f0_record('D.01', 'Claves estables y únicas por actor: ninguna tarjeta repetida en la lectura del coach Élite',
    (select count(*) = count(distinct x ->> 'card_key') from pg_temp.f4_cards(ce, s + interval '40 days') x));
  perform pg_temp.f0_record('D.02', 'Un programa da como máximo un hito vigente',
    (select count(*) from pg_temp.f4_cards(ce, s + interval '56 days') x where x ->> 'category' = 'MILESTONE'
      and x ->> 'program_id' = p1::text) = 1);
  perform pg_temp.f0_record('D.03', 'Zona en bloque idéntica a la de F3 (genesis_discipline_zone sin fecha ni dispositivo; sin zona válida, UTC)',
    (select bool_and(z.zone = coalesce(private.genesis_discipline_zone(z.athlete_id, null, null) ->> 'zone', 'UTC'))
       and count(*) = 9 and count(*) filter (where z.zone = 'America/Bogota') >= 4 and count(*) filter (where z.zone = 'UTC') >= 1
     from private.genesis_triage_zones(array[a1, a2, a3, a4, a5, a6, a7, a8, a9]) z));
end
$f4$;
