// F7.6 · Cliente de public.genesis_program_drafts (coach: leer, guardar y aprobar cada plan por separado, reintentar,
// confirmar la zona) y de public.genesis_report_time_zone (atleta: zona de su dispositivo). Toda decisión de autoridad la
// toma el servidor; aquí solo se llama y se traducen los errores. Nunca lanza: devuelve { ok, data } o { ok: false, … }.
import { browserTimeZone, generateAfterRevision } from './nutritionProposalService.js';
import { describeNutritionError } from './nutritionPlanService.js';

const MESSAGES = {
  es: {
    AUTH_REQUIRED: 'Tu sesión terminó. Vuelve a iniciar sesión.',
    FORBIDDEN: 'No tienes permiso para esta acción: solo el coach asignado con plan Evolución o Élite puede editar y aprobar.',
    PROGRAM_NOT_WRITABLE: 'El programa no admite cambios ahora (debe estar programado o activo y dentro de su vigencia).',
    ATHLETE_INACTIVE: 'La cuenta del atleta no está activa.',
    SERVICE_NOT_INCLUDED: 'Este servicio no forma parte del programa del atleta.',
    DRAFT_NOT_FOUND: 'Este borrador ya no existe en el programa vigente. Se cargó el estado actual.',
    DRAFT_STATE_INVALID: 'Este borrador ya no se puede cambiar (aprobado o sustituido). Se cargó el estado actual.',
    STALE_REVISION: 'Otra sesión cambió este borrador. Se cargó su estado actual: revísalo antes de guardar o aprobar.',
    PLAN_INVALID: 'El plan no es válido. Revisa cada sesión y vuelve a intentarlo.',
    TIME_ZONE_INVALID: 'Esa zona horaria no es válida. Usa un nombre como «America/Bogota».',
    TIME_ZONE_NOT_NEEDED: 'Este borrador ya no necesita confirmar la zona horaria. Se cargó el estado actual.',
    NOT_ELIGIBLE: 'Ahora no se puede preparar este borrador (programa, coach o plan del coach).',
    RETRY_NOT_ALLOWED: 'No hay nada que reintentar ahora. Se cargó el estado actual.',
    TASK_RUNNING: 'El servidor está preparando este borrador en este momento. Vuelve a intentarlo en unos segundos.',
    PAYLOAD_INVALID: 'La petición no es válida. Recarga la página y vuelve a intentarlo.',
    NETWORK: 'No hubo respuesta del servidor. No se guardó nada: comprueba la conexión y reintenta.',
    UNKNOWN: 'No se pudo completar la acción. Vuelve a intentarlo.',
  },
  en: {
    AUTH_REQUIRED: 'Your session ended. Sign in again.',
    FORBIDDEN: 'You do not have permission for this action: only the assigned coach on the Evolution or Elite plan can edit and approve.',
    PROGRAM_NOT_WRITABLE: 'The program cannot be changed right now (it must be scheduled or active and within its dates).',
    ATHLETE_INACTIVE: 'The athlete account is not active.',
    SERVICE_NOT_INCLUDED: 'This service is not part of the athlete’s program.',
    DRAFT_NOT_FOUND: 'This draft no longer exists in the current program. The current state was loaded.',
    DRAFT_STATE_INVALID: 'This draft can no longer be changed (approved or replaced). The current state was loaded.',
    STALE_REVISION: 'Another session changed this draft. Its current state was loaded: review it before saving or approving.',
    PLAN_INVALID: 'The plan is not valid. Check each session and try again.',
    TIME_ZONE_INVALID: 'That time zone is not valid. Use a name such as “America/Bogota”.',
    TIME_ZONE_NOT_NEEDED: 'This draft no longer needs a time zone confirmation. The current state was loaded.',
    NOT_ELIGIBLE: 'This draft cannot be prepared right now (program, coach or coach plan).',
    RETRY_NOT_ALLOWED: 'There is nothing to retry right now. The current state was loaded.',
    TASK_RUNNING: 'The server is preparing this draft right now. Try again in a few seconds.',
    PAYLOAD_INVALID: 'The request is not valid. Reload the page and try again.',
    NETWORK: 'The server did not respond. Nothing was saved: check the connection and retry.',
    UNKNOWN: 'The action could not be completed. Try again.',
  },
};
// Errores tras los que lo mostrado ya no vale: se recarga el estado del servidor.
const REFRESH = new Set(['DRAFT_NOT_FOUND', 'DRAFT_STATE_INVALID', 'STALE_REVISION', 'TIME_ZONE_NOT_NEEDED', 'RETRY_NOT_ALLOWED']);

