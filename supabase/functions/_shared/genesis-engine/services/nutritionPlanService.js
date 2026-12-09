// F5.3 - Ciclo de vida del plan nutricional visto por el coach: carga, envío a revisión,
// revisión y selección, siempre a través de las RPC existentes (A2.2 y A2.3).
// Sin importar el cliente de Supabase: se inyecta, para poder probar con sesiones reales en el
// laboratorio y con un cliente simulado en las pruebas unitarias. La autoridad es del servidor;
// lo que se calcula aquí solo decide qué botones mostrar.

import { formMealSlots } from '../utils/nutritionSlots.js';

export const NUTRITION_ERROR_MESSAGES = {
  GENESIS_NUTRITION_AUTH_REQUIRED: 'Tu sesión no pudo ser validada. Inicia sesión nuevamente.',
  GENESIS_NUTRITION_ACTOR_FORBIDDEN: 'Tu cuenta no puede gestionar planes nutricionales.',
  GENESIS_NUTRITION_COACH_FORBIDDEN: 'Tu plan de coach o la asignación de este atleta no permite gestionar su nutrición.',
  GENESIS_NUTRITION_PROGRAM_FORBIDDEN: 'No tienes acceso al programa nutricional de este atleta.',
  GENESIS_NUTRITION_ATHLETE_INACTIVE: 'La cuenta del atleta no está activa.',
  GENESIS_NUTRITION_PROGRAM_NOT_WRITABLE: 'El programa no admite cambios: debe estar programado o activo y dentro de su vigencia.',
  GENESIS_NUTRITION_VERSION_FORBIDDEN: 'Esa versión no pertenece al plan de este atleta.',
  GENESIS_NUTRITION_STALE_REVISION: 'Otra sesión modificó esta versión. Recargamos el estado; revísalo y vuelve a intentar.',
  GENESIS_NUTRITION_STALE_SELECTION: 'Otra sesión cambió la versión vigente. Recargamos el estado; revísalo y vuelve a intentar.',
  GENESIS_NUTRITION_DRAFT_REQUIRED: 'La versión ya no es un borrador (otra sesión la envió o la revisó). Recargamos el estado.',
  GENESIS_NUTRITION_PENDING_REQUIRED: 'La versión ya no está pendiente de revisión (otra sesión la revisó). Recargamos el estado.',
  GENESIS_NUTRITION_REVIEW_INVALID: 'La revisión requiere una decisión y una nota de 1 a 4000 caracteres.',
  GENESIS_NUTRITION_MEAL_CONTENT_REQUIRED: 'No se puede enviar: cada comida debe tener al menos un alimento y la versión al menos una comida.',
  GENESIS_NUTRITION_APPROVED_REQUIRED: 'Solo se puede seleccionar una versión aprobada.',
  GENESIS_NUTRITION_PLAN_REQUIRED: 'Este programa todavía no tiene un plan.',
  GENESIS_NUTRITION_VERSION_EXPIRED: 'La vigencia de esa versión ya terminó; no se puede seleccionar.',
  GENESIS_NUTRITION_VERSION_OUTSIDE_PROGRAM: 'La vigencia de esa versión queda fuera del periodo del programa.',
  GENESIS_NUTRITION_TIME_ZONE_INVALID: 'La zona horaria elegida no es válida para Genesis. Elige otra de la lista.',
  GENESIS_NUTRITION_PAYLOAD_INVALID: 'El contenido del borrador no tiene un formato válido.',
  GENESIS_NUTRITION_PAYLOAD_FIELD_INVALID: 'El contenido del borrador no tiene un formato válido.',
  GENESIS_NUTRITION_MEALS_INVALID: 'La lista de comidas no es válida (máximo 60).',
  GENESIS_NUTRITION_MEAL_INVALID: 'Una de las comidas no tiene un formato válido.',
  GENESIS_NUTRITION_MEAL_FIELD_INVALID: 'Una de las comidas no tiene un formato válido.',
  GENESIS_NUTRITION_ITEMS_INVALID: 'La lista de alimentos de una comida no es válida (máximo 100).',
  GENESIS_NUTRITION_ITEM_INVALID: 'Uno de los alimentos no tiene un formato válido.',
  GENESIS_NUTRITION_ITEM_FIELD_INVALID: 'Uno de los alimentos no tiene un formato válido.',
  GENESIS_NUTRITION_VERSION_REQUIRED: 'Falta indicar la versión que se quiere modificar.',
  GENESIS_NUTRITION_SUBMITTED_VERSION_IMMUTABLE: 'La versión ya fue enviada a revisión y no puede editarse.',
  GENESIS_NUTRITION_REVIEWED_VERSION_IMMUTABLE: 'La versión ya fue revisada y no puede editarse.',
  // F2 · candados, programación y propuesta automática.
  GENESIS_NUTRITION_MEAL_LOCKED: 'Una comida fijada no puede cambiarse ni quitarse. Desfíjala primero o déjala como estaba.',
  GENESIS_NUTRITION_SCHEDULE_FUTURE_REQUIRED: 'Solo se puede programar una versión aprobada que empiece después de hoy.',
  GENESIS_NUTRITION_SCHEDULE_OCCUPIED: 'Ya hay otro cambio programado. Cancélalo antes de programar uno nuevo.',
  GENESIS_NUTRITION_REPEAT_DATES_INVALID: 'La fecha de fin debe ser posterior a la de inicio.',
  GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID: 'Esa versión no puede programarse.',
  GENESIS_PROPOSAL_FORBIDDEN: 'Tu cuenta no puede realizar esta acción sobre la propuesta nutricional.',
  GENESIS_PROPOSAL_STALE: 'Llegó una revisión más nueva de la encuesta: esta propuesta ya no se actualiza. Recargamos el estado.',
  GENESIS_PROPOSAL_STALE_REVISION: 'Otra sesión cambió la propuesta. Recargamos el estado; revísalo y vuelve a intentar.',
  GENESIS_PROPOSAL_STALE_CONTEXT: 'Los datos del atleta cambiaron mientras se calculaba la propuesta. Vuelve a prepararla.',
  GENESIS_PROPOSAL_STATE_INVALID: 'La propuesta ya no está en un estado que permita esta acción. Recargamos el estado.',
  GENESIS_PROPOSAL_NOT_FOUND: 'No encontramos esa propuesta. Recargamos el estado.',
  GENESIS_PROPOSAL_NO_SURVEY: 'El atleta todavía no respondió la encuesta nutricional.',
  GENESIS_PROPOSAL_RATIONALE_INVALID: 'La propuesta calculada no tiene un formato válido; no se guardó nada.',
  GENESIS_PROPOSAL_DRAFT_INVALID: 'La propuesta calculada no tiene un formato válido; no se guardó nada.',
  GENESIS_PROPOSAL_PAYLOAD_INVALID: 'La propuesta calculada no tiene un formato válido; no se guardó nada.',
  GENESIS_PROPOSAL_MEAL_NOT_FOUND: 'Esa comida ya no existe en el borrador. Recargamos el estado.',
  // Ajustes de la revisión de cierre de F2.
  GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED: 'Hay alergias no reconocidas sin aclarar: registra la aclaración antes de preparar el menú.',
  GENESIS_PROPOSAL_CLARIFICATION_INVALID: 'La aclaración no es válida: elige alérgenos o «evitar» para un término pendiente y escribe una nota.',
  GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED: 'Confirma la zona horaria del atleta: no hay una zona del plan que usar.',
  GENESIS_PROPOSAL_ACTIVITY_NOT_INHERITED: 'La actividad de esta revisión ya la declaró el atleta: no hay nada que confirmar.',
  GENESIS_PROPOSAL_BLOCKED: 'La propuesta está bloqueada: revisa el motivo indicado.',
};
const LIMITS_ERROR = 'Un valor está fuera de los límites permitidos. Revisa cantidades, objetivos y fechas.';
const GENERIC_ERROR = 'No pudimos completar la acción. Intenta nuevamente.';

