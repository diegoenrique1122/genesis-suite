// Verificación sin base de datos de la compuerta de compilación de la escritura v2 de Trainer Pro (VITE_TRAINER_PRO_V2_WRITE).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TRAINER_PRO_V2_WRITE_VARIABLE, isTrainerProV2WriteEnabled, parseBuildFlag } from '../src/utils/trainerProFlags.js';
import { buildWorkoutPerformanceData } from '../src/utils/workoutPerformanceData.js';

const V = TRAINER_PRO_V2_WRITE_VARIABLE;
assert.equal(V, 'VITE_TRAINER_PRO_V2_WRITE');

// Apagada por defecto: ausente, vacía o cualquier valor distinto de «true».
for (const env of [undefined, null, {}, { [V]: undefined }, { [V]: '' }, { [V]: ' ' }, { [V]: 'false' }, { [V]: '0' }, { [V]: '1' }, { [V]: 'yes' }, { [V]: 'on' }, { [V]: true }, { [V]: 1 }, { OTRA: 'true' }]) {
  assert.equal(isTrainerProV2WriteEnabled(env), false, `apagada con ${JSON.stringify(env)}`);
}
// Encendida solo con «true» (sin distinguir mayúsculas ni espacios).
for (const value of ['true', 'TRUE', ' True ', 'true\n']) {
  assert.equal(isTrainerProV2WriteEnabled({ [V]: value }), true, `encendida con ${JSON.stringify(value)}`);
}
assert.equal(parseBuildFlag('true'), true);
assert.equal(parseBuildFlag(undefined), false);

// La pantalla usa la compuerta y no reintenta en formato 1 (revisión del código).
const read = (f) => readFileSync(resolve(import.meta.dirname, '..', f), 'utf8');
const page = read('src/pages/AppTrainerPro.jsx');
assert.ok(page.includes("isTrainerProV2WriteEnabled"), 'AppTrainerPro lee la compuerta');
assert.ok(page.includes('schemaVersion: V2_WRITE ? 2 : 1'), 'el formato depende de la compuerta');
assert.ok(page.includes('substitutions: V2_WRITE ? substitutionData : {}'), 'sin compuerta no se envían sustituciones');
assert.ok(page.includes('contractRevision: V2_WRITE ? F5_CONTRACT_REVISION : null'), 'la revisión auditada F5 solo con la compuerta encendida');
assert.ok(page.includes('omissions: V2_WRITE ? omissionData : {}'), 'sin compuerta no se envían motivos de omisión');
const calls = (page.match(/await\s*\n?\s*completeTrainingSession\s*\(/g) || []).length;
assert.equal(calls, 1, 'una sola llamada de guardado en la pantalla (sin reintento en otro formato)');
const service = read('src/services/trainingExecutionService.js');
assert.equal((service.match(/supabase\s*\n?\s*\.rpc\(|supabase\.rpc\(/g) || []).length, 1, 'el servicio llama a la RPC una sola vez');
assert.ok(!/\bfor\s*\(|\bwhile\s*\(|\bretry\b|schema_version/i.test(service.replace(/\/\/.*$/gm, '')), 'el servicio no reintenta ni reescribe el formato');

// Con la compuerta apagada el constructor produce el formato 1 sin estado por serie ni sustituciones.
const routine = { exercises: [{ name: 'Press de Banca', sets: 3 }, { name: 'Remo con Barra', sets: 2 }] };
const data = { '1:0:1': { weight: '60', reps: '8', rir: '1' }, '1:0:2': { skipped: true } };
const off = buildWorkoutPerformanceData({ routineDay: 1, routine, executionData: data, weightUnit: 'KG', schemaVersion: 1, substitutions: {} });
assert.deepEqual(off, { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 8, weight: 60, rir: 1 }] }] });
assert.deepEqual(buildWorkoutPerformanceData({ routineDay: 1, routine, executionData: {}, weightUnit: 'KG', schemaVersion: 1 }), {}, 'v1 sin datos: {} como antes');
console.log('verify-trainer-pro-flag: OK');
