// Verificación sin navegador del resumen de cambios heredados sin guardar (src/utils/legacyEdits.js) y de que su uso en ElArquitecto solo informa:
// no escribe, no envía y no reintenta nada.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_GOAL, summarizeLegacyEdits } from '../src/utils/legacyEdits.js';

const none = { proteins: [], carbs: [], fats: [] };
// Recalibración
assert.equal(summarizeLegacyEdits({ showRecalibration: true, recalWeight: '', recalGoal: DEFAULT_GOAL, selectedFoods: none, storedWeight: null, storedGoal: null }), null, 'sin cambios: sin aviso');
assert.deepEqual(summarizeLegacyEdits({ showRecalibration: true, recalWeight: '83', recalGoal: DEFAULT_GOAL, selectedFoods: none, storedWeight: null, storedGoal: null }).items, ['Peso escrito: 83']);
assert.equal(summarizeLegacyEdits({ showRecalibration: true, recalWeight: 80, recalGoal: 'Ganancia Muscular', selectedFoods: none, storedWeight: '80', storedGoal: 'Ganancia Muscular' }), null, 'igual a lo guardado: sin aviso');
assert.deepEqual(summarizeLegacyEdits({ showRecalibration: true, recalWeight: '80', recalGoal: 'Ganancia Muscular', selectedFoods: none, storedWeight: 80, storedGoal: 'Pérdida de Grasa' }).items, ['Objetivo elegido: Ganancia Muscular'], 'solo cambia el objetivo');
assert.deepEqual(summarizeLegacyEdits({ showRecalibration: true, recalWeight: ' 83 ', recalGoal: 'Ganancia Muscular', selectedFoods: none, storedWeight: 80, storedGoal: null }).items, ['Peso escrito: 83', 'Objetivo elegido: Ganancia Muscular']);
// Laboratorio de alimentos
assert.deepEqual(summarizeLegacyEdits({ showFoodLab: true, selectedFoods: { proteins: ['a', 'b'], carbs: ['c', 'd'], fats: ['e', 'f'] } }).items, ['Alimentos elegidos: 6']);
assert.equal(summarizeLegacyEdits({ showFoodLab: true, selectedFoods: none }), null, 'laboratorio sin selección: sin aviso');
// Lo que no está en pantalla no se informa
assert.equal(summarizeLegacyEdits({ showRecalibration: false, showFoodLab: false, recalWeight: '90', selectedFoods: { proteins: ['a'], carbs: [], fats: [] } }), null, 'una pantalla que no se mostraba no genera aviso');
assert.equal(summarizeLegacyEdits(), null);
assert.equal(summarizeLegacyEdits({ showFoodLab: true, selectedFoods: undefined }), null, 'datos ausentes: sin aviso ni error');

// Estáticos sobre ElArquitecto: el aviso solo se muestra y se cierra; la revalidación y el rechazo FROZEN no escriben ni envían nada.
const src = readFileSync(new URL('../src/pages/ElArquitecto.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = src.indexOf('const revalidation = startRevalidation({');
const end = src.indexOf('return () => revalidation.stop();', start);
assert.ok(start > 0 && end > start, 'se localiza la revalidación de la puerta');
const effectBody = src.slice(start, end);
assert.ok(!/\.update\(|\.insert\(|\.upsert\(|\.delete\(|\.rpc\(/.test(effectBody), 'la revalidación solo lee (sin escrituras ni RPC)');
assert.match(effectBody, /if \(data\) setLegacyEditsNotice\(summarizeLegacyEdits\(formRef\.current\)\);/, 'el aviso se prepara solo cuando el servidor confirma el programa');
assert.match(effectBody, /await fetchAthleteData\(\)/, 'y se recarga con la función de siempre');
assert.equal((src.match(/setLegacyEditsNotice\(summarizeLegacyEdits\(formRef\.current\)\)/g) || []).length, 3, 'revalidación + los dos rechazos FROZEN usan el mismo resumen');
assert.match(src, /data-testid="legacy-edits-notice"/);
assert.match(src, /NO se guardó y ya no se puede guardar desde esta pantalla/, 'el aviso dice que no se guardó');
assert.ok(!/setTimeout|setInterval/.test(effectBody), 'sin temporizadores propios');
console.log('verify-legacy-edits OK');
