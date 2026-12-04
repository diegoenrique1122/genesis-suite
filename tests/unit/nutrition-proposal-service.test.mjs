// F2 · Cliente de la propuesta automática y de la programación: fechas por zona, cuerpo para el servidor, candados,
// selección programada, acciones visibles y generación idempotente (con un cliente simulado).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLocks, createNutritionProposalService, localDatePlus, lockKeys, proposalPayload, recoverPendingProposal, resolveProposalTimeZone,
} from '../../src/services/nutritionProposalService.js';
import { describeNutritionError, describeSelection, nutritionErrorCode, scheduleActions } from '../../src/services/nutritionPlanService.js';

const NOW = new Date('2026-12-02T10:30:00Z'); // 05:30 en Bogotá (2 dic) y 23:30 en Auckland (2 dic)
const catalog = [
  { sourceCode: 'P', name: 'Pollo', description: '', aliases: ['pollo'], category: 'PROTEIN', allergens: [], defaultGrams: 120, basisGrams: 100, calories: 165, protein: 31, carbs: 0, fat: 3.6, preparationState: 'COOKED' },
  { sourceCode: 'C', name: 'Arroz', description: '', aliases: ['arroz'], category: 'CARBOHYDRATE', allergens: [], defaultGrams: 150, basisGrams: 100, calories: 130, protein: 2.7, carbs: 28, fat: 0.3, preparationState: 'COOKED' },
];
const survey = (goal = 'MUSCLE_GAIN') => ({
  pending: false,
  latest: { revision: 4, answeredAt: '2026-12-02T10:00:00Z', answers: { goal: 'Ganar', foods: 'pollo, arroz', allergies: 'Ninguna', avoid: '', schedule: '', meals: '4', activityLevel: 'HIGH', trainingSessions: '5' } },
  profile: { age: 28, weight: 78, height: 180, gender: 'Masculino', goal },
});

test('fecha local por zona horaria: mañana se calcula en la zona del plan, no en UTC', () => {
  assert.equal(localDatePlus('America/Bogota', 0, NOW), '2026-12-02');
  assert.equal(localDatePlus('Pacific/Auckland', 0, new Date('2026-12-02T11:30:00Z')), '2026-12-03');
  assert.equal(localDatePlus('America/Bogota', 1, NOW), '2026-12-03');
  assert.equal(localDatePlus('America/Bogota', 30, NOW), '2027-01-01');
  assert.equal(localDatePlus('Zona/Inexistente', 0, NOW), '2026-12-02', 'una zona inválida no rompe: usa la fecha UTC');
});

test('cuerpo para el servidor: borrador con 7 × 4 comidas numeradas por día, zona y mañana local; sin cifras no hay borrador', () => {
  const { result, payload } = proposalPayload({ survey: survey(), profile: survey().profile, catalog, timeZone: 'America/Bogota', now: NOW });
  assert.equal(result.status, 'READY');
  assert.equal(payload.engine_status, 'READY');
  assert.equal(payload.draft.meals.length, 28);
  assert.equal(payload.draft.time_zone, 'America/Bogota');
  assert.equal(payload.draft.starts_on, '2026-12-03');
  assert.deepEqual(payload.draft.meals.filter((m) => m.week_day === 3).map((m) => m.meal_number), [1, 2, 3, 4]);
  assert.equal(payload.rationale.source.surveyRevision, 4);
  assert.deepEqual(payload.rationale.supplements.suggestions, []);
  assert.ok(!('cyclePhase' in payload.rationale.inputs), 'el rationale solo lleva las entradas del motor');
  const review = proposalPayload({ survey: survey('Recomposición'), profile: survey('Recomposición').profile, catalog, timeZone: 'America/Bogota', now: NOW });
  assert.equal(review.payload.engine_status, 'REVIEW_REQUIRED');
  assert.equal(review.payload.draft, null);
});

