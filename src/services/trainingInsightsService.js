// F5 · Cliente de la lectura de entrenamiento y de las referencias MV/MEV/MRV del coach (public.genesis_training_insights).
// - READ: el servidor comprueba que quien lee es el coach asignado (o Super Admin, solo lectura) y calcula todo al leer.
// - SET_REFERENCE / CLEAR_REFERENCE: solo coach Evolución o Élite; cada cambio lleva request_id (un reintento REUTILIZA el
//   mismo valor) y la revisión que el coach tenía a la vista; CONFLICT y UNCHANGED llegan como datos, no como errores.
// - Si el servidor todavía no tiene F5.2, la lectura falla con UNAVAILABLE (nunca se calcula en el navegador como respaldo).
// - Nunca se muestra el texto crudo de un error del servidor.

const MESSAGES = {
  es: {
    GENESIS_TRAINING_INSIGHTS_AUTH_REQUIRED: 'Tu sesión no es válida. Vuelve a iniciar sesión.',
    GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED: 'Solo el coach asignado puede ver o configurar el análisis de este atleta.',
    GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID: 'La petición no es válida. Recarga la pantalla.',
    GENESIS_TRAINING_INSIGHTS_ACTION_INVALID: 'Esa acción no existe.',
    GENESIS_TRAINING_INSIGHTS_PLAN_REQUIRED: 'Configurar referencias requiere el plan Coach Evolución o Élite.',
    GENESIS_TRAINING_INSIGHTS_REQUEST_ID_REQUIRED: 'No se pudo identificar la petición. Inténtalo de nuevo.',
    GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID: 'Indica al menos un valor entero entre 0 y 100.',
    GENESIS_TRAINING_INSIGHTS_REFERENCE_INCOHERENT: 'Las referencias deben cumplir MV ≤ MEV ≤ MRV.',
    GENESIS_TRAINING_INSIGHTS_REQUEST_REUSED: 'No se pudo confirmar el cambio. Recarga y vuelve a intentarlo.',
    UNAVAILABLE: 'El análisis de entrenamiento todavía no está disponible en este servidor.',
    NETWORK: 'Sin conexión con el servidor. Nada se perdió: pulsa «Reintentar».',
    UNKNOWN: 'No se pudo completar la operación.',
  },
  en: {
    GENESIS_TRAINING_INSIGHTS_AUTH_REQUIRED: 'Your session is not valid. Sign in again.',
    GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED: 'Only the assigned coach can view or configure this athlete’s analysis.',
    GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID: 'The request is not valid. Reload the screen.',
    GENESIS_TRAINING_INSIGHTS_ACTION_INVALID: 'That action does not exist.',
    GENESIS_TRAINING_INSIGHTS_PLAN_REQUIRED: 'Setting references requires the Coach Evolución or Élite plan.',
    GENESIS_TRAINING_INSIGHTS_REQUEST_ID_REQUIRED: 'The request could not be identified. Try again.',
    GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID: 'Enter at least one whole number between 0 and 100.',
    GENESIS_TRAINING_INSIGHTS_REFERENCE_INCOHERENT: 'References must satisfy MV ≤ MEV ≤ MRV.',
    GENESIS_TRAINING_INSIGHTS_REQUEST_REUSED: 'The change could not be confirmed. Reload and try again.',
    UNAVAILABLE: 'Training analysis is not available on this server yet.',
    NETWORK: 'No connection to the server. Nothing was lost: press “Retry”.',
    UNKNOWN: 'The operation could not be completed.',
  },
};
const KNOWN = Object.keys(MESSAGES.es).filter((code) => code.startsWith('GENESIS_')).sort((a, b) => b.length - a.length);
const REFERENCE_KEYS = ['mv', 'mev', 'mrv'];

export class TrainingInsightsError extends Error {
  constructor(code, { retryable = false } = {}) {
    super(code);
    this.name = 'TrainingInsightsError';
    this.code = code;
    this.retryable = retryable;
  }
}

