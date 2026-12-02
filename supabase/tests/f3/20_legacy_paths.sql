-- GENESIS F3.1 · Camino antiguo de escritura de Disciplina cerrado (regresión de la verificación adversarial).
--   GENESIS_LAB=genesis-f3 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f3 20 [--with-migration ...]
-- Arnés de F0 (cuentas f0-*@example.test, transacción ÚNICA que siempre se revierte). Requiere F3 (20261202161645) y F3.1
-- (20261202181702). Contrato: SOLO public.genesis_discipline escribe el registro diario; nada de lo escrito por otro camino
-- llega al registro, al resumen ni, por tanto, a métricas, exportación o coach. La prueba con sesiones reales de Auth y
-- PostgREST (incluido un cuerpo HTTP crudo) es tools/review/f3-legacy-paths.mjs.

create function pg_temp.l3(p_uid uuid, p_action text, p_date date, p_payload jsonb default '{}'::jsonb)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_discipline(%L, null, %L::date, %L::jsonb)::text', p_action, p_date,
    p_payload || jsonb_build_object('request_id', gen_random_uuid())));
$$;

-- Registro anterior a F3 (como los que ya existen): solo como mantenimiento explícito, con la marca que exige la guarda.
create function pg_temp.l3_legacy_row(p_uid uuid, p_date date, p_payload jsonb) returns void language plpgsql as $$
begin
  perform set_config('genesis.discipline_writer', 'f3', true);
  insert into public.daily_logs (user_id, log_date, habits_data) values (p_uid, p_date, p_payload);
  perform set_config('genesis.discipline_writer', '', true);
end;
$$;

do $l3$
declare
  tz text := 'America/Bogota';
  today date := (statement_timestamp() at time zone 'America/Bogota')::date;
  ce uuid; cl uuid; ae uuid; ae_uid uuid; al uuid; al_uid uuid; am uuid; am_uid uuid; am_prog uuid; am_plan uuid; v uuid; m1 uuid;
  legacy jsonb := jsonb_build_object('schema_version', 4, 'source', 'MANUAL_DISCIPLINE', 'time_zone', 'America/Bogota',
    'metrics', jsonb_build_object('water', 3, 'sleep', 8, 'steps', 9000), 'training', jsonb_build_object('completed', 'YES'),
    'meals', jsonb_build_array(jsonb_build_object('meal_num', 1, 'status', 'YES')));
  legacy_rpc jsonb := jsonb_build_object('time_zone', 'America/Bogota', 'metrics', jsonb_build_object('water', '2', 'sleep', '7', 'steps', '8000'),
    'training', jsonb_build_object('completed', 'YES'), 'meals', jsonb_build_array(jsonb_build_object('meal_num', 1, 'status', 'YES')));
  before jsonb; out text;
