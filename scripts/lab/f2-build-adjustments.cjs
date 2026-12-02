// F2 · Genera la migración de ajustes de la revisión de cierre (y su reversión) a partir del texto EXACTO de la RPC de
// propuestas instalada por 20261202005535, aplicando cambios con anclas. Así la reversión restaura la definición instalada.
//   node scripts/lab/f2-build-adjustments.cjs <versión>
// Se ejecuta una vez al crear la migración; el resultado se versiona y no se vuelve a generar después de instalarla.
const fs = require('fs');
const path = require('path');

const version = process.argv[2];
if (!/^\d{14}$/.test(version)) throw new Error('uso: node scripts/lab/f2-build-adjustments.cjs <versión de 14 dígitos>');
const REPO = path.resolve(__dirname, '..', '..');
const m1 = fs.readFileSync(path.join(REPO, 'supabase/migrations/20261202005535_genesis_f2_nutrition_proposals.sql'), 'utf8').replace(/\r\n/g, '\n');

const block = (start) => {
  const i = m1.indexOf(start);
  if (i < 0) throw new Error(`no encontrado: ${start}`);
  const j = m1.indexOf('\n$$;\n', i);
  return m1.slice(i, j + '\n$$;\n'.length);
};
const originalRpc = block('create or replace function public.genesis_nutrition_proposal(');
const originalJson = block('create or replace function private.genesis_nutrition_proposal_json(');

let rpc = originalRpc;
const rep = (a, b) => {
  const n = rpc.split(a).length - 1;
  if (n !== 1) throw new Error(`ancla ${n} veces: ${a.slice(0, 80)}`);
  rpc = rpc.replace(a, () => b);
};
rep(`  if p_action is null or p_action not in ('READ','PREPARE','FULFILL','REGENERATE','LOCK','UNLOCK','SET_PRECISION','CLOSE') then`,
  `  if p_action is null or p_action not in ('READ','PREPARE','FULFILL','REGENERATE','LOCK','UNLOCK','SET_PRECISION','CLOSE',
      'CLARIFY_ALLERGIES','CONFIRM_ACTIVITY') then`);
rep(`  v_created boolean := false;\nbegin`,
  `  v_created boolean := false;
  v_plan_tz text;
  v_terms text[];
  v_clar jsonb;
  v_item jsonb;
  v_answers jsonb;
begin`);
rep(`  if p_action in ('PREPARE','REGENERATE','LOCK','UNLOCK','SET_PRECISION','CLOSE') and v_access not in ('EDITOR','ADMIN') then`,
  `  if p_action in ('PREPARE','REGENERATE','LOCK','UNLOCK','SET_PRECISION','CLOSE','CLARIFY_ALLERGIES') and v_access not in ('EDITOR','ADMIN') then`);
rep(`  if p_action = 'FULFILL' and v_access not in ('OWNER','EDITOR','ADMIN') then`,
  `  if p_action in ('FULFILL','CONFIRM_ACTIVITY') and v_access not in ('OWNER','EDITOR','ADMIN') then`);
// READ: zona del plan y alergias pendientes de aclarar (calculadas en el servidor) para la propuesta leída.
rep(`      'latestSurveyRevision', v_latest,
      'access', v_access,`,
  `      'latestSurveyRevision', v_latest,
      'access', v_access,
      'planTimeZone', private.genesis_nutrition_plan_time_zone(p_athlete),
      'pendingAllergies', to_jsonb(private.genesis_nutrition_pending_allergies(v_job)),`);
// Acciones nuevas sobre una propuesta concreta: aclarar alergias y confirmar la actividad heredada.
rep(`  -- ---------------------------------------------------------------- FULFILL (atómico e idempotente)`,
  `  -- ---------------------------------------------------------------- CLARIFY_ALLERGIES (aclaración registrada antes del menú)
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

  -- ---------------------------------------------------------------- FULFILL (atómico e idempotente)`);
