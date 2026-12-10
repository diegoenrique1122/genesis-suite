// F7.2b · Sesión, salida e Instagram de marca: módulos puros (sin red ni navegador). Reloj y temporizadores falsos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SESSION_CHANGE, NEW_GENERATION, classifyAuthEvent, decodeSessionId, sessionIdentity, sessionScope } from '../../src/session/sessionEvents.js';
import {
  INACTIVITY_LIMITS_MS, INACTIVITY_WARNING_MS, HUMAN_ACTIVITY_EVENTS, RESUME_EVENTS, createInactivityController, inactivityLimitMs, inactivityPhase,
} from '../../src/session/inactivity.js';
import {
  ACTIVITY_KEY, KEEP_KEY, MESSAGE_KEY, SIGNOUT_KEY, SESSION_CHANNEL_NAME, createSessionChannel, createSessionRecords, createThrottle, parseSessionMessage,
} from '../../src/session/sessionChannel.js';
import { createSignOutOperation, isConfirmedSignOutError, signOutErrorSummary } from '../../src/session/signOutOperation.js';
import {
  INSTAGRAM_ERROR_COPY, brandInstagramFor, instagramErrorMessage, instagramProfileUrl, normalizeInstagramHandle,
} from '../../src/utils/instagramHandle.js';
import { drawPdfBrandFooter } from '../../src/utils/pdfBrandFooter.js';
import { fakeClock } from './support/fakeClock.mjs';

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const MIN = 60 * 1000;
const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.f`;
const session = (userId, sid = 'S1') => ({ user: { id: userId }, access_token: jwt({ sub: userId, session_id: sid }) });

// ------------------------------------------------------------------------------------------------ eventos de sesión
test('F7.2b.1 · sesión: session_id del JWT, identidad y seudónimo sin datos en claro', () => {
  assert.equal(decodeSessionId(jwt({ session_id: 'abc-123' })), 'abc-123');
  assert.equal(decodeSessionId('no-es-un-jwt'), null);
  assert.equal(decodeSessionId(jwt({ sub: 'u1' })), null);
  assert.equal(decodeSessionId(undefined), null);
  assert.deepEqual(sessionIdentity(session('u1', 'S1')), { userId: 'u1', sessionId: 'S1' });
  assert.equal(sessionIdentity(null), null);
  const a = sessionScope({ userId: 'u1-uuid', sessionId: 'S1' });
  assert.match(a, /^s[0-9a-z]{2,40}$/);
  assert.equal(a, sessionScope({ userId: 'u1-uuid', sessionId: 'S1' }), 'determinista');
  assert.notEqual(a, sessionScope({ userId: 'u1-uuid', sessionId: 'S2' }), 'otra sesión del mismo usuario');
  assert.notEqual(a, sessionScope({ userId: 'u2-uuid', sessionId: 'S1' }), 'otra cuenta');
  assert.ok(!a.includes('u1') && !a.includes('S1'));
});

test('F7.2b.1 · clasificación: reconfirmar, renovar, cerrar, cambiar de cuenta y nuevo inicio con el mismo usuario', () => {
  const current = { userId: 'u1', sessionId: 'S1' };
  const cases = [
    [undefined, 'INITIAL_SESSION', null, SESSION_CHANGE.EMPTY],
    [undefined, 'INITIAL_SESSION', session('u1'), SESSION_CHANGE.INITIAL],
    [null, 'SIGNED_IN', session('u1'), SESSION_CHANGE.SIGN_IN],
    [null, 'SIGNED_OUT', null, SESSION_CHANGE.NOOP],
    [current, 'SIGNED_IN', session('u1', 'S1'), SESSION_CHANGE.RECONFIRM],
    [current, 'INITIAL_SESSION', session('u1', 'S1'), SESSION_CHANGE.RECONFIRM],
    [current, 'TOKEN_REFRESHED', session('u1', 'S1'), SESSION_CHANGE.TOKEN_REFRESH],
    [current, 'USER_UPDATED', session('u1', 'S1'), SESSION_CHANGE.USER_UPDATED],
    [current, 'SIGNED_IN', session('u2', 'S7'), SESSION_CHANGE.ACCOUNT_SWITCH],
    [current, 'SIGNED_IN', session('u1', 'S2'), SESSION_CHANGE.NEW_SESSION_SAME_USER],
    [current, 'SIGNED_OUT', null, SESSION_CHANGE.SIGN_OUT],
    [current, 'TOKEN_REFRESHED', null, SESSION_CHANGE.SIGN_OUT],
  ];
  for (const [from, event, value, expected] of cases) assert.equal(classifyAuthEvent(from, event, value), expected, `${event} → ${expected}`);
  for (const change of [SESSION_CHANGE.RECONFIRM, SESSION_CHANGE.TOKEN_REFRESH, SESSION_CHANGE.USER_UPDATED, SESSION_CHANGE.NOOP]) {
    assert.equal(NEW_GENERATION.has(change), false, `${change} no abre generación`);
  }
});

// ------------------------------------------------------------------------------------------------ inactividad
test('F7.2b.2 · política: Super Admin 20 min siempre; coach y atleta 30 min salvo «Mantener conectado»', () => {
  assert.equal(INACTIVITY_LIMITS_MS.SUPER_ADMIN, 20 * MIN);
  assert.equal(INACTIVITY_LIMITS_MS.COACH, 30 * MIN);
  assert.equal(INACTIVITY_LIMITS_MS.ATHLETE, 30 * MIN);
  assert.equal(INACTIVITY_WARNING_MS, 60 * 1000);
  assert.equal(inactivityLimitMs({ role: 'SUPER_ADMIN' }), 20 * MIN);
  assert.equal(inactivityLimitMs({ role: 'SUPER_ADMIN', keepSignedIn: true }), 20 * MIN, 'ignora mantener conectado');
  assert.equal(inactivityLimitMs({ role: 'COACH' }), 30 * MIN);
  assert.equal(inactivityLimitMs({ role: 'ATHLETE', keepSignedIn: false }), 30 * MIN);
  assert.equal(inactivityLimitMs({ role: 'COACH', keepSignedIn: true }), null);
  assert.equal(inactivityLimitMs({ role: 'ATHLETE', keepSignedIn: true }), null);
  assert.equal(inactivityLimitMs({ role: null }), null);
  assert.equal(inactivityLimitMs({ role: 'COACH', limits: { COACH: 5000 } }), 5000, 'umbral inyectado en pruebas');
  assert.deepEqual(HUMAN_ACTIVITY_EVENTS, ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']);
  assert.deepEqual(RESUME_EVENTS, ['visibilitychange', 'focus', 'pageshow', 'online']);
  const t0 = 1000;
  assert.equal(inactivityPhase({ now: t0, lastActivity: t0, limitMs: 30 * MIN }).phase, 'active');
  assert.equal(inactivityPhase({ now: t0 + 29 * MIN - 1, lastActivity: t0, limitMs: 30 * MIN }).phase, 'active');
  assert.equal(inactivityPhase({ now: t0 + 29 * MIN, lastActivity: t0, limitMs: 30 * MIN }).phase, 'warning');
  assert.equal(inactivityPhase({ now: t0 + 30 * MIN, lastActivity: t0, limitMs: 30 * MIN }).phase, 'expired');
  assert.equal(inactivityPhase({ now: t0, lastActivity: t0, limitMs: null }).phase, 'off');
});

function controllerHarness(limitMs = 30 * MIN) {
  const clock = fakeClock();
  const changes = [];
  const activity = [];
  let expired = 0;
  const controller = createInactivityController({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    onChange: (change) => changes.push(change.phase), onActivity: (at) => activity.push(at), onExpire: () => { expired += 1; },
  });
  controller.start({ limitMs });
  return { clock, controller, changes, activity, expired: () => expired };
}

test('F7.2b.2 · aviso 60 s antes; «Seguir conectado» reinicia; la actividad durante el aviso no reinicia', () => {
  const { clock, controller, changes, expired } = controllerHarness();
  const t0 = clock.now();
  assert.equal(controller.state.phase, 'active');
  assert.equal(controller.state.deadline, t0 + 30 * MIN);
  clock.advance(29 * MIN);
  assert.equal(controller.state.phase, 'warning', 'el temporizador abre el aviso');
  assert.equal(controller.recordActivity(), false, 'mover el ratón con el aviso abierto no cuenta');
  assert.equal(controller.state.deadline, t0 + 30 * MIN);
  clock.advance(30 * 1000);
  assert.equal(controller.continueSession(), true);
  assert.equal(controller.state.phase, 'active');
  assert.equal(controller.state.deadline, clock.now() + 30 * MIN);
  assert.deepEqual(changes, ['active', 'warning', 'active']);
  assert.equal(expired(), 0);
});

test('F7.2b.2 · vencimiento: una sola vez; la actividad posterior no revive; renovar token o comprobar no reinician', () => {
  const { clock, controller, expired } = controllerHarness();
  const deadline = controller.state.deadline;
  clock.advance(10 * MIN);
  controller.check(); // p. ej., TOKEN_REFRESHED o una petición automática: solo comprueba
  assert.equal(controller.state.deadline, deadline);
  clock.advance(20 * MIN);
  assert.equal(controller.state.phase, 'expired');
  assert.equal(expired(), 1);
  assert.equal(controller.recordActivity(), false);
  assert.equal(controller.continueSession(), false);
  controller.check();
  assert.equal(expired(), 1, 'onExpire una sola vez');
});

test('F7.2b.2 · suspensión: al despertar, la comprobación vence sin reiniciar el plazo', () => {
  const { clock, controller, expired } = controllerHarness();
  clock.advance(5 * MIN);
  assert.equal(controller.recordActivity(), true);
  const lastActivity = controller.state.lastActivity;
  assert.equal(lastActivity, clock.now(), 'la actividad humana mueve la última marca (el temporizador se recalcula al dispararse)');
  clock.jump(40 * MIN); // equipo suspendido: ningún temporizador se dispara
  assert.equal(controller.state.phase, 'active', 'sin comprobar aún');
  assert.equal(controller.check(), 'expired', 'volver a la pestaña o despertar comprueba');
  assert.equal(controller.state.deadline, lastActivity + 30 * MIN, 'el plazo cuenta desde la última actividad, no desde la comprobación');
  assert.equal(controller.state.lastActivity, lastActivity);
  assert.equal(expired(), 1);
});

test('F7.2b.2 · actividad de otra pestaña: extiende el plazo; ignora marcas viejas, del futuro o posteriores al vencimiento', () => {
  const { clock, controller } = controllerHarness();
  const t0 = clock.now();
  clock.advance(10 * MIN);
  assert.equal(controller.applyRemoteActivity(clock.now() - MIN), true);
  assert.equal(controller.state.deadline, clock.now() - MIN + 30 * MIN);
  assert.equal(controller.applyRemoteActivity(t0), false, 'marca anterior a la última actividad');
  assert.equal(controller.applyRemoteActivity(clock.now() + 60 * 1000), false, 'marca del futuro');
  assert.equal(controller.applyRemoteActivity(Number.NaN), false);
  const { clock: c2, controller: k2, expired } = controllerHarness();
  const start = c2.now();
  c2.jump(45 * MIN);
  assert.equal(k2.applyRemoteActivity(start + 31 * MIN), false, 'actividad posterior al vencimiento no revive');
  k2.check();
  assert.equal(expired(), 1);
});

test('F7.2b.2 · reanudación tras recargar: el plazo continúa desde la última actividad guardada', () => {
  const clock = fakeClock();
  const controller = createInactivityController({ now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  const stored = clock.now() - 12 * MIN;
  controller.start({ limitMs: 30 * MIN, lastActivity: stored });
  assert.equal(controller.state.deadline, stored + 30 * MIN);
  controller.start({ limitMs: 30 * MIN, lastActivity: clock.now() + 5 * MIN });
  assert.equal(controller.state.deadline, clock.now() + 30 * MIN, 'marca del futuro: se toma ahora');
  controller.start({ limitMs: null });
  assert.equal(controller.state.phase, 'off', 'mantener conectado');
  assert.equal(clock.pending, 0);
});

// ------------------------------------------------------------------------------------------------ pestañas
test('F7.2b.2 · mensajes entre pestañas: forma estricta, sin tokens ni datos personales', () => {
  const scope = sessionScope({ userId: 'u1', sessionId: 'S1' });
  const valid = { v: 1, type: 'activity', scope, at: 123, nonce: 'abc' };
  assert.deepEqual(parseSessionMessage(valid), valid);
  assert.deepEqual(parseSessionMessage(JSON.stringify({ ...valid, type: 'signout', reason: 'inactivity' })), { ...valid, type: 'signout', reason: 'inactivity' });
  const extra = parseSessionMessage({ ...valid, access_token: 'secreto', email: 'x@y.z' });
  assert.deepEqual(Object.keys(extra).sort(), ['at', 'nonce', 'scope', 'type', 'v'], 'los campos extra no pasan');
  for (const bad of [null, 'no-json', { ...valid, v: 2 }, { ...valid, type: 'token' }, { ...valid, scope: 'u1@example.com' }, { ...valid, at: 'ayer' },
    { ...valid, reason: 'otro' }, { ...valid, nonce: 'x'.repeat(41) }]) {
    assert.equal(parseSessionMessage(bad), null, JSON.stringify(bad));
  }

  const sent = [];
  class FakeChannel {
    constructor(name) { this.name = name; FakeChannel.last = this; }
    postMessage(message) { sent.push(message); }
    close() { this.closed = true; }
  }
  const received = [];
  const channel = createSessionChannel({ onMessage: (message) => received.push(message), BroadcastChannelImpl: FakeChannel, storage: null, win: null });
  assert.equal(channel.transport, 'broadcast');
  assert.equal(FakeChannel.last.name, SESSION_CHANNEL_NAME);
  assert.equal(channel.post('signout', scope, 10, 'manual'), true);
  assert.deepEqual(Object.keys(sent[0]).sort(), ['at', 'nonce', 'reason', 'scope', 'type', 'v']);
  assert.equal(channel.post('activity', 'u1@example.com', 10), false, 'un seudónimo inválido no sale');
  FakeChannel.last.onmessage({ data: { ...valid, access_token: 'x' } });
  FakeChannel.last.onmessage({ data: 'basura' });
  assert.equal(received.length, 1);
  assert.equal(received[0].access_token, undefined);
  channel.close();
  assert.equal(FakeChannel.last.closed, true);

  // Alternativa con almacenamiento: el mensaje se escribe y se borra en el acto; las demás pestañas lo reciben por `storage`.
  const writes = [];
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { writes.push([k, v]); store.set(k, v); }, removeItem: (k) => store.delete(k) };
  const listeners = {};
  const win = { addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: (type) => { delete listeners[type]; } };
  const fallback = createSessionChannel({ onMessage: (message) => received.push(message), BroadcastChannelImpl: null, storage, win });
  assert.equal(fallback.transport, 'storage');
  assert.equal(fallback.post('activity', scope, 20), true);
  assert.equal(writes[0][0], MESSAGE_KEY);
  assert.equal(store.has(MESSAGE_KEY), false, 'mensaje efímero');
  listeners.storage({ key: MESSAGE_KEY, newValue: JSON.stringify(valid) });
  listeners.storage({ key: 'otra-clave', newValue: JSON.stringify(valid) });
  assert.equal(received.length, 2);
  fallback.close();
  assert.equal(listeners.storage, undefined);
});

test('F7.2b.2 · limitador de frecuencia: primero al instante, después como mucho cada 15 s con el último valor', () => {
  const clock = fakeClock(0);
  const sent = [];
  const throttle = createThrottle((value) => sent.push([clock.now(), value]), { now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  throttle.push('a');
  clock.advance(1000); throttle.push('b');
  clock.advance(1000); throttle.push('c');
  assert.deepEqual(sent, [[0, 'a']]);
  clock.advance(20 * 1000);
  assert.deepEqual(sent, [[0, 'a'], [15000, 'c']]);
  clock.advance(60 * 1000); throttle.push('d');
  assert.deepEqual(sent.at(-1), [clock.now(), 'd']);
  throttle.push('e'); throttle.cancel();
  clock.advance(60 * 1000);
  assert.equal(sent.at(-1)[1], 'd', 'cancelado al salir');
});

test('F7.2b.2 · registros ligados a la sesión: otra sesión o cuenta no los hereda', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const records = createSessionRecords(storage);
  const a = sessionScope({ userId: 'u1', sessionId: 'S1' });
  const b = sessionScope({ userId: 'u1', sessionId: 'S2' });
  records.writeActivity(a, 100);
  records.writeActivity(a, 50);
  assert.equal(records.activityFor(a), 100, 'monótono');
  assert.equal(records.activityFor(b), null);
  records.writeKeep(a, true);
  assert.equal(records.keepFor(a), true);
  assert.equal(records.keepFor(b), false);
  records.writePendingSignOut(a, 'inactivity', 200);
  assert.deepEqual(records.pendingSignOutFor(a), { reason: 'inactivity', at: 200 });
  assert.equal(records.pendingSignOutFor(b), null);
  records.clearOtherSessions(a);
  assert.equal(records.activityFor(a), 100, 'los de esta sesión se conservan');
  records.clearOtherSessions(b);
  assert.equal(store.has(ACTIVITY_KEY) || store.has(KEEP_KEY) || store.has(SIGNOUT_KEY), false, 'los de otra sesión se borran');
  records.writeKeep(a, true);
  records.writeKeep(a, false);
  assert.equal(store.has(KEEP_KEY), false);
  records.writeActivity(b, 1);
  records.clearSession();
  assert.equal(store.size, 0);
  store.set(ACTIVITY_KEY, '{malformado');
  assert.equal(records.activityFor(a), null);
  for (const value of store.values()) assert.doesNotMatch(String(value), /u1|S1|S2|token/);
});

// ------------------------------------------------------------------------------------------------ salida
function fakeAuthClient({ admin = [{ error: null }], session: initial = { access_token: 'jwt-actual' } } = {}) {
  const calls = { getSession: 0, admin: [], local: [] };
  let current = initial;
  const results = [...admin];
  const client = {
    auth: {
      async getSession() { calls.getSession += 1; return { data: { session: current }, error: null }; },
      admin: {
        async signOut(token, scope) {
          calls.admin.push([token, scope]);
          await new Promise((resolve) => setTimeout(resolve, 5));
          const next = results.length > 1 ? results.shift() : results[0];
          if (next instanceof Error) throw next;
          return { data: null, ...next };
        },
      },
      async signOut(options) { calls.local.push(options?.scope); current = null; return { error: null }; },
    },
  };
  return { client, calls };
}
const apiError = (status, message = 'fallo') => Object.assign(new Error(message), { name: 'AuthApiError', status });

test('F7.2b.3 · salida única: doble clic y llamadas simultáneas comparten una sola revocación de ESTA sesión', async () => {
  const { client, calls } = fakeAuthClient();
  const signOut = createSignOutOperation(client);
  const [first, second, third] = await Promise.all([signOut(), signOut(), signOut()]);
  assert.deepEqual(first, { ok: true, error: null });
  assert.equal(first, second);
  assert.equal(second, third);
  assert.equal(calls.getSession, 1);
  assert.deepEqual(calls.admin, [['jwt-actual', 'local']], 'solo la sesión actual: los demás dispositivos se conservan');
  assert.deepEqual(calls.local, ['local'], 'retira la sesión local con alcance local');
});

test('F7.2b.3 · si el cierre remoto falla, la sesión local se conserva para reintentar; 401/403/404 cuentan como cerrada', async () => {
  const failing = fakeAuthClient({ admin: [{ error: apiError(500, 'Internal') }, { error: null }] });
  const signOut = createSignOutOperation(failing.client);
  const failed = await signOut();
  assert.equal(failed.ok, false);
  assert.equal(failed.error.status, 500);
  assert.deepEqual(failing.calls.local, [], 'sin confirmación no se toca la sesión local');
  const retried = await signOut();
  assert.equal(retried.ok, true, 'el reintento vuelve a ejecutar la operación');
  assert.deepEqual(failing.calls.local, ['local']);

  const network = fakeAuthClient({ admin: [{ error: Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 }) }] });
  assert.equal((await createSignOutOperation(network.client)()).ok, false);
  const thrown = fakeAuthClient({ admin: [new TypeError('red caída')] });
  assert.equal((await createSignOutOperation(thrown.client)()).ok, false);

  for (const status of [401, 403, 404]) {
    const gone = fakeAuthClient({ admin: [{ error: apiError(status, 'session_not_found') }] });
    assert.equal((await createSignOutOperation(gone.client)()).ok, true, `${status}`);
    assert.deepEqual(gone.calls.local, ['local']);
  }
  const none = fakeAuthClient({ session: null });
  assert.equal((await createSignOutOperation(none.client)()).ok, true);
  assert.deepEqual(none.calls.admin, [], 'sin sesión no hay revocación remota');
  assert.equal(isConfirmedSignOutError({ name: 'AuthSessionMissingError' }), true);
  assert.equal(isConfirmedSignOutError(apiError(500)), false);
  assert.equal(signOutErrorSummary(apiError(503, 'Service unavailable')), 'Service unavailable (503)');
  assert.equal(signOutErrorSummary(null), '');
});

test('F7.2b.3 · la app no llama signOut directamente fuera del módulo de sesión', () => {
  const files = ['src/App.jsx', 'src/pages/CoachDashboard.jsx', 'src/pages/SuperAdminDashboard.jsx', 'src/pages/ClientDashboard.jsx',
    'src/pages/ClientOnboarding.jsx', 'src/pages/Login.jsx', 'src/contexts/ThemeContext.jsx', 'src/contexts/LocaleContext.jsx'];
  for (const path of files) assert.doesNotMatch(source(path), /auth\.signOut\(/, path);
  for (const path of ['src/pages/CoachDashboard.jsx', 'src/pages/SuperAdminDashboard.jsx', 'src/pages/ClientDashboard.jsx', 'src/pages/ClientOnboarding.jsx', 'src/App.jsx']) {
    assert.match(source(path), /<SignOutButton\b/, `${path}: salida visible con la operación única`);
  }
  assert.match(source('src/pages/ClientDashboard.jsx'), /void requestSignOut\('manual'\)/, 'perfil de atleta ausente: misma operación');
  const store = source('src/session/sessionStore.js');
  assert.match(store, /removeAllChannels/, 'suscripciones en tiempo real retiradas al salir');
  assert.match(source('src/App.jsx'), /<Fragment key=\{session\.generation\}>/, 'contenido protegido montado por generación');
});

// ------------------------------------------------------------------------------------------------ Instagram
test('F7.2b.4 · Instagram: normalización y validación centralizadas', () => {
  const ok = (input, value) => assert.deepEqual(normalizeInstagramHandle(input), { ok: true, value, error: null }, JSON.stringify(input));
  const bad = (input, error) => assert.deepEqual(normalizeInstagramHandle(input), { ok: false, value: null, error }, JSON.stringify(input));
  ok(null, null); ok(undefined, null); ok('', null); ok('   ', null);
  ok('genesis', 'genesis'); ok('  @genesis.os_  ', 'genesis.os_'); ok('A1._b', 'A1._b'); ok('x', 'x'); ok('a'.repeat(30), 'a'.repeat(30));
  bad('@', 'empty');
  bad('@@genesis', 'double-at');
  bad('https://instagram.com/genesis', 'url');
  bad('instagram.com/genesis', 'url');
  bad('www.instagram.com', 'url');
  bad('instagram.com', 'url');
  bad('javascript:alert(1)', 'url');
  bad('genesis/posts', 'url');
  bad('genesis?utm=1', 'params');
  bad('genesis#top', 'params');
  bad('gen esis', 'spaces');
  bad('a'.repeat(31), 'length');
  bad('génesis', 'chars');
  bad('gen-esis', 'chars');
  bad('gen..esis', 'dots');
  bad('.genesis', 'dot-edge');
  bad('genesis.', 'dot-edge');
  bad(42, 'chars');
  assert.equal(instagramProfileUrl('@genesis.os'), 'https://instagram.com/genesis.os');
  assert.equal(instagramProfileUrl('https://evil.example/genesis'), null);
  assert.equal(instagramProfileUrl(''), null);
  for (const locale of ['es', 'en']) {
    for (const code of ['empty', 'double-at', 'url', 'params', 'spaces', 'length', 'chars', 'dots', 'dot-edge']) {
      assert.ok(INSTAGRAM_ERROR_COPY[locale][code], `${locale}.${code}`);
    }
  }
  assert.equal(instagramErrorMessage(null), '');
  assert.equal(instagramErrorMessage('spaces', 'en'), 'The username cannot contain spaces.');
});

test('F7.2b.4 · Instagram visible solo para la marca Élite del coach asignado (cero peticiones: usa la marca cargada)', () => {
  const theme = { eliteBrand: true, brandCoachId: 'c1', brandInstagram: 'genesis' };
  assert.equal(brandInstagramFor({ theme, athleteCoachId: 'c1' }), 'genesis');
  assert.equal(brandInstagramFor({ theme, athleteCoachId: 'c2' }), null, 'reasignado a otro coach');
  assert.equal(brandInstagramFor({ theme: { ...theme, eliteBrand: false }, athleteCoachId: 'c1' }), null, 'no Élite (downgrade)');
  assert.equal(brandInstagramFor({ theme: { ...theme, brandInstagram: 'mal..dato' }, athleteCoachId: 'c1' }), null, 'inválido');
  assert.equal(brandInstagramFor({ theme: { ...theme, brandInstagram: null }, athleteCoachId: 'c1' }), null);
  assert.equal(brandInstagramFor({ theme, athleteCoachId: null }), null);
  assert.equal(brandInstagramFor({ theme: null, athleteCoachId: 'c1' }), null);

  const shell = source('src/components/layout/GenesisAppShell.jsx');
  assert.match(shell, /target="_blank"\s+rel="noopener noreferrer"/);
  assert.match(shell, /instagramProfileUrl\(brandInstagram\)/);
  // Aceptación visual: el @usuario va en su propio elemento, que se recorta con «…» (text-overflow no actúa en un contenedor flex).
  assert.match(shell, /<span className="genesis-app-shell__brand-instagram-text">@\{brandInstagram\}<\/span>/);
  const css = source('src/index.css');
  assert.match(css, /\.genesis-app-shell__brand-instagram-text \{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/);
  assert.doesNotMatch(css, /\.genesis-app-shell__brand-instagram \{[^}]*text-overflow/, 'sin text-overflow en el enlace flex');
  const theming = source('src/contexts/ThemeContext.jsx');
  assert.match(theming, /watermarkText: eliteBrand \? '' :/, 'el handle Élite ya no es texto de fondo');
  assert.match(theming, /super_admin_settings'\)\.select\('watermark_url, watermark_opacity, watermark_size, instagram_handle'\)/, 'el Instagram global de Super Admin sigue separado');
  const settings = source('src/pages/CoachSettings.jsx');
  assert.doesNotMatch(settings, /instagramHandle/, 'sin el campo antiguo «Firma Digital»');
  assert.match(settings, /watermark_size: Number\(watermarkSize\),\s*\}\)\.eq\('id', coach\.id\)/, 'el formulario de marca ya no escribe el Instagram');
  assert.match(settings, /<CoachShortcutSettings>\s*<BrandInstagramSettings/);
  const editor = source('src/components/BrandInstagramSettings.jsx');
  assert.match(editor, /\.update\(\{ instagram_handle: result\.value \}\)/, 'guarda el valor normalizado (o null)');
  assert.match(editor, /WHITE_LABEL_ELITE_REQUIRED/, 'protección de escritura de F6');
  assert.match(editor, /rel="noopener noreferrer"/);
});

test('F7.2b.4 · pie de marca en el PDF: todas las páginas, sin añadir páginas; nada si no hay usuario válido', () => {
  const calls = [];
  const doc = {
    pages: 3,
    current: 3,
    getNumberOfPages() { return this.pages; },
    internal: { pageSize: { getHeight: () => 210 } },
    setPage(page) { this.current = page; calls.push(['page', page]); },
    setFontSize() {},
    setTextColor() {},
    textWithLink(text, x, y, options) { calls.push(['link', this.current, text, x, y, options.url]); },
    addPage() { throw new Error('no debe añadir páginas'); },
  };
  assert.equal(drawPdfBrandFooter(doc, { instagram: '@genesis.os' }), true);
  const links = calls.filter((call) => call[0] === 'link');
  assert.deepEqual(links.map((call) => call[1]), [1, 2, 3]);
  assert.ok(links.every((call) => call[2] === 'Instagram: @genesis.os' && call[5] === 'https://instagram.com/genesis.os' && call[4] === 205));
  assert.equal(doc.current, 3, 'termina en la última página');
  calls.length = 0;
  assert.equal(drawPdfBrandFooter(doc, { instagram: null }), false);
  assert.equal(drawPdfBrandFooter(doc, { instagram: 'https://instagram.com/x' }), false);
  assert.equal(drawPdfBrandFooter(doc), false);
  assert.equal(calls.length, 0);

  for (const path of ['src/components/AthleteHistoryAnalytics.jsx', 'src/utils/legacyNutritionExport.js', 'src/pages/ClientProfile.jsx', 'src/pages/ElArquitecto.jsx']) {
    const text = source(path);
    assert.match(text, /drawPdfBrandFooter\(doc, \{ instagram: brandInstagram \}\);\s*doc\.save\(/, `${path}: pie antes de guardar`);
  }
  for (const path of ['src/pages/ClientProfile.jsx', 'src/pages/ElArquitecto.jsx']) {
    assert.match(source(path), /brandInstagramFor\(\{ theme, athleteCoachId: athlete\?\.coach_id \}\)/, `${path}: dato de la pantalla que ya lo conoce`);
  }
});
