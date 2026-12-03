// Contrato central de objetivos del atleta (F1 · lote de actualización).
//
// - Identificadores persistidos ESTABLES: MAINTENANCE, MUSCLE_GAIN, RECOMPOSITION, FAT_LOSS. Las etiquetas traducidas solo se
//   muestran; nunca se guardan ni se comparan como identificador.
// - Valores heredados: antes de F1 el servidor aceptaba tres textos exactos. Se conservan tal cual en la base (no hay
//   conversión masiva) y se interpretan aquí:
//     · «Pérdida de Grasa»  → FAT_LOSS     (correspondencia inequívoca, misma regla nutricional que antes)
//     · «Ganancia Muscular» → MUSCLE_GAIN  (correspondencia inequívoca, misma regla nutricional que antes)
//     · «Recomposición»     → AMBIGUO. La interfaz anterior lo mostraba como «Recomposición (Mantenimiento)»: no se adivina
//       si era mantenimiento o recomposición. Sigue siendo legible y se aclara en una revisión voluntaria (cambio de objetivo).
//   Cualquier otro texto es desconocido: se muestra tal cual y no se interpreta.
// - Reglas nutricionales: una sola tabla para los dos motores existentes (Mifflin-St Jeor de la propuesta semanal y el
//   reparto por kilo de las pantallas heredadas). Son las reglas previas, sin fórmulas nuevas: mantenimiento y recomposición
//   comparten la estimación energética inicial y conservan objetivos distintos.

export const GOAL_CODES = Object.freeze(['MAINTENANCE', 'MUSCLE_GAIN', 'RECOMPOSITION', 'FAT_LOSS']);

export const GOAL_LABELS = Object.freeze({
  MAINTENANCE: Object.freeze({ es: 'Equilibrio / mantenimiento', en: 'Balance / maintenance' }),
  MUSCLE_GAIN: Object.freeze({ es: 'Ganancia muscular', en: 'Muscle gain' }),
  RECOMPOSITION: Object.freeze({ es: 'Recomposición corporal', en: 'Body recomposition' }),
  FAT_LOSS: Object.freeze({ es: 'Pérdida de grasa preservando músculo', en: 'Fat loss while preserving muscle' }),
});

// Textos exactos que el servidor aceptaba antes de F1 (private.validate_athlete_domain_authority y genesis_goal_change).
export const LEGACY_GOALS = Object.freeze({
  'Pérdida de Grasa': Object.freeze({ code: 'FAT_LOSS', candidates: Object.freeze(['FAT_LOSS']), label: Object.freeze({ es: 'Pérdida de Grasa', en: 'Fat loss' }) }),
  'Ganancia Muscular': Object.freeze({ code: 'MUSCLE_GAIN', candidates: Object.freeze(['MUSCLE_GAIN']), label: Object.freeze({ es: 'Ganancia Muscular', en: 'Muscle gain' }) }),
  'Recomposición': Object.freeze({
    code: null,
    candidates: Object.freeze(['MAINTENANCE', 'RECOMPOSITION']),
    label: Object.freeze({ es: 'Recomposición (Mantenimiento)', en: 'Body recomposition (maintenance)' }),
  }),
});

export const GOAL_STATUS = Object.freeze({
  CANONICAL: 'CANONICAL',
  LEGACY: 'LEGACY',
  AMBIGUOUS_LEGACY: 'AMBIGUOUS_LEGACY',
  UNKNOWN: 'UNKNOWN',
  MISSING: 'MISSING',
});

const language = (locale) => (String(locale || '').toLowerCase().startsWith('en') ? 'en' : 'es');

