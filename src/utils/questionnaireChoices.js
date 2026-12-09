// F7.4 de diciembre (entregable B) · Cuestionario de selección: SOLO interfaz. Las respuestas se guardan con el MISMO esquema,
// las mismas claves, validaciones y códigos que antes (texto para alimentos, alergias, evitar y horarios; códigos para objetivo,
// actividad y experiencia; cadenas numéricas para comidas, sesiones, días y minutos). Elegir opciones solo compone el texto
// que la persona habría escrito: «Pollo, Arroz, quinoa». Nada se inventa ni se preselecciona sin una respuesta previa.
// - Alimentos, alergias y evitar: opciones de alias reales del catálogo verificado y de los términos de alérgenos del motor
//   (pruebas unitarias contra las migraciones y parseNutritionRestrictions) más «Otro» en texto libre.
// - «Ninguna» es una elección explícita y exclusiva; una alergia desconocida nunca se convierte en «ninguna».
// - Una respuesta anterior se conserva carácter a carácter con «Sigue igual»; «Cambiar respuesta» reparte el texto anterior
//   entre opciones y «Otro» sin perder nada (lo que no coincide exactamente con una opción queda tal cual en «Otro») y, si no
//   se cambia nada, envía el texto anterior tal cual.
import { ACTIVITY_LEVELS, MEAL_OPTIONS } from './evaluationContract.js';
import { GOAL_CODES, GOAL_LABELS } from './goalContract.js';

const lang = (locale) => (locale === 'en' ? 'en' : 'es');
export const normalizeChoice = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// ------------------------------------------------------------------------------------------------ opciones
// Alimentos: cada etiqueta coincide (normalizada) con un alias del catálogo verificado (20261129041502), en ES y en EN.
export const FOOD_CHOICES = Object.freeze([
  { value: 'CHICKEN', group: 'PROTEIN', es: 'Pollo', en: 'Chicken breast' },
  { value: 'TURKEY', group: 'PROTEIN', es: 'Pavo', en: 'Turkey' },
  { value: 'BEEF', group: 'PROTEIN', es: 'Res', en: 'Beef' },
  { value: 'SALMON', group: 'PROTEIN', es: 'Salmón', en: 'Salmon' },
  { value: 'TUNA', group: 'PROTEIN', es: 'Atún', en: 'Tuna' },
  { value: 'EGG', group: 'PROTEIN', es: 'Huevo', en: 'Egg' },
  { value: 'GREEK_YOGURT', group: 'PROTEIN', es: 'Yogur griego', en: 'Greek yogurt' },
  { value: 'MILK', group: 'PROTEIN', es: 'Leche', en: 'Whole milk' },
  { value: 'RICE', group: 'CARB', es: 'Arroz', en: 'Rice' },
  { value: 'OATS', group: 'CARB', es: 'Avena', en: 'Oats' },
  { value: 'POTATO', group: 'CARB', es: 'Papa', en: 'Potato' },
  { value: 'SWEET_POTATO', group: 'CARB', es: 'Batata', en: 'Sweet potato' },
  { value: 'PASTA', group: 'CARB', es: 'Pasta', en: 'Pasta' },
  { value: 'CORN_TORTILLA', group: 'CARB', es: 'Tortilla de maíz', en: 'Corn tortilla' },
  { value: 'QUINOA', group: 'CARB', es: 'Quinua', en: 'Quinoa' },
  { value: 'LENTILS', group: 'CARB', es: 'Lentejas', en: 'Lentils' },
  { value: 'BLACK_BEANS', group: 'CARB', es: 'Frijoles', en: 'Black beans' },
  { value: 'CHICKPEAS', group: 'CARB', es: 'Garbanzos', en: 'Chickpeas' },
  { value: 'AVOCADO', group: 'FAT', es: 'Aguacate', en: 'Avocado' },
  { value: 'ALMONDS', group: 'FAT', es: 'Almendras', en: 'Almonds' },
  { value: 'PEANUT_BUTTER', group: 'FAT', es: 'Mantequilla de maní', en: 'Peanut butter' },
  { value: 'OLIVE_OIL', group: 'FAT', es: 'Aceite de oliva', en: 'Olive oil' },
  { value: 'BANANA', group: 'PRODUCE', es: 'Banano', en: 'Banana' },
  { value: 'APPLE', group: 'PRODUCE', es: 'Manzana', en: 'Apple' },
  { value: 'BROCCOLI', group: 'PRODUCE', es: 'Brócoli', en: 'Broccoli' },
  { value: 'SPINACH', group: 'PRODUCE', es: 'Espinaca', en: 'Spinach' },
]);