test('candados guardados → comidas fijadas del formulario por clave estable', () => {
  const form = { meals: [{ weekDay: 1, dayType: 'EVERY_DAY' }, { weekDay: 1, dayType: 'EVERY_DAY' }, { weekDay: 2, dayType: 'EVERY_DAY' }] };
  const locks = [{ weekDay: 1, dayType: 'EVERY_DAY', mealNumber: 2 }];
  assert.deepEqual(applyLocks(form, locks).meals.map((m) => m.locked), [false, true, false]);
  assert.deepEqual(lockKeys(locks), ['1:EVERY_DAY:2']);
});

test('selección: una programada cuya fecha llegó cuenta como vigente; una futura no cambia la vigente', () => {
  const plan = { active_version_id: 'a' };
  assert.deepEqual(describeSelection({ plan, effective: { state: 'EFFECTIVE', selected_version_id: 'b', selected_from_schedule: true } }).selectedId, 'b');
  assert.equal(describeSelection({ plan: { active_version_id: null }, effective: { state: 'EFFECTIVE', selected_version_id: 'b', selected_from_schedule: true } }).kind, 'EFFECTIVE');
  assert.equal(describeSelection({ plan, effective: { state: 'EFFECTIVE', selected_version_id: 'a' } }).kind, 'EFFECTIVE');
  assert.equal(describeSelection({ plan, effective: { state: 'EFFECTIVE', selected_version_id: 'a' } }).selectedId, 'a');
  assert.equal(describeSelection({ plan, effective: { state: 'EFFECTIVE', selected_version_id: 'z' } }).kind, 'UNKNOWN');
});

test('acciones de programación: programar solo aprobadas futuras; cancelar la programada; repetir aprobadas', () => {
  const program = { status: 'ACTIVE', ends_at: '2027-01-01T00:00:00Z' };
  const plan = { active_version_id: 'a' };
  const at = (version) => scheduleActions({ version, plan, program, canManage: true, scheduledIds: ['s'], now: NOW, today: '2026-12-02' });
  assert.deepEqual(at({ id: 'f', status: 'APPROVED', starts_on: '2026-12-05', time_zone: 'UTC' }), ['SCHEDULE', 'REPEAT']);
  assert.deepEqual(at({ id: 'h', status: 'APPROVED', starts_on: '2026-12-02', time_zone: 'UTC' }), ['REPEAT']);
  assert.deepEqual(at({ id: 's', status: 'APPROVED', starts_on: '2026-12-09', time_zone: 'UTC' }), ['UNSCHEDULE', 'REPEAT']);
  assert.deepEqual(at({ id: 'a', status: 'APPROVED', starts_on: '2026-12-01', time_zone: 'UTC' }), ['REPEAT']);
  assert.deepEqual(at({ id: 'd', status: 'DRAFT', starts_on: '2026-12-09' }), []);
  assert.deepEqual(scheduleActions({ version: { id: 'f', status: 'APPROVED', starts_on: '2026-12-05' }, plan, program, canManage: false, now: NOW }), []);
});

test('errores de la propuesta: código reconocido, mensaje propio y sin texto crudo del servidor', () => {
  assert.equal(nutritionErrorCode({ message: 'GENESIS_PROPOSAL_STALE_CONTEXT' }), 'GENESIS_PROPOSAL_STALE_CONTEXT');
  const locked = describeNutritionError({ message: 'GENESIS_NUTRITION_MEAL_LOCKED', details: '1:EVERY_DAY:1' });
  assert.equal(locked.refresh, true);
  assert.doesNotMatch(locked.message, /GENESIS_|EVERY_DAY/);
});

function fakeClient(responses) {
  const calls = [];
  return {
    calls,
    rpc: async (name, params) => {
      calls.push({ name, params });
      const next = responses[params?.p_action ?? name];
      return typeof next === 'function' ? next(params) : next;
    },
  };
}

