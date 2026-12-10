// F7.6 · Procesador de borradores (función Edge genesis-program-drafts) con un cliente RPC simulado, y copia del motor.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createNutritionProposalService, proposalPayload } from '../../src/services/nutritionProposalService.js';
import { legacyFoodPreferences } from '../../src/utils/legacyFoodPreferences.js';
import { buildTrainingDraft } from '../../src/utils/trainingDraftEngine.js';
import {
  nutritionFulfillPayload, parseProcessorRequest, ProcessorError, runProgramDrafts, trainingResult,
} from '../../supabase/functions/genesis-program-drafts/processor.js';
import { engineDiff } from '../../tools/engine-sync.mjs';

const NOW = '2026-12-09T10:30:00.000Z';
const catalog = [
  { sourceCode: 'P', name: 'Pollo', description: '', aliases: ['pollo'], category: 'PROTEIN', allergens: [], defaultGrams: 120, basisGrams: 100, calories: 165, protein: 31, carbs: 0, fat: 3.6, preparationState: 'COOKED' },
  { sourceCode: 'C', name: 'Arroz', description: '', aliases: ['arroz'], category: 'CARBOHYDRATE', allergens: [], defaultGrams: 150, basisGrams: 100, calories: 130, protein: 2.7, carbs: 28, fat: 0.3, preparationState: 'COOKED' },
];
const survey = {
  pending: false,
  latest: { revision: 2, answeredAt: '2026-12-09T10:00:00Z', answers: { goal: 'Ganar', foods: 'pollo, arroz', allergies: 'Ninguna', avoid: '', schedule: '', meals: '3', activityLevel: 'MODERATE', trainingSessions: '4' } },
  profile: { age: 31, weight: 74, height: 178, gender: 'Masculino', goal: 'MUSCLE_GAIN' },
  legacyPreferences: null,
};
const nutritionContext = (zone = { timeZone: 'America/Bogota', source: 'ATHLETE_DEVICE', confirmed: false }) => ({
  ok: true, service: 'NUTRITION', taskId: 't-n', now: NOW,
  proposal: { id: 'p-1', revision: 3, state: 'PENDING', surveyRevision: 2, precisionMode: 'GOOD', allergyClarifications: [] },
  survey, catalog, zone,
});
const trainingContext = {
  ok: true, service: 'TRAINING', taskId: 't-t', sourceKey: 'TRAINING:x', now: NOW,
  inputs: { goal: 'FAT_LOSS', injuries: null, age: 35, training: { experience: 'BEGINNER', daysPerWeek: '3', sessionMinutes: '45', equipment: 'mancuernas' } },
};

// Servidor simulado: una cola de tareas; registra cada llamada.
function fakeServer({ tasks = [], contexts = {}, commits = {}, enabled = true, failOn = null } = {}) {
  const calls = [];
  const queue = [...tasks];
  const rpc = async (name, args) => {
    calls.push({ name, ...args });
    if (failOn && failOn(name, args)) return { data: null, error: { message: 'GENESIS_SIMULATED_ERROR' } };
    const { p_action: action, p_payload: payload } = args;
    if (action === 'CLAIM') return { data: { ok: true, enabled, batchSize: 8, tasks: enabled && queue.length ? [queue.shift()] : [] }, error: null };
    if (action === 'CONTEXT') return { data: contexts[payload.taskId], error: null };
    if (action === 'FAIL') return { data: { ok: true, taskId: payload.taskId, state: 'RETRY', attempts: 1, lastError: payload.code }, error: null };
    return { data: commits[payload.taskId] ?? { ok: true, taskId: payload.taskId, state: 'DONE', outcome: 'READY' }, error: null };
  };
  return { rpc, calls };
}

test('copia del motor para la función Edge: idéntica a src/ (sin archivos de más ni de menos)', () => {
  const { files, problems } = engineDiff();
  assert.deepEqual(problems, []);
  assert.ok(files.includes('utils/nutritionProposal.js') && files.includes('utils/trainingDraftEngine.js'));
});

