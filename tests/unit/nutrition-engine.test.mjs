// F2 · Motor nutricional de El Arquitecto: estimación trazable, propuesta semanal, optimizador con candados,
// modos de precisión, restricciones y política de suplementos. Cálculo puro: sin red ni base de datos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENERGY_UNCERTAINTY, buildWeeklyProposal, calculateNutritionTargets, detectClinicalContext, estimateNutrition, supplementSuggestionPolicy,
} from '../../src/utils/nutritionProposal.js';
import {
  compareNutritionForms, nutritionDayTotals, nutritionMealDeviations, optimizeNutritionDraft, parseNutritionRestrictions, resolveMealsForDay,
  safeFoodSubstitutions,
} from '../../src/utils/nutritionOptimizer.js';
import {
  ACTIVITY_LEVELS, DEFAULT_ENERGY_METHOD, DEFAULT_PRECISION_MODE, MACRO_RULES, NUTRITION_ENGINE_VERSION, NUTRITION_RULES_VERSION, PRECISION_MODES,
} from '../../src/utils/nutritionRules.js';
import { catalogFoodToDraftItem, nutrientsForGrams, portionText } from '../../src/utils/nutritionCatalog.js';
import { formMealSlotKeys, formMealSlots, slotKey } from '../../src/utils/nutritionSlots.js';
import { draftFormToPayload, validateDraftForm } from '../../src/services/nutritionPlanService.js';

const NOW = new Date('2026-12-02T15:00:00Z');
const profile = { age: 30, weight: 80, height: 180, gender: 'Masculino', goal: 'FAT_LOSS' };
const answers = { goal: 'Bajar grasa', foods: 'pollo, arroz, aceite, avena', allergies: 'Ninguna', avoid: '', schedule: 'Mañana', meals: '4', activityLevel: 'MODERATE', trainingSessions: '4' };
const survey = (extra = {}) => ({ pending: false, latest: { revision: 7, answeredAt: '2026-12-02T14:00:00Z', answers: { ...answers, ...extra } } });
const catalog = [
  { sourceCode: 'P', name: 'Pollo', description: 'Chicken breast, cooked', aliases: ['pollo'], category: 'PROTEIN', allergens: [], defaultGrams: 120, basisGrams: 100, calories: 165, protein: 31, carbs: 0, fat: 3.6, preparationState: 'COOKED' },
  { sourceCode: 'T', name: 'Pavo', description: 'Turkey, cooked', aliases: ['pavo'], category: 'PROTEIN', allergens: [], defaultGrams: 120, basisGrams: 100, calories: 150, protein: 29, carbs: 0, fat: 3, preparationState: 'COOKED' },
  { sourceCode: 'C', name: 'Arroz', description: 'Rice, cooked', aliases: ['arroz'], category: 'CARBOHYDRATE', allergens: [], defaultGrams: 150, basisGrams: 100, calories: 130, protein: 2.7, carbs: 28, fat: 0.3, preparationState: 'COOKED' },
  { sourceCode: 'O', name: 'Avena', description: 'Oats, dry', aliases: ['avena'], category: 'CARBOHYDRATE', allergens: [], defaultGrams: 50, basisGrams: 100, calories: 379, protein: 13, carbs: 68, fat: 6.5, preparationState: 'DRY' },
  { sourceCode: 'F', name: 'Aceite', description: 'Olive oil', aliases: ['aceite'], category: 'FAT', allergens: [], defaultGrams: 10, basisGrams: 100, calories: 884, protein: 0, carbs: 0, fat: 100, preparationState: null },
  { sourceCode: 'M', name: 'Leche', description: 'Milk', aliases: ['leche'], category: 'DAIRY', allergens: ['MILK'], defaultGrams: 200, basisGrams: 100, calories: 61, protein: 3.2, carbs: 4.8, fat: 3.3, preparationState: null },
  { sourceCode: 'W', name: 'Proteína de suero', description: 'Whey protein', aliases: ['proteina de suero', 'whey'], category: 'PROTEIN', allergens: ['MILK'], defaultGrams: 30, basisGrams: 100, calories: 400, protein: 80, carbs: 8, fat: 6, preparationState: null },
];

