-- GENESIS OS — F2 (lote de actualización, dic 2026) · Ajustes de la revisión de cierre de F2.
--
-- Qué cambia (sin editar las tres migraciones de F2 ya instaladas):
--   1. Actividad en el cambio de objetivo: una revisión de la encuesta que llega sin nivel de actividad (el cambio de objetivo
--      copia preferencias pero no la actividad) toma la ÚLTIMA actividad declarada por ese atleta, con la revisión y la fecha de
--      origen (answers.activitySource). Si no hay ninguna, no se inventa: la propuesta queda en ficha de revisión y se pide solo
--      ese dato. El atleta puede cambiarla sin repetir la encuesta (genesis_nutrition_survey UPDATE_ACTIVITY, nueva revisión) y
--      el atleta o el coach pueden confirmarla (CONFIRM_ACTIVITY, registrada en la propuesta).
--   2. Alergias no reconocidas: el servidor las detecta con el mismo criterio que el motor
--      (private.genesis_nutrition_unrecognized_allergies, paridad probada) y no acepta un menú (FULFILL/REGENERATE con borrador)
--      hasta que el coach registra su aclaración (CLARIFY_ALLERGIES: alérgenos y/o evitar, con nota, autor y fecha).
--   3. Zona horaria: un borrador usa la zona del plan del atleta (la de su última versión). Si no la hay, el atleta usa la de
--      su propio dispositivo y el coach debe confirmarla de forma explícita (time_zone_confirmed). Una zona distinta de la del
--      plan también exige confirmación explícita.
--   4. La lectura informa la zona del plan, las alergias pendientes de aclarar, las aclaraciones y la confirmación de actividad.
--
-- Qué NO cambia: propuestas, borradores, versiones, selecciones, cola de vigencias ni respuestas existentes.
-- Reversión: supabase/rollbacks/<esta versión>_genesis_f2_nutrition_review_adjustments.revert.sql (restaura las definiciones
-- instaladas por 20261202005535; conserva las aclaraciones y confirmaciones si existen).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_unschedule_nutrition_version(uuid,uuid,integer)') is null
     or to_regprocedure('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)') is null then
    raise exception 'GENESIS_F2_ADJUST_REQUIRES_F2';
  end if;
  if to_regprocedure('private.genesis_nutrition_unrecognized_allergies(text)') is not null then
    raise exception 'GENESIS_F2_ADJUST_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ columnas
alter table private.nutrition_proposals add column if not exists allergy_clarifications jsonb not null default '[]'::jsonb
  check (jsonb_typeof(allergy_clarifications) = 'array' and jsonb_array_length(allergy_clarifications) <= 20);
alter table private.nutrition_proposals add column if not exists activity_confirmation jsonb
  check (activity_confirmation is null or jsonb_typeof(activity_confirmation) = 'object');
comment on column private.nutrition_proposals.allergy_clarifications is
  'F2 · Aclaraciones del coach para alergias no reconocidas de esta revisión (término, alérgenos/evitar, nota, autor, fecha).';
comment on column private.nutrition_proposals.activity_confirmation is
  'F2 · Confirmación de la actividad heredada de una revisión anterior (quién, rol, cuándo, revisión de origen).';

-- ------------------------------------------------------------------------------------------------ alergias no reconocidas
-- Espejo exacto de parseNutritionRestrictions (src/utils/nutritionOptimizer.js): normaliza (minúsculas, sin tildes), trocea por
-- comas, punto y coma, saltos de línea, barras y «y/e/and», descarta «ninguna» y lo que contiene un término de alérgeno conocido.
create or replace function private.genesis_nutrition_unrecognized_allergies(p_text text)
returns text[]
language sql
immutable
set search_path to ''
as $$
  with base as (
    select btrim(translate(lower(coalesce(p_text, '')), 'áàäâãåéèëêíìïîóòöôõúùüûñçý', 'aaaaaaeeeeiiiiooooouuuuncy'), E' \t\n\r\f\v') as t
  ), parts as (
    select btrim(f, E' \t\n\r\f\v') as f, o
    from base, regexp_split_to_table(base.t, E'[,;\n/]|\\s+y\\s+|\\s+e\\s+|\\s+and\\s+') with ordinality as s(f, o)
    where base.t not in ('', 'ninguna', 'ninguno', 'ningun', 'no', 'none', 'n/a', 'na', 'nada', 'sin alergias', 'no tengo', 'ninguna conocida')
  ), kept as (
    select f, min(o) as o from parts
    where f not in ('', 'ninguna', 'ninguno', 'ningun', 'no', 'none', 'n/a', 'na', 'nada', 'sin alergias', 'no tengo', 'ninguna conocida')
      and not exists (select 1 from unnest(array['leche','lacteo','lacteos','lactosa','milk','dairy','huevo','huevos','egg',
        'pescado','atun','salmon','fish','tuna','marisco','mariscos','camaron','camarones','langostino','shellfish',
        'nuez','nueces','almendra','almendras','frutos secos','tree nut','mani','cacahuate','cacahuetes','peanut',
        'trigo','wheat','soja','soya','soy','sesamo','ajonjoli','sesame','gluten']) as term where position(term in f) > 0)
    group by f
  )
  select coalesce(array_agg(f order by o), '{}'::text[]) from kept;
