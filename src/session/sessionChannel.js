// F7.2b · Sincronización entre pestañas de la MISMA sesión: actividad y salida. BroadcastChannel cuando existe; si no, un
// mensaje efímero en localStorage (evento `storage`). Los mensajes llevan solo el seudónimo de la sesión (`scope`), una marca
// de tiempo y un nonce: nunca tokens, credenciales ni datos personales. Un mensaje de otra sesión o cuenta se ignora.
//
// También guarda en localStorage tres registros ligados a la sesión (todos con `scope`):
//   - última actividad humana (para continuar el plazo tras recargar y entre pestañas);
//   - «Mantener conectado» elegido al iniciar ESTA sesión;
//   - salida pendiente de confirmar (para mantener la vista bloqueada y reintentar tras recargar).

export const SESSION_CHANNEL_NAME = 'genesis-session-v1';
export const MESSAGE_KEY = 'genesis.session.message.v1';
export const ACTIVITY_KEY = 'genesis.session.activity.v1';
export const KEEP_KEY = 'genesis.session.keep.v1';
export const SIGNOUT_KEY = 'genesis.session.signout.v1';
export const ACTIVITY_THROTTLE_MS = 15 * 1000;
export const MESSAGE_TYPES = Object.freeze(['activity', 'signout', 'signout-failed']);
export const MESSAGE_REASONS = Object.freeze(['manual', 'inactivity']);

const SCOPE_PATTERN = /^s[0-9a-z]{2,40}$/;

/** Valida un mensaje recibido: forma exacta, tipo conocido y seudónimo con el formato esperado. */
export function parseSessionMessage(value) {
  let message = value;
  if (typeof value === 'string') {
    try { message = JSON.parse(value); } catch { return null; }
  }
  if (!message || typeof message !== 'object' || message.v !== 1) return null;
  if (!MESSAGE_TYPES.includes(message.type)) return null;
  if (typeof message.scope !== 'string' || !SCOPE_PATTERN.test(message.scope)) return null;
  if (!Number.isFinite(message.at)) return null;
  if (typeof message.nonce !== 'string' || message.nonce.length > 40) return null;
  if (message.reason !== undefined && !MESSAGE_REASONS.includes(message.reason)) return null;
  const parsed = { v: 1, type: message.type, scope: message.scope, at: message.at, nonce: message.nonce };
  if (message.reason !== undefined) parsed.reason = message.reason;
  return parsed;
}

const randomNonce = () => Math.random().toString(36).slice(2, 12);

/**
 * Transporte. `onMessage(message)` recibe solo mensajes válidos de OTRAS pestañas (el filtro por sesión lo hace quien escucha).
 * Dependencias inyectables para las pruebas.
 */
export function createSessionChannel({
  onMessage,
  BroadcastChannelImpl = globalThis.BroadcastChannel,
  storage = globalThis.localStorage,
  win = globalThis.window,
} = {}) {
  let channel = null;
  let onStorage = null;
  if (typeof BroadcastChannelImpl === 'function') {
    try {
      channel = new BroadcastChannelImpl(SESSION_CHANNEL_NAME);
      channel.onmessage = (event) => {
        const message = parseSessionMessage(event?.data);
        if (message) onMessage?.(message);
      };
    } catch {
      channel = null;
    }
  }
  if (!channel && win?.addEventListener) {
    onStorage = (event) => {
      if (event?.key !== MESSAGE_KEY || !event.newValue) return;
      const message = parseSessionMessage(event.newValue);
      if (message) onMessage?.(message);
    };
    win.addEventListener('storage', onStorage);
  }
  return {
    transport: channel ? 'broadcast' : onStorage ? 'storage' : 'none',
    post(type, scope, at, reason) {
      const message = { v: 1, type, scope, at, nonce: randomNonce() };
      if (MESSAGE_REASONS.includes(reason)) message.reason = reason;
      if (!parseSessionMessage(message)) return false;
      if (channel) {
        channel.postMessage(message);
        return true;
      }
      try {
        storage?.setItem(MESSAGE_KEY, JSON.stringify(message));
        storage?.removeItem(MESSAGE_KEY);
        return true;
      } catch {
        return false;
      }
    },
    close() {
      if (channel) channel.close();
      if (onStorage) win.removeEventListener('storage', onStorage);
      channel = null;
      onStorage = null;
    },
  };
}

