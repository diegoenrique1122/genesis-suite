// F0 · Caracterización, actualizada al contrato de F3: las comidas de Disciplina se vinculan a la versión nutricional que
// RIGE (contexto capturado por el servidor), nunca a un borrador, y sin plan conocido no se inventan comidas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DISCIPLINE_STATUS as S, buildDayView } from '../../src/utils/disciplineToday.js';

const meal = (n, id) => ({ meal_number: n, meal_id: id, title: `Comida ${n}`, local_time: '08:00' });
const day = (nutrition, record = null) => buildDayView({ day_status: 'OPEN', record, context: nutrition ? { nutrition } : null, sessions: [] });

test('solo lo previsto vigente (PLANNED) produce comidas, con su version_id', () => {
  const rows = day({ state: 'PLANNED', version_id: 'v1', resolved_day_type: 'EVERY_DAY', meals: [meal(1, 'm1'), meal(2, 'm2')] }).nutrition.items;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.versionId === 'v1'));
  assert.deepEqual(day({ state: 'VERSION_SCHEDULED', version_id: 'v2' }).nutrition.items, [], 'versión no vigente: sin comidas');
  assert.deepEqual(day({ state: 'NO_SELECTION' }).nutrition.items, []);
  assert.deepEqual(day(null).nutrition.items, []);
});

test('un registro guardado de otra versión no se reasigna por posición a la versión nueva', () => {
  const saved = { schema_version: 5, meals: [{ key: 'meal:v1:m1', meal_id: 'm1', plan_version_id: 'v1', status: S.REALIZADO, revision: 1 }] };
  const items = day({ state: 'PLANNED', version_id: 'v2', meals: [meal(1, 'n1')] }, saved).nutrition.items;
  assert.equal(items.length, 1);
  assert.equal(items[0].versionId, 'v2');
  assert.equal(items[0].status, S.SIN_REGISTRAR, 'la evidencia de v1 no se copia a v2');
});

test('sin plan vigente ni contexto: ninguna comida inventada (antes: 5 registros heredados sin versión)', () => {
  const v = day({ state: 'NO_PLAN' });
  assert.equal(v.nutrition.items.length, 0);
  assert.equal(v.nutrition.planning, 'NO_PLAN');
  assert.ok(v.nutrition.metrics.notApplicable);
});
