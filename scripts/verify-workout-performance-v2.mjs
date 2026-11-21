// Verificación sin base de datos de P-B (primera entrega): constructor del payload v2, «Omitir series restantes»,
// resumen del checklist, lectura de ambos formatos en el informe y exclusión de omitidas y sesiones sin detalle en la progresión.
import assert from 'node:assert/strict';
import { buildWorkoutPerformanceData, executionKey, skipRemainingSets, summarizeExecution } from '../src/utils/workoutPerformanceData.js';
import { buildSessionReport } from '../src/utils/trainingExecutionReport.js';
import { buildHistoricalProgressionRecommendations } from '../src/utils/TrainerProEngine.js';

const ex = (name, sets, rir = 2) => ({ name, muscle: 'X', sets, reps: '8', rir, restSets: '90s' });
const routine = { day: 1, title: 'Día 1', exercises: [ex('Press de Banca', 4), ex('Remo con Barra', 3), ex('Peso Muerto', 3, 1)] };
const k = (e, s) => executionKey(1, e, s);
const build = (executionData, schemaVersion) => buildWorkoutPerformanceData({ routineDay: 1, routine, executionData, weightUnit: 'KG', schemaVersion });

// ---- Constructor v2 ----
const data = {
  [k(0, 1)]: { weight: '60', reps: '8', rir: '1' },
  [k(0, 2)]: { weight: '', reps: '', rir: '', skipped: true },
  [k(2, 1)]: { weight: '0', reps: '0', rir: '0' },
  [k(2, 2)]: { reps: '5' }
};
const v2 = build(data);
assert.equal(v2.schema_version, 2);
assert.equal(v2.weight_unit, 'KG');
assert.deepEqual(v2.exercises.map((e) => e.exercise_index), [0, 2], 'el ejercicio sin acciones no viaja');
assert.deepEqual(v2.exercises[0].sets, [{ set_number: 1, status: 'COMPLETED', reps: 8, weight: 60, rir: 1 }, { set_number: 2, status: 'SKIPPED' }], 'completada y omitida; las series 3 y 4 sin registrar no viajan');
assert.deepEqual(v2.exercises[1].sets[0], { set_number: 1, status: 'COMPLETED', reps: 0, weight: 0, rir: 0 }, 'los ceros se conservan');
assert.ok(!('weight' in v2.exercises[1].sets[1]) && !('rir' in v2.exercises[1].sets[1]), 'carga y RIR ausentes no se inventan');
assert.deepEqual(build({}), { schema_version: 2, weight_unit: 'KG', exercises: [] }, 'sin acciones: sesión sin detalle explícita');
assert.throws(() => build({ [k(0, 1)]: { weight: '40' } }), /repeticiones/, 'carga sin repeticiones sigue rechazada');
assert.deepEqual(build({ [k(1, 1)]: { skipped: true } }).exercises, [{ exercise_index: 1, sets: [{ set_number: 1, status: 'SKIPPED' }] }], 'solo omitidas: se conservan como acciones registradas');

// ---- Compatibilidad v1 del constructor ----
assert.deepEqual(build({}, 1), {}, 'v1 sin datos: {} como antes');
const v1 = build({ [k(0, 1)]: { weight: '60', reps: '8', rir: '1' }, [k(0, 2)]: { skipped: true } }, 1);
assert.equal(v1.schema_version, 1);
assert.deepEqual(v1.exercises[0].sets, [{ set_number: 1, reps: 8, weight: 60, rir: 1 }], 'v1 no emite status ni omitidas');
assert.throws(() => build({}, 3), /versión/);

// ---- Omitir series restantes y resumen ----
const partial = { [k(0, 1)]: { weight: '60', reps: '8', rir: '1' }, [k(0, 3)]: { reps: '0' } };
const skipped = skipRemainingSets({ routineDay: 1, exerciseIndex: 0, prescribedSets: 4, executionData: partial });
assert.deepEqual(skipped[k(0, 1)], partial[k(0, 1)], 'la serie completada se conserva');
assert.deepEqual(skipped[k(0, 3)], { reps: '0' }, 'una serie con repeticiones 0 sigue siendo completada');
assert.equal(skipped[k(0, 2)].skipped, true);
assert.equal(skipped[k(0, 4)].skipped, true);
assert.equal(skipped[k(1, 1)], undefined, 'otros ejercicios no se tocan');
assert.deepEqual(summarizeExecution({ routineDay: 1, routine, executionData: skipped }), { completed: 2, skipped: 2, unrecorded: 6 });
assert.deepEqual(skipRemainingSets({ routineDay: 1, exerciseIndex: 0, prescribedSets: 4, executionData: skipped }), skipped, 'idempotente');

