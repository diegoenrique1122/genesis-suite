// F7.6 · Paridad entre la validación del plan de entrenamiento en el navegador (trainingPlanIssue, solo avisa) y la del
// servidor (private.genesis_training_plan_issue, decide). Solo lectura: llama a una función inmutable con planes construidos
// aquí; no crea filas ni cuentas. Requiere el laboratorio con F7.6 aplicada:
//   GENESIS_LAB=genesis-f7 node scripts/lab/f76-plan-issue-parity.mjs
// Cubre cada código, los límites (1–7 sesiones, 12 ejercicios, longitudes, tamaño exacto de 65 536 bytes del texto jsonb) y
// las diferencias de JavaScript con PostgreSQL (btrim solo quita espacios, char_length cuenta caracteres, undefined no viaja).
import { F0_LAB, assertLocalTarget, fail, queryLocal } from './f0-lib.mjs';
import { jsonbTextBytes, trainingPlanIssue } from '../../src/utils/programDrafts.js';

if (F0_LAB.id !== 'genesis-f7') fail('solo para el laboratorio genesis-f7 (GENESIS_LAB=genesis-f7).');
assertLocalTarget();

const exercise = (extra = {}) => ({ name: 'Sentadilla', muscle: 'Cuádriceps', catalog_id: 'cat-1', sets: 3, reps: '8-10', rir: '2', restSets: '120 s', ...extra });
const day = (n, extra = {}) => ({ day: n, title: `Sesión ${n}`, focus: 'Pierna', week_day: n, exercises: [exercise(), exercise({ name: 'Remo', catalog_id: 'cat-2' })], ...extra });
const base = () => [day(1), day(2)];
const withDay = (patch) => { const plan = base(); plan[0] = { ...plan[0], ...patch }; return plan; };
const withExercise = (patch) => { const plan = base(); plan[0] = { ...plan[0], exercises: [{ ...plan[0].exercises[0], ...patch }] }; return plan; };
const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));
const repeat = (char, n) => char.repeat(n);
const EMOJI = '💪';

// Plan de 7 × 12 ejercicios cuyo texto jsonb ocupa exactamente `target` bytes (relleno multibyte + ASCII en un campo).
function sizedPlan(target) {
  const build = (k, r) => [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    day: n, title: `Día ${n}`, week_day: n,
    exercises: Array.from({ length: 12 }, (_, i) => exercise({ name: `E${n}.${i}`, execution: n === 1 && i === 0 ? repeat('é', k) + repeat('a', r) : repeat('é', k) })),
  }));
  let k = 0;
  while (k < 500 && jsonbTextBytes(build(k + 1, 0)) <= target) k += 1;
  const r = target - jsonbTextBytes(build(k, 0));
  if (r < 0 || k + r > 500) fail(`no se pudo construir un plan de ${target} bytes (k=${k}, r=${r}).`);
  const plan = build(k, r);
  if (jsonbTextBytes(plan) !== target) fail(`tamaño inesperado: ${jsonbTextBytes(plan)} ≠ ${target}.`);
  return plan;
}

