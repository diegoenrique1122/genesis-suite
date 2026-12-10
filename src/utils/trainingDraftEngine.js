// F7.6 · Motor determinista del borrador de entrenamiento (reglas training-rules/2026-12-v1).
//
// Entrada: lo que el servidor entrega al procesador (private.genesis_training_draft_inputs y datos del perfil): objetivo,
// lesiones y la última respuesta de entrenamiento APROBADA por el coach (experiencia, días, minutos, equipamiento y
// limitaciones). Salida: el mismo contrato de athletes_profile.training_plan que usan Trainer Pro y la biblioteca del coach
// (días con ejercicios del catálogo, orden, series, rangos de repeticiones, RIR y descansos) más una explicación estructurada
// para el coach. Sin azar, sin fecha y sin red: las mismas entradas dan el mismo plan. La carga inicial nunca se fija: la
// decide el coach. Funciona igual en el navegador, en Node y en la función Edge (copia idéntica byte a byte).
import { COACH_EXERCISE_CATALOG, normalizeSearch } from '../data/coachExerciseCatalog.js';
import { catalogExerciseDraft } from './coachRoutineDraft.js';
import { GOAL_STATUS, resolveGoal } from './goalContract.js';

export const TRAINING_ENGINE_VERSION = 'genesis-training-draft/1.0.0';
export const TRAINING_RULES_VERSION = 'training-rules/2026-12-v1';
export const TRAINING_DRAFT_STATUS = Object.freeze({ READY: 'READY', REVIEW_REQUIRED: 'REVIEW_REQUIRED', NEEDS_DATA: 'NEEDS_DATA' });
export const TRAINING_REQUIRED_FIELDS = Object.freeze(['experience', 'daysPerWeek', 'sessionMinutes', 'equipment']);

const EXPERIENCES = Object.freeze(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']);
// Días como máximo por experiencia: más días no se programan sin criterio del coach (se explica).
export const DAY_CAPS = Object.freeze({ BEGINNER: 4, INTERMEDIATE: 5, ADVANCED: 6 });
// Días de la semana (1 = lunes … 7 = domingo) por número de sesiones: descanso intercalado y domingo libre.
export const WEEKDAY_LAYOUT = Object.freeze({ 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6] });
// Dosis por experiencia: [principal, accesorio].
export const DOSING = Object.freeze({
  BEGINNER: Object.freeze({ sets: [3, 2], rir: '3', rest: [90, 60] }),
  INTERMEDIATE: Object.freeze({ sets: [3, 3], rir: '2', rest: [120, 75] }),
  ADVANCED: Object.freeze({ sets: [4, 3], rir: '1-2', rest: [150, 90] }),
});
// Rangos de repeticiones por objetivo: [principal, accesorio]. Objetivo ambiguo o desconocido: mantenimiento y revisión.
export const REP_RANGES = Object.freeze({
  MUSCLE_GAIN: Object.freeze(['6-10', '10-15']),
  RECOMPOSITION: Object.freeze(['6-10', '10-15']),
  FAT_LOSS: Object.freeze(['8-12', '12-15']),
  MAINTENANCE: Object.freeze(['8-12', '10-15']),
});
const WARM_UP_MINUTES = 10;
const MIN_EXERCISES = 3;