test('generación: con la propuesta PENDING de la revisión vigente envía FULFILL una vez con la revisión esperada', async () => {
  const pending = { id: 'job-1', state: 'PENDING', surveyRevision: 4, revision: 2 };
  const client = fakeClient({
    READ: { data: { proposal: pending }, error: null },
    FULFILL: (params) => ({ data: { created: true, proposal: { ...pending, state: 'READY', revision: 3, engine: params.p_payload.engine_status } }, error: null }),
  });
  const service = createNutritionProposalService(client);
  const result = await service.generate({ athleteId: 'ath', survey: survey(), catalog, deviceTimeZone: 'America/Bogota', now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.data.proposal.state, 'READY');
  const fulfill = client.calls.find((c) => c.params.p_action === 'FULFILL');
  assert.deepEqual([fulfill.params.p_proposal, fulfill.params.p_expected_revision, fulfill.params.p_athlete], ['job-1', 2, 'ath']);
  assert.equal(fulfill.params.p_payload.draft.meals.length, 28);
});

test('generación: si ya está resuelta, es de otra revisión o no hay propuesta, no envía nada', async () => {
  for (const proposal of [{ id: 'j', state: 'READY', surveyRevision: 4, revision: 3 }, { id: 'j', state: 'PENDING', surveyRevision: 3, revision: 1 }, null]) {
    const client = fakeClient({ READ: { data: { proposal }, error: null } });
    const result = await createNutritionProposalService(client).generate({ athleteId: 'ath', survey: survey(), catalog, deviceTimeZone: 'UTC', now: NOW });
    assert.equal(result.ok, true);
    assert.equal(client.calls.some((c) => c.params.p_action === 'FULFILL'), false);
  }
});

test('regenerar, fijar y programar envían la revisión esperada correcta', async () => {
  const client = fakeClient({ REGENERATE: { data: {}, error: null }, LOCK: { data: {}, error: null }, genesis_schedule_nutrition_version: { data: {}, error: null }, genesis_repeat_nutrition_week: { data: {}, error: null }, genesis_unschedule_nutrition_version: { data: {}, error: null } });
  const service = createNutritionProposalService(client);
  const job = { id: 'job', revision: 9 };
  await service.regenerate('ath', job, 5, { rationale: {}, draft: { meals: [] }, precision_mode: 'OPTIMAL' });
  await service.lock('ath', job, 5, { weekDay: 3, dayType: 'EVERY_DAY', mealNumber: 2 }, true);
  await service.schedule({ programId: 'p', versionId: null, plan: { selection_revision: 7 } });
  await service.repeatWeek({ programId: 'p', version: { id: 'v' }, startsOn: '2026-12-09', endsOn: '', plan: { selection_revision: 8 } });
  assert.equal(client.calls[0].params.p_expected_revision, 5, 'REGENERATE usa la revisión del borrador');
  assert.deepEqual(client.calls[1].params.p_payload, { week_day: 3, day_type: 'EVERY_DAY', meal_number: 2 });
  assert.deepEqual(client.calls[2].params, { p_program_id: 'p', p_version_id: null, p_expected_selection_revision: 7 });
  assert.deepEqual(client.calls[3].params, { p_program_id: 'p', p_source_version_id: 'v', p_starts_on: '2026-12-09', p_ends_on: null, p_expected_selection_revision: 8 });
  await service.unschedule({ programId: 'p', version: { id: 'v' }, plan: { selection_revision: 9 } });
  assert.deepEqual(client.calls[4], { name: 'genesis_unschedule_nutrition_version', params: { p_program_id: 'p', p_version_id: 'v', p_expected_selection_revision: 9 } });
});

test('tras aprobar una reevaluación o un cambio de objetivo: el coach prepara con la zona del plan que informa el servidor', async () => {
  const { generateAfterRevision } = await import('../../src/services/nutritionProposalService.js');
  const calls = [];
  const query = (data) => {
    const q = { select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q, maybeSingle: () => q, then: (resolve) => resolve({ data, error: null }) };
    return q;
  };
  const client = {
    from: (table) => (table === 'athlete_nutrition_plans' ? query([{ id: 'plan' }]) : query({ time_zone: 'America/Lima' })),
    rpc: async (name, params) => {
      calls.push({ name, params });
      if (name === 'genesis_nutrition_survey') return { data: survey(), error: null };
      if (name === 'genesis_nutrition_food_catalog') return { data: catalog, error: null };
      if (params.p_action === 'READ') return { data: { proposal: { id: 'job', state: 'PENDING', surveyRevision: 4, revision: 1 }, planTimeZone: 'America/Lima' }, error: null };
      return { data: { created: true, proposal: { id: 'job', state: 'READY' } }, error: null };
    },
  };
  const proposal = await generateAfterRevision(client, 'ath', { now: NOW });
  assert.equal(proposal.state, 'READY');
  const fulfill = calls.find((c) => c.params?.p_action === 'FULFILL');
  assert.equal(fulfill.params.p_payload.draft.time_zone, 'America/Lima');
  assert.equal(fulfill.params.p_payload.time_zone_confirmed, undefined, 'la zona del plan no necesita confirmación');
  assert.deepEqual(fulfill.params.p_payload.rationale.source.timeZone, { value: 'America/Lima', source: 'PLAN' });
  assert.equal(await generateAfterRevision({ rpc: async () => { throw new Error('red'); } }, 'ath'), null, 'un fallo no rompe la aprobación');
});

test('zona horaria: la del plan; si falta, el atleta usa la de su dispositivo y el coach debe confirmarla (nunca la suya en silencio)', () => {
  assert.deepEqual(resolveProposalTimeZone({ planTimeZone: 'America/Lima', actor: 'COACH', deviceTimeZone: 'Europe/Madrid' }), { timeZone: 'America/Lima', source: 'PLAN', confirmed: false });
  assert.deepEqual(resolveProposalTimeZone({ planTimeZone: 'America/Lima', actor: 'ATHLETE', deviceTimeZone: 'Europe/Madrid' }), { timeZone: 'America/Lima', source: 'PLAN', confirmed: false });
  assert.deepEqual(resolveProposalTimeZone({ planTimeZone: null, actor: 'ATHLETE', deviceTimeZone: 'America/Bogota' }), { timeZone: 'America/Bogota', source: 'ATHLETE_DEVICE', confirmed: false });
  assert.equal(resolveProposalTimeZone({ planTimeZone: null, actor: 'COACH', deviceTimeZone: 'Europe/Madrid' }), null);
  assert.deepEqual(resolveProposalTimeZone({ planTimeZone: null, actor: 'COACH', confirmedTimeZone: 'America/Quito', deviceTimeZone: 'Europe/Madrid' }), { timeZone: 'America/Quito', source: 'CONFIRMED', confirmed: true });
});

test('generación del coach sin zona del plan: no envía nada hasta confirmar; confirmada, la envía marcada y trazada', async () => {
  const pending = { id: 'job', state: 'PENDING', surveyRevision: 4, revision: 2 };
  const client = fakeClient({ READ: { data: { proposal: pending, planTimeZone: null }, error: null }, FULFILL: { data: { created: true, proposal: { ...pending, state: 'READY' } }, error: null } });
  const service = createNutritionProposalService(client);
  const blocked = await service.generate({ athleteId: 'ath', survey: survey(), catalog, actor: 'COACH', deviceTimeZone: 'Europe/Madrid', now: NOW });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.needsTimeZone, true);
  assert.equal(blocked.code, 'GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED');
  assert.equal(client.calls.some((c) => c.params.p_action === 'FULFILL'), false);
  const confirmed = await service.generate({ athleteId: 'ath', survey: survey(), catalog, actor: 'COACH', confirmedTimeZone: 'America/Quito', deviceTimeZone: 'Europe/Madrid', now: NOW });
  assert.equal(confirmed.ok, true);
  const fulfill = client.calls.find((c) => c.params.p_action === 'FULFILL');
  assert.equal(fulfill.params.p_payload.time_zone_confirmed, true);
  assert.equal(fulfill.params.p_payload.draft.time_zone, 'America/Quito');
  assert.deepEqual(fulfill.params.p_payload.rationale.source.timeZone, { value: 'America/Quito', source: 'CONFIRMED' });
});

