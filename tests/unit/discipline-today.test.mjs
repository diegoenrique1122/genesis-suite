// F3 · Disciplina «Hoy»: dominio puro (estados, planificación, métricas, sesiones V1/V2, fechas y versiones).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DISCIPLINE_STATUS as S, DECLARABLE_STATUSES, addDays, buildDayView, classifySession, dayStatusOf, formatMetrics,
  isoWeekday, legacyMealStatus, localDateIn, parseOptionalNumber, rangeSummary, scopeMetrics, statusLabel,
} from '../../src/utils/disciplineToday.js';

const V1 = '11111111-1111-4111-8111-111111111111';
const V2 = '22222222-2222-4222-8222-222222222222';
const meals = (version, n, prefix = 'm') => Array.from({ length: n }, (_, i) => ({ meal_id: `${prefix}${i + 1}`, meal_number: i + 1, title: `Comida ${i + 1}`, local_time: null }));
const ctx = (version, n, extra = {}) => ({ id: 'ctx', captured_at: '2026-12-02T12:00:00Z', day_type: null, day_type_source: 'UNKNOWN',
  nutrition: { state: 'PLANNED', version_id: version, version_number: version === V1 ? 1 : 2, resolution: 'EVERY_DAY', resolved_day_type: 'EVERY_DAY', meals: meals(version, n), ...extra } });
const decl = (version, mealId, status, revision = 1) => ({ key: `meal:${version}:${mealId}`, meal_id: mealId, plan_version_id: version, status, revision, version_number: version === V1 ? 1 : 2 });
const record = (fields = {}) => ({ schema_version: 5, revision: 1, time_zone: 'America/Bogota', meals: [], extras: [], ...fields });
const snapshot = { title: 'Pierna', exercises: [{ name: 'Sentadilla', sets: 3 }, { name: 'Prensa', sets: 2 }] };
const session = (perf, id = 's1') => ({ id, routine_day: 1, local_date: '2026-12-02', time_zone: 'America/Bogota', completed_at: '2026-12-02T15:00:00Z', workout_snapshot: snapshot, performance_data: perf });
const v2sets = (states) => ({ schema_version: 2, weight_unit: 'KG', exercises: [
  { exercise_index: 0, sets: states.slice(0, 3).map((st, i) => (st ? { set_number: i + 1, status: st, weight: st === 'COMPLETED' ? 60 : null, reps: st === 'COMPLETED' ? 8 : null } : null)).filter(Boolean) },
  { exercise_index: 1, sets: states.slice(3).map((st, i) => (st ? { set_number: i + 1, status: st, weight: null, reps: st === 'COMPLETED' ? 10 : null } : null)).filter(Boolean) },
] });

test('estados canónicos: identificadores fijos, etiquetas ES/EN solo al pintar, nada se declara NO_PROGRAMADO', () => {
  assert.deepEqual(Object.values(S), ['REALIZADO', 'PARCIAL', 'NO_REALIZADO', 'SIN_REGISTRAR', 'NO_PROGRAMADO']);
  assert.deepEqual(DECLARABLE_STATUSES, ['REALIZADO', 'PARCIAL', 'NO_REALIZADO']);
  assert.equal(statusLabel('NO_REALIZADO', 'es'), 'No realizado');
  assert.equal(statusLabel('NO_REALIZADO', 'en'), 'Not done');
  assert.equal(statusLabel('SIN_REGISTRAR', 'en'), 'Not recorded');
});

test('día sin interacción: todas las comidas SIN_REGISTRAR; ningún realizado ni entrenamiento predeterminado', () => {
  const v = buildDayView({ local_date: '2026-12-02', day_status: 'OPEN', record: null, context: ctx(V1, 3),
    day_type: { value: 'TRAINING', source: 'SCHEDULE' }, sessions: [], training_applicable: true });
  assert.ok(v.nutrition.items.every((i) => i.status === S.SIN_REGISTRAR));
  assert.equal(v.training.item.status, S.SIN_REGISTRAR);
  assert.equal(v.nutrition.metrics.done, 0);
  assert.equal(formatMetrics(v.nutrition.metrics), '0 de 3 con registro');
  assert.deepEqual(v.pending.map((p) => p.scope), ['NUTRITION', 'NUTRITION', 'NUTRITION', 'TRAINING']);
  assert.equal(v.habits.water, null, 'hábito vacío = null, nunca 0');
});