// Códigos que indican que el estado cambió en otra sesión: conviene recargar antes de reintentar.
const REFRESH_CODES = new Set([
  'GENESIS_NUTRITION_STALE_REVISION', 'GENESIS_NUTRITION_STALE_SELECTION',
  'GENESIS_NUTRITION_DRAFT_REQUIRED', 'GENESIS_NUTRITION_PENDING_REQUIRED',
  'GENESIS_NUTRITION_MEAL_LOCKED', 'GENESIS_PROPOSAL_STALE', 'GENESIS_PROPOSAL_STALE_REVISION', 'GENESIS_PROPOSAL_STATE_INVALID',
  'GENESIS_PROPOSAL_NOT_FOUND', 'GENESIS_PROPOSAL_MEAL_NOT_FOUND',
]);

export function nutritionErrorCode(error) {
  const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
  return text.match(/GENESIS_(?:NUTRITION|PROPOSAL)_[A-Z_]+/)?.[0] ?? null;
}

// Nunca devuelve texto crudo del servidor: solo un mensaje conocido o el genérico.
export function describeNutritionError(error) {
  const code = nutritionErrorCode(error);
  return {
    code,
    message: (code && NUTRITION_ERROR_MESSAGES[code]) || (error?.code === '23514' ? LIMITS_ERROR : GENERIC_ERROR),
    refresh: code ? REFRESH_CODES.has(code) : false,
  };
}

