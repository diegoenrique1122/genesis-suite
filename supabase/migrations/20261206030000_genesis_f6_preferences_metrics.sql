-- GENESIS OS — F6.3 · Marca blanca, preferencias de correo y métricas del piloto (lote de diciembre, 6 dic 2026). Requiere
-- F6.2, F0 (marca blanca), F2 (propuestas nutricionales) y F4 (decisiones de «Hoy»).
--
-- Qué hace:
--   1. Marca blanca: private.genesis_guard_coach_white_label protege también instagram_handle (es el texto de la marca de agua
--      que ven las atletas de un coach Élite). Las lecturas públicas o heredadas no cambian; Super Admin y el servidor siguen
--      pudiendo escribir.
--   2. Preferencias de correo por usuario (sin envío): OPERATIONAL (avisos operativos; sin decisión expresa se consideran
--      activados por defecto y se pueden desactivar), COACH_FOLLOW_UP (seguimiento promocional del coach, solo B2B2C) y
--      ARTICLES_OFFERS (artículos y ofertas). Las dos promocionales exigen elección expresa y sin decisión valen «no».
--      Cada cambio guarda idioma, versión del texto, origen (alta, ajustes o baja) y fecha; la baja es un solo paso.
--   3. Métricas del piloto, agregadas y solo para Super Admin (public.genesis_pilot_metrics): tiempo de preparación
--      nutricional (transcurrido con datos existentes; activo con evento del editor), proporción de comidas y porciones
--      editadas frente a la salida del motor (huellas md5 de la salida al quedar lista; sin textos), tasa de acción de las
--      tarjetas de «Hoy» (no de precisión), tiempo apertura → guardado de Disciplina y errores de permiso, y uso de base y
--      Storage con fecha y atletas activos. Eventos mínimos (public.genesis_pilot_metric): duración, código o recuento; nunca
--      diarios, fotos ni textos privados. «Sin datos» cuando no hay nada.
--
-- Tablas que toca: CREA private.email_preferences, private.email_preference_events, private.pilot_metric_events y
-- private.pilot_nutrition_baselines. Disparador nuevo en private.nutrition_proposals (AFTER UPDATE OF state, version_id;
-- solo guarda huellas al quedar READY con versión nueva; un fallo nunca bloquea F2). Redefine
-- private.genesis_guard_coach_white_label (añade instagram_handle). Lee sin modificar users_master, athletes_profile,
-- athlete_nutrition_plan_versions/meals/meal_items, nutrition_proposals, triage_decisions, storage.objects y el tamaño de la
-- base. No cambia filas existentes.
--
-- Reversión: supabase/rollbacks/20261206030000_genesis_f6_preferences_metrics.revert.sql (reinstala la guarda de F0; archiva
-- las tablas con filas).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_womens_performance_route(text)') is null then
    raise exception 'GENESIS_F6_PREFERENCES_REQUIRES_F62';
  end if;
  -- La guarda de marca blanca debe ser exactamente la de F0 (md5 sin CR 49a3117e909662bdcf0b921cabeb0155).
  if to_regprocedure('private.genesis_guard_coach_white_label()') is null
     or md5(replace(pg_catalog.pg_get_functiondef('private.genesis_guard_coach_white_label()'::regprocedure), chr(13), ''))
        <> '49a3117e909662bdcf0b921cabeb0155'
     or to_regclass('private.nutrition_proposals') is null
     or to_regclass('private.triage_decisions') is null then
    raise exception 'GENESIS_F6_PREFERENCES_REQUIRES_F0_F2_F4';
  end if;
  if to_regprocedure('public.genesis_pilot_metrics(date,date)') is not null then
    raise exception 'GENESIS_F6_PREFERENCES_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ 1. marca blanca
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
     or new.instagram_handle is distinct from old.instagram_handle
  then
    raise exception 'GENESIS_WHITE_LABEL_ELITE_REQUIRED' using errcode = '42501';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------------------------------------------ tablas (con recuperación)
do $restore$
declare
  t text;
