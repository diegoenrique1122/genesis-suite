-- GENESIS OS — REVERSIÓN de 20261130160000_genesis_f0_plan_caps_permissions.sql
--
-- Devuelve el catálogo a su estado anterior a F0 sin perder datos: no borra filas, programas, invitaciones,
-- registros de Disciplina ni consentimientos de Women's Performance. Los atletas activados durante la vigencia de F0
-- siguen activos. El resumen de Disciplina archivado vuelve a athletes_profile.discipline_metrics antes de retirar
-- el archivo privado (con comprobación de copia exacta). Ejecutar solo con aprobación y en el mismo proyecto donde se aplicó la migración.
-- Nota: las funciones restauradas quedan sin retornos de carro (CR); su lógica es idéntica a la previa.
-- Después de ejecutarla, retirar la fila de supabase_migrations.schema_migrations correspondiente a F0
-- (supabase migration repair --status reverted <versión>) para que el historial refleje la reversión.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 1. Disparadores nuevos.
drop trigger if exists trg_genesis_coach_capacity_program on public.athlete_programs;
drop trigger if exists trg_genesis_coach_capacity_reassign on public.athletes_profile;
drop trigger if exists trg_genesis_guard_coach_white_label on public.coaches_profile;

-- 2. Política original de daily_logs.
drop policy if exists daily_logs_select_authorized on public.daily_logs;
create policy daily_logs_select_authorized
on public.daily_logs
for select
to authenticated
using (private.can_read_athlete_user_data(user_id));

-- 2b. Telemetría: política original.
drop policy if exists athlete_daily_metrics_select_authorized on public.athlete_daily_metrics;
create policy athlete_daily_metrics_select_authorized
on public.athlete_daily_metrics
for select
to authenticated
using (private.can_read_athlete_profile(athlete_id));

-- 2c. Storage: lectura original de evidencias (sin la regla de daily_meals).
create or replace function private.can_read_athlete_evidence_object(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_athlete_id uuid;
begin
  if auth.uid() is null then
    return false;
  end if;

  v_athlete_id := private.athlete_id_from_evidence_object_name(p_name);

  if v_athlete_id is null then
    return false;
  end if;

  return private.can_read_athlete_profile(v_athlete_id);
end;
$$;

-- 2d. Resumen de Disciplina: vuelve a athletes_profile.discipline_metrics antes de retirar el archivo.
--     Primero se quita el disparador (si no, volvería a desviar el dato al archivo).
drop trigger if exists trg_genesis_archive_discipline_snapshot on public.athletes_profile;
update public.athletes_profile ap
set discipline_metrics = s.payload
from private.athlete_discipline_snapshots s
where s.athlete_id = ap.id;
do $restore_discipline$
begin
  if exists (
    select 1
    from private.athlete_discipline_snapshots s
    join public.athletes_profile ap on ap.id = s.athlete_id
    where ap.discipline_metrics is distinct from s.payload
  ) then
    raise exception 'GENESIS_F0_REVERT_DISCIPLINE_RESTORE_INCOMPLETE';
  end if;
end
$restore_discipline$;
drop function if exists public.genesis_discipline_snapshot(uuid);
drop function if exists private.genesis_archive_discipline_snapshot();
drop table if exists private.athlete_discipline_snapshots;

-- 3. Regla de venta original.
create or replace function private.coach_can_assign_athlete_plan(p_plan text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
  v_coach_plan text;
begin
  v_role := private.current_user_role();

  if v_role = 'SUPER_ADMIN' then
    return p_plan in ('IGNICION', 'EVOLUCION', 'ELITE');
  end if;

  if v_role <> 'COACH' then
    return false;
  end if;

  select cp.b2b_plan
    into v_coach_plan
  from public.coaches_profile cp
  where cp.user_id = auth.uid()
  limit 1;

  if v_coach_plan = 'IGNICION' then
    return p_plan in ('IGNICION', 'EVOLUCION');
  elsif v_coach_plan in ('EVOLUCION', 'ELITE') then
    return p_plan in ('IGNICION', 'EVOLUCION', 'ELITE');
  end if;

  return false;
end;
$$;

-- 4. Vista previa del código original (20261130120000_genesis_athlete_nominal_invitation.sql).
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


-- 5. Alta: retirar el bloque F0 insertado en sitio.
do $revert_onboarding$
declare
  v_source text;
  v_reverted text;
begin
  select replace(pg_catalog.pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure), E'\r', '')
    into v_source;
  v_reverted := replace(
    v_source,
    E'  -- F0: el plan del coach debe seguir permitiendo vender el plan pedido (Ignición: IGN; Evolución: IGN/EVO; Élite: todos).\n'
    || E'  if v_coach_id is not null\n     and v_plan is not null\n     and not private.genesis_coach_id_can_sell(v_coach_id, v_plan) then\n    v_plan := null;\n  end if;\n\n',
    ''
  );
  if v_reverted = v_source then
    raise exception 'GENESIS_F0_REVERT_ONBOARDING_BLOCK_NOT_FOUND';
  end if;
  execute v_reverted;
end
$revert_onboarding$;

-- 6. Women's Performance: retirar la condición de coach Élite.
do $revert_womens$
declare
  v_fn text;
  v_source text;
  v_reverted text;
begin
  foreach v_fn in array array[
    'public.genesis_womens_performance_read(uuid)',
    'public.genesis_womens_performance_share(text,boolean)',
    'public.genesis_womens_performance_reply(uuid,uuid,text)'
  ] loop
    v_source := replace(pg_catalog.pg_get_functiondef(v_fn::regprocedure), E'\r', '');
    v_reverted := replace(replace(v_source,
      E'\n      and c.b2b_plan = ''ELITE'';', ';'),
      E' and c.b2b_plan = ''ELITE''', '');
    if v_reverted = v_source then
      raise exception 'GENESIS_F0_REVERT_WOMENS_NOT_FOUND: %', v_fn;
    end if;
    execute v_reverted;
  end loop;
end
$revert_womens$;

-- 7. Funciones nuevas de F0.
drop function if exists public.genesis_coach_athlete_capacity();
drop function if exists private.genesis_guard_coach_white_label();
drop function if exists private.genesis_current_coach_is_elite();
drop function if exists private.genesis_guard_coach_capacity_reassign();
drop function if exists private.genesis_guard_coach_capacity_program();
drop function if exists private.genesis_assert_coach_capacity(uuid, uuid);
drop function if exists private.genesis_coach_active_athlete_count(uuid, uuid);
drop function if exists private.genesis_coach_id_can_sell(uuid, text);
drop function if exists private.genesis_coach_plan_can_sell(text, text);
drop function if exists private.genesis_coach_plan_athlete_cap(text);

do $assert$
begin
  if to_regprocedure('private.genesis_coach_plan_athlete_cap(text)') is not null
     or to_regclass('private.athlete_discipline_snapshots') is not null
     or position('daily_meals' in pg_catalog.pg_get_functiondef('private.can_read_athlete_evidence_object(text)'::regprocedure)) > 0
     or position('genesis_coach' in pg_catalog.pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure)) > 0
     or position('genesis_coach_plan_can_sell' in pg_catalog.pg_get_functiondef('public.resolve_coach_invite(text)'::regprocedure)) > 0 then
    raise exception 'GENESIS_F0_REVERT_ASSERTION_FAILED';
  end if;
end
$assert$;

commit;
