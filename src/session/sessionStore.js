// F7.2b · Almacén único de la sesión del navegador. Sustituye a las suscripciones separadas de Login, la ruta protegida, el
// tema y el idioma: una sola escucha de Supabase Auth, una lectura de identidad por generación, una operación de salida y la
// política de inactividad. Los componentes lo leen con `useSessionState` (useSyncExternalStore).
//
// Generación: cambia al arrancar, al entrar, al cambiar de cuenta, con una sesión nueva del mismo usuario y al salir. Todo lo
// pedido para una generación anterior se descarta al llegar (respuestas tardías), y el contenido protegido se vuelve a montar.
// El identificador de la sesión (`session_id` del JWT) vive solo en este módulo; al estado sale su seudónimo (`scope`).
import { useSyncExternalStore } from 'react';
import { NEW_GENERATION, SESSION_CHANGE, classifyAuthEvent, sessionIdentity, sessionScope } from './sessionEvents.js';
import { loadIdentityBundle } from './identityLoader.js';
import { createSignOutOperation } from './signOutOperation.js';
import { createSessionChannel, createSessionRecords, createThrottle } from './sessionChannel.js';
import {
  HUMAN_ACTIVITY_EVENTS, INACTIVITY_LIMITS_MS, INACTIVITY_TICK_MS, RESUME_EVENTS, createInactivityController, inactivityLimitMs,
} from './inactivity.js';

/** Tiempo máximo que una pestaña espera la salida iniciada en otra antes de ofrecer reintentarla aquí. */
export const REMOTE_SIGNOUT_TIMEOUT_MS = 20 * 1000;
export const SIGN_OUT_REASONS = Object.freeze(['manual', 'inactivity']);

const EMPTY_IDENTITY = Object.freeze({ status: 'idle', data: null, error: null });
const IDLE_SIGN_OUT = Object.freeze({ status: 'idle', reason: null, error: null });
const INACTIVITY_OFF = Object.freeze({ phase: 'off', deadline: null });

const INITIAL_STATE = Object.freeze({
  status: 'unknown', // 'unknown' | 'signed-out' | 'signed-in'
  generation: 0,
  userId: null,
  scope: null,
  identity: EMPTY_IDENTITY, // { status: 'idle' | 'loading' | 'ready' | 'error', data, error }
  recovery: false, // enlace de recuperación de contraseña recibido (Login muestra el formulario de nueva contraseña)
  signInSignal: 0, // SIGNED_IN observados: Login redirige como antes ante cualquiera de ellos
  signOut: IDLE_SIGN_OUT, // { status: 'idle' | 'pending' | 'remote' | 'failed', reason, error }
  lastSignOut: null, // { reason: 'manual' | 'inactivity' | 'remote' | 'ended', generation } de la última salida confirmada
  inactivity: INACTIVITY_OFF, // { phase: 'off' | 'active' | 'warning' | 'expired', deadline }
  keepSignedIn: false,
});

let state = INITIAL_STATE;
const listeners = new Set();
let client = null;
let sessionId = null;
let identityRequest = null;
let signOutOperation = null;
let signOutPromise = null;
let channel = null;
let records = null;
let activityThrottle = null;
let controller = null;
let pendingKeep = null;
let remoteTimer = null;
let initialized = false;
// Reloj y umbrales: los reales en la app; solo las pruebas unitarias los sustituyen (initSessionStore).
let clock = {
  now: () => Date.now(),
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (id) => clearTimeout(id),
};
let limits = INACTIVITY_LIMITS_MS;

function setState(patch) {
  state = Object.freeze({ ...state, ...patch });
  for (const listener of [...listeners]) listener();
}

export const sessionStore = {
  getState: () => state,
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Estado completo de la sesión para componentes de React. */
export function useSessionState() {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.getState, sessionStore.getState);
}

const later = (callback) => setTimeout(callback, 0);

function currentIdentity() {
  if (state.status === 'unknown') return undefined;
  if (state.status === 'signed-out') return null;
  return { userId: state.userId, sessionId };
}