begin
  foreach t in array array['email_preferences', 'email_preference_events', 'pilot_metric_events', 'pilot_nutrition_baselines'] loop
    if to_regclass('private.f6_archive_' || t) is not null then
      execute format('alter table private.%I rename to %I', 'f6_archive_' || t, t);
    end if;
  end loop;
end
$restore$;

create table if not exists private.email_preferences (
  user_id uuid not null references public.users_master(id) on delete cascade,
  category text not null check (category in ('OPERATIONAL', 'COACH_FOLLOW_UP', 'ARTICLES_OFFERS')),
  granted boolean not null,
  audience text not null check (audience in ('B2B', 'B2B2C')),
  locale text not null check (locale in ('es', 'en')),
  text_version text not null check (text_version ~ '^[a-z0-9.-]{3,40}$'),
  source text not null check (source in ('SIGNUP', 'SETTINGS', 'UNSUBSCRIBE')),
  decided_at timestamptz not null default now(),
  revision integer not null default 1 check (revision between 1 and 1000000000),
  primary key (user_id, category),
  constraint email_preferences_audience_chk check (category <> 'COACH_FOLLOW_UP' or audience = 'B2B2C')
);

create table if not exists private.email_preference_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users_master(id) on delete cascade,
  category text not null,
  granted boolean not null,
  audience text not null,
  locale text not null,
  text_version text not null,
  source text not null,
  created_at timestamptz not null default now()
);
create index if not exists email_preference_events_user_idx on private.email_preference_events (user_id, created_at desc);

create table if not exists private.pilot_metric_events (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.users_master(id) on delete cascade,
  actor_role text not null check (actor_role in ('ATHLETE', 'COACH', 'SUPER_ADMIN')),
  kind text not null check (kind in ('NUTRITION_EDITOR_ACTIVE', 'DISCIPLINE_SAVE', 'PERMISSION_ERROR', 'TRIAGE_VIEW')),
  duration_ms integer check (duration_ms between 0 and 86400000),
  code text check (code is null or code ~ '^[A-Z0-9_]{1,60}$'),
  count integer check (count between 0 and 10000),
  day date not null default current_date,
  created_at timestamptz not null default now()
);
create index if not exists pilot_metric_events_day_idx on private.pilot_metric_events (day, kind);
create index if not exists pilot_metric_events_actor_idx on private.pilot_metric_events (actor_id, day);
-- Una vista de «Hoy» por coach y día (la tasa de acción se mide por tarjeta-día, no por recarga).
create unique index if not exists pilot_metric_events_triage_day on private.pilot_metric_events (actor_id, day) where kind = 'TRIAGE_VIEW';

create table if not exists private.pilot_nutrition_baselines (
  version_id uuid primary key references public.athlete_nutrition_plan_versions(id) on delete cascade,
  proposal_id uuid not null,
  meal_hashes text[] not null,
  item_hashes text[] not null,
  captured_at timestamptz not null default now()
);

alter table private.email_preferences enable row level security;
alter table private.email_preference_events enable row level security;
alter table private.pilot_metric_events enable row level security;
alter table private.pilot_nutrition_baselines enable row level security;
revoke all on table private.email_preferences, private.email_preference_events, private.pilot_metric_events,
  private.pilot_nutrition_baselines from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ 2. preferencias de correo