// Alergias: cada etiqueta contiene un término de ALLERGEN_TERMS (nutritionOptimizer) y produce ese alérgeno; «Shellfish» (EN)
// también marca FISH por la regla de subcadena del motor, exactamente igual que si se escribiera a mano.
export const ALLERGY_CHOICES = Object.freeze([
  { value: 'MILK', es: 'Lácteos (lactosa)', en: 'Dairy (lactose)' },
  { value: 'EGG', es: 'Huevo', en: 'Egg' },
  { value: 'FISH', es: 'Pescado', en: 'Fish' },
  { value: 'SHELLFISH', es: 'Mariscos', en: 'Shellfish' },
  { value: 'TREE_NUT', es: 'Frutos secos', en: 'Tree nuts' },
  { value: 'PEANUT', es: 'Maní', en: 'Peanut' },
  { value: 'WHEAT', es: 'Trigo', en: 'Wheat' },
  { value: 'SOY', es: 'Soya', en: 'Soy' },
  { value: 'SESAME', es: 'Sésamo', en: 'Sesame' },
  { value: 'GLUTEN', es: 'Gluten', en: 'Gluten' },
]);

// Alimentos a evitar (preferencia, no alergia). El motor excluye por SUBCADENA (foodRestrictionConflicts): por eso cada
// opción es un alimento del catálogo verificado cuyo texto excluye exactamente ese alimento y ningún otro (probado contra la
// semilla en ES y en EN). Familias como «pescado» o «lácteos» no excluyen de forma fiable todo lo que prometen («pescado» no
// aparece en el atún del catálogo): no se ofrecen como opción; quien las necesite las escribe en «Otro» como siempre.
// «Suplementos de proteína» es el rechazo de suplementos del motor (preferencia, no excluye alimentos).
const AVOID_LABELS = Object.freeze({ POTATO: { en: 'Potatoes' } }); // «Potato» también excluiría «Sweet potato».
export const AVOID_CHOICES = Object.freeze([
  ...FOOD_CHOICES.map((choice) => Object.freeze({ ...choice, ...(AVOID_LABELS[choice.value] || {}) })),
  { value: 'SUPPLEMENTS', group: 'OTHER', es: 'Suplementos de proteína', en: 'Protein supplements' },
]);

// «Ninguna» explícita: ambos textos están en el conjunto NONE del motor y del servidor.
export const NONE_LABEL = Object.freeze({
  allergies: Object.freeze({ es: 'Ninguna', en: 'None' }),
  avoid: Object.freeze({ es: 'Ninguno', en: 'None' }),
});
// Mismo conjunto que NONE de nutritionOptimizer (sin la cadena vacía: vacío = sin responder, nunca «ninguna»).
const NONE_TEXTS = new Set(['ninguna', 'ninguno', 'ningun', 'no', 'none', 'n/a', 'na', 'nada', 'sin alergias', 'no tengo', 'ninguna conocida']);
export const isExplicitNone = (text) => NONE_TEXTS.has(normalizeChoice(text));

const CATALOGS = Object.freeze({ foods: FOOD_CHOICES, allergies: ALLERGY_CHOICES, avoid: AVOID_CHOICES });
export const choicesFor = (kind) => CATALOGS[kind] || [];
export const choiceLabel = (choice, locale) => choice?.[lang(locale)] ?? '';

/**
 * Texto que se guarda: «Ninguna» sola, o las opciones elegidas (en el orden del catálogo) y «Otro», separados por comas.
 * Si por cualquier motivo llegaran a la vez «Ninguna» y una alergia, gana la alergia: nunca se guarda «ninguna» encima de
 * algo declarado.
 */