// ------------------------------------------------------------------------------------------------ eventos de Auth
function handleAuthEvent(event, session) {
  const change = classifyAuthEvent(currentIdentity(), event, session);
  const patch = {};
  if (event === 'SIGNED_IN' && session) patch.signInSignal = state.signInSignal + 1;
  if (event === 'PASSWORD_RECOVERY' && session) patch.recovery = true;
  if (NEW_GENERATION.has(change)) {
    openGeneration(change, session, patch);
    return;
  }
  if (Object.keys(patch).length) setState(patch);
  // Reconfirmar o renovar credenciales de la misma sesión no recarga nada ni reinicia la inactividad.
  if (change === SESSION_CHANGE.USER_UPDATED) void refreshIdentity();
}

function openGeneration(change, session, patch) {
  const previous = state;
  const generation = previous.generation + 1;
  identityRequest = null;
  clock.clearTimer(remoteTimer);
  remoteTimer = null;
  stopInactivity();

  if (change === SESSION_CHANGE.SIGN_OUT || change === SESSION_CHANGE.EMPTY) {
    sessionId = null;
    // Sin sesión en este navegador: los registros de actividad, «Mantener conectado» y salida pendiente ya no aplican.
    records?.clearSession();
    // Suscripciones en tiempo real de la sesión cerrada (los componentes protegidos ya se desmontan).
    if (change === SESSION_CHANGE.SIGN_OUT) void client?.removeAllChannels?.();
    // Motivo del aviso en Login: salida propia (manual o inactividad), anunciada por otra pestaña, o fin externo (p. ej.,
    // credenciales revocadas o caducadas).
    const reason = previous.signOut.status === 'idle'
      ? 'ended'
      : previous.signOut.status === 'remote' ? previous.signOut.reason || 'remote' : previous.signOut.reason || 'manual';
    setState({
      ...patch,
      status: 'signed-out',
      generation,
      userId: null,
      scope: null,
      identity: EMPTY_IDENTITY,
      signOut: IDLE_SIGN_OUT,
      recovery: false,
      inactivity: INACTIVITY_OFF,
      keepSignedIn: false,
      lastSignOut: change === SESSION_CHANGE.SIGN_OUT ? { reason, generation } : previous.lastSignOut,
    });
    return;
  }

  const identity = sessionIdentity(session);
  sessionId = identity.sessionId;
  const scope = sessionScope(identity);
  records?.clearOtherSessions(scope);
  if (pendingKeep !== null) records?.writeKeep(scope, pendingKeep);
  pendingKeep = null;
  // Una salida que quedó pendiente en esta misma sesión (recarga durante la salida) mantiene la vista bloqueada y se reintenta.
  const pending = records?.pendingSignOutFor(scope) ?? null;
  setState({
    ...patch,
    status: 'signed-in',
    generation,
    userId: identity.userId,
    scope,
    identity: { status: 'loading', data: null, error: null },
    signOut: pending ? { status: 'pending', reason: pending.reason, error: null } : IDLE_SIGN_OUT,
    inactivity: INACTIVITY_OFF,
    keepSignedIn: false,
    lastSignOut: null,
  });
  startIdentityLoad(generation, identity.userId);
  if (pending) later(() => { if (state.generation === generation) void runSignOut(pending.reason, { resumed: true }); });
}

// ------------------------------------------------------------------------------------------------ identidad
function startIdentityLoad(generation, userId) {
  const promise = new Promise((resolve) => later(resolve))
    .then(() => loadIdentityBundle(client, userId))
    .then((data) => {
      if (state.generation !== generation) return null;
      setState({ identity: { status: 'ready', data, error: null } });
      startInactivity();
      return data;
    }, (error) => {
      if (state.generation !== generation) return null;
      console.error('Genesis identidad de sesión:', error);
      setState({ identity: { status: 'error', data: null, error } });
      return null;
    });
  identityRequest = { generation, promise };
  return promise;
}

/** Relectura en segundo plano (sin indicador): conserva lo cargado si falla. */
export function refreshIdentity() {
  if (state.status !== 'signed-in' || !client) return Promise.resolve(null);
  const generation = state.generation;
  if (identityRequest?.generation === generation && state.identity.status === 'loading') return identityRequest.promise;
  return loadIdentityBundle(client, state.userId).then((data) => {
    if (state.generation !== generation) return null;
    setState({ identity: { status: 'ready', data, error: null } });
    return data;
  }, (error) => {
    console.error('Genesis identidad de sesión (relectura):', error);
    return null;
  });
}