// Huecos de ejercicio: grupo, regiones del catálogo por prioridad, si es principal y nombres preferidos (en orden).
const SLOTS = Object.freeze({
  CHEST_MAIN: { muscle: 'Pecho', regions: ['middle', 'lower'], compound: true,
    prefer: ['Press de Banca', 'Press plano con mancuernas', 'Press de pecho en máquina', 'Push-ups Clásicas', 'Crossover', 'Aperturas Bandas'] },
  CHEST_UPPER: { muscle: 'Pecho', regions: ['upper'], compound: true,
    prefer: ['Press inclinado con barra', 'Press Inclinado', 'Press inclinado con mancuernas', 'Push-ups Declinadas', 'Cruce de poleas de abajo hacia arriba'] },
  BACK_ROW: { muscle: 'Espalda', regions: ['scapular', 'erectors'], compound: true,
    prefer: ['Remo c/ Barra', 'Remo con apoyo de pecho', 'Remo Mancuerna', 'Remo Banda', 'Superman'] },
  BACK_PULL: { muscle: 'Espalda', regions: ['lats', 'scapular'], compound: true,
    prefer: ['Jalón al Pecho', 'Dominadas', 'Pullover', 'Remo Mancuerna', 'Remo Banda'] },
  SHOULDER_PRESS: { muscle: 'Hombros', regions: ['front'], compound: true,
    prefer: ['Press Militar', 'Pike Push-ups', 'Elevación frontal con mancuernas'] },
  SHOULDER_SIDE: { muscle: 'Hombros', regions: ['side'], compound: false,
    prefer: ['Elevaciones laterales con mancuernas', 'Elevaciones laterales en polea', 'Elevaciones Laterales'] },
  SHOULDER_REAR: { muscle: 'Hombros', regions: ['rear'], compound: false,
    prefer: ['Face Pull', 'Pájaros con mancuernas', 'Aperturas inversas en máquina', 'Band Pull-aparts'] },
  QUAD_MAIN: { muscle: 'Cuádriceps', regions: ['squat'], compound: true,
    prefer: ['Sentadilla Libre', 'Prensa', 'Sentadilla Goblet', 'Zancada hacia atrás', 'Sentadilla Hack', 'Sentadilla frontal', 'Pistol Squats'] },
  QUAD_ISO: { muscle: 'Cuádriceps', regions: ['knee'], compound: false, prefer: ['Extensiones', 'Sissy Squat'] },
  HINGE: { muscle: 'Isquiosurales', regions: ['hinge'], compound: true,
    prefer: ['Peso Muerto Rumano', 'Peso muerto rumano con mancuernas', 'Buenos Días', 'Peso Muerto a 1 Pierna', 'Puente de Glúteo'] },
  HAM_CURL: { muscle: 'Isquiosurales', regions: ['curl'], compound: false,
    prefer: ['Curl Acostado', 'Curl Sentado', 'Curl femoral de pie en máquina', 'Curl Deslizante', 'Nordic Curl'] },
  GLUTE: { muscle: 'Glúteos', regions: ['max'], compound: true,
    prefer: ['Hip Thrust Pesado', 'Hip thrust en máquina', 'Hip Thrust a 1 Pierna', 'Frog Pumps'] },
  CALF: { muscle: 'Pantorrillas', regions: ['straight', 'bent'], compound: false,
    prefer: ['Elevación Pie', 'Elevación de talones sentado en máquina', 'Elevación Sentado', 'Elevación Escalón', 'Elevación Unilateral'] },
  CORE: { muscle: 'Core', regions: ['stability', 'flexion', 'rotation'], compound: false,
    prefer: ['Press Pallof', 'Dead bug', 'Crunch en polea', 'Crunch abdominal', 'Bird dog'] },
  BICEPS: { muscle: 'Bíceps', regions: ['biceps', 'neutral'], compound: false,
    prefer: ['Curl c/ Barra Z', 'Curl inclinado con mancuernas', 'Curl Martillo', 'Curl en polea baja', 'Curl Banda'] },
  TRICEPS: { muscle: 'Tríceps', regions: ['extension', 'overhead'], compound: false,
    prefer: ['Jalón de tríceps en polea', 'Extensión de tríceps sobre la cabeza con mancuerna', 'Press francés con barra Z',
      'Extensión de tríceps sobre la cabeza en polea', 'Flexiones con agarre cerrado'] },
});

// Sesiones tipo: título del plan (español, como el resto de rutinas guardadas), foco y huecos en orden (principales primero).
export const TEMPLATES = Object.freeze({
  FULL_A: { title: 'Cuerpo completo (Full body A)', slots: ['QUAD_MAIN', 'CHEST_MAIN', 'BACK_ROW', 'HINGE', 'SHOULDER_SIDE', 'CORE'] },
  FULL_B: { title: 'Cuerpo completo (Full body B)', slots: ['HINGE', 'BACK_PULL', 'SHOULDER_PRESS', 'QUAD_MAIN', 'BICEPS', 'TRICEPS'] },
  FULL_C: { title: 'Cuerpo completo (Full body C)', slots: ['GLUTE', 'CHEST_UPPER', 'BACK_ROW', 'QUAD_MAIN', 'CALF', 'CORE'] },
  UPPER: { title: 'Torso (Upper)', slots: ['CHEST_MAIN', 'BACK_ROW', 'SHOULDER_PRESS', 'BACK_PULL', 'BICEPS', 'TRICEPS'] },
  LOWER: { title: 'Pierna (Lower)', slots: ['QUAD_MAIN', 'HINGE', 'GLUTE', 'QUAD_ISO', 'HAM_CURL', 'CALF'] },
  PUSH: { title: 'Empuje (Push)', slots: ['CHEST_MAIN', 'SHOULDER_PRESS', 'CHEST_UPPER', 'SHOULDER_SIDE', 'TRICEPS', 'TRICEPS'] },
  PULL: { title: 'Tracción (Pull)', slots: ['BACK_PULL', 'BACK_ROW', 'BACK_ROW', 'SHOULDER_REAR', 'BICEPS', 'BICEPS'] },
  LEGS: { title: 'Pierna (Legs)', slots: ['QUAD_MAIN', 'HINGE', 'GLUTE', 'QUAD_ISO', 'HAM_CURL', 'CALF'] },
});

