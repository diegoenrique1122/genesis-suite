-- GENESIS F5 · Contrato de ejecución auditado de Trainer Pro (migración 20261205010000) por la RPC real, como el atleta.
-- Cubre: regresión EXACTA de v1 y v2 sin revisión (D4), revisión f5-execution-1 (motivo obligatorio, nota, ejercicio del
-- catálogo validado, omisiones con motivo), autor y hora fijados por el servidor, intentos de falsificarlos, inmutabilidad
-- de las sesiones, rutina aprobada intacta, idempotencia, lectura por RLS y privacidad del catálogo.
-- Sin la migración, las comprobaciones de regresión pasan y las de F5 fallan por la garantía ausente (D4 rechaza la revisión).

create function pg_temp.f5c(p_uid uuid, p_day integer, p_payload jsonb) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_athlete_complete_training_session(%s, %L, %L::jsonb)::text',
    p_day, 'America/Bogota', p_payload));
$$;
create function pg_temp.f5j(p_out text) returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;
-- Rutina aprobada de 12 días iguales: 0 = catálogo (Press de Banca, Pecho), 1 = generador sin catalog_id (Hombros),
-- 2 = personalizado. Cada comprobación usa un día distinto (una sesión por día y fecha).
create function pg_temp.f5_routine() returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_object('day', d, 'title', 'Día ' || d, 'exercises', jsonb_build_array(
    jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'OTHER',
      'sets', 3, 'reps', '8-10', 'rir', '2'),
    jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 2, 'reps', '12-15', 'rir', '2'),
    jsonb_build_object('name', 'Mi ejercicio', 'muscle', 'Personalizado', 'sets', 2, 'reps', '10', 'rir', '2'))) order by d)
  from generate_series(1, 12) d;
$$;

do $f5$
declare
  co uuid; co2 uuid; at uuid; au uuid; prog uuid; out text; j jsonb; e jsonb; plan_md5 text; stored jsonb; n integer;
  f5 jsonb := '{"schema_version": 2, "weight_unit": "KG", "contract_revision": "f5-execution-1"}'::jsonb;
  v2 jsonb := '{"schema_version": 2, "weight_unit": "KG"}'::jsonb;
  installed boolean := to_regprocedure('private.genesis_f5_execution_params()') is not null;
