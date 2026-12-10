-- GENESIS OS — F6.1 · Ciclo de vida de la evidencia de comidas (lote de diciembre, 6 dic 2026). Requiere F3 (Disciplina «Hoy»)
-- y F0 (plan del coach).
--
-- Qué hace:
--   1. Política versionada de retención (una sola activa). Política de Docker f6-docker-72h-24h: una foto de comida vence a las
--      72 h de su recepción confirmada (storage.objects.created_at) o 24 h después de que el coach Élite asignado la marque
--      revisada, lo que ocurra antes. Las fotos de alta y de progreso NUNCA entran. Rutas de comida reconocidas: la de F3
--      (<atleta>/daily_meals/<AAAA-MM-DD>/<franja>_<uuid>.<ext>) y la anterior a F3 (<atleta>/daily_meals/<archivo>).
--      La ejecución real queda desactivada (execute_enabled = false; esta migración lo fuerza al aplicarse). No crea cron.
--   2. Metadatos por objeto: recepción, revisión (quién y cuándo), vencimiento calculado, archivo (motivo REVIEWED o EXPIRED),
--      reclamación con plazo para la función interna, intentos y último error. Auditoría de cada ejecución.
--   3. RPC:
--      · public.genesis_meal_evidence_status(uuid, text[]): estado por ruta para la propia atleta Élite, su coach Élite asignado
--        o Super Admin con atleta explícito (mismo criterio que la lectura de F3).
--      · public.genesis_meal_evidence_review(uuid, text, uuid): el coach Élite asignado marca revisada una foto que la atleta
--        adjuntó a su registro. Idempotente; adelanta el vencimiento, nunca lo retrasa.
--      · public.genesis_meal_evidence_purge(text, jsonb): SOLO service_role. PLAN (simulación o reclamación de un lote acotado)
--        y CONFIRM (archiva solo si el objeto ya no existe en storage.objects; si sigue, STILL_PRESENT y se reintenta).
--   La función Edge genesis-meal-evidence-retention borra con la API de Storage entre PLAN y CONFIRM.
--
-- Tablas que toca: CREA private.meal_evidence_policy, private.meal_evidence_lifecycle y private.meal_evidence_purge_runs.
-- Lee sin modificar storage.objects, public.athletes_profile, public.users_master, auth.users (solo el dominio del correo para
-- el modo sintético), public.daily_logs y public.athlete_photos. No cambia filas existentes, ni políticas de Storage, ni la
-- política de borrado propio de F3. Nunca toca fecha, versión, macros, adherencia, notas ni auditoría de los registros.
--
-- Reversión: supabase/rollbacks/20261206010000_genesis_f6_meal_evidence_lifecycle.revert.sql (elimina las funciones; archiva
-- como private.f6_archive_* las tablas con filas y elimina las vacías). Reaplicar recupera lo archivado.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_discipline(text,uuid,date,jsonb)') is null
     or to_regprocedure('private.genesis_discipline_can_delete_meal_object(text,text,timestamptz)') is null
     or to_regprocedure('private.athlete_id_from_evidence_object_name(text)') is null
     or to_regprocedure('private.genesis_current_coach_is_elite()') is null
     or to_regprocedure('private.is_assigned_coach(uuid)') is null
     or to_regprocedure('private.genesis_requester_active()') is null then
    raise exception 'GENESIS_F6_EVIDENCE_REQUIRES_F3_F0';
  end if;
  if to_regprocedure('public.genesis_meal_evidence_purge(text,jsonb)') is not null then
    raise exception 'GENESIS_F6_EVIDENCE_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ tablas (con recuperación)
-- Una reversión previa con datos dejó las tablas como private.f6_archive_*: se recuperan tal cual.
do $restore$
begin
  if to_regclass('private.f6_archive_meal_evidence_policy') is not null then
    alter table private.f6_archive_meal_evidence_policy rename to meal_evidence_policy;
  end if;
  if to_regclass('private.f6_archive_meal_evidence_lifecycle') is not null then
    alter table private.f6_archive_meal_evidence_lifecycle rename to meal_evidence_lifecycle;
  end if;
  if to_regclass('private.f6_archive_meal_evidence_purge_runs') is not null then
    alter table private.f6_archive_meal_evidence_purge_runs rename to meal_evidence_purge_runs;
  end if;
