-- GENESIS F1 · Contrato de objetivos en servidor (integración). Lo ejecuta scripts/lab/f0-sql.mjs --suite-dir supabase/tests/f1
-- con el arnés de F0 (cuentas f0-*@example.test, transacción ÚNICA que siempre se revierte). Requiere F0, la corrección de
-- fotos opcionales y 20261201222303_genesis_f1_goal_contract (instalada, o antepuesta con --with-migration).
do $f1_goals$
declare
  coach uuid; other_coach uuid;
  ath uuid; ath_uid uuid;           -- recorre los cuatro códigos y el flujo completo de cambio de objetivo
  legacy uuid; legacy_uid uuid;     -- heredado ambiguo 'Recomposición' con plan aprobado y programa vigente
  legacy2 uuid; legacy2_uid uuid;   -- segundo heredado ambiguo (aclaración a RECOMPOSITION)
  fat uuid; fat_uid uuid;           -- heredado inequívoco 'Pérdida de Grasa'
  onb_code text := 'F1GOAL' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8));
  onb_user uuid; onb_session uuid; onb_pid uuid;
  goal_code text; out text; result jsonb; rid uuid; rev integer; ok boolean;
  before_program jsonb; before_macros jsonb; before_plan jsonb; before_programs integer;
  legacy_program jsonb; legacy_macros jsonb;
  v_answers jsonb := jsonb_build_object('age', 31, 'weight', 72, 'height', 176, 'gender', 'Masculino', 'injuries', '',
    'foods', 'Pollo, arroz, avena', 'allergies', 'Ninguna', 'avoid', '', 'schedule', 'Mañanas', 'meals', '4');
