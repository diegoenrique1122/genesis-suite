-- GENESIS EVAL · Continuidad de evaluación y propuestas (integración). Lo ejecuta
--   GENESIS_LAB=genesis-f4 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/evaluation \
--     [--with-migration supabase/migrations/20261204230000_genesis_evaluation_continuity.sql]
-- con el arnés de F0 (cuentas f0-*@example.test, transacción ÚNICA que siempre se revierte). Requiere F0–F4 y EVAL.
-- Los casos N, J y C2 reproducen con fixtures sintéticos el estado diagnosticado en tres cuentas reales (sin usarlas).

create function pg_temp.ev_answers(p_activity boolean default true, p_foods text default 'pollo, arroz, avena')
returns jsonb language sql immutable as $$
  select jsonb_build_object('goal', 'Bajar grasa', 'foods', p_foods, 'allergies', 'Ninguna', 'avoid', '',
    'schedule', 'Mañanas', 'meals', '4')
    || case when p_activity then jsonb_build_object('activityLevel', 'MODERATE', 'trainingSessions', '3') else '{}'::jsonb end;
$$;

create function pg_temp.ev_reanswers(p_foods text default 'pollo, arroz, avena')
returns jsonb language sql immutable as $$
  select jsonb_build_object('nutrition', pg_temp.ev_answers(true, p_foods),
    'training', jsonb_build_object('experience', 'INTERMEDIATE', 'daysPerWeek', '4', 'sessionMinutes', '60',
      'equipment', 'Gimnasio completo', 'limitations', ''),
    'womensPerformance', jsonb_build_object('openApp', true));
$$;

create function pg_temp.ev(p_uid uuid, p_action text, p_athlete uuid, p_request uuid default null, p_rev integer default null,
  p_scopes jsonb default null, p_answers jsonb default null, p_note text default null)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format(
    'select public.genesis_protocol_reevaluation(%L::uuid, %L, %L::uuid, %s, %L::jsonb, %L::jsonb, %L)::text',
    p_athlete, p_action, p_request, coalesce(p_rev::text, 'null'), p_scopes, p_answers, p_note));
$$;

create function pg_temp.ev_json(p_out text)
returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;

create function pg_temp.ev_next(p_uid uuid, p_athlete uuid)
returns text language sql as $$
  select coalesce(pg_temp.ev_json(pg_temp.ev(p_uid, 'READ', p_athlete))->'evaluation'->>'nextStep', 'ERR');
$$;

create function pg_temp.ev_open(p_athlete uuid)
returns private.protocol_reassessment_requests language sql as $$
  select * from private.protocol_reassessment_requests
  where athlete_id = p_athlete and status in ('PENDING_ATHLETE','PENDING_COACH') limit 1;
$$;

create function pg_temp.ev_survey(p_uid uuid, p_action text, p_athlete uuid, p_rev integer, p_answers jsonb default null)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_nutrition_survey(%L::uuid, %L, %s, %L::jsonb)::text',
    p_athlete, p_action, coalesce(p_rev::text, 'null'), p_answers));
$$;

-- El atleta abre su encuesta (READ crea la solicitud inicial) y responde la revisión pendiente.
create function pg_temp.ev_answer(p_uid uuid, p_answers jsonb)
returns text language plpgsql as $$
declare v_rev integer;
begin
  perform pg_temp.f0_as(p_uid, 'select public.genesis_nutrition_survey(null, ''READ'')::text');
  select r.revision into v_rev from private.nutrition_survey_requests r
  join public.athletes_profile a on a.id = r.athlete_id where a.user_id = p_uid;
  return pg_temp.ev_survey(p_uid, 'SAVE', null, v_rev, p_answers);
end;
$$;

-- Respuesta guardada ANTES de F2 (sin propuesta): se inserta como dato existente y se retira la tarea que crea el disparador.
create function pg_temp.ev_legacy_answer(p_athlete uuid, p_answers jsonb)
returns void language plpgsql as $$
begin
  insert into private.nutrition_survey_requests(athlete_id, revision, pending, requested_at)
  values (p_athlete, 1, false, now() - interval '5 days') on conflict (athlete_id) do update set revision = 1, pending = false;
  insert into private.nutrition_survey_answers(athlete_id, revision, answers, answered_at)
  values (p_athlete, 1, p_answers, now() - interval '4 days');
  delete from private.nutrition_proposals where athlete_id = p_athlete;
end;
$$;

