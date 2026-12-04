-- GENESIS EVAL.5 · Contrato de respuestas de la evaluación (integración). Lo ejecuta
--   GENESIS_LAB=genesis-f4 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/evaluation 20_ \
--     [--with-migration supabase/migrations/20261204234500_genesis_evaluation_answers_contract.sql]
-- con el arnés de F0 (cuentas f0-*@example.test, transacción ÚNICA que siempre se revierte). Requiere F0–F4, EVAL y EVAL.5.
--   A. EV-15: la reevaluación procesa y guarda SOLO los módulos solicitados y valida bien los enviados (nutrición sola,
--      entrenamiento solo, ambos, módulos vacíos y peticiones manipuladas), sin 22P02 y compatible con la interfaz anterior.
--   Q. Versión del cuestionario frente a revisión de respuestas: una actualización cosmética no pide nada; una pregunta nueva
--      necesaria pide solo lo que falta y conserva respuestas y plan vigente (universal: lo decide
--      private.genesis_nutrition_answers_missing, no una lista fija de campos).

create function pg_temp.ea(p_uid uuid, p_action text, p_athlete uuid, p_request uuid default null, p_rev integer default null,
  p_scopes jsonb default null, p_answers jsonb default null, p_note text default null)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format(
    'select public.genesis_protocol_reevaluation(%L::uuid, %L, %L::uuid, %s, %L::jsonb, %L::jsonb, %L)::text',
    p_athlete, p_action, p_request, coalesce(p_rev::text, 'null'), p_scopes, p_answers, p_note));
$$;

create function pg_temp.ea_survey(p_uid uuid, p_action text, p_athlete uuid, p_rev integer, p_answers jsonb default null)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_nutrition_survey(%L::uuid, %L, %s, %L::jsonb)::text',
    p_athlete, p_action, coalesce(p_rev::text, 'null'), p_answers));
$$;

create function pg_temp.ea_json(p_out text)
returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;

create function pg_temp.ea_next(p_uid uuid, p_athlete uuid)
returns text language sql as $$
  select coalesce(pg_temp.ea_json(pg_temp.ea(p_uid, 'READ', p_athlete))->'evaluation'->>'nextStep', 'ERR');
$$;

create function pg_temp.ea_keys(p jsonb)
returns text language sql immutable as $$
  select coalesce(string_agg(k, ',' order by k collate "C"), '') from jsonb_object_keys(coalesce(p, '{}'::jsonb)) k;
$$;

