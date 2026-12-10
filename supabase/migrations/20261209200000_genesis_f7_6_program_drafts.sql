-- GENESIS OS — F7.6 de diciembre · Borradores automáticos de programa (nutrición y entrenamiento) preparados en el servidor.
-- Requiere F2 (propuesta nutricional y FULFILL), F4/F5 (bandeja «Hoy»), EVAL (reevaluación con entrenamiento) y D13 (zonas).
--
-- Qué hace:
--   1. Cola persistente private.program_draft_tasks: una tarea por (atleta, programa, servicio, clave de origen), con arriendo,
--      reintentos con espera exponencial y estados PENDING/RUNNING/RETRY/DONE/SUPERSEDED/FAILED. Nutrición usa la clave de la
--      propuesta F2 («SURVEY:<n>»); entrenamiento, la huella de sus entradas («TRAINING:<md5>»).
--   2. Encolado SOLO por eventos nuevos (disparadores): revisión de la encuesta, programa que pasa a SCHEDULED o ACTIVE,
--      reevaluación con entrenamiento aprobada, cambio de objetivo o lesiones. Exige coach Evolución o Élite asignado y un
--      programa vigente que incluya el servicio. No rellena la cartera existente: instalar no crea tareas. Una tarea de
--      nutrición que espera datos (zona, aclaración de alergias, datos del perfil) vuelve a la cola cuando llegan por su flujo
--      de siempre, sin crear otra.
--   3. public.genesis_program_draft_worker (solo service_role): reclama tareas, entrega el contexto y guarda el resultado del
--      procesador. Para nutrición actúa en nombre del atleta SOLO sobre su propia encuesta y llama a las RPC existentes
--      (genesis_nutrition_survey, genesis_nutrition_food_catalog y genesis_nutrition_proposal FULFILL) igual que su navegador:
--      mismo motor, mismas validaciones de cifras, alergias, zona y bloqueo. Nunca actúa en nombre del coach.
--   4. private.training_plan_drafts: borradores de entrenamiento (plan editable, plan generado, explicación, versiones y
--      aprobación). El procesador solo inserta; nunca escribe athletes_profile ni versiones aprobadas.
--   5. public.genesis_program_drafts (coach asignado): READ, SAVE_TRAINING, APPROVE_TRAINING, APPROVE_NUTRITION, RETRY y
--      CONFIRM_TIME_ZONE. Aprobar es explícito y por plan; queda en private.program_draft_approvals (quién, qué, cuándo, desde
--      cuándo rige). Ignición solo lee; Super Admin solo lee; coaches ajenos, nada.
--   6. public.genesis_report_time_zone (atleta): zona del dispositivo del atleta para fechar su propuesta sin inventar.
--   7. «Hoy»: tarjeta PROGRAM_DRAFT por atleta (estado por servicio) que sustituye a la tarjeta PROPOSAL de la misma propuesta.
--
-- Tablas que toca: CREA private.program_draft_settings, private.program_draft_tasks, private.training_plan_drafts,
-- private.program_draft_approvals y private.athlete_reported_time_zones (RLS activada, sin políticas ni permisos de cliente).
-- AÑADE disparadores AFTER a private.nutrition_survey_answers, public.athlete_programs, private.protocol_reassessment_requests,
-- private.nutrition_proposals (allergy_clarifications) y public.athletes_profile (goal, injuries, age, weight, height, gender).
-- REEMPLAZA private.genesis_triage_cards, private.genesis_triage_actions y
-- private.genesis_triage_link (cuerpo exacto de F5 más la tarjeta nueva, generado por scripts/lab/f76-build-triage.mjs) y AMPLÍA
-- la restricción de categorías de private.triage_decisions con PROGRAM_DRAFT. No cambia filas existentes, banderas ni
-- políticas.
-- El disparo periódico (cron) está en la migración siguiente; el procesamiento nace DESACTIVADO (processing_enabled = false).
--
-- Reversión: supabase/rollbacks/20261209200000_genesis_f7_6_program_drafts.revert.sql (restaura los cuerpos de F5; si hay
-- tareas, borradores, aprobaciones, zonas o decisiones de «Hoy» sobre PROGRAM_DRAFT, los archiva en private.f76_archive_* y
-- reaplicar esta migración los recupera).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regclass('private.program_draft_tasks') is not null then
    raise exception 'GENESIS_F76_ALREADY_APPLIED';
  end if;
  if to_regprocedure('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)') is null
     or to_regprocedure('public.genesis_nutrition_survey(uuid,text,integer,jsonb)') is null
     or to_regprocedure('public.genesis_nutrition_food_catalog(text)') is null
     or to_regprocedure('private.genesis_nutrition_proposal_eligibility(uuid)') is null
     or to_regprocedure('private.genesis_nutrition_plan_time_zone(uuid)') is null
     or to_regprocedure('private.genesis_nutrition_trace_push(jsonb,text,uuid,jsonb)') is null
     or to_regprocedure('private.genesis_time_zone_valid(text)') is null
     or to_regprocedure('public.genesis_submit_nutrition_draft(uuid,uuid,integer)') is null
     or to_regprocedure('public.genesis_review_nutrition_version(uuid,uuid,integer,text,text)') is null
     or to_regprocedure('public.genesis_select_nutrition_version(uuid,uuid,integer)') is null
     or to_regprocedure('private.genesis_triage_cards(uuid,uuid,text,timestamp with time zone,uuid)') is null
     or to_regprocedure('private.genesis_triage_actions(text)') is null
     or to_regprocedure('private.genesis_triage_link(text,uuid,uuid)') is null
     or to_regclass('private.protocol_reassessment_requests') is null
     or to_regclass('private.discipline_training_schedules') is null
     or to_regclass('private.triage_decisions') is null then
    raise exception 'GENESIS_F76_REQUIRES_F2_F3_F4_F5_EVAL_D13';
  end if;
-- @@F76_TRIAGE_PREFLIGHT_BEGIN@@ (generado por scripts/lab/f76-build-triage.mjs; no editar a mano)
  -- Base exacta de «Hoy» (F5): las tres funciones que se amplían, la aplicación y la restricción de categorías.
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_cards(uuid, uuid, text, timestamp with time zone, uuid)'::regprocedure), chr(13), '')) <> 'a44fe30e970462ef09d8143d1f6230f4' then
    raise exception 'GENESIS_F76_TRIAGE_BASELINE_MISMATCH cards';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_actions(text)'::regprocedure), chr(13), '')) <> '7b86c22cabb309264c76645e33ca2966' then
    raise exception 'GENESIS_F76_TRIAGE_BASELINE_MISMATCH actions';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_link(text, uuid, uuid)'::regprocedure), chr(13), '')) <> '5b85532531004b1176bd01f6b23b5de6' then
    raise exception 'GENESIS_F76_TRIAGE_BASELINE_MISMATCH link';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_apply(uuid, uuid, text, timestamp with time zone, text, jsonb, boolean)'::regprocedure), chr(13), '')) <> '970ca76406dc7edda2acf922f0bf5cb8' then
    raise exception 'GENESIS_F76_TRIAGE_BASELINE_MISMATCH apply';
  end if;
  if (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
      where c.conrelid = 'private.triage_decisions'::regclass and c.conname = 'triage_decisions_category_check')
     is distinct from $def$CHECK ((category = ANY (ARRAY['CHAT'::text, 'WOMENS'::text, 'INACTIVITY'::text, 'PROPOSAL'::text, 'ROUTINE'::text, 'GOAL_CHANGE'::text, 'REASSESSMENT'::text, 'GOAL_AMBIGUOUS'::text, 'RENEWAL'::text, 'EXPIRED'::text, 'MILESTONE'::text, 'NUTRITION_END'::text, 'COVERAGE'::text, 'RETURN'::text, 'PERFORMANCE_TREND'::text, 'VOLUME_REFERENCE'::text, 'PAIN_SIGNAL'::text])))$def$ then
    raise exception 'GENESIS_F76_TRIAGE_BASELINE_MISMATCH category_check';
  end if;
-- @@F76_TRIAGE_PREFLIGHT_END@@
  if (select count(*) from (values
        (to_regclass('private.f76_archive_program_draft_tasks')),
        (to_regclass('private.f76_archive_training_plan_drafts')),
        (to_regclass('private.f76_archive_program_draft_approvals')),
        (to_regclass('private.f76_archive_athlete_reported_time_zones')),
        (to_regclass('private.f76_archive_triage_decisions'))) v(r) where r is not null) not in (0, 5) then
    raise exception 'GENESIS_F76_ARCHIVE_INCOMPLETE';
  end if;
end
$preflight$;

-- ---------------------------------------------------------------------------------------------------------- 1. tablas
create table private.program_draft_settings (
  id boolean primary key default true check (id),
  processing_enabled boolean not null default false,
  batch_size integer not null default 8 check (batch_size between 1 and 20),
  lease_seconds integer not null default 120 check (lease_seconds between 30 and 600),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  updated_at timestamptz not null default clock_timestamp(),
  note text check (note is null or char_length(note) <= 300)
);
insert into private.program_draft_settings (id) values (true);
comment on table private.program_draft_settings is
  'F7.6 · Interruptor y parámetros del procesador de borradores. processing_enabled = false detiene el procesamiento sin '
  'perder tareas (se siguen registrando y esperan). Una sola fila.';

create table private.program_draft_tasks (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  program_id uuid not null references public.athlete_programs(id) on delete cascade,
  coach_id uuid references public.coaches_profile(id) on delete set null,
  service text not null check (service in ('NUTRITION', 'TRAINING')),
  source_key text not null check (char_length(source_key) between 3 and 80),
  survey_revision integer,
  state text not null default 'PENDING' check (state in ('PENDING', 'RUNNING', 'RETRY', 'DONE', 'SUPERSEDED', 'FAILED')),
  outcome text check (outcome in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA', 'BLOCKED', 'NOOP')),
  reason text check (reason is null or char_length(reason) <= 80),
  missing text[] not null default '{}',
  draft_ref uuid,
  proposal_id uuid,
  enqueue_reason text not null check (enqueue_reason in
    ('SURVEY_REVISION', 'PROGRAM_ACTIVATED', 'TRAINING_ANSWERS', 'PROFILE_CHANGED', 'SELF_HEAL')),
  requeue_reason text check (requeue_reason is null or requeue_reason in ('COACH_RETRY', 'TIME_ZONE_REPORTED', 'TIME_ZONE_CONFIRMED',
    'ALLERGY_CLARIFIED', 'PROFILE_COMPLETED')),
  confirmed_time_zone text check (confirmed_time_zone is null or char_length(confirmed_time_zone) between 1 and 100),
  confirmed_by uuid references public.users_master(id) on delete set null,
  attempts integer not null default 0 check (attempts between 0 and 1000),
  available_at timestamptz not null default clock_timestamp(),
  lease_id uuid,
  claimed_at timestamptz,
  lease_expires_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 120),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  constraint program_draft_tasks_source_unique unique (athlete_id, program_id, service, source_key),
  constraint program_draft_tasks_lease_chk check ((state = 'RUNNING') = (lease_id is not null and lease_expires_at is not null))
);
create index program_draft_tasks_ready_idx on private.program_draft_tasks (available_at, created_at)
  where state in ('PENDING', 'RETRY');
create index program_draft_tasks_running_idx on private.program_draft_tasks (lease_expires_at) where state = 'RUNNING';
create index program_draft_tasks_athlete_idx on private.program_draft_tasks (athlete_id, service, created_at desc);
create index program_draft_tasks_program_idx on private.program_draft_tasks (program_id);
create index program_draft_tasks_coach_idx on private.program_draft_tasks (coach_id) where coach_id is not null;
create index program_draft_tasks_confirmed_by_idx on private.program_draft_tasks (confirmed_by) where confirmed_by is not null;
comment on table private.program_draft_tasks is
  'F7.6 · Cola de preparación de borradores. Única por atleta, programa, servicio y clave de origen (reintentos, '
  'concurrencia y respuestas tardías no duplican). El procesador solo prepara borradores: nunca aprueba, activa, envía '
  'correos ni avisos, ni borra.';

