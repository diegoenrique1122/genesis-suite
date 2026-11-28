import { routineDraftIssue } from '../src/utils/coachRoutineDraft.js';
import { uiText } from '../src/i18n/interfaceText.js';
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

// handleApproveRoutine (ClientProfile): se ejecuta el cuerpo REAL de la función con un cliente simulado. Éxito = exactamente una fila;
// 0 filas no es un guardado (mensaje claro, estado mostrado intacto); un error del servidor conserva su aviso de siempre.
{
  const text = readFileSync(new URL('../src/pages/ClientProfile.jsx', import.meta.url), 'utf8');
  const start = text.indexOf('const handleApproveRoutine = async () => {');
  assert.ok(start >= 0, 'existe handleApproveRoutine');
  const close = text.slice(start).search(/\r?\n  \};/);
  assert.ok(close > 0, 'se encuentra el final de handleApproveRoutine');
  const source = text.slice(start + 'const handleApproveRoutine = '.length, start + close + text.slice(start + close).indexOf('}') + 1);
  assert.ok(/requireWrittenRow\(/.test(source) && /\.select\('id'\)/.test(source), 'handleApproveRoutine comprueba la fila escrita y la pide con select');
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const build = (response) => {
    const seen = { alerts: [], athlete: null, status: null, update: null, filters: [], selected: null };
    const supabase = { from: (table) => ({ update: (values) => { seen.update = { table, values }; return { eq: (f, v) => { seen.filters.push([f, v]); return { select: (cols) => { seen.selected = cols; return Promise.resolve(response); } }; } }; } }) };
    const run = new AsyncFunction('supabase', 'requireWrittenRow', 'isNoRows', 'uiText', 'locale', 'routineDraftIssue', 'editablePlan', 'coachNote', 'athlete', 'setAthlete', 'setRoutineStatus', 'alert', `return (${source})();`);
    return { seen, call: () => run(supabase, requireWrittenRow, isNoRows, uiText, 'es', routineDraftIssue, [{ day: 1, exercises:[{name:'Press',sets:3,reps:'10',rir:2,restSets:'90s'}] }], 'nota', { id: 'a1', routine_status: 'PENDING_AUDIT' }, (v) => { seen.athlete = v; }, (v) => { seen.status = v; }, (m) => seen.alerts.push(m)) };
  };
  const ok = build({ data: [{ id: 'a1' }], error: null });
  await ok.call();
  assert.deepEqual([ok.seen.update.table, ok.seen.update.values.routine_status, ok.seen.update.values.coach_note, ok.seen.filters[0], ok.seen.selected], ['athletes_profile', 'APPROVED', 'nota', ['id', 'a1'], 'id'], 'el contrato de aprobación no cambió');
  assert.deepEqual(ok.seen.alerts, ['✅ Protocolo Élite Guardado y Aprobado.'], 'una fila: aviso de éxito');
  assert.equal(ok.seen.status, 'APPROVED'); assert.equal(ok.seen.athlete.routine_status, 'APPROVED', 'una fila: el estado mostrado cambia');
  for (const [name, response] of [['arreglo vacío', { data: [], error: null }], ['null', { data: null, error: null }], ['dos filas', { data: [{ id: 1 }, { id: 2 }], error: null }]]) {
    const zero = build(response);
    await zero.call();
    assert.equal(zero.seen.alerts.length, 1, `${name}: un solo aviso`);
    assert.equal(zero.seen.alerts[0], 'No se pudo confirmar que se guardara la aprobación. El estado mostrado no cambió; recarga la página para comprobar el resultado antes de reintentar', `${name}: mensaje exacto`);
    assert.ok(!/✅|Aprobado/.test(zero.seen.alerts[0]), `${name}: sin éxito`);
    assert.equal(zero.seen.status, null, `${name}: no cambia routineStatus`); assert.equal(zero.seen.athlete, null, `${name}: no cambia el atleta mostrado`);
  }
  const boom = build({ data: null, error: new Error('permission denied for table athletes_profile') });
  await boom.call();
  assert.deepEqual(boom.seen.alerts, ['❌ Error de guardado.'], 'error del servidor: aviso de siempre, sin texto crudo');
  assert.equal(boom.seen.status, null); assert.equal(boom.seen.athlete, null, 'error del servidor: estado intacto');
}
console.log('verify-write-result OK');