begin
  co := pg_temp.f0_coach('ELITE', 'f5e-coach');
  co2 := pg_temp.f0_coach('ELITE', 'f5e-other');
  at := pg_temp.f0_athlete(co, 'ELITE', 'f5e-athlete');
  au := pg_temp.f0_athlete_uid(at);
  prog := pg_temp.f0_seat(at);
  update public.athletes_profile set training_plan = pg_temp.f5_routine(), routine_status = 'APPROVED' where id = at;
  select md5(training_plan::text) into plan_md5 from public.athletes_profile where id = at;
  perform pg_temp.f0_record('E.00', 'Fixture: coach Élite, atleta Élite con programa activo y rutina aprobada de 12 días; migración F5.1 '
    || case when installed then 'instalada' else 'AUSENTE' end, true);

  -- ------------------------------------------------------------------ regresión: sin revisión F5 todo es D4
  out := pg_temp.f5c(au, 1, '{"schema_version": 1, "weight_unit": "LB", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 100, "reps": 8, "rir": 2}]}]}');
  stored := pg_temp.f5j(out) -> 'performance_data';
  perform pg_temp.f0_record('E.01', 'v1 sin revisión: se guarda EXACTAMENTE como en D4 (sin contract_revision ni claves nuevas)',
    stored = '{"schema_version": 1, "weight_unit": "LB", "exercises": [{"exercise_index": 0, "exercise_name": "Press de Banca", "sets": [{"set_number": 1, "weight": 100, "reps": 8, "rir": 2}]}]}'::jsonb,
    left(out, 300));
  out := pg_temp.f5c(au, 2, v2 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Elevaciones con banda"}, "sets": [{"set_number": 1, "status": "COMPLETED", "reps": 15, "rir": 3}, {"set_number": 2, "status": "SKIPPED"}]}]}');
  stored := pg_temp.f5j(out) -> 'performance_data';
  perform pg_temp.f0_record('E.02', 'v2 sin revisión: sustitución sin motivo y omisión sin motivo aceptadas y guardadas como en D4',
    stored = '{"schema_version": 2, "weight_unit": "KG", "exercises": [{"exercise_index": 1, "exercise_name": "Elevaciones Laterales", "substitution": {"executed_name": "Elevaciones con banda"}, "sets": [{"set_number": 1, "status": "COMPLETED", "reps": 15, "rir": 3}, {"set_number": 2, "status": "SKIPPED"}]}]}'::jsonb,
    left(out, 300));
  perform pg_temp.f0_expect('E.03', 'v2 sin revisión con «omission»: rechazado como en D4 (EXERCISE_INVALID)',
    pg_temp.f5c(au, 3, v2 || '{"exercises": [{"exercise_index": 0, "omission": {"reason": "TIME"}, "sets": [{"set_number": 1, "status": "SKIPPED"}]}]}'),
    'PERFORMANCE_EXERCISE_INVALID');
  perform pg_temp.f0_expect('E.04', 'v2 sin revisión con motivo en la sustitución: rechazado como en D4 (SUBSTITUTION_INVALID)',
    pg_temp.f5c(au, 3, v2 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Otra", "reason": "TIME"}, "sets": []}]}'),
    'PERFORMANCE_SUBSTITUTION_INVALID');

  -- ------------------------------------------------------------------ revisión F5: aceptada solo con schema 2
  perform pg_temp.f0_expect('E.05', 'Revisión F5 con schema_version 1: CONTRACT_UNSUPPORTED',
    pg_temp.f5c(au, 3, '{"schema_version": 1, "weight_unit": "KG", "contract_revision": "f5-execution-1", "exercises": []}'),
    'PERFORMANCE_CONTRACT_UNSUPPORTED');
  perform pg_temp.f0_expect('E.06', 'Revisión desconocida (f5-execution-2): CONTRACT_UNSUPPORTED',
    pg_temp.f5c(au, 3, '{"schema_version": 2, "weight_unit": "KG", "contract_revision": "f5-execution-2", "exercises": []}'),
    'PERFORMANCE_CONTRACT_UNSUPPORTED');
  perform pg_temp.f0_expect('E.07', 'F5: sustitución sin motivo → SUBSTITUTION_INVALID',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Elevaciones con banda"}, "sets": []}]}'),
    'PERFORMANCE_SUBSTITUTION_INVALID');
  perform pg_temp.f0_expect('E.08', 'F5: motivo fuera de la lista → SUBSTITUTION_INVALID',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Elevaciones con banda", "reason": "BORED"}, "sets": []}]}'),
    'PERFORMANCE_SUBSTITUTION_INVALID');
  perform pg_temp.f0_expect('E.09', 'F5: autor u hora enviados por el cliente → SUBSTITUTION_INVALID (no se pueden falsificar)',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Elevaciones con banda", "reason": "TIME", "recorded_at": "2020-01-01T00:00:00Z"}, "sets": []}]}'),
    'PERFORMANCE_SUBSTITUTION_INVALID');
  perform pg_temp.f0_expect('E.10', 'F5: ejercicio de catálogo inexistente → SUBSTITUTION_INVALID',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Elevaciones con banda", "executed_catalog_id": "exercise-no-existe", "reason": "TIME"}, "sets": []}]}'),
    'PERFORMANCE_SUBSTITUTION_INVALID');
  perform pg_temp.f0_expect('E.11', 'F5: el nombre no corresponde a la entrada del catálogo → SUBSTITUTION_INVALID',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Elevaciones con banda", "executed_catalog_id": "exercise-dominadas", "reason": "TIME"}, "sets": []}]}'),
    'PERFORMANCE_SUBSTITUTION_INVALID');
  perform pg_temp.f0_expect('E.12', 'F5: la misma entrada de catálogo que el prescrito no es una sustitución → SUBSTITUTION_INVALID',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 0, "substitution": {"executed_name": "Bench press", "executed_catalog_id": "exercise-press-de-banca", "reason": "TIME"}, "sets": []}]}'),
    'PERFORMANCE_SUBSTITUTION_INVALID');
  perform pg_temp.f0_expect('E.13', 'F5: nota de 201 caracteres → SUBSTITUTION_INVALID',
    pg_temp.f5c(au, 3, f5 || jsonb_build_object('exercises', jsonb_build_array(jsonb_build_object('exercise_index', 1, 'sets', '[]'::jsonb,
      'substitution', jsonb_build_object('executed_name', 'Elevaciones con banda', 'reason', 'TIME', 'note', repeat('x', 201)))))),
    'PERFORMANCE_SUBSTITUTION_INVALID');

  -- ------------------------------------------------------------------ omisiones
  perform pg_temp.f0_expect('E.14', 'F5: serie omitida sin «omission» → OMISSION_INVALID',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 80, "reps": 8, "rir": 2}, {"set_number": 2, "status": "SKIPPED"}]}]}'),
    'PERFORMANCE_OMISSION_INVALID');
  perform pg_temp.f0_expect('E.15', 'F5: «omission» sin ninguna serie omitida → OMISSION_INVALID',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 0, "omission": {"reason": "TIME"}, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 80, "reps": 8, "rir": 2}]}]}'),
    'PERFORMANCE_OMISSION_INVALID');
  perform pg_temp.f0_expect('E.16', 'F5: omisión con autor enviado por el cliente → OMISSION_INVALID',
    pg_temp.f5c(au, 3, f5 || '{"exercises": [{"exercise_index": 0, "omission": {"reason": "TIME", "recorded_by_role": "COACH"}, "sets": [{"set_number": 1, "status": "SKIPPED"}]}]}'),
    'PERFORMANCE_OMISSION_INVALID');
  perform pg_temp.f0_expect('E.17', 'F5: nota de omisión con carácter de control → OMISSION_INVALID',
    pg_temp.f5c(au, 3, f5 || jsonb_build_object('exercises', jsonb_build_array(jsonb_build_object('exercise_index', 0,
      'omission', jsonb_build_object('reason', 'TIME', 'note', 'a' || chr(7) || 'b'), 'sets', '[{"set_number": 1, "status": "SKIPPED"}]'::jsonb)))),
    'PERFORMANCE_OMISSION_INVALID');

  -- ------------------------------------------------------------------ sesión F5 válida completa
  out := pg_temp.f5c(au, 4, f5 || '{"exercises": [
    {"exercise_index": 0, "omission": {"reason": "PAIN_OR_DISCOMFORT", "note": "  molestia   en el hombro  "},
     "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 80, "reps": 8, "rir": 2}, {"set_number": 2, "status": "SKIPPED"}, {"set_number": 3, "status": "SKIPPED"}]},
    {"exercise_index": 1, "substitution": {"executed_name": "  Elevaciones   laterales en polea ", "executed_catalog_id": "exercise-elevaciones-laterales-en-polea", "reason": "EQUIPMENT_UNAVAILABLE"},
     "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 7.5, "reps": 14, "rir": 3}]},
    {"exercise_index": 2, "substitution": {"executed_name": "Cable lateral raise", "executed_catalog_id": "exercise-elevaciones-laterales-en-polea", "reason": "OTHER", "note": null}, "sets": []}]}');
  j := pg_temp.f5j(out);
  stored := j -> 'performance_data';
  perform pg_temp.f0_record('E.18', 'F5 válida: raíz con schema_version 2 y contract_revision f5-execution-1',
    j ->> 'ok' = 'true' and stored ->> 'schema_version' = '2' and stored ->> 'contract_revision' = 'f5-execution-1', left(out, 300));
  e := stored -> 'exercises' -> 0;
  perform pg_temp.f0_record('E.19', 'Omisión guardada con motivo, nota normalizada, autor ATHLETE y hora del servidor (= completed_at)',
    e -> 'omission' ->> 'reason' = 'PAIN_OR_DISCOMFORT' and e -> 'omission' ->> 'note' = 'molestia en el hombro'
      and e -> 'omission' ->> 'recorded_by_role' = 'ATHLETE'
      and (e -> 'omission' ->> 'recorded_at')::timestamptz = (j ->> 'completed_at')::timestamptz
      and e ->> 'exercise_name' = 'Press de Banca', coalesce(e::text, out));
  e := stored -> 'exercises' -> 1;
  perform pg_temp.f0_record('E.20', 'Sustitución con catálogo: nombre normalizado, entrada, versión, grupo y equipo del servidor; prescrito intacto',
    e ->> 'exercise_index' = '1' and e ->> 'exercise_name' = 'Elevaciones Laterales'
      and e -> 'substitution' ->> 'executed_name' = 'Elevaciones laterales en polea'
      and e -> 'substitution' ->> 'executed_catalog_id' = 'exercise-elevaciones-laterales-en-polea'
      and e -> 'substitution' ->> 'catalog_version' = 'f5-catalog-1'
      and e -> 'substitution' ->> 'executed_muscle_group' = 'SHOULDERS' and e -> 'substitution' ->> 'executed_equipment' = 'CABLE'
      and e -> 'substitution' ->> 'reason' = 'EQUIPMENT_UNAVAILABLE' and e -> 'substitution' ->> 'recorded_by_role' = 'ATHLETE'
      and (e -> 'substitution' ->> 'recorded_at')::timestamptz = (j ->> 'completed_at')::timestamptz
      and not (e -> 'substitution' ? 'note'), coalesce(e::text, out));
  e := stored -> 'exercises' -> 2;
  perform pg_temp.f0_record('E.21', 'Nombre en inglés de la entrada del catálogo aceptado; ejercicio personalizado sustituido sin series',
    e -> 'substitution' ->> 'executed_name' = 'Cable lateral raise' and e -> 'substitution' ->> 'executed_muscle_group' = 'SHOULDERS'
      and jsonb_array_length(e -> 'sets') = 0, coalesce(e::text, out));

  -- ------------------------------------------------------------------ inmutabilidad, rutina, idempotencia
  perform pg_temp.f0_record('E.22', 'La sustitución no modifica la rutina aprobada (training_plan idéntico)',
    (select md5(training_plan::text) from public.athletes_profile where id = at) = plan_md5);
  out := pg_temp.f5c(au, 4, f5 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Otra cosa", "reason": "TIME"}, "sets": []}]}');
  perform pg_temp.f0_record('E.23', 'Mismo día y fecha: already_completed y se conserva la ejecución original (sin sobrescribir)',
    pg_temp.f5j(out) ->> 'already_completed' = 'true' and pg_temp.f5j(out) -> 'performance_data' = stored, left(out, 200));
  perform pg_temp.f0_expect('E.24', 'El atleta no puede modificar una sesión guardada (UPDATE denegado)',
    pg_temp.f0_as(au, format('update public.athlete_training_sessions set performance_data = %L where athlete_id = %L returning 1', '{}', at)),
    '^ERR:42501');
  perform pg_temp.f0_expect('E.25', 'El atleta no puede borrar una sesión guardada (DELETE denegado)',
    pg_temp.f0_as(au, format('delete from public.athlete_training_sessions where athlete_id = %L returning 1', at)), '^ERR:42501');
  perform pg_temp.f0_expect('E.26', 'El coach asignado tampoco puede modificarla',
    pg_temp.f0_as(co, format('update public.athlete_training_sessions set routine_day = 9 where athlete_id = %L returning 1', at)), '^ERR:42501');

  -- ------------------------------------------------------------------ lectura y privacidad
  out := pg_temp.f0_as(co, format('select count(*)::text from public.athlete_training_sessions where athlete_id = %L and performance_data ->> ''contract_revision'' = ''f5-execution-1''', at));
  perform pg_temp.f0_record('E.27', 'El coach asignado lee la auditoría F5 por RLS', out = 'OK:1' or (not installed and out = 'OK:0'), out);
  perform pg_temp.f0_expect('E.28', 'Otro coach no ve las sesiones del atleta',
    pg_temp.f0_as(co2, format('select count(*)::text from public.athlete_training_sessions where athlete_id = %L', at)), '^OK:0$');
  perform pg_temp.f0_expect('E.29', 'El catálogo versionado no es legible por clientes autenticados',
    pg_temp.f0_as(au, 'select count(*)::text from private.training_exercise_catalog'), '^ERR:42501:permission denied');
  perform pg_temp.f0_expect('E.30', 'Los parámetros de F5 no son ejecutables por clientes autenticados',
    pg_temp.f0_as(co, 'select private.genesis_f5_execution_params()::text'), '^ERR:42501:permission denied');
  perform pg_temp.f0_expect('E.31', 'Un coach no puede registrar sesiones (solo el atleta, desde su token)',
    pg_temp.f5c(co, 5, f5 || '{"exercises": []}'), 'TRAINING_SESSION_ATHLETE_NOT_FOUND');
  select count(*) into n from public.athlete_training_sessions where athlete_id = at;
  perform pg_temp.f0_record('E.32', 'Solo se guardaron las sesiones válidas (días 1, 2 y 4)', n = case when installed then 3 else 2 end, n::text);
end
$f5$;