create or replace function public.genesis_email_preferences(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_audience text;
  v_action text := upper(pg_catalog.btrim(coalesce(p_action, '')));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_locale text;
  v_version text;
  v_source text;
  v_category text;
  v_granted boolean;
  v_categories text[];
  v_changes jsonb;
  v_item jsonb;
begin
  select um.role::text into v_role from public.users_master um where um.id = v_uid and um.account_status::text = 'ACTIVE';
  if v_uid is null or v_role is null or not private.genesis_requester_active() then
    raise exception 'GENESIS_EMAIL_PREFERENCES_ACCESS_DENIED' using errcode = '42501';
  end if;
  v_audience := case v_role when 'ATHLETE' then 'B2B2C' when 'COACH' then 'B2B' else null end;
  if v_audience is null then
    raise exception 'GENESIS_EMAIL_PREFERENCES_NOT_APPLICABLE' using errcode = '42501';
  end if;
  v_categories := case v_audience when 'B2B2C' then array['OPERATIONAL', 'COACH_FOLLOW_UP', 'ARTICLES_OFFERS']
    else array['OPERATIONAL', 'ARTICLES_OFFERS'] end;
  if jsonb_typeof(v_payload) <> 'object' or pg_column_size(v_payload) > 4096 then
    raise exception 'GENESIS_EMAIL_PREFERENCES_PAYLOAD_INVALID';
  end if;

  if v_action in ('SET', 'UNSUBSCRIBE') then
    v_locale := lower(coalesce(v_payload ->> 'locale', ''));
    v_version := coalesce(v_payload ->> 'text_version', '');
    v_source := case v_action when 'UNSUBSCRIBE' then 'UNSUBSCRIBE' else upper(coalesce(v_payload ->> 'source', '')) end;
    if v_locale not in ('es', 'en') or v_version !~ '^[a-z0-9.-]{3,40}$' or v_source not in ('SIGNUP', 'SETTINGS', 'UNSUBSCRIBE') then
      raise exception 'GENESIS_EMAIL_PREFERENCES_PAYLOAD_INVALID';
    end if;
    if v_action = 'UNSUBSCRIBE' then
      -- Baja sencilla: retira todo lo promocional en un paso (los avisos operativos se gestionan aparte).
      v_changes := (select jsonb_agg(jsonb_build_object('category', c, 'granted', false)) from unnest(v_categories) c where c <> 'OPERATIONAL');
    else
      v_changes := v_payload -> 'changes';
      if jsonb_typeof(v_changes) <> 'array' or jsonb_array_length(v_changes) not between 1 and 3 then
        raise exception 'GENESIS_EMAIL_PREFERENCES_PAYLOAD_INVALID';
      end if;
    end if;
    for v_item in select * from jsonb_array_elements(v_changes) loop
      v_category := upper(coalesce(v_item ->> 'category', ''));
      if not (v_category = any (v_categories)) or jsonb_typeof(v_item -> 'granted') <> 'boolean' then
        raise exception 'GENESIS_EMAIL_PREFERENCES_CATEGORY_INVALID';
      end if;
      v_granted := (v_item ->> 'granted')::boolean;
      -- Solo se registra un cambio real (una repetición no ensucia el historial).
      if exists (select 1 from private.email_preferences ep where ep.user_id = v_uid and ep.category = v_category
          and ep.granted = v_granted) then
        continue;
      end if;
      insert into private.email_preferences as ep (user_id, category, granted, audience, locale, text_version, source)
      values (v_uid, v_category, v_granted, v_audience, v_locale, v_version, v_source)
      on conflict (user_id, category) do update set granted = excluded.granted, audience = excluded.audience,
        locale = excluded.locale, text_version = excluded.text_version, source = excluded.source, decided_at = now(),
        revision = ep.revision + 1;
      insert into private.email_preference_events (user_id, category, granted, audience, locale, text_version, source)
      values (v_uid, v_category, v_granted, v_audience, v_locale, v_version, v_source);
    end loop;
  elsif v_action <> 'READ' then
    raise exception 'GENESIS_EMAIL_PREFERENCES_ACTION_INVALID';
  end if;

  return jsonb_build_object('audience', v_audience, 'preferences', (
    select jsonb_object_agg(c, coalesce(
      (select jsonb_build_object('granted', ep.granted, 'explicit', true, 'decidedAt', ep.decided_at, 'source', ep.source,
          'locale', ep.locale, 'textVersion', ep.text_version)
        from private.email_preferences ep where ep.user_id = v_uid and ep.category = c),
      jsonb_build_object('granted', c = 'OPERATIONAL', 'explicit', false)))
    from unnest(v_categories) c));
end;
$$;

-- ------------------------------------------------------------------------------------------------ 3. métricas
create or replace function public.genesis_pilot_metric(p_kind text, p_duration_ms integer default null, p_code text default null,
  p_count integer default null)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_kind text := upper(coalesce(p_kind, ''));
begin
  select um.role::text into v_role from public.users_master um where um.id = v_uid and um.account_status::text = 'ACTIVE';
  if v_uid is null or v_role not in ('ATHLETE', 'COACH', 'SUPER_ADMIN') then
    raise exception 'GENESIS_PILOT_METRIC_ACCESS_DENIED' using errcode = '42501';
  end if;
  if v_kind not in ('NUTRITION_EDITOR_ACTIVE', 'DISCIPLINE_SAVE', 'PERMISSION_ERROR', 'TRIAGE_VIEW')
     or (v_kind in ('NUTRITION_EDITOR_ACTIVE', 'TRIAGE_VIEW') and v_role <> 'COACH')
     or (v_kind = 'DISCIPLINE_SAVE' and v_role <> 'ATHLETE')
     or (v_kind in ('NUTRITION_EDITOR_ACTIVE', 'DISCIPLINE_SAVE') and (p_duration_ms is null or p_duration_ms not between 0 and 86400000))
     or (v_kind = 'PERMISSION_ERROR' and (p_code is null or p_code !~ '^[A-Z0-9_]{1,60}$'))
     or (v_kind = 'TRIAGE_VIEW' and (p_count is null or p_count not between 0 and 10000)) then
    raise exception 'GENESIS_PILOT_METRIC_INVALID';
  end if;
  -- Tope por usuario y día: la medición nunca crece sin límite.
  if (select count(*) from private.pilot_metric_events e where e.actor_id = v_uid and e.day = current_date) >= 500 then
    return;
  end if;
  if v_kind = 'TRIAGE_VIEW' then
    insert into private.pilot_metric_events (actor_id, actor_role, kind, count)
    values (v_uid, v_role, v_kind, p_count)
    on conflict (actor_id, day) where kind = 'TRIAGE_VIEW' do update set count = greatest(private.pilot_metric_events.count, excluded.count);
  else
    insert into private.pilot_metric_events (actor_id, actor_role, kind, duration_ms, code)
    values (v_uid, v_role, v_kind, case when v_kind = 'PERMISSION_ERROR' then null else p_duration_ms end,
      case when v_kind = 'PERMISSION_ERROR' then p_code else null end);
  end if;
end;
$$;

-- Huellas de la salida del motor F2 al quedar lista (sin textos: md5 de comida y de ítem).
create or replace function private.genesis_pilot_capture_nutrition_baseline()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  begin
    insert into private.pilot_nutrition_baselines (version_id, proposal_id, meal_hashes, item_hashes)
    select new.version_id, new.id,
      coalesce((select array_agg(md5(coalesce(m.day_type, '') || '|' || coalesce(m.week_day::text, '') || '|' || m.meal_number || '|' ||
          coalesce((select string_agg(md5(coalesce(i.food_name, '') || '|' || coalesce(i.quantity::text, '') || '|' || coalesce(i.quantity_unit, '')),
            ',' order by i.position) from public.athlete_nutrition_meal_items i where i.meal_id = m.id), ''))
        order by m.meal_number) from public.athlete_nutrition_meals m where m.version_id = new.version_id), '{}'),
      coalesce((select array_agg(md5(coalesce(m.day_type, '') || '|' || coalesce(m.week_day::text, '') || '|' || m.meal_number || '|' ||
          coalesce(i.food_name, '') || '|' || coalesce(i.quantity::text, '') || '|' || coalesce(i.quantity_unit, '')))
        from public.athlete_nutrition_meals m join public.athlete_nutrition_meal_items i on i.meal_id = m.id
        where m.version_id = new.version_id), '{}')
    on conflict (version_id) do nothing;
  exception when others then
    null; -- la medición nunca bloquea la propuesta
  end;
  return new;
end;
$$;

drop trigger if exists trg_f6_pilot_nutrition_baseline on private.nutrition_proposals;
create trigger trg_f6_pilot_nutrition_baseline
after update of state, version_id on private.nutrition_proposals
for each row
when (new.state = 'READY' and new.version_id is not null and new.version_id is distinct from old.version_id)
execute function private.genesis_pilot_capture_nutrition_baseline();

create or replace function public.genesis_pilot_metrics(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_active integer;
  v_db bigint;
  v_storage bigint;
  v_prep jsonb;
  v_edits jsonb;
  v_cards jsonb;
  v_discipline jsonb;
  v_errors jsonb;
  v_active_time jsonb;
begin
  if not private.is_super_admin() or not private.genesis_requester_active() then
    raise exception 'GENESIS_PILOT_METRICS_ACCESS_DENIED' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'GENESIS_PILOT_METRICS_RANGE_INVALID';
  end if;
  v_from := p_from::timestamptz;
  v_to := (p_to + 1)::timestamptz;

  -- Tiempo transcurrido de preparación: creación de la propuesta → primera aprobación de su versión (traza F2).
  select jsonb_build_object('n', count(*),
      'medianHours', round((percentile_cont(0.5) within group (order by h))::numeric, 2),
      'p90Hours', round((percentile_cont(0.9) within group (order by h))::numeric, 2))
  into v_prep
  from (
    select extract(epoch from (
      (select min((t ->> 'at')::timestamptz) from jsonb_array_elements(p.trace) t where t ->> 'kind' = 'VERSION_APPROVED')
      - p.created_at)) / 3600.0 as h
    from private.nutrition_proposals p
    where exists (select 1 from jsonb_array_elements(p.trace) t where t ->> 'kind' = 'VERSION_APPROVED'
      and (t ->> 'at')::timestamptz >= v_from and (t ->> 'at')::timestamptz < v_to)
  ) x where h >= 0;

  select jsonb_build_object('n', count(*), 'medianMinutes', round((percentile_cont(0.5) within group (order by e.duration_ms) / 60000.0)::numeric, 1))
  into v_active_time
  from private.pilot_metric_events e where e.kind = 'NUTRITION_EDITOR_ACTIVE' and e.created_at >= v_from and e.created_at < v_to;

  -- Comidas y porciones editadas: versión aprobada frente a la huella de la salida del motor.
  select jsonb_build_object('versions', count(*), 'mealsTotal', coalesce(sum(meals_total), 0), 'mealsEdited', coalesce(sum(meals_edited), 0),
      'itemsTotal', coalesce(sum(items_total), 0), 'itemsEdited', coalesce(sum(items_edited), 0))
  into v_edits
  from (
    select b.version_id,
      (select count(*) from unnest(cur.meals) m) as meals_total,
      (select count(*) from unnest(cur.meals) m where not (m = any (b.meal_hashes))) as meals_edited,
      (select count(*) from unnest(cur.items) i) as items_total,
      (select count(*) from unnest(cur.items) i where not (i = any (b.item_hashes))) as items_edited
    from private.pilot_nutrition_baselines b
    join public.athlete_nutrition_plan_versions v on v.id = b.version_id
    cross join lateral (
      select
        coalesce((select array_agg(md5(coalesce(m.day_type, '') || '|' || coalesce(m.week_day::text, '') || '|' || m.meal_number || '|' ||
            coalesce((select string_agg(md5(coalesce(i.food_name, '') || '|' || coalesce(i.quantity::text, '') || '|' || coalesce(i.quantity_unit, '')),
              ',' order by i.position) from public.athlete_nutrition_meal_items i where i.meal_id = m.id), '')))
          from public.athlete_nutrition_meals m where m.version_id = b.version_id), '{}') as meals,
        coalesce((select array_agg(md5(coalesce(m.day_type, '') || '|' || coalesce(m.week_day::text, '') || '|' || m.meal_number || '|' ||
            coalesce(i.food_name, '') || '|' || coalesce(i.quantity::text, '') || '|' || coalesce(i.quantity_unit, '')))
          from public.athlete_nutrition_meals m join public.athlete_nutrition_meal_items i on i.meal_id = m.id
          where m.version_id = b.version_id), '{}') as items
    ) cur
    where v.status = 'APPROVED' and v.reviewed_at >= v_from and v.reviewed_at < v_to
  ) x;

  -- Tasa de acción de «Hoy»: decisiones del periodo frente a tarjetas mostradas (una vista por coach y día).
  select jsonb_build_object(
      'cardDays', coalesce((select sum(e.count) from private.pilot_metric_events e where e.kind = 'TRIAGE_VIEW' and e.day >= p_from and e.day <= p_to), 0),
      'reviewed', count(*) filter (where d.state = 'DISMISSED' and d.reason in ('HANDLED', 'ACKNOWLEDGED', 'CONGRATULATED', 'RENEWAL_COORDINATION')),
      'infoRequested', count(*) filter (where d.state = 'INFO_REQUESTED'),
      'dismissed', count(*) filter (where d.state = 'DISMISSED' and d.reason = 'NOT_RELEVANT'),
      'snoozed', count(*) filter (where d.state = 'SNOOZED'))
  into v_cards
  from private.triage_decisions d where d.actor_role = 'COACH' and d.updated_at >= v_from and d.updated_at < v_to;

  select jsonb_build_object('n', count(*),
      'medianSeconds', round((percentile_cont(0.5) within group (order by e.duration_ms) / 1000.0)::numeric, 1),
      'p90Seconds', round((percentile_cont(0.9) within group (order by e.duration_ms) / 1000.0)::numeric, 1))
  into v_discipline
  from private.pilot_metric_events e where e.kind = 'DISCIPLINE_SAVE' and e.created_at >= v_from and e.created_at < v_to;

  select coalesce(jsonb_object_agg(code, n), '{}'::jsonb) into v_errors
  from (select e.code, count(*) n from private.pilot_metric_events e
    where e.kind = 'PERMISSION_ERROR' and e.created_at >= v_from and e.created_at < v_to group by e.code) x;

  select count(*) into v_active from public.athletes_profile ap
  join public.users_master u on u.id = ap.user_id
  where u.role::text = 'ATHLETE' and u.account_status::text = 'ACTIVE' and coalesce(ap.is_onboarded, false);
  v_db := pg_catalog.pg_database_size(current_database());
  select coalesce(sum((so.metadata ->> 'size')::bigint), 0) into v_storage from storage.objects so;

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'measuredAt', now(),
    'nutritionPrep', jsonb_build_object('elapsed', v_prep, 'active', v_active_time,
      'note', 'Tiempo transcurrido y activo; sin comparación no se afirma ahorro.'),
    'nutritionEdits', v_edits,
    'triageActions', v_cards || jsonb_build_object('note', 'Tasa de acción, no de precisión.'),
    'disciplineSave', v_discipline,
    'permissionErrors', v_errors,
    'usage', jsonb_build_object('databaseBytes', v_db, 'storageBytes', v_storage, 'activeAthletes', v_active,
      'perActiveAthleteBytes', case when v_active > 0 then round((v_db + v_storage)::numeric / v_active) else null end)
  );
end;
$$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_pilot_capture_nutrition_baseline() from public, anon, authenticated;
revoke all on function public.genesis_email_preferences(text, jsonb) from public, anon;
revoke all on function public.genesis_pilot_metric(text, integer, text, integer) from public, anon;
revoke all on function public.genesis_pilot_metrics(date, date) from public, anon;
grant execute on function public.genesis_email_preferences(text, jsonb), public.genesis_pilot_metric(text, integer, text, integer),
  public.genesis_pilot_metrics(date, date) to authenticated;

comment on table private.email_preferences is
  'F6: preferencias de correo por usuario (sin envío). Promocionales con elección expresa; historial en email_preference_events.';
comment on table private.pilot_metric_events is
  'F6: eventos mínimos del piloto (duración, código o recuento). Nunca diarios, fotos ni textos privados.';

do $assert$
begin
  if position('instagram_handle' in pg_catalog.pg_get_functiondef('private.genesis_guard_coach_white_label()'::regprocedure)) = 0
     or has_function_privilege('anon', 'public.genesis_pilot_metrics(date,date)', 'execute')
     or has_function_privilege('anon', 'public.genesis_email_preferences(text,jsonb)', 'execute') then
    raise exception 'GENESIS_F6_PREFERENCES_ASSERT';
  end if;
end
$assert$;

commit;
