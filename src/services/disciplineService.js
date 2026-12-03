// F3 · Disciplina «Hoy»: cliente del RPC public.genesis_discipline y de las fotos opcionales de comidas.
// - Las escrituras llevan request_id (idempotencia) y la revisión esperada del ítem (conflictos visibles).
// - Un reintento REUTILIZA el mismo request_id: si la primera petición sí llegó, el servidor la devuelve sin aplicarla dos veces.
// - Las fotos usan un nombre determinista por intento (uploadId): reintentar la misma subida no duplica el objeto.
import { supabase } from '../supabaseClient';
import { preparePhotoForUpload, storageAttributesFor } from './photoCompressionService.js';

const RPC = 'genesis_discipline';
const BUCKET = 'athlete_evidence';

const MESSAGES = {
  es: {
    GENESIS_DISCIPLINE_CONFLICT: 'Este dato cambió en otro dispositivo o sesión. Recarga para ver lo más reciente y vuelve a intentarlo.',
    GENESIS_DISCIPLINE_NOT_ELIGIBLE: 'Disciplina no está incluida en tu plan.',
    GENESIS_DISCIPLINE_ACCESS_DENIED: 'No tienes acceso a este registro.',
    GENESIS_DISCIPLINE_AUTH_REQUIRED: 'Tu sesión no es válida. Vuelve a iniciar sesión.',
    GENESIS_DISCIPLINE_WRITE_FORBIDDEN: 'Este perfil solo puede consultar el registro.',
    GENESIS_DISCIPLINE_DATE_NOT_WRITABLE: 'Solo puedes registrar hoy o ayer, en la zona horaria de tu día.',
    GENESIS_DISCIPLINE_MEAL_SUPERSEDED: 'Esta comida ya no forma parte de lo previsto hoy (cambió tu plan). Tu registro anterior se conserva.',
    GENESIS_DISCIPLINE_MEAL_NOT_PLANNED: 'Esta comida no está en lo previsto para este día.',
    GENESIS_DISCIPLINE_CONTEXT_UNAVAILABLE: 'No se pudo leer tu plan de hoy. Inténtalo de nuevo en un momento.',
    GENESIS_DISCIPLINE_TRAINING_SESSION_RECORDED: 'Tu entrenamiento ya está registrado en Trainer Pro: no hace falta declararlo otra vez.',
    GENESIS_DISCIPLINE_DAY_TYPE_SCHEDULED: 'Tu coach ya definió este día en tu calendario.',
    GENESIS_DISCIPLINE_STATUS_INVALID: 'Elige una de las respuestas disponibles.',
    GENESIS_DISCIPLINE_PHOTO_PATH_INVALID: 'La foto no es válida. Vuelve a subirla.',
    GENESIS_DISCIPLINE_PHOTO_OUT_OF_SCOPE: 'La foto no es válida. Vuelve a subirla.',
    GENESIS_DISCIPLINE_PHOTO_NOT_FOUND: 'No se encontró la foto subida. Vuelve a subirla.',
    GENESIS_DISCIPLINE_RANGE_WATER: 'Agua: indica un valor entre 0 y 20 litros, o déjalo vacío.',
    GENESIS_DISCIPLINE_RANGE_SLEEP: 'Sueño: indica un valor entre 0 y 24 horas, o déjalo vacío.',
    GENESIS_DISCIPLINE_RANGE_STEPS: 'Pasos: indica un valor entre 0 y 200000, o déjalo vacío.',
    GENESIS_DISCIPLINE_INVALID_WATER: 'Agua: escribe solo un número, o déjalo vacío.',
    GENESIS_DISCIPLINE_INVALID_SLEEP: 'Sueño: escribe solo un número, o déjalo vacío.',
    GENESIS_DISCIPLINE_INVALID_STEPS: 'Pasos: escribe un número entero, o déjalo vacío.',
    GENESIS_DISCIPLINE_NOTE_TOO_LONG: 'La nota es demasiado larga.',
    GENESIS_DISCIPLINE_EXTRA_INVALID: 'Describe la comida (máximo 80 caracteres) o añade una foto.',
    GENESIS_DISCIPLINE_DAY_TYPE_INVALID: 'Elige entrenamiento o descanso.',
    GENESIS_DISCIPLINE_SCHEDULE_RETROACTIVE: 'El calendario se aplica desde hoy o desde una fecha futura; no cambia días pasados.',
    GENESIS_DISCIPLINE_SCHEDULE_INVALID: 'Marca al menos un día como entrenamiento o descanso.',
    GENESIS_DISCIPLINE_TIME_ZONE_REQUIRED: 'Falta una zona horaria válida.',
    GENESIS_DISCIPLINE_RANGE_INVALID: 'El rango de días no es válido.',
    GENESIS_DISCIPLINE_REQUEST_REUSED: 'No se pudo confirmar el guardado. Recarga y vuelve a intentarlo.',
    NETWORK: 'Sin conexión con el servidor. Tu cambio no se perdió: pulsa «Reintentar».',
    UNKNOWN: 'No se pudo completar la operación.',
  },
  en: {
    GENESIS_DISCIPLINE_CONFLICT: 'This changed on another device or session. Reload to see the latest and try again.',
    GENESIS_DISCIPLINE_NOT_ELIGIBLE: 'Discipline is not included in your plan.',
    GENESIS_DISCIPLINE_ACCESS_DENIED: 'You do not have access to this record.',
    GENESIS_DISCIPLINE_AUTH_REQUIRED: 'Your session is not valid. Sign in again.',
    GENESIS_DISCIPLINE_WRITE_FORBIDDEN: 'This profile can only view the record.',
    GENESIS_DISCIPLINE_DATE_NOT_WRITABLE: 'You can only record today or yesterday, in your day’s time zone.',
    GENESIS_DISCIPLINE_MEAL_SUPERSEDED: 'This meal is no longer part of today’s plan (your plan changed). Your earlier entry is kept.',
    GENESIS_DISCIPLINE_MEAL_NOT_PLANNED: 'This meal is not part of the plan for this day.',
    GENESIS_DISCIPLINE_CONTEXT_UNAVAILABLE: 'Today’s plan could not be read. Try again in a moment.',
    GENESIS_DISCIPLINE_TRAINING_SESSION_RECORDED: 'Your training is already recorded in Trainer Pro: no need to report it again.',
    GENESIS_DISCIPLINE_DAY_TYPE_SCHEDULED: 'Your coach already set this day in your schedule.',
    GENESIS_DISCIPLINE_STATUS_INVALID: 'Choose one of the available answers.',
    GENESIS_DISCIPLINE_PHOTO_PATH_INVALID: 'The photo is not valid. Upload it again.',
    GENESIS_DISCIPLINE_PHOTO_OUT_OF_SCOPE: 'The photo is not valid. Upload it again.',
    GENESIS_DISCIPLINE_PHOTO_NOT_FOUND: 'The uploaded photo was not found. Upload it again.',
    GENESIS_DISCIPLINE_RANGE_WATER: 'Water: enter 0 to 20 liters, or leave it blank.',
    GENESIS_DISCIPLINE_RANGE_SLEEP: 'Sleep: enter 0 to 24 hours, or leave it blank.',
    GENESIS_DISCIPLINE_RANGE_STEPS: 'Steps: enter 0 to 200000, or leave it blank.',
    GENESIS_DISCIPLINE_INVALID_WATER: 'Water: enter a number only, or leave it blank.',
    GENESIS_DISCIPLINE_INVALID_SLEEP: 'Sleep: enter a number only, or leave it blank.',
    GENESIS_DISCIPLINE_INVALID_STEPS: 'Steps: enter a whole number, or leave it blank.',
    GENESIS_DISCIPLINE_NOTE_TOO_LONG: 'The note is too long.',
    GENESIS_DISCIPLINE_EXTRA_INVALID: 'Describe the meal (up to 80 characters) or add a photo.',
    GENESIS_DISCIPLINE_DAY_TYPE_INVALID: 'Choose training or rest.',
    GENESIS_DISCIPLINE_SCHEDULE_RETROACTIVE: 'The schedule applies from today or a future date; past days are not changed.',
    GENESIS_DISCIPLINE_SCHEDULE_INVALID: 'Mark at least one day as training or rest.',
    GENESIS_DISCIPLINE_TIME_ZONE_REQUIRED: 'A valid time zone is required.',
    GENESIS_DISCIPLINE_RANGE_INVALID: 'The date range is not valid.',
    GENESIS_DISCIPLINE_REQUEST_REUSED: 'The save could not be confirmed. Reload and try again.',
    NETWORK: 'No connection to the server. Your change was not lost: press “Retry”.',
    UNKNOWN: 'The operation could not be completed.',
  },
};