test('reglas centralizadas y versionadas; Mifflin-St Jeor por defecto; el factor de actividad incluye el ejercicio', () => {
  assert.equal(DEFAULT_ENERGY_METHOD, 'MIFFLIN_ST_JEOR');
  assert.ok(Object.values(ACTIVITY_LEVELS).every((level) => level.includesExercise === true));
  assert.deepEqual(MACRO_RULES.energyFactorByGoal, { MAINTENANCE: 1, MUSCLE_GAIN: 1.1, RECOMPOSITION: 1, FAT_LOSS: 0.9 });
  assert.deepEqual(MACRO_RULES.kcalPerGram, { protein: 4, carbs: 4, fat: 9 });
  const estimate = estimateNutrition({ profile, answers, survey: survey().latest, now: NOW });
  assert.equal(estimate.status, 'READY');
  const r = estimate.rationale;
  assert.equal(r.engineVersion, NUTRITION_ENGINE_VERSION);
  assert.equal(r.rulesVersion, NUTRITION_RULES_VERSION);
  assert.equal(r.source.surveyRevision, 7);
  assert.equal(r.generatedAt, NOW.toISOString());
  assert.deepEqual(r.inputs.weight, { value: 80, unit: 'kg', provenance: 'PROFILE' });
  assert.equal(r.inputs.height.unit, 'cm');
  assert.equal(r.energy.method, 'MIFFLIN_ST_JEOR');
  assert.equal(r.energy.activityIncludesExercise, true);
  assert.equal(r.energy.exerciseExpenditureAdded, false, 'las sesiones no se suman otra vez');
  assert.equal(r.inputs.trainingSessions.use, 'CONTEXT_ONLY');
  const resting = (10 * 80) + (6.25 * 180) - (5 * 30) + 5;
  assert.equal(r.energy.restingEnergyKcal, Math.round(resting));
  assert.equal(r.energy.budgetKcal, Math.round(resting * 1.55 * 0.9));
  assert.equal(r.energy.goalFactor, 0.9);
  assert.doesNotMatch(JSON.stringify(r), /harris|benedict|25\.3/i, 'ni Harris-Benedict ni masa magra × 25,3');
  assert.doesNotMatch(ENERGY_UNCERTAINTY, /\d+\s*[–-]\s*\d+\s*%/, 'no se presenta un margen de error como garantía');
  assert.match(ENERGY_UNCERTAINTY, /no es una garantía/);
});

test('4/4/9 con redondeo visible y sin escalar por edad', () => {
  const young = estimateNutrition({ profile: { ...profile, age: 25 }, answers, now: NOW });
  const older = estimateNutrition({ profile: { ...profile, age: 60 }, answers, now: NOW });
  assert.equal(young.targets.protein, older.targets.protein, 'la proteína no depende de la edad');
  assert.equal(young.targets.fat, older.targets.fat);
  const m = young.rationale.macros;
  assert.equal(m.kcalFromMacros, (m.proteinG * 4) + (m.carbsG * 4) + (m.fatG * 9));
  assert.equal(m.roundingDeltaKcal, m.kcalFromMacros - young.rationale.energy.budgetKcal);
  assert.ok(Math.abs(m.roundingDeltaKcal) <= 2, 'el redondeo de carbohidratos a gramos enteros se declara');
});

