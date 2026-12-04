-- GENESIS OS — Contrato de respuestas de la evaluación (EVAL.5, 4 dic 2026). Requiere EVAL (20261204230000).
-- Universal: ningún atleta, nombre ni ID especial. Solo funciones: NINGUNA tabla ni fila existente cambia.
--
-- 1. EV-15 en el servidor. La reevaluación guardaba la carga completa del formulario y calculaba la base de entrenamiento
--    con conversiones a integer sin proteger: un módulo NO solicitado con valores vacíos ('') hacía fallar el envío con 22P02
--    (private.genesis_protocol_training_base es IMMUTABLE y Postgres la evalúa por adelantado aunque esté en una rama CASE
--    no tomada). Ahora:
--    - private.genesis_reassessment_answers(scopes, answers, gender): valida cada módulo SOLICITADO (tipos, formatos y
--      longitudes) y devuelve solo esos módulos con sus campos conocidos. Lo no solicitado o desconocido se descarta.
--    - public.genesis_protocol_reevaluation (SUBMIT): guarda solo lo validado y calcula la base de entrenamiento solo con
--      entrenamiento solicitado. Errores accionables de siempre (…_NUTRITION_INVALID, …_TRAINING_INVALID, …), nunca 22P02.
--    - private.genesis_protocol_training_base: conversión protegida (nunca lanza por un valor mal formado).
--    Compatibilidad: la interfaz anterior envía todos los módulos con valores por defecto; sigue funcionando y ahora solo se
--    guarda lo solicitado. Las filas ya guardadas no cambian.
-- 2. Versión del cuestionario frente a revisión de respuestas (universal). public.genesis_nutrition_survey:
--    - nueva acción COMPLETE_MISSING: si el cuestionario vigente necesita datos que la última respuesta no tiene, el atleta
--      aporta SOLO esos datos (los decide private.genesis_nutrition_answers_missing). Nueva revisión con el resto de respuestas,
--      origen MISSING_UPDATE (revisión de partida y campos) y versión vigente. Sin datos que falten no hay nada que pedir
--      (NUTRITION_SURVEY_NOTHING_MISSING): una actualización cosmética no pide evaluación. Respeta el canal único (rechaza con
--      reevaluación nutricional o cambio de objetivo abiertos). No toca propuestas, versiones ni el plan seleccionado.
--    - UPDATE_ACTIVITY: igual que antes y, además, registra la versión del cuestionario cuando la revisión queda completa.
--
-- Qué NO cambia: tablas, filas, respuestas y solicitudes ya guardadas, planes, permisos, banderas, motor nutricional,
-- F0–F4, D13, PUSH-ST ni las demás funciones de EVAL. Reversión exacta:
-- supabase/rollbacks/20261204234500_genesis_evaluation_answers_contract.revert.sql (conserva las filas creadas).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
declare
  fp text;