export class DisciplineError extends Error {
  constructor(code, { detail = null, retryable = false } = {}) {
    super(code);
    this.name = 'DisciplineError';
    this.code = code;
    this.detail = detail;
    this.retryable = retryable;
    this.conflict = code === 'GENESIS_DISCIPLINE_CONFLICT';
  }
}

export function disciplineErrorMessage(errorOrCode, locale = 'es') {
  const code = typeof errorOrCode === 'string' ? errorOrCode : errorOrCode?.code;
  const table = MESSAGES[locale === 'en' ? 'en' : 'es'];
  return table[code] ?? table.UNKNOWN;
}

const KNOWN = Object.keys(MESSAGES.es).filter((code) => code.startsWith('GENESIS_'));

/** Traduce el error de supabase-js (o de red) a un DisciplineError con código conocido; nunca muestra el texto crudo. */
export function toDisciplineError(error) {
  if (error instanceof DisciplineError) return error;
  const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
  const code = KNOWN.find((c) => text.includes(c));
  if (code) {
    let detail;
    try { detail = error?.details ? JSON.parse(error.details) : null; } catch { detail = null; }
    return new DisciplineError(code, { detail });
  }
  const network = error instanceof TypeError || /Failed to fetch|NetworkError|network|fetch failed|Load failed/i.test(text) || error?.status === 0;
  return new DisciplineError(network ? 'NETWORK' : 'UNKNOWN', { retryable: network });
}

