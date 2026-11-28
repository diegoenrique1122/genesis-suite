begin;
create table private.coach_platform_signature (
 coach_id uuid primary key references public.coaches_profile(id) on delete cascade,
 visible boolean not null default true,
 updated_at timestamptz not null default now()
);
alter table private.coach_platform_signature enable row level security;
revoke all on private.coach_platform_signature from public, anon, authenticated;

-- No coach ID argument: ownership and inherited brand are resolved from Auth.
create function public.genesis_platform_signature(p_visible boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 actor_role text;
 actor_status text;
 coach uuid;
 plan text;
 visible boolean := true;
begin
 if auth.uid() is null then raise exception 'GENESIS_SESSION_REQUIRED' using errcode = '42501'; end if;
 select u.role::text, u.account_status::text into actor_role, actor_status
 from public.users_master u where u.id = auth.uid();
 if actor_role is null or actor_status <> 'ACTIVE' then
  raise exception 'GENESIS_ACTIVE_ACCOUNT_REQUIRED' using errcode = '42501';
 end if;
 if actor_role = 'COACH' then
  select c.id, c.b2b_plan::text into coach, plan from public.coaches_profile c where c.user_id = auth.uid();
 elsif actor_role = 'ATHLETE' then
  select c.id, c.b2b_plan::text into coach, plan from public.athletes_profile a
  join public.coaches_profile c on c.id = a.coach_id where a.user_id = auth.uid();
 end if;
 if p_visible is not null then
  if actor_role <> 'COACH' or coach is null or plan is distinct from 'ELITE' then
   raise exception 'GENESIS_ELITE_COACH_REQUIRED' using errcode = '42501';
  end if;
  insert into private.coach_platform_signature(coach_id, visible) values (coach, p_visible)
  on conflict (coach_id) do update set visible = excluded.visible, updated_at = now();
 end if;
 if plan = 'ELITE' then
  select coalesce(s.visible,true) into visible from private.coach_platform_signature s where s.coach_id = coach;
 end if;
 return jsonb_build_object('visible', coalesce(visible,true), 'canHide', actor_role = 'COACH' and coalesce(plan = 'ELITE',false));
end;
$$;
revoke all on function public.genesis_platform_signature(boolean) from public, anon;
grant execute on function public.genesis_platform_signature(boolean) to authenticated;
comment on function public.genesis_platform_signature(boolean) is 'Read own/inherited platform signature; only active Elite coaches may change their own preference. Downgrade restores platform attribution.';
commit;