const MANAGER_PLANS = new Set(['EVOLUCION', 'ELITE']);
const WRITABLE_STATUS = new Set(['SCHEDULED', 'ACTIVE']);

// Edición permitida por contrato: super admin, o coach con plan EVOLUCION/ELITE. El coach IGNICION
// solo lee. La asignación del atleta la valida el servidor y la RLS.
export const canManageNutrition = ({ role, coachPlan }) => role === 'SUPER_ADMIN' || (role === 'COACH' && MANAGER_PLANS.has(coachPlan));

export function programWritable(program, now = new Date()) {
  return !!program && WRITABLE_STATUS.has(program.status) && !!program.ends_at && new Date(program.ends_at) > now;
}

// Acciones que se ofrecen para una versión. No impone que autor y revisor sean personas distintas:
// el contrato actual lo permite y la decisión de producto está pendiente.
export function versionActions({ version, plan, program, canManage, now = new Date() }) {
  if (!canManage || !programWritable(program, now)) return [];
  if (version.status === 'DRAFT') return ['EDIT', 'SUBMIT'];
  if (version.status === 'PENDING_REVIEW') return ['APPROVE', 'REJECT'];
  if (version.status === 'APPROVED' && plan?.active_version_id !== version.id) return ['SELECT'];
  return [];
}

// F2 · Programación de versiones aprobadas (vigencia futura). La fecha la decide el servidor en la zona de la versión; aquí solo
// se decide qué botones mostrar: programar una aprobada futura, cancelar la programada y repetir una aprobada.
export function scheduleActions({ version, plan, program, canManage, scheduledIds = [], now = new Date(), today = null }) {
  if (!canManage || !programWritable(program, now) || version.status !== 'APPROVED') return [];
  const actions = [];
  const localToday = today ?? localDateIn(version.time_zone, now);
  if (scheduledIds.includes(version.id)) actions.push('UNSCHEDULE');
  else if (plan?.active_version_id !== version.id && version.starts_on && version.starts_on > localToday) actions.push('SCHEDULE');
  actions.push('REPEAT');
  return actions;
}
function localDateIn(timeZone, now) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

