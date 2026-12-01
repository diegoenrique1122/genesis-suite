import { emptyDraftForm, emptyItem, emptyMeal } from '../services/nutritionPlanService.js';
import { catalogFoodToDraftItem, matchCatalogFood } from './nutritionCatalog.js';
import { foodRestrictionConflicts, parseNutritionRestrictions } from './nutritionOptimizer.js';
import { goalLabel, goalReviewMessage, nutritionRuleForGoal } from './goalContract.js';

export const ACTIVITY_FACTORS = Object.freeze({
  SEDENTARY: 1.2,
  LIGHT: 1.375,
  MODERATE: 1.55,
  HIGH: 1.725,
  VERY_HIGH: 1.9,
});

export const WEEK_DAY_NAMES = Object.freeze(['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']);

const round = (value) => Math.round(value);
const canonicalGender = (value) => {
  const normalized = String(value || '').trim().toUpperCase();
  if (['FEMALE', 'FEMENINO', 'MUJER'].includes(normalized)) return 'FEMALE';
  if (['MALE', 'MASCULINO', 'HOMBRE'].includes(normalized)) return 'MALE';
  return null;
};

// El objetivo se interpreta con el contrato central (códigos estables y valores heredados inequívocos). Ya no se deduce
// de texto libre: un objetivo ausente, desconocido o heredado ambiguo devuelve un resultado que requiere revisión.
export function calculateNutritionTargets({ age, weight, height, gender, goal, activityLevel }) {
  const raw = { age, weight, height };
  const numeric = { age: Number(age), weight: Number(weight), height: Number(height) };
  const sex = canonicalGender(gender);
  const activityFactor = ACTIVITY_FACTORS[activityLevel];
  // Un dato ausente nunca cuenta como 0: null, undefined o texto vacío se tratan como «falta».
  const missing = Object.entries(numeric)
    .filter(([key, value]) => raw[key] === null || raw[key] === undefined || raw[key] === '' || !Number.isFinite(value) || value <= 0)
    .map(([key]) => key);
  if (!sex) missing.push('gender');
  if (!activityFactor) missing.push('activityLevel');
  const goalRule = nutritionRuleForGoal(goal);
  if (!goalRule.ok) {
    return { available: false, requiresReview: true, reason: goalRule.reason, goal: goalRule.resolution, missing: [...new Set([...missing, 'goal'])] };
  }
  if (missing.length) return { available: false, requiresReview: true, reason: 'DATA_MISSING', goal: goalRule.resolution, missing: [...new Set(missing)] };

  // Mifflin-St Jeor is used only to prepare an editable estimate. The coach remains
  // responsible for checking clinical context, observed intake, progress and safety.
  const restingEnergy = (10 * numeric.weight) + (6.25 * numeric.height) - (5 * numeric.age) + (sex === 'MALE' ? 5 : -161);
  const maintenance = restingEnergy * activityFactor;
  const calories = round(maintenance * goalRule.rule.energyFactor);
  const proteinPerKg = goalRule.rule.proteinPerKg;
  const protein = round(numeric.weight * proteinPerKg);
  const fat = round(numeric.weight * 0.8);
  const carbs = Math.max(0, round((calories - (protein * 4) - (fat * 9)) / 4));
  return {
    available: true,
    requiresReview: false,
    goalCode: goalRule.code,
    goal: goalRule.resolution,
    calories,
    protein,
    carbs,
    fat,
    restingEnergy: round(restingEnergy),
    maintenanceCalories: round(maintenance),
    activityFactor,
    method: 'Mifflin-St Jeor + factor de actividad declarado + ajuste conservador por objetivo',
    warnings: [
      'Estimación editable: no sustituye valoración médica ni nutricional.',
      'Verificar disponibilidad energética, evolución, entrenamiento, alergias y contexto clínico antes de aprobar.',
    ],
  };
}

const unique = (values) => [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];