create table private.training_plan_drafts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  program_id uuid not null references public.athlete_programs(id) on delete cascade,
  task_id uuid references private.program_draft_tasks(id) on delete set null,
  source_key text not null check (char_length(source_key) between 3 and 80),
  state text not null check (state in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA', 'SUPERSEDED', 'APPROVED')),
  engine_status text not null check (engine_status in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA')),
  plan jsonb,
  generated_plan jsonb,
  rationale jsonb not null check (jsonb_typeof(rationale) = 'object' and octet_length(rationale::text) <= 65536),
  engine_version text not null check (char_length(engine_version) between 1 and 80),
  rules_version text not null check (char_length(rules_version) between 1 and 80),
  revision integer not null default 1 check (revision between 1 and 100000),
  edit_count integer not null default 0 check (edit_count between 0 and 100000),
  edited_by uuid references public.users_master(id) on delete set null,
  edited_at timestamptz,
  approved_by uuid references public.users_master(id) on delete set null,
  approved_at timestamptz,
  approved_plan_hash text,
  replaced_plan jsonb,
  replaced_routine_status text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint training_plan_drafts_source_unique unique (athlete_id, program_id, source_key),
  constraint training_plan_drafts_plan_chk check ((engine_status = 'NEEDS_DATA') = (generated_plan is null)
    and (plan is null or (jsonb_typeof(plan) = 'array' and octet_length(plan::text) <= 65536))),
  constraint training_plan_drafts_approval_chk check ((state = 'APPROVED') = (approved_at is not null and approved_plan_hash is not null))
);
create index training_plan_drafts_athlete_idx on private.training_plan_drafts (athlete_id, program_id, created_at desc);
create index training_plan_drafts_program_idx on private.training_plan_drafts (program_id);
create index training_plan_drafts_task_idx on private.training_plan_drafts (task_id) where task_id is not null;
create index training_plan_drafts_edited_by_idx on private.training_plan_drafts (edited_by) where edited_by is not null;
create index training_plan_drafts_approved_by_idx on private.training_plan_drafts (approved_by) where approved_by is not null;
comment on table private.training_plan_drafts is
  'F7.6 · Borradores de entrenamiento del motor determinista (training-rules). plan = editable por el coach; generated_plan = '
  'salida del motor, inmutable. Al aprobar, el plan pasa a athletes_profile.training_plan con la autoridad del coach y la '
  'rutina anterior queda en replaced_plan. Un borrador editado nunca se sustituye solo.';

create table private.program_draft_approvals (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  program_id uuid not null references public.athlete_programs(id) on delete cascade,
  service text not null check (service in ('NUTRITION', 'TRAINING')),
  task_id uuid references private.program_draft_tasks(id) on delete set null,
  nutrition_version_id uuid references public.athlete_nutrition_plan_versions(id) on delete set null,
  nutrition_version_number integer,
  training_draft_id uuid references private.training_plan_drafts(id) on delete set null,
  plan_hash text not null check (char_length(plan_hash) = 32),
  approved_by uuid references public.users_master(id) on delete set null,
  approved_role text not null check (approved_role in ('COACH')),
  approved_at timestamptz not null default clock_timestamp(),
  effective_from date,
  effective_mode text not null check (effective_mode in ('SELECTED', 'SCHEDULED', 'IMMEDIATE')),
  note text check (note is null or char_length(note) <= 4000),
  constraint program_draft_approvals_ref_chk check ((service = 'NUTRITION') = (nutrition_version_number is not null))
);
create index program_draft_approvals_athlete_idx on private.program_draft_approvals (athlete_id, approved_at desc);
create index program_draft_approvals_program_idx on private.program_draft_approvals (program_id);
create index program_draft_approvals_task_idx on private.program_draft_approvals (task_id) where task_id is not null;
create index program_draft_approvals_version_idx on private.program_draft_approvals (nutrition_version_id) where nutrition_version_id is not null;
create index program_draft_approvals_training_idx on private.program_draft_approvals (training_draft_id) where training_draft_id is not null;
create index program_draft_approvals_by_idx on private.program_draft_approvals (approved_by) where approved_by is not null;
comment on table private.program_draft_approvals is
  'F7.6 · Registro de aprobaciones desde los borradores: quién aprobó qué versión (o huella del plan), cuándo y desde cuándo rige.';

create table private.athlete_reported_time_zones (
  athlete_id uuid primary key references public.athletes_profile(id) on delete cascade,
  time_zone text not null check (char_length(btrim(time_zone)) between 1 and 100),
  reported_at timestamptz not null default clock_timestamp(),
  revision integer not null default 1 check (revision between 1 and 1000000)
);
comment on table private.athlete_reported_time_zones is
  'F7.6 · Zona horaria que informó el dispositivo del propio atleta (portal y encuesta). La usa el procesador para fechar la '
  'propuesta cuando aún no hay plan, igual que antes la usaba el navegador del atleta. No se infiere ni se usa UTC.';

alter table private.program_draft_settings enable row level security;
alter table private.program_draft_tasks enable row level security;
alter table private.training_plan_drafts enable row level security;
alter table private.program_draft_approvals enable row level security;
alter table private.athlete_reported_time_zones enable row level security;
revoke all on private.program_draft_settings, private.program_draft_tasks, private.training_plan_drafts,
  private.program_draft_approvals, private.athlete_reported_time_zones from public, anon, authenticated;


-- ------------------------------------------------------------------------------------------------- 2. funciones base
-- Programa vigente del atleta: la MISMA selección que private.genesis_nutrition_proposal_eligibility (F2).
create function private.genesis_program_draft_program(p_athlete uuid)
returns public.athlete_programs
language sql
stable
set search_path to ''
as $$
  select p.* from public.athlete_programs p
  where p.athlete_id = p_athlete and p.status in ('PENDING_ACTIVATION', 'SCHEDULED', 'ACTIVE', 'PAUSED')
  order by p.created_at desc limit 1;
$$;

-- Elegibilidad por servicio. Nutrición = private.genesis_nutrition_proposal_eligibility (F2) más cuenta del atleta activa;
-- entrenamiento = la misma regla con el foco TRAINING o BOTH.
create function private.genesis_program_draft_eligibility(p_athlete uuid, p_service text)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  a public.athletes_profile%rowtype;
  p public.athlete_programs%rowtype;
  c public.coaches_profile%rowtype;
  v_reason text;
  v_elig jsonb;
begin
  select * into a from public.athletes_profile where id = p_athlete;
  if a.id is null then
    return jsonb_build_object('program_id', null, 'coach_id', null, 'coach_user', null, 'block_reason', 'NO_ATHLETE');
  end if;
  if not exists (select 1 from public.users_master u where u.id = a.user_id and u.account_status::text = 'ACTIVE') then
    v_reason := 'ATHLETE_INACTIVE';
  end if;
  if p_service = 'NUTRITION' then
    v_elig := private.genesis_nutrition_proposal_eligibility(p_athlete);
    return v_elig || jsonb_build_object('block_reason', coalesce(v_reason, v_elig->>'block_reason'));
  end if;
  p := private.genesis_program_draft_program(p_athlete);
  if a.coach_id is not null then
    select * into c from public.coaches_profile where id = a.coach_id;
  end if;
  if v_reason is null then
    if a.coach_id is null or c.id is null or not exists (
         select 1 from public.users_master u where u.id = c.user_id and u.account_status::text = 'ACTIVE') then
      v_reason := 'NO_COACH';
    elsif c.b2b_plan is null or c.b2b_plan not in ('EVOLUCION', 'ELITE') then
      v_reason := 'COACH_READ_ONLY';
    elsif p.id is null or p.service_focus is null or p.service_focus not in ('TRAINING', 'BOTH') then
      v_reason := 'NO_TRAINING_PROGRAM';
    elsif p.coach_id is distinct from a.coach_id then
      v_reason := 'ASSIGNMENT_MISMATCH';
    elsif p.status not in ('SCHEDULED', 'ACTIVE') or p.ends_at is null or p.ends_at <= clock_timestamp() then
      v_reason := 'PROGRAM_NOT_WRITABLE';
    end if;
  end if;
  return jsonb_build_object('program_id', p.id, 'coach_id', a.coach_id, 'coach_user', c.user_id, 'block_reason', v_reason);
end;
$$;

-- Entradas del motor de entrenamiento que cuentan para su huella: objetivo y lesiones del perfil y la última respuesta de
-- entrenamiento APROBADA de la reevaluación (EVAL). Edad, sexo y sesiones de la encuesta solo informan (no cambian la huella).
create function private.genesis_training_draft_inputs(p_athlete uuid)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select jsonb_build_object(
    'goal', ap.goal,
    'injuries', nullif(btrim(coalesce(ap.injuries, '')), ''),
    'training', (select jsonb_build_object('requestId', q.id, 'reviewedAt', q.reviewed_at,
        'experience', q.answers->'training'->>'experience', 'daysPerWeek', q.answers->'training'->>'daysPerWeek',
        'sessionMinutes', q.answers->'training'->>'sessionMinutes', 'equipment', q.answers->'training'->>'equipment',
        'limitations', q.answers->'training'->>'limitations')
      from private.protocol_reassessment_requests q
      where q.athlete_id = ap.id and q.status = 'APPROVED' and q.scopes ? 'TRAINING'
        and jsonb_typeof(q.answers->'training') = 'object'
      order by q.reviewed_at desc nulls last, q.requested_at desc limit 1))
  from public.athletes_profile ap where ap.id = p_athlete;
$$;

create function private.genesis_training_draft_source_key(p_athlete uuid)
returns text
language sql
stable
set search_path to ''
as $$
  select 'TRAINING:' || md5(coalesce(private.genesis_training_draft_inputs(p_athlete)::text, 'null'));
$$;

-- Espera exponencial de los reintentos: 30 s, 1, 2, 4, 8… minutos, como máximo 30.
create function private.genesis_program_draft_backoff(p_attempts integer)
returns interval
language sql
immutable
set search_path to ''
as $$
  select make_interval(secs => least(1800, 30 * power(2, greatest(coalesce(p_attempts, 1), 1) - 1))::double precision);
$$;

-- Validación estructural de un plan de entrenamiento (contrato de athletes_profile.training_plan: días de entreno con
-- ejercicios). Devuelve NULL si es válido o el código del problema.
create function private.genesis_training_plan_issue(p_plan jsonb, p_require_exercises boolean)
returns text
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_day jsonb;
  v_ex jsonb;
  v_days integer[] := '{}';
  v_week integer[] := '{}';
  v_n integer;
  v_w integer;
  v_text text;
begin
  if p_plan is null or jsonb_typeof(p_plan) <> 'array' then return 'PLAN_NOT_ARRAY'; end if;
  if jsonb_array_length(p_plan) not between 1 and 7 then return 'PLAN_DAY_COUNT'; end if;
  if octet_length(p_plan::text) > 65536 then return 'PLAN_TOO_LARGE'; end if;
  for v_day in select value from jsonb_array_elements(p_plan) loop
    if jsonb_typeof(v_day) <> 'object'
       or exists (select 1 from jsonb_object_keys(v_day) k where k not in ('day', 'title', 'focus', 'week_day', 'exercises')) then
      return 'PLAN_DAY_INVALID';
    end if;
    if jsonb_typeof(v_day->'day') is distinct from 'number' or coalesce(v_day->>'day', '') !~ '^[1-7]$' then
      return 'PLAN_DAY_NUMBER';
    end if;
    v_n := (v_day->>'day')::integer;
    if v_n = any(v_days) then return 'PLAN_DAY_DUPLICATE'; end if;
    v_days := v_days || v_n;
    if v_day ? 'week_day' and jsonb_typeof(v_day->'week_day') <> 'null' then
      if jsonb_typeof(v_day->'week_day') <> 'number' or (v_day->>'week_day') !~ '^[1-7]$' then return 'PLAN_WEEK_DAY'; end if;
      v_w := (v_day->>'week_day')::integer;
      if v_w = any(v_week) then return 'PLAN_WEEK_DAY_DUPLICATE'; end if;
      v_week := v_week || v_w;
    end if;
    if jsonb_typeof(v_day->'title') is distinct from 'string' or char_length(btrim(coalesce(v_day->>'title', ''))) not between 1 and 80 then
      return 'PLAN_DAY_TITLE';
    end if;
    if v_day ? 'focus' and jsonb_typeof(v_day->'focus') not in ('string', 'null') then return 'PLAN_DAY_FOCUS'; end if;
    if char_length(coalesce(v_day->>'focus', '')) > 160 then return 'PLAN_DAY_FOCUS'; end if;
    if jsonb_typeof(v_day->'exercises') is distinct from 'array' or jsonb_array_length(v_day->'exercises') > 12 then
      return 'PLAN_EXERCISES_INVALID';
    end if;
    if p_require_exercises and jsonb_array_length(v_day->'exercises') = 0 then return 'PLAN_DAY_EMPTY'; end if;
    for v_ex in select value from jsonb_array_elements(v_day->'exercises') loop
      if jsonb_typeof(v_ex) <> 'object' or exists (select 1 from jsonb_object_keys(v_ex) k where k not in
           ('name', 'muscle', 'muscle_region', 'catalog_id', 'equipment', 'movement_pattern', 'type', 'sets', 'reps', 'rir',
            'restSets', 'technique', 'execution')) then
        return 'PLAN_EXERCISE_INVALID';
      end if;
      if jsonb_typeof(v_ex->'name') is distinct from 'string' or char_length(btrim(coalesce(v_ex->>'name', ''))) not between 1 and 120 then
        return 'PLAN_EXERCISE_NAME';
      end if;
      if coalesce(jsonb_typeof(v_ex->'sets'), '') not in ('number', 'string') or btrim(coalesce(v_ex->>'sets', '')) !~ '^([1-9]|10)$' then
        return 'PLAN_EXERCISE_SETS';
      end if;
      foreach v_text in array array['reps', 'rir', 'restSets'] loop
        if coalesce(jsonb_typeof(v_ex->v_text), '') not in ('number', 'string')
           or char_length(btrim(coalesce(v_ex->>v_text, ''))) not between 1 and 20 then
          return 'PLAN_EXERCISE_' || upper(v_text);
        end if;
      end loop;
      if char_length(coalesce(v_ex->>'muscle', '')) > 60 or char_length(coalesce(v_ex->>'muscle_region', '')) > 40
         or char_length(coalesce(v_ex->>'catalog_id', '')) > 120 or char_length(coalesce(v_ex->>'equipment', '')) > 60
         or char_length(coalesce(v_ex->>'movement_pattern', '')) > 80 or char_length(coalesce(v_ex->>'type', '')) > 40
         or char_length(coalesce(v_ex->>'technique', '')) > 80 or char_length(coalesce(v_ex->>'execution', '')) > 500 then
        return 'PLAN_EXERCISE_FIELD_LENGTH';
      end if;
    end loop;
  end loop;
  return null;
end;
$$;

-- --------------------------------------------------------------------------------------------------- 3. encolado
create function private.genesis_program_draft_enqueue(p_athlete uuid, p_service text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_elig jsonb;
  v_program uuid;
  v_rev integer;
  v_key text;
  v_state text := 'PENDING';
  v_outcome text;
  v_reason text;
  v_missing text[] := '{}';
  v_id uuid;
begin
  if p_service not in ('NUTRITION', 'TRAINING') then
    raise exception 'GENESIS_PROGRAM_DRAFT_SERVICE_INVALID' using errcode = '22023';
  end if;
  -- Entrenamiento: una rutina vigente (aprobada o enviada por el atleta a auditoría) no recibe un borrador por una renovación
  -- o un cambio de objetivo o lesiones; sí cuando el coach aprueba respuestas de entrenamiento nuevas (o lo pide).
  -- CASE fija el orden: en un WHERE, PostgreSQL puede evaluar jsonb_array_length antes que jsonb_typeof y una rutina heredada
  -- que no es una lista (p. ej. {}) haría fallar la activación del programa.
  if p_service = 'TRAINING' and p_reason in ('PROGRAM_ACTIVATED', 'PROFILE_CHANGED') and exists (
       select 1 from public.athletes_profile ap
       where ap.id = p_athlete and ap.routine_status in ('APPROVED', 'PENDING_AUDIT')
         and case when jsonb_typeof(ap.training_plan) = 'array' then jsonb_array_length(ap.training_plan) > 0 else false end) then
    return null;
  end if;
  v_elig := private.genesis_program_draft_eligibility(p_athlete, p_service);
  -- Sin permisos o sin programa vigente que incluya el servicio no hay tarea (cuando haya datos y permisos, la habrá).
  if v_elig->>'block_reason' is not null or v_elig->>'program_id' is null then
    return null;
  end if;
  v_program := (v_elig->>'program_id')::uuid;
  if p_service = 'NUTRITION' then
    select max(revision) into v_rev from private.nutrition_survey_answers where athlete_id = p_athlete;
    if v_rev is null then
      -- Programa sin encuesta: la tarea solo deja constancia de lo que falta (no se procesa).
      v_key := 'SURVEY:0';
      v_state := 'DONE';
      v_outcome := 'NEEDS_DATA';
      v_reason := 'SURVEY_PENDING';
      v_missing := array['survey'];
    else
      v_key := 'SURVEY:' || v_rev;
    end if;
  else
    v_key := private.genesis_training_draft_source_key(p_athlete);
  end if;
  insert into private.program_draft_tasks (athlete_id, program_id, coach_id, service, source_key, survey_revision, state,
    outcome, reason, missing, enqueue_reason, completed_at)
  values (p_athlete, v_program, (v_elig->>'coach_id')::uuid, p_service, v_key, v_rev, v_state, v_outcome, v_reason, v_missing,
    p_reason, case when v_state = 'DONE' then clock_timestamp() end)
  on conflict (athlete_id, program_id, service, source_key) do nothing
  returning id into v_id;
  if v_id is not null then
    -- La tarea nueva sustituye a las pendientes y a las que esperaban datos del mismo atleta y servicio (una ejecutándose se
    -- detecta al guardar). Las terminadas con borrador se conservan como historial.
    update private.program_draft_tasks
    set state = 'SUPERSEDED', reason = 'NEWER_TASK', updated_at = clock_timestamp(), completed_at = clock_timestamp()
    where athlete_id = p_athlete and service = p_service and id <> v_id
      and (state in ('PENDING', 'RETRY') or (state = 'DONE' and outcome = 'NEEDS_DATA'));
  end if;
  return v_id;
end;
$$;

-- Una tarea de nutrición que esperaba datos vuelve a la cola cuando llegan por su flujo de siempre (no se crea otra): solo la
-- última del atleta, terminada en «Faltan datos» por alguno de p_fields y, si se indica, de la misma propuesta.
create function private.genesis_program_draft_requeue_nutrition(p_athlete uuid, p_fields text[], p_reason text,
  p_source_key text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_task private.program_draft_tasks%rowtype;
begin
  select * into v_task from private.program_draft_tasks
  where athlete_id = p_athlete and service = 'NUTRITION' and state <> 'SUPERSEDED'
  order by created_at desc limit 1
  for update;
  if v_task.id is null or v_task.state <> 'DONE' or v_task.outcome is distinct from 'NEEDS_DATA'
     or not (v_task.missing && p_fields) or (p_source_key is not null and v_task.source_key <> p_source_key) then
    return null;
  end if;
  update private.program_draft_tasks
  set state = 'PENDING', outcome = null, reason = null, missing = '{}', attempts = 0, available_at = clock_timestamp(),
      requeue_reason = p_reason, updated_at = clock_timestamp(), completed_at = null, last_error = null
  where id = v_task.id;
  return v_task.id;
end;
$$;

create function private.genesis_program_draft_on_survey()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform private.genesis_program_draft_enqueue(new.athlete_id, 'NUTRITION', 'SURVEY_REVISION');
  return new;
end;
$$;

create function private.genesis_program_draft_on_program()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.status not in ('SCHEDULED', 'ACTIVE') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status in ('SCHEDULED', 'ACTIVE')
     and old.service_focus is not distinct from new.service_focus and old.coach_id is not distinct from new.coach_id then
    return new;
  end if;
  perform private.genesis_program_draft_enqueue(new.athlete_id, 'NUTRITION', 'PROGRAM_ACTIVATED');
  perform private.genesis_program_draft_enqueue(new.athlete_id, 'TRAINING', 'PROGRAM_ACTIVATED');
  return new;
end;
$$;

create function private.genesis_program_draft_on_reassessment()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.status = 'APPROVED' and old.status is distinct from 'APPROVED' and new.scopes ? 'TRAINING' then
    perform private.genesis_program_draft_enqueue(new.athlete_id, 'TRAINING', 'TRAINING_ANSWERS');
  end if;
  return new;
end;
$$;

create function private.genesis_program_draft_on_profile()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.goal is distinct from old.goal or new.injuries is distinct from old.injuries then
    perform private.genesis_program_draft_enqueue(new.id, 'TRAINING', 'PROFILE_CHANGED');
  end if;
  -- Datos del perfil que faltaban para las cifras de nutrición (F2): la tarea que los esperaba vuelve a la cola.
  if new.goal is distinct from old.goal or new.age is distinct from old.age or new.weight is distinct from old.weight
     or new.height is distinct from old.height or new.gender is distinct from old.gender then
    perform private.genesis_program_draft_requeue_nutrition(new.id, array['goal', 'age', 'weight', 'height', 'sex'],
      'PROFILE_COMPLETED');
  end if;
  return new;
end;
$$;

-- Aclaración de alergias del coach (F2 CLARIFY_ALLERGIES): sin ninguna pendiente, la tarea que la esperaba vuelve a la cola.
create function private.genesis_program_draft_on_proposal()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.allergy_clarifications is distinct from old.allergy_clarifications
     and cardinality(private.genesis_nutrition_pending_allergies(new)) = 0 then
    perform private.genesis_program_draft_requeue_nutrition(new.athlete_id, array['allergyClarification'], 'ALLERGY_CLARIFIED',
      new.source_key);
  end if;
  return new;
end;
$$;

create trigger trg_genesis_program_draft_on_survey
after insert on private.nutrition_survey_answers
for each row execute function private.genesis_program_draft_on_survey();

create trigger trg_genesis_program_draft_on_program
after insert or update of status, service_focus, coach_id on public.athlete_programs
for each row execute function private.genesis_program_draft_on_program();

create trigger trg_genesis_program_draft_on_reassessment
after update of status on private.protocol_reassessment_requests
for each row execute function private.genesis_program_draft_on_reassessment();

create trigger trg_genesis_program_draft_on_profile
after update of goal, injuries, age, weight, height, gender on public.athletes_profile
for each row execute function private.genesis_program_draft_on_profile();

create trigger trg_genesis_program_draft_on_proposal
after update of allergy_clarifications on private.nutrition_proposals
for each row execute function private.genesis_program_draft_on_proposal();

-- ------------------------------------------------------------------------------- 4. estado por servicio (Hoy y ficha)
-- Estado visible de un servicio del programa vigente: PREPARING («En preparación»), READY («Listo para revisar»),
-- MISSING_DATA («Faltan datos»), REVIEW_REQUIRED («Requiere revisión»), o terminado (APPROVED, CLOSED). NULL sin tareas.
create function private.genesis_program_draft_service_state(p_athlete uuid, p_service text)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_prog public.athlete_programs%rowtype;
  t private.program_draft_tasks%rowtype;
  j private.nutrition_proposals%rowtype;
  d private.training_plan_drafts%rowtype;
  v_version_status text;
  v_state text;
  v_reason text;
  v_missing text[];
  v_ref uuid;
begin
  v_prog := private.genesis_program_draft_program(p_athlete);
  if v_prog.id is null then return null; end if;
  select * into t from private.program_draft_tasks
  where athlete_id = p_athlete and service = p_service and program_id = v_prog.id and state <> 'SUPERSEDED'
  order by created_at desc limit 1;
  if t.id is null then return null; end if;
  v_reason := t.reason;
  v_missing := t.missing;
  v_ref := t.draft_ref;
  if t.state in ('PENDING', 'RUNNING', 'RETRY') then
    v_state := 'PREPARING';
  elsif t.state = 'FAILED' then
    v_state := 'REVIEW_REQUIRED';
    v_reason := 'PROCESSING_FAILED';
  elsif t.outcome = 'NEEDS_DATA' then
    v_state := 'MISSING_DATA';
  elsif t.outcome = 'BLOCKED' then
    v_state := 'REVIEW_REQUIRED';
  elsif p_service = 'NUTRITION' then
    select * into j from private.nutrition_proposals
    where athlete_id = p_athlete and source_key = t.source_key;
    v_ref := coalesce(j.version_id, t.draft_ref);
    if v_ref is not null then
      select v.status into v_version_status from public.athlete_nutrition_plan_versions v where v.id = v_ref;
    end if;
    -- Aprobada primero: al aprobar, F2 cierra la propuesta (CLOSED) y la versión queda APPROVED.
    if v_version_status = 'APPROVED' then
      v_state := 'APPROVED';
    elsif j.id is null or j.state in ('SUPERSEDED', 'CLOSED') or v_version_status = 'REJECTED' then
      v_state := 'CLOSED';
    elsif j.state in ('READY', 'IN_REVIEW') and v_version_status in ('DRAFT', 'PENDING_REVIEW') then
      v_state := 'READY';
    elsif j.state = 'REVIEW_REQUIRED' then
      v_missing := coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(j.rationale->'missing') = 'array'
        then j.rationale->'missing' else '[]'::jsonb end)), '{}');
      v_state := case when cardinality(v_missing) > 0 then 'MISSING_DATA' else 'REVIEW_REQUIRED' end;
      v_reason := coalesce(j.engine_status, v_reason);
    elsif j.state = 'BLOCKED' then
      v_state := 'REVIEW_REQUIRED';
      v_reason := j.block_reason;
    elsif j.state = 'PENDING' then
      v_state := 'PREPARING';
    else
      v_state := 'CLOSED';
    end if;
  else
    select * into d from private.training_plan_drafts where id = t.draft_ref;
    if d.id is null then
      v_state := 'CLOSED';
    elsif d.state = 'APPROVED' then
      v_state := 'APPROVED';
    elsif d.state = 'READY' then
      v_state := 'READY';
    elsif d.state = 'REVIEW_REQUIRED' then
      v_state := 'REVIEW_REQUIRED';
    elsif d.state = 'NEEDS_DATA' then
      v_state := 'MISSING_DATA';
    else
      -- Sustituido por otro borrador del mismo programa: rige el más reciente que siga abierto.
      select * into d from private.training_plan_drafts
      where athlete_id = p_athlete and program_id = v_prog.id and state in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA')
      order by created_at desc limit 1;
      v_ref := d.id;
      v_state := case d.state when 'READY' then 'READY' when 'REVIEW_REQUIRED' then 'REVIEW_REQUIRED'
        when 'NEEDS_DATA' then 'MISSING_DATA' else 'CLOSED' end;
    end if;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('service', p_service, 'state', v_state, 'reason', v_reason,
    'missing', to_jsonb(coalesce(v_missing, '{}')), 'task_id', t.id, 'task_state', t.state, 'outcome', t.outcome,
    'ref', v_ref, 'program_id', t.program_id, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'attempts', t.attempts));