// Selección frente a vigencia. `plan.active_version_id` solo dice qué versión está SELECCIONADA; que el atleta la vea depende de
// la autoridad del servidor (genesis_get_effective_nutrition_plan: estado del programa, fecha local y vigencia de la versión).
// Esta función no calcula fechas ni estados: traduce el `state` que devolvió el servidor. Si no hay respuesta, o no corresponde a
// la versión seleccionada, el resultado es UNKNOWN («seleccionada», sin afirmar nada sobre la vigencia).
const PROGRAM_NOT_EFFECTIVE = new Set(['PROGRAM_SCHEDULED', 'PROGRAM_PENDING', 'PROGRAM_PAUSED', 'PROGRAM_EXPIRED', 'PROGRAM_CANCELLED', 'PROGRAM_UNAVAILABLE']);
export const SELECTION_PROGRAM_REASON = {
  PROGRAM_SCHEDULED: 'el programa todavía no comienza',
  PROGRAM_PENDING: 'el programa está pendiente de activación',
  PROGRAM_PAUSED: 'el programa está en pausa',
  PROGRAM_EXPIRED: 'el programa venció',
  PROGRAM_CANCELLED: 'el programa fue cancelado',
  PROGRAM_UNAVAILABLE: 'el estado del programa no permite mostrar el plan',
};
export function describeSelection({ plan, effective }) {
  // F2: una versión programada cuya fecha ya llegó es la vigente aunque todavía no se haya consolidado como seleccionada
  // (el servidor lo indica con selected_from_schedule).
  const fromSchedule = effective?.selected_from_schedule === true && typeof effective?.selected_version_id === 'string';
  const selectedId = fromSchedule ? effective.selected_version_id : plan?.active_version_id ?? null;
  if (!selectedId) return { kind: 'NONE', selectedId: null, serverState: null };
  const state = typeof effective?.state === 'string' ? effective.state : null;
  const answered = effective?.selected_version_id ?? null;
  // Sin respuesta del servidor, o respuesta de otra selección (cambió entre las dos lecturas): no se inventa un estado.
  if (!state || (answered && answered !== selectedId)) return { kind: 'UNKNOWN', selectedId, serverState: state };
  if (state === 'EFFECTIVE') return { kind: 'EFFECTIVE', selectedId, serverState: state };
  // El servidor llegó a NO_MEALS_FOR_DAY solo después de comprobar programa y vigencia; no hay comidas para el tipo de día consultado.
  if (state === 'NO_MEALS_FOR_DAY') return { kind: 'EFFECTIVE_NO_MEALS', selectedId, serverState: state };
  if (state === 'VERSION_SCHEDULED') return { kind: 'VERSION_SCHEDULED', selectedId, serverState: state };
  if (state === 'VERSION_EXPIRED') return { kind: 'VERSION_EXPIRED', selectedId, serverState: state };
  if (PROGRAM_NOT_EFFECTIVE.has(state)) return { kind: 'PROGRAM_NOT_EFFECTIVE', selectedId, serverState: state, reason: SELECTION_PROGRAM_REASON[state] };
  return { kind: 'UNKNOWN', selectedId, serverState: state };
}

// ---------------------------------------------------------------------------------------------
// Editor de borrador (F5.3/F5.4 mínimo). Lógica pura: formulario <-> payload del contrato de
// genesis_save_nutrition_draft, validación y zonas horarias. El servidor sigue siendo la autoridad.
// ---------------------------------------------------------------------------------------------
export const DAY_TYPES = ['EVERY_DAY', 'TRAINING_DAY', 'REST_DAY'];
export const WEEK_DAYS = [0, 1, 2, 3, 4, 5, 6, 7];
export const QUANTITY_UNITS = ['G', 'ML', 'SERVING', 'UNIT'];
const DAY_TYPE_ORDER = Object.fromEntries(DAY_TYPES.map((d, i) => [d, i]));
const MAX_MEALS = 60;
const MAX_MEALS_PER_DAY_TYPE = 20;
const MAX_ITEMS = 100;
const MAX_VALUE = 1000000;

const FALLBACK_TIME_ZONES = [
  'UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Mexico_City', 'America/Bogota',
  'America/Lima', 'America/Santiago', 'America/Argentina/Buenos_Aires', 'America/Sao_Paulo', 'Europe/Madrid', 'Europe/London',
  'Europe/Paris', 'Europe/Berlin', 'Europe/Rome',
];

// Identificador IANA aceptado: el motor lo reconoce y respeta el formato IANA (cada segmento empieza en mayúscula;
// UTC es la excepción). No se compara con resolvedOptions(): puede devolver otro nombre canónico (p. ej.
// America/Buenos_Aires para America/Argentina/Buenos_Aires) y rechazaría zonas válidas. La decisión final es del
// servidor (pg_timezone_names) y un rechazo llega como GENESIS_NUTRITION_TIME_ZONE_INVALID.
export function isValidTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > 100) return false;
  if (value !== 'UTC' && !value.split('/').every((segment) => /^[A-Z]/.test(segment))) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

// Zona del dispositivo del coach. Es solo una sugerencia: no es la zona del atleta.
export function deviceTimeZone() {
  try {
    const tz = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(tz) ? tz : null;
  } catch {
    return null;
  }
}