export function newRequestId() {
  return globalThis.crypto.randomUUID();
}

export function trainingInsightsErrorMessage(errorOrCode, locale = 'es') {
  const code = typeof errorOrCode === 'string' ? errorOrCode : errorOrCode?.code;
  const table = MESSAGES[locale === 'en' ? 'en' : 'es'];
  return table[code] ?? table.UNKNOWN;
}

/** Traduce un error de supabase-js o de red a un código conocido. */
export function toTrainingInsightsError(error) {
  if (error instanceof TrainingInsightsError) return error;
  const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
  const code = KNOWN.find((c) => text.includes(c));
  if (code) return new TrainingInsightsError(code);
  // PostgREST: la función no existe en el esquema (servidor sin F5.2).
  if (error?.code === 'PGRST202' || error?.code === '42883' || /genesis_training_insights/.test(text) && /not find|does not exist/i.test(text)) {
    return new TrainingInsightsError('UNAVAILABLE');
  }
  const network = error instanceof TypeError || /Failed to fetch|NetworkError|network|fetch failed|Load failed/i.test(text) || error?.status === 0;
  return new TrainingInsightsError(network ? 'NETWORK' : 'UNKNOWN', { retryable: network });
}

/**
 * Valores del formulario de referencias -> enteros 0–100 o null (vacío = sin ese valor). Comprueba en el navegador lo mismo
 * que el servidor (al menos un valor y MV ≤ MEV ≤ MRV entre los indicados) para no enviar algo que se rechazará.
 */
export function parseReferenceForm(form) {
  const values = {};
  for (const key of REFERENCE_KEYS) {
    const raw = String(form?.[key] ?? '').trim();
    if (raw === '') { values[key] = null; continue; }
    if (!/^\d{1,3}$/.test(raw) || Number(raw) > 100) return { ok: false, code: 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID' };
    values[key] = Number(raw);
  }
  const present = REFERENCE_KEYS.map((key) => values[key]).filter((value) => value !== null);
  if (present.length === 0) return { ok: false, code: 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INVALID' };
  for (let i = 1; i < present.length; i += 1) {
    if (present[i - 1] > present[i]) return { ok: false, code: 'GENESIS_TRAINING_INSIGHTS_REFERENCE_INCOHERENT' };
  }
  return { ok: true, values };
}

export function createTrainingInsightsService(client) {
  if (!client?.rpc) throw new Error('createTrainingInsightsService requires a Supabase client');

  async function rpc(action, payload) {
    let response;
    try {
      response = await client.rpc('genesis_training_insights', { p_action: action, p_payload: payload });
    } catch (error) {
      throw toTrainingInsightsError(error);
    }
    if (response?.error) throw toTrainingInsightsError(response.error);
    if (response?.data == null || typeof response.data !== 'object') throw new TrainingInsightsError('UNKNOWN');
    return response.data;
  }

  return {
    read(athleteId) {
      if (!athleteId) throw new TrainingInsightsError('GENESIS_TRAINING_INSIGHTS_PAYLOAD_INVALID');
      return rpc('READ', { athlete_id: athleteId });
    },

    /** Configura (SET) o retira (CLEAR) la referencia de un grupo, con ámbito atleta o general del coach. */
    saveReference({ action, requestId, scope, athleteId = null, muscleGroup, expectedRevision, values = {} }) {
      if (!['SET_REFERENCE', 'CLEAR_REFERENCE'].includes(action)) throw new TrainingInsightsError('GENESIS_TRAINING_INSIGHTS_ACTION_INVALID');
      if (!requestId) throw new TrainingInsightsError('GENESIS_TRAINING_INSIGHTS_REQUEST_ID_REQUIRED');
      const payload = { request_id: requestId, scope, muscle_group: muscleGroup, expected_revision: expectedRevision };
      if (scope === 'ATHLETE') payload.athlete_id = athleteId;
      if (action === 'SET_REFERENCE') for (const key of REFERENCE_KEYS) payload[key] = values[key] ?? null;
      return rpc(action, payload);
    },
  };
}
