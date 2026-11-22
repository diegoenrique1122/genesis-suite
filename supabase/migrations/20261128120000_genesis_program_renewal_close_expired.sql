-- GENESIS OS — PROGRAM RENEWAL (F1.3 continuity): close an expired program when the assigned coach renews
--
-- Problem (contract docs/GENESIS_F1_2_ALTA_PROGRAMA_CONTINUIDAD.md, gap G1): nothing changes a program to EXPIRED when
-- its end date passes, and genesis_coach_activate_athlete_program refuses to create another program while one is
-- "open" by status, so an expired program (still ACTIVE) can never be renewed.
--
-- Change: redefines ONLY public.genesis_coach_activate_athlete_program (same signature; CREATE OR REPLACE keeps ACL,
-- owner and comment). After all authority and validation checks, and under the athlete row lock the function already
-- takes, an open program (SCHEDULED, ACTIVE or PAUSED) whose ends_at <= now() is updated to EXPIRED and the next program is
-- created in the same transaction; any failure rolls both back. The result gains `closed_program_ids`.
-- Unchanged: authority (assigned coach only), package/focus rules, duration rules, one open program per athlete
-- (a program still in force keeps blocking), the unique partial index, and every other table. No dates, routines or
-- sessions are modified. Rows already set to EXPIRED are legitimate state and are not undone by reverting the function.
-- Not applied to any remote project by this change.

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n
      on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'genesis_coach_activate_athlete_program'
      and pg_catalog.pg_get_function_identity_arguments(p.oid) =
        'p_athlete_id uuid, p_package_tier text, p_service_focus text, p_duration_value integer, p_duration_unit text, p_starts_at timestamp with time zone'
      and p.prosecdef
      and pg_catalog.pg_get_functiondef(p.oid)
        like '%GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS%'
  ) then
    raise exception
      'GENESIS_RENEWAL_ACTIVATION_FUNCTION_MISSING';
  end if;
end
$$;


