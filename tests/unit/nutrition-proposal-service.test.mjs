// F2 · Cliente de la propuesta automática y de la programación: fechas por zona, cuerpo para el servidor, candados,
// selección programada, acciones visibles y generación idempotente (con un cliente simulado).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLocks, createNutritionProposalService, localDatePlus, lockKeys, proposalPayload,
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
  const result = await service.generate({ athleteId: 'ath', survey: survey(), catalog, timeZone: 'America/Bogota', now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.data.proposal.state, 'READY');
  const fulfill = client.calls.find((c) => c.params.p_action === 'FULFILL');
  assert.deepEqual([fulfill.params.p_proposal, fulfill.params.p_expected_revision, fulfill.params.p_athlete], ['job-1', 2, 'ath']);
  assert.equal(fulfill.params.p_payload.draft.meals.length, 28);
});

test('generación: si ya está resuelta, es de otra revisión o no hay propuesta, no envía nada', async () => {
  for (const proposal of [{ id: 'j', state: 'READY', surveyRevision: 4, revision: 3 }, { id: 'j', state: 'PENDING', surveyRevision: 3, revision: 1 }, null]) {
    const client = fakeClient({ READ: { data: { proposal }, error: null } });
    const result = await createNutritionProposalService(client).generate({ athleteId: 'ath', survey: survey(), catalog, timeZone: 'UTC', now: NOW });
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

test('tras aprobar una reevaluación o un cambio de objetivo: se prepara la propuesta con la zona de la última versión', async () => {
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
      if (params.p_action === 'READ') return { data: { proposal: { id: 'job', state: 'PENDING', surveyRevision: 4, revision: 1 } }, error: null };
      return { data: { created: true, proposal: { id: 'job', state: 'READY' } }, error: null };
    },
  };
  const proposal = await generateAfterRevision(client, 'ath', { now: NOW });
  assert.equal(proposal.state, 'READY');
  const fulfill = calls.find((c) => c.params?.p_action === 'FULFILL');
  assert.equal(fulfill.params.p_payload.draft.time_zone, 'America/Lima');
  assert.equal(await generateAfterRevision({ rpc: async () => { throw new Error('red'); } }, 'ath'), null, 'un fallo no rompe la aprobación');
});