export function composeChoices(kind, { none = false, selected = [], other = '' } = {}, locale = 'es') {
  const chosen = new Set(selected);
  const parts = choicesFor(kind).filter((choice) => chosen.has(choice.value)).map((choice) => choiceLabel(choice, locale));
  const extra = String(other ?? '').trim();
  if (extra) parts.push(extra);
  if (none && NONE_LABEL[kind] && !parts.length) return NONE_LABEL[kind][lang(locale)];
  return parts.join(', ');
}

/**
 * Reparte un texto anterior entre opciones y «Otro» sin perder nada: solo las partes idénticas (sin tildes ni mayúsculas) a
 * una opción del idioma vigente se marcan; el resto queda tal cual en «Otro», en su orden, separado por comas.
 */
export function parseChoices(kind, text, locale = 'es') {
  const raw = typeof text === 'string' ? text : '';
  if (!raw.trim()) return { none: false, selected: [], other: '' };
  if (NONE_LABEL[kind] && isExplicitNone(raw)) return { none: true, selected: [], other: '' };
  const byLabel = new Map(choicesFor(kind).map((choice) => [normalizeChoice(choiceLabel(choice, locale)), choice.value]));
  const selected = [];
  const rest = [];
  for (const part of raw.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean)) {
    const value = byLabel.get(normalizeChoice(part));
    if (value && !selected.includes(value)) selected.push(value);
    else if (!value) rest.push(part);
  }
  return { none: false, selected, other: rest.join(', ') };
}

/**
 * Estado de una pregunta de opciones. Con respuesta anterior empieza en «Sigue igual» (se envía tal cual, como la precarga
 * de antes); sin ella, vacío. «Cambiar respuesta» parte del reparto de parseChoices.
 */
export function choiceFieldState(kind, previousText, locale = 'es') {
  const previous = typeof previousText === 'string' ? previousText : '';
  return { previous, keep: previous.trim() !== '', ...parseChoices(kind, previous, locale) };
}
const sameChoices = (a, b) => Boolean(a.none) === Boolean(b?.none)
  && String(a.other ?? '').trim() === String(b?.other ?? '').trim()
  && a.selected.length === (b?.selected?.length ?? 0) && a.selected.every((value) => b.selected.includes(value));
/**
 * Texto que se envía: con «Sigue igual», la respuesta anterior carácter a carácter; con «Cambiar respuesta» sin cambiar nada,
 * también (mismo reparto que parseChoices); si la persona cambia algo, la composición de opciones.
 */
export function choiceFieldText(kind, state, locale = 'es') {
  const previous = typeof state?.previous === 'string' ? state.previous : '';
  if (previous.trim() && (state?.keep || sameChoices(parseChoices(kind, previous, locale), state))) return previous;
  return composeChoices(kind, state || {}, locale);
}

// ------------------------------------------------------------------------------------------------ actividad y sesiones
// Mismos códigos y mismas descripciones que antes («título · detalle»): el nivel describe la semana habitual y las sesiones se
// preguntan aparte. Ligera (1–3) y Moderada (3–5) comparten el 3: se guarda lo que la persona elija, sin corregirlo.
export const ACTIVITY_CHOICES = Object.freeze([
  { value: 'SEDENTARY', es: ['Sedentaria', 'actividad cotidiana baja'], en: ['Sedentary', 'low daily activity'], range: null },
  { value: 'LIGHT', es: ['Ligera', '1 a 3 sesiones por semana'], en: ['Light', '1 to 3 sessions per week'], range: [1, 3] },
  { value: 'MODERATE', es: ['Moderada', '3 a 5 sesiones por semana'], en: ['Moderate', '3 to 5 sessions per week'], range: [3, 5] },
  { value: 'HIGH', es: ['Alta', '6 a 7 sesiones por semana'], en: ['High', '6 to 7 sessions per week'], range: [6, 7] },
  { value: 'VERY_HIGH', es: ['Muy alta', 'sesiones intensas o dobles'], en: ['Very high', 'intense or double sessions'], range: null },
]);
export const activityChoice = (code) => ACTIVITY_CHOICES.find((choice) => choice.value === code) || null;
/** Etiqueta completa, idéntica a la anterior («Ligera · 1 a 3 sesiones por semana»). */
export const activityLabel = (code, locale = 'es') => {
  const choice = activityChoice(code);
  return choice ? choice[lang(locale)].join(' · ') : '';
};
export const SESSION_QUICK = Object.freeze(['0', '1', '2', '3', '4', '5', '6', '7']);
export const SESSION_LIMITS = Object.freeze({ min: 0, max: 14 });
export const validSessions = (value) => /^(0|[1-9]|1[0-4])$/.test(String(value ?? ''));