test('petición: solo {} o {limit: 1..20}', () => {
  assert.deepEqual(parseProcessorRequest({}), { limit: null });
  assert.deepEqual(parseProcessorRequest({ limit: 3 }), { limit: 3 });
  for (const bad of [null, [], { limit: 0 }, { limit: 21 }, { limit: '2' }, { other: 1 }]) {
    assert.throws(() => parseProcessorRequest(bad), ProcessorError);
  }
});

test('paridad nutrición: el cuerpo de FULFILL es el mismo que calcula el navegador con las mismas entradas', async () => {
  const fromProcessor = nutritionFulfillPayload(nutritionContext());
  const { payload } = proposalPayload({ survey, profile: survey.profile, catalog, foodGroups: legacyFoodPreferences(null),
    precisionMode: 'GOOD', timeZone: 'America/Bogota', timeZoneSource: 'ATHLETE_DEVICE', now: new Date(NOW), clarifications: [] });
  assert.deepEqual(fromProcessor, payload);
  assert.equal(fromProcessor.engine_status, 'READY');
  assert.equal(fromProcessor.draft.starts_on, '2026-12-10', 'mañana en la zona del atleta');
  assert.equal(fromProcessor.time_zone_confirmed, undefined);
  // Mismo cuerpo que la ruta del navegador (generate) con un cliente simulado que devuelve el estado del servidor.
  const sent = [];
  const client = { rpc: async (name, args) => {
    if (args.p_action === 'READ') return { data: { proposal: { id: 'p-1', revision: 3, state: 'PENDING', surveyRevision: 2, precisionMode: 'GOOD', allergyClarifications: [] }, planTimeZone: null }, error: null };
    sent.push(args.p_payload);
    return { data: { created: true }, error: null };
  } };
  await createNutritionProposalService(client).generate({ athleteId: 'a', survey, catalog, actor: 'ATHLETE', now: new Date(NOW), deviceTimeZone: 'America/Bogota' });
  assert.deepEqual(sent[0], fromProcessor);
  // Zona confirmada por el coach (o calendario del coach): se declara confirmada, como en la ficha.
  assert.equal(nutritionFulfillPayload(nutritionContext({ timeZone: 'Europe/Madrid', source: 'CONFIRMED', confirmed: true })).time_zone_confirmed, true);
});

test('paridad entrenamiento: el resultado entregado es el del motor de src/', () => {
  const r = trainingResult(trainingContext);
  const direct = buildTrainingDraft({ inputs: trainingContext.inputs, now: NOW });
  assert.deepEqual(r, { status: direct.status, plan: direct.plan, rationale: direct.rationale, engineVersion: direct.engineVersion, rulesVersion: direct.rulesVersion });
});

test('pasada: reclama de una en una, entrega el resultado y solo usa la puerta del procesador', async () => {
  const server = fakeServer({
    tasks: [{ taskId: 't-n', leaseId: 'l-n', service: 'NUTRITION', attempt: 1 }, { taskId: 't-t', leaseId: 'l-t', service: 'TRAINING', attempt: 1 }],
    contexts: { 't-n': nutritionContext(), 't-t': trainingContext },
    commits: { 't-t': { ok: true, taskId: 't-t', state: 'DONE', outcome: 'READY' } },
  });
  const result = await runProgramDrafts({ rpc: server.rpc });
  assert.deepEqual(result.outcomes, { READY: 2 });
  assert.equal(result.claimed, 2);
  assert.ok(server.calls.every((c) => c.name === 'genesis_program_draft_worker'));
  const actions = server.calls.map((c) => c.p_action);
  assert.deepEqual(actions, ['CLAIM', 'CONTEXT', 'COMMIT_NUTRITION', 'CLAIM', 'CONTEXT', 'COMMIT_TRAINING', 'CLAIM']);
  assert.ok(server.calls.filter((c) => c.p_action === 'CLAIM').every((c) => c.p_payload.limit === 1));
  const nutrition = server.calls.find((c) => c.p_action === 'COMMIT_NUTRITION').p_payload;
  assert.equal(nutrition.leaseId, 'l-n');
  assert.equal(nutrition.proposalRevision, 3);
  assert.deepEqual(nutrition.fulfill, nutritionFulfillPayload(nutritionContext()));
  const training = server.calls.find((c) => c.p_action === 'COMMIT_TRAINING').p_payload;
  assert.equal(training.leaseId, 'l-t');
  assert.equal(training.result.status, 'READY');
  assert.equal(JSON.stringify(result).includes('t-n'), false, 'la respuesta no lleva identificadores');
});

