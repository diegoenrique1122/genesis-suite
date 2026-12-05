-- GENESIS F5 · Hechos de entrenamiento derivados al registrar la sesión (migración 20261205030000, F5.2b). Requiere F5.2.
-- Por la RPC real del atleta (vía única de escritura): v1, v2 sin revisión, revisión F5 con sustitución de catálogo y omisión,
-- y sin detalle ('{}'). Comprueba que el disparador deriva EXACTAMENTE lo mismo que la función de derivación (que es la
-- derivación que la lectura de F5.2 hacía en cada consulta), que el doble envío no duplica, que un rechazo no deja filas, que
-- los clientes no tienen acceso, que la actualización administrativa rehace las filas y que el borrado arrastra las suyas.
-- Sin la migración, las comprobaciones de hechos fallan por la garantía ausente (tablas, disparadores y funciones no existen).

create function pg_temp.f5h(p_uid uuid, p_day integer, p_payload jsonb) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_athlete_complete_training_session(%s, %L, %L::jsonb)::text',
    p_day, 'America/Bogota', p_payload));
$$;
create function pg_temp.f5hj(p_out text) returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;
-- Ejecuta una consulta de texto que puede referirse a objetos de la migración; sin ella devuelve 'MISSING:<sqlstate>'.
create function pg_temp.f5hq(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, '');
exception when others then
  return 'MISSING:' || sqlstate;
end;
$$;
-- Filas guardadas = derivación de esas mismas sesiones (hechos y apariciones), comparadas como JSON ordenado.
create function pg_temp.f5h_same(p_athlete uuid) returns text language sql as $$
  select pg_temp.f5hq(format($q$
    select (
      (select md5(coalesce(string_agg(to_jsonb(f)::text, ',' order by f.session_id, f.ord), '')) from private.training_exercise_facts f
        where f.athlete_id = %1$L)
      = (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.session_id, d.ord), ''))
         from private.genesis_training_exercise_facts(array(select s.id from public.athlete_training_sessions s where s.athlete_id = %1$L)) d)
      and (select md5(coalesce(string_agg(to_jsonb(o)::text, ',' order by o.session_id, o.identity), '')) from private.training_exercise_occurrences o
        where o.athlete_id = %1$L)
      = (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.session_id, d.identity), ''))
         from private.genesis_training_exercise_occurrences(array(select s.id from public.athlete_training_sessions s where s.athlete_id = %1$L)) d)
      and (select count(*) from private.training_exercise_facts f where f.athlete_id = %1$L) > 0)::text
  $q$, p_athlete));
$$;
create function pg_temp.f5h_count(p_table text, p_where text) returns text language sql as $$
  select pg_temp.f5hq(format('select count(*)::text from private.%I where %s', p_table, p_where));
$$;
create function pg_temp.f5h_routine() returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_object('day', d, 'title', 'Día ' || d, 'exercises', jsonb_build_array(
    jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL',
      'sets', 3, 'reps', '8-10', 'rir', '2'),
    jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 2, 'reps', '12-15', 'rir', '2'),
    jsonb_build_object('name', 'Mi ejercicio', 'muscle', 'Personalizado', 'sets', 2, 'reps', '10', 'rir', '2'))) order by d)
  from generate_series(1, 12) d;
$$;

do $f5h$
declare
  installed boolean := to_regclass('private.training_exercise_facts') is not null;
  co uuid; cou uuid; at uuid; au uuid; prog uuid; at2 uuid; prog2 uuid; out text; s1 uuid; s3 uuid; s5 uuid; n_before text; ids uuid[];
  f5 jsonb := '{"schema_version": 2, "weight_unit": "KG", "contract_revision": "f5-execution-1"}'::jsonb;
  v2 jsonb := '{"schema_version": 2, "weight_unit": "KG"}'::jsonb;
  wk date := date_trunc('week', (now() at time zone 'UTC')::date::timestamp)::date;