// Reparto por número de sesiones (y experiencia en 3 días).
export function splitFor(days, experience) {
  if (days <= 1) return { code: 'FULL_BODY_1', templates: ['FULL_A'] };
  if (days === 2) return { code: 'FULL_BODY_2', templates: ['FULL_A', 'FULL_B'] };
  if (days === 3) return experience === 'BEGINNER'
    ? { code: 'FULL_BODY_3', templates: ['FULL_A', 'FULL_B', 'FULL_C'] }
    : { code: 'PUSH_PULL_LEGS_3', templates: ['PUSH', 'PULL', 'LEGS'] };
  if (days === 4) return { code: 'UPPER_LOWER_4', templates: ['UPPER', 'LOWER', 'UPPER', 'LOWER'] };
  if (days === 5) return { code: 'UPPER_LOWER_PPL_5', templates: ['UPPER', 'LOWER', 'PUSH', 'PULL', 'LEGS'] };
  return { code: 'PUSH_PULL_LEGS_6', templates: ['PUSH', 'PULL', 'LEGS', 'PUSH', 'PULL', 'LEGS'] };
}

// Equipamiento a partir del texto libre (español o inglés, sin acentos). Gimnasio completo = todo el catálogo.
const EQUIPMENT_TERMS = Object.freeze([
  ['GYM', ['gimnasio', 'gym', 'gimnasio completo', 'full gym', 'centro deportivo', 'box']],
  ['DUMBBELL', ['mancuerna', 'mancuernas', 'dumbbell', 'dumbbells', 'pesas']],
  ['BARBELL', ['barra olimpica', 'barbell', 'barra', 'barra z', 'ez bar']],
  ['CABLE', ['polea', 'poleas', 'cable', 'cables', 'crossover']],
  ['MACHINE', ['maquina', 'maquinas', 'machine', 'machines']],
  ['BAND', ['banda', 'bandas', 'elastico', 'elasticos', 'liga', 'ligas', 'band', 'bands', 'resistance band', 'resistance bands']],
  ['BODYWEIGHT', ['peso corporal', 'sin equipo', 'sin material', 'sin equipamiento', 'calistenia', 'bodyweight', 'body weight',
    'no equipment', 'nada', 'ninguno', 'none']],
]);
const PULL_UP_BAR = ['barra de dominadas', 'barra fija', 'barra para dominadas', 'pull up bar', 'pullup bar', 'chin up bar'];
const DIP_BARS = ['paralelas', 'barras paralelas', 'dip bars', 'dip station'];
const BENCH = ['banco', 'bench'];
const hasPhrase = (text, phrase) => ` ${text} `.includes(` ${phrase} `);

export function parseEquipment(value) {
  let text = normalizeSearch(value);
  const pullUpBar = PULL_UP_BAR.some((p) => hasPhrase(text, p));
  for (const phrase of PULL_UP_BAR) text = ` ${text} `.split(` ${phrase} `).join(' ').trim();
  const recognized = EQUIPMENT_TERMS.filter(([, terms]) => terms.some((term) => hasPhrase(text, term))).map(([code]) => code);
  const gym = recognized.includes('GYM');
  const allowed = gym
    ? ['BARBELL', 'DUMBBELL', 'MACHINE', 'CABLE', 'BAND', 'BODYWEIGHT', 'OTHER']
    : [...new Set(['BODYWEIGHT', ...recognized.filter((code) => code !== 'GYM')])];
  return {
    environment: gym ? 'GYM' : 'HOME',
    recognized: [...new Set(recognized)],
    allowed,
    pullUpBar: gym || pullUpBar,
    dipBars: gym || DIP_BARS.some((p) => hasPhrase(text, p)),
    bench: gym || BENCH.some((p) => hasPhrase(text, p)),
    unrecognized: recognized.length === 0 && !pullUpBar,
  };
}

