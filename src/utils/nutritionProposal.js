// Motor de estimación y propuesta semanal de El Arquitecto (F5.4 → F1 → F2).
// Cálculo puro (sin red ni React): las mismas entradas producen la misma salida. Persistencia y permisos son del servidor.
import { emptyDraftForm, emptyItem, emptyMeal } from '../services/nutritionPlanService.js';
import { catalogFoodToDraftItem, matchCatalogFood } from './nutritionCatalog.js';
import { applyAllergyClarifications, foodRestrictionConflicts, optimizeNutritionDraft, parseNutritionRestrictions } from './nutritionOptimizer.js';
import { goalLabel, goalReviewMessage, nutritionRuleForGoal } from './goalContract.js';
import {
  ACTIVITY_LEVELS, CLINICAL_SIGNALS, DEFAULT_ENERGY_METHOD, DEFAULT_PRECISION_MODE, ENERGY_METHODS, ENGINE_SCOPE, MACRO_RULES,
  NUTRITION_ENGINE_VERSION, NUTRITION_RULES_VERSION, PRECISION_MODES, PRECISION_RULES_VERSION, ROUNDING, SUPPLEMENT_POLICY_VERSION,
} from './nutritionRules.js';
import { formMealSlots, slotKey } from './nutritionSlots.js';

export { ACTIVITY_FACTORS } from './nutritionRules.js';
export const WEEK_DAY_NAMES = Object.freeze(['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']);

const round = (value) => Math.round(value);
const canonicalGender = (value) => {
  const normalized = String(value || '').trim().toUpperCase();
  if (['FEMALE', 'FEMENINO', 'MUJER'].includes(normalized)) return 'FEMALE';
  if (['MALE', 'MASCULINO', 'HOMBRE'].includes(normalized)) return 'MALE';
  return null;
};
// Un dato ausente nunca cuenta como 0: null, undefined o texto vacío se tratan como «falta».
const measured = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) || Number(value) <= 0 ? null : Number(value));
const normalizedText = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const ENERGY_UNCERTAINTY = 'La ecuación estima el gasto en reposo de una población y el factor de actividad es una aproximación: en una persona concreta el gasto real puede diferir de forma apreciable. Es un punto de partida editable que el coach revisa y ajusta con la evolución observada; no es una garantía individual.';

// Señales de contexto clínico: solo se devuelve QUÉ campos las contienen, nunca su texto.
export function detectClinicalContext(fields = {}) {
  const hits = Object.entries(fields)
    .filter(([, text]) => typeof text === 'string' && CLINICAL_SIGNALS.some((pattern) => pattern.test(normalizedText(text))))
    .map(([field]) => field)
    .sort();
  return { detected: hits.length > 0, fields: hits };
}

// F2 no sugiere suplementos: con o sin consentimiento, ninguna sugerencia automática de productos ni dosis.
// «No», «más adelante» o «reactivar» no equivalen a consentimiento; solo 'YES' lo sería, y aun así no hay catálogo verificado.
export function supplementSuggestionPolicy({ consent = null, restrictions = null, clinical = null } = {}) {
  const reasons = [];
  if (consent !== 'YES') reasons.push('NO_AFFIRMATIVE_CONSENT');
  if ((restrictions?.allergenTags?.length || 0) + (restrictions?.unrecognizedAllergies?.length || 0) > 0) reasons.push('ALLERGY_CONTEXT');
  if (clinical?.detected) reasons.push('CLINICAL_CONTEXT_PROFESSIONAL_REVIEW');
  if (!reasons.length) reasons.push('NO_VERIFIED_SUPPLEMENT_CATALOG');
  return { version: SUPPLEMENT_POLICY_VERSION, allowed: false, suggestions: [], reasons, preference: restrictions?.supplementPreference ?? null };
}

const scopeIssues = ({ age, weight, height }) => {
  const issues = [];
  if (age !== null && (age < ENGINE_SCOPE.minAge || age > ENGINE_SCOPE.maxAge)) issues.push('AGE_OUT_OF_SCOPE');
  if (weight !== null && (weight < ENGINE_SCOPE.minWeightKg || weight > ENGINE_SCOPE.maxWeightKg)) issues.push('WEIGHT_OUT_OF_SCOPE');
  if (height !== null && (height < ENGINE_SCOPE.minHeightCm || height > ENGINE_SCOPE.maxHeightCm)) issues.push('HEIGHT_OUT_OF_SCOPE');
  return issues;
};