export function buildSevenDayNutritionDraft({ survey, profile, foodGroups = [], catalog = [] }) {
  const answers = survey?.latest?.answers;
  if (!answers || survey.pending) return null;
  const mealCount = Number(answers.meals);
  if (!Number.isInteger(mealCount) || mealCount < 2 || mealCount > 6) return null;

  const groupedFoods = foodGroups.map((group) => ({ ...group, foods: unique(group.foods || []) })).filter((group) => group.foods.length);
  const flatFoods = unique(String(answers.foods || '').split(/[,;\n]/));
  const allFoods = unique([...groupedFoods.flatMap((group) => group.foods), ...flatFoods]);
  if (!allFoods.length) return null;
  const restrictions = parseNutritionRestrictions(answers);
  const excludedFoods = allFoods.filter((foodName) => foodRestrictionConflicts(matchCatalogFood(foodName, catalog), restrictions).length > 0);
  const allowedFoods = allFoods.filter((foodName) => !excludedFoods.includes(foodName));
  if (!allowedFoods.length) return null;
  const safeGroupedFoods = groupedFoods.map((group) => ({ ...group, foods: group.foods.filter((food) => allowedFoods.includes(food)) })).filter((group) => group.foods.length);
  const catalogGroups = Object.values(allowedFoods.reduce((groups, foodName) => {
    const matched = matchCatalogFood(foodName, catalog);
    const key = matched?.category || 'UNMATCHED';
    groups[key] = [...(groups[key] || []), foodName];
    return groups;
  }, {}));

  // El objetivo vigente es el del perfil (alta o cambio aprobado por el coach). El objetivo escrito en la encuesta es contexto
  // y preferencia: se muestra en la nota pero no cambia el cálculo.
  const targets = calculateNutritionTargets({ ...profile, goal: profile?.goal, activityLevel: answers.activityLevel });
  const form = emptyDraftForm();
  const meals = [];
  for (let weekDay = 1; weekDay <= 7; weekDay += 1) {
    for (let mealIndex = 0; mealIndex < mealCount; mealIndex += 1) {
      const pools = safeGroupedFoods.length ? safeGroupedFoods.map((group) => group.foods) : catalogGroups;
      const selected = pools.map((foods, groupIndex) => foods[(weekDay + mealIndex + groupIndex - 1) % foods.length]);
      meals.push({
        ...emptyMeal('EVERY_DAY', weekDay),
        title: `${WEEK_DAY_NAMES[weekDay]} · Comida ${mealIndex + 1}`,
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

  return {
    ...form,
    title: `Propuesta semanal desde encuesta ${survey.latest.revision}`,
    calories: targets.available ? String(targets.calories) : '',
    protein: targets.available ? String(targets.protein) : '',
    carbs: targets.available ? String(targets.carbs) : '',
    fat: targets.available ? String(targets.fat) : '',
    note: [
      `Encuesta ${survey.latest.revision} · ${survey.latest.answeredAt}`,
      `Objetivo vigente (perfil): ${goalLabel(profile?.goal, 'es') || 'Sin definir'}`,
      `Objetivo declarado en la encuesta: ${goalLabel(answers.goal, 'es') || 'Sin respuesta'}`,
      `Alergias o intolerancias declaradas: ${answers.allergies}`,
      `Evitar: ${answers.avoid}`,
      `Horarios y disponibilidad: ${answers.schedule}`,
      `Actividad declarada: ${answers.activityLevel || 'Sin responder'} · sesiones semanales: ${answers.trainingSessions || 'Sin responder'}`,
      targets.available
        ? `Cálculo inicial: ${targets.method}. Gasto en reposo estimado ${targets.restingEnergy} kcal; mantenimiento estimado ${targets.maintenanceCalories} kcal.`
        : String(targets.reason || '').startsWith('GOAL_')
          ? `No se calcularon objetivos automáticos: ${goalReviewMessage(profile?.goal, 'es')}${targets.missing.filter((key) => key !== 'goal').length ? ` También faltan: ${targets.missing.filter((key) => key !== 'goal').join(', ')}.` : ''}`
          : `No se calcularon objetivos automáticos: faltan ${targets.missing.join(', ')}.`,
      ...(targets.warnings || []),
      `Catálogo verificado: ${allFoods.filter((food) => matchCatalogFood(food, catalog)).length} de ${allFoods.length} alimentos reconocidos.`,
      excludedFoods.length ? `Excluidos por alergias o alimentos a evitar declarados: ${excludedFoods.join(', ')}.` : 'No se detectaron conflictos directos entre el catálogo y las restricciones declaradas.',
      'Los alimentos se distribuyeron en siete días. Las coincidencias del catálogo incluyen gramos y nutrientes; el coach debe validar preparación, tolerancia y cantidad antes de enviar a revisión.',
    ].join('\n'),
    meals,
    proposal: targets,
    surveyRestrictions: restrictions,
    excludedFoods,
  };
}