begin
  co := pg_temp.f0_coach('ELITE', 'f5h-coach');
  at := pg_temp.f0_athlete(co, 'ELITE', 'f5h-athlete');
  au := pg_temp.f0_athlete_uid(at);
  prog := pg_temp.f0_seat(at);
  update public.athletes_profile set training_plan = pg_temp.f5h_routine(), routine_status = 'APPROVED' where id = at;
  at2 := pg_temp.f0_athlete(co, 'ELITE', 'f5h-athlete2');
  prog2 := pg_temp.f0_seat(at2);
  perform pg_temp.f0_record('H.00', 'Fixture: coach Élite y atleta con rutina aprobada de 12 días; migración F5.2b '
    || case when installed then 'instalada' else 'AUSENTE' end, true);

  -- ------------------------------------------------------------------ catálogo
  perform pg_temp.f0_record('H.01', 'Dos tablas derivadas privadas con RLS y dos disparadores por sentencia (INSERT y UPDATE) habilitados',
    installed and to_regclass('private.training_exercise_occurrences') is not null
      and coalesce((select relrowsecurity from pg_class where oid = to_regclass('private.training_exercise_facts')), false)
      and coalesce((select relrowsecurity from pg_class where oid = to_regclass('private.training_exercise_occurrences')), false)
      and (select count(*) from pg_trigger t where t.tgrelid = 'public.athlete_training_sessions'::regclass and not t.tgisinternal
             and t.tgname in ('genesis_f5_training_exercise_facts', 'genesis_f5_training_exercise_facts_refresh')
             and t.tgenabled = 'O' and (t.tgtype & 1) = 0) = 2,
    'tablas, RLS o disparadores ausentes');
  perform pg_temp.f0_record('H.02', 'La captura es SECURITY DEFINER con search_path vacío; las funciones de derivación no son de clientes',
    installed and (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p
                   where p.oid = to_regprocedure('private.genesis_training_exercise_facts_capture()'))
      and not has_function_privilege('authenticated', to_regprocedure('private.genesis_training_exercise_facts(uuid[])'), 'execute')
      and not has_function_privilege('anon', to_regprocedure('private.genesis_training_exercise_occurrences(uuid[])'), 'execute'),
    'función de captura o permisos distintos');

  -- ------------------------------------------------------------------ escritura por la RPC real
  out := pg_temp.f5h(au, 1, '{"schema_version": 1, "weight_unit": "LB", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 100, "reps": 8, "rir": 2}]}]}');
  s1 := (pg_temp.f5hj(out) ->> 'session_id')::uuid;
  perform pg_temp.f0_record('H.03', 'v1 por la RPC: una fila de hechos por ejercicio prescrito (3) con la serie en libras pasada a kg',
    s1 is not null and pg_temp.f5h_count('training_exercise_facts', format('session_id = %L', s1)) = '3'
      and pg_temp.f5hq(format('select (best ->> ''e1rm_kg'')::text from private.training_exercise_facts where session_id = %L and idx = 0', s1))
        = round(100 * 0.45359237 * (1 + 8 / 30.0), 1)::text,
    left(out, 200));
  out := pg_temp.f5h(au, 2, v2 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Elevaciones con banda"}, "sets": [{"set_number": 1, "status": "COMPLETED", "reps": 15, "rir": 3}, {"set_number": 2, "status": "SKIPPED"}]}]}');
  perform pg_temp.f0_record('H.04', 'v2 sin revisión (sustitución sin catálogo, serie omitida): hechos con la sustitución y 1 hecha / 1 omitida',
    pg_temp.f5hq(format('select format(''%%s|%%s|%%s'', sub ->> ''executed_name'', done, skipped) from private.training_exercise_facts
      where session_id = %L and idx = 1', (pg_temp.f5hj(out) ->> 'session_id'))) = 'Elevaciones con banda|1|1',
    left(out, 200));
  out := pg_temp.f5h(au, 3, f5 || '{"exercises": [
    {"exercise_index": 0, "omission": {"reason": "PAIN_OR_DISCOMFORT", "note": "molestia en el hombro"},
     "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 80, "reps": 8, "rir": 2}, {"set_number": 2, "status": "SKIPPED"}]},
    {"exercise_index": 1, "substitution": {"executed_name": "Elevaciones laterales en polea", "executed_catalog_id": "exercise-elevaciones-laterales-en-polea", "reason": "EQUIPMENT_UNAVAILABLE"},
     "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 5, "reps": 15, "rir": 2}]}]}');
  s3 := (pg_temp.f5hj(out) ->> 'session_id')::uuid;
  perform pg_temp.f0_record('H.05', 'Revisión F5: la omisión por dolor y la sustitución de catálogo quedan en los hechos; la sustitución '
      || 'crea una aparición SUBSTITUTE de la identidad ejecutada y el prescrito una PRESCRIBED marcada SUBSTITUTED',
    s3 is not null
      and pg_temp.f5hq(format('select om ->> ''reason'' from private.training_exercise_facts where session_id = %L and idx = 0', s3)) = 'PAIN_OR_DISCOMFORT'
      and pg_temp.f5hq(format('select role from private.training_exercise_occurrences where session_id = %L
        and identity = ''exercise-elevaciones-laterales-en-polea''', s3)) = 'SUBSTITUTE'
      and pg_temp.f5hq(format('select pre_gap from private.training_exercise_occurrences where session_id = %L
        and role = ''PRESCRIBED'' and idx = 1', s3)) = 'SUBSTITUTED',
    left(out, 300));
  out := pg_temp.f5h(au, 4, '{}');
  perform pg_temp.f0_record('H.06', 'Sin detalle (''{}''): la RPC lo acepta como antes y los hechos quedan sin detalle ni series (no se inventan cargas)',
    pg_temp.f5hj(out) ->> 'session_id' is not null
      and pg_temp.f5hq(format('select count(*)::text from private.training_exercise_facts where session_id = %L
        and has_detail is not true and not recorded and done = 0 and best is null', pg_temp.f5hj(out) ->> 'session_id')) = '3',
    left(out, 200));
  perform pg_temp.f0_record('H.07', 'Lo guardado por el disparador es EXACTAMENTE la derivación (hechos y apariciones) de las cuatro sesiones',
    pg_temp.f5h_same(at) = 'true', pg_temp.f5h_same(at));
  perform pg_temp.f0_record('H.08', 'Las filas llevan las versiones de reglas y catálogo vigentes (f5-insights-1, f5-catalog-1)',
    pg_temp.f5hq(format('select string_agg(distinct rules_version || ''|'' || catalog_version, '','') from private.training_exercise_facts
      where athlete_id = %L', at)) = (select (p ->> 'rules_version') || '|' || (p ->> 'catalog_version')
                                       from (select private.genesis_training_insights_params() p) x),
    'versiones distintas');

  -- ------------------------------------------------------------------ doble envío y rechazo
  n_before := pg_temp.f5h_count('training_exercise_facts', format('athlete_id = %L', at));
  out := pg_temp.f5h(au, 3, f5 || '{"exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 999, "reps": 8, "rir": 2}]}]}');
  perform pg_temp.f0_record('H.09', 'Doble envío del mismo día: already_completed y los hechos no se duplican ni cambian',
    pg_temp.f5hj(out) ->> 'already_completed' = 'true'
      and pg_temp.f5h_count('training_exercise_facts', format('athlete_id = %L', at)) = n_before
      and pg_temp.f5h_count('training_exercise_facts', format('athlete_id = %L and (best ->> ''weight'')::numeric = 999', at)) = '0',
    left(out, 200));
  perform pg_temp.f0_expect('H.10', 'Envío inválido (sustitución F5 sin motivo): rechazado por la RPC',
    pg_temp.f5h(au, 5, f5 || '{"exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Elevaciones con banda"}, "sets": []}]}'),
    'PERFORMANCE_SUBSTITUTION_INVALID');
  perform pg_temp.f0_record('H.11', 'El rechazo no deja hechos ni sesión',
    pg_temp.f5h_count('training_exercise_facts', format('athlete_id = %L', at)) = n_before
      and not exists (select 1 from public.athlete_training_sessions s where s.athlete_id = at and s.routine_day = 5),
    'quedaron filas');

  -- ------------------------------------------------------------------ acceso de clientes
  perform pg_temp.f0_expect('H.12', 'El atleta no puede leer los hechos (privado)',
    pg_temp.f0_as(au, 'select count(*)::text from private.training_exercise_facts'), '^ERR:42501');
  cou := co;
  perform pg_temp.f0_expect('H.13', 'El coach no puede leer las apariciones (privado)',
    pg_temp.f0_as(cou, 'select count(*)::text from private.training_exercise_occurrences'), '^ERR:42501');
  perform pg_temp.f0_expect('H.14', 'service_role tampoco (sin permisos sobre las tablas derivadas)',
    pg_temp.f0_as_service('select count(*)::text from private.training_exercise_facts'), '^ERR:42501');
  perform pg_temp.f0_expect('H.15', 'Un cliente no puede ejecutar la derivación',
    pg_temp.f0_as(au, format('select count(*)::text from private.genesis_training_exercise_facts(array[%L]::uuid[])', s1)), '^ERR:42501');
  perform pg_temp.f0_expect('H.16', 'El atleta sigue leyendo sus sesiones por RLS (sin cambios en la tabla pública)',
    pg_temp.f0_as(au, format('select count(*)::text from public.athlete_training_sessions where athlete_id = %L', at)), '^OK:4$');

  -- ------------------------------------------------------------------ inserción de varias filas, actualización y borrado
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, performance_data, completed_at)
  select prog2, at2, co_id, d.day, wk - d.back, 'UTC',
    jsonb_build_object('day', d.day, 'title', 'Día ' || d.day, 'exercises', pg_temp.f5h_routine() -> 0 -> 'exercises'),
    jsonb_build_object('schema_version', 2, 'weight_unit', 'KG', 'exercises', jsonb_build_array(jsonb_build_object('exercise_index', 0,
      'sets', jsonb_build_array(jsonb_build_object('set_number', 1, 'status', 'COMPLETED', 'weight', d.w, 'reps', 8, 'rir', 2))))),
    (wk - d.back)::timestamp at time zone 'UTC' + interval '18 hours'
  from (select coach_id as co_id from public.athletes_profile where id = at2) c,
    (values (1, 14, 100), (2, 7, 97.5), (3, 3, 95)) d(day, back, w);
  perform pg_temp.f0_record('H.17', 'Una sentencia con tres sesiones: el disparador por sentencia deriva las tres (9 hechos) igual que la función',
    pg_temp.f5h_count('training_exercise_facts', format('athlete_id = %L', at2)) = '9' and pg_temp.f5h_same(at2) = 'true',
    pg_temp.f5h_count('training_exercise_facts', format('athlete_id = %L', at2)));
  s5 := (select s.id from public.athlete_training_sessions s where s.athlete_id = at2 and s.routine_day = 3);
  update public.athlete_training_sessions set performance_data = jsonb_set(performance_data, '{exercises,0,sets,0,weight}', '60')
  where id = s5;
  perform pg_temp.f0_record('H.18', 'Cambio administrativo (SQL, no clientes) de una sesión: sus hechos se rehacen y siguen siendo la derivación',
    pg_temp.f5hq(format('select (best ->> ''weight'')::text from private.training_exercise_facts where session_id = %L and idx = 0', s5)) = '60'
      and pg_temp.f5h_same(at2) = 'true',
    pg_temp.f5hq(format('select best::text from private.training_exercise_facts where session_id = %L and idx = 0', s5)));
  ids := array(select s.id from public.athlete_training_sessions s where s.athlete_id = at2);
  delete from public.athlete_training_sessions where id = s5;
  perform pg_temp.f0_record('H.19', 'Borrar una sesión (cuenta eliminada, por ejemplo) arrastra sus hechos y apariciones; las demás quedan',
    pg_temp.f5h_count('training_exercise_facts', format('session_id = %L', s5)) = '0'
      and pg_temp.f5h_count('training_exercise_occurrences', format('session_id = %L', s5)) = '0'
      and pg_temp.f5h_count('training_exercise_facts', format('athlete_id = %L', at2)) = '6' and pg_temp.f5h_same(at2) = 'true',
    pg_temp.f5h_count('training_exercise_facts', format('athlete_id = %L', at2)));
end
$f5h$;