const CASES = [
  ['válido', base()],
  ['no es lista (objeto)', {}],
  ['no es lista (null)', null],
  ['sin sesiones', []],
  ['8 sesiones', Array.from({ length: 8 }, (_, i) => day((i % 7) + 1, { week_day: null }))],
  ['7 sesiones', [1, 2, 3, 4, 5, 6, 7].map((n) => day(n))],
  ['tamaño exacto 65536', sizedPlan(65536)],
  ['tamaño 65537', sizedPlan(65537)],
  ['sesión como lista', [[], day(2)]],
  ['clave desconocida en la sesión', withDay({ notes: 'x' })],
  ['clave undefined en la sesión (no viaja)', withDay({ notes: undefined })],
  ['sin número de sesión', [without(day(1), 'day'), day(2)]],
  ['número como texto', withDay({ day: '1' })],
  ['número 0', withDay({ day: 0 })],
  ['número 8', withDay({ day: 8 })],
  ['número 1.5', withDay({ day: 1.5 })],
  ['número NaN (viaja como null)', withDay({ day: Number.NaN })],
  ['número duplicado', withDay({ day: 2 })],
  ['día de la semana 0', withDay({ week_day: 0 })],
  ['día de la semana como texto', withDay({ week_day: '3' })],
  ['día de la semana null', withDay({ week_day: null })],
  ['sin día de la semana', [without(day(1), 'week_day'), day(2)]],
  ['día de la semana duplicado', withDay({ week_day: 2 })],
  ['sin título', [without(day(1), 'title'), day(2)]],
  ['título solo espacios', withDay({ title: '   ' })],
  ['título tabulador (btrim no lo quita)', withDay({ title: '\t' })],
  ['título 80', withDay({ title: repeat('x', 80) })],
  ['título 81', withDay({ title: repeat('x', 81) })],
  ['título 80 + espacios', withDay({ title: ` ${repeat('x', 80)} ` })],
  ['título 80 emojis', withDay({ title: repeat(EMOJI, 80) })],
  ['título 81 emojis', withDay({ title: repeat(EMOJI, 81) })],
  ['título salto de línea + 80', withDay({ title: `\n${repeat('x', 80)}` })],
  ['título número', withDay({ title: 5 })],
  ['foco número', withDay({ focus: 5 })],
  ['foco null', withDay({ focus: null })],
  ['foco 160', withDay({ focus: repeat('f', 160) })],
  ['foco 161', withDay({ focus: repeat('f', 161) })],
  ['foco 160 emojis', withDay({ focus: repeat(EMOJI, 160) })],
  ['sin ejercicios (clave)', [without(day(1), 'exercises'), day(2)]],
  ['ejercicios no lista', withDay({ exercises: {} })],
  ['ejercicios vacíos', withDay({ exercises: [] })],
  ['12 ejercicios', withDay({ exercises: Array.from({ length: 12 }, (_, i) => exercise({ name: `E${i}` })) })],
  ['13 ejercicios', withDay({ exercises: Array.from({ length: 13 }, (_, i) => exercise({ name: `E${i}` })) })],
  ['ejercicio como lista', withDay({ exercises: [[]] })],
  ['ejercicio null', withDay({ exercises: [null] })],
  ['clave desconocida en el ejercicio', withExercise({ load: '80 kg' })],
  ['clave undefined en el ejercicio (no viaja)', withExercise({ load: undefined })],
  ['nombre vacío', withExercise({ name: '' })],
  ['nombre espacios', withExercise({ name: '  ' })],
  ['nombre número', withExercise({ name: 7 })],
  ['nombre 120', withExercise({ name: repeat('n', 120) })],
  ['nombre 121', withExercise({ name: repeat('n', 121) })],
  ['nombre 120 emojis', withExercise({ name: repeat(EMOJI, 120) })],
  ['series 0', withExercise({ sets: 0 })],
  ['series 10', withExercise({ sets: 10 })],
  ['series 11', withExercise({ sets: 11 })],
  ['series «10»', withExercise({ sets: '10' })],
  ['series «3 » (btrim)', withExercise({ sets: '3 ' })],
  ['series «3\\t»', withExercise({ sets: '3\t' })],
  ['series 3.5', withExercise({ sets: 3.5 })],
  ['series true', withExercise({ sets: true })],
  ['series NaN', withExercise({ sets: Number.NaN })],
  ['series null', withExercise({ sets: null })],
  ['repeticiones vacías', withExercise({ reps: '' })],
  ['repeticiones espacio', withExercise({ reps: ' ' })],
  ['repeticiones número', withExercise({ reps: 8 })],
  ['repeticiones 20', withExercise({ reps: repeat('r', 20) })],
  ['repeticiones 21', withExercise({ reps: repeat('r', 21) })],
  ['repeticiones 20 emojis', withExercise({ reps: repeat(EMOJI, 20) })],
  ['repeticiones null', withExercise({ reps: null })],
  ['sin RIR', [{ ...day(1), exercises: [without(exercise(), 'rir')] }, day(2)]],
  ['sin descanso', [{ ...day(1), exercises: [without(exercise(), 'restSets')] }, day(2)]],
  ['músculo 60', withExercise({ muscle: repeat('m', 60) })],
  ['músculo 61', withExercise({ muscle: repeat('m', 61) })],
  ['región 41', withExercise({ muscle_region: repeat('m', 41) })],
  ['catálogo 121', withExercise({ catalog_id: repeat('c', 121) })],
  ['material 61', withExercise({ equipment: repeat('e', 61) })],
  ['patrón 81', withExercise({ movement_pattern: repeat('p', 81) })],
  ['tipo 41', withExercise({ type: repeat('t', 41) })],
  ['técnica 80 emojis', withExercise({ technique: repeat(EMOJI, 80) })],
  ['técnica 81', withExercise({ technique: repeat('t', 81) })],
  ['ejecución 500', withExercise({ execution: repeat('x', 500) })],
  ['ejecución 501', withExercise({ execution: repeat('x', 501) })],
  ['músculo número', withExercise({ muscle: 12345 })],
];