end
$restore$;

create table if not exists private.meal_evidence_policy (
  version text primary key check (version ~ '^[a-z0-9-]{3,60}$'),
  received_ttl interval not null check (received_ttl between interval '1 hour' and interval '30 days'),
  reviewed_ttl interval not null check (reviewed_ttl between interval '0 hours' and interval '30 days'),
  execute_enabled boolean not null default false,
  active boolean not null default false,
  note text check (note is null or pg_catalog.char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create unique index if not exists meal_evidence_policy_one_active on private.meal_evidence_policy ((true)) where active;

create table if not exists private.meal_evidence_lifecycle (
  object_path text primary key
    check (object_path ~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/daily_meals/([0-9]{4}-[0-9]{2}-[0-9]{2}/)?[A-Za-z0-9._-]{1,200}$'
      and strpos(object_path, '..') = 0),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  received_at timestamptz not null,
  reviewed_at timestamptz,
  reviewed_by uuid references public.users_master(id) on delete set null,
  review_request_id uuid,
  state text not null default 'ACTIVE' check (state in ('ACTIVE', 'ARCHIVED')),
  archive_reason text check (archive_reason in ('REVIEWED', 'EXPIRED')),
  archived_at timestamptz,
  archived_run uuid,
  policy_version text not null,
  claim_run uuid,
  claim_until timestamptz,
  attempts integer not null default 0 check (attempts between 0 and 1000000),
  last_error text check (last_error is null or last_error ~ '^[A-Z0-9_]{1,60}$'),
  revision integer not null default 1 check (revision between 1 and 1000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meal_evidence_lifecycle_archive_chk
    check ((state = 'ARCHIVED') = (archived_at is not null and archive_reason is not null)),
  constraint meal_evidence_lifecycle_claim_chk check ((claim_run is null) = (claim_until is null))
);
create index if not exists meal_evidence_lifecycle_athlete_idx on private.meal_evidence_lifecycle (athlete_id);
create index if not exists meal_evidence_lifecycle_claim_idx on private.meal_evidence_lifecycle (claim_run) where claim_run is not null;

create table if not exists private.meal_evidence_purge_runs (
  id uuid primary key default gen_random_uuid(),
  mode text not null check (mode in ('DRY_RUN', 'EXECUTE', 'EXECUTE_SYNTHETIC')),
  policy_version text not null,
  batch_limit integer not null check (batch_limit between 1 and 50),
  due integer not null default 0 check (due >= 0),
  ambiguous integer not null default 0 check (ambiguous >= 0),
  claimed integer not null default 0 check (claimed >= 0),
  deleted integer not null default 0 check (deleted >= 0),
  absent integer not null default 0 check (absent >= 0),
  failed integer not null default 0 check (failed >= 0),
  still_present integer not null default 0 check (still_present >= 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists meal_evidence_purge_runs_started_idx on private.meal_evidence_purge_runs (started_at desc);

alter table private.meal_evidence_policy enable row level security;
alter table private.meal_evidence_lifecycle enable row level security;
alter table private.meal_evidence_purge_runs enable row level security;
revoke all on table private.meal_evidence_policy, private.meal_evidence_lifecycle, private.meal_evidence_purge_runs
  from public, anon, authenticated, service_role;

insert into private.meal_evidence_policy (version, received_ttl, reviewed_ttl, execute_enabled, active, note)
values ('f6-docker-72h-24h', interval '72 hours', interval '24 hours', false, true,
  'F6 Docker: comidas 72 h desde la recepción o 24 h tras la revisión del coach Élite; alta y progreso fuera. Pendiente de aprobación.')
on conflict (version) do nothing;
-- La ejecución real nunca queda activada al aplicar (ni al reaplicar tras una reversión).
update private.meal_evidence_policy set execute_enabled = false where execute_enabled;
do $one_active$
begin
  if (select count(*) from private.meal_evidence_policy where active) <> 1 then
    update private.meal_evidence_policy set active = (version = 'f6-docker-72h-24h');
  end if;
end
$one_active$;

-- ------------------------------------------------------------------------------------------------ utilidades
-- Ruta de comida reconocida: <uuid>/daily_meals/[<AAAA-MM-DD>/]<nombre seguro> (F3 con carpeta de fecha; anterior a F3 sin
-- ella), sin '..', y la atleta existe. Cualquier otra forma bajo daily_meals es ambigua y nunca se borra.
create or replace function private.genesis_meal_evidence_path_ok(p_path text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select p_path is not null
    and p_path ~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/daily_meals/([0-9]{4}-[0-9]{2}-[0-9]{2}/)?[A-Za-z0-9._-]{1,200}$'
    and strpos(p_path, '..') = 0
    and exists (select 1 from public.athletes_profile ap where ap.id = split_part(p_path, '/', 1)::uuid);
$$;

-- Quién lee la Disciplina de una atleta (mismo criterio que public.genesis_discipline): la propia atleta Élite, su coach Élite
-- asignado o Super Admin con atleta explícito. Devuelve el rol o NULL.
create or replace function private.genesis_meal_evidence_reader(p_athlete uuid)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  if v_uid is null or p_athlete is null then return null; end if;
  select um.role::text into v_role from public.users_master um where um.id = v_uid and um.account_status::text = 'ACTIVE';
  if v_role is null or not private.genesis_requester_active() then return null; end if;
  if v_role = 'ATHLETE' then
    if exists (select 1 from public.athletes_profile ap where ap.id = p_athlete and ap.user_id = v_uid
        and upper(pg_catalog.btrim(coalesce(ap.b2c_plan, ''))) = 'ELITE') then
      return 'ATHLETE';
    end if;
  elsif v_role = 'COACH' then
    if private.is_assigned_coach(p_athlete) and private.genesis_current_coach_is_elite() then
      return 'COACH';
    end if;
  elsif v_role = 'SUPER_ADMIN' then
    if exists (select 1 from public.athletes_profile ap where ap.id = p_athlete) then
      return 'SUPER_ADMIN';
    end if;
  end if;
  return null;
end;
$$;

-- Vencimiento: lo que llegue antes entre recepción + received_ttl y revisión + reviewed_ttl.
create or replace function private.genesis_meal_evidence_due(p_received timestamptz, p_reviewed timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $$
  select least(p_received + p.received_ttl, coalesce(p_reviewed + p.reviewed_ttl, 'infinity'::timestamptz))
  from private.meal_evidence_policy p where p.active;
$$;

-- ------------------------------------------------------------------------------------------------ estado por ruta
create or replace function public.genesis_meal_evidence_status(p_athlete uuid, p_paths text[])
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_path text;
  v_row private.meal_evidence_lifecycle;
  v_object timestamptz;
  v_state text;
begin
  if private.genesis_meal_evidence_reader(p_athlete) is null then
    raise exception 'GENESIS_MEAL_EVIDENCE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if p_paths is null or cardinality(p_paths) > 200 then
    raise exception 'GENESIS_MEAL_EVIDENCE_PATHS_INVALID';
  end if;
  foreach v_path in array p_paths loop
    continue when v_path is null or v_out ? v_path;
    -- Una ruta que no es de comida o no es de esta atleta no se describe (no se filtra nada ajeno).
    if not private.genesis_meal_evidence_path_ok(v_path) or split_part(v_path, '/', 1)::uuid <> p_athlete then
      v_out := v_out || jsonb_build_object(v_path, jsonb_build_object('state', 'UNAVAILABLE'));
      continue;
    end if;
    select l.* into v_row from private.meal_evidence_lifecycle l where l.object_path = v_path;
    select so.created_at into v_object from storage.objects so where so.bucket_id = 'athlete_evidence' and so.name = v_path;
    if v_row.object_path is not null and v_row.state = 'ARCHIVED' then
      v_state := case v_row.archive_reason when 'REVIEWED' then 'ARCHIVED_REVIEWED' else 'ARCHIVED_EXPIRED' end;
      v_out := v_out || jsonb_build_object(v_path, jsonb_build_object('state', v_state, 'archivedAt', v_row.archived_at,
        'reviewedAt', v_row.reviewed_at));
    elsif v_object is not null then
      v_out := v_out || jsonb_build_object(v_path, jsonb_build_object('state', 'ACTIVE', 'reviewedAt', v_row.reviewed_at,
        'dueAt', private.genesis_meal_evidence_due(v_object, v_row.reviewed_at)));
    else
      v_out := v_out || jsonb_build_object(v_path, jsonb_build_object('state', 'UNAVAILABLE'));
    end if;
    v_row := null;
    v_object := null;
  end loop;
  return v_out;
end;
$$;

-- ------------------------------------------------------------------------------------------------ revisión del coach
create or replace function public.genesis_meal_evidence_review(p_athlete uuid, p_path text, p_request_id uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  v_user uuid;
  v_object timestamptz;
  v_row private.meal_evidence_lifecycle;
  v_policy text := (select p.version from private.meal_evidence_policy p where p.active);
begin
  if private.genesis_meal_evidence_reader(p_athlete) is distinct from 'COACH' then
    raise exception 'GENESIS_MEAL_EVIDENCE_REVIEW_FORBIDDEN' using errcode = '42501';
  end if;
  if not private.genesis_meal_evidence_path_ok(p_path) or split_part(p_path, '/', 1)::uuid <> p_athlete then
    raise exception 'GENESIS_MEAL_EVIDENCE_PATH_INVALID';
  end if;
  select ap.user_id into v_user from public.athletes_profile ap where ap.id = p_athlete;
  -- Solo evidencia que la atleta adjuntó a su registro (la que el coach ve en el panel).
  if not exists (select 1 from public.daily_logs d where d.user_id = v_user and strpos(coalesce(d.habits_data::text, ''), p_path) > 0) then
    raise exception 'GENESIS_MEAL_EVIDENCE_NOT_ATTACHED';
  end if;
  select l.* into v_row from private.meal_evidence_lifecycle l where l.object_path = p_path for update;
  if v_row.object_path is not null and v_row.state = 'ARCHIVED' then
    return jsonb_build_object('path', p_path, 'state', case v_row.archive_reason when 'REVIEWED' then 'ARCHIVED_REVIEWED'
      else 'ARCHIVED_EXPIRED' end, 'reviewedAt', v_row.reviewed_at, 'changed', false);
  end if;
  select so.created_at into v_object from storage.objects so where so.bucket_id = 'athlete_evidence' and so.name = p_path;
  if v_object is null then
    raise exception 'GENESIS_MEAL_EVIDENCE_NOT_FOUND';
  end if;
  if v_row.object_path is not null and v_row.reviewed_at is not null then
    return jsonb_build_object('path', p_path, 'state', 'ACTIVE', 'reviewedAt', v_row.reviewed_at,
      'dueAt', private.genesis_meal_evidence_due(v_row.received_at, v_row.reviewed_at), 'changed', false);
  end if;
  insert into private.meal_evidence_lifecycle as l (object_path, athlete_id, received_at, reviewed_at, reviewed_by,
    review_request_id, policy_version)
  values (p_path, p_athlete, v_object, now(), v_uid, p_request_id, v_policy)
  on conflict (object_path) do update set reviewed_at = now(), reviewed_by = v_uid, review_request_id = p_request_id,
    revision = l.revision + 1, updated_at = now()
  where l.reviewed_at is null and l.state = 'ACTIVE'
  returning l.* into v_row;
  if v_row.object_path is null then
    select l.* into v_row from private.meal_evidence_lifecycle l where l.object_path = p_path;
  end if;
  return jsonb_build_object('path', p_path, 'state', 'ACTIVE', 'reviewedAt', v_row.reviewed_at,
    'dueAt', private.genesis_meal_evidence_due(v_row.received_at, v_row.reviewed_at), 'changed', true);
end;
$$;

-- ------------------------------------------------------------------------------------------------ purga (solo servidor)
-- PLAN   {limit 1..50, claim bool, mode DRY_RUN|EXECUTE|EXECUTE_SYNTHETIC}
--        Sin claim: simulación sin cambios (lista vencidas, ambiguas y protegidas). Con claim: crea la ejecución y reclama hasta
--        limit objetos vencidos con plazo de 10 min (for update skip locked: dos ejecuciones simultáneas no se pisan).
--        EXECUTE exige execute_enabled; EXECUTE_SYNTHETIC solo reclama objetos de cuentas @example.test.
-- CONFIRM {run_id, results:[{path, outcome DELETED|ABSENT|FAILED, error?}], final bool}
--        DELETED/ABSENT archivan solo si el objeto ya no está en storage.objects (si sigue: STILL_PRESENT). FAILED suma un
--        intento. Una ruta ya archivada por esa ejecución devuelve ALREADY_ARCHIVED (idempotente).
create or replace function public.genesis_meal_evidence_purge(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_action text := upper(pg_catalog.btrim(coalesce(p_action, '')));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_policy private.meal_evidence_policy;
  v_limit integer;
  v_mode text;
  v_claim boolean;
  v_run uuid;
  v_due jsonb;
  v_ambiguous jsonb;
  v_claimed jsonb;
  v_counts jsonb;
  v_item jsonb;
  v_path text;
  v_outcome text;
  v_error text;
  v_row private.meal_evidence_lifecycle;
  v_results jsonb := '[]'::jsonb;
  v_deleted integer := 0;
  v_absent integer := 0;
  v_failed integer := 0;
  v_still integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres', 'service_role') then
    raise exception 'GENESIS_MEAL_EVIDENCE_SERVER_ONLY' using errcode = '42501';
  end if;
  if jsonb_typeof(v_payload) <> 'object' or pg_column_size(v_payload) > 65536 then
    raise exception 'GENESIS_MEAL_EVIDENCE_PAYLOAD_INVALID';
  end if;
  select p.* into v_policy from private.meal_evidence_policy p where p.active;
  if v_policy.version is null then
    raise exception 'GENESIS_MEAL_EVIDENCE_POLICY_MISSING';
  end if;

  if v_action = 'PLAN' then
    v_limit := coalesce((v_payload ->> 'limit')::integer, 50);
    v_mode := upper(coalesce(v_payload ->> 'mode', 'DRY_RUN'));
    v_claim := coalesce((v_payload ->> 'claim')::boolean, false);
    if v_limit not between 1 and 50 or v_mode not in ('DRY_RUN', 'EXECUTE', 'EXECUTE_SYNTHETIC') then
      raise exception 'GENESIS_MEAL_EVIDENCE_PAYLOAD_INVALID';
    end if;
    if v_claim and v_mode = 'DRY_RUN' then
      raise exception 'GENESIS_MEAL_EVIDENCE_PAYLOAD_INVALID';
    end if;
    if v_claim and v_mode = 'EXECUTE' and not v_policy.execute_enabled then
      raise exception 'GENESIS_MEAL_EVIDENCE_EXECUTION_DISABLED' using errcode = '42501';
    end if;

    -- Objetos del prefijo de comidas; los de alta y progreso no se miran.
    create temporary table if not exists f6_meal_candidates (
      path text primary key, athlete_id uuid, received_at timestamptz, reviewed_at timestamptz, due_at timestamptz,
      kind text, synthetic boolean, claimable boolean
    ) on commit drop;
    truncate f6_meal_candidates;
    insert into f6_meal_candidates
    select so.name,
      case when private.genesis_meal_evidence_path_ok(so.name) then split_part(so.name, '/', 1)::uuid end,
      so.created_at, l.reviewed_at,
      case when private.genesis_meal_evidence_path_ok(so.name) and so.created_at is not null
        then private.genesis_meal_evidence_due(so.created_at, l.reviewed_at) end,
      case
        when not private.genesis_meal_evidence_path_ok(so.name) or so.created_at is null then 'AMBIGUOUS'
        when exists (select 1 from public.athlete_photos ph where so.name in (ph.front_path, ph.side_path, ph.back_path)) then 'PROTECTED'
        when l.state = 'ARCHIVED' then 'ARCHIVED'
        else 'MEAL' end,
      exists (select 1 from public.athletes_profile ap join auth.users au on au.id = ap.user_id
        where ap.id::text = split_part(so.name, '/', 1) and lower(au.email) like '%@example.test'),
      (l.claim_run is null or l.claim_until < now())
    from storage.objects so
    left join private.meal_evidence_lifecycle l on l.object_path = so.name
    where so.bucket_id = 'athlete_evidence' and split_part(so.name, '/', 2) = 'daily_meals'
    union all
    -- Reintento tras una caída entre el borrado y la confirmación: metadatos activos cuyo objeto ya no existe. Solo entran
    -- cuando vencen (antes, el estado es UNAVAILABLE) y se confirman como ABSENT.
    select l.object_path, l.athlete_id, l.received_at, l.reviewed_at,
      private.genesis_meal_evidence_due(l.received_at, l.reviewed_at), 'MEAL',
      exists (select 1 from public.athletes_profile ap join auth.users au on au.id = ap.user_id
        where ap.id = l.athlete_id and lower(au.email) like '%@example.test'),
      (l.claim_run is null or l.claim_until < now())
    from private.meal_evidence_lifecycle l
    where l.state = 'ACTIVE'
      and not exists (select 1 from storage.objects so where so.bucket_id = 'athlete_evidence' and so.name = l.object_path);

    select coalesce(jsonb_agg(jsonb_build_object('path', c.path, 'athleteId', c.athlete_id, 'receivedAt', c.received_at,
        'reviewedAt', c.reviewed_at, 'dueAt', c.due_at, 'reason', case when c.reviewed_at is not null then 'REVIEWED' else 'EXPIRED' end,
        'synthetic', c.synthetic) order by c.due_at, c.path), '[]'::jsonb)
    into v_due
    from (select * from f6_meal_candidates c where c.kind = 'MEAL' and c.due_at <= now() and c.claimable
      and (v_mode <> 'EXECUTE_SYNTHETIC' or c.synthetic) order by c.due_at, c.path limit v_limit) c;
    select coalesce(jsonb_agg(c.path order by c.path), '[]'::jsonb) into v_ambiguous
    from f6_meal_candidates c where c.kind = 'AMBIGUOUS';
    select jsonb_build_object(
      'dueTotal', count(*) filter (where c.kind = 'MEAL' and c.due_at <= now()),
      'notDue', count(*) filter (where c.kind = 'MEAL' and c.due_at > now()),
      'claimedElsewhere', count(*) filter (where c.kind = 'MEAL' and c.due_at <= now() and not c.claimable),
      'protected', count(*) filter (where c.kind = 'PROTECTED'),
      'archived', count(*) filter (where c.kind = 'ARCHIVED'),
      'ambiguous', count(*) filter (where c.kind = 'AMBIGUOUS'))
    into v_counts from f6_meal_candidates c;

    if not v_claim then
      insert into private.meal_evidence_purge_runs (mode, policy_version, batch_limit, due, ambiguous, finished_at)
      values ('DRY_RUN', v_policy.version, v_limit, jsonb_array_length(v_due), jsonb_array_length(v_ambiguous), now())
      returning id into v_run;
      return jsonb_build_object('action', 'PLAN', 'mode', 'DRY_RUN', 'runId', v_run, 'policyVersion', v_policy.version,
        'executeEnabled', v_policy.execute_enabled, 'candidates', v_due, 'ambiguous', v_ambiguous, 'counts', v_counts);
    end if;

    insert into private.meal_evidence_purge_runs (mode, policy_version, batch_limit, due, ambiguous)
    values (v_mode, v_policy.version, v_limit, jsonb_array_length(v_due), jsonb_array_length(v_ambiguous))
    returning id into v_run;

    -- Registro de cada objeto (si no existía) y reclamación atómica de los que nadie tiene reclamados.
    insert into private.meal_evidence_lifecycle (object_path, athlete_id, received_at, policy_version)
    select (d ->> 'path'), (d ->> 'athleteId')::uuid, (d ->> 'receivedAt')::timestamptz, v_policy.version
    from jsonb_array_elements(v_due) d
    on conflict (object_path) do nothing;

    with picked as (
      select l.object_path from private.meal_evidence_lifecycle l
      where l.object_path in (select d ->> 'path' from jsonb_array_elements(v_due) d)
        and l.state = 'ACTIVE' and (l.claim_run is null or l.claim_until < now())
      order by l.object_path
      for update skip locked
    ), upd as (
      update private.meal_evidence_lifecycle l set claim_run = v_run, claim_until = now() + interval '10 minutes',
        revision = l.revision + 1, updated_at = now()
      from picked where l.object_path = picked.object_path
      returning l.object_path, l.athlete_id, l.reviewed_at
    )
    select coalesce(jsonb_agg(jsonb_build_object('path', upd.object_path, 'athleteId', upd.athlete_id,
      'reason', case when upd.reviewed_at is not null then 'REVIEWED' else 'EXPIRED' end) order by upd.object_path), '[]'::jsonb)
    into v_claimed from upd;

    update private.meal_evidence_purge_runs set claimed = jsonb_array_length(v_claimed) where id = v_run;
    return jsonb_build_object('action', 'PLAN', 'mode', v_mode, 'runId', v_run, 'policyVersion', v_policy.version,
      'executeEnabled', v_policy.execute_enabled, 'claimed', v_claimed, 'ambiguous', v_ambiguous, 'counts', v_counts);
  end if;

  if v_action = 'CONFIRM' then
    v_run := nullif(v_payload ->> 'run_id', '')::uuid;
    if v_run is null or not exists (select 1 from private.meal_evidence_purge_runs r where r.id = v_run and r.mode <> 'DRY_RUN')
       or jsonb_typeof(v_payload -> 'results') <> 'array' or jsonb_array_length(v_payload -> 'results') > 50 then
      raise exception 'GENESIS_MEAL_EVIDENCE_PAYLOAD_INVALID';
    end if;
    for v_item in select * from jsonb_array_elements(v_payload -> 'results') loop
      v_path := v_item ->> 'path';
      v_outcome := upper(coalesce(v_item ->> 'outcome', ''));
      v_error := upper(regexp_replace(coalesce(v_item ->> 'error', 'STORAGE_ERROR'), '[^A-Za-z0-9_]', '_', 'g'));
      v_error := left(case when v_error = '' then 'STORAGE_ERROR' else v_error end, 60);
      if v_outcome not in ('DELETED', 'ABSENT', 'FAILED') then
        raise exception 'GENESIS_MEAL_EVIDENCE_PAYLOAD_INVALID';
      end if;
      select l.* into v_row from private.meal_evidence_lifecycle l where l.object_path = v_path for update;
      if v_row.object_path is null then
        v_results := v_results || jsonb_build_object('path', v_path, 'result', 'NOT_CLAIMED');
      elsif v_row.state = 'ARCHIVED' then
        v_results := v_results || jsonb_build_object('path', v_path, 'result',
          case when v_row.archived_run = v_run then 'ALREADY_ARCHIVED' else 'NOT_CLAIMED' end);
      elsif v_row.claim_run is distinct from v_run then
        v_results := v_results || jsonb_build_object('path', v_path, 'result', 'NOT_CLAIMED');
      elsif v_outcome = 'FAILED' then
        update private.meal_evidence_lifecycle set claim_run = null, claim_until = null, attempts = attempts + 1,
          last_error = v_error, revision = revision + 1, updated_at = now() where object_path = v_path;
        v_failed := v_failed + 1;
        v_results := v_results || jsonb_build_object('path', v_path, 'result', 'FAILED');
      elsif exists (select 1 from storage.objects so where so.bucket_id = 'athlete_evidence' and so.name = v_path) then
        update private.meal_evidence_lifecycle set claim_run = null, claim_until = null, attempts = attempts + 1,
          last_error = 'STILL_PRESENT', revision = revision + 1, updated_at = now() where object_path = v_path;
        v_still := v_still + 1;
        v_results := v_results || jsonb_build_object('path', v_path, 'result', 'STILL_PRESENT');
      else
        update private.meal_evidence_lifecycle set state = 'ARCHIVED',
          archive_reason = case when reviewed_at is not null then 'REVIEWED' else 'EXPIRED' end,
          archived_at = now(), archived_run = v_run, claim_run = null, claim_until = null, last_error = null,
          attempts = attempts + 1, revision = revision + 1, updated_at = now()
        where object_path = v_path;
        if v_outcome = 'DELETED' then v_deleted := v_deleted + 1; else v_absent := v_absent + 1; end if;
        v_results := v_results || jsonb_build_object('path', v_path, 'result', 'ARCHIVED');
      end if;
      v_row := null;
    end loop;
    update private.meal_evidence_purge_runs r set deleted = r.deleted + v_deleted, absent = r.absent + v_absent,
      failed = r.failed + v_failed, still_present = r.still_present + v_still,
      finished_at = case when coalesce((v_payload ->> 'final')::boolean, false) then now() else r.finished_at end
    where r.id = v_run;
    return jsonb_build_object('action', 'CONFIRM', 'runId', v_run, 'results', v_results,
      'counts', jsonb_build_object('deleted', v_deleted, 'absent', v_absent, 'failed', v_failed, 'stillPresent', v_still));
  end if;

  if v_action = 'STATUS' then
    return jsonb_build_object('action', 'STATUS', 'policyVersion', v_policy.version, 'executeEnabled', v_policy.execute_enabled,
      'receivedTtlHours', extract(epoch from v_policy.received_ttl) / 3600, 'reviewedTtlHours', extract(epoch from v_policy.reviewed_ttl) / 3600,
      'lastRuns', coalesce((select jsonb_agg(to_jsonb(r) order by r.started_at desc) from (select * from private.meal_evidence_purge_runs
        order by started_at desc limit 5) r), '[]'::jsonb));
  end if;

  raise exception 'GENESIS_MEAL_EVIDENCE_ACTION_INVALID';
end;
$$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_meal_evidence_path_ok(text) from public, anon, authenticated;
revoke all on function private.genesis_meal_evidence_reader(uuid) from public, anon, authenticated;
revoke all on function private.genesis_meal_evidence_due(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.genesis_meal_evidence_status(uuid, text[]) from public, anon;
revoke all on function public.genesis_meal_evidence_review(uuid, text, uuid) from public, anon;
revoke all on function public.genesis_meal_evidence_purge(text, jsonb) from public, anon, authenticated;
grant execute on function public.genesis_meal_evidence_status(uuid, text[]) to authenticated;
grant execute on function public.genesis_meal_evidence_review(uuid, text, uuid) to authenticated;
grant execute on function public.genesis_meal_evidence_purge(text, jsonb) to service_role;

comment on table private.meal_evidence_lifecycle is
  'F6: ciclo de vida de las fotos de comida (<atleta>/daily_meals/…): recepción, revisión del coach Élite, vencimiento y archivo. Alta y progreso nunca entran.';
comment on function public.genesis_meal_evidence_purge(text, jsonb) is
  'F6: solo service_role. PLAN (simulación o reclamación acotada) y CONFIRM (archiva solo si el objeto ya no existe). La ejecución real requiere execute_enabled; EXECUTE_SYNTHETIC solo cuentas @example.test.';

-- ------------------------------------------------------------------------------------------------ comprobación final
do $assert$
begin
  if (select count(*) from private.meal_evidence_policy where active) <> 1
     or exists (select 1 from private.meal_evidence_policy where execute_enabled) then
    raise exception 'GENESIS_F6_EVIDENCE_POLICY_ASSERT';
  end if;
  if has_function_privilege('authenticated', 'public.genesis_meal_evidence_purge(text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.genesis_meal_evidence_status(uuid,text[])', 'execute')
     or not has_function_privilege('service_role', 'public.genesis_meal_evidence_purge(text,jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_meal_evidence_review(uuid,text,uuid)', 'execute') then
    raise exception 'GENESIS_F6_EVIDENCE_GRANTS_ASSERT';
  end if;
  if (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'storage_athlete_evidence_delete_unreferenced_meal') <> 1 then
    raise exception 'GENESIS_F6_EVIDENCE_F3_POLICY_ASSERT';
  end if;
end
$assert$;

commit;
