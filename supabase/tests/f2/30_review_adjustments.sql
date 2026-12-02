-- GENESIS F2 · Ajustes de la revisión de cierre: interrupción y recuperación, actividad heredada en el cambio de objetivo,
-- alergias no reconocidas con aclaración obligatoria y zona horaria del plan o confirmada. Arnés de F0 (transacción única que
-- siempre se revierte). Requiere las cuatro migraciones de F2.

create function pg_temp.f2a_answers(p_allergies text default 'Ninguna', p_activity text default 'HIGH', p_sessions text default '5')
returns jsonb language sql immutable as $$
  select jsonb_build_object('goal', 'Mejorar', 'foods', 'pollo, arroz', 'allergies', p_allergies, 'avoid', '', 'schedule', 'Tardes',
    'meals', '2', 'activityLevel', p_activity, 'trainingSessions', p_sessions);
$$;

create function pg_temp.f2a_answer(p_uid uuid, p_answers jsonb)
returns text language plpgsql as $$
declare v_rev integer;
begin
  perform pg_temp.f0_as(p_uid, 'select public.genesis_nutrition_survey(null, ''READ'')::text');
  select r.revision into v_rev from private.nutrition_survey_requests r join public.athletes_profile a on a.id = r.athlete_id where a.user_id = p_uid;
  return pg_temp.f0_as(p_uid, format('select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text', 'SAVE', v_rev, p_answers));
end;
$$;

-- Resultado del motor con las cifras del servidor para la revisión indicada.
create function pg_temp.f2a_payload(p_athlete uuid, p_revision integer, p_status text default 'READY', p_tz text default 'America/Bogota',
  p_confirmed boolean default null)
returns jsonb language plpgsql as $$
declare s jsonb := private.genesis_nutrition_engine_targets(p_athlete, p_revision);
begin
  return jsonb_strip_nulls(jsonb_build_object(
    'engine_status', p_status,
    'time_zone_confirmed', p_confirmed,
    'rationale', jsonb_build_object('engineVersion', 'genesis-architect-engine/2.0.0', 'rulesVersion', 'nutrition-rules/2026-12-v1',
      'status', p_status, 'source', jsonb_build_object('kind', 'NUTRITION_SURVEY', 'surveyRevision', p_revision), 'inputs', '{}'::jsonb),
    'draft', case when p_status <> 'READY' then null else jsonb_build_object('title', 'Ajustes F2', 'time_zone', p_tz,
      'starts_on', current_date + 1, 'target_calories_kcal', s->'calories', 'target_protein_g', s->'protein',
      'target_carbs_g', s->'carbs', 'target_fat_g', s->'fat',
      'meals', (select jsonb_agg(jsonb_build_object('week_day', d, 'day_type', 'EVERY_DAY', 'meal_number', 1, 'title', 'Día ' || d,
        'items', jsonb_build_array(jsonb_build_object('position', 1, 'food_name', 'Alimento', 'quantity', 100, 'quantity_unit', 'G'))))
        from generate_series(1, 7) d)) end));
end;
$$;

create function pg_temp.f2a_job(p_athlete uuid) returns private.nutrition_proposals language sql as $$
  select * from private.nutrition_proposals where athlete_id = p_athlete order by survey_revision desc limit 1;
$$;

create function pg_temp.f2a_call(p_uid uuid, p_action text, p_athlete uuid, p_job uuid, p_rev integer, p_payload jsonb default null)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_nutrition_proposal(%L, %L::uuid, %L::uuid, %s, %L::jsonb)::text',
    p_action, p_athlete, p_job, coalesce(p_rev::text, 'null'), p_payload));
$$;

do $f2_adjustments$
declare
  coach uuid; ign_coach uuid; foreign_coach uuid;
  gc uuid; gc_uid uuid; na uuid; na_uid uuid; al uuid; al_uid uuid; tz uuid; tz_uid uuid; ir uuid; ir_uid uuid; ign uuid; ign_uid uuid;
  prog uuid; job private.nutrition_proposals; out text; result jsonb; rid uuid; rev integer; ans jsonb; vid uuid; vrev integer;
  v_answers jsonb := jsonb_build_object('age', 31, 'weight', 72, 'height', 176, 'gender', 'Masculino', 'injuries', '',
    'foods', 'Pollo, arroz', 'allergies', 'Ninguna', 'avoid', '', 'schedule', 'Mañanas', 'meals', '3');
