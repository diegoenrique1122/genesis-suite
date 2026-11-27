// Verificación sin base de datos del informe de ejecución de entrenamiento (solo lectura para el coach).
// Casos: sesión parcial, ceros registrados frente a ausencias, sesión sin detalle, datos no asociables a una serie,
// ejercicio con nombre distinto al de la rutina guardada y snapshot ilegible. No se infiere nada.
import assert from 'node:assert/strict';
import { buildSessionReport, formatLocalDate, summarizeTrainingHistory } from '../src/utils/trainingExecutionReport.js';

const ex = (name, sets) => ({ name, muscle: 'X', sets, reps: '8', rir: 2, restSets: '90s' });
const base = { id: 's1', routine_day: 1, local_date: '2026-11-20', time_zone: 'America/Bogota', completed_at: '2026-11-20T15:00:00Z', workout_snapshot: { day: 1, title: 'Día 1', exercises: [ex('Press de Banca', 4), ex('Remo con Barra', 3)] } };

// Sesión parcial: serie 1 con ceros registrados, serie 2 sin carga ni RIR, series 3 y 4 sin registro, ejercicio 2 sin nada.
const partial = buildSessionReport({ ...base, performance_data: { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: [{ set_number: 1, weight: 0, reps: 0, rir: 0 }, { set_number: 2, reps: 8 }] }] } });
assert.equal(partial.status, 'DETAIL');
assert.equal(partial.weightUnit, 'KG');
assert.equal(partial.exercises.length, 2);
const [p0, p1] = partial.exercises;
assert.deepEqual([p0.sets.length, p1.sets.length], [4, 3], 'se enumeran las series prescritas');
assert.deepEqual(p0.sets[0].weight, { state: 'RECORDED', value: 0 }, 'carga 0 es un valor registrado');
assert.deepEqual(p0.sets[0].reps, { state: 'RECORDED', value: 0 });
assert.deepEqual(p0.sets[0].rir, { state: 'RECORDED', value: 0 });
assert.equal(p0.sets[1].weight.state, 'ABSENT', 'carga ausente no es 0');
assert.equal(p0.sets[1].rir.state, 'ABSENT');
assert.equal(p0.sets[1].reps.value, 8);
assert.ok(p0.sets.slice(2).every((s) => s.weight.state === 'ABSENT' && s.reps.state === 'ABSENT' && s.rir.state === 'ABSENT'), 'series sin registrar: todo ausente');
assert.ok(p1.sets.every((s) => s.reps.state === 'ABSENT'), 'ejercicio omitido: todo ausente');
assert.equal(partial.orphans.length, 0);

// Sesión sin detalle: {} y exercises vacío y ejercicios sin series.
for (const perf of [{}, { schema_version: 1, weight_unit: 'LB', exercises: [] }, { schema_version: 1, weight_unit: 'LB', exercises: [{ exercise_index: 0, sets: [] }] }, null]) {
  const r = buildSessionReport({ ...base, performance_data: perf });
  assert.equal(r.status, 'NO_DETAIL', `sin detalle: ${JSON.stringify(perf)}`);
  assert.equal(r.exercises.length, 2, 'la rutina guardada se sigue mostrando');
}

// Serie sin número: no se asocia ni se infiere; sigue visible aparte.
const noNumber = buildSessionReport({ ...base, performance_data: { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ reps: 5 }] }] } });
assert.equal(noNumber.exercises[0].unassociated.length, 1);
assert.equal(noNumber.exercises[0].unassociated[0].reps.value, 5);
assert.ok(noNumber.exercises[0].sets.every((s) => s.reps.state === 'ABSENT'), 'no se atribuye a ninguna serie');
assert.ok(noNumber.exercises[0].limitations.length > 0);

// Serie repetida: ambigua, no se elige una.
const dup = buildSessionReport({ ...base, performance_data: { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 5 }, { set_number: 1, reps: 9 }] }] } });
assert.equal(dup.exercises[0].sets[0].reps.state, 'ABSENT');
assert.equal(dup.exercises[0].sets[0].ambiguous, true);

// Nombre distinto al de la rutina guardada, o índice fuera de rango: no se asocia.
const renamed = buildSessionReport({ ...base, performance_data: { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, exercise_name: 'Press Inclinado', sets: [{ set_number: 1, reps: 5 }] }, { exercise_index: 9, sets: [{ set_number: 1, reps: 3 }] }] } });
assert.equal(renamed.orphans.length, 2);
assert.ok(renamed.exercises[0].sets.every((s) => s.reps.state === 'ABSENT'));

// La rutina mostrada es la del snapshot, no una vigente: cambiar el plan no entra en la función.
assert.equal(partial.exercises[0].name, 'Press de Banca');

// Snapshot ilegible y unidades.
const broken = buildSessionReport({ ...base, workout_snapshot: null, performance_data: { weight_unit: 'STONE', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 1 }] }] } });
assert.equal(broken.snapshotValid, false);
assert.equal(broken.weightUnit, null);
assert.equal(broken.orphans.length, 1);

assert.equal(formatLocalDate('2026-11-20'), '20/11/2026');
assert.equal(formatLocalDate('x'), 'Fecha no disponible');
const mixed = buildSessionReport({
  ...base,
  performance_data: {
    schema_version: 2,
    weight_unit: 'LB',
    exercises: [{ exercise_index: 0, sets: [
      { set_number: 1, status: 'COMPLETED', weight: 44.092452436, reps: 10 },
      { set_number: 2, status: 'SKIPPED' },
      { set_number: 3, status: 'COMPLETED', reps: 8 },
      { set_number: 4, status: 'COMPLETED', weight: 0, reps: 10 },
    ] }],
  },
});
const [stats, incomplete, ambiguous, unsupported] = summarizeTrainingHistory([mixed, partial, dup, broken]);
assert.equal(stats.completedSets, 3);
assert.equal(stats.skippedSets, 1);
assert.equal(stats.volumeSets, 2, 'la carga cero cuenta como dato; la carga ausente no');
assert.ok(Math.abs(stats.volumeKg - 200) < 0.000001, 'convierte lb a kg antes de sumar');
assert.equal(incomplete.volumeSets, 0);
assert.equal(ambiguous.completedSets, 0);
assert.equal(unsupported.volumeSets, 0);

console.log('verify-training-report: OK');
