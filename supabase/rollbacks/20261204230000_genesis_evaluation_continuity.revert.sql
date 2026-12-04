-- Reversión de 20261204230000_genesis_evaluation_continuity (EVAL).
-- Restaura EXACTAMENTE las definiciones previas de genesis_nutrition_survey, genesis_goal_change y
-- genesis_protocol_reevaluation (huellas b2312255…, 145e4caf…, 2f8c3314…), retira el disparador de guarda del semáforo y las
-- funciones privadas nuevas. Conserva todas las filas creadas mientras estuvo aplicada (respuestas con «origin» o
-- «questionnaireVersion», solicitudes reemplazadas y avisos): son datos válidos para las definiciones anteriores.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('private.genesis_evaluation_summary(uuid)') is null
     or to_regprocedure('private.genesis_guard_routine_reset()') is null then
    raise exception 'GENESIS_EVAL_NOT_APPLIED';
  end if;
end
$preflight$;

drop trigger trg_genesis_guard_routine_reset on public.athletes_profile;
drop function private.genesis_guard_routine_reset();

CREATE OR REPLACE FUNCTION public.genesis_nutrition_survey(p_athlete uuid DEFAULT NULL::uuid, p_action text DEFAULT 'READ'::text, p_revision integer DEFAULT NULL::integer, p_answers jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 a public.athletes_profile;
 own boolean;
 r private.nutrition_survey_requests;
 latest jsonb;
begin
 select * into a from public.athletes_profile where
 (p_athlete is null and user_id=auth.uid()) or id=p_athlete for update;
 own := a.user_id=auth.uid();
 if a.id is null or not exists(select 1 from public.users_master where id=auth.uid() and account_status::text='ACTIVE')
 or not (own or private.is_assigned_coach(a.id)) then
 raise exception 'NUTRITION_SURVEY_FORBIDDEN' using errcode='42501'; end if;
 insert into private.nutrition_survey_requests(athlete_id) values(a.id) on conflict do nothing;
 select * into r from private.nutrition_survey_requests where athlete_id=a.id for update;
 if p_action='RESET' then
   if own then raise exception 'NUTRITION_SURVEY_COACH_REQUIRED' using errcode='42501'; end if;
   if p_revision is distinct from r.revision then raise exception 'NUTRITION_SURVEY_STALE'; end if;
   if not r.pending then
    update private.nutrition_survey_requests set revision=revision+1,pending=true,requested_at=now() where athlete_id=a.id returning * into r;
   end if;
 elsif p_action='SAVE' then
   if not own then raise exception 'NUTRITION_SURVEY_OWNER_REQUIRED' using errcode='42501'; end if;
   if p_revision is distinct from r.revision or not r.pending then raise exception 'NUTRITION_SURVEY_STALE'; end if;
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
   insert into private.nutrition_survey_answers(athlete_id,revision,answers) values(a.id,r.revision,p_answers);
   update private.nutrition_survey_requests set pending=false where athlete_id=a.id returning * into r;
 elsif p_action='UPDATE_ACTIVITY' then
   -- F2: el atleta confirma o cambia solo su actividad: nueva revisión con el resto de respuestas de la última.
   if not own then raise exception 'NUTRITION_SURVEY_OWNER_REQUIRED' using errcode='42501'; end if;
   if p_revision is distinct from r.revision or r.pending then raise exception 'NUTRITION_SURVEY_STALE'; end if;
   if jsonb_typeof(p_answers) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_answers) k where k not in ('activityLevel','trainingSessions'))
     or coalesce(p_answers->>'activityLevel','') not in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH')
     or coalesce(p_answers->>'trainingSessions','') !~ '^(0|[1-9]|1[0-4])$'
   then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
   insert into private.nutrition_survey_answers(athlete_id,revision,answers)
   select a.id,r.revision+1,(s.answers-'activitySource')||jsonb_build_object('activityLevel',p_answers->>'activityLevel','trainingSessions',p_answers->>'trainingSessions')
   from private.nutrition_survey_answers s where s.athlete_id=a.id order by s.revision desc limit 1;
   if not found then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
   update private.nutrition_survey_requests set revision=revision+1,pending=false where athlete_id=a.id returning * into r;
 elsif p_action<>'READ' then raise exception 'NUTRITION_SURVEY_INVALID_ACTION';
 end if;
 select jsonb_build_object('revision',revision,'answers',answers,'answeredAt',answered_at) into latest
 from private.nutrition_survey_answers where athlete_id=a.id order by revision desc limit 1;
 return jsonb_build_object('revision',r.revision,'pending',r.pending,'latest',latest,
 'profileGoal',a.goal,'legacyPreferences',a.food_preferences,
 'profile',jsonb_build_object('age',a.age,'weight',a.weight,'height',a.height,'gender',a.gender,'goal',a.goal));