export function listTimeZones(extra = []) {
  let zones = [];
  try {
    if (typeof Intl.supportedValuesOf === 'function') zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  if (zones.length === 0) zones = FALLBACK_TIME_ZONES;
  const all = new Set(['UTC', ...zones, ...extra.filter(isValidTimeZone)]);
  return [...all].sort((a, b) => (a === 'UTC' ? -1 : b === 'UTC' ? 1 : a.localeCompare(b)));
}

export const emptyItem = () => ({ foodName: '', quantity: '', unit: 'G', portion: '', preparation: '', calories: '', protein: '', carbs: '', fat: '', nutrientSource: 'COACH_DECLARED', sourceReference: '', catalogBase: null });
export const emptyMeal = (dayType = 'EVERY_DAY', weekDay = 0) => ({ weekDay, dayType, title: '', localTime: '', instructions: '', items: [emptyItem()] });
export const emptyDraftForm = () => ({
  title: '', timeZone: '', startsOn: '', endsOn: '', calories: '', protein: '', carbs: '', fat: '', note: '', meals: [emptyMeal()],
});

const text = (v) => (typeof v === 'string' ? v.trim() : '');
// Número decimal con punto o coma; vacío = desconocido (null, nunca cero); inválido = NaN.
const toNumber = (v) => {
  const t = text(typeof v === 'number' ? String(v) : v);
  if (t === '') return null;
  return /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : NaN;
};
const isIsoDate = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

// Devuelve [{ field, message }]; vacío = válido. Exige objetivos completos y fecha de inicio para que
// la versión pueda aprobarse después (el contrato lo requiere para APPROVED).
export function validateDraftForm(form) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });

  const title = text(form.title);
  if (title.length < 1 || title.length > 120) add('title', 'El título es obligatorio (máximo 120 caracteres).');
  if (!isValidTimeZone(form.timeZone)) add('timeZone', 'Elige la zona horaria del plan (obligatoria).');

  const starts = text(form.startsOn);
  const ends = text(form.endsOn);
  if (!isIsoDate(starts)) add('startsOn', 'La fecha de inicio es obligatoria.');
  if (ends !== '') {
    if (!isIsoDate(ends)) add('endsOn', 'La fecha de fin no es válida.');
    else if (isIsoDate(starts) && ends <= starts) add('endsOn', 'La fecha de fin debe ser posterior a la de inicio.');
  }

  const target = (field, label, positive) => {
    const n = toNumber(form[field]);
    if (n === null || Number.isNaN(n) || n > MAX_VALUE || (positive ? n <= 0 : n < 0)) {
      add(field, `${label}: ${positive ? 'indica un número mayor que 0' : 'indica un número desde 0'} (máximo ${MAX_VALUE}).`);
    }
  };
  target('calories', 'Calorías objetivo', true);
  target('protein', 'Proteína objetivo', false);
  target('carbs', 'Carbohidratos objetivo', false);
  target('fat', 'Grasas objetivo', false);
  if (text(form.note).length > 4000) add('note', 'La nota admite hasta 4000 caracteres.');

  const meals = Array.isArray(form.meals) ? form.meals : [];
  if (meals.length < 1) add('meals', 'Agrega al menos una comida.');
  if (meals.length > MAX_MEALS) add('meals', `Máximo ${MAX_MEALS} comidas.`);
  const perDay = {};
  meals.forEach((meal, mi) => {
    const p = `meals.${mi}`;
    if (!DAY_TYPES.includes(meal.dayType)) add(`${p}.dayType`, 'Tipo de día no válido.');
    if (!WEEK_DAYS.includes(Number(meal.weekDay ?? 0))) add(`${p}.weekDay`, 'Día de la semana no válido.');
    const scheduleKey = `${Number(meal.weekDay ?? 0)}:${meal.dayType}`;
    perDay[scheduleKey] = (perDay[scheduleKey] || 0) + 1;
    if (perDay[scheduleKey] > MAX_MEALS_PER_DAY_TYPE) add(`${p}.dayType`, `Máximo ${MAX_MEALS_PER_DAY_TYPE} comidas por día y tipo.`);
    const t = text(meal.title);
    if (t.length < 1 || t.length > 120) add(`${p}.title`, 'El nombre de la comida es obligatorio (máximo 120 caracteres).');
    if (text(meal.localTime) !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(text(meal.localTime))) add(`${p}.localTime`, 'La hora debe tener el formato HH:MM.');
    if (text(meal.instructions).length > 4000) add(`${p}.instructions`, 'Las indicaciones admiten hasta 4000 caracteres.');
    const items = Array.isArray(meal.items) ? meal.items : [];
    if (items.length < 1) add(`${p}.items`, 'Cada comida necesita al menos un alimento.');
    if (items.length > MAX_ITEMS) add(`${p}.items`, `Máximo ${MAX_ITEMS} alimentos por comida.`);
    items.forEach((item, ii) => {
      const q = `${p}.items.${ii}`;
      const name = text(item.foodName);
      if (name.length < 1 || name.length > 200) add(`${q}.foodName`, 'El alimento es obligatorio (máximo 200 caracteres).');
      const qty = toNumber(item.quantity);
      if (qty === null || Number.isNaN(qty) || qty <= 0 || qty > MAX_VALUE) add(`${q}.quantity`, 'La cantidad debe ser un número mayor que 0.');
      if (!QUANTITY_UNITS.includes(item.unit)) add(`${q}.unit`, 'Unidad no válida.');
      const portion = text(item.portion);
      if ((item.unit === 'SERVING' || item.unit === 'UNIT') && portion === '') add(`${q}.portion`, 'Describe la porción cuando la unidad es porción o unidad.');
      if (portion.length > 500) add(`${q}.portion`, 'La porción admite hasta 500 caracteres.');
      if (text(item.preparation).length > 2000) add(`${q}.preparation`, 'La preparación admite hasta 2000 caracteres.');
      for (const [key, label] of [['calories', 'Calorías'], ['protein', 'Proteína'], ['carbs', 'Carbohidratos'], ['fat', 'Grasas']]) {
        const n = toNumber(item[key]);
        if (n !== null && (Number.isNaN(n) || n > MAX_VALUE)) add(`${q}.${key}`, `${label}: deja el campo vacío si no se conoce, o indica un número desde 0.`);
      }
    });
  });
  return errors;
}

