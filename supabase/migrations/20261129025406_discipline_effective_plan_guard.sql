-- A selected/approved plan is not necessarily effective today. Require the
-- same effective-plan contract used by El Arquitecto before accepting a
-- versioned discipline check-in.

do $migration$
declare
  v_definition text;
  v_old_block text := $old$
    if not exists (
      select 1
      from public.athlete_nutrition_plans p
      join public.athlete_nutrition_plan_versions v
        on v.id = p.active_version_id and v.plan_id = p.id
      where p.athlete_id = v_athlete_id
        and v.id = v_plan_version_id
        and v.status = 'APPROVED'
    ) then
      raise exception 'GENESIS_DISCIPLINE: selected nutrition version is not approved for athlete';
    end if;
    select count(*)::integer into v_expected_meal_count
$old$;
  v_new_block text := $new$
    select public.genesis_get_effective_nutrition_plan(
      p.program_id,
      v_resolved_day_type
    ) into v_effective_plan
    from public.athlete_nutrition_plans p
    where p.athlete_id = v_athlete_id
      and p.active_version_id = v_plan_version_id;

    if coalesce(v_effective_plan ->> 'state', '') <> 'EFFECTIVE'
       or v_effective_plan #>> '{effective_plan,version_id}'
          is distinct from v_plan_version_id::text
       or v_effective_plan #>> '{effective_plan,resolved_day_type}'
          is distinct from v_resolved_day_type
    then
      raise exception 'GENESIS_DISCIPLINE: selected nutrition version is not effective for athlete';
    end if;

    select count(*)::integer into v_expected_meal_count
$new$;
begin
  select pg_catalog.pg_get_functiondef(
    'public.save_daily_discipline_checkin(jsonb)'::regprocedure
  ) into v_definition;

  if position('  v_normalized jsonb;' in v_definition) = 0
     or position(v_old_block in v_definition) = 0
  then
    raise exception 'GENESIS_DISCIPLINE_EFFECTIVE_GUARD_BASELINE_MISMATCH';
  end if;

  v_definition := replace(
    v_definition,
    '  v_normalized jsonb;',
    '  v_effective_plan jsonb;' || chr(10) || '  v_normalized jsonb;'
  );
  v_definition := replace(v_definition, v_old_block, v_new_block);
  execute v_definition;
end;
$migration$;

comment on function public.save_daily_discipline_checkin(jsonb) is
'Genesis discipline schema v4: binds independent declaration/evidence to the currently effective selected nutrition version; legacy unversioned check-ins remain accepted.';