test('generación del atleta sin plan: usa su dispositivo, sin marca de confirmación', async () => {
  const pending = { id: 'job', state: 'PENDING', surveyRevision: 4, revision: 2 };
  const client = fakeClient({ READ: { data: { proposal: pending, planTimeZone: null }, error: null }, FULFILL: { data: { created: true, proposal: { ...pending, state: 'READY' } }, error: null } });
  await createNutritionProposalService(client).generate({ athleteId: 'ath', survey: survey(), catalog, deviceTimeZone: 'America/Bogota', now: NOW });
  const fulfill = client.calls.find((c) => c.params.p_action === 'FULFILL');
  assert.equal(fulfill.params.p_payload.draft.time_zone, 'America/Bogota');
  assert.equal('time_zone_confirmed' in fulfill.params.p_payload, false);
  assert.equal(fulfill.params.p_payload.rationale.source.timeZone.source, 'ATHLETE_DEVICE');
});

test('alergia no reconocida: sin aclaración se envía la ficha sin menú; con la aclaración registrada en el servidor, el menú', async () => {
  const kiwi = survey();
  kiwi.latest.answers.allergies = 'Kiwi';
  const pending = { id: 'job', state: 'PENDING', surveyRevision: 4, revision: 2 };
  const run = async (allergyClarifications) => {
    const client = fakeClient({ READ: { data: { proposal: { ...pending, allergyClarifications }, planTimeZone: 'America/Lima' }, error: null }, FULFILL: { data: { created: true, proposal: pending }, error: null } });
    await createNutritionProposalService(client).generate({ athleteId: 'ath', survey: kiwi, catalog, now: NOW });
    return client.calls.find((c) => c.params.p_action === 'FULFILL').params.p_payload;
  };
  const sheet = await run([]);
  assert.equal(sheet.engine_status, 'REVIEW_REQUIRED');
  assert.equal(sheet.draft, null);
  const menu = await run([{ term: 'kiwi', allergenTags: [], avoid: true, note: 'Evitar kiwi' }]);
  assert.equal(menu.engine_status, 'READY');
  assert.equal(menu.draft.meals.length, 28);
  assert.equal(menu.rationale.restrictions.clarifiedAllergyCount, 1);
});

