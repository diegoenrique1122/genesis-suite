-- GENESIS F2 · Vigencia futura (cola), «Repetir semana» encadenable, resolutor único y Disciplina con planes semanales.
--   GENESIS_LAB=genesis-f2 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f2 [--with-migration ...]
-- Arnés de F0: cuentas f0-*@example.test en UNA transacción que siempre se revierte. Requiere F0, F1 y las tres migraciones de F2.

-- Versión APROBADA creada como fixture (recorre DRAFT → PENDING_REVIEW → APPROVED, como exigen las guardas).
create function pg_temp.f2_approved(p_plan uuid, p_author uuid, p_title text, p_starts date, p_ends date, p_tz text,
  p_meals integer default 3, p_weekly boolean default true)
returns uuid language plpgsql as $$
declare v uuid; n integer;
begin
  select coalesce(max(version_number), 0) + 1 into n from public.athlete_nutrition_plan_versions where plan_id = p_plan;
  insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on, ends_on,
    target_calories_kcal, target_protein_g, target_carbs_g, target_fat_g, authored_by)
  values (p_plan, n, p_title, p_tz, p_starts, p_ends, 2100, 150, 230, 65, p_author) returning id into v;
  insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title)
  select v, d, 'EVERY_DAY', m, p_title || ' · día ' || d || ' · comida ' || m
  from generate_series(case when p_weekly then 1 else 0 end, case when p_weekly then 7 else 0 end) d, generate_series(1, p_meals) m;
  insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
  select id, 1, 'Alimento ' || meal_number, 100, 'G' from public.athlete_nutrition_meals where version_id = v;
  update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp() where id = v;
  update public.athlete_nutrition_plan_versions set status = 'APPROVED', reviewed_by = p_author, reviewed_at = clock_timestamp(),
    review_note = 'Fixture F2' where id = v;
  return v;
end;
$$;

create function pg_temp.f2_local_today(p_tz text) returns date language sql stable as $$ select (now() at time zone p_tz)::date $$;

-- Registro de Disciplina con las comidas de HOY de la versión (o de otro día de la semana, para probar el rechazo).
create function pg_temp.f2_checkin_payload(p_version uuid, p_tz text, p_week_day integer default null, p_limit integer default 99)
returns jsonb language sql stable as $$
  select jsonb_build_object('time_zone', p_tz, 'metrics', jsonb_build_object('water', '2', 'sleep', '7', 'steps', '8000'), 'training', jsonb_build_object('completed', 'YES'),
    'plan_version_id', p_version, 'resolved_day_type', 'EVERY_DAY',
    'meals', (select jsonb_agg(jsonb_build_object('meal_num', m.meal_number, 'status', 'YES', 'meal_id', m.id,
        'plan_version_id', p_version) order by m.meal_number)
      from (select * from public.athlete_nutrition_meals x where x.version_id = p_version and x.day_type = 'EVERY_DAY'
        and x.week_day = coalesce(p_week_day, (select case when exists (select 1 from public.athlete_nutrition_meals y
          where y.version_id = p_version and y.week_day = extract(isodow from (now() at time zone p_tz))::int)
          then extract(isodow from (now() at time zone p_tz))::int else 0 end))
        order by x.meal_number limit p_limit) m));
$$;

create function pg_temp.f2_state(p_uid uuid, p_program uuid)
returns jsonb language plpgsql as $$
declare out text;
begin
  out := pg_temp.f0_as(p_uid, format('select public.genesis_get_effective_nutrition_plan(%L::uuid, %L)::text', p_program, 'EVERY_DAY'));
  return case when out like 'OK:%' then substr(out, 4)::jsonb else jsonb_build_object('error', out) end;
end;
$$;

do $f2_schedule$
declare
  coach uuid; ign_coach uuid; foreign_coach uuid;
  ath uuid; ath_uid uuid; prog uuid; plan uuid;
  wk uuid; wk_uid uuid; wk_prog uuid; wk_plan uuid;
  tz text := 'America/Bogota';
  far text := 'Pacific/Auckland';
  today date;
  a uuid; b uuid; c uuid; d uuid; rep uuid; legacy uuid; weekly uuid;
  rev integer; out text; st jsonb; before_a text; v_at timestamptz;
  f3m uuid; f3_other uuid; f3_ok boolean;