begin
  coach := pg_temp.f0_coach('EVOLUCION', 'f2a-coach');
  ign_coach := pg_temp.f0_coach('IGNICION', 'f2a-ign');
  foreign_coach := pg_temp.f0_coach('ELITE', 'f2a-foreign');

  -- ---------------------------------------------------------------- 1. interrupción entre guardar y completar
  ir := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2a-ir'); ir_uid := pg_temp.f0_athlete_uid(ir);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = ir;
  perform pg_temp.f0_seat(ir);
  out := pg_temp.f2a_answer(ir_uid, pg_temp.f2a_answers());
  job := pg_temp.f2a_job(ir);
  out := pg_temp.f2a_call(ir_uid, 'READ', ir, null, null);
  perform pg_temp.f0_record('A.1', 'Interrupción tras guardar: la respuesta queda guardada y el atleta ve su propuesta PENDING al volver',
    job.state = 'PENDING' and out like 'OK:%' and (substr(out, 4)::jsonb #>> '{proposal,state}') = 'PENDING'
    and (select answers->>'activityLevel' from private.nutrition_survey_answers where athlete_id = ir and revision = job.survey_revision) = 'HIGH', out);
  -- El coach la prepara mientras tanto y edita su borrador; después la app del atleta reintenta (recuperación al reabrir).
  out := pg_temp.f2a_call(coach, 'FULFILL', ir, job.id, job.revision, pg_temp.f2a_payload(ir, job.survey_revision, 'READY', 'America/Bogota', true));
  vid := (pg_temp.f2a_job(ir)).version_id;
  select draft_revision into vrev from public.athlete_nutrition_plan_versions where id = vid;
  out := pg_temp.f0_as(coach, format('select public.genesis_save_nutrition_draft(%L::uuid, %L::uuid, %s, %L::jsonb)::text',
    (select id from public.athlete_programs where athlete_id = ir), vid, vrev,
    jsonb_set(pg_temp.f2a_payload(ir, job.survey_revision)->'draft', '{title}', '"Editado por el coach"')));
  out := pg_temp.f2a_call(ir_uid, 'FULFILL', ir, job.id, job.revision, pg_temp.f2a_payload(ir, job.survey_revision));
  perform pg_temp.f0_record('A.2', 'Recuperación tardía del atleta: devuelve la existente (created=false), sin duplicar ni pisar la edición del coach',
    out like 'OK:%' and not (substr(out, 4)::jsonb->>'created')::boolean
    and (select title from public.athlete_nutrition_plan_versions where id = vid) = 'Editado por el coach'
    and (select count(*) from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans n on n.id = v.plan_id where n.athlete_id = ir) = 1, out);

  -- ---------------------------------------------------------------- 2. actividad heredada en el cambio de objetivo
  gc := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2a-gc'); gc_uid := pg_temp.f0_athlete_uid(gc);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = gc;
  perform pg_temp.f0_seat(gc);
  out := pg_temp.f2a_answer(gc_uid, pg_temp.f2a_answers('Ninguna', 'HIGH', '5'));
  out := pg_temp.f0_as(coach, format('select public.genesis_goal_change(%L::uuid, %L, null, null, null, %L)::text', gc, 'REQUEST', 'Revisar objetivo'));
  result := substring(out from 4)::jsonb; rid := (result -> 'request' ->> 'id')::uuid; rev := (result -> 'request' ->> 'revision')::integer;
  out := pg_temp.f0_as(gc_uid, format('select public.genesis_goal_change(null, %L, %L::uuid, %s, %L::jsonb, null)::text',
    'SUBMIT', rid, rev, (v_answers || jsonb_build_object('goal', 'FAT_LOSS'))::text));
  rev := (substring(out from 4)::jsonb -> 'request' ->> 'revision')::integer;
  out := pg_temp.f0_as(coach, format('select public.genesis_goal_change(%L::uuid, %L, %L::uuid, %s, null, %L)::text', gc, 'APPROVE', rid, rev, 'Aprobado'));
  select answers into ans from private.nutrition_survey_answers where athlete_id = gc order by revision desc limit 1;
  perform pg_temp.f0_record('B.1', 'Cambio de objetivo aprobado: la nueva revisión toma la última actividad declarada (HIGH, 5) con revisión y fecha de origen',
    ans->>'activityLevel' = 'HIGH' and ans->>'trainingSessions' = '5' and (ans #>> '{activitySource,revision}')::int = 1
    and ans #>> '{activitySource,answeredAt}' is not null and (ans #>> '{activitySource,inherited}')::boolean
    and ans->>'goal' = 'FAT_LOSS', ans::text);
  job := pg_temp.f2a_job(gc);
  out := pg_temp.f2a_call(gc_uid, 'FULFILL', gc, job.id, job.revision, pg_temp.f2a_payload(gc, job.survey_revision));
  perform pg_temp.f0_record('B.2', 'Con la actividad heredada el servidor calcula cifras: la propuesta del cambio de objetivo queda lista',
    out like 'OK:%' and (pg_temp.f2a_job(gc)).state = 'READY' and private.genesis_nutrition_engine_targets(gc, job.survey_revision)->>'status' = 'READY', out);
  job := pg_temp.f2a_job(gc);
  perform pg_temp.f0_expect('B.3', 'Confirmar la actividad: un coach Ignición o ajeno no puede',
    pg_temp.f2a_call(foreign_coach, 'CONFIRM_ACTIVITY', gc, job.id, job.revision), 'GENESIS_PROPOSAL_FORBIDDEN');
  out := pg_temp.f2a_call(gc_uid, 'CONFIRM_ACTIVITY', gc, job.id, job.revision);
  perform pg_temp.f0_record('B.4', 'El atleta confirma la actividad heredada: queda registrada (quién, cuándo, revisión de origen) y trazada',
    out like 'OK:%' and (pg_temp.f2a_job(gc)).activity_confirmation->>'role' = 'OWNER'
    and ((pg_temp.f2a_job(gc)).activity_confirmation->>'sourceRevision')::int = 1
    and (pg_temp.f2a_job(gc)).trace @> '[{"kind":"ACTIVITY_CONFIRMED"}]', out);
  -- Cambiarla: solo ese campo, nueva revisión con el resto de respuestas; la propuesta anterior se reemplaza.
  perform pg_temp.f0_expect('B.5', 'El coach no cambia la actividad del atleta (dato declarado por el atleta)',
    pg_temp.f0_as(coach, format('select public.genesis_nutrition_survey(%L::uuid, %L, %s, %L::jsonb)::text', gc, 'UPDATE_ACTIVITY', job.survey_revision,
      '{"activityLevel":"LIGHT","trainingSessions":"2"}')), 'NUTRITION_SURVEY_OWNER_REQUIRED');
  perform pg_temp.f0_expect('B.6', 'Cambiar la actividad con una revisión obsoleta: NUTRITION_SURVEY_STALE',
    pg_temp.f0_as(gc_uid, format('select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text', 'UPDATE_ACTIVITY', job.survey_revision - 1,
      '{"activityLevel":"LIGHT","trainingSessions":"2"}')), 'NUTRITION_SURVEY_STALE');
  perform pg_temp.f0_expect('B.7', 'Cambiar la actividad no admite otros campos: NUTRITION_SURVEY_INVALID',
    pg_temp.f0_as(gc_uid, format('select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text', 'UPDATE_ACTIVITY', job.survey_revision,
      '{"activityLevel":"LIGHT","trainingSessions":"2","foods":"otra cosa"}')), 'NUTRITION_SURVEY_INVALID');
  out := pg_temp.f0_as(gc_uid, format('select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text', 'UPDATE_ACTIVITY', job.survey_revision,
    '{"activityLevel":"LIGHT","trainingSessions":"2"}'));
  select answers into ans from private.nutrition_survey_answers where athlete_id = gc order by revision desc limit 1;
  perform pg_temp.f0_record('B.8', 'El atleta cambia solo su actividad: nueva revisión declarada (sin origen heredado), resto igual y propuesta nueva',
    out like 'OK:%' and ans->>'activityLevel' = 'LIGHT' and ans->>'trainingSessions' = '2' and not (ans ? 'activitySource')
    and ans->>'goal' = 'FAT_LOSS' and ans->>'foods' = 'Pollo, arroz'
    and (pg_temp.f2a_job(gc)).survey_revision = job.survey_revision + 1 and (pg_temp.f2a_job(gc)).state = 'PENDING'
    and (select state from private.nutrition_proposals where id = job.id) = 'SUPERSEDED', out);
  job := pg_temp.f2a_job(gc);
  perform pg_temp.f0_expect('B.9', 'Confirmar una actividad declarada en esa misma revisión no aplica: GENESIS_PROPOSAL_ACTIVITY_NOT_INHERITED',
    pg_temp.f2a_call(gc_uid, 'CONFIRM_ACTIVITY', gc, job.id, job.revision), 'GENESIS_PROPOSAL_ACTIVITY_NOT_INHERITED');

  -- Sin ninguna actividad previa: no se inventa; se pide solo ese dato.
  na := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2a-na'); na_uid := pg_temp.f0_athlete_uid(na);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = na;
  perform pg_temp.f0_seat(na);
  insert into private.nutrition_survey_requests (athlete_id, revision, pending) values (na, 1, false);
  insert into private.nutrition_survey_answers (athlete_id, revision, answers)
  values (na, 1, pg_temp.f2a_answers() - 'activityLevel' - 'trainingSessions');
  select answers into ans from private.nutrition_survey_answers where athlete_id = na and revision = 1;
  job := pg_temp.f2a_job(na);
  perform pg_temp.f0_record('B.10', 'Sin actividad declarada antes: no se inventa (la revisión queda sin actividad) y el servidor no calcula cifras',
    not (ans ? 'activityLevel') and not (ans ? 'activitySource')
    and private.genesis_nutrition_engine_targets(na, 1)->'missing' ? 'activityLevel', ans::text);
  out := pg_temp.f0_as(na_uid, format('select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text', 'UPDATE_ACTIVITY', 1,
    '{"activityLevel":"MODERATE","trainingSessions":"3"}'));
  perform pg_temp.f0_record('B.11', 'El atleta aporta solo la actividad que faltaba: nueva revisión y el servidor ya calcula cifras',
    out like 'OK:%' and private.genesis_nutrition_engine_targets(na, 2)->>'status' = 'READY'
    and (pg_temp.f2a_job(na)).survey_revision = 2, out);

  -- ---------------------------------------------------------------- 3. alergia no reconocida
  al := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2a-al'); al_uid := pg_temp.f0_athlete_uid(al);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = al;
  perform pg_temp.f0_seat(al);
  out := pg_temp.f2a_answer(al_uid, pg_temp.f2a_answers('Kiwi y lácteos'));
  job := pg_temp.f2a_job(al);
  out := pg_temp.f2a_call(coach, 'READ', al, null, null);
  perform pg_temp.f0_record('C.1', 'El servidor detecta la alergia no reconocida (kiwi) con el mismo criterio que el motor',
    (substr(out, 4)::jsonb->'pendingAllergies') = '["kiwi"]'::jsonb, out);
  perform pg_temp.f0_expect('C.2', 'Sin aclaración no se acepta un menú: GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED',
    pg_temp.f2a_call(al_uid, 'FULFILL', al, job.id, job.revision, pg_temp.f2a_payload(al, job.survey_revision)),
    'GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED');
  out := pg_temp.f2a_call(al_uid, 'FULFILL', al, job.id, job.revision, pg_temp.f2a_payload(al, job.survey_revision, 'REVIEW_REQUIRED'));
  perform pg_temp.f0_record('C.3', 'Se guarda la ficha de revisión sin menú', out like 'OK:%' and (pg_temp.f2a_job(al)).state = 'REVIEW_REQUIRED'
    and (pg_temp.f2a_job(al)).version_id is null, out);
  job := pg_temp.f2a_job(al);
  perform pg_temp.f0_expect('C.4', 'El atleta no registra la aclaración (lo hace el coach)',
    pg_temp.f2a_call(al_uid, 'CLARIFY_ALLERGIES', al, job.id, job.revision, '{"clarifications":[{"term":"kiwi","avoid":true,"note":"x"}]}'),
    'GENESIS_PROPOSAL_FORBIDDEN');
  perform pg_temp.f0_expect('C.5', 'Un coach Ignición tampoco',
    pg_temp.f2a_call(ign_coach, 'CLARIFY_ALLERGIES', al, job.id, job.revision, '{"clarifications":[{"term":"kiwi","avoid":true,"note":"x"}]}'),
    'GENESIS_PROPOSAL_FORBIDDEN');
  perform pg_temp.f0_record('C.6', 'Aclaración inválida: término que no está pendiente, sin nota, alérgeno desconocido o sin efecto',
    pg_temp.f2a_call(coach, 'CLARIFY_ALLERGIES', al, job.id, job.revision, '{"clarifications":[{"term":"fresa","avoid":true,"note":"x"}]}') like '%GENESIS_PROPOSAL_CLARIFICATION_INVALID%'
    and pg_temp.f2a_call(coach, 'CLARIFY_ALLERGIES', al, job.id, job.revision, '{"clarifications":[{"term":"kiwi","avoid":true,"note":" "}]}') like '%GENESIS_PROPOSAL_CLARIFICATION_INVALID%'
    and pg_temp.f2a_call(coach, 'CLARIFY_ALLERGIES', al, job.id, job.revision, '{"clarifications":[{"term":"kiwi","allergen_tags":["KIWI"],"note":"x"}]}') like '%GENESIS_PROPOSAL_CLARIFICATION_INVALID%'
    and pg_temp.f2a_call(coach, 'CLARIFY_ALLERGIES', al, job.id, job.revision, '{"clarifications":[{"term":"kiwi","note":"x"}]}') like '%GENESIS_PROPOSAL_CLARIFICATION_INVALID%');
  out := pg_temp.f2a_call(coach, 'CLARIFY_ALLERGIES', al, job.id, job.revision,
    '{"clarifications":[{"term":"kiwi","avoid":true,"allergen_tags":[],"note":"Alergia al kiwi confirmada con el atleta: excluir"}]}');
  perform pg_temp.f0_record('C.7', 'El coach registra la aclaración (nota, autor y fecha): sin pendientes, la ficha vuelve a PENDING y queda trazada',
    out like 'OK:%' and (pg_temp.f2a_job(al)).state = 'PENDING' and (substr(out, 4)::jsonb->'pendingAllergies') = '[]'::jsonb
    and (pg_temp.f2a_job(al)).allergy_clarifications @> jsonb_build_array(jsonb_build_object('term', 'kiwi', 'avoid', true, 'by', coach))
    and (pg_temp.f2a_job(al)).trace @> '[{"kind":"ALLERGY_CLARIFIED"}]', out);
  job := pg_temp.f2a_job(al);
  out := pg_temp.f2a_call(al_uid, 'FULFILL', al, job.id, job.revision, pg_temp.f2a_payload(al, job.survey_revision));
  perform pg_temp.f0_record('C.8', 'Con la aclaración registrada ya se acepta la propuesta alimentaria', out like 'OK:%' and (pg_temp.f2a_job(al)).state = 'READY', out);

  -- ---------------------------------------------------------------- 4. zona horaria del plan o confirmada
  tz := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2a-tz'); tz_uid := pg_temp.f0_athlete_uid(tz);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = tz;
  prog := pg_temp.f0_seat(tz);
  out := pg_temp.f2a_answer(tz_uid, pg_temp.f2a_answers());
  job := pg_temp.f2a_job(tz);
  out := pg_temp.f2a_call(coach, 'READ', tz, null, null);
  perform pg_temp.f0_record('D.1', 'Sin versiones no hay zona del plan (la lectura lo dice: null)', (substr(out, 4)::jsonb->>'planTimeZone') is null, out);
  perform pg_temp.f0_expect('D.2', 'El coach no puede usar una zona sin confirmarla cuando el atleta no tiene plan: GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED',
    pg_temp.f2a_call(coach, 'FULFILL', tz, job.id, job.revision, pg_temp.f2a_payload(tz, job.survey_revision, 'READY', 'Europe/Madrid')),
    'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED');
  out := pg_temp.f2a_call(coach, 'FULFILL', tz, job.id, job.revision, pg_temp.f2a_payload(tz, job.survey_revision, 'READY', 'America/Lima', true));
  perform pg_temp.f0_record('D.3', 'Con confirmación explícita se acepta y la traza registra la zona como CONFIRMED',
    out like 'OK:%' and (pg_temp.f2a_job(tz)).trace @> '[{"kind":"GENERATED","timeZone":"America/Lima","timeZoneSource":"CONFIRMED"}]', out);
  out := pg_temp.f2a_call(coach, 'READ', tz, null, null);
  perform pg_temp.f0_record('D.4', 'La zona del plan pasa a ser la de su versión (America/Lima)', (substr(out, 4)::jsonb->>'planTimeZone') = 'America/Lima', out);
  -- Nueva revisión: con zona del plan, una zona distinta exige confirmación; la del plan no.
  perform pg_temp.f0_as(coach, format('select public.genesis_nutrition_survey(%L::uuid, %L, %s)::text', tz, 'RESET', (pg_temp.f2a_job(tz)).survey_revision));
  out := pg_temp.f2a_answer(tz_uid, pg_temp.f2a_answers());
  job := pg_temp.f2a_job(tz);
  perform pg_temp.f0_expect('D.5', 'Con zona del plan, el atleta no puede usar otra (la de su dispositivo de viaje) sin confirmarla',
    pg_temp.f2a_call(tz_uid, 'FULFILL', tz, job.id, job.revision, pg_temp.f2a_payload(tz, job.survey_revision, 'READY', 'Asia/Tokyo')),
    'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED');
  out := pg_temp.f2a_call(coach, 'FULFILL', tz, job.id, job.revision, pg_temp.f2a_payload(tz, job.survey_revision, 'READY', 'America/Lima'));
  perform pg_temp.f0_record('D.6', 'Con la zona del plan no hace falta confirmar; la traza la registra como PLAN',
    out like 'OK:%' and (pg_temp.f2a_job(tz)).trace @> '[{"kind":"GENERATED","timeZoneSource":"PLAN"}]', out);
  -- El atleta sin plan usa la de su propio dispositivo sin confirmación (es su zona).
  ign := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2a-own'); ign_uid := pg_temp.f0_athlete_uid(ign);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = ign;
  perform pg_temp.f0_seat(ign);
  out := pg_temp.f2a_answer(ign_uid, pg_temp.f2a_answers());
  job := pg_temp.f2a_job(ign);
  out := pg_temp.f2a_call(ign_uid, 'FULFILL', ign, job.id, job.revision, pg_temp.f2a_payload(ign, job.survey_revision, 'READY', 'America/Mexico_City'));
  perform pg_temp.f0_record('D.7', 'Sin plan, el atleta usa la zona de su dispositivo (ATHLETE_DEVICE) sin confirmación',
    out like 'OK:%' and (pg_temp.f2a_job(ign)).trace @> '[{"kind":"GENERATED","timeZoneSource":"ATHLETE_DEVICE"}]', out);

  perform pg_temp.f0_record('E.1', 'Auxiliares nuevos sin exposición a anon/authenticated',
    not has_function_privilege('authenticated', 'private.genesis_nutrition_unrecognized_allergies(text)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_nutrition_plan_time_zone(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_nutrition_inherit_activity()', 'execute')
    and not has_table_privilege('authenticated', 'private.nutrition_proposals', 'select'));
end
$f2_adjustments$;
