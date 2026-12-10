-- GENESIS OS — F7.4 de diciembre · Insignias personalizadas del Coach Élite y vitrina del atleta (9 dic 2026).
-- Requiere F0 (topes y «atleta activo»), F4 (zona del atleta), D13 (catálogo de zonas) y las insignias con autoridad de
-- servidor de 002B4.B.2A (badges_dictionary / athlete_earned_badges, que NO se modifican). Se valida sobre el estado f72.
--
-- Política de receptor (decisión expresa de Diego, 9 dic 2026, opción B): cualquier atleta ACTIVO y ASIGNADO al Coach Élite que
-- otorga, sea cual sea su plan (Ignición, Evolución o Élite). «Activo y asignado» = definición vigente del servidor
-- (private.genesis_coach_active_athlete_count, F0): athletes_profile.coach_id = coach, cuenta ACTIVE y un programa ACTIVE,
-- SCHEDULED o PAUSED con ends_at > now().
--
-- Qué hace:
--   1. private.coach_badge_templates: plantillas del coach (título 3–48, descripción ≤ 140, icono y acento de catálogos cerrados,
--      revisión y archivado lógico). Máximo 24 activas por coach, también con solicitudes simultáneas (bloqueo consultivo por
--      coach en la transacción). Títulos activos únicos por coach (sin distinguir mayúsculas).
--   2. private.coach_badge_awards: entregas con COPIA de los elementos visibles (título, descripción, icono, acento y nombre del
--      emisor), emisor, receptor, fecha del servidor, día local del atleta y nota ≤ 180. Inmutables: solo «vista» cambia, una vez
--      (disparador de guarda). Editar o archivar la plantilla no cambia lo recibido.
--      Regla de repetición: UNA entrega por plantilla, atleta y día local del atleta. La zona es la de F4
--      (private.genesis_triage_zones: plan nutricional → calendario de Disciplina → último registro de F3; sin ninguna, UTC) y
--      se guarda con la entrega. Doble clic, reintento o concurrencia devuelven la entrega existente (resultado ALREADY_AWARDED,
--      sameRequest = true si es la misma solicitud).
--   3. public.genesis_coach_badges(p_action, p_payload): única puerta (SECURITY DEFINER, search_path vacío; EXECUTE solo para
--      authenticated). Verifica en CADA llamada identidad, sesión y cuenta activas, rol, plan Élite del coach (acciones de coach),
--      asignación y estado vigentes del atleta, y propiedad de la plantilla. Super Admin no tiene ninguna acción.
--        Coach Élite: COACH_OVERVIEW, COACH_RECIPIENTS, COACH_AWARDS, TEMPLATE_CREATE, TEMPLATE_UPDATE, TEMPLATE_ARCHIVE,
--                     TEMPLATE_RESTORE, AWARD.
--        Atleta:      MY_BADGES (sus entregas y las insignias de Génesis), MARK_SEEN (idempotente, solo las propias).
--      El coach solo ve las entregas que él otorgó a atletas que HOY tiene asignados (tras una reasignación pierde el acceso).
--      El @usuario del emisor solo se devuelve si el emisor sigue siendo Coach Élite activo y el usuario guardado es válido.
--
-- Tablas que toca: CREA private.coach_badge_templates y private.coach_badge_awards (RLS activada, sin políticas ni permisos para
-- clientes). Lee sin modificar users_master, coaches_profile, athletes_profile, athlete_programs, badges_dictionary,
-- athlete_earned_badges y las fuentes de zona de F4. No cambia filas existentes, políticas, banderas, cron ni Edge.
--
-- Reversión: supabase/rollbacks/20261209010000_genesis_f7_4_custom_badges.revert.sql (sin entregas ni plantillas: huella exacta
-- de la base; con filas: archiva ambas tablas en private.f74_archive_* y reaplicar esta migración las recupera tal cual).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_coach_badges(text,jsonb)') is not null then
    raise exception 'GENESIS_F74_ALREADY_APPLIED';
  end if;
  if to_regprocedure('private.genesis_coach_active_athlete_count(uuid,uuid)') is null
     or to_regprocedure('private.genesis_triage_zones(uuid[])') is null
     or to_regprocedure('private.genesis_time_zone_valid(text)') is null
     or to_regprocedure('private.genesis_requester_active()') is null
     or to_regclass('public.badges_dictionary') is null
     or to_regclass('public.athlete_earned_badges') is null then
    raise exception 'GENESIS_F74_REQUIRES_F0_F4_D13';
  end if;
  if (to_regclass('private.f74_archive_coach_badge_templates') is null) <> (to_regclass('private.f74_archive_coach_badge_awards') is null) then
    raise exception 'GENESIS_F74_ARCHIVE_INCOMPLETE';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ tablas (con recuperación)
