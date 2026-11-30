begin;

-- A reassessment is a versioned request, never a second account or an edit of the
-- athlete's baseline.  The original onboarding, approved plans and evidence remain
-- immutable while the coach and athlete complete this workflow.
create table private.protocol_reassessment_requests (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  coach_id uuid references public.coaches_profile(id) on delete set null,
  scopes jsonb not null,
  status text not null default 'PENDING_ATHLETE'
    check (status in ('PENDING_ATHLETE','PENDING_COACH','APPROVED','REJECTED','CANCELLED')),
  revision integer not null default 1,
  before_profile jsonb not null,
  answers jsonb,
  training_base jsonb,
  request_note text not null,
  review_note text,
  requested_at timestamptz not null default now(),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  check (jsonb_typeof(scopes) = 'array' and jsonb_array_length(scopes) between 1 and 3)
);

create unique index protocol_reassessment_open_per_athlete
  on private.protocol_reassessment_requests(athlete_id)
  where status in ('PENDING_ATHLETE','PENDING_COACH');
create index protocol_reassessment_athlete_history
  on private.protocol_reassessment_requests(athlete_id, requested_at desc);
create index protocol_reassessment_coach_id_idx
  on private.protocol_reassessment_requests(coach_id);

alter table private.protocol_reassessment_requests enable row level security;
revoke all on private.protocol_reassessment_requests from public, anon, authenticated;

create or replace function private.genesis_protocol_training_base(p_answers jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  sessions integer := coalesce((p_answers->'nutrition'->>'trainingSessions')::integer, (p_answers->'training'->>'daysPerWeek')::integer, 3);
  minutes integer := coalesce((p_answers->'training'->>'sessionMinutes')::integer, 60);
  goal text := coalesce(nullif(trim(p_answers->'nutrition'->>'goal'), ''), 'Sin definir');
  level text := coalesce(p_answers->'training'->>'experience', 'BEGINNER');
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
revoke all on function private.genesis_protocol_training_base(jsonb) from public, anon, authenticated;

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
$$;
revoke all on function public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text) from public, anon;
grant execute on function public.genesis_protocol_reevaluation(uuid,text,uuid,integer,jsonb,jsonb,text) to authenticated;

commit;
