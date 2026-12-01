// F0 · Reglas comerciales B2B (puras, sin red): topes 5 / 15 / 149, venta de planes y coherencia con el servidor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COACH_PLANS,
  COACH_PLAN_IDS,
  canCoachSellAthletePlan,
  getCoachAthleteLimit,
  getCoachCapacityState,
  getSellableAthletePlans,
} from '../../src/core/plans/planDefinitions.js';

const MIGRATION = new URL('../../supabase/migrations/20261130160000_genesis_f0_plan_caps_permissions.sql', import.meta.url);

test('topes de atletas activos por plan: 5 / 15 / 149', () => {
  assert.equal(getCoachAthleteLimit('IGNICION'), 5);
  assert.equal(getCoachAthleteLimit('EVOLUCION'), 15);
  assert.equal(getCoachAthleteLimit('ELITE'), 149);
  assert.equal(getCoachAthleteLimit('OTRO'), 0, 'plan desconocido: falla cerrado');
  assert.equal(getCoachAthleteLimit(null), 0);
  for (const plan of COACH_PLAN_IDS) assert.ok(Number.isInteger(COACH_PLANS[plan].athleteLimit), `${plan}: tope finito`);
});

test('venta de planes por plan del coach', () => {
  assert.deepEqual(getSellableAthletePlans('IGNICION'), ['IGNICION']);
  assert.deepEqual(getSellableAthletePlans('EVOLUCION'), ['IGNICION', 'EVOLUCION']);
  assert.deepEqual(getSellableAthletePlans('ELITE'), ['IGNICION', 'EVOLUCION', 'ELITE']);
  assert.deepEqual(getSellableAthletePlans(undefined), []);
  assert.equal(canCoachSellAthletePlan('IGNICION', 'EVOLUCION'), false);
  assert.equal(canCoachSellAthletePlan('EVOLUCION', 'ELITE'), false);
  assert.equal(canCoachSellAthletePlan('ELITE', 'ELITE'), true);
  const copy = getSellableAthletePlans('ELITE');
  copy.pop();
  assert.equal(getSellableAthletePlans('ELITE').length, 3, 'la lista devuelta es una copia');
});

test('(a) interfaz: Ignición bloquea la activación del atleta n.º 6', () => {
  assert.equal(getCoachCapacityState({ plan: 'IGNICION', activeCount: 4 }).canActivate, true, '5.º permitido');
  const full = getCoachCapacityState({ plan: 'IGNICION', activeCount: 5 });
  assert.equal(full.canActivate, false);
  assert.equal(full.atLimit, true);
  assert.equal(full.requiresCustomPlanStudy, false);
  assert.equal(full.available, 0);
});

test('(b) interfaz: Evolución bloquea la activación del atleta n.º 16', () => {
  assert.equal(getCoachCapacityState({ plan: 'EVOLUCION', activeCount: 14 }).canActivate, true);
  assert.equal(getCoachCapacityState({ plan: 'EVOLUCION', activeCount: 15 }).canActivate, false);
});

test('(c) interfaz: Élite permite 149 y el n.º 150 pide estudio de plan a medida', () => {
  assert.equal(getCoachCapacityState({ plan: 'ELITE', activeCount: 148 }).canActivate, true);
  const full = getCoachCapacityState({ plan: 'ELITE', activeCount: 149 });
  assert.equal(full.canActivate, false);
  assert.equal(full.requiresCustomPlanStudy, true);
});

test('un atleta que ya ocupa plaza no cuenta dos veces', () => {
  assert.equal(getCoachCapacityState({ plan: 'IGNICION', activeCount: 5, holdsSeat: true }).canActivate, true);
  assert.equal(getCoachCapacityState({ plan: 'IGNICION', activeCount: 6, holdsSeat: true }).canActivate, false, 'exceso heredado sigue bloqueado');
});

test('plan desconocido o conteo inválido: falla cerrado', () => {
  const unknown = getCoachCapacityState({ plan: 'PRO', activeCount: 0 });
  assert.equal(unknown.canActivate, false);
  assert.equal(unknown.plan, null);
  assert.equal(getCoachCapacityState({ plan: 'IGNICION', activeCount: 'x' }).active, 0);
  assert.equal(getCoachCapacityState({ plan: 'IGNICION', activeCount: -3 }).active, 0);
});

test('la interfaz y la migración SQL de F0 aplican exactamente la misma regla', () => {
  const sql = readFileSync(MIGRATION, 'utf8').replace(/\r\n/g, '\n');
  const cap = sql.match(/function private\.genesis_coach_plan_athlete_cap[\s\S]*?\$\$;/)?.[0];
  assert.ok(cap, 'existe genesis_coach_plan_athlete_cap');
  for (const plan of COACH_PLAN_IDS) {
    const m = cap.match(new RegExp(`when '${plan}' then (\\d+)`));
    assert.ok(m, `${plan} en el CASE del tope`);
    assert.equal(Number(m[1]), getCoachAthleteLimit(plan), `${plan}: tope SQL = tope de la interfaz`);
  }
  const sell = sql.match(/function private\.genesis_coach_plan_can_sell[\s\S]*?\$\$;/)?.[0];
  assert.ok(sell, 'existe genesis_coach_plan_can_sell');
  for (const plan of COACH_PLAN_IDS) {
    const m = sell.match(new RegExp(`when '${plan}' then p_athlete_plan (?:= '(\\w+)'|in \\(([^)]*)\\))`));
    assert.ok(m, `${plan} en el CASE de venta`);
    const sqlPlans = m[1] ? [m[1]] : m[2].split(',').map((x) => x.trim().replace(/'/g, ''));
    assert.deepEqual(sqlPlans, getSellableAthletePlans(plan), `${plan}: venta SQL = venta de la interfaz`);
  }
});
