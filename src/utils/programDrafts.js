// F7.6 · Borradores automáticos del programa: textos (ES/EN) y cálculos puros para «Hoy» y la ficha del coach.
// Sin red ni dependencias de React (se prueba en Node). Nada de aquí aprueba, activa ni envía: solo describe lo que el
// servidor ya decidió (estado por servicio, motivo, datos que faltan) y resume el borrador para revisarlo.

export const DRAFT_SERVICES = Object.freeze(['NUTRITION', 'TRAINING']);
export const DRAFT_STATES = Object.freeze(['PREPARING', 'READY', 'MISSING_DATA', 'REVIEW_REQUIRED', 'APPROVED', 'CLOSED']);
const OPEN_STATES = new Set(['PREPARING', 'READY', 'MISSING_DATA', 'REVIEW_REQUIRED']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lang = (locale) => (locale === 'en' ? 'en' : 'es');

const TEXT = {
  es: {
    service: { NUTRITION: 'Nutrición', TRAINING: 'Entrenamiento' },
    state: {
      PREPARING: 'En preparación', READY: 'Listo para revisar', MISSING_DATA: 'Faltan datos', REVIEW_REQUIRED: 'Requiere revisión',
      APPROVED: 'Aprobado', CLOSED: 'Cerrado',
    },
    missing: {
      survey: 'cuestionario de nutrición', timeZone: 'zona horaria del atleta', goal: 'objetivo vigente', age: 'edad', weight: 'peso',
      height: 'estatura', sex: 'sexo', gender: 'sexo', activityLevel: 'nivel de actividad', mealsPerDay: 'comidas al día',
      foods: 'alimentos compatibles', allergyClarification: 'aclaración de alergias', trainingSessions: 'sesiones por semana',
      experience: 'experiencia de entrenamiento', daysPerWeek: 'días por semana', sessionMinutes: 'minutos por sesión',
      equipment: 'equipamiento disponible',
    },
    reason: {
      PROCESSING_FAILED: 'no se pudo preparar automáticamente tras varios intentos',
      NO_COACH: 'el atleta no tiene coach asignado', COACH_READ_ONLY: 'tu plan solo permite consultar',
      ASSIGNMENT_MISMATCH: 'el programa y la asignación no coinciden', NO_NUTRITION_PROGRAM: 'el programa no incluye nutrición',
      NO_TRAINING_PROGRAM: 'el programa no incluye entrenamiento', PROGRAM_NOT_WRITABLE: 'el programa no admite cambios ahora',
      ATHLETE_INACTIVE: 'la cuenta del atleta no está activa', ATHLETE_FORBIDDEN: 'el servidor rechazó la preparación con la cuenta del atleta',
      PROFESSIONAL_REVIEW: 'requiere revisión profesional (sin cifras automáticas)', INFEASIBLE: 'reparto de macronutrientes inviable (sin cifras)',
      REVIEW_REQUIRED: 'faltan datos o el objetivo es ambiguo (sin cifras)',
      LIMITATIONS_REPORTED: 'el atleta informó lesiones o limitaciones', EQUIPMENT_UNRECOGNIZED: 'no se reconoció el equipamiento (solo peso corporal)',
      GOAL_AMBIGUOUS: 'objetivo heredado ambiguo', GOAL_UNKNOWN: 'objetivo sin confirmar', AGE_REVIEW: 'edad fuera de 18–70 años',
      CATALOG_GAP: 'el catálogo no cubre algún día con el equipamiento indicado',
    },
  },
  en: {
    service: { NUTRITION: 'Nutrition', TRAINING: 'Training' },
    state: {
      PREPARING: 'Being prepared', READY: 'Ready to review', MISSING_DATA: 'Information missing', REVIEW_REQUIRED: 'Needs review',
      APPROVED: 'Approved', CLOSED: 'Closed',
    },
    missing: {
      survey: 'nutrition questionnaire', timeZone: 'athlete time zone', goal: 'current goal', age: 'age', weight: 'weight',
      height: 'height', sex: 'sex', gender: 'sex', activityLevel: 'activity level', mealsPerDay: 'meals per day',
      foods: 'compatible foods', allergyClarification: 'allergy clarification', trainingSessions: 'sessions per week',
      experience: 'training experience', daysPerWeek: 'days per week', sessionMinutes: 'minutes per session',
      equipment: 'available equipment',
    },
    reason: {
      PROCESSING_FAILED: 'it could not be prepared automatically after several attempts',
      NO_COACH: 'the athlete has no assigned coach', COACH_READ_ONLY: 'your plan only allows viewing',
      ASSIGNMENT_MISMATCH: 'the program and the assignment do not match', NO_NUTRITION_PROGRAM: 'the program does not include nutrition',
      NO_TRAINING_PROGRAM: 'the program does not include training', PROGRAM_NOT_WRITABLE: 'the program cannot be changed right now',
      ATHLETE_INACTIVE: 'the athlete account is not active', ATHLETE_FORBIDDEN: 'the server rejected the preparation with the athlete account',
      PROFESSIONAL_REVIEW: 'needs professional review (no automatic figures)', INFEASIBLE: 'infeasible macronutrient split (no figures)',
      REVIEW_REQUIRED: 'information missing or ambiguous goal (no figures)',
      LIMITATIONS_REPORTED: 'the athlete reported injuries or limitations', EQUIPMENT_UNRECOGNIZED: 'the equipment was not recognized (bodyweight only)',
      GOAL_AMBIGUOUS: 'ambiguous inherited goal', GOAL_UNKNOWN: 'goal not confirmed', AGE_REVIEW: 'age outside 18–70',
      CATALOG_GAP: 'the catalog does not cover some day with the stated equipment',
    },
  },
};

// Tono visual por estado (mismas clases en «Hoy», Nutrición y Entreno).
export const DRAFT_TONE = Object.freeze({
  PREPARING: 'border-sky-500/40 text-sky-200', READY: 'border-emerald-500/40 text-emerald-200',
  MISSING_DATA: 'border-amber-500/40 genesis-text-warning', REVIEW_REQUIRED: 'border-amber-500/40 genesis-text-warning',
  APPROVED: 'border-emerald-500/40 text-emerald-300', CLOSED: 'border-neutral-600 text-neutral-400',
});

export const draftServiceLabel = (service, locale = 'es') => TEXT[lang(locale)].service[service] || String(service || '');
export const draftStateLabel = (state, locale = 'es') => TEXT[lang(locale)].state[state] || String(state || '');
export const missingFieldLabel = (code, locale = 'es') => TEXT[lang(locale)].missing[code] || String(code || '');
export const draftReasonLabel = (reason, locale = 'es') => (reason ? TEXT[lang(locale)].reason[reason] || null : null);
export const isOpenDraftState = (state) => OPEN_STATES.has(state);

const list = (values, l) => {
  const items = values.filter(Boolean);
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${l === 'es' ? 'y' : 'and'} ${items[items.length - 1]}`;
};

/** Una entrada de servicio (tarjeta PROGRAM_DRAFT o lectura del coach) lista para mostrar. */
export function describeDraftService(entry, locale = 'es') {
  const l = lang(locale);
  const service = DRAFT_SERVICES.includes(entry?.service) ? entry.service : null;
  const state = DRAFT_STATES.includes(entry?.state) ? entry.state : null;
  const missing = Array.isArray(entry?.missing) ? [...new Set(entry.missing.filter((code) => typeof code === 'string'))] : [];
  // El motivo de «Faltan datos» son los propios datos: no se repite («TIME_ZONE», «SURVEY_PENDING», «MISSING_DATA»).
  const reason = state === 'MISSING_DATA' ? null : draftReasonLabel(entry?.reason, l);
  const missingLabels = missing.map((code) => missingFieldLabel(code, l));
  const parts = [`${draftServiceLabel(service, l)}: ${draftStateLabel(state, l)}`];
  if (missingLabels.length) parts.push(`${l === 'es' ? 'falta' : 'missing'} ${list(missingLabels, l)}`);
  if (reason) parts.push(reason);
  return { service, state, ref: UUID_RE.test(String(entry?.ref || '')) ? entry.ref : null, missing, missingLabels, reason,
    serviceLabel: draftServiceLabel(service, l), stateLabel: draftStateLabel(state, l), text: parts.join(' · ') };
}

/** Ruta exacta de un servicio en la ficha (solo rutas conocidas; cualquier otra cosa no navega). */
export function draftLink(athleteId, service, ref = null) {
  if (!UUID_RE.test(String(athleteId || '')) || !DRAFT_SERVICES.includes(service)) return null;
  const params = new URLSearchParams({ tab: service === 'NUTRITION' ? 'nutrition' : 'training' });
  if (UUID_RE.test(String(ref || ''))) params.set('borrador', ref);
  return `/coach/client/${athleteId}?${params.toString()}`;
}

/** Borrador editable para pedir una aclaración por el chat (nunca se envía solo). Sin datos íntimos. */
export function clarificationPrefill(service, athleteName = '', locale = 'es') {
  const l = lang(locale);
  const first = String(athleteName || '').trim().split(/\s+/)[0] || '';
  const hi = first ? (l === 'es' ? `Hola, ${first}.` : `Hi ${first},`) : (l === 'es' ? 'Hola.' : 'Hi,');
  if (service === 'TRAINING') {
    return l === 'es'
      ? `${hi} Estoy revisando tu plan de entrenamiento antes de aprobarlo. ¿Me confirmas los días y el tiempo que tienes para entrenar, el material disponible y si tienes alguna molestia?`
      : `${hi} I am reviewing your training plan before approving it. Could you confirm the days and time you have to train, the equipment available and whether anything bothers you?`;
  }
  return l === 'es'
    ? `${hi} Estoy revisando tu plan de nutrición antes de aprobarlo. ¿Me confirmas tus horarios de comida y si hay algún alimento que no puedas o no quieras comer?`
    : `${hi} I am reviewing your nutrition plan before approving it. Could you confirm your meal times and whether there is any food you cannot or do not want to eat?`;
}

// ---------------------------------------------------------------------------------------------------- entrenamiento
export const WEEKDAYS = Object.freeze({
  es: Object.freeze(['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']),
  en: Object.freeze(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']),
});
export const weekdayName = (weekDay, locale = 'es') => WEEKDAYS[lang(locale)][Number(weekDay) - 1] || '';

const SPLITS = {
  es: {
    FULL_BODY_1: 'cuerpo completo (1 día)', FULL_BODY_2: 'cuerpo completo (2 días)', FULL_BODY_3: 'cuerpo completo (3 días)',
    PUSH_PULL_LEGS_3: 'empuje / tracción / pierna', UPPER_LOWER_4: 'torso / pierna (×2)',
    UPPER_LOWER_PPL_5: 'torso / pierna + empuje / tracción / pierna', PUSH_PULL_LEGS_6: 'empuje / tracción / pierna (×2)',
  },
  en: {
    FULL_BODY_1: 'full body (1 day)', FULL_BODY_2: 'full body (2 days)', FULL_BODY_3: 'full body (3 days)',
    PUSH_PULL_LEGS_3: 'push / pull / legs', UPPER_LOWER_4: 'upper / lower (×2)',
    UPPER_LOWER_PPL_5: 'upper / lower + push / pull / legs', PUSH_PULL_LEGS_6: 'push / pull / legs (×2)',
  },
};
const EXPERIENCE = {
  es: { BEGINNER: 'principiante', INTERMEDIATE: 'intermedia', ADVANCED: 'avanzada' },
  en: { BEGINNER: 'beginner', INTERMEDIATE: 'intermediate', ADVANCED: 'advanced' },
};
const GOALS = {
  es: { MUSCLE_GAIN: 'ganancia muscular', RECOMPOSITION: 'recomposición', FAT_LOSS: 'pérdida de grasa', MAINTENANCE: 'mantenimiento' },
  en: { MUSCLE_GAIN: 'muscle gain', RECOMPOSITION: 'recomposition', FAT_LOSS: 'fat loss', MAINTENANCE: 'maintenance' },
};
const EQUIPMENT = {
  es: { BARBELL: 'barra', DUMBBELL: 'mancuernas', MACHINE: 'máquinas', CABLE: 'poleas', BAND: 'bandas', BODYWEIGHT: 'peso corporal', GYM: 'gimnasio' },
  en: { BARBELL: 'barbell', DUMBBELL: 'dumbbells', MACHINE: 'machines', CABLE: 'cables', BAND: 'bands', BODYWEIGHT: 'bodyweight', GYM: 'gym' },
};
export const experienceLabel = (code, locale = 'es') => EXPERIENCE[lang(locale)][code] || null;
export const goalLabel = (code, locale = 'es') => GOALS[lang(locale)][code] || null;

/** Semana del borrador: los 7 días (1 = lunes) con su sesión o descanso, y las sesiones sin día de la semana asignado. */
export function trainingWeek(plan) {
  const days = Array.isArray(plan) ? plan.filter((day) => day && typeof day === 'object') : [];
  const byWeekDay = new Map();
  const unassigned = [];
  for (const day of days) {
    const weekDay = Number.isInteger(day.week_day) && day.week_day >= 1 && day.week_day <= 7 ? day.week_day : null;
    if (weekDay && !byWeekDay.has(weekDay)) byWeekDay.set(weekDay, day);
    else unassigned.push(day);
  }
  const summary = (day) => ({ day: day.day, title: String(day.title || ''), focus: String(day.focus || ''),
    exercises: Array.isArray(day.exercises) ? day.exercises.length : 0 });
  return {
    week: [1, 2, 3, 4, 5, 6, 7].map((weekDay) => (byWeekDay.has(weekDay)
      ? { weekDay, rest: false, session: summary(byWeekDay.get(weekDay)) } : { weekDay, rest: true, session: null })),
    unassigned: unassigned.map(summary),
    sessions: days.length,
  };
}

/** Explicación del reparto a partir del razonamiento versionado del motor (solo lo que el motor registró). */
export function trainingExplanation(rationale, locale = 'es') {
  const l = lang(locale);
  const es = l === 'es';
  const r = rationale && typeof rationale === 'object' ? rationale : {};
  const lines = [];
  const split = r.split || {};
  const inputs = r.inputs || {};
  if (split.code) {
    lines.push(es ? `Reparto: ${SPLITS.es[split.code] || split.code}, ${split.usedDays} ${split.usedDays === 1 ? 'sesión' : 'sesiones'} por semana.`
      : `Split: ${SPLITS.en[split.code] || split.code}, ${split.usedDays} ${split.usedDays === 1 ? 'session' : 'sessions'} per week.`);
  }
  if (split.cappedBy === 'EXPERIENCE') {
    const exp = experienceLabel(inputs.experience, l) || inputs.experience;
    lines.push(es ? `Pidió ${split.requestedDays} días; con experiencia ${exp} se programan ${split.usedDays}. Más días quedan a tu criterio.`
      : `Requested ${split.requestedDays} days; with ${exp} experience ${split.usedDays} are programmed. More days are your call.`);
  }
  if (Array.isArray(split.restWeekDays) && split.restWeekDays.length) {
    lines.push(`${es ? 'Descanso' : 'Rest'}: ${split.restWeekDays.map((d) => weekdayName(d, l)).join(', ')}.`);
  }
  const dosing = r.dosing || {};
  const dose = (d) => (d ? `${d.sets} × ${d.reps} · RIR ${d.rir} · ${d.restSeconds} s` : null);
  if (dosing.compound) {
    lines.push(es ? `Principales: ${dose(dosing.compound)}; accesorios: ${dose(dosing.accessory)}.`
      : `Main lifts: ${dose(dosing.compound)}; accessories: ${dose(dosing.accessory)}.`);
  }
  if (dosing.repsFrom === 'GOAL') {
    const goal = goalLabel(inputs.goal?.code, l);
    if (goal) lines.push(es ? `Repeticiones según el objetivo (${goal}).` : `Repetitions follow the goal (${goal}).`);
  } else if (dosing.repsFrom === 'DEFAULT_MAINTENANCE') {
    lines.push(es ? 'Objetivo sin confirmar: rangos de mantenimiento hasta que lo confirmes.' : 'Goal not confirmed: maintenance ranges until you confirm it.');
  }
  const session = r.session || {};
  if (Number.isFinite(session.minutes)) {
    lines.push(es ? `Sesiones de ${session.minutes} min (incluyen ${session.warmUpMinutes} min de calentamiento).`
      : `${session.minutes}-minute sessions (including a ${session.warmUpMinutes}-minute warm-up).`);
  }
  if (session.tight) lines.push(es ? 'Alguna sesión supera el tiempo disponible: revisa el volumen.' : 'Some session exceeds the available time: review the volume.');
  const equipment = r.equipment || {};
  if (equipment.environment) {
    const kit = (equipment.recognized || []).map((code) => EQUIPMENT[l][code] || code);
    lines.push(es ? `Material: ${equipment.environment === 'GYM' ? 'gimnasio completo' : kit.length ? kit.join(', ') : 'peso corporal'}.`
      : `Equipment: ${equipment.environment === 'GYM' ? 'full gym' : kit.length ? kit.join(', ') : 'bodyweight'}.`);
  }
  if (r.load === 'COACH_TO_SET') lines.push(es ? 'La carga inicial no se fija: la decides tú.' : 'The initial load is not set: you decide it.');
  for (const code of Array.isArray(r.reviewReasons) ? r.reviewReasons : []) {
    const text = draftReasonLabel(code, l);
    if (text) lines.push(`${es ? 'Revisar' : 'Review'}: ${text}.`);
  }
  if (r.rulesVersion) lines.push(`${es ? 'Reglas' : 'Rules'}: ${r.rulesVersion}`);
  return lines;
}

/** Entradas usadas por el motor de entrenamiento (sin texto libre del atleta). */
export function trainingInputsUsed(rationale, locale = 'es') {
  const l = lang(locale);
  const es = l === 'es';
  const i = rationale?.inputs || {};
  const yes = es ? 'sí' : 'yes';
  const no = es ? 'no' : 'no';
  const rows = [
    [es ? 'Objetivo' : 'Goal', goalLabel(i.goal?.code, l) || (es ? 'sin confirmar' : 'not confirmed')],
    [es ? 'Experiencia' : 'Experience', experienceLabel(i.experience, l)],
    [es ? 'Días por semana' : 'Days per week', i.daysPerWeek],
    [es ? 'Minutos por sesión' : 'Minutes per session', i.sessionMinutes],
    [es ? 'Equipamiento indicado' : 'Equipment stated', i.equipmentProvided === undefined ? null : i.equipmentProvided ? yes : no],
    [es ? 'Limitaciones informadas' : 'Limitations reported', i.limitationsReported === undefined ? null : i.limitationsReported ? yes : no],
    [es ? 'Lesiones en el perfil' : 'Injuries on profile', i.injuriesReported === undefined ? null : i.injuriesReported ? yes : no],
    [es ? 'Edad' : 'Age', i.age],
  ];
  return rows.map(([label, value]) => ({ label, value: value === null || value === undefined || value === '' ? '—' : String(value) }));
}

const exerciseKey = (exercise) => String(exercise?.catalog_id || exercise?.name || '').trim().toLowerCase();

/** Cambios del borrador frente a la rutina vigente (qué entra y qué sale; nombres, no cargas). */
export function routineChanges(current, next) {
  const before = Array.isArray(current) ? current : [];
  const after = Array.isArray(next) ? next : [];
  const names = (plan) => {
    const map = new Map();
    for (const day of plan) for (const exercise of Array.isArray(day?.exercises) ? day.exercises : []) {
      const key = exerciseKey(exercise);
      if (key && !map.has(key)) map.set(key, String(exercise.name || key));
    }
    return map;
  };
  const a = names(before);
  const b = names(after);
  return {
    daysBefore: before.length,
    daysAfter: after.length,
    added: [...b.entries()].filter(([key]) => !a.has(key)).map(([, name]) => name),
    removed: [...a.entries()].filter(([key]) => !b.has(key)).map(([, name]) => name),
    kept: [...b.keys()].filter((key) => a.has(key)).length,
  };
}

// Mismas comprobaciones que private.genesis_training_plan_issue (el servidor decide; esto solo avisa antes de enviar). Para
// coincidir con PostgreSQL: btrim solo quita espacios, char_length cuenta caracteres (no unidades UTF-16), las claves con
// valor undefined no viajan en el JSON y el tamaño se mide sobre el texto de jsonb (con espacio tras «,» y «:»).
const DAY_KEYS = new Set(['day', 'title', 'focus', 'week_day', 'exercises']);
const EXERCISE_KEYS = new Set(['name', 'muscle', 'muscle_region', 'catalog_id', 'equipment', 'movement_pattern', 'type', 'sets', 'reps',
  'rir', 'restSets', 'technique', 'execution']);
const LIMITS = { muscle: 60, muscle_region: 40, catalog_id: 120, equipment: 60, movement_pattern: 80, type: 40, technique: 80, execution: 500 };
const scalar = (value) => typeof value === 'number' || typeof value === 'string';
const chars = (text) => [...String(text)].length;
const btrim = (text) => String(text).replace(/^ +| +$/g, '');
const sentKeys = (value) => Object.keys(value).filter((key) => value[key] !== undefined);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const separators = (value) => {
  if (Array.isArray(value)) return value.reduce((n, item) => n + separators(item), Math.max(value.length - 1, 0));
  if (isObject(value)) {
    const keys = sentKeys(value);
    return keys.reduce((n, key) => n + separators(value[key]), keys.length * 2 - (keys.length ? 1 : 0));
  }
  return 0;
};
export const jsonbTextBytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length + separators(value);
export function trainingPlanIssue(plan, requireExercises = true) {
  if (!Array.isArray(plan)) return 'PLAN_NOT_ARRAY';
  if (plan.length < 1 || plan.length > 7) return 'PLAN_DAY_COUNT';
  if (jsonbTextBytes(plan) > 65536) return 'PLAN_TOO_LARGE';
  const days = new Set();
  const weekDays = new Set();
  for (const day of plan) {
    if (!isObject(day) || sentKeys(day).some((key) => !DAY_KEYS.has(key))) return 'PLAN_DAY_INVALID';
    if (typeof day.day !== 'number' || !/^[1-7]$/.test(String(day.day))) return 'PLAN_DAY_NUMBER';
    if (days.has(day.day)) return 'PLAN_DAY_DUPLICATE';
    days.add(day.day);
    if (day.week_day !== undefined && day.week_day !== null) {
      if (typeof day.week_day !== 'number' || !/^[1-7]$/.test(String(day.week_day))) return 'PLAN_WEEK_DAY';
      if (weekDays.has(day.week_day)) return 'PLAN_WEEK_DAY_DUPLICATE';
      weekDays.add(day.week_day);
    }
    if (typeof day.title !== 'string' || chars(btrim(day.title)) < 1 || chars(btrim(day.title)) > 80) return 'PLAN_DAY_TITLE';
    if (day.focus !== undefined && day.focus !== null && typeof day.focus !== 'string') return 'PLAN_DAY_FOCUS';
    if (chars(day.focus ?? '') > 160) return 'PLAN_DAY_FOCUS';
    if (!Array.isArray(day.exercises) || day.exercises.length > 12) return 'PLAN_EXERCISES_INVALID';
    if (requireExercises && day.exercises.length === 0) return 'PLAN_DAY_EMPTY';
    for (const exercise of day.exercises) {
      if (!isObject(exercise) || sentKeys(exercise).some((key) => !EXERCISE_KEYS.has(key))) return 'PLAN_EXERCISE_INVALID';
      if (typeof exercise.name !== 'string' || chars(btrim(exercise.name)) < 1 || chars(btrim(exercise.name)) > 120) return 'PLAN_EXERCISE_NAME';
      if (!scalar(exercise.sets) || !/^([1-9]|10)$/.test(btrim(exercise.sets))) return 'PLAN_EXERCISE_SETS';
      for (const field of ['reps', 'rir', 'restSets']) {
        const length = scalar(exercise[field]) ? chars(btrim(exercise[field])) : 0;
        if (length < 1 || length > 20) return `PLAN_EXERCISE_${field.toUpperCase()}`;
      }
      if (Object.entries(LIMITS).some(([key, max]) => chars(exercise[key] ?? '') > max)) return 'PLAN_EXERCISE_FIELD_LENGTH';
    }
  }
  return null;
}

const PLAN_ISSUES = {
  es: {
    PLAN_DAY_COUNT: 'El plan necesita entre 1 y 7 sesiones.', PLAN_TOO_LARGE: 'El plan es demasiado grande.',
    PLAN_DAY_DUPLICATE: 'Hay dos sesiones con el mismo número.', PLAN_WEEK_DAY_DUPLICATE: 'Hay dos sesiones el mismo día de la semana.',
    PLAN_DAY_TITLE: 'Cada sesión necesita un título (máximo 80 caracteres).', PLAN_DAY_EMPTY: 'Añade al menos un ejercicio a cada sesión antes de aprobar.',
    PLAN_EXERCISES_INVALID: 'Cada sesión admite como máximo 12 ejercicios.', PLAN_EXERCISE_NAME: 'Escribe el nombre de cada ejercicio (máximo 120 caracteres).',
    PLAN_EXERCISE_SETS: 'Las series deben ser un número entre 1 y 10.', PLAN_EXERCISE_REPS: 'Indica las repeticiones de cada ejercicio.',
    PLAN_EXERCISE_RIR: 'Indica el RIR de cada ejercicio.', PLAN_EXERCISE_RESTSETS: 'Indica el descanso de cada ejercicio.',
    PLAN_EXERCISE_FIELD_LENGTH: 'Algún texto de un ejercicio es demasiado largo.',
  },
  en: {
    PLAN_DAY_COUNT: 'The plan needs between 1 and 7 sessions.', PLAN_TOO_LARGE: 'The plan is too large.',
    PLAN_DAY_DUPLICATE: 'Two sessions have the same number.', PLAN_WEEK_DAY_DUPLICATE: 'Two sessions fall on the same weekday.',
    PLAN_DAY_TITLE: 'Each session needs a title (80 characters maximum).', PLAN_DAY_EMPTY: 'Add at least one exercise to each session before approving.',
    PLAN_EXERCISES_INVALID: 'Each session allows at most 12 exercises.', PLAN_EXERCISE_NAME: 'Name every exercise (120 characters maximum).',
    PLAN_EXERCISE_SETS: 'Sets must be a number from 1 to 10.', PLAN_EXERCISE_REPS: 'Enter the repetitions of each exercise.',
    PLAN_EXERCISE_RIR: 'Enter the RIR of each exercise.', PLAN_EXERCISE_RESTSETS: 'Enter the rest of each exercise.',
    PLAN_EXERCISE_FIELD_LENGTH: 'Some exercise text is too long.',
  },
};
export const planIssueText = (code, locale = 'es') => (code ? PLAN_ISSUES[lang(locale)][code]
  || (lang(locale) === 'es' ? 'El plan no tiene un formato válido.' : 'The plan format is not valid.') : null);

// ------------------------------------------------------------------------------------------------------- nutrición
const num = (value) => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** Resumen semanal de un borrador de El Arquitecto (formulario de versionToDraftForm): objetivos, comidas y horas. */
export function nutritionWeekSummary(form) {
  const meals = Array.isArray(form?.meals) ? form.meals : [];
  const byDay = new Map();
  const foods = new Set();
  let unassignedTimes = 0;
  for (const meal of meals) {
    const key = `${Number(meal.weekDay) || 0}:${meal.dayType || ''}`;
    if (!byDay.has(key)) byDay.set(key, { weekDay: Number(meal.weekDay) || 0, dayType: meal.dayType || null, meals: 0, items: 0, calories: 0, protein: 0, carbs: 0, fat: 0 });
    const day = byDay.get(key);
    day.meals += 1;
    if (!String(meal.localTime || '').trim()) unassignedTimes += 1;
    for (const item of Array.isArray(meal.items) ? meal.items : []) {
      day.items += 1;
      if (item.foodName) foods.add(String(item.foodName).trim().toLowerCase());
      for (const key2 of ['calories', 'protein', 'carbs', 'fat']) day[key2] += num(item[key2]) ?? 0;
    }
  }
  const round = (value) => Math.round(value * 10) / 10;
  return {
    targets: { calories: num(form?.calories), protein: num(form?.protein), carbs: num(form?.carbs), fat: num(form?.fat) },
    days: [...byDay.values()].sort((a, b) => a.weekDay - b.weekDay).map((day) => ({ ...day, calories: Math.round(day.calories),
      protein: round(day.protein), carbs: round(day.carbs), fat: round(day.fat) })),
    meals: meals.length,
    unassignedTimes,
    foods: foods.size,
  };
}
