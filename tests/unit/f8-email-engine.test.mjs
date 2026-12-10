// F8 (diciembre) · Motor de correos: renderizador (HTML + texto, ES/EN), guarda de envío real, adaptador HTTP (Resend) con un
// fetch simulado, firmas de webhooks (Svix), procesador de la cola con un servidor RPC simulado y manejadores de baja y
// webhook. Ninguna prueba sale a la red: fetch global queda sustituido por un espía que falla si alguien lo llama.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAMPAIGN_LIMITS, campaignContentError, EMAIL_TEMPLATES, EmailRenderError, emailLinks, emailPalette, escapeHtml, isHttpsUrl,
  normalizeCampaignContent, renderEmail,
} from '../../src/utils/emailTemplates.js';
import {
  createLiveTransport, createResendTransport, createSandboxTransport, formatFrom, LIVE_ALLOWED_PROJECT_REFS, mapResendResponse,
  projectRefFromUrl, RESEND_ENDPOINT, resolveDeliveryMode,
} from '../../src/utils/emailTransport.js';
import { providerEventFromWebhook, signWebhook, verifyWebhook, webhookSecretBytes } from '../../src/utils/emailWebhook.js';
import { THEME_PRESETS } from '../../src/utils/themePresets.js';
import { contrastRatio } from '../../src/utils/themeTokens.js';
import {
  composeMessage, dispatchConfig, dispatchTransports, MAX_ROUNDS, parseDispatchRequest, ProcessorError, runEmailDispatch,
} from '../../supabase/functions/genesis-email-dispatch/processor.js';
import { handleUnsubscribe, isOneClickBody } from '../../supabase/functions/genesis-email-unsubscribe/handler.js';
import { handleWebhook } from '../../supabase/functions/genesis-email-webhook/handler.js';
import { engineDiff } from '../../tools/engine-sync.mjs';

// ---------------------------------------------------------------------------------------------------------- red prohibida
const realFetch = globalThis.fetch;
let strayFetches = 0;
globalThis.fetch = async () => {
  strayFetches += 1;
  throw new Error('red prohibida en las pruebas unitarias de F8');
};
test.after(() => {
  globalThis.fetch = realFetch;
});

const TOKEN = 'Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
const REF = 'abcdefghijklmnopqrst';
const ORIGIN = 'https://app.genesis.example';
const FUNCTIONS = `https://${REF}.supabase.co/functions/v1`;
const SEND_A = '11111111-1111-4111-8111-111111111111';
const SEND_B = '22222222-2222-4222-8222-222222222222';
const ADDRESS = 'f8-unit@example.test';
const COACH_BRAND = Object.freeze({ kind: 'COACH', name: 'Marca F8', themeId: 'emerald', instagram: 'marca.f8' });
const PLATFORM_BRAND = Object.freeze({ kind: 'PLATFORM', name: 'Genesis', themeId: 'dark', instagram: null });
const links = (audience = 'ATHLETE', token = TOKEN) => emailLinks({ appOrigin: ORIGIN, functionsUrl: FUNCTIONS, token, audience });
const CAMPAIGN = Object.freeze({ subject: 'Nuevo bloque de técnica', preheader: 'Plazas abiertas', body: 'Primer párrafo.\nSegunda línea.\n\nOtro párrafo con <b>etiquetas</b> & símbolos.',
  cta_label: 'Reservar', cta_url: 'https://marca.example/reserva?utm=no' });

// --------------------------------------------------------------------------------------------------------------- plantillas
const FOLLOW_UP = ['PROGRAM_ACTIVATED', 'INACTIVITY_72H', 'MILESTONE_S4', 'MILESTONE_S8', 'MILESTONE_S10', 'BADGE_AWARDED'];