test('faltan datos u objetivo ambiguo: ficha de revisión, sin cifras y sin ceros por defecto', () => {
  for (const [patch, expected] of [[{ weight: null }, 'weight'], [{ weight: 0 }, 'weight'], [{ height: '' }, 'height'], [{ gender: 'X' }, 'sex']]) {
    const estimate = estimateNutrition({ profile: { ...profile, ...patch }, answers, now: NOW });
    assert.equal(estimate.status, 'REVIEW_REQUIRED');
    assert.equal(estimate.targets, null);
    assert.ok(estimate.rationale.missing.includes(expected));
    assert.equal(estimate.rationale.energy.budgetKcal, null);
  }
  assert.ok(estimateNutrition({ profile, answers: { ...answers, activityLevel: '' } }).rationale.missing.includes('activityLevel'));
  for (const goal of ['Recomposición', 'algo libre', null]) {
    const estimate = estimateNutrition({ profile: { ...profile, goal }, answers });
    assert.equal(estimate.status, 'REVIEW_REQUIRED');
    assert.ok(estimate.rationale.missing.includes('goal'));
    assert.equal(estimate.rationale.energy.goalFactor, null);
  }
});

test('fuera de ámbito o con contexto clínico: revisión profesional, sin diagnóstico ni copia del texto', () => {
  assert.equal(estimateNutrition({ profile: { ...profile, age: 16 }, answers }).status, 'PROFESSIONAL_REVIEW');
  assert.deepEqual(estimateNutrition({ profile: { ...profile, age: 16 }, answers }).rationale.flags.outOfScope, ['AGE_OUT_OF_SCOPE']);
  assert.equal(estimateNutrition({ profile: { ...profile, weight: 300 }, answers }).status, 'PROFESSIONAL_REVIEW');
  const clinical = estimateNutrition({ profile, answers: { ...answers, avoid: 'Tengo diabetes tipo 1 y uso insulina' } });
  assert.equal(clinical.status, 'PROFESSIONAL_REVIEW');
  assert.equal(clinical.targets, null);
  assert.deepEqual(clinical.rationale.flags.clinicalContextFields, ['avoid']);
  assert.doesNotMatch(JSON.stringify(clinical.rationale), /diabetes|insulina/i, 'el rationale nombra el campo, no copia el texto');
  assert.equal(detectClinicalContext({ allergies: 'Ninguna', avoid: 'brócoli' }).detected, false);
  assert.ok(calculateNutritionTargets({ ...profile, age: 16, activityLevel: 'MODERATE' }).reason === 'OUT_OF_SCOPE');
});

test('reparto inviable: se declara, no se recorta en silencio a 0', () => {
  const extreme = { age: 75, weight: 250, height: 130, gender: 'Femenino', goal: 'FAT_LOSS' };
  const estimate = estimateNutrition({ profile: extreme, answers: { ...answers, activityLevel: 'SEDENTARY' } });
  assert.equal(estimate.status, 'INFEASIBLE');
  assert.equal(estimate.targets, null);
  assert.equal(estimate.rationale.macros.feasible, false);
  assert.equal(estimate.rationale.macros.carbsG, null, 'nunca 0 g de carbohidratos inventados');
  const legacy = calculateNutritionTargets({ ...extreme, activityLevel: 'SEDENTARY' });
  assert.equal(legacy.available, false);
  assert.equal(legacy.reason, 'MACRO_SPLIT_INFEASIBLE');
  assert.equal(legacy.carbs, undefined);
});

test('restricciones: alérgenos reconocidos, alergias no reconocidas y rechazo de suplementos', () => {
  assert.deepEqual(parseNutritionRestrictions({ allergies: 'Ninguna' }).unrecognizedAllergies, []);
  assert.deepEqual(parseNutritionRestrictions({ allergies: 'no' }).unrecognizedAllergies, []);
  const kiwi = parseNutritionRestrictions({ allergies: 'Kiwi y lácteos' });
  assert.deepEqual(kiwi.allergenTags, ['MILK']);
  assert.deepEqual(kiwi.unrecognizedAllergies, ['kiwi'], 'una alergia no reconocida no es «ninguna»');
  const refuse = parseNutritionRestrictions({ allergies: 'Ninguna', avoid: 'Suplementos, brócoli' });
  assert.equal(refuse.supplementPreference, 'DECLINED');
  assert.deepEqual(refuse.allergenTags, [], 'rechazar suplementos no es alergia a la leche');
  assert.deepEqual(refuse.avoidTerms, ['brocoli']);
  const milk = parseNutritionRestrictions({ allergies: 'Leche' });
  assert.deepEqual(milk.allergenTags, ['MILK']);
  assert.equal(milk.supplementPreference, null, 'la alergia a la leche no es un rechazo de suplementos');
  const estimate = estimateNutrition({ profile, answers: { ...answers, allergies: 'kiwi' } });
  assert.equal(estimate.rationale.restrictions.unrecognizedAllergyCount, 1);
  assert.equal(estimate.rationale.flags.unrecognizedAllergies, true);
  assert.ok(estimate.rationale.warnings.some((w) => /no reconoce/.test(w)));
});