end;
$$;

-- ---------------------------------------------------------------------- 5. zona horaria informada por el atleta
create function public.genesis_report_time_zone(p_time_zone text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor uuid := auth.uid();
  v_athlete uuid;
  v_zone text := btrim(coalesce(p_time_zone, ''));
  v_prev text;
  v_changed boolean := false;
begin
  if v_actor is null then raise exception 'GENESIS_TIME_ZONE_AUTH_REQUIRED' using errcode = '42501'; end if;
  select ap.id into v_athlete
  from public.athletes_profile ap join public.users_master u on u.id = ap.user_id
  where ap.user_id = v_actor and u.account_status::text = 'ACTIVE' and u.role::text = 'ATHLETE';
  if v_athlete is null then raise exception 'GENESIS_TIME_ZONE_FORBIDDEN' using errcode = '42501'; end if;
  if char_length(v_zone) not between 1 and 100 or not private.genesis_time_zone_valid(v_zone) then
    raise exception 'GENESIS_TIME_ZONE_INVALID' using errcode = '22023';
  end if;
  select time_zone into v_prev from private.athlete_reported_time_zones where athlete_id = v_athlete for update;
  if v_prev is null then
    insert into private.athlete_reported_time_zones (athlete_id, time_zone) values (v_athlete, v_zone)
    on conflict (athlete_id) do nothing;
    v_changed := true;
  elsif v_prev <> v_zone then
    update private.athlete_reported_time_zones
    set time_zone = v_zone, reported_at = clock_timestamp(), revision = revision + 1
    where athlete_id = v_athlete;
    v_changed := true;
  end if;
  if v_changed then
    -- Una tarea de nutrición que esperaba la zona vuelve a la cola (no se crea otra).
    perform private.genesis_program_draft_requeue_nutrition(v_athlete, array['timeZone'], 'TIME_ZONE_REPORTED');
  end if;
  -- serverDrafts: con el procesamiento activo, el servidor prepara la propuesta y el navegador no la calcula (F2 la sigue
  -- preparando en el navegador cuando está apagado; FULFILL es idempotente, así que coincidir en el tiempo no duplica nada).
  return jsonb_build_object('ok', true, 'changed', v_changed,
    'serverDrafts', coalesce((select s.processing_enabled from private.program_draft_settings s where s.id), false));
end;
$$;

-- ------------------------------------------------------------------------------- 6. procesador (solo service_role)
-- Credenciales del atleta SOLO dentro de la transacción del procesador (set_config local) para llamar a las RPC existentes
-- como lo haría su navegador. Se restauran justo después.
create function private.genesis_program_draft_impersonate(p_user uuid)
returns jsonb
language plpgsql
set search_path to ''
as $$
declare
  v_prev jsonb := jsonb_build_object('claims', current_setting('request.jwt.claims', true),
    'sub', current_setting('request.jwt.claim.sub', true));
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user::text, 'role', 'authenticated', 'genesis_actor', 'PROGRAM_DRAFT_PROCESSOR')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  return v_prev;
end;
$$;

