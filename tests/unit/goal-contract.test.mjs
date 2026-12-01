// F1 · Contrato central de objetivos: códigos estables, etiquetas ES/EN, valores heredados y estimadores existentes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GOAL_CODES,
  GOAL_LABELS,
  GOAL_NUTRITION_RULES,
  GOAL_STATUS,
  goalClarificationNote,
  goalLabel,
  goalNeedsClarification,
  goalOptions,
  goalReviewMessage,
  isCanonicalGoal,
  isSameGoal,
  nutritionRuleForGoal,
  preselectableGoalCode,
  resolveGoal,
} from '../../src/utils/goalContract.js';
import { legacyMacroTotals } from '../../src/utils/legacyMacros.js';
import { calculateNutritionTargets } from '../../src/utils/nutritionProposal.js';
import { surveyDraft } from '../../src/utils/nutritionSurvey.js';

test('cuatro códigos estables con etiqueta en español e inglés', () => {
  assert.deepEqual([...GOAL_CODES], ['MAINTENANCE', 'MUSCLE_GAIN', 'RECOMPOSITION', 'FAT_LOSS']);
  for (const code of GOAL_CODES) {
    assert.ok(GOAL_LABELS[code].es && GOAL_LABELS[code].en, code);
    assert.notEqual(GOAL_LABELS[code].es, GOAL_LABELS[code].en, `${code}: etiquetas traducidas`);
    assert.equal(resolveGoal(code).status, GOAL_STATUS.CANONICAL);
    assert.equal(isCanonicalGoal(code), true);
  }
  assert.equal(goalLabel('MAINTENANCE', 'es'), 'Equilibrio / mantenimiento');
  assert.equal(goalLabel('FAT_LOSS', 'en'), 'Fat loss while preserving muscle');
  assert.equal(goalLabel('RECOMPOSITION', 'en-US'), 'Body recomposition');
});

test('las opciones usan el código como valor y la etiqueta solo para mostrar', () => {
  const es = goalOptions('es');
  const en = goalOptions('en');
  assert.deepEqual(es.map((o) => o.value), [...GOAL_CODES]);
  assert.deepEqual(en.map((o) => o.value), [...GOAL_CODES], 'el idioma no cambia el identificador');
  assert.notDeepEqual(es.map((o) => o.label), en.map((o) => o.label));
  // Una etiqueta traducida nunca se interpreta como identificador.
  for (const option of [...es, ...en]) assert.notEqual(resolveGoal(option.label).status, GOAL_STATUS.CANONICAL, option.label);
});

test('heredados inequívocos: se interpretan sin convertir el valor guardado', () => {
  const fat = resolveGoal('Pérdida de Grasa');
  assert.equal(fat.status, GOAL_STATUS.LEGACY);
  assert.equal(fat.code, 'FAT_LOSS');
  assert.equal(fat.input, 'Pérdida de Grasa', 'conserva el texto original');
  assert.equal(resolveGoal('Ganancia Muscular').code, 'MUSCLE_GAIN');
  assert.equal(goalLabel('Pérdida de Grasa', 'es'), 'Pérdida de Grasa', 'se muestra el texto registrado');
  assert.equal(goalLabel('Pérdida de Grasa', 'en'), 'Fat loss');
  assert.equal(goalNeedsClarification('Ganancia Muscular'), false);
  assert.equal(preselectableGoalCode('Ganancia Muscular'), 'MUSCLE_GAIN');
  // Misma cadena con otra normalización Unicode (é descompuesta).
  assert.equal(resolveGoal('Pérdida de Grasa').code, 'FAT_LOSS');
});

test('«Recomposición» heredada es ambigua: no se adivina y sigue legible', () => {
  const r = resolveGoal('Recomposición');
  assert.equal(r.status, GOAL_STATUS.AMBIGUOUS_LEGACY);
  assert.equal(r.code, null);
  assert.deepEqual([...r.candidates], ['MAINTENANCE', 'RECOMPOSITION']);
  assert.equal(goalLabel('Recomposición', 'es'), 'Recomposición (Mantenimiento)');
  assert.equal(goalLabel('Recomposición', 'en'), 'Body recomposition (maintenance)');
  assert.equal(goalNeedsClarification('Recomposición'), true);
  assert.equal(preselectableGoalCode('Recomposición'), '', 'no se preselecciona');
  assert.match(goalClarificationNote('Recomposición', 'es'), /revisión voluntaria/);
  assert.match(goalClarificationNote('Recomposición', 'en'), /voluntary goal review/);
  // La aclaración puede elegir cualquiera de los dos candidatos (no es «el mismo objetivo»).
  assert.equal(isSameGoal('MAINTENANCE', 'Recomposición'), false);
  assert.equal(isSameGoal('RECOMPOSITION', 'Recomposición'), false);
});