test('suplementos: cero sugerencias automáticas; «no», «más adelante» o «reactivar» no son consentimiento', () => {
  for (const consent of [null, 'NO', 'LATER', 'REACTIVATE', 'más adelante', 'YES']) {
    const policy = supplementSuggestionPolicy({ consent });
    assert.deepEqual(policy.suggestions, []);
    assert.equal(policy.allowed, false);
  }
  assert.ok(supplementSuggestionPolicy({ consent: 'NO' }).reasons.includes('NO_AFFIRMATIVE_CONSENT'));
  assert.deepEqual(supplementSuggestionPolicy({ consent: 'YES' }).reasons, ['NO_VERIFIED_SUPPLEMENT_CATALOG']);
  // La proteína de suero elegida como alimento es comida, no una recomendación de suplemento.
  const whey = buildWeeklyProposal({ survey: survey({ foods: 'pollo, whey, arroz, aceite' }), profile, catalog, now: NOW, timeZone: 'America/Bogota', startsOn: '2026-12-07' });
  assert.ok(whey.form.meals.some((meal) => meal.items.some((item) => item.sourceReference === 'W')));
  assert.deepEqual(whey.rationale.supplements.suggestions, []);
  const allergic = buildWeeklyProposal({ survey: survey({ foods: 'pollo, whey, arroz, aceite', allergies: 'lácteos' }), profile, catalog, now: NOW });
  assert.ok(allergic.form.meals.every((meal) => meal.items.every((item) => item.sourceReference !== 'W')), 'la alergia excluye el suero');
  assert.deepEqual(allergic.rationale.foods.excluded, ['whey']);
});