/** Nota neutra (nunca corrige): el límite compartido 3 y las sesiones fuera del intervalo descrito por el nivel elegido. */
export function activitySessionsNote(level, sessions) {
  if (!ACTIVITY_LEVELS.includes(level) || !validSessions(sessions)) return null;
  const n = Number(sessions);
  if (n === 3 && (level === 'LIGHT' || level === 'MODERATE')) return 'SHARED_LIMIT';
  const range = activityChoice(level)?.range;
  if (range && (n < range[0] || n > range[1])) return 'OUTSIDE_RANGE';
  return null;
}

// ------------------------------------------------------------------------------------------------ comidas y entrenamiento
export const MEAL_CHOICES = MEAL_OPTIONS;
export const TRAINING_DAY_CHOICES = Object.freeze(['1', '2', '3', '4', '5', '6', '7']);
// Minutos: mismo campo que antes (20–180, de 10 en 10): opciones rápidas y «Otro» con la misma regla.
export const SESSION_MINUTE_CHOICES = Object.freeze(['30', '40', '50', '60', '90', '120']);
export const SESSION_MINUTE_LIMITS = Object.freeze({ min: 20, max: 180, step: 10 });
export const validMinutes = (value) => /^(20|[3-9][0-9]|1[0-7][0-9]|180)$/.test(String(value ?? '')) && Number(value) % 10 === 0;
export const EXPERIENCE_CHOICES = Object.freeze([
  { value: 'BEGINNER', es: ['Principiante', 'Menos de 6 meses entrenando con constancia'], en: ['Beginner', 'Less than 6 months of consistent training'] },
  { value: 'INTERMEDIATE', es: ['Intermedia', 'Entre 6 meses y 2 años con constancia'], en: ['Intermediate', '6 months to 2 years of consistent training'] },
  { value: 'ADVANCED', es: ['Avanzada', 'Más de 2 años con técnica sólida'], en: ['Advanced', 'More than 2 years with solid technique'] },
]);

// ------------------------------------------------------------------------------------------------ objetivos
// Cuatro códigos estables (goalContract). Las explicaciones describen la intención sin cifras ni promesas.
const GOAL_DETAILS = Object.freeze({
  MAINTENANCE: { es: 'Mantener tu peso y tu composición mientras mejoras hábitos, energía y rendimiento.', en: 'Keep your weight and composition while improving habits, energy and performance.' },
  MUSCLE_GAIN: { es: 'Aumentar tu masa muscular de forma progresiva, con energía suficiente para entrenar y recuperarte.', en: 'Build muscle progressively, with enough energy to train and recover.' },
  RECOMPOSITION: { es: 'Ganar músculo y reducir grasa a la vez, con tu peso más o menos estable. Es más gradual y se nota más en medidas y fuerza que en la báscula.', en: 'Build muscle and reduce fat at the same time, with your weight roughly stable. It is gradual and shows more in measurements and strength than on the scale.' },
  FAT_LOSS: { es: 'Reducir grasa corporal de forma gradual, cuidando tu masa muscular y tu energía.', en: 'Reduce body fat gradually while protecting your muscle and energy.' },
});
export const goalCards = (locale = 'es') => GOAL_CODES.map((code) => ({
  value: code, title: GOAL_LABELS[code][lang(locale)], detail: GOAL_DETAILS[code][lang(locale)],
}));