// Avisos que no bloquean el guardado.
export function draftWarnings(form) {
  const meals = Array.isArray(form.meals) ? form.meals : [];
  const warnings = [];
  if (meals.length > 0 && !meals.some((m) => m.dayType === 'EVERY_DAY')) {
    warnings.push('No hay comidas de tipo «Diario»: los días que no coincidan con los tipos definidos no mostrarán comidas al atleta.');
  }
  return warnings;
}

// Formulario válido -> payload exacto del contrato. Los nutrientes vacíos se omiten (desconocido, no cero);
// la numeración de comidas es por tipo de día y la de alimentos por comida.
export function draftFormToPayload(form) {
  // Misma numeración que la clave estable de los candados (F2): (día, tipo de día, número de comida).
  const slots = formMealSlots(form.meals);
  const num = (v) => toNumber(v);
  const payload = {
    title: text(form.title),
    time_zone: form.timeZone,
    starts_on: text(form.startsOn),
    target_calories_kcal: num(form.calories),
    target_protein_g: num(form.protein),
    target_carbs_g: num(form.carbs),
    target_fat_g: num(form.fat),
    plan_note: text(form.note),
    meals: form.meals.map((meal, index) => {
      const out = { week_day: slots[index].weekDay, day_type: meal.dayType, meal_number: slots[index].mealNumber, title: text(meal.title), instructions: text(meal.instructions) };
      if (text(meal.localTime) !== '') out.local_time = text(meal.localTime);
      out.items = meal.items.map((item, ii) => {
        const catalogSource = item.nutrientSource === 'FOOD_CATALOG' && text(item.sourceReference) !== '';
        const row = { position: ii + 1, food_name: text(item.foodName), quantity: num(item.quantity), quantity_unit: item.unit,
          nutrient_source: catalogSource ? 'FOOD_CATALOG' : 'COACH_DECLARED' };
        if (catalogSource) row.source_reference = text(item.sourceReference);
        if (text(item.portion) !== '') row.portion_description = text(item.portion);
        if (text(item.preparation) !== '') row.preparation = text(item.preparation);
        for (const [key, column] of [['calories', 'calories_kcal'], ['protein', 'protein_g'], ['carbs', 'carbs_g'], ['fat', 'fat_g']]) {
          const n = num(item[key]);
          if (n !== null) row[column] = n;
        }
        return row;
      });
      return out;
    }),
  };
  if (text(form.endsOn) !== '') payload.ends_on = text(form.endsOn);
  return payload;
}

