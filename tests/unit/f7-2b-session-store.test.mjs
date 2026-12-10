// F7.2b · Almacén de sesión: escenario completo con un cliente de Supabase falso, reloj inyectado y dos «pestañas» simuladas
// por el evento `storage`. Las pruebas de este archivo se ejecutan en orden y comparten el almacén (se inicia una vez).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeClock } from './support/fakeClock.mjs';
import { ACTIVITY_KEY, KEEP_KEY, MESSAGE_KEY, SIGNOUT_KEY } from '../../src/session/sessionChannel.js';
import { sessionScope } from '../../src/session/sessionEvents.js';
import {
  REMOTE_SIGNOUT_TIMEOUT_MS, acknowledgeSignOutNotice, continueSession, initSessionStore, requestSignOut, retrySignOut, sessionStore,
  setPendingKeepSignedIn, whenIdentityReady,
} from '../../src/session/sessionStore.js';

const MIN = 60 * 1000;
const clock = fakeClock();
const state = () => sessionStore.getState();
const settle = async (rounds = 6) => { for (let index = 0; index < rounds; index += 1) await new Promise((resolve) => setTimeout(resolve, 0)); };
const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.f`;
const authSession = (userId, sid) => ({ user: { id: userId }, access_token: jwt({ sub: userId, session_id: sid, n: Math.random() }) });
const apiError = (status) => Object.assign(new Error(`fallo ${status}`), { name: 'AuthApiError', status });

// --- almacenamiento y ventana falsos
const store = new Map();
const writes = [];
const storage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => { writes.push([key, String(value)]); store.set(key, String(value)); },
  removeItem: (key) => { store.delete(key); },
};
const handlers = { win: new Map(), doc: new Map() };
const listen = (bucket) => (type, handler) => { if (!bucket.has(type)) bucket.set(type, []); bucket.get(type).push(handler); };
const win = { localStorage: storage, addEventListener: listen(handlers.win), removeEventListener() {}, setInterval: () => 0 };
const doc = { addEventListener: listen(handlers.doc) };
const fire = (target, type, event = {}) => { for (const handler of handlers[target].get(type) ?? []) handler({ type, isTrusted: true, ...event }); };
const fromOtherTab = (message) => fire('win', 'storage', { key: MESSAGE_KEY, newValue: JSON.stringify({ v: 1, nonce: 'otra', ...message }) });

// --- Supabase falso
const rows = {
  users_master: {
    u_coach: { id: 'u_coach', role: 'COACH', account_status: 'ACTIVE', is_chat_banned: false },
    u_admin: { id: 'u_admin', role: 'SUPER_ADMIN', account_status: 'ACTIVE', is_chat_banned: false },
    u_athlete: { id: 'u_athlete', role: 'ATHLETE', account_status: 'ACTIVE', is_chat_banned: false },
  },
  coaches_profile: { u_coach: { id: 'c1', user_id: 'u_coach', b2b_plan: 'ELITE', instagram_handle: 'marca' }, u_admin: null },
  athletes_profile: { u_athlete: { id: 'a1', user_id: 'u_athlete', coach_id: 'c1' } },
};
const reads = [];
const gates = new Map();
const calls = { admin: [], local: [], removeAllChannels: 0 };
const adminResults = [];
let authListener = null;
let current = null;
const client = {
  auth: {
    onAuthStateChange(callback) { authListener = callback; return { data: { subscription: { unsubscribe() {} } } }; },
    async getSession() { return { data: { session: current }, error: null }; },
    admin: {
      async signOut(token, scope) {
        calls.admin.push(scope);
        assert.equal(token, current?.access_token, 'revoca el token de la sesión vigente');
        return { data: null, ...(adminResults.shift() ?? { error: null }) };
      },
    },
    async signOut(options) {
      calls.local.push(options?.scope);
      current = null;
      authListener('SIGNED_OUT', null);
      return { error: null };
    },
  },
  from(table) {
    const filters = [];
    const builder = {
      select() { return builder; },
      eq(column, value) { filters.push(value); return builder; },
      async maybeSingle() {
        const key = filters[0];
        reads.push(`${table}:${key}`);
        if (table === 'users_master' && gates.has(key)) await gates.get(key);
        return { data: rows[table]?.[key] ?? null, error: null };
      },
    };
    return builder;
  },
  removeAllChannels() { calls.removeAllChannels += 1; return Promise.resolve([]); },
};
const emit = (event, value) => { current = value; authListener(event, value); };
const signInAs = async (userId, sid, { keep = false } = {}) => {
  setPendingKeepSignedIn(keep);
  emit('SIGNED_IN', authSession(userId, sid));
  const bundle = await whenIdentityReady();
  await settle();
  return bundle;
};

initSessionStore(client, { win, doc, testing: { clock } });

test('arranque sin sesión y entrada de coach: una lectura de identidad por generación; 30 min por defecto', async () => {
  emit('INITIAL_SESSION', null);
  assert.equal(state().status, 'signed-out');
  assert.equal(state().generation, 1);
  assert.equal(state().lastSignOut, null, 'arrancar sin sesión no es una salida');
  const before = state().generation;
  const bundle = await signInAs('u_coach', 'S1');
  assert.equal(state().generation, before + 1);
  assert.equal(bundle.identity.role, 'COACH');
  assert.equal(bundle.coachProfile.instagram_handle, 'marca', 'la marca propia llega con la identidad');
  assert.deepEqual(reads, ['users_master:u_coach', 'coaches_profile:u_coach', 'athletes_profile:u_coach']);
  assert.equal(state().inactivity.phase, 'active');
  assert.equal(state().inactivity.deadline, clock.now() + 30 * MIN);
  assert.equal(state().keepSignedIn, false);
  assert.equal(JSON.parse(store.get(ACTIVITY_KEY)).scope, state().scope);
});

test('reconfirmar, renovar credenciales o volver a la pestaña no recargan ni reinician el plazo', async () => {
  const { generation, inactivity } = state();
  const readCount = reads.length;
  clock.advance(5 * MIN);
  emit('SIGNED_IN', authSession('u_coach', 'S1'));
  emit('TOKEN_REFRESHED', authSession('u_coach', 'S1'));
  emit('INITIAL_SESSION', authSession('u_coach', 'S1'));
  fire('doc', 'visibilitychange');
  fire('win', 'focus');
  fire('win', 'pageshow');
  await settle();
  assert.equal(state().generation, generation);
  assert.equal(reads.length, readCount, 'cero lecturas nuevas');
  assert.equal(state().inactivity.deadline, inactivity.deadline);
  assert.equal(state().signInSignal, 2, 'Login sigue viendo cada SIGNED_IN');
});

test('actividad humana de confianza mueve el plazo y se difunde sin datos personales; la sintética no cuenta', () => {
  clock.advance(1 * MIN);
  const messagesBefore = writes.filter(([key]) => key === MESSAGE_KEY).length;
  fire('win', 'pointerdown', { isTrusted: false });
  assert.equal(writes.filter(([key]) => key === MESSAGE_KEY).length, messagesBefore, 'evento sintético ignorado');
  fire('win', 'pointerdown');
  const lastActivity = clock.now();
  assert.equal(JSON.parse(store.get(ACTIVITY_KEY)).at, lastActivity);
  const messages = writes.filter(([key]) => key === MESSAGE_KEY).slice(messagesBefore);
  assert.equal(messages.length, 1);
  assert.deepEqual(Object.keys(JSON.parse(messages[0][1])).sort(), ['at', 'nonce', 'scope', 'type', 'v']);
  fire('win', 'keydown');
  fire('win', 'wheel');
  assert.equal(writes.filter(([key]) => key === MESSAGE_KEY).length, messagesBefore + 1, 'como mucho una difusión cada 15 s');
  clock.advance(24 * MIN);
  assert.equal(state().inactivity.phase, 'active', 'el aviso se recalcula con la última actividad');
  assert.equal(state().inactivity.deadline, lastActivity + 30 * MIN);
});

test('aviso 60 s antes; teclear durante el aviso no reinicia; «Seguir conectado» sí', () => {
  const { deadline } = state().inactivity;
  clock.advance(deadline - 60 * 1000 - clock.now());
  assert.equal(state().inactivity.phase, 'warning');
  fire('win', 'keydown');
  assert.equal(state().inactivity.phase, 'warning');
  assert.equal(state().inactivity.deadline, deadline);
  clock.advance(20 * 1000);
  assert.equal(continueSession(), true);
  assert.equal(state().inactivity.phase, 'active');
  assert.equal(state().inactivity.deadline, clock.now() + 30 * MIN);
});

test('suspensión del equipo: al volver, vence y sale con alcance local; registros, canales y marca de la sesión se limpian', async () => {
  const generation = state().generation;
  clock.jump(31 * MIN);
  fire('doc', 'visibilitychange');
  assert.equal(state().signOut.status, 'pending', 'la vista protegida se bloquea al instante');
  assert.equal(JSON.parse(store.get(SIGNOUT_KEY)).reason, 'inactivity');
  await settle();
  assert.deepEqual(calls.admin, ['local'], 'solo esta sesión: los demás dispositivos se conservan');
  assert.deepEqual(calls.local, ['local']);
  assert.equal(state().status, 'signed-out');
  assert.equal(state().generation, generation + 1);
  assert.deepEqual(state().lastSignOut, { reason: 'inactivity', generation: generation + 1 });
  assert.equal(state().identity.data, null, 'sin datos privados en memoria');
  assert.equal(calls.removeAllChannels, 1);
  for (const key of [ACTIVITY_KEY, KEEP_KEY, SIGNOUT_KEY]) assert.equal(store.has(key), false, key);
  acknowledgeSignOutNotice();
  assert.equal(state().lastSignOut, null);
});

test('nuevo inicio con la misma cuenta: otra generación y otra lectura; nada de la sesión anterior', async () => {
  const generation = state().generation;
  const readCount = reads.length;
  await signInAs('u_coach', 'S2');
  assert.equal(state().generation, generation + 1);
  assert.equal(reads.length, readCount + 3);
  assert.equal(state().inactivity.deadline, clock.now() + 30 * MIN, 'el plazo empieza de nuevo');
  assert.notEqual(state().scope, sessionScope({ userId: 'u_coach', sessionId: 'S1' }));
});

test('salida: doble clic = una operación; si el servidor falla, la vista sigue bloqueada y se puede reintentar', async () => {
  adminResults.push({ error: apiError(500) });
  const adminBefore = calls.admin.length;
  const first = requestSignOut('manual');
  const second = requestSignOut('manual');
  assert.equal(first, second, 'misma promesa');
  const result = await first;
  await settle();
  assert.equal(result.ok, false);
  assert.equal(calls.admin.length, adminBefore + 1);
  assert.equal(state().status, 'signed-in', 'sin confirmación no se muestra una salida');
  assert.equal(state().signOut.status, 'failed');
  assert.equal(state().signOut.error.status, 500);
  assert.equal(calls.local.length, 1, 'la sesión local se conserva para reintentar');
  assert.ok(store.has(SIGNOUT_KEY), 'salida pendiente: una recarga mantiene el bloqueo');
  const lastMessage = JSON.parse(writes.filter(([key]) => key === MESSAGE_KEY).at(-1)[1]);
  assert.equal(lastMessage.type, 'signout-failed');
  const retried = await retrySignOut();
  await settle();
  assert.equal(retried.ok, true);
  assert.equal(state().status, 'signed-out');
  assert.equal(state().lastSignOut.reason, 'manual');
  assert.deepEqual(calls.local, ['local', 'local']);
});

test('otra pestaña de la MISMA sesión: actividad y salida; mensajes de otra sesión se ignoran', async () => {
  await signInAs('u_coach', 'S3');
  const { scope } = state();
  clock.advance(3 * MIN);
  const { deadline } = state().inactivity;
  fromOtherTab({ type: 'activity', scope: 'sotrasesion1', at: clock.now() });
  fromOtherTab({ type: 'signout', scope: 'sotrasesion1', at: clock.now(), reason: 'manual' });
  assert.equal(state().inactivity.deadline, deadline);
  assert.equal(state().signOut.status, 'idle');
  fromOtherTab({ type: 'activity', scope, at: clock.now() });
  assert.equal(state().inactivity.deadline, clock.now() + 30 * MIN, 'actividad en otra pestaña');
  fromOtherTab({ type: 'activity', scope, at: clock.now() + 10 * MIN });
  assert.equal(state().inactivity.deadline, clock.now() + 30 * MIN, 'marca del futuro ignorada');

  fromOtherTab({ type: 'signout', scope, at: clock.now(), reason: 'manual' });
  assert.equal(state().signOut.status, 'remote', 'vista bloqueada mientras la otra pestaña cierra');
  clock.advance(REMOTE_SIGNOUT_TIMEOUT_MS);
  assert.equal(state().signOut.status, 'failed', 'sin confirmación en 20 s: se ofrece reintentar aquí');
  await retrySignOut();
  await settle();
  assert.equal(state().status, 'signed-out');

  await signInAs('u_coach', 'S4');
  fromOtherTab({ type: 'signout', scope: state().scope, at: clock.now(), reason: 'inactivity' });
  assert.equal(state().signOut.status, 'remote');
  emit('SIGNED_OUT', null); // la SDK de la otra pestaña confirma la salida
  assert.equal(state().status, 'signed-out');
  assert.equal(state().lastSignOut.reason, 'inactivity');
  clock.advance(REMOTE_SIGNOUT_TIMEOUT_MS);
  assert.equal(state().signOut.status, 'idle', 'el temporizador de la salida remota se canceló');
});

test('cambio de cuenta: la respuesta tardía de la cuenta anterior se descarta; Super Admin 20 min aunque pida mantener conectado', async () => {
  let release;
  gates.set('u_athlete', new Promise((resolve) => { release = resolve; }));
  setPendingKeepSignedIn(false);
  emit('SIGNED_IN', authSession('u_athlete', 'S5'));
  const athleteGeneration = state().generation;
  await settle();
  assert.equal(state().identity.status, 'loading');
  setPendingKeepSignedIn(true);
  emit('SIGNED_IN', authSession('u_admin', 'S6'));
  assert.equal(state().generation, athleteGeneration + 1);
  const bundle = await whenIdentityReady();
  release();
  await settle();
  assert.equal(bundle.identity.role, 'SUPER_ADMIN');
  assert.equal(state().identity.data.identity.role, 'SUPER_ADMIN', 'la identidad del atleta llegó tarde y no se aplicó');
  assert.equal(state().keepSignedIn, true);
  assert.equal(state().inactivity.phase, 'active');
  assert.equal(state().inactivity.deadline, clock.now() + 20 * MIN);
  gates.delete('u_athlete');
});

test('«Mantener conectado» (coach) solo vale para la sesión que lo eligió', async () => {
  emit('SIGNED_OUT', null);
  await signInAs('u_coach', 'S7', { keep: true });
  assert.equal(state().keepSignedIn, true);
  assert.equal(state().inactivity.phase, 'off');
  assert.equal(JSON.parse(store.get(KEEP_KEY)).scope, state().scope);
  emit('SIGNED_OUT', null);
  assert.equal(store.has(KEEP_KEY), false);
  setPendingKeepSignedIn(null);
  emit('SIGNED_IN', authSession('u_coach', 'S8'));
  await whenIdentityReady();
  await settle();
  assert.equal(state().keepSignedIn, false);
  assert.equal(state().inactivity.phase, 'active');
  emit('SIGNED_OUT', null);
});

test('salida pendiente al recargar: la sesión que la tenía sigue bloqueada y la salida se reintenta sola', async () => {
  const scope = sessionScope({ userId: 'u_athlete', sessionId: 'S9' });
  storage.setItem(SIGNOUT_KEY, JSON.stringify({ v: 1, scope, reason: 'manual', at: clock.now() }));
  const adminBefore = calls.admin.length;
  emit('SIGNED_IN', authSession('u_athlete', 'S9'));
  assert.equal(state().signOut.status, 'pending');
  await settle(10);
  assert.equal(calls.admin.length, adminBefore + 1);
  assert.equal(state().status, 'signed-out');
});

test('ningún dato almacenado o difundido contiene identificadores, correos ni tokens', () => {
  for (const [, value] of writes) assert.doesNotMatch(value, /u_coach|u_admin|u_athlete|S[0-9]"|access_token|refresh|@|h\.[A-Za-z0-9_-]+\.f/);
  assert.equal(clock.pending >= 0, true);
});