test('aclarar alergias, confirmar actividad y cambiar solo la actividad: cuerpos y revisiones esperadas', async () => {
  const client = fakeClient({ CLARIFY_ALLERGIES: { data: {}, error: null }, CONFIRM_ACTIVITY: { data: {}, error: null }, UPDATE_ACTIVITY: { data: {}, error: null } });
  const service = createNutritionProposalService(client);
  const job = { id: 'job', revision: 6 };
  await service.clarifyAllergies('ath', job, [{ term: 'kiwi', allergenTags: ['MILK'], avoid: false, note: 'Lácteos ocultos' }]);
  await service.confirmActivity('ath', job);
  await service.updateActivity('ath', 9, { activityLevel: 'LIGHT', trainingSessions: 2 });
  assert.deepEqual([client.calls[0].params.p_proposal, client.calls[0].params.p_expected_revision], ['job', 6]);
  assert.deepEqual(client.calls[0].params.p_payload, { clarifications: [{ term: 'kiwi', allergen_tags: ['MILK'], avoid: false, note: 'Lácteos ocultos' }] });
  assert.deepEqual([client.calls[1].params.p_action, client.calls[1].params.p_expected_revision, client.calls[1].params.p_payload], ['CONFIRM_ACTIVITY', 6, null]);
  assert.deepEqual(client.calls[2], { name: 'genesis_nutrition_survey', params: { p_athlete: 'ath', p_action: 'UPDATE_ACTIVITY', p_revision: 9, p_answers: { activityLevel: 'LIGHT', trainingSessions: '2' } } });
});