-- Una reversión con filas dejó las dos tablas archivadas: se recuperan tal cual (mismas filas, índices y restricciones).
do $restore$
begin
  if to_regclass('private.f74_archive_coach_badge_templates') is not null then
    alter table private.f74_archive_coach_badge_templates rename to coach_badge_templates;
    alter table private.f74_archive_coach_badge_awards rename to coach_badge_awards;
  end if;
end
$restore$;

create table if not exists private.coach_badge_templates (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.coaches_profile(id) on delete cascade,
  title text not null,
  description text,
  icon text not null,
  accent text not null,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint coach_badge_templates_title_chk check (title = btrim(title) and char_length(title) between 3 and 48 and title !~ '[[:cntrl:]]'),
  constraint coach_badge_templates_description_chk check (description is null
    or (description = btrim(description) and char_length(description) between 1 and 140 and description !~ '[[:cntrl:]]')),
  constraint coach_badge_templates_icon_chk check (icon in ('MEDAL', 'TROPHY', 'STAR', 'FLAME', 'CALENDAR_CHECK', 'TARGET', 'DUMBBELL',
    'SHIELD', 'HEART_HANDSHAKE', 'MOUNTAIN', 'SUNRISE', 'SPROUT')),
  constraint coach_badge_templates_accent_chk check (accent in ('BRAND', 'GOLD', 'EMERALD', 'SKY', 'VIOLET', 'ROSE')),
  constraint coach_badge_templates_revision_chk check (revision between 1 and 1000000)
);
create index if not exists coach_badge_templates_coach_idx on private.coach_badge_templates (coach_id, archived_at);
create unique index if not exists coach_badge_templates_active_title_key on private.coach_badge_templates (coach_id, lower(title))
  where archived_at is null;

create table if not exists private.coach_badge_awards (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references private.coach_badge_templates(id) on delete set null,
  issuer_coach_id uuid references public.coaches_profile(id) on delete set null,
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  request_id uuid not null,
  awarded_at timestamptz not null default now(),
  award_day date not null,
  award_time_zone text not null,
  title text not null,
  description text,
  icon text not null,
  accent text not null,
  issuer_name text,
  note text,
  seen_at timestamptz,
  constraint coach_badge_awards_title_chk check (title = btrim(title) and char_length(title) between 3 and 48 and title !~ '[[:cntrl:]]'),
  constraint coach_badge_awards_description_chk check (description is null
    or (description = btrim(description) and char_length(description) between 1 and 140 and description !~ '[[:cntrl:]]')),
  constraint coach_badge_awards_icon_chk check (icon in ('MEDAL', 'TROPHY', 'STAR', 'FLAME', 'CALENDAR_CHECK', 'TARGET', 'DUMBBELL',
    'SHIELD', 'HEART_HANDSHAKE', 'MOUNTAIN', 'SUNRISE', 'SPROUT')),
  constraint coach_badge_awards_accent_chk check (accent in ('BRAND', 'GOLD', 'EMERALD', 'SKY', 'VIOLET', 'ROSE')),
  constraint coach_badge_awards_note_chk check (note is null
    or (note = btrim(note) and char_length(note) between 1 and 180 and note !~ '[[:cntrl:]]')),
  constraint coach_badge_awards_issuer_name_chk check (issuer_name is null or char_length(issuer_name) between 1 and 160),
  constraint coach_badge_awards_zone_chk check (char_length(award_time_zone) between 1 and 100),
  constraint coach_badge_awards_daily_key unique (template_id, athlete_id, award_day),
  constraint coach_badge_awards_request_key unique (issuer_coach_id, request_id)
);
create index if not exists coach_badge_awards_athlete_idx on private.coach_badge_awards (athlete_id, awarded_at desc);
create index if not exists coach_badge_awards_issuer_idx on private.coach_badge_awards (issuer_coach_id, awarded_at desc);

alter table private.coach_badge_templates enable row level security;
alter table private.coach_badge_awards enable row level security;
revoke all on table private.coach_badge_templates from public, anon, authenticated, service_role;
revoke all on table private.coach_badge_awards from public, anon, authenticated, service_role;

comment on table private.coach_badge_templates is
  'F7.4: plantillas de insignias del Coach Élite (máx. 24 activas). Solo por public.genesis_coach_badges.';
comment on table private.coach_badge_awards is
  'F7.4: entregas de insignias personalizadas con copia inmutable de lo visible; una por plantilla, atleta y día local del atleta.';

