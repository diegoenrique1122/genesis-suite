-- GENESIS OS — F1.2 coach-initiated athlete enrolment: nominal, single-use, email-bound invitation (7 days)
--
-- Contract: docs/GENESIS_F1_2_ALTA_PROGRAMA_CONTINUIDAD.md section 5 (acceptance AC1..AC9) and
-- docs/GENESIS_F1_4_INVITACION_NOMINAL.md. Not applied to any remote project by this change.
--
-- What it adds
--   * public.coach_athlete_invitations: one row per invitation. The code is NEVER stored, only its SHA-256 (code_hash).
--     RLS is enabled with no policy and every API role loses all table privileges: the table is reachable only through
--     the SECURITY DEFINER functions below (and service_role, as for every other table).
--   * Coach RPCs (EXECUTE for authenticated; anon and public revoked; each checks the caller is an ACTIVE coach):
--       genesis_coach_create_athlete_invitation(email, package) -> returns the code ONCE
--       genesis_coach_list_athlete_invitations()                -> the caller's own invitations (no code, no hash)
--       genesis_coach_revoke_athlete_invitation(id)             -> only PENDING and only the caller's
--   * resolve_coach_invite and complete_athlete_onboarding (same signatures, owner, ACL and comment) also accept a nominal
--     code. A nominal code is valid only if: the invitation is PENDING, not past expires_at, the coach is ACTIVE and still
--     allowed to sell the invited package, and the CONFIRMED email of the authenticated account equals the invited email.
--     Every nominal failure raises the same INVALID_OR_UNAUTHORIZED_INVITE_CODE the generic path already raises (no way to
--     tell "wrong email" from "revoked" from "expired"). The invitation is consumed (ACCEPTED) inside the same transaction
--     as the athlete link: any later failure rolls the consumption back and the invitation stays PENDING.
--   * Generic per-plan codes keep working exactly as before (same checks, same errors).
-- Statuses: PENDING, ACCEPTED, REVOKED, EXPIRED. EXPIRED is materialised lazily (when the coach creates another invitation
-- for the same email); the list always reports the effective status from expires_at, and acceptance always checks expires_at.

do $$
begin
  if to_regprocedure('public.resolve_coach_invite(text)') is null
     or to_regprocedure('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)') is null
     or to_regprocedure('private.coach_can_assign_athlete_plan(text)') is null
     or to_regprocedure('private.current_user_role()') is null then
    raise exception 'GENESIS_INVITATION_BASE_FUNCTIONS_MISSING';
  end if;
  if pg_catalog.pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure)
       not like '%INVALID_OR_UNAUTHORIZED_INVITE_CODE%'
     or pg_catalog.pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure)
       like '%coach_athlete_invitations%' then
    raise exception 'GENESIS_INVITATION_ONBOARDING_BASELINE_UNEXPECTED';
  end if;
end
$$;

create table if not exists public.coach_athlete_invitations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  coach_id uuid not null references public.coaches_profile(id) on delete cascade,
  created_by uuid not null,
  invited_email text not null,
  package_tier text not null,
  code_hash text not null,
  status text not null default 'PENDING',
  expires_at timestamptz not null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  revoked_at timestamptz,
  accepted_at timestamptz,
  accepted_user_id uuid,
  accepted_athlete_id uuid,
  constraint coach_athlete_invitations_email_chk
    check (invited_email = pg_catalog.lower(pg_catalog.btrim(invited_email))
           and pg_catalog.length(invited_email) between 3 and 254
           and invited_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint coach_athlete_invitations_package_chk
    check (package_tier in ('IGNICION', 'EVOLUCION', 'ELITE')),
  constraint coach_athlete_invitations_status_chk
    check (status in ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')),
  constraint coach_athlete_invitations_accept_chk
    check ((status = 'ACCEPTED') = (accepted_at is not null))
);

create unique index if not exists coach_athlete_invitations_code_hash_key
  on public.coach_athlete_invitations (code_hash);
create unique index if not exists coach_athlete_invitations_one_pending_per_email_idx
  on public.coach_athlete_invitations (coach_id, invited_email) where status = 'PENDING';
create index if not exists coach_athlete_invitations_coach_idx
  on public.coach_athlete_invitations (coach_id, created_at desc);

alter table public.coach_athlete_invitations enable row level security;
revoke all on table public.coach_athlete_invitations from public, anon, authenticated;
comment on table public.coach_athlete_invitations is
  'Nominal single-use athlete invitations. Only the SHA-256 of the code is stored; reachable only via SECURITY DEFINER functions.';

create or replace function private.genesis_invitation_code_hash(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, ''))), 'UTF8')),
    'hex');