begin
  coach := pg_temp.f0_coach('EVOLUCION', 'f2s-coach');
  ign_coach := pg_temp.f0_coach('IGNICION', 'f2s-ign');
  foreign_coach := pg_temp.f0_coach('ELITE', 'f2s-foreign');
  ath := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2s-ath'); ath_uid := pg_temp.f0_athlete_uid(ath);
  prog := pg_temp.f0_seat(ath);
  insert into public.athlete_nutrition_plans (athlete_id, program_id) values (ath, prog) returning id into plan;
  today := pg_temp.f2_local_today(tz);

  a := pg_temp.f2_approved(plan, coach, 'Plan actual', today - 1, null, tz);
  out := pg_temp.f0_as(coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', prog, a));
  st := pg_temp.f2_state(ath_uid, prog);
  perform pg_temp.f0_record('S.1', 'Base: la versión actual está vigente hoy para el atleta (selección clásica sin cambios)',
    out like 'OK:%' and st->>'state' = 'EFFECTIVE' and st #>> '{effective_plan,version_id}' = a::text, out || ' ' || st::text);

  -- ---------------------------------------------------------------- aprobada ≠ vigente; la futura no reemplaza hoy
  b := pg_temp.f2_approved(plan, coach, 'Plan futuro', today + 3, null, tz);
  perform pg_temp.f0_record('S.2', 'Aprobada no es vigente: aprobar una versión no cambia lo que el atleta ve hoy',
    (pg_temp.f2_state(ath_uid, prog)) #>> '{effective_plan,version_id}' = a::text);
  select selection_revision into rev from public.athlete_nutrition_plans where id = plan;
  out := pg_temp.f0_as(coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, b, rev));
  st := pg_temp.f2_state(ath_uid, prog);
  perform pg_temp.f0_record('S.3', 'Seleccionar una versión futura con un plan vigente la PROGRAMA: hoy sigue la actual',
    out like 'OK:%' and (substr(out, 4)::jsonb->>'scheduled_version_id') = b::text
    and (select active_version_id from public.athlete_nutrition_plans where id = plan) = a
    and st->>'state' = 'EFFECTIVE' and st #>> '{effective_plan,version_id}' = a::text
    and st->>'scheduled_version_id' = b::text and (st->>'scheduled_starts_on')::date = today + 3, out || ' ' || st::text);
  perform pg_temp.f0_record('S.4', 'El atleta recibe un aviso de cambio programado sin detalles del plan',
    exists (select 1 from public.system_notifications where recipient_id = ath_uid and type = 'NUTRITION_UPDATED'
      and title = 'Cambio de plan nutricional programado'));

  -- ---------------------------------------------------------------- resolutor único y límites de fecha / zona horaria
  v_at := ((today + 3)::timestamp at time zone tz);
  perform pg_temp.f0_record('S.5', 'Resolutor: un minuto antes de la medianoche local de inicio sigue la actual; un minuto después, la programada',
    private.genesis_nutrition_effective_version_id(plan, v_at - interval '1 minute') = a
    and private.genesis_nutrition_effective_version_id(plan, v_at + interval '1 minute') = b
    and private.genesis_nutrition_effective_version_id(plan, v_at) = b);
  delete from private.nutrition_version_schedule where plan_id = plan;
  c := pg_temp.f2_approved(plan, coach, 'Plan Auckland', pg_temp.f2_local_today(far) + 1, null, far);
  insert into private.nutrition_version_schedule (version_id, plan_id) values (c, plan);
  v_at := ((pg_temp.f2_local_today(far) + 1)::timestamp at time zone far);
  perform pg_temp.f0_record('S.6', 'La fecha de inicio se evalúa en la zona de la versión (Auckland ≠ Bogotá ≠ UTC)',
    private.genesis_nutrition_effective_version_id(plan, v_at - interval '1 second') = a
    and private.genesis_nutrition_effective_version_id(plan, v_at) = c
    and (v_at at time zone 'UTC')::date <> (v_at at time zone far)::date);
  delete from private.nutrition_version_schedule where plan_id = plan;

  -- ---------------------------------------------------------------- programar / cancelar
  select selection_revision into rev from public.athlete_nutrition_plans where id = plan;
  perform pg_temp.f0_expect('S.7', 'Programar una versión que empieza hoy o antes: GENESIS_NUTRITION_SCHEDULE_FUTURE_REQUIRED',
    pg_temp.f0_as(coach, format('select public.genesis_schedule_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, a, rev)),
    'GENESIS_NUTRITION_SCHEDULE_FUTURE_REQUIRED');
  perform pg_temp.f0_expect('S.8', 'Programar con revisión de selección obsoleta: GENESIS_NUTRITION_STALE_SELECTION',
    pg_temp.f0_as(coach, format('select public.genesis_schedule_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, b, rev - 1)),
    'GENESIS_NUTRITION_STALE_SELECTION');
  perform pg_temp.f0_expect('S.9', 'Un coach ajeno no puede programar', pg_temp.f0_as(foreign_coach,
    format('select public.genesis_schedule_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, b, rev)), 'GENESIS_NUTRITION_COACH_FORBIDDEN');
  perform pg_temp.f0_expect('S.10', 'El atleta no puede programar', pg_temp.f0_as(ath_uid,
    format('select public.genesis_schedule_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, b, rev)), 'GENESIS_NUTRITION_ACTOR_FORBIDDEN');
  out := pg_temp.f0_as(coach, format('select public.genesis_schedule_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, b, rev));
  perform pg_temp.f0_record('S.11', 'Programar una versión futura aprobada: queda programada y la vigente no cambia',
    out like 'OK:%' and (substr(out, 4)::jsonb->>'scheduled_version_id') = b::text and (substr(out, 4)::jsonb->>'effective_version_id') = a::text, out);
  select selection_revision into rev from public.athlete_nutrition_plans where id = plan;
  out := pg_temp.f0_as(coach, format('select public.genesis_schedule_nutrition_version(%L::uuid, null, %s)::text', prog, rev));
  perform pg_temp.f0_record('S.12', 'Cancelar todas las programaciones (versión nula): cola vacía y la vigente intacta',
    out like 'OK:%' and not exists (select 1 from private.nutrition_version_schedule where plan_id = plan)
    and (select active_version_id = a from public.athlete_nutrition_plans where id = plan), out);

  -- ---------------------------------------------------------------- repetir semana
  select md5(to_jsonb(v)::text || coalesce((select string_agg(to_jsonb(m)::text, ',' order by m.id) from public.athlete_nutrition_meals m where m.version_id = v.id), ''))
    into before_a from public.athlete_nutrition_plan_versions v where v.id = a;
  select selection_revision into rev from public.athlete_nutrition_plans where id = plan;
  perform pg_temp.f0_expect('S.13', 'Repetir semana hacia una fecha pasada o de hoy: GENESIS_NUTRITION_SCHEDULE_FUTURE_REQUIRED',
    pg_temp.f0_as(coach, format('select public.genesis_repeat_nutrition_week(%L::uuid, %L::uuid, %L::date, null, %s)::text', prog, a, today, rev)),
    'GENESIS_NUTRITION_SCHEDULE_FUTURE_REQUIRED');
  perform pg_temp.f0_expect('S.14', 'Repetir semana con fin no posterior al inicio: GENESIS_NUTRITION_REPEAT_DATES_INVALID',
    pg_temp.f0_as(coach, format('select public.genesis_repeat_nutrition_week(%L::uuid, %L::uuid, %L::date, %L::date, %s)::text', prog, a, today + 7, today + 7, rev)),
    'GENESIS_NUTRITION_REPEAT_DATES_INVALID');
  out := pg_temp.f0_as(coach, format('select public.genesis_repeat_nutrition_week(%L::uuid, %L::uuid, %L::date, %L::date, %s)::text', prog, a, today + 7, today + 14, rev));
  rep := (substr(out, 4)::jsonb->>'version_id')::uuid;
  perform pg_temp.f0_record('S.15', 'Repetir semana: versión NUEVA aprobada (REPEAT:<origen>), mismas comidas, fechas pedidas y programada',
    out like 'OK:%' and exists (select 1 from public.athlete_nutrition_plan_versions v where v.id = rep and v.status = 'APPROVED'
      and v.source_reference = 'REPEAT:' || a and v.starts_on = today + 7 and v.ends_on = today + 14 and v.reviewed_by = coach)
    and (select count(*) from public.athlete_nutrition_meals where version_id = rep) = (select count(*) from public.athlete_nutrition_meals where version_id = a)
    and (select count(*) from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id = i.meal_id where m.version_id = rep) = 21
    and exists (select 1 from private.nutrition_version_schedule where plan_id = plan and version_id = rep), out);
  perform pg_temp.f0_record('S.16', 'Repetir semana no modifica la versión aprobada de origen ni el plan de hoy',
    (select md5(to_jsonb(v)::text || coalesce((select string_agg(to_jsonb(m)::text, ',' order by m.id) from public.athlete_nutrition_meals m where m.version_id = v.id), ''))
       from public.athlete_nutrition_plan_versions v where v.id = a) = before_a
    and (pg_temp.f2_state(ath_uid, prog)) #>> '{effective_plan,version_id}' = a::text);
  select selection_revision into rev from public.athlete_nutrition_plans where id = plan;
  perform pg_temp.f0_expect('S.17', 'Dos programadas no pueden empezar el mismo día (GENESIS_NUTRITION_SCHEDULE_OCCUPIED)',
    pg_temp.f0_as(coach, format('select public.genesis_repeat_nutrition_week(%L::uuid, %L::uuid, %L::date, null, %s)::text', prog, a, today + 7, rev)),
    'GENESIS_NUTRITION_SCHEDULE_OCCUPIED');
  out := pg_temp.f0_as(coach, format('select public.genesis_repeat_nutrition_week(%L::uuid, %L::uuid, %L::date, %L::date, %s)::text', prog, rep, today + 14, today + 21, rev));
  d := (substr(out, 4)::jsonb->>'version_id')::uuid;
  perform pg_temp.f0_record('S.17b', '«Repetir semana» se encadena: la siguiente semana queda en la cola detrás de la programada',
    out like 'OK:%' and (select count(*) from private.nutrition_version_schedule where plan_id = plan) = 2
    and private.genesis_nutrition_effective_version_id(plan, ((today + 7)::timestamp at time zone tz) + interval '1 hour') = rep
    and private.genesis_nutrition_effective_version_id(plan, ((today + 14)::timestamp at time zone tz) + interval '1 hour') = d
    and (substr(out, 4)::jsonb->'scheduled'->0->>'version_id') = rep::text and jsonb_array_length(substr(out, 4)::jsonb->'scheduled') = 2, out);
  out := private.genesis_nutrition_promote_scheduled(plan, ((today + 7)::timestamp at time zone tz) + interval '1 hour')::text;
  perform pg_temp.f0_record('S.18', 'Consolidación: la programada que ya rige pasa a seleccionada y sale de la cola; las futuras siguen',
    out = 'true' and (select active_version_id = rep from public.athlete_nutrition_plans where id = plan)
    and not exists (select 1 from private.nutrition_version_schedule where version_id = rep)
    and exists (select 1 from private.nutrition_version_schedule where version_id = d), out);
  delete from private.nutrition_version_schedule where plan_id = plan;
  update public.athlete_nutrition_plans set active_version_id = a where id = plan;
  -- Cancelar una programación concreta.
  select selection_revision into rev from public.athlete_nutrition_plans where id = plan;
  out := pg_temp.f0_as(coach, format('select public.genesis_schedule_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, b, rev));
  select selection_revision into rev from public.athlete_nutrition_plans where id = plan;
  out := pg_temp.f0_as(coach, format('select public.genesis_unschedule_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, b, rev));
  perform pg_temp.f0_record('S.18b', 'Cancelar una programación concreta la quita de la cola sin tocar la vigente',
    out like 'OK:%' and not exists (select 1 from private.nutrition_version_schedule where version_id = b)
    and (select active_version_id = a from public.athlete_nutrition_plans where id = plan), out);
  select selection_revision into rev from public.athlete_nutrition_plans where id = plan;
  perform pg_temp.f0_expect('S.18c', 'Cancelar algo que no está programado: GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID',
    pg_temp.f0_as(coach, format('select public.genesis_unschedule_nutrition_version(%L::uuid, %L::uuid, %s)::text', prog, b, rev)),
    'GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID');

  -- ---------------------------------------------------------------- guardas
  begin
    perform private.genesis_nutrition_enqueue(plan, a, coach);
    perform pg_temp.f0_record('S.19', 'Cola: la seleccionada no puede programarse', false, 'aceptado');
  exception when others then
    perform pg_temp.f0_record('S.19', 'Cola: la seleccionada no puede programarse', sqlerrm = 'GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID', sqlerrm);
  end;
  out := pg_temp.f0_as(coach, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)::text', prog, pg_temp.f0_nutrition_payload('Borrador F2')));
  begin
    perform private.genesis_nutrition_enqueue(plan, (substr(out, 4)::jsonb->>'version_id')::uuid, coach);
    perform pg_temp.f0_record('S.20', 'Cola: solo una versión APROBADA puede programarse', false, 'aceptado');
  exception when others then
    perform pg_temp.f0_record('S.20', 'Cola: solo una versión APROBADA puede programarse', sqlerrm = 'GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID', sqlerrm);
  end;

  -- ---------------------------------------------------------------- Disciplina con plan semanal
  wk := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2s-wk'); wk_uid := pg_temp.f0_athlete_uid(wk);
  wk_prog := pg_temp.f0_seat(wk);
  insert into public.athlete_nutrition_plans (athlete_id, program_id) values (wk, wk_prog) returning id into wk_plan;
  weekly := pg_temp.f2_approved(wk_plan, coach, 'Semana', pg_temp.f2_local_today(tz) - 1, null, tz, 3, true);
  out := pg_temp.f0_as(coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', wk_prog, weekly));
  st := pg_temp.f2_state(wk_uid, wk_prog);
  perform pg_temp.f0_record('S.21', 'Plan de 7 días: la lectura resuelve las 3 comidas del día de la semana actual',
    st->>'state' = 'EFFECTIVE' and jsonb_array_length(st #> '{effective_plan,meals}') = 3
    and (st #>> '{effective_plan,resolved_week_day}')::int = extract(isodow from (now() at time zone tz))::int, st::text);
  if not pg_temp.f0_discipline_legacy_retired() then
    out := pg_temp.f0_as(wk_uid, format('select (select saved_payload->>''plan_version_id'' from public.save_daily_discipline_checkin(%L::jsonb))',
      pg_temp.f2_checkin_payload(weekly, tz)));
    perform pg_temp.f0_record('S.22', 'Disciplina registra un plan de 7 días con las comidas de hoy (antes se rechazaba: contaba la semana entera)',
      out = 'OK:' || weekly, out);
    perform pg_temp.f0_expect('S.23', 'Disciplina rechaza una comida de otro día de la semana con el mismo número',
      pg_temp.f0_as(wk_uid, format('select (select log_date from public.save_daily_discipline_checkin(%L::jsonb))::text',
        pg_temp.f2_checkin_payload(weekly, tz, case when extract(isodow from (now() at time zone tz))::int = 1 then 2 else 1 end))),
      'meal is not part of selected nutrition version');
    perform pg_temp.f0_expect('S.24', 'Disciplina rechaza un registro con menos comidas que las de hoy',
      pg_temp.f0_as(wk_uid, format('select (select log_date from public.save_daily_discipline_checkin(%L::jsonb))::text',
        pg_temp.f2_checkin_payload(weekly, tz, null, 2))), 'meal records do not match');
    -- Una programación que ya rige es la versión vigente también para Disciplina; la anterior deja de aceptarse.
    legacy := pg_temp.f2_approved(wk_plan, coach, 'Clásico', pg_temp.f2_local_today(tz) - 2, null, tz, 2, false);
    update public.athlete_nutrition_plans set active_version_id = legacy where id = wk_plan;
    insert into private.nutrition_version_schedule (version_id, plan_id) values (weekly, wk_plan);
    st := pg_temp.f2_state(wk_uid, wk_prog);
    out := pg_temp.f0_as(wk_uid, format('select (select saved_payload->>''plan_version_id'' from public.save_daily_discipline_checkin(%L::jsonb))',
      pg_temp.f2_checkin_payload(weekly, tz)));
    perform pg_temp.f0_record('S.25', 'Programación ya vigente: la lectura y Disciplina usan la misma versión (resolutor único)',
      st #>> '{effective_plan,version_id}' = weekly::text and out = 'OK:' || weekly and st->>'scheduled_version_id' is null
      and (st->>'selected_from_schedule')::boolean, out || ' ' || st::text);
    perform pg_temp.f0_expect('S.26', 'Disciplina rechaza la versión seleccionada que ya no rige',
      pg_temp.f0_as(wk_uid, format('select (select log_date from public.save_daily_discipline_checkin(%L::jsonb))::text',
        pg_temp.f2_checkin_payload(legacy, tz))), 'not effective for athlete');
    delete from private.nutrition_version_schedule where plan_id = wk_plan;
    out := pg_temp.f0_as(wk_uid, format('select (select saved_payload->>''plan_version_id'' from public.save_daily_discipline_checkin(%L::jsonb))',
      pg_temp.f2_checkin_payload(legacy, tz)));
    perform pg_temp.f0_record('S.27', 'Plan clásico (todas las comidas en el día 0): Disciplina lo registra igual que antes', out = 'OK:' || legacy, out);
  else
    -- F3.1: el camino antiguo de Disciplina está retirado; las mismas garantías se comprueban por la vía vigente
    -- (public.genesis_discipline), que exige un atleta Élite: el fixture lo pasa a ese plan.
    update public.athletes_profile set b2c_plan = 'ELITE' where id = wk;
    perform pg_temp.f0_as(wk_uid, 'select public.genesis_discipline(''READ'', null, null, ''{}''::jsonb)::text');
    f3_ok := true;
    for f3m in select m.id from public.athlete_nutrition_meals m where m.version_id = weekly
        and m.week_day = extract(isodow from (now() at time zone tz))::int order by m.meal_number loop
      f3_ok := f3_ok and pg_temp.f0_discipline(wk_uid, 'DECLARE_MEAL', pg_temp.f2_local_today(tz),
        jsonb_build_object('expected_revision', 0, 'plan_version_id', weekly, 'meal_id', f3m, 'status', 'REALIZADO')) ~ '^OK:';
    end loop;
    perform pg_temp.f0_record('S.22', 'Disciplina (F3) registra un plan de 7 días con las 3 comidas de hoy; el camino antiguo está retirado',
      f3_ok and (select jsonb_array_length(habits_data -> 'meals') from public.daily_logs where user_id = wk_uid and log_date = pg_temp.f2_local_today(tz)) = 3
      and (select bool_and(e ->> 'plan_version_id' = weekly::text) from public.daily_logs d, jsonb_array_elements(d.habits_data -> 'meals') e
           where d.user_id = wk_uid and d.log_date = pg_temp.f2_local_today(tz))
      and pg_temp.f0_as(wk_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', pg_temp.f2_checkin_payload(weekly, tz))) ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED');
    select m.id into f3_other from public.athlete_nutrition_meals m where m.version_id = weekly and m.meal_number = 1
      and m.week_day = case when extract(isodow from (now() at time zone tz))::int = 1 then 2 else 1 end;
    perform pg_temp.f0_expect('S.23', 'Disciplina (F3) rechaza una comida de otro día de la semana con el mismo número',
      pg_temp.f0_discipline(wk_uid, 'DECLARE_MEAL', pg_temp.f2_local_today(tz),
        jsonb_build_object('expected_revision', 0, 'plan_version_id', weekly, 'meal_id', f3_other, 'status', 'REALIZADO')), 'GENESIS_DISCIPLINE_MEAL_NOT_PLANNED');
    perform pg_temp.f0_record('S.24', 'Lo previsto de hoy son exactamente las 3 comidas del día (no la semana): ni menos ni más',
      (select jsonb_array_length(c.nutrition -> 'meals') from private.discipline_day_contexts c where c.athlete_id = wk
       order by c.captured_at desc limit 1) = 3);
    legacy := pg_temp.f2_approved(wk_plan, coach, 'Clásico', pg_temp.f2_local_today(tz) - 2, null, tz, 2, false);
    update public.athlete_nutrition_plans set active_version_id = legacy where id = wk_plan;
    insert into private.nutrition_version_schedule (version_id, plan_id) values (weekly, wk_plan);
    st := pg_temp.f2_state(wk_uid, wk_prog);
    perform pg_temp.f0_as(wk_uid, 'select public.genesis_discipline(''READ'', null, null, ''{}''::jsonb)::text');
    select m.id into f3m from public.athlete_nutrition_meals m where m.version_id = weekly
      and m.week_day = extract(isodow from (now() at time zone tz))::int and m.meal_number = 1;
    out := pg_temp.f0_discipline(wk_uid, 'DECLARE_MEAL', pg_temp.f2_local_today(tz),
      jsonb_build_object('expected_revision', 1, 'plan_version_id', weekly, 'meal_id', f3m, 'status', 'PARCIAL'));
    perform pg_temp.f0_record('S.25', 'Programación ya vigente: la lectura y Disciplina (F3) usan la misma versión (resolutor único)',
      st #>> '{effective_plan,version_id}' = weekly::text and out ~ '^OK:' and st->>'scheduled_version_id' is null
      and (st->>'selected_from_schedule')::boolean
      and (select c.nutrition ->> 'version_id' from private.discipline_day_contexts c where c.athlete_id = wk order by c.captured_at desc limit 1) = weekly::text,
      out || ' ' || st::text);
    select m.id into f3_other from public.athlete_nutrition_meals m where m.version_id = legacy and m.meal_number = 1;
    perform pg_temp.f0_expect('S.26', 'Disciplina (F3) rechaza la versión seleccionada que ya no rige',
      pg_temp.f0_discipline(wk_uid, 'DECLARE_MEAL', pg_temp.f2_local_today(tz),
        jsonb_build_object('expected_revision', 0, 'plan_version_id', legacy, 'meal_id', f3_other, 'status', 'REALIZADO')), 'GENESIS_DISCIPLINE_MEAL_NOT_PLANNED');
    delete from private.nutrition_version_schedule where plan_id = wk_plan;
    perform pg_temp.f0_as(wk_uid, 'select public.genesis_discipline(''READ'', null, null, ''{}''::jsonb)::text');
    out := pg_temp.f0_discipline(wk_uid, 'DECLARE_MEAL', pg_temp.f2_local_today(tz),
      jsonb_build_object('expected_revision', 0, 'plan_version_id', legacy, 'meal_id', f3_other, 'status', 'REALIZADO'));
    perform pg_temp.f0_record('S.27', 'Plan clásico (todas las comidas en el día 0): Disciplina (F3) lo registra igual que antes',
      out ~ '^OK:' and (select c.nutrition ->> 'version_id' from private.discipline_day_contexts c where c.athlete_id = wk order by c.captured_at desc limit 1) = legacy::text, out);
  end if;

  -- ---------------------------------------------------------------- Ignición
  d := pg_temp.f0_athlete(ign_coach, 'EVOLUCION', 'f2s-ignath');
  perform pg_temp.f0_expect('S.29', 'Coach Ignición: no puede programar ni repetir',
    pg_temp.f0_as(ign_coach, format('select public.genesis_repeat_nutrition_week(%L::uuid, %L::uuid, %L::date, null, 0)::text',
      pg_temp.f0_seat(d), a, today + 7)), 'GENESIS_NUTRITION_COACH_FORBIDDEN|GENESIS_NUTRITION_PLAN_REQUIRED');
  perform pg_temp.f0_record('S.30', 'Permisos: el resolutor y la consolidación no se exponen; las RPC solo a authenticated',
    not has_function_privilege('authenticated', 'private.genesis_nutrition_effective_version_id(uuid,timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_nutrition_promote_scheduled(uuid,timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.genesis_schedule_nutrition_version(uuid,uuid,integer)', 'execute')
    and not has_function_privilege('anon', 'public.genesis_unschedule_nutrition_version(uuid,uuid,integer)', 'execute')
    and not has_table_privilege('authenticated', 'private.nutrition_version_schedule', 'select')
    and has_function_privilege('authenticated', 'public.genesis_repeat_nutrition_week(uuid,uuid,date,date,integer)', 'execute'));
end
$f2_schedule$;
