-- GENESIS OS — Continuidad de evaluación y propuestas (EVAL, 4 dic 2026). Universal: ningún atleta, nombre ni ID especial.
--
-- Diagnóstico (lecturas de producción, sin datos personales en este archivo):
--   - Dos canales abiertos a la vez pedían lo mismo al atleta: la encuesta nutricional (RESET) y la reevaluación con
--     NUTRITION. Responder uno dejaba el otro abierto y el atleta volvía a escribir lo mismo.
--   - Una encuesta válida anterior a F2 no tiene propuesta: nada lo indicaba fuera de la pestaña de Nutrición y el coach
--     terminaba pidiendo otra reevaluación (formulario vacío, sin precarga).
--   - El cambio de objetivo y la reevaluación con NUTRITION podían estar abiertos a la vez (ambos insertan una revisión).
--   - El «Estado global del protocolo» volvía a NEW desde la interfaz del coach: el atleta perdía la rutina aprobada de vista
--     y la pantalla heredada de El Arquitecto borraba preferencias y macros. Se usaba como reinicio para pedir información.
--
-- Qué cambia (solo funciones y un disparador de guarda; NINGUNA tabla ni fila existente):
--   1. private.genesis_nutrition_questionnaire_version() = 2 y private.genesis_nutrition_answers_missing(jsonb): versión del
--      cuestionario separada de la versión de la app y de la revisión de respuestas. Una respuesta antigua se conserva; solo
--      se calcula qué dato nuevo falta (hoy: actividad y sesiones, añadidos en F2). Un cambio cosmético no cambia la versión.
--   2. private.genesis_evaluation_summary(uuid): resumen de SOLO LECTURA (no inserta nada) con el siguiente paso único
--      (nextStep) a partir de la reevaluación, el cambio de objetivo, la encuesta, la propuesta y la elegibilidad del programa.
--   3. public.genesis_protocol_reevaluation: READ devuelve además `evaluation` (resumen) y `previous` (últimas respuestas
--      reutilizables para precargar). REQUEST rechaza NUTRITION con un cambio de objetivo abierto. Nueva acción REPLACE
--      (solo mientras el atleta no haya respondido): cancela y crea la nueva solicitud en la misma transacción. APPROVE
--      registra el origen de la revisión nutricional que inserta. Aviso al atleta con el texto acordado.
--   4. public.genesis_nutrition_survey: RESET/SAVE/UPDATE_ACTIVITY rechazan un segundo canal con una reevaluación NUTRITION
--      abierta (RESET también con un cambio de objetivo abierto). SAVE y UPDATE_ACTIVITY registran origen y versión del
--      cuestionario y descartan marcas copiadas de la revisión anterior. READ informa versión, datos que faltan y canal abierto.
--   5. public.genesis_goal_change: REQUEST rechaza abrirse con una reevaluación NUTRITION abierta; APPROVE registra el origen.
--   6. private.genesis_guard_routine_reset + disparador: una escritura de cliente ya no puede devolver routine_status a NEW
--      desde otro estado (el semáforo deja de ser un reinicio). NEW sigue siendo el estado inicial; las escrituras de
--      servicio (sin auth.uid) no cambian.
--
-- Qué NO cambia: tablas, filas, respuestas, planes, versiones, selecciones, programas, objetivos, fotos, historial, avisos ya
-- creados, permisos por licencia (quién puede solicitar, preparar o aprobar sigue igual), banderas, motor nutricional, F0–F4,
-- D13 ni PUSH-ST. No se crea ninguna solicitud masiva: las solicitudes siguen siendo individuales del coach asignado.
-- Reversión: supabase/rollbacks/20261204230000_genesis_evaluation_continuity.revert.sql (restaura las tres definiciones
-- exactas y retira lo nuevo; conserva las filas creadas mientras estuvo aplicada).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
declare
  fp text;