// Estimación con rationale estructurado. status:
//   READY: objetivos utilizables · REVIEW_REQUIRED: falta un dato crítico o el objetivo es ambiguo/desconocido ·
//   PROFESSIONAL_REVIEW: fuera del ámbito configurado o con contexto clínico · INFEASIBLE: el reparto 4/4/9 no cuadra.
// Solo READY trae `targets`; los demás devuelven la ficha (rationale) sin cifras presentadas como válidas.
// Una alergia no reconocida y sin aclarar deja la ficha en REVIEW_REQUIRED (sin menú) aunque las cifras se puedan calcular.
export function estimateNutrition({ profile = {}, answers = {}, survey = {}, precisionMode = DEFAULT_PRECISION_MODE, now = new Date(), clarifications = [] } = {}) {
  const method = ENERGY_METHODS[DEFAULT_ENERGY_METHOD];
  const weight = measured(profile.weight);
  const height = measured(profile.height);
  const age = measured(profile.age);
  const sex = canonicalGender(profile.gender);
  const activity = ACTIVITY_LEVELS[answers.activityLevel] ?? null;
  const goalRule = nutritionRuleForGoal(profile.goal);
  const missing = [];
  if (age === null) missing.push('age');
  if (weight === null) missing.push('weight');
  if (height === null) missing.push('height');
  if (!sex) missing.push('sex');
  if (!activity) missing.push('activityLevel');
  if (!goalRule.ok) missing.push('goal');
  const scope = scopeIssues({ age, weight, height });
  const clinical = detectClinicalContext({ injuries: profile.injuries, allergies: answers.allergies, avoid: answers.avoid, schedule: answers.schedule });
  const restrictions = applyAllergyClarifications(parseNutritionRestrictions(answers), clarifications);
  const mode = PRECISION_MODES[precisionMode] ? precisionMode : DEFAULT_PRECISION_MODE;
  // Actividad heredada de una revisión anterior (p. ej. tras un cambio de objetivo): se usa con su revisión y fecha de origen.
  const activitySource = answers.activitySource && typeof answers.activitySource === 'object' ? answers.activitySource : null;
  const activityProvenance = activitySource
    ? { provenance: 'SURVEY_INHERITED', revision: activitySource.revision ?? null, answeredAt: activitySource.answeredAt ?? null }
    : { provenance: 'SURVEY', revision: survey.revision ?? null, answeredAt: survey.answeredAt ?? null };

  const rationale = {
    engineVersion: NUTRITION_ENGINE_VERSION,
    rulesVersion: NUTRITION_RULES_VERSION,
    generatedAt: now.toISOString(),
    source: { kind: 'NUTRITION_SURVEY', surveyRevision: survey.revision ?? null, answeredAt: survey.answeredAt ?? null },
    inputs: {
      weight: { value: weight, unit: 'kg', provenance: 'PROFILE' },
      height: { value: height, unit: 'cm', provenance: 'PROFILE' },
      age: { value: age, unit: 'years', provenance: 'PROFILE' },
      sex: { value: sex, provenance: 'PROFILE' },
      activityLevel: { value: activity ? answers.activityLevel : null, ...activityProvenance },
      trainingSessions: { value: measured(answers.trainingSessions) ?? (answers.trainingSessions === '0' ? 0 : null), ...activityProvenance, use: 'CONTEXT_ONLY' },
      mealsPerDay: { value: Number.isInteger(Number(answers.meals)) ? Number(answers.meals) : null, provenance: 'SURVEY' },
      goal: { value: goalRule.ok ? goalRule.code : null, status: goalRule.resolution.status, provenance: 'PROFILE_APPROVED' },
    },
    energy: {
      method: method.id, source: method.source, scope: method.scope, coefficients: method.coefficients,
      activityFactor: activity?.factor ?? null, activityIncludesExercise: activity ? activity.includesExercise : null,
      exerciseExpenditureAdded: false, uncertainty: ENERGY_UNCERTAINTY,
      goalFactor: goalRule.ok ? goalRule.rule.energyFactor : null,
      restingEnergyKcal: null, maintenanceKcal: null, budgetKcal: null,
    },
    macros: null,
    // Las alergias no reconocidas se cuentan, no se copian, y los términos a evitar con señales clínicas se omiten: ese texto
    // puede contener información clínica (sigue en la encuesta, que el coach ya ve).
    restrictions: { allergenTags: restrictions.allergenTags, unrecognizedAllergyCount: restrictions.unrecognizedAllergies.length,
      clarifiedAllergyCount: restrictions.clarifiedAllergies.length,
      avoidTerms: restrictions.avoidTerms.filter((term) => !CLINICAL_SIGNALS.some((pattern) => pattern.test(term))), supplementPreference: restrictions.supplementPreference },
    missing,
    flags: { outOfScope: scope, clinicalContextFields: clinical.fields, unrecognizedAllergies: restrictions.unrecognizedAllergies.length > 0 },
    precision: { mode, tolerancePct: PRECISION_MODES[mode].tolerancePct, rulesVersion: PRECISION_RULES_VERSION },
    supplements: supplementSuggestionPolicy({ consent: null, restrictions, clinical }),
    warnings: [
      'Estimación editable: no sustituye valoración médica ni nutricional.',
      'Verificar disponibilidad energética, evolución, entrenamiento, alergias y contexto clínico antes de aprobar.',
      ...(restrictions.unrecognizedAllergies.length ? ['Hay alergias o intolerancias que el sistema no reconoce: no se prepara menú hasta que el coach registre su aclaración; no se tratan como «ninguna».'] : []),
      ...(restrictions.clarifiedAllergies.length ? ['Las alergias no reconocidas se aplicaron según la aclaración registrada por el coach.'] : []),
      ...(activitySource ? ['La actividad se tomó de una revisión anterior de la encuesta: confírmala o cámbiala.'] : []),
      ...(clinical.detected ? ['Se detectó información que requiere revisión profesional. La ausencia de estas señales no descarta contraindicaciones.'] : []),
      ...(scope.length ? ['Fuera de los límites técnicos del cálculo automático: no es un criterio clínico; requiere revisión profesional.'] : []),
    ],
  };

  let status;
  let targets = null;
  if (!goalRule.ok || missing.length) status = 'REVIEW_REQUIRED';
  else if (scope.length || clinical.detected) status = 'PROFESSIONAL_REVIEW';
  else {
    const c = method.coefficients;
    const resting = (c.weightKg * weight) + (c.heightCm * height) + (c.ageYears * age) + (sex === 'MALE' ? c.male : c.female);
    const maintenance = resting * activity.factor;
    const budget = round(maintenance * goalRule.rule.energyFactor);
    const protein = round(weight * MACRO_RULES.proteinPerKgByGoal[goalRule.code]);
    const fat = round(weight * MACRO_RULES.fatPerKg);
    const k = MACRO_RULES.kcalPerGram;
    const carbsExact = (budget - (protein * k.protein) - (fat * k.fat)) / k.carbs;
    const carbs = round(carbsExact);
    const kcalFromMacros = (protein * k.protein) + (carbs * k.carbs) + (fat * k.fat);
    Object.assign(rationale.energy, { restingEnergyKcal: round(resting), maintenanceKcal: round(maintenance), budgetKcal: budget });
    rationale.macros = {
      proteinPerKg: MACRO_RULES.proteinPerKgByGoal[goalRule.code], fatPerKg: MACRO_RULES.fatPerKg, kcalPerGram: k,
      proteinG: protein, fatG: fat, carbsG: carbsExact < 0 ? null : carbs, kcalFromMacros: carbsExact < 0 ? null : kcalFromMacros,
      roundingDeltaKcal: carbsExact < 0 ? null : kcalFromMacros - budget, rounding: ROUNDING, feasible: carbsExact >= 0,
    };
    if (carbsExact < 0) {
      status = 'INFEASIBLE';
      rationale.warnings.push('Con la proteína y la grasa de las reglas no queda presupuesto para carbohidratos: el reparto es inviable y no se recorta en silencio.');
    } else if (restrictions.unrecognizedAllergies.length) {
      // Cifras calculables, pero sin menú: falta la aclaración de las alergias no reconocidas.
      status = 'REVIEW_REQUIRED';
      rationale.missing = [...rationale.missing, 'allergyClarification'];
    } else {
      status = 'READY';
      targets = { calories: budget, protein, carbs, fat };
    }
  }
  rationale.status = status;
  return { status, targets, rationale, restrictions, clinical };
}

