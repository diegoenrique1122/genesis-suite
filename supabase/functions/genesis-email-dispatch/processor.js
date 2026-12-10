// GENESIS OS — F8 (diciembre) · Procesador de correos (lógica pura; la función Edge solo la envuelve).
//
// Reclama envíos listos (public.genesis_email_worker CLAIM con arriendo), compone cada correo con el MISMO renderizador que la
// vista previa del Centro de mando (copia idéntica del motor), lo entrega al transporte y lo liquida (SETTLE). El servidor ya
// comprobó al reclamar cuenta, correo verificado, relación, licencia, estado de campaña, consentimiento, supresión, frecuencia y
// cuotas, y vuelve a comprobar el arriendo y el modo al liquidar. La llamada al proveedor queda fuera de toda transacción.
//
// Simulación por defecto: un elemento «sandbox» SIEMPRE va al adaptador de simulación (sin red), aunque el entorno pida live.
// Un elemento «live» sin transporte real autorizado se liquida como FAILED/LIVE_BLOCKED sin enviar. El transporte real solo
// existe si la guarda del entorno (emailTransport.resolveDeliveryMode, lista fijada en el código) lo permite.
//
// Respuesta: recuentos y códigos; nunca direcciones, nombres, contenido, tokens, identificadores ni claves.
import { EmailRenderError, emailLinks, renderEmail } from '../_shared/genesis-engine/utils/emailTemplates.js';
import { createLiveTransport, createSandboxTransport, LIVE_ALLOWED_PROJECT_REFS, resolveDeliveryMode }
  from '../_shared/genesis-engine/utils/emailTransport.js';

export const DEFAULT_BUDGET_MS = 25000;
export const MAX_ROUNDS = 5;
export const MAX_LIMIT = 50;
export const LIVE_PACING_MS = 600;
const WORKER = 'genesis_email_worker';
const PROBE_TOKEN = 'A'.repeat(43);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class ProcessorError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

// Cuerpo de la petición: {} o { limit: 1..50 }. Nada más.
export function parseDispatchRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new ProcessorError('EMAIL_DISPATCH_REQUEST_INVALID');
  if (Object.keys(body).some((key) => key !== 'limit')) throw new ProcessorError('EMAIL_DISPATCH_REQUEST_INVALID');
  if (body.limit === undefined) return { limit: null };
  if (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > MAX_LIMIT) throw new ProcessorError('EMAIL_DISPATCH_REQUEST_INVALID');
  return { limit: body.limit };
}

/**
 * Configuración desde el entorno. Falla cerrada (503) sin origen de la aplicación o con URL no válidas: ningún correo sale con
 * enlaces rotos. GENESIS_FUNCTIONS_PUBLIC_URL es opcional (por defecto SUPABASE_URL/functions/v1). El bucle local (http) solo se
 * admite en simulación.
 */
export function dispatchConfig(env = {}, { allowedRefs = LIVE_ALLOWED_PROJECT_REFS } = {}) {
  const delivery = resolveDeliveryMode(env, allowedRefs);
  const allowLoopback = delivery.mode === 'sandbox';
  const appOrigin = String(env.GENESIS_APP_ORIGIN || '').trim();
  if (!appOrigin) throw new ProcessorError('EMAIL_APP_ORIGIN_MISSING', 503);
  const base = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const functionsUrl = String(env.GENESIS_FUNCTIONS_PUBLIC_URL || '').trim() || (base ? `${base}/functions/v1` : '');
  try {
    emailLinks({ appOrigin, functionsUrl, token: PROBE_TOKEN, audience: 'ATHLETE', allowLoopback });
  } catch (error) {
    throw new ProcessorError(error instanceof EmailRenderError ? error.code : 'EMAIL_CONFIG_INVALID', 503);
  }
  return Object.freeze({ delivery, appOrigin, functionsUrl, allowLoopback, allowedRefs });
}

/** Transportes de una pasada: simulación siempre; real solo si la guarda lo permite (si no, null). */
export function dispatchTransports(config, env, fetchImpl) {
  return Object.freeze({
    sandbox: createSandboxTransport(),
    live: config.delivery.mode === 'live' ? createLiveTransport(env, fetchImpl, config.allowedRefs) : null,
  });
}

const codeOf = (value, fallback = 'UNKNOWN') => String(value || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 60) || fallback;
const count = (value) => (Number.isInteger(value) && value > 0 ? value : 0);

async function call(rpc, action, payload) {
  const { data, error } = await rpc(WORKER, { p_action: action, p_payload: payload });
  if (error) {
    const text = [error.message, error.details, error.hint].filter(Boolean).join(' ');
    throw new ProcessorError(codeOf(text.match(/GENESIS_[A-Z_]+/)?.[0], 'RPC_ERROR'), 502);
  }
  return data;
}

// Audiencia de los enlaces del pie: los correos de la plataforma van a coaches; el resto, a atletas.
const audienceOf = (purpose) => (purpose === 'OPERATIONAL' || purpose === 'ARTICLES_OFFERS' ? 'COACH' : 'ATHLETE');