// ---- Lectura de ambos formatos ----
const snapshot = { day: 1, title: 'Día 1', exercises: [ex('Press de Banca', 4), ex('Remo con Barra', 3)] };
const base = { id: 's', routine_day: 1, local_date: '2026-11-20', time_zone: 'America/Bogota', completed_at: '2026-11-20T15:00:00Z', workout_snapshot: snapshot };
const stored2 = { ...base, performance_data: { schema_version: 2, weight_unit: 'KG', exercises: [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: [{ set_number: 1, status: 'COMPLETED', reps: 0, weight: 0, rir: 0 }, { set_number: 2, status: 'SKIPPED' }] }] } };
const r2 = buildSessionReport(stored2);
assert.equal(r2.format, 'V2');
assert.deepEqual(r2.exercises[0].sets.map((s) => s.state), ['COMPLETED', 'SKIPPED', 'UNRECORDED', 'UNRECORDED']);
assert.deepEqual(r2.exercises[0].sets[0].weight, { state: 'RECORDED', value: 0 }, 'el cero se ve como valor');
assert.equal(r2.exercises[0].sets[1].reps.state, 'ABSENT');
assert.equal(r2.status, 'DETAIL', 'solo omitidas también es detalle registrado');
const r1 = buildSessionReport({ ...base, performance_data: { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: [{ set_number: 1, reps: 8, weight: 60, rir: 1 }] }] } });
assert.equal(r1.format, 'V1');
assert.deepEqual(r1.exercises[0].sets.map((s) => s.state), ['COMPLETED', 'UNRECORDED', 'UNRECORDED', 'UNRECORDED'], 'v1 nunca infiere omitidas');
for (const perf of [{}, { schema_version: 2, weight_unit: 'KG', exercises: [] }, { schema_version: 2, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [] }] }]) {
  assert.equal(buildSessionReport({ ...base, performance_data: perf }).status, 'NO_DETAIL');
}
assert.equal(buildSessionReport({ ...base, performance_data: {} }).format, null, '{} no declara formato');
const unreadable = buildSessionReport({ ...base, performance_data: { schema_version: 2, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, status: 'OTHER', reps: 5 }] }] } });
assert.equal(unreadable.exercises[0].sets[0].state, 'UNREADABLE', 'un estado desconocido no se interpreta');

// ---- Progresión: omitidas y sin detalle quedan fuera; v1 y v2 conviven ----
const exercises = [ex('Press de Banca', 4, 2)];
const hist = (id, completedAt, perf) => ({ ...base, id, completed_at: completedAt, performance_data: perf });
const withSkip = hist('a', '2026-11-20T15:00:00Z', { schema_version: 2, weight_unit: 'KG', exercises: [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: [{ set_number: 1, status: 'COMPLETED', reps: 8, weight: 60, rir: 1 }, { set_number: 2, status: 'SKIPPED' }, { set_number: 3, status: 'SKIPPED' }] }] });
const rec = buildHistoricalProgressionRecommendations({ routineDay: 1, exercises, history: [withSkip], weightUnit: 'KG' });
assert.equal(rec.length, 1);
assert.equal(rec[0].sourceSetNumber, 1, 'usa la serie completada; las omitidas no cuentan');
const onlySkipped = hist('b', '2026-11-21T15:00:00Z', { schema_version: 2, weight_unit: 'KG', exercises: [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: [{ set_number: 1, status: 'SKIPPED' }, { set_number: 2, status: 'SKIPPED' }] }] });
const noDetail = hist('c', '2026-11-22T15:00:00Z', { schema_version: 2, weight_unit: 'KG', exercises: [] });
const recSkip = buildHistoricalProgressionRecommendations({ routineDay: 1, exercises, history: [onlySkipped, noDetail, withSkip], weightUnit: 'KG' });
assert.equal(recSkip[0].sourceSessionId, 'a', 'las sesiones más recientes sin series completadas (omitidas o sin detalle) se saltan');
assert.equal(buildHistoricalProgressionRecommendations({ routineDay: 1, exercises, history: [onlySkipped, noDetail], weightUnit: 'KG' }).length, 0, 'sin series completadas no hay recomendación');
const legacy = hist('d', '2026-11-10T15:00:00Z', { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: [{ set_number: 2, reps: 9, weight: 55, rir: 2 }] }] });
const mixed = buildHistoricalProgressionRecommendations({ routineDay: 1, exercises, history: [onlySkipped, legacy], weightUnit: 'KG' });
assert.equal(mixed[0].sourceSessionId, 'd', 'v1 sigue alimentando la progresión cuando lo más reciente es v2 sin series completadas');
console.log('verify-workout-performance-v2: OK');
