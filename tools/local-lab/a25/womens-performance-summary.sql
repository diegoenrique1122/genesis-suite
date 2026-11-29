\set ON_ERROR_STOP on

begin;

do $$
declare
  a public.athletes_profile;
  coach_user uuid;
  athlete_view jsonb;
  coach_view jsonb;
begin
  select ap.* into a
  from public.athletes_profile ap
  join public.coaches_profile c on c.id = ap.coach_id
  join public.users_master au on au.id = ap.user_id and au.account_status::text = 'ACTIVE'
  join public.users_master cu on cu.id = c.user_id and cu.role::text = 'COACH' and cu.account_status::text = 'ACTIVE'
  where ap.is_onboarded = true
  limit 1;

  if a.id is null then raise exception 'WOMENS_TEST_FIXTURE_MISSING'; end if;
  select c.user_id into coach_user from public.coaches_profile c where c.id = a.coach_id;

  update public.athletes_profile
  set gender = 'Femenino', b2c_plan = 'ELITE'
  where id = a.id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', a.user_id, 'role', 'authenticated')::text, true);
  perform public.genesis_womens_performance_checkin(current_date - 2, true, 2::smallint, 2::smallint, array['CRAMPS']);
  perform public.genesis_womens_performance_checkin(current_date - 1, false, 3::smallint, 2::smallint, array[]::text[]);
  perform public.genesis_womens_performance_checkin(current_date, false, 2::smallint, 3::smallint, array['FATIGUE']);
  perform public.genesis_womens_performance_share('NUTRITION', true);
  athlete_view := public.genesis_womens_performance_read(null);

  if jsonb_array_length(athlete_view->'checkins') <> 3 then
    raise exception 'WOMENS_ATHLETE_PRIVATE_CHECKINS_MISSING';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', coach_user, 'role', 'authenticated')::text, true);
  coach_view := public.genesis_womens_performance_read(a.id);

  if coach_view ? 'checkins' or coach_view->'share'->'summary' is null then
    raise exception 'WOMENS_COACH_PRIVACY_CONTRACT_BROKEN';
  end if;
  if (coach_view->'share'->'summary'->>'observedDays')::integer <> 3
    or (coach_view->'share'->'summary'->>'symptomDays')::integer <> 2 then
    raise exception 'WOMENS_COACH_SUMMARY_INCORRECT';
  end if;
  if (coach_view->'share'->'summary')::text ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}' then
    raise exception 'WOMENS_COACH_SUMMARY_LEAKS_DATE';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', a.user_id, 'role', 'authenticated')::text, true);
  perform public.genesis_womens_performance_share('TRAINING', false);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', coach_user, 'role', 'authenticated')::text, true);
  coach_view := public.genesis_womens_performance_read(a.id);
  if coach_view->'share'->'summary' <> 'null'::jsonb then
    raise exception 'WOMENS_SUMMARY_WITHOUT_CONSENT';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', a.user_id, 'role', 'authenticated')::text, true);
  perform public.genesis_womens_performance_share(null, false);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', coach_user, 'role', 'authenticated')::text, true);
  coach_view := public.genesis_womens_performance_read(a.id);
  if (coach_view->>'available')::boolean then
    raise exception 'WOMENS_REVOKED_SHARE_VISIBLE';
  end if;

  raise notice 'PASS WOMENS PERFORMANCE: private diary, consent and aggregate summary';
end;
$$;

rollback;

