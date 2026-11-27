begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

-- The former profile field was visible to profile readers. Preserve its exact
-- contents in a private archive before retiring that field from use.
create table private.womens_performance_legacy (
  athlete_id uuid primary key references public.athletes_profile(id) on delete cascade,
  payload jsonb not null
);

create table private.womens_performance_checkins (
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  day date not null,
  period_start boolean not null default false,
  energy smallint check (energy between 1 and 5),
  recovery smallint check (recovery between 1 and 5),
  symptoms text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (athlete_id, day),
  check (cardinality(symptoms) <= 4 and array_position(symptoms, null) is null
    and symptoms <@ array['CRAMPS', 'HEADACHE', 'BLOATING', 'FATIGUE']::text[])
);

create table private.womens_performance_shares (
  athlete_id uuid primary key references public.athletes_profile(id) on delete cascade,
  coach_id uuid references public.coaches_profile(id) on delete set null,
  request_id uuid not null default gen_random_uuid(),
  focus text not null check (focus in ('TRAINING', 'NUTRITION', 'RECOVERY')),
  shared_at timestamptz not null default now(),
  revoked_at timestamptz,
  response text check (char_length(response) between 1 and 500),
  responded_at timestamptz
);

create index womens_performance_shares_coach_idx on private.womens_performance_shares(coach_id);

alter table private.womens_performance_legacy enable row level security;
alter table private.womens_performance_checkins enable row level security;
alter table private.womens_performance_shares enable row level security;
revoke all on private.womens_performance_legacy, private.womens_performance_checkins,
  private.womens_performance_shares from public, anon, authenticated;

lock table public.athletes_profile in share row exclusive mode;

insert into private.womens_performance_legacy (athlete_id, payload)
select id, hormonal_data from public.athletes_profile where hormonal_data is not null;

update public.athletes_profile a
set hormonal_data = null
from private.womens_performance_legacy l
where l.athlete_id = a.id and a.hormonal_data = l.payload;

do $$
begin
  if exists (select 1 from public.athletes_profile where hormonal_data is not null) then
    raise exception 'WOMENS_PERFORMANCE_LEGACY_ARCHIVE_INCOMPLETE';
  end if;
end;
$$;

create function private.reject_legacy_womens_performance_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.hormonal_data is not null then
    raise exception 'WOMENS_PERFORMANCE_LEGACY_FIELD_RETIRED';
  end if;
  return new;
end;
$$;
create trigger reject_legacy_womens_performance_write
before insert or update of hormonal_data on public.athletes_profile
for each row execute function private.reject_legacy_womens_performance_write();

create function private.womens_performance_eligible(a public.athletes_profile)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(
    a.b2c_plan = 'ELITE' and a.is_onboarded
    and upper(trim(a.gender)) in ('FEMALE', 'FEMENINO', 'MUJER')
    and exists (
      select 1 from public.users_master u
      where u.id = a.user_id and u.role::text = 'ATHLETE' and u.account_status::text = 'ACTIVE'
    ), false
  );
$$;

