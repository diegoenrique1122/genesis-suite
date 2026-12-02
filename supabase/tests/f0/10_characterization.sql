-- GENESIS F0 · Suite 10 · Pruebas de caracterización (red de seguridad previa a F1–F6).
-- Fijan el comportamiento ACTUAL que F0 no debe cambiar. Deben pasar antes y después de la migración de F0.
-- Datos 100 % ficticios dentro de una transacción que se revierte (ver 00_harness.sql).

-- C1 · Identidad y rol resueltos por el servidor para los 7 perfiles.
do $c1$
declare
  sa uuid; ci uuid; ce uuid; cl uuid; ai uuid; ae uuid; al uuid;
  coach_sql text := 'select private.current_user_role() || ''/'' || (select b2b_plan from public.coaches_profile where user_id = auth.uid())';
  athlete_sql text := 'select private.current_user_role() || ''/'' || (select b2c_plan from public.athletes_profile where user_id = auth.uid())';
begin
  sa := pg_temp.f0_super_admin('c1-sa');
  ci := pg_temp.f0_coach('IGNICION', 'c1-ci');
  ce := pg_temp.f0_coach('EVOLUCION', 'c1-ce');
  cl := pg_temp.f0_coach('ELITE', 'c1-cl');
  ai := pg_temp.f0_athlete_uid(pg_temp.f0_athlete(ci, 'IGNICION', 'c1-ai'));
  ae := pg_temp.f0_athlete_uid(pg_temp.f0_athlete(ce, 'EVOLUCION', 'c1-ae'));
  al := pg_temp.f0_athlete_uid(pg_temp.f0_athlete(cl, 'ELITE', 'c1-al', 'FEMALE'));
  perform pg_temp.f0_expect('C1.1', 'Super Admin: rol SUPER_ADMIN desde el token', pg_temp.f0_as(sa, 'select private.current_user_role()'), '^OK:SUPER_ADMIN$');
  perform pg_temp.f0_expect('C1.2', 'Coach Ignición: rol y plan propios', pg_temp.f0_as(ci, coach_sql), '^OK:COACH/IGNICION$');
  perform pg_temp.f0_expect('C1.3', 'Coach Evolución: rol y plan propios', pg_temp.f0_as(ce, coach_sql), '^OK:COACH/EVOLUCION$');
  perform pg_temp.f0_expect('C1.4', 'Coach Élite: rol y plan propios', pg_temp.f0_as(cl, coach_sql), '^OK:COACH/ELITE$');
  perform pg_temp.f0_expect('C1.5', 'Atleta Ignición: rol y plan propios', pg_temp.f0_as(ai, athlete_sql), '^OK:ATHLETE/IGNICION$');
  perform pg_temp.f0_expect('C1.6', 'Atleta Evolución: rol y plan propios', pg_temp.f0_as(ae, athlete_sql), '^OK:ATHLETE/EVOLUCION$');
  perform pg_temp.f0_expect('C1.7', 'Atleta Élite: rol y plan propios', pg_temp.f0_as(al, athlete_sql), '^OK:ATHLETE/ELITE$');
  perform pg_temp.f0_expect('C1.8', 'Sesión sin identidad: sin rol', pg_temp.f0_as(null, 'select coalesce(private.current_user_role(), ''NONE'')'), '^OK:NONE$');
exception when others then
  perform pg_temp.f0_record('C1', 'fixture de los 7 perfiles', false, sqlstate || ':' || sqlerrm);
end
$c1$;

-- C2 · El Arquitecto: la versión vigente es la aprobada y seleccionada, nunca el borrador posterior.
-- C3 · Disciplina: el registro diario de comidas queda vinculado a la versión vigente; un borrador se rechaza.
do $c2$
declare
  coach uuid; ath uuid; ath_uid uuid; prog uuid; v1 uuid; v2 uuid; meal1 uuid; meal2 uuid; out text; eff jsonb; payload jsonb;
  ny_today date := (statement_timestamp() at time zone 'America/New_York')::date;