// «Ninguna», «no», «sin lesiones»… no son una limitación.
const NONE_EXPRESSIONS = new Set(['', 'no', 'ninguna', 'ninguno', 'nada', 'none', 'no aplica', 'n a', 'na', 'sin lesiones',
  'sin limitaciones', 'sin molestias', 'no tengo', 'ninguna lesion', 'ninguna limitacion', 'no injuries', 'nothing', 'nope']);
export const reportsLimitation = (value) => !NONE_EXPRESSIONS.has(normalizeSearch(value));

const requiresGymOrBar = (entry, equipment) => {
  const name = normalizeSearch(entry.name);
  if (name === 'dominadas') return !equipment.pullUpBar;
  if (name === 'fondos con enfasis pectoral') return !equipment.dipBars;
  if (name === 'extensiones de espalda en banco') return !equipment.bench;
  return false;
};
const EXCLUDED = /isom[eé]tric|^saltos$/i;

function candidatesFor(slotKey, equipment) {
  const slot = SLOTS[slotKey];
  const usable = COACH_EXERCISE_CATALOG.filter((entry) => entry.muscle === slot.muscle && slot.regions.includes(entry.region)
    && equipment.allowed.includes(entry.equipment) && !EXCLUDED.test(entry.name) && !requiresGymOrBar(entry, equipment));
  const preferred = slot.prefer.map((name) => usable.find((entry) => entry.name === name)).filter(Boolean);
  const rest = usable.filter((entry) => !preferred.includes(entry))
    .sort((a, b) => slot.regions.indexOf(a.region) - slot.regions.indexOf(b.region) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [...preferred, ...rest];
}

// Minutos estimados por ejercicio: series × (trabajo ≈ 45 s + descanso) + 1 min de preparación.
const exerciseMinutes = (sets, restSeconds) => sets * (0.75 + restSeconds / 60) + 1;

function buildDay({ templateKey, variant, dayNumber, weekDay, equipment, dosing, reps, budget }) {
  const template = TEMPLATES[templateKey];
  const used = new Set();
  const picked = [];
  for (const slotKey of template.slots) {
    const options = candidatesFor(slotKey, equipment).filter((entry) => !used.has(entry.id));
    if (!options.length) continue;
    const entry = options[Math.min(variant, options.length - 1)];
    used.add(entry.id);
    picked.push({ slotKey, entry, compound: SLOTS[slotKey].compound });
  }
  const exercises = [];
  let minutes = 0;
  for (const item of picked) {
    const index = item.compound ? 0 : 1;
    const cost = exerciseMinutes(dosing.sets[index], dosing.rest[index]);
    if (exercises.length >= MIN_EXERCISES && minutes + cost > budget) break;
    minutes += cost;
    const draft = catalogExerciseDraft(item.entry);
    exercises.push({ ...draft, sets: dosing.sets[index], reps: reps[index], rir: dosing.rir, restSets: `${dosing.rest[index]}s`, execution: '' });
  }
  const focus = [...new Set(exercises.map((exercise) => exercise.muscle))].join(' + ');
  const suffix = ['UPPER', 'LOWER', 'PUSH', 'PULL', 'LEGS'].includes(templateKey) ? ` ${variant === 0 ? 'A' : 'B'}` : '';
  const title = suffix ? template.title.replace(/\)$/, `${suffix})`) : template.title;
  return {
    day: { day: dayNumber, title, focus, week_day: weekDay, exercises },
    summary: { day: dayNumber, weekDay, template: templateKey, variant, exercises: exercises.length, estimatedMinutes: Math.round(minutes + WARM_UP_MINUTES) },
  };
}

const intOrNull = (value) => (/^\d{1,3}$/.test(String(value ?? '').trim()) ? Number(String(value).trim()) : null);