begin
  if to_regprocedure('private.genesis_evaluation_summary(uuid)') is not null
     or to_regprocedure('private.genesis_guard_routine_reset()') is not null then
    raise exception 'GENESIS_EVAL_ALREADY_APPLIED';
  end if;
  if to_regprocedure('private.genesis_nutrition_proposal_eligibility(uuid)') is null
     or to_regclass('private.nutrition_proposals') is null
     or to_regclass('private.protocol_reassessment_requests') is null
     or to_regclass('private.athlete_goal_changes') is null
     or to_regprocedure('private.genesis_goal_code(text)') is null
     or to_regprocedure('private.genesis_profile_notification(uuid,text,text,uuid,text,text)') is null then
    raise exception 'GENESIS_EVAL_REQUIRES_F1_F2';
  end if;
  -- Huella exacta de las definiciones que se sustituyen (idéntica en Docker, revisión y producción el 4 dic 2026).
  select string_agg(md5(replace(pg_catalog.pg_get_functiondef(f::regprocedure), chr(13), '')), ',' order by o) into fp
  from unnest(array[
    'public.genesis_nutrition_survey(uuid,text,integer,jsonb)',
    'public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)',
    'public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)'
  ]) with ordinality as t(f, o);
  if fp is distinct from 'b2312255ea1deb16c3805b7f07179ba1,145e4caf519daf780564db74732b9f59,2f8c3314955abf0640598a0e587f0cf4' then
    raise exception 'GENESIS_EVAL_BASELINE_MISMATCH %', fp;
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ cuestionario
create function private.genesis_nutrition_questionnaire_version()
returns integer language sql immutable set search_path = '' as $$ select 2 $$;

comment on function private.genesis_nutrition_questionnaire_version() is
  'EVAL: versión vigente del cuestionario nutricional (1 = alta original; 2 = F2 añade actividad y sesiones). No es la versión de la app.';