begin
  coach := pg_temp.f0_coach('ELITE', 'c2-coach');
  ath := pg_temp.f0_athlete(coach, 'ELITE', 'c2-ath');
  ath_uid := pg_temp.f0_athlete_uid(ath);
  prog := pg_temp.f0_seat(ath);

  out := pg_temp.f0_as(coach, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)->>''version_id''', prog, pg_temp.f0_nutrition_payload('F0 v1')));
  if out !~ '^OK:[0-9a-f-]{36}$' then raise exception 'borrador v1: %', out; end if;
  v1 := substr(out, 4)::uuid;
  out := pg_temp.f0_as(coach, format('select public.genesis_submit_nutrition_draft(%L::uuid, %L::uuid, 1)::text', prog, v1));
  if out !~ '^OK:' then raise exception 'envío v1: %', out; end if;
  out := pg_temp.f0_as(coach, format('select public.genesis_review_nutrition_version(%L::uuid, %L::uuid, 1, ''APPROVED'', ''F0 revisión'')::text', prog, v1));
  if out !~ '^OK:' then raise exception 'aprobación v1: %', out; end if;
  out := pg_temp.f0_as(coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', prog, v1));
  perform pg_temp.f0_expect('C2.1', 'Coach Élite selecciona la versión aprobada v1', out, '^OK:');

  out := pg_temp.f0_as(coach, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)->>''version_id''', prog, pg_temp.f0_nutrition_payload('F0 v2 borrador')));
  if out !~ '^OK:[0-9a-f-]{36}$' then raise exception 'borrador v2: %', out; end if;
  v2 := substr(out, 4)::uuid;

  out := pg_temp.f0_as(ath_uid, format('select public.genesis_get_effective_nutrition_plan(%L::uuid, ''EVERY_DAY'')::text', prog));
  eff := case when out ~ '^OK:' then substr(out, 4)::jsonb else null end;
  perform pg_temp.f0_record('C2.2', 'Atleta: el plan vigente es v1 (aprobada y seleccionada), no el borrador v2',
    eff ->> 'state' = 'EFFECTIVE' and (eff #>> '{effective_plan,version_id}')::uuid = v1, left(out, 300));
  perform pg_temp.f0_expect('C2.3', 'Seleccionar un borrador se rechaza',
    pg_temp.f0_as(coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 1)::text', prog, v2)), '^ERR:');
  perform pg_temp.f0_expect('C2.4', 'El borrador v2 sigue como borrador para el coach',
    pg_temp.f0_as(coach, format('select status from public.athlete_nutrition_plan_versions where id = %L', v2)), '^OK:DRAFT$');

  select m.id into meal1 from public.athlete_nutrition_meals m where m.version_id = v1 and m.day_type = 'EVERY_DAY' and m.meal_number = 1;
  payload := jsonb_build_object(
    'time_zone', 'America/New_York',
    'metrics', jsonb_build_object('water', '2', 'sleep', '7', 'steps', '8000'),
    'training', jsonb_build_object('completed', 'YES'),
    'plan_version_id', v1, 'resolved_day_type', 'EVERY_DAY',
    'meals', jsonb_build_array(jsonb_build_object('meal_num', 1, 'meal_id', meal1, 'plan_version_id', v1, 'status', 'YES')));
  if not pg_temp.f0_discipline_legacy_retired() then
    out := pg_temp.f0_as(ath_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', payload));
    perform pg_temp.f0_expect('C3.1', 'Disciplina acepta comidas de la versión vigente v1', out, '^OK:');
    perform pg_temp.f0_expect('C3.2', 'El registro diario guarda la versión vigente v1',
      pg_temp.f0_as(ath_uid, 'select habits_data #>> ''{meals,0,plan_version_id}'' from public.daily_logs where user_id = auth.uid() order by log_date desc limit 1'),
      '^OK:' || v1::text || '$');
    perform pg_temp.f0_expect('C3.3', 'Disciplina rechaza comidas de un borrador (v2)',
      pg_temp.f0_as(ath_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text',
        jsonb_set(jsonb_set(payload, '{plan_version_id}', to_jsonb(v2)), '{meals,0,plan_version_id}', to_jsonb(v2)))),
      '^ERR:.*not (approved|effective) for athlete');
  else
    -- F3.1: el camino antiguo está retirado; la misma garantía se comprueba por la vía vigente (public.genesis_discipline).
    select m.id into meal2 from public.athlete_nutrition_meals m where m.version_id = v2 and m.meal_number = 1;
    perform pg_temp.f0_as(ath_uid, 'select public.genesis_discipline(''READ'', null, null, ''{}''::jsonb)::text');
    out := pg_temp.f0_discipline(ath_uid, 'DECLARE_MEAL', ny_today,
      jsonb_build_object('expected_revision', 0, 'plan_version_id', v1, 'meal_id', meal1, 'status', 'REALIZADO'));
    perform pg_temp.f0_record('C3.1', 'Disciplina acepta comidas de la versión vigente v1 (vía F3) y el camino antiguo está retirado',
      out ~ '^OK:' and pg_temp.f0_as(ath_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', payload)) ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED', out);
    perform pg_temp.f0_expect('C3.2', 'El registro diario guarda la versión vigente v1',
      pg_temp.f0_as(ath_uid, 'select habits_data #>> ''{meals,0,plan_version_id}'' from public.daily_logs where user_id = auth.uid() order by log_date desc limit 1'),
      '^OK:' || v1::text || '$');
    perform pg_temp.f0_expect('C3.3', 'Disciplina rechaza comidas de un borrador (v2)',
      pg_temp.f0_discipline(ath_uid, 'DECLARE_MEAL', ny_today,
        jsonb_build_object('expected_revision', 0, 'plan_version_id', v2, 'meal_id', meal2, 'status', 'REALIZADO')),
      '^ERR:.*GENESIS_DISCIPLINE_MEAL_NOT_PLANNED');
  end if;
exception when others then
  perform pg_temp.f0_record('C2', 'fixture de nutrición / Disciplina', false, sqlstate || ':' || sqlerrm);
end
$c2$;

-- C4 · TrainerPro: una sesión guardada es inmutable desde el navegador (solo lectura; se escribe por RPC).
do $c4$
declare
  coach uuid; other uuid; ath uuid; ath_uid uuid; prog uuid; sess uuid;
begin
  coach := pg_temp.f0_coach('ELITE', 'c4-coach');
  other := pg_temp.f0_coach('ELITE', 'c4-other');
  ath := pg_temp.f0_athlete(coach, 'ELITE', 'c4-ath');
  ath_uid := pg_temp.f0_athlete_uid(ath);
  prog := pg_temp.f0_seat(ath);
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data)
  values (prog, ath, pg_temp.f0_coach_pid(coach), 1, current_date, 'America/New_York', '{"title":"F0","exercises":[]}'::jsonb, '{}'::jsonb)
  returning id into sess;

  perform pg_temp.f0_expect('C4.1', 'Atleta lee su sesión guardada', pg_temp.f0_as(ath_uid, format('select count(*)::text from public.athlete_training_sessions where id = %L', sess)), '^OK:1$');
  perform pg_temp.f0_expect('C4.2', 'Atleta no puede editar la sesión', pg_temp.f0_as(ath_uid, format('update public.athlete_training_sessions set routine_day = 2 where id = %L returning 1', sess)), '^ERR:42501');
  perform pg_temp.f0_expect('C4.3', 'Atleta no puede borrar la sesión', pg_temp.f0_as(ath_uid, format('delete from public.athlete_training_sessions where id = %L returning 1', sess)), '^ERR:42501');
  perform pg_temp.f0_expect('C4.4', 'Atleta no puede insertar sesiones directamente',
    pg_temp.f0_as(ath_uid, format('insert into public.athlete_training_sessions (program_id, athlete_id, routine_day, local_date, time_zone, workout_snapshot) values (%L, %L, 1, current_date, ''UTC'', ''{}''::jsonb) returning 1', prog, ath)), '^ERR:42501');
  perform pg_temp.f0_expect('C4.5', 'Coach asignado lee la sesión', pg_temp.f0_as(coach, format('select count(*)::text from public.athlete_training_sessions where id = %L', sess)), '^OK:1$');
  perform pg_temp.f0_expect('C4.6', 'Coach asignado no puede editarla', pg_temp.f0_as(coach, format('update public.athlete_training_sessions set routine_day = 2 where id = %L returning 1', sess)), '^ERR:42501');
  perform pg_temp.f0_expect('C4.7', 'Coach ajeno no ve la sesión', pg_temp.f0_as(other, format('select count(*)::text from public.athlete_training_sessions where id = %L', sess)), '^OK:0$');
  perform pg_temp.f0_record('C4.8', 'La sesión conserva su contenido original',
    (select routine_day = 1 and workout_snapshot ->> 'title' = 'F0' from public.athlete_training_sessions where id = sess));
exception when others then
  perform pg_temp.f0_record('C4', 'fixture de TrainerPro', false, sqlstate || ':' || sqlerrm);
end
$c4$;

-- C5 · Women's Performance: propiedad estricta. Solo la atleta lee su diario; el coach asignado solo ve lo compartido.
do $c5$
declare
  sa uuid; coach uuid; other uuid; ath uuid; ath_uid uuid; out text;
begin
  sa := pg_temp.f0_super_admin('c5-sa');
  coach := pg_temp.f0_coach('ELITE', 'c5-coach');
  other := pg_temp.f0_coach('ELITE', 'c5-other');
  ath := pg_temp.f0_athlete(coach, 'ELITE', 'c5-ath', 'FEMALE');
  ath_uid := pg_temp.f0_athlete_uid(ath);

  perform pg_temp.f0_expect('C5.1', 'Atleta registra su diario privado',
    pg_temp.f0_as(ath_uid, 'select public.genesis_womens_performance_checkin(current_date, true, 3::smallint, 4::smallint, array[''CRAMPS'']::text[])::text'), '^OK:');
  perform pg_temp.f0_expect('C5.2', 'Atleta lee su diario', pg_temp.f0_as(ath_uid, 'select jsonb_array_length(public.genesis_womens_performance_read(null) -> ''checkins'')::text'), '^OK:1$');
  perform pg_temp.f0_expect('C5.3', 'Coach asignado sin consentimiento: no disponible',
    pg_temp.f0_as(coach, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');
  perform pg_temp.f0_expect('C5.4', 'Atleta comparte un tema con su coach', pg_temp.f0_as(ath_uid, 'select public.genesis_womens_performance_share(''TRAINING'', true)::text'), '^OK:');
  out := pg_temp.f0_as(coach, format('select public.genesis_womens_performance_read(%L::uuid)::text', ath));
  perform pg_temp.f0_record('C5.5', 'Coach asignado ve solo lo compartido (sin diario completo)',
    out ~ '"available": true' and out !~ '"checkins"', left(out, 300));
  perform pg_temp.f0_expect('C5.6', 'Super Admin no lee el diario', pg_temp.f0_as(sa, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');
  perform pg_temp.f0_expect('C5.7', 'Coach ajeno no lee el diario', pg_temp.f0_as(other, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');
  perform pg_temp.f0_expect('C5.8', 'Tabla privada inaccesible para el coach', pg_temp.f0_as(coach, 'select count(*)::text from private.womens_performance_checkins'), '^ERR:42501');
  perform pg_temp.f0_expect('C5.9', 'Tabla privada inaccesible para Super Admin', pg_temp.f0_as(sa, 'select count(*)::text from private.womens_performance_checkins'), '^ERR:42501');
exception when others then
  perform pg_temp.f0_record('C5', 'fixture de Women''s Performance', false, sqlstate || ':' || sqlerrm);
end
$c5$;

-- C6 · Aislamiento entre coaches (multi-tenant).
do $c6$
declare
  a uuid; b uuid; ath uuid; ath_uid uuid; prog uuid;
begin
  a := pg_temp.f0_coach('ELITE', 'c6-a');
  b := pg_temp.f0_coach('ELITE', 'c6-b');
  ath := pg_temp.f0_athlete(a, 'ELITE', 'c6-ath');
  ath_uid := pg_temp.f0_athlete_uid(ath);
  prog := pg_temp.f0_seat(ath);
  perform pg_temp.f0_daily_log_fixture(ath_uid, current_date, '{"meals":[]}'::jsonb);

  perform pg_temp.f0_expect('C6.1', 'Coach asignado ve el perfil', pg_temp.f0_as(a, format('select count(*)::text from public.athletes_profile where id = %L', ath)), '^OK:1$');
  perform pg_temp.f0_expect('C6.2', 'Coach ajeno no ve el perfil', pg_temp.f0_as(b, format('select count(*)::text from public.athletes_profile where id = %L', ath)), '^OK:0$');
  perform pg_temp.f0_expect('C6.3', 'Coach ajeno no ve el programa', pg_temp.f0_as(b, format('select count(*)::text from public.athlete_programs where id = %L', prog)), '^OK:0$');
  perform pg_temp.f0_expect('C6.4', 'Coach ajeno no ve los registros diarios', pg_temp.f0_as(b, format('select count(*)::text from public.daily_logs where user_id = %L', ath_uid)), '^OK:0$');
  perform pg_temp.f0_expect('C6.5', 'Coach ajeno no puede editar el perfil',
    pg_temp.f0_as(b, format('with u as (update public.athletes_profile set coach_note = ''F0'' where id = %L returning 1) select count(*)::text from u', ath)), '^(OK:0|ERR:)');
  perform pg_temp.f0_expect('C6.6', 'Coach ajeno no puede activar un programa',
    pg_temp.f0_as(b, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''ELITE'', ''BOTH'', 4, ''WEEK'', null)::text', ath)), '^ERR:.*GENESIS_PROGRAM_(COACH_NOT_ASSIGNED|OPEN_PROGRAM_EXISTS)');
  perform pg_temp.f0_expect('C6.7', 'Coach ajeno no puede crear nutrición',
    pg_temp.f0_as(b, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)::text', prog, pg_temp.f0_nutrition_payload('F0 ajeno'))), '^ERR:');
  perform pg_temp.f0_expect('C6.8', 'Coach Élite asignado lee los registros diarios', pg_temp.f0_as(a, format('select count(*)::text from public.daily_logs where user_id = %L', ath_uid)), '^OK:1$');
exception when others then
  perform pg_temp.f0_record('C6', 'fixture de aislamiento', false, sqlstate || ':' || sqlerrm);
end
$c6$;
