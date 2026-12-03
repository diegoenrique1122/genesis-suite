-- GENESIS OS — F3.1 · Reversión de 20261202181702_genesis_f3_discipline_legacy_write_closure.
--
-- Devuelve EXACTAMENTE el estado de 20261202161645 (F3): las definiciones se copian literalmente del catálogo de revisión
-- (espejo Docker genesis-f3) y de la migración de F3; se restauran INSERT/UPDATE de public.daily_logs a authenticated y
-- service_role. No cambia ningún dato.
--
-- Atención: revertir REABRE el camino antiguo (RPC anterior, escritura directa del registro diario y del resumen en el perfil),
-- que la verificación adversarial demostró capaz de eludir las garantías de F3. Solo como emergencia y de forma temporal; se
-- prefiere corregir hacia delante.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if coalesce(obj_description('public.save_daily_discipline_checkin(jsonb)'::regprocedure, 'pg_proc'), '') not like 'F3.1%' then
    raise exception 'GENESIS_F3_1_NOT_APPLIED';
  end if;
end
$preflight$;

create temp table f3_1_revert_before on commit drop as
select (select md5(coalesce(string_agg(id::text || ':' || coalesce(habits_data::text, ''), ',' order by id), '')) from public.daily_logs) as logs_hash;

-- Definición vigente antes de F3.1 (catálogo de revisión).
CREATE OR REPLACE FUNCTION public.save_daily_discipline_checkin(p_payload jsonb)
 RETURNS TABLE(log_date date, saved_at timestamp with time zone, athlete_profile_id uuid, saved_payload jsonb)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_athlete_id uuid;
  v_now timestamptz;
  v_today date;
  v_time_zone text;
  v_water_text text;
  v_sleep_text text;
  v_steps_text text;
  v_water numeric;
  v_sleep numeric;
  v_steps integer;
  v_training_status text;
  v_difficulty_note text;
  v_meal jsonb;
  v_meals jsonb := '[]'::jsonb;
  v_meal_num integer;
  v_meal_status text;
  v_photo_path text;
  v_photo_url text;
  v_seen_meals integer[] := array[]::integer[];
  v_plan_version_id uuid;
  v_meal_version_id uuid;
  v_meal_id uuid;
  v_resolved_day_type text;
  v_meal_title text;
  v_planned_local_time time;
  v_expected_meal_count integer;
  v_effective_plan jsonb;
  v_normalized jsonb;