test('propuesta semanal: 7 días × comidas acordadas, EVERY_DAY, sin horas inventadas y determinista', () => {
  const input = { survey: survey(), profile, catalog, now: NOW, timeZone: 'America/Bogota', startsOn: '2026-12-07' };
  const first = buildWeeklyProposal(input);
  const second = buildWeeklyProposal(input);
  assert.deepEqual(first, second, 'mismas entradas, misma salida');
  assert.equal(first.status, 'READY');
  assert.equal(first.form.meals.length, 28);
  assert.ok(first.form.meals.every((meal) => meal.dayType === 'EVERY_DAY' && meal.localTime === ''));
  assert.deepEqual([...new Set(first.form.meals.map((meal) => meal.weekDay))], [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(validateDraftForm(first.form), [], 'el borrador cumple el contrato del editor');
  assert.equal(first.form.timeZone, 'America/Bogota');
  assert.ok(first.rationale.foods.matched.every((food) => 'preparationState' in food));
  const six = buildWeeklyProposal({ ...input, survey: survey({ meals: '6' }) });
  assert.equal(six.form.meals.length, 42, '7 × 6 cabe en todas las capas');
  assert.deepEqual(validateDraftForm(six.form), []);
  assert.equal(buildWeeklyProposal({ ...input, survey: survey({ meals: '7' }) }).form, null, 'no se anuncia un máximo distinto de 6');
  const payload = draftFormToPayload(first.form);
  assert.deepEqual(payload.meals.slice(0, 4).map((meal) => meal.meal_number), [1, 2, 3, 4]);
  assert.ok(payload.meals.every((meal) => meal.local_time === undefined));
});

test('respuestas largas: la nota se recorta de forma visible y el borrador sigue siendo válido', () => {
  const long = buildWeeklyProposal({ survey: survey({ avoid: 'brócoli '.repeat(125), schedule: 'tarde '.repeat(166) }), profile, catalog, now: NOW, timeZone: 'America/Bogota', startsOn: '2026-12-07' });
  assert.ok(long.form.note.length <= 4000);
  assert.deepEqual(validateDraftForm(long.form), []);
});

test('objetivo ambiguo o datos críticos ausentes: sin borrador con cifras', () => {
  const ambiguous = buildWeeklyProposal({ survey: survey(), profile: { ...profile, goal: 'Recomposición' }, catalog, now: NOW });
  assert.equal(ambiguous.status, 'REVIEW_REQUIRED');
  assert.equal(ambiguous.form, null);
  assert.ok(ambiguous.rationale.missing.includes('goal'));
  const noFoods = buildWeeklyProposal({ survey: survey({ foods: 'leche', allergies: 'leche' }), profile, catalog, now: NOW });
  assert.equal(noFoods.form, null);
  assert.ok(noFoods.rationale.missing.includes('foods'));
  const clinical = buildWeeklyProposal({ survey: survey({ schedule: 'Embarazo de 5 meses' }), profile, catalog, now: NOW });
  assert.equal(clinical.status, 'PROFESSIONAL_REVIEW');
  assert.equal(clinical.form, null);
});

test('alimentos sin catálogo: nutrientes desconocidos y la solución nunca se declara cuadrada', () => {
  const result = buildWeeklyProposal({ survey: survey({ foods: 'pollo, arroz, aceite, quinoa' }), profile, catalog, now: NOW });
  assert.deepEqual(result.rationale.foods.unmatched, ['quinoa']);
  const quinoa = result.form.meals.flatMap((meal) => meal.items).find((item) => item.foodName === 'quinoa');
  assert.equal(quinoa.calories, '', 'desconocido, no 0');
  assert.equal(result.rationale.optimization.solution, 'UNKNOWN_NUTRIENTS');
  assert.ok(result.rationale.optimization.days.every((day) => day.status !== 'WITHIN_TOLERANCE' || day.unknownItems === 0));
});

test('nutrientes desconocidos en totales: se cuentan, nunca suman 0', () => {
  const form = { calories: '2000', protein: '150', carbs: '200', fat: '60', meals: [{ weekDay: 1, dayType: 'EVERY_DAY', title: 'A', items: [
    { foodName: 'X', quantity: '100', unit: 'G', calories: '', protein: '', carbs: '', fat: '' },
    catalogFoodToDraftItem(catalog[0]),
  ] }] };
  const [day] = nutritionDayTotals(form);
  assert.equal(day.unknownItems, 1);
  assert.equal(day.status, 'UNKNOWN_NUTRIENTS');
  assert.equal(day.withinTolerance, false);
  assert.deepEqual(nutrientsForGrams({ basisGrams: 100, calories: 100, protein: null, carbs: undefined, fat: 2 }, 50), { calories: '50', protein: '', carbs: '', fat: '1' });
  const [meal] = nutritionMealDeviations(form);
  assert.equal(meal.key, '1:EVERY_DAY:1');
  assert.equal(meal.unknownItems, 1);
});

test('optimizador: no negativo, límites, redondeo útil y modos de precisión con tolerancias versionadas', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(PRECISION_MODES).map(([k, v]) => [k, v.tolerancePct])), { OPTIMAL: 3, BETTER: 5, GOOD: 10, HABITS: null });
  assert.equal(DEFAULT_PRECISION_MODE, 'GOOD');
  const base = buildWeeklyProposal({ survey: survey(), profile, catalog, now: NOW });
  for (const item of base.form.meals.flatMap((meal) => meal.items)) {
    const food = catalog.find((entry) => entry.sourceCode === item.sourceReference);
    const grams = Number(item.quantity);
    assert.ok(grams > 0 && grams % 5 === 0);
    assert.ok(grams >= Math.floor(food.defaultGrams * 0.35 / 5) * 5 && grams <= Math.ceil(food.defaultGrams * 3 / 5) * 5);
  }
  const habits = buildWeeklyProposal({ survey: survey(), profile, catalog, now: NOW, precisionMode: 'HABITS' });
  assert.equal(habits.rationale.optimization.solution, 'NOT_EVALUATED', 'HÁBITOS no inventa cumplimiento');
  assert.ok(habits.form.meals.flatMap((meal) => meal.items).every((item) => {
    const food = catalog.find((entry) => entry.sourceCode === item.sourceReference);
    return Number(item.quantity) === Math.round(food.defaultGrams / 5) * 5;
  }), 'HÁBITOS usa raciones de referencia');
  const optimal = optimizeNutritionDraft(base.form, catalog, base.form.surveyRestrictions, { precisionMode: 'OPTIMAL' });
  assert.equal(optimal.tolerancePct, 3);
  assert.ok(['WITHIN_TOLERANCE', 'APPROXIMATE'].includes(optimal.solution));
  assert.ok(optimal.days.every((day) => day.status === 'WITHIN_TOLERANCE' || day.status === 'APPROXIMATE'));
  assert.deepEqual(safeFoodSubstitutions(catalog[0], catalog, parseNutritionRestrictions({ allergies: 'leche' })).map((food) => food.sourceCode), ['T']);
});

