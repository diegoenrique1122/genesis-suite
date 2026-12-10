// GENESIS OS — F8 (diciembre) · Webhooks del proveedor de correo (formato Svix, el que usa Resend). Lógica pura con Web Crypto:
// se prueba en Node y la usa la función Edge genesis-email-webhook desde la copia idéntica del motor.
//
// Firma: cabeceras svix-id, svix-timestamp y svix-signature («v1,<base64>», varias separadas por espacios). Contenido firmado:
// «{id}.{timestamp}.{cuerpo ORIGINAL}» con HMAC-SHA256 y el secreto «whsec_<base64>». Se rechaza fuera de ±5 minutos
// (repetición) y la comparación es de tiempo constante. La deduplicación por id de evento la hace el servidor ANTES de tocar
// estados (public.genesis_email_provider_event).

export const WEBHOOK_TOLERANCE_SECONDS = 300;
export const WEBHOOK_MAX_BODY_BYTES = 65536;
const SECRET_RE = /^whsec_([A-Za-z0-9+/]+={0,2})$/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/;
const TS_RE = /^[0-9]{1,12}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TYPE_RE = /^[a-z_.]{3,60}$/;

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Clave del secreto «whsec_…» o null si no tiene ese formato. */
export function webhookSecretBytes(secret) {
  const match = SECRET_RE.exec(String(secret || '').trim());
  if (!match) return null;
  try {
    const bytes = base64ToBytes(match[1]);
    return bytes.length >= 16 ? bytes : null;
  } catch {
    return null;
  }
}

async function hmacBase64(keyBytes, content, cryptoImpl) {
  const key = await cryptoImpl.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await cryptoImpl.subtle.sign('HMAC', key, new TextEncoder().encode(content));
  return bytesToBase64(new Uint8Array(signature));
}

/** Firma «v1,<base64>» (para el arnés de pruebas; el proveedor firma igual). */
export async function signWebhook({ secret, id, timestamp, body, cryptoImpl = globalThis.crypto }) {
  const key = webhookSecretBytes(secret);
  if (!key) throw new Error('WEBHOOK_SECRET_INVALID');
  return `v1,${await hmacBase64(key, `${id}.${timestamp}.${body}`, cryptoImpl)}`;
}

/**
 * Verifica un webhook sobre el cuerpo ORIGINAL (texto tal cual llegó). Devuelve { ok, code } con códigos estables:
 * SECRET_INVALID, HEADERS_INVALID, TIMESTAMP_OUT_OF_RANGE, SIGNATURE_INVALID.
 */
export async function verifyWebhook({ secret, id, timestamp, signature, body, nowSeconds, cryptoImpl = globalThis.crypto,
  toleranceSeconds = WEBHOOK_TOLERANCE_SECONDS }) {
  const key = webhookSecretBytes(secret);
  if (!key) return { ok: false, code: 'SECRET_INVALID' };
  if (!ID_RE.test(String(id || '')) || !TS_RE.test(String(timestamp || '')) || typeof signature !== 'string'
      || typeof body !== 'string') {
    return { ok: false, code: 'HEADERS_INVALID' };
  }
  if (Math.abs(Number(nowSeconds) - Number(timestamp)) > toleranceSeconds) return { ok: false, code: 'TIMESTAMP_OUT_OF_RANGE' };
  const expected = new TextEncoder().encode(await hmacBase64(key, `${id}.${timestamp}.${body}`, cryptoImpl));
  const candidates = signature.split(' ').map((part) => part.trim()).filter((part) => part.startsWith('v1,')).map((part) => part.slice(3));
  for (const candidate of candidates) {
    if (constantTimeEqual(new TextEncoder().encode(candidate), expected)) return { ok: true, code: null };
  }
  return { ok: false, code: 'SIGNATURE_INVALID' };
}

function tagValue(tags, name) {
  if (Array.isArray(tags)) return tags.find((tag) => tag && tag.name === name)?.value ?? null;
  if (tags && typeof tags === 'object') return tags[name] ?? null;
  return null;
}

/**
 * Evento del proveedor (cuerpo ya verificado) → carga para public.genesis_email_provider_event. `provider` lo decide la guarda
 * del entorno (sandbox en Docker y revisión), nunca el cuerpo: un evento solo puede tocar envíos de su mismo modo.
 */
export function providerEventFromWebhook(payload, { provider, eventId }) {
  const type = String(payload?.type || '').toLowerCase();
  const data = payload && typeof payload.data === 'object' && payload.data ? payload.data : {};
  const sendId = String(tagValue(data.tags, 'send_id') || '');
  const bounce = String(data.bounce?.type || '').toLowerCase();
  return {
    provider,
    event_id: eventId,
    type: TYPE_RE.test(type) ? type : 'unknown',
    provider_message_id: typeof data.email_id === 'string' ? data.email_id : null,
    send_id: UUID_RE.test(sendId) ? sendId : null,
    bounce_type: bounce || null,
    occurred_at: typeof payload?.created_at === 'string' ? payload.created_at : null,
  };
}
