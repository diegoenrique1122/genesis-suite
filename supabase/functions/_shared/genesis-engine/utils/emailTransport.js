// GENESIS OS — F8 (diciembre) · Transporte de correo: guarda de entorno, adaptador de SIMULACIÓN (sin red) y adaptador HTTP
// para un proveedor concreto (Resend: POST https://api.resend.com/emails con Idempotency-Key). Lógica pura con `fetch`
// inyectado: se prueba en Node con un espía y la usa la función Edge desde la copia idéntica del motor.
//
// Guarda (independiente de EMAIL_DELIVERY_MODE): el envío real exige que el proyecto esté en LIVE_ALLOWED_PROJECT_REFS, una
// lista fijada EN EL CÓDIGO. En este lote está VACÍA: ningún entorno (Docker, revisión, producción) puede enviar de verdad
// aunque alguien configure EMAIL_DELIVERY_MODE=live y una clave. Abrirla exige un cambio de código revisado y su propia ventana
// (EMAIL_DELIVERABILITY_CLOUDFLARE_CHECKLIST.md). Además, la base solo admite filas «sandbox» (CHECK) y un trabajo simulado
// siempre se entrega al adaptador de simulación.

export const LIVE_ALLOWED_PROJECT_REFS = Object.freeze([]);
export const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const PROJECT_HOST_RE = /^([a-z0-9]{20})\.supabase\.co$/;
const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MESSAGE_ID_RE = /^[A-Za-z0-9._:-]{1,120}$/;

/** Referencia del proyecto alojado a partir de SUPABASE_URL (null en local: http://kong:8000, 127.0.0.1, etc.). */
export function projectRefFromUrl(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol !== 'https:') return null;
    const match = PROJECT_HOST_RE.exec(parsed.hostname);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * Modo efectivo. Siempre «sandbox» salvo que se cumpla TODO: EMAIL_DELIVERY_MODE=live, proyecto alojado en la lista del código,
 * clave del proveedor y remitente verificado configurados. Si se pidió live y no procede: liveBlocked con el primer motivo.
 */
export function resolveDeliveryMode(env = {}, allowedRefs = LIVE_ALLOWED_PROJECT_REFS) {
  const requested = String(env.EMAIL_DELIVERY_MODE || '').trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  if (requested !== 'live') return Object.freeze({ mode: 'sandbox', requested, liveBlocked: false, reason: null });
  const ref = projectRefFromUrl(env.SUPABASE_URL);
  let reason = null;
  if (!ref) reason = 'LOCAL_OR_UNKNOWN_PROJECT';
  else if (!allowedRefs.includes(ref)) reason = 'PROJECT_NOT_AUTHORIZED';
  else if (!String(env.EMAIL_PROVIDER_API_KEY || '').trim()) reason = 'PROVIDER_KEY_MISSING';
  else if (!EMAIL_RE.test(String(env.EMAIL_FROM_ADDRESS || '').trim())) reason = 'FROM_ADDRESS_MISSING';
  if (reason) return Object.freeze({ mode: 'sandbox', requested, liveBlocked: true, reason });
  return Object.freeze({ mode: 'live', requested, liveBlocked: false, reason: null });
}

export const isEmailAddress = (value) => typeof value === 'string' && value.length <= 254 && EMAIL_RE.test(value);

const byteLength = (text) => new TextEncoder().encode(String(text ?? '')).length;

/** Mensaje compuesto listo para un adaptador (lo arma el procesador con renderEmail). */
function assertMessage(message) {
  if (!message || !UUID_RE.test(String(message.sendId || '')) || !isEmailAddress(message.to)
      || typeof message.subject !== 'string' || typeof message.html !== 'string' || typeof message.text !== 'string') {
    throw new Error('EMAIL_MESSAGE_INVALID');
  }
}

/** Simulación: no hay red. Devuelve lo que se registra (tamaños y si llevaba baja de un clic), nunca el mensaje. */
export function createSandboxTransport() {
  return Object.freeze({
    kind: 'sandbox',
    async send(message) {
      assertMessage(message);
      return {
        outcome: 'SANDBOX_LOGGED',
        detail: {
          transport: 'sandbox',
          html_bytes: byteLength(message.html),
          text_bytes: byteLength(message.text),
          list_unsubscribe: Boolean(message.headers && message.headers['List-Unsubscribe']),
        },
      };
    },
  });
}

