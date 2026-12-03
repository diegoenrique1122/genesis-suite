// F4 · Cliente de la bandeja «Hoy» del coach (public.genesis_coach_triage), de los recordatorios del atleta
// (public.genesis_athlete_reminders).
// - El servidor calcula las tarjetas al leer, filtra por el coach de la SESIÓN y nunca recibe un coach_id del navegador.
// - Cada decisión lleva request_id (idempotencia: un reintento REUTILIZA el mismo valor) y la revisión que el coach tenía a la
//   vista; los conflictos llegan como datos (CONFLICT, STALE, SOURCE_RESOLVED, NOT_ALLOWED), no como errores.
// - Nunca se muestra el texto crudo de un error del servidor.

const MESSAGES = {
  es: {
    GENESIS_TRIAGE_AUTH_REQUIRED: 'Tu sesión no es válida. Vuelve a iniciar sesión.',
    GENESIS_TRIAGE_ACCESS_DENIED: 'La bandeja «Hoy» solo está disponible para coaches con cuenta activa.',
    GENESIS_TRIAGE_PAYLOAD_INVALID: 'La petición no es válida. Recarga la bandeja.',
    GENESIS_TRIAGE_FILTER_INVALID: 'El filtro no es válido. Restablece los filtros.',
    GENESIS_TRIAGE_CURSOR_INVALID: 'No se pudo cargar la página siguiente. Recarga la bandeja.',
    GENESIS_TRIAGE_ACTION_INVALID: 'Esa acción no existe en la bandeja.',
    GENESIS_TRIAGE_REQUEST_ID_REQUIRED: 'No se pudo identificar la petición. Inténtalo de nuevo.',
    GENESIS_TRIAGE_REQUEST_REUSED: 'No se pudo confirmar la decisión. Recarga la bandeja y vuelve a intentarlo.',
    GENESIS_TRIAGE_BATCH_INVALID: 'La selección no es válida.',
    GENESIS_TRIAGE_SNOOZE_INVALID: 'Elige aplazar 1, 3 o 7 días.',
    GENESIS_REMINDERS_AUTH_REQUIRED: 'Tu sesión no es válida. Vuelve a iniciar sesión.',
    GENESIS_REMINDERS_ACCESS_DENIED: 'Los recordatorios solo están disponibles para atletas con cuenta activa.',
    GENESIS_REMINDERS_PAYLOAD_INVALID: 'La petición no es válida.',
    GENESIS_REMINDERS_ACTION_INVALID: 'Esa acción no existe.',
    GENESIS_REMINDERS_REQUEST_ID_REQUIRED: 'No se pudo identificar la petición. Inténtalo de nuevo.',
    GENESIS_REMINDERS_REQUEST_REUSED: 'No se pudo confirmar el cambio. Recarga y vuelve a intentarlo.',
    GENESIS_CAPACITY_AUTH_REQUIRED: 'Tu sesión no es válida. Vuelve a iniciar sesión.',
    GENESIS_CAPACITY_COACH_REQUIRED: 'Solo un coach con cuenta activa puede ver sus coaches referidos.',
    NETWORK: 'Sin conexión con el servidor. Nada se perdió: pulsa «Reintentar».',
    UNKNOWN: 'No se pudo completar la operación.',
  },
  en: {
    GENESIS_TRIAGE_AUTH_REQUIRED: 'Your session is not valid. Sign in again.',
    GENESIS_TRIAGE_ACCESS_DENIED: 'The “Today” inbox is only available to coaches with an active account.',
    GENESIS_TRIAGE_PAYLOAD_INVALID: 'The request is not valid. Reload the inbox.',
    GENESIS_TRIAGE_FILTER_INVALID: 'The filter is not valid. Reset the filters.',
    GENESIS_TRIAGE_CURSOR_INVALID: 'The next page could not be loaded. Reload the inbox.',
    GENESIS_TRIAGE_ACTION_INVALID: 'That inbox action does not exist.',
    GENESIS_TRIAGE_REQUEST_ID_REQUIRED: 'The request could not be identified. Try again.',
    GENESIS_TRIAGE_REQUEST_REUSED: 'The decision could not be confirmed. Reload the inbox and try again.',
    GENESIS_TRIAGE_BATCH_INVALID: 'The selection is not valid.',
    GENESIS_TRIAGE_SNOOZE_INVALID: 'Choose to snooze for 1, 3 or 7 days.',
    GENESIS_REMINDERS_AUTH_REQUIRED: 'Your session is not valid. Sign in again.',
    GENESIS_REMINDERS_ACCESS_DENIED: 'Reminders are only available to athletes with an active account.',
    GENESIS_REMINDERS_PAYLOAD_INVALID: 'The request is not valid.',
    GENESIS_REMINDERS_ACTION_INVALID: 'That action does not exist.',
    GENESIS_REMINDERS_REQUEST_ID_REQUIRED: 'The request could not be identified. Try again.',
    GENESIS_REMINDERS_REQUEST_REUSED: 'The change could not be confirmed. Reload and try again.',
    GENESIS_CAPACITY_AUTH_REQUIRED: 'Your session is not valid. Sign in again.',
    GENESIS_CAPACITY_COACH_REQUIRED: 'Only a coach with an active account can view referred coaches.',
    NETWORK: 'No connection to the server. Nothing was lost: press “Retry”.',
    UNKNOWN: 'The operation could not be completed.',
  },
};
const KNOWN = Object.keys(MESSAGES.es).filter((code) => code.startsWith('GENESIS_'))
  .sort((a, b) => b.length - a.length);

