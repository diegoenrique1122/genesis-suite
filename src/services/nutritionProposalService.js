// F2 · Propuesta automática de El Arquitecto: cliente de public.genesis_nutrition_proposal y de la programación de versiones.
// El cálculo lo hace el motor puro (src/utils/nutritionProposal.js) en el navegador de quien envía la encuesta o de quien pulsa
// «Preparar / Reintentar»; el servidor valida origen, permisos, estado, revisión vigente y cifras antes de persistir nada.
import { buildWeeklyProposal } from '../utils/nutritionProposal.js';
import { legacyFoodPreferences } from '../utils/legacyFoodPreferences.js';
import { formMealSlots, slotKey } from '../utils/nutritionSlots.js';
import { describeNutritionError, draftFormToPayload } from './nutritionPlanService.js';

export const PROPOSAL_STATE_LABELS = Object.freeze({
  PENDING: 'Pendiente de preparar',
  READY: 'Borrador listo para revisar',
  REVIEW_REQUIRED: 'Ficha de revisión (sin cifras)',
  BLOCKED: 'Bloqueada',
  SUPERSEDED: 'Reemplazada por una revisión más nueva',
  IN_REVIEW: 'Enviada a revisión',
  CLOSED: 'Cerrada',
});
export const BLOCK_REASON_LABELS = Object.freeze({
  NO_COACH: 'El atleta no tiene un coach asignado.',
  COACH_READ_ONLY: 'El plan del coach (Ignición) solo permite consultar la nutrición.',
  ASSIGNMENT_MISMATCH: 'El programa y la asignación del coach no coinciden.',
  NO_NUTRITION_PROGRAM: 'El atleta no tiene un programa con nutrición.',
  PROGRAM_NOT_WRITABLE: 'El programa no admite cambios ahora (debe estar programado o activo y vigente).',
});
export const ENGINE_STATUS_LABELS = Object.freeze({
  READY: 'Cifras calculadas',
  REVIEW_REQUIRED: 'Faltan datos o el objetivo es ambiguo: sin cifras',
  PROFESSIONAL_REVIEW: 'Requiere revisión profesional: sin cifras',
  INFEASIBLE: 'Reparto de macronutrientes inviable: sin cifras',
});
export const MISSING_LABELS = Object.freeze({
  age: 'edad', weight: 'peso', height: 'estatura', sex: 'sexo', activityLevel: 'nivel de actividad', goal: 'objetivo vigente',
  mealsPerDay: 'comidas al día', foods: 'alimentos compatibles', survey: 'encuesta',
});

// Fecha local (YYYY-MM-DD) en una zona horaria, desplazada en días. Sin dependencias: Intl da la fecha local exacta.
export function localDatePlus(timeZone, days = 0, now = new Date()) {
  let local;
  try {
    local = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    local = now.toISOString().slice(0, 10);
  }
  const [y, m, d] = local.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function browserTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; }
}

// Resultado del motor → cuerpo de FULFILL/REGENERATE. Sin cifras (form nulo) no hay borrador.
export function proposalPayload({ survey, profile, catalog = [], foodGroups = [], precisionMode, timeZone, now = new Date(), baseForm = null, lockedSlots = [] }) {
  const result = buildWeeklyProposal({
    survey, profile, catalog, foodGroups, precisionMode, timeZone, startsOn: localDatePlus(timeZone, 1, now), now, baseForm, lockedSlots,
  });
  const draft = result.form ? draftFormToPayload(result.form) : null;
  const payload = { engine_status: result.status, rationale: result.rationale, draft };
  if (precisionMode) payload.precision_mode = precisionMode;
  return { result, payload };
}

// Comidas fijadas del formulario a partir de los candados guardados (clave estable).
export function applyLocks(form, locks = []) {
  if (!form) return form;
  const keys = new Set(locks.map((l) => slotKey({ weekDay: l.weekDay, dayType: l.dayType, mealNumber: l.mealNumber })));
  const slots = formMealSlots(form.meals);
  return { ...form, meals: form.meals.map((meal, i) => ({ ...meal, locked: keys.has(slotKey(slots[i])) })) };
}
export const lockKeys = (locks = []) => locks.map((l) => slotKey({ weekDay: l.weekDay, dayType: l.dayType, mealNumber: l.mealNumber }));

