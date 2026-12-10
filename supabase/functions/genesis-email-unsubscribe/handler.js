// GENESIS OS — F8 (diciembre) · Baja de correos sin sesión (lógica pura; la función Edge solo la envuelve).
//
// Dos entradas, ambas con un token opaco de baja (43 caracteres, guardado solo como hash en la base):
//   1. Baja de UN CLIC (RFC 8058): el cliente de correo hace POST a …/genesis-email-unsubscribe?t=<token> con el cuerpo
//      «List-Unsubscribe=One-Click» (x-www-form-urlencoded o multipart/form-data), sin cookies ni sesión. Idempotente.
//   2. Página de confirmación de la aplicación (/correo/baja#t=<token>): POST JSON { action: DESCRIBE | APPLY, token }.
//      DESCRIBE no cambia nada; APPLY retira el consentimiento del propósito y remitente del token (canal PAGE).
// GET nunca cambia nada (los antivirus y las vistas previas abren los enlaces): responde un texto fijo, sin redirigir y sin
// repetir el token. Nunca se registran tokens ni cuerpos; las respuestas no llevan direcciones ni identificadores.

export const MAX_BODY_BYTES = 4096;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const RPC = 'genesis_email_unsubscribe';

const TEXT = Object.freeze({
  GET: 'Genesis · Esta dirección solo acepta la baja de un clic de tu programa de correo. Para darte de baja tú mismo, usa el '
    + 'enlace «Darte de baja» del pie del correo.\nGenesis · This address only accepts one-click unsubscribe requests from your '
    + 'email program. To unsubscribe yourself, use the "Unsubscribe" link at the bottom of the email.\n',
  APPLIED: 'Genesis · Baja registrada. / Unsubscribed.\n',
  INVALID: 'Genesis · Enlace de baja no válido o caducado. / Invalid or expired unsubscribe link.\n',
  BAD_REQUEST: 'Genesis · Solicitud no válida. / Invalid request.\n',
  UNAVAILABLE: 'Genesis · Servicio no disponible, inténtalo más tarde. / Service unavailable, please try again later.\n',
});

const text = (status, body, extra = {}) => ({ status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...extra }, body });
const json = (status, body) => ({ status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** ¿El cuerpo es la orden de un clic de RFC 8058? Acepta x-www-form-urlencoded y multipart/form-data. */
export function isOneClickBody(contentType, bodyText) {
  const type = String(contentType || '').toLowerCase();
  const body = String(bodyText || '');
  if (type.startsWith('application/x-www-form-urlencoded') || type === '') {
    try {
      return new URLSearchParams(body.trim()).get('List-Unsubscribe') === 'One-Click';
    } catch {
      return false;
    }
  }
  if (type.startsWith('multipart/form-data')) {
    return /name="List-Unsubscribe"\r?\n(?:[^\r\n]+\r?\n)*\r?\nOne-Click\r?\n/.test(body);
  }
  return false;
}

async function callRpc(rpc, action, payload) {
  const { data, error } = await rpc(RPC, { p_action: action, p_payload: payload });
  if (error || !data || typeof data !== 'object') return null;
  return data;
}

// Respuesta pública de la página: solo lo que la página necesita mostrar.
function pageResult(data) {
  if (!data.ok) return { ok: false, code: ['TOKEN_EXPIRED', 'TOKEN_INVALID'].includes(data.code) ? data.code : 'TOKEN_INVALID' };
  const out = { ok: true, purpose: data.purpose, sender: data.sender, senderKind: data.senderKind };
  if ('alreadyApplied' in data) out.alreadyApplied = Boolean(data.alreadyApplied);
  if ('applied' in data) out.applied = Boolean(data.applied);
  return out;
}

/**
 * request: { method, url, contentType, bodyText } (el cuerpo ya leído con su límite). deps: { rpc }.
 * Devuelve { status, headers, body } (body en texto).
 */
export async function handleUnsubscribe(request, { rpc }) {
  const method = String(request.method || '').toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    return text(200, method === 'HEAD' ? '' : TEXT.GET, { 'Cache-Control': 'no-store' });
  }
  if (method !== 'POST') return text(405, TEXT.BAD_REQUEST, { Allow: 'GET, HEAD, POST' });
  if (request.bodyText === null || request.bodyText === undefined) return text(413, TEXT.BAD_REQUEST);
  const type = String(request.contentType || '').toLowerCase();

  // Página de la aplicación (JSON).
  if (type.startsWith('application/json')) {
    let body;
    try {
      body = JSON.parse(request.bodyText);
    } catch {
      return json(400, { ok: false, code: 'REQUEST_INVALID' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((k) => k !== 'action' && k !== 'token')
        || !['DESCRIBE', 'APPLY'].includes(body.action) || typeof body.token !== 'string') {
      return json(400, { ok: false, code: 'REQUEST_INVALID' });
    }
    if (!TOKEN_RE.test(body.token)) return json(200, { ok: false, code: 'TOKEN_INVALID' });
    const data = await callRpc(rpc, body.action, body.action === 'APPLY' ? { token: body.token, channel: 'PAGE' } : { token: body.token });
    if (!data) return json(503, { ok: false, code: 'UNAVAILABLE' });
    return json(200, pageResult(data));
  }

  // Un clic (RFC 8058): el token va en la URL; el cuerpo, fijo.
  let token;
  try {
    token = new URL(request.url).searchParams.get('t');
  } catch {
    token = null;
  }
  if (!isOneClickBody(type, request.bodyText)) return text(400, TEXT.BAD_REQUEST);
  if (!token || !TOKEN_RE.test(token)) return text(400, TEXT.INVALID);
  const data = await callRpc(rpc, 'APPLY', { token, channel: 'ONE_CLICK' });
  if (!data) return text(503, TEXT.UNAVAILABLE);
  if (!data.ok) return text(400, TEXT.INVALID);
  return text(200, TEXT.APPLIED);
}
