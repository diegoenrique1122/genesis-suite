// F7.3 de diciembre · Playbook de la Ayuda: guías de tres pasos por perfil sobre tareas reales, filtradas por plan, apps
// efectivas y compuertas. Puro: el texto vive en guidanceText.js y aquí solo se decide qué guía corresponde.
import { guideText } from './guidanceText.js';
import { normalizeTourContext, tourFamily } from './tours.js';

const GUIDES = Object.freeze([
  { id: 'coach-today', family: 'COACH' },
  // Revisar y aprobar borradores nutricionales exige gestionar nutrición (Evolución y Élite).
  { id: 'coach-draft', family: 'COACH', when: (c) => c.manageNutrition },
  { id: 'coach-renewals', family: 'COACH' },
  { id: 'athlete-workout', family: 'ATHLETE', when: (c) => c.apps.trainerPro },
  { id: 'athlete-portions', family: 'ATHLETE', when: (c) => c.apps.architect },
  { id: 'athlete-discipline', family: 'ATHLETE', when: (c) => c.apps.discipline },
  // Women's: solo para una atleta elegible (Élite y con la app habilitada). No usa datos del diario.
  { id: 'athlete-womens', family: 'ATHLETE', when: (c) => c.apps.hormonal },
]);

export const PLAYBOOK_IDS = Object.freeze(GUIDES.map((guide) => guide.id));

/** Guías para un perfil y su contexto efectivo: [{ id, title, steps: [3 textos] }]. */
export function selectGuides(profile, context = {}, locale = 'es') {
  const family = tourFamily(profile);
  if (!family) return [];
  const c = normalizeTourContext(profile, context);
  return GUIDES
    .filter((guide) => guide.family === family && (!guide.when || guide.when(c)))
    .map((guide) => ({ id: guide.id, ...guideText(guide.id, locale, c) }));
}
