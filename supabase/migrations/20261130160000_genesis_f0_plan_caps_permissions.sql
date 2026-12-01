-- GENESIS OS — F0 (mapa 2026-11-30): topes B2B de atletas activos 5 / 15 / 149 y reconciliación de permisos por plan.
--
-- Regla comercial (fuente única):
--   Coach Ignición  -> máx. 5 atletas activos;   vende/genera solo Ignición.
--   Coach Evolución -> máx. 15 atletas activos;  vende/genera Ignición y Evolución; edita/aprueba TrainerPro y El Arquitecto.
--   Coach Élite     -> máx. 149 atletas activos; vende todo; el n.º 150 requiere estudio de plan a medida («Estudio»).
--   Disciplina, Women's Performance y marca blanca son exclusivos del coach Élite.
--
-- «Atleta activo» = atleta asignado al coach (athletes_profile.coach_id), con cuenta ACTIVE y con un programa que ocupa
-- plaza: status ACTIVE / SCHEDULED / PAUSED y ends_at > now(). Activar (o renovar, o reasignar a otro coach) un atleta
-- que no ocupa plaza exige plaza libre en el coach de destino. Los excesos ya existentes no se tocan (no hay cambios de
-- datos): solo bloquean nuevas activaciones hasta volver bajo el tope.
--
-- Qué toca (aditivo y reversible, sin cambios de columnas ni de datos):
--   Funciones nuevas (private): genesis_coach_plan_athlete_cap, genesis_coach_plan_can_sell, genesis_coach_id_can_sell,
--     genesis_coach_active_athlete_count, genesis_assert_coach_capacity, genesis_guard_coach_capacity_program,
--     genesis_guard_coach_capacity_reassign, genesis_current_coach_is_elite, genesis_guard_coach_white_label.
--   Función nueva (public): genesis_coach_athlete_capacity() -> lectura de plazas del coach que llama.
--   Disparadores nuevos: athlete_programs (trg_genesis_coach_capacity_program),
--     athletes_profile (trg_genesis_coach_capacity_reassign), coaches_profile (trg_genesis_guard_coach_white_label).
--   Funciones redefinidas: private.coach_can_assign_athlete_plan (mismas firma y permisos; regla de venta por plan),
--     public.resolve_coach_invite (misma firma; regla de venta por plan), parche con ancla comprobada en
--     public.complete_athlete_onboarding, public.genesis_womens_performance_read / _share / _reply (coach Élite).
--   Disciplina exclusiva Élite en TODAS sus vías de lectura del coach (propietario y Super Admin sin cambios):
--     public.daily_logs y public.athlete_daily_metrics (políticas de lectura), fotos de comidas en Storage
--     (private.can_read_athlete_evidence_object para <athlete_id>/daily_meals/...), y el resumen
--     athletes_profile.discipline_metrics: se archiva en private.athlete_discipline_snapshots (mismo patrón que
--     hormonal_data en Women's), la columna queda vacía y se lee con public.genesis_discipline_snapshot().
--     public.get_coach_roster_activity es SECURITY INVOKER: hereda el bloqueo de daily_logs/athlete_daily_metrics.
--   Datos: solo se MUEVE discipline_metrics al archivo privado (copia exacta verificada antes de vaciar la columna).
-- Reversión: supabase/rollbacks/20261130160000_genesis_f0_plan_caps_permissions.revert.sql

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('private.coach_can_assign_athlete_plan(text)') is null
     or to_regprocedure('private.current_user_role()') is null
     or to_regprocedure('private.is_super_admin()') is null
     or to_regprocedure('private.can_read_athlete_user_data(uuid)') is null
     or to_regprocedure('public.resolve_coach_invite(text)') is null
     or to_regprocedure('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)') is null
     or to_regprocedure('public.genesis_womens_performance_read(uuid)') is null
     or to_regprocedure('public.genesis_womens_performance_share(text,boolean)') is null
     or to_regprocedure('public.genesis_womens_performance_reply(uuid,uuid,text)') is null
     or to_regclass('public.athlete_programs') is null
     or to_regclass('public.coach_athlete_invitations') is null
     or to_regclass('public.daily_logs') is null
     or to_regclass('public.athlete_daily_metrics') is null
     or to_regprocedure('private.can_read_athlete_evidence_object(text)') is null
     or to_regprocedure('private.current_athlete_profile_id()') is null
     or to_regprocedure('private.genesis_requester_active()') is null
     or to_regclass('private.athlete_discipline_snapshots') is not null then
    raise exception 'GENESIS_F0_BASELINE_MISSING';
  end if;
  if position('daily_meals' in pg_catalog.pg_get_functiondef('private.can_read_athlete_evidence_object(text)'::regprocedure)) > 0
     or position('can_read_athlete_profile(v_athlete_id)' in pg_catalog.pg_get_functiondef('private.can_read_athlete_evidence_object(text)'::regprocedure)) = 0 then
    raise exception 'GENESIS_F0_EVIDENCE_READ_BASELINE_UNEXPECTED';
  end if;
  if position('nominal_owner' in pg_catalog.pg_get_functiondef('public.resolve_coach_invite(text)'::regprocedure)) = 0 then
    raise exception 'GENESIS_F0_RESOLVE_INVITE_BASELINE_UNEXPECTED';
  end if;
end
$preflight$;

-- ============================================================================
-- 1. REGLA COMERCIAL EN SERVIDOR (fuente única: estas dos funciones)
-- ============================================================================

create or replace function private.genesis_coach_plan_athlete_cap(p_coach_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_coach_plan
    when 'IGNICION' then 5
    when 'EVOLUCION' then 15
    when 'ELITE' then 149
    else 0
  end;
$$;

create or replace function private.genesis_coach_plan_can_sell(p_coach_plan text, p_athlete_plan text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    case p_coach_plan
      when 'IGNICION' then p_athlete_plan = 'IGNICION'
      when 'EVOLUCION' then p_athlete_plan in ('IGNICION', 'EVOLUCION')
      when 'ELITE' then p_athlete_plan in ('IGNICION', 'EVOLUCION', 'ELITE')
      else false
    end,
    false
  );
$$;

create or replace function private.genesis_coach_id_can_sell(p_coach_id uuid, p_athlete_plan text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select private.genesis_coach_plan_can_sell(cp.b2b_plan, p_athlete_plan)
    from public.coaches_profile cp
    where cp.id = p_coach_id
  ), false);
$$;

-- ============================================================================
-- 2. TOPE DE ATLETAS ACTIVOS (5 / 15 / 149), aplicado en servidor por disparadores
-- ============================================================================

create or replace function private.genesis_coach_active_athlete_count(p_coach_id uuid, p_exclude_athlete uuid default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.count(*)::integer
  from public.athletes_profile ap
  join public.users_master u on u.id = ap.user_id
  where ap.coach_id = p_coach_id
    and (p_exclude_athlete is null or ap.id <> p_exclude_athlete)
    and u.account_status = 'ACTIVE'::public.account_status
    and exists (
      select 1
      from public.athlete_programs pr
      where pr.athlete_id = ap.id
        and pr.status in ('ACTIVE', 'SCHEDULED', 'PAUSED')
        and pr.ends_at > pg_catalog.now()
    );
$$;

-- Bloquea la fila del coach (FOR NO KEY UPDATE) para serializar activaciones concurrentes del mismo coach.
create or replace function private.genesis_assert_coach_capacity(p_coach_id uuid, p_athlete_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan text;
  v_limit integer;
  v_active integer;
begin
  if p_coach_id is null then
    return;
  end if;

  select cp.b2b_plan into v_plan
  from public.coaches_profile cp
  where cp.id = p_coach_id
  for no key update;

  if not found then
    return;
  end if;

  v_limit := private.genesis_coach_plan_athlete_cap(v_plan);
  v_active := private.genesis_coach_active_athlete_count(p_coach_id, p_athlete_id);

  if v_active >= v_limit then
    raise exception 'GENESIS_COACH_ATHLETE_LIMIT_REACHED'
      using errcode = 'P0001',
            detail = pg_catalog.json_build_object('plan', v_plan, 'limit', v_limit, 'active', v_active)::text,
            hint = case when v_plan = 'ELITE' then 'GENESIS_CUSTOM_PLAN_STUDY_REQUIRED' else 'GENESIS_PLAN_UPGRADE_REQUIRED' end;
  end if;
end;
$$;

create or replace function private.genesis_guard_coach_capacity_program()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_coach_id uuid;
begin
  -- Solo una fila que pasa a ocupar plaza exige plaza libre.
  if new.status not in ('ACTIVE', 'SCHEDULED', 'PAUSED')
     or new.ends_at is null
     or new.ends_at <= pg_catalog.now() then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and old.athlete_id = new.athlete_id
     and old.status in ('ACTIVE', 'SCHEDULED', 'PAUSED')
     and old.ends_at > pg_catalog.now() then
    return new;
  end if;

  select ap.coach_id into v_coach_id
  from public.athletes_profile ap
  where ap.id = new.athlete_id;

  perform private.genesis_assert_coach_capacity(v_coach_id, new.athlete_id);
  return new;
end;
$$;

drop trigger if exists trg_genesis_coach_capacity_program on public.athlete_programs;
create trigger trg_genesis_coach_capacity_program
before insert or update of status, ends_at, athlete_id on public.athlete_programs
for each row
execute function private.genesis_guard_coach_capacity_program();

create or replace function private.genesis_guard_coach_capacity_reassign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.coach_id is null or new.coach_id is not distinct from old.coach_id then
    return new;
  end if;

  -- Un atleta con plaza ocupada que cambia de coach necesita plaza en el coach de destino.
  if exists (
    select 1
    from public.athlete_programs pr
    where pr.athlete_id = new.id
      and pr.status in ('ACTIVE', 'SCHEDULED', 'PAUSED')
      and pr.ends_at > pg_catalog.now()
  ) then
    perform private.genesis_assert_coach_capacity(new.coach_id, new.id);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_genesis_coach_capacity_reassign on public.athletes_profile;
create trigger trg_genesis_coach_capacity_reassign
before update of coach_id on public.athletes_profile
for each row
execute function private.genesis_guard_coach_capacity_reassign();

-- Lectura de plazas para la interfaz del coach (nunca de otro coach).
create or replace function public.genesis_coach_athlete_capacity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_coach_id uuid;
  v_plan text;
  v_limit integer;
  v_active integer;
begin
  if auth.uid() is null then
    raise exception 'GENESIS_CAPACITY_AUTH_REQUIRED' using errcode = '42501';
  end if;

  select cp.id, cp.b2b_plan into v_coach_id, v_plan
  from public.coaches_profile cp
  join public.users_master u on u.id = cp.user_id
  where cp.user_id = auth.uid()
    and u.role = 'COACH'::public.user_role
    and u.account_status = 'ACTIVE'::public.account_status;

  if v_coach_id is null then
    raise exception 'GENESIS_CAPACITY_COACH_REQUIRED' using errcode = '42501';
  end if;

  v_limit := private.genesis_coach_plan_athlete_cap(v_plan);
  v_active := private.genesis_coach_active_athlete_count(v_coach_id, null);

  return pg_catalog.jsonb_build_object(
    'plan', v_plan,
    'limit', v_limit,
    'active', v_active,
    'available', greatest(v_limit - v_active, 0),
    'requires_custom_plan_study', v_plan = 'ELITE' and v_active >= v_limit
  );
end;
$$;

-- ============================================================================
-- 3. VENTA DE PLANES Y CÓDIGOS POR PLAN DEL COACH
-- ============================================================================

-- Misma firma, mismo propietario y mismos permisos; solo cambia la regla (antes Ignición vendía Evolución y Evolución vendía Élite).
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

  if v_role is distinct from 'COACH' then
    return false;
  end if;

  select cp.b2b_plan
    into v_coach_plan
  from public.coaches_profile cp
  where cp.user_id = auth.uid()
  limit 1;

  return private.genesis_coach_plan_can_sell(v_coach_plan, p_plan);
end;
$$;

-- Vista previa del código (misma firma y forma de salida). Un código de un plan que el coach ya no puede vender no se resuelve.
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
      and private.genesis_coach_plan_can_sell(c.b2b_plan, i.package_tier)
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

  where private.genesis_coach_plan_can_sell(b2b_plan, requested_plan);

$function$;

-- Alta con código: parche en sitio con ancla comprobada (conserva firma, ACL, comentario, fotos y lógica nominal).
-- Tras resolver coach y plan (código genérico o nominal), el plan del coach debe seguir permitiendo esa venta.
do $patch_onboarding$
declare
  v_source text;
  v_patched text;
begin
  select replace(pg_catalog.pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure), E'\r', '')
    into v_source;

  if position('genesis_coach_id_can_sell' in v_source) > 0 then
    raise exception 'GENESIS_F0_ONBOARDING_ALREADY_PATCHED';
  end if;

  v_patched := replace(
    v_source,
    E'  if v_coach_id is null\n     or v_plan is null then\n    raise exception ''INVALID_OR_UNAUTHORIZED_INVITE_CODE'';',
    E'  -- F0: el plan del coach debe seguir permitiendo vender el plan pedido (Ignición: IGN; Evolución: IGN/EVO; Élite: todos).\n'
    || E'  if v_coach_id is not null\n     and v_plan is not null\n     and not private.genesis_coach_id_can_sell(v_coach_id, v_plan) then\n    v_plan := null;\n  end if;\n\n'
    || E'  if v_coach_id is null\n     or v_plan is null then\n    raise exception ''INVALID_OR_UNAUTHORIZED_INVITE_CODE'';'
  );

  if v_patched = v_source then
    raise exception 'GENESIS_F0_ONBOARDING_ANCHOR_NOT_FOUND';
  end if;

  execute v_patched;
end
$patch_onboarding$;

-- ============================================================================
-- 4. MÓDULOS EXCLUSIVOS ÉLITE EN SERVIDOR
-- ============================================================================

create or replace function private.genesis_current_coach_is_elite()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(exists (
    select 1
    from public.coaches_profile cp
    join public.users_master u on u.id = cp.user_id
    where cp.user_id = auth.uid()
      and u.role = 'COACH'::public.user_role
      and u.account_status = 'ACTIVE'::public.account_status
      and cp.b2b_plan = 'ELITE'
  ), false);
$$;

-- 4a. Disciplina (daily_logs): el coach asignado solo lee si su plan es Élite. Propietario y Super Admin sin cambios.
drop policy if exists daily_logs_select_authorized on public.daily_logs;
create policy daily_logs_select_authorized
on public.daily_logs
for select
to authenticated
using (
  private.can_read_athlete_user_data(user_id)
  and (
    user_id = (select auth.uid())
    or private.is_super_admin()
    or private.genesis_current_coach_is_elite()
  )
);

-- 4a2. Telemetría de seguimiento (athlete_daily_metrics, wearables: función Élite): mismo criterio que daily_logs.
drop policy if exists athlete_daily_metrics_select_authorized on public.athlete_daily_metrics;
create policy athlete_daily_metrics_select_authorized
on public.athlete_daily_metrics
for select
to authenticated
using (
  private.can_read_athlete_profile(athlete_id)
  and (
    athlete_id = private.current_athlete_profile_id()
    or private.is_super_admin()
    or private.genesis_current_coach_is_elite()
  )
);

-- 4a3. Fotos de comidas de Disciplina en Storage (<athlete_id>/daily_meals/...): atleta propietario, Super Admin o coach
--      asignado Élite. El resto de evidencias (alta, físico) conserva la regla previa: propietario, Super Admin o coach asignado.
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

  if split_part(p_name, '/', 2) = 'daily_meals' then
    return private.is_super_admin()
      or exists (
        select 1
        from public.athletes_profile ap
        where ap.id = v_athlete_id
          and ap.user_id = auth.uid()
      )
      or (private.is_assigned_coach(v_athlete_id) and private.genesis_current_coach_is_elite());
  end if;

  return private.can_read_athlete_profile(v_athlete_id);
end;
$$;

-- 4a4. Resumen de Disciplina (athletes_profile.discipline_metrics). Cualquier lector del perfil lo veía, también un coach
--      no Élite. Se archiva en privado (copia exacta), la columna queda vacía y cada nueva escritura se desvía al archivo.
create table private.athlete_discipline_snapshots (
  athlete_id uuid primary key references public.athletes_profile(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default pg_catalog.now()
);
alter table private.athlete_discipline_snapshots enable row level security;
revoke all on private.athlete_discipline_snapshots from public, anon, authenticated;
comment on table private.athlete_discipline_snapshots is
  'F0: resumen privado del último registro de Disciplina (antes athletes_profile.discipline_metrics). Lectura solo vía public.genesis_discipline_snapshot().';

lock table public.athletes_profile in share row exclusive mode;

insert into private.athlete_discipline_snapshots (athlete_id, payload)
select ap.id, ap.discipline_metrics
from public.athletes_profile ap
where ap.discipline_metrics is not null;

update public.athletes_profile ap
set discipline_metrics = null
from private.athlete_discipline_snapshots s
where s.athlete_id = ap.id
  and ap.discipline_metrics = s.payload;

do $discipline_archive$
begin
  if exists (select 1 from public.athletes_profile where discipline_metrics is not null) then
    raise exception 'GENESIS_F0_DISCIPLINE_ARCHIVE_INCOMPLETE';
  end if;
end
$discipline_archive$;

create or replace function private.genesis_archive_discipline_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.discipline_metrics is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'GENESIS_DISCIPLINE_SNAPSHOT_PRIVATE' using errcode = '42501';
  end if;

  insert into private.athlete_discipline_snapshots (athlete_id, payload, updated_at)
  values (new.id, new.discipline_metrics, pg_catalog.now())
  on conflict (athlete_id) do update
    set payload = excluded.payload, updated_at = excluded.updated_at;

  new.discipline_metrics := null;
  return new;
end;
$$;

drop trigger if exists trg_genesis_archive_discipline_snapshot on public.athletes_profile;
create trigger trg_genesis_archive_discipline_snapshot
before insert or update of discipline_metrics on public.athletes_profile
for each row
execute function private.genesis_archive_discipline_snapshot();

-- Lectura del resumen: la propia atleta (p_athlete nulo o su id), Super Admin o su coach asignado con plan Élite.
create or replace function public.genesis_discipline_snapshot(p_athlete uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_athlete uuid;
begin
  if auth.uid() is null or not private.genesis_requester_active() then
    raise exception 'GENESIS_DISCIPLINE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if p_athlete is null then
    select ap.id into v_athlete from public.athletes_profile ap where ap.user_id = auth.uid();
  elsif private.is_super_admin()
     or exists (select 1 from public.athletes_profile ap where ap.id = p_athlete and ap.user_id = auth.uid())
     or (private.is_assigned_coach(p_athlete) and private.genesis_current_coach_is_elite()) then
    v_athlete := p_athlete;
  else
    raise exception 'GENESIS_DISCIPLINE_ACCESS_DENIED' using errcode = '42501';
  end if;

  return (select s.payload from private.athlete_discipline_snapshots s where s.athlete_id = v_athlete);
end;
$$;

-- 4b. Women's Performance: compartir, leer y responder exigen un coach asignado con plan Élite.
--     La privacidad previa se conserva: Super Admin no lee diarios; coach ajeno, revocación y reasignación cortan el acceso.
do $patch_womens$
declare
  v_fn text;
  v_source text;
  v_patched text;
  v_anchor text;
  v_replacement text;
begin
  -- Lectura (rama del coach).
  v_fn := 'public.genesis_womens_performance_read(uuid)';
  v_source := replace(pg_catalog.pg_get_functiondef(v_fn::regprocedure), E'\r', '');
  v_anchor := E'    where ap.id = p_athlete and c.user_id = auth.uid()\n      and u.role::text = ''COACH'' and u.account_status::text = ''ACTIVE'';';
  v_replacement := E'    where ap.id = p_athlete and c.user_id = auth.uid()\n      and u.role::text = ''COACH'' and u.account_status::text = ''ACTIVE''\n      and c.b2b_plan = ''ELITE'';';
  v_patched := replace(v_source, v_anchor, v_replacement);
  if v_patched = v_source then raise exception 'GENESIS_F0_WOMENS_READ_ANCHOR_NOT_FOUND'; end if;
  execute v_patched;

  -- Compartir (la atleta solo puede compartir con un coach Élite).
  v_fn := 'public.genesis_womens_performance_share(text,boolean)';
  v_source := replace(pg_catalog.pg_get_functiondef(v_fn::regprocedure), E'\r', '');
  v_anchor := E'where c.id = a.coach_id and u.role::text = ''COACH'' and u.account_status::text = ''ACTIVE''';
  v_replacement := E'where c.id = a.coach_id and u.role::text = ''COACH'' and u.account_status::text = ''ACTIVE'' and c.b2b_plan = ''ELITE''';
  v_patched := replace(v_source, v_anchor, v_replacement);
  if v_patched = v_source then raise exception 'GENESIS_F0_WOMENS_SHARE_ANCHOR_NOT_FOUND'; end if;
  execute v_patched;

  -- Responder.
  v_fn := 'public.genesis_womens_performance_reply(uuid,uuid,text)';
  v_source := replace(pg_catalog.pg_get_functiondef(v_fn::regprocedure), E'\r', '');
  v_anchor := E'where c.id = a.coach_id and c.user_id = auth.uid() and u.role::text = ''COACH'' and u.account_status::text = ''ACTIVE''';
  v_replacement := E'where c.id = a.coach_id and c.user_id = auth.uid() and u.role::text = ''COACH'' and u.account_status::text = ''ACTIVE'' and c.b2b_plan = ''ELITE''';
  v_patched := replace(v_source, v_anchor, v_replacement);
  if v_patched = v_source then raise exception 'GENESIS_F0_WOMENS_REPLY_ANCHOR_NOT_FOUND'; end if;
  execute v_patched;
end
$patch_womens$;

-- 4c. Marca blanca: un coach que no es Élite no puede cambiar su identidad visual.
--     Sin SECURITY DEFINER a propósito: current_user debe ser el rol real que escribe (como en guard_coach_profile_authority).
create or replace function private.genesis_guard_coach_white_label()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  if private.is_super_admin() then
    return new;
  end if;

  if new.b2b_plan = 'ELITE' then
    return new;
  end if;

  if new.theme_id is distinct from old.theme_id
     or new.theme_color is distinct from old.theme_color
     or new.bg_color is distinct from old.bg_color
     or new.theme_config is distinct from old.theme_config
     or new.brand_color is distinct from old.brand_color
     or new.brand_logo_url is distinct from old.brand_logo_url
     or new.logo_url is distinct from old.logo_url
     or new.watermark_text is distinct from old.watermark_text
     or new.watermark_pattern is distinct from old.watermark_pattern
     or new.watermark_opacity is distinct from old.watermark_opacity
     or new.watermark_intensity is distinct from old.watermark_intensity
     or new.watermark_size is distinct from old.watermark_size
  then
    raise exception 'GENESIS_WHITE_LABEL_ELITE_REQUIRED' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_genesis_guard_coach_white_label on public.coaches_profile;
create trigger trg_genesis_guard_coach_white_label
before update on public.coaches_profile
for each row
execute function private.genesis_guard_coach_white_label();

-- ============================================================================
-- 5. PERMISOS
-- ============================================================================

revoke all on function private.genesis_coach_plan_athlete_cap(text) from public, anon, authenticated;
revoke all on function private.genesis_coach_plan_can_sell(text, text) from public, anon, authenticated;
revoke all on function private.genesis_coach_id_can_sell(uuid, text) from public, anon, authenticated;
revoke all on function private.genesis_coach_active_athlete_count(uuid, uuid) from public, anon, authenticated;
revoke all on function private.genesis_assert_coach_capacity(uuid, uuid) from public, anon, authenticated;
revoke all on function private.genesis_guard_coach_capacity_program() from public, anon, authenticated;
revoke all on function private.genesis_guard_coach_capacity_reassign() from public, anon, authenticated;
revoke all on function private.genesis_guard_coach_white_label() from public, anon;
grant execute on function private.genesis_guard_coach_white_label() to authenticated;

-- Usada por la política de daily_logs: se evalúa con el rol de quien consulta.
revoke all on function private.genesis_current_coach_is_elite() from public, anon;
grant execute on function private.genesis_current_coach_is_elite() to authenticated;

revoke all on function public.genesis_coach_athlete_capacity() from public, anon;
grant execute on function public.genesis_coach_athlete_capacity() to authenticated;

revoke all on function private.genesis_archive_discipline_snapshot() from public, anon, authenticated;
revoke all on function public.genesis_discipline_snapshot(uuid) from public, anon;
grant execute on function public.genesis_discipline_snapshot(uuid) to authenticated;
comment on function public.genesis_discipline_snapshot(uuid) is
  'F0: resumen privado de Disciplina para la propia atleta, Super Admin o su coach asignado Élite.';

comment on function public.genesis_coach_athlete_capacity() is
  'F0: plazas del coach que llama (plan, tope 5/15/149, atletas activos, disponibles y si requiere estudio de plan a medida).';
comment on function private.genesis_coach_plan_athlete_cap(text) is
  'F0: fuente única del tope de atletas activos por plan B2B (Ignición 5, Evolución 15, Élite 149).';
comment on function private.genesis_coach_plan_can_sell(text, text) is
  'F0: fuente única de la venta de planes por plan B2B (Ignición: IGN; Evolución: IGN/EVO; Élite: todos).';

-- ============================================================================
-- 6. COMPROBACIÓN FINAL (si algo no quedó como se espera, toda la migración se revierte)
-- ============================================================================

do $assert$
begin
  if private.genesis_coach_plan_athlete_cap('IGNICION') <> 5
     or private.genesis_coach_plan_athlete_cap('EVOLUCION') <> 15
     or private.genesis_coach_plan_athlete_cap('ELITE') <> 149
     or private.genesis_coach_plan_can_sell('IGNICION', 'EVOLUCION')
     or private.genesis_coach_plan_can_sell('EVOLUCION', 'ELITE')
     or not private.genesis_coach_plan_can_sell('ELITE', 'ELITE') then
    raise exception 'GENESIS_F0_RULES_ASSERTION_FAILED';
  end if;
  if position('genesis_coach_id_can_sell' in pg_catalog.pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure)) = 0
     or position('genesis_coach_plan_can_sell' in pg_catalog.pg_get_functiondef('public.resolve_coach_invite(text)'::regprocedure)) = 0
     or position('b2b_plan = ''ELITE''' in pg_catalog.pg_get_functiondef('public.genesis_womens_performance_read(uuid)'::regprocedure)) = 0
     or position('daily_meals' in pg_catalog.pg_get_functiondef('private.can_read_athlete_evidence_object(text)'::regprocedure)) = 0
     or exists (select 1 from public.athletes_profile where discipline_metrics is not null) then
    raise exception 'GENESIS_F0_PATCH_ASSERTION_FAILED';
  end if;
end
$assert$;

commit;