create function private.genesis_program_draft_restore(p_prev jsonb)
returns void
language plpgsql
set search_path to ''
as $$
begin
  perform set_config('request.jwt.claims', coalesce(p_prev->>'claims', ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_prev->>'sub', ''), true);
end;
$$;

create function private.genesis_program_draft_finish(p_task uuid, p_state text, p_outcome text, p_reason text,
  p_missing text[], p_draft uuid, p_proposal uuid)
returns jsonb
language plpgsql
set search_path to ''
as $$
declare
  t private.program_draft_tasks%rowtype;
begin
  update private.program_draft_tasks
  set state = p_state, outcome = p_outcome, reason = left(p_reason, 80), missing = coalesce(p_missing, '{}'),
      draft_ref = coalesce(p_draft, draft_ref), proposal_id = coalesce(p_proposal, proposal_id),
      lease_id = null, lease_expires_at = null, last_error = null, updated_at = clock_timestamp(),
      completed_at = clock_timestamp()
  where id = p_task
  returning * into t;
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'taskId', t.id, 'state', t.state, 'outcome', t.outcome,
    'reason', t.reason, 'draftRef', t.draft_ref));
end;
$$;

create function private.genesis_program_draft_retry(p_task uuid, p_code text)
returns jsonb
language plpgsql
set search_path to ''
as $$
declare
  v_max integer := (select s.max_attempts from private.program_draft_settings s where s.id);
  t private.program_draft_tasks%rowtype;
begin
  update private.program_draft_tasks
  set state = case when attempts >= v_max then 'FAILED' else 'RETRY' end,
      available_at = clock_timestamp() + private.genesis_program_draft_backoff(attempts),
      lease_id = null, lease_expires_at = null, last_error = left(coalesce(p_code, 'UNKNOWN'), 120),
      updated_at = clock_timestamp(), completed_at = case when attempts >= v_max then clock_timestamp() end
  where id = p_task
  returning * into t;
  return jsonb_build_object('ok', true, 'taskId', t.id, 'state', t.state, 'attempts', t.attempts, 'lastError', t.last_error);
end;
$$;

-- Comprueba que la tarea sigue siendo la vigente: mismo programa, permisos y origen. Devuelve NULL si sigue, o el cierre
-- aplicado (SUPERSEDED o DONE/BLOCKED). Si el origen cambió, encola el vigente (autorreparación, deduplicada).
create function private.genesis_program_draft_check(p_task uuid)
returns jsonb
language plpgsql
set search_path to ''
as $$
declare
  t private.program_draft_tasks%rowtype;
  v_elig jsonb;
  v_rev integer;
begin
  select * into t from private.program_draft_tasks where id = p_task;
  v_elig := private.genesis_program_draft_eligibility(t.athlete_id, t.service);
  if (v_elig->>'program_id')::uuid is distinct from t.program_id then
    return private.genesis_program_draft_finish(t.id, 'SUPERSEDED', null, 'PROGRAM_CHANGED', '{}', null, null);
  end if;
  if v_elig->>'block_reason' is not null then
    return private.genesis_program_draft_finish(t.id, 'DONE', 'BLOCKED', v_elig->>'block_reason', '{}', null, null);
  end if;
  if t.service = 'NUTRITION' then
    select max(revision) into v_rev from private.nutrition_survey_answers where athlete_id = t.athlete_id;
    if v_rev is null and t.source_key = 'SURVEY:0' then
      return private.genesis_program_draft_finish(t.id, 'DONE', 'NEEDS_DATA', 'SURVEY_PENDING', array['survey'], null, null);
    end if;
    if v_rev is null or 'SURVEY:' || v_rev <> t.source_key then
      perform private.genesis_program_draft_enqueue(t.athlete_id, 'NUTRITION', 'SELF_HEAL');
      return private.genesis_program_draft_finish(t.id, 'SUPERSEDED', null, 'NEW_REVISION', '{}', null, null);
    end if;
  elsif private.genesis_training_draft_source_key(t.athlete_id) <> t.source_key then
    perform private.genesis_program_draft_enqueue(t.athlete_id, 'TRAINING', 'SELF_HEAL');
    return private.genesis_program_draft_finish(t.id, 'SUPERSEDED', null, 'NEW_INPUTS', '{}', null, null);
  end if;
  return null;
end;
$$;

-- Zona para fechar la propuesta, sin inventar: confirmada por el coach, la del plan, la que informó el dispositivo del
-- atleta (portal o último registro diario F3) o la del calendario F3 que fijó su coach. Sin ninguna: NULL.
create function private.genesis_program_draft_zone(p_task uuid)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  t private.program_draft_tasks%rowtype;
  v_zone text;
begin
  select * into t from private.program_draft_tasks where id = p_task;
  if t.confirmed_time_zone is not null and private.genesis_time_zone_valid(t.confirmed_time_zone) then
    return jsonb_build_object('timeZone', t.confirmed_time_zone, 'source', 'CONFIRMED', 'confirmed', true, 'origin', 'COACH_CONFIRMED');
  end if;
  v_zone := private.genesis_nutrition_plan_time_zone(t.athlete_id);
  if v_zone is not null and private.genesis_time_zone_valid(v_zone) then
    return jsonb_build_object('timeZone', v_zone, 'source', 'PLAN', 'confirmed', false, 'origin', 'PLAN');
  end if;
  select z.time_zone into v_zone from private.athlete_reported_time_zones z where z.athlete_id = t.athlete_id;
  if v_zone is not null and private.genesis_time_zone_valid(v_zone) then
    return jsonb_build_object('timeZone', v_zone, 'source', 'ATHLETE_DEVICE', 'confirmed', false, 'origin', 'ATHLETE_REPORTED');
  end if;
  select d.habits_data->>'time_zone' into v_zone
  from public.daily_logs d join public.athletes_profile ap on ap.user_id = d.user_id
  where ap.id = t.athlete_id and d.habits_data->>'schema_version' = '5'
  order by d.log_date desc limit 1;
  if v_zone is not null and private.genesis_time_zone_valid(v_zone) then
    return jsonb_build_object('timeZone', v_zone, 'source', 'ATHLETE_DEVICE', 'confirmed', false, 'origin', 'ATHLETE_DAILY_LOG');
  end if;
  select s.time_zone into v_zone from private.discipline_training_schedules s
  where s.athlete_id = t.athlete_id order by s.created_at desc limit 1;
  if v_zone is not null and private.genesis_time_zone_valid(v_zone) then
    return jsonb_build_object('timeZone', v_zone, 'source', 'CONFIRMED', 'confirmed', true, 'origin', 'COACH_SCHEDULE');
  end if;
  return null;
end;
$$;