export class TriageError extends Error {
  constructor(code, { retryable = false } = {}) {
    super(code);
    this.name = 'TriageError';
    this.code = code;
    this.retryable = retryable;
  }
}

export function triageErrorMessage(errorOrCode, locale = 'es') {
  const code = typeof errorOrCode === 'string' ? errorOrCode : errorOrCode?.code;
  const table = MESSAGES[locale === 'en' ? 'en' : 'es'];
  return table[code] ?? table.UNKNOWN;
}

/** Traduce un error de supabase-js o de red a un código conocido. */
export function toTriageError(error) {
  if (error instanceof TriageError) return error;
  const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
  const code = KNOWN.find((c) => text.includes(c));
  if (code) return new TriageError(code);
  const network = error instanceof TypeError || /Failed to fetch|NetworkError|network|fetch failed|Load failed/i.test(text) || error?.status === 0;
  return new TriageError(network ? 'NETWORK' : 'UNKNOWN', { retryable: network });
}

export function newRequestId() {
  return globalThis.crypto.randomUUID();
}

/** Cuerpo de una decisión sobre una tarjeta tal como el coach la tenía a la vista. */
export function decisionPayload(card, { requestId, days = null, reason = null } = {}) {
  if (!requestId || !card?.key || !card?.athlete?.id) throw new TriageError('GENESIS_TRIAGE_PAYLOAD_INVALID');
  return {
    request_id: requestId,
    athlete_id: card.athlete.id,
    card_key: card.key,
    fact_stamp: card.stamp,
    expected_revision: Number.isInteger(card.revision) ? card.revision : 0,
    ...(days != null ? { days } : {}),
    ...(reason ? { reason } : {}),
  };
}

export function createTriageService(client) {
  if (!client?.rpc) throw new Error('createTriageService requires a Supabase client');

  async function rpc(name, params) {
    let response;
    try {
      response = await client.rpc(name, params);
    } catch (error) {
      throw toTriageError(error);
    }
    if (response?.error) throw toTriageError(response.error);
    if (response?.data == null || typeof response.data !== 'object') throw new TriageError('UNKNOWN');
    return response.data;
  }

  return {
    /** Lectura paginada (≤ 25). El servidor ignora cualquier identificador de coach que viniera en el cuerpo. */
    read({ queue = null, state = 'OPEN', search = '', cursor = null, athleteId = null, limit = null } = {}) {
      const payload = { state };
      if (queue) payload.queue = queue;
      const term = String(search || '').trim();
      if (term) payload.search = term.slice(0, 60);
      if (cursor) payload.cursor = cursor;
      if (athleteId) payload.athlete_id = athleteId;
      if (limit) payload.limit = limit;
      return rpc('genesis_coach_triage', { p_action: 'READ', p_payload: payload });
    },

    /** Decisión sobre una tarjeta: SNOOZE (days), DISMISS (reason), REQUEST_INFO (reason) o REOPEN. */
    decide(action, card, { requestId, days = null, reason = null } = {}) {
      if (!['SNOOZE', 'DISMISS', 'REQUEST_INFO', 'REOPEN'].includes(action)) throw new TriageError('GENESIS_TRIAGE_ACTION_INVALID');
      return rpc('genesis_coach_triage', { p_action: action, p_payload: decisionPayload(card, { requestId, days, reason }) });
    },

    /**
     * Revalida una tarjeta antes de enviar un mensaje preparado desde la bandeja: la relee para ese atleta y en el estado
     * que tenía. VALID solo si sigue existiendo con el mismo sello; si cambió, el mensaje puede enviarse igualmente pero la
     * tarjeta no se marca.
     */
    async revalidate({ athleteId, cardKey, stamp, state = 'OPEN' }) {
      const data = await this.read({ athleteId, state });
      const card = (data.cards || []).find((item) => item.key === cardKey);
      if (!card) return { status: 'RESOLVED', card: null };
      if (card.stamp !== stamp) return { status: 'CHANGED', card };
      return { status: 'VALID', card };
    },

    readReminders() {
      return rpc('genesis_athlete_reminders', { p_action: 'READ', p_payload: {} });
    },

    dismissReminder({ requestId, key }) {
      if (!requestId || !key) throw new TriageError('GENESIS_REMINDERS_REQUEST_ID_REQUIRED');
      return rpc('genesis_athlete_reminders', { p_action: 'DISMISS', p_payload: { request_id: requestId, key } });
    },
  };
}