test('plantillas de seguimiento ES/EN: HTML + texto, marca del coach, baja de un clic y sin contenido activo', () => {
  for (const template of FOLLOW_UP) {
    for (const locale of ['es', 'en']) {
      const mail = renderEmail({ template, purpose: 'COACH_FOLLOW_UP', locale, brand: COACH_BRAND,
        vars: { first_name: 'Ana', badge_title: 'Constancia' }, links: links() });
      assert.ok(mail.subject.length > 0 && mail.html.startsWith('<!doctype html>') && mail.text.includes(mail.subject), `${template}/${locale}`);
      assert.match(mail.html, new RegExp(`<html lang="${locale}">`));
      assert.equal(mail.fromName, locale === 'es' ? 'Marca F8 vía Genesis' : 'Marca F8 via Genesis');
      assert.deepEqual(mail.headers, { 'List-Unsubscribe': `<${FUNCTIONS}/genesis-email-unsubscribe?t=${TOKEN}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
      assert.ok(mail.html.includes(`${ORIGIN}/correo/baja#t=${TOKEN}`) && mail.text.includes(`${ORIGIN}/correo/baja#t=${TOKEN}`));
      assert.ok(mail.text.includes(`${ORIGIN}/client`), 'preferencias del atleta');
      assert.ok(mail.html.includes('https://instagram.com/marca.f8'));
      assert.doesNotMatch(mail.html, /<script|<img|<form|<iframe|<link|<style|javascript:|\son[a-z]+\s*=|utm_|pixel/i);
      if (template === 'BADGE_AWARDED') assert.ok(mail.text.includes('Constancia'));
    }
  }
  const milestones = ['MILESTONE_S4', 'MILESTONE_S8', 'MILESTONE_S10'].map((template) => renderEmail({ template,
    purpose: 'COACH_FOLLOW_UP', locale: 'es', brand: COACH_BRAND, links: links() }).subject);
  assert.deepEqual(milestones, ['Marca F8: 4 semanas de programa', 'Marca F8: 8 semanas de programa', 'Marca F8: 10 semanas de programa']);
});

test('bienvenida del coach: operativa, de la plataforma, sin baja de un clic ni token', () => {
  for (const locale of ['es', 'en']) {
    const mail = renderEmail({ template: 'COACH_WELCOME', purpose: 'OPERATIONAL', locale, brand: PLATFORM_BRAND,
      vars: { first_name: 'Leo' }, links: links('COACH', null) });
    assert.deepEqual(mail.headers, {});
    assert.equal(mail.fromName, 'Genesis');
    assert.ok(mail.text.includes(`${ORIGIN}/coach/settings`));
    assert.doesNotMatch(mail.html + mail.text, /correo\/baja|genesis-email-unsubscribe|instagram\.com/);
  }
});

test('campaña: texto escapado, párrafos y saltos de línea, CTA HTTPS y propósito coherente con el remitente', () => {
  const coach = renderEmail({ template: 'CAMPAIGN', purpose: 'COACH_OFFERS', locale: 'es', brand: COACH_BRAND,
    content: CAMPAIGN, links: links() });
  assert.ok(coach.html.includes('Primer párrafo.<br>Segunda línea.'));
  assert.ok(coach.html.includes('&lt;b&gt;etiquetas&lt;/b&gt; &amp; símbolos.'));
  assert.ok(!coach.html.includes('<b>etiquetas'));
  assert.ok(coach.html.includes('href="https://marca.example/reserva?utm=no"'));
  assert.ok(coach.text.includes('Reservar: https://marca.example/reserva?utm=no'));
  assert.equal(coach.preheader, 'Plazas abiertas');
  const platform = renderEmail({ template: 'CAMPAIGN', purpose: 'ARTICLES_OFFERS', locale: 'en', brand: PLATFORM_BRAND,
    content: CAMPAIGN, links: links('COACH') });
  assert.ok(platform.text.includes('Genesis content, news and promotions'));
  const mismatch = [
    { template: 'CAMPAIGN', purpose: 'COACH_OFFERS', brand: PLATFORM_BRAND },
    { template: 'CAMPAIGN', purpose: 'ARTICLES_OFFERS', brand: COACH_BRAND },
    { template: 'CAMPAIGN', purpose: 'COACH_FOLLOW_UP', brand: COACH_BRAND },
    { template: 'INACTIVITY_72H', purpose: 'OPERATIONAL', brand: PLATFORM_BRAND },
    { template: 'COACH_WELCOME', purpose: 'OPERATIONAL', brand: COACH_BRAND },
    { template: 'COACH_WELCOME', purpose: 'COACH_FOLLOW_UP', brand: COACH_BRAND },
  ];
  for (const m of mismatch) {
    assert.throws(() => renderEmail({ ...m, locale: 'es', content: CAMPAIGN, links: links() }),
      (e) => e instanceof EmailRenderError && e.code === 'EMAIL_PURPOSE_MISMATCH', JSON.stringify(m));
  }
  assert.throws(() => renderEmail({ template: 'CAMPAIGN', purpose: 'COACH_OFFERS', locale: 'es', brand: COACH_BRAND,
    content: { ...CAMPAIGN, cta_url: 'javascript:alert(1)' }, links: links() }), (e) => e.code === 'EMAIL_CONTENT_INVALID');
  assert.throws(() => renderEmail({ template: 'INACTIVITY_72H', purpose: 'COACH_FOLLOW_UP', locale: 'es', brand: COACH_BRAND,
    links: links('ATHLETE', null) }), (e) => e.code === 'EMAIL_UNSUBSCRIBE_MISSING');
  assert.throws(() => renderEmail({ template: 'BADGE_AWARDED', purpose: 'COACH_FOLLOW_UP', locale: 'es', brand: COACH_BRAND,
    vars: {}, links: links() }), (e) => e.code === 'EMAIL_VARS_INVALID');
});

test('marca, nombre e insignia saneados: sin HTML, sin saltos de cabecera y con longitud acotada', () => {
  const mail = renderEmail({ template: 'BADGE_AWARDED', purpose: 'COACH_FOLLOW_UP', locale: 'es',
    brand: { ...COACH_BRAND, name: 'Marca <img src=x onerror=1>\r\nBcc: x@y.z', instagram: 'no válido!!' },
    vars: { first_name: '<script>alert(1)</script>', badge_title: `${'Muy larga '.repeat(20)}` }, links: links() });
  assert.doesNotMatch(mail.html, /<img src=x|<script>|Bcc: x@y\.z\r?\n/);
  assert.ok(!/[\r\n]/.test(mail.fromName));
  assert.ok(!mail.html.includes('instagram.com'), 'un usuario de Instagram no válido no se enlaza');
  assert.ok(mail.preheader.length <= 160);
  assert.equal(formatFrom('Marca "rara" <x> \\ vía', 'envios@genesis.example'), '"Marca rara x vía" <envios@genesis.example>');
});

test('sin promesas físicas ni prescripciones en ninguna plantilla del sistema', () => {
  const banned = /garantiz|kilos?\b|\bkg\b|adelgaz|quemar? grasa|pierde peso|perder peso|dieta milagro|diagn[oó]stic|prescri|dosis|guarantee|\blbs?\b|pounds|lose weight|burn fat|diagnos|prescri|dose/i;
  for (const template of EMAIL_TEMPLATES.filter((t) => t !== 'CAMPAIGN')) {
    for (const locale of ['es', 'en']) {
      const welcome = template === 'COACH_WELCOME';
      const mail = renderEmail({ template, purpose: welcome ? 'OPERATIONAL' : 'COACH_FOLLOW_UP', locale,
        brand: welcome ? PLATFORM_BRAND : COACH_BRAND, vars: { badge_title: 'Constancia' }, links: links(welcome ? 'COACH' : 'ATHLETE', welcome ? null : TOKEN) });
      assert.doesNotMatch(mail.text, banned, `${template}/${locale}`);
    }
  }
});

test('colores del correo: el acento de cada preajuste cumple AA sobre blanco', () => {
  for (const id of Object.keys(THEME_PRESETS)) {
    const palette = emailPalette(id);
    assert.ok(contrastRatio(palette.accent, '#ffffff') >= 4.5, `${id}: ${palette.accent}`);
    assert.ok(contrastRatio(palette.text, palette.card) >= 4.5 && contrastRatio(palette.muted, palette.card) >= 4.5);
  }
  assert.deepEqual(emailPalette('no-existe'), emailPalette('dark'));
});

test('enlaces del sistema: HTTPS, token solo en el fragmento de la página y en la URL de un clic; bucle local solo si se permite', () => {
  const l = links();
  assert.equal(l.unsubscribePage, `${ORIGIN}/correo/baja#t=${TOKEN}`);
  assert.equal(l.oneClick, `${FUNCTIONS}/genesis-email-unsubscribe?t=${TOKEN}`);
  assert.equal(links('COACH').preferences, `${ORIGIN}/coach/settings`);
  const local = { appOrigin: 'http://localhost:5173', functionsUrl: 'http://127.0.0.1:54551/functions/v1', token: TOKEN, audience: 'ATHLETE' };
  assert.throws(() => emailLinks(local), (e) => e.code === 'EMAIL_APP_ORIGIN_INVALID');
  assert.equal(emailLinks({ ...local, allowLoopback: true }).oneClick, `http://127.0.0.1:54551/functions/v1/genesis-email-unsubscribe?t=${TOKEN}`);
  for (const appOrigin of ['javascript:alert(1)', 'https://app.example/?next=x', 'https://user@app.example', 'http://app.example', '']) {
    assert.throws(() => emailLinks({ ...local, appOrigin, allowLoopback: true }), (e) => e.code === 'EMAIL_APP_ORIGIN_INVALID', appOrigin);
  }
  assert.throws(() => emailLinks({ appOrigin: ORIGIN, functionsUrl: 'http://kong:8000/functions/v1', token: TOKEN }),
    (e) => e.code === 'EMAIL_FUNCTIONS_URL_INVALID');
  assert.throws(() => emailLinks({ appOrigin: ORIGIN, functionsUrl: FUNCTIONS, token: 'corto' }), (e) => e.code === 'EMAIL_TOKEN_INVALID');
});

test('validación del contenido de campaña: límites, controles, CTA HTTPS y campos', () => {
  assert.equal(campaignContentError({ es: CAMPAIGN }, { complete: true }), null);
  assert.equal(campaignContentError({ es: { subject: 'Borrador' } }), null, 'un borrador incompleto se puede guardar');
  assert.equal(campaignContentError({ es: { subject: 'Borrador' } }, { complete: true }), 'es.body');
  assert.equal(campaignContentError({}, { complete: true }), 'empty');
  assert.equal(campaignContentError({ fr: CAMPAIGN }), 'locale');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, html: '<p>' } }), 'es.field');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, subject: 'x'.repeat(CAMPAIGN_LIMITS.subject + 1) } }), 'es.subject');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, subject: ' espacios ' } }), 'es.subject');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, preheader: 'a\tb' } }), 'es.preheader');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, body: 'a\u0007b' } }), 'es.body');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, body: 'x'.repeat(CAMPAIGN_LIMITS.body + 1) } }), 'es.body');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, cta_url: 'http://marca.example' } }), 'es.cta_url');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, cta_url: 'https://marca.example/a b' } }), 'es.cta_url');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, cta_url: 'https://user:pw@marca.example' } }), 'es.cta_url');
  assert.equal(campaignContentError({ en: { ...CAMPAIGN, cta_label: '' } }, { complete: true }), 'en.cta');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, subject: 1 } }), 'es.subject');
  assert.equal(campaignContentError({ es: { ...CAMPAIGN, subject: '😀'.repeat(CAMPAIGN_LIMITS.subject) } }), null, 'emojis cuentan como un carácter');
  assert.ok(isHttpsUrl('https://a.example:8443/ruta?x=1#y') && !isHttpsUrl('https://localhost/') && !isHttpsUrl('https://a.example/"x'));
  assert.deepEqual(normalizeCampaignContent({ es: { subject: '  Hola ', body: 'a\r\nb' }, en: { subject: '   ' } }),
    { es: { subject: 'Hola', body: 'a\nb' } });
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