export function programDraftsErrorCode(error) {
  // Servidor sin F7.6 (función ausente): la interfaz se comporta como antes, sin avisos.
  if (error?.code === 'PGRST202' || error?.code === '42883') return 'UNAVAILABLE';
  const text = `${error?.message || ''} ${error?.details || ''}`;
  const own = /GENESIS_PROGRAM_DRAFTS_([A-Z_]+)/.exec(text);
  if (own) return own[1];
  if (/Failed to fetch|NetworkError|network|fetch failed|ECONNRESET|timeout/i.test(String(error?.message || ''))) return 'NETWORK';
  return /GENESIS_[A-Z0-9_]+/.test(text) ? 'NUTRITION' : 'UNKNOWN';
}

/** Mensaje para el coach. APPROVE_NUTRITION usa las RPC de El Arquitecto: sus errores se traducen como en F2. */
export function describeProgramDraftsError(error, locale = 'es') {
  const l = locale === 'en' ? 'en' : 'es';
  const code = programDraftsErrorCode(error);
  if (code === 'NUTRITION') {
    const nutrition = describeNutritionError(error);
    return { code, message: nutrition.message, refresh: Boolean(nutrition.refresh), detail: null };
  }
  const detail = code === 'PLAN_INVALID' && /^PLAN_[A-Z_]+$/.test(String(error?.details || '')) ? error.details : null;
  return { code, message: MESSAGES[l][code] || MESSAGES[l].UNKNOWN, refresh: REFRESH.has(code), detail };
}

export function createProgramDraftsService(client) {
  const call = async (action, athleteId, payload = {}, locale = 'es') => {
    try {
      const { data, error } = await client.rpc('genesis_program_drafts', { p_action: action, p_athlete: athleteId, p_payload: payload });
      if (error) return { ok: false, ...describeProgramDraftsError(error, locale) };
      return { ok: true, data };
    } catch (error) {
      return { ok: false, ...describeProgramDraftsError(error, locale) };
    }
  };
  const note = (value) => (typeof value === 'string' && value.trim() ? { note: value.trim().slice(0, 4000) } : {});
  return {
    read: (athleteId, locale) => call('READ', athleteId, {}, locale),
    saveTraining: ({ athleteId, draftId, expectedRevision, plan, locale }) => call('SAVE_TRAINING', athleteId, { draftId, expectedRevision, plan }, locale),
    approveTraining: ({ athleteId, draftId, expectedRevision, note: text, locale }) => call('APPROVE_TRAINING', athleteId, { draftId, expectedRevision, ...note(text) }, locale),
    approveNutrition: ({ athleteId, versionId, expectedRevision, note: text, locale }) => call('APPROVE_NUTRITION', athleteId, { versionId, expectedRevision, ...note(text) }, locale),
    retry: ({ athleteId, service, locale }) => call('RETRY', athleteId, { service }, locale),
    confirmTimeZone: ({ athleteId, timeZone, locale }) => call('CONFIRM_TIME_ZONE', athleteId, { timeZone }, locale),
  };
}

// Coach, tras aprobar algo que inserta una revisión de la encuesta (cambio de objetivo, reevaluación con nutrición): con el
// procesador activo la propuesta la prepara el servidor; si está apagado o la lectura falla, su navegador la prepara como en F2
// (FULFILL es idempotente: coincidir con el servidor no duplica nada). Devuelve 'SERVER' o 'BROWSER'.
export async function prepareProposalAfterRevision(client, athleteId) {
  const read = await createProgramDraftsService(client).read(athleteId);
  if (read.ok && read.data?.processingEnabled === true) return 'SERVER';
  await generateAfterRevision(client, athleteId);
  return 'BROWSER';
}

// Atleta: informa la zona horaria de su dispositivo para que el servidor pueda fechar su propuesta aunque cierre el
// navegador. Una vez por sesión de página (salvo `force`, p. ej. justo antes de guardar la encuesta). Nunca lanza.
// Devuelve { ok, serverDrafts }: con serverDrafts = true el servidor prepara la propuesta y el navegador no la calcula.
let lastReport = null;
export async function reportDeviceTimeZone(client, { zone = browserTimeZone(), force = false } = {}) {
  if (!client || !zone) return { ok: false, serverDrafts: false };
  if (!force && lastReport && lastReport.zone === zone) return lastReport.result;
  try {
    const { data, error } = await client.rpc('genesis_report_time_zone', { p_time_zone: zone });
    const result = error ? { ok: false, serverDrafts: false } : { ok: true, serverDrafts: data?.serverDrafts === true, changed: data?.changed === true };
    if (result.ok) lastReport = { zone, result };
    return result;
  } catch {
    return { ok: false, serverDrafts: false };
  }
}
export function resetTimeZoneReportForTests() { lastReport = null; }
