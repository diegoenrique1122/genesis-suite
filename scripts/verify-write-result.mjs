// Verificación sin base de datos: resultado real de una escritura (0 filas no es un guardado) y ausencia de alertas o
// herramientas de ejemplo sembradas como si fueran del coach.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ISOLATION_MESSAGE, NO_ROWS, NoRowsError, SERIALIZATION_MESSAGE, describeConcurrencyError, isIsolationUnsupported, isNoRows, isOpenProgramExists, isSerializationFailure, requireWrittenRow } from '../src/utils/writeResult.js';

const attempt = (result) => {
  try { return { row: requireWrittenRow(result) }; } catch (error) { return { error }; }
};

assert.deepEqual(attempt({ data: [{ id: 'a' }], error: null }).row, { id: 'a' }, 'una fila es un guardado');
for (const [name, result] of [['vacío', { data: [], error: null }], ['null', { data: null, error: null }], ['undefined', {}], ['dos filas', { data: [{ id: 1 }, { id: 2 }], error: null }]]) {
  const { error } = attempt(result);
  assert.ok(error instanceof NoRowsError && isNoRows(error) && error.code === NO_ROWS, `${name}: debe ser NoRowsError`);
}
const boom = new Error('GENESIS_NUTRITION_LEGACY_FROZEN');
assert.equal(attempt({ data: [], error: boom }).error, boom, 'el error explícito gana sobre 0 filas');
assert.ok(!isNoRows(boom) && !isNoRows(null) && !isNoRows(undefined), 'un rechazo explícito no es NoRows');

// Errores de concurrencia: mensaje claro y ningún reintento automático.
assert.ok(isSerializationFailure({ code: '40001' }) && isSerializationFailure({ code: '40P01' }) && !isSerializationFailure({ code: '23514' }) && !isSerializationFailure(null));
assert.equal(describeConcurrencyError({ code: '40001', message: 'could not serialize access due to concurrent update' }), SERIALIZATION_MESSAGE);
assert.equal(describeConcurrencyError({ code: '40P01' }), SERIALIZATION_MESSAGE);
assert.ok(!SERIALIZATION_MESSAGE.includes('could not'), 'no se muestra texto crudo del servidor');
const iso = { code: 'P0001', message: 'GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED', details: 'x' };
assert.ok(isIsolationUnsupported(iso) && describeConcurrencyError(iso) === ISOLATION_MESSAGE);
assert.equal(describeConcurrencyError({ code: 'P0001', message: 'GENESIS_NUTRITION_LEGACY_FROZEN' }), null, 'FROZEN tiene su propio mensaje');
assert.equal(describeConcurrencyError(new Error('otro')), null);
assert.ok(isOpenProgramExists({ message: 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS' }) && !isOpenProgramExists({ message: 'x' }));
for (const file of ['src/pages/ElArquitecto.jsx', 'src/pages/ClientProfile.jsx']) {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  assert.ok(/describeConcurrencyError/.test(text), `${file}: debe traducir los errores de concurrencia`);
  assert.ok(!/setTimeout\([^)]*(activate|rpc)/i.test(text) && !/retry\w*\(/i.test(text.replace(/reintentar/gi, '')), `${file}: no debe reintentar escrituras automáticamente`);
}

// Las pantallas no siembran el ejemplo del 70 % ni herramientas de muestra.
for (const file of ['src/pages/ElArquitecto.jsx', 'src/pages/ClientProfile.jsx']) {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  assert.ok(!/70%/.test(text), `${file}: no debe contener la regla de ejemplo del 70 %`);
  assert.ok(!/id: 'def1'/.test(text), `${file}: no debe sembrar la alerta predeterminada`);
  assert.ok(!/Aquí va la teoría científica del coach/.test(text) && !/Detalle de la metodología de suplementación/.test(text), `${file}: no debe sembrar herramientas de ejemplo`);
  assert.ok(/requireWrittenRow/.test(text), `${file}: debe comprobar el resultado real de sus escrituras`);
}
console.log('verify-write-result OK');