/** Compone el mensaje de un elemento reclamado. Lanza EmailRenderError si algo no cuadra (plantilla, propósito, enlaces). */
export function composeMessage(item, config) {
  const links = emailLinks({ appOrigin: config.appOrigin, functionsUrl: config.functionsUrl, token: item.unsubscribe?.token ?? null,
    audience: audienceOf(item.purpose), allowLoopback: config.allowLoopback && item.mode === 'sandbox' });
  const rendered = renderEmail({ template: item.template, purpose: item.purpose, locale: item.locale, brand: item.brand,
    vars: item.vars ?? {}, content: item.content ?? null, links });
  return { sendId: item.send_id, to: item.to, subject: rendered.subject, html: rendered.html, text: rendered.text,
    headers: rendered.headers, fromName: rendered.fromName, template: item.template };
}

// Entrega de UN elemento → resultado para SETTLE (sin el send_id).
async function deliver(item, config, transports) {
  let message;
  try {
    message = composeMessage(item, config);
  } catch (error) {
    return { outcome: 'RENDER_FAILED', code: codeOf(error instanceof EmailRenderError ? error.code : 'RENDER_ERROR') };
  }
  let transport;
  if (item.mode === 'sandbox') transport = transports.sandbox;
  else if (item.mode === 'live' && transports.live) transport = transports.live;
  else return { outcome: 'FAILED', code: 'LIVE_BLOCKED', detail: { live_blocked: true } };
  try {
    return await transport.send(message);
  } catch {
    // El adaptador valida antes de cualquier red: si lanza, no se envió nada.
    return { outcome: 'FAILED', code: 'MESSAGE_INVALID' };
  }
}

/**
 * Una pasada: rondas de CLAIM → componer → transporte → SETTLE hasta vaciar lo listo, agotar el límite, MAX_ROUNDS o el
 * presupuesto. Lo reclamado en una ronda se termina siempre (si el proceso cae, el arriendo vence y el servidor lo recupera
 * con el mismo id de envío). Con cuota agotada en el proveedor, el resto de la ronda se liquida sin llamar a la red.
 */
export async function runEmailDispatch(
  { rpc, transports, clock = () => Date.now(), sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
    newLeaseId = () => crypto.randomUUID() },
  config,
  { limit = null, budgetMs = DEFAULT_BUDGET_MS } = {},
) {
  const started = clock();
  const outcomes = {};
  const summary = { ok: true, mode: config.delivery.mode, liveBlocked: config.delivery.liveBlocked,
    liveBlockedReason: config.delivery.reason, rounds: 0, claimed: 0, settled: 0, late: 0, lost: 0, settleErrors: 0,
    recovered: 0, deferred: 0, skipped: 0, stopped: null, outcomes };
  let remaining = limit;
  while (summary.rounds < MAX_ROUNDS && clock() - started < budgetMs && (remaining === null || remaining > 0)) {
    const leaseId = newLeaseId();
    if (!UUID_RE.test(leaseId)) throw new ProcessorError('EMAIL_DISPATCH_LEASE_INVALID', 500);
    const batch = await call(rpc, 'CLAIM', remaining === null ? { lease_id: leaseId } : { lease_id: leaseId, limit: remaining });
    summary.rounds += 1;
    summary.recovered += count(batch?.recovered);
    summary.deferred += count(batch?.deferred);
    summary.skipped += count(batch?.skipped);
    if (batch?.stopped) summary.stopped = codeOf(batch.stopped);
    const items = Array.isArray(batch?.items) ? batch.items : [];
    let providerStop = null;
    let paced = false;
    for (const item of items) {
      summary.claimed += 1;
      if (remaining !== null) remaining -= 1;
      let result;
      if (providerStop) {
        result = { outcome: 'QUOTA_PROVIDER', code: providerStop, detail: { transport: 'http' } };
      } else {
        if (paced && item.mode === 'live') await sleep(LIVE_PACING_MS);
        result = await deliver(item, config, transports);
        paced = paced || item.mode === 'live';
        if (result.stopBatch) providerStop = codeOf(result.code, 'QUOTA_PROVIDER');
      }
      outcomes[result.outcome] = (outcomes[result.outcome] ?? 0) + 1;
      const detail = { ...(result.detail ?? {}), ...(config.delivery.liveBlocked ? { live_blocked: true } : {}) };
      const settle = { send_id: item.send_id, outcome: result.outcome, detail };
      if (result.code) settle.code = codeOf(result.code);
      if (result.provider_message_id) settle.provider_message_id = result.provider_message_id;
      if (Number.isInteger(result.retry_after_seconds)) settle.retry_after_seconds = result.retry_after_seconds;
      try {
        const settled = await call(rpc, 'SETTLE', { lease_id: leaseId, result: settle });
        if (settled?.applied) summary.settled += 1;
        else summary.lost += 1;
        if (settled?.late) summary.late += 1;
      } catch {
        // Sin registro: el arriendo vence y el servidor lo recupera (reintento con el mismo id o «incierto»).
        summary.settleErrors += 1;
      }
    }
    if (providerStop) summary.stopped = `PROVIDER_${providerStop}`.slice(0, 60);
    if (!items.length || summary.stopped) break;
  }
  summary.elapsedMs = clock() - started;
  return summary;
}