const str = (v) => (v === null || v === undefined ? '' : String(v));
// Base por 100 g reconstruida desde el alimento guardado: un nutriente desconocido sigue siendo null (nunca 0).
const per100 = (value, quantity) => (value === null || value === undefined || value === '' ? null : Number(value) * 100 / Number(quantity));
// Versión guardada (con sus comidas y alimentos) -> formulario editable.
export function versionToDraftForm(version, meals) {
  const ordered = [...meals].sort((a, b) => ((a.week_day ?? 0) - (b.week_day ?? 0)) || (DAY_TYPE_ORDER[a.day_type] - DAY_TYPE_ORDER[b.day_type]) || (a.meal_number - b.meal_number));
  return {
    title: str(version.title),
    timeZone: str(version.time_zone),
    startsOn: str(version.starts_on),
    endsOn: str(version.ends_on),
    calories: str(version.target_calories_kcal),
    protein: str(version.target_protein_g),
    carbs: str(version.target_carbs_g),
    fat: str(version.target_fat_g),
    note: str(version.plan_note),
    meals: ordered.map((meal) => ({
      weekDay: meal.week_day ?? 0,
      dayType: meal.day_type,
      title: str(meal.title),
      localTime: str(meal.local_time).slice(0, 5),
      instructions: str(meal.instructions),
      items: [...(meal.items || [])].sort((a, b) => a.position - b.position).map((item) => ({
        foodName: str(item.food_name),
        quantity: str(item.quantity),
        unit: item.quantity_unit,
        portion: str(item.portion_description),
        preparation: str(item.preparation),
        calories: str(item.calories_kcal),
        protein: str(item.protein_g),
        carbs: str(item.carbs_g),
        fat: str(item.fat_g),
        nutrientSource: item.nutrient_source === 'FOOD_CATALOG' && item.source_reference ? 'FOOD_CATALOG' : 'COACH_DECLARED',
        sourceReference: str(item.source_reference),
        catalogBase: item.nutrient_source === 'FOOD_CATALOG' && item.source_reference && Number(item.quantity) > 0 ? {
          sourceCode: item.source_reference,
          basisGrams: 100,
          calories: per100(item.calories_kcal, item.quantity),
          protein: per100(item.protein_g, item.quantity),
          carbs: per100(item.carbs_g, item.quantity),
          fat: per100(item.fat_g, item.quantity),
        } : null,
      })),
    })),
  };
}

const VERSION_COLUMNS = 'id, version_number, title, status, draft_revision, starts_on, ends_on, time_zone, submitted_at, reviewed_at, review_note, created_at';

