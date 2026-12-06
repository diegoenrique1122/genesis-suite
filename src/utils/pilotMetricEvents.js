// F6.3 · Eventos mínimos del piloto (sin diarios, fotos ni textos privados): solo tipo, duración, código o recuento.
// Sin dependencias (se prueba en Node). Siempre fuera de la ruta crítica: no se espera la respuesta y los errores se ignoran.
const KINDS = new Set(['NUTRITION_EDITOR_ACTIVE', 'DISCIPLINE_SAVE', 'PERMISSION_ERROR', 'TRIAGE_VIEW']);
const CODE = /^[A-Z0-9_]{1,60}$/;
const MAX_DURATION_MS = 86400000;

export function pilotMetricArgs(kind, { durationMs = null, code = null, count = null } = {}) {
  if (!KINDS.has(kind)) return null;
  const duration = Number.isFinite(durationMs) ? Math.max(0, Math.min(MAX_DURATION_MS, Math.round(durationMs))) : null;
  if ((kind === 'NUTRITION_EDITOR_ACTIVE' || kind === 'DISCIPLINE_SAVE') && duration === null) return null;
  if (kind === 'PERMISSION_ERROR' && !CODE.test(String(code ?? ''))) return null;
  if (kind === 'TRIAGE_VIEW' && !(Number.isInteger(count) && count >= 0 && count <= 10000)) return null;
  return {
    p_kind: kind,
    p_duration_ms: kind === 'NUTRITION_EDITOR_ACTIVE' || kind === 'DISCIPLINE_SAVE' ? duration : null,
    p_code: kind === 'PERMISSION_ERROR' ? code : null,
    p_count: kind === 'TRIAGE_VIEW' ? count : null,
  };
}

/** Envía el evento sin esperar ni propagar errores. La medición nunca rompe la experiencia. */
export function sendPilotMetric(client, kind, values = {}) {
  const args = pilotMetricArgs(kind, values);
  if (!args || !client) return;
  try {
    const pending = client.rpc('genesis_pilot_metric', args);
    // El cliente de Supabase es «thenable»: se consume para que la petición salga.
    if (pending && typeof pending.then === 'function') pending.then(() => {}, () => {});
  } catch {
    // ignorado a propósito
  }
}

// Tiempo activo: acumula solo mientras la pestaña está visible (lo que no se ve no cuenta como trabajo).
export function createActiveTimer(doc = typeof document === 'undefined' ? null : document, now = () => Date.now()) {
  let total = 0;
  let since = doc?.visibilityState === 'hidden' ? null : now();
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden' && since !== null) { total += now() - since; since = null; }
    else if (doc.visibilityState !== 'hidden' && since === null) since = now();
  };
  doc?.addEventListener?.('visibilitychange', onVisibility);
  return {
    elapsed: () => total + (since === null ? 0 : now() - since),
    stop() {
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      const value = total + (since === null ? 0 : now() - since);
      since = null;
      total = value;
      return value;
    },
  };
}