create function private.genesis_nutrition_answers_missing(p_answers jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select array_remove(array[
    case when coalesce(length(trim(p_answers->>'goal')), 0) not between 1 and 250 then 'goal' end,
    case when coalesce(length(trim(p_answers->>'foods')), 0) not between 1 and 2000 then 'foods' end,
    case when jsonb_typeof(p_answers->'allergies') is distinct from 'string' then 'allergies' end,
    case when jsonb_typeof(p_answers->'avoid') is distinct from 'string' then 'avoid' end,
    case when jsonb_typeof(p_answers->'schedule') is distinct from 'string' then 'schedule' end,
    case when coalesce(p_answers->>'meals', '') not in ('2','3','4','5','6') then 'meals' end,
    case when coalesce(p_answers->>'activityLevel', '') not in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH') then 'activityLevel' end,
    case when coalesce(p_answers->>'trainingSessions', '') !~ '^(0|[1-9]|1[0-4])$' then 'trainingSessions' end
  ], null)
$$;

comment on function private.genesis_nutrition_answers_missing(jsonb) is
  'EVAL: datos que la versión vigente del cuestionario necesita y que una respuesta guardada no tiene (no modifica la respuesta).';

create function private.genesis_reassessment_scopes(p_scopes jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v jsonb;
begin
  if jsonb_typeof(p_scopes) is distinct from 'array' then
    raise exception 'PROTOCOL_REASSESSMENT_SCOPES_INVALID';
  end if;
  select coalesce(jsonb_agg(value order by value), '[]'::jsonb) into v
  from (
    select distinct value from jsonb_array_elements_text(p_scopes) value
    where value in ('NUTRITION','TRAINING','WOMENS_PERFORMANCE')
  ) valid;
  if jsonb_array_length(v) = 0 or jsonb_array_length(v) <> jsonb_array_length(p_scopes) then
    raise exception 'PROTOCOL_REASSESSMENT_SCOPES_INVALID';
  end if;
  return v;
end;
$$;

-- ------------------------------------------------------------------------------------------------ resumen (solo lectura)
create function private.genesis_evaluation_summary(p_athlete uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  q record;
  g record;
  req private.nutrition_survey_requests%rowtype;
  ans record;
  prop private.nutrition_proposals%rowtype;
  prog record;
  elig jsonb;
  block text;
  missing text[];
  answered_version integer;
  program_open boolean;
  next text;
begin
  select id, status, scopes, requested_at, submitted_at into q
  from private.protocol_reassessment_requests
  where athlete_id = p_athlete and status in ('PENDING_ATHLETE','PENDING_COACH')
  order by requested_at desc limit 1;
  select id, status, requested_at into g
  from private.athlete_goal_changes
  where athlete_id = p_athlete and status in ('PENDING_ATHLETE','PENDING_COACH')
  order by requested_at desc limit 1;
  select * into req from private.nutrition_survey_requests where athlete_id = p_athlete;
  select revision, answers, answered_at into ans
  from private.nutrition_survey_answers where athlete_id = p_athlete order by revision desc limit 1;
  select * into prop from private.nutrition_proposals where athlete_id = p_athlete order by survey_revision desc limit 1;
  select status, service_focus, starts_at, ends_at into prog
  from public.athlete_programs
  where athlete_id = p_athlete and status in ('PENDING_ACTIVATION','SCHEDULED','ACTIVE','PAUSED')
  order by created_at desc limit 1;
  elig := private.genesis_nutrition_proposal_eligibility(p_athlete);
  block := elig->>'block_reason';
  -- Misma regla que el portal del atleta para abrir El Arquitecto: programa ACTIVO y dentro de sus fechas.
  program_open := prog.status = 'ACTIVE' and prog.starts_at <= clock_timestamp() and prog.ends_at > clock_timestamp();

  if ans.revision is not null then
    missing := private.genesis_nutrition_answers_missing(ans.answers);
    answered_version := coalesce(
      case when coalesce(ans.answers->>'questionnaireVersion', '') ~ '^[0-9]{1,3}$' then (ans.answers->>'questionnaireVersion')::integer end,
      case when 'activityLevel' = any(missing) or 'trainingSessions' = any(missing) then 1 else 2 end);
  end if;

  next := case
    when q.status = 'PENDING_ATHLETE' then 'REASSESSMENT_PENDING_ATHLETE'
    when q.status = 'PENDING_COACH' then 'REASSESSMENT_PENDING_COACH'
    when g.status is not null then 'GOAL_CHANGE_OPEN'
    when block = 'NO_COACH' then 'NO_COACH'
    when prog.status is not null and prog.service_focus = 'TRAINING' then 'NUTRITION_NOT_INCLUDED'
    when ans.revision is null or req.pending is true then
      case when coalesce(program_open, false) then 'SURVEY_PENDING' else 'SURVEY_WAITS_PROGRAM' end
    when cardinality(missing) > 0 then 'COMPLETE_MISSING'
    when prop.id is null or prop.survey_revision < ans.revision or prop.state in ('PENDING','BLOCKED') then
      case when block is null then 'PREPARE_PROPOSAL' else 'PROPOSAL_BLOCKED' end
    when prop.state in ('READY','REVIEW_REQUIRED') then 'PROPOSAL_READY'
    when prop.state = 'IN_REVIEW' then 'PROPOSAL_IN_REVIEW'
    else 'UP_TO_DATE'
  end;

  return jsonb_build_object(
    'nextStep', next,
    'questionnaireVersion', private.genesis_nutrition_questionnaire_version(),
    'survey', jsonb_build_object(
      'requested', req.athlete_id is not null,
      'revision', req.revision,
      'pending', coalesce(req.pending, ans.revision is null),
      'requestedAt', req.requested_at,
      'answeredRevision', ans.revision,
      'answeredAt', ans.answered_at,
      'answeredVersion', answered_version,
      'origin', ans.answers->'origin',
      'missing', coalesce(to_jsonb(missing), '[]'::jsonb)),
    'proposal', case when prop.id is null then null else jsonb_build_object(
      'state', prop.state, 'blockReason', prop.block_reason, 'surveyRevision', prop.survey_revision,
      'current', prop.survey_revision = ans.revision) end,
    'blockReason', block,
    'program', case when prog.status is null then null else jsonb_build_object(
      'status', prog.status, 'focus', prog.service_focus, 'open', coalesce(program_open, false), 'endsAt', prog.ends_at) end,
    'reassessment', case when q.id is null then null else jsonb_build_object(
      'status', q.status, 'scopes', q.scopes, 'requestedAt', q.requested_at, 'submittedAt', q.submitted_at) end,
    'goalChange', case when g.id is null then null else jsonb_build_object('status', g.status, 'requestedAt', g.requested_at) end
  );
end;
$$;

comment on function private.genesis_evaluation_summary(uuid) is
  'EVAL: estado de evaluación y propuesta de un atleta y siguiente paso único. Solo lectura: no crea solicitudes ni filas.';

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
      if jsonb_typeof(p_answers) is distinct from 'object' or length(p_answers::text) > 12000 then
        raise exception 'PROTOCOL_REASSESSMENT_ANSWERS_INVALID';
      end if;
      if r.scopes ? 'NUTRITION' and (
        jsonb_typeof(p_answers->'nutrition') is distinct from 'object'
        or coalesce(length(trim(p_answers->'nutrition'->>'goal')), 0) not between 1 and 250
        or coalesce(length(trim(p_answers->'nutrition'->>'foods')), 0) not between 1 and 2000
        or jsonb_typeof(p_answers->'nutrition'->'allergies') is distinct from 'string'
        or length(p_answers->'nutrition'->>'allergies') > 1000
        or jsonb_typeof(p_answers->'nutrition'->'avoid') is distinct from 'string'
        or length(p_answers->'nutrition'->>'avoid') > 1000
        or jsonb_typeof(p_answers->'nutrition'->'schedule') is distinct from 'string'
        or length(p_answers->'nutrition'->>'schedule') > 1000
        or coalesce(p_answers->'nutrition'->>'meals', '') not in ('2','3','4','5','6')
        or coalesce(p_answers->'nutrition'->>'activityLevel', '') not in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH')
        or coalesce(p_answers->'nutrition'->>'trainingSessions', '') !~ '^(0|[1-9]|1[0-4])$'
      ) then raise exception 'PROTOCOL_REASSESSMENT_NUTRITION_INVALID'; end if;
      if r.scopes ? 'TRAINING' and (
        jsonb_typeof(p_answers->'training') is distinct from 'object'
        or coalesce(p_answers->'training'->>'experience', '') not in ('BEGINNER','INTERMEDIATE','ADVANCED')
        or coalesce(p_answers->'training'->>'daysPerWeek', '') !~ '^[1-7]$'
        or coalesce(p_answers->'training'->>'sessionMinutes', '') !~ '^(20|[3-9][0-9]|1[0-7][0-9]|180)$'
        or coalesce(length(trim(p_answers->'training'->>'equipment')), 0) not between 1 and 1000
        or jsonb_typeof(p_answers->'training'->'limitations') is distinct from 'string'
        or length(p_answers->'training'->>'limitations') > 2000
      ) then raise exception 'PROTOCOL_REASSESSMENT_TRAINING_INVALID'; end if;
      if r.scopes ? 'WOMENS_PERFORMANCE' and (
        coalesce(a.gender, '') <> 'Femenino'
        or jsonb_typeof(p_answers->'womensPerformance') is distinct from 'object'
        or jsonb_typeof(p_answers->'womensPerformance'->'openApp') is distinct from 'boolean'
      ) then raise exception 'PROTOCOL_REASSESSMENT_WOMENS_INVALID'; end if;

      update private.protocol_reassessment_requests
        set answers = p_answers,
            training_base = case when scopes ? 'TRAINING' then private.genesis_protocol_training_base(p_answers) else null end,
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
   insert into private.nutrition_survey_answers(athlete_id,revision,answers)
   select a.id,r.revision+1,(s.answers-'activitySource'-'origin')||jsonb_build_object('activityLevel',p_answers->>'activityLevel','trainingSessions',p_answers->>'trainingSessions',
     'origin',jsonb_build_object('kind','ACTIVITY_UPDATE','fromRevision',s.revision))
   from private.nutrition_survey_answers s where s.athlete_id=a.id order by s.revision desc limit 1;
   if not found then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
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

-- ------------------------------------------------------------------------------------------------ cambio de objetivo
create or replace function public.genesis_goal_change(p_athlete uuid default null,p_action text default 'READ',p_request uuid default null,p_revision integer default null,p_answers jsonb default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.athletes_profile; r private.athlete_goal_changes; own boolean; coach boolean; role text; coach_user uuid; survey_revision integer; profile jsonb;
begin
 select u.role::text into role from public.users_master u where u.id=auth.uid() and u.account_status::text='ACTIVE';
 if role is null then raise exception 'GOAL_CHANGE_SESSION_REQUIRED' using errcode='42501'; end if;
 select * into a from public.athletes_profile where (p_athlete is null and user_id=auth.uid()) or id=p_athlete for update;
 if a.id is null then raise exception 'GOAL_CHANGE_FORBIDDEN' using errcode='42501'; end if;
 own:=role='ATHLETE' and a.user_id=auth.uid();
 coach:=role='COACH' and private.is_assigned_coach(a.id);
 if not(own or coach) then raise exception 'GOAL_CHANGE_FORBIDDEN' using errcode='42501'; end if;
 profile:=jsonb_build_object('goal',a.goal,'age',a.age,'weight',a.weight,'height',a.height,'gender',a.gender,'injuries',coalesce(a.injuries,''));
 select user_id into coach_user from public.coaches_profile where id=a.coach_id;
 if p_action='REQUEST' then
  if not coach or not coalesce(a.is_onboarded,false) then raise exception 'GOAL_CHANGE_COACH_REQUIRED' using errcode='42501'; end if;
  if p_note is null or length(trim(p_note)) not between 1 and 1000 then raise exception 'GOAL_CHANGE_NOTE_REQUIRED'; end if;
  if exists(select 1 from private.athlete_goal_changes where athlete_id=a.id and status in('PENDING_ATHLETE','PENDING_COACH')) then raise exception 'GOAL_CHANGE_ALREADY_OPEN'; end if;
  -- EVAL: la reevaluación con nutrición y el cambio de objetivo piden los mismos datos; uno a la vez.
  if exists(select 1 from private.protocol_reassessment_requests where athlete_id=a.id and status in('PENDING_ATHLETE','PENDING_COACH') and scopes ? 'NUTRITION') then raise exception 'GOAL_CHANGE_REASSESSMENT_OPEN'; end if;
  insert into private.athlete_goal_changes(athlete_id,coach_id,before_profile,request_note) values(a.id,a.coach_id,profile,trim(p_note)) returning * into r;
  perform private.genesis_profile_notification(a.user_id,'GOAL_CHANGE_REQUEST','ATHLETE',a.id,'Nueva evaluación solicitada','Tu entrenador solicitó una evaluación para revisar tu objetivo. Abre tu panel para responder.');
 elsif p_action<>'READ' then
  select * into r from private.athlete_goal_changes where id=p_request and athlete_id=a.id for update;
  if r.id is null or r.revision is distinct from p_revision then raise exception 'GOAL_CHANGE_STALE'; end if;
  if p_action='SUBMIT' then
   if not own or r.status<>'PENDING_ATHLETE' then raise exception 'GOAL_CHANGE_SUBMIT_FORBIDDEN' using errcode='42501'; end if;
   if jsonb_typeof(p_answers) is distinct from 'object' or length(p_answers::text)>9000 then raise exception 'GOAL_CHANGE_ANSWERS_INVALID'; end if;
   if not private.genesis_goal_accepted(p_answers->>'goal')
     or p_answers->>'goal'=r.before_profile->>'goal'
     or private.genesis_goal_code(p_answers->>'goal')=private.genesis_goal_code(r.before_profile->>'goal')
     or jsonb_typeof(p_answers->'age') is distinct from 'number' or (p_answers->>'age')::numeric not between 14 and 99 or (p_answers->>'age')::numeric<>trunc((p_answers->>'age')::numeric)
     or jsonb_typeof(p_answers->'weight') is distinct from 'number' or (p_answers->>'weight')::numeric not between 20 and 500
     or jsonb_typeof(p_answers->'height') is distinct from 'number' or (p_answers->>'height')::numeric not between 50 and 300
     or coalesce(p_answers->>'gender','') not in('Masculino','Femenino')
     or jsonb_typeof(p_answers->'injuries') is distinct from 'string' or length(p_answers->>'injuries')>2000
     or jsonb_typeof(p_answers->'foods') is distinct from 'string' or coalesce(length(trim(p_answers->>'foods')),0) not between 1 and 2000
     or jsonb_typeof(p_answers->'allergies') is distinct from 'string' or coalesce(length(trim(p_answers->>'allergies')),0) not between 1 and 1000
     or jsonb_typeof(p_answers->'avoid') is distinct from 'string' or length(p_answers->>'avoid')>1000
     or jsonb_typeof(p_answers->'schedule') is distinct from 'string' or length(p_answers->>'schedule')>1000
     or coalesce(p_answers->>'meals','') not in('2','3','4','5','6') then raise exception 'GOAL_CHANGE_ANSWERS_INVALID'; end if;
   update private.athlete_goal_changes set answers=p_answers,status='PENDING_COACH',revision=revision+1,submitted_at=now() where id=r.id returning * into r;
   perform private.genesis_profile_notification(coach_user,'GOAL_CHANGE_REVIEW','ATHLETE',a.id,'Evaluación lista para revisar','Un atleta respondió la evaluación de cambio de objetivo. Revisa su ficha antes de aprobar.');
  elsif p_action in('APPROVE','REJECT','CANCEL') then
   if not coach then raise exception 'GOAL_CHANGE_COACH_REQUIRED' using errcode='42501'; end if;
   if (p_action='CANCEL' and r.status not in('PENDING_ATHLETE','PENDING_COACH')) or (p_action<>'CANCEL' and r.status<>'PENDING_COACH') then raise exception 'GOAL_CHANGE_STALE'; end if;
   if p_note is null or length(trim(p_note)) not between 1 and 2000 then raise exception 'GOAL_CHANGE_NOTE_REQUIRED'; end if;
   if p_action='APPROVE' then
    if r.coach_id is distinct from a.coach_id or a.goal is distinct from r.before_profile->>'goal' then raise exception 'GOAL_CHANGE_PROFILE_CHANGED'; end if;
    -- Only the agreed objective changes. Baseline measurements, evidence, routine, nutrition and program dates remain intact.
    update public.athletes_profile set goal=r.answers->>'goal' where id=a.id;
    -- Preserve all earlier survey answers and expose the approved dietary preferences to the existing draft builder.
    insert into private.nutrition_survey_requests(athlete_id) values(a.id) on conflict do nothing;
    select revision+1 into survey_revision from private.nutrition_survey_requests where athlete_id=a.id for update;
    insert into private.nutrition_survey_answers(athlete_id,revision,answers)
    values(a.id,survey_revision,jsonb_build_object('goal',r.answers->>'goal','foods',r.answers->>'foods','allergies',r.answers->>'allergies','avoid',r.answers->>'avoid','schedule',r.answers->>'schedule','meals',r.answers->>'meals',
      'origin',jsonb_build_object('kind','GOAL_CHANGE','request',r.id)));
    update private.nutrition_survey_requests set revision=survey_revision,pending=false,requested_at=now() where athlete_id=a.id;
   end if;
   update private.athlete_goal_changes set status=case p_action when 'APPROVE' then 'APPROVED' when 'REJECT' then 'REJECTED' else 'CANCELLED' end,revision=revision+1,review_note=trim(p_note),reviewed_at=now() where id=r.id returning * into r;
   perform private.genesis_profile_notification(a.user_id,case when p_action='APPROVE' then 'GOAL_CHANGE_APPROVED' else 'GOAL_CHANGE_UPDATED' end,'ATHLETE',a.id,'Revisión de objetivo','Tu entrenador revisó la solicitud de cambio de objetivo. Consulta la decisión y sus indicaciones en tu panel.');
  else raise exception 'GOAL_CHANGE_ACTION_INVALID'; end if;
 end if;
 select * into a from public.athletes_profile where id=a.id;
 select * into r from private.athlete_goal_changes where athlete_id=a.id order by requested_at desc,id desc limit 1;
 return jsonb_build_object('profile',jsonb_build_object('goal',a.goal,'age',a.age,'weight',a.weight,'height',a.height,'gender',a.gender,'injuries',coalesce(a.injuries,'')),
  'request',case when r.id is null then null else to_jsonb(r) end,
  'history',coalesce((select jsonb_agg(x) from(select id,status,requested_at,reviewed_at,before_profile->>'goal' as previous_goal,answers->>'goal' as proposed_goal,review_note from private.athlete_goal_changes where athlete_id=a.id order by requested_at desc,id desc limit 10)x),'[]'::jsonb));
end; $$;

-- ------------------------------------------------------------------------------------------------ semáforo sin reinicio
create function private.genesis_guard_routine_reset()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- El estado global del protocolo controla revisión y acceso; volver a NEW ya no se usa para pedir información (eso es
  -- «Actualizar evaluación»). NEW sigue siendo el estado inicial. Las escrituras de servicio (sin auth.uid) no cambian.
  if (select auth.uid()) is not null
     and coalesce(old.routine_status::text, 'NEW') <> 'NEW'
     and new.routine_status::text = 'NEW' then
    raise exception 'GENESIS_ROUTINE_RESET_RETIRED' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger trg_genesis_guard_routine_reset
before update of routine_status on public.athletes_profile
for each row execute function private.genesis_guard_routine_reset();

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_nutrition_questionnaire_version() from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_answers_missing(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.genesis_reassessment_scopes(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.genesis_evaluation_summary(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_guard_routine_reset() from public, anon, authenticated, service_role;
revoke all on function public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text) from public, anon;
grant execute on function public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text) to authenticated;
revoke all on function public.genesis_nutrition_survey(uuid,text,integer,jsonb) from public, anon;
grant execute on function public.genesis_nutrition_survey(uuid,text,integer,jsonb) to authenticated;
revoke all on function public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text) from public, anon;
grant execute on function public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text) to authenticated;

do $assert$
begin
  if to_regprocedure('private.genesis_evaluation_summary(uuid)') is null
     or not exists (select 1 from pg_trigger where tgname = 'trg_genesis_guard_routine_reset' and tgrelid = 'public.athletes_profile'::regclass)
     or position('genesis_evaluation_summary' in pg_catalog.pg_get_functiondef('public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)'::regprocedure)) = 0
     or position('NUTRITION_SURVEY_REASSESSMENT_OPEN' in pg_catalog.pg_get_functiondef('public.genesis_nutrition_survey(uuid,text,integer,jsonb)'::regprocedure)) = 0
     or position('GOAL_CHANGE_REASSESSMENT_OPEN' in pg_catalog.pg_get_functiondef('public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)'::regprocedure)) = 0 then
    raise exception 'GENESIS_EVAL_ASSERTION_FAILED: definitions';
  end if;
  if has_function_privilege('anon', 'public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_nutrition_survey(uuid,text,integer,jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_evaluation_summary(uuid)', 'execute') then
    raise exception 'GENESIS_EVAL_ASSERTION_FAILED: privileges';
  end if;
  if private.genesis_nutrition_answers_missing('{"goal":"x","foods":"y","allergies":"","avoid":"","schedule":"","meals":"4"}'::jsonb)
       is distinct from array['activityLevel','trainingSessions']
     or cardinality(private.genesis_nutrition_answers_missing('{"goal":"x","foods":"y","allergies":"","avoid":"","schedule":"","meals":"4","activityLevel":"LIGHT","trainingSessions":"3"}'::jsonb)) <> 0 then
    raise exception 'GENESIS_EVAL_ASSERTION_FAILED: questionnaire';
  end if;
end
$assert$;

commit;