test('desactivado: no reclama nada; tareas cerradas por el servidor o arriendo perdido se cuentan sin calcular', async () => {
  const off = fakeServer({ enabled: false, tasks: [{ taskId: 'x', leaseId: 'y' }] });
  const r0 = await runProgramDrafts({ rpc: off.rpc });
  assert.equal(r0.enabled, false);
  assert.equal(r0.claimed, 0);
  const server = fakeServer({
    tasks: [{ taskId: 'a', leaseId: 'la' }, { taskId: 'b', leaseId: 'lb' }, { taskId: 'c', leaseId: 'lc' }],
    contexts: {
      a: { ok: true, taskId: 'a', state: 'DONE', outcome: 'NEEDS_DATA', reason: 'TIME_ZONE', skip: true },
      b: { ok: false, code: 'LEASE_LOST' },
      c: { ok: true, taskId: 'c', state: 'SUPERSEDED', reason: 'NEW_REVISION', skip: true },
    },
  });
  const r = await runProgramDrafts({ rpc: server.rpc });
  assert.deepEqual(r.outcomes, { NEEDS_DATA: 1, LEASE_LOST: 1, SUPERSEDED: 1 });
  assert.ok(!server.calls.some((c) => String(c.p_action).startsWith('COMMIT')));
});

test('fallos: error del motor → FAIL ENGINE_ERROR; error del servidor → se cuenta y se intenta FAIL; presupuesto y límite', async () => {
  const broken = fakeServer({ tasks: [{ taskId: 'n', leaseId: 'ln' }], contexts: { n: { ...nutritionContext(), survey: null, zone: null } } });
  const r1 = await runProgramDrafts({ rpc: broken.rpc });
  assert.deepEqual(r1.outcomes, { RETRY: 1 });
  assert.equal(broken.calls.find((c) => c.p_action === 'FAIL').p_payload.code, 'ENGINE_ERROR');

  const flaky = fakeServer({ tasks: [{ taskId: 't-t', leaseId: 'l' }], contexts: { 't-t': trainingContext },
    failOn: (name, args) => args.p_action === 'COMMIT_TRAINING' });
  const r2 = await runProgramDrafts({ rpc: flaky.rpc });
  assert.equal(r2.errors, 1);
  assert.deepEqual(r2.outcomes, { GENESIS_SIMULATED_ERROR: 1 });
  assert.equal(flaky.calls.at(-2).p_action, 'FAIL');

  const many = fakeServer({ tasks: Array.from({ length: 5 }, (_, i) => ({ taskId: `t-t`, leaseId: `l${i}` })), contexts: { 't-t': trainingContext } });
  assert.equal((await runProgramDrafts({ rpc: many.rpc }, { limit: 2 })).claimed, 2);
  let t = 0;
  const slow = fakeServer({ tasks: Array.from({ length: 5 }, (_, i) => ({ taskId: 't-t', leaseId: `s${i}` })), contexts: { 't-t': trainingContext } });
  const r3 = await runProgramDrafts({ rpc: slow.rpc, clock: () => (t += 10000) }, { budgetMs: 25000 });
  assert.ok(r3.claimed < 5, 'se detiene al agotar el presupuesto');
});