async function call(client, params) {
  let response;
  try {
    response = await client.rpc(RPC, params);
  } catch (error) {
    throw toDisciplineError(error);
  }
  if (response.error) throw toDisciplineError(response.error);
  if (!response.data || typeof response.data !== 'object') throw new DisciplineError('UNKNOWN');
  return response.data;
}

export function newRequestId() {
  return globalThis.crypto.randomUUID();
}

export function readDisciplineDay({ athleteId = null, localDate = null, deviceTimeZone = null, client = supabase } = {}) {
  return call(client, { p_action: 'READ', p_athlete: athleteId, p_local_date: localDate,
    p_payload: deviceTimeZone ? { device_time_zone: deviceTimeZone } : {} });
}

export function readDisciplineRange({ athleteId = null, endDate = null, days = 7, deviceTimeZone = null, client = supabase } = {}) {
  return call(client, { p_action: 'RANGE', p_athlete: athleteId, p_local_date: endDate,
    p_payload: { days, ...(deviceTimeZone ? { device_time_zone: deviceTimeZone } : {}) } });
}

/**
 * Escritura de un ítem del día. requestId identifica la INTENCIÓN: el mismo valor en un reintento; uno nuevo para un cambio
 * nuevo. expectedRevision es la revisión del ítem que el usuario tenía a la vista (0 si no existía).
 */
export function writeDiscipline({ action, localDate, requestId, expectedRevision, payload = {}, deviceTimeZone = null, client = supabase }) {
  if (!requestId) throw new DisciplineError('UNKNOWN');
  return call(client, { p_action: action, p_athlete: null, p_local_date: localDate,
    p_payload: { ...payload, request_id: requestId, expected_revision: expectedRevision,
      ...(deviceTimeZone ? { device_time_zone: deviceTimeZone } : {}) } });
}

export function setTrainingSchedule({ athleteId, requestId, expectedScheduleId, trainingDays, restDays, effectiveFrom, timeZone, note = null, client = supabase }) {
  return call(client, { p_action: 'SET_SCHEDULE', p_athlete: athleteId, p_local_date: null,
    p_payload: { request_id: requestId, expected_schedule_id: expectedScheduleId ?? null, training_days: trainingDays,
      rest_days: restDays, effective_from: effectiveFrom, time_zone: timeZone, note } });
}

// ------------------------------------------------------------------------------------------------ fotos opcionales
const SLOT_RE = /^[a-z0-9-]{1,40}$/;
const isAlreadyExists = (error) => String(error?.statusCode ?? error?.status ?? '') === '409'
  || /already exists|Duplicate/i.test(String(error?.message ?? ''));

/** Ruta determinista: el mismo intento (uploadId) siempre apunta al mismo objeto. */
export function mealPhotoPath({ athleteId, localDate, slot, uploadId, extension }) {
  if (!SLOT_RE.test(slot) || !/^[0-9a-f-]{36}$/i.test(uploadId) || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    throw new DisciplineError('GENESIS_DISCIPLINE_PHOTO_PATH_INVALID');
  }
  return `${athleteId}/daily_meals/${localDate}/${slot}_${uploadId}.${extension}`;
}

/** Comprime con el perfil de F1 (una sola vez por intento: el resultado se reutiliza en los reintentos). */
export function prepareMealPhoto(file) {
  return preparePhotoForUpload(file, 'MEAL');
}

/** Sube la foto preparada. Si un intento anterior ya la subió (409), se trata como éxito: no se duplica. */
export async function uploadMealPhoto({ athleteId, localDate, slot, uploadId, prepared, client = supabase }) {
  const { extension, contentType } = storageAttributesFor(prepared.file);
  const path = mealPhotoPath({ athleteId, localDate, slot, uploadId, extension });
  let result;
  try {
    result = await client.storage.from(BUCKET).upload(path, prepared.file, { cacheControl: '3600', upsert: false, contentType });
  } catch (error) {
    throw toDisciplineError(error);
  }
  if (result?.error && !isAlreadyExists(result.error)) throw toDisciplineError(result.error);
  return path;
}

/**
 * Limpieza de una subida fallida: borra SOLO el objeto propio recién subido. La política de Storage impide borrar un
 * objeto referenciado por un registro o subido hace más de 24 h (la evidencia histórica nunca se borra).
 */
export async function discardMealPhoto(path, client = supabase) {
  if (!path) return false;
  try {
    const { data, error } = await client.storage.from(BUCKET).remove([path]);
    return !error && Array.isArray(data) && data.length === 1;
  } catch {
    return false;
  }
}
