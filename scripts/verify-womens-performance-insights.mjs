import assert from 'node:assert/strict';
import { analyzeWomensPerformance } from '../src/utils/womensPerformanceInsights.js';

assert.deepEqual(analyzeWomensPerformance([]), {
  recordCount: 0,
  confidence: 'INSUFFICIENT',
  window: null,
  cycleDay: null,
  typicalCycleDays: null,
  averageEnergy: null,
  averageRecovery: null,
  symptomDays: 0,
  observedDays: 0,
  signals: ['Registra varios días para construir una referencia personal.'],
});

const insight = analyzeWomensPerformance([
  { day: '2026-09-01', period_start: true, energy: 4, recovery: 4, symptoms: [] },
  { day: '2026-09-29', period_start: true, energy: 3, recovery: 3, symptoms: ['CRAMPS'] },
  { day: '2026-10-27', period_start: true, energy: 2, recovery: 2, symptoms: ['CRAMPS'] },
  { day: '2026-11-24', period_start: true, energy: 2, recovery: 2, symptoms: ['FATIGUE'] },
  { day: '2026-11-25', period_start: false, energy: 2, recovery: 3, symptoms: [] },
], '2026-11-25');

assert.equal(insight.recordCount, 5);
assert.equal(insight.typicalCycleDays, 28);
assert.equal(insight.cycleDay, 2);
assert.equal(insight.window, 'MENSTRUAL_RECORDED');
assert.equal(insight.confidence, 'MODERATE');
assert.equal(insight.averageEnergy, 2);
assert.equal(insight.averageRecovery, 2.5);
assert.equal(insight.symptomDays, 1);
assert.equal(insight.observedDays, 2);
assert.ok(insight.signals.some((signal) => signal.includes('recuperación')));
assert.ok(insight.signals.some((signal) => signal.includes('energía')));

const sparse = analyzeWomensPerformance([
  { day: '2026-11-25', period_start: false, energy: 5, recovery: 5, symptoms: [] },
], '2026-11-25');
assert.equal(sparse.confidence, 'INSUFFICIENT');
assert.equal(sparse.window, null);
assert.ok(sparse.signals.some((signal) => signal.includes('pocos registros')));

console.log('GENESIS_WOMENS_PERFORMANCE_INSIGHTS_PASS');

