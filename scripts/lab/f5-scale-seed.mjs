// F5 · Siembra de escala para la REVISIÓN (dentro de una transacción que se revierte): misma forma que scripts/lab/f5-scale.mjs.
// coachUser = id de auth.users del coach Élite ya creado; emailPrefix distingue las cuentas de cada arnés.
export const SNAPSHOT = `jsonb_build_array(
  jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 4, 'reps', '6-8', 'rir', '2'),
  jsonb_build_object('name', 'Sentadilla Libre', 'muscle', 'Cuádriceps', 'catalog_id', 'exercise-sentadilla-libre', 'equipment', 'BARBELL', 'sets', 4, 'reps', '5', 'rir', '2'),
  jsonb_build_object('name', 'Remo c/ Barra', 'muscle', 'Espalda', 'catalog_id', 'exercise-remo-c-barra', 'sets', 4, 'reps', '8', 'rir', '2'),
  jsonb_build_object('name', 'Press inclinado con mancuernas', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-inclinado-con-mancuernas', 'sets', 4, 'reps', '10', 'rir', '2'),
  jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 4, 'reps', '12-15', 'rir', '2'),
  jsonb_build_object('name', 'Finisher propio', 'muscle', 'Personalizado', 'sets', 4, 'reps', '15'))`;