/** «Marca vía Genesis» <remitente verificado>: el nombre no puede romper la cabecera (sin comillas, barras ni controles). */
export function formatFrom(name, address) {
  if (!isEmailAddress(address)) throw new Error('EMAIL_FROM_INVALID');
  // eslint-disable-next-line no-control-regex
  const clean = String(name || 'Genesis').replace(/[\x00-\x1f\x7f"\\<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Genesis';
  return `"${clean}" <${address}>`;
}

const errorName = (payload) => String(payload?.name || payload?.error?.name || '').toLowerCase();
const codeOf = (value, fallback) => (String(value || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 60) || fallback);

/**
 * Respuesta del proveedor → resultado para SETTLE. Criterio: si NO sabemos si se envió (5xx, red, respuesta rara), es
 * «UNCERTAIN» y se reconcilia reintentando con el MISMO Idempotency-Key; si sabemos que no se procesó, RETRY o FAILED.
 */
export function mapResendResponse(status, payload, retryAfterHeader = null) {
  const name = errorName(payload);
  const retryAfter = /^[0-9]{1,6}$/.test(String(retryAfterHeader ?? '')) ? Number(retryAfterHeader) : null;
  const http = { transport: 'http' };
  if (status >= 200 && status < 300) {
    const id = payload?.id;
    if (typeof id === 'string' && MESSAGE_ID_RE.test(id)) return { outcome: 'ACCEPTED', provider_message_id: id, detail: http };
    return { outcome: 'UNCERTAIN', code: 'ACCEPTED_WITHOUT_ID', detail: http };
  }
  if (status === 409) {
    if (name === 'concurrent_idempotent_requests') {
      return { outcome: 'UNCERTAIN', code: 'CONCURRENT_IDEMPOTENT_REQUEST', retry_after_seconds: 60, detail: http };
    }
    return { outcome: 'IDEMPOTENCY_CONFLICT', code: codeOf(name, 'IDEMPOTENCY_CONFLICT'), detail: http };
  }
  if (status === 429) {
    if (name === 'daily_quota_exceeded') return { outcome: 'QUOTA_PROVIDER', code: 'DAILY_QUOTA_EXCEEDED', stopBatch: true, detail: http };
    if (name === 'monthly_quota_exceeded') return { outcome: 'QUOTA_PROVIDER', code: 'MONTHLY_QUOTA_EXCEEDED', stopBatch: true, detail: http };
    return { outcome: 'RETRY', code: 'RATE_LIMIT_EXCEEDED', retry_after_seconds: retryAfter ?? 60, detail: http };
  }
  if (status === 401 || status === 403) return { outcome: 'RETRY', code: 'PROVIDER_AUTH', retry_after_seconds: 900, detail: http };
  if (status >= 400 && status < 500) return { outcome: 'FAILED', code: codeOf(name, `HTTP_${status}`), detail: http };
  if (status >= 500) return { outcome: 'UNCERTAIN', code: `HTTP_${status}`, detail: http };
  return { outcome: 'UNCERTAIN', code: 'HTTP_UNEXPECTED', detail: http };
}

/**
 * Adaptador HTTP de Resend. `fetchImpl` inyectado; tiempo máximo por envío. El Idempotency-Key es SIEMPRE el id de envío: cada
 * reintento del mismo envío produce la misma petición y el proveedor devuelve el resultado original (ventana de 24 h).
 */
export function createResendTransport({ apiKey, fromAddress, fetchImpl, timeoutMs = 15000, endpoint = RESEND_ENDPOINT }) {
  if (typeof fetchImpl !== 'function') throw new Error('EMAIL_TRANSPORT_FETCH_REQUIRED');
  if (!String(apiKey || '').trim()) throw new Error('EMAIL_PROVIDER_KEY_MISSING');
  if (endpoint !== RESEND_ENDPOINT) throw new Error('EMAIL_PROVIDER_ENDPOINT_INVALID');
  return Object.freeze({
    kind: 'http',
    async send(message) {
      assertMessage(message);
      const body = {
        from: formatFrom(message.fromName, fromAddress),
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        headers: message.headers || {},
        tags: [{ name: 'send_id', value: message.sendId }, { name: 'template', value: String(message.template || 'NONE') }],
      };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.sendId },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch {
        // Sin respuesta (tiempo agotado o red): pudo llegar. Se reconcilia con el mismo id.
        return { outcome: 'UNCERTAIN', code: 'NETWORK_ERROR', detail: { transport: 'http' } };
      } finally {
        clearTimeout(timer);
      }
      let payload;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      return mapResendResponse(response.status, payload, response.headers?.get?.('retry-after') ?? null);
    },
  });
}

/** Transporte real SOLO si la guarda lo permite; si no, error (el procesador nunca llega a construirlo en simulación). */
export function createLiveTransport(env, fetchImpl, allowedRefs = LIVE_ALLOWED_PROJECT_REFS) {
  const delivery = resolveDeliveryMode(env, allowedRefs);
  if (delivery.mode !== 'live') throw new Error('EMAIL_LIVE_BLOCKED');
  return createResendTransport({ apiKey: env.EMAIL_PROVIDER_API_KEY, fromAddress: String(env.EMAIL_FROM_ADDRESS).trim(), fetchImpl });
}
