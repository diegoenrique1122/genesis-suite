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
  allergyClarification: 'aclaración de alergias no reconocidas', trainingSessions: 'sesiones por semana',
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
export function proposalPayload({ survey, profile, catalog = [], foodGroups = [], precisionMode, timeZone, timeZoneSource = null, now = new Date(), baseForm = null, lockedSlots = [], clarifications = [] }) {
  const result = buildWeeklyProposal({
    survey, profile, catalog, foodGroups, precisionMode, timeZone, timeZoneSource, startsOn: localDatePlus(timeZone, 1, now), now, baseForm, lockedSlots, clarifications,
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

// Zona horaria de la propuesta (ajuste de la revisión de cierre): la del plan del atleta si existe (la informa el servidor);
// si no, la del dispositivo del ATLETA cuando es él quien la prepara; el coach debe confirmarla de forma explícita. Nunca se usa
// en silencio la del dispositivo del coach.
export function resolveProposalTimeZone({ planTimeZone = null, actor = 'ATHLETE', confirmedTimeZone = null, deviceTimeZone = browserTimeZone() }) {
  if (confirmedTimeZone) return { timeZone: confirmedTimeZone, source: 'CONFIRMED', confirmed: true };
  if (planTimeZone) return { timeZone: planTimeZone, source: 'PLAN', confirmed: false };
  if (actor === 'ATHLETE' && deviceTimeZone) return { timeZone: deviceTimeZone, source: 'ATHLETE_DEVICE', confirmed: false };
  return null;
}

// Tras una aprobación del coach que inserta una revisión de la encuesta (reevaluación o cambio de objetivo), su navegador
// prepara la propuesta igual que el del atleta al responder, con la zona del plan. Si el atleta no tiene plan (no hay zona que
// usar sin confirmación) o algo falla, la tarea sigue PENDING y la ficha pide confirmar la zona para prepararla.
export async function generateAfterRevision(client, athleteId, { now = new Date() } = {}) {
  try {
    const survey = await client.rpc('genesis_nutrition_survey', { p_athlete: athleteId });
    if (survey.error || !survey.data?.latest) return null;
    const catalog = await client.rpc('genesis_nutrition_food_catalog', { p_query: null });
    const result = await createNutritionProposalService(client).generate({
      athleteId, survey: survey.data, catalog: catalog.error ? [] : catalog.data ?? [],
      foodGroups: legacyFoodPreferences(survey.data.legacyPreferences), actor: 'COACH', now,
    });
    return result.ok ? result.data?.proposal ?? null : null;
  } catch {
    return null;
  }
}

// Recuperación tras una interrupción (ajuste 1 de la revisión de cierre): si la encuesta se guardó pero la app se cerró antes de
// completar FULFILL, la propuesta de la revisión vigente queda PENDING en el servidor. Al volver a abrir la app (portal del
// atleta o El Arquitecto), su navegador la prepara una vez. Solo lectura si no hay nada pendiente; nunca reintenta en bucle;
// el servidor descarta los duplicados (created=false) y no toca un borrador ya creado ni sus ediciones.
export async function recoverPendingProposal(client, athleteId, { now = new Date(), deviceTimeZone = browserTimeZone() } = {}) {
  try {
    const service = createNutritionProposalService(client);
    const loaded = await service.read(athleteId);
    const current = loaded.ok ? loaded.data?.proposal ?? null : null;
    if (!current || current.state !== 'PENDING' || current.surveyRevision !== loaded.data?.latestSurveyRevision) {
      return { attempted: false, proposal: current };
    }
    const survey = await client.rpc('genesis_nutrition_survey', { p_athlete: athleteId });
    if (survey.error || !survey.data?.latest || survey.data.pending) return { attempted: false, proposal: current };
    const catalog = await client.rpc('genesis_nutrition_food_catalog', { p_query: null });
    const result = await service.generate({
      athleteId, survey: survey.data, catalog: catalog.error ? [] : catalog.data ?? [],
      foodGroups: legacyFoodPreferences(survey.data.legacyPreferences), actor: 'ATHLETE', now, deviceTimeZone,
    });
    return { attempted: true, ok: result.ok, proposal: result.ok ? result.data?.proposal ?? current : current };
  } catch {
    return { attempted: false, proposal: null };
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
  // servidor devuelve la existente (created=false). Nunca reintenta en bucle. Lee siempre el estado del servidor (propuesta,
  // zona del plan y aclaraciones registradas) antes de calcular.
  async function generate({ athleteId, survey, catalog, foodGroups = [], actor = 'ATHLETE', confirmedTimeZone = null, now = new Date(), deviceTimeZone = browserTimeZone() }) {
    const loaded = await read(athleteId);
    if (!loaded.ok) return loaded;
    const current = loaded.data?.proposal ?? null;
    if (!current || current.surveyRevision !== survey?.latest?.revision || !['PENDING', 'BLOCKED'].includes(current.state)) {
      return { ok: true, data: { created: false, proposal: current } };
    }
    const zone = resolveProposalTimeZone({ planTimeZone: loaded.data?.planTimeZone ?? null, actor, confirmedTimeZone, deviceTimeZone });
    if (!zone) {
      return { ok: false, code: 'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED', refresh: false, needsTimeZone: true,
        message: describeNutritionError({ message: 'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED' }).message, proposal: current };
    }
    const { payload } = proposalPayload({ survey, profile: survey?.profile || {}, catalog, foodGroups, precisionMode: current.precisionMode,
      timeZone: zone.timeZone, timeZoneSource: zone.source, now, clarifications: current.allergyClarifications ?? [] });
    if (zone.confirmed) payload.time_zone_confirmed = true;
    return fulfill(athleteId, current, payload);
  }

  // Aclaración de alergias no reconocidas (coach). Cada una: término, alérgenos y/o evitar, y nota obligatoria.
  const clarifyAllergies = (athleteId, proposal, clarifications) => call('CLARIFY_ALLERGIES', athleteId, {
    proposalId: proposal.id, revision: proposal.revision,
    payload: { clarifications: clarifications.map((c) => ({ term: c.term, allergen_tags: c.allergenTags ?? [], avoid: Boolean(c.avoid), note: c.note })) },
  });
  // Confirmación de la actividad heredada de otra revisión (atleta o coach).
  const confirmActivity = (athleteId, proposal) => call('CONFIRM_ACTIVITY', athleteId, { proposalId: proposal.id, revision: proposal.revision });
  // El atleta confirma o cambia solo su actividad: nueva revisión de la encuesta con el resto de respuestas.
  const updateActivity = (athleteId, revision, { activityLevel, trainingSessions }) => rpc('genesis_nutrition_survey', {
    p_athlete: athleteId, p_action: 'UPDATE_ACTIVITY', p_revision: revision, p_answers: { activityLevel, trainingSessions: String(trainingSessions) },
  });
  // EVAL.5 · El atleta aporta SOLO los datos que el cuestionario vigente necesita y su última respuesta no tiene: nueva revisión
  // con las demás respuestas intactas (origen MISSING_UPDATE). Conserva el código del servidor (NUTRITION_SURVEY_*) para que la
  // interfaz muestre un mensaje accionable. Compatibilidad: si el servidor aún no tiene la acción (reversión de EVAL.5) y solo
  // falta la actividad, usa la acción anterior de F2 (UPDATE_ACTIVITY), que guarda lo mismo.
  const surveyCall = async (params) => {
    try {
      const { data, error } = await client.rpc('genesis_nutrition_survey', params);
      if (!error) return { ok: true, data };
      const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
      return { ok: false, code: text.match(/NUTRITION_SURVEY_[A-Z_]+/)?.[0] ?? null };
    } catch {
      return { ok: false, code: null };
    }
  };
  async function completeMissing(athleteId, revision, fields, { previous = null } = {}) {
    const answers = { ...fields };
    const result = await surveyCall({ p_athlete: athleteId, p_action: 'COMPLETE_MISSING', p_revision: revision, p_answers: answers });
    const keys = Object.keys(answers);
    if (!result.ok && result.code === 'NUTRITION_SURVEY_INVALID_ACTION' && keys.length > 0 && keys.every((key) => ['activityLevel', 'trainingSessions'].includes(key))) {
      return surveyCall({ p_athlete: athleteId, p_action: 'UPDATE_ACTIVITY', p_revision: revision, p_answers: {
        activityLevel: answers.activityLevel ?? previous?.activityLevel ?? '', trainingSessions: String(answers.trainingSessions ?? previous?.trainingSessions ?? ''),
      } });
    }
    return result;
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

  return { read, prepare, fulfill, regenerate, lock, setPrecision, close, generate, schedule, unschedule, repeatWeek, clarifyAllergies, confirmActivity, updateActivity, completeMissing };
}