create function public.genesis_program_draft_worker(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  s private.program_draft_settings%rowtype;
  t private.program_draft_tasks%rowtype;
  j private.nutrition_proposals%rowtype;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_limit integer;
  v_tasks jsonb;
  v_task uuid;
  v_lease uuid;
  v_closed jsonb;
  v_user uuid;
  v_prev jsonb;
  v_survey jsonb;
  v_catalog jsonb;
  v_zone jsonb;
  v_result jsonb;
  v_err text;
  v_fulfill jsonb;
  v_rev integer;
  v_status text;
  v_plan jsonb;
  v_issue text;
  v_draft uuid;
  v_missing text[];
begin
  if p_action is null or p_action not in ('STATUS', 'CLAIM', 'CONTEXT', 'COMMIT_NUTRITION', 'COMMIT_TRAINING', 'FAIL') then
    raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_ACTION_INVALID' using errcode = '22023';
  end if;
  if jsonb_typeof(v_payload) <> 'object' or octet_length(v_payload::text) > 1048576 then
    raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  select * into s from private.program_draft_settings where id;

  -- ------------------------------------------------------------------------------------------------ STATUS (salud)
  if p_action = 'STATUS' then
    return jsonb_build_object('ok', true, 'enabled', s.processing_enabled, 'now', clock_timestamp(),
      'counts', coalesce((select jsonb_object_agg(x.state, x.n) from (select state, count(*) as n
        from private.program_draft_tasks group by state) x), '{}'::jsonb),
      'ready', (select count(*) from private.program_draft_tasks where state in ('PENDING', 'RETRY') and available_at <= clock_timestamp()),
      'expiredLeases', (select count(*) from private.program_draft_tasks where state = 'RUNNING' and lease_expires_at < clock_timestamp()),
      'oldestReadyAt', (select min(available_at) from private.program_draft_tasks where state in ('PENDING', 'RETRY')));
  end if;

  -- ------------------------------------------------------------------------------------------------ CLAIM (lote)
  if p_action = 'CLAIM' then
    if not s.processing_enabled then
      return jsonb_build_object('ok', true, 'enabled', false, 'batchSize', s.batch_size, 'tasks', '[]'::jsonb);
    end if;
    begin
      v_limit := least(greatest(coalesce((v_payload->>'limit')::integer, s.batch_size), 1), 20);
    exception when others then
      raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_PAYLOAD_INVALID' using errcode = '22023';
    end;
    -- Arriendos vencidos (caída a mitad del trabajo): vuelven a la cola con espera, o FAILED tras el máximo de intentos.
    update private.program_draft_tasks
    set state = case when attempts >= s.max_attempts then 'FAILED' else 'RETRY' end,
        available_at = clock_timestamp() + private.genesis_program_draft_backoff(attempts),
        lease_id = null, lease_expires_at = null, last_error = 'LEASE_EXPIRED', updated_at = clock_timestamp(),
        completed_at = case when attempts >= s.max_attempts then clock_timestamp() end
    where state = 'RUNNING' and lease_expires_at < clock_timestamp();
    with c as (
      select id from private.program_draft_tasks
      where state in ('PENDING', 'RETRY') and available_at <= clock_timestamp()
      order by available_at, created_at
      limit v_limit
      for update skip locked
    ), u as (
      update private.program_draft_tasks q
      set state = 'RUNNING', lease_id = gen_random_uuid(), claimed_at = clock_timestamp(),
          lease_expires_at = clock_timestamp() + make_interval(secs => s.lease_seconds),
          attempts = least(q.attempts + 1, 1000), updated_at = clock_timestamp()
      from c where q.id = c.id
      returning q.id, q.lease_id, q.service, q.attempts, q.created_at
    )
    select coalesce(jsonb_agg(jsonb_build_object('taskId', u.id, 'leaseId', u.lease_id, 'service', u.service,
      'attempt', u.attempts) order by u.created_at), '[]'::jsonb) into v_tasks from u;
    return jsonb_build_object('ok', true, 'enabled', true, 'batchSize', s.batch_size, 'tasks', v_tasks);
  end if;

  -- Las demás acciones operan sobre UNA tarea con su arriendo vigente.
  begin
    v_task := (v_payload->>'taskId')::uuid;
    v_lease := (v_payload->>'leaseId')::uuid;
  exception when others then
    raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_PAYLOAD_INVALID' using errcode = '22023';
  end;
  select * into t from private.program_draft_tasks where id = v_task for update;
  if t.id is null or t.state <> 'RUNNING' or t.lease_id is distinct from v_lease or t.lease_expires_at < clock_timestamp() then
    return jsonb_build_object('ok', false, 'code', 'LEASE_LOST');
  end if;

  if p_action = 'FAIL' then
    return private.genesis_program_draft_retry(t.id,
      left(regexp_replace(upper(coalesce(v_payload->>'code', 'UNKNOWN')), '[^A-Z0-9_]', '', 'g'), 120));
  end if;

  v_closed := private.genesis_program_draft_check(t.id);
  if v_closed is not null then
    return v_closed || jsonb_build_object('skip', true);
  end if;
  select user_id into v_user from public.athletes_profile where id = t.athlete_id;

  -- ------------------------------------------------------------------------------------------------ CONTEXT
  if p_action = 'CONTEXT' then
    if t.service = 'TRAINING' then
      if exists (select 1 from private.training_plan_drafts d
                 where d.athlete_id = t.athlete_id and d.program_id = t.program_id and d.source_key = t.source_key) then
        return private.genesis_program_draft_finish(t.id, 'DONE', 'NOOP', 'ALREADY_PREPARED', '{}',
          (select d.id from private.training_plan_drafts d where d.athlete_id = t.athlete_id and d.program_id = t.program_id
             and d.source_key = t.source_key), null) || jsonb_build_object('skip', true);
      end if;
      return jsonb_build_object('ok', true, 'service', 'TRAINING', 'taskId', t.id, 'sourceKey', t.source_key,
        'now', clock_timestamp(),
        'inputs', private.genesis_training_draft_inputs(t.athlete_id) || (select jsonb_build_object(
            'age', ap.age, 'gender', ap.gender,
            'trainingSessions', (select sa.answers->>'trainingSessions' from private.nutrition_survey_answers sa
              where sa.athlete_id = ap.id order by sa.revision desc limit 1),
            'currentRoutine', jsonb_build_object('status', coalesce(ap.routine_status, 'NEW'),
              'days', case when jsonb_typeof(ap.training_plan) = 'array' then jsonb_array_length(ap.training_plan) else 0 end))
          from public.athletes_profile ap where ap.id = t.athlete_id));
    end if;
    -- Nutrición: la propuesta F2 de esta revisión (la crea el disparador de F2 al guardar la encuesta). Una revisión anterior
    -- a F2 no tiene propuesta y no se crea aquí: el coach conserva «Preparar». Sin bloqueo de fila: FULFILL toma sus bloqueos
    -- en el orden de F2 (programa → atleta → plan → propuesta → versión).
    select * into j from private.nutrition_proposals where athlete_id = t.athlete_id and source_key = t.source_key;
    if j.id is null then
      return private.genesis_program_draft_finish(t.id, 'DONE', 'NOOP', 'NO_PROPOSAL', '{}', null, null)
        || jsonb_build_object('skip', true);
    end if;
    if j.state = 'SUPERSEDED' then
      return private.genesis_program_draft_finish(t.id, 'SUPERSEDED', null, 'PROPOSAL_SUPERSEDED', '{}', null, j.id)
        || jsonb_build_object('skip', true);
    end if;
    if j.state not in ('PENDING', 'BLOCKED') then
      -- Ya resuelta (por el coach o por otra pasada): no se recalcula ni se pisa nada.
      return private.genesis_program_draft_finish(t.id, 'DONE', 'NOOP', 'ALREADY_RESOLVED', '{}', j.version_id, j.id)
        || jsonb_build_object('skip', true);
    end if;
    v_zone := private.genesis_program_draft_zone(t.id);
    if v_zone is null then
      return private.genesis_program_draft_finish(t.id, 'DONE', 'NEEDS_DATA', 'TIME_ZONE', array['timeZone'], null, j.id)
        || jsonb_build_object('skip', true);
    end if;
    v_prev := private.genesis_program_draft_impersonate(v_user);
    begin
      v_survey := public.genesis_nutrition_survey(t.athlete_id, 'READ', null, null);
      v_catalog := public.genesis_nutrition_food_catalog(null);
    exception when others then
      v_err := sqlerrm;
    end;
    perform private.genesis_program_draft_restore(v_prev);
    if v_err is not null then
      return private.genesis_program_draft_retry(t.id, left(regexp_replace(upper(v_err), '[^A-Z0-9_]', '', 'g'), 120));
    end if;
    if v_survey->'latest' is null or jsonb_typeof(v_survey->'latest') = 'null'
       or coalesce((v_survey->>'pending')::boolean, false) then
      return private.genesis_program_draft_finish(t.id, 'DONE', 'NEEDS_DATA', 'SURVEY_PENDING', array['survey'], null, j.id)
        || jsonb_build_object('skip', true);
    end if;
    if (v_survey->'latest'->>'revision')::integer is distinct from t.survey_revision then
      return private.genesis_program_draft_finish(t.id, 'SUPERSEDED', null, 'NEW_REVISION', '{}', null, j.id)
        || jsonb_build_object('skip', true);
    end if;
    update private.program_draft_tasks set proposal_id = j.id, updated_at = clock_timestamp() where id = t.id;
    return jsonb_build_object('ok', true, 'service', 'NUTRITION', 'taskId', t.id, 'now', clock_timestamp(),
      'proposal', jsonb_build_object('id', j.id, 'revision', j.revision, 'state', j.state, 'surveyRevision', j.survey_revision,
        'precisionMode', j.precision_mode, 'allergyClarifications', j.allergy_clarifications),
      'survey', v_survey, 'catalog', coalesce(v_catalog, '[]'::jsonb), 'zone', v_zone);
  end if;

  -- ------------------------------------------------------------------------------------------------ COMMIT_NUTRITION
  if p_action = 'COMMIT_NUTRITION' then
    if t.service <> 'NUTRITION' then raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_PAYLOAD_INVALID' using errcode = '22023'; end if;
    v_fulfill := v_payload->'fulfill';
    begin
      v_rev := (v_payload->>'proposalRevision')::integer;
      select * into j from private.nutrition_proposals
      where id = (v_payload->>'proposalId')::uuid and athlete_id = t.athlete_id and source_key = t.source_key;
    exception when others then
      raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_PAYLOAD_INVALID' using errcode = '22023';
    end;
    if j.id is null or jsonb_typeof(v_fulfill) is distinct from 'object' then
      raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    v_prev := private.genesis_program_draft_impersonate(v_user);
    begin
      v_result := public.genesis_nutrition_proposal('FULFILL', t.athlete_id, j.id, v_rev, v_fulfill);
    exception when others then
      v_err := sqlerrm;
    end;
    perform private.genesis_program_draft_restore(v_prev);
    if v_err is null then
      -- Constancia en la traza de F2 de que el procesador hizo esta pasada (sin cambiar la revisión de la propuesta).
      update private.nutrition_proposals
      set trace = private.genesis_nutrition_trace_push(trace, 'PROCESSED', null,
        jsonb_build_object('by', 'PROGRAM_DRAFT_PROCESSOR', 'task', t.id, 'attempt', t.attempts))
      where id = j.id;
    end if;
    select * into j from private.nutrition_proposals where id = j.id;
    if v_err is null or v_err in ('GENESIS_PROPOSAL_STALE_REVISION', 'GENESIS_PROPOSAL_STATE_INVALID') then
      if j.state = 'READY' then
        return private.genesis_program_draft_finish(t.id, 'DONE', case when v_err is null then 'READY' else 'NOOP' end,
          null, '{}', j.version_id, j.id);
      elsif j.state = 'REVIEW_REQUIRED' then
        v_missing := coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(j.rationale->'missing') = 'array'
          then j.rationale->'missing' else '[]'::jsonb end)), '{}');
        return private.genesis_program_draft_finish(t.id, 'DONE',
          case when cardinality(v_missing) > 0 then 'NEEDS_DATA' else 'REVIEW_REQUIRED' end, j.engine_status, v_missing, null, j.id);
      elsif j.state = 'BLOCKED' then
        return private.genesis_program_draft_finish(t.id, 'DONE', 'BLOCKED', j.block_reason, '{}', null, j.id);
      elsif j.state in ('IN_REVIEW', 'CLOSED') then
        return private.genesis_program_draft_finish(t.id, 'DONE', 'NOOP', 'ALREADY_RESOLVED', '{}', j.version_id, j.id);
      elsif j.state = 'SUPERSEDED' then
        return private.genesis_program_draft_finish(t.id, 'SUPERSEDED', null, 'PROPOSAL_SUPERSEDED', '{}', null, j.id);
      end if;
      -- Otra sesión cambió la propuesta y sigue pendiente: se recalcula en el siguiente intento.
      return private.genesis_program_draft_retry(t.id, coalesce(v_err, 'PROPOSAL_STILL_PENDING'));
    end if;
    if v_err = 'GENESIS_PROPOSAL_STALE' then
      return private.genesis_program_draft_finish(t.id, 'SUPERSEDED', null, 'NEW_REVISION', '{}', null, j.id);
    elsif v_err = 'GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED' then
      return private.genesis_program_draft_finish(t.id, 'DONE', 'NEEDS_DATA', 'ALLERGY_CLARIFICATION',
        array['allergyClarification'], null, j.id);
    elsif v_err = 'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED' then
      return private.genesis_program_draft_finish(t.id, 'DONE', 'NEEDS_DATA', 'TIME_ZONE', array['timeZone'], null, j.id);
    elsif v_err in ('GENESIS_PROPOSAL_FORBIDDEN', 'GENESIS_NUTRITION_AUTH_REQUIRED') then
      return private.genesis_program_draft_finish(t.id, 'DONE', 'BLOCKED', 'ATHLETE_FORBIDDEN', '{}', null, j.id);
    end if;
    -- GENESIS_PROPOSAL_STALE_CONTEXT (las cifras del servidor cambiaron entre el contexto y el guardado) y cualquier otro
    -- error: reintento con espera (FAILED tras el máximo). Nunca se guarda un borrador inválido.
    return private.genesis_program_draft_retry(t.id, left(regexp_replace(upper(v_err), '[^A-Z0-9_]', '', 'g'), 120));
  end if;

  -- ------------------------------------------------------------------------------------------------ COMMIT_TRAINING
  if t.service <> 'TRAINING' then raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_PAYLOAD_INVALID' using errcode = '22023'; end if;
  v_result := v_payload->'result';
  v_status := v_result->>'status';
  v_plan := case when jsonb_typeof(v_result->'plan') = 'array' then v_result->'plan' end;
  if jsonb_typeof(v_result) is distinct from 'object' or v_status is null or v_status not in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA')
     or jsonb_typeof(v_result->'rationale') is distinct from 'object'
     or char_length(coalesce(v_result->>'engineVersion', '')) not between 1 and 80
     or char_length(coalesce(v_result->>'rulesVersion', '')) not between 1 and 80
     or (v_status = 'NEEDS_DATA') <> (v_plan is null) then
    raise exception 'GENESIS_PROGRAM_DRAFT_WORKER_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  if v_plan is not null then
    v_issue := private.genesis_training_plan_issue(v_plan, true);
    if v_issue is not null then
      return private.genesis_program_draft_retry(t.id, 'TRAINING_' || v_issue);
    end if;
  end if;
  v_missing := coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(v_result->'rationale'->'missing') = 'array'
    then v_result->'rationale'->'missing' else '[]'::jsonb end)), '{}');
  insert into private.training_plan_drafts (athlete_id, program_id, task_id, source_key, state, engine_status, plan,
    generated_plan, rationale, engine_version, rules_version)
  values (t.athlete_id, t.program_id, t.id, t.source_key, v_status, v_status, v_plan, v_plan, v_result->'rationale',
    v_result->>'engineVersion', v_result->>'rulesVersion')
  on conflict (athlete_id, program_id, source_key) do nothing
  returning id into v_draft;
  if v_draft is null then
    select id into v_draft from private.training_plan_drafts
    where athlete_id = t.athlete_id and program_id = t.program_id and source_key = t.source_key;
    return private.genesis_program_draft_finish(t.id, 'DONE', 'NOOP', 'ALREADY_PREPARED', '{}', v_draft, null);
  end if;
  -- Los borradores anteriores SIN editar del mismo programa quedan sustituidos; los editados por el coach se conservan.
  update private.training_plan_drafts
  set state = 'SUPERSEDED', updated_at = clock_timestamp()
  where athlete_id = t.athlete_id and program_id = t.program_id and id <> v_draft
    and state in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA') and edit_count = 0;
  return private.genesis_program_draft_finish(t.id, 'DONE', v_status, nullif(left(coalesce(v_result->'rationale'->>'reason', ''), 80), ''),
    v_missing, v_draft, null);
end;
$$;