test('tipo de día: sin calendario la planificación es desconocida; una declaración no crea plan de entrenamiento', () => {
  const unknown = buildDayView({ day_status: 'OPEN', context: ctx(V1, 2), day_type: { value: null, source: 'UNKNOWN' }, sessions: [], training_applicable: true });
  assert.equal(unknown.training.planning, 'UNKNOWN');
  assert.equal(unknown.training.item, null, 'sin descanso ni incumplimiento inventados');
  assert.ok(unknown.flags.contextUnknown);
  assert.ok(unknown.training.metrics.notApplicable);
  const declared = buildDayView({ day_status: 'OPEN', context: ctx(V1, 2), day_type: { value: 'TRAINING', source: 'ATHLETE_DECLARED' }, sessions: [], training_applicable: true });
  assert.equal(declared.training.planning, 'UNKNOWN');
  const rest = buildDayView({ day_status: 'OPEN', context: ctx(V1, 2), day_type: { value: 'REST', source: 'SCHEDULE' }, sessions: [], training_applicable: true });
  assert.equal(rest.training.item.status, S.NO_PROGRAMADO);
  assert.ok(rest.training.metrics.notApplicable, 'NO_PROGRAMADO fuera de los denominadores');
  assert.equal(rest.nutrition.metrics.planned, 2, 'un descanso no elimina las comidas previstas');
  const noModule = buildDayView({ day_status: 'OPEN', context: { nutrition: { state: 'NOT_APPLICABLE' } }, day_type: { value: 'REST', source: 'SCHEDULE' }, sessions: [], training_applicable: false });
  assert.equal(noModule.training.planning, 'NOT_APPLICABLE', 'no tener el módulo no genera un descanso');
  assert.equal(noModule.nutrition.planning, 'NOT_APPLICABLE');
  const beforeProgram = buildDayView({ day_status: 'CLOSED', context: null, record: null, sessions: [], training_applicable: false, nutrition_applicable: false });
  assert.equal(beforeProgram.nutrition.planning, 'NOT_APPLICABLE', 'antes del programa: no aplica, no «desconocido»');
  assert.equal(rangeSummary([beforeProgram]).nutrition.unknownDays, 0);
});

test('variantes frente a EVERY_DAY: dato pedido, ausencia conocida y fallo de lectura no se confunden', () => {
  const required = buildDayView({ day_status: 'OPEN', context: { nutrition: { state: 'DAY_TYPE_REQUIRED', version_id: V1 } }, sessions: [] });
  assert.equal(required.nutrition.planning, 'DAY_TYPE_REQUIRED');
  assert.equal(required.nutrition.items.length, 0);
  assert.deepEqual(required.pending, [{ scope: 'DAY_TYPE' }]);
  assert.ok(required.nutrition.metrics.notApplicable, 'sin comidas vacías como descanso: no aporta denominador');
  const variant = buildDayView({ day_status: 'OPEN', context: ctx(V1, 2, { resolution: 'VARIANT', resolved_day_type: 'TRAINING_DAY' }), sessions: [] });
  assert.equal(variant.nutrition.resolution, 'VARIANT');
  assert.equal(variant.nutrition.resolvedDayType, 'TRAINING_DAY');
  const none = buildDayView({ day_status: 'OPEN', context: { nutrition: { state: 'NO_MEALS', version_id: V1 } }, sessions: [] });
  assert.equal(none.nutrition.planning, 'NONE');
  const failed = buildDayView({ day_status: 'OPEN', context: ctx(V1, 3), context_read_failed: true, sessions: [] });
  assert.equal(failed.nutrition.planning, 'READ_FAILED', 'nunca se oculta un fallo como «sin comidas»');
  assert.ok(failed.flags.readFailed);
});

test('métricas exactas del contrato: 3 REALIZADO + 1 NO_REALIZADO + 1 SIN_REGISTRAR', () => {
  const m = scopeMetrics([S.REALIZADO, S.REALIZADO, S.REALIZADO, S.NO_REALIZADO, S.SIN_REGISTRAR].map((status) => ({ status })));
  assert.deepEqual({ planned: m.planned, registered: m.registered, done: m.done }, { planned: 5, registered: 4, done: 3 });
  assert.equal(formatMetrics(m), '3 de 4 reportadas realizadas; 4 de 5 con registro');
  assert.equal(formatMetrics(m, 'en'), '3 of 4 reported done; 4 of 5 with a record');
});