-- ------------------------------------------------------------------------------------------------ guarda de inmutabilidad
-- Solo cambian: seen_at (de nulo a una fecha, una vez) y las referencias que el borrado de una plantilla o de un coach pone a
-- nulo (ON DELETE SET NULL). Nota, fecha, receptor, día, zona y la copia visible no cambian nunca.
create or replace function private.genesis_cb_guard_award()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.athlete_id is distinct from old.athlete_id
     or new.request_id is distinct from old.request_id
     or new.awarded_at is distinct from old.awarded_at
     or new.award_day is distinct from old.award_day
     or new.award_time_zone is distinct from old.award_time_zone
     or new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.icon is distinct from old.icon
     or new.accent is distinct from old.accent
     or new.issuer_name is distinct from old.issuer_name
     or new.note is distinct from old.note
     or (new.template_id is distinct from old.template_id and new.template_id is not null)
     or (new.issuer_coach_id is distinct from old.issuer_coach_id and new.issuer_coach_id is not null)
     or (old.seen_at is not null and new.seen_at is distinct from old.seen_at)
  then
    raise exception 'GENESIS_BADGES_AWARD_IMMUTABLE' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_genesis_cb_guard_award on private.coach_badge_awards;
create trigger trg_genesis_cb_guard_award
before update on private.coach_badge_awards
for each row execute function private.genesis_cb_guard_award();

-- ------------------------------------------------------------------------------------------------ auxiliares
create or replace function private.genesis_cb_params()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'rulesVersion', 'f74-badges-1',
    'recipientPolicy', 'ASSIGNED_ACTIVE_ANY_PLAN',
    'maxActiveTemplates', 24,
    'titleMin', 3, 'titleMax', 48, 'descriptionMax', 140, 'noteMax', 180,
    'icons', jsonb_build_array('MEDAL', 'TROPHY', 'STAR', 'FLAME', 'CALENDAR_CHECK', 'TARGET', 'DUMBBELL', 'SHIELD', 'HEART_HANDSHAKE',
      'MOUNTAIN', 'SUNRISE', 'SPROUT'),
    'accents', jsonb_build_array('BRAND', 'GOLD', 'EMERALD', 'SKY', 'VIOLET', 'ROSE'),
    'pageSize', 25,
    'archivedListed', 50,
    'recentListed', 10);
$$;