/** Identidad de la generación actual: espera la lectura en curso; null si no hay sesión, falla o cambia la generación. */
export function whenIdentityReady() {
  if (state.status === 'signed-out') return Promise.resolve(null);
  if (state.status === 'signed-in' && state.identity.status === 'ready') return Promise.resolve(state.identity.data);
  if (state.status === 'signed-in' && state.identity.status === 'error') return Promise.resolve(null);
  const generation = state.status === 'unknown' ? null : state.generation;
  return new Promise((resolve) => {
    const unsubscribe = sessionStore.subscribe(() => {
      if (state.status === 'unknown') return;
      if (generation !== null && state.generation !== generation) { unsubscribe(); resolve(null); return; }
      if (state.status === 'signed-out') { unsubscribe(); resolve(null); return; }
      if (state.identity.status === 'ready') { unsubscribe(); resolve(state.identity.data); return; }
      if (state.identity.status === 'error') { unsubscribe(); resolve(null); }
    });
  });
}

// ------------------------------------------------------------------------------------------------ «Mantener conectado»
/** Elección del formulario de acceso; se liga a la sesión que abra el siguiente inicio. null la descarta (inicio fallido). */
export function setPendingKeepSignedIn(value) {
  pendingKeep = value === null ? null : value === true;
}

// ------------------------------------------------------------------------------------------------ salida
function runSignOut(reason, { resumed = false } = {}) {
  if (signOutPromise) return signOutPromise;
  const generation = state.generation;
  const scope = state.scope;
  const why = SIGN_OUT_REASONS.includes(reason) ? reason : 'manual';
  clock.clearTimer(remoteTimer);
  remoteTimer = null;
  stopInactivity();
  records?.writePendingSignOut(scope, why, clock.now());
  if (!resumed) channel?.post('signout', scope, clock.now(), why);
  setState({ signOut: { status: 'pending', reason: why, error: null } });
  signOutPromise = signOutOperation().then((result) => {
    signOutPromise = null;
    if (state.generation !== generation) return result; // SIGNED_OUT ya procesado: camino normal
    if (result.ok) {
      handleAuthEvent('SIGNED_OUT', null); // la SDK no avisó (p. ej., sesión ya retirada): se cierra igual
      return result;
    }
    setState({ signOut: { status: 'failed', reason: why, error: result.error ?? null } });
    channel?.post('signout-failed', scope, clock.now(), why);
    return result;
  });
  return signOutPromise;
}

/** Salida explícita: una sola operación aunque se pida varias veces (doble clic, varios botones, varias pestañas). */
export function requestSignOut(reason = 'manual') {
  if (state.status !== 'signed-in') return Promise.resolve({ ok: true, error: null });
  return runSignOut(reason);
}

/** Reintento tras un fallo de la salida remota (la vista sigue bloqueada mientras tanto). */
export function retrySignOut() {
  if (state.status !== 'signed-in' || state.signOut.status !== 'failed') return Promise.resolve(null);
  return runSignOut(state.signOut.reason === 'inactivity' ? 'inactivity' : 'manual');
}

/** Login retira el aviso de salida una vez mostrado. */
export function acknowledgeSignOutNotice() {
  if (state.lastSignOut) setState({ lastSignOut: null });
}

export function clearRecovery() {
  if (state.recovery) setState({ recovery: false });
}

// ------------------------------------------------------------------------------------------------ pestañas
function handleChannelMessage(message) {
  if (!state.scope || message.scope !== state.scope) return; // otra sesión o cuenta: se ignora
  if (message.type === 'activity') {
    controller?.applyRemoteActivity(message.at);
    return;
  }
  if (message.type === 'signout') {
    if (state.signOut.status !== 'idle') return;
    stopInactivity();
    setState({ signOut: { status: 'remote', reason: message.reason === 'inactivity' ? 'inactivity' : 'remote', error: null } });
    clock.clearTimer(remoteTimer);
    const generation = state.generation;
    remoteTimer = clock.setTimer(() => {
      remoteTimer = null;
      if (state.generation === generation && state.signOut.status === 'remote') {
        setState({ signOut: { status: 'failed', reason: 'manual', error: null } });
      }
    }, REMOTE_SIGNOUT_TIMEOUT_MS);
    return;
  }
  if (message.type === 'signout-failed' && state.signOut.status === 'remote') {
    clock.clearTimer(remoteTimer);
    remoteTimer = null;
    setState({ signOut: { status: 'failed', reason: 'manual', error: null } });
  }
}