end;
$function$

;

CREATE OR REPLACE FUNCTION public.genesis_goal_change(p_athlete uuid DEFAULT NULL::uuid, p_action text DEFAULT 'READ'::text, p_request uuid DEFAULT NULL::uuid, p_revision integer DEFAULT NULL::integer, p_answers jsonb DEFAULT NULL::jsonb, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    values(a.id,survey_revision,jsonb_build_object('goal',r.answers->>'goal','foods',r.answers->>'foods','allergies',r.answers->>'allergies','avoid',r.answers->>'avoid','schedule',r.answers->>'schedule','meals',r.answers->>'meals'));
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
end; $function$

;

CREATE OR REPLACE FUNCTION public.genesis_protocol_reevaluation(p_athlete uuid DEFAULT NULL::uuid, p_action text DEFAULT 'READ'::text, p_request uuid DEFAULT NULL::uuid, p_revision integer DEFAULT NULL::integer, p_scopes jsonb DEFAULT NULL::jsonb, p_answers jsonb DEFAULT NULL::jsonb, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if jsonb_typeof(p_scopes) is distinct from 'array' then
      raise exception 'PROTOCOL_REASSESSMENT_SCOPES_INVALID';
    end if;
    select coalesce(jsonb_agg(value order by value), '[]'::jsonb) into requested_scopes
      from (
        select distinct value
        from jsonb_array_elements_text(p_scopes) value
        where value in ('NUTRITION','TRAINING','WOMENS_PERFORMANCE')
      ) valid;
    if jsonb_array_length(requested_scopes) = 0
       or jsonb_array_length(requested_scopes) <> jsonb_array_length(p_scopes) then
      raise exception 'PROTOCOL_REASSESSMENT_SCOPES_INVALID';
    end if;
    if exists (
      select 1 from private.protocol_reassessment_requests
      where athlete_id = a.id and status in ('PENDING_ATHLETE','PENDING_COACH')
    ) then raise exception 'PROTOCOL_REASSESSMENT_ALREADY_OPEN'; end if;

    insert into private.protocol_reassessment_requests(athlete_id, coach_id, scopes, before_profile, request_note)
      values(a.id, a.coach_id, requested_scopes, profile_snapshot, trim(p_note))
      returning * into r;
    perform private.genesis_profile_notification(
      a.user_id, 'PROTOCOL_REASSESSMENT_REQUEST', 'ATHLETE', a.id,
      'Actualización de evaluación solicitada',
      'Tu entrenador solicitó una actualización de evaluación. Responde en tu panel para preparar propuestas de nutrición y entrenamiento.'
    );

  elsif p_action <> 'READ' then
    select * into r from private.protocol_reassessment_requests
      where id = p_request and athlete_id = a.id
      for update;
    if r.id is null or r.revision is distinct from p_revision then
      raise exception 'PROTOCOL_REASSESSMENT_STALE';
    end if;

    if p_action = 'SUBMIT' then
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
            values(a.id, survey_revision, r.answers->'nutrition');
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
    ), '[]'::jsonb)
  );
end;
$function$

;

drop function private.genesis_evaluation_summary(uuid);
drop function private.genesis_reassessment_scopes(jsonb);
drop function private.genesis_nutrition_answers_missing(jsonb);
drop function private.genesis_nutrition_questionnaire_version();

do $assert$
declare
  fp text;
begin
  select string_agg(md5(replace(pg_catalog.pg_get_functiondef(f::regprocedure), chr(13), '')), ',' order by o) into fp
  from unnest(array[
    'public.genesis_nutrition_survey(uuid,text,integer,jsonb)',
    'public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)',
    'public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)'
  ]) with ordinality as t(f, o);
  if fp is distinct from 'b2312255ea1deb16c3805b7f07179ba1,145e4caf519daf780564db74732b9f59,2f8c3314955abf0640598a0e587f0cf4' then
    raise exception 'GENESIS_EVAL_REVERT_ASSERTION_FAILED %', fp;
  end if;
  if not has_function_privilege('authenticated', 'public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text)', 'execute')
     or has_function_privilege('anon', 'public.genesis_nutrition_survey(uuid,text,integer,jsonb)', 'execute') then
    raise exception 'GENESIS_EVAL_REVERT_ASSERTION_FAILED: privileges';
  end if;
end
$assert$;

commit;