// ------------------------------------------------------------------------------------------------- guarda y transporte
test('guarda de envío real: la lista del código está vacía; live pedido en local o en revisión sigue en simulación', () => {
  assert.equal(LIVE_ALLOWED_PROJECT_REFS.length, 0, 'este lote no autoriza ningún proyecto a enviar de verdad');
  assert.ok(Object.isFrozen(LIVE_ALLOWED_PROJECT_REFS));
  const live = { EMAIL_DELIVERY_MODE: 'live', EMAIL_PROVIDER_API_KEY: 're_falsa', EMAIL_FROM_ADDRESS: 'envios@genesis.example' };
  assert.deepEqual({ ...resolveDeliveryMode({}) }, { mode: 'sandbox', requested: 'sandbox', liveBlocked: false, reason: null });
  assert.equal(resolveDeliveryMode({ ...live, SUPABASE_URL: 'http://kong:8000' }).reason, 'LOCAL_OR_UNKNOWN_PROJECT');
  assert.equal(resolveDeliveryMode({ ...live, SUPABASE_URL: 'http://127.0.0.1:54551' }).reason, 'LOCAL_OR_UNKNOWN_PROJECT');
  const review = resolveDeliveryMode({ ...live, SUPABASE_URL: 'https://tmavvpogmyhecocmhrtz.supabase.co' });
  assert.deepEqual({ ...review }, { mode: 'sandbox', requested: 'live', liveBlocked: true, reason: 'PROJECT_NOT_AUTHORIZED' });
  assert.throws(() => createLiveTransport({ ...live, SUPABASE_URL: 'https://tmavvpogmyhecocmhrtz.supabase.co' }, async () => {
    throw new Error('no debe llamarse');
  }), /EMAIL_LIVE_BLOCKED/);
  // Solo con la lista ampliada (prueba) y todo configurado.
  const env = { ...live, SUPABASE_URL: `https://${REF}.supabase.co` };
  assert.equal(resolveDeliveryMode(env, [REF]).mode, 'live');
  assert.equal(resolveDeliveryMode({ ...env, EMAIL_PROVIDER_API_KEY: '' }, [REF]).reason, 'PROVIDER_KEY_MISSING');
  assert.equal(resolveDeliveryMode({ ...env, EMAIL_FROM_ADDRESS: 'no-es-correo' }, [REF]).reason, 'FROM_ADDRESS_MISSING');
  assert.equal(resolveDeliveryMode({ ...env, EMAIL_DELIVERY_MODE: 'LIVE ' }, [REF]).mode, 'live');
  assert.equal(projectRefFromUrl(`http://${REF}.supabase.co`), null);
  assert.equal(projectRefFromUrl(`https://${REF}.supabase.co.evil.example`), null);
});

test('simulación: sin red, registra tamaños y si lleva baja de un clic; rechaza mensajes incompletos', async () => {
  const sandbox = createSandboxTransport();
  const result = await sandbox.send({ sendId: SEND_A, to: ADDRESS, subject: 'Asunto', html: '<p>ñ</p>', text: 'ñ',
    headers: { 'List-Unsubscribe': '<https://x.example>' } });
  assert.deepEqual(result, { outcome: 'SANDBOX_LOGGED', detail: { transport: 'sandbox', html_bytes: 9, text_bytes: 2, list_unsubscribe: true } });
  await assert.rejects(() => sandbox.send({ sendId: 'x', to: ADDRESS, subject: '', html: '', text: '' }), /EMAIL_MESSAGE_INVALID/);
  await assert.rejects(() => sandbox.send({ sendId: SEND_A, to: 'sin-arroba', subject: '', html: '', text: '' }), /EMAIL_MESSAGE_INVALID/);
  assert.equal(strayFetches, 0);
});

test('respuestas del proveedor → resultado: aceptado, cuotas, límites, conflictos, errores definitivos e inciertos', () => {
  assert.deepEqual(mapResendResponse(200, { id: 'abc-123' }), { outcome: 'ACCEPTED', provider_message_id: 'abc-123', detail: { transport: 'http' } });
  assert.equal(mapResendResponse(200, {}).code, 'ACCEPTED_WITHOUT_ID');
  assert.equal(mapResendResponse(200, { id: 'con espacio' }).outcome, 'UNCERTAIN');
  assert.deepEqual(mapResendResponse(429, { name: 'daily_quota_exceeded' }),
    { outcome: 'QUOTA_PROVIDER', code: 'DAILY_QUOTA_EXCEEDED', stopBatch: true, detail: { transport: 'http' } });
  assert.equal(mapResendResponse(429, { name: 'monthly_quota_exceeded' }).code, 'MONTHLY_QUOTA_EXCEEDED');
  assert.deepEqual(mapResendResponse(429, { name: 'rate_limit_exceeded' }, '7'),
    { outcome: 'RETRY', code: 'RATE_LIMIT_EXCEEDED', retry_after_seconds: 7, detail: { transport: 'http' } });
  assert.equal(mapResendResponse(429, null, 'mañana').retry_after_seconds, 60);
  assert.equal(mapResendResponse(409, { name: 'concurrent_idempotent_requests' }).outcome, 'UNCERTAIN');
  assert.deepEqual(mapResendResponse(409, { name: 'invalid_idempotent_request' }),
    { outcome: 'IDEMPOTENCY_CONFLICT', code: 'INVALID_IDEMPOTENT_REQUEST', detail: { transport: 'http' } });
  assert.equal(mapResendResponse(401, {}).outcome, 'RETRY');
  assert.deepEqual(mapResendResponse(422, { name: 'validation_error' }), { outcome: 'FAILED', code: 'VALIDATION_ERROR', detail: { transport: 'http' } });
  assert.equal(mapResendResponse(400, {}).code, 'HTTP_400');
  assert.deepEqual(mapResendResponse(503, {}), { outcome: 'UNCERTAIN', code: 'HTTP_503', detail: { transport: 'http' } });
  assert.equal(mapResendResponse(302, {}).code, 'HTTP_UNEXPECTED');
});

