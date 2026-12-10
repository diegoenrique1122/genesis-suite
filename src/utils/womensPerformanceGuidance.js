const VALID_FOCUS = new Set(['TRAINING', 'NUTRITION', 'RECOVERY']);

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function metricsFrom(insight = {}) {
  return {
    averageEnergy: numeric(insight.averageEnergy),
    averageRecovery: numeric(insight.averageRecovery),
    symptomDays: Math.max(0, numeric(insight.symptomDays) ?? 0),
    observedDays: Math.max(0, numeric(insight.observedDays) ?? 0),
  };
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

// F6 · Guarda clínica: con embarazo, posparto, otra condición declarada o ausencia inesperada durante una pérdida de grasa,
// la orientación pasa a revisión profesional y nunca propone intensificar el déficit ni la exigencia.
export const PROFESSIONAL_REVIEW_GUIDANCE = Object.freeze({
  status: 'PROFESSIONAL_REVIEW',
  title: 'Revisión profesional recomendada',
  summary: 'La atleta declaró una situación que requiere criterio profesional. No se proponen aumentos de déficit ni de exigencia.',
  actions: Object.freeze([
    'Mantener el plan aprobado mientras un profesional de salud revisa la situación.',
    'Coordinar cualquier ajuste con el profesional que acompaña a la atleta.',
  ]),
});

export function buildWomensPerformanceGuidance(insight = {}, focus = 'TRAINING', { professionalReview = false } = {}) {
  const selectedFocus = VALID_FOCUS.has(focus) ? focus : 'TRAINING';
  if (professionalReview) return { focus: selectedFocus, ...PROFESSIONAL_REVIEW_GUIDANCE, actions: [...PROFESSIONAL_REVIEW_GUIDANCE.actions] };
  const metrics = metricsFrom(insight);
  const lowEnergy = metrics.averageEnergy !== null && metrics.averageEnergy <= 2.5;
  const lowRecovery = metrics.averageRecovery !== null && metrics.averageRecovery <= 2.5;
  const frequentSymptoms = metrics.observedDays >= 3 && metrics.symptomDays / metrics.observedDays >= 0.4;

  if (metrics.observedDays < 3) {
    return {
      focus: selectedFocus,
      status: 'NEEDS_DATA',
      title: 'Primero construye una referencia personal',
      summary: 'Aún no hay suficientes registros para proponer un ajuste responsable.',
      actions: [
        'Registra energía, recuperación y síntomas durante varios días.',
        'Mantén el plan aprobado y comunica cualquier malestar relevante a tu entrenador.',
      ],
    };
  }

  const actions = [];
  if (selectedFocus === 'TRAINING') {
    if (lowRecovery) actions.push('Revisar la carga, el RIR y la tolerancia antes de progresar la sesión.');
    if (lowEnergy) actions.push('Confirmar disposición para entrenar y evitar aumentar la intensidad solo por calendario.');
    if (frequentSymptoms) actions.push('Valorar ajustes puntuales de volumen o selección de ejercicios según la respuesta individual.');
    if (!lowEnergy && !lowRecovery && !frequentSymptoms) actions.push('Conservar el programa actual y seguir comparando rendimiento y recuperación.');
  }
  if (selectedFocus === 'NUTRITION') {
    if (lowEnergy) actions.push('Revisar ingesta real, distribución de comidas, hidratación y disponibilidad energética.');
    if (lowRecovery) actions.push('Comprobar que el plan cubre recuperación, proteína y energía alrededor del entrenamiento.');
    if (frequentSymptoms) actions.push('Revisar tolerancia digestiva y alimentos asociados sin imponer restricciones automáticas.');
    if (!lowEnergy && !lowRecovery && !frequentSymptoms) actions.push('Mantener la distribución nutricional aprobada y continuar observando adherencia y energía.');
  }
  if (selectedFocus === 'RECOVERY') {
    if (lowRecovery) actions.push('Revisar sueño, descanso, estrés y acumulación de carga con la atleta.');
    if (lowEnergy) actions.push('Relacionar la energía percibida con sueño, alimentación y exigencia de los días previos.');
    if (frequentSymptoms) actions.push('Observar persistencia e impacto de los síntomas; derivar a un profesional de salud si son intensos o preocupantes.');
    if (!lowEnergy && !lowRecovery && !frequentSymptoms) actions.push('Mantener los hábitos actuales y seguir registrando la respuesta individual.');
  }

  const needsReview = lowEnergy || lowRecovery || frequentSymptoms;
  return {
    focus: selectedFocus,
    status: needsReview ? 'REVIEW' : 'STABLE',
    title: needsReview ? 'Sugerencia de revisión individual' : 'Tendencia estable en los registros recientes',
    summary: needsReview
      ? 'Hay señales recientes que conviene revisar con la atleta antes de decidir cambios.'
      : 'No se observa una señal sostenida que justifique cambiar el plan aprobado.',
    actions: unique(actions),
  };
}

export function buildWomensPerformanceCoachDraft(guidance, { summaryShared = true } = {}) {
  if (!guidance) return [];
  return unique([
    summaryShared ? 'Hola. Revisé el resumen que decidiste compartir.' : 'Hola. Revisé tu consulta.',
    guidance.summary,
    ...guidance.actions.slice(0, 2),
    'Antes de modificar tu plan, cuéntame cómo te has sentido y revisaremos juntas la mejor opción.',
  ]);
}
