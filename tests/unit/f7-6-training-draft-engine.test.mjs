// F7.6 · Motor determinista del borrador de entrenamiento (training-rules/2026-12-v1).
import assert from 'node:assert/strict';
import test from 'node:test';
import { COACH_EXERCISE_CATALOG } from '../../src/data/coachExerciseCatalog.js';
import {
  buildTrainingDraft, DAY_CAPS, parseEquipment, reportsLimitation, TRAINING_ENGINE_VERSION, TRAINING_RULES_VERSION, WEEKDAY_LAYOUT,
} from '../../src/utils/trainingDraftEngine.js';

const inputs = (training = {}, extra = {}) => ({
  goal: 'MUSCLE_GAIN',
  injuries: null,
  training: { experience: 'INTERMEDIATE', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio completo', limitations: '', ...training },
  age: 30,
  ...extra,
});
const catalogIds = new Set(COACH_EXERCISE_CATALOG.map((entry) => entry.id));
const ALLOWED_DAY_KEYS = new Set(['day', 'title', 'focus', 'week_day', 'exercises']);
const ALLOWED_EXERCISE_KEYS = new Set(['name', 'muscle', 'muscle_region', 'catalog_id', 'equipment', 'movement_pattern', 'type', 'sets',
  'reps', 'rir', 'restSets', 'technique', 'execution']);

// Mismo contrato que valida private.genesis_training_plan_issue (con ejercicios obligatorios).
function assertPlanContract(plan) {
  assert.ok(Array.isArray(plan) && plan.length >= 1 && plan.length <= 7);
  const days = new Set();
  const weekDays = new Set();
  for (const day of plan) {
    assert.deepEqual(Object.keys(day).filter((k) => !ALLOWED_DAY_KEYS.has(k)), []);
    assert.ok(Number.isInteger(day.day) && day.day >= 1 && day.day <= 7 && !days.has(day.day));
    days.add(day.day);
    assert.ok(Number.isInteger(day.week_day) && day.week_day >= 1 && day.week_day <= 7 && !weekDays.has(day.week_day));
    weekDays.add(day.week_day);
    assert.ok(day.title.trim().length >= 1 && day.title.length <= 80);
    assert.ok(day.exercises.length >= 1 && day.exercises.length <= 12);
    for (const exercise of day.exercises) {
      assert.deepEqual(Object.keys(exercise).filter((k) => !ALLOWED_EXERCISE_KEYS.has(k)), []);
      assert.ok(catalogIds.has(exercise.catalog_id), `ejercicio fuera del catálogo: ${exercise.name}`);
      assert.match(String(exercise.sets), /^([1-9]|10)$/);
      for (const key of ['reps', 'rir', 'restSets']) assert.ok(String(exercise[key]).trim().length >= 1 && String(exercise[key]).length <= 20);
    }
  }
}

test('determinista: mismas entradas, mismo plan y misma explicación', () => {
  const a = buildTrainingDraft({ inputs: inputs() });
  const b = buildTrainingDraft({ inputs: inputs() });
  assert.deepEqual(a, b);
  assert.equal(a.engineVersion, TRAINING_ENGINE_VERSION);
  assert.equal(a.rulesVersion, TRAINING_RULES_VERSION);
  assert.equal(a.rationale.generatedAt, undefined);
  assert.equal(buildTrainingDraft({ inputs: inputs(), now: '2026-12-09T10:00:00Z' }).rationale.generatedAt, '2026-12-09T10:00:00.000Z');
});

test('READY con gimnasio: torso/pierna en 4 días, descansos, dosis por experiencia y repeticiones por objetivo', () => {
  const r = buildTrainingDraft({ inputs: inputs() });
  assert.equal(r.status, 'READY');
  assertPlanContract(r.plan);
  assert.equal(r.plan.length, 4);
  assert.deepEqual(r.plan.map((d) => d.week_day), WEEKDAY_LAYOUT[4]);
  assert.deepEqual(r.rationale.split.restWeekDays, [3, 6, 7]);
  assert.equal(r.rationale.split.code, 'UPPER_LOWER_4');
  assert.deepEqual(r.plan.map((d) => d.title), ['Torso (Upper A)', 'Pierna (Lower A)', 'Torso (Upper B)', 'Pierna (Lower B)']);
  const first = r.plan[0].exercises[0];
  assert.equal(first.name, 'Press de Banca');
  assert.equal(first.sets, 3);
  assert.equal(first.reps, '6-10');
  assert.equal(first.rir, '2');
  assert.equal(first.restSets, '120s');
  // La segunda sesión del mismo tipo varía los ejercicios cuando el catálogo lo permite.
  assert.notDeepEqual(r.plan[0].exercises.map((e) => e.name), r.plan[2].exercises.map((e) => e.name));
  assert.equal(r.rationale.load, 'COACH_TO_SET');
  assert.ok(r.plan.every((d) => d.exercises.every((e) => !/kg|carga/i.test(JSON.stringify(e)))));
});

test('días por experiencia: el principiante no pasa de 4 y se explica; 3 días = cuerpo completo o empuje/tracción/pierna', () => {
  const beginner = buildTrainingDraft({ inputs: inputs({ experience: 'BEGINNER', daysPerWeek: '6' }) });
  assert.equal(beginner.plan.length, DAY_CAPS.BEGINNER);
  assert.equal(beginner.rationale.split.cappedBy, 'EXPERIENCE');
  assert.equal(beginner.plan[0].exercises[0].sets, 3);
  assert.equal(beginner.plan[0].exercises[0].rir, '3');
  assert.equal(buildTrainingDraft({ inputs: inputs({ experience: 'BEGINNER', daysPerWeek: '3' }) }).rationale.split.code, 'FULL_BODY_3');
  assert.equal(buildTrainingDraft({ inputs: inputs({ experience: 'ADVANCED', daysPerWeek: '3' }) }).rationale.split.code, 'PUSH_PULL_LEGS_3');
  const advanced = buildTrainingDraft({ inputs: inputs({ experience: 'ADVANCED', daysPerWeek: '7', sessionMinutes: '90' }) });
  assert.equal(advanced.plan.length, 6);
  assert.equal(advanced.plan[0].exercises[0].sets, 4);
  assert.equal(advanced.plan[0].exercises[0].rir, '1-2');
  for (const days of [1, 2, 3, 4, 5, 6]) {
    const r = buildTrainingDraft({ inputs: inputs({ experience: 'ADVANCED', daysPerWeek: String(days) }) });
    assert.equal(r.plan.length, days);
    assertPlanContract(r.plan);
  }
});

test('minutos por sesión: menos tiempo, menos ejercicios (mínimo 3, máximo 6)', () => {
  const short = buildTrainingDraft({ inputs: inputs({ sessionMinutes: '30' }) });
  const long = buildTrainingDraft({ inputs: inputs({ sessionMinutes: '120' }) });
  assert.ok(short.plan.every((d) => d.exercises.length === 3));
  assert.ok(long.plan.every((d) => d.exercises.length >= 5 && d.exercises.length <= 6));
  assert.equal(short.rationale.session.tight, true);
});

test('equipamiento en casa: solo lo que hay; sin gimnasio no aparecen máquinas, poleas ni equipo sin especificar', () => {
  const r = buildTrainingDraft({ inputs: inputs({ equipment: 'Tengo mancuernas y bandas elásticas en casa' }) });
  assert.equal(r.status, 'READY');
  assertPlanContract(r.plan);
  const equipment = new Set(r.plan.flatMap((d) => d.exercises.map((e) => COACH_EXERCISE_CATALOG.find((c) => c.id === e.catalog_id).equipment)));
  for (const code of equipment) assert.ok(['DUMBBELL', 'BAND', 'BODYWEIGHT'].includes(code), code);
  assert.deepEqual(parseEquipment('Barra de dominadas y peso corporal').allowed, ['BODYWEIGHT']);
  assert.equal(parseEquipment('Barra de dominadas y peso corporal').pullUpBar, true);
  assert.ok(parseEquipment('barra olímpica y discos').allowed.includes('BARBELL'));
  assert.equal(parseEquipment('Full gym').environment, 'GYM');
});

test('equipamiento no reconocido: solo peso corporal y requiere revisión', () => {
  const r = buildTrainingDraft({ inputs: inputs({ equipment: 'kettlebells y TRX' }) });
  assert.equal(r.status, 'REVIEW_REQUIRED');
  assert.ok(r.rationale.reviewReasons.includes('EQUIPMENT_UNRECOGNIZED'));
  assertPlanContract(r.plan);
  const equipment = new Set(r.plan.flatMap((d) => d.exercises.map((e) => COACH_EXERCISE_CATALOG.find((c) => c.id === e.catalog_id).equipment)));
  assert.deepEqual([...equipment], ['BODYWEIGHT']);
  assert.ok(!r.plan.some((d) => d.exercises.some((e) => e.name === 'Dominadas')), 'sin barra no hay dominadas');
});

test('limitaciones o lesiones informadas: borrador completo que requiere revisión; «ninguna» no cuenta', () => {
  assert.equal(reportsLimitation('Ninguna'), false);
  assert.equal(reportsLimitation('  NO  '), false);
  assert.equal(reportsLimitation('Dolor en el hombro derecho'), true);
  const r = buildTrainingDraft({ inputs: inputs({ limitations: 'Molestia lumbar' }) });
  assert.equal(r.status, 'REVIEW_REQUIRED');
  assert.equal(r.rationale.reason, 'LIMITATIONS_REPORTED');
  assertPlanContract(r.plan);
  assert.equal(JSON.stringify(r.rationale).includes('lumbar'), false, 'la explicación no copia el texto clínico');
  const injured = buildTrainingDraft({ inputs: inputs({}, { injuries: 'Rodilla operada en 2024' }) });
  assert.equal(injured.status, 'REVIEW_REQUIRED');
  assert.equal(buildTrainingDraft({ inputs: inputs({ limitations: 'ninguna' }, { injuries: 'No' }) }).status, 'READY');
});

test('objetivo heredado ambiguo o desconocido: repeticiones de mantenimiento y revisión', () => {
  const ambiguous = buildTrainingDraft({ inputs: inputs({}, { goal: 'Recomposición' }) });
  assert.equal(ambiguous.status, 'REVIEW_REQUIRED');
  assert.ok(ambiguous.rationale.reviewReasons.includes('GOAL_AMBIGUOUS'));
  assert.equal(ambiguous.rationale.dosing.repsFrom, 'DEFAULT_MAINTENANCE');
  assert.equal(ambiguous.plan[0].exercises[0].reps, '8-12');
  const legacy = buildTrainingDraft({ inputs: inputs({}, { goal: 'Pérdida de Grasa' }) });
  assert.equal(legacy.status, 'READY');
  assert.equal(legacy.plan[0].exercises[0].reps, '8-12');
  assert.equal(legacy.plan[0].exercises.at(-1).reps, '12-15');
  assert.ok(buildTrainingDraft({ inputs: inputs({}, { goal: null }) }).rationale.reviewReasons.includes('GOAL_UNKNOWN'));
});

test('faltan datos: sin plan y con la lista exacta de lo que falta', () => {
  const none = buildTrainingDraft({ inputs: { goal: 'FAT_LOSS', injuries: null, training: null } });
  assert.equal(none.status, 'NEEDS_DATA');
  assert.equal(none.plan, null);
  assert.deepEqual(none.rationale.missing, ['experience', 'daysPerWeek', 'sessionMinutes', 'equipment']);
  assert.equal(none.rationale.reason, 'MISSING_DATA');
  const partial = buildTrainingDraft({ inputs: inputs({ sessionMinutes: '', equipment: '   ' }) });
  assert.deepEqual(partial.rationale.missing, ['sessionMinutes', 'equipment']);
  assert.equal(buildTrainingDraft({ inputs: inputs({ daysPerWeek: '9' }) }).status, 'NEEDS_DATA');
  assert.equal(buildTrainingDraft({ inputs: inputs({ experience: 'EXPERT' }) }).status, 'NEEDS_DATA');
});

test('edad fuera de 18–70: requiere revisión', () => {
  assert.ok(buildTrainingDraft({ inputs: inputs({}, { age: 16 }) }).rationale.reviewReasons.includes('AGE_REVIEW'));
  assert.equal(buildTrainingDraft({ inputs: inputs({}, { age: 45 }) }).status, 'READY');
});