test('parciales explícitos y sin peso 0,5; NO_PROGRAMADO fuera; denominador 0 = No aplica', () => {
  const m = scopeMetrics([S.REALIZADO, S.REALIZADO, S.PARCIAL, S.NO_REALIZADO, S.SIN_REGISTRAR, S.NO_PROGRAMADO].map((status) => ({ status })));
  assert.equal(m.planned, 5);
  assert.equal(m.done, 2, 'PARCIAL no suma como realizado');
  assert.equal(formatMetrics(m), '2 realizadas, 1 parcial y 1 no realizada; 4 de 5 con registro');
  assert.equal(formatMetrics(scopeMetrics([{ status: S.NO_PROGRAMADO }])), 'No aplica');
  assert.equal(formatMetrics(scopeMetrics([]), 'en'), 'Not applicable');
  const undetermined = scopeMetrics([{ status: S.REALIZADO }, { status: null, detailInsufficient: true }, { status: S.SIN_REGISTRAR }]);
  assert.equal(formatMetrics(undetermined), '1 realizada y 1 registrada sin detalle; 2 de 3 con registro');
});

test('sesiones V1 y V2: detalle ausente, series vacías, omitidas y carga ausente', () => {
  const noDetail = classifySession(session({}));
  assert.equal(noDetail.status, null);
  assert.ok(noDetail.detailInsufficient, 'Sesión registrada; ejecución detallada no disponible');
  assert.equal(noDetail.summary, 'NO_DETAIL');
  const v1Full = classifySession(session({ schema_version: 1, weight_unit: 'KG', exercises: [
    { exercise_index: 0, sets: [1, 2, 3].map((n) => ({ set_number: n, weight: 60, reps: 8 })) },
    { exercise_index: 1, sets: [1, 2].map((n) => ({ set_number: n, reps: 10 })) }] }));
  assert.equal(v1Full.status, S.REALIZADO);
  assert.equal(v1Full.format, 'V1');
  const v1Missing = classifySession(session({ schema_version: 1, weight_unit: 'KG', exercises: [
    { exercise_index: 0, sets: [{ set_number: 1, weight: 60, reps: 8 }] }] }));
  assert.equal(v1Missing.status, null, 'serie sin dato no equivale a omitida');
  assert.equal(v1Missing.unrecordedSets, 4);
  assert.equal(v1Missing.summary, 'INCOMPLETE_DETAIL');
  const v2All = classifySession(session(v2sets(['COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED'])));
  assert.equal(v2All.status, S.REALIZADO);
  assert.equal(v2All.format, 'V2');
  const v2Partial = classifySession(session(v2sets(['COMPLETED', 'COMPLETED', 'SKIPPED', 'COMPLETED', 'SKIPPED'])));
  assert.equal(v2Partial.status, S.PARCIAL);
  assert.equal(v2Partial.skippedSets, 2);
  assert.ok(!v2Partial.detailInsufficient);
  const v2Skipped = classifySession(session(v2sets(['SKIPPED', 'SKIPPED', 'SKIPPED', 'SKIPPED', 'SKIPPED'])));
  assert.equal(v2Skipped.status, S.NO_REALIZADO);
  const v2Gaps = classifySession(session(v2sets(['COMPLETED', 'SKIPPED', null, null, null])));
  assert.equal(v2Gaps.status, S.PARCIAL, 'consta una omisión explícita');
  assert.ok(v2Gaps.detailInsufficient);
  const v2OnlyCompletedGaps = classifySession(session(v2sets(['COMPLETED', null, null, 'COMPLETED', null])));
  assert.equal(v2OnlyCompletedGaps.status, null, 'no se declaran completas las series que no constan');
});

test('entrenamiento sin doble declaración: la sesión manda; el autorreporte previo queda como histórico', () => {
  const base = { day_status: 'OPEN', context: ctx(V1, 1), day_type: { value: 'TRAINING', source: 'SCHEDULE' }, training_applicable: true,
    record: record({ training_declaration: { status: S.REALIZADO, revision: 1 } }) };
  const withSession = buildDayView({ ...base, sessions: [session({})] });
  assert.equal(withSession.training.item.source, 'TRAINER_PRO');
  assert.equal(withSession.training.item.status, null, 'sin detalle no se clasifica como completa');
  assert.ok(withSession.training.item.registered);
  assert.ok(withSession.training.declarationIsHistorical);
  assert.equal(withSession.training.metrics.registered, 1, 'una sola sesión prevista, sin contar la declaración');
  assert.equal(formatMetrics(withSession.training.metrics), '1 registrada sin detalle; 1 de 1 con registro');
  const two = buildDayView({ ...base, sessions: [session({}, 'a'), session(v2sets(['COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED']), 'b')] });
  assert.deepEqual(two.training.sessions.map((s) => s.id), ['a', 'b'], 'identidades conservadas, sin deduplicar por fecha');
  assert.equal(two.training.item.status, S.REALIZADO);
  assert.equal(two.training.metrics.planned, 1);
  const declaredOnly = buildDayView({ ...base, sessions: [] });
  assert.equal(declaredOnly.training.item.source, 'ATHLETE_DECLARED');
  const restDay = buildDayView({ ...base, day_type: { value: 'REST', source: 'SCHEDULE' }, sessions: [session({})] });
  assert.ok(restDay.training.additionalActivity, 'entreno en descanso = actividad adicional');
  assert.equal(restDay.training.item.status, S.NO_PROGRAMADO, 'sin penalización ni cambio de calendario');
});