rep(`         ('engine_status','rationale','draft','precision_mode')) then`,
  `         ('engine_status','rationale','draft','precision_mode','time_zone_confirmed')) then`);
// FULFILL con menú: alergias aclaradas y zona horaria del plan (o confirmada de forma explícita).
rep(`      if v_plan is null then
        insert into public.athlete_nutrition_plans (athlete_id, program_id) values (p_athlete, v_program) returning id into v_plan;
      end if;`,
  `      if cardinality(private.genesis_nutrition_pending_allergies(v_job)) > 0 then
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
      end if;`);
rep(`            jsonb_build_object('versionId', v_version.id, 'draftRevision', v_version.draft_revision))`,
  `            jsonb_build_object('versionId', v_version.id, 'draftRevision', v_version.draft_revision, 'timeZone', v_draft->>'time_zone',
              'timeZoneSource', case when v_plan_tz is not null and v_draft->>'time_zone' = v_plan_tz then 'PLAN'
                when coalesce((p_payload->>'time_zone_confirmed')::boolean, false) then 'CONFIRMED' else 'ATHLETE_DEVICE' end))`);
rep(`  if p_payload is null or exists (select 1 from jsonb_object_keys(p_payload) k where k not in ('rationale','draft','precision_mode')) then`,
  `  if p_payload is null or exists (select 1 from jsonb_object_keys(p_payload) k where k not in ('rationale','draft','precision_mode','time_zone_confirmed')) then`);
rep(`  perform set_config('genesis.nutrition_change_kind', 'REGENERATE', true);`,
  `  if cardinality(private.genesis_nutrition_pending_allergies(v_job)) > 0 then
    raise exception 'GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED';
  end if;
  if v_draft->>'time_zone' is distinct from v_version.time_zone
     and coalesce((p_payload->>'time_zone_confirmed')::boolean, false) = false then
    raise exception 'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED';
  end if;
  perform set_config('genesis.nutrition_change_kind', 'REGENERATE', true);`);

let json = originalJson;
const repJ = (a, b) => { if (json.split(a).length !== 2) throw new Error(`json: ${a}`); json = json.replace(a, () => b); };
repJ(`      'updatedAt', p_job.updated_at, 'access', p_access)
    else jsonb_build_object(`,
  `      'updatedAt', p_job.updated_at, 'access', p_access, 'allergyClarifications', p_job.allergy_clarifications,
      'activityConfirmation', p_job.activity_confirmation)
    else jsonb_build_object(`);
repJ(`      'access', p_access,
      'version', (`,
  `      'access', p_access, 'allergyClarifications', p_job.allergy_clarifications, 'activityConfirmation', p_job.activity_confirmation,
      'version', (`);

const header = fs.readFileSync(path.join(REPO, 'scripts/lab/f2-adjustments-head.sql'), 'utf8').replace(/\r\n/g, '\n');
const tail = fs.readFileSync(path.join(REPO, 'scripts/lab/f2-adjustments-tail.sql'), 'utf8').replace(/\r\n/g, '\n');
const migration = header.replace('-- @@JSON@@', () => json.trimEnd()).replace('-- @@RPC@@', () => rpc.trimEnd()) + tail;
fs.writeFileSync(path.join(REPO, `supabase/migrations/${version}_genesis_f2_nutrition_review_adjustments.sql`), migration);

const revertHead = fs.readFileSync(path.join(REPO, 'scripts/lab/f2-adjustments-revert.sql'), 'utf8').replace(/\r\n/g, '\n');
const revert = revertHead.replace('-- @@JSON@@', () => originalJson.trimEnd()).replace('-- @@RPC@@', () => originalRpc.trimEnd());
fs.writeFileSync(path.join(REPO, `supabase/rollbacks/${version}_genesis_f2_nutrition_review_adjustments.revert.sql`), revert);
console.log(`ok ${version}`);
