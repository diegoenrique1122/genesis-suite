// F0 · Caracterización de elegibilidad de módulos para los 7 perfiles (Super Admin; Coach Ignición/Evolución/Élite;
// Atleta Ignición/Evolución/Élite). Fija el comportamiento actual de getEntitlements antes de F1–F6.
// Cambio intencional de F0: athleteLimit pasa de 5 / 50 / Infinity a 5 / 15 / 149.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEntitlements } from '../../src/core/entitlements/getEntitlements.js';
import { canCoachEditTraining, canCoachManageNutrition, canCoachUseEliteModule, canUseHormonal } from '../../src/core/entitlements/appEligibility.js';

const apps = (e) => ({ ...e.apps });

test('Super Admin (modo ADMIN): consola sin apps de atleta', () => {
  const e = getEntitlements({ role: 'SUPER_ADMIN', mode: 'ADMIN' });
  assert.deepEqual(apps(e), { trainerPro: false, architect: false, discipline: false, hormonal: false });
  assert.equal(e.features.adminConsole, true);
  assert.equal(e.features.managePlans, true);
});

test('Coach Ignición: TrainerPro y Arquitecto en gestión básica, tope 5', () => {
  const e = getEntitlements({ role: 'COACH', coachPlan: 'IGNICION' });
  assert.deepEqual(apps(e), { trainerPro: true, architect: true, discipline: false, hormonal: false });
  assert.equal(e.athleteLimit, 5);
  assert.equal(e.features.trainingOverride, false);
  assert.equal(e.features.nutritionOverride, false);
  assert.equal(e.features.whiteLabel, false);
});

test('Coach Evolución: edita y aprueba TrainerPro/Arquitecto, sin módulos Élite, tope 15', () => {
  const e = getEntitlements({ role: 'COACH', coachPlan: 'EVOLUCION' });
  assert.deepEqual(apps(e), { trainerPro: true, architect: true, discipline: false, hormonal: false });
  assert.equal(e.athleteLimit, 15);
  assert.equal(e.features.trainingOverride, true);
  assert.equal(e.features.nutritionOverride, true);
  assert.equal(e.features.whiteLabel, false);
  assert.equal(e.features.customInviteCodes, false);
});

test('Coach Élite: acceso completo, tope 149', () => {
  const e = getEntitlements({ role: 'COACH', coachPlan: 'ELITE' });
  assert.deepEqual(apps(e), { trainerPro: true, architect: true, discipline: true, hormonal: false }, 'Women\'s es de la atleta, no del modo coach');
  assert.equal(e.athleteLimit, 149);
  assert.equal(e.features.whiteLabel, true);
  assert.equal(e.features.trainingOverride, true);
});

test('Atleta Ignición: una sola app según selected_app_single', () => {
  assert.deepEqual(apps(getEntitlements({ role: 'ATHLETE', athletePlan: 'IGNICION' })), { trainerPro: true, architect: false, discipline: false, hormonal: false });
  assert.deepEqual(apps(getEntitlements({ role: 'ATHLETE', athletePlan: 'IGNICION', selectedAppSingle: 'NUTRITION' })), { trainerPro: false, architect: true, discipline: false, hormonal: false });
});

test('Atleta Evolución: TrainerPro y Arquitecto', () => {
  assert.deepEqual(apps(getEntitlements({ role: 'ATHLETE', athletePlan: 'EVOLUCION', gender: 'Femenino' })), { trainerPro: true, architect: true, discipline: false, hormonal: false });
});

test('Atleta Élite: todo; Women\'s solo si es elegible (femenino)', () => {
  assert.deepEqual(apps(getEntitlements({ role: 'ATHLETE', athletePlan: 'ELITE', gender: 'Femenino' })), { trainerPro: true, architect: true, discipline: true, hormonal: true });
  assert.equal(getEntitlements({ role: 'ATHLETE', athletePlan: 'ELITE', gender: 'Masculino' }).apps.hormonal, false);
});

test('rol desconocido o ausente: falla cerrado', () => {
  assert.deepEqual(apps(getEntitlements({ role: null })), { trainerPro: false, architect: false, discipline: false, hormonal: false });
});

test('capacidades del coach por plan (F0)', () => {
  const rows = [
    ['IGNICION', false, false, false],
    ['EVOLUCION', true, true, false],
    ['ELITE', true, true, true],
  ];
  for (const [coachPlan, training, nutrition, elite] of rows) {
    assert.equal(canCoachEditTraining({ coachPlan }), training, `${coachPlan}: TrainerPro`);
    assert.equal(canCoachManageNutrition({ coachPlan }), nutrition, `${coachPlan}: Arquitecto`);
    for (const module of ['discipline', 'hormonal', 'whiteLabel']) {
      assert.equal(canCoachUseEliteModule({ coachPlan, module }), elite, `${coachPlan}: ${module}`);
    }
  }
  assert.equal(canCoachEditTraining({ role: 'SUPER_ADMIN' }), true, 'Super Admin opera como Élite en modo coach');
  assert.equal(canCoachEditTraining({ role: 'ATHLETE', coachPlan: 'ELITE' }), false);
  assert.equal(canCoachEditTraining({ coachPlan: 'PRO' }), false, 'plan desconocido: falla cerrado');
  assert.equal(canCoachUseEliteModule({ coachPlan: 'ELITE', module: 'otro' }), false);
});

test('Women\'s Performance: solo la cuenta de atleta Élite elegible', () => {
  assert.equal(canUseHormonal({ role: 'ATHLETE', mode: 'ATHLETE', plan: 'ELITE', gender: 'FEMENINO' }), true);
  assert.equal(canUseHormonal({ role: 'COACH', mode: 'ATHLETE', plan: 'ELITE', gender: 'FEMENINO' }), false);
  assert.equal(canUseHormonal({ role: 'SUPER_ADMIN', mode: 'ATHLETE', plan: 'ELITE', gender: 'FEMENINO' }), false, 'el rol de Super Admin no basta');
  assert.equal(canUseHormonal({ role: 'ATHLETE', mode: 'ATHLETE', plan: 'EVOLUCION', gender: 'FEMENINO' }), false);
});