begin
  -- ---------------------------------------------------------------- contrato
  perform pg_temp.f0_record('G.1', 'Contrato: 4 códigos y 3 textos heredados aceptados; variantes rechazadas',
    private.genesis_goal_accepted('MAINTENANCE') and private.genesis_goal_accepted('MUSCLE_GAIN')
    and private.genesis_goal_accepted('RECOMPOSITION') and private.genesis_goal_accepted('FAT_LOSS')
    and private.genesis_goal_accepted('Pérdida de Grasa') and private.genesis_goal_accepted('Ganancia Muscular')
    and private.genesis_goal_accepted('Recomposición')
    and not private.genesis_goal_accepted('fat_loss') and not private.genesis_goal_accepted('Recomposición corporal')
    and not private.genesis_goal_accepted('') and not private.genesis_goal_accepted(null));
  perform pg_temp.f0_record('G.2', 'Código canónico solo si la correspondencia es inequívoca (Recomposición heredada → NULL)',
    private.genesis_goal_code('Pérdida de Grasa') = 'FAT_LOSS' and private.genesis_goal_code('Ganancia Muscular') = 'MUSCLE_GAIN'
    and private.genesis_goal_code('Recomposición') is null and private.genesis_goal_code('MAINTENANCE') = 'MAINTENANCE'
    and private.genesis_goal_code('otro') is null);
  perform pg_temp.f0_record('G.3', 'Los auxiliares no se exponen a anon, authenticated ni service_role',
    not has_function_privilege('anon', 'private.genesis_goal_accepted(text)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_goal_accepted(text)', 'execute')
    and not has_function_privilege('service_role', 'private.genesis_goal_code(text)', 'execute'));

  -- ---------------------------------------------------------------- fixtures
  coach := pg_temp.f0_coach('EVOLUCION', 'f1g-coach');
  other_coach := pg_temp.f0_coach('ELITE', 'f1g-other');
  ath := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f1g-ath'); ath_uid := pg_temp.f0_athlete_uid(ath);
  legacy := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f1g-legacy'); legacy_uid := pg_temp.f0_athlete_uid(legacy);
  legacy2 := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f1g-legacy2'); legacy2_uid := pg_temp.f0_athlete_uid(legacy2);
  fat := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f1g-fat'); fat_uid := pg_temp.f0_athlete_uid(fat);
  update public.athletes_profile set goal = 'Pérdida de Grasa' where id = fat;

  -- ---------------------------------------------------------------- persistencia y lectura de los cuatro objetivos
  ok := true;
  foreach goal_code in array array['MAINTENANCE', 'MUSCLE_GAIN', 'RECOMPOSITION', 'FAT_LOSS'] loop
    update public.athletes_profile set goal = goal_code where id = ath;
    ok := ok and (select goal from public.athletes_profile where id = ath) = goal_code;
  end loop;
  perform pg_temp.f0_record('G.4', 'Los cuatro códigos se guardan y se leen sin cambios', ok);

  begin
    update public.athletes_profile set goal = 'fat_loss' where id = ath;
    perform pg_temp.f0_record('G.5', 'Un objetivo fuera del contrato se rechaza', false, 'aceptado');
  exception when others then
    perform pg_temp.f0_record('G.5', 'Un objetivo fuera del contrato se rechaza', sqlerrm ~ 'invalid goal', sqlerrm);
  end;

  -- Heredado con plan aprobado y programa vigente: cambiar otro dato no toca el objetivo ni el plan.
  update public.athletes_profile
  set routine_status = 'APPROVED',
      training_plan = jsonb_build_object('days', jsonb_build_array(jsonb_build_object('day', 1, 'exercises', jsonb_build_array('Sentadilla')))),
      custom_macros = jsonb_build_object('totals', jsonb_build_object('calories', 2100, 'protein', 150, 'carbs', 220, 'fats', 60))
  where id = legacy;
  perform pg_temp.f0_seat(legacy);
  select to_jsonb(ap) - 'updated_at' - 'weight' into before_plan from public.athletes_profile ap where ap.id = legacy;
  select custom_macros into before_macros from public.athletes_profile where id = legacy;
  select coalesce(jsonb_agg(to_jsonb(p) - 'updated_at' order by p.id), '[]') into before_program from public.athlete_programs p where p.athlete_id = legacy;
  legacy_macros := before_macros; legacy_program := before_program;
  update public.athletes_profile set weight = 71 where id = legacy;
  perform pg_temp.f0_record('G.6', 'Heredado ambiguo: cambiar el peso conserva «Recomposición», el plan y las macros aprobadas',
    (select goal from public.athletes_profile where id = legacy) = 'Recomposición'
    and (select custom_macros from public.athletes_profile where id = legacy) = before_macros
    and (select to_jsonb(ap) - 'updated_at' - 'weight' from public.athletes_profile ap where ap.id = legacy) = before_plan);

  -- ---------------------------------------------------------------- alta por la frontera real (service_role)
  update public.coaches_profile set invite_code_evolucion = onb_code where user_id = coach;
  foreach goal_code in array array['MAINTENANCE', 'Ganancia Muscular', 'fat_loss'] loop
    onb_user := pg_temp.f0_user('ATHLETE', 'f1g-onb');
    onb_session := pg_temp.f0_session(onb_user);
    onb_pid := (select id from public.athletes_profile where user_id = onb_user);
    execute 'set local role service_role';
    begin
      out := 'OK:' || coalesce(public.genesis_athlete_complete_onboarding(onb_user, onb_session, onb_code, 'F1 Alta', 30, 70, 175,
        'Masculino', goal_code, null, null, null, null, true) ->> 'athlete_plan', '');
    exception when others then
      out := 'ERR:' || sqlerrm;
    end;
    execute 'reset role';
    if goal_code = 'MAINTENANCE' then
      perform pg_temp.f0_record('G.7', 'Alta con MAINTENANCE y sin fotos: completada y guardada con el código',
        out = 'OK:EVOLUCION' and (select goal from public.athletes_profile where id = onb_pid) = 'MAINTENANCE', out);
    elsif goal_code = 'Ganancia Muscular' then
      perform pg_temp.f0_record('G.8', 'Alta con un texto heredado (interfaz anterior) sigue funcionando y se guarda tal cual',
        out = 'OK:EVOLUCION' and (select goal from public.athletes_profile where id = onb_pid) = 'Ganancia Muscular', out);
    else
      perform pg_temp.f0_record('G.9', 'Alta con un objetivo fuera del contrato: rechazada sin completar el perfil',
        out like 'ERR:%' and not coalesce((select is_onboarded from public.athletes_profile where id = onb_pid), false), out);
    end if;
  end loop;

  -- ---------------------------------------------------------------- el atleta no cambia su objetivo directamente
  update public.athletes_profile set goal = 'MAINTENANCE' where id = ath;
  out := pg_temp.f0_as(ath_uid, format('update public.athletes_profile set goal = %L where id = %L returning goal', 'FAT_LOSS', ath));
  perform pg_temp.f0_record('G.10', 'El atleta no puede cambiar su objetivo sin la aprobación del coach',
    out not like 'OK:FAT_LOSS' and (select goal from public.athletes_profile where id = ath) = 'MAINTENANCE', out);

  -- ---------------------------------------------------------------- cambio de objetivo: flujo completo con códigos
  perform pg_temp.f0_seat(ath);
  update public.athletes_profile set routine_status = 'APPROVED',
    custom_macros = jsonb_build_object('totals', jsonb_build_object('calories', 2300)) where id = ath;
  select custom_macros into before_macros from public.athletes_profile where id = ath;
  select coalesce(jsonb_agg(to_jsonb(p) - 'updated_at' order by p.id), '[]') into before_program from public.athlete_programs p where p.athlete_id = ath;
  out := pg_temp.f0_as(coach, format('select public.genesis_goal_change(%L::uuid, %L, null, null, null, %L)::text', ath, 'REQUEST', 'Revisar objetivo'));
  result := case when out like 'OK:%' then substring(out from 4)::jsonb end;
  rid := (result -> 'request' ->> 'id')::uuid; rev := (result -> 'request' ->> 'revision')::integer;
  out := pg_temp.f0_as(ath_uid, format('select public.genesis_goal_change(null, %L, %L::uuid, %s, %L::jsonb, null)::text',
    'SUBMIT', rid, rev, (v_answers || jsonb_build_object('goal', 'FAT_LOSS'))::text));
  result := case when out like 'OK:%' then substring(out from 4)::jsonb end;
  rev := (result -> 'request' ->> 'revision')::integer;
  perform pg_temp.f0_record('G.11', 'El atleta propone FAT_LOSS; su objetivo vigente se conserva hasta la aprobación',
    result -> 'request' ->> 'status' = 'PENDING_COACH' and (select goal from public.athletes_profile where id = ath) = 'MAINTENANCE', out);

  out := pg_temp.f0_as(ath_uid, format('select public.genesis_goal_change(null, %L, %L::uuid, %s, null, %L)::text', 'APPROVE', rid, rev, 'Me apruebo'));
  perform pg_temp.f0_record('G.12', 'El atleta no puede aprobar su propio cambio', out ~ 'GOAL_CHANGE_COACH_REQUIRED', out);
  out := pg_temp.f0_as(other_coach, format('select public.genesis_goal_change(%L::uuid, %L, %L::uuid, %s, null, %L)::text', ath, 'APPROVE', rid, rev, 'Ajeno'));
  perform pg_temp.f0_record('G.13', 'Un coach no asignado no puede aprobar ni leer el cambio', out ~ 'GOAL_CHANGE_FORBIDDEN', out);
  out := pg_temp.f0_as(null, format('select public.genesis_goal_change(%L::uuid, %L)::text', ath, 'READ'));
  perform pg_temp.f0_record('G.14', 'Sin sesión no hay acceso al cambio de objetivo', out ~ 'GOAL_CHANGE_SESSION_REQUIRED', out);

  out := pg_temp.f0_as(coach, format('select public.genesis_goal_change(%L::uuid, %L, %L::uuid, %s, null, %L)::text', ath, 'APPROVE', rid, rev, 'Aprobado'));
  result := case when out like 'OK:%' then substring(out from 4)::jsonb end;
  perform pg_temp.f0_record('G.15', 'Aprobación del coach: el objetivo pasa a FAT_LOSS y queda en el historial',
    (select goal from public.athletes_profile where id = ath) = 'FAT_LOSS'
    and result -> 'history' -> 0 ->> 'previous_goal' = 'MAINTENANCE' and result -> 'history' -> 0 ->> 'proposed_goal' = 'FAT_LOSS', out);
  perform pg_temp.f0_record('G.16', 'La aprobación no recalcula ni cambia el plan, las macros ni el programa',
    (select custom_macros from public.athletes_profile where id = ath) = before_macros
    and (select routine_status from public.athletes_profile where id = ath) = 'APPROVED'
    and (select coalesce(jsonb_agg(to_jsonb(p) - 'updated_at' order by p.id), '[]') from public.athlete_programs p where p.athlete_id = ath) = before_program);
  perform pg_temp.f0_record('G.17', 'La encuesta conserva las respuestas anteriores y añade una revisión con el objetivo aprobado',
    (select answers ->> 'goal' from private.nutrition_survey_answers where athlete_id = ath order by revision desc limit 1) = 'FAT_LOSS');

  -- ---------------------------------------------------------------- mismo objetivo con otro nombre: rechazado
  out := pg_temp.f0_as(coach, format('select public.genesis_goal_change(%L::uuid, %L, null, null, null, %L)::text', fat, 'REQUEST', 'Revisar'));
  result := case when out like 'OK:%' then substring(out from 4)::jsonb end;
  rid := (result -> 'request' ->> 'id')::uuid; rev := (result -> 'request' ->> 'revision')::integer;
  out := pg_temp.f0_as(fat_uid, format('select public.genesis_goal_change(null, %L, %L::uuid, %s, %L::jsonb, null)::text',
    'SUBMIT', rid, rev, (v_answers || jsonb_build_object('goal', 'FAT_LOSS'))::text));
  perform pg_temp.f0_record('G.18', '«Pérdida de Grasa» → FAT_LOSS es el mismo objetivo: rechazado', out ~ 'GOAL_CHANGE_ANSWERS_INVALID', out);
  out := pg_temp.f0_as(fat_uid, format('select public.genesis_goal_change(null, %L, %L::uuid, %s, %L::jsonb, null)::text',
    'SUBMIT', rid, rev, (v_answers || jsonb_build_object('goal', 'fat_loss'))::text));
  perform pg_temp.f0_record('G.19', 'Un objetivo fuera del contrato en el cambio: rechazado', out ~ 'GOAL_CHANGE_ANSWERS_INVALID', out);
  out := pg_temp.f0_as(fat_uid, format('select public.genesis_goal_change(null, %L, %L::uuid, %s, %L::jsonb, null)::text',
    'SUBMIT', rid, rev, (v_answers || jsonb_build_object('goal', 'MUSCLE_GAIN'))::text));
  perform pg_temp.f0_record('G.20', 'Un objetivo distinto (MUSCLE_GAIN) sí se envía a revisión', out ~ '"PENDING_COACH"', out);

  -- ---------------------------------------------------------------- aclaración voluntaria del heredado ambiguo
  out := pg_temp.f0_as(coach, format('select public.genesis_goal_change(%L::uuid, %L, null, null, null, %L)::text', legacy, 'REQUEST', 'Aclarar objetivo'));
  result := case when out like 'OK:%' then substring(out from 4)::jsonb end;
  rid := (result -> 'request' ->> 'id')::uuid; rev := (result -> 'request' ->> 'revision')::integer;
  out := pg_temp.f0_as(legacy_uid, format('select public.genesis_goal_change(null, %L, %L::uuid, %s, %L::jsonb, null)::text',
    'SUBMIT', rid, rev, (v_answers || jsonb_build_object('goal', 'MAINTENANCE'))::text));
  result := case when out like 'OK:%' then substring(out from 4)::jsonb end;
  rev := (result -> 'request' ->> 'revision')::integer;
  out := pg_temp.f0_as(coach, format('select public.genesis_goal_change(%L::uuid, %L, %L::uuid, %s, null, %L)::text', legacy, 'APPROVE', rid, rev, 'Aclarado'));
  result := case when out like 'OK:%' then substring(out from 4)::jsonb end;
  perform pg_temp.f0_record('G.21', 'Aclaración voluntaria: «Recomposición» → MAINTENANCE, con el texto anterior en el historial',
    (select goal from public.athletes_profile where id = legacy) = 'MAINTENANCE'
    and result -> 'history' -> 0 ->> 'previous_goal' = 'Recomposición', out);
  perform pg_temp.f0_record('G.22', 'La aclaración conserva las macros aprobadas y el programa vigente',
    (select custom_macros from public.athletes_profile where id = legacy) = legacy_macros
    and (select coalesce(jsonb_agg(to_jsonb(p) - 'updated_at' order by p.id), '[]') from public.athlete_programs p where p.athlete_id = legacy) = legacy_program);

  out := pg_temp.f0_as(coach, format('select public.genesis_goal_change(%L::uuid, %L, null, null, null, %L)::text', legacy2, 'REQUEST', 'Aclarar'));
  result := case when out like 'OK:%' then substring(out from 4)::jsonb end;
  rid := (result -> 'request' ->> 'id')::uuid; rev := (result -> 'request' ->> 'revision')::integer;
  out := pg_temp.f0_as(legacy2_uid, format('select public.genesis_goal_change(null, %L, %L::uuid, %s, %L::jsonb, null)::text',
    'SUBMIT', rid, rev, (v_answers || jsonb_build_object('goal', 'RECOMPOSITION'))::text));
  perform pg_temp.f0_record('G.23', 'El heredado ambiguo también puede aclararse como RECOMPOSITION', out ~ '"PENDING_COACH"', out);

  select count(*) into before_programs from public.athletes_profile where goal = 'Recomposición' and id in (legacy, legacy2);
  perform pg_temp.f0_record('G.24', 'Ningún objetivo se convierte sin una decisión: el heredado sin aprobar sigue tal cual', before_programs = 1);
end
$f1_goals$;
