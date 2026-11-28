begin;
create table private.nutrition_survey_requests (
 athlete_id uuid primary key references public.athletes_profile(id) on delete cascade,
 revision integer not null default 1,
 pending boolean not null default true,
 requested_at timestamptz not null default now()
);
create table private.nutrition_survey_answers (
 athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
 revision integer not null,
 answers jsonb not null,
 answered_at timestamptz not null default now(),
 primary key(athlete_id, revision)
);
alter table private.nutrition_survey_requests enable row level security;
alter table private.nutrition_survey_answers enable row level security;
revoke all on private.nutrition_survey_requests, private.nutrition_survey_answers from public, anon, authenticated;

create function public.genesis_nutrition_survey(p_athlete uuid default null, p_action text default 'READ',
 p_revision integer default null, p_answers jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
   if jsonb_typeof(p_answers) is distinct from 'object'
     or length(p_answers::text)>6000
     or coalesce(length(trim(p_answers->>'goal')),0) not between 1 and 250
     or coalesce(length(trim(p_answers->>'foods')),0) not between 1 and 2000
     or coalesce(p_answers->>'meals','') not in ('2','3','4','5','6')
     or jsonb_typeof(p_answers->'allergies') is distinct from 'string'
     or jsonb_typeof(p_answers->'avoid') is distinct from 'string'
     or jsonb_typeof(p_answers->'schedule') is distinct from 'string'
   then raise exception 'NUTRITION_SURVEY_INVALID'; end if;
   insert into private.nutrition_survey_answers(athlete_id,revision,answers) values(a.id,r.revision,p_answers);
   update private.nutrition_survey_requests set pending=false where athlete_id=a.id returning * into r;
 elsif p_action<>'READ' then raise exception 'NUTRITION_SURVEY_INVALID_ACTION';
 end if;
 select jsonb_build_object('revision',revision,'answers',answers,'answeredAt',answered_at) into latest
 from private.nutrition_survey_answers where athlete_id=a.id order by revision desc limit 1;
 return jsonb_build_object('revision',r.revision,'pending',r.pending,'latest',latest,
 'profileGoal',a.goal,'legacyPreferences',a.food_preferences);
end;
$$;
revoke all on function public.genesis_nutrition_survey(uuid,text,integer,jsonb) from public,anon;
grant execute on function public.genesis_nutrition_survey(uuid,text,integer,jsonb) to authenticated;
commit;