function fakeFetch(responder) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return responder(calls.length, { url, init });
  };
  return { impl, calls };
}
const response = (status, payload, headers = {}) => ({ status, json: async () => payload, headers: { get: (name) => headers[name.toLowerCase()] ?? null } });

test('adaptador HTTP: Idempotency-Key = id de envío, remitente verificado con la marca, cabeceras de baja y etiquetas', async () => {
  const { impl, calls } = fakeFetch(() => response(200, { id: 'msg_1' }));
  const transport = createResendTransport({ apiKey: 're_falsa', fromAddress: 'envios@genesis.example', fetchImpl: impl });
  const mail = renderEmail({ template: 'INACTIVITY_72H', purpose: 'COACH_FOLLOW_UP', locale: 'es', brand: COACH_BRAND, links: links() });
  const message = { sendId: SEND_A, to: ADDRESS, subject: mail.subject, html: mail.html, text: mail.text, headers: mail.headers,
    fromName: mail.fromName, template: 'INACTIVITY_72H' };
  assert.equal((await transport.send(message)).outcome, 'ACCEPTED');
  await transport.send(message);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, RESEND_ENDPOINT);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Idempotency-Key'], SEND_A);
  assert.equal(calls[1].init.headers['Idempotency-Key'], SEND_A, 'el reintento usa el mismo id');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer re_falsa');
  assert.equal(calls[0].body.from, '"Marca F8 vía Genesis" <envios@genesis.example>');
  assert.deepEqual(calls[0].body.to, [ADDRESS]);
  assert.equal(calls[0].body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.deepEqual(calls[0].body.tags, [{ name: 'send_id', value: SEND_A }, { name: 'template', value: 'INACTIVITY_72H' }]);
  const down = createResendTransport({ apiKey: 'k', fromAddress: 'envios@genesis.example', fetchImpl: async () => { throw new Error('ECONNRESET'); } });
  assert.deepEqual(await down.send(message), { outcome: 'UNCERTAIN', code: 'NETWORK_ERROR', detail: { transport: 'http' } });
  const slow = createResendTransport({ apiKey: 'k', fromAddress: 'envios@genesis.example', timeoutMs: 20,
    fetchImpl: (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('abort')))) });
  assert.equal((await slow.send(message)).code, 'NETWORK_ERROR', 'tiempo agotado: incierto, se reconcilia con el mismo id');
  assert.throws(() => createResendTransport({ apiKey: 'k', fromAddress: 'envios@genesis.example', fetchImpl: impl, endpoint: 'https://otro.example' }),
    /EMAIL_PROVIDER_ENDPOINT_INVALID/);
  assert.throws(() => createResendTransport({ apiKey: '', fromAddress: 'envios@genesis.example', fetchImpl: impl }), /EMAIL_PROVIDER_KEY_MISSING/);
  assert.equal(strayFetches, 0);
});

// ------------------------------------------------------------------------------------------------------------- webhooks
const randomSecret = () => `whsec_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')}`;

test('firma Svix: verifica sobre el cuerpo original, rechaza manipulación, repetición fuera de plazo y secretos no válidos', async () => {
  const secret = randomSecret();
  const body = '{"type":"email.delivered","data":{"email_id":"msg_1"}}';
  const now = 1_765_000_000;
  const signature = await signWebhook({ secret, id: 'msg_evt_1', timestamp: String(now), body });
  assert.match(signature, /^v1,[A-Za-z0-9+/]+=*$/);
  const base = { secret, id: 'msg_evt_1', timestamp: String(now), signature, body, nowSeconds: now };
  assert.deepEqual(await verifyWebhook(base), { ok: true, code: null });
  assert.deepEqual(await verifyWebhook({ ...base, signature: `v1,AAAA ${signature}` }), { ok: true, code: null }, 'varias firmas');
  assert.equal((await verifyWebhook({ ...base, body: body.replace('delivered', 'bounced') })).code, 'SIGNATURE_INVALID');
  assert.equal((await verifyWebhook({ ...base, body: JSON.stringify(JSON.parse(body), null, 1) })).code, 'SIGNATURE_INVALID', 'reserializar rompe la firma');
  assert.equal((await verifyWebhook({ ...base, id: 'msg_evt_2' })).code, 'SIGNATURE_INVALID');
  assert.equal((await verifyWebhook({ ...base, nowSeconds: now + 301 })).code, 'TIMESTAMP_OUT_OF_RANGE');
  assert.equal((await verifyWebhook({ ...base, nowSeconds: now - 301 })).code, 'TIMESTAMP_OUT_OF_RANGE');
  assert.equal((await verifyWebhook({ ...base, secret: randomSecret() })).code, 'SIGNATURE_INVALID');
  assert.equal((await verifyWebhook({ ...base, secret: 'whsec_corto' })).code, 'SECRET_INVALID');
  assert.equal((await verifyWebhook({ ...base, secret: '' })).code, 'SECRET_INVALID');
  assert.equal((await verifyWebhook({ ...base, id: null })).code, 'HEADERS_INVALID');
  assert.equal((await verifyWebhook({ ...base, signature: 'v2,xxx' })).code, 'SIGNATURE_INVALID');
  assert.equal(webhookSecretBytes('whsec_!!!'), null);
});

test('evento del proveedor: el modo lo decide la guarda, nunca el cuerpo; id de envío desde las etiquetas', () => {
  const payload = { type: 'email.bounced', created_at: '2026-12-09T10:00:00.000Z',
    data: { email_id: 'msg_1', bounce: { type: 'Permanent' }, tags: [{ name: 'send_id', value: SEND_A }] }, provider: 'resend' };
  assert.deepEqual(providerEventFromWebhook(payload, { provider: 'sandbox', eventId: 'evt_1' }), { provider: 'sandbox', event_id: 'evt_1',
    type: 'email.bounced', provider_message_id: 'msg_1', send_id: SEND_A, bounce_type: 'permanent', occurred_at: '2026-12-09T10:00:00.000Z' });
  assert.equal(providerEventFromWebhook({ ...payload, data: { tags: { send_id: SEND_B } } }, { provider: 'sandbox', eventId: 'e' }).send_id, SEND_B);
  assert.equal(providerEventFromWebhook({ type: 'DROP TABLE;' }, { provider: 'sandbox', eventId: 'e' }).type, 'unknown');
  assert.equal(providerEventFromWebhook({ type: 'email.sent', data: { tags: [{ name: 'send_id', value: 'no-uuid' }] } },
    { provider: 'sandbox', eventId: 'e' }).send_id, null);
});