-- ----------------------------------------------------------------------------------------- 7. RPC del coach
create function public.genesis_program_drafts(p_action text, p_athlete uuid, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  a public.athletes_profile%rowtype;
  c public.coaches_profile%rowtype;
  v_access text;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_prog public.athlete_programs%rowtype;
  d private.training_plan_drafts%rowtype;
  t private.program_draft_tasks%rowtype;
  v private.program_draft_tasks%rowtype;
  ver public.athlete_nutrition_plan_versions%rowtype;
  v_plan_row public.athlete_nutrition_plans%rowtype;
  v_rev integer;
  v_plan jsonb;
  v_issue text;
  v_note text;
  v_service text;
  v_zone text;
  v_sel jsonb;
  v_effective date;
  v_mode text;
  v_hash text;
  v_task uuid;
  v_services jsonb;
begin
  if v_actor is null then raise exception 'GENESIS_PROGRAM_DRAFTS_AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_action is null or p_action not in ('READ', 'SAVE_TRAINING', 'APPROVE_TRAINING', 'APPROVE_NUTRITION', 'RETRY',
      'CONFIRM_TIME_ZONE') then
    raise exception 'GENESIS_PROGRAM_DRAFTS_ACTION_INVALID' using errcode = '22023';
  end if;
  if jsonb_typeof(v_payload) <> 'object' or octet_length(v_payload::text) > 262144 then
    raise exception 'GENESIS_PROGRAM_DRAFTS_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  select u.role::text into v_role from public.users_master u where u.id = v_actor and u.account_status::text = 'ACTIVE';
  if v_role is null then raise exception 'GENESIS_PROGRAM_DRAFTS_FORBIDDEN' using errcode = '42501'; end if;
  if p_action = 'READ' then
    select * into a from public.athletes_profile where id = p_athlete;
  else
    -- Orden de bloqueo común con F2: programa → atleta.
    perform 1 from public.athlete_programs p
    where p.id = (private.genesis_program_draft_program(p_athlete)).id for update;
    select * into a from public.athletes_profile where id = p_athlete for update;
  end if;
  if a.id is null then raise exception 'GENESIS_PROGRAM_DRAFTS_FORBIDDEN' using errcode = '42501'; end if;
  if v_role = 'SUPER_ADMIN' then
    v_access := 'ADMIN';
  elsif v_role = 'COACH' then
    select * into c from public.coaches_profile where user_id = v_actor and id = a.coach_id;
    if c.id is not null then
      v_access := case when c.b2b_plan in ('EVOLUCION', 'ELITE') then 'EDITOR' else 'VIEWER' end;
    end if;
  end if;
  if v_access is null then raise exception 'GENESIS_PROGRAM_DRAFTS_FORBIDDEN' using errcode = '42501'; end if;
  if p_action <> 'READ' and v_access <> 'EDITOR' then
    raise exception 'GENESIS_PROGRAM_DRAFTS_FORBIDDEN' using errcode = '42501';
  end if;
  v_prog := private.genesis_program_draft_program(a.id);

  -- ------------------------------------------------------------------------------------------------ READ
  if p_action = 'READ' then
    v_services := jsonb_build_array(
      private.genesis_program_draft_service_state(a.id, 'NUTRITION'),
      private.genesis_program_draft_service_state(a.id, 'TRAINING'));
    select * into d from private.training_plan_drafts
    where athlete_id = a.id and program_id = v_prog.id and state <> 'SUPERSEDED'
    order by created_at desc limit 1;
    return jsonb_build_object('ok', true, 'access', v_access,
      'processingEnabled', (select s.processing_enabled from private.program_draft_settings s where s.id),
      'program', case when v_prog.id is null then null else jsonb_build_object('id', v_prog.id, 'status', v_prog.status,
        'serviceFocus', v_prog.service_focus, 'packageTier', v_prog.package_tier, 'startsAt', v_prog.starts_at,
        'endsAt', v_prog.ends_at) end,
      'services', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(v_services) x where jsonb_typeof(x) = 'object'),
      'nutrition', (select jsonb_build_object(
          'taskId', pt.id, 'state', pt.state, 'outcome', pt.outcome, 'reason', pt.reason, 'missing', to_jsonb(pt.missing),
          'confirmedTimeZone', pt.confirmed_time_zone, 'attempts', pt.attempts, 'lastError', pt.last_error,
          'createdAt', pt.created_at, 'completedAt', pt.completed_at,
          'proposal', (select jsonb_build_object('id', np.id, 'state', np.state, 'engineStatus', np.engine_status,
              'surveyRevision', np.survey_revision, 'revision', np.revision, 'versionId', np.version_id,
              'rationale', np.rationale, 'blockReason', np.block_reason)
            from private.nutrition_proposals np where np.athlete_id = a.id and np.source_key = pt.source_key),
          'answers', case when v_access <> 'ADMIN' then (select sa.answers - 'origin' from private.nutrition_survey_answers sa
            where sa.athlete_id = a.id and 'SURVEY:' || sa.revision = pt.source_key) end)
        from private.program_draft_tasks pt
        where pt.athlete_id = a.id and pt.service = 'NUTRITION' and pt.program_id = v_prog.id and pt.state <> 'SUPERSEDED'
        order by pt.created_at desc limit 1),
      'training', jsonb_build_object(
        'task', (select jsonb_build_object('id', pt.id, 'state', pt.state, 'outcome', pt.outcome, 'reason', pt.reason,
            'missing', to_jsonb(pt.missing), 'attempts', pt.attempts, 'lastError', pt.last_error, 'createdAt', pt.created_at,
            'completedAt', pt.completed_at)
          from private.program_draft_tasks pt
          where pt.athlete_id = a.id and pt.service = 'TRAINING' and pt.program_id = v_prog.id and pt.state <> 'SUPERSEDED'
          order by pt.created_at desc limit 1),
        'draft', case when d.id is null then null else jsonb_build_object('id', d.id, 'state', d.state,
          'engineStatus', d.engine_status, 'revision', d.revision, 'plan', d.plan, 'generatedPlan', d.generated_plan,
          'rationale', d.rationale, 'engineVersion', d.engine_version, 'rulesVersion', d.rules_version,
          'editCount', d.edit_count, 'editedAt', d.edited_at, 'createdAt', d.created_at, 'approvedAt', d.approved_at) end,
        -- Otros borradores abiertos del programa (p. ej., uno editado por el coach antes de llegar datos nuevos).
        'otherDrafts', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'state', x.state, 'revision', x.revision,
            'editCount', x.edit_count, 'editedAt', x.edited_at, 'createdAt', x.created_at) order by x.created_at desc)
          from private.training_plan_drafts x
          where x.athlete_id = a.id and x.program_id = v_prog.id and x.id is distinct from d.id
            and x.state in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA')), '[]'::jsonb),
        'current', jsonb_build_object('routineStatus', coalesce(a.routine_status, 'NEW'),
          'plan', case when v_access <> 'ADMIN' then a.training_plan end),
        'inputs', case when v_access <> 'ADMIN' then private.genesis_training_draft_inputs(a.id) end),
      'approvals', coalesce((select jsonb_agg(jsonb_build_object('service', x.service, 'approvedAt', x.approved_at,
          'versionNumber', x.nutrition_version_number, 'effectiveFrom', x.effective_from, 'effectiveMode', x.effective_mode,
          'approvedByMe', x.approved_by = v_actor) order by x.approved_at desc)
        from (select * from private.program_draft_approvals pa where pa.athlete_id = a.id
              order by pa.approved_at desc limit 10) x), '[]'::jsonb));
  end if;

  -- ------------------------------------------------------------------------------------------------ escrituras
  if v_prog.id is null or v_prog.status not in ('SCHEDULED', 'ACTIVE') or v_prog.ends_at is null
     or v_prog.ends_at <= clock_timestamp() or v_prog.coach_id is distinct from a.coach_id then
    raise exception 'GENESIS_PROGRAM_DRAFTS_PROGRAM_NOT_WRITABLE';
  end if;
  if not exists (select 1 from public.users_master u where u.id = a.user_id and u.account_status::text = 'ACTIVE') then
    raise exception 'GENESIS_PROGRAM_DRAFTS_ATHLETE_INACTIVE';
  end if;

  if p_action in ('SAVE_TRAINING', 'APPROVE_TRAINING') then
    if v_prog.service_focus not in ('TRAINING', 'BOTH') then raise exception 'GENESIS_PROGRAM_DRAFTS_SERVICE_NOT_INCLUDED'; end if;
    begin
      select * into d from private.training_plan_drafts
      where id = (v_payload->>'draftId')::uuid and athlete_id = a.id and program_id = v_prog.id for update;
      v_rev := (v_payload->>'expectedRevision')::integer;
    exception when others then
      raise exception 'GENESIS_PROGRAM_DRAFTS_PAYLOAD_INVALID' using errcode = '22023';
    end;
    if d.id is null then raise exception 'GENESIS_PROGRAM_DRAFTS_DRAFT_NOT_FOUND'; end if;
    if d.state not in ('READY', 'REVIEW_REQUIRED') then raise exception 'GENESIS_PROGRAM_DRAFTS_DRAFT_STATE_INVALID'; end if;
    if v_rev is null or v_rev <> d.revision then raise exception 'GENESIS_PROGRAM_DRAFTS_STALE_REVISION'; end if;
    if p_action = 'SAVE_TRAINING' then
      v_plan := v_payload->'plan';
      v_issue := private.genesis_training_plan_issue(v_plan, false);
      if v_issue is not null then raise exception 'GENESIS_PROGRAM_DRAFTS_PLAN_INVALID' using detail = v_issue; end if;
      update private.training_plan_drafts
      set plan = v_plan, revision = revision + 1, edit_count = edit_count + 1, edited_by = v_actor,
          edited_at = clock_timestamp(), updated_at = clock_timestamp()
      where id = d.id returning * into d;
      return jsonb_build_object('ok', true, 'draft', jsonb_build_object('id', d.id, 'state', d.state, 'revision', d.revision,
        'plan', d.plan, 'editCount', d.edit_count, 'editedAt', d.edited_at));
    end if;
    -- APPROVE_TRAINING: aprobación explícita del plan revisado. Se escribe con la autoridad del coach (protección de
    -- autoridad y aviso de siempre) y la rutina anterior queda guardada en el borrador.
    v_issue := private.genesis_training_plan_issue(d.plan, true);
    if v_issue is not null then raise exception 'GENESIS_PROGRAM_DRAFTS_PLAN_INVALID' using detail = v_issue; end if;
    v_note := nullif(btrim(coalesce(v_payload->>'note', '')), '');
    if v_note is not null and char_length(v_note) > 4000 then raise exception 'GENESIS_PROGRAM_DRAFTS_PAYLOAD_INVALID' using errcode = '22023'; end if;
    v_hash := md5(d.plan::text);
    update private.training_plan_drafts
    set state = 'APPROVED', approved_by = v_actor, approved_at = clock_timestamp(), approved_plan_hash = v_hash,
        replaced_plan = a.training_plan, replaced_routine_status = a.routine_status, updated_at = clock_timestamp()
    where id = d.id returning * into d;
    update public.athletes_profile
    set training_plan = d.plan, routine_status = 'APPROVED'
    where id = a.id;
    -- Los demás borradores abiertos del programa quedan sustituidos por la aprobación (una sola rutina aprobada).
    update private.training_plan_drafts
    set state = 'SUPERSEDED', updated_at = clock_timestamp()
    where athlete_id = a.id and program_id = v_prog.id and id <> d.id
      and state in ('READY', 'REVIEW_REQUIRED', 'NEEDS_DATA');
    insert into private.program_draft_approvals (athlete_id, program_id, service, task_id, training_draft_id, plan_hash,
      approved_by, approved_role, effective_from, effective_mode, note)
    values (a.id, v_prog.id, 'TRAINING', d.task_id, d.id, v_hash, v_actor, 'COACH',
      (clock_timestamp() at time zone coalesce((select z.zone from private.genesis_triage_zones(array[a.id]) z), 'UTC'))::date,
      'IMMEDIATE', v_note);
    return jsonb_build_object('ok', true, 'draft', jsonb_build_object('id', d.id, 'state', d.state, 'approvedAt', d.approved_at,
      'revision', d.revision), 'effectiveMode', 'IMMEDIATE');
  end if;

  if p_action = 'APPROVE_NUTRITION' then
    if v_prog.service_focus not in ('NUTRITION', 'BOTH') then raise exception 'GENESIS_PROGRAM_DRAFTS_SERVICE_NOT_INCLUDED'; end if;
    begin
      select v2.* into ver from public.athlete_nutrition_plan_versions v2
      join public.athlete_nutrition_plans n on n.id = v2.plan_id
      where v2.id = (v_payload->>'versionId')::uuid and n.athlete_id = a.id and n.program_id = v_prog.id;
      v_rev := (v_payload->>'expectedRevision')::integer;
    exception when others then
      raise exception 'GENESIS_PROGRAM_DRAFTS_PAYLOAD_INVALID' using errcode = '22023';
    end;
    if ver.id is null then raise exception 'GENESIS_PROGRAM_DRAFTS_DRAFT_NOT_FOUND'; end if;
    if ver.status not in ('DRAFT', 'PENDING_REVIEW') then raise exception 'GENESIS_PROGRAM_DRAFTS_DRAFT_STATE_INVALID'; end if;
    if v_rev is null or v_rev <> ver.draft_revision then raise exception 'GENESIS_PROGRAM_DRAFTS_STALE_REVISION'; end if;
    v_note := coalesce(nullif(btrim(coalesce(v_payload->>'note', '')), ''), 'Aprobado tras revisar el borrador automático.');
    if char_length(v_note) > 4000 then raise exception 'GENESIS_PROGRAM_DRAFTS_PAYLOAD_INVALID' using errcode = '22023'; end if;
    -- Las mismas RPC de El Arquitecto, en una sola transacción: enviar, aprobar y seleccionar. Con fecha de inicio futura y
    -- un plan vigente, la selección la PROGRAMA (la versión actual sigue hasta entonces).
    if ver.status = 'DRAFT' then
      perform public.genesis_submit_nutrition_draft(v_prog.id, ver.id, ver.draft_revision);
    end if;
    perform public.genesis_review_nutrition_version(v_prog.id, ver.id, ver.draft_revision, 'APPROVED', v_note);
    select * into v_plan_row from public.athlete_nutrition_plans where id = ver.plan_id;
    v_sel := public.genesis_select_nutrition_version(v_prog.id, ver.id, v_plan_row.selection_revision);
    v_mode := case when v_sel->>'selected_version_id' = ver.id::text then 'SELECTED' else 'SCHEDULED' end;
    select * into ver from public.athlete_nutrition_plan_versions where id = ver.id;
    -- Huella de lo aprobado: la versión aprobada es inmutable (disparador de F2), así que su identidad y revisión la fijan.
    v_hash := md5(concat_ws(':', ver.id, ver.version_number, ver.draft_revision, ver.status));
    select id into v_task from private.program_draft_tasks pt
    where pt.athlete_id = a.id and pt.service = 'NUTRITION' and (pt.draft_ref = ver.id or pt.proposal_id =
      (select np.id from private.nutrition_proposals np where np.version_id = ver.id limit 1))
    order by pt.created_at desc limit 1;
    insert into private.program_draft_approvals (athlete_id, program_id, service, task_id, nutrition_version_id,
      nutrition_version_number, plan_hash, approved_by, approved_role, effective_from, effective_mode, note)
    values (a.id, v_prog.id, 'NUTRITION', v_task, ver.id, ver.version_number, v_hash, v_actor, 'COACH', ver.starts_on, v_mode, v_note);
    return jsonb_build_object('ok', true, 'versionId', ver.id, 'versionNumber', ver.version_number, 'status', ver.status,
      'effectiveMode', v_mode, 'effectiveFrom', ver.starts_on, 'selection', v_sel);
  end if;

  -- ------------------------------------------------------------------------------------------------ RETRY / CONFIRM_TIME_ZONE
  v_service := case when p_action = 'CONFIRM_TIME_ZONE' then 'NUTRITION' else v_payload->>'service' end;
  if v_service is null or v_service not in ('NUTRITION', 'TRAINING') then
    raise exception 'GENESIS_PROGRAM_DRAFTS_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  if p_action = 'CONFIRM_TIME_ZONE' then
    v_zone := btrim(coalesce(v_payload->>'timeZone', ''));
    if char_length(v_zone) not between 1 and 100 or not private.genesis_time_zone_valid(v_zone) then
      raise exception 'GENESIS_PROGRAM_DRAFTS_TIME_ZONE_INVALID' using errcode = '22023';
    end if;
  end if;
  select * into t from private.program_draft_tasks
  where athlete_id = a.id and service = v_service and program_id = v_prog.id and state <> 'SUPERSEDED'
  order by created_at desc limit 1 for update;
  if t.id is null then
    v_task := private.genesis_program_draft_enqueue(a.id, v_service, 'SELF_HEAL');
    select * into t from private.program_draft_tasks where id = v_task;
  end if;
  if t.id is null then raise exception 'GENESIS_PROGRAM_DRAFTS_NOT_ELIGIBLE'; end if;
  if t.state in ('PENDING', 'RUNNING', 'RETRY') and p_action = 'RETRY' then
    return jsonb_build_object('ok', true, 'task', jsonb_build_object('id', t.id, 'state', t.state), 'requeued', false);
  end if;
  if p_action = 'RETRY' and not (t.state = 'FAILED' or (t.state = 'DONE' and t.outcome in ('NEEDS_DATA', 'REVIEW_REQUIRED', 'BLOCKED')
       and coalesce(t.reason, '') <> 'SURVEY_PENDING')) then
    raise exception 'GENESIS_PROGRAM_DRAFTS_RETRY_NOT_ALLOWED';
  end if;
  if p_action = 'CONFIRM_TIME_ZONE' and not (t.state = 'FAILED' or (t.state = 'DONE' and t.outcome = 'NEEDS_DATA' and t.reason = 'TIME_ZONE')) then
    raise exception 'GENESIS_PROGRAM_DRAFTS_TIME_ZONE_NOT_NEEDED';
  end if;
  if t.state = 'RUNNING' then raise exception 'GENESIS_PROGRAM_DRAFTS_TASK_RUNNING'; end if;
  update private.program_draft_tasks
  set state = 'PENDING', outcome = null, reason = null, missing = '{}', attempts = 0, available_at = clock_timestamp(),
      requeue_reason = case when p_action = 'CONFIRM_TIME_ZONE' then 'TIME_ZONE_CONFIRMED' else 'COACH_RETRY' end,
      confirmed_time_zone = case when p_action = 'CONFIRM_TIME_ZONE' then v_zone else confirmed_time_zone end,
      confirmed_by = case when p_action = 'CONFIRM_TIME_ZONE' then v_actor else confirmed_by end,
      last_error = null, updated_at = clock_timestamp(), completed_at = null
  where id = t.id returning * into v;
  return jsonb_build_object('ok', true, 'task', jsonb_build_object('id', v.id, 'state', v.state), 'requeued', true);