begin
  if to_regprocedure('private.genesis_reassessment_answers(jsonb,jsonb,text)') is not null then
    raise exception 'GENESIS_EVAL_ANSWERS_ALREADY_APPLIED';
  end if;
  if to_regprocedure('private.genesis_evaluation_summary(uuid)') is null
     or to_regprocedure('private.genesis_nutrition_answers_missing(jsonb)') is null
     or to_regprocedure('private.genesis_nutrition_questionnaire_version()') is null then
    raise exception 'GENESIS_EVAL_ANSWERS_REQUIRES_EVAL';
  end if;
  -- Huella exacta de las definiciones que se sustituyen (EVAL y base de entrenamiento; idéntica en Docker, revisión y, para la
  -- base de entrenamiento, producción el 4 dic 2026).
  select string_agg(md5(replace(pg_catalog.pg_get_functiondef(f::regprocedure), chr(13), '')), ',' order by o)
    from unnest(array[
      'private.genesis_protocol_training_base(jsonb)',
      'public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)',
      'public.genesis_nutrition_survey(uuid,text,integer,jsonb)'
    ]) with ordinality as t(f, o) into fp;
  if fp is distinct from '44706accf1a62a81b7e9baab524f1943,dc856df0307084c80660cdb720b47d75,813b66152fd457df4194a66fff385349' then
    raise exception 'GENESIS_EVAL_ANSWERS_BASELINE_MISMATCH %', fp;
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ respuestas por módulo
create function private.genesis_reassessment_answers(p_scopes jsonb, p_answers jsonb, p_gender text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  n jsonb;
  t jsonb;
  w jsonb;
  clean jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(p_answers) is distinct from 'object' or length(p_answers::text) > 12000 then
    raise exception 'PROTOCOL_REASSESSMENT_ANSWERS_INVALID';
  end if;
  if jsonb_typeof(p_scopes) is distinct from 'array' or jsonb_array_length(p_scopes) = 0 then
    raise exception 'PROTOCOL_REASSESSMENT_SCOPES_INVALID';
  end if;
  if p_scopes ? 'NUTRITION' then
    n := p_answers->'nutrition';
    if jsonb_typeof(n) is distinct from 'object'
      or coalesce(jsonb_typeof(n->'goal'), '') <> 'string' or length(trim(n->>'goal')) not between 1 and 250
      or coalesce(jsonb_typeof(n->'foods'), '') <> 'string' or length(trim(n->>'foods')) not between 1 and 2000
      or coalesce(jsonb_typeof(n->'allergies'), '') <> 'string' or length(n->>'allergies') > 1000
      or coalesce(jsonb_typeof(n->'avoid'), '') <> 'string' or length(n->>'avoid') > 1000
      or coalesce(jsonb_typeof(n->'schedule'), '') <> 'string' or length(n->>'schedule') > 1000
      or coalesce(jsonb_typeof(n->'meals'), '') not in ('string','number') or (n->>'meals') not in ('2','3','4','5','6')
      or coalesce(jsonb_typeof(n->'activityLevel'), '') <> 'string'
      or (n->>'activityLevel') not in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH')
      or coalesce(jsonb_typeof(n->'trainingSessions'), '') not in ('string','number')
      or (n->>'trainingSessions') !~ '^(0|[1-9]|1[0-4])$'
    then raise exception 'PROTOCOL_REASSESSMENT_NUTRITION_INVALID'; end if;
    clean := clean || jsonb_build_object('nutrition', jsonb_build_object(
      'goal', n->'goal', 'foods', n->'foods', 'allergies', n->'allergies', 'avoid', n->'avoid', 'schedule', n->'schedule',
      'meals', n->'meals', 'activityLevel', n->'activityLevel', 'trainingSessions', n->'trainingSessions'));
  end if;
  if p_scopes ? 'TRAINING' then
    t := p_answers->'training';
    if jsonb_typeof(t) is distinct from 'object'
      or coalesce(jsonb_typeof(t->'experience'), '') <> 'string' or (t->>'experience') not in ('BEGINNER','INTERMEDIATE','ADVANCED')
      or coalesce(jsonb_typeof(t->'daysPerWeek'), '') not in ('string','number') or (t->>'daysPerWeek') !~ '^[1-7]$'
      or coalesce(jsonb_typeof(t->'sessionMinutes'), '') not in ('string','number')
      or (t->>'sessionMinutes') !~ '^(20|[3-9][0-9]|1[0-7][0-9]|180)$'
      or coalesce(jsonb_typeof(t->'equipment'), '') <> 'string' or length(trim(t->>'equipment')) not between 1 and 1000
      or coalesce(jsonb_typeof(t->'limitations'), '') <> 'string' or length(t->>'limitations') > 2000
    then raise exception 'PROTOCOL_REASSESSMENT_TRAINING_INVALID'; end if;
    clean := clean || jsonb_build_object('training', jsonb_build_object(
      'experience', t->'experience', 'daysPerWeek', t->'daysPerWeek', 'sessionMinutes', t->'sessionMinutes',
      'equipment', t->'equipment', 'limitations', t->'limitations'));
  end if;
  if p_scopes ? 'WOMENS_PERFORMANCE' then
    w := p_answers->'womensPerformance';
    if coalesce(p_gender, '') <> 'Femenino' or jsonb_typeof(w) is distinct from 'object'
      or coalesce(jsonb_typeof(w->'openApp'), '') <> 'boolean'
    then raise exception 'PROTOCOL_REASSESSMENT_WOMENS_INVALID'; end if;
    clean := clean || jsonb_build_object('womensPerformance', jsonb_build_object('openApp', w->'openApp'));
  end if;
  return clean;
end;
$$;

comment on function private.genesis_reassessment_answers(jsonb, jsonb, text) is
  'EVAL.5: valida los módulos solicitados y devuelve SOLO esos módulos con sus campos conocidos (lo no solicitado se descarta).';

-- ------------------------------------------------------------------------------------------------ base de entrenamiento
create or replace function private.genesis_protocol_training_base(p_answers jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  -- EVAL.5 (EV-15): conversión protegida. Solo llega a integer un texto que ya cumple el formato (regexp_match devuelve
  -- NULL si no); si no, se usa el valor por defecto. Ninguna entrada, ni el plegado anticipado de esta función IMMUTABLE
  -- dentro de un CASE, puede provocar 22P02.
  sessions integer := coalesce(
    (pg_catalog.regexp_match(coalesce(p_answers->'nutrition'->>'trainingSessions', ''), '^(0|[1-9]|1[0-4])$'))[1]::integer,
    (pg_catalog.regexp_match(coalesce(p_answers->'training'->>'daysPerWeek', ''), '^([1-7])$'))[1]::integer,
    3);
  minutes integer := coalesce(
    (pg_catalog.regexp_match(coalesce(p_answers->'training'->>'sessionMinutes', ''), '^(20|[3-9][0-9]|1[0-7][0-9]|180)$'))[1]::integer,
    60);
  level text := case when p_answers->'training'->>'experience' in ('BEGINNER','INTERMEDIATE','ADVANCED')
    then p_answers->'training'->>'experience' else 'BEGINNER' end;
  goal text := coalesce(nullif(trim(p_answers->'nutrition'->>'goal'), ''), 'Sin definir');
begin
  return jsonb_build_object(
    'sessionsPerWeek', sessions,
    'sessionMinutes', minutes,
    'experience', level,
    'goalDeclared', goal,
    'suggestedSplit', case
      when sessions <= 2 then 'Cuerpo completo'
      when sessions = 3 then 'Cuerpo completo A/B'
      when sessions = 4 then 'Torso / pierna'
      else 'Superior / inferior con día accesorio'
    end,
    'exerciseLibraryPrompt', 'Usa la biblioteca de ejercicios para elegir movimientos compatibles con la experiencia, equipamiento, limitaciones y objetivo declarados.',
    'safetyNote', 'Base editable: el coach debe validar técnica, tolerancia, limitaciones y progresión antes de aprobar una rutina.'
  );
end;
$$;

-- ------------------------------------------------------------------------------------------------ reevaluación
create or replace function public.genesis_protocol_reevaluation(
  p_athlete uuid default null,
  p_action text default 'READ',
  p_request uuid default null,
  p_revision integer default null,
  p_scopes jsonb default null,
  p_answers jsonb default null,
  p_note text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.athletes_profile;
  r private.protocol_reassessment_requests;
  own boolean;
  coach boolean;
  role text;
  coach_user uuid;
  requested_scopes jsonb;
  survey_revision integer;
  profile_snapshot jsonb;
  previous_nutrition record;
  previous_training record;
  clean jsonb;
  base jsonb;
  request_title constant text := 'Actualiza tu evaluación';
  request_message constant text := 'Tu entrenador solicita actualizar tu evaluación. Revisa tus objetivos, actividad y preferencias para preparar una propuesta adaptada a tu situación actual. Tu historial y tu plan vigente se conservarán.';
begin
  select u.role::text into role
    from public.users_master u
    where u.id = auth.uid() and u.account_status::text = 'ACTIVE';
  if role is null then raise exception 'PROTOCOL_REASSESSMENT_SESSION_REQUIRED' using errcode = '42501'; end if;

  select * into a from public.athletes_profile
    where (p_athlete is null and user_id = auth.uid()) or id = p_athlete
    for update;
  if a.id is null then raise exception 'PROTOCOL_REASSESSMENT_FORBIDDEN' using errcode = '42501'; end if;

  own := role = 'ATHLETE' and a.user_id = auth.uid();
  coach := role = 'COACH' and private.is_assigned_coach(a.id);
  if not (own or coach) then raise exception 'PROTOCOL_REASSESSMENT_FORBIDDEN' using errcode = '42501'; end if;

  profile_snapshot := jsonb_build_object(
    'goal', a.goal, 'age', a.age, 'weight', a.weight, 'height', a.height,
    'gender', a.gender, 'injuries', coalesce(a.injuries, ''),
    'routineStatus', a.routine_status, 'onboarded', a.is_onboarded
  );
  select user_id into coach_user from public.coaches_profile where id = a.coach_id;

  if p_action = 'REQUEST' then
    if not coach or not coalesce(a.is_onboarded, false) then
      raise exception 'PROTOCOL_REASSESSMENT_COACH_REQUIRED' using errcode = '42501';
    end if;
    if p_note is null or length(trim(p_note)) not between 1 and 1000 then
      raise exception 'PROTOCOL_REASSESSMENT_NOTE_REQUIRED';
    end if;
    requested_scopes := private.genesis_reassessment_scopes(p_scopes);
    if exists (
      select 1 from private.protocol_reassessment_requests
      where athlete_id = a.id and status in ('PENDING_ATHLETE','PENDING_COACH')
    ) then raise exception 'PROTOCOL_REASSESSMENT_ALREADY_OPEN'; end if;
    if requested_scopes ? 'NUTRITION' and exists (
      select 1 from private.athlete_goal_changes
      where athlete_id = a.id and status in ('PENDING_ATHLETE','PENDING_COACH')
    ) then raise exception 'PROTOCOL_REASSESSMENT_GOAL_CHANGE_OPEN'; end if;

    insert into private.protocol_reassessment_requests(athlete_id, coach_id, scopes, before_profile, request_note)
      values(a.id, a.coach_id, requested_scopes, profile_snapshot, trim(p_note))
      returning * into r;
    perform private.genesis_profile_notification(
      a.user_id, 'PROTOCOL_REASSESSMENT_REQUEST', 'ATHLETE', a.id, request_title, request_message);

  elsif p_action <> 'READ' then
    select * into r from private.protocol_reassessment_requests
      where id = p_request and athlete_id = a.id
      for update;
    if r.id is null or r.revision is distinct from p_revision then
      raise exception 'PROTOCOL_REASSESSMENT_STALE';
    end if;

    if p_action = 'REPLACE' then
      -- Reemplazo: solo mientras el atleta no haya respondido. Si ya respondió, el coach decide primero (aprobar, no aprobar
      -- o cancelar) para no descartar respuestas en silencio.
      if not coach or not coalesce(a.is_onboarded, false) then
        raise exception 'PROTOCOL_REASSESSMENT_COACH_REQUIRED' using errcode = '42501';
      end if;
      if r.status <> 'PENDING_ATHLETE' then
        raise exception 'PROTOCOL_REASSESSMENT_REPLACE_FORBIDDEN';
      end if;
      if p_note is null or length(trim(p_note)) not between 1 and 1000 then
        raise exception 'PROTOCOL_REASSESSMENT_NOTE_REQUIRED';
      end if;
      requested_scopes := private.genesis_reassessment_scopes(p_scopes);
      if requested_scopes ? 'NUTRITION' and exists (
        select 1 from private.athlete_goal_changes
        where athlete_id = a.id and status in ('PENDING_ATHLETE','PENDING_COACH')
      ) then raise exception 'PROTOCOL_REASSESSMENT_GOAL_CHANGE_OPEN'; end if;
      update private.protocol_reassessment_requests
        set status = 'CANCELLED', revision = revision + 1, reviewed_at = now(),
            review_note = 'Reemplazada por una nueva solicitud del coach.'
        where id = r.id;
      insert into private.protocol_reassessment_requests(athlete_id, coach_id, scopes, before_profile, request_note)
        values(a.id, a.coach_id, requested_scopes, profile_snapshot, trim(p_note))
        returning * into r;
      perform private.genesis_profile_notification(
        a.user_id, 'PROTOCOL_REASSESSMENT_REQUEST', 'ATHLETE', a.id, request_title, request_message);

    elsif p_action = 'SUBMIT' then
      if not own or r.status <> 'PENDING_ATHLETE' then
        raise exception 'PROTOCOL_REASSESSMENT_SUBMIT_FORBIDDEN' using errcode = '42501';
      end if;
      -- EVAL.5 (EV-15): se validan y se guardan SOLO los módulos solicitados, con sus campos conocidos. Lo no solicitado
      -- (por ejemplo, los valores por defecto de entrenamiento que envía la interfaz anterior, o módulos vacíos) se descarta
      -- sin error y sin guardarse. La base de entrenamiento se calcula solo con entrenamiento solicitado.
      clean := private.genesis_reassessment_answers(r.scopes, p_answers, a.gender);
      base := null;
      if r.scopes ? 'TRAINING' then
        base := private.genesis_protocol_training_base(clean);
      end if;
      update private.protocol_reassessment_requests
        set answers = clean,
            training_base = base,
            status = 'PENDING_COACH', revision = revision + 1, submitted_at = now()
        where id = r.id
        returning * into r;
      perform private.genesis_profile_notification(
        coach_user, 'PROTOCOL_REASSESSMENT_REVIEW', 'ATHLETE', a.id,
        'Evaluación lista para revisar',
        'El atleta completó la actualización de evaluación. Revisa las bases antes de preparar sus planes.'
      );

    elsif p_action in ('APPROVE','REJECT','CANCEL') then
      if not coach then raise exception 'PROTOCOL_REASSESSMENT_COACH_REQUIRED' using errcode = '42501'; end if;
      if (p_action = 'CANCEL' and r.status not in ('PENDING_ATHLETE','PENDING_COACH'))
         or (p_action <> 'CANCEL' and r.status <> 'PENDING_COACH') then
        raise exception 'PROTOCOL_REASSESSMENT_STALE';
      end if;
      if p_note is null or length(trim(p_note)) not between 1 and 2000 then
        raise exception 'PROTOCOL_REASSESSMENT_NOTE_REQUIRED';
      end if;
      if p_action = 'APPROVE' then
        if r.coach_id is distinct from a.coach_id then
          raise exception 'PROTOCOL_REASSESSMENT_ASSIGNMENT_CHANGED';
        end if;
        -- Publish a new nutrition-survey version only after the coach validates it.
        -- This preserves every prior answer and never replaces a selected plan.
        if r.scopes ? 'NUTRITION' then
          insert into private.nutrition_survey_requests(athlete_id) values(a.id) on conflict do nothing;
          select revision + 1 into survey_revision
            from private.nutrition_survey_requests where athlete_id = a.id for update;
          insert into private.nutrition_survey_answers(athlete_id, revision, answers)
            values(a.id, survey_revision,
              ((r.answers->'nutrition') - 'activitySource' - 'origin' - 'questionnaireVersion')
              || jsonb_build_object('questionnaireVersion', private.genesis_nutrition_questionnaire_version(),
                   'origin', jsonb_build_object('kind', 'REASSESSMENT', 'request', r.id)));
          update private.nutrition_survey_requests
            set revision = survey_revision, pending = false, requested_at = now()
            where athlete_id = a.id;
          perform private.genesis_profile_notification(
            coach_user, 'NUTRITION_BASE_READY', 'ATHLETE', a.id,
            'Base nutricional lista',
            'La reevaluación aprobada ya puede convertirse en una propuesta semanal editable en la ficha del atleta.'
          );
        end if;
      end if;
      update private.protocol_reassessment_requests
        set status = case p_action when 'APPROVE' then 'APPROVED' when 'REJECT' then 'REJECTED' else 'CANCELLED' end,
            revision = revision + 1, review_note = trim(p_note), reviewed_at = now()
        where id = r.id
        returning * into r;
      perform private.genesis_profile_notification(
        a.user_id,
        case when p_action = 'APPROVE' then 'PROTOCOL_REASSESSMENT_APPROVED' else 'PROTOCOL_REASSESSMENT_UPDATED' end,
        'ATHLETE', a.id,
        'Reevaluación actualizada',
        case when p_action = 'APPROVE'
          then 'Tu entrenador aprobó la reevaluación. Consulta tus indicaciones y, si corresponde, continúa en Women’s Performance.'
          else 'Tu entrenador actualizó la solicitud de reevaluación. Consulta sus indicaciones en tu panel.' end
      );
    else
      raise exception 'PROTOCOL_REASSESSMENT_ACTION_INVALID';
    end if;
  end if;

  -- Respuestas reutilizables para precargar (nunca se reenvían solas: el atleta las revisa y envía).
  select s.revision, s.answered_at, s.answers into previous_nutrition
    from private.nutrition_survey_answers s where s.athlete_id = a.id order by s.revision desc limit 1;
  select q.id, q.reviewed_at, q.answers->'training' as training into previous_training
    from private.protocol_reassessment_requests q
    where q.athlete_id = a.id and q.status = 'APPROVED' and q.scopes ? 'TRAINING' and jsonb_typeof(q.answers->'training') = 'object'
    order by q.reviewed_at desc nulls last, q.requested_at desc limit 1;

  select * into r from private.protocol_reassessment_requests
    where athlete_id = a.id order by requested_at desc, id desc limit 1;
  return jsonb_build_object(
    'profile', profile_snapshot,
    'request', case when r.id is null then null else to_jsonb(r) end,
    'history', coalesce((
      select jsonb_agg(x) from (
        select id, status, scopes, requested_at, submitted_at, reviewed_at, request_note, review_note
        from private.protocol_reassessment_requests
        where athlete_id = a.id
        order by requested_at desc, id desc limit 10
      ) x
    ), '[]'::jsonb),
    'evaluation', private.genesis_evaluation_summary(a.id),
    'previous', jsonb_build_object(
      'nutrition', case when previous_nutrition.revision is null then null else jsonb_build_object(
        'revision', previous_nutrition.revision, 'answeredAt', previous_nutrition.answered_at,
        'answers', jsonb_strip_nulls(jsonb_build_object(
          'goal', previous_nutrition.answers->'goal', 'foods', previous_nutrition.answers->'foods',
          'allergies', previous_nutrition.answers->'allergies', 'avoid', previous_nutrition.answers->'avoid',
          'schedule', previous_nutrition.answers->'schedule', 'meals', previous_nutrition.answers->'meals',
          'activityLevel', previous_nutrition.answers->'activityLevel', 'trainingSessions', previous_nutrition.answers->'trainingSessions'))) end,
      'training', case when previous_training.id is null then null else jsonb_build_object(
        'reviewedAt', previous_training.reviewed_at, 'answers', previous_training.training) end)
  );
end;
$$;

-- ------------------------------------------------------------------------------------------------ encuesta nutricional
create or replace function public.genesis_nutrition_survey(p_athlete uuid default null, p_action text default 'READ',
 p_revision integer default null, p_answers jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 a public.athletes_profile;
 own boolean;
 r private.nutrition_survey_requests;
 latest jsonb;
 reassessment_open boolean;
 goal_change_open boolean;
 prev_revision integer;
 prev_answers jsonb;
 need text[];
 provided jsonb;
 merged jsonb;
begin
 select * into a from public.athletes_profile where
 (p_athlete is null and user_id=auth.uid()) or id=p_athlete for update;
 own := a.user_id=auth.uid();
 if a.id is null or not exists(select 1 from public.users_master where id=auth.uid() and account_status::text='ACTIVE')
 or not (own or private.is_assigned_coach(a.id)) then
 raise exception 'NUTRITION_SURVEY_FORBIDDEN' using errcode='42501'; end if;
 insert into private.nutrition_survey_requests(athlete_id) values(a.id) on conflict do nothing;
 select * into r from private.nutrition_survey_requests where athlete_id=a.id for update;
 -- EVAL: un solo canal abierto. Con una reevaluación que incluye nutrición, las respuestas se envían por la reevaluación.
 reassessment_open := exists(select 1 from private.protocol_reassessment_requests q
   where q.athlete_id=a.id and q.status in ('PENDING_ATHLETE','PENDING_COACH') and q.scopes ? 'NUTRITION');
 goal_change_open := exists(select 1 from private.athlete_goal_changes g
   where g.athlete_id=a.id and g.status in ('PENDING_ATHLETE','PENDING_COACH'));
 if p_action='RESET' then
   if own then raise exception 'NUTRITION_SURVEY_COACH_REQUIRED' using errcode='42501'; end if;
   if p_revision is distinct from r.revision then raise exception 'NUTRITION_SURVEY_STALE'; end if;
   if reassessment_open then raise exception 'NUTRITION_SURVEY_REASSESSMENT_OPEN'; end if;
   if goal_change_open then raise exception 'NUTRITION_SURVEY_GOAL_CHANGE_OPEN'; end if;
   if not r.pending then
    update private.nutrition_survey_requests set revision=revision+1,pending=true,requested_at=now() where athlete_id=a.id returning * into r;
   end if;
 elsif p_action='SAVE' then
   if not own then raise exception 'NUTRITION_SURVEY_OWNER_REQUIRED' using errcode='42501'; end if;
   if p_revision is distinct from r.revision or not r.pending then raise exception 'NUTRITION_SURVEY_STALE'; end if;
   if reassessment_open then raise exception 'NUTRITION_SURVEY_REASSESSMENT_OPEN'; end if;
   if jsonb_typeof(p_answers) is distinct from 'object' or length(p_answers::text)>6000
     or coalesce(length(trim(p_answers->>'goal')),0) not between 1 and 250
     or coalesce(length(trim(p_answers->>'foods')),0) not between 1 and 2000
     or coalesce(p_answers->>'meals','') not in ('2','3','4','5','6')
     or coalesce(p_answers->>'activityLevel','') not in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH')
     or coalesce(p_answers->>'trainingSessions','') !~ '^(0|[1-9]|1[0-4])$'
     or jsonb_typeof(p_answers->'allergies') is distinct from 'string'
     or jsonb_typeof(p_answers->'avoid') is distinct from 'string'
     or jsonb_typeof(p_answers->'schedule') is distinct from 'string'
   then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
   -- Las marcas de la revisión anterior (actividad heredada, origen) no se copian: esta respuesta es propia y completa.
   insert into private.nutrition_survey_answers(athlete_id,revision,answers) values(a.id,r.revision,
     (p_answers - 'activitySource' - 'origin' - 'questionnaireVersion')
     || jsonb_build_object('questionnaireVersion', private.genesis_nutrition_questionnaire_version(), 'origin', jsonb_build_object('kind','SURVEY')));
   update private.nutrition_survey_requests set pending=false where athlete_id=a.id returning * into r;
 elsif p_action='UPDATE_ACTIVITY' then
   -- F2: el atleta confirma o cambia solo su actividad: nueva revisión con el resto de respuestas de la última.
   if not own then raise exception 'NUTRITION_SURVEY_OWNER_REQUIRED' using errcode='42501'; end if;
   if p_revision is distinct from r.revision or r.pending then raise exception 'NUTRITION_SURVEY_STALE'; end if;
   if reassessment_open then raise exception 'NUTRITION_SURVEY_REASSESSMENT_OPEN'; end if;
   if jsonb_typeof(p_answers) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_answers) k where k not in ('activityLevel','trainingSessions'))
     or coalesce(p_answers->>'activityLevel','') not in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH')
     or coalesce(p_answers->>'trainingSessions','') !~ '^(0|[1-9]|1[0-4])$'
   then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
   select s.revision, s.answers into prev_revision, prev_answers
   from private.nutrition_survey_answers s where s.athlete_id=a.id order by s.revision desc limit 1;
   if prev_revision is null then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
   merged := (prev_answers-'activitySource'-'origin'-'questionnaireVersion')
     ||jsonb_build_object('activityLevel',p_answers->>'activityLevel','trainingSessions',p_answers->>'trainingSessions');
   -- EVAL.5: la revisión registra la versión del cuestionario solo si queda completa para la versión vigente.
   insert into private.nutrition_survey_answers(athlete_id,revision,answers) values(a.id,r.revision+1,
     merged||jsonb_build_object('origin',jsonb_build_object('kind','ACTIVITY_UPDATE','fromRevision',prev_revision))
     ||case when cardinality(private.genesis_nutrition_answers_missing(merged))=0
       then jsonb_build_object('questionnaireVersion',private.genesis_nutrition_questionnaire_version()) else '{}'::jsonb end);
   update private.nutrition_survey_requests set revision=revision+1,pending=false where athlete_id=a.id returning * into r;
 elsif p_action='COMPLETE_MISSING' then
   -- EVAL.5 · Universal: cuando el cuestionario vigente necesita datos que la última respuesta no tiene (una pregunta nueva
   -- necesaria), el atleta aporta SOLO esos datos. Nueva revisión = respuesta anterior + lo que faltaba, con origen y versión.
   -- Las revisiones anteriores, la propuesta y el plan seleccionado no cambian. Si no falta nada (p. ej., tras una
   -- actualización cosmética), no hay nada que pedir. Los datos que faltan los decide genesis_nutrition_answers_missing.
   if not own then raise exception 'NUTRITION_SURVEY_OWNER_REQUIRED' using errcode='42501'; end if;
   if p_revision is distinct from r.revision or r.pending then raise exception 'NUTRITION_SURVEY_STALE'; end if;
   if reassessment_open then raise exception 'NUTRITION_SURVEY_REASSESSMENT_OPEN'; end if;
   if goal_change_open then raise exception 'NUTRITION_SURVEY_GOAL_CHANGE_OPEN'; end if;
   select s.revision, s.answers into prev_revision, prev_answers
   from private.nutrition_survey_answers s where s.athlete_id=a.id order by s.revision desc limit 1;
   if prev_revision is null then raise exception 'NUTRITION_SURVEY_STALE'; end if;
   need := private.genesis_nutrition_answers_missing(prev_answers);
   if cardinality(need)=0 then raise exception 'NUTRITION_SURVEY_NOTHING_MISSING'; end if;
   -- Solo claves que faltan, valores escalares (texto donde el cuestionario pide texto) y tamaño acotado.
   if jsonb_typeof(p_answers) is distinct from 'object' or length(p_answers::text)>6000
     or exists (select 1 from jsonb_each(p_answers) e
       where not (e.key = any(need))
         or jsonb_typeof(e.value) not in ('string','number')
         or (e.key in ('goal','foods','allergies','avoid','schedule','activityLevel') and jsonb_typeof(e.value) <> 'string'))
   then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
   select coalesce(jsonb_object_agg(e.key, to_jsonb(e.value #>> '{}')), '{}'::jsonb) into provided from jsonb_each(p_answers) e;
   merged := (prev_answers-'origin'-'questionnaireVersion')||provided;
   if provided ? 'activityLevel' then merged := merged-'activitySource'; end if;
   -- Tiene que quedar completa: se aportan todos los datos que faltan y cada uno cumple la regla del cuestionario vigente.
   if cardinality(private.genesis_nutrition_answers_missing(merged))>0 then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
   insert into private.nutrition_survey_answers(athlete_id,revision,answers) values(a.id,r.revision+1,
     merged||jsonb_build_object('questionnaireVersion',private.genesis_nutrition_questionnaire_version(),
       'origin',jsonb_build_object('kind','MISSING_UPDATE','fromRevision',prev_revision,'fields',to_jsonb(need))));
   update private.nutrition_survey_requests set revision=revision+1,pending=false where athlete_id=a.id returning * into r;
 elsif p_action<>'READ' then raise exception 'NUTRITION_SURVEY_INVALID_ACTION';
 end if;
 select jsonb_build_object('revision',revision,'answers',answers,'answeredAt',answered_at) into latest
 from private.nutrition_survey_answers where athlete_id=a.id order by revision desc limit 1;
 return jsonb_build_object('revision',r.revision,'pending',r.pending,'latest',latest,
 'profileGoal',a.goal,'legacyPreferences',a.food_preferences,
 'profile',jsonb_build_object('age',a.age,'weight',a.weight,'height',a.height,'gender',a.gender,'goal',a.goal),
 'questionnaireVersion',private.genesis_nutrition_questionnaire_version(),
 'missing',case when latest is null then null else to_jsonb(private.genesis_nutrition_answers_missing(latest->'answers')) end,
 'reassessmentOpen',reassessment_open,'goalChangeOpen',goal_change_open);
end;
$$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_reassessment_answers(jsonb,jsonb,text) from public, anon, authenticated, service_role;
revoke all on function public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text) from public, anon;
grant execute on function public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text) to authenticated;
revoke all on function public.genesis_nutrition_survey(uuid,text,integer,jsonb) from public, anon;
grant execute on function public.genesis_nutrition_survey(uuid,text,integer,jsonb) to authenticated;

do $assert$
declare
  v jsonb;
begin
  if position('genesis_reassessment_answers' in pg_catalog.pg_get_functiondef('public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)'::regprocedure)) = 0
     or position('COMPLETE_MISSING' in pg_catalog.pg_get_functiondef('public.genesis_nutrition_survey(uuid,text,integer,jsonb)'::regprocedure)) = 0
     or position('regexp_match' in pg_catalog.pg_get_functiondef('private.genesis_protocol_training_base(jsonb)'::regprocedure)) = 0 then
    raise exception 'GENESIS_EVAL_ANSWERS_ASSERTION_FAILED: definitions';
  end if;
  if has_function_privilege('anon', 'public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_nutrition_survey(uuid,text,integer,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_reassessment_answers(jsonb,jsonb,text)', 'execute') then
    raise exception 'GENESIS_EVAL_ANSWERS_ASSERTION_FAILED: privileges';
  end if;
  -- Solo nutrición con entrenamiento vacío (el caso de EV-15): se guarda solo nutrición; la base no lanza con vacíos.
  v := private.genesis_reassessment_answers('["NUTRITION"]'::jsonb,
    '{"nutrition":{"goal":"x","foods":"y","allergies":"","avoid":"","schedule":"","meals":"4","activityLevel":"LIGHT","trainingSessions":"3"},"training":{"daysPerWeek":"","sessionMinutes":""}}'::jsonb, null);
  if (select array_agg(k order by k) from jsonb_object_keys(v) k) is distinct from array['nutrition']
     or (private.genesis_protocol_training_base('{"training":{"daysPerWeek":"","sessionMinutes":""}}'::jsonb)->>'sessionsPerWeek')::int <> 3 then
    raise exception 'GENESIS_EVAL_ANSWERS_ASSERTION_FAILED: scoped answers';
  end if;
end
$assert$;

commit;