const dollar = (json) => {
  let tag = 'p';
  while (json.includes(`$${tag}$`)) tag += 'p';
  return `$${tag}$${json}$${tag}$`;
};
const values = CASES.map(([, plan], i) => `(${i}, ${dollar(JSON.stringify(plan))}::jsonb)`).join(',\n');
const sql = `select i, coalesce(private.genesis_training_plan_issue(p, true), '-'), coalesce(private.genesis_training_plan_issue(p, false), '-')
  from (values ${values}) v(i, p) order by i;`;
const server = new Map(queryLocal(sql).map(([i, strict, lax]) => [Number(i), { strict, lax }]));

let failures = 0;
const seen = new Set();
CASES.forEach(([label, plan], i) => {
  const browser = { strict: trainingPlanIssue(plan, true) ?? '-', lax: trainingPlanIssue(plan, false) ?? '-' };
  const db = server.get(i);
  const ok = db && db.strict === browser.strict && db.lax === browser.lax;
  if (!ok) failures += 1;
  seen.add(browser.strict).add(browser.lax);
  console.log(`  ${ok ? '✓' : '✗'} ${label.padEnd(44)} ${browser.strict}/${browser.lax}${ok ? '' : ` ≠ servidor ${db?.strict}/${db?.lax}`}`);
});
const ALL = ['-', 'PLAN_NOT_ARRAY', 'PLAN_DAY_COUNT', 'PLAN_TOO_LARGE', 'PLAN_DAY_INVALID', 'PLAN_DAY_NUMBER', 'PLAN_DAY_DUPLICATE', 'PLAN_WEEK_DAY',
  'PLAN_WEEK_DAY_DUPLICATE', 'PLAN_DAY_TITLE', 'PLAN_DAY_FOCUS', 'PLAN_EXERCISES_INVALID', 'PLAN_DAY_EMPTY', 'PLAN_EXERCISE_INVALID',
  'PLAN_EXERCISE_NAME', 'PLAN_EXERCISE_SETS', 'PLAN_EXERCISE_REPS', 'PLAN_EXERCISE_RIR', 'PLAN_EXERCISE_RESTSETS', 'PLAN_EXERCISE_FIELD_LENGTH'];
const uncovered = ALL.filter((code) => !seen.has(code));
console.log(`\nF7.6 paridad del plan: ${CASES.length - failures}/${CASES.length} casos iguales; códigos sin cubrir: ${uncovered.length ? uncovered.join(', ') : 'ninguno'}.`);
if (failures || uncovered.length) process.exit(1);