end;
$$;

-- @@F76_TRIAGE_BEGIN@@ (generado por scripts/lab/f76-build-triage.mjs; no editar a mano)
-- ---------------------------------------------------------------------------------------------- 8. «Hoy» (F4/F5)
-- Cuerpos exactos de F5 más la tarjeta PROGRAM_DRAFT; PROPOSAL cede su sitio cuando la propuesta sigue una tarea de F7.6.
alter table private.triage_decisions drop constraint triage_decisions_category_check;
alter table private.triage_decisions add constraint triage_decisions_category_check
  check (category in ('CHAT', 'WOMENS', 'INACTIVITY', 'PROPOSAL', 'ROUTINE', 'GOAL_CHANGE', 'REASSESSMENT', 'GOAL_AMBIGUOUS', 'RENEWAL', 'EXPIRED', 'MILESTONE', 'NUTRITION_END', 'COVERAGE', 'RETURN', 'PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL', 'PROGRAM_DRAFT'));

create or replace function private.genesis_triage_cards(p_coach uuid, p_coach_user uuid, p_plan text, p_now timestamptz,
  p_athlete uuid default null)
returns table (card_key text, athlete_id uuid, athlete_user_id uuid, athlete_name text, athlete_plan text, category text,
  kind text, queue text, priority integer, fact_stamp text, occurred_at timestamptz, program_id uuid, evidence jsonb)
language sql
stable
set search_path to ''
as $$
  with base as materialized (
    select ap.id, ap.user_id, coalesce(nullif(pg_catalog.btrim(ap.full_name), ''), nullif(pg_catalog.btrim(u.full_name), '')) as name,
      upper(pg_catalog.btrim(coalesce(ap.b2c_plan, ''))) as plan, ap.goal, ap.routine_status, ap.training_plan
    from public.athletes_profile ap
    join public.users_master u on u.id = ap.user_id
    where ap.coach_id = p_coach and (p_athlete is null or ap.id = p_athlete)
      and u.role::text = 'ATHLETE' and u.account_status::text = 'ACTIVE'
  ),
  ath as materialized (
    select b.*, z.zone from base b
    join private.genesis_triage_zones(array(select b2.id from base b2)) z on z.athlete_id = b.id
  ),
  -- Conversación directa pendiente: mensajes del atleta posteriores a la última respuesta del coach. Sin texto.
  chat as (
    select a.id as athlete_id, x.n, x.first_at, x.last_at, x.first_id, x.last_id
    from ath a
    cross join lateral (select max(m.created_at) as at from public.chat_messages m
      where m.channel_type = 'PRIVATE' and m.sender_id = p_coach_user and m.recipient_id = a.user_id) cl
    cross join lateral (select count(*)::integer as n, min(m.created_at) as first_at, max(m.created_at) as last_at,
        (pg_catalog.array_agg(m.id order by m.created_at, m.id))[1] as first_id,
        (pg_catalog.array_agg(m.id order by m.created_at desc, m.id desc))[1] as last_id
      from public.chat_messages m
      where m.channel_type = 'PRIVATE' and m.sender_id = a.user_id and m.recipient_id = p_coach_user
        and (cl.at is null or m.created_at > cl.at)) x
    where x.n > 0
  ),
  womens as (
    select a.id as athlete_id, s.request_id, s.focus, s.shared_at
    from ath a
    join public.athletes_profile ap on ap.id = a.id
    join private.womens_performance_shares s on s.athlete_id = a.id
    where p_plan = 'ELITE' and s.coach_id = p_coach and s.revoked_at is null and s.responded_at is null
      and private.womens_performance_eligible(ap)
  ),
  inact as (
    select a.id as athlete_id, private.genesis_triage_inactivity(a.id, a.zone, p_now) as f
    from ath a
  ),
  proposal as (
    select a.id as athlete_id, j.id, j.state, j.block_reason, j.engine_status, j.revision, j.survey_revision, j.updated_at,
      j.version_id, j.program_id,
      (j.version_id is not null and exists (select 1 from public.athlete_nutrition_meals m where m.version_id = j.version_id)) as has_menu
    from ath a
    cross join lateral (select np.* from private.nutrition_proposals np where np.athlete_id = a.id
      order by np.survey_revision desc limit 1) j
    where p_plan in ('EVOLUCION', 'ELITE') and j.state in ('PENDING', 'READY', 'REVIEW_REQUIRED', 'BLOCKED', 'IN_REVIEW')
      -- F7.6: la propuesta que sigue una tarea de borrador del programa vigente se muestra en PROGRAM_DRAFT (sin duplicar).
      and not exists (select 1 from private.program_draft_tasks pt
        where pt.athlete_id = a.id and pt.service = 'NUTRITION' and pt.source_key = j.source_key and pt.state <> 'SUPERSEDED'
          and pt.program_id = (private.genesis_program_draft_program(a.id)).id)
  ),
  progf as (
    select a.id as athlete_id, f.value as f
    from ath a cross join lateral pg_catalog.jsonb_array_elements(private.genesis_triage_program_facts(a.id, a.zone, p_now)) f
  ),
  nutrition_end as (
    select a.id as athlete_id, v.id as version_id, v.version_number, v.ends_on, v.time_zone, p.id as program_id,
      v.ends_on - (p_now at time zone v.time_zone)::date as remaining_days
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    join public.athlete_nutrition_plans pl on pl.program_id = p.id and pl.athlete_id = a.id
    join public.athlete_nutrition_plan_versions v on v.id = pl.active_version_id and v.plan_id = pl.id
    where p_plan in ('EVOLUCION', 'ELITE') and p.status in ('ACTIVE', 'PAUSED') and p.ends_at > p_now
      and v.status = 'APPROVED' and v.ends_on is not null
      and (p_now at time zone v.time_zone)::date between v.ends_on - (private.genesis_triage_params() ->> 'nutrition_end_lead_days')::integer
        and v.ends_on
      and private.genesis_nutrition_next_scheduled(pl.id, p_now) is null
  ),
  coverage as (
    select a.id as athlete_id, t.value as f
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    cross join lateral pg_catalog.jsonb_array_elements(private.genesis_triage_coverage_trend(a.id, a.zone, p_now)) t
    where p_plan = 'ELITE' and a.plan = 'ELITE' and p.status = 'ACTIVE'
  ),
  -- F5: tendencias, referencias de volumen y señales de dolor (solo atletas con programa de entrenamiento ACTIVO).
  f5ath as materialized (
    select a.id as athlete_id, p.id as program_id
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    where p.status = 'ACTIVE' and p.service_focus in ('TRAINING', 'BOTH') and p.starts_at <= p_now and p.ends_at > p_now
  ),
  f5 as materialized (
    select r.athlete_id, r.kind, r.payload, f.program_id
    from private.genesis_training_insight_rows(array(select f0.athlete_id from f5ath f0), p_coach, p_now, 'CARDS') r
    join f5ath f on f.athlete_id = r.athlete_id
  ),
  -- F7.6: borradores automáticos del programa vigente. Una fila por atleta con tareas, con el estado visible de cada
  -- servicio: «En preparación», «Listo para revisar», «Faltan datos» o «Requiere revisión» (aprobados y cerrados no salen).
  -- El sello solo cambia si cambia un estado, su motivo o el borrador; los reintentos internos no lo cambian.
  pdraft as materialized (
    select a.id as athlete_id, (min(s.v ->> 'program_id'))::uuid as program_id,
      pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('service', s.v ->> 'service',
        'state', s.v ->> 'state', 'reason', s.v ->> 'reason', 'missing', s.v -> 'missing', 'ref', s.v ->> 'ref'))
        order by s.v ->> 'service') as services,
      min(case s.v ->> 'state' when 'READY' then 28 when 'REVIEW_REQUIRED' then 33 when 'MISSING_DATA' then 36 else 42 end)
        as priority,
      pg_catalog.md5(pg_catalog.string_agg((s.v ->> 'service') || ':' || (s.v ->> 'state') || ':'
        || coalesce(s.v ->> 'reason', '') || ':' || coalesce(s.v ->> 'ref', ''), '|' order by s.v ->> 'service')) as stamp,
      max((s.v ->> 'updated_at')::timestamptz) as occurred_at
    from (select a0.id from ath a0
      where p_plan in ('EVOLUCION', 'ELITE')
        and exists (select 1 from private.program_draft_tasks pt where pt.athlete_id = a0.id and pt.state <> 'SUPERSEDED')) a
    cross join lateral (values (private.genesis_program_draft_service_state(a.id, 'NUTRITION')),
      (private.genesis_program_draft_service_state(a.id, 'TRAINING'))) s(v)
    where s.v ->> 'state' in ('PREPARING', 'READY', 'MISSING_DATA', 'REVIEW_REQUIRED')
    group by a.id
  ),
  cards as (
    select 'chat:' || c.athlete_id || ':' || c.first_id as card_key, c.athlete_id, 'CHAT' as category, 'UNANSWERED' as kind,
      'CONTACT' as queue, 10 as priority, c.last_id::text as fact_stamp, c.first_at as occurred_at, null::uuid as program_id,
      pg_catalog.jsonb_build_object('messages', c.n, 'first_at', c.first_at, 'last_at', c.last_at) as evidence
    from chat c
    union all
    select 'womens:' || w.request_id, w.athlete_id, 'WOMENS', 'SHARED', 'CONTACT', 10,
      w.request_id::text || ':' || floor(extract(epoch from w.shared_at) * 1000)::bigint, w.shared_at, null::uuid,
      pg_catalog.jsonb_build_object('focus', w.focus, 'shared_at', w.shared_at)
    from womens w
    union all
    select 'inactivity:' || i.athlete_id || ':' || floor(extract(epoch from (i.f ->> 'anchor')::timestamptz) * 1000)::bigint,
      i.athlete_id, 'INACTIVITY', case when (i.f ->> 'startup')::boolean then 'STARTUP' else 'ONGOING' end,
      case when (i.f ->> 'startup')::boolean then 'CONTACT' else 'RECORDS' end,
      case when (i.f ->> 'startup')::boolean then 20 else 40 end,
      floor(extract(epoch from (i.f ->> 'anchor')::timestamptz) * 1000)::bigint::text, (i.f ->> 'anchor')::timestamptz,
      (i.f ->> 'program_id')::uuid, i.f - 'status' - 'program_id'
    from inact i where i.f ->> 'status' = 'INACTIVE' and p_plan = 'ELITE'
    union all
    select 'info:' || i.athlete_id, i.athlete_id, 'INACTIVITY', i.f ->> 'reason', 'INFO', 1000, i.f ->> 'reason', null,
      (i.f ->> 'program_id')::uuid, pg_catalog.jsonb_build_object('reason', i.f ->> 'reason')
    from inact i
    where i.f ->> 'status' = 'NOT_EVALUABLE' or (i.f ->> 'status' = 'NOT_APPLICABLE' and i.f ->> 'reason' = 'PAUSED')
    union all
    select 'proposal:' || p.id, p.athlete_id, 'PROPOSAL',
      case p.state when 'READY' then case when p.has_menu then 'DRAFT_READY' else 'DRAFT_WITHOUT_MENU' end
        when 'PENDING' then 'PENDING_CALCULATION' when 'REVIEW_REQUIRED' then 'NEEDS_INFO'
        when 'BLOCKED' then 'ELIGIBILITY_BLOCK' else 'IN_REVIEW' end,
      'REVIEWS',
      case p.state when 'IN_REVIEW' then 25 when 'READY' then 30 when 'REVIEW_REQUIRED' then 35 when 'PENDING' then 40 else 45 end,
      p.state || ':' || p.revision, p.updated_at, p.program_id,
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('state', p.state, 'block_reason', p.block_reason,
        'engine_status', p.engine_status, 'has_menu', p.has_menu, 'survey_revision', p.survey_revision))
    from proposal p
    union all
    select 'program_draft:' || d.program_id, d.athlete_id, 'PROGRAM_DRAFT',
      case d.priority when 28 then 'READY' when 33 then 'REVIEW_REQUIRED' when 36 then 'MISSING_DATA' else 'PREPARING' end,
      'REVIEWS', d.priority, d.stamp, d.occurred_at, d.program_id, pg_catalog.jsonb_build_object('services', d.services)
    from pdraft d
    union all
    select 'routine:' || a.id, a.id, 'ROUTINE', 'PENDING_AUDIT', 'REVIEWS', 30,
      pg_catalog.md5(coalesce(a.training_plan::text, '')),
      (select max(n.created_at) from public.system_notifications n where n.recipient_id = p_coach_user
        and n.type = 'ROUTINE_REVIEW' and n.resource_id = a.id), null::uuid,
      '{}'::jsonb
    from ath a where a.routine_status = 'PENDING_AUDIT'
    union all
    select 'goal_change:' || g.id, g.athlete_id, 'GOAL_CHANGE', 'PENDING_COACH', 'REVIEWS', 30, g.revision::text,
      g.submitted_at, null::uuid, pg_catalog.jsonb_build_object('submitted_at', g.submitted_at)
    from private.athlete_goal_changes g join ath a on a.id = g.athlete_id
    where g.status = 'PENDING_COACH' and g.coach_id = p_coach
    union all
    select 'reassessment:' || r.id, r.athlete_id, 'REASSESSMENT', 'PENDING_COACH', 'REVIEWS', 30, r.revision::text,
      r.submitted_at, null::uuid, pg_catalog.jsonb_build_object('submitted_at', r.submitted_at)
    from private.protocol_reassessment_requests r join ath a on a.id = r.athlete_id
    where r.status = 'PENDING_COACH' and r.coach_id = p_coach
    union all
    select 'goal_ambiguous:' || a.id, a.id, 'GOAL_AMBIGUOUS', 'INHERITED_TEXT', 'CONTINUITY', 60,
      pg_catalog.md5(a.goal::text), null::timestamptz, null::uuid, '{}'::jsonb
    from ath a
    where nullif(pg_catalog.btrim(coalesce(a.goal::text, '')), '') is not null and private.genesis_goal_code(a.goal::text) is null
      and not exists (select 1 from private.athlete_goal_changes g where g.athlete_id = a.id
        and g.status in ('PENDING_ATHLETE', 'PENDING_COACH'))
    union all
    select lower(pf.f ->> 'category') || ':' || (pf.f ->> 'program_id')
        || case when pf.f ->> 'category' = 'MILESTONE' then ':' || (pf.f ->> 'milestone') else '' end,
      pf.athlete_id, pf.f ->> 'category',
      case pf.f ->> 'category' when 'MILESTONE' then 'DAYS_' || (pf.f ->> 'milestone')
        when 'RENEWAL' then case when (pf.f ->> 'program_status') = 'PAUSED' then 'WINDOW_PAUSED' else 'WINDOW' end
        else 'RECENTLY_EXPIRED' end,
      'CONTINUITY',
      case pf.f ->> 'category' when 'EXPIRED' then 45 when 'RENEWAL' then 50 else 70 end,
      pf.f ->> 'stamp', (pf.f ->> 'occurred_at')::timestamptz, (pf.f ->> 'program_id')::uuid,
      pf.f - 'category' - 'stamp' - 'occurred_at' - 'program_id'
    from progf pf
    union all
    select 'nutrition_end:' || n.version_id, n.athlete_id, 'NUTRITION_END', 'NO_SUCCESSOR', 'CONTINUITY', 55,
      n.ends_on::text, n.ends_on::timestamp at time zone n.time_zone, n.program_id,
      pg_catalog.jsonb_build_object('ends_on', n.ends_on, 'remaining_days', n.remaining_days, 'version_number', n.version_number,
        'zone', n.time_zone)
    from nutrition_end n
    union all
    select 'coverage:' || lower(c.f ->> 'scope') || ':' || c.athlete_id || ':' || (c.f ->> 'last_week'), c.athlete_id,
      'COVERAGE', c.f ->> 'scope', 'RECORDS', 60,
      (c.f ->> 'rule') || ':' || (c.f ->> 'prev_registered') || '/' || (c.f ->> 'prev_planned') || ':'
        || (c.f ->> 'last_registered') || '/' || (c.f ->> 'last_planned'),
      ((c.f ->> 'last_week')::date + 7)::timestamp at time zone (c.f ->> 'zone'), null::uuid, c.f
    from coverage c
    union all
    select 'performance_trend:' || t.athlete_id || ':' || (t.payload ->> 'identity'), t.athlete_id, 'PERFORMANCE_TREND',
      case when coalesce((e.payload ->> 'safeguard')::boolean, false) then 'DECLINING_ENERGY_SAFEGUARD' else 'DECLINING' end,
      'RECORDS', 55, t.payload ->> 'stamp', (t.payload ->> 'occurred_at')::timestamptz, t.program_id,
      (t.payload - 'stamp' - 'occurred_at') || pg_catalog.jsonb_build_object('energy', e.payload)
    from f5 t left join f5 e on e.athlete_id = t.athlete_id and e.kind = 'ENERGY'
    where t.kind = 'TREND' and t.payload ->> 'status' = 'DECLINING' and p_plan in ('EVOLUCION', 'ELITE')
    union all
    select 'volume_reference:' || v.athlete_id || ':' || lower(v.payload ->> 'group') || ':' || (v.payload ->> 'week_start'),
      v.athlete_id, 'VOLUME_REFERENCE',
      case when coalesce((e.payload ->> 'safeguard')::boolean, false) then 'ABOVE_MRV_ENERGY_SAFEGUARD' else 'ABOVE_MRV' end,
      'RECORDS', 58, v.payload ->> 'reference_id', (v.payload ->> 'occurred_at')::timestamptz, v.program_id,
      (v.payload - 'occurred_at') || pg_catalog.jsonb_build_object('energy', e.payload)
    from f5 v left join f5 e on e.athlete_id = v.athlete_id and e.kind = 'ENERGY'
    where v.kind = 'REFERENCE_STATUS' and v.payload ->> 'status' = 'ABOVE_MRV' and p_plan in ('EVOLUCION', 'ELITE')
    union all
    select 'pain_signal:' || (p.payload ->> 'session_id'), p.athlete_id, 'PAIN_SIGNAL', 'REPORTED', 'CONTACT', 15,
      p.payload ->> 'session_id', (p.payload ->> 'completed_at')::timestamptz, p.program_id, p.payload - 'completed_at'
    from f5 p
    where p.kind = 'PAIN'
  )
  select c.card_key, c.athlete_id, a.user_id, a.name, a.plan, c.category, c.kind, c.queue, c.priority, c.fact_stamp,
    c.occurred_at, c.program_id, c.evidence
  from cards c join ath a on a.id = c.athlete_id;
