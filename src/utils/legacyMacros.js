import { nutritionRuleForGoal } from './goalContract.js';

// Reparto por kilo de las pantallas heredadas (editor de macros del coach y recalibración heredada del atleta).
// Antes estaba duplicado en ClientProfile y ElArquitecto y comparaba etiquetas en español; ahora lee el contrato central.
// Sin datos suficientes no inventa: un peso ausente no se sustituye por 70 kg ni por 0, y un objetivo ausente, desconocido o
// heredado ambiguo devuelve un resultado que requiere revisión.
export function legacyMacroTotals(weightKg, goal) {
  const weight = Number(weightKg);
  const goalRule = nutritionRuleForGoal(goal);
  const missing = [];
  if (weightKg === null || weightKg === undefined || weightKg === '' || !Number.isFinite(weight) || weight <= 0) missing.push('weight');
  if (!goalRule.ok) {
    return { available: false, requiresReview: true, reason: goalRule.reason, missing: [...missing, 'goal'], goal: goalRule.resolution };
  }
  if (missing.length) return { available: false, requiresReview: true, reason: 'DATA_MISSING', missing, goal: goalRule.resolution };
  const perKg = goalRule.rule.legacyMacrosPerKg;
  const protein = Math.round(weight * perKg.protein);
  const fats = Math.round(weight * perKg.fat);
  const carbs = Math.round(weight * perKg.carbs);
  return {
    available: true,
    requiresReview: false,
    code: goalRule.code,
    goal: goalRule.resolution,
    totals: { calories: Math.round((protein * 4) + (carbs * 4) + (fats * 9)), protein, carbs, fats },
  };
}