begin
  ce := pg_temp.f0_coach('EVOLUCION', 'l3-ce');
  cl := pg_temp.f0_coach('ELITE', 'l3-cl');
  ae := pg_temp.f0_athlete(ce, 'EVOLUCION', 'l3-ae'); ae_uid := pg_temp.f0_athlete_uid(ae); perform pg_temp.f0_seat(ae);
  al := pg_temp.f0_athlete(cl, 'ELITE', 'l3-al'); al_uid := pg_temp.f0_athlete_uid(al); perform pg_temp.f0_seat(al);
  am := pg_temp.f0_athlete(cl, 'ELITE', 'l3-am'); am_uid := pg_temp.f0_athlete_uid(am); am_prog := pg_temp.f0_seat(am);
  insert into public.athlete_nutrition_plans (athlete_id, program_id) values (am, am_prog) returning id into am_plan;
  insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on, target_calories_kcal,
    target_protein_g, target_carbs_g, target_fat_g, authored_by)
  values (am_plan, 1, 'L3', tz, today - 1, 2000, 120, 240, 60, cl) returning id into v;
  insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title)
  select v, 0, 'EVERY_DAY', n, 'Comida ' || n from generate_series(1, 2) n;
  insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
  select id, 1, 'Alimento', 100, 'G' from public.athlete_nutrition_meals where version_id = v;
  update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp() where id = v;
  update public.athlete_nutrition_plan_versions set status = 'APPROVED', reviewed_by = cl, reviewed_at = clock_timestamp(), review_note = 'L3' where id = v;
  out := pg_temp.f0_as(cl, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', am_prog, v));
  select id into m1 from public.athlete_nutrition_meals where version_id = v and meal_number = 1;
  perform pg_temp.l3(am_uid, 'READ', null);
  out := pg_temp.l3(am_uid, 'DECLARE_MEAL', today, jsonb_build_object('expected_revision', 0, 'plan_version_id', v, 'meal_id', m1, 'status', 'NO_REALIZADO'));
  select habits_data into before from public.daily_logs where user_id = am_uid and log_date = today;

  -- Privilegios: lectura por RLS; sin alta ni modificación directas desde la API.
  perform pg_temp.f0_record('L.01', 'daily_logs: authenticated y service_role sin INSERT ni UPDATE; lectura intacta',
    not has_table_privilege('authenticated', 'public.daily_logs', 'insert') and not has_table_privilege('authenticated', 'public.daily_logs', 'update')
    and not has_table_privilege('service_role', 'public.daily_logs', 'insert') and not has_table_privilege('service_role', 'public.daily_logs', 'update')
    and has_table_privilege('authenticated', 'public.daily_logs', 'select') and out like 'OK:%', out);

  -- Atleta no Élite.
  perform pg_temp.l3_legacy_row(ae_uid, today - 3, legacy);
  perform pg_temp.f0_record('L.02', 'Atleta no Élite: INSERT, UPDATE y RPC antiguo rechazados; su histórico intacto',
    pg_temp.f0_as(ae_uid, format('insert into public.daily_logs (user_id, log_date, habits_data) values (%L, %L, %L) returning 1', ae_uid, today, legacy)) ~ '^ERR:42501'
    and pg_temp.f0_as(ae_uid, format('update public.daily_logs set habits_data = habits_data || ''{"metrics":{"water":19}}'' where user_id = %L returning 1', ae_uid)) ~ '^ERR:42501'
    and pg_temp.f0_as(ae_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', legacy_rpc)) ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED'
    and (select count(*) from public.daily_logs where user_id = ae_uid) = 1
    and (select habits_data from public.daily_logs where user_id = ae_uid) = legacy);

  -- Otro atleta (datos ajenos) y reescritura del user_id.
  perform pg_temp.f0_record('L.03', 'Atleta ajeno: INSERT con user_id de otro y UPDATE de su día rechazados; ninguna fila nueva, el día F3 ajeno intacto',
    pg_temp.f0_as(al_uid, format('insert into public.daily_logs (user_id, log_date, habits_data) values (%L, %L, %L) returning 1', am_uid, today - 1, legacy)) ~ '^ERR:42501'
    and pg_temp.f0_as(al_uid, format('update public.daily_logs set habits_data = %L where user_id = %L returning 1', legacy, am_uid)) ~ '^ERR:42501'
    and not exists (select 1 from public.daily_logs where user_id in (al_uid, am_uid) and log_date = today - 1)
    and (select habits_data from public.daily_logs where user_id = am_uid and log_date = today) = before);

  -- Élite con formato antiguo fuera de hoy/ayer (fecha directa o zona elegida en el RPC antiguo).
  perform pg_temp.f0_record('L.04', 'Élite con formato antiguo fuera de la ventana: fecha directa y RPC con zona elegida rechazados, sin filas',
    pg_temp.f0_as(al_uid, format('insert into public.daily_logs (user_id, log_date, habits_data) values (%L, %L, %L) returning 1', al_uid, today - 5, legacy)) ~ '^ERR:42501'
    and pg_temp.f0_as(al_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', legacy_rpc || '{"time_zone":"Pacific/Kiritimati"}')) ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED'
    and not exists (select 1 from public.daily_logs where user_id = al_uid));

  -- Registro antiguo intentando sobrescribir un día F3 (RPC, UPDATE como antiguo y UPDATE falseando F3).
  perform pg_temp.f0_record('L.05', 'Día F3: el RPC antiguo y los UPDATE directos (antiguo o F3 falseado) no lo sobrescriben',
    pg_temp.f0_as(am_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', legacy_rpc)) ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED'
    and pg_temp.f0_as(am_uid, format('update public.daily_logs set habits_data = %L where user_id = %L and log_date = %L returning 1', legacy, am_uid, today)) ~ '^ERR:42501'
    and pg_temp.f0_as(am_uid, format('update public.daily_logs set habits_data = jsonb_set(habits_data, ''{revision}'', ''99'') where user_id = %L and log_date = %L returning 1', am_uid, today)) ~ '^ERR:42501'
    and (select habits_data from public.daily_logs where user_id = am_uid and log_date = today) = before);

  -- Estados o referencias que el RPC de F3 rechazaría, con la versión de esquema escrita como 5.0 (eludía la guarda de F3).
  perform pg_temp.f0_record('L.06', 'Registro directo con forma F3 falsificada (schema 5.0, «YES», agua 99, foto ajena): rechazado',
    pg_temp.f0_as(al_uid, format('insert into public.daily_logs (user_id, log_date, habits_data) values (%L, %L, %L::jsonb) returning 1', al_uid, today,
      '{"schema_version":5.0,"revision":7,"meals":[{"key":"meal:x:y","status":"YES","photo_path":"' || am || '/daily_meals/a.webp"}],"habits":{"water":99}}')) ~ '^ERR:42501'
    and not exists (select 1 from public.daily_logs where user_id = al_uid));

  -- Otros caminos de servidor: service_role (funciones Edge) y una sesión de mantenimiento sin la marca explícita.
  perform pg_temp.f0_record('L.07', 'service_role tampoco escribe el registro diario; mantenimiento sin marca bloqueado por la guarda estricta',
    pg_temp.f0_as_service(format('insert into public.daily_logs (user_id, log_date, habits_data) values (%L, %L, %L) returning 1', al_uid, today, legacy)) ~ '^ERR:42501'
    and pg_temp.f0_as_service(format('update public.daily_logs set habits_data = %L where user_id = %L returning 1', legacy, am_uid)) ~ '^ERR:42501');
  begin
    insert into public.daily_logs (user_id, log_date, habits_data) values (al_uid, today - 1, legacy);
    perform pg_temp.f0_record('L.08', 'Mantenimiento (postgres) sin la marca: INSERT rechazado por la guarda', false, 'insert aceptado');
  exception when others then
    perform pg_temp.f0_record('L.08', 'Mantenimiento (postgres) sin la marca: INSERT y UPDATE rechazados por la guarda (cualquier versión de esquema)',
      sqlerrm = 'GENESIS_DISCIPLINE_RECORD_REQUIRES_F3', sqlerrm);
  end;
  begin
    update public.daily_logs set compliance_score = 100 where user_id = ae_uid;
    perform pg_temp.f0_record('L.08b', 'Mantenimiento sin marca: UPDATE de un registro antiguo rechazado', false, 'update aceptado');
  exception when others then
    perform pg_temp.f0_record('L.08b', 'Mantenimiento sin marca: UPDATE de un registro antiguo rechazado', sqlerrm = 'GENESIS_DISCIPLINE_RECORD_REQUIRES_F3', sqlerrm);
  end;

  -- Resumen privado desde el perfil.
  perform pg_temp.f0_record('L.09', 'El atleta no falsea el resumen privado escribiendo athletes_profile.discipline_metrics; el resumen sigue siendo el F3',
    pg_temp.f0_as(am_uid, format('update public.athletes_profile set discipline_metrics = %L where id = %L returning 1', legacy, am)) ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED'
    and (select payload from private.athlete_discipline_snapshots where athlete_id = am) = before);

  -- El camino legítimo sigue intacto y el borrado de cuentas no se bloquea.
  out := pg_temp.l3(am_uid, 'SAVE_HABITS', today, '{"expected_revision":0,"water":"2"}');
  perform pg_temp.f0_record('L.10', 'F3 sigue escribiendo (revisión 2) y la lectura del coach Élite ve solo lo escrito por F3',
    out like 'OK:%' and (pg_temp.f0_as(cl, format('select public.genesis_discipline(''READ'', %L::uuid, %L::date, ''{}''::jsonb) #>> ''{record,revision}''', am, today))) = 'OK:2', out);
  delete from public.daily_logs where user_id = ae_uid;
  perform pg_temp.f0_record('L.11', 'Borrar registros (cuentas, Super Admin) no lo bloquea la guarda', not exists (select 1 from public.daily_logs where user_id = ae_uid));
end
$l3$;
