-- GENESIS OS — F6.2 · Women's Performance «Mi ruta» (lote de diciembre, 6 dic 2026). Requiere F6.1, F0 (coach Élite en
-- Women's), F1 (objetivo), F2 (nutrición) y F3 (Disciplina).
--
-- Qué hace:
--   1. Separa tres cosas: registro privado (checkins y declaración clínica, nunca compartidos), PERMISO de compartir con el
--      coach Élite asignado (alcance: resumen sí/no; revocable) y SOLICITUD de adaptación (tabla existente
--      private.womens_performance_shares: tema + resumen opcional). Una solicitud exige permiso activo y solo lleva el resumen
--      si el permiso lo incluye. Retirar el permiso retira las solicitudes; retirar una solicitud conserva el permiso.
--      Compatibilidad: la interfaz anterior comparte con una sola llamada; esa llamada crea también el permiso (origen REQUEST).
--   2. Deduplica reintentos: la solicitud acepta un identificador del cliente; repetirlo devuelve la misma solicitud (misma
--      tarjeta en «Hoy», misma huella).
--   3. Guarda clínica: embarazo, posparto u otra condición declarada, o una ausencia menstrual inesperada comunicada
--      expresamente con objetivo FAT_LOSS → aviso de revisión profesional y bloqueo de sugerencias para intensificar
--      definición o déficit. NULL = desconocido; la falta de registros nunca es ausencia menstrual. La solicitud enviada con
--      la guarda activa lleva solo la marca professional_review (sin detalle clínico).
--   4. «Mi ruta» (public.genesis_womens_performance_route): objetivo, bloque, semana y actividad de hoy desde las versiones
--      vigentes (programa, calendario F3, nutrición F2, Trainer Pro y recuperación declarada). Lo ausente queda null.
--      No lee ni infiere el ciclo; nada cambia cargas, series, calorías, macros ni suplementos.
--   5. Revocación inmediata: un disparador nuevo retira el permiso cuando cambia el coach, el plan, el género o el alta; la
--      lectura y la respuesta del coach comprueban el permiso en cada consulta.
--
-- Tablas que toca: CREA private.womens_performance_permissions y private.womens_performance_clinical. ALTERA
-- private.womens_performance_shares (añade client_request_id y professional_review; sin cambiar filas existentes salvo los
-- valores por defecto de las columnas nuevas). Inserta un permiso por cada solicitud activa existente (mismo coach y alcance).
-- Disparador nuevo en public.athletes_profile (after update of coach_id, b2c_plan, gender, is_onboarded).
-- Funciones: redefine public.genesis_womens_performance_read(uuid) y public.genesis_womens_performance_reply(uuid,uuid,text);
-- sustituye public.genesis_womens_performance_share(text,boolean) por (text,boolean,uuid) con salida jsonb; crea
-- public.genesis_womens_performance_permission, _withdraw, _clinical y _route, y private.womens_performance_guard.
-- Lee sin modificar athletes_profile, athlete_programs, discipline_*, daily_logs, athlete_training_sessions y la nutrición F2.
--
-- Reversión: supabase/rollbacks/20261206020000_genesis_f6_womens_route.revert.sql (reinstala las definiciones de F0 y archiva
-- permisos y declaraciones si tienen filas).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_meal_evidence_purge(text,jsonb)') is null then
    raise exception 'GENESIS_F6_WOMENS_REQUIRES_F61';
  end if;
  if to_regprocedure('public.genesis_womens_performance_share(text,boolean)') is null
     or to_regprocedure('public.genesis_womens_performance_read(uuid)') is null
     or to_regprocedure('public.genesis_womens_performance_reply(uuid,uuid,text)') is null
     or to_regprocedure('private.womens_performance_summary(uuid)') is null
     or position('b2b_plan = ''ELITE''' in pg_catalog.pg_get_functiondef('public.genesis_womens_performance_read(uuid)'::regprocedure)) = 0
     or to_regprocedure('private.genesis_goal_code(text)') is null
     or to_regprocedure('private.genesis_discipline_day_type(uuid,date,jsonb)') is null
     or to_regprocedure('private.genesis_discipline_nutrition_today(uuid,date,text)') is null then
    raise exception 'GENESIS_F6_WOMENS_REQUIRES_F0_F3';
  end if;
  if to_regprocedure('public.genesis_womens_performance_route(text)') is not null then
    raise exception 'GENESIS_F6_WOMENS_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ tablas (con recuperación)