$$;

-- Alergias de la revisión de una propuesta que siguen sin aclaración del coach.
create or replace function private.genesis_nutrition_pending_allergies(p_job private.nutrition_proposals)
returns text[]
language sql
stable
set search_path to ''
as $$
  select coalesce(array_agg(u.t order by u.o), '{}'::text[])
  from unnest(private.genesis_nutrition_unrecognized_allergies((
    select s.answers->>'allergies' from private.nutrition_survey_answers s
    where s.athlete_id = p_job.athlete_id and s.revision = p_job.survey_revision))) with ordinality as u(t, o)
  where not exists (select 1 from jsonb_array_elements(coalesce(p_job.allergy_clarifications, '[]'::jsonb)) e where e->>'term' = u.t);
$$;

-- ------------------------------------------------------------------------------------------------ zona horaria del plan
-- La del atleta en Genesis: la de la versión más reciente de sus planes (cualquiera de sus estados). NULL si no hay ninguna.
create or replace function private.genesis_nutrition_plan_time_zone(p_athlete uuid)
returns text
language sql
stable
set search_path to ''
as $$
  select v.time_zone
  from public.athlete_nutrition_plan_versions v
  join public.athlete_nutrition_plans n on n.id = v.plan_id
  where n.athlete_id = p_athlete
  order by v.created_at desc, v.version_number desc
  limit 1;
$$;

-- ------------------------------------------------------------------------------------------------ actividad heredada
create or replace function private.genesis_nutrition_inherit_activity()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_src record;
begin
  if coalesce(new.answers->>'activityLevel', '') in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH') then
    return new;
  end if;
  select s.revision, s.answered_at, s.answers into v_src
  from private.nutrition_survey_answers s
  where s.athlete_id = new.athlete_id and s.revision < new.revision
    and coalesce(s.answers->>'activityLevel', '') in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH')
  order by s.revision desc
  limit 1;
  -- Sin ninguna actividad declarada antes: no se inventa (la propuesta pedirá solo ese dato).
  if v_src.revision is null then return new; end if;
  new.answers := (new.answers - 'activitySource') || jsonb_build_object(
      'activityLevel', v_src.answers->>'activityLevel',
      'activitySource', (case when jsonb_typeof(v_src.answers->'activitySource') = 'object' then v_src.answers->'activitySource'
        else jsonb_build_object('revision', v_src.revision, 'answeredAt', v_src.answered_at) end) || jsonb_build_object('inherited', true))
    || case when coalesce(new.answers->>'trainingSessions', '') ~ '^(0|[1-9]|1[0-4])$' then '{}'::jsonb
            when coalesce(v_src.answers->>'trainingSessions', '') ~ '^(0|[1-9]|1[0-4])$'
              then jsonb_build_object('trainingSessions', v_src.answers->>'trainingSessions')
            else '{}'::jsonb end;
  return new;
end;
$$;

drop trigger if exists trg_genesis_nutrition_inherit_activity on private.nutrition_survey_answers;
create trigger trg_genesis_nutrition_inherit_activity
before insert on private.nutrition_survey_answers
for each row execute function private.genesis_nutrition_inherit_activity();