$$;

create or replace function private.genesis_triage_actions(p_category text)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case p_category
    when 'CHAT' then '["REPLY","SNOOZE","DISMISS"]'
    when 'WOMENS' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'INACTIVITY' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    when 'PROPOSAL' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'ROUTINE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'GOAL_CHANGE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'REASSESSMENT' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'GOAL_AMBIGUOUS' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    when 'RENEWAL' then '["COORDINATE_RENEWAL","REVIEW","SNOOZE","DISMISS"]'
    when 'EXPIRED' then '["COORDINATE_RENEWAL","REVIEW","DISMISS"]'
    when 'MILESTONE' then '["CONGRATULATE","DISMISS"]'
    when 'NUTRITION_END' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'COVERAGE' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    when 'PERFORMANCE_TREND' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'VOLUME_REFERENCE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'PAIN_SIGNAL' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'PROGRAM_DRAFT' then '["REVIEW","SNOOZE","DISMISS"]'
    else '[]'
  end::jsonb;
$$;

create or replace function private.genesis_triage_link(p_category text, p_athlete uuid, p_athlete_user uuid)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case
    when p_category = 'CHAT' then pg_catalog.jsonb_build_object('path', '/chat', 'athlete_user_id', p_athlete_user)
    else pg_catalog.jsonb_build_object('path', '/coach/client/' || p_athlete, 'tab', case
      when p_category in ('PROPOSAL', 'NUTRITION_END', 'PROGRAM_DRAFT') then 'nutrition'
      when p_category in ('ROUTINE', 'VOLUME_REFERENCE') then 'training'
      when p_category in ('INACTIVITY', 'COVERAGE') then 'discipline'
      when p_category in ('PERFORMANCE_TREND', 'PAIN_SIGNAL') then 'history'
      else 'overview' end, 'athlete_user_id', p_athlete_user)
  end;
$$;
-- @@F76_TRIAGE_END@@

-- Reaplicación tras una reversión con datos: recupera tal cual lo archivado (solo filas cuyo atleta y programa siguen
-- existiendo; las referencias a tareas o borradores ausentes quedan en NULL) y retira el archivo.
do $restore$
begin
  if to_regclass('private.f76_archive_program_draft_tasks') is null then
    return;
  end if;
  insert into private.program_draft_tasks
  select (jsonb_populate_record(null::private.program_draft_tasks, to_jsonb(x) || jsonb_build_object(
      'coach_id', case when exists (select 1 from public.coaches_profile c where c.id = x.coach_id) then x.coach_id end,
      'confirmed_by', case when exists (select 1 from public.users_master u where u.id = x.confirmed_by) then x.confirmed_by end))).*
  from private.f76_archive_program_draft_tasks x
  where exists (select 1 from public.athletes_profile ap where ap.id = x.athlete_id)
    and exists (select 1 from public.athlete_programs p where p.id = x.program_id);
  insert into private.training_plan_drafts
  select (jsonb_populate_record(null::private.training_plan_drafts, to_jsonb(x) || jsonb_build_object(
      'task_id', case when exists (select 1 from private.program_draft_tasks t where t.id = x.task_id) then x.task_id end,
      'edited_by', case when exists (select 1 from public.users_master u where u.id = x.edited_by) then x.edited_by end,
      'approved_by', case when exists (select 1 from public.users_master u where u.id = x.approved_by) then x.approved_by end))).*
  from private.f76_archive_training_plan_drafts x
  where exists (select 1 from public.athletes_profile ap where ap.id = x.athlete_id)
    and exists (select 1 from public.athlete_programs p where p.id = x.program_id);
  insert into private.program_draft_approvals
  select (jsonb_populate_record(null::private.program_draft_approvals, to_jsonb(x) || jsonb_build_object(
      'task_id', case when exists (select 1 from private.program_draft_tasks t where t.id = x.task_id) then x.task_id end,
      'nutrition_version_id', case when exists (select 1 from public.athlete_nutrition_plan_versions v
        where v.id = x.nutrition_version_id) then x.nutrition_version_id end,
      'training_draft_id', case when exists (select 1 from private.training_plan_drafts d where d.id = x.training_draft_id)
        then x.training_draft_id end,
      'approved_by', case when exists (select 1 from public.users_master u where u.id = x.approved_by) then x.approved_by end))).*
  from private.f76_archive_program_draft_approvals x
  where exists (select 1 from public.athletes_profile ap where ap.id = x.athlete_id)
    and exists (select 1 from public.athlete_programs p where p.id = x.program_id);
  insert into private.athlete_reported_time_zones
  select x.* from private.f76_archive_athlete_reported_time_zones x
  where exists (select 1 from public.athletes_profile ap where ap.id = x.athlete_id);
  -- Decisiones de «Hoy» sobre tarjetas PROGRAM_DRAFT (aplazar, descartar) de cada coach.
  insert into private.triage_decisions
  select (jsonb_populate_record(null::private.triage_decisions, to_jsonb(x))).*
  from private.f76_archive_triage_decisions x
  where exists (select 1 from public.users_master u where u.id = x.actor_id)
    and exists (select 1 from public.athletes_profile ap where ap.id = x.athlete_id)
  on conflict do nothing;
  drop table private.f76_archive_program_draft_approvals, private.f76_archive_training_plan_drafts,
    private.f76_archive_program_draft_tasks, private.f76_archive_athlete_reported_time_zones,
    private.f76_archive_triage_decisions;
end
$restore$;

-- ------------------------------------------------------------------------------------------------- 9. permisos
revoke all on function private.genesis_program_draft_program(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_eligibility(uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_training_draft_inputs(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_training_draft_source_key(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_backoff(integer) from public, anon, authenticated, service_role;
revoke all on function private.genesis_training_plan_issue(jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_enqueue(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_on_survey() from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_on_program() from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_on_reassessment() from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_on_profile() from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_on_proposal() from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_requeue_nutrition(uuid, text[], text, text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_service_state(uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_impersonate(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_restore(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_finish(uuid, text, text, text, text[], uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_retry(uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_check(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_program_draft_zone(uuid) from public, anon, authenticated, service_role;
revoke all on function public.genesis_program_draft_worker(text, jsonb) from public, anon, authenticated;
grant execute on function public.genesis_program_draft_worker(text, jsonb) to service_role;
revoke all on function public.genesis_program_drafts(text, uuid, jsonb) from public, anon, service_role;
grant execute on function public.genesis_program_drafts(text, uuid, jsonb) to authenticated;
revoke all on function public.genesis_report_time_zone(text) from public, anon, service_role;
grant execute on function public.genesis_report_time_zone(text) to authenticated;

comment on function public.genesis_program_draft_worker(text, jsonb) is
  'F7.6 · Puerta del procesador de borradores (solo service_role): STATUS, CLAIM, CONTEXT, COMMIT_NUTRITION, COMMIT_TRAINING y '
  'FAIL, siempre con arriendo vigente. Nunca aprueba, activa, envía correos ni avisos, ni borra.';
comment on function public.genesis_program_drafts(text, uuid, jsonb) is
  'F7.6 · Borradores del programa para el coach asignado: READ (también Ignición y Super Admin, solo lectura), SAVE_TRAINING, '
  'APPROVE_TRAINING, APPROVE_NUTRITION, RETRY y CONFIRM_TIME_ZONE (Evolución y Élite). La aprobación es explícita y por plan.';
comment on function public.genesis_report_time_zone(text) is
  'F7.6 · El atleta informa la zona horaria de su dispositivo (validada). Solo la usa el procesador para fechar su propuesta. '
  'Devuelve serverDrafts: si el procesador está activo, su navegador no prepara la propuesta.';

-- ---------------------------------------------------------------------------------------------- 10. comprobación final
do $postflight$
begin
  if to_regclass('private.f76_archive_program_draft_tasks') is not null then
    raise exception 'GENESIS_F76_ARCHIVE_NOT_RESTORED';
  end if;
  if (select processing_enabled from private.program_draft_settings where id) then
    raise exception 'GENESIS_F76_PROCESSING_MUST_START_DISABLED';
  end if;
  if has_function_privilege('authenticated', 'public.genesis_program_draft_worker(text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.genesis_program_drafts(text,uuid,jsonb)', 'execute') then
    raise exception 'GENESIS_F76_GRANTS_INVALID';
  end if;
end
$postflight$;

commit;
