-- Genesis OS - P0 integrity guards
--
-- 1. A suspended identity must lose Data API and Storage access immediately,
--    even while an already-issued JWT has not expired yet.
-- 2. An athlete cannot change an approved training prescription while keeping
--    the protocol in APPROVED. A changed prescription must return to audit.

create or replace function private.genesis_requester_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1
      from public.users_master identity_row
      join auth.sessions session_row
        on session_row.user_id = identity_row.id
       and session_row.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      where identity_row.id = (select auth.uid())
        and identity_row.account_status::text = 'ACTIVE'
        and (
          session_row.not_after is null
          or session_row.not_after > pg_catalog.now()
        )
    ),
    false
  );
$$;

revoke all on function private.genesis_requester_active() from public;
revoke all on function private.genesis_requester_active() from anon;
grant execute on function private.genesis_requester_active() to authenticated;
grant execute on function private.genesis_requester_active() to service_role;

comment on function private.genesis_requester_active() is
  'Fail-closed RLS helper. Requires an ACTIVE canonical identity and a JWT session_id that still exists in auth.sessions.';

create or replace function private.genesis_enforce_training_plan_reaudit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  requester uuid := (select auth.uid());
begin
  -- Service-controlled writes and coach/super-admin reviews are handled by the
  -- existing authority trigger. This guard targets only the athlete owner.
  if requester is not null
     and requester = old.user_id
     and new.training_plan is distinct from old.training_plan
  then
    if not private.genesis_requester_active() then
      raise exception 'GENESIS_ACTIVE_ACCOUNT_REQUIRED'
        using errcode = '42501';
    end if;

    if new.routine_status::text is distinct from 'PENDING_AUDIT' then
      raise exception 'GENESIS_TRAINING_PLAN_REAUDIT_REQUIRED'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.genesis_enforce_training_plan_reaudit() from public;
revoke all on function private.genesis_enforce_training_plan_reaudit() from anon;
revoke all on function private.genesis_enforce_training_plan_reaudit() from authenticated;

drop trigger if exists trg_genesis_training_plan_reaudit
  on public.athletes_profile;

create trigger trg_genesis_training_plan_reaudit
before update of training_plan, routine_status
on public.athletes_profile
for each row
execute function private.genesis_enforce_training_plan_reaudit();

-- Restrictive policies are ANDed with the existing per-resource policies.
-- They do not grant new access. users_master is intentionally excluded so a
-- suspended user can read the minimum canonical status required to render the
-- suspension screen. Public exercise reference data and the non-sensitive
-- global theme are excluded as well.
do $$
declare
  target record;
begin
  for target in
    select table_schema, table_name
    from information_schema.tables
    where table_schema = 'public'
      and table_type = 'BASE TABLE'
      and table_name not in (
        'users_master',
        'biomechanical_library',
        'super_admin_settings'
      )
      and exists (
        select 1
        from pg_catalog.pg_class relation
        join pg_catalog.pg_namespace namespace
          on namespace.oid = relation.relnamespace
        where namespace.nspname = table_schema
          and relation.relname = table_name
          and relation.relrowsecurity
      )
  loop
    execute format(
      'drop policy if exists genesis_active_account_required on %I.%I',
      target.table_schema,
      target.table_name
    );

    execute format(
      'create policy genesis_active_account_required on %I.%I as restrictive for all to authenticated using (private.genesis_requester_active()) with check (private.genesis_requester_active())',
      target.table_schema,
      target.table_name
    );
  end loop;
end;
$$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists genesis_active_account_required on storage.objects;

    create policy genesis_active_account_required
    on storage.objects
    as restrictive
    for all
    to authenticated
    using (private.genesis_requester_active())
    with check (private.genesis_requester_active());

    comment on policy genesis_active_account_required on storage.objects is
      'Blocks Storage operations unless the canonical account is ACTIVE and the JWT session still exists. Existing signed URLs remain valid until expiry.';
  end if;
end;
$$;
