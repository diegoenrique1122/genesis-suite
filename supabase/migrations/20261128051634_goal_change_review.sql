begin;
create table private.athlete_goal_changes (
 id uuid primary key default gen_random_uuid(),
 athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
 coach_id uuid not null references public.coaches_profile(id),
 status text not null default 'PENDING_ATHLETE' check(status in('PENDING_ATHLETE','PENDING_COACH','APPROVED','REJECTED','CANCELLED')),
 revision integer not null default 1,
 before_profile jsonb not null,
 answers jsonb,
 request_note text not null,
 review_note text,
 requested_at timestamptz not null default now(),
 submitted_at timestamptz,
 reviewed_at timestamptz
);
create unique index athlete_goal_changes_open on private.athlete_goal_changes(athlete_id) where status in('PENDING_ATHLETE','PENDING_COACH');
alter table private.athlete_goal_changes enable row level security;
revoke all on private.athlete_goal_changes from public,anon,authenticated;

create function public.genesis_goal_change(p_athlete uuid default null,p_action text default 'READ',p_request uuid default null,p_revision integer default null,p_answers jsonb default null,p_note text default null)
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
  insert into private.athlete_goal_changes(athlete_id,coach_id,before_profile,request_note) values(a.id,a.coach_id,profile,trim(p_note)) returning * into r;
  perform private.genesis_profile_notification(a.user_id,'GOAL_CHANGE_REQUEST','ATHLETE',a.id,'Nueva evaluación solicitada','Tu entrenador solicitó una evaluación para revisar tu objetivo. Abre tu panel para responder.');
 elsif p_action<>'READ' then
  select * into r from private.athlete_goal_changes where id=p_request and athlete_id=a.id for update;
  if r.id is null or r.revision is distinct from p_revision then raise exception 'GOAL_CHANGE_STALE'; end if;
  if p_action='SUBMIT' then
   if not own or r.status<>'PENDING_ATHLETE' then raise exception 'GOAL_CHANGE_SUBMIT_FORBIDDEN' using errcode='42501'; end if;
   if jsonb_typeof(p_answers) is distinct from 'object' or length(p_answers::text)>9000 then raise exception 'GOAL_CHANGE_ANSWERS_INVALID'; end if;
   if coalesce(p_answers->>'goal','') not in('Pérdida de Grasa','Ganancia Muscular','Recomposición')
     or p_answers->>'goal'=r.before_profile->>'goal'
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
end; $$;
revoke all on function public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text) from public,anon;
grant execute on function public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text) to authenticated;

-- An onboarded athlete cannot bypass the approval by directly editing the goal.
create function private.genesis_guard_athlete_goal_change() returns trigger language plpgsql set search_path='' as $$
begin
 if old.is_onboarded and auth.uid()=old.user_id and new.goal is distinct from old.goal then
  raise exception 'GOAL_CHANGE_COACH_APPROVAL_REQUIRED' using errcode='42501';
 end if;
 return new;
end; $$;
revoke all on function private.genesis_guard_athlete_goal_change() from public,anon,authenticated;
create trigger trg_genesis_guard_athlete_goal_change before update of goal on public.athletes_profile for each row execute function private.genesis_guard_athlete_goal_change();
commit;