-- Texto del payload: se comprueba el tipo ANTES de convertir; se recortan los espacios laterales; sin caracteres de control.
-- Vacío = ausente. Rechazo 22023 con la clave en el mensaje.
create or replace function private.genesis_cb_text(p_payload jsonb, p_key text, p_min integer, p_max integer, p_required boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value text;
begin
  if p_payload is null or not (p_payload ? p_key) or jsonb_typeof(p_payload -> p_key) = 'null' then
    v_value := null;
  elsif jsonb_typeof(p_payload -> p_key) <> 'string' then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  else
    v_value := btrim(p_payload ->> p_key);
    if v_value = '' then v_value := null; end if;
  end if;
  if v_value is null then
    if p_required then raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023'; end if;
    return null;
  end if;
  if v_value ~ '[[:cntrl:]]' or char_length(v_value) < p_min or char_length(v_value) > p_max then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  end if;
  return v_value;
end;
$$;

create or replace function private.genesis_cb_uuid(p_payload jsonb, p_key text, p_required boolean default true)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value text;
begin
  if p_payload is null or not (p_payload ? p_key) or jsonb_typeof(p_payload -> p_key) = 'null' then
    if p_required then raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023'; end if;
    return null;
  end if;
  if jsonb_typeof(p_payload -> p_key) <> 'string' then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  end if;
  v_value := p_payload ->> p_key;
  if v_value !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  end if;
  return v_value::uuid;
end;
$$;

create or replace function private.genesis_cb_int(p_payload jsonb, p_key text, p_min integer, p_max integer, p_default integer default null)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value text;
  v_int integer;
begin
  if p_payload is null or not (p_payload ? p_key) or jsonb_typeof(p_payload -> p_key) = 'null' then
    if p_default is null then raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023'; end if;
    return p_default;
  end if;
  if jsonb_typeof(p_payload -> p_key) not in ('string', 'number') then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  end if;
  v_value := p_payload ->> p_key;
  if v_value !~ '^[0-9]{1,7}$' then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  end if;
  v_int := v_value::integer;
  if v_int < p_min or v_int > p_max then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  end if;
  return v_int;
end;
$$;

-- Icono o acento de su catálogo cerrado.
create or replace function private.genesis_cb_choice(p_payload jsonb, p_key text, p_catalog text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value text;
begin
  if p_payload is null or jsonb_typeof(p_payload -> p_key) is distinct from 'string' then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  end if;
  v_value := p_payload ->> p_key;
  if not (private.genesis_cb_params() -> p_catalog) ? v_value then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:%', p_key using errcode = '22023';
  end if;
  return v_value;
end;
$$;

-- Usuario de Instagram guardado que se puede mostrar (espejo de normalizeInstagramHandle para un valor ya guardado): espacios
-- laterales y una «@» inicial opcional; 1–30 caracteres [A-Za-z0-9._], sin «..» ni punto en los extremos. Si no, null.
create or replace function private.genesis_cb_instagram(p_handle text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when v is null or v = '' then null
    when v !~ '^[A-Za-z0-9._]{1,30}$' or v like '%..%' or v like '.%' or v like '%.' then null
    else v
  end
  from (select case when btrim(p_handle) like '@%' then substr(btrim(p_handle), 2) else btrim(p_handle) end as v) x;
$$;

-- Motivo por el que un atleta NO puede recibir una insignia de este coach (null = puede). Definición vigente de F0.
create or replace function private.genesis_cb_ineligible_reason(p_coach uuid, p_athlete uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when ap.id is null or ap.coach_id is distinct from p_coach then 'NOT_ASSIGNED'
    when u.id is null or u.role is distinct from 'ATHLETE'::public.user_role or u.account_status is distinct from 'ACTIVE'::public.account_status
      then 'ACCOUNT_INACTIVE'
    when not exists (
      select 1 from public.athlete_programs pr
      where pr.athlete_id = ap.id and pr.status in ('ACTIVE', 'SCHEDULED', 'PAUSED') and pr.ends_at > pg_catalog.now()
    ) then 'NO_ACTIVE_PROGRAM'
    else null
  end
  from (select 1) one
  left join public.athletes_profile ap on ap.id = p_athlete
  left join public.users_master u on u.id = ap.user_id;
$$;

create or replace function private.genesis_cb_template_json(p_template private.coach_badge_templates, p_awards bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_template.id,
    'title', p_template.title,
    'description', p_template.description,
    'icon', p_template.icon,
    'accent', p_template.accent,
    'revision', p_template.revision,
    'archived', p_template.archived_at is not null,
    'archivedAt', p_template.archived_at,
    'createdAt', p_template.created_at,
    'updatedAt', p_template.updated_at,
    'awardCount', coalesce(p_awards, 0));
$$;

-- Vista del coach de una entrega que él otorgó (atleta asignado hoy).
create or replace function private.genesis_cb_coach_award_json(p_award private.coach_badge_awards, p_athlete_name text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_award.id,
    'templateId', p_award.template_id,
    'athleteId', p_award.athlete_id,
    'athleteName', p_athlete_name,
    'title', p_award.title,
    'description', p_award.description,
    'icon', p_award.icon,
    'accent', p_award.accent,
    'note', p_award.note,
    'awardedAt', p_award.awarded_at,
    'awardDay', p_award.award_day,
    'awardTimeZone', p_award.award_time_zone);
$$;

-- Vista del atleta de una entrega propia. El @usuario del emisor solo si el emisor sigue siendo Coach Élite activo y el usuario
-- guardado es válido; el nombre es la copia del momento de la entrega (nunca el del coach actual).
create or replace function private.genesis_cb_athlete_award_json(p_award private.coach_badge_awards, p_current_coach uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_award.id,
    'title', p_award.title,
    'description', p_award.description,
    'icon', p_award.icon,
    'accent', p_award.accent,
    'note', p_award.note,
    'awardedAt', p_award.awarded_at,
    'awardDay', p_award.award_day,
    'awardTimeZone', p_award.award_time_zone,
    'issuerName', p_award.issuer_name,
    'issuerIsCurrentCoach', p_award.issuer_coach_id is not null and p_award.issuer_coach_id = p_current_coach,
    'issuerInstagram', (
      select private.genesis_cb_instagram(cp.instagram_handle)
      from public.coaches_profile cp
      join public.users_master u on u.id = cp.user_id
      where cp.id = p_award.issuer_coach_id
        and u.role = 'COACH'::public.user_role
        and u.account_status = 'ACTIVE'::public.account_status
        and cp.b2b_plan = 'ELITE'),
    'seen', p_award.seen_at is not null,
    'seenAt', p_award.seen_at);
$$;

-- ------------------------------------------------------------------------------------------------ RPC
create or replace function public.genesis_coach_badges(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_action text := upper(coalesce(p_action, ''));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_params jsonb := private.genesis_cb_params();
  v_coach uuid;
  v_coach_name text;
  v_plan text;
  v_athlete uuid;
  v_athlete_coach uuid;
  v_template private.coach_badge_templates;
  v_award private.coach_badge_awards;
  v_template_id uuid;
  v_target uuid;
  v_request uuid;
  v_revision integer;
  v_page integer;
  v_title text;
  v_description text;
  v_icon text;
  v_accent text;
  v_note text;
  v_reason text;
  v_zone text;
  v_day date;
  v_count bigint;
  v_rows integer;
  v_items jsonb;
begin
  if v_uid is null or not private.genesis_requester_active() then
    raise exception 'GENESIS_BADGES_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if jsonb_typeof(v_payload) <> 'object' then
    raise exception 'GENESIS_BADGES_INVALID_INPUT:payload' using errcode = '22023';
  end if;
  select u.role::text into v_role from public.users_master u where u.id = v_uid;

  -- ---------------------------------------------------------------------------------------------- atleta
  if v_action in ('MY_BADGES', 'MARK_SEEN') then
    if v_role is distinct from 'ATHLETE' then
      raise exception 'GENESIS_BADGES_ATHLETE_REQUIRED' using errcode = '42501';
    end if;
    select ap.id, ap.coach_id into v_athlete, v_athlete_coach from public.athletes_profile ap where ap.user_id = v_uid;
    if v_athlete is null then
      raise exception 'GENESIS_BADGES_ATHLETE_REQUIRED' using errcode = '42501';
    end if;

    if v_action = 'MARK_SEEN' then
      v_target := private.genesis_cb_uuid(v_payload, 'awardId');
      update private.coach_badge_awards a set seen_at = pg_catalog.now()
      where a.id = v_target and a.athlete_id = v_athlete and a.seen_at is null
      returning * into v_award;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        select * into v_award from private.coach_badge_awards a where a.id = v_target and a.athlete_id = v_athlete;
        if v_award.id is null then
          raise exception 'GENESIS_BADGES_AWARD_NOT_FOUND' using errcode = 'P0002';
        end if;
        return jsonb_build_object('outcome', 'ALREADY_SEEN', 'award', private.genesis_cb_athlete_award_json(v_award, v_athlete_coach));
      end if;
      return jsonb_build_object('outcome', 'MARKED', 'award', private.genesis_cb_athlete_award_json(v_award, v_athlete_coach));
    end if;

    return jsonb_build_object(
      'serverTime', pg_catalog.now(),
      'rulesVersion', v_params ->> 'rulesVersion',
      'coach', coalesce((
        select jsonb_agg(private.genesis_cb_athlete_award_json(a, v_athlete_coach) order by a.awarded_at desc, a.id)
        from private.coach_badge_awards a where a.athlete_id = v_athlete), '[]'::jsonb),
      'genesis', coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', e.id,
            'code', bd.badge_code,
            'name', bd.badge_name,
            'description', bd.description,
            'awardedAt', e.awarded_at,
            'source', case when bd.coach_id is null then 'GENESIS' else 'COACH_LEGACY' end)
          order by e.awarded_at desc nulls last, e.id)
        from public.athlete_earned_badges e
        join public.badges_dictionary bd on bd.id = e.badge_id
        where e.athlete_id = v_athlete), '[]'::jsonb),
      'unseen', (select count(*) from private.coach_badge_awards a where a.athlete_id = v_athlete and a.seen_at is null));
  end if;

  -- ---------------------------------------------------------------------------------------------- coach Élite
  if v_action not in ('COACH_OVERVIEW', 'COACH_RECIPIENTS', 'COACH_AWARDS', 'TEMPLATE_CREATE', 'TEMPLATE_UPDATE', 'TEMPLATE_ARCHIVE',
                      'TEMPLATE_RESTORE', 'AWARD') then
    raise exception 'GENESIS_BADGES_ACTION_INVALID' using errcode = '22023';
  end if;
  if v_role is distinct from 'COACH' then
    raise exception 'GENESIS_BADGES_COACH_REQUIRED' using errcode = '42501';
  end if;
  select cp.id, nullif(btrim(coalesce(cp.full_name, '')), ''), cp.b2b_plan into v_coach, v_coach_name, v_plan
  from public.coaches_profile cp where cp.user_id = v_uid;
  if v_coach is null then
    raise exception 'GENESIS_BADGES_COACH_REQUIRED' using errcode = '42501';
  end if;
  if v_plan is distinct from 'ELITE' then
    raise exception 'GENESIS_BADGES_ELITE_REQUIRED' using errcode = '42501';
  end if;

  if v_action = 'COACH_OVERVIEW' then
    return jsonb_build_object(
      'serverTime', pg_catalog.now(),
      'params', v_params,
      'coach', jsonb_build_object('id', v_coach, 'name', v_coach_name),
      'activeCount', (select count(*) from private.coach_badge_templates t where t.coach_id = v_coach and t.archived_at is null),
      'templates', coalesce((
        select jsonb_agg(private.genesis_cb_template_json(t, (select count(*) from private.coach_badge_awards a where a.template_id = t.id))
          order by t.updated_at desc, t.id)
        from private.coach_badge_templates t where t.coach_id = v_coach and t.archived_at is null), '[]'::jsonb),
      'archived', coalesce((
        select jsonb_agg(private.genesis_cb_template_json(x.t, (select count(*) from private.coach_badge_awards a where a.template_id = (x.t).id))
          order by (x.t).archived_at desc, (x.t).id)
        from (select t as t from private.coach_badge_templates t where t.coach_id = v_coach and t.archived_at is not null
              order by t.archived_at desc, t.id limit (v_params ->> 'archivedListed')::integer) x), '[]'::jsonb),
      'recent', coalesce((
        select jsonb_agg(private.genesis_cb_coach_award_json(r.a, r.athlete_name) order by (r.a).awarded_at desc, (r.a).id)
        from (select a as a, ap.full_name as athlete_name
              from private.coach_badge_awards a join public.athletes_profile ap on ap.id = a.athlete_id
              where a.issuer_coach_id = v_coach and ap.coach_id = v_coach
              order by a.awarded_at desc, a.id limit (v_params ->> 'recentListed')::integer) r), '[]'::jsonb));
  end if;

  if v_action = 'COACH_RECIPIENTS' then
    v_target := private.genesis_cb_uuid(v_payload, 'athleteId', false);
    if v_target is not null then
      v_reason := private.genesis_cb_ineligible_reason(v_coach, v_target);
      if v_reason = 'NOT_ASSIGNED' then
        return jsonb_build_object('items', jsonb_build_array(jsonb_build_object('id', v_target, 'name', null, 'plan', null,
          'eligible', false, 'reason', 'NOT_ASSIGNED')), 'policy', v_params ->> 'recipientPolicy');
      end if;
    end if;
    return jsonb_build_object(
      'policy', v_params ->> 'recipientPolicy',
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'plan', x.b2c_plan, 'eligible', x.reason is null,
            'reason', x.reason) order by x.reason is not null, lower(coalesce(x.full_name, '')), x.id)
        from (select ap.id, ap.full_name, ap.b2c_plan, private.genesis_cb_ineligible_reason(v_coach, ap.id) as reason
              from public.athletes_profile ap
              where ap.coach_id = v_coach and (v_target is null or ap.id = v_target)) x), '[]'::jsonb));
  end if;

  if v_action = 'COACH_AWARDS' then
    v_target := private.genesis_cb_uuid(v_payload, 'athleteId', false);
    v_page := private.genesis_cb_int(v_payload, 'page', 0, 400, 0);
    select count(*) into v_count
    from private.coach_badge_awards a join public.athletes_profile ap on ap.id = a.athlete_id
    where a.issuer_coach_id = v_coach and ap.coach_id = v_coach and (v_target is null or a.athlete_id = v_target);
    select coalesce(jsonb_agg(private.genesis_cb_coach_award_json(r.a, r.athlete_name) order by (r.a).awarded_at desc, (r.a).id), '[]'::jsonb)
      into v_items
    from (select a as a, ap.full_name as athlete_name
          from private.coach_badge_awards a join public.athletes_profile ap on ap.id = a.athlete_id
          where a.issuer_coach_id = v_coach and ap.coach_id = v_coach and (v_target is null or a.athlete_id = v_target)
          order by a.awarded_at desc, a.id
          limit (v_params ->> 'pageSize')::integer offset v_page * (v_params ->> 'pageSize')::integer) r;
    return jsonb_build_object('items', v_items, 'total', v_count, 'page', v_page, 'pageSize', (v_params ->> 'pageSize')::integer);
  end if;

  if v_action in ('TEMPLATE_CREATE', 'TEMPLATE_UPDATE') then
    v_title := private.genesis_cb_text(v_payload, 'title', (v_params ->> 'titleMin')::integer, (v_params ->> 'titleMax')::integer, true);
    v_description := private.genesis_cb_text(v_payload, 'description', 1, (v_params ->> 'descriptionMax')::integer, false);
    v_icon := private.genesis_cb_choice(v_payload, 'icon', 'icons');
    v_accent := private.genesis_cb_choice(v_payload, 'accent', 'accents');
  end if;

  if v_action = 'TEMPLATE_CREATE' then
    -- Serializa altas y restauraciones del mismo coach: el tope de 24 se respeta también con solicitudes simultáneas.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_cb_templates:' || v_coach::text, 0));
    select count(*) into v_count from private.coach_badge_templates t where t.coach_id = v_coach and t.archived_at is null;
    if v_count >= (v_params ->> 'maxActiveTemplates')::integer then
      raise exception 'GENESIS_BADGES_TEMPLATE_LIMIT' using errcode = 'P0001';
    end if;
    begin
      insert into private.coach_badge_templates (coach_id, title, description, icon, accent)
      values (v_coach, v_title, v_description, v_icon, v_accent)
      returning * into v_template;
    exception when unique_violation then
      raise exception 'GENESIS_BADGES_TITLE_TAKEN' using errcode = 'P0001';
    end;
    return jsonb_build_object('outcome', 'CREATED', 'template', private.genesis_cb_template_json(v_template, 0),
      'activeCount', v_count + 1);
  end if;

  if v_action in ('TEMPLATE_UPDATE', 'TEMPLATE_ARCHIVE', 'TEMPLATE_RESTORE') then
    v_template_id := private.genesis_cb_uuid(v_payload, 'templateId');
    v_revision := private.genesis_cb_int(v_payload, 'revision', 1, 1000000);
    if v_action = 'TEMPLATE_RESTORE' then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_cb_templates:' || v_coach::text, 0));
    end if;
    select * into v_template from private.coach_badge_templates t where t.id = v_template_id and t.coach_id = v_coach for update;
    if v_template.id is null then
      raise exception 'GENESIS_BADGES_TEMPLATE_NOT_FOUND' using errcode = 'P0002';
    end if;
    select count(*) into v_count from private.coach_badge_awards a where a.template_id = v_template.id;

    if v_action = 'TEMPLATE_ARCHIVE' then
      if v_template.archived_at is not null then
        return jsonb_build_object('outcome', 'ALREADY_ARCHIVED', 'template', private.genesis_cb_template_json(v_template, v_count));
      end if;
      if v_template.revision <> v_revision then
        raise exception 'GENESIS_BADGES_TEMPLATE_STALE' using errcode = 'P0001';
      end if;
      update private.coach_badge_templates t set archived_at = pg_catalog.now(), updated_at = pg_catalog.now(), revision = t.revision + 1
      where t.id = v_template.id returning * into v_template;
      return jsonb_build_object('outcome', 'ARCHIVED', 'template', private.genesis_cb_template_json(v_template, v_count));
    end if;

    if v_action = 'TEMPLATE_RESTORE' then
      if v_template.archived_at is null then
        return jsonb_build_object('outcome', 'ALREADY_ACTIVE', 'template', private.genesis_cb_template_json(v_template, v_count));
      end if;
      if v_template.revision <> v_revision then
        raise exception 'GENESIS_BADGES_TEMPLATE_STALE' using errcode = 'P0001';
      end if;
      if (select count(*) from private.coach_badge_templates t where t.coach_id = v_coach and t.archived_at is null)
           >= (v_params ->> 'maxActiveTemplates')::integer then
        raise exception 'GENESIS_BADGES_TEMPLATE_LIMIT' using errcode = 'P0001';
      end if;
      begin
        update private.coach_badge_templates t set archived_at = null, updated_at = pg_catalog.now(), revision = t.revision + 1
        where t.id = v_template.id returning * into v_template;
      exception when unique_violation then
        raise exception 'GENESIS_BADGES_TITLE_TAKEN' using errcode = 'P0001';
      end;
      return jsonb_build_object('outcome', 'RESTORED', 'template', private.genesis_cb_template_json(v_template, v_count));
    end if;

    -- TEMPLATE_UPDATE: solo plantillas activas; las entregas ya hechas conservan su copia.
    if v_template.archived_at is not null then
      raise exception 'GENESIS_BADGES_TEMPLATE_ARCHIVED' using errcode = 'P0001';
    end if;
    if v_template.revision <> v_revision then
      raise exception 'GENESIS_BADGES_TEMPLATE_STALE' using errcode = 'P0001';
    end if;
    if v_template.title = v_title and v_template.description is not distinct from v_description and v_template.icon = v_icon
       and v_template.accent = v_accent then
      return jsonb_build_object('outcome', 'UNCHANGED', 'template', private.genesis_cb_template_json(v_template, v_count));
    end if;
    begin
      update private.coach_badge_templates t
      set title = v_title, description = v_description, icon = v_icon, accent = v_accent, updated_at = pg_catalog.now(),
          revision = t.revision + 1
      where t.id = v_template.id returning * into v_template;
    exception when unique_violation then
      raise exception 'GENESIS_BADGES_TITLE_TAKEN' using errcode = 'P0001';
    end;
    return jsonb_build_object('outcome', 'UPDATED', 'template', private.genesis_cb_template_json(v_template, v_count));
  end if;

  -- AWARD
  v_template_id := private.genesis_cb_uuid(v_payload, 'templateId');
  v_target := private.genesis_cb_uuid(v_payload, 'athleteId');
  v_request := private.genesis_cb_uuid(v_payload, 'requestId');
  v_note := private.genesis_cb_text(v_payload, 'note', 1, (v_params ->> 'noteMax')::integer, false);
  select * into v_template from private.coach_badge_templates t where t.id = v_template_id and t.coach_id = v_coach;
  if v_template.id is null then
    raise exception 'GENESIS_BADGES_TEMPLATE_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- Misma solicitud ya registrada (reintento o doble clic): se devuelve la entrega existente.
  select * into v_award from private.coach_badge_awards a where a.issuer_coach_id = v_coach and a.request_id = v_request;
  if v_award.id is not null then
    if v_award.template_id is distinct from v_template_id or v_award.athlete_id <> v_target then
      raise exception 'GENESIS_BADGES_INVALID_INPUT:requestId' using errcode = '22023';
    end if;
    return jsonb_build_object('outcome', 'ALREADY_AWARDED', 'sameRequest', true,
      'award', private.genesis_cb_coach_award_json(v_award, (select ap.full_name from public.athletes_profile ap where ap.id = v_award.athlete_id)));
  end if;

  if v_template.archived_at is not null then
    raise exception 'GENESIS_BADGES_TEMPLATE_ARCHIVED' using errcode = 'P0001';
  end if;
  v_reason := private.genesis_cb_ineligible_reason(v_coach, v_target);
  if v_reason is not null then
    raise exception 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:%', v_reason using errcode = '42501';
  end if;

  select z.zone into v_zone from private.genesis_triage_zones(array[v_target]) z;
  if not private.genesis_time_zone_valid(v_zone) then
    v_zone := 'UTC';
  end if;
  v_day := (pg_catalog.now() at time zone v_zone)::date;

  insert into private.coach_badge_awards (template_id, issuer_coach_id, athlete_id, request_id, award_day, award_time_zone, title,
    description, icon, accent, issuer_name, note)
  values (v_template.id, v_coach, v_target, v_request, v_day, v_zone, v_template.title, v_template.description, v_template.icon,
    v_template.accent, left(v_coach_name, 160), v_note)
  on conflict do nothing
  returning * into v_award;
  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    select * into v_award from private.coach_badge_awards a where a.issuer_coach_id = v_coach and a.request_id = v_request;
    if v_award.id is not null then
      if v_award.template_id is distinct from v_template_id or v_award.athlete_id <> v_target then
        raise exception 'GENESIS_BADGES_INVALID_INPUT:requestId' using errcode = '22023';
      end if;
      return jsonb_build_object('outcome', 'ALREADY_AWARDED', 'sameRequest', true,
        'award', private.genesis_cb_coach_award_json(v_award, (select ap.full_name from public.athletes_profile ap where ap.id = v_target)));
    end if;
    select * into v_award from private.coach_badge_awards a
    where a.template_id = v_template.id and a.athlete_id = v_target and a.award_day = v_day;
    if v_award.id is null then
      raise exception 'GENESIS_BADGES_AWARD_CONFLICT' using errcode = '40001';
    end if;
    return jsonb_build_object('outcome', 'ALREADY_AWARDED', 'sameRequest', false,
      'award', private.genesis_cb_coach_award_json(v_award, (select ap.full_name from public.athletes_profile ap where ap.id = v_target)));
  end if;

  return jsonb_build_object('outcome', 'AWARDED', 'sameRequest', false,
    'award', private.genesis_cb_coach_award_json(v_award, (select ap.full_name from public.athletes_profile ap where ap.id = v_target)));