// Tras una aprobación del coach que inserta una revisión de la encuesta (reevaluación o cambio de objetivo), su navegador
// prepara la propuesta igual que el del atleta al responder. Zona horaria: la de la última versión del plan del atleta (la
// del dispositivo del coach solo si no hay ninguna). Si falla, la tarea sigue PENDING y se puede preparar desde la ficha.
export async function generateAfterRevision(client, athleteId, { now = new Date() } = {}) {
  try {
    const survey = await client.rpc('genesis_nutrition_survey', { p_athlete: athleteId });
    if (survey.error || !survey.data?.latest) return null;
    const catalog = await client.rpc('genesis_nutrition_food_catalog', { p_query: null });
    let timeZone = browserTimeZone() || 'UTC';
    const plans = await client.from('athlete_nutrition_plans').select('id').eq('athlete_id', athleteId);
    if (!plans.error && plans.data?.length) {
      const latest = await client.from('athlete_nutrition_plan_versions').select('time_zone').in('plan_id', plans.data.map((p) => p.id))
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (!latest.error && latest.data?.time_zone) timeZone = latest.data.time_zone;
    }
    const result = await createNutritionProposalService(client).generate({
      athleteId, survey: survey.data, catalog: catalog.error ? [] : catalog.data ?? [],
      foodGroups: legacyFoodPreferences(survey.data.legacyPreferences), timeZone, now,
    });
    return result.ok ? result.data?.proposal ?? null : null;
  } catch {
    return null;
  }
}

export function createNutritionProposalService(client) {
  const fail = (error) => ({ ok: false, ...describeNutritionError(error) });
  const call = async (action, athleteId, { proposalId = null, revision = null, payload = null } = {}) => {
    try {
      const { data, error } = await client.rpc('genesis_nutrition_proposal', {
        p_action: action, p_athlete: athleteId, p_proposal: proposalId, p_expected_revision: revision, p_payload: payload,
      });
      return error ? fail(error) : { ok: true, data };
    } catch (error) {
      return fail(error);
    }
  };
  const rpc = async (name, params) => {
    try {
      const { data, error } = await client.rpc(name, params);
      return error ? fail(error) : { ok: true, data };
    } catch (error) {
      return fail(error);
    }
  };

  const read = (athleteId, versionId = null) => call('READ', athleteId, { payload: versionId ? { version_id: versionId } : null });
  const prepare = (athleteId, revision = null) => call('PREPARE', athleteId, { revision });
  const fulfill = (athleteId, proposal, payload) => call('FULFILL', athleteId, { proposalId: proposal.id, revision: proposal.revision, payload });
  const regenerate = (athleteId, proposal, draftRevision, payload) => call('REGENERATE', athleteId, {
    proposalId: proposal.id, revision: draftRevision, payload: { rationale: payload.rationale, draft: payload.draft, precision_mode: payload.precision_mode },
  });
  const lock = (athleteId, proposal, draftRevision, slot, locked) => call(locked ? 'LOCK' : 'UNLOCK', athleteId, {
    proposalId: proposal.id, revision: draftRevision, payload: { week_day: slot.weekDay, day_type: slot.dayType, meal_number: slot.mealNumber },
  });
  const setPrecision = (athleteId, proposal, mode) => call('SET_PRECISION', athleteId, { proposalId: proposal.id, revision: proposal.revision, payload: { precision_mode: mode } });
  const close = (athleteId, proposal) => call('CLOSE', athleteId, { proposalId: proposal.id, revision: proposal.revision });

  // Calcula y persiste la propuesta de la revisión vigente si está pendiente. Idempotente: si otra sesión ya la resolvió, el
  // servidor devuelve la existente (created=false). Nunca reintenta en bucle.
  async function generate({ athleteId, survey, catalog, foodGroups = [], timeZone = browserTimeZone(), now = new Date(), proposal = null }) {
    let current = proposal;
    if (!current) {
      const loaded = await read(athleteId);
      if (!loaded.ok) return loaded;
      current = loaded.data?.proposal ?? null;
    }
    if (!current || current.surveyRevision !== survey?.latest?.revision || !['PENDING', 'BLOCKED'].includes(current.state)) {
      return { ok: true, data: { created: false, proposal: current } };
    }
    const { payload } = proposalPayload({ survey, profile: survey?.profile || {}, catalog, foodGroups, precisionMode: current.precisionMode, timeZone, now });
    return fulfill(athleteId, current, payload);
  }

  const schedule = ({ programId, versionId, plan }) => rpc('genesis_schedule_nutrition_version', {
    p_program_id: programId, p_version_id: versionId, p_expected_selection_revision: plan.selection_revision,
  });
  const repeatWeek = ({ programId, version, startsOn, endsOn, plan }) => rpc('genesis_repeat_nutrition_week', {
    p_program_id: programId, p_source_version_id: version.id, p_starts_on: startsOn, p_ends_on: endsOn || null,
    p_expected_selection_revision: plan.selection_revision,
  });

  const unschedule = ({ programId, version, plan }) => rpc('genesis_unschedule_nutrition_version', {
    p_program_id: programId, p_version_id: version.id, p_expected_selection_revision: plan.selection_revision,
  });

  return { read, prepare, fulfill, regenerate, lock, setPrecision, close, generate, schedule, unschedule, repeatWeek };
}