// Compatibilidad con F1: misma firma y campos, ahora sobre las reglas centralizadas.
export function calculateNutritionTargets({ age, weight, height, gender, goal, activityLevel }) {
  const estimate = estimateNutrition({ profile: { age, weight, height, gender, goal }, answers: { activityLevel } });
  const r = estimate.rationale;
  if (estimate.status === 'READY') {
    return {
      available: true, requiresReview: false, goalCode: r.inputs.goal.value, goal: nutritionRuleForGoal(goal).resolution,
      calories: estimate.targets.calories, protein: estimate.targets.protein, carbs: estimate.targets.carbs, fat: estimate.targets.fat,
      restingEnergy: r.energy.restingEnergyKcal, maintenanceCalories: r.energy.maintenanceKcal, activityFactor: r.energy.activityFactor,
      kcalFromMacros: r.macros.kcalFromMacros, roundingDeltaKcal: r.macros.roundingDeltaKcal,
      method: 'Mifflin-St Jeor + factor de actividad declarado + ajuste conservador por objetivo',
      warnings: r.warnings,
    };
  }
  const goalRule = nutritionRuleForGoal(goal);
  const reason = !goalRule.ok ? goalRule.reason
    : r.missing.length ? 'DATA_MISSING'
      : estimate.status === 'INFEASIBLE' ? 'MACRO_SPLIT_INFEASIBLE' : 'OUT_OF_SCOPE';
  return { available: false, requiresReview: true, reason, goal: goalRule.resolution, missing: r.missing.map((key) => (key === 'sex' ? 'gender' : key)) };
}

