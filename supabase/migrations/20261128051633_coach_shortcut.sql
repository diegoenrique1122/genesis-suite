begin;
alter table private.coach_platform_signature add column shortcut_label text, add column shortcut_destination text not null default 'GENESIS', add column shortcut_handle text;
alter table private.coach_platform_signature add constraint coach_shortcut_destination check(shortcut_destination in('GENESIS','INSTAGRAM','MESSAGES'));
create function public.genesis_coach_shortcut(p_label text default null,p_destination text default null,p_handle text default null,p_save boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor_role text; coach uuid; plan text; shortcut private.coach_platform_signature; handle text;
begin
 select role::text into actor_role from public.users_master where id=auth.uid() and account_status::text='ACTIVE';
 if actor_role is null then raise exception 'GENESIS_ACTIVE_ACCOUNT_REQUIRED' using errcode='42501'; end if;
 if actor_role='COACH' then
  select id,b2b_plan::text into coach,plan from public.coaches_profile where user_id=auth.uid();
 elsif actor_role='ATHLETE' then
  select c.id,c.b2b_plan::text into coach,plan from public.athletes_profile a join public.coaches_profile c on c.id=a.coach_id where a.user_id=auth.uid();
 end if;
 if p_save then
  if actor_role<>'COACH' or plan is distinct from 'ELITE' then raise exception 'GENESIS_ELITE_COACH_REQUIRED' using errcode='42501'; end if;
  if p_destination is null or p_destination not in('GENESIS','INSTAGRAM','MESSAGES') then raise exception 'GENESIS_SHORTCUT_INVALID'; end if;
  handle:=trim(leading '@' from trim(coalesce(p_handle,'')));
  if p_destination<>'GENESIS' and (p_label is null or length(trim(p_label)) not between 1 and 60 or p_label~'[[:cntrl:]]') then raise exception 'GENESIS_SHORTCUT_LABEL_INVALID'; end if;
  if p_destination='INSTAGRAM' and handle !~ '^[A-Za-z0-9._]{1,30}$' then raise exception 'GENESIS_INSTAGRAM_HANDLE_INVALID'; end if;
  insert into private.coach_platform_signature(coach_id,shortcut_label,shortcut_destination,shortcut_handle)
  values(coach,nullif(trim(p_label),''),p_destination,case when p_destination='INSTAGRAM' then handle end)
  on conflict(coach_id) do update set shortcut_label=excluded.shortcut_label,shortcut_destination=excluded.shortcut_destination,shortcut_handle=excluded.shortcut_handle,updated_at=now();
 end if;
 if plan='ELITE' then select * into shortcut from private.coach_platform_signature where coach_id=coach; end if;
 return jsonb_build_object('label',shortcut.shortcut_label,'destination',coalesce(shortcut.shortcut_destination,'GENESIS'),'handle',shortcut.shortcut_handle,
  'url',case when shortcut.shortcut_destination='INSTAGRAM' then 'https://www.instagram.com/'||shortcut.shortcut_handle||'/' when shortcut.shortcut_destination='MESSAGES' then '/chat' else null end);
end; $$;
revoke all on function public.genesis_coach_shortcut(text,text,text,boolean) from public,anon;
grant execute on function public.genesis_coach_shortcut(text,text,text,boolean) to authenticated;
commit;