test('datos que faltan (EVAL.5): COMPLETE_MISSING envía solo esos campos, conserva el código del servidor y es compatible tras una reversión', async () => {
  const saved = { revision: 4, pending: false, latest: { revision: 4 } };
  const ok = fakeClient({ COMPLETE_MISSING: { data: saved, error: null } });
  const result = await createNutritionProposalService(ok).completeMissing('ath', 3, { activityLevel: 'LIGHT', trainingSessions: '2' });
  assert.deepEqual(result, { ok: true, data: saved });
  assert.deepEqual(ok.calls, [{ name: 'genesis_nutrition_survey', params: { p_athlete: 'ath', p_action: 'COMPLETE_MISSING', p_revision: 3, p_answers: { activityLevel: 'LIGHT', trainingSessions: '2' } } }]);
  // El código del servidor llega a la interfaz (mensaje accionable), nunca el texto crudo.
  for (const code of ['NUTRITION_SURVEY_STALE', 'NUTRITION_SURVEY_NOTHING_MISSING', 'NUTRITION_SURVEY_INVALID', 'NUTRITION_SURVEY_GOAL_CHANGE_OPEN']) {
    const failing = fakeClient({ COMPLETE_MISSING: { data: null, error: { message: code, details: 'detalle interno' } } });
    assert.deepEqual(await createNutritionProposalService(failing).completeMissing('ath', 3, { meals: '4' }), { ok: false, code });
    assert.equal(failing.calls.length, 1, `${code}: sin reintentos`);
  }
  assert.deepEqual(await createNutritionProposalService({ rpc: async () => { throw new Error('red'); } }).completeMissing('ath', 3, { meals: '4' }), { ok: false, code: null });
  // Servidor sin la acción (EVAL.5 revertida) y solo falta la actividad: la acción anterior guarda lo mismo.
  const reverted = fakeClient({ COMPLETE_MISSING: { data: null, error: { message: 'NUTRITION_SURVEY_INVALID_ACTION' } }, UPDATE_ACTIVITY: { data: saved, error: null } });
  assert.deepEqual(await createNutritionProposalService(reverted).completeMissing('ath', 3, { activityLevel: 'HIGH' }, { previous: { trainingSessions: '5' } }), { ok: true, data: saved });
  assert.deepEqual(reverted.calls[1].params, { p_athlete: 'ath', p_action: 'UPDATE_ACTIVITY', p_revision: 3, p_answers: { activityLevel: 'HIGH', trainingSessions: '5' } });
  // …pero otros datos que faltan no tienen equivalente anterior: no se envían por otra vía.
  const revertedFoods = fakeClient({ COMPLETE_MISSING: { data: null, error: { message: 'NUTRITION_SURVEY_INVALID_ACTION' } } });
  assert.deepEqual(await createNutritionProposalService(revertedFoods).completeMissing('ath', 3, { foods: 'avena' }), { ok: false, code: 'NUTRITION_SURVEY_INVALID_ACTION' });
  assert.equal(revertedFoods.calls.length, 1);
});

test('recuperación al volver a abrir la app: solo una propuesta PENDING de la revisión vigente; si no, solo lectura', async () => {
  const build = (proposal, latest = 4) => {
    const calls = [];
    return {
      calls,
      rpc: async (name, params) => {
        calls.push({ name, action: params?.p_action });
        if (name === 'genesis_nutrition_survey') return { data: survey(), error: null };
        if (name === 'genesis_nutrition_food_catalog') return { data: catalog, error: null };
        if (params.p_action === 'READ') return { data: { proposal, latestSurveyRevision: latest, planTimeZone: 'America/Lima' }, error: null };
        return { data: { created: true, proposal: { ...proposal, state: 'READY' } }, error: null };
      },
    };
  };
  const pendingClient = build({ id: 'job', state: 'PENDING', surveyRevision: 4, revision: 1 });
  const recovered = await recoverPendingProposal(pendingClient, 'ath', { now: NOW });
  assert.deepEqual([recovered.attempted, recovered.ok, recovered.proposal.state], [true, true, 'READY']);
  assert.equal(pendingClient.calls.filter((c) => c.action === 'FULFILL').length, 1);
  for (const proposal of [{ id: 'j', state: 'READY', surveyRevision: 4, revision: 3 }, { id: 'j', state: 'PENDING', surveyRevision: 3, revision: 1 }, null]) {
    const client = build(proposal);
    const result = await recoverPendingProposal(client, 'ath', { now: NOW });
    assert.equal(result.attempted, false);
    assert.deepEqual(client.calls.map((c) => c.name), ['genesis_nutrition_proposal'], 'solo una lectura');
  }
  assert.deepEqual(await recoverPendingProposal({ rpc: async () => { throw new Error('red'); } }, 'ath'), { attempted: false, proposal: null });
});
