-- GENESIS F5.7 · Plan de la cobertura de Disciplina guardado en la sesión (migración 20261205040000). Requiere F5.2b.
-- Defecto de rendimiento: private.genesis_triage_coverage_days era una función SQL con search_path fijo (no integrable) que
-- private.genesis_triage_coverage_trend llama una vez por atleta Élite; PostgreSQL 17 la volvía a analizar y planificar en
-- cada llamada (100 veces por lectura de «Hoy» con 149 atletas). F5.7 la redefine en PL/pgSQL con la MISMA consulta.
-- C.01–C.02 son la garantía nueva y fallan sin la migración (la función sigue siendo SQL). C.03–C.08 son de regresión y pasan
-- con y sin ella: contrato y permisos; salida idéntica a una copia SQL de referencia de la consulta de F4 para un fixture con
-- todos los estados de planificación; tendencia y tarjeta de cobertura en la cola real del coach; 30 llamadas seguidas (el
-- plan pasa de personalizado a genérico) con la misma salida.

-- Consulta instalada: en F5.7, el texto entre la cabecera PL/pgSQL y el cierre; en F4 (SQL), el cuerpo entero.
create function pg_temp.f5c_query() returns text language plpgsql as $$
declare
  v_src text;
  v_lang text;
  v_head text := E'\n#variable_conflict use_column\nbegin\n  return query\n';
  v_tail text := E'\nend;\n';
begin
  select p.prosrc, l.lanname into v_src, v_lang
  from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang
  where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure;
  if v_lang = 'sql' then
    return v_src;
  end if;
  if v_lang = 'plpgsql' and starts_with(v_src, v_head) and right(v_src, length(v_tail)) = v_tail then
    return E'\n' || substr(v_src, length(v_head) + 1, length(v_src) - length(v_head) - length(v_tail)) || E'\n';
  end if;
  return null;
end;
$$;

-- Referencia: la consulta instalada como función SQL (la forma de F4). Si no se pudiera extraer, una referencia vacía hace
-- fallar las comparaciones (nunca pasan por omisión).
do $f5cref$
declare
  v_q text := coalesce(pg_temp.f5c_query(), E'\n  select null::date, null::text, null::integer, null::integer, null::text, null::integer, null::integer where false\n');
begin
  execute format($f$create function pg_temp.f5c_ref(p_athlete uuid, p_from date, p_to date)
    returns table (local_date date, nutrition_planning text, nutrition_planned integer, nutrition_registered integer,
      training_planning text, training_planned integer, training_registered integer)
    language sql stable set search_path to '' as %L$f$, v_q);
  -- Tendencia de referencia: la de F4 instalada, leyendo la cobertura de la referencia.
  execute replace(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_coverage_trend(uuid,text,timestamptz)'::regprocedure),
      'FUNCTION private.genesis_triage_coverage_trend(', 'FUNCTION pg_temp.f5c_ref_trend('),
    'private.genesis_triage_coverage_days(', 'pg_temp.f5c_ref(');
end
$f5cref$;

create function pg_temp.f5c_rows(p_athlete uuid, p_from date, p_to date) returns text language sql as $$
  select md5(coalesce(string_agg(to_jsonb(c)::text, '#' order by c.local_date), ''))
  from private.genesis_triage_coverage_days(p_athlete, p_from, p_to) c;
$$;
create function pg_temp.f5c_ref_rows(p_athlete uuid, p_from date, p_to date) returns text language sql as $$
  select md5(coalesce(string_agg(to_jsonb(c)::text, '#' order by c.local_date), ''))
  from pg_temp.f5c_ref(p_athlete, p_from, p_to) c;
$$;

do $f5c$
declare
  tz text := 'America/Bogota';
  v_now timestamptz := now();
  today date := (now() at time zone 'America/Bogota')::date;
  mon date;
  ce uuid;
  x uuid; y uuid; z uuid;
  ver uuid := gen_random_uuid();
  p1 uuid;
  k integer;
  d date;
  st text;
  ctx jsonb;
  w record;
  n_total integer := 0;
  n_same integer := 0;
  v_diff text := '';
  v_np text[];
  v_tp text[];
  v_reg integer[];
  v_trend_total integer := 0;
  v_trend_same integer := 0;
  v_drop jsonb;
  v_read text;
  v_keys text[];
  v_ref_keys text[];
  v_first text;
  v_calls integer := 0;
