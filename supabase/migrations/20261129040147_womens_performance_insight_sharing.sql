begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

alter table private.womens_performance_shares
  add column share_summary boolean not null default false;

create function private.womens_performance_summary(p_athlete uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with recent as (
    select energy, recovery, cardinality(symptoms) > 0 as has_symptoms
    from private.womens_performance_checkins
    where athlete_id = p_athlete and day between current_date - 27 and current_date
  )
  select jsonb_build_object(
    'observedDays', count(*),
    'averageEnergy', round(avg(energy)::numeric, 1),
    'averageRecovery', round(avg(recovery)::numeric, 1),
    'symptomDays', count(*) filter (where has_symptoms)
  )
  from recent;
$$;

revoke execute on function private.womens_performance_summary(uuid) from public, anon, authenticated;

drop function public.genesis_womens_performance_share(text);

create function public.genesis_womens_performance_share(p_focus text, p_share_summary boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.athletes_profile;
begin
  select * into a from public.athletes_profile where user_id = auth.uid() for update;
  if a.id is null then raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501'; end if;

  if p_focus is null then
    update private.womens_performance_shares
    set revoked_at = now(), response = null, responded_at = null, share_summary = false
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

  insert into private.womens_performance_shares (athlete_id, coach_id, focus, share_summary)
  values (a.id, a.coach_id, p_focus, coalesce(p_share_summary, false))
  on conflict (athlete_id) do update set coach_id = excluded.coach_id, request_id = excluded.request_id,
    focus = excluded.focus, share_summary = excluded.share_summary, shared_at = now(), revoked_at = null,
    response = null, responded_at = null;
end;
$$;

create or replace function public.genesis_womens_performance_read(p_athlete uuid default null)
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

  select jsonb_build_object(
    'requestId', s.request_id,
    'focus', s.focus,
    'sharedAt', s.shared_at,
    'shareSummary', s.share_summary,
    'summary', case when s.share_summary then private.womens_performance_summary(a.id) else null end,
    'response', s.response,
    'respondedAt', s.responded_at
  )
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

revoke execute on function public.genesis_womens_performance_share(text, boolean) from public, anon;
grant execute on function public.genesis_womens_performance_share(text, boolean) to authenticated;

commit;