// ------------------------------------------------------------------------------------------------------------ procesador
const item = (overrides = {}) => ({ send_id: SEND_A, mode: 'sandbox', attempt: 1, template: 'INACTIVITY_72H', purpose: 'COACH_FOLLOW_UP',
  to: ADDRESS, locale: 'es', vars: { first_name: 'Ana' }, brand: COACH_BRAND, content: null, unsubscribe: { token: TOKEN }, ...overrides });
const batch = (items, extra = {}) => ({ ok: true, items, mode: 'sandbox', recovered: 0, deferred: 0, skipped: 0, stopped: null, ...extra });

// Servidor simulado del worker: lotes de CLAIM en orden; SETTLE responde aplicado (o lo que diga `settle`).
function fakeWorker(batches, { settle = (p) => ({ send_id: p.result.send_id, applied: true, status: 'sandbox_logged' }), settleError = false } = {}) {
  const calls = [];
  const queue = [...batches];
  const rpc = async (name, args) => {
    calls.push({ name, action: args.p_action, payload: structuredClone(args.p_payload) });
    if (name !== 'genesis_email_worker') return { data: null, error: { message: 'otra función' } };
    if (args.p_action === 'CLAIM') return { data: queue.shift() ?? batch([]), error: null };
    if (args.p_action === 'SETTLE') return settleError ? { data: null, error: { message: 'GENESIS_SIMULATED_DOWN' } } : { data: settle(args.p_payload), error: null };
    return { data: null, error: { message: 'GENESIS_EMAIL_WORKER_ACTION_INVALID' } };
  };
  return { rpc, calls, settles: () => calls.filter((c) => c.action === 'SETTLE').map((c) => c.payload) };
}
const SANDBOX_ENV = Object.freeze({ GENESIS_APP_ORIGIN: ORIGIN, SUPABASE_URL: `https://${REF}.supabase.co` });
let leaseSeq = 0;
const newLeaseId = () => `00000000-0000-4000-8000-${String(++leaseSeq).padStart(12, '0')}`;

test('petición y configuración del procesador: cuerpo mínimo; sin origen o con URL no válidas falla cerrado (503)', () => {
  assert.deepEqual(parseDispatchRequest({}), { limit: null });
  assert.deepEqual(parseDispatchRequest({ limit: 5 }), { limit: 5 });
  for (const bad of [null, [], { limit: 0 }, { limit: 51 }, { limit: '5' }, { other: 1 }]) {
    assert.throws(() => parseDispatchRequest(bad), (e) => e instanceof ProcessorError && e.code === 'EMAIL_DISPATCH_REQUEST_INVALID');
  }
  assert.throws(() => dispatchConfig({ SUPABASE_URL: `https://${REF}.supabase.co` }), (e) => e.code === 'EMAIL_APP_ORIGIN_MISSING' && e.status === 503);
  assert.throws(() => dispatchConfig({ ...SANDBOX_ENV, GENESIS_APP_ORIGIN: 'javascript:alert(1)' }), (e) => e.code === 'EMAIL_APP_ORIGIN_INVALID');
  assert.throws(() => dispatchConfig({ GENESIS_APP_ORIGIN: 'http://localhost:5173', SUPABASE_URL: 'http://kong:8000' }),
    (e) => e.code === 'EMAIL_FUNCTIONS_URL_INVALID', 'en local hace falta la URL pública de las funciones');
  const local = dispatchConfig({ GENESIS_APP_ORIGIN: 'http://localhost:5173', SUPABASE_URL: 'http://kong:8000',
    GENESIS_FUNCTIONS_PUBLIC_URL: 'http://127.0.0.1:54551/functions/v1', EMAIL_DELIVERY_MODE: 'live', EMAIL_PROVIDER_API_KEY: 're_falsa' });
  assert.equal(local.delivery.mode, 'sandbox');
  assert.equal(local.delivery.liveBlocked, true);
  assert.equal(local.allowLoopback, true);
  assert.equal(dispatchConfig(SANDBOX_ENV).functionsUrl, FUNCTIONS);
});

test('procesador en simulación con live pedido: todo SANDBOX_LOGGED, marcado live_blocked y CERO llamadas de red', async () => {
  const env = { ...SANDBOX_ENV, SUPABASE_URL: 'https://tmavvpogmyhecocmhrtz.supabase.co', EMAIL_DELIVERY_MODE: 'live',
    EMAIL_PROVIDER_API_KEY: 're_falsa', EMAIL_FROM_ADDRESS: 'envios@genesis.example' };
  const config = dispatchConfig(env);
  const spy = { calls: 0 };
  const transports = dispatchTransports(config, env, async () => { spy.calls += 1; throw new Error('no'); });
  assert.equal(transports.live, null);
  const server = fakeWorker([batch([item(), item({ send_id: SEND_B, template: 'COACH_WELCOME', purpose: 'OPERATIONAL', brand: PLATFORM_BRAND,
    unsubscribe: null })])]);
  const summary = await runEmailDispatch({ rpc: server.rpc, transports, newLeaseId }, config);
  assert.equal(spy.calls, 0);
  assert.equal(strayFetches, 0);
  assert.equal(summary.mode, 'sandbox');
  assert.equal(summary.liveBlocked, true);
  assert.equal(summary.liveBlockedReason, 'PROJECT_NOT_AUTHORIZED');
  assert.deepEqual(summary.outcomes, { SANDBOX_LOGGED: 2 });
  assert.equal(summary.claimed, 2);
  assert.equal(summary.settled, 2);
  const settles = server.settles();
  assert.deepEqual(settles.map((s) => s.result.outcome), ['SANDBOX_LOGGED', 'SANDBOX_LOGGED']);
  assert.ok(settles.every((s) => s.result.detail.live_blocked === true && s.result.detail.transport === 'sandbox'));
  assert.equal(settles[0].result.detail.list_unsubscribe, true);
  assert.equal(settles[1].result.detail.list_unsubscribe, false, 'lo operativo no lleva baja de un clic');
  const claims = server.calls.filter((c) => c.action === 'CLAIM');
  assert.equal(claims.length, 2, 'una segunda ronda vacía termina la pasada');
  assert.notEqual(claims[0].payload.lease_id, claims[1].payload.lease_id, 'un arriendo nuevo por ronda');
  assert.ok(settles.every((s) => s.lease_id === claims[0].payload.lease_id), 'se liquida con el arriendo de su ronda');
  const text = JSON.stringify(summary);
  assert.ok(!text.includes('@') && !text.includes(TOKEN) && !text.includes(SEND_A), 'la respuesta no lleva direcciones, tokens ni ids');
});