const unique = (values) => [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];

// Selección de alimentos (determinista): preferencias heredadas agrupadas o, si no hay, grupos por categoría del catálogo.
function selectFoods({ answers, foodGroups, catalog, restrictions }) {
  const groupedFoods = foodGroups.map((group) => ({ ...group, foods: unique(group.foods || []) })).filter((group) => group.foods.length);
  const flatFoods = unique(String(answers.foods || '').split(/[,;\n]/));
  const allFoods = unique([...groupedFoods.flatMap((group) => group.foods), ...flatFoods]);
  const excludedFoods = allFoods.filter((foodName) => foodRestrictionConflicts(matchCatalogFood(foodName, catalog), restrictions).length > 0);
  const allowedFoods = allFoods.filter((foodName) => !excludedFoods.includes(foodName));
  const safeGroupedFoods = groupedFoods.map((group) => ({ ...group, foods: group.foods.filter((food) => allowedFoods.includes(food)) })).filter((group) => group.foods.length);
  const catalogGroups = Object.values(allowedFoods.reduce((groups, foodName) => {
    const matched = matchCatalogFood(foodName, catalog);
    const key = matched?.category || 'UNMATCHED';
    groups[key] = [...(groups[key] || []), foodName];
    return groups;
  }, {}));
  const pools = safeGroupedFoods.length ? safeGroupedFoods.map((group) => group.foods) : catalogGroups;
  const matched = allowedFoods.map((name) => matchCatalogFood(name, catalog)).filter(Boolean)
    .map((food) => ({ name: food.name, sourceCode: food.sourceCode, sourceName: food.sourceName ?? null, preparationState: food.preparationState ?? null }));
  const unmatched = allowedFoods.filter((name) => !matchCatalogFood(name, catalog));
  const recognized = allFoods.filter((name) => matchCatalogFood(name, catalog)).length;
  return { allFoods, allowedFoods, excludedFoods, pools, matched, unmatched, recognized };
}

// 7 días × número de comidas acordado, todo EVERY_DAY (sin variantes de tipo de día: nunca 14 días).
function weeklyMeals({ mealCount, pools, catalog }) {
  const meals = [];
  for (let weekDay = 1; weekDay <= 7; weekDay += 1) {
    for (let mealIndex = 0; mealIndex < mealCount; mealIndex += 1) {
      const selected = pools.map((foods, groupIndex) => foods[(weekDay + mealIndex + groupIndex - 1) % foods.length]);
      meals.push({
        ...emptyMeal('EVERY_DAY', weekDay),
        title: `${WEEK_DAY_NAMES[weekDay]} · Comida ${mealIndex + 1}`,
        // Sin hora: no se inventan horarios. La hora la decide el coach con el atleta.
        localTime: '',
        instructions: 'Propuesta automática desde preferencias. Confirmar alimento, preparación, cantidad, tolerancia y aporte nutricional antes de aprobar.',
        items: unique(selected).map((foodName) => {
          const matched = matchCatalogFood(foodName, catalog);
          return matched ? catalogFoodToDraftItem(matched) : {
            ...emptyItem(), foodName, quantity: '1', unit: 'SERVING',
            portion: 'Porción por definir y validar por el coach',
          };
        }),
      });
    }
  }
  return meals;
}