// ------------------------------------------------------------------------------------------------ inactividad
function startInactivity() {
  if (!controller || state.status !== 'signed-in' || state.signOut.status !== 'idle') return;
  const role = state.identity.data?.identity?.role ?? null;
  const keepSignedIn = Boolean(records?.keepFor(state.scope));
  const limitMs = inactivityLimitMs({ role, keepSignedIn, limits });
  if (state.keepSignedIn !== keepSignedIn) setState({ keepSignedIn });
  if (!limitMs) {
    controller.stop();
    return;
  }
  const stored = records?.activityFor(state.scope) ?? null;
  const at = clock.now();
  const lastActivity = stored !== null && stored <= at ? stored : at;
  if (stored === null) records?.writeActivity(state.scope, lastActivity);
  controller.start({ limitMs, lastActivity });
}

function stopInactivity() {
  activityThrottle?.cancel();
  controller?.stop();
}

/** «Seguir conectado» (o Escape en el aviso). */
export function continueSession() {
  return controller?.continueSession() ?? false;
}

function installActivityListeners(win, doc) {
  const onHuman = (event) => {
    if (!event.isTrusted || state.inactivity.phase === 'off') return;
    controller.recordActivity();
  };
  const onResume = () => {
    if (state.inactivity.phase !== 'off') controller.check();
  };
  for (const type of HUMAN_ACTIVITY_EVENTS) win.addEventListener(type, onHuman, { capture: true, passive: true });
  for (const type of RESUME_EVENTS) (type === 'visibilitychange' ? doc : win).addEventListener(type, onResume);
  win.setInterval(onResume, INACTIVITY_TICK_MS);
}

// ------------------------------------------------------------------------------------------------ arranque
/**
 * Se llama una vez, antes de pintar la app (main.jsx), sin opciones. `testing` existe solo para las pruebas unitarias:
 * reloj y temporizadores falsos, umbrales cortos y transporte entre pestañas simulado.
 */
export function initSessionStore(supabaseClient, {
  win = globalThis.window,
  doc = globalThis.document,
  testing = null,
} = {}) {
  if (initialized) return;
  initialized = true;
  client = supabaseClient;
  if (testing?.clock) clock = { ...clock, ...testing.clock };
  if (testing?.limits) limits = testing.limits;
  records = createSessionRecords(win?.localStorage);
  signOutOperation = createSignOutOperation(client);
  channel = createSessionChannel({
    onMessage: handleChannelMessage,
    ...(testing ? { BroadcastChannelImpl: testing.BroadcastChannelImpl ?? null, storage: win?.localStorage, win } : {}),
  });
  activityThrottle = createThrottle((at) => {
    if (!state.scope) return;
    records.writeActivity(state.scope, at);
    channel.post('activity', state.scope, at);
  }, { now: () => clock.now(), setTimer: (callback, ms) => clock.setTimer(callback, ms), clearTimer: (id) => clock.clearTimer(id) });
  controller = createInactivityController({
    now: () => clock.now(),
    setTimer: (callback, ms) => clock.setTimer(callback, ms),
    clearTimer: (id) => clock.clearTimer(id),
    onChange: ({ phase, deadline }) => setState({ inactivity: { phase, deadline } }),
    onActivity: (at) => activityThrottle.push(at),
    onExpire: () => {
      if (state.status === 'signed-in' && state.signOut.status === 'idle') void runSignOut('inactivity');
    },
  });
  if (win && doc) installActivityListeners(win, doc);
  client.auth.onAuthStateChange((event, session) => {
    handleAuthEvent(event, session);
  });
}