export function createNutritionPlanService(client) {
  const fail = (error) => ({ ok: false, ...describeNutritionError(error) });
  const rpc = async (name, params) => {
    const { data, error } = await client.rpc(name, params);
    return error ? fail(error) : { ok: true, data };
  };

  // Estado completo para el panel del coach. Lanza si alguna consulta falla (el panel muestra reintento).
  async function loadCoachState(athleteProfileId) {
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData?.user) throw userError || new Error('Sin sesión');
    const uid = userData.user.id;

    const { data: master, error: masterError } = await client.from('users_master').select('role, account_status').eq('id', uid).maybeSingle();
    if (masterError) throw masterError;
    let coachPlan = null;
    if (master?.role === 'COACH') {
      const { data: coach, error: coachError } = await client.from('coaches_profile').select('b2b_plan').eq('user_id', uid).maybeSingle();
      if (coachError) throw coachError;
      coachPlan = coach?.b2b_plan ?? null;
    }
    const actor = { role: master?.role ?? null, coachPlan, active: master?.account_status === 'ACTIVE' };
    const canManage = actor.active && canManageNutrition(actor);

    const { data: program, error: programError } = await client
      .from('athlete_programs')
      .select('id, status, service_focus, starts_at, ends_at')
      .eq('athlete_id', athleteProfileId)
      .in('service_focus', ['NUTRITION', 'BOTH'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (programError) throw programError;
    if (!program) return { actor, canManage, program: null, plan: null, versions: [] };

    const { data: plan, error: planError } = await client
      .from('athlete_nutrition_plans').select('id, active_version_id, selection_revision, selected_at').eq('program_id', program.id).maybeSingle();
    if (planError) throw planError;
    if (!plan) return { actor, canManage, program, plan: null, versions: [] };

    const { data: versions, error: versionsError } = await client
      .from('athlete_nutrition_plan_versions').select(VERSION_COLUMNS).eq('plan_id', plan.id).order('version_number', { ascending: false });
    if (versionsError) throw versionsError;
    // Vigencia según el servidor (misma RPC que lee el atleta). Un fallo aquí NO rompe el panel: `effective` queda en null y el panel
    // muestra la versión como «seleccionada» sin afirmar su vigencia.
    let effective = null;
    // F2: también sin versión seleccionada, porque puede haber versiones programadas (las informa esta misma lectura).
    if (plan.id) {
      try {
        const { data, error } = await client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: program.id, p_day_type: 'EVERY_DAY' });
        effective = error || !data || typeof data !== 'object' ? null : data;
      } catch {
        effective = null;
      }
    }
    return { actor, canManage, program, plan, versions: versions ?? [], effective };
  }

  // Carga un borrador existente como formulario editable. Lanza si alguna consulta falla.
  async function loadDraftForm(versionId) {
    const { data: version, error: versionError } = await client
      .from('athlete_nutrition_plan_versions')
      .select('id, status, draft_revision, title, time_zone, starts_on, ends_on, target_calories_kcal, target_protein_g, target_carbs_g, target_fat_g, plan_note')
      .eq('id', versionId).maybeSingle();
    if (versionError) throw versionError;
    if (!version) throw new Error('Versión no encontrada');
    const { data: meals, error: mealsError } = await client
      .from('athlete_nutrition_meals').select('id, week_day, day_type, meal_number, title, local_time, instructions').eq('version_id', versionId).order('week_day', { ascending: true }).order('meal_number', { ascending: true });
    if (mealsError) throw mealsError;
    let items = [];
    if ((meals ?? []).length > 0) {
      const { data, error: itemsError } = await client
        .from('athlete_nutrition_meal_items')
        .select('meal_id, position, food_name, quantity, quantity_unit, portion_description, preparation, calories_kcal, protein_g, carbs_g, fat_g, nutrient_source, source_reference')
        .in('meal_id', meals.map((m) => m.id)).order('position', { ascending: true });
      if (itemsError) throw itemsError;
      items = data ?? [];
    }
    const full = (meals ?? []).map((m) => ({ ...m, items: items.filter((i) => i.meal_id === m.id) }));
    return { status: version.status, revision: version.draft_revision, form: versionToDraftForm(version, full) };
  }

  // Crea (versionId nulo) o reemplaza un borrador. La validación local no sustituye a la del servidor.
  const saveDraft = ({ programId, versionId = null, expectedRevision = null, form }) => {
    const validation = validateDraftForm(form);
    if (validation.length > 0) {
      return Promise.resolve({ ok: false, validation, code: null, refresh: false, message: 'Revisa los campos marcados antes de guardar.' });
    }
    if (versionId && !Number.isInteger(expectedRevision)) {
      return Promise.resolve(fail({ message: 'GENESIS_NUTRITION_STALE_REVISION' }));
    }
    return rpc('genesis_save_nutrition_draft', {
      p_program_id: programId, p_version_id: versionId, p_expected_revision: versionId ? expectedRevision : null, p_payload: draftFormToPayload(form),
    });
  };

  const submitDraft = ({ programId, version }) => rpc('genesis_submit_nutrition_draft', {
    p_program_id: programId, p_version_id: version.id, p_expected_revision: version.draft_revision,
  });

  const reviewVersion = ({ programId, version, decision, note }) => {
    const trimmed = typeof note === 'string' ? note.trim() : '';
    if (!['APPROVED', 'REJECTED'].includes(decision) || trimmed.length < 1 || trimmed.length > 4000) {
      return Promise.resolve(fail({ message: 'GENESIS_NUTRITION_REVIEW_INVALID' }));
    }
    return rpc('genesis_review_nutrition_version', {
      p_program_id: programId, p_version_id: version.id, p_expected_revision: version.draft_revision, p_decision: decision, p_note: trimmed,
    });
  };

  const selectVersion = ({ programId, plan, version }) => rpc('genesis_select_nutrition_version', {
    p_program_id: programId, p_version_id: version.id, p_expected_selection_revision: plan.selection_revision,
  });

  return { loadCoachState, loadDraftForm, saveDraft, submitDraft, reviewVersion, selectVersion };
}