test('candados por clave estable: la regeneración conserva la comida fijada y el optimizador no la toca', () => {
  const input = { survey: survey(), profile, catalog, now: NOW };
  const base = buildWeeklyProposal(input).form;
  const keys = formMealSlotKeys(base.meals);
  const lockedKey = '3:EVERY_DAY:2';
  const lockedIndex = keys.indexOf(lockedKey);
  assert.ok(lockedIndex >= 0);
  base.meals[lockedIndex] = { ...base.meals[lockedIndex], title: 'Comida fijada', items: [catalogFoodToDraftItem(catalog[1], 155)] };
  const regenerated = buildWeeklyProposal({ ...input, baseForm: base, lockedSlots: [lockedKey] });
  const kept = regenerated.form.meals[formMealSlotKeys(regenerated.form.meals).indexOf(lockedKey)];
  assert.equal(kept.title, 'Comida fijada');
  assert.equal(kept.items[0].quantity, '155', 'ni el optimizador ni el redondeo cambian lo fijado');
  assert.equal(kept.locked, true);
  assert.deepEqual(regenerated.rationale.optimization.lockedSlots, [lockedKey]);
  assert.deepEqual(formMealSlotKeys(regenerated.form.meals), keys, 'la identidad de las comidas no cambia al regenerar');
});

test('lo fijado supera el objetivo: solución inviable declarada', () => {
  const form = { calories: '2000', protein: '100', carbs: '200', fat: '60', meals: [
    { weekDay: 1, dayType: 'EVERY_DAY', title: 'Fija', locked: true, items: [catalogFoodToDraftItem(catalog[0], 400)] },
    { weekDay: 1, dayType: 'EVERY_DAY', title: 'Libre', items: [catalogFoodToDraftItem(catalog[2])] },
  ] };
  const result = optimizeNutritionDraft(form, catalog, {});
  assert.equal(result.solution, 'INFEASIBLE');
  assert.equal(result.conflicts[0].type, 'LOCKED_EXCEEDS_TARGET');
  assert.equal(result.form.meals[0].items[0].quantity, '400');
});