test('cambio de versión el mismo día: lo vigente se cuenta una vez; lo declarado con la versión anterior se conserva sin remapear', () => {
  const r = record({ meals: [decl(V1, 'm1', S.REALIZADO), decl(V1, 'm2', S.NO_REALIZADO), decl(V2, 'm1', S.PARCIAL)] });
  const v = buildDayView({ day_status: 'OPEN', record: r, context: { ...ctx(V2, 2), nutrition: { ...ctx(V2, 2).nutrition, meals: meals(V2, 2) } }, sessions: [] });
  assert.equal(v.nutrition.items.length, 2, 'denominador de la prescripción vigente, sin sumar las dos versiones');
  assert.deepEqual(v.nutrition.items.map((i) => i.status), [S.PARCIAL, S.SIN_REGISTRAR]);
  assert.equal(v.nutrition.superseded.length, 2);
  assert.ok(v.nutrition.superseded.every((d) => d.versionNumber === 1));
  assert.equal(v.nutrition.metrics.planned, 2);
});

test('históricos anteriores a F3: procedencia LEGACY, se muestran y no se cuentan (ni comidas «YES» ni entrenamiento)', () => {
  assert.equal(legacyMealStatus('YES'), S.REALIZADO);
  assert.equal(legacyMealStatus('PENDING'), S.SIN_REGISTRAR);
  const v4 = { schema_version: 4, time_zone: 'America/Lima', training: { completed: 'YES' }, metrics: { water: 2, sleep: null, steps: '9000' },
    meals: [{ meal_num: 1, status: 'YES', meal_id: 'a', plan_version_id: V1 }, { meal_num: 2, status: 'PENDING', meal_id: 'b', plan_version_id: V1 }] };
  const v = buildDayView({ day_status: 'CLOSED', record: v4, context: null, day_type: { value: null, source: 'UNKNOWN' }, sessions: [], training_applicable: true });
  // F3.1: antes de F3 el registro diario se podía escribir directamente (verificación adversarial), así que no es verificable.
  assert.equal(v.nutrition.planning, 'LEGACY');
  assert.equal(v.nutrition.items.length, 0);
  assert.deepEqual(v.nutrition.legacyMeals.map((m) => [m.number, m.status, m.versioned]), [[1, S.REALIZADO, true], [2, S.SIN_REGISTRAR, true]]);
  assert.ok(v.nutrition.metrics.notApplicable, 'las comidas «YES» históricas no entran en métricas');
  assert.equal(rangeSummary([v]).nutrition.legacyDays, 1);
  assert.equal(rangeSummary([v]).nutrition.closed.done, 0);
  assert.equal(v.training.legacyDeclaration.completed, 'YES');
  assert.ok(v.training.metrics.notApplicable, 'el YES histórico de entrenamiento no entra en métricas');
  assert.equal(v.habits.provenance, 'LEGACY');
  assert.equal(v.habits.sleep, null);
  const unversioned = buildDayView({ day_status: 'CLOSED', record: { meals: [1, 2, 3, 4, 5].map((n) => ({ meal_num: n, status: 'YES' })) }, context: null, sessions: [] });
  assert.equal(unversioned.nutrition.planning, 'LEGACY', 'las 5 comidas fijas heredadas no inventan un denominador');
  assert.ok(unversioned.nutrition.metrics.notApplicable);
  assert.equal(unversioned.nutrition.legacyMeals.length, 5);
  const upgraded = buildDayView({ day_status: 'CLOSED', record: record({ legacy: v4 }), context: null, sessions: [] });
  assert.equal(upgraded.training.legacyDeclaration.completed, 'YES');
});