create function pg_temp.ea_nutrition(p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object('goal', 'Bajar grasa', 'foods', 'pollo, arroz, avena', 'allergies', 'Ninguna', 'avoid', '',
    'schedule', 'Mañanas', 'meals', '4', 'activityLevel', 'MODERATE', 'trainingSessions', '3') || p_extra;
$$;

create function pg_temp.ea_training(p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object('experience', 'INTERMEDIATE', 'daysPerWeek', '4', 'sessionMinutes', '60',
    'equipment', 'Gimnasio', 'limitations', '') || p_extra;
$$;

-- Precarga de la interfaz nueva sin respuestas anteriores de ese módulo: todo vacío ('').
create function pg_temp.ea_empty_training()
returns jsonb language sql immutable as $$
  select '{"experience":"","daysPerWeek":"","sessionMinutes":"","equipment":"","limitations":""}'::jsonb;
$$;
create function pg_temp.ea_empty_nutrition()
returns jsonb language sql immutable as $$
  select '{"goal":"","foods":"","allergies":"","avoid":"","schedule":"","meals":"","activityLevel":"","trainingSessions":""}'::jsonb;
$$;

create function pg_temp.ea_open(p_athlete uuid)
returns private.protocol_reassessment_requests language sql as $$
  select * from private.protocol_reassessment_requests
  where athlete_id = p_athlete and status in ('PENDING_ATHLETE','PENDING_COACH') limit 1;
$$;

create function pg_temp.ea_request(p_coach uuid, p_athlete uuid, p_scopes jsonb)
returns private.protocol_reassessment_requests language plpgsql as $$
declare out text;
begin
  out := pg_temp.ea(p_coach, 'REQUEST', p_athlete, null, null, p_scopes, null, 'EVAL.5 solicitud');
  if out not like 'OK:%' then raise exception 'fixture REQUEST: %', out; end if;
  return pg_temp.ea_open(p_athlete);
end;
$$;

create function pg_temp.ea_row(p_id uuid)
returns private.protocol_reassessment_requests language sql as $$
  select * from private.protocol_reassessment_requests where id = p_id;
$$;

-- Respuesta guardada antes (dato existente): se inserta y se retira la tarea de propuesta que crea el disparador.
create function pg_temp.ea_legacy(p_athlete uuid, p_answers jsonb)
returns void language plpgsql as $$
begin
  insert into private.nutrition_survey_requests(athlete_id, revision, pending, requested_at)
  values (p_athlete, 1, false, now() - interval '5 days') on conflict (athlete_id) do update set revision = 1, pending = false;
  insert into private.nutrition_survey_answers(athlete_id, revision, answers, answered_at)
  values (p_athlete, 1, p_answers, now() - interval '4 days');
  delete from private.nutrition_proposals where athlete_id = p_athlete;
end;
$$;

create function pg_temp.ea_answers_md5(p_athlete uuid)
returns text language sql as $$
  select md5(coalesce(string_agg(answers::text, '|' order by revision), '')) from private.nutrition_survey_answers where athlete_id = p_athlete;
$$;

-- Plan nutricional vigente: borrador → revisión → aprobación → selección (contrato A2.2/A2.3).
create function pg_temp.ea_selected_plan(p_coach uuid, p_program uuid)
returns uuid language plpgsql as $$
declare v uuid; out text;
begin
  out := pg_temp.f0_as(p_coach, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)->>''version_id''',
    p_program, pg_temp.f0_nutrition_payload('EVAL.5 v1')));
  v := substr(out, 4)::uuid;
  perform pg_temp.f0_as(p_coach, format('select public.genesis_submit_nutrition_draft(%L::uuid, %L::uuid, 1)::text', p_program, v));
  perform pg_temp.f0_as(p_coach, format('select public.genesis_review_nutrition_version(%L::uuid, %L::uuid, 1, ''APPROVED'', ''EVAL.5 revisión'')::text', p_program, v));
  perform pg_temp.f0_as(p_coach, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', p_program, v));
  return v;
end;
$$;

do $suite$
declare
  ce uuid := pg_temp.f0_coach('ELITE', 'ea-ce');
  n uuid; nu uuid; m uuid; mu uuid; t uuid; tu uuid; b uuid; bu uuid; l uuid; lu uuid; n2 uuid; n2u uuid; o uuid; ou uuid;
  q uuid; qu uuid; pq uuid; v1 uuid; x uuid; xu uuid; u uuid; uu uuid; h uuid; hu uuid; k uuid; ku uuid;
  req private.protocol_reassessment_requests;
  after_req private.protocol_reassessment_requests;
  rec record;
  out text; js jsonb; prev jsonb;
  outs text[] := '{}';
  ok_all boolean;
  cnt integer; cnt2 integer; rev integer;
  before_md5 text; rev1_md5 text; next_before text;
  sel record; sel_after record;
  orig_missing text; orig_version text; new_missing text;
  base jsonb;
begin
  -- ===================================================================================== A. módulos solicitados (EV-15)
  -- A.1 Solo nutrición con entrenamiento vacío: la forma exacta que hacía fallar el envío (22P02).
  n := pg_temp.f0_athlete(ce, 'ELITE', 'ea-n'); nu := pg_temp.f0_athlete_uid(n); perform pg_temp.f0_seat(n);
  req := pg_temp.ea_request(ce, n, '["NUTRITION"]');
  out := pg_temp.ea(nu, 'SUBMIT', null, req.id, req.revision, null,
    jsonb_build_object('nutrition', pg_temp.ea_nutrition(), 'training', pg_temp.ea_empty_training(), 'womensPerformance', '{"openApp":false}'::jsonb));
  outs := outs || out;
  after_req := pg_temp.ea_row(req.id);
  perform pg_temp.f0_record('A.1', 'Solo nutrición con entrenamiento vacío (forma de EV-15): se envía, se guarda solo «nutrition» y sin base de entrenamiento',
    out like 'OK:%' and after_req.status = 'PENDING_COACH' and pg_temp.ea_keys(after_req.answers) = 'nutrition' and after_req.training_base is null, left(out, 200));
  perform pg_temp.f0_record('A.1b', 'La nutrición guardada tiene exactamente los ocho campos del cuestionario',
    pg_temp.ea_keys(after_req.answers->'nutrition') = 'activityLevel,allergies,avoid,foods,goal,meals,schedule,trainingSessions',
    pg_temp.ea_keys(after_req.answers->'nutrition'));

  -- A.2 Interfaz anterior (compatibilidad): envía todos los módulos con sus valores por defecto.
  m := pg_temp.f0_athlete(ce, 'ELITE', 'ea-m'); mu := pg_temp.f0_athlete_uid(m); perform pg_temp.f0_seat(m);
  req := pg_temp.ea_request(ce, m, '["NUTRITION"]');
  out := pg_temp.ea(mu, 'SUBMIT', null, req.id, req.revision, null, jsonb_build_object('nutrition', pg_temp.ea_nutrition(),
    'training', '{"experience":"BEGINNER","daysPerWeek":"3","sessionMinutes":"60","equipment":"","limitations":""}'::jsonb,
    'womensPerformance', '{"openApp":false}'::jsonb));
  outs := outs || out;
  after_req := pg_temp.ea_row(req.id);
  perform pg_temp.f0_record('A.2', 'Interfaz anterior (todos los módulos con valores por defecto): sigue funcionando y se guarda solo lo solicitado',
    out like 'OK:%' and pg_temp.ea_keys(after_req.answers) = 'nutrition' and after_req.training_base is null, left(out, 200));

  -- A.3 Solo entrenamiento con nutrición vacía.
  t := pg_temp.f0_athlete(ce, 'ELITE', 'ea-t'); tu := pg_temp.f0_athlete_uid(t); perform pg_temp.f0_seat(t);
  req := pg_temp.ea_request(ce, t, '["TRAINING"]');
  out := pg_temp.ea(tu, 'SUBMIT', null, req.id, req.revision, null, jsonb_build_object('nutrition', pg_temp.ea_empty_nutrition(),
    'training', pg_temp.ea_training('{"daysPerWeek":"5","sessionMinutes":"45"}')));
  outs := outs || out;
  after_req := pg_temp.ea_row(req.id);
  perform pg_temp.f0_record('A.3', 'Solo entrenamiento con nutrición vacía: se envía, se guarda solo «training» con sus cinco campos',
    out like 'OK:%' and pg_temp.ea_keys(after_req.answers) = 'training'
    and pg_temp.ea_keys(after_req.answers->'training') = 'daysPerWeek,equipment,experience,limitations,sessionMinutes', left(out, 200));
  perform pg_temp.f0_record('A.3b', 'La base de entrenamiento usa los días y minutos declarados (antes se imponía el 3 por defecto de nutrición)',
    (after_req.training_base->>'sessionsPerWeek')::int = 5 and (after_req.training_base->>'sessionMinutes')::int = 45
    and after_req.training_base->>'experience' = 'INTERMEDIATE', after_req.training_base::text);

  -- A.4 Ambos módulos.
  b := pg_temp.f0_athlete(ce, 'ELITE', 'ea-b'); bu := pg_temp.f0_athlete_uid(b); perform pg_temp.f0_seat(b);
  req := pg_temp.ea_request(ce, b, '["NUTRITION","TRAINING"]');
  out := pg_temp.ea(bu, 'SUBMIT', null, req.id, req.revision, null, jsonb_build_object(
    'nutrition', pg_temp.ea_nutrition('{"trainingSessions":"4"}'), 'training', pg_temp.ea_training('{"daysPerWeek":"5"}')));
  outs := outs || out;
  after_req := pg_temp.ea_row(req.id);
  perform pg_temp.f0_record('A.4', 'Ambos módulos: se guardan los dos y la base usa las sesiones de nutrición (regla previa conservada)',
    out like 'OK:%' and pg_temp.ea_keys(after_req.answers) = 'nutrition,training'
    and (after_req.training_base->>'sessionsPerWeek')::int = 4 and (after_req.training_base->>'sessionMinutes')::int = 60, left(out, 200));

  -- A.5 Módulos solicitados vacíos o ausentes: error accionable y la solicitud no cambia.
  l := pg_temp.f0_athlete(ce, 'ELITE', 'ea-l'); lu := pg_temp.f0_athlete_uid(l); perform pg_temp.f0_seat(l);
  req := pg_temp.ea_request(ce, l, '["NUTRITION","TRAINING"]');
  ok_all := true;
  for rec in select * from (values
      ('A.5a', '{}'::jsonb, 'PROTOCOL_REASSESSMENT_NUTRITION_INVALID'),
      ('A.5b', '{"nutrition":{}}'::jsonb, 'PROTOCOL_REASSESSMENT_NUTRITION_INVALID'),
      ('A.5c', jsonb_build_object('nutrition', pg_temp.ea_empty_nutrition(), 'training', pg_temp.ea_training()), 'PROTOCOL_REASSESSMENT_NUTRITION_INVALID'),
      ('A.5d', jsonb_build_object('nutrition', pg_temp.ea_nutrition()), 'PROTOCOL_REASSESSMENT_TRAINING_INVALID'),
      ('A.5e', jsonb_build_object('nutrition', pg_temp.ea_nutrition(), 'training', '{}'::jsonb), 'PROTOCOL_REASSESSMENT_TRAINING_INVALID'),
      ('A.5f', jsonb_build_object('nutrition', pg_temp.ea_nutrition(), 'training', pg_temp.ea_empty_training()), 'PROTOCOL_REASSESSMENT_TRAINING_INVALID'),
      ('A.5g', null::jsonb, 'PROTOCOL_REASSESSMENT_ANSWERS_INVALID'),
      ('A.5h', '[]'::jsonb, 'PROTOCOL_REASSESSMENT_ANSWERS_INVALID'),
      ('A.5i', '"texto"'::jsonb, 'PROTOCOL_REASSESSMENT_ANSWERS_INVALID')
    ) v(id, payload, code) loop
    out := pg_temp.ea(lu, 'SUBMIT', null, req.id, req.revision, null, rec.payload);
    outs := outs || out;
    perform pg_temp.f0_expect(rec.id, format('Módulo solicitado vacío o ausente → %s', rec.code), out, '^ERR:P0001:' || rec.code || '$');
  end loop;
  outs := outs || out;
  after_req := pg_temp.ea_row(req.id);
  perform pg_temp.f0_record('A.5z', 'Tras los rechazos la solicitud sigue abierta, sin respuestas y con la misma revisión',
    after_req.status = 'PENDING_ATHLETE' and after_req.answers is null and after_req.revision = req.revision, to_jsonb(after_req)::text);

  -- A.6 Peticiones manipuladas en módulos solicitados: error accionable, nunca 22P02 ni otra excepción interna.
  cnt := 0; cnt2 := 0;
  for rec in select * from (values
      ('training', '{"daysPerWeek":""}'::jsonb), ('training', '{"daysPerWeek":"abc"}'), ('training', '{"daysPerWeek":"8"}'),
      ('training', '{"daysPerWeek":3.5}'), ('training', '{"daysPerWeek":"0"}'), ('training', '{"daysPerWeek":null}'),
      ('training', '{"sessionMinutes":""}'), ('training', '{"sessionMinutes":"10"}'), ('training', '{"sessionMinutes":"200"}'),
      ('training', '{"sessionMinutes":"x"}'), ('training', '{"experience":"EXPERT"}'), ('training', '{"experience":["BEGINNER"]}'),
      ('training', '{"equipment":""}'), ('training', '{"equipment":123}'), ('training', '{"limitations":5}'),
      ('nutrition', '{"goal":{"x":1}}'), ('nutrition', '{"goal":["a"]}'), ('nutrition', '{"goal":"   "}'),
      ('nutrition', '{"foods":123}'), ('nutrition', '{"allergies":null}'), ('nutrition', '{"meals":"7"}'), ('nutrition', '{"meals":true}'),
      ('nutrition', '{"activityLevel":"EXTREME"}'), ('nutrition', '{"trainingSessions":""}'), ('nutrition', '{"trainingSessions":"15"}'),
      ('nutrition', '{"trainingSessions":"3.5"}'), ('nutrition', '{"trainingSessions":-1}'), ('nutrition', '{"schedule":{"h":1}}')
    ) v(module, patch) loop
    out := pg_temp.ea(lu, 'SUBMIT', null, req.id, req.revision, null, jsonb_build_object(
      'nutrition', case when rec.module = 'nutrition' then pg_temp.ea_nutrition(rec.patch) else pg_temp.ea_nutrition() end,
      'training', case when rec.module = 'training' then pg_temp.ea_training(rec.patch) else pg_temp.ea_training() end));
    outs := outs || out;
    cnt := cnt + 1;
    if out = 'ERR:P0001:PROTOCOL_REASSESSMENT_' || upper(rec.module) || '_INVALID' then cnt2 := cnt2 + 1; end if;
  end loop;
  perform pg_temp.f0_record('A.6', 'Valores manipulados o mal formados en módulos solicitados: cada uno se rechaza con el error de su módulo',
    cnt2 = cnt and cnt = 28, format('%s de %s', cnt2, cnt));
  outs := outs || out;
  after_req := pg_temp.ea_row(req.id);
  perform pg_temp.f0_record('A.6b', 'Ningún rechazo deja respuestas ni cambia la solicitud',
    after_req.status = 'PENDING_ATHLETE' and after_req.answers is null and after_req.revision = req.revision);

  -- A.7 Claves inyectadas y módulos no pedidos: se descartan; lo aprobado no las arrastra.
  out := pg_temp.ea(lu, 'SUBMIT', null, req.id, req.revision, null, jsonb_build_object(
    'nutrition', pg_temp.ea_nutrition('{"origin":{"kind":"SURVEY"},"questionnaireVersion":1,"activitySource":{"inherited":true},"injected":"x"}'),
    'training', pg_temp.ea_training('{"injected":"y"}'),
    'womensPerformance', '{"openApp":true}'::jsonb, 'origin', '{"kind":"GOAL_CHANGE"}'::jsonb, 'questionnaireVersion', 99, 'admin', true));
  outs := outs || out;
  after_req := pg_temp.ea_row(req.id);
  perform pg_temp.f0_record('A.7', 'Claves inyectadas (origen, versión, marcas, módulos no pedidos): se descartan; solo los campos conocidos',
    out like 'OK:%' and pg_temp.ea_keys(after_req.answers) = 'nutrition,training'
    and pg_temp.ea_keys(after_req.answers->'nutrition') = 'activityLevel,allergies,avoid,foods,goal,meals,schedule,trainingSessions'
    and pg_temp.ea_keys(after_req.answers->'training') = 'daysPerWeek,equipment,experience,limitations,sessionMinutes', left(out, 200));
  out := pg_temp.ea(ce, 'APPROVE', l, after_req.id, after_req.revision, null, null, 'Aprobada');
  select answers into js from private.nutrition_survey_answers where athlete_id = l order by revision desc limit 1;
  perform pg_temp.f0_record('A.7b', 'Al aprobar, la revisión nueva lleva el origen y la versión del servidor, sin claves inyectadas',
    out like 'OK:%' and js->'origin'->>'kind' = 'REASSESSMENT' and (js->'origin'->>'request')::uuid = after_req.id
    and (js->>'questionnaireVersion')::int = private.genesis_nutrition_questionnaire_version()
    and not js ? 'injected' and not js ? 'activitySource', js::text);

  -- A.8 Tamaño acotado: un módulo no pedido enorme se rechaza (no se procesa ni se guarda).
  n2 := pg_temp.f0_athlete(ce, 'ELITE', 'ea-n2'); n2u := pg_temp.f0_athlete_uid(n2); perform pg_temp.f0_seat(n2);
  req := pg_temp.ea_request(ce, n2, '["NUTRITION"]');
  out := pg_temp.ea(n2u, 'SUBMIT', null, req.id, req.revision, null, jsonb_build_object('nutrition', pg_temp.ea_nutrition(),
    'training', jsonb_build_object('limitations', repeat('x', 13000))));
  outs := outs || out;
  perform pg_temp.f0_expect('A.8', 'Carga de más de 12 000 caracteres: rechazada (ANSWERS_INVALID)', out, '^ERR:P0001:PROTOCOL_REASSESSMENT_ANSWERS_INVALID$');

  -- A.9 Números JSON donde la interfaz envía texto (comidas, sesiones): aceptados como antes.
  out := pg_temp.ea(n2u, 'SUBMIT', null, req.id, req.revision, null, jsonb_build_object('nutrition', pg_temp.ea_nutrition('{"meals":4,"trainingSessions":3}')));
  outs := outs || out;
  after_req := pg_temp.ea_row(req.id);
  perform pg_temp.f0_record('A.9', 'Comidas y sesiones como número JSON: aceptadas y guardadas tal cual (compatibilidad)',
    out like 'OK:%' and after_req.answers->'nutrition'->'meals' = '4'::jsonb and after_req.answers->'nutrition'->'trainingSessions' = '3'::jsonb, left(out, 200));

  -- A.10 El coach no puede enviar por el atleta; otra solicitud o revisión antigua: STALE.
  o := pg_temp.f0_athlete(ce, 'ELITE', 'ea-o'); ou := pg_temp.f0_athlete_uid(o); perform pg_temp.f0_seat(o);
  req := pg_temp.ea_request(ce, o, '["NUTRITION"]');
  out := pg_temp.ea(ce, 'SUBMIT', o, req.id, req.revision, null, jsonb_build_object('nutrition', pg_temp.ea_nutrition()));
  outs := outs || out;
  perform pg_temp.f0_expect('A.10', 'El coach no puede enviar las respuestas del atleta (42501)', out, '^ERR:42501:PROTOCOL_REASSESSMENT_SUBMIT_FORBIDDEN');
  out := pg_temp.ea(ou, 'SUBMIT', null, req.id, req.revision + 5, null, jsonb_build_object('nutrition', pg_temp.ea_nutrition()));
  outs := outs || out;
  perform pg_temp.f0_expect('A.10b', 'Revisión antigua o manipulada: STALE', out, '^ERR:P0001:PROTOCOL_REASSESSMENT_STALE$');
  out := pg_temp.ea(nu, 'SUBMIT', null, req.id, req.revision, null, jsonb_build_object('nutrition', pg_temp.ea_nutrition()));
  outs := outs || out;
  perform pg_temp.f0_expect('A.10c', 'Un atleta no puede enviar la solicitud de otro', out, '^ERR:P0001:PROTOCOL_REASSESSMENT_STALE$');

  -- A.11 Fila guardada por la versión anterior (con módulos no pedidos): se aprueba igual y no siembra entrenamiento.
  update private.protocol_reassessment_requests
    set answers = jsonb_build_object('nutrition', pg_temp.ea_nutrition(), 'training', '{"experience":"BEGINNER","daysPerWeek":"3","sessionMinutes":"60","equipment":"","limitations":""}'::jsonb),
        status = 'PENDING_COACH', revision = revision + 1, submitted_at = now()
    where id = req.id returning * into after_req;
  out := pg_temp.ea(ce, 'APPROVE', o, after_req.id, after_req.revision, null, null, 'Aprobada');
  js := pg_temp.ea_json(pg_temp.ea(ou, 'READ', null));
  perform pg_temp.f0_record('A.11', 'Fila anterior con módulos no pedidos: se aprueba; la precarga de entrenamiento no la usa (no se pidió)',
    out like 'OK:%' and js->'previous'->'training' = 'null'::jsonb
    and (select count(*) from private.nutrition_survey_answers where athlete_id = o and answers->'origin'->>'kind' = 'REASSESSMENT') = 1, left(out, 200));

  -- A.12 Base de entrenamiento: nunca lanza, ni llamada directamente ni plegada dentro de un CASE no tomado.
  begin
    perform pg_temp.f0_record('A.12', 'Base de entrenamiento con vacíos, texto, nulos o tipos raros: valores por defecto, sin excepción',
      private.genesis_protocol_training_base('{"training":{"daysPerWeek":"","sessionMinutes":""}}')->>'sessionsPerWeek' = '3'
      and private.genesis_protocol_training_base('{"training":{"daysPerWeek":"abc","sessionMinutes":"x","experience":"HACKER"}}')->>'sessionMinutes' = '60'
      and private.genesis_protocol_training_base('{"training":{"experience":"HACKER"}}')->>'experience' = 'BEGINNER'
      and private.genesis_protocol_training_base('{"nutrition":{"trainingSessions":""},"training":{"daysPerWeek":"6"}}')->>'sessionsPerWeek' = '6'
      and private.genesis_protocol_training_base('{}')->>'sessionsPerWeek' = '3'
      and private.genesis_protocol_training_base(null)->>'sessionMinutes' = '60');
  exception when others then
    perform pg_temp.f0_record('A.12', 'Base de entrenamiento con vacíos, texto, nulos o tipos raros: valores por defecto, sin excepción', false, sqlstate || ' ' || sqlerrm);
  end;
  create temp table ea_fold(scopes jsonb) on commit drop;
  insert into ea_fold values ('["NUTRITION"]');
  begin
    execute $q$select case when scopes ? 'TRAINING' then private.genesis_protocol_training_base('{"training":{"daysPerWeek":"","sessionMinutes":""}}'::jsonb) end from ea_fold$q$ into base;
    perform pg_temp.f0_record('A.12b', 'Reproducción de EV-15 (función IMMUTABLE en rama CASE no tomada con vacíos): ya no falla', base is null);
  exception when others then
    perform pg_temp.f0_record('A.12b', 'Reproducción de EV-15 (función IMMUTABLE en rama CASE no tomada con vacíos): ya no falla', false, sqlstate || ' ' || sqlerrm);
  end;
  perform pg_temp.f0_record('A.13', 'Ningún envío de esta suite terminó en 22P02 ni en un error sin código propio',
    not exists (select 1 from unnest(outs) o2 where o2 like 'ERR:%' and o2 !~ '^ERR:(P0001|42501):(PROTOCOL_REASSESSMENT|NUTRITION_SURVEY)_'),
    (select string_agg(o2, ' | ') from unnest(outs) o2 where o2 like 'ERR:%' and o2 !~ '^ERR:(P0001|42501):(PROTOCOL_REASSESSMENT|NUTRITION_SURVEY)_'));

  -- ===================================================================================== Q. versión del cuestionario
  -- Q.0 Atleta con respuesta completa (v2) y plan nutricional vigente.
  q := pg_temp.f0_athlete(ce, 'ELITE', 'ea-q'); qu := pg_temp.f0_athlete_uid(q); pq := pg_temp.f0_seat(q);
  perform pg_temp.ea_legacy(q, pg_temp.ea_nutrition() || '{"questionnaireVersion":2,"origin":{"kind":"SURVEY"}}');
  v1 := pg_temp.ea_selected_plan(ce, pq);
  select np.active_version_id, np.selection_revision into sel from public.athlete_nutrition_plans np where np.program_id = pq;
  before_md5 := pg_temp.ea_answers_md5(q);
  next_before := pg_temp.ea_next(ce, q);
  cnt := (select count(*) from public.system_notifications where recipient_id = qu);
  perform pg_temp.f0_record('Q.0', 'Fixture: respuesta completa v2, plan aprobado y seleccionado; nada falta',
    sel.active_version_id = v1 and next_before not in ('COMPLETE_MISSING', 'ERR')
    and pg_temp.ea_json(pg_temp.ea_survey(qu, 'READ', null, null))->'missing' = '[]'::jsonb, next_before);

  -- Q.1 Actualización cosmética: sube la versión del cuestionario sin ninguna pregunta nueva necesaria.
  orig_version := pg_catalog.pg_get_functiondef('private.genesis_nutrition_questionnaire_version()'::regprocedure);
  execute $q$create or replace function private.genesis_nutrition_questionnaire_version() returns integer language sql immutable set search_path = '' as $f$ select 3 $f$$q$;
  js := pg_temp.ea_json(pg_temp.ea_survey(qu, 'READ', null, null));
  select np.active_version_id, np.selection_revision into sel_after from public.athlete_nutrition_plans np where np.program_id = pq;
  perform pg_temp.f0_record('Q.1', 'Cosmético (versión 3 sin pregunta nueva): mismo siguiente paso, nada falta, la encuesta no se reabre',
    pg_temp.ea_next(ce, q) = next_before and (js->>'questionnaireVersion')::int = 3 and js->'missing' = '[]'::jsonb
    and (js->>'pending')::boolean = false, js::text);
  perform pg_temp.f0_record('Q.1b', 'Cosmético: ninguna solicitud ni aviso; respuestas y plan vigente intactos',
    not exists (select 1 from private.protocol_reassessment_requests where athlete_id = q)
    and (select count(*) from public.system_notifications where recipient_id = qu) = cnt
    and pg_temp.ea_answers_md5(q) = before_md5 and sel_after.active_version_id = sel.active_version_id
    and sel_after.selection_revision = sel.selection_revision);
  out := pg_temp.ea_survey(qu, 'COMPLETE_MISSING', null, 1, '{"activityLevel":"LIGHT"}');
  outs := outs || out;
  perform pg_temp.f0_expect('Q.1c', 'Cosmético: «completar lo que falta» no tiene nada que pedir', out, '^ERR:P0001:NUTRITION_SURVEY_NOTHING_MISSING$');

  -- Q.2 Pregunta nueva necesaria (simulada: horas de sueño obligatorias en la versión 3).
  orig_missing := pg_catalog.pg_get_functiondef('private.genesis_nutrition_answers_missing(jsonb)'::regprocedure);
  new_missing := replace(orig_missing, $r$then 'trainingSessions' end$r$,
    $r$then 'trainingSessions' end,
    case when coalesce(p_answers->>'sleepHours', '') !~ '^([4-9]|1[0-2])$' then 'sleepHours' end$r$);
  if new_missing = orig_missing then raise exception 'fixture: no se pudo simular la pregunta nueva'; end if;
  execute new_missing;
  js := pg_temp.ea_json(pg_temp.ea(qu, 'READ', null));
  select np.active_version_id, np.selection_revision into sel_after from public.athlete_nutrition_plans np where np.program_id = pq;
  perform pg_temp.f0_record('Q.2', 'Pregunta nueva necesaria: siguiente paso COMPLETE_MISSING y falta SOLO el dato nuevo',
    js->'evaluation'->>'nextStep' = 'COMPLETE_MISSING' and js->'evaluation'->'survey'->'missing' = '["sleepHours"]'::jsonb, js->>'evaluation');
  perform pg_temp.f0_record('Q.2b', 'Pregunta nueva: no se abre solicitud ni se envía aviso por sí sola; respuestas y plan intactos',
    not exists (select 1 from private.protocol_reassessment_requests where athlete_id = q)
    and (select count(*) from public.system_notifications where recipient_id = qu) = cnt
    and pg_temp.ea_answers_md5(q) = before_md5 and sel_after.active_version_id = sel.active_version_id
    and sel_after.selection_revision = sel.selection_revision);
  rev := (select revision from private.nutrition_survey_requests where athlete_id = q);
  ok_all := true;
  for rec in select * from (values
      ('Q.2c', qu, rev, '{"foods":"otra cosa","sleepHours":"8"}'::jsonb, '^ERR:P0001:NUTRITION_SURVEY_INVALID$', 'Aportar un dato que no falta (reescribir otra respuesta): rechazado'),
      ('Q.2d', qu, rev, '{}'::jsonb, '^ERR:P0001:NUTRITION_SURVEY_INVALID$', 'Sin datos: rechazado'),
      ('Q.2e', qu, rev, '{"sleepHours":"99"}'::jsonb, '^ERR:P0001:NUTRITION_SURVEY_INVALID$', 'Valor fuera de la regla del cuestionario: rechazado'),
      ('Q.2f', qu, rev, '{"sleepHours":{"h":8}}'::jsonb, '^ERR:P0001:NUTRITION_SURVEY_INVALID$', 'Valor no escalar: rechazado'),
      ('Q.2g', qu, rev - 1, '{"sleepHours":"8"}'::jsonb, '^ERR:P0001:NUTRITION_SURVEY_STALE$', 'Revisión antigua: STALE'),
      ('Q.2h', ce, rev, '{"sleepHours":"8"}'::jsonb, '^ERR:42501:NUTRITION_SURVEY_OWNER_REQUIRED$', 'El coach no completa por el atleta (42501)')
    ) v(id, who, r, payload, pattern, label) loop
    out := pg_temp.ea_survey(rec.who, 'COMPLETE_MISSING', case when rec.who = ce then q end, rec.r, rec.payload);
    outs := outs || out;
    perform pg_temp.f0_expect(rec.id, rec.label, out, rec.pattern);
  end loop;
  perform pg_temp.f0_record('Q.2i', 'Tras los rechazos nada cambió', pg_temp.ea_answers_md5(q) = before_md5);

  -- Q.3 El atleta aporta solo el dato nuevo.
  rev1_md5 := (select md5(answers::text) from private.nutrition_survey_answers where athlete_id = q and revision = rev);
  select answers into prev from private.nutrition_survey_answers where athlete_id = q and revision = rev;
  out := pg_temp.ea_survey(qu, 'COMPLETE_MISSING', null, rev, '{"sleepHours":8}');
  select answers into js from private.nutrition_survey_answers where athlete_id = q and revision = rev + 1;
  perform pg_temp.f0_record('Q.3', 'Completar lo que falta: nueva revisión con el dato nuevo, origen MISSING_UPDATE y versión vigente',
    out like 'OK:%' and js->>'sleepHours' = '8' and js->'origin'->>'kind' = 'MISSING_UPDATE'
    and (js->'origin'->>'fromRevision')::int = rev and js->'origin'->'fields' = '["sleepHours"]'::jsonb
    and (js->>'questionnaireVersion')::int = 3, coalesce(js::text, left(out, 300)));
  perform pg_temp.f0_record('Q.3b', 'El resto de respuestas se conserva tal cual y la revisión anterior no cambia',
    (js - 'sleepHours' - 'origin' - 'questionnaireVersion') = (prev - 'origin' - 'questionnaireVersion')
    and (select md5(answers::text) from private.nutrition_survey_answers where athlete_id = q and revision = rev) = rev1_md5);
  select np.active_version_id, np.selection_revision into sel_after from public.athlete_nutrition_plans np where np.program_id = pq;
  perform pg_temp.f0_record('Q.3c', 'Plan vigente intacto (misma versión y revisión de selección); sin solicitudes ni avisos al atleta',
    sel_after.active_version_id = sel.active_version_id and sel_after.selection_revision = sel.selection_revision
    and not exists (select 1 from private.protocol_reassessment_requests where athlete_id = q)
    and (select count(*) from public.system_notifications where recipient_id = qu) = cnt);
  perform pg_temp.f0_record('Q.3d', 'La revisión nueva sigue el camino normal: su tarea de propuesta existe y el siguiente paso ya no es COMPLETE_MISSING',
    exists (select 1 from private.nutrition_proposals where athlete_id = q and survey_revision = rev + 1)
    and pg_temp.ea_next(ce, q) <> 'COMPLETE_MISSING', pg_temp.ea_next(ce, q));

  execute orig_missing;
  execute orig_version;
  perform pg_temp.f0_record('Q.4', 'Fixture restaurado: definiciones originales del cuestionario (huella exacta)',
    md5(pg_catalog.pg_get_functiondef('private.genesis_nutrition_answers_missing(jsonb)'::regprocedure)) = md5(orig_missing)
    and md5(pg_catalog.pg_get_functiondef('private.genesis_nutrition_questionnaire_version()'::regprocedure)) = md5(orig_version)
    and private.genesis_nutrition_questionnaire_version() = 2);

  -- Q.5 Caso real (cuestionario v1 sin actividad, añadida en F2): el mismo camino universal pide solo esos dos datos.
  x := pg_temp.f0_athlete(ce, 'ELITE', 'ea-x'); xu := pg_temp.f0_athlete_uid(x); perform pg_temp.f0_seat(x);
  perform pg_temp.ea_legacy(x, pg_temp.ea_nutrition() - 'activityLevel' - 'trainingSessions');
  rev1_md5 := (select md5(answers::text) from private.nutrition_survey_answers where athlete_id = x and revision = 1);
  js := pg_temp.ea_json(pg_temp.ea_survey(xu, 'READ', null, null));
  perform pg_temp.f0_record('Q.5', 'v1: faltan exactamente actividad y sesiones', js->'missing' = '["activityLevel","trainingSessions"]'::jsonb, js->>'missing');
  out := pg_temp.ea_survey(xu, 'COMPLETE_MISSING', null, 1, '{"activityLevel":"LIGHT"}');
  outs := outs || out;
  perform pg_temp.f0_expect('Q.5b', 'Aportar solo una parte de lo que falta: rechazado (la revisión debe quedar completa)', out, '^ERR:P0001:NUTRITION_SURVEY_INVALID$');
  out := pg_temp.ea_survey(xu, 'COMPLETE_MISSING', null, 1, '{"activityLevel":"LIGHT","trainingSessions":2}');
  select answers into js from private.nutrition_survey_answers where athlete_id = x and revision = 2;
  perform pg_temp.f0_record('Q.5c', 'v1 completada: revisión 2 MISSING_UPDATE v2 con el resto intacto; revisión 1 sin cambios; siguiente paso PREPARE_PROPOSAL',
    out like 'OK:%' and js->'origin'->>'kind' = 'MISSING_UPDATE' and (js->>'questionnaireVersion')::int = 2
    and js->>'trainingSessions' = '2' and js->>'foods' = 'pollo, arroz, avena'
    and (select md5(answers::text) from private.nutrition_survey_answers where athlete_id = x and revision = 1) = rev1_md5
    and pg_temp.ea_next(ce, x) = 'PREPARE_PROPOSAL', coalesce(js::text, left(out, 300)));

  -- Q.6 Canal único: con reevaluación nutricional o cambio de objetivo abiertos, o la encuesta reabierta, no se completa aquí.
  u := pg_temp.f0_athlete(ce, 'ELITE', 'ea-u'); uu := pg_temp.f0_athlete_uid(u); perform pg_temp.f0_seat(u);
  perform pg_temp.ea_legacy(u, pg_temp.ea_nutrition() - 'activityLevel' - 'trainingSessions');
  req := pg_temp.ea_request(ce, u, '["NUTRITION"]');
  out := pg_temp.ea_survey(uu, 'COMPLETE_MISSING', null, 1, '{"activityLevel":"LIGHT","trainingSessions":"2"}');
  outs := outs || out;
  perform pg_temp.f0_expect('Q.6', 'Con reevaluación nutricional abierta: se responde por ella (REASSESSMENT_OPEN)', out, '^ERR:P0001:NUTRITION_SURVEY_REASSESSMENT_OPEN$');
  perform pg_temp.ea(ce, 'CANCEL', u, req.id, req.revision, null, null, 'Cancelada para la prueba');
  out := pg_temp.f0_as(ce, format('select public.genesis_goal_change(%L::uuid, ''REQUEST'', null, null, null, ''Revisar objetivo'')::text', u));
  if out not like 'OK:%' then raise exception 'fixture cambio de objetivo: %', out; end if;
  out := pg_temp.ea_survey(uu, 'COMPLETE_MISSING', null, 1, '{"activityLevel":"LIGHT","trainingSessions":"2"}');
  outs := outs || out;
  perform pg_temp.f0_expect('Q.6b', 'Con cambio de objetivo abierto: rechazado (GOAL_CHANGE_OPEN)', out, '^ERR:P0001:NUTRITION_SURVEY_GOAL_CHANGE_OPEN$');
  update private.athlete_goal_changes set status = 'CANCELLED' where athlete_id = u and status in ('PENDING_ATHLETE','PENDING_COACH');
  perform pg_temp.ea_survey(ce, 'RESET', u, 1);
  out := pg_temp.ea_survey(uu, 'COMPLETE_MISSING', null, 2, '{"activityLevel":"LIGHT","trainingSessions":"2"}');
  outs := outs || out;
  perform pg_temp.f0_expect('Q.6c', 'Con la encuesta reabierta por el coach: se responde completa (STALE aquí)', out, '^ERR:P0001:NUTRITION_SURVEY_STALE$');

  -- Q.7 UPDATE_ACTIVITY (interfaz anterior y cambio de actividad heredada): sigue igual y ahora registra la versión.
  h := pg_temp.f0_athlete(ce, 'ELITE', 'ea-h'); hu := pg_temp.f0_athlete_uid(h); perform pg_temp.f0_seat(h);
  perform pg_temp.ea_legacy(h, pg_temp.ea_nutrition() - 'activityLevel' - 'trainingSessions');
  out := pg_temp.ea_survey(hu, 'UPDATE_ACTIVITY', null, 1, '{"activityLevel":"LIGHT","trainingSessions":"2"}');
  select answers into js from private.nutrition_survey_answers where athlete_id = h and revision = 2;
  perform pg_temp.f0_record('Q.7', 'UPDATE_ACTIVITY: revisión ACTIVITY_UPDATE con el resto intacto y, completa, con la versión vigente',
    out like 'OK:%' and js->'origin'->>'kind' = 'ACTIVITY_UPDATE' and (js->>'questionnaireVersion')::int = 2
    and js->>'activityLevel' = 'LIGHT' and js->>'foods' = 'pollo, arroz, avena', coalesce(js::text, left(out, 300)));

  -- Q.8 Actividad heredada: si lo que falta es otro dato, la marca de herencia se conserva (no se presenta como propia).
  k := pg_temp.f0_athlete(ce, 'ELITE', 'ea-k'); ku := pg_temp.f0_athlete_uid(k); perform pg_temp.f0_seat(k);
  perform pg_temp.ea_legacy(k, (pg_temp.ea_nutrition() - 'schedule') || '{"activitySource":{"revision":1,"inherited":true}}');
  out := pg_temp.ea_survey(ku, 'COMPLETE_MISSING', null, 1, '{"schedule":"Tardes"}');
  select answers into js from private.nutrition_survey_answers where athlete_id = k and revision = 2;
  perform pg_temp.f0_record('Q.8', 'Falta otro dato: se aporta solo ese y la actividad heredada conserva su marca',
    out like 'OK:%' and js->>'schedule' = 'Tardes' and js->'activitySource'->>'inherited' = 'true' and js->'origin'->'fields' = '["schedule"]'::jsonb,
    coalesce(js::text, left(out, 300)));

  perform pg_temp.f0_record('Q.9', 'Ningún rechazo del cuestionario terminó en una excepción sin código propio',
    not exists (select 1 from unnest(outs) o2 where o2 like 'ERR:%' and o2 !~ '^ERR:(P0001|42501):(PROTOCOL_REASSESSMENT|NUTRITION_SURVEY)_'),
    (select string_agg(o2, ' | ') from unnest(outs) o2 where o2 like 'ERR:%' and o2 !~ '^ERR:(P0001|42501):(PROTOCOL_REASSESSMENT|NUTRITION_SURVEY)_'));
end
$suite$;
