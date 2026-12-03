// F2 · Reglas del motor nutricional de El Arquitecto: UNA sola definición, versionada, para el cálculo, el optimizador,
// la interfaz y el rationale persistido. Sin fórmulas nuevas respecto a F1: se centralizan las que ya existían.
import { GOAL_NUTRITION_RULES } from './goalContract.js';

export const NUTRITION_ENGINE_VERSION = 'genesis-architect-engine/2.0.0';
export const NUTRITION_RULES_VERSION = 'nutrition-rules/2026-12-v1';

// Método energético por defecto (el existente). Otros métodos no se activan en F2.
export const ENERGY_METHODS = Object.freeze({
  MIFFLIN_ST_JEOR: Object.freeze({
    id: 'MIFFLIN_ST_JEOR',
    coefficients: Object.freeze({ weightKg: 10, heightCm: 6.25, ageYears: -5, male: 5, female: -161 }),
    source: 'Mifflin MD, St Jeor ST, Hill LA, Scott BJ, Daugherty SA, Koh YO. A new predictive equation for resting energy expenditure in healthy individuals. Am J Clin Nutr. 1990;51(2):241-247. doi:10.1093/ajcn/51.2.241',
    scope: 'Adultos sanos. Estima el gasto en reposo de una población: en una persona concreta puede desviarse de forma apreciable.',
  }),
});
export const DEFAULT_ENERGY_METHOD = 'MIFFLIN_ST_JEOR';

// Multiplicadores de actividad que el producto ya usaba (sin cambios). Las opciones de la encuesta describen sesiones de
// entrenamiento por semana: el factor INCLUYE el ejercicio declarado y no se suma ningún gasto de ejercicio adicional.
export const ACTIVITY_LEVELS = Object.freeze({
  SEDENTARY: Object.freeze({ factor: 1.2, includesExercise: true }),
  LIGHT: Object.freeze({ factor: 1.375, includesExercise: true }),
  MODERATE: Object.freeze({ factor: 1.55, includesExercise: true }),
  HIGH: Object.freeze({ factor: 1.725, includesExercise: true }),
  VERY_HIGH: Object.freeze({ factor: 1.9, includesExercise: true }),
});
export const ACTIVITY_FACTORS = Object.freeze(Object.fromEntries(Object.entries(ACTIVITY_LEVELS).map(([k, v]) => [k, v.factor])));

// Reparto de macronutrientes: reglas cerradas en F1 (proteína por objetivo y grasa fija por kg). No se escala por edad ni se
// deduce una prescripción clínica del peso o del IMC.
export const MACRO_RULES = Object.freeze({
  fatPerKg: 0.8,
  kcalPerGram: Object.freeze({ protein: 4, carbs: 4, fat: 9 }),
  proteinPerKgByGoal: Object.freeze(Object.fromEntries(Object.entries(GOAL_NUTRITION_RULES).map(([code, rule]) => [code, rule.proteinPerKg]))),
  energyFactorByGoal: Object.freeze(Object.fromEntries(Object.entries(GOAL_NUTRITION_RULES).map(([code, rule]) => [code, rule.energyFactor]))),
});

// Ámbito configurado del cálculo automático. Fuera de él no se generan cifras: requiere revisión profesional.
export const ENGINE_SCOPE = Object.freeze({ minAge: 18, maxAge: 75, minWeightKg: 35, maxWeightKg: 250, minHeightCm: 130, maxHeightCm: 220 });

// Redondeo visible: gramos de macronutrientes y kcal enteras; cantidades de alimento en pasos de 5 g.
export const ROUNDING = Object.freeze({ macroGrams: 1, kcal: 1, foodGramsStep: 5, foodGramsMin: 5 });

// Límites del optimizador respecto a la ración por defecto del catálogo (los que ya usaba).
export const OPTIMIZER_BOUNDS = Object.freeze({ minFactor: 0.35, maxFactor: 3, passes: 4 });

// Modos de precisión: tolerancia OPERATIVA del cálculo (diferencia diaria frente al objetivo de cada macronutriente; las
// calorías se muestran como desviación informativa). No califican al atleta ni cambian la adherencia registrada (Disciplina, F3).
export const PRECISION_RULES_VERSION = 'precision-rules/2026-12-v1';
export const PRECISION_MODES = Object.freeze({
  OPTIMAL: Object.freeze({ tolerancePct: 3, es: 'Óptimo: cada día dentro de ±3 % en cada macronutriente.', en: 'Optimal: every day within ±3% for each macronutrient.' }),
  BETTER: Object.freeze({ tolerancePct: 5, es: 'Mejor: cada día dentro de ±5 % en cada macronutriente.', en: 'Better: every day within ±5% for each macronutrient.' }),
  GOOD: Object.freeze({ tolerancePct: 10, es: 'Bueno: cada día dentro de ±10 % en cada macronutriente (el criterio que ya usaba el editor).', en: 'Good: every day within ±10% for each macronutrient (the editor\'s previous criterion).' }),
  HABITS: Object.freeze({ tolerancePct: null, es: 'Hábitos: se proponen alimentos y raciones de referencia sin ajustar cantidades a los macronutrientes; no se evalúa ni se inventa cumplimiento.', en: 'Habits: foods and reference portions without fitting quantities to macros; compliance is neither evaluated nor invented.' }),
});
export const DEFAULT_PRECISION_MODE = 'GOOD';

// Estados de preparación que el catálogo puede documentar. null = desconocido (nunca se infiere ni se convierte).
export const PREPARATION_STATES = Object.freeze(['RAW', 'DRY', 'COOKED', 'DRAINED']);
export const PREPARATION_LABELS = Object.freeze({
  RAW: Object.freeze({ es: 'crudo', en: 'raw' }),
  DRY: Object.freeze({ es: 'seco, sin cocinar', en: 'dry, uncooked' }),
  COOKED: Object.freeze({ es: 'cocido', en: 'cooked' }),
  DRAINED: Object.freeze({ es: 'escurrido', en: 'drained' }),
});

// Señales de contexto clínico en texto libre (perfil y encuesta). Solo activan «requiere revisión profesional»; no diagnostican
// y su ausencia NO significa ausencia de contraindicaciones. El texto del atleta no se copia al rationale ni a los avisos.
export const CLINICAL_SIGNALS = Object.freeze([
  /\bdiabet/, /\binsulin/, /\bembaraz/, /\bpregnan/, /\blactanc/, /\bbreastfeed/, /\brenal\b/, /\brinon/, /\bkidney/,
  /\bhipertens/, /\bhypertens/, /\bcardiac/, /\bcardiop/, /\bcorazon/, /\bheart\b/, /\bcancer/, /\boncolog/, /\banorexi/, /\bbulimi/,
  /\btrastorno (de la )?conducta alimentaria/, /\btrastorno alimentari/, /\beating disorder/, /\bbariatric/,
  /\bmedicac/, /\bmedicament/, /\bmedication/, /\bfarmaco/, /\btiroid/, /\bthyroid/, /\bepilep/, /\bhigado/, /\bliver\b/,
  /\bgota\b/, /\bgout\b/, /\bcolitis/, /\bcrohn/,
]);

export const SUPPLEMENT_POLICY_VERSION = 'supplement-policy/2026-12-v1';
