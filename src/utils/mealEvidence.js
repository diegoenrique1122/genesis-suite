// F6.1 · Estados de la evidencia de comidas (sin dependencias: se prueba en Node). La foto archivada nunca se pide a Storage:
// se muestra su estado en texto, así no hay imágenes rotas. Lo desconocido tampoco se pinta como imagen.
export const MEAL_EVIDENCE_STATES = Object.freeze(['ACTIVE', 'ARCHIVED_REVIEWED', 'ARCHIVED_EXPIRED', 'UNAVAILABLE']);
const LABELS = Object.freeze({
  ARCHIVED_REVIEWED: 'Evidencia revisada y archivada',
  ARCHIVED_EXPIRED: 'Foto vencida y archivada',
  UNAVAILABLE: 'Foto no disponible',
});

/** Texto (en español; se traduce con uiText) para un estado que no se muestra como imagen. null = se puede mostrar. */
export function mealEvidenceLabel(state) {
  return LABELS[state] ?? null;
}

/** Normaliza la respuesta del servidor: solo estados conocidos; lo desconocido no se muestra como imagen. */
export function normalizeMealEvidence(raw, paths) {
  const out = {};
  for (const path of paths) {
    const item = raw && typeof raw === 'object' ? raw[path] : null;
    const state = MEAL_EVIDENCE_STATES.includes(item?.state) ? item.state : 'UNAVAILABLE';
    out[path] = { state, reviewedAt: item?.reviewedAt ?? null, archivedAt: item?.archivedAt ?? null, dueAt: item?.dueAt ?? null };
  }
  return out;
}
