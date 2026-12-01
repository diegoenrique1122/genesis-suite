/**
 * GENESIS OS
 * APP ELIGIBILITY
 */

import { COACH_PLANS } from '../plans/planDefinitions.js';


function normalizeGender(gender) {

  if (!gender) {
    return null;
  }

  const normalized = String(gender)
    .trim()
    .toUpperCase();


  if (
    normalized === 'FEMALE' ||
    normalized === 'FEMENINO' ||
    normalized === 'MUJER'
  ) {
    return 'FEMALE';
  }


  if (
    normalized === 'MALE' ||
    normalized === 'MASCULINO' ||
    normalized === 'HOMBRE'
  ) {
    return 'MALE';
  }


  return normalized;
}


/** Women's Performance is reserved for an eligible athlete account. */
export function canUseHormonal({
  role,
  mode,
  plan,
  gender,
}) {

  const normalizedGender =
    normalizeGender(gender);


  return (
    role === 'ATHLETE' &&
    mode === 'ATHLETE' &&
    plan === 'ELITE' &&
    normalizedGender === 'FEMALE'
  );
}


/**
 * Capacidades del coach por plan B2B (F0). El servidor aplica las mismas reglas;
 * aquí solo deciden qué controles se muestran o se habilitan.
 * Super Admin en modo coach opera con capacidades Élite (igual que getEntitlements).
 */
function coachDefinition({ role = 'COACH', coachPlan }) {
  if (role === 'SUPER_ADMIN') return COACH_PLANS.ELITE;
  if (role !== 'COACH') return null;
  return COACH_PLANS[coachPlan] || null;
}


/** TrainerPro: editar y aprobar rutinas (Evolución y Élite). */
export function canCoachEditTraining({ role = 'COACH', coachPlan } = {}) {
  return coachDefinition({ role, coachPlan })?.features.trainingOverride === true;
}


/** El Arquitecto: crear, revisar, aprobar y seleccionar versiones (Evolución y Élite). */
export function canCoachManageNutrition({ role = 'COACH', coachPlan } = {}) {
  return coachDefinition({ role, coachPlan })?.features.nutritionOverride === true;
}


/** Módulos exclusivos Élite del coach: Disciplina, Women's Performance y marca blanca. */
export function canCoachUseEliteModule({ role = 'COACH', coachPlan, module } = {}) {
  const definition = coachDefinition({ role, coachPlan });
  if (!definition) return false;
  if (module === 'discipline') return definition.apps.discipline === true;
  if (module === 'hormonal') return definition.apps.hormonal === true;
  if (module === 'whiteLabel') return definition.features.whiteLabel === true;
  return false;
}


export {
  normalizeGender,
};