create or replace function public.genesis_coach_activate_athlete_program(
  p_athlete_id uuid,
  p_package_tier text,
  p_service_focus text,
  p_duration_value integer,
  p_duration_unit text,
  p_starts_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_user_id uuid := auth.uid();
  v_role text;
  v_actor_coach_id uuid;
  v_athlete_coach_id uuid;
  v_is_onboarded boolean;
  v_package_tier text := upper(pg_catalog.btrim(coalesce(p_package_tier, '')));
  v_service_focus text := upper(pg_catalog.btrim(coalesce(p_service_focus, '')));
  v_duration_unit text := upper(pg_catalog.btrim(coalesce(p_duration_unit, '')));
  v_starts_at timestamptz := coalesce(p_starts_at, pg_catalog.now());
  v_ends_at timestamptz;
  v_status text;
  v_program_id uuid;
  v_closed_program_ids uuid[];
begin
  if v_actor_user_id is null then
    raise exception 'GENESIS_PROGRAM_AUTH_REQUIRED';
  end if;

  v_role := private.current_user_role();

  if v_role not in ('COACH', 'SUPER_ADMIN') then
    raise exception 'GENESIS_PROGRAM_ACTOR_FORBIDDEN';
  end if;

  select
    ap.coach_id,
    coalesce(ap.is_onboarded, false)
  into
    v_athlete_coach_id,
    v_is_onboarded
  from public.athletes_profile ap
  where ap.id = p_athlete_id
  for update;

  if not found then
    raise exception 'GENESIS_PROGRAM_ATHLETE_NOT_FOUND';
  end if;

  if not v_is_onboarded or v_athlete_coach_id is null then
    raise exception 'GENESIS_PROGRAM_ATHLETE_NOT_READY';
  end if;

  if v_role = 'COACH' then
    select cp.id
    into v_actor_coach_id
    from public.coaches_profile cp
    where cp.user_id = v_actor_user_id
    limit 1;

    if v_actor_coach_id is null
       or v_actor_coach_id is distinct from v_athlete_coach_id then
      raise exception 'GENESIS_PROGRAM_COACH_NOT_ASSIGNED';
    end if;
  end if;

  if v_package_tier not in ('IGNICION', 'EVOLUCION', 'ELITE') then
    raise exception 'GENESIS_PROGRAM_INVALID_PACKAGE_TIER';
  end if;

  if not private.coach_can_assign_athlete_plan(v_package_tier) then
    raise exception 'GENESIS_PROGRAM_PACKAGE_NOT_AUTHORIZED';
  end if;

  if v_package_tier = 'IGNICION'
     and v_service_focus not in ('TRAINING', 'NUTRITION') then
    raise exception 'GENESIS_PROGRAM_IGNICION_FOCUS_REQUIRED';
  end if;

  if v_package_tier in ('EVOLUCION', 'ELITE')
     and v_service_focus <> 'BOTH' then
    raise exception 'GENESIS_PROGRAM_COMPLETE_FOCUS_REQUIRED';
  end if;

  if p_duration_value is null
     or p_duration_value not between 1 and 1200
     or v_duration_unit not in ('DAY', 'WEEK', 'MONTH', 'YEAR') then
    raise exception 'GENESIS_PROGRAM_INVALID_DURATION';
  end if;

  v_ends_at := private.genesis_program_end_at(
    v_starts_at,
    p_duration_value,
    v_duration_unit
  );

  if v_ends_at is null or v_ends_at <= v_starts_at then
    raise exception 'GENESIS_PROGRAM_INVALID_END_DATE';
  end if;

  -- Renewal: an open program whose end date has already passed is closed as
  -- EXPIRED in this same transaction, right before the next one is created.
  -- Runs only AFTER every authority and validation check above, and under
  -- the athlete row lock taken at the start, so concurrent calls are
  -- serialized and an unauthorized or invalid call never closes anything.
  -- A program that is still in force (ends_at in the future) is never
  -- touched, and PENDING_ACTIVATION (no dates) is never closed here.
  -- Dates, routines and saved sessions are not modified.
  with closed as (
    update public.athlete_programs ap
    set
      status = 'EXPIRED',
      updated_at = pg_catalog.now()
    where ap.athlete_id = p_athlete_id
      and ap.status in (
        'SCHEDULED',
        'ACTIVE',
        'PAUSED'
      )
      and ap.ends_at is not null
      and ap.ends_at <= pg_catalog.now()
    returning ap.id
  )
  select
    coalesce(
      pg_catalog.array_agg(closed.id),
      array[]::uuid[]
    )
  into v_closed_program_ids
  from closed;

  -- One open program per athlete (the partial unique index remains the backstop).
  if exists (
    select 1
    from public.athlete_programs ap
    where ap.athlete_id = p_athlete_id
      and ap.status in (
        'PENDING_ACTIVATION',
        'SCHEDULED',
        'ACTIVE',
        'PAUSED'
      )
  ) then
    raise exception 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS';
  end if;

  v_status := case
    when v_starts_at <= pg_catalog.now() then 'ACTIVE'
    else 'SCHEDULED'
  end;

  insert into public.athlete_programs (
    athlete_id,
    coach_id,
    package_tier,
    service_focus,
    duration_value,
    duration_unit,
    starts_at,
    ends_at,
    status,
    created_by
  )
  values (
    p_athlete_id,
    v_athlete_coach_id,
    v_package_tier,
    v_service_focus,
    p_duration_value,
    v_duration_unit,
    v_starts_at,
    v_ends_at,
    v_status,
    v_actor_user_id
  )
  returning id into v_program_id;

  update public.athletes_profile
  set
    b2c_plan = v_package_tier,
    program_start_date = v_starts_at,
    selected_app_single = case
      when v_service_focus = 'NUTRITION' then 'NUTRITION'
      else 'TRAINING'
    end
  where id = p_athlete_id;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'program_id', v_program_id,
    'athlete_id', p_athlete_id,
    'coach_id', v_athlete_coach_id,
    'package_tier', v_package_tier,
    'service_focus', v_service_focus,
    'duration_value', p_duration_value,
    'duration_unit', v_duration_unit,
    'starts_at', v_starts_at,
    'ends_at', v_ends_at,
    'status', v_status,
    'closed_program_ids', pg_catalog.to_jsonb(v_closed_program_ids)
  );
end;
$$;
