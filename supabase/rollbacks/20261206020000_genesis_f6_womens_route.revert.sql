-- GENESIS OS — Reversión de F6.2 (20261206020000_genesis_f6_womens_route). Ejecutar ANTES que la reversión de F6.1 y después
-- de la de F6.3.
-- Reinstala el texto EXACTO de F0 de public.genesis_womens_performance_read(uuid), _reply(uuid,uuid,text) y
-- _share(text,boolean) (salida void), con sus permisos. Elimina _permission, _withdraw, _clinical, _route, la guarda y el
-- disparador de permisos.
-- Tablas que toca: private.womens_performance_permissions y private.womens_performance_clinical (sin filas: se eliminan; con
-- filas: se archivan como private.f6_archive_*; reaplicar F6.2 las recupera). private.womens_performance_shares: las columnas
-- client_request_id y professional_review se eliminan si no tienen valores; si los tienen, se conservan (las funciones de F0
-- no las usan). Las solicitudes, respuestas, registros y revocaciones existentes no cambian.
-- Efecto: vuelve el contrato de F0 (compartir = permiso + solicitud en una sola fila). Una solicitud activa sigue visible
-- para el coach asignado Élite, igual que antes de F6.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_womens_performance_route(text)') is null
     or to_regclass('private.womens_performance_permissions') is null then
    raise exception 'GENESIS_F6_WOMENS_NOT_APPLIED';
  end if;
  if to_regclass('private.email_preferences') is not null then
    raise exception 'GENESIS_F6_WOMENS_REVERT_ORDER (revertir antes F6.3)';
  end if;
end
$preflight$;

drop trigger revoke_womens_performance_permission_on_profile_change on public.athletes_profile;
drop function private.revoke_womens_performance_permission_on_profile_change();
drop function public.genesis_womens_performance_route(text);
drop function public.genesis_womens_performance_clinical(boolean, boolean, boolean, boolean);
drop function public.genesis_womens_performance_withdraw(uuid);
drop function public.genesis_womens_performance_share(text, boolean, uuid);
drop function public.genesis_womens_performance_permission(boolean, boolean);

CREATE OR REPLACE FUNCTION public.genesis_womens_performance_read(p_athlete uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE'
      and c.b2b_plan = 'ELITE';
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
$function$;

CREATE OR REPLACE FUNCTION public.genesis_womens_performance_reply(p_athlete uuid, p_request uuid, p_response text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.athletes_profile;
begin
  select * into a from public.athletes_profile where id = p_athlete for update;
  if a.id is null or not private.womens_performance_eligible(a) or not exists (
    select 1 from public.coaches_profile c
    join public.users_master u on u.id = c.user_id
    where c.id = a.coach_id and c.user_id = auth.uid() and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE' and c.b2b_plan = 'ELITE'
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
$function$;

CREATE OR REPLACE FUNCTION public.genesis_womens_performance_share(p_focus text, p_share_summary boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      where c.id = a.coach_id and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE' and c.b2b_plan = 'ELITE'
    ) then
    raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501';
  end if;

  insert into private.womens_performance_shares (athlete_id, coach_id, focus, share_summary)
  values (a.id, a.coach_id, p_focus, coalesce(p_share_summary, false))
  on conflict (athlete_id) do update set coach_id = excluded.coach_id, request_id = excluded.request_id,
    focus = excluded.focus, share_summary = excluded.share_summary, shared_at = now(), revoked_at = null,
    response = null, responded_at = null;
end;
$function$;

drop function private.womens_performance_elite_coach(public.athletes_profile);
drop function private.womens_performance_guard(uuid);

revoke all on function public.genesis_womens_performance_share(text, boolean) from public, anon;
grant execute on function public.genesis_womens_performance_share(text, boolean) to authenticated, service_role;

do $archive$
begin
  if exists (select 1 from private.womens_performance_permissions) or exists (select 1 from private.womens_performance_clinical) then
    alter table private.womens_performance_permissions rename to f6_archive_womens_performance_permissions;
    alter table private.womens_performance_clinical rename to f6_archive_womens_performance_clinical;
  else
    drop table private.womens_performance_permissions;
    drop table private.womens_performance_clinical;
  end if;
  if not exists (select 1 from private.womens_performance_shares where client_request_id is not null or professional_review) then
    alter table private.womens_performance_shares drop column client_request_id;
    alter table private.womens_performance_shares drop column professional_review;
  end if;
end
$archive$;

do $assert$
begin
  if to_regprocedure('public.genesis_womens_performance_route(text)') is not null
     or to_regprocedure('public.genesis_womens_performance_share(text,boolean)') is null
     or to_regclass('private.womens_performance_permissions') is not null
     or not has_function_privilege('authenticated', 'public.genesis_womens_performance_share(text,boolean)', 'execute')
     or has_function_privilege('anon', 'public.genesis_womens_performance_share(text,boolean)', 'execute') then
    raise exception 'GENESIS_F6_WOMENS_REVERT_ASSERT';
  end if;
end
$assert$;

commit;