test('valores desconocidos o ausentes: legibles, sin interpretación', () => {
  assert.equal(resolveGoal('Bajar de peso para la boda').status, GOAL_STATUS.UNKNOWN);
  assert.equal(goalLabel('Bajar de peso para la boda', 'en'), 'Bajar de peso para la boda', 'se muestra tal cual');
  assert.equal(goalNeedsClarification('Bajar de peso para la boda'), true);
  assert.equal(resolveGoal('Recomposición corporal').status, GOAL_STATUS.UNKNOWN, 'una etiqueta parecida no es un valor heredado');
  assert.equal(resolveGoal('fat_loss').status, GOAL_STATUS.UNKNOWN, 'los códigos distinguen mayúsculas');
  for (const empty of [null, undefined, '', '   ']) {
    assert.equal(resolveGoal(empty).status, GOAL_STATUS.MISSING);
    assert.equal(goalLabel(empty, 'es'), null);
    assert.equal(goalNeedsClarification(empty), false);
  }
  assert.equal(resolveGoal(42).status, GOAL_STATUS.UNKNOWN);
});

test('mismo objetivo: texto idéntico o mismo código inequívoco', () => {
  assert.equal(isSameGoal('FAT_LOSS', 'Pérdida de Grasa'), true);
  assert.equal(isSameGoal('MUSCLE_GAIN', 'FAT_LOSS'), false);
  assert.equal(isSameGoal('Recomposición', 'Recomposición'), true);
  assert.equal(isSameGoal(null, 'FAT_LOSS'), false);
});

test('reglas nutricionales: las previas, por código; mantenimiento y recomposición comparten estimación', () => {
  assert.deepEqual({ ...GOAL_NUTRITION_RULES.FAT_LOSS, legacyMacrosPerKg: { ...GOAL_NUTRITION_RULES.FAT_LOSS.legacyMacrosPerKg } },
    { energyFactor: 0.9, proteinPerKg: 2, legacyMacrosPerKg: { protein: 2.5, fat: 0.8, carbs: 1.5 } });
  assert.equal(GOAL_NUTRITION_RULES.MUSCLE_GAIN.energyFactor, 1.1);
  assert.deepEqual(GOAL_NUTRITION_RULES.MAINTENANCE, GOAL_NUTRITION_RULES.RECOMPOSITION);
  assert.equal(nutritionRuleForGoal('Pérdida de Grasa').code, 'FAT_LOSS');
  const ambiguous = nutritionRuleForGoal('Recomposición');
  assert.equal(ambiguous.ok, false);
  assert.equal(ambiguous.requiresReview, true);
  assert.equal(ambiguous.reason, 'GOAL_AMBIGUOUS_LEGACY');
  assert.equal(nutritionRuleForGoal('otro').reason, 'GOAL_UNRECOGNIZED');
  assert.equal(nutritionRuleForGoal(null).reason, 'GOAL_MISSING');
  assert.match(goalReviewMessage('Recomposición', 'es'), /mantenimiento o recomposición/);
  assert.equal(goalReviewMessage('FAT_LOSS', 'es'), null);
});

const base = { age: 30, weight: 80, height: 180, gender: 'Masculino', activityLevel: 'MODERATE' };

test('Mifflin-St Jeor interpreta los códigos canónicos directamente', () => {
  const restingEnergy = (10 * 80) + (6.25 * 180) - (5 * 30) + 5;
  const maintenance = restingEnergy * 1.55;
  const fat = calculateNutritionTargets({ ...base, goal: 'FAT_LOSS' });
  assert.equal(fat.available, true);
  assert.equal(fat.goalCode, 'FAT_LOSS');
  assert.equal(fat.calories, Math.round(maintenance * 0.9));
  assert.equal(fat.protein, Math.round(80 * 2));
  const gain = calculateNutritionTargets({ ...base, goal: 'MUSCLE_GAIN' });
  assert.equal(gain.calories, Math.round(maintenance * 1.1));
  assert.equal(gain.protein, Math.round(80 * 1.8));
  const maintenanceTargets = calculateNutritionTargets({ ...base, goal: 'MAINTENANCE' });
  const recomposition = calculateNutritionTargets({ ...base, goal: 'RECOMPOSITION' });
  assert.equal(maintenanceTargets.calories, Math.round(maintenance));
  assert.equal(recomposition.calories, maintenanceTargets.calories, 'comparten la estimación energética inicial');
  assert.notEqual(recomposition.goalCode, maintenanceTargets.goalCode, 'pero conservan objetivos distintos');
});