// La nota del plan admite 4000 caracteres (contrato del editor): las respuestas largas se recortan de forma visible.
const clipNote = (text) => (text.length <= 4000 ? text : `${text.slice(0, 3985)}… [recortado]`);

const noteLines = ({ survey, profile, answers, estimate, foods }) => [
  `Encuesta ${survey.latest.revision} · ${survey.latest.answeredAt}`,
  `Objetivo vigente (perfil): ${goalLabel(profile?.goal, 'es') || 'Sin definir'}`,
  `Objetivo declarado en la encuesta: ${goalLabel(answers.goal, 'es') || 'Sin respuesta'}`,
  `Alergias o intolerancias declaradas: ${answers.allergies}`,
  `Evitar: ${answers.avoid}`,
  `Horarios y disponibilidad: ${answers.schedule}`,
  `Actividad declarada: ${answers.activityLevel || 'Sin responder'} · sesiones semanales: ${answers.trainingSessions || 'Sin responder'}`,
  estimate.status === 'READY'
    ? `Cálculo inicial: Mifflin-St Jeor + factor de actividad declarado + ajuste conservador por objetivo. Gasto en reposo estimado ${estimate.rationale.energy.restingEnergyKcal} kcal; mantenimiento estimado ${estimate.rationale.energy.maintenanceKcal} kcal.`
    : estimate.rationale.missing.includes('goal')
      ? `No se calcularon objetivos automáticos: ${goalReviewMessage(profile?.goal, 'es')}${estimate.rationale.missing.filter((key) => key !== 'goal').length ? ` También faltan: ${estimate.rationale.missing.filter((key) => key !== 'goal').map((key) => (key === 'sex' ? 'gender' : key)).join(', ')}.` : ''}`
      : estimate.rationale.missing.length
        ? `No se calcularon objetivos automáticos: faltan ${estimate.rationale.missing.map((key) => (key === 'sex' ? 'gender' : key)).join(', ')}.`
        : estimate.status === 'INFEASIBLE'
          ? 'No se calcularon objetivos automáticos: el reparto de macronutrientes es inviable con las reglas actuales.'
          : 'No se calcularon objetivos automáticos: el caso queda fuera del ámbito configurado o tiene contexto clínico; requiere revisión profesional.',
  ...estimate.rationale.warnings,
  `Catálogo verificado: ${foods.recognized} de ${foods.allFoods.length} alimentos reconocidos.`,
  foods.excludedFoods.length ? `Excluidos por alergias o alimentos a evitar declarados: ${foods.excludedFoods.join(', ')}.` : 'No se detectaron conflictos directos entre el catálogo y las restricciones declaradas.',
  'Los alimentos se distribuyeron en siete días. Las coincidencias del catálogo incluyen gramos y nutrientes; el coach debe validar preparación, tolerancia y cantidad antes de enviar a revisión.',
];

// Precarga manual del coach («Preparar propuesta semanal»), compatible con F1: si el objetivo no permite calcular, el borrador
// trae las comidas sin cifras objetivo y la nota lo explica (el formulario exige objetivos antes de guardar).
// Revisión de cierre: con alergias no reconocidas sin aclarar no hay menú (tampoco por esta vía); las aclaraciones registradas
// se aplican como en la propuesta automática.
export function buildSevenDayNutritionDraft({ survey, profile, foodGroups = [], catalog = [], clarifications = [] }) {
  const answers = survey?.latest?.answers;
  if (!answers || survey.pending) return null;
  const mealCount = Number(answers.meals);
  if (!Number.isInteger(mealCount) || mealCount < 2 || mealCount > 6) return null;
  const restrictions = applyAllergyClarifications(parseNutritionRestrictions(answers), clarifications);
  if (restrictions.unrecognizedAllergies.length) return null;
  const foods = selectFoods({ answers, foodGroups, catalog, restrictions });
  if (!foods.allFoods.length || !foods.allowedFoods.length) return null;
  const estimate = estimateNutrition({ profile, answers, survey: survey.latest });
  const targets = calculateNutritionTargets({ ...profile, goal: profile?.goal, activityLevel: answers.activityLevel });
  return {
    ...emptyDraftForm(),
    title: `Propuesta semanal desde encuesta ${survey.latest.revision}`,
    calories: targets.available ? String(targets.calories) : '',
    protein: targets.available ? String(targets.protein) : '',
    carbs: targets.available ? String(targets.carbs) : '',
    fat: targets.available ? String(targets.fat) : '',
    note: clipNote(noteLines({ survey, profile, answers, estimate, foods }).join('\n')),
    meals: weeklyMeals({ mealCount, pools: foods.pools, catalog }),
    proposal: targets,
    surveyRestrictions: restrictions,
    excludedFoods: foods.excludedFoods,
  };
}

