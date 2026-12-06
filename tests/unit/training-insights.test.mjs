// F5 · Lectura de entrenamiento del coach: cliente del RPC (con un cliente simulado), validación del formulario de referencias,
// presentación sin recalcular ni completar ausentes y tarjetas F5 de la bandeja (sin diagnóstico ni déficit «demostrado»).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TrainingInsightsError, createTrainingInsightsService, parseReferenceForm, toTrainingInsightsError, trainingInsightsErrorMessage,
} from '../../src/services/trainingInsightsService.js';
import {
  MUSCLE_GROUP_CODES, e1rmIn, energySummary, insightsExportSheets, muscleGroupName, recentPainSignals, referenceForScope,
  referenceStatusLabel, trendStatusLabel,
} from '../../src/utils/trainingInsights.js';
import { describeTriageCard } from '../../src/utils/coachTriage.js';

const ATH = '11111111-1111-4111-8111-111111111111';
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const REQ = '33333333-3333-4333-8333-333333333333';

function fakeClient(response) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (response instanceof Error) throw response;
      return typeof response === 'function' ? response(name, args) : response;
    },
  };
}

test('READ y SET/CLEAR envían exactamente el contrato del servidor', async () => {
  const client = fakeClient({ data: { ok: true }, error: null });
  const service = createTrainingInsightsService(client);
  await service.read(ATH);
  assert.deepEqual(client.calls[0], { name: 'genesis_training_insights', args: { p_action: 'READ', p_payload: { athlete_id: ATH } } });

  await service.saveReference({ action: 'SET_REFERENCE', requestId: REQ, scope: 'ATHLETE', athleteId: ATH, muscleGroup: 'CHEST',
    expectedRevision: 2, values: { mev: 8, mrv: 16 } });
  assert.deepEqual(client.calls[1].args, { p_action: 'SET_REFERENCE', p_payload: { request_id: REQ, scope: 'ATHLETE', muscle_group: 'CHEST',
    expected_revision: 2, athlete_id: ATH, mv: null, mev: 8, mrv: 16 } }, 'un valor no indicado viaja como null, nunca como 0');

  await service.saveReference({ action: 'CLEAR_REFERENCE', requestId: REQ, scope: 'COACH_DEFAULT', athleteId: ATH, muscleGroup: 'BACK',
    expectedRevision: 0, values: { mv: 1 } });
  assert.deepEqual(client.calls[2].args.p_payload, { request_id: REQ, scope: 'COACH_DEFAULT', muscle_group: 'BACK', expected_revision: 0 },
    'CLEAR no lleva valores y el ámbito general no lleva atleta (el servidor rechazaría ambos)');

  assert.throws(() => service.read(''), (error) => error.code === 'GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID');
  assert.throws(() => service.saveReference({ action: 'DROP', requestId: REQ }), (error) => error.code === 'GENESIS_TRAINING_INSIGHTS_ACTION_INVALID');
  assert.throws(() => service.saveReference({ action: 'SET_REFERENCE', requestId: '' }), (error) => error.code === 'GENESIS_TRAINING_INSIGHTS_REQUEST_ID_REQUIRED');
});