test('procesador: un elemento simulado nunca va a la red aunque haya transporte real; uno real sin transporte → LIVE_BLOCKED', async () => {
  const env = { ...SANDBOX_ENV, EMAIL_DELIVERY_MODE: 'live', EMAIL_PROVIDER_API_KEY: 're_falsa', EMAIL_FROM_ADDRESS: 'envios@genesis.example' };
  const liveConfig = dispatchConfig(env, { allowedRefs: [REF] });
  assert.equal(liveConfig.delivery.mode, 'live');
  const { impl, calls } = fakeFetch(() => response(200, { id: 'msg_live_1' }));
  const transports = dispatchTransports(liveConfig, env, impl);
  const server = fakeWorker([batch([item(), item({ send_id: SEND_B, mode: 'live' })])],
    { settle: (p) => ({ send_id: p.result.send_id, applied: true, status: p.result.outcome.toLowerCase() }) });
  const summary = await runEmailDispatch({ rpc: server.rpc, transports, newLeaseId, sleep: async () => {} }, liveConfig);
  assert.equal(calls.length, 1, 'solo el elemento real llama al proveedor');
  assert.equal(calls[0].init.headers['Idempotency-Key'], SEND_B);
  assert.deepEqual(summary.outcomes, { SANDBOX_LOGGED: 1, ACCEPTED: 1 });
  assert.equal(server.settles()[1].result.provider_message_id, 'msg_live_1');

  const sandboxConfig = dispatchConfig(SANDBOX_ENV);
  const blocked = fakeWorker([batch([item({ mode: 'live' })])]);
  const s2 = await runEmailDispatch({ rpc: blocked.rpc, transports: dispatchTransports(sandboxConfig, SANDBOX_ENV, impl), newLeaseId }, sandboxConfig);
  assert.deepEqual(s2.outcomes, { FAILED: 1 });
  assert.deepEqual(blocked.settles()[0].result, { send_id: SEND_A, outcome: 'FAILED', detail: { live_blocked: true }, code: 'LIVE_BLOCKED' });
  assert.equal(calls.length, 1);
});

test('procesador: cuota del proveedor agotada → el resto de la ronda se liquida sin red y se detiene', async () => {
  const env = { ...SANDBOX_ENV, EMAIL_DELIVERY_MODE: 'live', EMAIL_PROVIDER_API_KEY: 're_falsa', EMAIL_FROM_ADDRESS: 'envios@genesis.example' };
  const config = dispatchConfig(env, { allowedRefs: [REF] });
  const { impl, calls } = fakeFetch(() => response(429, { name: 'daily_quota_exceeded' }));
  const third = '33333333-3333-4333-8333-333333333333';
  const server = fakeWorker([batch([item({ mode: 'live' }), item({ mode: 'live', send_id: SEND_B }), item({ mode: 'live', send_id: third })]),
    batch([item({ mode: 'live', send_id: '44444444-4444-4444-8444-444444444444' })])]);
  const summary = await runEmailDispatch({ rpc: server.rpc, transports: dispatchTransports(config, env, impl), newLeaseId, sleep: async () => {} }, config);
  assert.equal(calls.length, 1);
  assert.deepEqual(server.settles().map((s) => [s.result.outcome, s.result.code]),
    [['QUOTA_PROVIDER', 'DAILY_QUOTA_EXCEEDED'], ['QUOTA_PROVIDER', 'DAILY_QUOTA_EXCEEDED'], ['QUOTA_PROVIDER', 'DAILY_QUOTA_EXCEEDED']]);
  assert.equal(summary.stopped, 'PROVIDER_DAILY_QUOTA_EXCEEDED');
  assert.equal(server.calls.filter((c) => c.action === 'CLAIM').length, 1, 'no reclama otra ronda');
});

test('procesador: reintento incierto con el MISMO id; plantilla rota → RENDER_FAILED; liquidación caída → la recupera el arriendo', async () => {
  const env = { ...SANDBOX_ENV, EMAIL_DELIVERY_MODE: 'live', EMAIL_PROVIDER_API_KEY: 're_falsa', EMAIL_FROM_ADDRESS: 'envios@genesis.example' };
  const config = dispatchConfig(env, { allowedRefs: [REF] });
  const { impl, calls } = fakeFetch((n) => (n === 1 ? response(503, {}) : response(200, { id: 'msg_ok' })));
  const server = fakeWorker([batch([item({ mode: 'live' })]), batch([item({ mode: 'live', attempt: 2 })])]);
  const summary = await runEmailDispatch({ rpc: server.rpc, transports: dispatchTransports(config, env, impl), newLeaseId, sleep: async () => {} }, config);
  assert.deepEqual(calls.map((c) => c.init.headers['Idempotency-Key']), [SEND_A, SEND_A]);
  assert.deepEqual(summary.outcomes, { UNCERTAIN: 1, ACCEPTED: 1 });
  assert.equal(server.settles()[0].result.code, 'HTTP_503');

  const sandboxConfig = dispatchConfig(SANDBOX_ENV);
  const transports = dispatchTransports(sandboxConfig, SANDBOX_ENV, impl);
  const broken = fakeWorker([batch([item({ template: 'NO_EXISTE' }), item({ send_id: SEND_B, purpose: 'OPERATIONAL' }),
    item({ send_id: '55555555-5555-4555-8555-555555555555', to: 'sin-arroba' })])]);
  const s2 = await runEmailDispatch({ rpc: broken.rpc, transports, newLeaseId }, sandboxConfig);
  assert.deepEqual(broken.settles().map((s) => [s.result.outcome, s.result.code]),
    [['RENDER_FAILED', 'EMAIL_TEMPLATE_UNKNOWN'], ['RENDER_FAILED', 'EMAIL_PURPOSE_MISMATCH'], ['FAILED', 'MESSAGE_INVALID']]);
  assert.equal(s2.claimed, 3);

  const down = fakeWorker([batch([item(), item({ send_id: SEND_B })])], { settleError: true });
  const s3 = await runEmailDispatch({ rpc: down.rpc, transports, newLeaseId }, sandboxConfig);
  assert.equal(s3.settleErrors, 2);
  assert.equal(s3.settled, 0);
  const lost = fakeWorker([batch([item()])], { settle: (p) => ({ send_id: p.result.send_id, applied: false, code: 'LEASE_LOST', status: 'queued' }) });
  assert.equal((await runEmailDispatch({ rpc: lost.rpc, transports, newLeaseId }, sandboxConfig)).lost, 1);
  assert.equal(calls.length, 2);
});

test('procesador: rondas acotadas, límite pedido, parada del servidor y presupuesto de tiempo', async () => {
  const config = dispatchConfig(SANDBOX_ENV);
  const transports = dispatchTransports(config, SANDBOX_ENV, null);
  const many = Array.from({ length: MAX_ROUNDS + 3 }, () => batch([item()]));
  const server = fakeWorker(many);
  const s1 = await runEmailDispatch({ rpc: server.rpc, transports, newLeaseId }, config);
  assert.equal(s1.rounds, MAX_ROUNDS);
  const limited = fakeWorker([batch([item(), item({ send_id: SEND_B })]), batch([item()])]);
  const s2 = await runEmailDispatch({ rpc: limited.rpc, transports, newLeaseId }, config, { limit: 2 });
  assert.equal(s2.claimed, 2);
  assert.equal(limited.calls.filter((c) => c.action === 'CLAIM')[0].payload.limit, 2);
  assert.equal(limited.calls.filter((c) => c.action === 'CLAIM').length, 1);
  const stopped = fakeWorker([batch([], { stopped: 'GLOBAL_PAUSE' }), batch([item()])]);
  const s3 = await runEmailDispatch({ rpc: stopped.rpc, transports, newLeaseId }, config);
  assert.equal(s3.stopped, 'GLOBAL_PAUSE');
  assert.equal(s3.claimed, 0);
  let now = 0;
  const slow = fakeWorker(Array.from({ length: 4 }, () => batch([item()])));
  const s4 = await runEmailDispatch({ rpc: slow.rpc, transports, newLeaseId, clock: () => (now += 10000) }, config, { budgetMs: 25000 });
  assert.ok(s4.rounds < 4);
  const failing = async () => ({ data: null, error: { message: 'GENESIS_EMAIL_WORKER_PAYLOAD_INVALID' } });
  await assert.rejects(() => runEmailDispatch({ rpc: failing, transports, newLeaseId }, config),
    (e) => e instanceof ProcessorError && e.code === 'GENESIS_EMAIL_WORKER_PAYLOAD_INVALID' && e.status === 502);
});