// ------------------------------------------------------------------------------------------------ resumen por bloques
/** Bloques del resumen editable (solo los campos pedidos, en este orden; lo vacío se muestra como «Sin respuesta»). */
export const QUESTION_BLOCKS = Object.freeze([
  { id: 'goal', fields: ['goal'] },
  { id: 'profile', fields: ['age', 'weight', 'height', 'gender', 'injuries'] },
  { id: 'food', fields: ['foods', 'allergies', 'avoid'] },
  { id: 'activity', fields: ['activityLevel', 'trainingSessions'] },
  { id: 'routine', fields: ['meals', 'schedule'] },
  { id: 'training', fields: ['experience', 'daysPerWeek', 'sessionMinutes', 'equipment', 'limitations'] },
  { id: 'womens', fields: ['openApp'] },
]);
export const blockOf = (field) => QUESTION_BLOCKS.find((block) => block.fields.includes(field))?.id || null;

const experienceTitle = (code, locale) => EXPERIENCE_CHOICES.find((choice) => choice.value === code)?.[lang(locale)][0] || '';
/** Valor legible de una respuesta para el resumen (códigos → etiqueta; nunca se inventa lo que falta). */
export function summaryValue(field, value, locale = 'es', { goalAsCode = false } = {}) {
  const t = questionnaireText(locale);
  const text = value === null || value === undefined || typeof value === 'boolean' ? '' : String(value).trim();
  if (field === 'goal' && goalAsCode) return GOAL_LABELS[text]?.[lang(locale)] || text;
  if (field === 'activityLevel') return activityLabel(text, locale);
  if (field === 'experience') return experienceTitle(text, locale);
  if (field === 'sessionMinutes') return text ? `${text} ${t.minutes}` : '';
  if (field === 'gender') return t.genders[text] || text;
  if (field === 'openApp') return value === true ? t.yes : '';
  return text;
}
export function summaryBlocks(values = {}, fields = [], locale = 'es', options = {}) {
  const t = questionnaireText(locale);
  return QUESTION_BLOCKS
    .map((block) => ({
      id: block.id, title: t.blocks[block.id],
      items: block.fields.filter((field) => fields.includes(field))
        .map((field) => ({ field, label: t.fields[field], value: summaryValue(field, values[field], locale, options) })),
    }))
    .filter((block) => block.items.length);
}