test('CONFLICT y UNCHANGED llegan como datos; los errores se traducen sin mostrar texto crudo', async () => {
  const conflict = { ok: false, status: 'CONFLICT', current_revision: 4 };
  assert.deepEqual(await createTrainingInsightsService(fakeClient({ data: conflict, error: null })).saveReference({
    action: 'SET_REFERENCE', requestId: REQ, scope: 'ATHLETE', athleteId: ATH, muscleGroup: 'CHEST', expectedRevision: 3, values: { mv: 4 } }), conflict);

  const denied = fakeClient({ data: null, error: { message: 'GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED', code: '42501' } });
  await assert.rejects(createTrainingInsightsService(denied).read(ATH), (error) => error.code === 'GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED' && !error.retryable);
  const missing = fakeClient({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.genesis_training_insights' } });
  await assert.rejects(createTrainingInsightsService(missing).read(ATH), (error) => error.code === 'UNAVAILABLE', 'servidor sin F5.2: sin respaldo en el navegador');
  await assert.rejects(createTrainingInsightsService(fakeClient(new TypeError('Failed to fetch'))).read(ATH), (error) => error.code === 'NETWORK' && error.retryable);
  await assert.rejects(createTrainingInsightsService(fakeClient({ data: null, error: null })).read(ATH), (error) => error.code === 'UNKNOWN');
  assert.equal(toTrainingInsightsError({ message: 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INCOHERENT' }).code, 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INCOHERENT');
  assert.equal(toTrainingInsightsError({ message: 'syntax error at or near "select"' }).code, 'UNKNOWN');
  assert.ok(new TrainingInsightsError('X') instanceof Error);

  const codes = ['AUTH_REQUIRED', 'ACCESS_DENIED', 'PAYLOAD_INVALID', 'ACTION_INVALID', 'PLAN_REQUIRED', 'REQUEST_ID_REQUIRED',
    'REFERENCE_INVALID', 'REFERENCE_INCOHERENT', 'REQUEST_REUSED'].map((code) => `GENESIS_TRAINING_INSIGHTS_${code}`);
  for (const code of [...codes, 'UNAVAILABLE', 'NETWORK', 'UNKNOWN']) {
    const es = trainingInsightsErrorMessage(code, 'es');
    const en = trainingInsightsErrorMessage(code, 'en');
    assert.ok(es && en && es !== en, `${code}: mensaje en ES y EN`);
    assert.doesNotMatch(es + en, /GENESIS_|PGRST|42501/, `${code}: sin códigos internos`);
  }
  assert.equal(trainingInsightsErrorMessage('OTRO', 'es'), trainingInsightsErrorMessage('UNKNOWN', 'es'));
});

test('formulario de referencias: enteros 0–100, al menos uno, MV ≤ MEV ≤ MRV; vacío es «sin valor», nunca 0', () => {
  assert.deepEqual(parseReferenceForm({ mv: '', mev: ' 8 ', mrv: '16' }), { ok: true, values: { mv: null, mev: 8, mrv: 16 } });
  assert.deepEqual(parseReferenceForm({ mv: '0', mev: '', mrv: '' }), { ok: true, values: { mv: 0, mev: null, mrv: null } }, 'el 0 explícito sí es un valor');
  assert.deepEqual(parseReferenceForm({ mv: '100', mev: '100', mrv: '100' }).ok, true);
  for (const bad of [{}, { mv: '', mev: '', mrv: '' }, { mv: '101' }, { mv: '1.5' }, { mv: '-1' }, { mv: 'diez' }, { mv: '1e2' }]) {
    assert.deepEqual(parseReferenceForm(bad), { ok: false, code: 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID' }, JSON.stringify(bad));
  }
  for (const bad of [{ mv: '10', mev: '5' }, { mev: '20', mrv: '10' }, { mv: '12', mrv: '11' }]) {
    assert.deepEqual(parseReferenceForm(bad), { ok: false, code: 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INCOHERENT' }, JSON.stringify(bad));
  }
});

const INSIGHTS = {
  ok: true, athlete_id: ATH, server_time: '2026-12-04T15:00:00Z', rules_version: 'f5-insights-1',
  classification_version: 'f5-muscle-groups-1', catalog_version: 'f5-catalog-1',
  params: { pain_card_days: 14, e1rm: { min_reps: 2, max_reps: 10, rir_min: 0, rir_max: 2 } },
  window: { today: '2026-12-04', current_week: '2026-11-30', from_week: '2026-10-12', weeks: 8, sessions: 5, sessions_without_detail: 1 },
  energy: { goal: 'FAT_LOSS', plan_kcal: 2100, maintenance_kcal: null, planned_balance_kcal: null, intake: 'UNKNOWN', safeguard: true,
    safeguard_reason: 'FAT_LOSS_GOAL', status: 'PARTIAL' },
  references: [
    { group: 'CHEST', effective: { scope: 'COACH_DEFAULT', mv: 4, mev: 8, mrv: 16, revision: 1 },
      athlete: { revision: 3, mv: null, mev: null, mrv: null, cleared: true }, coach_default: { revision: 1, mv: 4, mev: 8, mrv: 16, cleared: false } },
    { group: 'BACK', effective: null, athlete: null, coach_default: null },
  ],
  volume: [{ week_start: '2026-11-30', group: 'CHEST', rir_0_4: 18, rir_5: 1, rir_gt_5: 0, unrecorded: 2, total: 21 }],
  patterns: [],
  reference_status: [
    { week_start: '2026-11-30', is_current: true, group: 'CHEST', rir_0_4: 18, unrecorded: 2, incomplete: true, mv: 4, mev: 8, mrv: 16,
      reference_id: 'r', reference_scope: 'COACH_DEFAULT', reference_revision: 1, status: 'ABOVE_MRV' },
  ],
  trends: [{ identity: 'exercise-press-de-banca', name: 'Press de Banca', name_en: 'Bench Press', status: 'DECLINING', reason: null,
    occurrences: 4, values_kg: [100.3, null, 90], observations: [], limitations: ['E1RM_IS_AN_ESTIMATE'] }],
  not_comparable: [],
  pain_signals: [
    { session_id: 'a', local_date: '2026-12-01', completed_at: '2026-11-20T15:00:00Z', items: [] },
    { session_id: 'b', local_date: '2026-11-19', completed_at: '2026-11-19T14:59:59Z', items: [] },
  ],
};

test('referencias: la revisión esperada es la de la última fila del ámbito, también si se retiró', () => {
  assert.deepEqual(referenceForScope(INSIGHTS, 'CHEST', 'ATHLETE').revision, 3);
  assert.equal(referenceForScope(INSIGHTS, 'CHEST', 'ATHLETE').active, null, 'retirada: sin valores vigentes');
  assert.deepEqual(referenceForScope(INSIGHTS, 'CHEST', 'COACH_DEFAULT').active, { mv: 4, mev: 8, mrv: 16, setAt: null });
  assert.deepEqual(referenceForScope(INSIGHTS, 'BACK', 'ATHLETE'), { revision: 0, active: null, effective: null });
  assert.equal(MUSCLE_GROUP_CODES.length, 13);
  assert.equal(muscleGroupName('CHEST', 'en'), 'Chest');
  assert.equal(muscleGroupName('UNCLASSIFIED'), 'Sin clasificar');
  assert.equal(referenceStatusLabel('NO_REFERENCE'), 'Sin referencia configurada');
  assert.equal(trendStatusLabel('DECLINING'), 'Tendencia de rendimiento a la baja');
});

test('energía: consumo real siempre desconocido; balance solo con ambas cifras; salvaguarda sin déficit demostrado', () => {
  const summary = energySummary(INSIGHTS.energy, 'es');
  const text = summary.lines.map((line) => line.join(': ')).join(' | ');
  assert.match(text, /Consumo real: Desconocido/);
  assert.match(text, /Balance planificado: No calculable/);
  assert.equal(summary.safeguard, true);
  assert.equal(summary.safeguardReason, 'FAT_LOSS_GOAL');
  assert.match(energySummary(null, 'en').status, /UNKNOWN/);
  assert.match(energySummary({ ...INSIGHTS.energy, maintenance_kcal: 2400, planned_balance_kcal: -300 }, 'en').lines[3][1], /-300 kcal/);
});

test('e1RM y exportaciones: conversión explícita, ausentes como ausentes (nunca 0)', () => {
  assert.equal(e1rmIn(100, 'kg'), 100);
  assert.equal(e1rmIn(100, 'lb'), 220.5);
  assert.equal(e1rmIn(null, 'lb'), null);
  assert.equal(e1rmIn(Number.NaN), null);
  const sheets = insightsExportSheets(INSIGHTS, 'es', { unit: 'lb' });
  assert.deepEqual(sheets.map(([name]) => name), ['Volumen', 'Patrones', 'Referencias', 'Tendencias', 'No comparables', 'Dolor']);
  const [, trendHeadings, trendRows] = sheets[3];
  assert.ok(trendHeadings.includes('e1RM A (lb)'));
  assert.deepEqual(trendRows[0].cells.slice(3, 6), [221.1, null, 198.4]);
  const [, , refRows] = sheets[2];
  assert.equal(refRows[0].cells.at(-1), 'Sí', 'comparación incompleta marcada');
  assert.deepEqual(insightsExportSheets(null), []);
});

test('dolor reciente: misma regla que la tarjeta (completed_at ≥ hora del servidor − 14 días)', () => {
  assert.deepEqual(recentPainSignals(INSIGHTS).map((signal) => signal.session_id), ['a']);
  assert.deepEqual(recentPainSignals({ ...INSIGHTS, server_time: null }), []);
});

const card = (category, kind, evidence) => ({ key: `${category.toLowerCase()}:${ATH}`, state: 'OPEN', category, kind, evidence,
  athlete: { id: ATH, name: 'Atleta QA' } });

test('tarjetas F5: título concreto, sin UUID, sin diagnóstico y con la salvaguarda como información', () => {
  const energy = { safeguard: true, safeguard_reason: 'PLANNED_DEFICIT' };
  const cases = [
    card('PERFORMANCE_TREND', 'DECLINING', { name: 'Press de Banca', name_en: 'Bench Press', values_kg: [100, 95, 90],
      observations: [{ local_date: '2026-11-17' }, { local_date: '2026-11-24' }, { local_date: '2026-12-01' }] }),
    card('PERFORMANCE_TREND', 'DECLINING_ENERGY_SAFEGUARD', { name: 'Sentadilla', values_kg: [120, 118, 110], observations: [], energy }),
    card('VOLUME_REFERENCE', 'ABOVE_MRV', { group: 'CHEST', rir_0_4: 18, mrv: 16, reference_scope: 'ATHLETE', week_start: '2026-11-30', is_current: true, unrecorded: 2 }),
    card('VOLUME_REFERENCE', 'ABOVE_MRV_ENERGY_SAFEGUARD', { group: 'BACK', rir_0_4: 22, mrv: 20, reference_scope: 'COACH_DEFAULT', week_start: '2026-11-23', is_current: false, unrecorded: 0, energy }),
    card('PAIN_SIGNAL', 'REPORTED', { local_date: '2026-12-01', items: [
      { exercise_index: 0, exercise: 'Press de Banca', omission: { skipped_sets: 2 } },
      { exercise_index: 1, exercise: 'Remo', substitution: { executed_name: 'Jalón al pecho' } }] }),
  ];
  for (const locale of ['es', 'en']) {
    for (const c of cases) {
      const d = describeTriageCard(c, locale);
      const all = [d.title, ...d.lines, ...d.unknowns].join(' ');
      assert.ok(d.title.length > 8, `${c.category}/${c.kind}`);
      assert.doesNotMatch(all, UUID_ANY);
      assert.doesNotMatch(all, /undefined|null|NaN/);
      assert.doesNotMatch(all, /lesión|lesion|injur|sobreentren|overtrain|fatiga acumulada/i, 'sin diagnóstico');
    }
  }
  const trend = describeTriageCard(cases[0], 'es');
  assert.equal(trend.title, 'Tendencia de rendimiento a la baja: Press de Banca');
  assert.match(trend.lines[0], /100 → 95 → 90 kg/);
  assert.match(trend.unknowns.join(' '), /no es un diagnóstico/);
  assert.match(describeTriageCard(cases[1], 'es').lines.join(' '), /No demuestra un déficit real/);
  assert.equal(describeTriageCard(cases[2], 'es').title, 'Pecho: por encima del MRV esta semana');
  assert.equal(describeTriageCard(cases[3], 'en').title, 'Back: above MRV last week');
  assert.match(describeTriageCard(cases[2], 'es').unknowns.join(' '), /2 series sin RIR/);
  const pain = describeTriageCard(cases[4], 'es');
  assert.match(pain.lines.join(' | '), /Press de Banca: dolor o molestia · 2 series omitidas/);
  assert.match(pain.unknowns.join(' '), /Genesis no diagnostica/);
});

test('la bandeja enlaza a Historial y el análisis no se calcula en el navegador', () => {
  const panel = readFileSync('src/components/CoachTriagePanel.jsx', 'utf8');
  assert.match(panel, /\['nutrition', 'training', 'discipline', 'overview', 'history'\]/);
  const history = readFileSync('src/components/AthleteHistoryAnalytics.jsx', 'utf8');
  assert.doesNotMatch(history, /groupRows|strengthRows|estimates/, 'sin la distribución ni la fuerza calculadas en el navegador');
  assert.match(history, /insightsExportSheets\(insights\.data/);
  const profile = readFileSync('src/pages/ClientProfile.jsx', 'utf8');
  assert.match(profile, /<TrainingInsightsSummary[^>]*onOpenHistory=\{\(\) => setActiveTab\('HISTORY'\)\}/);
  assert.match(profile, /onOpenTraining=\{\(\) => setActiveTab\('TRAINING'\)\}/);
});