// Propuesta automática (F2): estimación + 7 días + optimizador con candados y modo de precisión + rationale completo.
// Si la estimación no es READY devuelve la ficha (form = null): nunca un borrador con cifras presentadas como válidas.
// baseForm/lockedSlots: regeneración que conserva las comidas fijadas del borrador existente (misma clave estable).
// clarifications: aclaraciones de alergias no reconocidas registradas por el coach (sin ellas no hay menú).
// timeZoneSource: de dónde sale la zona horaria del plan (PLAN, ATHLETE_DEVICE o CONFIRMED, como la traza del servidor); queda en el rationale.
export function buildWeeklyProposal({ survey, profile, catalog = [], foodGroups = [], precisionMode = DEFAULT_PRECISION_MODE, timeZone = '', startsOn = '', now = new Date(), baseForm = null, lockedSlots = [], clarifications = [], timeZoneSource = null }) {
  const latest = survey?.latest;
  const answers = latest?.answers;
  if (!answers) return { status: 'REVIEW_REQUIRED', form: null, rationale: { status: 'REVIEW_REQUIRED', missing: ['survey'] } };
  const estimate = estimateNutrition({ profile, answers, survey: latest, precisionMode, now, clarifications });
  const restrictions = estimate.restrictions;
  const foods = selectFoods({ answers, foodGroups, catalog, restrictions });
  const mealCount = Number(answers.meals);
  const rationale = { ...estimate.rationale, foods: { matched: foods.matched, unmatched: foods.unmatched, excluded: foods.excludedFoods } };
  rationale.source = { ...rationale.source, timeZone: { value: timeZone || null, source: timeZone ? timeZoneSource : null } };
  if (!Number.isInteger(mealCount) || mealCount < 2 || mealCount > 6) rationale.missing = [...new Set([...rationale.missing, 'mealsPerDay'])];
  if (!foods.allowedFoods.length) rationale.missing = [...new Set([...rationale.missing, 'foods'])];
  if (estimate.status !== 'READY' || rationale.missing.length) {
    rationale.status = estimate.status === 'READY' ? 'REVIEW_REQUIRED' : estimate.status;
    return { status: rationale.status, form: null, rationale };
  }
  let meals = weeklyMeals({ mealCount, pools: foods.pools, catalog });
  const locked = new Set(lockedSlots);
  if (baseForm && locked.size) {
    const baseSlots = formMealSlots(baseForm.meals || []);
    const generatedSlots = formMealSlots(meals);
    meals = meals.map((meal, index) => {
      const key = slotKey(generatedSlots[index]);
      if (!locked.has(key)) return meal;
      const baseIndex = baseSlots.findIndex((slot) => slotKey(slot) === key);
      return baseIndex >= 0 ? { ...structuredClone(baseForm.meals[baseIndex]), locked: true } : meal;
    });
  }
  const form = {
    ...emptyDraftForm(),
    title: `Propuesta semanal desde encuesta ${latest.revision}`,
    timeZone,
    startsOn,
    calories: String(estimate.targets.calories),
    protein: String(estimate.targets.protein),
    carbs: String(estimate.targets.carbs),
    fat: String(estimate.targets.fat),
    note: clipNote(noteLines({ survey, profile, answers, estimate, foods }).join('\n')),
    meals,
    precisionMode: rationale.precision.mode,
    surveyRestrictions: restrictions,
    excludedFoods: foods.excludedFoods,
  };
  const optimization = optimizeNutritionDraft(form, catalog, restrictions, { precisionMode: rationale.precision.mode, lockedSlots: [...locked] });
  rationale.optimization = {
    solution: optimization.solution,
    lockedSlots: optimization.lockedSlots,
    conflicts: optimization.conflicts.map((c) => ({ type: c.type, weekDay: c.weekDay, macro: c.macro ?? null, sourceCode: c.sourceCode ?? null })),
    days: optimization.days.map((day) => ({ weekDay: day.weekDay, status: day.status, unknownItems: day.unknownItems, deviation: day.deviation })),
  };
  rationale.status = optimization.solution === 'INFEASIBLE' ? 'INFEASIBLE' : 'READY';
  return { status: rationale.status, form: optimization.form, rationale, optimization };
}
