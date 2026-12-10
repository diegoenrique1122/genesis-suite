// F6.2 · «Mi ruta» de Women's Performance: vista pura de la respuesta de genesis_womens_performance_route.
// Reglas: lo que el servidor no informa queda «sin informar» (null), nunca se deduce; no se lee ni se estima el ciclo;
// la ruta funciona igual sin ciclo, con ciclos irregulares, anticoncepción o menopausia porque no depende de ellos.
import { GOAL_CODES } from './goalContract.js';

const NO_PLAN_STATES = new Set(['NO_PLAN', 'NO_SELECTION', 'VERSION_SCHEDULED', 'VERSION_EXPIRED', 'PROGRAM_NOT_NUTRITION']);
const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;
const isLocalDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const scale = (value) => (Number.isInteger(value) && value >= 1 && value <= 5 ? value : null);

export function womensRouteView(route) {
  if (!route || route.available !== true) return { available: false };
  const today = route.today && typeof route.today === 'object' ? route.today : null;
  const week = isPositiveInteger(route.week) ? route.week : null;
  const weeks = isPositiveInteger(route.weeks) ? route.weeks : null;
  const nutrition = today?.nutrition ?? null;
  let nutritionView = null;
  if (nutrition?.state === 'PLANNED' && nutrition.versionId) {
    nutritionView = {
      state: 'PLANNED',
      versionNumber: isPositiveInteger(nutrition.versionNumber) ? nutrition.versionNumber : null,
      versionTitle: typeof nutrition.versionTitle === 'string' && nutrition.versionTitle.trim() ? nutrition.versionTitle.trim() : null,
      meals: Number.isInteger(nutrition.meals) && nutrition.meals >= 0 ? nutrition.meals : null,
    };
  } else if (nutrition && NO_PLAN_STATES.has(nutrition.state)) {
    nutritionView = { state: 'NO_PLAN' };
  }
  // Tipo de día: solo el que fija el calendario del coach; cualquier otra fuente no se presenta como hecho.
  const dayType = today?.dayTypeSource === 'SCHEDULE' && ['TRAINING', 'REST'].includes(today?.dayType) ? today.dayType : null;
  return {
    available: true,
    localDate: isLocalDate(route.localDate) ? route.localDate : null,
    goal: GOAL_CODES.includes(route.goal) ? route.goal : null,
    block: route.block?.programId ? {
      serviceFocus: route.block.serviceFocus ?? null,
      packageTier: route.block.packageTier ?? null,
      startsOn: isLocalDate(route.block.startsOn) ? route.block.startsOn : null,
      endsOn: isLocalDate(route.block.endsOn) ? route.block.endsOn : null,
    } : null,
    week: week && (!weeks || week <= weeks) ? week : null,
    weeks,
    today: today ? {
      dayType,
      nutrition: nutritionView,
      trainingSessions: Number.isInteger(today.trainingSessions) && today.trainingSessions >= 0 ? today.trainingSessions : null,
      energy: scale(today.energy),
      recovery: scale(today.recovery),
    } : null,
    professionalReview: route.guard?.professionalReview === true,
  };
}

// Declaración clínica: tres estados por campo. null = sin indicar (desconocido), nunca «no».
export const CLINICAL_FIELDS = Object.freeze(['pregnancy', 'postpartum', 'otherCondition', 'unexpectedAbsence']);
export const clinicalChoice = (value) => (value === true ? 'YES' : value === false ? 'NO' : '');
export const clinicalValue = (choice) => (choice === 'YES' ? true : choice === 'NO' ? false : null);

export function clinicalArgs(form = {}) {
  return {
    p_pregnancy: clinicalValue(form.pregnancy),
    p_postpartum: clinicalValue(form.postpartum),
    p_other_condition: clinicalValue(form.otherCondition),
    p_unexpected_absence: clinicalValue(form.unexpectedAbsence),
  };
}

// Identificador de envío estable para reintentos: se crea al abrir el formulario y se reutiliza hasta que el envío termina.
export function newClientRequestId(random = globalThis.crypto) {
  if (random?.randomUUID) return random.randomUUID();
  const bytes = new Uint8Array(16);
  random.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
