// GENESIS OS — F8 (diciembre) · Webhook de eventos del proveedor de correo (lógica pura; la función Edge solo la envuelve).
//
// 1. Falla cerrada sin secreto «whsec_…» configurado (503): nunca procesa eventos sin verificar.
// 2. Verifica la firma (formato Svix) sobre el cuerpo ORIGINAL tal como llegó, con ventana de ±5 minutos.
// 3. Solo entonces interpreta el JSON y entrega el evento a public.genesis_email_provider_event, que deduplica por id de evento
//    ANTES de tocar estados. El proveedor del evento lo decide la guarda del entorno (sandbox salvo envío real autorizado),
//    nunca el cuerpo: un evento simulado no puede tocar un envío real ni al revés.
// Nunca registra cuerpos, firmas ni direcciones; la respuesta lleva solo códigos.
import { providerEventFromWebhook, verifyWebhook, WEBHOOK_MAX_BODY_BYTES } from '../_shared/genesis-engine/utils/emailWebhook.js';
import { LIVE_ALLOWED_PROJECT_REFS, resolveDeliveryMode } from '../_shared/genesis-engine/utils/emailTransport.js';

const RPC = 'genesis_email_provider_event';
const json = (status, body) => ({ status, body });

/**
 * request: { method, headers: { get(name) }, bodyText } (bodyText null si excedió el límite).
 * deps: { env, rpc, nowSeconds?, cryptoImpl?, allowedRefs? }. Devuelve { status, body } (body: objeto JSON).
 */
export async function handleWebhook(request, { env = {}, rpc, nowSeconds = () => Math.floor(Date.now() / 1000),
  cryptoImpl = globalThis.crypto, allowedRefs = LIVE_ALLOWED_PROJECT_REFS }) {
  if (String(request.method || '').toUpperCase() !== 'POST') return json(405, { ok: false, code: 'METHOD_NOT_ALLOWED' });
  const secret = String(env.EMAIL_WEBHOOK_SECRET || '').trim();
  if (!secret) return json(503, { ok: false, code: 'WEBHOOK_NOT_CONFIGURED' });
  if (request.bodyText === null || request.bodyText === undefined) return json(413, { ok: false, code: 'PAYLOAD_TOO_LARGE' });
  if (new TextEncoder().encode(request.bodyText).length > WEBHOOK_MAX_BODY_BYTES) return json(413, { ok: false, code: 'PAYLOAD_TOO_LARGE' });

  const id = request.headers.get('svix-id');
  const verdict = await verifyWebhook({
    secret,
    id,
    timestamp: request.headers.get('svix-timestamp'),
    signature: request.headers.get('svix-signature'),
    body: request.bodyText,
    nowSeconds: nowSeconds(),
    cryptoImpl,
  });
  if (!verdict.ok) {
    if (verdict.code === 'SECRET_INVALID') return json(503, { ok: false, code: 'WEBHOOK_NOT_CONFIGURED' });
    return json(verdict.code === 'HEADERS_INVALID' ? 400 : 401, { ok: false, code: verdict.code });
  }

  let payload;
  try {
    payload = JSON.parse(request.bodyText);
  } catch {
    return json(400, { ok: false, code: 'PAYLOAD_INVALID' });
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json(400, { ok: false, code: 'PAYLOAD_INVALID' });

  const provider = resolveDeliveryMode(env, allowedRefs).mode === 'live' ? 'resend' : 'sandbox';
  const event = providerEventFromWebhook(payload, { provider, eventId: id });
  const { data, error } = await rpc(RPC, { p_payload: event });
  if (error) {
    const text = [error.message, error.details, error.hint].filter(Boolean).join(' ');
    // Un evento mal formado no mejora reintentando (400); cualquier otro fallo sí (500: el proveedor reintenta y la
    // deduplicación por id evita aplicarlo dos veces).
    if (/GENESIS_EMAIL_PROVIDER_EVENT_INVALID/.test(text)) return json(400, { ok: false, code: 'EVENT_INVALID' });
    return json(500, { ok: false, code: 'EVENT_NOT_RECORDED' });
  }
  return json(200, { ok: true, duplicate: Boolean(data?.duplicate), effect: typeof data?.effect === 'string' ? data.effect : null });
}