// Punto de entrada. `inputs` = contexto del procesador (o el mismo objeto en pruebas y vista previa).
export function buildTrainingDraft({ inputs = {}, now = null } = {}) {
  const training = inputs?.training && typeof inputs.training === 'object' ? inputs.training : {};
  const experience = EXPERIENCES.includes(training.experience) ? training.experience : null;
  const requestedDays = intOrNull(training.daysPerWeek);
  const sessionMinutes = intOrNull(training.sessionMinutes);
  const equipmentText = typeof training.equipment === 'string' ? training.equipment.trim() : '';
  const missing = [
    !experience && 'experience',
    !(requestedDays >= 1 && requestedDays <= 7) && 'daysPerWeek',
    !(sessionMinutes >= 20 && sessionMinutes <= 180) && 'sessionMinutes',
    !equipmentText && 'equipment',
  ].filter(Boolean);

  const goal = resolveGoal(inputs?.goal ?? null);
  const goalCode = goal.code && REP_RANGES[goal.code] ? goal.code : null;
  const limitationsReported = reportsLimitation(training.limitations ?? '');
  const injuriesReported = reportsLimitation(inputs?.injuries ?? '');
  const age = intOrNull(inputs?.age);
  const base = {
    engineVersion: TRAINING_ENGINE_VERSION,
    rulesVersion: TRAINING_RULES_VERSION,
    ...(now ? { generatedAt: new Date(now).toISOString() } : {}),
    source: { kind: 'TRAINING_ANSWERS', requestId: training.requestId ?? null, reviewedAt: training.reviewedAt ?? null },
    inputs: {
      goal: { code: goal.code ?? null, status: goal.status },
      experience,
      daysPerWeek: requestedDays,
      sessionMinutes,
      equipmentProvided: Boolean(equipmentText),
      limitationsReported,
      injuriesReported,
      age,
    },
    load: 'COACH_TO_SET',
  };

  if (missing.length) {
    return {
      status: TRAINING_DRAFT_STATUS.NEEDS_DATA,
      plan: null,
      engineVersion: TRAINING_ENGINE_VERSION,
      rulesVersion: TRAINING_RULES_VERSION,
      rationale: { ...base, status: TRAINING_DRAFT_STATUS.NEEDS_DATA, reason: 'MISSING_DATA', missing, reviewReasons: [] },
    };
  }

  const equipment = parseEquipment(equipmentText);
  const usedDays = Math.min(requestedDays, DAY_CAPS[experience]);
  const split = splitFor(usedDays, experience);
  const weekDays = WEEKDAY_LAYOUT[usedDays];
  const dosing = DOSING[experience];
  const reps = REP_RANGES[goalCode ?? 'MAINTENANCE'];
  const budget = sessionMinutes - WARM_UP_MINUTES;
  const seen = {};
  const built = split.templates.map((templateKey, index) => {
    const variant = seen[templateKey] ?? 0;
    seen[templateKey] = variant + 1;
    return buildDay({ templateKey, variant, dayNumber: index + 1, weekDay: weekDays[index], equipment, dosing, reps, budget });
  });

  const reviewReasons = [
    (limitationsReported || injuriesReported) && 'LIMITATIONS_REPORTED',
    equipment.unrecognized && 'EQUIPMENT_UNRECOGNIZED',
    goal.status === GOAL_STATUS.AMBIGUOUS_LEGACY && 'GOAL_AMBIGUOUS',
    (goal.status === GOAL_STATUS.UNKNOWN || goal.status === GOAL_STATUS.MISSING) && 'GOAL_UNKNOWN',
    age !== null && (age < 18 || age > 70) && 'AGE_REVIEW',
    built.some((b) => b.day.exercises.length < MIN_EXERCISES) && 'CATALOG_GAP',
  ].filter(Boolean);
  const status = reviewReasons.length ? TRAINING_DRAFT_STATUS.REVIEW_REQUIRED : TRAINING_DRAFT_STATUS.READY;
  const restWeekDays = [1, 2, 3, 4, 5, 6, 7].filter((day) => !weekDays.includes(day));
  return {
    status,
    plan: built.map((b) => b.day),
    engineVersion: TRAINING_ENGINE_VERSION,
    rulesVersion: TRAINING_RULES_VERSION,
    rationale: {
      ...base,
      status,
      reason: reviewReasons[0] ?? null,
      missing: [],
      reviewReasons,
      equipment: { environment: equipment.environment, recognized: equipment.recognized, unrecognized: equipment.unrecognized },
      split: { code: split.code, requestedDays, usedDays, cappedBy: usedDays < requestedDays ? 'EXPERIENCE' : null,
        days: built.map((b) => b.summary), restWeekDays },
      dosing: {
        compound: { sets: dosing.sets[0], reps: reps[0], rir: dosing.rir, restSeconds: dosing.rest[0] },
        accessory: { sets: dosing.sets[1], reps: reps[1], rir: dosing.rir, restSeconds: dosing.rest[1] },
        repsFrom: goalCode ? 'GOAL' : 'DEFAULT_MAINTENANCE',
      },
      session: { minutes: sessionMinutes, warmUpMinutes: WARM_UP_MINUTES, tight: built.some((b) => b.summary.estimatedMinutes > sessionMinutes) },
    },
  };
}