begin
  mon := today - (extract(isodow from today)::integer - 1);
  ce := pg_temp.f0_coach('ELITE', 'f5c-co');
  x := pg_temp.f0_athlete(ce, 'ELITE', 'f5c-x');
  y := pg_temp.f0_athlete(ce, 'ELITE', 'f5c-y');
  z := pg_temp.f0_athlete(ce, 'ELITE', 'f5c-z');

  -- ---------------------------------------------------------------------------- X: programas, calendarios, contextos, diarios
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select x, ap.coach_id, v.tier, v.focus, 1, 'DAY', (v.f::timestamp at time zone tz), (v.t::timestamp at time zone tz), v.status
  from public.athletes_profile ap, (values
    ('ELITE', 'BOTH', today - 40, today + 44, 'ACTIVE'),            -- programa vigente (el último: inicio más tardío)
    ('IGNICION', 'TRAINING', today - 100, today - 50, 'CANCELLED'), -- no cuenta
    ('IGNICION', 'NUTRITION', today - 75, today - 45, 'EXPIRED')    -- solo nutrición aplicable en su rango
  ) v(tier, focus, f, t, status)
  where ap.id = x;
  p1 := (select id from public.athlete_programs where athlete_id = x and status = 'ACTIVE');
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
  values (x, today - 60, tz, '{1,2,4,5}', '{3,6,7}', ce, 'COACH'),
    (x, today - 10, tz, '{1,3,5}', '{2,4}', ce, 'COACH'),
    (x, today - 10, tz, '{2,4,6}', '{1,3,5}', ce, 'COACH'),  -- misma fecha, posterior: gana (días 7 sin tipo → desconocido)
    (x, today + 3, tz, '{1,2,3,4,5}', '{6,7}', ce, 'COACH');  -- futuro
  for k in 1..60 loop
    d := today - k;
    if d between mon - 14 and mon - 1 then
      -- Dos semanas ISO cerradas: previa 3/3 comidas registradas; última 1/3 (caída de nutrición ≥ 20 pp con ≥ 5 previstas).
      insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
      values (x, d, tz, (d::timestamp + interval '7 hours') at time zone tz, 'SCHEDULE', true,
        jsonb_build_object('state', 'PLANNED', 'version_id', ver, 'meals', jsonb_build_array(jsonb_build_object('meal_id', 'm1'),
          jsonb_build_object('meal_id', 'm2'), jsonb_build_object('meal_id', 'm3'))), 'f5c');
      perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(x), d, jsonb_build_object('schema_version', 5, 'time_zone', tz,
        'local_date', d, 'revision', 1, 'meals', case when d < mon - 7
          then jsonb_build_array(jsonb_build_object('key', 'meal:' || ver || ':m1', 'status', 'REALIZADO'),
            jsonb_build_object('key', 'meal:' || ver || ':m2', 'status', 'PARCIAL'),
            jsonb_build_object('key', 'meal:' || ver || ':m3', 'status', 'NO_REALIZADO'))
          else jsonb_build_array(jsonb_build_object('key', 'meal:' || ver || ':m1', 'status', 'REALIZADO')) end,
        'training_declaration', case when k % 3 = 0 then jsonb_build_object('status', 'REALIZADO') end));
      continue;
    end if;
    -- Resto: todos los estados del contexto y del diario, con duplicados (gana la captura más reciente / la última declaración).
    st := (array['PLANNED', 'NO_MEALS', 'DAY_TYPE_REQUIRED', 'NO_PLAN', 'NOT_APPLICABLE', null, 'PLANNED_BAD_MEALS', 'VERSION_EXPIRED'])[1 + k % 8];
    if st is not null then
      ctx := case st when 'PLANNED' then jsonb_build_object('state', 'PLANNED', 'version_id', ver, 'meals',
          jsonb_build_array(jsonb_build_object('meal_id', 'm1'), jsonb_build_object('meal_id', 'm2'), jsonb_build_object('meal_id', 'm3')))
        when 'PLANNED_BAD_MEALS' then jsonb_build_object('state', 'PLANNED', 'version_id', ver, 'meals', 'x')
        else jsonb_build_object('state', st) end;
      insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
      values (x, d, tz, (d::timestamp + interval '9 hours') at time zone tz, 'SCHEDULE', true, ctx, 'f5c'),
        (x, d, tz, (d::timestamp + interval '6 hours') at time zone tz, 'SCHEDULE', true, jsonb_build_object('state', 'NO_MEALS'), 'f5c-old');
    end if;
    case k % 5
      when 0 then perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(x), d, jsonb_build_object('schema_version', 5,
        'time_zone', tz, 'local_date', d, 'revision', 2, 'meals', jsonb_build_array(
          jsonb_build_object('key', 'meal:' || ver || ':m1', 'status', 'SIN_REGISTRAR'),
          jsonb_build_object('key', 'meal:' || ver || ':m1', 'status', 'REALIZADO'),
          jsonb_build_object('key', 'meal:' || ver || ':m2', 'status', 'NO_PROGRAMADO'),
          jsonb_build_object('key', 'meal:' || ver || ':m3', 'status', 'PARCIAL'), '"no-objeto"'::jsonb),
        'training_declaration', jsonb_build_object('status', 'REALIZADO')));
      when 1 then perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(x), d, jsonb_build_object('schema_version', 5,
        'time_zone', tz, 'local_date', d, 'revision', 1, 'meals', '[]'::jsonb, 'training_declaration', jsonb_build_object('status', 'NO_PROGRAMADO')));
      when 2 then perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(x), d,
        '{"meals":[{"meal_num":1,"status":"YES"},{"meal_num":2,"status":"NO"}],"training":{"completed":"YES"}}');
      when 3 then perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(x), d, jsonb_build_object('schema_version', 5,
        'time_zone', tz, 'local_date', d, 'revision', 1, 'legacy', jsonb_build_object('meals', jsonb_build_array(jsonb_build_object('meal_num', 1))),
        'training_declaration', jsonb_build_object('status', 'SIN_REGISTRAR')));
      else null;
    end case;
  end loop;
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, performance_data, completed_at)
  select p1, x, ap.coach_id, 1, today - b, tz, '{"title":"F5c","exercises":[]}'::jsonb, '{}'::jsonb,
    ((today - b)::timestamp + interval '18 hours') at time zone tz
  from public.athletes_profile ap, unnest(array[2, 9, 16, 23, 31]) b where ap.id = x;

  -- ---------------------------------------------------------------------------- Y: sin programa vigente (uno pendiente), solo diarios
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select y, ap.coach_id, 'ELITE', 'PENDING', null, null, null, null, 'PENDING_ACTIVATION'
  from public.athletes_profile ap where ap.id = y;
  perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(y), today - 3, '{"meals":[{"meal_num":1,"status":"YES"}]}');
  perform pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid(y), today - 4, jsonb_build_object('schema_version', 5, 'time_zone', tz,
    'local_date', today - 4, 'revision', 1, 'meals', jsonb_build_array(jsonb_build_object('key', 'meal:x:m1', 'status', 'REALIZADO'))));
  -- Z: sin datos.

  -- ---------------------------------------------------------------------------- comprobaciones
  perform pg_temp.f0_record('C.01', 'La cobertura por día es PL/pgSQL (plan guardado en la sesión) con el texto generado de F5.7',
    (select l.lanname from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang
       where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure) = 'plpgsql'
    and md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure), chr(13), ''))
      = '957beb27a9f7aa393259c61705f00dc9',
    (select l.lanname from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang
       where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure));
  perform pg_temp.f0_record('C.02', 'Dentro, la consulta es EXACTAMENTE la de F4 (md5 9edf4dd6…), envuelta solo en return query con #variable_conflict use_column',
    (select l.lanname from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang
       where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure) = 'plpgsql'
    and md5(pg_temp.f5c_query()) = '9edf4dd603dd34a4d05785b00f6cae0a',
    coalesce(md5(pg_temp.f5c_query()), 'sin texto'));
  perform pg_temp.f0_record('C.03', 'Mismo contrato: columnas, stable, search_path vacío, sin SECURITY DEFINER, dueño postgres; sin ejecución para anon, authenticated ni public',
    pg_catalog.pg_get_function_result('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure)
      = 'TABLE(local_date date, nutrition_planning text, nutrition_planned integer, nutrition_registered integer, training_planning text, training_planned integer, training_registered integer)'
    and (select p.provolatile = 's' and not p.prosecdef and p.proconfig = array['search_path=""'] and p.proowner = 'postgres'::regrole
         from pg_catalog.pg_proc p where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure)
    and not has_function_privilege('anon', 'private.genesis_triage_coverage_days(uuid,date,date)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_triage_coverage_days(uuid,date,date)', 'execute')
    and not exists (select 1 from pg_catalog.pg_proc p, aclexplode(p.proacl) a
      where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure and a.grantee = 0));

  for w in
    select a.id as athlete, v.f, v.t, a.tag || ':' || v.k as label
    from (values (x, 'X'), (y, 'Y'), (z, 'Z')) a(id, tag)
    cross join (values ('semanas', mon - 14, mon - 1), ('60d', today - 60, today - 1), ('cruce', today - 7, today + 7),
      ('dia', today - 3, today - 3), ('vacio', today - 1, today - 5), ('antiguo', today - 400, today - 380),
      ('80d', today - 80, today - 1)) v(k, f, t)
  loop
    n_total := n_total + 1;
    if pg_temp.f5c_rows(w.athlete, w.f, w.t) = pg_temp.f5c_ref_rows(w.athlete, w.f, w.t) then
      n_same := n_same + 1;
    else
      v_diff := v_diff || w.label || ' ';
    end if;
  end loop;
  perform pg_temp.f0_record('C.04', 'Salida idéntica a la consulta de F4 (copia SQL de referencia): 3 atletas × 7 ventanas (semanas cerradas, 60 y 80 días, cruce con hoy, un día, rango vacío, sin datos)',
    n_total = 21 and n_same = 21, n_same || '/' || n_total || ' ' || v_diff);

  select array_agg(distinct c.nutrition_planning order by c.nutrition_planning), array_agg(distinct c.training_planning order by c.training_planning),
    array_agg(distinct c.nutrition_registered order by c.nutrition_registered)
    into v_np, v_tp, v_reg
  from (select * from private.genesis_triage_coverage_days(x, today - 80, today + 7)
        union all select * from private.genesis_triage_coverage_days(y, today - 80, today + 7)) c;
  perform pg_temp.f0_record('C.05', 'El fixture no es trivial: aparecen los 7 estados de nutrición, los 4 de entrenamiento y registros 0..3',
    v_np @> array['DAY_TYPE_REQUIRED', 'KNOWN', 'LEGACY', 'NONE', 'NOT_APPLICABLE', 'NO_PLAN', 'UNKNOWN']
    and v_tp @> array['NOT_APPLICABLE', 'PLANNED', 'REST', 'UNKNOWN'] and v_reg @> array[0, 1, 2, 3],
    v_np::text || ' ' || v_tp::text || ' ' || v_reg::text);

  for w in
    select a.id as athlete, v.at
    from (values (x), (y), (z)) a(id)
    cross join (values (v_now), (v_now - interval '7 days'), (v_now - interval '14 days'), (v_now + interval '7 days')) v(at)
  loop
    v_trend_total := v_trend_total + 1;
    if private.genesis_triage_coverage_trend(w.athlete, tz, w.at) = pg_temp.f5c_ref_trend(w.athlete, tz, w.at) then
      v_trend_same := v_trend_same + 1;
    end if;
  end loop;
  v_drop := private.genesis_triage_coverage_trend(x, tz, v_now);
  perform pg_temp.f0_record('C.06', 'Tendencia de cobertura idéntica a la de referencia (3 atletas × 4 instantes), con la caída de comidas de X detectada',
    v_trend_total = 12 and v_trend_same = 12
    and v_drop @> jsonb_build_array(jsonb_build_object('scope', 'NUTRITION', 'prev_planned', 21, 'prev_registered', 21, 'last_planned', 21, 'last_registered', 7)),
    v_trend_same || '/' || v_trend_total || ' ' || v_drop::text);

  v_read := pg_temp.f0_as((select user_id from public.coaches_profile where user_id = ce),
    'select public.genesis_coach_triage(''READ'', ''{"queue":"RECORDS","limit":25}'')::text');
  select array_agg(c ->> 'key' order by c ->> 'key') into v_keys
  from jsonb_array_elements(case when v_read like 'OK:%' then substr(v_read, 4)::jsonb -> 'cards' else '[]'::jsonb end) c
  where c ->> 'category' = 'COVERAGE';
  select array_agg('coverage:' || lower(t ->> 'scope') || ':' || a.id || ':' || (t ->> 'last_week') order by 1) into v_ref_keys
  from (values (x), (y), (z)) a(id)
  cross join lateral jsonb_array_elements(pg_temp.f5c_ref_trend(a.id, tz, v_now)) t
  where a.id = x;  -- solo X tiene programa ACTIVO (Y: pendiente de activación; Z: ninguno)
  select array_agg(k2 order by k2) into v_ref_keys from unnest(v_ref_keys) k2;
  perform pg_temp.f0_record('C.07', '«Hoy» del coach (RPC real, rol authenticated): las tarjetas de cobertura son exactamente las de la tendencia de referencia',
    v_read like 'OK:%' and v_keys is not null and v_keys = v_ref_keys, coalesce(v_keys::text, left(v_read, 200)));

  v_first := pg_temp.f5c_rows(x, today - 80, today + 7);
  for k in 1..30 loop
    if (select md5(coalesce(string_agg(t.value::text, '#' order by t.value::text), ''))
        from jsonb_array_elements(private.genesis_triage_coverage_trend(x, tz, v_now - make_interval(days => k % 3))) t) is not null
       and pg_temp.f5c_rows(x, today - 80, today + 7) = v_first then
      v_calls := v_calls + 1;
    end if;
  end loop;
  perform pg_temp.f0_record('C.08', '30 llamadas seguidas (el plan guardado pasa de personalizado a genérico): misma salida en todas',
    v_calls = 30, v_calls::text);
end
$f5c$;