test('resumen semanal: suma numeradores y denominadores; abierto, cerrados y futuros separados; días desconocidos aparte', () => {
  const closedA = buildDayView({ day_status: 'CLOSED', record: record({ meals: [decl(V1, 'm1', S.REALIZADO), decl(V1, 'm2', S.REALIZADO)] }), context: ctx(V1, 2), sessions: [] });
  const closedB = buildDayView({ day_status: 'CLOSED', record: record({ meals: [decl(V1, 'm1', S.NO_REALIZADO)] }), context: ctx(V1, 4), sessions: [] });
  const unknownDay = buildDayView({ day_status: 'CLOSED', record: null, context: null, sessions: [] });
  const open = buildDayView({ day_status: 'OPEN', record: null, context: ctx(V1, 3), sessions: [] });
  const future = buildDayView({ day_status: 'FUTURE', record: null, context: null, sessions: [] });
  const s = rangeSummary([closedA, closedB, unknownDay, open, future]);
  assert.equal(s.futureDays, 1);
  assert.equal(s.closedDays, 3);
  assert.deepEqual({ p: s.nutrition.closed.planned, r: s.nutrition.closed.registered, d: s.nutrition.closed.done }, { p: 6, r: 3, d: 2 },
    'ponderado por ítems: (2/2 y 0/1 de 4) → 2 de 3 reportadas, 3 de 6; nunca la media de porcentajes diarios');
  assert.equal(formatMetrics(s.nutrition.closed), '2 de 3 reportadas realizadas; 3 de 6 con registro');
  assert.equal(s.nutrition.unknownDays, 1, 'sin planificación histórica: sin denominador inventado');
  assert.equal(s.nutrition.open.planned, 3);
  assert.equal(s.nutrition.total.planned, 9);
});

test('fecha local: medianoche, horario de verano y zona explícita', () => {
  assert.equal(localDateIn('America/Bogota', new Date('2026-12-03T04:59:59Z')), '2026-12-02');
  assert.equal(localDateIn('America/Bogota', new Date('2026-12-03T05:00:00Z')), '2026-12-03');
  assert.equal(localDateIn('America/New_York', new Date('2026-03-08T06:59:59Z')), '2026-03-08');
  assert.equal(localDateIn('America/New_York', new Date('2026-03-09T03:59:59Z')), '2026-03-08', 'tras el adelanto (UTC-4)');
  assert.equal(localDateIn('America/New_York', new Date('2026-11-02T04:59:59Z')), '2026-11-01', 'tras el retraso (UTC-5)');
  assert.equal(localDateIn('Pacific/Kiritimati', new Date('2026-12-02T10:30:00Z')), '2026-12-03');
  assert.equal(localDateIn('Pacific/Pago_Pago', new Date('2026-12-02T10:30:00Z')), '2026-12-01');
  assert.equal(addDays('2026-03-08', 1), '2026-03-09');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(isoWeekday('2026-12-06'), 7);
  assert.equal(isoWeekday('2026-12-07'), 1);
  assert.equal(dayStatusOf('2026-12-02', '2026-12-02'), 'OPEN');
  assert.equal(dayStatusOf('2026-12-01', '2026-12-02'), 'CLOSED');
  assert.equal(dayStatusOf('2026-12-03', '2026-12-02'), 'FUTURE');
});

test('hábitos opcionales: vacío = null, valor = dato (nunca «objetivo cumplido»), rangos', () => {
  assert.deepEqual(parseOptionalNumber(''), { value: null });
  assert.deepEqual(parseOptionalNumber('  '), { value: null });
  assert.deepEqual(parseOptionalNumber('2,5'), { value: 2.5 });
  assert.deepEqual(parseOptionalNumber('0'), { value: 0 }, 'un 0 escrito es un dato, distinto de vacío');
  assert.deepEqual(parseOptionalNumber('25', { max: 20 }), { error: 'RANGE' });
  assert.deepEqual(parseOptionalNumber('8000.5', { integer: true }), { error: 'INVALID' });
  const v = buildDayView({ day_status: 'OPEN', record: record({ habits: { water: 0, sleep: null, steps: 8000, revision: 2 } }), context: null, sessions: [] });
  assert.deepEqual({ w: v.habits.water, s: v.habits.sleep, st: v.habits.steps, t: v.habits.targetsDefined }, { w: 0, s: null, st: 8000, t: false });
});

test('foto opcional: nunca cambia el estado ni la adherencia', () => {
  const withPhoto = buildDayView({ day_status: 'OPEN', record: record({ meals: [{ ...decl(V1, 'm1', S.NO_REALIZADO), photo_path: 'x/daily_meals/p.webp' }] }), context: ctx(V1, 1), sessions: [] });
  assert.equal(withPhoto.nutrition.items[0].status, S.NO_REALIZADO);
  assert.equal(withPhoto.nutrition.items[0].photoPath, 'x/daily_meals/p.webp');
  const withoutPhoto = buildDayView({ day_status: 'OPEN', record: record({ meals: [decl(V1, 'm1', S.NO_REALIZADO)] }), context: ctx(V1, 1), sessions: [] });
  assert.deepEqual(withPhoto.nutrition.metrics, withoutPhoto.nutrition.metrics);
});
