// Verificación sin base de datos: resultado real de una escritura (0 filas no es un guardado) y ausencia de alertas o
// herramientas de ejemplo sembradas como si fueran del coach.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NO_ROWS, NoRowsError, isNoRows, requireWrittenRow } from '../src/utils/writeResult.js';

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

// Las pantallas no siembran el ejemplo del 70 % ni herramientas de muestra.
for (const file of ['src/pages/ElArquitecto.jsx', 'src/pages/ClientProfile.jsx']) {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  assert.ok(!/70%/.test(text), `${file}: no debe contener la regla de ejemplo del 70 %`);
  assert.ok(!/id: 'def1'/.test(text), `${file}: no debe sembrar la alerta predeterminada`);
  assert.ok(!/Aquí va la teoría científica del coach/.test(text) && !/Detalle de la metodología de suplementación/.test(text), `${file}: no debe sembrar herramientas de ejemplo`);
  assert.ok(/requireWrittenRow/.test(text), `${file}: debe comprobar el resultado real de sus escrituras`);
}
console.log('verify-write-result OK');
