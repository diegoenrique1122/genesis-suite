begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

select has_function(
  'private',
  'genesis_requester_active',
  array[]::text[],
  'active-account helper exists'
);

select has_function(
  'private',
  'genesis_enforce_training_plan_reaudit',
  array[]::text[],
  'training-plan re-audit trigger function exists'
);

select has_trigger(
  'public',
  'athletes_profile',
  'trg_genesis_training_plan_reaudit',
  'athlete training-plan re-audit trigger is installed'
);

select ok(
  to_regclass('storage.objects') is null
  or exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'athletes_profile'
      and policyname = 'genesis_active_account_required'
      and permissive = 'RESTRICTIVE'
  ),
  'athletes_profile has the restrictive active-account policy'
);

select ok(
  exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'genesis_active_account_required'
      and permissive = 'RESTRICTIVE'
  ),
  'Storage has the restrictive active-session policy when Storage exists'
);

select ok(
  not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'users_master'
      and policyname = 'genesis_active_account_required'
  ),
  'users_master keeps minimal status visibility for the suspension screen'
);

select ok(
  not has_function_privilege(
    'anon',
    'private.genesis_requester_active()',
    'EXECUTE'
  ),
  'anonymous callers cannot invoke the helper'
);

select ok(
  has_function_privilege(
    'authenticated',
    'private.genesis_requester_active()',
    'EXECUTE'
  ),
  'authenticated RLS policies can invoke the helper'
);

select * from finish();

rollback;