test('composición: enlaces de baja con el token del envío y preferencias según la audiencia', () => {
  const config = dispatchConfig(SANDBOX_ENV);
  const athlete = composeMessage(item(), config);
  assert.equal(athlete.headers['List-Unsubscribe'], `<${FUNCTIONS}/genesis-email-unsubscribe?t=${TOKEN}>`);
  assert.ok(athlete.text.includes(`${ORIGIN}/client`));
  const coach = composeMessage(item({ template: 'CAMPAIGN', purpose: 'ARTICLES_OFFERS', brand: PLATFORM_BRAND, content: CAMPAIGN }), config);
  assert.ok(coach.text.includes(`${ORIGIN}/coach/settings`));
  assert.equal(coach.fromName, 'Genesis');
});

// --------------------------------------------------------------------------------------------------------------- baja
function fakeUnsubscribeRpc(result = { ok: true, applied: true, purpose: 'COACH_OFFERS', sender: 'Marca F8', senderKind: 'COACH' }) {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, ...structuredClone(args) });
    return typeof result === 'function' ? result(args) : { data: result, error: null };
  };
  return { rpc, calls };
}
const oneClickUrl = `${FUNCTIONS}/genesis-email-unsubscribe?t=${TOKEN}`;

test('baja: GET no cambia nada, no repite el token y no redirige', async () => {
  const { rpc, calls } = fakeUnsubscribeRpc();
  for (const method of ['GET', 'HEAD']) {
    const r = await handleUnsubscribe({ method, url: oneClickUrl, contentType: null, bodyText: '' }, { rpc });
    assert.equal(r.status, 200);
    assert.ok(!r.body.includes(TOKEN) && !('Location' in r.headers));
  }
  assert.equal(calls.length, 0);
  assert.equal((await handleUnsubscribe({ method: 'PUT', url: oneClickUrl, bodyText: '' }, { rpc })).status, 405);
});

test('baja de un clic (RFC 8058): POST sin sesión con el cuerpo fijo; idempotente; exige el cuerpo y un token bien formado', async () => {
  const { rpc, calls } = fakeUnsubscribeRpc();
  const ok = await handleUnsubscribe({ method: 'POST', url: oneClickUrl, contentType: 'application/x-www-form-urlencoded',
    bodyText: 'List-Unsubscribe=One-Click' }, { rpc });
  assert.equal(ok.status, 200);
  assert.deepEqual(calls[0], { name: 'genesis_email_unsubscribe', p_action: 'APPLY', p_payload: { token: TOKEN, channel: 'ONE_CLICK' } });
  const multipart = '--b\r\nContent-Disposition: form-data; name="List-Unsubscribe"\r\n\r\nOne-Click\r\n--b--\r\n';
  assert.equal(isOneClickBody('multipart/form-data; boundary=b', multipart), true);
  assert.equal((await handleUnsubscribe({ method: 'POST', url: oneClickUrl, contentType: 'multipart/form-data; boundary=b', bodyText: multipart }, { rpc })).status, 200);
  const before = calls.length;
  assert.equal((await handleUnsubscribe({ method: 'POST', url: oneClickUrl, contentType: 'application/x-www-form-urlencoded', bodyText: '' }, { rpc })).status, 400);
  assert.equal((await handleUnsubscribe({ method: 'POST', url: oneClickUrl, contentType: 'text/plain', bodyText: 'List-Unsubscribe=One-Click' }, { rpc })).status, 400);
  assert.equal((await handleUnsubscribe({ method: 'POST', url: `${FUNCTIONS}/genesis-email-unsubscribe?t=corto`,
    contentType: 'application/x-www-form-urlencoded', bodyText: 'List-Unsubscribe=One-Click' }, { rpc })).status, 400);
  assert.equal((await handleUnsubscribe({ method: 'POST', url: oneClickUrl, contentType: 'application/x-www-form-urlencoded', bodyText: null }, { rpc })).status, 413);
  assert.equal(calls.length, before, 'nada de lo anterior llega a la base');
  const invalid = fakeUnsubscribeRpc({ ok: false, code: 'TOKEN_EXPIRED' });
  const r = await handleUnsubscribe({ method: 'POST', url: oneClickUrl, contentType: 'application/x-www-form-urlencoded',
    bodyText: 'List-Unsubscribe=One-Click' }, { rpc: invalid.rpc });
  assert.equal(r.status, 400);
  assert.ok(!r.body.includes(TOKEN));
  const down = fakeUnsubscribeRpc(() => ({ data: null, error: { message: 'x' } }));
  assert.equal((await handleUnsubscribe({ method: 'POST', url: oneClickUrl, contentType: 'application/x-www-form-urlencoded',
    bodyText: 'List-Unsubscribe=One-Click' }, { rpc: down.rpc })).status, 503);
});

test('página de baja (JSON): DESCRIBE sin canal ni cambios; APPLY por el canal PAGE; respuesta mínima', async () => {
  const describe = fakeUnsubscribeRpc({ ok: true, purpose: 'COACH_OFFERS', sender: 'Marca F8', senderKind: 'COACH', alreadyApplied: false,
    email: 'no-debe-salir@example.test' });
  const r1 = await handleUnsubscribe({ method: 'POST', url: `${FUNCTIONS}/genesis-email-unsubscribe`, contentType: 'application/json',
    bodyText: JSON.stringify({ action: 'DESCRIBE', token: TOKEN }) }, { rpc: describe.rpc });
  assert.equal(r1.status, 200);
  assert.deepEqual(JSON.parse(r1.body), { ok: true, purpose: 'COACH_OFFERS', sender: 'Marca F8', senderKind: 'COACH', alreadyApplied: false });
  assert.deepEqual(describe.calls[0].p_payload, { token: TOKEN });
  const apply = fakeUnsubscribeRpc();
  const r2 = await handleUnsubscribe({ method: 'POST', url: `${FUNCTIONS}/genesis-email-unsubscribe`, contentType: 'application/json; charset=utf-8',
    bodyText: JSON.stringify({ action: 'APPLY', token: TOKEN }) }, { rpc: apply.rpc });
  assert.deepEqual(JSON.parse(r2.body), { ok: true, purpose: 'COACH_OFFERS', sender: 'Marca F8', senderKind: 'COACH', applied: true });
  assert.deepEqual(apply.calls[0].p_payload, { token: TOKEN, channel: 'PAGE' });
  for (const body of ['{', JSON.stringify({ action: 'DELETE', token: TOKEN }), JSON.stringify({ action: 'APPLY', token: TOKEN, redirect: 'https://x.example' }), '[]']) {
    const r = await handleUnsubscribe({ method: 'POST', url: FUNCTIONS, contentType: 'application/json', bodyText: body }, { rpc: apply.rpc });
    assert.equal(r.status, 400, body);
  }
  const bad = await handleUnsubscribe({ method: 'POST', url: FUNCTIONS, contentType: 'application/json',
    bodyText: JSON.stringify({ action: 'APPLY', token: 'x' }) }, { rpc: apply.rpc });
  assert.deepEqual(JSON.parse(bad.body), { ok: false, code: 'TOKEN_INVALID' });
  assert.equal(apply.calls.length, 1);
  const weird = fakeUnsubscribeRpc({ ok: false, code: 'ALGO_INTERNO' });
  const r3 = await handleUnsubscribe({ method: 'POST', url: FUNCTIONS, contentType: 'application/json',
    bodyText: JSON.stringify({ action: 'DESCRIBE', token: TOKEN }) }, { rpc: weird.rpc });
  assert.deepEqual(JSON.parse(r3.body), { ok: false, code: 'TOKEN_INVALID' });
});

