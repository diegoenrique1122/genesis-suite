// F0 · Caracterización: las comidas de Disciplina se vinculan a la versión nutricional VIGENTE, nunca a un borrador.
// (Hallazgo para F3: la pantalla pide hoy siempre el tipo de día EVERY_DAY; aquí solo se fija el contrato actual.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { disciplineNutritionContext, mergeDisciplineMeals, prescribedDisciplineMeals } from '../../src/utils/disciplineMeals.js';

const effective = (state, versionId, meals) => ({
  state,
  effective_plan: { version_id: versionId, resolved_day_type: 'EVERY_DAY', meals },
});
const meal = (n, id) => ({ meal_number: n, id, title: `Comida ${n}`, local_time: '08:00' });

test('solo un plan EFFECTIVE produce comidas prescritas, con su version_id', () => {
  const rows = prescribedDisciplineMeals(effective('EFFECTIVE', 'v1', [meal(1, 'm1'), meal(2, 'm2')]));
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.plan_version_id === 'v1' && row.resolved_day_type === 'EVERY_DAY'));
  assert.deepEqual(prescribedDisciplineMeals(effective('VERSION_SCHEDULED', 'v2', [meal(1, 'm9')])), [], 'versión no vigente: sin comidas');
  assert.deepEqual(prescribedDisciplineMeals(effective('NO_SELECTION', null, [])), []);
  assert.deepEqual(prescribedDisciplineMeals(null), []);
});

test('un registro guardado de otra versión no se reasigna por posición a la versión nueva', () => {
  const prescribed = prescribedDisciplineMeals(effective('EFFECTIVE', 'v2', [meal(1, 'n1')]));
  const saved = [{ meal_num: 1, meal_id: 'm1', plan_version_id: 'v1', status: 'YES' }];
  const merged = mergeDisciplineMeals(saved, prescribed);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].plan_version_id, 'v2');
  assert.equal(merged[0].status, 'PENDING', 'la evidencia de v1 no se copia a v2');
});

test('sin plan vigente se usan los 5 registros heredados sin versión', () => {
  const merged = mergeDisciplineMeals(null, []);
  assert.equal(merged.length, 5);
  assert.ok(merged.every((row) => row.plan_version_id === null));
  assert.deepEqual(disciplineNutritionContext(merged), { plan_version_id: null, resolved_day_type: null });
});