begin
  if v_uid is null then
    raise exception 'GENESIS_DISCIPLINE: authentication required';
  end if;

  if not exists (
    select 1 from public.users_master um
    where um.id = v_uid
      and um.role::text = 'ATHLETE'
      and um.account_status::text = 'ACTIVE'
  ) then
    raise exception 'GENESIS_DISCIPLINE: active athlete identity required';
  end if;

  select ap.id into v_athlete_id
  from public.athletes_profile ap
  where ap.user_id = v_uid
  limit 1;

  if v_athlete_id is null then
    raise exception 'GENESIS_DISCIPLINE: athlete profile not found';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'GENESIS_DISCIPLINE: payload must be a JSON object';
  end if;
  if pg_column_size(p_payload) > 32768 then
    raise exception 'GENESIS_DISCIPLINE: payload too large';
  end if;

  v_time_zone := nullif(trim(coalesce(p_payload ->> 'time_zone', '')), '');
  if v_time_zone is null or length(v_time_zone) > 100 then
    raise exception 'GENESIS_DISCIPLINE: valid time_zone is required';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_timezone_names tz where tz.name = v_time_zone
  ) then
    raise exception 'GENESIS_DISCIPLINE: unsupported time_zone';
  end if;

  if jsonb_typeof(coalesce(p_payload -> 'metrics', '{}'::jsonb)) <> 'object' then
    raise exception 'GENESIS_DISCIPLINE: metrics must be an object';
  end if;
  if jsonb_typeof(coalesce(p_payload -> 'training', '{}'::jsonb)) <> 'object' then
    raise exception 'GENESIS_DISCIPLINE: training must be an object';
  end if;
  if jsonb_typeof(coalesce(p_payload -> 'meals', '[]'::jsonb)) <> 'array' then
    raise exception 'GENESIS_DISCIPLINE: meals must be an array';
  end if;

  v_water_text := nullif(trim(p_payload #>> '{metrics,water}'), '');
  v_sleep_text := nullif(trim(p_payload #>> '{metrics,sleep}'), '');
  v_steps_text := nullif(trim(p_payload #>> '{metrics,steps}'), '');
  if v_water_text is null or v_water_text !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'GENESIS_DISCIPLINE: water must be numeric';
  end if;
  if v_sleep_text is null or v_sleep_text !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'GENESIS_DISCIPLINE: sleep must be numeric';
  end if;
  if v_steps_text is null or v_steps_text !~ '^[0-9]+$' then
    raise exception 'GENESIS_DISCIPLINE: steps must be a whole number';
  end if;
  v_water := v_water_text::numeric;
  v_sleep := v_sleep_text::numeric;
  v_steps := v_steps_text::integer;
  if v_water < 0 or v_water > 20 then
    raise exception 'GENESIS_DISCIPLINE: water outside accepted range 0..20 L';
  end if;
  if v_sleep < 0 or v_sleep > 24 then
    raise exception 'GENESIS_DISCIPLINE: sleep outside accepted range 0..24 h';
  end if;
  if v_steps < 0 or v_steps > 200000 then
    raise exception 'GENESIS_DISCIPLINE: steps outside accepted range 0..200000';
  end if;

  v_training_status := upper(trim(coalesce(p_payload #>> '{training,completed}', '')));
  if v_training_status not in ('YES', 'PARTIAL', 'NO') then
    raise exception 'GENESIS_DISCIPLINE: invalid training completion status';
  end if;
  v_difficulty_note := nullif(trim(coalesce(
    p_payload #>> '{training,difficulty_note}', ''
  )), '');
  if length(coalesce(v_difficulty_note, '')) > 1000 then
    raise exception 'GENESIS_DISCIPLINE: difficulty note too long';
  end if;

  v_expected_meal_count := jsonb_array_length(p_payload -> 'meals');
  if v_expected_meal_count < 1 or v_expected_meal_count > 6 then
    raise exception 'GENESIS_DISCIPLINE: between 1 and 6 meal records are required';
  end if;

  begin
    v_plan_version_id := nullif(trim(coalesce(p_payload ->> 'plan_version_id', '')), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'GENESIS_DISCIPLINE: invalid plan version';
  end;
  v_resolved_day_type := nullif(trim(coalesce(p_payload ->> 'resolved_day_type', '')), '');

  if v_plan_version_id is not null then
    if v_resolved_day_type not in ('EVERY_DAY', 'TRAINING_DAY', 'REST_DAY') then
      raise exception 'GENESIS_DISCIPLINE: valid resolved day type is required';
    end if;
    select public.genesis_get_effective_nutrition_plan(
      p.program_id,
      v_resolved_day_type
    ) into v_effective_plan
    from public.athlete_nutrition_plans p
    where p.athlete_id = v_athlete_id
      and exists (select 1 from public.athlete_nutrition_plan_versions pv
        where pv.id = v_plan_version_id and pv.plan_id = p.id);

    if coalesce(v_effective_plan ->> 'state', '') <> 'EFFECTIVE'
       or v_effective_plan #>> '{effective_plan,version_id}'
          is distinct from v_plan_version_id::text
       or v_effective_plan #>> '{effective_plan,resolved_day_type}'
          is distinct from v_resolved_day_type
    then
      raise exception 'GENESIS_DISCIPLINE: selected nutrition version is not effective for athlete';
    end if;

    select count(*)::integer into v_expected_meal_count
    from public.athlete_nutrition_meals m
    where m.version_id = v_plan_version_id
      and m.day_type = v_resolved_day_type
      and m.week_day = (v_effective_plan #>> '{effective_plan,resolved_week_day}')::smallint;
    if v_expected_meal_count < 1 or v_expected_meal_count > 6
       or v_expected_meal_count <> jsonb_array_length(p_payload -> 'meals') then
      raise exception 'GENESIS_DISCIPLINE: meal records do not match selected nutrition version';
    end if;
  elsif v_resolved_day_type is not null then
    raise exception 'GENESIS_DISCIPLINE: day type requires a nutrition version';
  end if;

  for v_meal in select value from jsonb_array_elements(p_payload -> 'meals')
  loop
    if jsonb_typeof(v_meal) <> 'object' then
      raise exception 'GENESIS_DISCIPLINE: each meal must be an object';
    end if;
    begin
      v_meal_num := (v_meal ->> 'meal_num')::integer;
    exception when others then
      raise exception 'GENESIS_DISCIPLINE: invalid meal number';
    end;
    if v_meal_num < 1 or v_meal_num > 20 then
      raise exception 'GENESIS_DISCIPLINE: meal number outside 1..20';
    end if;
    if v_meal_num = any(v_seen_meals) then
      raise exception 'GENESIS_DISCIPLINE: duplicate meal number %', v_meal_num;
    end if;
    v_seen_meals := array_append(v_seen_meals, v_meal_num);

    v_meal_status := upper(trim(coalesce(v_meal ->> 'status', 'PENDING')));
    if v_meal_status not in ('YES', 'PARTIAL', 'NO', 'PENDING') then
      raise exception 'GENESIS_DISCIPLINE: invalid meal status';
    end if;

    v_meal_id := null;
    v_meal_version_id := null;
    v_meal_title := null;
    v_planned_local_time := null;
    if v_plan_version_id is not null then
      begin
        v_meal_id := nullif(trim(coalesce(v_meal ->> 'meal_id', '')), '')::uuid;
        v_meal_version_id := nullif(trim(coalesce(v_meal ->> 'plan_version_id', '')), '')::uuid;
      exception when invalid_text_representation then
        raise exception 'GENESIS_DISCIPLINE: invalid prescribed meal identity';
      end;
      if v_meal_version_id is distinct from v_plan_version_id then
        raise exception 'GENESIS_DISCIPLINE: mixed nutrition versions are not allowed';
      end if;
      select m.title, m.local_time
        into v_meal_title, v_planned_local_time
      from public.athlete_nutrition_meals m
      where m.id = v_meal_id
        and m.version_id = v_plan_version_id
        and m.day_type = v_resolved_day_type
        and m.meal_number = v_meal_num
        and m.week_day = (v_effective_plan #>> '{effective_plan,resolved_week_day}')::smallint;
      if not found then
        raise exception 'GENESIS_DISCIPLINE: meal is not part of selected nutrition version';
      end if;
    elsif nullif(trim(coalesce(v_meal ->> 'meal_id', '')), '') is not null
       or nullif(trim(coalesce(v_meal ->> 'plan_version_id', '')), '') is not null then
      raise exception 'GENESIS_DISCIPLINE: prescribed identity requires nutrition context';
    end if;

    v_photo_path := nullif(trim(coalesce(v_meal ->> 'photo_path', '')), '');
    v_photo_url := nullif(trim(coalesce(v_meal ->> 'photo_url', '')), '');
    if v_photo_path is null and v_photo_url is not null
       and v_photo_url like '%/storage/v1/object/public/athlete_evidence/%' then
      v_photo_path := split_part(
        v_photo_url, '/storage/v1/object/public/athlete_evidence/', 2
      );
    end if;
    if v_photo_path is not null then
      if length(v_photo_path) > 1024 or v_photo_path like '%://%'
         or v_photo_path like '/%' then
        raise exception 'GENESIS_DISCIPLINE: invalid meal photo path';
      end if;
      if private.athlete_id_from_evidence_object_name(v_photo_path)
         is distinct from v_athlete_id then
        raise exception 'GENESIS_DISCIPLINE: meal photo path is outside athlete scope';
      end if;
      if not exists (
        select 1 from storage.objects so
        where so.bucket_id = 'athlete_evidence' and so.name = v_photo_path
      ) then
        raise exception 'GENESIS_DISCIPLINE: meal photo object does not exist';
      end if;
    end if;

    v_meals := v_meals || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'meal_num', v_meal_num,
      'status', v_meal_status,
      'photo_path', v_photo_path,
      'meal_id', v_meal_id,
      'plan_version_id', v_meal_version_id,
      'meal_title', v_meal_title,
      'planned_local_time', v_planned_local_time,
      'resolved_day_type', v_resolved_day_type
    )));
  end loop;

  v_now := clock_timestamp();
  v_today := pg_catalog.timezone(v_time_zone, v_now)::date;
  v_normalized := jsonb_build_object(
    'schema_version', 4,
    'source', 'MANUAL_DISCIPLINE',
    'time_zone', v_time_zone,
    'plan_version_id', v_plan_version_id,
    'resolved_day_type', v_resolved_day_type,
    'metrics', jsonb_build_object('water', v_water, 'sleep', v_sleep, 'steps', v_steps),
    'training', jsonb_build_object(
      'completed', v_training_status, 'difficulty_note', v_difficulty_note
    ),
    'meals', v_meals,
    'last_updated', v_now
  );

  insert into public.daily_logs (user_id, log_date, compliance_score, habits_data)
  values (v_uid, v_today, null, v_normalized)
  on conflict on constraint daily_logs_user_id_log_date_key
  do update set compliance_score = null, habits_data = excluded.habits_data;

  update public.athletes_profile
  set discipline_metrics = v_normalized
  where id = v_athlete_id;

  return query select v_today, v_now, v_athlete_id, v_normalized;
end;
$function$;
comment on function public.save_daily_discipline_checkin(jsonb) is
  'Genesis discipline schema v4: binds independent declaration/evidence to the currently effective selected nutrition version; legacy unversioned check-ins remain accepted.';

-- Guarda de F3 (20261202161645).
create or replace function private.genesis_discipline_guard_record()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if coalesce(current_setting('genesis.discipline_writer', true), '') <> 'f3'
     and (coalesce(new.habits_data ->> 'schema_version', '') = '5'
          or (tg_op = 'UPDATE' and coalesce(old.habits_data ->> 'schema_version', '') = '5')) then
    raise exception 'GENESIS_DISCIPLINE_RECORD_REQUIRES_F3' using errcode = '55000';
  end if;
  return new;
end;
$$;

-- Archivo del resumen de Disciplina (F0, catálogo de revisión).
CREATE OR REPLACE FUNCTION private.genesis_archive_discipline_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.discipline_metrics is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'GENESIS_DISCIPLINE_SNAPSHOT_PRIVATE' using errcode = '42501';
  end if;

  insert into private.athlete_discipline_snapshots (athlete_id, payload, updated_at)
  values (new.id, new.discipline_metrics, pg_catalog.now())
  on conflict (athlete_id) do update
    set payload = excluded.payload, updated_at = excluded.updated_at;

  new.discipline_metrics := null;
  return new;
end;
$function$;

grant insert, update on table public.daily_logs to authenticated, service_role;

do $final$
begin
  if (select logs_hash from f3_1_revert_before) <> (select md5(coalesce(string_agg(id::text || ':' || coalesce(habits_data::text, ''), ',' order by id), '')) from public.daily_logs) then
    raise exception 'GENESIS_F3_1_REVERT_DATA_CHANGED';
  end if;
  if coalesce(obj_description('public.save_daily_discipline_checkin(jsonb)'::regprocedure, 'pg_proc'), '') like 'F3.1%'
     or not has_table_privilege('authenticated', 'public.daily_logs', 'insert')
     or not has_table_privilege('service_role', 'public.daily_logs', 'update') then
    raise exception 'GENESIS_F3_1_REVERT_INCOMPLETE';
  end if;
end
$final$;

commit;