test('heredados inequívocos conservan exactamente la regla anterior', () => {
  assert.equal(calculateNutritionTargets({ ...base, goal: 'Pérdida de Grasa' }).calories, calculateNutritionTargets({ ...base, goal: 'FAT_LOSS' }).calories);
  assert.equal(calculateNutritionTargets({ ...base, goal: 'Ganancia Muscular' }).protein, calculateNutritionTargets({ ...base, goal: 'MUSCLE_GAIN' }).protein);
});

test('ambiguo, desconocido o sin datos: resultado explícito que requiere revisión, sin ceros', () => {
  const ambiguous = calculateNutritionTargets({ ...base, goal: 'Recomposición' });
  assert.equal(ambiguous.available, false);
  assert.equal(ambiguous.requiresReview, true);
  assert.equal(ambiguous.reason, 'GOAL_AMBIGUOUS_LEGACY');
  assert.equal(ambiguous.calories, undefined, 'no hay cifras inventadas');
  assert.equal(calculateNutritionTargets({ ...base, goal: 'algo libre' }).reason, 'GOAL_UNRECOGNIZED');
  const noWeight = calculateNutritionTargets({ ...base, weight: null, goal: 'FAT_LOSS' });
  assert.equal(noWeight.available, false);
  assert.deepEqual(noWeight.missing, ['weight'], 'el peso ausente no cuenta como 0');
  assert.deepEqual(calculateNutritionTargets({ ...base, age: '', goal: 'FAT_LOSS' }).missing, ['age']);
});

test('reparto por kilo heredado: misma tabla, sin 70 kg por defecto', () => {
  assert.deepEqual(legacyMacroTotals(80, 'FAT_LOSS').totals, { calories: Math.round((200 * 4) + (120 * 4) + (64 * 9)), protein: 200, carbs: 120, fats: 64 });
  assert.deepEqual(legacyMacroTotals(80, 'Pérdida de Grasa').totals, legacyMacroTotals(80, 'FAT_LOSS').totals);
  assert.deepEqual(legacyMacroTotals(80, 'MAINTENANCE').totals, legacyMacroTotals(80, 'RECOMPOSITION').totals);
  const noWeight = legacyMacroTotals(null, 'FAT_LOSS');
  assert.equal(noWeight.available, false);
  assert.deepEqual(noWeight.missing, ['weight']);
  assert.equal(legacyMacroTotals(0, 'FAT_LOSS').available, false);
  const ambiguous = legacyMacroTotals(80, 'Recomposición');
  assert.equal(ambiguous.requiresReview, true);
  assert.equal(ambiguous.totals, undefined);
});

const survey = (profileGoal, declared = 'Quiero rendir mejor') => ({
  pending: false,
  latest: { revision: 3, answeredAt: '2026-12-01', answers: { goal: declared, foods: 'Pollo, arroz', allergies: 'Ninguna', avoid: '', schedule: 'Mañana', meals: '2', activityLevel: 'MODERATE', trainingSessions: '3' } },
  profile: { age: 30, weight: 80, height: 180, gender: 'Masculino', goal: profileGoal },
});

test('la propuesta semanal usa el objetivo vigente del perfil; la encuesta es contexto', () => {
  const draft = surveyDraft(survey('MUSCLE_GAIN', 'quiero perder grasa'));
  assert.equal(draft.proposal.goalCode, 'MUSCLE_GAIN', 'el texto libre de la encuesta no cambia el objetivo');
  assert.ok(Number(draft.calories) > 0);
  assert.match(draft.note, /Objetivo vigente \(perfil\): Ganancia muscular/);
  assert.match(draft.note, /Objetivo declarado en la encuesta: quiero perder grasa/);
});

test('la propuesta con objetivo heredado ambiguo deja las cifras vacías y lo explica', () => {
  const draft = surveyDraft(survey('Recomposición'));
  assert.equal(draft.calories, '');
  assert.equal(draft.protein, '');
  assert.equal(draft.proposal.requiresReview, true);
  assert.match(draft.note, /mantenimiento o recomposición/);
  assert.match(draft.note, /Objetivo vigente \(perfil\): Recomposición \(Mantenimiento\)/);
  assert.equal(draft.meals.length, 14, 'el resto del borrador se prepara igual');
});

test('una respuesta de encuesta copiada de un cambio de objetivo aprobado se muestra legible', () => {
  const draft = surveyDraft(survey('FAT_LOSS', 'FAT_LOSS'));
  assert.match(draft.note, /Objetivo declarado en la encuesta: Pérdida de grasa preservando músculo/);
});