$$;
revoke all on function private.genesis_invitation_code_hash(text) from public, anon, authenticated;

create or replace function public.genesis_coach_create_athlete_invitation(
  p_email text,
  p_package_tier text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_coach_id uuid;
  v_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
  v_tier text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_package_tier, '')));
  v_code text;
  v_id uuid;
  v_expires timestamptz := pg_catalog.now() + interval '7 days';
begin
  if v_actor is null then
    raise exception 'GENESIS_INVITE_AUTH_REQUIRED';
  end if;

  if private.current_user_role() is distinct from 'COACH' then
    raise exception 'GENESIS_INVITE_ACTOR_FORBIDDEN';
  end if;

  -- The coach row lock serialises this coach's invitations (duplicate check below).
  select cp.id into v_coach_id
  from public.coaches_profile cp
  join public.users_master u on u.id = cp.user_id
  where cp.user_id = v_actor
    and u.account_status = 'ACTIVE'::public.account_status
  limit 1
  for update of cp;

  if v_coach_id is null then
    raise exception 'GENESIS_INVITE_ACTOR_FORBIDDEN';
  end if;

  if pg_catalog.length(v_email) not between 3 and 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'GENESIS_INVITE_INVALID_EMAIL';
  end if;

  if v_tier not in ('IGNICION', 'EVOLUCION', 'ELITE') then
    raise exception 'GENESIS_INVITE_INVALID_PACKAGE_TIER';
  end if;

  if not private.coach_can_assign_athlete_plan(v_tier) then
    raise exception 'GENESIS_INVITE_PACKAGE_NOT_AUTHORIZED';
  end if;

  update public.coach_athlete_invitations i
  set status = 'EXPIRED', updated_at = pg_catalog.now()
  where i.coach_id = v_coach_id
    and i.invited_email = v_email
    and i.status = 'PENDING'
    and i.expires_at <= pg_catalog.now();

  if exists (
    select 1 from public.coach_athlete_invitations i
    where i.coach_id = v_coach_id and i.invited_email = v_email and i.status = 'PENDING'
  ) then
    raise exception 'GENESIS_INVITE_DUPLICATE_PENDING';
  end if;

  v_code := 'INV-' || pg_catalog.upper(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''));

  insert into public.coach_athlete_invitations
    (coach_id, created_by, invited_email, package_tier, code_hash, expires_at)
  values
    (v_coach_id, v_actor, v_email, v_tier, private.genesis_invitation_code_hash(v_code), v_expires)
  returning id into v_id;

  return pg_catalog.jsonb_build_object(
    'id', v_id,
    'code', v_code,
    'invited_email', v_email,
    'package_tier', v_tier,
    'status', 'PENDING',
    'expires_at', v_expires
  );
end;
$$;

