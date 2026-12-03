// Integridad de las comidas de Disciplina (contrato F3). Sustituye a la verificación de src/utils/disciplineMeals.js, cuyo
// relleno de 5 comidas sin versión era el defecto que corrige F3: lo previsto sale del contexto capturado por el servidor.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DISCIPLINE_STATUS as S, buildDayView } from '../src/utils/disciplineToday.js';

const versionId = '11111111-1111-4111-8111-111111111111';
const newVersion = '22222222-2222-4222-8222-222222222222';
const context = (version, meals) => ({ nutrition: { state: 'PLANNED', version_id: version, version_number: 1, resolution: 'EVERY_DAY',
  resolved_day_type: 'EVERY_DAY', meals } });
const prescribed = [
  { meal_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', meal_number: 1, title: 'Desayuno', local_time: '08:00:00' },
  { meal_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', meal_number: 2, title: 'Cena', local_time: '19:00:00' },
];
const view = (record, ctx) => buildDayView({ day_status: 'OPEN', record, context: ctx, sessions: [] });

const fresh = view(null, context(versionId, prescribed));
assert.equal(fresh.nutrition.items.length, 2, 'uses the real prescribed meal count');
assert.deepEqual(fresh.nutrition.items.map(({ number, title, time }) => ({ number, title, time })),
  [{ number: 1, title: 'Desayuno', time: '08:00:00' }, { number: 2, title: 'Cena', time: '19:00:00' }], 'keeps canonical labels and schedules');
assert.ok(fresh.nutrition.items.every((i) => i.status === S.SIN_REGISTRAR && i.versionId === versionId), 'nothing starts as done');

const saved = { schema_version: 5, revision: 1, meals: [{ key: `meal:${versionId}:${prescribed[0].meal_id}`, meal_id: prescribed[0].meal_id,
  plan_version_id: versionId, status: S.NO_REALIZADO, photo_path: 'athlete/daily_meals/meal.jpg', revision: 1 }] };
const sameVersion = view(saved, context(versionId, prescribed));
assert.equal(sameVersion.nutrition.items[0].status, S.NO_REALIZADO, 'restores declared compliance for the same prescribed meal');
assert.equal(sameVersion.nutrition.items[0].photoPath, 'athlete/daily_meals/meal.jpg', 'restores evidence for the same prescribed meal');

const replacement = prescribed.map((meal) => ({ ...meal, meal_id: meal.meal_id.replace(/^a|^b/, 'c') }));
const changedVersion = view(saved, context(newVersion, replacement));
assert.equal(changedVersion.nutrition.items[0].status, S.SIN_REGISTRAR, 'does not inherit compliance by meal position after a plan change');
assert.equal(changedVersion.nutrition.items[0].photoPath, null, 'does not attach old evidence to a new prescription');
assert.equal(changedVersion.nutrition.superseded.length, 1, 'keeps the earlier declaration as superseded history');

const noPlan = view(null, null);
assert.equal(noPlan.nutrition.items.length, 0, 'no invented legacy slots without a known prescription');
assert.equal(noPlan.nutrition.planning, 'UNKNOWN');

const pageSource = await readFile(new URL('../src/pages/MonitoreoDisciplina.jsx', import.meta.url), 'utf8');
const upload = pageSource.slice(pageSource.indexOf('const attachMealPhoto'), pageSource.indexOf('const addExtra'));
assert.ok(upload.includes('item.status'), 'photo upload keeps the declared status');
assert.ok(!/'(YES|REALIZADO)'/.test(upload), 'upload never declares compliance automatically');
assert.ok(!/useState\('(YES|REALIZADO)'\)/.test(pageSource), 'no item starts as done');
assert.ok(!pageSource.includes('save_daily_discipline_checkin'), 'the F3 screen writes through genesis_discipline only');
assert.equal(pageSource.split(/\brequired\b/).length - 1, 1, 'habits are optional (only the progress-report weight stays required)');

console.log('Discipline prescribed-meal integrity (F3): OK');