/**
 * Limitador con envío inmediato al primer evento tras un periodo de calma y un envío final con el último valor: la primera
 * actividad se difunde al instante y, después, como mucho una vez cada `intervalMs`.
 */
export function createThrottle(send, {
  intervalMs = ACTIVITY_THROTTLE_MS,
  now = () => Date.now(),
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let lastSent = -Infinity;
  let pending = null;
  let timer = null;
  const flush = () => {
    timer = null;
    if (pending === null) return;
    const value = pending;
    pending = null;
    lastSent = now();
    send(value);
  };
  return {
    push(value) {
      const at = now();
      if (timer === null && at - lastSent >= intervalMs) {
        lastSent = at;
        pending = null;
        send(value);
        return;
      }
      pending = value;
      if (timer === null) timer = setTimer(flush, Math.max(0, intervalMs - (at - lastSent)));
    },
    cancel() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      pending = null;
    },
  };
}

// --- registros ligados a la sesión
function readRecord(storage, key) {
  try {
    const value = JSON.parse(storage?.getItem(key) ?? 'null');
    return value && typeof value === 'object' && value.v === 1 && typeof value.scope === 'string' ? value : null;
  } catch {
    return null;
  }
}
function writeRecord(storage, key, value) {
  try { storage?.setItem(key, JSON.stringify({ v: 1, ...value })); } catch { /* almacenamiento no disponible */ }
}
function removeRecord(storage, key) {
  try { storage?.removeItem(key); } catch { /* almacenamiento no disponible */ }
}

export function createSessionRecords(storage = globalThis.localStorage) {
  return {
    activityFor(scope) {
      const record = readRecord(storage, ACTIVITY_KEY);
      return record?.scope === scope && Number.isFinite(record.at) ? record.at : null;
    },
    writeActivity(scope, at) {
      const previous = this.activityFor(scope);
      if (previous !== null && previous >= at) return;
      writeRecord(storage, ACTIVITY_KEY, { scope, at });
    },
    keepFor(scope) {
      const record = readRecord(storage, KEEP_KEY);
      return record?.scope === scope && record.keep === true;
    },
    writeKeep(scope, keep) {
      if (keep) writeRecord(storage, KEEP_KEY, { scope, keep: true });
      else removeRecord(storage, KEEP_KEY);
    },
    pendingSignOutFor(scope) {
      const record = readRecord(storage, SIGNOUT_KEY);
      return record?.scope === scope ? { reason: typeof record.reason === 'string' ? record.reason : 'manual', at: record.at ?? null } : null;
    },
    writePendingSignOut(scope, reason, at) {
      writeRecord(storage, SIGNOUT_KEY, { scope, reason, at });
    },
    /** Al confirmar la salida (o descubrir otra sesión) se borran los registros de la sesión anterior. */
    clearSession(scope = null) {
      for (const key of [ACTIVITY_KEY, KEEP_KEY, SIGNOUT_KEY]) {
        const record = readRecord(storage, key);
        if (!record || scope === null || record.scope === scope) removeRecord(storage, key);
      }
    },
    /** Borra los registros que pertenecen a OTRA sesión (no a `scope`). */
    clearOtherSessions(scope) {
      for (const key of [ACTIVITY_KEY, KEEP_KEY, SIGNOUT_KEY]) {
        const record = readRecord(storage, key);
        if (record && record.scope !== scope) removeRecord(storage, key);
      }
    },
  };
}