create function public.genesis_womens_performance_read(p_athlete uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  a public.athletes_profile;
  shared jsonb;
begin
  if auth.uid() is null then return jsonb_build_object('available', false); end if;

  if p_athlete is null then
    select * into a from public.athletes_profile where user_id = auth.uid();
  else
    select ap.* into a
    from public.athletes_profile ap
    join public.coaches_profile c on c.id = ap.coach_id
    join public.users_master u on u.id = c.user_id
    where ap.id = p_athlete and c.user_id = auth.uid()
      and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE';
  end if;

  if a.id is null or not private.womens_performance_eligible(a) then
    return jsonb_build_object('available', false);
  end if;

  select jsonb_build_object('requestId', s.request_id, 'focus', s.focus, 'sharedAt', s.shared_at,
    'response', s.response, 'respondedAt', s.responded_at)
  into shared from private.womens_performance_shares s
  where s.athlete_id = a.id and s.coach_id = a.coach_id and s.revoked_at is null
    and exists (
      select 1 from public.coaches_profile c
      join public.users_master u on u.id = c.user_id
      where c.id = s.coach_id and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE'
    );

  if p_athlete is not null then
    return jsonb_build_object('available', shared is not null, 'share', shared);
  end if;

  return jsonb_build_object('available', true, 'athleteId', a.id, 'coachId', a.coach_id, 'share', shared,
    'legacyPeriodStart', (select l.payload->>'lastPeriodDate' from private.womens_performance_legacy l where l.athlete_id = a.id),
    'checkins', coalesce((
      select jsonb_agg(to_jsonb(q) order by q.day desc)
      from (select day, period_start, energy, recovery, symptoms from private.womens_performance_checkins
        where athlete_id = a.id order by day desc limit 90) q
    ), '[]'::jsonb)
  );
end;
$$;

create function public.genesis_womens_performance_checkin(
  p_day date, p_period_start boolean, p_energy smallint, p_recovery smallint, p_symptoms text[]
) returns void language plpgsql security definer set search_path = '' as $$
declare a public.athletes_profile;
begin
  select * into a from public.athletes_profile where user_id = auth.uid();
  if a.id is null or not private.womens_performance_eligible(a) then
    raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if p_day is null or p_day < date '1900-01-01' or p_day > current_date + 1
    or (not coalesce(p_period_start, false) and p_energy is null and p_recovery is null
      and cardinality(coalesce(p_symptoms, '{}'::text[])) = 0) then
    raise exception 'WOMENS_PERFORMANCE_INVALID_CHECKIN' using errcode = '22023';
  end if;

  insert into private.womens_performance_checkins (athlete_id, day, period_start, energy, recovery, symptoms)
  values (a.id, p_day, coalesce(p_period_start, false), p_energy, p_recovery, coalesce(p_symptoms, '{}'))
  on conflict (athlete_id, day) do update
  set period_start = excluded.period_start, energy = excluded.energy, recovery = excluded.recovery,
      symptoms = excluded.symptoms, updated_at = now();
end;
$$;

create function public.genesis_womens_performance_share(p_focus text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.athletes_profile;
begin
  select * into a from public.athletes_profile where user_id = auth.uid() for update;
  if a.id is null then raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501'; end if;

  if p_focus is null then
    update private.womens_performance_shares
    set revoked_at = now(), response = null, responded_at = null
    where athlete_id = a.id and revoked_at is null;
    return;
  end if;

  if not private.womens_performance_eligible(a)
    or not exists (
      select 1 from public.coaches_profile c
      join public.users_master u on u.id = c.user_id
      where c.id = a.coach_id and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE'
    ) then
    raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501';
  end if;

  insert into private.womens_performance_shares (athlete_id, coach_id, focus) values (a.id, a.coach_id, p_focus)
  on conflict (athlete_id) do update set coach_id = excluded.coach_id, request_id = excluded.request_id,
    focus = excluded.focus, shared_at = now(), revoked_at = null, response = null, responded_at = null;
end;
$$;

create function public.genesis_womens_performance_reply(p_athlete uuid, p_request uuid, p_response text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.athletes_profile;
begin
  select * into a from public.athletes_profile where id = p_athlete for update;
  if a.id is null or not private.womens_performance_eligible(a) or not exists (
    select 1 from public.coaches_profile c
    join public.users_master u on u.id = c.user_id
    where c.id = a.coach_id and c.user_id = auth.uid() and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE'
  ) then
    raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if p_response is null or char_length(trim(p_response)) not between 1 and 500 then
    raise exception 'WOMENS_PERFORMANCE_INVALID_RESPONSE' using errcode = '22023';
  end if;

  update private.womens_performance_shares
  set response = trim(p_response), responded_at = now()
  where athlete_id = a.id and coach_id = a.coach_id and request_id = p_request and revoked_at is null;

  if not found then raise exception 'WOMENS_PERFORMANCE_SHARE_NOT_ACTIVE' using errcode = '42501'; end if;
end;
$$;

revoke execute on function private.reject_legacy_womens_performance_write(),
  private.womens_performance_eligible(public.athletes_profile) from public, anon, authenticated;
revoke execute on function public.genesis_womens_performance_read(uuid),
  public.genesis_womens_performance_checkin(date, boolean, smallint, smallint, text[]),
  public.genesis_womens_performance_share(text),
  public.genesis_womens_performance_reply(uuid, uuid, text) from public, anon;

grant execute on function public.genesis_womens_performance_read(uuid),
  public.genesis_womens_performance_checkin(date, boolean, smallint, smallint, text[]),
  public.genesis_womens_performance_share(text),
  public.genesis_womens_performance_reply(uuid, uuid, text) to authenticated;

create function private.revoke_womens_performance_on_profile_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.coach_id is distinct from new.coach_id
    or not private.womens_performance_eligible(new) then
    update private.womens_performance_shares
    set revoked_at = now(), response = null, responded_at = null
    where athlete_id = new.id and revoked_at is null;
  end if;
  return new;
end;
$$;

revoke execute on function private.revoke_womens_performance_on_profile_change() from public, anon, authenticated;

create trigger revoke_womens_performance_on_profile_change
after update of coach_id, b2c_plan, gender, is_onboarded on public.athletes_profile
for each row execute function private.revoke_womens_performance_on_profile_change();

commit;