do $restore$
begin
  if to_regclass('private.f6_archive_womens_performance_permissions') is not null then
    alter table private.f6_archive_womens_performance_permissions rename to womens_performance_permissions;
  end if;
  if to_regclass('private.f6_archive_womens_performance_clinical') is not null then
    alter table private.f6_archive_womens_performance_clinical rename to womens_performance_clinical;
  end if;
end
$restore$;

create table if not exists private.womens_performance_permissions (
  athlete_id uuid primary key references public.athletes_profile(id) on delete cascade,
  coach_id uuid references public.coaches_profile(id) on delete set null,
  share_summary boolean not null default false,
  source text not null default 'PERMISSION' check (source in ('PERMISSION', 'REQUEST', 'BACKFILL')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_reason text check (revoked_reason in ('ATHLETE', 'PROFILE_CHANGE')),
  revision integer not null default 1 check (revision between 1 and 1000000000),
  constraint womens_performance_permissions_revoked_chk check ((revoked_at is null) = (revoked_reason is null))
);
create index if not exists womens_performance_permissions_coach_idx on private.womens_performance_permissions (coach_id);

create table if not exists private.womens_performance_clinical (
  athlete_id uuid primary key references public.athletes_profile(id) on delete cascade,
  pregnancy boolean,
  postpartum boolean,
  other_condition boolean,
  unexpected_absence boolean,
  updated_at timestamptz not null default now()
);

alter table private.womens_performance_permissions enable row level security;
alter table private.womens_performance_clinical enable row level security;
revoke all on table private.womens_performance_permissions, private.womens_performance_clinical
  from public, anon, authenticated, service_role;

alter table private.womens_performance_shares add column if not exists client_request_id uuid;
alter table private.womens_performance_shares add column if not exists professional_review boolean not null default false;

-- Un permiso por cada solicitud activa ya existente (mismo coach y alcance): nadie pierde ni gana acceso al aplicar.
insert into private.womens_performance_permissions (athlete_id, coach_id, share_summary, source, granted_at)
select s.athlete_id, s.coach_id, s.share_summary, 'BACKFILL', s.shared_at
from private.womens_performance_shares s
where s.revoked_at is null
on conflict (athlete_id) do nothing;

-- ------------------------------------------------------------------------------------------------ guarda clínica
-- professionalReview: embarazo, posparto u otra condición declarada (true), o ausencia menstrual inesperada comunicada
-- expresamente (true) con objetivo FAT_LOSS. NULL nunca activa nada; no se mira la frecuencia de registros.
create or replace function private.womens_performance_guard(p_athlete uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((
    select coalesce(c.pregnancy, false) or coalesce(c.postpartum, false) or coalesce(c.other_condition, false)
      or (coalesce(c.unexpected_absence, false) and private.genesis_goal_code(ap.goal) = 'FAT_LOSS')
    from private.womens_performance_clinical c
    join public.athletes_profile ap on ap.id = c.athlete_id
    where c.athlete_id = p_athlete), false);
$$;

-- Coach asignado, activo y Élite de una atleta (o NULL).
create or replace function private.womens_performance_elite_coach(a public.athletes_profile)
returns uuid
language sql
stable
security definer
set search_path to ''
as $$
  select c.id from public.coaches_profile c
  join public.users_master u on u.id = c.user_id
  where c.id = a.coach_id and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE' and c.b2b_plan = 'ELITE';
$$;

-- ------------------------------------------------------------------------------------------------ lectura
create or replace function public.genesis_womens_performance_read(p_athlete uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  a public.athletes_profile;
  v_permission private.womens_performance_permissions;
  shared jsonb;
  v_guard boolean;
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

  -- Permiso vigente: del coach asignado actual, sin revocar y con coach Élite activo.
  select pm.* into v_permission from private.womens_performance_permissions pm
  where pm.athlete_id = a.id and pm.revoked_at is null and pm.coach_id = a.coach_id
    and pm.coach_id = private.womens_performance_elite_coach(a);

  select jsonb_build_object(
    'requestId', s.request_id,
    'focus', s.focus,
    'sharedAt', s.shared_at,
    'shareSummary', s.share_summary and v_permission.share_summary,
    'summary', case when s.share_summary and v_permission.share_summary then private.womens_performance_summary(a.id) else null end,
    'professionalReview', s.professional_review,
    'response', s.response,
    'respondedAt', s.responded_at
  )
  into shared from private.womens_performance_shares s
  where v_permission.athlete_id is not null
    and s.athlete_id = a.id and s.coach_id = a.coach_id and s.revoked_at is null;

  if p_athlete is not null then
    return jsonb_build_object('available', shared is not null, 'share', shared);
  end if;

  v_guard := private.womens_performance_guard(a.id);
  return jsonb_build_object('available', true, 'athleteId', a.id, 'coachId', a.coach_id,
    'eliteCoach', private.womens_performance_elite_coach(a) is not null,
    'share', shared,
    'permission', case when v_permission.athlete_id is null then null else jsonb_build_object(
      'shareSummary', v_permission.share_summary, 'grantedAt', v_permission.granted_at) end,
    'clinical', (select jsonb_build_object('pregnancy', c.pregnancy, 'postpartum', c.postpartum,
        'otherCondition', c.other_condition, 'unexpectedAbsence', c.unexpected_absence, 'updatedAt', c.updated_at)
      from private.womens_performance_clinical c where c.athlete_id = a.id),
    'guard', jsonb_build_object('professionalReview', v_guard, 'intensifyBlocked', v_guard),
    'legacyPeriodStart', (select l.payload->>'lastPeriodDate' from private.womens_performance_legacy l where l.athlete_id = a.id),
    'checkins', coalesce((
      select jsonb_agg(to_jsonb(q) order by q.day desc)
      from (select day, period_start, energy, recovery, symptoms from private.womens_performance_checkins
        where athlete_id = a.id order by day desc limit 90) q
    ), '[]'::jsonb)
  );
end;
$$;

-- ------------------------------------------------------------------------------------------------ permiso
create or replace function public.genesis_womens_performance_permission(p_grant boolean, p_share_summary boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  a public.athletes_profile;
  v_coach uuid;
begin
  select * into a from public.athletes_profile where user_id = auth.uid() for update;
  if a.id is null or not private.genesis_requester_active() then
    raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if not coalesce(p_grant, false) then
    update private.womens_performance_permissions set revoked_at = now(), revoked_reason = 'ATHLETE', revision = revision + 1
    where athlete_id = a.id and revoked_at is null;
    update private.womens_performance_shares
    set revoked_at = now(), response = null, responded_at = null, share_summary = false
    where athlete_id = a.id and revoked_at is null;
    return jsonb_build_object('granted', false);
  end if;
  v_coach := private.womens_performance_elite_coach(a);
  if not private.womens_performance_eligible(a) or v_coach is null then
    raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501';
  end if;
  insert into private.womens_performance_permissions as pm (athlete_id, coach_id, share_summary, source)
  values (a.id, v_coach, coalesce(p_share_summary, false), 'PERMISSION')
  on conflict (athlete_id) do update set coach_id = excluded.coach_id, share_summary = excluded.share_summary,
    source = 'PERMISSION', granted_at = case when pm.revoked_at is null and pm.coach_id = excluded.coach_id then pm.granted_at else now() end,
    revoked_at = null, revoked_reason = null, revision = pm.revision + 1;
  -- Quitar el resumen del permiso lo quita también de la solicitud activa.
  if not coalesce(p_share_summary, false) then
    update private.womens_performance_shares set share_summary = false where athlete_id = a.id and revoked_at is null;
  end if;
  return jsonb_build_object('granted', true, 'shareSummary', coalesce(p_share_summary, false));
end;
$$;

-- ------------------------------------------------------------------------------------------------ solicitud
drop function public.genesis_womens_performance_share(text, boolean);

create function public.genesis_womens_performance_share(p_focus text, p_share_summary boolean default false,
  p_client_request_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  a public.athletes_profile;
  v_coach uuid;
  v_permission private.womens_performance_permissions;
  v_existing private.womens_performance_shares;
  v_summary boolean;
  v_row private.womens_performance_shares;
begin
  select * into a from public.athletes_profile where user_id = auth.uid() for update;
  if a.id is null then raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501'; end if;

  -- Compatibilidad: sin tema = retirar el acceso (permiso y solicitudes), como en la interfaz anterior.
  if p_focus is null then
    perform public.genesis_womens_performance_permission(false, false);
    return jsonb_build_object('revoked', true);
  end if;

  v_coach := private.womens_performance_elite_coach(a);
  if not private.womens_performance_eligible(a) or v_coach is null then
    raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if p_focus not in ('TRAINING', 'NUTRITION', 'RECOVERY') then
    raise exception 'WOMENS_PERFORMANCE_INVALID_FOCUS' using errcode = '22023';
  end if;

  -- Reintento del mismo envío: misma solicitud, sin tarjeta nueva.
  select s.* into v_existing from private.womens_performance_shares s where s.athlete_id = a.id;
  if p_client_request_id is not null and v_existing.athlete_id is not null and v_existing.revoked_at is null
     and v_existing.client_request_id = p_client_request_id and v_existing.coach_id = v_coach then
    return jsonb_build_object('requestId', v_existing.request_id, 'deduplicated', true,
      'professionalReview', v_existing.professional_review, 'shareSummary', v_existing.share_summary);
  end if;

  -- Permiso: si no hay uno vigente con este coach, la solicitud explícita lo crea (origen REQUEST) con el alcance pedido.
  select pm.* into v_permission from private.womens_performance_permissions pm
  where pm.athlete_id = a.id and pm.revoked_at is null and pm.coach_id = v_coach;
  if v_permission.athlete_id is null then
    insert into private.womens_performance_permissions as pm (athlete_id, coach_id, share_summary, source)
    values (a.id, v_coach, coalesce(p_share_summary, false), 'REQUEST')
    on conflict (athlete_id) do update set coach_id = excluded.coach_id, share_summary = excluded.share_summary,
      source = 'REQUEST', granted_at = now(), revoked_at = null, revoked_reason = null, revision = pm.revision + 1
    returning pm.* into v_permission;
  end if;
  v_summary := coalesce(p_share_summary, false) and v_permission.share_summary;

  insert into private.womens_performance_shares as s (athlete_id, coach_id, focus, share_summary, client_request_id,
    professional_review)
  values (a.id, v_coach, p_focus, v_summary, p_client_request_id, private.womens_performance_guard(a.id))
  on conflict (athlete_id) do update set coach_id = excluded.coach_id, request_id = gen_random_uuid(),
    focus = excluded.focus, share_summary = excluded.share_summary, shared_at = now(), revoked_at = null,
    response = null, responded_at = null, client_request_id = excluded.client_request_id,
    professional_review = excluded.professional_review
  returning s.* into v_row;

  return jsonb_build_object('requestId', v_row.request_id, 'deduplicated', false,
    'professionalReview', v_row.professional_review, 'shareSummary', v_row.share_summary);
end;
$$;

-- Retirar solo la solicitud (el permiso se conserva).
create or replace function public.genesis_womens_performance_withdraw(p_request uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  a public.athletes_profile;
begin
  select * into a from public.athletes_profile where user_id = auth.uid() for update;
  if a.id is null then raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501'; end if;
  update private.womens_performance_shares set revoked_at = now(), response = null, responded_at = null
  where athlete_id = a.id and request_id = p_request and revoked_at is null;
  return jsonb_build_object('withdrawn', found);
end;
$$;

-- ------------------------------------------------------------------------------------------------ respuesta del coach
create or replace function public.genesis_womens_performance_reply(p_athlete uuid, p_request uuid, p_response text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare a public.athletes_profile;
begin
  select * into a from public.athletes_profile where id = p_athlete for update;
  if a.id is null or not private.womens_performance_eligible(a) or not exists (
    select 1 from public.coaches_profile c
    join public.users_master u on u.id = c.user_id
    where c.id = a.coach_id and c.user_id = auth.uid() and u.role::text = 'COACH' and u.account_status::text = 'ACTIVE' and c.b2b_plan = 'ELITE'
  ) or not exists (
    select 1 from private.womens_performance_permissions pm
    where pm.athlete_id = a.id and pm.coach_id = a.coach_id and pm.revoked_at is null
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

-- ------------------------------------------------------------------------------------------------ declaración clínica
-- Solo la propia atleta elegible. Cada valor: true, false o NULL (desconocido). Nunca se comparte.
create or replace function public.genesis_womens_performance_clinical(p_pregnancy boolean, p_postpartum boolean,
  p_other_condition boolean, p_unexpected_absence boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare a public.athletes_profile;
begin
  select * into a from public.athletes_profile where user_id = auth.uid() for update;
  if a.id is null or not private.womens_performance_eligible(a) or not private.genesis_requester_active() then
    raise exception 'WOMENS_PERFORMANCE_ACCESS_DENIED' using errcode = '42501';
  end if;
  insert into private.womens_performance_clinical as c (athlete_id, pregnancy, postpartum, other_condition, unexpected_absence)
  values (a.id, p_pregnancy, p_postpartum, p_other_condition, p_unexpected_absence)
  on conflict (athlete_id) do update set pregnancy = excluded.pregnancy, postpartum = excluded.postpartum,
    other_condition = excluded.other_condition, unexpected_absence = excluded.unexpected_absence, updated_at = now();
  return jsonb_build_object('professionalReview', private.womens_performance_guard(a.id));
end;
$$;

-- ------------------------------------------------------------------------------------------------ «Mi ruta»
-- Solo la propia atleta elegible. Lo que falte queda null («sin informar»). No lee el ciclo.
create or replace function public.genesis_womens_performance_route(p_device_zone text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  a public.athletes_profile;
  v_zone text;
  v_today date;
  v_record jsonb;
  v_program public.athlete_programs;
  v_nutrition_program uuid;
  v_day_type jsonb;
  v_nutrition jsonb;
  v_sessions integer;
  v_checkin private.womens_performance_checkins;
  v_week integer;
  v_weeks integer;
  v_guard boolean;
begin
  select * into a from public.athletes_profile where user_id = auth.uid();
  if a.id is null or not private.womens_performance_eligible(a) then
    return jsonb_build_object('available', false);
  end if;

  v_zone := private.genesis_discipline_zone(a.id, null, p_device_zone) ->> 'zone';
  if v_zone is not null then
    v_today := private.genesis_discipline_local_date(v_zone, now());
  end if;

  if v_today is not null then
    select p.* into v_program from public.athlete_programs p
    where p.id = private.genesis_discipline_program_for(a.id, 'TRAINING', v_today);
    v_nutrition_program := private.genesis_discipline_program_for(a.id, 'NUTRITION', v_today);
    if v_program.id is null and v_nutrition_program is not null then
      select p.* into v_program from public.athlete_programs p where p.id = v_nutrition_program;
    end if;
    if v_program.id is not null and v_program.starts_at is not null then
      v_week := greatest(1, ((v_today - (v_program.starts_at at time zone 'UTC')::date) / 7) + 1);
      if v_program.ends_at is not null then
        v_weeks := greatest(1, ceil(((v_program.ends_at at time zone 'UTC')::date - (v_program.starts_at at time zone 'UTC')::date) / 7.0)::integer);
        if v_week > v_weeks then v_week := null; end if;
      end if;
    end if;
    select d.habits_data into v_record from public.daily_logs d where d.user_id = a.user_id and d.log_date = v_today;
    v_day_type := private.genesis_discipline_day_type(a.id, v_today, coalesce(v_record, '{}'::jsonb));
    if v_nutrition_program is not null then
      v_nutrition := private.genesis_discipline_nutrition_today(a.id, v_today, v_day_type ->> 'value');
    end if;
    select count(*) into v_sessions from public.athlete_training_sessions s where s.athlete_id = a.id and s.local_date = v_today;
    select c.* into v_checkin from private.womens_performance_checkins c where c.athlete_id = a.id and c.day = v_today;
  end if;

  v_guard := private.womens_performance_guard(a.id);
  return jsonb_build_object(
    'available', true,
    'localDate', v_today,
    'timeZone', v_zone,
    'goal', private.genesis_goal_code(a.goal),
    'block', case when v_program.id is null then null else jsonb_build_object(
      'programId', v_program.id, 'serviceFocus', v_program.service_focus, 'packageTier', v_program.package_tier,
      'startsOn', (v_program.starts_at at time zone 'UTC')::date, 'endsOn', (v_program.ends_at at time zone 'UTC')::date) end,
    'week', v_week,
    'weeks', v_weeks,
    'today', case when v_today is null then null else jsonb_build_object(
      'dayType', v_day_type ->> 'value',
      'dayTypeSource', v_day_type ->> 'source',
      'nutrition', case when v_nutrition is null or v_nutrition ->> 'state' <> 'PLANNED' then
          case when v_nutrition is null then null else jsonb_build_object('state', v_nutrition ->> 'state') end
        else jsonb_build_object('state', 'PLANNED', 'versionId', v_nutrition ->> 'version_id',
          'versionNumber', (v_nutrition ->> 'version_number')::integer, 'versionTitle', v_nutrition ->> 'version_title',
          'meals', jsonb_array_length(coalesce(v_nutrition -> 'meals', '[]'::jsonb))) end,
      'trainingSessions', v_sessions,
      'recovery', v_checkin.recovery,
      'energy', v_checkin.energy) end,
    'guard', jsonb_build_object('professionalReview', v_guard, 'intensifyBlocked', v_guard)
  );
end;
$$;

-- ------------------------------------------------------------------------------------------------ revocación por perfil
create or replace function private.revoke_womens_performance_permission_on_profile_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if old.coach_id is distinct from new.coach_id or not private.womens_performance_eligible(new) then
    update private.womens_performance_permissions
    set revoked_at = now(), revoked_reason = 'PROFILE_CHANGE', revision = revision + 1
    where athlete_id = new.id and revoked_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists revoke_womens_performance_permission_on_profile_change on public.athletes_profile;
create trigger revoke_womens_performance_permission_on_profile_change
after update of coach_id, b2c_plan, gender, is_onboarded on public.athletes_profile
for each row execute function private.revoke_womens_performance_permission_on_profile_change();

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.womens_performance_guard(uuid) from public, anon, authenticated;
revoke all on function private.womens_performance_elite_coach(public.athletes_profile) from public, anon, authenticated;
revoke all on function private.revoke_womens_performance_permission_on_profile_change() from public, anon, authenticated;
revoke all on function public.genesis_womens_performance_read(uuid) from public, anon;
revoke all on function public.genesis_womens_performance_permission(boolean, boolean) from public, anon;
revoke all on function public.genesis_womens_performance_share(text, boolean, uuid) from public, anon;
revoke all on function public.genesis_womens_performance_withdraw(uuid) from public, anon;
revoke all on function public.genesis_womens_performance_reply(uuid, uuid, text) from public, anon;
revoke all on function public.genesis_womens_performance_clinical(boolean, boolean, boolean, boolean) from public, anon;
revoke all on function public.genesis_womens_performance_route(text) from public, anon;
grant execute on function public.genesis_womens_performance_read(uuid), public.genesis_womens_performance_permission(boolean, boolean),
  public.genesis_womens_performance_share(text, boolean, uuid), public.genesis_womens_performance_withdraw(uuid),
  public.genesis_womens_performance_reply(uuid, uuid, text),
  public.genesis_womens_performance_clinical(boolean, boolean, boolean, boolean),
  public.genesis_womens_performance_route(text) to authenticated;

comment on table private.womens_performance_permissions is
  'F6: permiso de la atleta para compartir solicitudes (y opcionalmente un resumen agregado sin fechas) con su coach Élite asignado. Separado del registro privado y de la solicitud.';
comment on table private.womens_performance_clinical is
  'F6: declaración clínica privada (true/false/NULL=desconocido). Solo activa el aviso de revisión profesional y bloquea sugerencias de intensificar; nunca se comparte ni se infiere.';
comment on function public.genesis_womens_performance_route(text) is
  'F6: «Mi ruta» de la propia atleta: objetivo, bloque, semana y actividad de hoy desde las versiones vigentes; lo ausente queda null. Sin inferencias del ciclo.';

-- ------------------------------------------------------------------------------------------------ comprobación final
do $assert$
begin
  if exists (select 1 from private.womens_performance_shares s where s.revoked_at is null
      and not exists (select 1 from private.womens_performance_permissions pm where pm.athlete_id = s.athlete_id and pm.revoked_at is null)) then
    raise exception 'GENESIS_F6_WOMENS_BACKFILL_ASSERT';
  end if;
  if has_function_privilege('anon', 'public.genesis_womens_performance_route(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_womens_performance_share(text,boolean,uuid)', 'execute')
     or to_regprocedure('public.genesis_womens_performance_share(text,boolean)') is not null then
    raise exception 'GENESIS_F6_WOMENS_GRANTS_ASSERT';
  end if;
end
$assert$;

commit;