// ------------------------------------------------------------------------------------------------ validación
// Las MISMAS reglas que antes aplicaban los campos nativos (required, maxLength, min/max/step) y el servidor; aquí solo se
// explican junto a cada pregunta.
const TEXT_LIMITS = Object.freeze({
  goal: [1, 250], foods: [1, 2000], allergies: [1, 1000], avoid: [0, 1000], schedule: [0, 1000],
  equipment: [1, 1000], limitations: [0, 2000], injuries: [0, 2000],
});
export function questionErrors(values = {}, fields = [], locale = 'es') {
  const t = questionnaireText(locale);
  const out = {};
  for (const field of fields) {
    const raw = values?.[field];
    const text = raw === null || raw === undefined ? '' : String(raw);
    if (TEXT_LIMITS[field]) {
      const [min, max] = TEXT_LIMITS[field];
      if (text.length > max) out[field] = t.tooLong(max);
      else if (min > 0 && !text.trim()) out[field] = field === 'foods' ? t.foodsRequired : field === 'allergies' ? t.allergyRequired : t.required;
    } else if (field === 'activityLevel') {
      if (!ACTIVITY_LEVELS.includes(text)) out[field] = t.required;
    } else if (field === 'experience') {
      if (!EXPERIENCE_CHOICES.some((choice) => choice.value === text)) out[field] = t.required;
    } else if (field === 'trainingSessions') {
      if (!validSessions(text)) out[field] = text === '' ? t.required : t.sessionsInvalid;
    } else if (field === 'meals') {
      if (!MEAL_OPTIONS.includes(text)) out[field] = t.required;
    } else if (field === 'daysPerWeek') {
      if (!/^[1-7]$/.test(text)) out[field] = t.required;
    } else if (field === 'sessionMinutes') {
      if (!validMinutes(text)) out[field] = text === '' ? t.required : t.minutesInvalid;
    } else if (field === 'goalCode') {
      if (!GOAL_CODES.includes(text)) out[field] = t.required;
    } else if (field === 'gender') {
      if (!['Masculino', 'Femenino'].includes(text)) out[field] = t.required;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ textos
// Textos propios del cuestionario (ES/EN). Las etiquetas de cada pregunta siguen siendo las de siempre (uiText) para que el
// nombre accesible de cada pregunta no cambie.
const TEXT = {
  es: {
    other: 'Otro',
    otherFood: 'Otros alimentos (separados por comas)',
    otherAllergy: 'Otra alergia o intolerancia',
    otherAvoid: 'Otros alimentos que prefieres evitar',
    otherNumber: 'Otro número',
    groups: { PROTEIN: 'Proteínas y lácteos', CARB: 'Carbohidratos y legumbres', FAT: 'Grasas', PRODUCE: 'Frutas y verduras', OTHER: 'Otros' },
    keep: 'Sigue igual',
    change: 'Cambiar respuesta',
    previous: 'Tu respuesta anterior',
    currentGoal: 'Tu objetivo vigente',
    currentGoalOption: 'Objetivo vigente: elige uno distinto',
    missing: 'Falta en tu respuesta anterior: complétalo.',
    noneHint: 'Elige «Ninguna» solo si no tienes alergias ni intolerancias. Si la tuya no aparece, escríbela en «Otra»: tu entrenador la revisará.',
    foodsHint: 'Marca los que disfrutas y puedes conseguir. Puedes añadir otros.',
    avoidHint: 'Opcional. Marca solo lo que prefieres no comer; las alergias van en su propia pregunta.',
    allergyRequired: 'Elige «Ninguna» o indica al menos una alergia o intolerancia.',
    foodsRequired: 'Elige al menos un alimento o escríbelo en «Otros alimentos».',
    unknownAllergy: 'Tu entrenador revisará esta alergia antes de preparar un menú: nunca se tratará como «ninguna».',
    activityHint: 'Describe tu semana habitual. Las sesiones de entrenamiento se preguntan aparte.',
    sessionsHint: 'Cuenta solo las sesiones de entrenamiento planificadas. 0 también es una respuesta válida.',
    sharedLimit: '3 sesiones encaja tanto en «Ligera» (1 a 3) como en «Moderada» (3 a 5): se guarda el nivel que elijas, según cómo sea tu semana.',
    outsideRange: 'Tus sesiones quedan fuera del intervalo de ese nivel. Se guarda tal como lo elijas; tu entrenador lo revisará.',
    goalHint: 'Elige el objetivo que mejor te describe ahora. Tu entrenador lo revisa contigo.',
    required: 'Responde esta pregunta.',
    tooLong: (max) => `Máximo ${max} caracteres.`,
    sessionsInvalid: 'Elige un número de 0 a 14.',
    minutesInvalid: 'Elige de 20 a 180 minutos, en múltiplos de 10.',
    range: (min, max) => `Escribe un número entre ${min} y ${max}.`,
    rangeInteger: (min, max) => `Escribe un número entero entre ${min} y ${max}.`,
    goalRequired: 'Elige un objetivo distinto del vigente.',
    fixErrors: 'Revisa las preguntas marcadas antes de continuar.',
    review: 'Revisar respuestas',
    summaryTitle: 'Revisa antes de enviar',
    summaryText: 'Puedes corregir cualquier bloque. Nada se envía hasta que confirmes.',
    edit: 'Editar',
    empty: 'Sin respuesta',
    backToEdit: 'Volver a editar',
    yes: 'Sí',
    minutes: 'min',
    blocks: { goal: 'Objetivo', food: 'Alimentación', activity: 'Actividad', routine: 'Comidas y horarios', training: 'Entrenamiento', profile: 'Datos físicos', womens: 'Women’s Performance', extra: 'Otros datos' },
    fields: {
      goal: 'Objetivo', foods: 'Alimentos que disfrutas', allergies: 'Alergias o intolerancias', avoid: 'Alimentos a evitar',
      activityLevel: 'Nivel de actividad habitual', trainingSessions: 'Sesiones por semana', meals: 'Comidas al día', schedule: 'Horarios y presupuesto',
      experience: 'Experiencia', daysPerWeek: 'Días por semana', sessionMinutes: 'Minutos por sesión', equipment: 'Equipamiento', limitations: 'Limitaciones',
      age: 'Edad', weight: 'Peso (kg)', height: 'Altura (cm)', gender: 'Sexo registrado', injuries: 'Lesiones o limitaciones', openApp: 'Continuar en Women’s Performance',
    },
    genders: { Masculino: 'Masculino', Femenino: 'Femenino' },
    selected: (n) => (n === 1 ? '1 seleccionado' : `${n} seleccionados`),
  },
  en: {
    other: 'Other',
    otherFood: 'Other foods (comma-separated)',
    otherAllergy: 'Other allergy or intolerance',
    otherAvoid: 'Other foods you prefer to avoid',
    otherNumber: 'Other number',
    groups: { PROTEIN: 'Protein and dairy', CARB: 'Carbs and legumes', FAT: 'Fats', PRODUCE: 'Fruit and vegetables', OTHER: 'Other' },
    keep: 'Still the same',
    change: 'Change answer',
    previous: 'Your previous answer',
    currentGoal: 'Your current goal',
    currentGoalOption: 'Current goal: choose a different one',
    missing: 'Missing from your previous answer: please complete it.',
    noneHint: 'Choose “None” only if you have no allergies or intolerances. If yours is not listed, write it in “Other”: your coach will review it.',
    foodsHint: 'Select the foods you enjoy and can get. You can add others.',
    avoidHint: 'Optional. Select only what you prefer not to eat; allergies have their own question.',
    allergyRequired: 'Choose “None” or add at least one allergy or intolerance.',
    foodsRequired: 'Choose at least one food or write it in “Other foods”.',
    unknownAllergy: 'Your coach will review this allergy before preparing a menu: it will never be treated as “none”.',
    activityHint: 'Describe your usual week. Training sessions are asked separately.',
    sessionsHint: 'Count only planned training sessions. 0 is also a valid answer.',
    sharedLimit: '3 sessions fits both “Light” (1 to 3) and “Moderate” (3 to 5): the level you choose is saved, based on how your week looks.',
    outsideRange: 'Your sessions are outside that level’s range. It is saved as you choose; your coach will review it.',
    goalHint: 'Choose the goal that best describes you now. Your coach reviews it with you.',
    required: 'Please answer this question.',
    tooLong: (max) => `Up to ${max} characters.`,
    sessionsInvalid: 'Choose a number from 0 to 14.',
    minutesInvalid: 'Choose 20 to 180 minutes, in steps of 10.',
    range: (min, max) => `Enter a number between ${min} and ${max}.`,
    rangeInteger: (min, max) => `Enter a whole number between ${min} and ${max}.`,
    goalRequired: 'Choose a goal different from your current one.',
    fixErrors: 'Check the highlighted questions before continuing.',
    review: 'Review answers',
    summaryTitle: 'Review before sending',
    summaryText: 'You can correct any block. Nothing is sent until you confirm.',
    edit: 'Edit',
    empty: 'No answer',
    backToEdit: 'Back to editing',
    yes: 'Yes',
    minutes: 'min',
    blocks: { goal: 'Goal', food: 'Food', activity: 'Activity', routine: 'Meals and schedule', training: 'Training', profile: 'Body data', womens: 'Women’s Performance', extra: 'Other information' },
    fields: {
      goal: 'Goal', foods: 'Foods you enjoy', allergies: 'Allergies or intolerances', avoid: 'Foods to avoid',
      activityLevel: 'Usual activity level', trainingSessions: 'Sessions per week', meals: 'Meals per day', schedule: 'Schedule and budget',
      experience: 'Experience', daysPerWeek: 'Days per week', sessionMinutes: 'Minutes per session', equipment: 'Equipment', limitations: 'Limitations',
      age: 'Age', weight: 'Weight (kg)', height: 'Height (cm)', gender: 'Recorded sex', injuries: 'Injuries or limitations', openApp: 'Continue in Women’s Performance',
    },
    genders: { Masculino: 'Male', Femenino: 'Female' },
    selected: (n) => `${n} selected`,
  },
};
export const questionnaireText = (locale) => TEXT[lang(locale)];
