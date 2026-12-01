// Plazas de atletas activos por plan del coach (F0): interpretación de la respuesta del servidor y mensajes.
// El servidor (disparadores sobre athlete_programs/athletes_profile) es la autoridad; la interfaz solo anticipa el bloqueo.
import { getCoachCapacityState } from '../core/plans/planDefinitions.js';

export const ATHLETE_LIMIT_CODE = 'GENESIS_COACH_ATHLETE_LIMIT_REACHED';
export const CUSTOM_PLAN_STUDY_HINT = 'GENESIS_CUSTOM_PLAN_STUDY_REQUIRED';
export const CUSTOM_PLAN_STUDY_REQUEST_TYPE = 'CUSTOM_PLAN_STUDY';

export const ATHLETE_LIMIT_MESSAGE = 'Alcanzaste el tope de atletas activos de tu plan. Libera una plaza o solicita un cambio de plan en Ajustes.';
export const CUSTOM_PLAN_STUDY_MESSAGE = 'Alcanzaste el tope de 149 atletas activos del plan Coach Élite. Solicita un estudio de plan a medida (Estudio) para seguir creciendo.';

const textOf = (error) => [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');

export const isAthleteLimitReached = (error) => textOf(error).includes(ATHLETE_LIMIT_CODE);

const parseDetail = (text) => {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
};

// Detalle que envía el servidor: {"plan": ..., "limit": ..., "active": ...}. Devuelve null si no es legible.
export function athleteLimitDetail(error) {
  if (!isAthleteLimitReached(error)) return null;
  const detail = parseDetail(error?.details);
  const plan = typeof detail?.plan === 'string' ? detail.plan : null;
  return {
    plan,
    limit: Number.isInteger(detail?.limit) ? detail.limit : null,
    active: Number.isInteger(detail?.active) ? detail.active : null,
    requiresCustomPlanStudy: error?.hint === CUSTOM_PLAN_STUDY_HINT || plan === 'ELITE',
  };
}

// Mensaje claro para el rechazo por tope; null si el error es otro.
export function describeAthleteLimitError(error) {
  const detail = athleteLimitDetail(error);
  if (!detail) return null;
  return detail.requiresCustomPlanStudy ? CUSTOM_PLAN_STUDY_MESSAGE : ATHLETE_LIMIT_MESSAGE;
}

// Respuesta de public.genesis_coach_athlete_capacity() -> estado para la interfaz. null si no es válida
// (por ejemplo, si la función aún no existe en ese proyecto): entonces la interfaz no bloquea y decide el servidor.
export function capacityFromServer(payload) {
  if (!payload || typeof payload !== 'object' || typeof payload.plan !== 'string') return null;
  const state = getCoachCapacityState({ plan: payload.plan, activeCount: payload.active });
  if (!state.plan) return null;
  return { ...state, serverLimit: Number.isInteger(payload.limit) ? payload.limit : null };
}

// Solicitud al Super Admin para estudiar un plan a medida cuando un coach Élite llega al tope.
export function buildCustomPlanStudyRequest({ coachId, active, limit }) {
  return {
    coach_id: coachId,
    request_type: CUSTOM_PLAN_STUDY_REQUEST_TYPE,
    requested_plan: null,
    note: `Estudio de plan a medida: ${active}/${limit} atletas activos con el plan Coach Élite.`,
    status: 'PENDING',
  };
}