// Interpreta un valor guardado sin modificarlo. `input` conserva exactamente lo recibido.
export function resolveGoal(value) {
  if (value === null || value === undefined) return Object.freeze({ input: value ?? null, code: null, status: GOAL_STATUS.MISSING, candidates: Object.freeze([]) });
  if (typeof value !== 'string') return Object.freeze({ input: value, code: null, status: GOAL_STATUS.UNKNOWN, candidates: Object.freeze([]) });
  const text = value.trim().normalize('NFC');
  if (!text) return Object.freeze({ input: value, code: null, status: GOAL_STATUS.MISSING, candidates: Object.freeze([]) });
  if (GOAL_CODES.includes(text)) return Object.freeze({ input: value, code: text, status: GOAL_STATUS.CANONICAL, candidates: Object.freeze([text]) });
  const legacy = LEGACY_GOALS[text];
  if (legacy) {
    return Object.freeze({
      input: value,
      code: legacy.code,
      status: legacy.code ? GOAL_STATUS.LEGACY : GOAL_STATUS.AMBIGUOUS_LEGACY,
      candidates: legacy.candidates,
    });
  }
  return Object.freeze({ input: value, code: null, status: GOAL_STATUS.UNKNOWN, candidates: Object.freeze([]) });
}

export const isCanonicalGoal = (value) => resolveGoal(value).status === GOAL_STATUS.CANONICAL;
export const goalNeedsClarification = (value) => {
  const status = resolveGoal(value).status;
  return status === GOAL_STATUS.AMBIGUOUS_LEGACY || status === GOAL_STATUS.UNKNOWN;
};

// Texto legible para mostrar. Nunca devuelve un identificador interno ni pierde un valor desconocido.
// Devuelve null solo si no hay objetivo (la pantalla decide cómo mostrar «Sin definir»).
export function goalLabel(value, locale = 'es') {
  const resolved = resolveGoal(value);
  const lang = language(locale);
  if (resolved.status === GOAL_STATUS.CANONICAL) return GOAL_LABELS[resolved.code][lang];
  if (resolved.status === GOAL_STATUS.LEGACY || resolved.status === GOAL_STATUS.AMBIGUOUS_LEGACY) {
    return LEGACY_GOALS[String(value).trim().normalize('NFC')].label[lang];
  }
  if (resolved.status === GOAL_STATUS.UNKNOWN) return String(value);
  return null;
}

// Opciones para selectores: el valor es siempre el código estable.
export const goalOptions = (locale = 'es') => GOAL_CODES.map((code) => ({ value: code, label: GOAL_LABELS[code][language(locale)] }));

// ¿Dos valores significan el mismo objetivo? Mismo texto, o el mismo código inequívoco.
export function isSameGoal(a, b) {
  const left = resolveGoal(a);
  const right = resolveGoal(b);
  if (left.status === GOAL_STATUS.MISSING || right.status === GOAL_STATUS.MISSING) return false;
  if (typeof a === 'string' && typeof b === 'string' && a.trim().normalize('NFC') === b.trim().normalize('NFC')) return true;
  return Boolean(left.code && left.code === right.code);
}

// Código que un selector debe preseleccionar para un valor guardado: solo si la correspondencia es inequívoca.
export const preselectableGoalCode = (value) => resolveGoal(value).code ?? '';

// Reglas previas (sin cambios), ahora expresadas por código:
//   energyFactor / proteinPerKg → motor Mifflin-St Jeor de la propuesta semanal (antes: 0,9 y 2 g/kg para «pérdida»,
//   1,1 y 1,8 g/kg para «ganancia», 1 y 1,8 g/kg para el resto).
//   legacyMacrosPerKg → reparto por kilo de las pantallas heredadas (antes: «Pérdida de Grasa» 2,5/0,8/1,5;
//   «Ganancia Muscular» 2,2/1,0/4,5; el resto 2,2/0,8/3,0).
export const GOAL_NUTRITION_RULES = Object.freeze({
  FAT_LOSS: Object.freeze({ energyFactor: 0.9, proteinPerKg: 2, legacyMacrosPerKg: Object.freeze({ protein: 2.5, fat: 0.8, carbs: 1.5 }) }),
  MUSCLE_GAIN: Object.freeze({ energyFactor: 1.1, proteinPerKg: 1.8, legacyMacrosPerKg: Object.freeze({ protein: 2.2, fat: 1.0, carbs: 4.5 }) }),
  MAINTENANCE: Object.freeze({ energyFactor: 1, proteinPerKg: 1.8, legacyMacrosPerKg: Object.freeze({ protein: 2.2, fat: 0.8, carbs: 3.0 }) }),
  RECOMPOSITION: Object.freeze({ energyFactor: 1, proteinPerKg: 1.8, legacyMacrosPerKg: Object.freeze({ protein: 2.2, fat: 0.8, carbs: 3.0 }) }),
});