end;
$$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_cb_guard_award() from public, anon, authenticated;
revoke all on function private.genesis_cb_params() from public, anon, authenticated;
revoke all on function private.genesis_cb_text(jsonb, text, integer, integer, boolean) from public, anon, authenticated;
revoke all on function private.genesis_cb_uuid(jsonb, text, boolean) from public, anon, authenticated;
revoke all on function private.genesis_cb_int(jsonb, text, integer, integer, integer) from public, anon, authenticated;
revoke all on function private.genesis_cb_choice(jsonb, text, text) from public, anon, authenticated;
revoke all on function private.genesis_cb_instagram(text) from public, anon, authenticated;
revoke all on function private.genesis_cb_ineligible_reason(uuid, uuid) from public, anon, authenticated;
revoke all on function private.genesis_cb_template_json(private.coach_badge_templates, bigint) from public, anon, authenticated;
revoke all on function private.genesis_cb_coach_award_json(private.coach_badge_awards, text) from public, anon, authenticated;
revoke all on function private.genesis_cb_athlete_award_json(private.coach_badge_awards, uuid) from public, anon, authenticated;
revoke all on function public.genesis_coach_badges(text, jsonb) from public, anon, authenticated;
grant execute on function public.genesis_coach_badges(text, jsonb) to authenticated;