// ------------------------------------------------------------------------------------------------------------- webhook
const headersOf = (map) => ({ get: (name) => map[name.toLowerCase()] ?? null });
function fakeEventRpc(result = { ok: true, duplicate: false, effect: 'DELIVERED' }) {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, ...structuredClone(args) });
    return typeof result === 'function' ? result(args) : { data: result, error: null };
  };
  return { rpc, calls };
}

test('webhook: sin secreto 503; firma no válida 401; nada llega a la base sin verificar', async () => {
  const body = JSON.stringify({ type: 'email.delivered', data: { email_id: 'msg_1', tags: [{ name: 'send_id', value: SEND_A }] } });
  const { rpc, calls } = fakeEventRpc();
  const noSecret = await handleWebhook({ method: 'POST', headers: headersOf({}), bodyText: body }, { env: {}, rpc });
  assert.deepEqual([noSecret.status, noSecret.body.code], [503, 'WEBHOOK_NOT_CONFIGURED']);
  const secret = randomSecret();
  const now = 1_765_000_000;
  const forged = await handleWebhook({ method: 'POST', headers: headersOf({ 'svix-id': 'evt_1', 'svix-timestamp': String(now),
    'svix-signature': await signWebhook({ secret: randomSecret(), id: 'evt_1', timestamp: String(now), body }) }), bodyText: body },
  { env: { EMAIL_WEBHOOK_SECRET: secret }, rpc, nowSeconds: () => now });
  assert.deepEqual([forged.status, forged.body.code], [401, 'SIGNATURE_INVALID']);
  const missing = await handleWebhook({ method: 'POST', headers: headersOf({}), bodyText: body }, { env: { EMAIL_WEBHOOK_SECRET: secret }, rpc, nowSeconds: () => now });
  assert.equal(missing.status, 400);
  const stale = await handleWebhook({ method: 'POST', headers: headersOf({ 'svix-id': 'evt_1', 'svix-timestamp': String(now - 3600),
    'svix-signature': await signWebhook({ secret, id: 'evt_1', timestamp: String(now - 3600), body }) }), bodyText: body },
  { env: { EMAIL_WEBHOOK_SECRET: secret }, rpc, nowSeconds: () => now });
  assert.deepEqual([stale.status, stale.body.code], [401, 'TIMESTAMP_OUT_OF_RANGE']);
  assert.equal((await handleWebhook({ method: 'GET', headers: headersOf({}), bodyText: '' }, { env: { EMAIL_WEBHOOK_SECRET: secret }, rpc })).status, 405);
  assert.equal((await handleWebhook({ method: 'POST', headers: headersOf({}), bodyText: null }, { env: { EMAIL_WEBHOOK_SECRET: secret }, rpc })).status, 413);
  assert.equal(calls.length, 0);
});

test('webhook verificado: proveedor «sandbox» aunque se pida live en revisión; duplicados y errores del servidor', async () => {
  const secret = randomSecret();
  const now = 1_765_000_000;
  const body = JSON.stringify({ type: 'email.bounced', created_at: '2026-12-09T10:00:00Z',
    data: { email_id: 'msg_1', bounce: { type: 'Permanent' }, tags: [{ name: 'send_id', value: SEND_A }] } });
  const request = async (rpc, env = {}) => handleWebhook({ method: 'POST', headers: headersOf({ 'svix-id': 'evt_9', 'svix-timestamp': String(now),
    'svix-signature': await signWebhook({ secret, id: 'evt_9', timestamp: String(now), body }) }), bodyText: body },
  { env: { EMAIL_WEBHOOK_SECRET: secret, ...env }, rpc, nowSeconds: () => now });
  const first = fakeEventRpc({ ok: true, duplicate: false, effect: 'BOUNCED_SUPPRESSED' });
  const r1 = await request(first.rpc, { EMAIL_DELIVERY_MODE: 'live', EMAIL_PROVIDER_API_KEY: 're_falsa', EMAIL_FROM_ADDRESS: 'envios@genesis.example',
    SUPABASE_URL: 'https://tmavvpogmyhecocmhrtz.supabase.co' });
  assert.deepEqual(r1, { status: 200, body: { ok: true, duplicate: false, effect: 'BOUNCED_SUPPRESSED' } });
  assert.deepEqual(first.calls[0], { name: 'genesis_email_provider_event', p_payload: { provider: 'sandbox', event_id: 'evt_9',
    type: 'email.bounced', provider_message_id: 'msg_1', send_id: SEND_A, bounce_type: 'permanent', occurred_at: '2026-12-09T10:00:00Z' } });
  const dup = fakeEventRpc({ ok: true, duplicate: true });
  assert.deepEqual((await request(dup.rpc)).body, { ok: true, duplicate: true, effect: null });
  const invalid = fakeEventRpc(() => ({ data: null, error: { message: 'GENESIS_EMAIL_PROVIDER_EVENT_INVALID' } }));
  assert.equal((await request(invalid.rpc)).status, 400);
  const down = fakeEventRpc(() => ({ data: null, error: { message: 'connection reset' } }));
  assert.equal((await request(down.rpc)).status, 500, 'el proveedor reintenta; la deduplicación evita aplicarlo dos veces');
});

// ---------------------------------------------------------------------------------------------------- copia del motor
test('copia del motor: incluye los módulos de correo y es idéntica a src/', () => {
  const { files, problems } = engineDiff();
  assert.deepEqual(problems, []);
  for (const rel of ['utils/emailTemplates.js', 'utils/emailTransport.js', 'utils/emailWebhook.js', 'utils/themePresets.js',
    'utils/themeTokens.js', 'utils/instagramHandle.js']) {
    assert.ok(files.includes(rel), rel);
  }
  assert.equal(strayFetches, 0, 'ninguna prueba llamó a la red');
});