-- Plan nutricional vigente: borrador → revisión → aprobación → selección (contrato A2.2/A2.3).
create function pg_temp.ev_selected_plan(p_coach uuid, p_program uuid)
returns uuid language plpgsql as $$
declare v uuid; out text;
begin
  out := pg_temp.f0_as(p_coach, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)->>''version_id''',
    p_program, pg_temp.f0_nutrition_payload('EVAL v1')));
  v := substr(out, 4)::uuid;
  perform pg_temp.f0_as(p_coach, format('select public.genesis_submit_nutrition_draft(%L::uuid, %L::uuid, 1)::text', p_program, v));
  perform pg_temp.f0_as(p_coach, format('select public.genesis_review_nutrition_version(%L::uuid, %L::uuid, 1, ''APPROVED'', ''EVAL revisión'')::text', p_program, v));
  perform pg_temp.f0_as(p_coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', p_program, v));
  return v;
end;
$$;

do $suite$
declare
  ce uuid := pg_temp.f0_coach('ELITE', 'ev-ce');
  cb uuid := pg_temp.f0_coach('ELITE', 'ev-cb');
  cc uuid := pg_temp.f0_coach('ELITE', 'ev-cc');
  ci uuid := pg_temp.f0_coach('IGNICION', 'ev-ci');
  a uuid; au uuid; pa uuid;
  x uuid; xu uuid;
  j uuid; ju uuid;
  n uuid; nu uuid;
  c2 uuid; c2u uuid;
  t uuid; tu uuid;
  nc uuid; ncu uuid;
  ig uuid; igu uuid;
  v1 uuid; v_draft uuid;
  out text; js jsonb;
  req private.protocol_reassessment_requests;
  old_req private.protocol_reassessment_requests;
  sel record; sel_after record;
  before_md5 text; after_md5 text;
  cnt integer; cnt2 integer;
begin
  -- ----------------------------------------------------------------------------------------- alta nueva hasta propuesta
  a := pg_temp.f0_athlete(ce, 'ELITE', 'ev-a'); au := pg_temp.f0_athlete_uid(a); pa := pg_temp.f0_seat(a);
  perform pg_temp.f0_expect('E.1', 'Alta con programa y sin encuesta: siguiente paso SURVEY_PENDING',
    pg_temp.ev_next(ce, a), '^SURVEY_PENDING$');
  perform pg_temp.f0_record('E.1b', 'Leer la evaluación no crea solicitudes ni respuestas (solo lectura)',
    not exists (select 1 from private.nutrition_survey_requests where athlete_id = a)
    and not exists (select 1 from private.protocol_reassessment_requests where athlete_id = a));
  out := pg_temp.ev_answer(au, pg_temp.ev_answers() || jsonb_build_object('activitySource', jsonb_build_object('revision', 9, 'inherited', true), 'origin', 'falso'));
  perform pg_temp.f0_expect('E.2', 'El atleta responde la encuesta (SAVE)', out, '^OK:');
  select answers into js from private.nutrition_survey_answers where athlete_id = a order by revision desc limit 1;
  perform pg_temp.f0_record('E.2b', 'La respuesta registra origen SURVEY y cuestionario v2, sin marcas copiadas',
    js->'origin'->>'kind' = 'SURVEY' and (js->>'questionnaireVersion')::int = 2 and not js ? 'activitySource', js::text);
  perform pg_temp.f0_record('E.2c', 'La revisión crea su tarea de propuesta en el servidor (no depende del navegador)',
    exists (select 1 from private.nutrition_proposals where athlete_id = a and survey_revision = 1));
  perform pg_temp.f0_expect('E.2d', 'Con respuestas válidas y tarea pendiente: PREPARE_PROPOSAL',
    pg_temp.ev_next(ce, a), '^PREPARE_PROPOSAL$');

  -- ----------------------------------------------------------------------------------------- caso J (encuesta válida sin propuesta)
  j := pg_temp.f0_athlete(ce, 'ELITE', 'ev-j'); ju := pg_temp.f0_athlete_uid(j); perform pg_temp.f0_seat(j);
  perform pg_temp.ev_legacy_answer(j, pg_temp.ev_answers(true, 'huevo, arepa'));
  out := pg_temp.ev(ce, 'REQUEST', j, null, null, '["NUTRITION","TRAINING"]', null, 'Actualizar datos');
  perform pg_temp.f0_expect('J.1', 'J: el coach abrió una reevaluación sobre una encuesta válida sin propuesta', out, '^OK:');
  js := pg_temp.ev_json(pg_temp.ev(ju, 'READ', null));
  perform pg_temp.f0_record('J.2', 'J: el atleta recibe sus respuestas anteriores para precargar (no vuelve a escribirlas)',
    js->'previous'->'nutrition'->>'revision' = '1' and js->'previous'->'nutrition'->'answers'->>'foods' = 'huevo, arepa'
    and js->'previous'->'nutrition'->'answers'->>'activityLevel' = 'MODERATE', js->'previous'->>'nutrition');
  perform pg_temp.f0_record('J.3', 'J: el siguiente paso es responder la reevaluación abierta',
    js->'evaluation'->>'nextStep' = 'REASSESSMENT_PENDING_ATHLETE' and js->'evaluation'->'proposal' = 'null'::jsonb, js->>'evaluation');
  req := pg_temp.ev_open(j);
  perform pg_temp.f0_expect('J.4', 'J: el coach cancela la solicitud redundante',
    pg_temp.ev(ce, 'CANCEL', j, req.id, req.revision, null, null, 'No hace falta: ya hay encuesta válida'), '^OK:');
  perform pg_temp.f0_expect('J.5', 'J: sin solicitud abierta, el siguiente paso es preparar la propuesta con la encuesta existente',
    pg_temp.ev_next(ce, j), '^PREPARE_PROPOSAL$');
  out := pg_temp.f0_as(ce, format('select public.genesis_nutrition_proposal(''PREPARE'', %L::uuid)::text', j));
  perform pg_temp.f0_record('J.6', 'J: PREPARE crea la propuesta de la revisión 1 sin pedir otra encuesta',
    out like 'OK:%' and (select count(*) from private.nutrition_survey_answers where athlete_id = j) = 1
    and exists (select 1 from private.nutrition_proposals where athlete_id = j and survey_revision = 1 and state = 'PENDING'), left(out, 200));

  -- ----------------------------------------------------------------------------------------- caso C2 (sin programa)
  c2 := pg_temp.f0_athlete(ce, 'ELITE', 'ev-c2'); c2u := pg_temp.f0_athlete_uid(c2);
  perform pg_temp.f0_as(c2u, 'select public.genesis_nutrition_survey(null, ''READ'')::text');
  js := pg_temp.ev_json(pg_temp.ev(ce, 'READ', c2));
  perform pg_temp.f0_record('C2.1', 'C2: alta sin programa; la encuesta «pendiente» espera un programa con nutrición',
    js->'evaluation'->>'nextStep' = 'SURVEY_WAITS_PROGRAM' and js->'evaluation'->>'blockReason' = 'NO_NUTRITION_PROGRAM'
    and (js->'evaluation'->'survey'->>'pending')::boolean, js->>'evaluation');
  perform pg_temp.f0_expect('C2.2', 'C2: el atleta ve el mismo siguiente paso en su panel', pg_temp.ev_next(c2u, null), '^SURVEY_WAITS_PROGRAM$');

  -- ----------------------------------------------------------------------------------------- sin coach / solo entrenamiento
  nc := pg_temp.f0_athlete(ce, 'ELITE', 'ev-nc'); ncu := pg_temp.f0_athlete_uid(nc);
  update public.athletes_profile set coach_id = null where id = nc;
  perform pg_temp.f0_expect('E.3', 'Sin coach asignado: NO_COACH (el atleta lo ve; nadie puede solicitar)', pg_temp.ev_next(ncu, null), '^NO_COACH$');
  perform pg_temp.f0_expect('E.3b', 'Sin coach asignado: el antiguo coach no accede', pg_temp.ev(ce, 'READ', nc), '^ERR:42501');
  t := pg_temp.f0_athlete(ce, 'ELITE', 'ev-t'); tu := pg_temp.f0_athlete_uid(t);
  perform pg_temp.f0_seat(t, 'IGNICION');
  perform pg_temp.f0_expect('E.4', 'Programa solo de entrenamiento: NUTRITION_NOT_INCLUDED', pg_temp.ev_next(ce, t), '^NUTRITION_NOT_INCLUDED$');

  -- ----------------------------------------------------------------------------------------- cuestionario versionado / parcial
  x := pg_temp.f0_athlete(ce, 'ELITE', 'ev-x'); xu := pg_temp.f0_athlete_uid(x); perform pg_temp.f0_seat(x);
  perform pg_temp.ev_legacy_answer(x, pg_temp.ev_answers(false));
  js := pg_temp.ev_json(pg_temp.ev(xu, 'READ', null));
  perform pg_temp.f0_record('E.5', 'Respuesta del cuestionario v1: se conserva y solo faltan actividad y sesiones (COMPLETE_MISSING)',
    js->'evaluation'->>'nextStep' = 'COMPLETE_MISSING' and (js->'evaluation'->'survey'->>'answeredVersion')::int = 1
    and js->'evaluation'->'survey'->'missing' = '["activityLevel","trainingSessions"]'::jsonb, js->>'evaluation');
  out := pg_temp.ev_survey(xu, 'READ', null, null);
  perform pg_temp.f0_record('E.5b', 'La encuesta informa versión 2 y los datos que faltan',
    (pg_temp.ev_json(out)->>'questionnaireVersion')::int = 2 and pg_temp.ev_json(out)->'missing' = '["activityLevel","trainingSessions"]'::jsonb, left(out, 300));
  before_md5 := (select md5(answers::text) from private.nutrition_survey_answers where athlete_id = x and revision = 1);
  out := pg_temp.ev_survey(xu, 'UPDATE_ACTIVITY', null, 1, '{"activityLevel":"LIGHT","trainingSessions":"2"}');
  select answers into js from private.nutrition_survey_answers where athlete_id = x and revision = 2;
  perform pg_temp.f0_record('E.6', 'Actualización parcial: solo la actividad, nueva revisión con origen ACTIVITY_UPDATE y la anterior intacta',
    out like 'OK:%' and js->'origin'->>'kind' = 'ACTIVITY_UPDATE' and (js->'origin'->>'fromRevision')::int = 1 and js->>'foods' = 'pollo, arroz, avena'
    and (select md5(answers::text) from private.nutrition_survey_answers where athlete_id = x and revision = 1) = before_md5, left(out, 200));
  perform pg_temp.f0_expect('E.6b', 'Tras completar el dato nuevo: PREPARE_PROPOSAL', pg_temp.ev_next(ce, x), '^PREPARE_PROPOSAL$');
  cnt := (select count(*) from private.nutrition_survey_requests where athlete_id = x);
  perform pg_temp.ev_next(xu, null); perform pg_temp.ev_survey(xu, 'READ', null, null); perform pg_temp.ev_next(ce, x);
  perform pg_temp.f0_record('E.7', 'Leer varias veces (actualización cosmética de la app) no abre solicitudes nuevas',
    (select count(*) from private.nutrition_survey_requests where athlete_id = x) = cnt
    and (select pending from private.nutrition_survey_requests where athlete_id = x) = false
    and not exists (select 1 from private.protocol_reassessment_requests where athlete_id = x));

  -- ----------------------------------------------------------------------------------------- atleta con plan vigente + reevaluación completa
  v1 := pg_temp.ev_selected_plan(ce, pa);
  select n.active_version_id, n.selection_revision into sel from public.athlete_nutrition_plans n where n.program_id = pa;
  perform pg_temp.f0_record('E.8', 'Fixture: el atleta A tiene un plan nutricional aprobado y seleccionado', sel.active_version_id = v1);
  out := pg_temp.f0_as(ce, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)->>''version_id''', pa, pg_temp.f0_nutrition_payload('EVAL borrador del coach')));
  v_draft := substr(out, 4)::uuid;
  before_md5 := (select md5(string_agg(answers::text, '|' order by revision)) from private.nutrition_survey_answers where athlete_id = a);
  cnt := (select count(*) from public.system_notifications where recipient_id = au and type = 'PROTOCOL_REASSESSMENT_REQUEST');
  out := pg_temp.ev(ce, 'REQUEST', a, null, null, '["NUTRITION","TRAINING"]', null, 'Actualización completa');
  perform pg_temp.f0_expect('E.9', 'Reevaluación completa solicitada por el coach asignado', out, '^OK:');
  perform pg_temp.f0_record('E.9b', 'Un único aviso individual al atleta, con el texto acordado y enlace a su perfil',
    (select count(*) from public.system_notifications where recipient_id = au and type = 'PROTOCOL_REASSESSMENT_REQUEST') = cnt + 1
    and exists (select 1 from public.system_notifications where recipient_id = au and type = 'PROTOCOL_REASSESSMENT_REQUEST'
      and resource_type = 'ATHLETE' and resource_id = a and title = 'Actualiza tu evaluación'
      and message like '%Tu historial y tu plan vigente se conservarán.')
    and not exists (select 1 from public.system_notifications where recipient_id = ce and type = 'PROTOCOL_REASSESSMENT_REQUEST'));
  perform pg_temp.f0_expect('E.10', 'Solicitud duplicada: ALREADY_OPEN',
    pg_temp.ev(ce, 'REQUEST', a, null, null, '["TRAINING"]', null, 'Otra'), 'PROTOCOL_REASSESSMENT_ALREADY_OPEN');
  out := pg_temp.ev_survey(ce, 'RESET', a, (select revision from private.nutrition_survey_requests where athlete_id = a));
  perform pg_temp.f0_expect('E.11', 'Segundo canal: reabrir la encuesta con la reevaluación abierta se rechaza', out, 'NUTRITION_SURVEY_REASSESSMENT_OPEN');
  perform pg_temp.f0_expect('E.11b', 'Segundo canal: el cambio de objetivo no se abre con la reevaluación nutricional abierta',
    pg_temp.f0_as(ce, format('select public.genesis_goal_change(%L::uuid, ''REQUEST'', null, null, null, ''Objetivo'')::text', a)), 'GOAL_CHANGE_REASSESSMENT_OPEN');
  js := pg_temp.ev_json(pg_temp.ev(au, 'READ', null));
  perform pg_temp.f0_record('E.12', 'El atleta ve la solicitud pendiente y sus respuestas previas para precargar',
    js->'evaluation'->>'nextStep' = 'REASSESSMENT_PENDING_ATHLETE' and js->'previous'->'nutrition'->'answers'->>'foods' = 'pollo, arroz, avena', js->>'evaluation');
  req := pg_temp.ev_open(a);
  out := pg_temp.ev(au, 'SUBMIT', null, req.id, req.revision, null, pg_temp.ev_reanswers('pescado, quinoa'), null);
  perform pg_temp.f0_expect('E.13', 'El atleta envía la evaluación revisada', out, '^OK:');
  perform pg_temp.f0_expect('E.13b', 'Esperando al coach: REASSESSMENT_PENDING_COACH', pg_temp.ev_next(au, null), '^REASSESSMENT_PENDING_COACH$');
  perform pg_temp.f0_expect('E.13c', 'Reemplazar una solicitud ya respondida se rechaza (no se descartan respuestas)',
    pg_temp.ev(ce, 'REPLACE', a, req.id, req.revision + 1, '["TRAINING"]', null, 'Cambio'), 'PROTOCOL_REASSESSMENT_REPLACE_FORBIDDEN');
  req := pg_temp.ev_open(a);
  out := pg_temp.ev(ce, 'APPROVE', a, req.id, req.revision, null, null, 'Aprobada');
  perform pg_temp.f0_expect('E.14', 'El coach aprueba la reevaluación', out, '^OK:');
  select n.active_version_id, n.selection_revision into sel_after from public.athlete_nutrition_plans n where n.program_id = pa;
  select answers into js from private.nutrition_survey_answers where athlete_id = a order by revision desc limit 1;
  perform pg_temp.f0_record('E.15', 'Aprobar crea una revisión nueva con origen REASSESSMENT; las anteriores quedan intactas',
    js->'origin'->>'kind' = 'REASSESSMENT' and js->>'foods' = 'pescado, quinoa' and (js->>'questionnaireVersion')::int = 2
    and (select md5(string_agg(answers::text, '|' order by revision)) from private.nutrition_survey_answers where athlete_id = a and revision < 2) = before_md5, js::text);
  perform pg_temp.f0_record('E.16', 'El plan vigente sigue seleccionado y el borrador del coach no cambia',
    sel_after.active_version_id = sel.active_version_id and sel_after.selection_revision = sel.selection_revision
    and (select status from public.athlete_nutrition_plan_versions where id = v1) = 'APPROVED'
    and (select status from public.athlete_nutrition_plan_versions where id = v_draft) = 'DRAFT');
  perform pg_temp.f0_record('E.17', 'Objetivo, medidas, alta, rutina y estado global no cambian',
    (select goal = 'Recomposición' and weight = 70 and is_onboarded and routine_status::text = 'NEW' and training_plan is null from public.athletes_profile where id = a));
  perform pg_temp.f0_record('E.17b', 'La nueva revisión crea su tarea de propuesta; la anterior queda reemplazada, no borrada',
    exists (select 1 from private.nutrition_proposals where athlete_id = a and survey_revision = 2)
    and exists (select 1 from private.nutrition_proposals where athlete_id = a and survey_revision = 1 and state = 'SUPERSEDED'));

  -- ----------------------------------------------------------------------------------------- cancelación, reemplazo, pestaña antigua
  out := pg_temp.ev(ce, 'REQUEST', a, null, null, '["NUTRITION"]', null, 'Primera');
  old_req := pg_temp.ev_open(a);
  cnt := (select count(*) from public.system_notifications where recipient_id = au and type = 'PROTOCOL_REASSESSMENT_REQUEST');
  out := pg_temp.ev(ce, 'REPLACE', a, old_req.id, old_req.revision, '["NUTRITION","TRAINING"]', null, 'Reemplazo con entrenamiento');
  req := pg_temp.ev_open(a);
  perform pg_temp.f0_record('E.18', 'Reemplazo: la anterior queda CANCELADA con nota y hay una sola solicitud abierta con el nuevo alcance',
    out like 'OK:%' and req.id <> old_req.id and req.scopes = '["NUTRITION","TRAINING"]'::jsonb
    and (select status = 'CANCELLED' and review_note like 'Reemplazada%' from private.protocol_reassessment_requests where id = old_req.id)
    and (select count(*) from private.protocol_reassessment_requests where athlete_id = a and status in ('PENDING_ATHLETE','PENDING_COACH')) = 1
    and (select count(*) from public.system_notifications where recipient_id = au and type = 'PROTOCOL_REASSESSMENT_REQUEST') = cnt + 1, left(out, 200));
  perform pg_temp.f0_expect('E.19', 'Respuesta desde una pestaña antigua (solicitud reemplazada): STALE',
    pg_temp.ev(au, 'SUBMIT', null, old_req.id, old_req.revision, null, pg_temp.ev_reanswers(), null), 'PROTOCOL_REASSESSMENT_STALE');
  perform pg_temp.f0_expect('E.20', 'Encuesta directa con la reevaluación abierta (pestaña antigua): rechazada con código accionable',
    pg_temp.ev_survey(au, 'UPDATE_ACTIVITY', null, (select revision from private.nutrition_survey_requests where athlete_id = a), '{"activityLevel":"LIGHT","trainingSessions":"2"}'),
    'NUTRITION_SURVEY_REASSESSMENT_OPEN');
  out := pg_temp.ev(ce, 'CANCEL', a, req.id, req.revision, null, null, 'Cancelada');
  perform pg_temp.f0_expect('E.21', 'Respuesta tardía tras cancelar: STALE',
    pg_temp.ev(au, 'SUBMIT', null, req.id, req.revision, null, pg_temp.ev_reanswers(), null), 'PROTOCOL_REASSESSMENT_STALE');

  -- ----------------------------------------------------------------------------------------- cambio de objetivo y reevaluación
  out := pg_temp.f0_as(ce, format('select public.genesis_goal_change(%L::uuid, ''REQUEST'', null, null, null, ''Revisar objetivo'')::text', a));
  perform pg_temp.f0_expect('E.22', 'Cambio de objetivo abierto por su flujo propio', out, '^OK:');
  perform pg_temp.f0_expect('E.22b', 'Con un cambio de objetivo abierto, la reevaluación nutricional se rechaza',
    pg_temp.ev(ce, 'REQUEST', a, null, null, '["NUTRITION"]', null, 'X'), 'PROTOCOL_REASSESSMENT_GOAL_CHANGE_OPEN');
  out := pg_temp.ev(ce, 'REQUEST', a, null, null, '["TRAINING"]', null, 'Solo entrenamiento');
  perform pg_temp.f0_record('E.22c', 'Con un cambio de objetivo abierto, una reevaluación solo de entrenamiento sí se admite',
    out like 'OK:%' and (select goal from public.athletes_profile where id = a) = 'Recomposición', left(out, 200));
  perform pg_temp.f0_expect('E.22d', 'Reabrir la encuesta con un cambio de objetivo abierto se rechaza',
    pg_temp.ev_survey(ce, 'RESET', a, (select revision from private.nutrition_survey_requests where athlete_id = a)), 'NUTRITION_SURVEY_GOAL_CHANGE_OPEN');

  -- ----------------------------------------------------------------------------------------- aislamiento y licencias
  perform pg_temp.f0_expect('E.23', 'Otro coach no lee la evaluación', pg_temp.ev(cb, 'READ', a), '^ERR:42501');
  req := pg_temp.ev_open(a);
  perform pg_temp.f0_expect('E.23b', 'Otro coach no reemplaza ni cancela', pg_temp.ev(cb, 'REPLACE', a, req.id, req.revision, '["TRAINING"]', null, 'X'), '^ERR:42501');
  perform pg_temp.f0_expect('E.23c', 'Otro atleta no lee la evaluación ajena', pg_temp.ev(ju, 'READ', a), '^ERR:42501');
  perform pg_temp.f0_expect('E.23d', 'El atleta no puede solicitar ni reemplazar', pg_temp.ev(au, 'REPLACE', null, req.id, req.revision, '["TRAINING"]', null, 'X'), 'COACH_REQUIRED');
  ig := pg_temp.f0_athlete(ci, 'IGNICION', 'ev-ig'); igu := pg_temp.f0_athlete_uid(ig);
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select id, coach_id, 'IGNICION', 'NUTRITION', 4, 'WEEK', now() - interval '1 day', now() + interval '27 days', 'ACTIVE' from public.athletes_profile where id = ig;
  perform pg_temp.ev_legacy_answer(ig, pg_temp.ev_answers());
  perform pg_temp.f0_expect('E.24', 'Licencia Ignición: puede solicitar actualización (permiso vigente, sin cambios)',
    pg_temp.ev(ci, 'REQUEST', ig, null, null, '["NUTRITION"]', null, 'Actualizar'), '^OK:');
  req := pg_temp.ev_open(ig);
  perform pg_temp.ev(ci, 'CANCEL', ig, req.id, req.revision, null, null, 'Cancelar');
  perform pg_temp.f0_expect('E.24b', 'Licencia Ignición: la propuesta automática sigue bloqueada (COACH_READ_ONLY), sin capacidad nueva',
    pg_temp.ev_json(pg_temp.ev(ci, 'READ', ig))->'evaluation'->>'blockReason' || '|' || pg_temp.ev_next(ci, ig), '^COACH_READ_ONLY\|PROPOSAL_BLOCKED$');
  perform pg_temp.f0_expect('E.24c', 'Licencia Ignición: PREPARE sigue prohibido',
    pg_temp.f0_as(ci, format('select public.genesis_nutrition_proposal(''PREPARE'', %L::uuid)::text', ig)), '^ERR:42501');

  -- ----------------------------------------------------------------------------------------- reasignación y revocación
  out := pg_temp.ev(ce, 'REQUEST', x, null, null, '["NUTRITION"]', null, 'Antes de reasignar');
  req := pg_temp.ev_open(x);
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(cc) where id = x;
  perform pg_temp.f0_expect('E.25', 'Reasignado: el coach anterior pierde el acceso', pg_temp.ev(ce, 'READ', x), '^ERR:42501');
  perform pg_temp.f0_expect('E.25b', 'Reasignado: el atleta todavía puede responder la solicitud abierta',
    pg_temp.ev(xu, 'SUBMIT', null, req.id, req.revision, null, pg_temp.ev_reanswers(), null), '^OK:');
  req := pg_temp.ev_open(x);
  perform pg_temp.f0_expect('E.25c', 'Reasignado: el nuevo coach no puede aprobar una solicitud de otro coach',
    pg_temp.ev(cc, 'APPROVE', x, req.id, req.revision, null, null, 'Aprobar'), 'PROTOCOL_REASSESSMENT_ASSIGNMENT_CHANGED');
  perform pg_temp.f0_expect('E.25d', 'Reasignado: el nuevo coach puede cerrarla y pedir la suya',
    pg_temp.ev(cc, 'CANCEL', x, req.id, req.revision, null, null, 'Cierro la anterior')
    || pg_temp.ev(cc, 'REQUEST', x, null, null, '["NUTRITION"]', null, 'Nueva'), '^OK:.*OK:');

  -- ----------------------------------------------------------------------------------------- caso N (dos canales abiertos)
  n := pg_temp.f0_athlete(ce, 'ELITE', 'ev-n', 'FEMALE'); nu := pg_temp.f0_athlete_uid(n); perform pg_temp.f0_seat(n);
  perform pg_temp.f0_as(nu, 'select public.genesis_nutrition_survey(null, ''READ'')::text');
  out := pg_temp.ev(ce, 'REQUEST', n, null, null, '["NUTRITION","TRAINING","WOMENS_PERFORMANCE"]', null, 'Evaluación completa');
  perform pg_temp.f0_expect('N.1', 'N: encuesta inicial pendiente y reevaluación abierta: un solo siguiente paso (responder la reevaluación)',
    pg_temp.ev_next(nu, null), '^REASSESSMENT_PENDING_ATHLETE$');
  out := pg_temp.ev_survey(nu, 'SAVE', null, 1, pg_temp.ev_answers());
  perform pg_temp.f0_expect('N.2', 'N: responder por el segundo canal se rechaza con un código accionable (no se duplican respuestas)',
    out, 'NUTRITION_SURVEY_REASSESSMENT_OPEN');
  req := pg_temp.ev_open(n);
  perform pg_temp.f0_expect('N.3', 'N: envía la reevaluación (nutrición, entrenamiento y Women’s)',
    pg_temp.ev(nu, 'SUBMIT', null, req.id, req.revision, null, pg_temp.ev_reanswers(), null), '^OK:');
  req := pg_temp.ev_open(n);
  perform pg_temp.ev(ce, 'APPROVE', n, req.id, req.revision, null, null, 'Aprobada');
  perform pg_temp.f0_record('N.4', 'N: al aprobar, la encuesta inicial queda respondida por esa revisión y nace su propuesta',
    (select not pending and revision = 2 from private.nutrition_survey_requests where athlete_id = n)
    and (select count(*) from private.nutrition_survey_answers where athlete_id = n) = 1
    and exists (select 1 from private.nutrition_proposals where athlete_id = n and survey_revision = 2));
  perform pg_temp.f0_expect('N.5', 'N: siguiente paso PREPARE_PROPOSAL (sin volver a preguntar)', pg_temp.ev_next(ce, n), '^PREPARE_PROPOSAL$');

  -- ----------------------------------------------------------------------------------------- semáforo sin reinicio
  perform pg_temp.f0_expect('S.1', 'Semáforo: NEW → En auditoría (coach)',
    pg_temp.f0_as(ce, format('update public.athletes_profile set routine_status = ''PENDING_AUDIT'' where id = %L returning routine_status::text', a)), '^OK:PENDING_AUDIT$');
  perform pg_temp.f0_expect('S.2', 'Semáforo: En auditoría → Aprobado (coach)',
    pg_temp.f0_as(ce, format('update public.athletes_profile set routine_status = ''APPROVED'' where id = %L returning routine_status::text', a)), '^OK:APPROVED$');
  perform pg_temp.f0_expect('S.3', 'Semáforo: volver a NEW desde la interfaz se rechaza (ya no es un reinicio)',
    pg_temp.f0_as(ce, format('update public.athletes_profile set routine_status = ''NEW'' where id = %L returning routine_status::text', a)), 'GENESIS_ROUTINE_RESET_RETIRED');
  perform pg_temp.f0_expect('S.4', 'Semáforo: Aprobado → En auditoría sigue permitido',
    pg_temp.f0_as(ce, format('update public.athletes_profile set routine_status = ''PENDING_AUDIT'' where id = %L returning routine_status::text', a)), '^OK:PENDING_AUDIT$');
  perform pg_temp.f0_expect('S.5', 'Semáforo: el atleta tampoco puede volver a NEW',
    pg_temp.f0_as(au, format('update public.athletes_profile set routine_status = ''NEW'' where id = %L returning routine_status::text', a)), '^ERR:');
  update public.athletes_profile set routine_status = 'NEW' where id = a;
  perform pg_temp.f0_record('S.6', 'Semáforo: una escritura de servicio (sin sesión) no cambia de comportamiento',
    (select routine_status::text = 'NEW' from public.athletes_profile where id = a));

  -- ----------------------------------------------------------------------------------------- conservación
  perform pg_temp.f0_record('P.1', 'Ninguna respuesta se borró en toda la suite',
    (select count(*) from private.nutrition_survey_answers where athlete_id = a) = 2
    and (select count(*) from private.nutrition_survey_answers where athlete_id = j) = 1
    and (select count(*) from private.nutrition_survey_answers where athlete_id = x) = 2);
  perform pg_temp.f0_record('P.2', 'Las solicitudes cerradas se conservan como historial',
    (select count(*) from private.protocol_reassessment_requests where athlete_id = a) = 4
    and (select count(*) from private.protocol_reassessment_requests where athlete_id = a and status = 'CANCELLED') = 2);
end
$suite$;