export const GOAL_REVIEW_REASONS = Object.freeze({
  MISSING: 'GOAL_MISSING',
  UNKNOWN: 'GOAL_UNRECOGNIZED',
  AMBIGUOUS_LEGACY: 'GOAL_AMBIGUOUS_LEGACY',
});

// Regla nutricional para un objetivo guardado. Si el objetivo falta, es desconocido o es un heredado ambiguo, devuelve un
// resultado explícito que requiere revisión: no se elige una intención por defecto.
export function nutritionRuleForGoal(value) {
  const resolution = resolveGoal(value);
  if (resolution.code) return Object.freeze({ ok: true, code: resolution.code, rule: GOAL_NUTRITION_RULES[resolution.code], resolution });
  return Object.freeze({ ok: false, requiresReview: true, reason: GOAL_REVIEW_REASONS[resolution.status], resolution });
}

// Mensaje legible (ES/EN) para un objetivo que requiere revisión antes de calcular.
export function goalReviewMessage(value, locale = 'es') {
  const resolution = resolveGoal(value);
  const en = language(locale) === 'en';
  if (resolution.status === GOAL_STATUS.AMBIGUOUS_LEGACY) {
    return en
      ? `The previous goal "${goalLabel(value, 'en')}" can mean maintenance or body recomposition. Clarify it with a voluntary goal review before calculating targets.`
      : `El objetivo anterior «${goalLabel(value, 'es')}» puede significar mantenimiento o recomposición. Acláralo con una revisión voluntaria del objetivo antes de calcular.`;
  }
  if (resolution.status === GOAL_STATUS.UNKNOWN) {
    return en
      ? `The saved goal "${String(value)}" is not one of the four goals. Review it with the coach before calculating targets.`
      : `El objetivo guardado «${String(value)}» no es uno de los cuatro objetivos. Revísalo con el entrenador antes de calcular.`;
  }
  if (resolution.status === GOAL_STATUS.MISSING) {
    return en ? 'There is no saved goal. Agree on one with the coach before calculating targets.' : 'No hay un objetivo guardado. Acuérdalo con el entrenador antes de calcular.';
  }
  return null;
}

// Nota para el panel de cambio de objetivo cuando el objetivo vigente es un heredado ambiguo o desconocido.
export function goalClarificationNote(value, locale = 'es') {
  const resolution = resolveGoal(value);
  const en = language(locale) === 'en';
  if (resolution.status === GOAL_STATUS.AMBIGUOUS_LEGACY) {
    return en
      ? `The current goal "${goalLabel(value, 'en')}" was recorded before the four goals existed and can mean maintenance or body recomposition. It stays as recorded; it can be clarified in a voluntary goal review (the coach requests it and the athlete chooses one of the four goals).`
      : `El objetivo actual «${goalLabel(value, 'es')}» se registró antes de los cuatro objetivos y puede significar mantenimiento o recomposición. Se conserva tal cual; puede aclararse en una revisión voluntaria del objetivo (la solicita el coach y el atleta elige uno de los cuatro).`;
  }
  if (resolution.status === GOAL_STATUS.UNKNOWN) {
    return en
      ? `The current goal "${String(value)}" is not one of the four goals. It stays as recorded; it can be clarified in a voluntary goal review.`
      : `El objetivo actual «${String(value)}» no es uno de los cuatro objetivos. Se conserva tal cual; puede aclararse en una revisión voluntaria del objetivo.`;
  }
  return null;
}