// Misma siembra que scripts/lab/f5-scale.mjs (sin desactivar el disparador de Realtime: en la revisión existe y la
// transacción se revierte entera).
export const seed = (from, to, coachUser, emailPrefix) => `do $s$
declare i integer; u uuid; a uuid; cp uuid; tz text := 'America/Bogota'; st timestamptz; prog uuid; d date; k integer; plan text; msg uuid;
begin
  select id into cp from public.coaches_profile where user_id = '${coachUser}';
  for i in ${from}..${to} loop
    u := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', '${emailPrefix}-a' || i || '-' || left(u::text, 6) || '@example.test', now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('genesis_registration_type', 'ATHLETE', 'full_name', 'Escala ' || i), now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = u;
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (gen_random_uuid(), u, now(), now(), 'aal1');
    plan := case when i <= 100 then 'ELITE' when i <= 130 then 'EVOLUCION' else 'IGNICION' end;
    update public.athletes_profile set coach_id = cp, b2c_plan = plan, is_onboarded = true, legal_accepted = true,
      full_name = 'Atleta escala ' || lpad(i::text, 3, '0'), gender = case when i % 2 = 0 then 'Femenino' else 'Masculino' end,
      age = 30, weight = 70, height = 175, goal = case when i % 4 = 0 then 'Recomposición' else 'FAT_LOSS' end,
      routine_status = case when i % 11 = 0 then 'PENDING_AUDIT' else 'APPROVED' end
    where user_id = u returning id into a;
    st := ((now() at time zone tz)::date - (64 + i % 20))::timestamp at time zone tz;
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    values (a, cp, plan, case when plan = 'IGNICION' then 'TRAINING' else 'BOTH' end, 12, 'WEEK', st, st + interval '84 days', 'ACTIVE')
    returning id into prog;
    if plan = 'ELITE' then
      insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
      values (a, (st at time zone tz)::date, tz, '{1,2,4,5}', '{3,6,7}', '${coachUser}', 'COACH');
      for k in 1..60 loop
        d := (now() at time zone tz)::date - k;
        continue when i % 7 = 0 and k < 5;
        insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
        values (a, d, tz, (d::timestamp + interval '7 hours') at time zone tz, 'SCHEDULE', true,
          jsonb_build_object('state', 'PLANNED', 'version_id', a, 'meals', jsonb_build_array(jsonb_build_object('meal_id', 'm1'),
            jsonb_build_object('meal_id', 'm2'), jsonb_build_object('meal_id', 'm3'))), 'scale');
        insert into private.discipline_day_events (request_id, athlete_id, local_date, action, item_key, actor_id, actor_role, item_revision, day_revision, after, created_at)
        select gen_random_uuid(), a, d, x.action, x.action || x.n, u, 'ATHLETE', 1, x.n, jsonb_build_object('status', 'REALIZADO'),
          (d::timestamp + make_interval(hours => 8 + x.n)) at time zone tz
        from (values ('DECLARE_MEAL', 1), ('DECLARE_MEAL', 2), ('SAVE_HABITS', 3), (case when k % 2 = 0 then 'DECLARE_MEAL' else 'LOG_EXTRA_MEAL' end, 4)) x(action, n);
        perform set_config('genesis.discipline_writer', 'f3', true);
        insert into public.daily_logs (user_id, log_date, habits_data) values (u, d, jsonb_build_object('schema_version', 5, 'time_zone', tz, 'local_date', d,
          'revision', 3, 'meals', jsonb_build_array(jsonb_build_object('key', 'meal:' || a || ':m1', 'status', 'REALIZADO'),
            jsonb_build_object('key', 'meal:' || a || ':m2', 'status', case when k % 5 = 0 then 'SIN_REGISTRAR' else 'PARCIAL' end))));
        perform set_config('genesis.discipline_writer', '', true);
      end loop;
    end if;
    insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot,
      performance_data, completed_at)
    select prog, a, cp, 1 + (k2 % 4), dd.d, tz, jsonb_build_object('day', 1 + (k2 % 4), 'title', 'Escala', 'exercises', ${SNAPSHOT}),
      jsonb_build_object('schema_version', 2, 'weight_unit', case when i % 10 = 0 then 'LB' else 'KG' end, 'contract_revision', 'f5-execution-1',
        'exercises', (select jsonb_agg(ex.obj order by ex.e) from (
          select e, jsonb_strip_nulls(jsonb_build_object('exercise_index', e,
            'substitution', case when e = 2 and (k2 + i) % 17 = 0 then jsonb_build_object('executed_name', 'Remo Mancuerna',
              'executed_catalog_id', 'exercise-remo-mancuerna', 'catalog_version', 'f5-catalog-1', 'executed_muscle_group', 'BACK',
              'executed_equipment', 'DUMBBELL', 'reason', 'EQUIPMENT_UNAVAILABLE', 'recorded_by_role', 'ATHLETE',
              'recorded_at', (dd.d::timestamp + interval '18 hours') at time zone tz) end,
            'omission', case when e = 5 and (k2 + i) % 23 = 0 then jsonb_build_object('reason', 'PAIN_OR_DISCOMFORT', 'note', 'molestia',
              'recorded_by_role', 'ATHLETE', 'recorded_at', (dd.d::timestamp + interval '18 hours') at time zone tz) end,
            'sets', (select jsonb_agg(case when e = 5 and (k2 + i) % 23 = 0 and sn > 1 then jsonb_build_object('set_number', sn, 'status', 'SKIPPED')
              else jsonb_strip_nulls(jsonb_build_object('set_number', sn, 'status', 'COMPLETED',
                'weight', case when e = 5 then null when e = 0 and i % 3 = 0 then 70 + k2 * 0.5 else (array[80, 100, 70, 26, 8])[e + 1] + (k2 % 3) * 2.5 end,
                'reps', case when e = 1 then 5 when e = 4 then 12 when e = 5 then 15 else 8 end,
                'rir', case when sn = 4 and k2 % 5 = 0 then null when sn = 4 and k2 % 7 = 0 then 5 when sn = 4 then 6 else 3 - sn end)) end
              order by sn) from generate_series(1, 4) sn))) as obj
          from generate_series(0, 5) e) ex)),
      (dd.d::timestamp + interval '18 hours') at time zone tz
    from generate_series(1, 63) k2
    cross join lateral (select (now() at time zone tz)::date - k2 as d) dd
    where extract(isodow from dd.d) in (1, 2, 4, 5);
    for k in 1..40 loop
      perform set_config('request.jwt.claims', json_build_object('sub', case when (k + case when i % 5 = 0 then 1 else 0 end) % 2 = 0 then u::text else '${coachUser}' end, 'role', 'authenticated')::text, true);
      insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message)
      values (auth.uid(), 'x', 'ATHLETE', 'PRIVATE', case when auth.uid() = u then '${coachUser}'::uuid else u end, 'Mensaje de escala ' || k)
      returning id into msg;
      update public.chat_messages set created_at = now() - make_interval(hours => 41 - k, secs => i) where id = msg;
    end loop;
    perform set_config('request.jwt.claims', '', true);
    if i % 9 = 0 and plan <> 'IGNICION' then
      insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, program_id, coach_id, state)
      values (a, 'SURVEY:1', 1, prog, cp, case when i % 2 = 0 then 'READY' else 'PENDING' end);
    end if;
    if i <= 20 then
      insert into private.training_volume_references (coach_id, athlete_id, scope, classification_version, muscle_group, mev, mrv, revision,
        request_id, author_user_id)
      values (cp, a, 'ATHLETE', 'f5-muscle-groups-1', 'CHEST', 6, 12, 1, gen_random_uuid(), '${coachUser}');
    end if;
  end loop;
end
$s$;`;