create or replace function public.genesis_coach_list_athlete_invitations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_coach_id uuid;
begin
  if v_actor is null then
    raise exception 'GENESIS_INVITE_AUTH_REQUIRED';
  end if;

  if private.current_user_role() is distinct from 'COACH' then
    raise exception 'GENESIS_INVITE_ACTOR_FORBIDDEN';
  end if;

  select cp.id into v_coach_id from public.coaches_profile cp where cp.user_id = v_actor limit 1;

  if v_coach_id is null then
    raise exception 'GENESIS_INVITE_ACTOR_FORBIDDEN';
  end if;

  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', i.id,
      'invited_email', i.invited_email,
      'package_tier', i.package_tier,
      'status', case when i.status = 'PENDING' and i.expires_at <= pg_catalog.now() then 'EXPIRED' else i.status end,
      'expires_at', i.expires_at,
      'created_at', i.created_at,
      'accepted_at', i.accepted_at
    ) order by i.created_at desc)
    from (
      select * from public.coach_athlete_invitations x
      where x.coach_id = v_coach_id
      order by x.created_at desc
      limit 100
    ) i
  ), '[]'::jsonb);
end;
$$;

create or replace function public.genesis_coach_revoke_athlete_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_coach_id uuid;
  v_status text;
begin
  if v_actor is null then
    raise exception 'GENESIS_INVITE_AUTH_REQUIRED';
  end if;

  if private.current_user_role() is distinct from 'COACH' then
    raise exception 'GENESIS_INVITE_ACTOR_FORBIDDEN';
  end if;

  select cp.id into v_coach_id from public.coaches_profile cp where cp.user_id = v_actor limit 1;

  if v_coach_id is null then
    raise exception 'GENESIS_INVITE_ACTOR_FORBIDDEN';
  end if;

  -- Row lock: a concurrent acceptance and a revocation are serialised; exactly one wins.
  select i.status into v_status
  from public.coach_athlete_invitations i
  where i.id = p_invitation_id and i.coach_id = v_coach_id
  for update;

  if not found then
    raise exception 'GENESIS_INVITE_NOT_FOUND';
  end if;

  if v_status <> 'PENDING' then
    raise exception 'GENESIS_INVITE_NOT_REVOCABLE';
  end if;

  update public.coach_athlete_invitations
  set status = 'REVOKED', revoked_at = pg_catalog.now(), updated_at = pg_catalog.now()
  where id = p_invitation_id;

  return pg_catalog.jsonb_build_object('id', p_invitation_id, 'status', 'REVOKED');
end;
$$;

revoke all on function public.genesis_coach_create_athlete_invitation(text, text) from public, anon;
revoke all on function public.genesis_coach_list_athlete_invitations() from public, anon;
revoke all on function public.genesis_coach_revoke_athlete_invitation(uuid) from public, anon;
grant execute on function public.genesis_coach_create_athlete_invitation(text, text) to authenticated;
grant execute on function public.genesis_coach_list_athlete_invitations() to authenticated;
grant execute on function public.genesis_coach_revoke_athlete_invitation(uuid) to authenticated;

comment on function public.genesis_coach_create_athlete_invitation(text, text) is
  'Coach-only: creates a nominal single-use athlete invitation (7 days) and returns the code once.';
comment on function public.genesis_coach_list_athlete_invitations() is
  'Coach-only: lists the caller own invitations (never the code or its hash).';
comment on function public.genesis_coach_revoke_athlete_invitation(uuid) is
  'Coach-only: revokes one of the caller PENDING invitations.';

