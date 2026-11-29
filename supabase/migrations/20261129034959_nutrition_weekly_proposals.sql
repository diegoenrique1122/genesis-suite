begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.athlete_nutrition_meals
  add column week_day smallint not null default 0
  check (week_day between 0 and 7);

alter table public.athlete_nutrition_meals
  drop constraint athlete_nutrition_meals_version_id_day_type_meal_number_key;

alter table public.athlete_nutrition_meals
  add constraint athlete_nutrition_meals_week_schedule_key
  unique (version_id, week_day, day_type, meal_number);

comment on column public.athlete_nutrition_meals.week_day is
  'ISO weekday 1=Monday through 7=Sunday; 0 is the backward-compatible all-week fallback.';

create or replace function private.genesis_nutrition_write(
  p_action text, p_program_id uuid, p_version_id uuid,
  p_expected_revision integer, p_payload jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_program public.athlete_programs%rowtype;
  v_athlete public.athletes_profile%rowtype;
  v_coach public.coaches_profile%rowtype;
  v_plan uuid;
  v_version public.athlete_nutrition_plan_versions%rowtype;
  v_id uuid;
  v_number integer;
  v_meal jsonb;
  v_item jsonb;
  v_meal_id uuid;
  v_decision text;
  v_note text;
begin
  if v_actor is null then raise exception 'GENESIS_NUTRITION_AUTH_REQUIRED'; end if;
  if p_action is null or p_action not in ('SAVE','SUBMIT','REVIEW') then
    raise exception 'GENESIS_NUTRITION_ACTION_INVALID';
  end if;
  select u.role::text into v_role from public.users_master u
  where u.id=v_actor and u.account_status::text='ACTIVE' for share;
  if v_role is null or v_role not in ('COACH','SUPER_ADMIN') then
    raise exception 'GENESIS_NUTRITION_ACTOR_FORBIDDEN';
  end if;
  select * into v_program from public.athlete_programs where id=p_program_id for update;
  if not found then raise exception 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN'; end if;
  select * into v_athlete from public.athletes_profile where id=v_program.athlete_id for share;
  if not found then raise exception 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN'; end if;
  perform 1 from public.users_master where id=v_athlete.user_id and account_status::text='ACTIVE' for share;
  if not found then raise exception 'GENESIS_NUTRITION_ATHLETE_INACTIVE'; end if;
  if v_role='COACH' then
    select * into v_coach from public.coaches_profile where id=v_program.coach_id for share;
    if not found or v_coach.user_id is distinct from v_actor
       or v_athlete.coach_id is distinct from v_coach.id
       or v_coach.b2b_plan not in ('EVOLUCION','ELITE') or v_coach.b2b_plan is null then
      raise exception 'GENESIS_NUTRITION_COACH_FORBIDDEN';
    end if;
  end if;
  if v_program.service_focus not in ('NUTRITION','BOTH') or v_program.service_focus is null
     or v_program.status not in ('SCHEDULED','ACTIVE') or v_program.status is null
     or v_program.ends_at is null or v_program.ends_at <= clock_timestamp() then
    raise exception 'GENESIS_NUTRITION_PROGRAM_NOT_WRITABLE';
  end if;
  select id into v_plan from public.athlete_nutrition_plans
  where program_id=p_program_id and athlete_id=v_program.athlete_id for update;
  if p_version_id is not null then
    select * into v_version from public.athlete_nutrition_plan_versions
    where id=p_version_id and plan_id=v_plan for update;
    if not found then raise exception 'GENESIS_NUTRITION_VERSION_FORBIDDEN'; end if;
    if p_expected_revision is null or p_expected_revision <> v_version.draft_revision then
      raise exception 'GENESIS_NUTRITION_STALE_REVISION';
    end if;
  elsif p_action <> 'SAVE' or p_expected_revision is not null then
    raise exception 'GENESIS_NUTRITION_VERSION_REQUIRED';
  end if;

  if p_action='SAVE' then
    if p_version_id is not null and v_version.status <> 'DRAFT' then
      raise exception 'GENESIS_NUTRITION_DRAFT_REQUIRED';
    end if;
    if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>1048576 then
      raise exception 'GENESIS_NUTRITION_PAYLOAD_INVALID';
    end if;
    if exists (select 1 from jsonb_object_keys(p_payload) k where k not in
      ('title','time_zone','starts_on','ends_on','target_calories_kcal',
       'target_protein_g','target_carbs_g','target_fat_g','plan_note','meals')) then
      raise exception 'GENESIS_NUTRITION_PAYLOAD_FIELD_INVALID';
    end if;
    if jsonb_typeof(p_payload->'meals') is distinct from 'array'
       or jsonb_array_length(p_payload->'meals')>60 then
      raise exception 'GENESIS_NUTRITION_MEALS_INVALID';
    end if;
    if v_plan is null then
      insert into public.athlete_nutrition_plans(athlete_id,program_id)
      values(v_program.athlete_id,p_program_id) returning id into v_plan;
    end if;
    if p_version_id is null then
      select coalesce(max(version_number),0)+1 into v_number
      from public.athlete_nutrition_plan_versions where plan_id=v_plan;
      insert into public.athlete_nutrition_plan_versions
        (plan_id,version_number,title,time_zone,authored_by)
      values(v_plan,v_number,p_payload->>'title',p_payload->>'time_zone',v_actor)
      returning * into v_version;
    end if;
    v_id := v_version.id;
    update public.athlete_nutrition_plan_versions set
      title=p_payload->>'title',time_zone=p_payload->>'time_zone',
      starts_on=(p_payload->>'starts_on')::date,
      ends_on=(p_payload->>'ends_on')::date,
      target_calories_kcal=(p_payload->>'target_calories_kcal')::numeric,
      target_protein_g=(p_payload->>'target_protein_g')::numeric,
      target_carbs_g=(p_payload->>'target_carbs_g')::numeric,
      target_fat_g=(p_payload->>'target_fat_g')::numeric,
      plan_note=coalesce(p_payload->>'plan_note',''),
      draft_revision=draft_revision+case when p_version_id is null then 0 else 1 end
    where id=v_id returning * into v_version;
    delete from public.athlete_nutrition_meals where version_id=v_id;
    for v_meal in select value from jsonb_array_elements(p_payload->'meals') loop
      if jsonb_typeof(v_meal) is distinct from 'object' then
        raise exception 'GENESIS_NUTRITION_MEAL_INVALID';
      end if;
      if exists (select 1 from jsonb_object_keys(v_meal) k where k not in
        ('week_day','day_type','meal_number','title','local_time','instructions','items')) then
        raise exception 'GENESIS_NUTRITION_MEAL_FIELD_INVALID';
      end if;
      if jsonb_typeof(v_meal->'items') is distinct from 'array'
         or jsonb_array_length(v_meal->'items')>100 then
        raise exception 'GENESIS_NUTRITION_ITEMS_INVALID';
      end if;
      insert into public.athlete_nutrition_meals
        (version_id,week_day,day_type,meal_number,title,local_time,instructions)
      values(v_id,coalesce((v_meal->>'week_day')::smallint,0),
        coalesce(v_meal->>'day_type','EVERY_DAY'),(v_meal->>'meal_number')::integer,
        v_meal->>'title',(v_meal->>'local_time')::time,coalesce(v_meal->>'instructions',''))
      returning id into v_meal_id;
      for v_item in select value from jsonb_array_elements(v_meal->'items') loop
        if jsonb_typeof(v_item) is distinct from 'object' then
          raise exception 'GENESIS_NUTRITION_ITEM_INVALID';
        end if;
        if exists (select 1 from jsonb_object_keys(v_item) k where k not in
          ('position','food_name','quantity','quantity_unit','portion_description',
           'preparation','calories_kcal','protein_g','carbs_g','fat_g',
           'nutrient_source','source_reference')) then
          raise exception 'GENESIS_NUTRITION_ITEM_FIELD_INVALID';
        end if;
        insert into public.athlete_nutrition_meal_items
          (meal_id,position,food_name,quantity,quantity_unit,portion_description,
           preparation,calories_kcal,protein_g,carbs_g,fat_g,nutrient_source,source_reference)
        values(v_meal_id,(v_item->>'position')::integer,v_item->>'food_name',
          (v_item->>'quantity')::numeric,v_item->>'quantity_unit',
          v_item->>'portion_description',coalesce(v_item->>'preparation',''),
          (v_item->>'calories_kcal')::numeric,(v_item->>'protein_g')::numeric,
          (v_item->>'carbs_g')::numeric,(v_item->>'fat_g')::numeric,
          coalesce(v_item->>'nutrient_source','COACH_DECLARED'),v_item->>'source_reference');
      end loop;
    end loop;
  elsif p_action='SUBMIT' then
    if v_version.status <> 'DRAFT' then raise exception 'GENESIS_NUTRITION_DRAFT_REQUIRED'; end if;
    update public.athlete_nutrition_plan_versions
    set status='PENDING_REVIEW',submitted_at=clock_timestamp()
    where id=p_version_id returning * into v_version;
  else
    if v_version.status <> 'PENDING_REVIEW' then raise exception 'GENESIS_NUTRITION_PENDING_REQUIRED'; end if;
    v_decision := p_payload->>'decision';
    v_note := btrim(p_payload->>'note');
    if v_decision is null or v_decision not in ('APPROVED','REJECTED')
       or v_note is null or length(v_note) not between 1 and 4000 then
      raise exception 'GENESIS_NUTRITION_REVIEW_INVALID';
    end if;
    update public.athlete_nutrition_plan_versions set
      status=v_decision,reviewed_by=v_actor,reviewed_at=clock_timestamp(),review_note=v_note
    where id=p_version_id returning * into v_version;
  end if;
  return jsonb_build_object('plan_id',v_plan,'version_id',v_version.id,
    'version_number',v_version.version_number,'draft_revision',v_version.draft_revision,
    'status',v_version.status);
end;
$function$;

create function private.genesis_nutrition_read_weekly(p_program_id uuid,p_day_type text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_program public.athlete_programs%rowtype;
  v_athlete public.athletes_profile%rowtype;
  v_plan public.athlete_nutrition_plans%rowtype;
  v_version public.athlete_nutrition_plan_versions%rowtype;
  v_now timestamptz := statement_timestamp();
  v_state text;
  v_day_type text;
  v_week_day smallint;
  v_resolved_week_day smallint;
  v_meals jsonb := '[]'::jsonb;
  v_effective jsonb := null;
begin
  if v_actor is null then raise exception 'GENESIS_NUTRITION_AUTH_REQUIRED'; end if;
  select role::text into v_role from public.users_master
    where id=v_actor and account_status::text='ACTIVE';
  if v_role is null then raise exception 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN'; end if;
  select * into v_program from public.athlete_programs where id=p_program_id;
  if not found then raise exception 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN'; end if;
  select * into v_athlete from public.athletes_profile where id=v_program.athlete_id;
  if not found or not exists (select 1 from public.users_master
      where id=v_athlete.user_id and account_status::text='ACTIVE') then
    raise exception 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN';
  end if;
  if not (v_role='SUPER_ADMIN'
    or (v_role in ('ATHLETE','COACH') and v_athlete.user_id=v_actor)
    or (v_role='COACH' and exists (select 1 from public.coaches_profile c
      where c.id=v_program.coach_id and c.id=v_athlete.coach_id and c.user_id=v_actor
      and c.b2b_plan in ('IGNICION','EVOLUCION','ELITE')))) then
    raise exception 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN';
  end if;
  if p_day_type is null or p_day_type not in ('EVERY_DAY','TRAINING_DAY','REST_DAY') then
    raise exception 'GENESIS_NUTRITION_DAY_TYPE_INVALID';
  end if;
  if v_program.service_focus is null or v_program.service_focus not in ('NUTRITION','BOTH') then
    return jsonb_build_object('program_id',p_program_id,'state','PROGRAM_NOT_NUTRITION',
      'evaluated_at',v_now,'effective_plan',null);
  end if;
  select * into v_plan from public.athlete_nutrition_plans
    where program_id=p_program_id and athlete_id=v_program.athlete_id;
  select * into v_version from public.athlete_nutrition_plan_versions
    where id=v_plan.active_version_id and plan_id=v_plan.id and status='APPROVED';
  v_state := private.genesis_nutrition_effective_state(v_program.status::text,
    v_program.starts_at,v_program.ends_at,v_version.starts_on,v_version.ends_on,
    v_version.time_zone,v_now);
  if v_state='NO_SELECTION' and v_plan.id is null then v_state := 'NO_PLAN'; end if;
  if v_state='EFFECTIVE' then
    v_week_day := extract(isodow from (v_now at time zone v_version.time_zone))::smallint;
    v_resolved_week_day := case when exists (
      select 1 from public.athlete_nutrition_meals m
      where m.version_id=v_version.id and m.week_day=v_week_day
        and m.day_type in (p_day_type,'EVERY_DAY')
    ) then v_week_day else 0 end;
    v_day_type := case when exists (
      select 1 from public.athlete_nutrition_meals m
      where m.version_id=v_version.id and m.week_day=v_resolved_week_day and m.day_type=p_day_type
    ) then p_day_type else 'EVERY_DAY' end;
    select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('items',
      (select coalesce(jsonb_agg(to_jsonb(i) order by i.position),'[]'::jsonb)
       from public.athlete_nutrition_meal_items i where i.meal_id=m.id))
      order by m.meal_number),'[]'::jsonb) into v_meals
    from public.athlete_nutrition_meals m
    where m.version_id=v_version.id and m.week_day=v_resolved_week_day and m.day_type=v_day_type;
    if jsonb_array_length(v_meals)=0 then
      v_state := 'NO_MEALS_FOR_DAY';
    else
      v_effective := jsonb_build_object('version_id',v_version.id,
        'version_number',v_version.version_number,'title',v_version.title,
        'time_zone',v_version.time_zone,'local_date',(v_now at time zone v_version.time_zone)::date,
        'starts_on',v_version.starts_on,'ends_on',v_version.ends_on,
        'target_calories_kcal',v_version.target_calories_kcal,
        'target_protein_g',v_version.target_protein_g,'target_carbs_g',v_version.target_carbs_g,
        'target_fat_g',v_version.target_fat_g,'plan_note',v_version.plan_note,
        'resolved_week_day',v_resolved_week_day,'resolved_day_type',v_day_type,'meals',v_meals);
    end if;
  end if;
  return jsonb_build_object('program_id',p_program_id,'plan_id',v_plan.id,'state',v_state,
    'evaluated_at',v_now,'program_status',v_program.status,
    'program_starts_at',v_program.starts_at,'program_ends_at',v_program.ends_at,
    'selected_version_id',v_version.id,'selection_revision',v_plan.selection_revision,
    'selected_starts_on',v_version.starts_on,'selected_ends_on',v_version.ends_on,
    'selected_time_zone',v_version.time_zone,'requested_day_type',p_day_type,
    'effective_plan',v_effective);
end;
$function$;

create or replace function public.genesis_get_effective_nutrition_plan(p_program_id uuid,p_day_type text)
returns jsonb language sql stable security invoker set search_path = ''
as $function$
  select private.genesis_nutrition_read_weekly(p_program_id,p_day_type);
$function$;

revoke all on function private.genesis_nutrition_read_weekly(uuid,text) from public,anon,authenticated;
grant execute on function private.genesis_nutrition_read_weekly(uuid,text) to authenticated;

create or replace function public.genesis_nutrition_survey(p_athlete uuid default null, p_action text default 'READ',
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
 elsif p_action<>'READ' then raise exception 'NUTRITION_SURVEY_INVALID_ACTION';
 end if;
 select jsonb_build_object('revision',revision,'answers',answers,'answeredAt',answered_at) into latest
 from private.nutrition_survey_answers where athlete_id=a.id order by revision desc limit 1;
 return jsonb_build_object('revision',r.revision,'pending',r.pending,'latest',latest,
 'profileGoal',a.goal,'legacyPreferences',a.food_preferences,
 'profile',jsonb_build_object('age',a.age,'weight',a.weight,'height',a.height,'gender',a.gender,'goal',a.goal));
end;
$$;

commit;