test('claves estables y precedencia de días como el servidor', () => {
  const meals = [{ weekDay: 0, dayType: 'EVERY_DAY' }, { weekDay: 0, dayType: 'EVERY_DAY' }, { weekDay: 2, dayType: 'TRAINING_DAY' }, { weekDay: 2, dayType: 'EVERY_DAY' }];
  assert.deepEqual(formMealSlots(meals).map(slotKey), ['0:EVERY_DAY:1', '0:EVERY_DAY:2', '2:TRAINING_DAY:1', '2:EVERY_DAY:1']);
  assert.equal(resolveMealsForDay(meals, 1, 'EVERY_DAY').weekDay, 0);
  assert.equal(resolveMealsForDay(meals, 2, 'TRAINING_DAY').dayType, 'TRAINING_DAY');
  assert.equal(resolveMealsForDay(meals, 2, 'REST_DAY').dayType, 'EVERY_DAY');
  assert.equal(resolveMealsForDay(meals, 2, 'REST_DAY').meals.length, 1, 'nunca se mezclan conjuntos');
});

test('comparar vigente y borrador: diferencia nula si algún lado tiene desconocidos', () => {
  const draft = buildWeeklyProposal({ survey: survey(), profile, catalog, now: NOW }).form;
  const current = { meals: [{ weekDay: 0, dayType: 'EVERY_DAY', title: 'Antigua', items: [{ foodName: 'Algo', quantity: '1', unit: 'SERVING', calories: '', protein: '', carbs: '', fat: '' }] }] };
  const rows = compareNutritionForms(current, draft);
  assert.equal(rows.length, 7);
  assert.ok(rows.every((row) => row.delta.calories === null && row.current.unknownItems === 1));
  const same = compareNutritionForms(draft, draft);
  assert.ok(same.every((row) => row.delta.calories === 0));
  assert.equal(compareNutritionForms(null, draft)[0].current, null);
});

test('catálogo: estado de preparación documentado o desconocido, sin conversión crudo/cocido', () => {
  assert.equal(portionText(120, undefined), '120 g · peso comestible según referencia');
  assert.equal(portionText(120, null), '120 g · estado de preparación no documentado en la referencia');
  assert.equal(portionText(50, 'DRY'), '50 g · peso seco, sin cocinar según la referencia');
  assert.equal(catalogFoodToDraftItem(catalog[2]).portion, '150 g · peso cocido según la referencia');
  assert.equal(catalogFoodToDraftItem(catalog[2]).calories, '195', 'los nutrientes se escalan sobre la misma base, sin convertir');
});

test('revisión de cierre: alergia no reconocida → ficha sin menú; con la aclaración registrada → menú con la restricción aplicada', () => {
  const kiwiSurvey = survey({ allergies: 'Kiwi', foods: 'pollo, arroz, aceite, avena, leche' });
  const pending = estimateNutrition({ profile, answers: kiwiSurvey.latest.answers });
  assert.equal(pending.status, 'REVIEW_REQUIRED', 'sin aclaración no hay cifras listas para aprobar');
  assert.equal(pending.targets, null);
  assert.ok(pending.rationale.missing.includes('allergyClarification'));
  const sheet = buildWeeklyProposal({ survey: kiwiSurvey, profile, catalog, timeZone: 'America/Bogota', startsOn: '2026-12-03', now: NOW });
  assert.equal(sheet.form, null, 'la ficha de revisión no trae menú');
  const clarifications = [{ term: 'kiwi', allergenTags: ['MILK'], avoid: true, note: 'Confirmado con el atleta' }];
  const clarified = estimateNutrition({ profile, answers: kiwiSurvey.latest.answers, clarifications });
  assert.equal(clarified.status, 'READY');
  assert.equal(clarified.rationale.restrictions.clarifiedAllergyCount, 1);
  assert.ok(clarified.rationale.warnings.some((w) => /aclaración registrada/.test(w)));
  const menu = buildWeeklyProposal({ survey: kiwiSurvey, profile, catalog, timeZone: 'America/Bogota', startsOn: '2026-12-03', now: NOW, clarifications });
  assert.equal(menu.status, 'READY');
  const names = menu.form.meals.flatMap((m) => m.items.map((i) => i.name));
  assert.ok(!names.includes('Leche'), 'el alérgeno aclarado se excluye del menú');
  // Una aclaración de un término que no está pendiente no cambia nada; las etiquetas desconocidas se ignoran.
  const other = estimateNutrition({ profile, answers: kiwiSurvey.latest.answers, clarifications: [{ term: 'mango', allergenTags: ['MILK'], avoid: true }] });
  assert.equal(other.status, 'REVIEW_REQUIRED');
});