comment on function public.genesis_coach_badges(text, jsonb) is
  'F7.4: insignias personalizadas. Coach Élite (plantillas, entregas a atletas activos y asignados, receptor B) y atleta (vitrina y vista). Super Admin sin acciones.';

-- ------------------------------------------------------------------------------------------------ comprobaciones
do $assert$
begin
  if to_regprocedure('public.genesis_coach_badges(text,jsonb)') is null
     or not has_function_privilege('authenticated', 'public.genesis_coach_badges(text,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.genesis_coach_badges(text,jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'private.genesis_cb_ineligible_reason(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'private.genesis_cb_athlete_award_json(private.coach_badge_awards,uuid)', 'EXECUTE')
     or has_table_privilege('authenticated', 'private.coach_badge_templates', 'SELECT')
     or has_table_privilege('authenticated', 'private.coach_badge_awards', 'SELECT')
     or has_table_privilege('anon', 'private.coach_badge_awards', 'SELECT')
     or not (select relrowsecurity from pg_catalog.pg_class where oid = 'private.coach_badge_templates'::regclass)
     or not (select relrowsecurity from pg_catalog.pg_class where oid = 'private.coach_badge_awards'::regclass)
     or to_regclass('private.f74_archive_coach_badge_templates') is not null
     or to_regclass('private.f74_archive_coach_badge_awards') is not null then
    raise exception 'GENESIS_F74_ASSERT';
  end if;
end
$assert$;

commit;