-- ------------------------------------------------------------------------------------------------ encuesta: solo la actividad
do $patch_survey$
declare
  fn constant regprocedure := 'public.genesis_nutrition_survey(uuid,text,integer,jsonb)'::regprocedure;
  source text;
  anchor constant text := E' elsif p_action<>''READ'' then raise exception ''NUTRITION_SURVEY_INVALID_ACTION'';\n';
  replacement constant text :=
       E' elsif p_action=''UPDATE_ACTIVITY'' then\n'
    || E'   -- F2: el atleta confirma o cambia solo su actividad: nueva revisión con el resto de respuestas de la última.\n'
    || E'   if not own then raise exception ''NUTRITION_SURVEY_OWNER_REQUIRED'' using errcode=''42501''; end if;\n'
    || E'   if p_revision is distinct from r.revision or r.pending then raise exception ''NUTRITION_SURVEY_STALE''; end if;\n'
    || E'   if jsonb_typeof(p_answers) is distinct from ''object''\n'
    || E'     or exists (select 1 from jsonb_object_keys(p_answers) k where k not in (''activityLevel'',''trainingSessions''))\n'
    || E'     or coalesce(p_answers->>''activityLevel'','''') not in (''SEDENTARY'',''LIGHT'',''MODERATE'',''HIGH'',''VERY_HIGH'')\n'
    || E'     or coalesce(p_answers->>''trainingSessions'','''') !~ ''^(0|[1-9]|1[0-4])$''\n'
    || E'   then raise exception ''NUTRITION_SURVEY_INVALID''; end if;\n'
    || E'   insert into private.nutrition_survey_answers(athlete_id,revision,answers)\n'
    || E'   select a.id,r.revision+1,(s.answers-''activitySource'')||jsonb_build_object(''activityLevel'',p_answers->>''activityLevel'',''trainingSessions'',p_answers->>''trainingSessions'')\n'
    || E'   from private.nutrition_survey_answers s where s.athlete_id=a.id order by s.revision desc limit 1;\n'
    || E'   if not found then raise exception ''NUTRITION_SURVEY_INVALID''; end if;\n'
    || E'   update private.nutrition_survey_requests set revision=revision+1,pending=false where athlete_id=a.id returning * into r;\n'
    || anchor;
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;
  if (length(source) - length(replace(source, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'GENESIS_F2_ADJUST_SURVEY_ANCHOR_NOT_FOUND';
  end if;
  execute replace(source, anchor, replacement);
end
$patch_survey$;

-- ------------------------------------------------------------------------------------------------ lectura de la propuesta
create or replace function private.genesis_nutrition_proposal_json(p_job private.nutrition_proposals, p_access text)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select case when p_job.id is null then null
    when p_access = 'OWNER' then jsonb_build_object(
      'id', p_job.id, 'state', p_job.state, 'blockReason', p_job.block_reason, 'engineStatus', p_job.engine_status,
      'surveyRevision', p_job.survey_revision, 'revision', p_job.revision, 'createdAt', p_job.created_at,
      'updatedAt', p_job.updated_at, 'access', p_access, 'allergyClarifications', p_job.allergy_clarifications,
      'activityConfirmation', p_job.activity_confirmation)
    else jsonb_build_object(
      'id', p_job.id, 'state', p_job.state, 'blockReason', p_job.block_reason, 'engineStatus', p_job.engine_status,
      'surveyRevision', p_job.survey_revision, 'sourceKey', p_job.source_key, 'revision', p_job.revision,
      'programId', p_job.program_id, 'versionId', p_job.version_id, 'precisionMode', p_job.precision_mode,
      'attempts', p_job.attempts, 'engineVersion', p_job.engine_version, 'rulesVersion', p_job.rules_version,
      'rationale', p_job.rationale, 'trace', p_job.trace, 'createdAt', p_job.created_at, 'updatedAt', p_job.updated_at,
      'access', p_access, 'allergyClarifications', p_job.allergy_clarifications, 'activityConfirmation', p_job.activity_confirmation,
      'version', (select jsonb_build_object('id', v.id, 'status', v.status, 'draftRevision', v.draft_revision,
          'versionNumber', v.version_number, 'origin', v.origin)
        from public.athlete_nutrition_plan_versions v where v.id = p_job.version_id))
  end;
$$;

-- ------------------------------------------------------------------------------------------------ RPC de propuestas
-- Definición de 20261202005535 con: CLARIFY_ALLERGIES, CONFIRM_ACTIVITY, guardas de alergias y de zona horaria en FULFILL y
-- REGENERATE, y zona del plan / alergias pendientes en READ.
create or replace function public.genesis_nutrition_proposal(
  p_action text, p_athlete uuid, p_proposal uuid default null, p_expected_revision integer default null, p_payload jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  a public.athletes_profile%rowtype;
  v_access text;
  v_coach public.coaches_profile%rowtype;
  v_job private.nutrition_proposals%rowtype;
  v_elig jsonb;
  v_reason text;
  v_program uuid;
  v_plan uuid;
  v_latest integer;
  v_server jsonb;
  v_status text;
  v_draft jsonb;
  v_rationale jsonb;
  v_version public.athlete_nutrition_plan_versions%rowtype;
  v_number integer;
  v_mode text;
  v_week_day smallint;
  v_day_type text;
  v_meal_number integer;
  v_version_id uuid;
  v_created boolean := false;
  v_plan_tz text;
  v_terms text[];
  v_clar jsonb;
  v_item jsonb;
  v_answers jsonb;
begin
  if v_actor is null then raise exception 'GENESIS_NUTRITION_AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_action is null or p_action not in ('READ','PREPARE','FULFILL','REGENERATE','LOCK','UNLOCK','SET_PRECISION','CLOSE',
      'CLARIFY_ALLERGIES','CONFIRM_ACTIVITY') then
    raise exception 'GENESIS_PROPOSAL_ACTION_INVALID' using errcode = '22023';
  end if;
  if p_payload is not null and (jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 1048576) then
    raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  select u.role::text into v_role from public.users_master u where u.id = v_actor and u.account_status::text = 'ACTIVE';
  if v_role is null then raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501'; end if;

  -- Orden de bloqueo común con private.genesis_nutrition_write: programa → atleta → plan → propuesta → versión.
  if p_action = 'READ' then
    select * into a from public.athletes_profile where id = p_athlete;
  else
    select id into v_program from public.athlete_programs
    where athlete_id = p_athlete and status in ('PENDING_ACTIVATION','SCHEDULED','ACTIVE','PAUSED')
    order by created_at desc limit 1 for update;
    select * into a from public.athletes_profile where id = p_athlete for share;
  end if;
  if a.id is null then raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501'; end if;
  if v_role = 'SUPER_ADMIN' then
    v_access := 'ADMIN';
  elsif a.user_id = v_actor then
    v_access := 'OWNER';
  elsif v_role = 'COACH' then
    select * into v_coach from public.coaches_profile c where c.user_id = v_actor and c.id = a.coach_id;
    if v_coach.id is not null then
      v_access := case when v_coach.b2b_plan in ('EVOLUCION','ELITE') then 'EDITOR' else 'VIEWER' end;
    end if;
  end if;
  if v_access is null then raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501'; end if;
  if p_action in ('PREPARE','REGENERATE','LOCK','UNLOCK','SET_PRECISION','CLOSE','CLARIFY_ALLERGIES') and v_access not in ('EDITOR','ADMIN') then
    raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501';
  end if;
  if p_action in ('FULFILL','CONFIRM_ACTIVITY') and v_access not in ('OWNER','EDITOR','ADMIN') then
    raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501';
  end if;
  if v_program is not null then
    select id into v_plan from public.athlete_nutrition_plans where program_id = v_program and athlete_id = p_athlete for update;
  end if;
  select max(revision) into v_latest from private.nutrition_survey_answers where athlete_id = p_athlete;

  -- ---------------------------------------------------------------- READ
  if p_action = 'READ' then
    if p_proposal is not null then
      select * into v_job from private.nutrition_proposals where id = p_proposal and athlete_id = p_athlete;
    else
      select * into v_job from private.nutrition_proposals where athlete_id = p_athlete order by survey_revision desc limit 1;
    end if;
    v_version_id := coalesce(case when v_access <> 'OWNER'
      and coalesce(p_payload->>'version_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (p_payload->>'version_id')::uuid end, v_job.version_id);
    return jsonb_build_object(
      'proposal', private.genesis_nutrition_proposal_json(v_job, v_access),
      'latestSurveyRevision', v_latest,
      'access', v_access,
      'planTimeZone', private.genesis_nutrition_plan_time_zone(p_athlete),
      'pendingAllergies', to_jsonb(private.genesis_nutrition_pending_allergies(v_job)),
      'locks', case when v_access = 'OWNER' or v_version_id is null then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object('weekDay', l.week_day, 'dayType', l.day_type, 'mealNumber', l.meal_number,
          'lockedAt', l.locked_at) order by l.week_day, l.day_type, l.meal_number)
        from private.nutrition_meal_locks l
        join public.athlete_nutrition_plan_versions v on v.id = l.version_id
        join public.athlete_nutrition_plans n on n.id = v.plan_id and n.athlete_id = p_athlete
        where l.version_id = v_version_id), '[]'::jsonb) end);
  end if;

  -- ---------------------------------------------------------------- PREPARE (explícita; solo la revisión vigente)
  if p_action = 'PREPARE' then
    if v_latest is null then raise exception 'GENESIS_PROPOSAL_NO_SURVEY'; end if;
    v_elig := private.genesis_nutrition_proposal_eligibility(p_athlete);
    v_reason := v_elig->>'block_reason';
    insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, program_id, coach_id, state, block_reason, trace)
    values (p_athlete, 'SURVEY:' || v_latest, v_latest, (v_elig->>'program_id')::uuid, (v_elig->>'coach_id')::uuid,
      case when v_reason is null then 'PENDING' else 'BLOCKED' end, v_reason,
      private.genesis_nutrition_trace_push('[]'::jsonb, 'PREPARED', v_actor, jsonb_build_object('blockReason', v_reason)))
    on conflict (athlete_id, source_key) do nothing
    returning * into v_job;
    if v_job.id is not null then
      v_created := true;
    else
      select * into v_job from private.nutrition_proposals where athlete_id = p_athlete and source_key = 'SURVEY:' || v_latest for update;
      if p_expected_revision is not null and p_expected_revision <> v_job.revision then
        raise exception 'GENESIS_PROPOSAL_STALE_REVISION';
      end if;
      if v_job.state in ('PENDING','BLOCKED','REVIEW_REQUIRED') then
        update private.nutrition_proposals
        set state = case when v_reason is null then 'PENDING' else 'BLOCKED' end,
            block_reason = coalesce(v_reason, block_reason),
            program_id = (v_elig->>'program_id')::uuid, coach_id = (v_elig->>'coach_id')::uuid,
            attempts = least(attempts + 1, 1000), revision = revision + 1, updated_at = clock_timestamp(),
            trace = private.genesis_nutrition_trace_push(trace, 'RETRY', v_actor, jsonb_build_object('blockReason', v_reason))
        where id = v_job.id returning * into v_job;
      end if;
    end if;
    return jsonb_build_object('created', v_created, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- Las demás acciones operan sobre una propuesta concreta de este atleta.
  select * into v_job from private.nutrition_proposals where id = p_proposal and athlete_id = p_athlete for update;
  if v_job.id is null then raise exception 'GENESIS_PROPOSAL_NOT_FOUND'; end if;

  -- ---------------------------------------------------------------- CLARIFY_ALLERGIES (aclaración registrada antes del menú)
  if p_action = 'CLARIFY_ALLERGIES' then
    if p_expected_revision is null or p_expected_revision <> v_job.revision then
      raise exception 'GENESIS_PROPOSAL_STALE_REVISION';
    end if;
    if v_job.survey_revision is distinct from v_latest then raise exception 'GENESIS_PROPOSAL_STALE'; end if;
    if v_job.state not in ('PENDING','REVIEW_REQUIRED','BLOCKED') then raise exception 'GENESIS_PROPOSAL_STATE_INVALID'; end if;
    if p_payload is null or jsonb_typeof(p_payload->'clarifications') is distinct from 'array'
       or jsonb_array_length(p_payload->'clarifications') not between 1 and 20 then
      raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    select s.answers into v_answers from private.nutrition_survey_answers s
    where s.athlete_id = p_athlete and s.revision = v_job.survey_revision;
    v_terms := private.genesis_nutrition_unrecognized_allergies(v_answers->>'allergies');
    v_clar := v_job.allergy_clarifications;
    for v_item in select value from jsonb_array_elements(p_payload->'clarifications') loop
      if jsonb_typeof(v_item) is distinct from 'object'
         or not coalesce(v_item->>'term' = any(v_terms), false)
         or jsonb_typeof(coalesce(v_item->'allergen_tags', '[]'::jsonb)) <> 'array'
         or exists (select 1 from jsonb_array_elements_text(coalesce(v_item->'allergen_tags', '[]'::jsonb)) t
                    where t not in ('MILK','EGG','FISH','SHELLFISH','TREE_NUT','PEANUT','WHEAT','SOY','SESAME','GLUTEN'))
         or jsonb_typeof(coalesce(v_item->'avoid', 'false'::jsonb)) <> 'boolean'
         or (jsonb_array_length(coalesce(v_item->'allergen_tags', '[]'::jsonb)) = 0 and coalesce((v_item->>'avoid')::boolean, false) = false)
         or coalesce(length(btrim(v_item->>'note')), 0) not between 1 and 500 then
        raise exception 'GENESIS_PROPOSAL_CLARIFICATION_INVALID' using errcode = '22023';
      end if;
      v_clar := coalesce((select jsonb_agg(e) from jsonb_array_elements(v_clar) e where e->>'term' <> v_item->>'term'), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('term', v_item->>'term', 'allergenTags', coalesce(v_item->'allergen_tags', '[]'::jsonb),
          'avoid', coalesce((v_item->>'avoid')::boolean, false), 'note', btrim(v_item->>'note'), 'by', v_actor, 'at', clock_timestamp()));
    end loop;
    update private.nutrition_proposals
    set allergy_clarifications = v_clar, revision = revision + 1, updated_at = clock_timestamp(),
        trace = private.genesis_nutrition_trace_push(trace, 'ALLERGY_CLARIFIED', v_actor,
          jsonb_build_object('clarified', jsonb_array_length(v_clar), 'pending', cardinality(v_terms) - jsonb_array_length(v_clar)))
    where id = v_job.id returning * into v_job;
    -- Con todas aclaradas, la ficha vuelve a PENDING para que se prepare la propuesta alimentaria con la aclaración.
    if v_job.state = 'REVIEW_REQUIRED' and cardinality(private.genesis_nutrition_pending_allergies(v_job)) = 0 then
      update private.nutrition_proposals set state = 'PENDING', revision = revision + 1, updated_at = clock_timestamp()
      where id = v_job.id returning * into v_job;
    end if;
    return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access),
      'pendingAllergies', to_jsonb(private.genesis_nutrition_pending_allergies(v_job)));
  end if;

  -- ---------------------------------------------------------------- CONFIRM_ACTIVITY (actividad heredada de otra revisión)
  if p_action = 'CONFIRM_ACTIVITY' then
    if p_expected_revision is null or p_expected_revision <> v_job.revision then
      raise exception 'GENESIS_PROPOSAL_STALE_REVISION';
    end if;
    if v_job.survey_revision is distinct from v_latest then raise exception 'GENESIS_PROPOSAL_STALE'; end if;
    select s.answers into v_answers from private.nutrition_survey_answers s
    where s.athlete_id = p_athlete and s.revision = v_job.survey_revision;
    if jsonb_typeof(v_answers->'activitySource') is distinct from 'object' then
      raise exception 'GENESIS_PROPOSAL_ACTIVITY_NOT_INHERITED';
    end if;
    update private.nutrition_proposals
    set activity_confirmation = jsonb_build_object('by', v_actor, 'role', v_access, 'at', clock_timestamp(),
          'sourceRevision', v_answers->'activitySource'->'revision', 'activityLevel', v_answers->>'activityLevel'),
        revision = revision + 1, updated_at = clock_timestamp(),
        trace = private.genesis_nutrition_trace_push(trace, 'ACTIVITY_CONFIRMED', v_actor,
          jsonb_build_object('sourceRevision', v_answers->'activitySource'->'revision'))
    where id = v_job.id returning * into v_job;
    return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- ---------------------------------------------------------------- FULFILL (atómico e idempotente)
  if p_action = 'FULFILL' then
    -- Ya resuelta (otra llamada simultánea o un reintento): se devuelve la existente sin crear nada.
    if v_job.engine_status is not null and v_job.state in ('READY','REVIEW_REQUIRED','IN_REVIEW','CLOSED') then
      return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
    end if;
    if v_job.state = 'SUPERSEDED' or v_job.survey_revision is distinct from v_latest then
      raise exception 'GENESIS_PROPOSAL_STALE';
    end if;
    if v_job.state not in ('PENDING','BLOCKED') then raise exception 'GENESIS_PROPOSAL_STATE_INVALID'; end if;
    if p_expected_revision is null or p_expected_revision <> v_job.revision then
      raise exception 'GENESIS_PROPOSAL_STALE_REVISION';
    end if;
    v_elig := private.genesis_nutrition_proposal_eligibility(p_athlete);
    v_reason := v_elig->>'block_reason';
    if v_reason is not null then
      -- El bloqueo se guarda (no se lanza) para que quede visible.
      update private.nutrition_proposals
      set state = 'BLOCKED', block_reason = v_reason, revision = revision + 1, updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'BLOCKED', v_actor, jsonb_build_object('blockReason', v_reason))
      where id = v_job.id returning * into v_job;
      return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
    end if;
    if p_payload is null or exists (select 1 from jsonb_object_keys(p_payload) k where k not in
         ('engine_status','rationale','draft','precision_mode','time_zone_confirmed')) then
      raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    v_status := p_payload->>'engine_status';
    v_rationale := p_payload->'rationale';
    v_draft := p_payload->'draft';
    v_mode := coalesce(p_payload->>'precision_mode', v_job.precision_mode);
    if v_status is null or v_status not in ('READY','REVIEW_REQUIRED','PROFESSIONAL_REVIEW','INFEASIBLE')
       or v_mode not in ('OPTIMAL','BETTER','GOOD','HABITS')
       or not private.genesis_nutrition_rationale_valid(v_rationale, v_job.survey_revision, v_status) then
      raise exception 'GENESIS_PROPOSAL_RATIONALE_INVALID' using errcode = '22023';
    end if;
    v_server := private.genesis_nutrition_engine_targets(p_athlete, v_job.survey_revision);
    if v_status = 'READY' then
      if jsonb_typeof(v_draft) is distinct from 'object'
         or exists (select 1 from jsonb_object_keys(v_draft) k where k not in
           ('title','time_zone','starts_on','ends_on','target_calories_kcal','target_protein_g','target_carbs_g','target_fat_g','plan_note','meals'))
         or jsonb_typeof(v_draft->'meals') is distinct from 'array' or jsonb_array_length(v_draft->'meals') not between 1 and 60 then
        raise exception 'GENESIS_PROPOSAL_DRAFT_INVALID' using errcode = '22023';
      end if;
      if not private.genesis_nutrition_targets_match(v_draft, v_server) then
        raise exception 'GENESIS_PROPOSAL_STALE_CONTEXT';
      end if;
      if cardinality(private.genesis_nutrition_pending_allergies(v_job)) > 0 then
        raise exception 'GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED';
      end if;
      v_plan_tz := private.genesis_nutrition_plan_time_zone(p_athlete);
      if jsonb_typeof(coalesce(p_payload->'time_zone_confirmed', 'false'::jsonb)) not in ('boolean', 'null') then
        raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
      end if;
      if coalesce((p_payload->>'time_zone_confirmed')::boolean, false) = false
         and ((v_plan_tz is not null and v_draft->>'time_zone' is distinct from v_plan_tz)
              or (v_plan_tz is null and v_access <> 'OWNER')) then
        raise exception 'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED';
      end if;
      if v_plan is null then
        insert into public.athlete_nutrition_plans (athlete_id, program_id) values (p_athlete, v_program) returning id into v_plan;
      end if;
      select coalesce(max(version_number), 0) + 1 into v_number from public.athlete_nutrition_plan_versions where plan_id = v_plan;
      insert into public.athlete_nutrition_plan_versions
        (plan_id, version_number, title, time_zone, starts_on, ends_on, target_calories_kcal, target_protein_g, target_carbs_g,
         target_fat_g, plan_note, origin, source_reference, authored_by)
      values (v_plan, v_number, v_draft->>'title', v_draft->>'time_zone', (v_draft->>'starts_on')::date, (v_draft->>'ends_on')::date,
        (v_draft->>'target_calories_kcal')::numeric, (v_draft->>'target_protein_g')::numeric, (v_draft->>'target_carbs_g')::numeric,
        (v_draft->>'target_fat_g')::numeric, coalesce(v_draft->>'plan_note', ''),
        case when v_access = 'OWNER' then 'ATHLETE_PROPOSAL' else 'COACH_AUTHORED' end,
        'GENESIS_ENGINE:' || v_job.source_key, v_actor)
      returning * into v_version;
      perform private.genesis_nutrition_insert_meals(v_version.id, v_draft->'meals');
      update private.nutrition_proposals
      set state = 'READY', engine_status = v_status, version_id = v_version.id, rationale = v_rationale,
          engine_version = v_rationale->>'engineVersion', rules_version = v_rationale->>'rulesVersion', precision_mode = v_mode,
          program_id = v_program, coach_id = a.coach_id, attempts = least(attempts + 1, 1000), revision = revision + 1,
          updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'GENERATED', v_actor,
            jsonb_build_object('versionId', v_version.id, 'draftRevision', v_version.draft_revision, 'timeZone', v_draft->>'time_zone',
              'timeZoneSource', case when v_plan_tz is not null and v_draft->>'time_zone' = v_plan_tz then 'PLAN'
                when coalesce((p_payload->>'time_zone_confirmed')::boolean, false) then 'CONFIRMED' else 'ATHLETE_DEVICE' end))
      where id = v_job.id returning * into v_job;
    else
      if v_draft is not null and jsonb_typeof(v_draft) <> 'null' then
        raise exception 'GENESIS_PROPOSAL_DRAFT_INVALID' using errcode = '22023';
      end if;
      update private.nutrition_proposals
      set state = 'REVIEW_REQUIRED', engine_status = v_status, rationale = v_rationale,
          engine_version = v_rationale->>'engineVersion', rules_version = v_rationale->>'rulesVersion', precision_mode = v_mode,
          program_id = v_program, coach_id = a.coach_id, attempts = least(attempts + 1, 1000), revision = revision + 1,
          updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'REVIEW_SHEET', v_actor, jsonb_build_object('engineStatus', v_status))
      where id = v_job.id returning * into v_job;
    end if;
    return jsonb_build_object('created', true, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- ---------------------------------------------------------------- SET_PRECISION / CLOSE (revisión de la propuesta)
  if p_action in ('SET_PRECISION','CLOSE') then
    if p_expected_revision is null or p_expected_revision <> v_job.revision then
      raise exception 'GENESIS_PROPOSAL_STALE_REVISION';
    end if;
    if p_action = 'SET_PRECISION' then
      v_mode := p_payload->>'precision_mode';
      if v_mode is null or v_mode not in ('OPTIMAL','BETTER','GOOD','HABITS') then
        raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
      end if;
      if v_job.state not in ('PENDING','READY','REVIEW_REQUIRED') then raise exception 'GENESIS_PROPOSAL_STATE_INVALID'; end if;
      update private.nutrition_proposals
      set precision_mode = v_mode, revision = revision + 1, updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'PRECISION', v_actor, jsonb_build_object('precisionMode', v_mode))
      where id = v_job.id returning * into v_job;
    else
      if v_job.state not in ('REVIEW_REQUIRED','BLOCKED','PENDING') then raise exception 'GENESIS_PROPOSAL_STATE_INVALID'; end if;
      update private.nutrition_proposals
      set state = 'CLOSED', revision = revision + 1, updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'CLOSED', v_actor, '{}'::jsonb)
      where id = v_job.id returning * into v_job;
    end if;
    return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- ---------------------------------------------------------------- REGENERATE / LOCK / UNLOCK (borrador de la propuesta)
  select * into v_version from public.athlete_nutrition_plan_versions where id = v_job.version_id and plan_id = v_plan for update;
  if v_version.id is null or v_version.status <> 'DRAFT' or v_job.state <> 'READY' then
    raise exception 'GENESIS_PROPOSAL_STATE_INVALID';
  end if;
  if p_expected_revision is null or p_expected_revision <> v_version.draft_revision then
    raise exception 'GENESIS_NUTRITION_STALE_REVISION';
  end if;

  if p_action in ('LOCK','UNLOCK') then
    v_week_day := (p_payload->>'week_day')::smallint;
    v_day_type := p_payload->>'day_type';
    v_meal_number := (p_payload->>'meal_number')::integer;
    if v_week_day is null or v_day_type is null or v_meal_number is null then
      raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    if p_action = 'LOCK' then
      if not exists (select 1 from public.athlete_nutrition_meals m where m.version_id = v_version.id
          and m.week_day = v_week_day and m.day_type = v_day_type and m.meal_number = v_meal_number) then
        raise exception 'GENESIS_PROPOSAL_MEAL_NOT_FOUND';
      end if;
      insert into private.nutrition_meal_locks (version_id, week_day, day_type, meal_number, locked_by)
      values (v_version.id, v_week_day, v_day_type, v_meal_number, v_actor)
      on conflict do nothing;
    else
      delete from private.nutrition_meal_locks
      where version_id = v_version.id and week_day = v_week_day and day_type = v_day_type and meal_number = v_meal_number;
    end if;
    update private.nutrition_proposals
    set updated_at = clock_timestamp(),
        trace = private.genesis_nutrition_trace_push(trace, p_action, v_actor,
          jsonb_build_object('slot', v_week_day || ':' || v_day_type || ':' || v_meal_number))
    where id = v_job.id returning * into v_job;
    return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- REGENERATE: explícita, trazada, respeta candados (los comprueba SAVE) y valida las cifras con los datos actuales.
  if p_payload is null or exists (select 1 from jsonb_object_keys(p_payload) k where k not in ('rationale','draft','precision_mode','time_zone_confirmed')) then
    raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  v_rationale := p_payload->'rationale';
  v_draft := p_payload->'draft';
  v_mode := coalesce(p_payload->>'precision_mode', v_job.precision_mode);
  if v_job.survey_revision is distinct from v_latest then raise exception 'GENESIS_PROPOSAL_STALE'; end if;
  if v_mode not in ('OPTIMAL','BETTER','GOOD','HABITS')
     or not private.genesis_nutrition_rationale_valid(v_rationale, v_job.survey_revision, 'READY') then
    raise exception 'GENESIS_PROPOSAL_RATIONALE_INVALID' using errcode = '22023';
  end if;
  v_server := private.genesis_nutrition_engine_targets(p_athlete, v_job.survey_revision);
  if jsonb_typeof(v_draft) is distinct from 'object' or not private.genesis_nutrition_targets_match(v_draft, v_server) then
    raise exception 'GENESIS_PROPOSAL_STALE_CONTEXT';
  end if;
  if cardinality(private.genesis_nutrition_pending_allergies(v_job)) > 0 then
    raise exception 'GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED';
  end if;
  if v_draft->>'time_zone' is distinct from v_version.time_zone
     and coalesce((p_payload->>'time_zone_confirmed')::boolean, false) = false then
    raise exception 'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED';
  end if;
  perform set_config('genesis.nutrition_change_kind', 'REGENERATE', true);
  perform private.genesis_nutrition_write('SAVE', v_program, v_version.id, v_version.draft_revision, v_draft);
  perform set_config('genesis.nutrition_change_kind', '', true);
  update private.nutrition_proposals
  set rationale = v_rationale, engine_version = v_rationale->>'engineVersion', rules_version = v_rationale->>'rulesVersion',
      precision_mode = v_mode, revision = revision + 1, updated_at = clock_timestamp()
  where id = v_job.id returning * into v_job;
  return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