test('revisión de cierre: actividad heredada con revisión y fecha de origen; la zona horaria y su procedencia quedan en el rationale', () => {
  const inherited = survey({ activityLevel: 'HIGH', trainingSessions: '5', activitySource: { revision: 3, answeredAt: '2026-11-01T10:00:00Z', inherited: true } });
  const estimate = estimateNutrition({ profile, answers: inherited.latest.answers, survey: inherited.latest });
  assert.equal(estimate.status, 'READY');
  assert.deepEqual(
    { provenance: estimate.rationale.inputs.activityLevel.provenance, revision: estimate.rationale.inputs.activityLevel.revision, answeredAt: estimate.rationale.inputs.activityLevel.answeredAt },
    { provenance: 'SURVEY_INHERITED', revision: 3, answeredAt: '2026-11-01T10:00:00Z' });
  assert.ok(estimate.rationale.warnings.some((w) => /revisión anterior/.test(w)));
  const own = estimateNutrition({ profile, answers: survey().latest.answers, survey: survey().latest });
  assert.equal(own.rationale.inputs.activityLevel.provenance, 'SURVEY');
  const missing = estimateNutrition({ profile, answers: survey({ activityLevel: '' }).latest.answers });
  assert.equal(missing.status, 'REVIEW_REQUIRED', 'sin actividad declarada no se inventa');
  assert.ok(missing.rationale.missing.includes('activityLevel'));
  const weekly = buildWeeklyProposal({ survey: survey(), profile, catalog, timeZone: 'America/Lima', timeZoneSource: 'PLAN', startsOn: '2026-12-03', now: NOW });
  assert.deepEqual(weekly.rationale.source.timeZone, { value: 'America/Lima', source: 'PLAN' });
});

test('límites técnicos: fuera de rango se declara como límite del cálculo, no como criterio clínico', () => {
  const out = estimateNutrition({ profile: { ...profile, age: 16 }, answers });
  assert.equal(out.status, 'PROFESSIONAL_REVIEW');
  assert.ok(out.rationale.warnings.some((w) => /límites técnicos/.test(w) && /no es un criterio clínico/.test(w)));
});

test('precarga manual del coach: sin menú con alergias no reconocidas sin aclarar; con la aclaración, menú con la restricción', async () => {
  const { buildSevenDayNutritionDraft: build } = await import('../../src/utils/nutritionProposal.js');
  const { pendingAllergyTerms } = await import('../../src/utils/nutritionSurvey.js');
  const kiwi = survey({ allergies: 'Kiwi', foods: 'pollo, arroz, aceite, avena, leche' });
  assert.equal(build({ survey: kiwi, profile, catalog }), null);
  const clarifications = [{ term: 'kiwi', allergenTags: ['MILK'], avoid: true, note: 'Confirmado' }];
  const draft = build({ survey: kiwi, profile, catalog, clarifications });
  assert.ok(draft);
  assert.ok(!draft.meals.flatMap((m) => m.items.map((i) => i.name)).includes('Leche'));
  assert.deepEqual(pendingAllergyTerms(kiwi.latest.answers, null, 7), ['kiwi']);
  assert.deepEqual(pendingAllergyTerms(kiwi.latest.answers, { surveyRevision: 7, allergyClarifications: clarifications }, 7), []);
  assert.deepEqual(pendingAllergyTerms(kiwi.latest.answers, { surveyRevision: 6, allergyClarifications: clarifications }, 7), ['kiwi'], 'una aclaración de otra revisión no cuenta');
});