CREATE OR REPLACE FUNCTION public.complete_athlete_onboarding(p_code text, p_full_name text, p_age integer, p_weight numeric, p_height numeric, p_gender text, p_goal text, p_injuries text, p_front_url text, p_side_url text, p_back_url text, p_legal_accepted boolean)
 RETURNS TABLE(athlete_id uuid, coach_id uuid, coach_user_id uuid, athlete_plan text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := (select auth.uid());

  v_athlete_id uuid;
  v_existing_coach_id uuid;
  v_is_onboarded boolean;

  v_coach_id uuid;
  v_coach_user_id uuid;
  v_plan text;

  v_front_path text;
  v_side_path text;
  v_back_path text;

  v_evidence_object_count integer;
  v_rows_updated integer;

  -- Nominal invitation (see docs/GENESIS_F1_4_INVITACION_NOMINAL.md)
  v_invitation_id uuid;
  v_invitation_status text;
  v_invitation_expires timestamptz;
  v_invited_email text;
  v_account_email text;
  v_account_email_confirmed boolean;
  v_invitation_coach_plan text;
  v_invitation_coach_active boolean;
begin

  -- ==========================================================================
  -- CALLER AUTHORITY
  -- ==========================================================================

  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;


  if not exists (
    select 1
    from public.users_master u
    where u.id = v_user_id
      and u.role = 'ATHLETE'::public.user_role
      and u.account_status = 'ACTIVE'::public.account_status
  ) then
    raise exception 'ATHLETE_ACCOUNT_NOT_ACTIVE';
  end if;


  -- Lock profile before checking one-time onboarding state.
  select
    ap.id,
    ap.coach_id,
    coalesce(ap.is_onboarded, false)
  into
    v_athlete_id,
    v_existing_coach_id,
    v_is_onboarded
  from public.athletes_profile ap
  where ap.user_id = v_user_id
  for update;


  if v_athlete_id is null then
    raise exception 'ATHLETE_PROFILE_NOT_FOUND';
  end if;


  if v_is_onboarded
     or v_existing_coach_id is not null then
    raise exception 'ONBOARDING_ALREADY_COMPLETED';
  end if;


  -- ==========================================================================
  -- BASIC INPUT AUTHORITY
  -- ==========================================================================

  if coalesce(
    p_legal_accepted,
    false
  ) is not true then
    raise exception 'LEGAL_ACCEPTANCE_REQUIRED';
  end if;


  if nullif(
    trim(
      coalesce(
        p_code,
        ''
      )
    ),
    ''
  ) is null then
    raise exception 'INVITE_CODE_REQUIRED';
  end if;


  if nullif(
    trim(
      coalesce(
        p_full_name,
        ''
      )
    ),
    ''
  ) is null then
    raise exception 'FULL_NAME_REQUIRED';
  end if;


  -- ==========================================================================
  -- PRIVATE EVIDENCE NORMALIZATION
  -- ==========================================================================

  v_front_path :=
    private.normalize_athlete_evidence_input(
      p_front_url
    );

  v_side_path :=
    private.normalize_athlete_evidence_input(
      p_side_url
    );

  v_back_path :=
    private.normalize_athlete_evidence_input(
      p_back_url
    );


  if v_front_path is null
     or v_side_path is null
     or v_back_path is null then
    raise exception 'THREE_PHOTOS_REQUIRED';
  end if;


  -- The same object cannot represent multiple physical views.
  if v_front_path = v_side_path
     or v_front_path = v_back_path
     or v_side_path = v_back_path then
    raise exception 'ONBOARDING_PHOTO_PATHS_MUST_BE_DISTINCT';
  end if;


  -- ==========================================================================
  -- STORAGE PATH OWNERSHIP
  -- ==========================================================================

  if private.athlete_id_from_evidence_object_name(
       v_front_path
     ) is distinct from v_athlete_id then
    raise exception 'FRONT_PHOTO_PATH_OWNERSHIP_INVALID';
  end if;


  if private.athlete_id_from_evidence_object_name(
       v_side_path
     ) is distinct from v_athlete_id then
    raise exception 'SIDE_PHOTO_PATH_OWNERSHIP_INVALID';
  end if;


  if private.athlete_id_from_evidence_object_name(
       v_back_path
     ) is distinct from v_athlete_id then
    raise exception 'BACK_PHOTO_PATH_OWNERSHIP_INVALID';
  end if;


  -- ==========================================================================
  -- WEEK-0 VIEW PATH CONTRACT
  -- ==========================================================================
  --
  -- Transitional current layout:
  --
  -- progress_photos/<athlete_id>_week0_front_...
  --
  -- Future canonical layout:
  --
  -- <athlete_id>/week_0/front/...
  -- ==========================================================================

  if not (
    v_front_path like (
      'progress_photos/'
      || v_athlete_id::text
      || '_week0_front_%'
    )

    or

    v_front_path like (
      v_athlete_id::text
      || '/week_0/front/%'
    )
  ) then
    raise exception 'INVALID_FRONT_WEEK0_PHOTO_PATH';
  end if;


  if not (
    v_side_path like (
      'progress_photos/'
      || v_athlete_id::text
      || '_week0_side_%'
    )

    or

    v_side_path like (
      v_athlete_id::text
      || '/week_0/side/%'
    )
  ) then
    raise exception 'INVALID_SIDE_WEEK0_PHOTO_PATH';
  end if;


  if not (
    v_back_path like (
      'progress_photos/'
      || v_athlete_id::text
      || '_week0_back_%'
    )

    or

    v_back_path like (
      v_athlete_id::text
      || '/week_0/back/%'
    )
  ) then
    raise exception 'INVALID_BACK_WEEK0_PHOTO_PATH';
  end if;


  -- ==========================================================================
  -- PHYSICAL STORAGE OBJECT VERIFICATION
  -- ==========================================================================
  --
  -- SECURITY DEFINER means this verification does not trust client claims.
  -- All three object names must physically exist in the private bucket.
  -- ==========================================================================

  select
    count(*)
  into
    v_evidence_object_count
  from storage.objects o
  where o.bucket_id = 'athlete_evidence'
    and o.name = any(
      array[
        v_front_path,
        v_side_path,
        v_back_path
      ]
    );


  if v_evidence_object_count <> 3 then
    raise exception 'ONBOARDING_EVIDENCE_OBJECT_MISSING';
  end if;


  -- ==========================================================================
  -- COACH / PLAN AUTHORITY
  -- ==========================================================================

  -- A nominal invitation is looked up first (by the SHA-256 of the code). If the code belongs to one, ONLY the
  -- nominal rules apply (every failure is the same INVALID_OR_UNAUTHORIZED_INVITE_CODE as for a bad generic code).
  -- The row lock serialises acceptance against revocation and against a second acceptance.
  select
    i.id,
    i.coach_id,
    cp.user_id,
    i.package_tier,
    i.status,
    i.expires_at,
    i.invited_email,
    cp.b2b_plan,
    (cu.account_status = 'ACTIVE'::public.account_status)
  into
    v_invitation_id,
    v_coach_id,
    v_coach_user_id,
    v_plan,
    v_invitation_status,
    v_invitation_expires,
    v_invited_email,
    v_invitation_coach_plan,
    v_invitation_coach_active
  from public.coach_athlete_invitations i
  join public.coaches_profile cp
    on cp.id = i.coach_id
  join public.users_master cu
    on cu.id = cp.user_id
  where i.code_hash = private.genesis_invitation_code_hash(p_code)
  for update of i;

  if v_invitation_id is not null then
    select
      pg_catalog.lower(pg_catalog.btrim(au.email)),
      au.email_confirmed_at is not null
    into
      v_account_email,
      v_account_email_confirmed
    from auth.users au
    where au.id = v_user_id;

    if v_invitation_status is distinct from 'PENDING'
       or v_invitation_expires <= pg_catalog.now()
       or coalesce(v_invitation_coach_active, false) is not true
       or v_account_email is null
       or v_account_email_confirmed is not true
       or v_account_email is distinct from v_invited_email
       or not (
         v_plan in ('IGNICION', 'EVOLUCION')
         or (v_plan = 'ELITE' and v_invitation_coach_plan in ('EVOLUCION', 'ELITE'))
       ) then
      raise exception 'INVALID_OR_UNAUTHORIZED_INVITE_CODE';
    end if;
  end if;

  if v_invitation_id is null then
  select
    c.id,
    c.user_id,

    case
      when upper(c.invite_code_ignicion) =
           upper(trim(p_code))
        then 'IGNICION'

      when upper(c.invite_code_evolucion) =
           upper(trim(p_code))
        then 'EVOLUCION'

      when upper(c.invite_code_elite) =
           upper(trim(p_code))
        then 'ELITE'

      else null
    end

  into
    v_coach_id,
    v_coach_user_id,
    v_plan

  from public.coaches_profile c

  join public.users_master u
    on u.id = c.user_id

  where u.account_status =
        'ACTIVE'::public.account_status

    and upper(trim(p_code)) in (
      upper(
        coalesce(
          c.invite_code_ignicion,
          ''
        )
      ),

      upper(
        coalesce(
          c.invite_code_evolucion,
          ''
        )
      ),

      upper(
        coalesce(
          c.invite_code_elite,
          ''
        )
      )
    )

    and (
      upper(c.invite_code_ignicion) =
      upper(trim(p_code))

      or

      upper(c.invite_code_evolucion) =
      upper(trim(p_code))

      or

      (
        upper(c.invite_code_elite) =
        upper(trim(p_code))

        and c.b2b_plan in (
          'EVOLUCION',
          'ELITE'
        )
      )
    )

  limit 1;
  end if;


  if v_coach_id is null
     or v_plan is null then
    raise exception 'INVALID_OR_UNAUTHORIZED_INVITE_CODE';
  end if;


  -- ==========================================================================
  -- ATOMIC ATHLETE ACTIVATION
  -- ==========================================================================

  update public.athletes_profile as ap
  set
    full_name =
      trim(p_full_name),

    coach_id =
      v_coach_id,

    b2c_plan =
      v_plan,

    age =
      p_age,

    weight =
      p_weight,

    height =
      p_height,

    gender =
      p_gender,

    goal =
      p_goal,

    injuries =
      coalesce(
        nullif(
          trim(
            coalesce(
              p_injuries,
              ''
            )
          ),
          ''
        ),
        'Ninguna'
      ),

    is_onboarded =
      true,

    legal_accepted =
      true,

    program_start_date =
      null

  where ap.id = v_athlete_id
    and ap.user_id = v_user_id
    and coalesce(
      ap.is_onboarded,
      false
    ) = false
    and ap.coach_id is null;


  get diagnostics
    v_rows_updated = row_count;


  if v_rows_updated <> 1 then
    raise exception 'ONBOARDING_STATE_CHANGED';
  end if;


  -- The invitation is consumed in the SAME transaction as the link: any later failure rolls this back.
  if v_invitation_id is not null then
    update public.coach_athlete_invitations as inv
    set
      status = 'ACCEPTED',
      accepted_at = pg_catalog.now(),
      accepted_user_id = v_user_id,
      accepted_athlete_id = v_athlete_id,
      updated_at = pg_catalog.now()
    where inv.id = v_invitation_id
      and inv.status = 'PENDING';

    get diagnostics v_rows_updated = row_count;

    if v_rows_updated <> 1 then
      raise exception 'ONBOARDING_STATE_CHANGED';
    end if;
  end if;


  -- ==========================================================================
  -- WEEK-0 PHOTO RECORD
  -- ==========================================================================
  --
  -- URL columns remain in the schema only for historical compatibility.
  -- New onboarding writes canonical PRIVATE paths and NULL legacy URLs.
  -- ==========================================================================

  insert into public.athlete_photos (
    athlete_id,
    coach_id,
    week_number,

    front_url,
    side_url,
    back_url,

    front_path,
    side_path,
    back_path,

    weight_recorded
  )
  values (
    v_athlete_id,
    v_coach_id,
    0,

    null,
    null,
    null,

    v_front_path,
    v_side_path,
    v_back_path,

    p_weight
  )

  on conflict on constraint unique_athlete_week

  do update
  set
    coach_id =
      excluded.coach_id,

    front_url =
      null,

    side_url =
      null,

    back_url =
      null,

    front_path =
      excluded.front_path,

    side_path =
      excluded.side_path,

    back_path =
      excluded.back_path,

    weight_recorded =
      excluded.weight_recorded;


  -- ==========================================================================
  -- COACH NOTIFICATION
  -- ==========================================================================

  insert into public.system_notifications (
    recipient_role,
    recipient_id,
    title,
    message,
    type
  )
  values (
    'COACH',
    v_coach_user_id,
    'Â¡Nuevo Atleta en Sala de Espera!',
    'El atleta '
      || trim(p_full_name)
      || ' ha completado su biometrÃ­a, firmado el contrato y subido sus fotos.',
    'NEW_ATHLETE'
  );


  return query
  select
    v_athlete_id,
    v_coach_id,
    v_coach_user_id,
    v_plan;

end;
$function$;

create or replace function public.resolve_coach_invite(
  p_code text
)
returns table(
  coach_id uuid,
  coach_user_id uuid,
  coach_name text,
  athlete_plan text
)
language sql
stable
security definer
set search_path to ''
as $function$

  with caller as (
    select
      ap.id as athlete_id,
      pg_catalog.lower(pg_catalog.btrim(au.email)) as email,
      au.email_confirmed_at is not null as email_confirmed
    from public.users_master u
    join public.athletes_profile ap
      on ap.user_id = u.id
    join auth.users au
      on au.id = u.id
    where u.id = (select auth.uid())
      and u.role = 'ATHLETE'::public.user_role
      and u.account_status = 'ACTIVE'::public.account_status
      and coalesce(ap.is_onboarded, false) = false
      and ap.coach_id is null
    limit 1
  ),

  nominal as (
    select
      c.id,
      c.user_id,
      c.full_name,
      i.package_tier as requested_plan
    from public.coach_athlete_invitations i
    join caller
      on caller.email = i.invited_email
     and caller.email_confirmed
    join public.coaches_profile c
      on c.id = i.coach_id
    join public.users_master u
      on u.id = c.user_id
    where i.code_hash = private.genesis_invitation_code_hash(p_code)
      and i.status = 'PENDING'
      and i.expires_at > pg_catalog.now()
      and u.account_status = 'ACTIVE'::public.account_status
      and (
        i.package_tier in ('IGNICION', 'EVOLUCION')
        or (
          i.package_tier = 'ELITE'
          and c.b2b_plan in ('EVOLUCION', 'ELITE')
        )
      )
  ),

  nominal_owner as (
    -- A code that belongs to an invitation never falls back to the generic path.
    select 1
    from public.coach_athlete_invitations i
    where i.code_hash = private.genesis_invitation_code_hash(p_code)
  ),

  matched as (
    select
      c.id,
      c.user_id,
      c.full_name,
      c.b2b_plan,

      case
        when upper(c.invite_code_ignicion) = upper(trim(p_code))
          then 'IGNICION'

        when upper(c.invite_code_evolucion) = upper(trim(p_code))
          then 'EVOLUCION'

        when upper(c.invite_code_elite) = upper(trim(p_code))
          then 'ELITE'

        else null
      end as requested_plan

    from public.coaches_profile c

    join public.users_master u
      on u.id = c.user_id

    where exists (
      select 1
      from caller
    )

      and not exists (
        select 1
        from nominal_owner
      )

      and u.account_status = 'ACTIVE'::public.account_status

      and upper(trim(p_code)) in (
        upper(coalesce(c.invite_code_ignicion, '')),
        upper(coalesce(c.invite_code_evolucion, '')),
        upper(coalesce(c.invite_code_elite, ''))
      )

    limit 1
  )

  select
    id as coach_id,
    user_id as coach_user_id,
    full_name as coach_name,
    requested_plan as athlete_plan

  from nominal

  union all

  select
    id as coach_id,
    user_id as coach_user_id,
    full_name as coach_name,
    requested_plan as athlete_plan

  from matched

  where requested_plan in (
    'IGNICION',
    'EVOLUCION'
  )

  or (
    requested_plan = 'ELITE'
    and b2b_plan in (
      'EVOLUCION',
      'ELITE'
    )
  );

$function$;