end;
$$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_nutrition_unrecognized_allergies(text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_pending_allergies(private.nutrition_proposals) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_plan_time_zone(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_inherit_activity() from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ comprobaciones
do $assert$
declare
  v_def text := pg_catalog.pg_get_functiondef('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)'::regprocedure);
begin
  if position('CLARIFY_ALLERGIES' in v_def) = 0 or position('GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED' in v_def) = 0
     or position('GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED' in v_def) = 0
     or position('UPDATE_ACTIVITY' in pg_catalog.pg_get_functiondef('public.genesis_nutrition_survey(uuid,text,integer,jsonb)'::regprocedure)) = 0 then
    raise exception 'GENESIS_F2_ADJUST_ASSERTION_FAILED: definitions';
  end if;
  if private.genesis_nutrition_unrecognized_allergies('Kiwi y lácteos') <> array['kiwi']
     or cardinality(private.genesis_nutrition_unrecognized_allergies('Ninguna')) <> 0
     or cardinality(private.genesis_nutrition_unrecognized_allergies('N/A')) <> 0
     or private.genesis_nutrition_unrecognized_allergies('maní, Fresa; kiwi / fresa') <> array['fresa','kiwi'] then
    raise exception 'GENESIS_F2_ADJUST_ASSERTION_FAILED: allergy parser';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_genesis_nutrition_inherit_activity' and not tgisinternal) then
    raise exception 'GENESIS_F2_ADJUST_ASSERTION_FAILED: trigger';
  end if;
  if has_function_privilege('authenticated', 'private.genesis_nutrition_unrecognized_allergies(text)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_nutrition_plan_time_zone(uuid)', 'execute')
     or has_function_privilege('anon', 'public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)', 'execute') then
    raise exception 'GENESIS_F2_ADJUST_ASSERTION_FAILED: privileges';
  end if;
end
$assert$;

commit;
