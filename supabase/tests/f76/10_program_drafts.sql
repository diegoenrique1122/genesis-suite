-- GENESIS F7.6 · Borradores automáticos del programa: cola y disparadores, puerta del procesador (service_role), RPC del
-- coach, aprobación por plan, «Hoy» y permisos. Lo ejecuta
--   GENESIS_LAB=genesis-f7 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f76 \
--     --with-migration supabase/migrations/20261209200000_genesis_f7_6_program_drafts.sql
-- con el arnés de F0 (cuentas f0-*@example.test, transacción ÚNICA que siempre se revierte). El cálculo del motor (JS) se
-- prueba aparte en Node y de punta a punta con la función Edge; aquí el «procesador» entrega cuerpos válidos construidos con
-- las cifras del servidor, igual que las suites de F2.

create function pg_temp.f76_answers(p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object('goal', 'Bajar grasa', 'foods', 'pollo, arroz', 'allergies', 'Ninguna', 'avoid', '',
    'schedule', 'Mañanas', 'meals', '3', 'activityLevel', 'MODERATE', 'trainingSessions', '3') || p_extra;
$$;

-- El atleta responde la revisión pendiente de la encuesta (READ crea la solicitud inicial).
create function pg_temp.f76_survey(p_uid uuid, p_answers jsonb default null)
returns text language plpgsql as $$
declare v_rev integer;
begin
  perform pg_temp.f0_as(p_uid, 'select public.genesis_nutrition_survey(null, ''READ'')::text');
  select r.revision into v_rev from private.nutrition_survey_requests r
  join public.athletes_profile a on a.id = r.athlete_id where a.user_id = p_uid;
  return pg_temp.f0_as(p_uid, format('select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text',
    'SAVE', v_rev, coalesce(p_answers, pg_temp.f76_answers())));
end;
$$;

-- Atleta del arnés con objetivo canónico de F1: el heredado «Recomposición» es ambiguo y el servidor de F2 no calcula cifras
-- con él (queda «Faltan datos: objetivo»; ese caso se prueba aparte).
create function pg_temp.f76_athlete(p_coach_uid uuid, p_plan text, p_tag text, p_goal text default 'FAT_LOSS')
returns uuid language plpgsql as $$
declare v uuid := pg_temp.f0_athlete(p_coach_uid, p_plan, p_tag);
begin
  update public.athletes_profile set goal = p_goal where id = v;
  return v;
end;
$$;

-- El coach pide una revisión nueva de la encuesta (RESET) y el atleta la responde.
create function pg_temp.f76_resurvey(p_coach uuid, p_uid uuid, p_answers jsonb default null)
returns text language plpgsql as $$
declare v_rev integer; v_athlete uuid; out text;
begin
  select r.revision, r.athlete_id into v_rev, v_athlete from private.nutrition_survey_requests r
  join public.athletes_profile a on a.id = r.athlete_id where a.user_id = p_uid;
  out := pg_temp.f0_as(p_coach, format('select public.genesis_nutrition_survey(%L::uuid, ''RESET'', %s)::text', v_athlete, v_rev));
  if out not like 'OK:%' then return 'RESET ' || out; end if;
  return pg_temp.f76_survey(p_uid, p_answers);
end;
$$;

create function pg_temp.f76_task(p_athlete uuid, p_service text)
returns private.program_draft_tasks language sql as $$
  select * from private.program_draft_tasks where athlete_id = p_athlete and service = p_service and state <> 'SUPERSEDED'
  order by created_at desc limit 1;
$$;

create function pg_temp.f76_count(p_athlete uuid, p_service text default null)
returns integer language sql as $$
  select count(*)::integer from private.program_draft_tasks
  where athlete_id = p_athlete and (p_service is null or service = p_service);
$$;

-- Puerta del procesador como service_role (igual que la función Edge). Devuelve el JSON o lanza con el error.
create function pg_temp.f76_worker(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql as $$
declare v_out text;
begin
  v_out := pg_temp.f0_as_service(format('select public.genesis_program_draft_worker(%L, %L::jsonb)::text', p_action, p_payload));
  if v_out not like 'OK:%' then raise exception 'worker %: %', p_action, v_out; end if;
  return substr(v_out, 4)::jsonb;
end;
$$;

-- Deja lista SOLO esta tarea (las demás pendientes esperan) y la reclama. Devuelve {taskId, leaseId, ...}.
create function pg_temp.f76_claim(p_task uuid)
returns jsonb language plpgsql as $$
declare v jsonb;
begin
  update private.program_draft_tasks set available_at = now() + interval '1 day'
  where state in ('PENDING', 'RETRY') and id <> p_task;
  update private.program_draft_tasks set available_at = clock_timestamp() - interval '1 second' where id = p_task;
  v := pg_temp.f76_worker('CLAIM', '{"limit": 1}');
  if jsonb_array_length(v -> 'tasks') <> 1 or v -> 'tasks' -> 0 ->> 'taskId' <> p_task::text then
    raise exception 'claim: se esperaba la tarea % y llegó % (tarea: %)', p_task, v,
      (select row_to_json(x)::text from private.program_draft_tasks x where x.id = p_task);
  end if;
  return v -> 'tasks' -> 0;
end;
$$;

create function pg_temp.f76_drafts(p_uid uuid, p_action text, p_athlete uuid, p_payload jsonb default '{}'::jsonb)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_program_drafts(%L, %L::uuid, %L::jsonb)::text', p_action, p_athlete, p_payload));
$$;
create function pg_temp.f76_j(p_out text)
returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;

-- Programa como fixture (los disparadores de F7.6 se ejecutan igual que con la activación real).
create function pg_temp.f76_program(p_athlete uuid, p_focus text, p_status text default 'ACTIVE')
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select ap.id, ap.coach_id, ap.b2c_plan, p_focus, 4, 'WEEK', now() - interval '1 day', now() + interval '27 days', p_status
  from public.athletes_profile ap where ap.id = p_athlete returning id into v;
  return v;
end;
$$;

-- Plan de entrenamiento válido (contrato de training_plan) de p_days días.
create function pg_temp.f76_plan(p_days integer, p_name text default 'Press de Banca')
returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_object('day', d, 'title', 'Día ' || d, 'focus', 'Pecho', 'week_day', d,
    'exercises', jsonb_build_array(jsonb_build_object('name', p_name, 'muscle', 'Pecho', 'sets', 3, 'reps', '8-12', 'rir', '2',
      'restSets', '120s', 'type', 'Biblioteca', 'technique', 'Coach', 'execution', ''))) order by d)
  from generate_series(1, p_days) d;
$$;

-- Resultado del motor de entrenamiento (lo que entrega el procesador).
create function pg_temp.f76_training_result(p_status text, p_plan jsonb, p_missing jsonb default '[]'::jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object('status', p_status, 'plan', p_plan, 'engineVersion', 'genesis-training-draft/1.0.0',
    'rulesVersion', 'training-rules/2026-12-v1',
    'rationale', jsonb_build_object('status', p_status, 'reason', case when p_status = 'NEEDS_DATA' then 'MISSING_DATA' end,
      'missing', p_missing, 'load', 'COACH_TO_SET'));
$$;

-- Cuerpo de FULFILL con las cifras del servidor (mismo formato que las suites de F2).
create function pg_temp.f76_fulfill(p_athlete uuid, p_revision integer, p_zone text default 'America/Bogota', p_starts date default null,
  p_status text default 'READY', p_missing jsonb default '[]'::jsonb)
returns jsonb language plpgsql as $$
declare s jsonb := private.genesis_nutrition_engine_targets(p_athlete, p_revision);
begin
  return jsonb_build_object(
    'engine_status', p_status,
    'rationale', jsonb_build_object('engineVersion', 'genesis-architect-engine/2.0.0', 'rulesVersion', 'nutrition-rules/2026-12-v1',
      'generatedAt', now(), 'status', p_status, 'source', jsonb_build_object('kind', 'NUTRITION_SURVEY', 'surveyRevision', p_revision),
      'inputs', jsonb_build_object('weight', jsonb_build_object('value', 70, 'unit', 'kg', 'provenance', 'PROFILE')),
      'missing', p_missing, 'supplements', jsonb_build_object('suggestions', '[]'::jsonb)),
    'draft', case when p_status <> 'READY' then null else jsonb_build_object('title', 'F7.6 propuesta', 'time_zone', p_zone, 'starts_on', coalesce(p_starts, current_date + 1),
      'target_calories_kcal', s->'calories', 'target_protein_g', s->'protein', 'target_carbs_g', s->'carbs', 'target_fat_g', s->'fat',
      'plan_note', 'Propuesta automática F7.6',
      'meals', (select jsonb_agg(jsonb_build_object('week_day', d, 'day_type', 'EVERY_DAY', 'meal_number', m,
          'title', 'Día ' || d || ' · comida ' || m, 'instructions', '',
          'items', jsonb_build_array(jsonb_build_object('position', 1, 'food_name', 'Alimento F7.6', 'quantity', 100,
            'quantity_unit', 'G', 'calories_kcal', 300, 'protein_g', 20, 'carbs_g', 30, 'fat_g', 10))) order by d, m)
        from generate_series(1, 7) d, generate_series(1, 3) m)) end);
end;
$$;

-- Plan nutricional vigente aprobado y seleccionado por el coach (contrato A2.2/A2.3), desde ayer.
create function pg_temp.f76_selected_plan(p_coach uuid, p_program uuid)
returns uuid language plpgsql as $$
declare v uuid; out text;
begin
  out := pg_temp.f0_as(p_coach, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)->>''version_id''',
    p_program, pg_temp.f0_nutrition_payload('F7.6 vigente')));
  if out not like 'OK:%' then raise exception 'fixture plan: %', out; end if;
  v := substr(out, 4)::uuid;
  perform pg_temp.f0_as(p_coach, format('select public.genesis_submit_nutrition_draft(%L::uuid, %L::uuid, 1)::text', p_program, v));
  perform pg_temp.f0_as(p_coach, format('select public.genesis_review_nutrition_version(%L::uuid, %L::uuid, 1, ''APPROVED'', ''F7.6'')::text', p_program, v));
  out := pg_temp.f0_as(p_coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', p_program, v));
  if out not like 'OK:%' then raise exception 'fixture selección: %', out; end if;
  return v;
end;
$$;

-- Reevaluación con entrenamiento: el coach la pide, el atleta responde y el coach la aprueba (EVAL).
create function pg_temp.f76_training_answers(p_coach uuid, p_athlete uuid, p_training jsonb)
returns text language plpgsql as $$
declare
  v_uid uuid := pg_temp.f0_athlete_uid(p_athlete);
  r private.protocol_reassessment_requests;
  out text;
begin
  out := pg_temp.f0_as(p_coach, format('select public.genesis_protocol_reevaluation(%L::uuid, ''REQUEST'', null, null, ''["TRAINING"]''::jsonb, null, %L)::text',
    p_athlete, 'F7.6 entrenamiento'));
  if out not like 'OK:%' then return 'REQUEST ' || out; end if;
  select * into r from private.protocol_reassessment_requests where athlete_id = p_athlete and status = 'PENDING_ATHLETE' limit 1;
  out := pg_temp.f0_as(v_uid, format('select public.genesis_protocol_reevaluation(null, ''SUBMIT'', %L::uuid, %s, null, %L::jsonb, null)::text',
    r.id, r.revision, jsonb_build_object('training', p_training)));
  if out not like 'OK:%' then return 'SUBMIT ' || out; end if;
  select * into r from private.protocol_reassessment_requests where id = r.id;
  return pg_temp.f0_as(p_coach, format('select public.genesis_protocol_reevaluation(%L::uuid, ''APPROVE'', %L::uuid, %s, null, null, ''Aprobada'')::text',
    p_athlete, r.id, r.revision));
end;
$$;

-- «Hoy» del coach (todas las colas abiertas) y una tarjeta concreta.
create function pg_temp.f76_today(p_uid uuid)
returns jsonb language sql as $$
  select pg_temp.f76_j(pg_temp.f0_as(p_uid, 'select public.genesis_coach_triage(''READ'', ''{"state":"OPEN"}''::jsonb)::text'));
$$;
create function pg_temp.f76_card(p_read jsonb, p_category text, p_athlete uuid)
returns jsonb language sql immutable as $$
  select c from jsonb_array_elements(coalesce(p_read -> 'cards', '[]'::jsonb)) c
  where c ->> 'category' = p_category and c #>> '{athlete,id}' = p_athlete::text limit 1;
$$;

do $suite$
declare
  ce uuid; ci uuid; cx uuid; sa uuid;
  a1 uuid; a1u uuid; b1 uuid; b1u uuid; n1 uuid; t1 uuid; i1 uuid; r1 uuid; r1u uuid; s1 uuid; s1u uuid; d1 uuid; d1u uuid;
  p uuid; p2 uuid; v uuid; vcur uuid; l1 uuid; l2 uuid;
  t private.program_draft_tasks; t2 private.program_draft_tasks;
  c jsonb; j jsonb; k jsonb; claim jsonb; out text; n integer; n2 integer; s text; s2 text;
  d private.training_plan_drafts; ver public.athlete_nutrition_plan_versions; pr private.nutrition_proposals;
  today jsonb; card jsonb;
begin
  ce := pg_temp.f0_coach('ELITE', 'f76-ce');
  ci := pg_temp.f0_coach('IGNICION', 'f76-ci');
  cx := pg_temp.f0_coach('ELITE', 'f76-cx');
  sa := pg_temp.f0_super_admin('f76-sa');

  -- ======================================================================================= A. instalación y encolado
  perform pg_temp.f0_record('A.0', 'Instalado: procesamiento desactivado, sin tareas (no se rellena la cartera) y permisos de cliente cerrados',
    not (select processing_enabled from private.program_draft_settings where id)
      and not exists (select 1 from private.program_draft_tasks)
      and not has_function_privilege('authenticated', 'public.genesis_program_draft_worker(text,jsonb)', 'execute')
      and not has_function_privilege('anon', 'public.genesis_program_drafts(text,uuid,jsonb)', 'execute')
      and not has_function_privilege('service_role', 'public.genesis_program_drafts(text,uuid,jsonb)', 'execute')
      and has_function_privilege('service_role', 'public.genesis_program_draft_worker(text,jsonb)', 'execute')
      and has_function_privilege('authenticated', 'public.genesis_report_time_zone(text)', 'execute'));

  -- Orden 1: encuesta primero, programa después.
  a1 := pg_temp.f76_athlete(ce, 'ELITE', 'f76-a1'); a1u := pg_temp.f0_athlete_uid(a1);
  out := pg_temp.f76_survey(a1u);
  perform pg_temp.f0_record('A.1', 'Encuesta sin programa: la propuesta F2 queda BLOCKED y no hay tarea (faltan permisos de programa)',
    out like 'OK:%' and pg_temp.f76_count(a1) = 0
      and exists (select 1 from private.nutrition_proposals where athlete_id = a1 and state = 'BLOCKED'), out);
  p := pg_temp.f0_seat(a1);
  t := pg_temp.f76_task(a1, 'NUTRITION'); t2 := pg_temp.f76_task(a1, 'TRAINING');
  perform pg_temp.f0_record('A.2', 'Programa activado (ambos servicios): una tarea por servicio, nutrición con la clave de la encuesta',
    pg_temp.f76_count(a1) = 2 and t.source_key = 'SURVEY:1' and t.state = 'PENDING' and t.enqueue_reason = 'PROGRAM_ACTIVATED'
      and t.program_id = p and t2.state = 'PENDING' and t2.source_key like 'TRAINING:%', row_to_json(t)::text);

  -- Orden 2: programa primero, encuesta después.
  b1 := pg_temp.f76_athlete(ce, 'ELITE', 'f76-b1'); b1u := pg_temp.f0_athlete_uid(b1);
  perform pg_temp.f0_seat(b1);
  t := pg_temp.f76_task(b1, 'NUTRITION');
  perform pg_temp.f0_record('A.3', 'Programa sin encuesta: nutrición queda «Faltan datos: encuesta» (sin procesar) y entrenamiento pendiente',
    t.source_key = 'SURVEY:0' and t.state = 'DONE' and t.outcome = 'NEEDS_DATA' and t.reason = 'SURVEY_PENDING'
      and (pg_temp.f76_task(b1, 'TRAINING')).state = 'PENDING'
      and private.genesis_program_draft_service_state(b1, 'NUTRITION') ->> 'state' = 'MISSING_DATA', row_to_json(t)::text);
  out := pg_temp.f76_survey(b1u);
  t := pg_temp.f76_task(b1, 'NUTRITION');
  perform pg_temp.f0_record('A.4', 'Al responder la encuesta: tarea nueva SURVEY:1 (en preparación) y la que esperaba la encuesta queda sustituida',
    t.source_key = 'SURVEY:1' and t.state = 'PENDING' and t.enqueue_reason = 'SURVEY_REVISION'
      and (select x.state from private.program_draft_tasks x where x.athlete_id = b1 and x.source_key = 'SURVEY:0') = 'SUPERSEDED'
      and pg_temp.f76_count(b1, 'NUTRITION') = 2
      and private.genesis_program_draft_service_state(b1, 'NUTRITION') ->> 'state' = 'PREPARING', row_to_json(t)::text);

  -- Servicios del programa (un solo servicio = paquete Ignición del atleta con coach Élite).
  n1 := pg_temp.f76_athlete(ce, 'IGNICION', 'f76-n1');
  perform pg_temp.f76_survey(pg_temp.f0_athlete_uid(n1));
  perform pg_temp.f76_program(n1, 'NUTRITION');
  t1 := pg_temp.f76_athlete(ce, 'IGNICION', 'f76-t1');
  perform pg_temp.f76_survey(pg_temp.f0_athlete_uid(t1));
  perform pg_temp.f76_program(t1, 'TRAINING');
  i1 := pg_temp.f76_athlete(ci, 'IGNICION', 'f76-i1');
  perform pg_temp.f76_survey(pg_temp.f0_athlete_uid(i1));
  perform pg_temp.f0_seat(i1);
  perform pg_temp.f0_record('A.5', 'Solo nutrición → solo tarea de nutrición; solo entrenamiento → solo de entrenamiento; coach Ignición → ninguna',
    pg_temp.f76_count(n1, 'NUTRITION') = 1 and pg_temp.f76_count(n1, 'TRAINING') = 0
      and pg_temp.f76_count(t1, 'TRAINING') = 1 and pg_temp.f76_count(t1, 'NUTRITION') = 0 and pg_temp.f76_count(i1) = 0);

  -- Sin duplicados: pausar y reanudar el mismo programa no crea tareas nuevas.
  n := pg_temp.f76_count(a1);
  update public.athlete_programs set status = 'PAUSED' where id = p;
  update public.athlete_programs set status = 'ACTIVE' where id = p;
  perform pg_temp.f0_record('A.6', 'Reanudar el mismo programa no duplica tareas (única por atleta, programa, servicio y origen)',
    pg_temp.f76_count(a1) = n, n::text || ' → ' || pg_temp.f76_count(a1));

  -- Rutina vigente + renovación: sin borrador de entrenamiento; respuestas de entrenamiento aprobadas: sí.
  r1 := pg_temp.f76_athlete(ce, 'ELITE', 'f76-r1'); r1u := pg_temp.f0_athlete_uid(r1);
  update public.athletes_profile set training_plan = pg_temp.f76_plan(3), routine_status = 'APPROVED' where id = r1;
  p2 := pg_temp.f0_seat(r1);
  perform pg_temp.f0_record('A.7', 'Atleta con rutina aprobada: activar o renovar el programa NO prepara un borrador de entrenamiento',
    pg_temp.f76_count(r1, 'TRAINING') = 0);
  -- Rutinas heredadas que no son una lista (objeto o texto JSON) con estado APPROVED: activar el programa no falla (el orden
  -- de evaluación lo fija CASE) y, como no hay una rutina utilizable, se prepara el borrador de entrenamiento.
  l1 := pg_temp.f76_athlete(ce, 'ELITE', 'f76-l1');
  update public.athletes_profile set training_plan = '{"legacy": true}'::jsonb, routine_status = 'APPROVED' where id = l1;
  l2 := pg_temp.f76_athlete(ce, 'ELITE', 'f76-l2');
  update public.athletes_profile set training_plan = '"rutina antigua"'::jsonb, routine_status = 'PENDING_AUDIT' where id = l2;
  begin
    perform pg_temp.f0_seat(l1);
    perform pg_temp.f0_seat(l2);
    s := 'OK';
  exception when others then
    s := 'ERR:' || sqlstate || ':' || sqlerrm;
  end;
  perform pg_temp.f0_record('A.7b', 'Rutina heredada que no es lista (objeto o texto) y aprobada: activar el programa no falla y encola entrenamiento',
    s = 'OK' and pg_temp.f76_count(l1, 'TRAINING') = 1 and pg_temp.f76_count(l2, 'TRAINING') = 1, s);
  out := pg_temp.f76_training_answers(ce, r1, jsonb_build_object('experience', 'INTERMEDIATE', 'daysPerWeek', '4', 'sessionMinutes', '60',
    'equipment', 'Gimnasio', 'limitations', ''));
  t := pg_temp.f76_task(r1, 'TRAINING');
  perform pg_temp.f0_record('A.8', 'Reevaluación de entrenamiento aprobada por el coach → tarea de entrenamiento con sus entradas',
    out like 'OK:%' and t.state = 'PENDING' and t.enqueue_reason = 'TRAINING_ANSWERS'
      and t.source_key = private.genesis_training_draft_source_key(r1), out);

  -- ======================================================================================= B. puerta del procesador
  c := pg_temp.f76_worker('CLAIM');
  perform pg_temp.f0_record('B.1', 'Desactivado: CLAIM no entrega tareas', c ->> 'enabled' = 'false' and jsonb_array_length(c -> 'tasks') = 0, c::text);
  update private.program_draft_settings set processing_enabled = true where id;

  -- Zona horaria: sin plan, sin zona informada, sin registros ni calendario → «Faltan datos: zona horaria».
  t := pg_temp.f76_task(a1, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  t := pg_temp.f76_task(a1, 'NUTRITION');
  perform pg_temp.f0_record('B.2', 'Sin zona del plan ni del atleta: no se inventa (ni UTC); queda «Faltan datos: zona horaria»',
    j ->> 'skip' = 'true' and t.state = 'DONE' and t.outcome = 'NEEDS_DATA' and t.reason = 'TIME_ZONE' and t.missing = array['timeZone']
      and private.genesis_program_draft_service_state(a1, 'NUTRITION') ->> 'state' = 'MISSING_DATA', j::text);
  out := pg_temp.f0_as(a1u, 'select public.genesis_report_time_zone(''Zona/Inventada'')::text');
  s := pg_temp.f0_as(ce, 'select public.genesis_report_time_zone(''America/Bogota'')::text');
  perform pg_temp.f0_record('B.3', 'Zona inválida se rechaza (22023) y solo el propio atleta puede informar su zona (42501)',
    out like 'ERR:22023%' and s like 'ERR:42501%', out || ' / ' || s);
  out := pg_temp.f0_as(a1u, 'select public.genesis_report_time_zone(''America/Bogota'')::text');
  t := pg_temp.f76_task(a1, 'NUTRITION');
  perform pg_temp.f0_record('B.4', 'El atleta informa la zona de su dispositivo → la misma tarea vuelve a la cola (sin crear otra)',
    out like 'OK:%' and t.state = 'PENDING' and t.requeue_reason = 'TIME_ZONE_REPORTED' and t.attempts = 0
      and pg_temp.f76_count(a1, 'NUTRITION') = 1, out);
  -- serverDrafts sigue al interruptor: activo → el navegador del atleta no prepara la propuesta; apagado → F2 como siempre.
  update private.program_draft_settings set processing_enabled = false where id;
  s := pg_temp.f0_as(a1u, 'select public.genesis_report_time_zone(''America/Bogota'')::text');
  update private.program_draft_settings set processing_enabled = true where id;
  perform pg_temp.f0_record('B.21', 'serverDrafts = interruptor del procesador (activo: el servidor prepara; apagado: el navegador como en F2); misma zona = sin cambios',
    out like '%"serverDrafts": true%' and s like 'OK:%"changed": false%' and s like '%"serverDrafts": false%'
      and pg_temp.f76_task(a1, 'NUTRITION') is not distinct from t, out || ' / ' || s);

  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  perform pg_temp.f0_record('B.5', 'CONTEXT de nutrición: encuesta del atleta (sus RPC), catálogo, zona del dispositivo y credenciales restauradas',
    j ->> 'service' = 'NUTRITION' and (j -> 'survey' -> 'latest' ->> 'revision')::int = 1 and jsonb_typeof(j -> 'catalog') = 'array'
      and j -> 'zone' ->> 'timeZone' = 'America/Bogota' and j -> 'zone' ->> 'source' = 'ATHLETE_DEVICE'
      and (j -> 'proposal' ->> 'surveyRevision')::int = 1 and coalesce(current_setting('request.jwt.claim.sub', true), '') = '',
    left(j::text, 300));
  n := (select count(*) from public.system_notifications);
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(a1, 1)));
  t := pg_temp.f76_task(a1, 'NUTRITION');
  select * into pr from private.nutrition_proposals where athlete_id = a1 and source_key = 'SURVEY:1';
  select * into ver from public.athlete_nutrition_plan_versions where id = pr.version_id;
  perform pg_temp.f0_record('B.6', 'COMMIT de nutrición: FULFILL de F2 en nombre del atleta → borrador (DRAFT) de autoría del atleta, tarea READY, traza',
    k ->> 'outcome' = 'READY' and t.state = 'DONE' and t.outcome = 'READY' and t.draft_ref = ver.id and pr.state = 'READY'
      and ver.status = 'DRAFT' and ver.origin = 'ATHLETE_PROPOSAL' and ver.authored_by = a1u
      and pr.trace::text like '%PROGRAM_DRAFT_PROCESSOR%' and coalesce(current_setting('request.jwt.claim.sub', true), '') = ''
      and private.genesis_program_draft_service_state(a1, 'NUTRITION') ->> 'state' = 'READY', k::text);
  perform pg_temp.f0_record('B.7', 'El procesador no aprueba, no activa ni envía avisos (sin notificaciones nuevas; plan sin versión activa)',
    (select count(*) from public.system_notifications) = n
      and not exists (select 1 from public.athlete_nutrition_plans pl where pl.athlete_id = a1 and pl.active_version_id is not null));
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(a1, 1)));
  perform pg_temp.f0_record('B.8', 'Entrega tardía o repetida con el arriendo ya cerrado: LEASE_LOST, sin segunda versión',
    k ->> 'code' = 'LEASE_LOST' and (select count(*) from public.athlete_nutrition_plan_versions v2
      join public.athlete_nutrition_plans pl on pl.id = v2.plan_id where pl.athlete_id = a1) = 1, k::text);

  -- Nueva revisión a mitad del trabajo: la entrega vieja no pisa nada y la nueva queda en cola.
  perform pg_temp.f0_as(b1u, 'select public.genesis_report_time_zone(''Europe/Madrid'')::text');
  t := pg_temp.f76_task(b1, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  out := pg_temp.f76_resurvey(ce, b1u, pg_temp.f76_answers('{"meals": "4"}'));
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(b1, 1, 'Europe/Madrid')));
  select * into t2 from private.program_draft_tasks where id = t.id;
  t := pg_temp.f76_task(b1, 'NUTRITION');
  perform pg_temp.f0_record('B.9', 'Revisión nueva de la encuesta durante el cálculo: la tarea vieja queda SUPERSEDED y la nueva (SURVEY:2) pendiente',
    out like 'OK:%' and t2.state = 'SUPERSEDED' and t2.reason = 'NEW_REVISION' and t.source_key = 'SURVEY:2' and t.state = 'PENDING'
      and not exists (select 1 from public.athlete_nutrition_plan_versions v2 join public.athlete_nutrition_plans pl on pl.id = v2.plan_id
        where pl.athlete_id = b1), k::text || ' ' || row_to_json(t2)::text);

  -- Caída a mitad del trabajo: el arriendo vence → reintento con espera; tras el máximo de intentos, FAILED.
  claim := pg_temp.f76_claim(t.id);
  update private.program_draft_tasks set lease_expires_at = clock_timestamp() - interval '1 second' where id = t.id;
  c := pg_temp.f76_worker('CLAIM', '{"limit": 1}');
  select * into t from private.program_draft_tasks where id = t.id;
  perform pg_temp.f0_record('B.10', 'Arriendo vencido: la tarea vuelve como RETRY con espera exponencial (no se pierde ni se duplica)',
    t.state = 'RETRY' and t.last_error = 'LEASE_EXPIRED' and t.attempts = 1 and t.available_at > clock_timestamp() + interval '20 seconds'
      and not (c -> 'tasks') @> jsonb_build_array(jsonb_build_object('taskId', t.id)), row_to_json(t)::text);
  update private.program_draft_tasks set attempts = 5, available_at = clock_timestamp() - interval '1 second' where id = t.id;
  claim := pg_temp.f76_claim(t.id);
  update private.program_draft_tasks set lease_expires_at = clock_timestamp() - interval '1 second' where id = t.id;
  perform pg_temp.f76_worker('CLAIM', '{"limit": 1}');
  select * into t from private.program_draft_tasks where id = t.id;
  perform pg_temp.f0_record('B.11', 'Tras el máximo de intentos: FAILED, visible como «Requiere revisión» (fallo de preparación)',
    t.state = 'FAILED' and private.genesis_program_draft_service_state(b1, 'NUTRITION') ->> 'state' = 'REVIEW_REQUIRED'
      and private.genesis_program_draft_service_state(b1, 'NUTRITION') ->> 'reason' = 'PROCESSING_FAILED', row_to_json(t)::text);
  out := pg_temp.f76_drafts(ce, 'RETRY', b1, '{"service": "NUTRITION"}');
  t := pg_temp.f76_task(b1, 'NUTRITION');
  perform pg_temp.f0_record('B.12', 'El coach reintenta desde el borrador: la misma tarea vuelve a la cola con los intentos a cero',
    out like 'OK:%' and t.state = 'PENDING' and t.attempts = 0 and t.requeue_reason = 'COACH_RETRY', out);

  -- Entrenamiento sin datos: «Faltan datos» con la lista exacta; con respuestas aprobadas: borrador listo.
  t := pg_temp.f76_task(a1, 'TRAINING');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_TRAINING', claim || jsonb_build_object('result', pg_temp.f76_training_result('NEEDS_DATA', null,
    '["experience","daysPerWeek","sessionMinutes","equipment"]')));
  t := pg_temp.f76_task(a1, 'TRAINING');
  perform pg_temp.f0_record('B.13', 'CONTEXT de entrenamiento sin respuestas → borrador NEEDS_DATA sin plan y «Faltan datos» con los campos',
    j ->> 'service' = 'TRAINING' and j -> 'inputs' -> 'training' = 'null'::jsonb and k ->> 'outcome' = 'NEEDS_DATA'
      and t.missing = array['experience', 'daysPerWeek', 'sessionMinutes', 'equipment']
      and private.genesis_program_draft_service_state(a1, 'TRAINING') ->> 'state' = 'MISSING_DATA', j::text || k::text);
  out := pg_temp.f76_training_answers(ce, a1, jsonb_build_object('experience', 'BEGINNER', 'daysPerWeek', '3', 'sessionMinutes', '45',
    'equipment', 'Gimnasio', 'limitations', ''));
  t := pg_temp.f76_task(a1, 'TRAINING');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_TRAINING', claim || jsonb_build_object('result', pg_temp.f76_training_result('READY',
    jsonb_set(pg_temp.f76_plan(3), '{0,exercises,0}', '{"name": 7}'::jsonb))));
  select * into t2 from private.program_draft_tasks where id = t.id;
  perform pg_temp.f0_record('B.14', 'Plan inválido del motor: no se guarda; la tarea pasa a RETRY con el código del problema',
    out like 'OK:%' and j -> 'inputs' -> 'training' ->> 'experience' = 'BEGINNER' and t2.state = 'RETRY'
      and t2.last_error = 'TRAINING_PLAN_EXERCISE_NAME', out || ' ' || k::text);
  update private.program_draft_tasks set available_at = clock_timestamp() - interval '1 second' where id = t.id;
  s2 := (select md5(coalesce(training_plan::text, '')) || ':' || coalesce(routine_status, '') from public.athletes_profile where id = a1);
  claim := pg_temp.f76_claim(t.id);
  perform pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_TRAINING', claim || jsonb_build_object('result', pg_temp.f76_training_result('READY', pg_temp.f76_plan(3))));
  t := pg_temp.f76_task(a1, 'TRAINING');
  select * into d from private.training_plan_drafts where id = t.draft_ref;
  perform pg_temp.f0_record('B.15', 'Borrador de entrenamiento READY ligado a programa y origen; el anterior sin datos queda sustituido; la rutina del atleta no cambia',
    k ->> 'outcome' = 'READY' and d.state = 'READY' and d.program_id = p and d.source_key = t.source_key and d.plan = d.generated_plan
      and not exists (select 1 from private.training_plan_drafts x where x.athlete_id = a1 and x.state = 'NEEDS_DATA')
      and (select md5(coalesce(training_plan::text, '')) || ':' || coalesce(routine_status, '') from public.athletes_profile where id = a1) = s2
      and private.genesis_program_draft_service_state(a1, 'TRAINING') ->> 'state' = 'READY', k::text);

  -- ======================================================================================= C. RPC del coach
  j := pg_temp.f76_j(pg_temp.f76_drafts(ce, 'READ', a1));
  perform pg_temp.f0_record('C.1', 'READ del coach asignado (Élite): EDITOR, ambos servicios listos, respuestas usadas y plan actual',
    j ->> 'access' = 'EDITOR' and jsonb_array_length(j -> 'services') = 2
      and (select count(*) from jsonb_array_elements(j -> 'services') x where x ->> 'state' = 'READY') = 2
      and j -> 'nutrition' -> 'answers' ->> 'meals' = '3' and j -> 'training' -> 'draft' ->> 'state' = 'READY'
      and j -> 'training' -> 'inputs' -> 'training' ->> 'experience' = 'BEGINNER', left(j::text, 400));
  out := pg_temp.f76_drafts(cx, 'READ', a1);
  s := pg_temp.f76_drafts(sa, 'READ', a1);
  s2 := pg_temp.f76_drafts(sa, 'SAVE_TRAINING', a1, jsonb_build_object('draftId', d.id, 'expectedRevision', 1, 'plan', d.plan));
  perform pg_temp.f0_record('C.2', 'Coach ajeno: FORBIDDEN; Super Admin: solo lectura de estados (sin respuestas ni entradas) y sin escrituras',
    out like 'ERR:42501%' and pg_temp.f76_j(s) ->> 'access' = 'ADMIN' and pg_temp.f76_j(s) -> 'nutrition' -> 'answers' = 'null'::jsonb
      and pg_temp.f76_j(s) -> 'training' -> 'inputs' = 'null'::jsonb and s2 like 'ERR:42501%', out || ' / ' || s2);
  update public.coaches_profile set b2b_plan = 'IGNICION' where user_id = ce;
  out := pg_temp.f76_drafts(ce, 'READ', a1);
  s := pg_temp.f76_drafts(ce, 'APPROVE_TRAINING', a1, jsonb_build_object('draftId', d.id, 'expectedRevision', 1));
  update public.coaches_profile set b2b_plan = 'ELITE' where user_id = ce;
  perform pg_temp.f0_record('C.3', 'Coach en Ignición: VIEWER (solo lectura) y no puede aprobar',
    pg_temp.f76_j(out) ->> 'access' = 'VIEWER' and s like 'ERR:42501%', s);

  out := pg_temp.f76_drafts(ce, 'SAVE_TRAINING', a1, jsonb_build_object('draftId', d.id, 'expectedRevision', 7, 'plan', d.plan));
  s := pg_temp.f76_drafts(ce, 'SAVE_TRAINING', a1, jsonb_build_object('draftId', d.id, 'expectedRevision', 1,
    'plan', jsonb_set(d.plan, '{0,exercises,0,sets}', '4'::jsonb)));
  s2 := pg_temp.f76_drafts(ce, 'SAVE_TRAINING', a1, jsonb_build_object('draftId', d.id, 'expectedRevision', 2, 'plan', '[{"day": 9}]'::jsonb));
  select * into d from private.training_plan_drafts where id = d.id;
  perform pg_temp.f0_record('C.4', 'Editar el borrador: revisión esperada obligatoria (STALE), plan validado y generado intacto',
    out like 'ERR:%GENESIS_PROGRAM_DRAFTS_STALE_REVISION%' and s like 'OK:%' and s2 like 'ERR:%GENESIS_PROGRAM_DRAFTS_PLAN_INVALID%'
      and d.revision = 2 and d.edit_count = 1 and d.edited_by = ce and d.plan -> 0 -> 'exercises' -> 0 ->> 'sets' = '4'
      and d.generated_plan -> 0 -> 'exercises' -> 0 ->> 'sets' = '3', s2);

  -- Una tarea del mismo origen no puede repetirse, y una tardía no crea otro borrador ni pisa la edición.
  begin
    insert into private.program_draft_tasks (athlete_id, program_id, coach_id, service, source_key, enqueue_reason)
    select athlete_id, program_id, coach_id, service, source_key, 'SELF_HEAL' from private.program_draft_tasks where id = t.id;
    out := 'insertada';
  exception when unique_violation then
    out := 'unique_violation';
  end;
  update private.program_draft_tasks set state = 'PENDING', outcome = null, completed_at = null where id = t.id;
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  select * into d from private.training_plan_drafts where id = d.id;
  perform pg_temp.f0_record('C.5', 'Mismo origen: la tarea no se duplica y una pasada tardía termina NOOP sin otro borrador ni tocar la edición',
    out = 'unique_violation' and j ->> 'outcome' = 'NOOP' and j ->> 'reason' = 'ALREADY_PREPARED' and d.revision = 2
      and (select count(*) from private.training_plan_drafts x where x.athlete_id = a1 and x.source_key = t.source_key) = 1,
    out || ' ' || j::text);
end
$suite$;

do $suite2$
declare
  ce uuid; cx uuid;
  a uuid; au uuid; e uuid; eu uuid; g uuid; gu uuid;
  p uuid; pe uuid; vcur uuid;
  t private.program_draft_tasks; t2 private.program_draft_tasks;
  claim jsonb; j jsonb; k jsonb; out text; s text; n integer;
  d private.training_plan_drafts; d2 private.training_plan_drafts; ver public.athlete_nutrition_plan_versions;
  pl public.athlete_nutrition_plans; pr private.nutrition_proposals;
  today jsonb; card jsonb; card2 jsonb; stamp text;
begin
  ce := pg_temp.f0_coach('ELITE', 'f76-ce2');
  cx := pg_temp.f0_coach('EVOLUCION', 'f76-cx2');
  update private.program_draft_settings set processing_enabled = true where id;

  -- Atleta con borradores listos de ambos servicios (encuesta, zona, programa, respuestas de entrenamiento).
  a := pg_temp.f76_athlete(ce, 'ELITE', 'f76-a'); au := pg_temp.f0_athlete_uid(a);
  perform pg_temp.f0_as(au, 'select public.genesis_report_time_zone(''America/Bogota'')::text');
  perform pg_temp.f76_survey(au);
  p := pg_temp.f0_seat(a);
  out := pg_temp.f76_training_answers(ce, a, jsonb_build_object('experience', 'INTERMEDIATE', 'daysPerWeek', '4', 'sessionMinutes', '60',
    'equipment', 'Gimnasio', 'limitations', ''));

  -- «Hoy» antes de procesar: una tarjeta PROGRAM_DRAFT «En preparación» y ninguna PROPOSAL de la misma propuesta.
  today := pg_temp.f76_today(ce);
  card := pg_temp.f76_card(today, 'PROGRAM_DRAFT', a);
  perform pg_temp.f0_record('D.1', '«Hoy»: tarjeta PROGRAM_DRAFT (cola REVIEWS) en preparación, sin tarjeta PROPOSAL duplicada',
    card ->> 'kind' = 'PREPARING' and card ->> 'queue' = 'REVIEWS' and pg_temp.f76_card(today, 'PROPOSAL', a) is null
      and jsonb_array_length(card -> 'evidence' -> 'services') = 2 and card -> 'actions' = '["REVIEW","SNOOZE","DISMISS"]'::jsonb
      and card -> 'link' ->> 'tab' = 'nutrition', left(coalesce(card::text, today::text), 400));
  stamp := card ->> 'stamp';

  t := pg_temp.f76_task(a, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  perform pg_temp.f76_worker('FAIL', claim || '{"code": "network"}');
  card2 := pg_temp.f76_card(pg_temp.f76_today(ce), 'PROGRAM_DRAFT', a);
  perform pg_temp.f0_record('D.2', 'Un reintento interno no cambia el sello de la tarjeta (sigue «En preparación»)',
    card2 ->> 'stamp' = stamp and (pg_temp.f76_task(a, 'NUTRITION')).state = 'RETRY', card2::text);

  update private.program_draft_tasks set available_at = clock_timestamp() - interval '1 second' where id = t.id;
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(a, 1)));
  t2 := pg_temp.f76_task(a, 'TRAINING');
  claim := pg_temp.f76_claim(t2.id);
  perform pg_temp.f76_worker('CONTEXT', claim);
  perform pg_temp.f76_worker('COMMIT_TRAINING', claim || jsonb_build_object('result', pg_temp.f76_training_result('REVIEW_REQUIRED', pg_temp.f76_plan(4))));
  today := pg_temp.f76_today(ce);
  card := pg_temp.f76_card(today, 'PROGRAM_DRAFT', a);
  perform pg_temp.f0_record('D.3', 'Listos: «Listo para revisar» (nutrición) y «Requiere revisión» (entrenamiento) con enlace exacto a cada borrador',
    card ->> 'kind' = 'READY' and card ->> 'stamp' <> stamp
      and card -> 'evidence' -> 'services' @> jsonb_build_array(jsonb_build_object('service', 'NUTRITION', 'state', 'READY',
        'ref', (pg_temp.f76_task(a, 'NUTRITION')).draft_ref))
      and card -> 'evidence' -> 'services' @> jsonb_build_array(jsonb_build_object('service', 'TRAINING', 'state', 'REVIEW_REQUIRED',
        'ref', (pg_temp.f76_task(a, 'TRAINING')).draft_ref))
      and pg_temp.f76_card(today, 'PROPOSAL', a) is null
      and (select count(*) from jsonb_array_elements(today -> 'cards') x where x #>> '{athlete,id}' = a::text and x ->> 'category' = 'PROGRAM_DRAFT') = 1,
    left(coalesce(card::text, ''), 500));
  out := pg_temp.f0_as(ce, format('select public.genesis_coach_triage(''SNOOZE'', %L::jsonb)::text', jsonb_build_object(
    'request_id', gen_random_uuid(), 'athlete_id', a, 'card_key', card ->> 'key', 'fact_stamp', card ->> 'stamp',
    'expected_revision', (card ->> 'revision')::int, 'days', 1)));
  perform pg_temp.f0_record('D.4', 'Aplazar la tarjeta PROGRAM_DRAFT funciona (la categoría es válida en las decisiones de «Hoy»)',
    out like 'OK:%' and exists (select 1 from private.triage_decisions where category = 'PROGRAM_DRAFT' and athlete_id = a), out);

  -- Aprobación de nutrición sin plan vigente: enviar → aprobar → seleccionar en una transacción; queda registrado.
  select * into ver from public.athlete_nutrition_plan_versions where id = (pg_temp.f76_task(a, 'NUTRITION')).draft_ref;
  out := pg_temp.f76_drafts(ce, 'APPROVE_NUTRITION', a, jsonb_build_object('versionId', ver.id, 'expectedRevision', ver.draft_revision + 5));
  s := pg_temp.f76_drafts(ce, 'APPROVE_NUTRITION', a, jsonb_build_object('versionId', ver.id, 'expectedRevision', ver.draft_revision));
  select * into ver from public.athlete_nutrition_plan_versions where id = ver.id;
  select * into pl from public.athlete_nutrition_plans where id = ver.plan_id;
  perform pg_temp.f0_record('E.1', 'Aprobar nutrición: revisión esperada, versión APPROVED y seleccionada; registro de quién, qué versión y desde cuándo',
    out like 'ERR:%STALE_REVISION%' and s like 'OK:%' and ver.status = 'APPROVED' and pg_temp.f76_j(s) ->> 'effectiveMode' = 'SELECTED'
      and exists (select 1 from private.program_draft_approvals x where x.athlete_id = a and x.service = 'NUTRITION'
        and x.nutrition_version_id = ver.id and x.nutrition_version_number = ver.version_number and x.approved_by = ce
        and x.effective_from = ver.starts_on and x.effective_mode = 'SELECTED' and char_length(x.plan_hash) = 32),
    s);

  -- Aprobación de entrenamiento: con la autoridad del coach; la rutina anterior queda guardada.
  update public.athletes_profile set training_plan = pg_temp.f76_plan(2, 'Sentadilla Libre'), routine_status = 'NEW' where id = a;
  select * into d from private.training_plan_drafts where id = (pg_temp.f76_task(a, 'TRAINING')).draft_ref;
  n := (select count(*) from public.system_notifications where type = 'ROUTINE_APPROVED');
  s := pg_temp.f76_drafts(ce, 'APPROVE_TRAINING', a, jsonb_build_object('draftId', d.id, 'expectedRevision', d.revision, 'note', 'Revisado'));
  select * into d from private.training_plan_drafts where id = d.id;
  perform pg_temp.f0_record('E.2', 'Aprobar entrenamiento: rutina del atleta = plan revisado (APPROVED), anterior guardada, registro y aviso de siempre',
    s like 'OK:%' and d.state = 'APPROVED' and d.approved_by = ce and d.replaced_plan -> 0 -> 'exercises' -> 0 ->> 'name' = 'Sentadilla Libre'
      and (select training_plan from public.athletes_profile where id = a) = d.plan
      and (select routine_status from public.athletes_profile where id = a) = 'APPROVED'
      and exists (select 1 from private.program_draft_approvals x where x.training_draft_id = d.id and x.effective_mode = 'IMMEDIATE'
        and x.approved_by = ce and x.plan_hash = md5(d.plan::text) and x.note = 'Revisado')
      and (select count(*) from public.system_notifications where type = 'ROUTINE_APPROVED') >= n,
    s);
  claim := pg_temp.f76_worker('CLAIM', '{"limit": 1}');
  perform pg_temp.f0_record('E.3', 'Tras aprobar ambos planes la tarjeta desaparece de «Hoy» y no hay más trabajo para ese atleta',
    pg_temp.f76_card(pg_temp.f76_today(ce), 'PROGRAM_DRAFT', a) is null
      and private.genesis_program_draft_service_state(a, 'NUTRITION') ->> 'state' = 'APPROVED'
      and private.genesis_program_draft_service_state(a, 'TRAINING') ->> 'state' = 'APPROVED',
    coalesce(pg_temp.f76_card(pg_temp.f76_today(ce), 'PROGRAM_DRAFT', a)::text, 'sin tarjeta') || ' '
      || private.genesis_program_draft_service_state(a, 'NUTRITION')::text || ' '
      || private.genesis_program_draft_service_state(a, 'TRAINING')::text);

  -- Con plan vigente y borrador que empieza mañana: la aprobación lo PROGRAMA; el vigente sigue hasta entonces.
  e := pg_temp.f76_athlete(ce, 'IGNICION', 'f76-e'); eu := pg_temp.f0_athlete_uid(e);
  pe := pg_temp.f76_program(e, 'NUTRITION');
  vcur := pg_temp.f76_selected_plan(ce, pe);
  perform pg_temp.f76_survey(eu);
  t := pg_temp.f76_task(e, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int,
    'fulfill', pg_temp.f76_fulfill(e, 1, j -> 'zone' ->> 'timeZone', current_date + 3)));
  select * into ver from public.athlete_nutrition_plan_versions where id = (pg_temp.f76_task(e, 'NUTRITION')).draft_ref;
  s := pg_temp.f76_drafts(ce, 'APPROVE_NUTRITION', e, jsonb_build_object('versionId', ver.id, 'expectedRevision', ver.draft_revision));
  select * into pl from public.athlete_nutrition_plans where program_id = pe;
  perform pg_temp.f0_record('E.4', 'Con plan vigente: la zona es la del plan, la aprobación queda PROGRAMADA y el plan actual sigue vigente',
    j -> 'zone' ->> 'source' = 'PLAN' and k ->> 'outcome' = 'READY' and pg_temp.f76_j(s) ->> 'effectiveMode' = 'SCHEDULED'
      and pl.active_version_id = vcur
      and exists (select 1 from private.program_draft_approvals x where x.nutrition_version_id = ver.id and x.effective_mode = 'SCHEDULED'
        and x.effective_from = current_date + 3), coalesce(s, '') || ' ' || k::text);

  -- Edición protegida: datos nuevos → borrador nuevo; el editado se conserva y se ofrece; aprobar uno cierra los demás.
  g := pg_temp.f76_athlete(ce, 'IGNICION', 'f76-g'); gu := pg_temp.f0_athlete_uid(g);
  perform pg_temp.f76_program(g, 'TRAINING');
  out := pg_temp.f76_training_answers(ce, g, jsonb_build_object('experience', 'ADVANCED', 'daysPerWeek', '5', 'sessionMinutes', '75',
    'equipment', 'Gimnasio', 'limitations', ''));
  t := pg_temp.f76_task(g, 'TRAINING');
  claim := pg_temp.f76_claim(t.id);
  perform pg_temp.f76_worker('CONTEXT', claim);
  perform pg_temp.f76_worker('COMMIT_TRAINING', claim || jsonb_build_object('result', pg_temp.f76_training_result('READY', pg_temp.f76_plan(5))));
  select * into d from private.training_plan_drafts where id = (pg_temp.f76_task(g, 'TRAINING')).draft_ref;
  perform pg_temp.f76_drafts(ce, 'SAVE_TRAINING', g, jsonb_build_object('draftId', d.id, 'expectedRevision', 1,
    'plan', jsonb_set(d.plan, '{0,title}', '"Editado por el coach"'::jsonb)));
  update public.athletes_profile set goal = 'MUSCLE_GAIN' where id = g;
  t2 := pg_temp.f76_task(g, 'TRAINING');
  claim := pg_temp.f76_claim(t2.id);
  perform pg_temp.f76_worker('CONTEXT', claim);
  perform pg_temp.f76_worker('COMMIT_TRAINING', claim || jsonb_build_object('result', pg_temp.f76_training_result('READY', pg_temp.f76_plan(5))));
  select * into d from private.training_plan_drafts where id = d.id;
  j := pg_temp.f76_j(pg_temp.f76_drafts(ce, 'READ', g));
  perform pg_temp.f0_record('E.5', 'Cambio de objetivo con un borrador editado: se prepara otro y el editado NO se sustituye (se ofrece en READ)',
    t2.id <> t.id and t2.enqueue_reason = 'PROFILE_CHANGED' and d.state = 'READY' and d.plan -> 0 ->> 'title' = 'Editado por el coach'
      and j -> 'training' -> 'draft' ->> 'id' <> d.id::text
      and j -> 'training' -> 'otherDrafts' @> jsonb_build_array(jsonb_build_object('id', d.id, 'editCount', 1)), left(j::text, 400));
  s := pg_temp.f76_drafts(ce, 'APPROVE_TRAINING', g, jsonb_build_object('draftId', d.id, 'expectedRevision', d.revision));
  perform pg_temp.f0_record('E.6', 'Aprobar el borrador editado: queda APPROVED y el otro abierto pasa a SUPERSEDED',
    s like 'OK:%' and (select state from private.training_plan_drafts where id = d.id) = 'APPROVED'
      and not exists (select 1 from private.training_plan_drafts x where x.athlete_id = g and x.state in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA')),
    s);

  -- Bajada de plan y reasignación a mitad del trabajo: la tarea se cierra sin preparar nada.
  update private.program_draft_tasks set state = 'PENDING', outcome = null, completed_at = null where id = t2.id;
  update public.coaches_profile set b2b_plan = 'IGNICION' where user_id = ce;
  claim := pg_temp.f76_claim(t2.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  update public.coaches_profile set b2b_plan = 'ELITE' where user_id = ce;
  perform pg_temp.f0_record('E.7', 'Coach bajado a Ignición durante la tarea: se cierra BLOCKED (COACH_READ_ONLY) sin borrador',
    j ->> 'outcome' = 'BLOCKED' and j ->> 'reason' = 'COACH_READ_ONLY', j::text);
  update private.program_draft_tasks set state = 'PENDING', outcome = null, completed_at = null where id = t2.id;
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(cx) where id = g;
  claim := pg_temp.f76_claim(t2.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  out := pg_temp.f76_drafts(ce, 'READ', g);
  perform pg_temp.f0_record('E.8', 'Atleta reasignado a otro coach: la tarea se cierra (ASSIGNMENT_MISMATCH) y el coach anterior ya no ve los borradores',
    j ->> 'outcome' = 'BLOCKED' and j ->> 'reason' = 'ASSIGNMENT_MISMATCH' and out like 'ERR:42501%', j::text || ' ' || out);

  -- Permisos de las RPC.
  out := pg_temp.f0_as(au, 'select public.genesis_program_draft_worker(''STATUS'')::text');
  s := pg_temp.f0_as(au, format('select public.genesis_program_drafts(''READ'', %L::uuid)::text', a));
  perform pg_temp.f0_record('F.1', 'Un cliente no puede usar la puerta del procesador (42501) y el atleta no lee los borradores del coach',
    out like 'ERR:42501%' and s like 'ERR:42501%', out || ' / ' || s);
  j := pg_temp.f76_worker('STATUS');
  perform pg_temp.f0_record('F.2', 'STATUS del procesador: recuentos por estado sin datos de atletas',
    j ? 'counts' and j ? 'ready' and j ? 'expiredLeases' and j::text not like '%' || a::text || '%', j::text);
end
$suite2$;

do $suite3$
declare
  ce uuid; m uuid; mu uuid; al uuid; alu uuid;
  t private.program_draft_tasks; claim jsonb; j jsonb; k jsonb; out text; st jsonb; pr private.nutrition_proposals;
begin
  ce := pg_temp.f0_coach('ELITE', 'f76-ce3');
  update private.program_draft_settings set processing_enabled = true where id;

  -- Falta un dato indispensable: objetivo heredado ambiguo («Recomposición»). El servidor no acepta cifras inventadas y el
  -- motor devuelve «revisión» con el campo que falta → «Faltan datos: objetivo», sin borrador.
  m := pg_temp.f76_athlete(ce, 'IGNICION', 'f76-m', 'Recomposición'); mu := pg_temp.f0_athlete_uid(m);
  perform pg_temp.f0_as(mu, 'select public.genesis_report_time_zone(''America/Bogota'')::text');
  perform pg_temp.f76_survey(mu);
  perform pg_temp.f76_program(m, 'NUTRITION');
  t := pg_temp.f76_task(m, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(m, 1)));
  out := k::text;
  t := pg_temp.f76_task(m, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int,
    'fulfill', pg_temp.f76_fulfill(m, 1, 'America/Bogota', null, 'REVIEW_REQUIRED', '["goal"]')));
  t := pg_temp.f76_task(m, 'NUTRITION');
  st := private.genesis_program_draft_service_state(m, 'NUTRITION');
  perform pg_temp.f0_record('B.16', 'Falta el objetivo (heredado ambiguo): el servidor rechaza cifras sin él y queda «Faltan datos: objetivo» sin borrador',
    out like '%GENESIS_PROPOSAL_STALE_CONTEXT%' and k ->> 'outcome' = 'NEEDS_DATA' and t.missing = array['goal']
      and st ->> 'state' = 'MISSING_DATA' and st -> 'missing' = '["goal"]'::jsonb
      and not exists (select 1 from public.athlete_nutrition_plans pl join public.athlete_nutrition_plan_versions v on v.plan_id = pl.id
        where pl.athlete_id = m), out || ' ' || k::text || ' ' || st::text);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = m;
  t := pg_temp.f76_task(m, 'NUTRITION');
  perform pg_temp.f0_record('B.17', 'Al completar el dato en el perfil, la misma tarea vuelve a la cola (sin crear otra)',
    t.state = 'PENDING' and t.requeue_reason = 'PROFILE_COMPLETED' and t.attempts = 0 and pg_temp.f76_count(m, 'NUTRITION') = 1,
    row_to_json(t)::text);

  -- Alergia no reconocida: el motor no prepara el plan hasta que el coach la aclare (regla de F2); con la aclaración, la tarea
  -- vuelve sola a la cola y el borrador respeta la aclaración.
  al := pg_temp.f76_athlete(ce, 'IGNICION', 'f76-al'); alu := pg_temp.f0_athlete_uid(al);
  perform pg_temp.f0_as(alu, 'select public.genesis_report_time_zone(''America/Bogota'')::text');
  perform pg_temp.f76_survey(alu, pg_temp.f76_answers('{"allergies": "Kiwi y lácteos"}'));
  perform pg_temp.f76_program(al, 'NUTRITION');
  t := pg_temp.f76_task(al, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int,
    'fulfill', pg_temp.f76_fulfill(al, 1, 'America/Bogota', null, 'REVIEW_REQUIRED', '["allergyClarification"]')));
  t := pg_temp.f76_task(al, 'NUTRITION');
  st := private.genesis_program_draft_service_state(al, 'NUTRITION');
  perform pg_temp.f0_record('B.18', 'Alergia no reconocida: «Faltan datos: aclaración de alergia», sin borrador',
    k ->> 'outcome' = 'NEEDS_DATA' and t.missing = array['allergyClarification'] and st ->> 'state' = 'MISSING_DATA'
      and not exists (select 1 from public.athlete_nutrition_plans pl join public.athlete_nutrition_plan_versions v on v.plan_id = pl.id
        where pl.athlete_id = al), k::text || ' ' || st::text);
  select * into pr from private.nutrition_proposals where athlete_id = al and source_key = 'SURVEY:1';
  out := pg_temp.f0_as(ce, format('select public.genesis_nutrition_proposal(''CLARIFY_ALLERGIES'', %L::uuid, %L::uuid, %s, %L::jsonb)::text',
    al, pr.id, pr.revision,
    '{"clarifications":[{"term":"kiwi","avoid":true,"allergen_tags":[],"note":"Alergia al kiwi confirmada con el atleta: excluir"}]}'));
  t := pg_temp.f76_task(al, 'NUTRITION');
  perform pg_temp.f0_record('B.19', 'El coach aclara la alergia (flujo de F2): la misma tarea vuelve a la cola sola',
    out like 'OK:%' and t.state = 'PENDING' and t.requeue_reason = 'ALLERGY_CLARIFIED' and pg_temp.f76_count(al, 'NUTRITION') = 1,
    out || ' ' || row_to_json(t)::text);
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  k := pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(al, 1)));
  st := private.genesis_program_draft_service_state(al, 'NUTRITION');
  perform pg_temp.f0_record('B.20', 'Con la aclaración: el contexto la incluye y el borrador queda listo para revisar',
    j -> 'proposal' -> 'allergyClarifications' @> '[{"term": "kiwi", "avoid": true}]'::jsonb and k ->> 'outcome' = 'READY'
      and st ->> 'state' = 'READY', left(j::text, 300) || ' ' || k::text);
end
$suite3$;
