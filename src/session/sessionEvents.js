// F7.2b · Clasificación de los eventos de Supabase Auth (sin dependencias: se prueba en Node).
//
// Una sesión se identifica por usuario + `session_id` del JWT. El identificador se decodifica en el navegador, vive solo en
// memoria y nunca se imprime ni se transmite: entre pestañas viaja únicamente su seudónimo (`sessionScope`).
//
// Supabase emite INITIAL_SESSION a cada suscriptor nuevo, SIGNED_IN también al reconfirmar la misma sesión (p. ej., al volver a
// la pestaña), TOKEN_REFRESHED al renovar credenciales, USER_UPDATED, PASSWORD_RECOVERY y SIGNED_OUT. Sustituye a la política
// D11 (`shouldReloadOnAuthEvent`): una reconfirmación o una renovación de la MISMA sesión no recargan nada; un cambio de cuenta,
// una sesión nueva del mismo usuario o la salida abren otra generación.

export const SESSION_CHANGE = Object.freeze({
  EMPTY: 'empty', // arranque sin sesión
  INITIAL: 'initial', // primera sesión conocida al arrancar
  SIGN_IN: 'sign-in', // inicio desde «sin sesión»
  ACCOUNT_SWITCH: 'account-switch', // otra cuenta sin pasar por la salida
  NEW_SESSION_SAME_USER: 'new-session-same-user', // mismo usuario, sesión distinta
  RECONFIRM: 'reconfirm', // misma sesión confirmada de nuevo
  TOKEN_REFRESH: 'token-refresh', // misma sesión, credenciales renovadas
  USER_UPDATED: 'user-updated', // misma sesión, datos de Auth cambiados
  SIGN_OUT: 'sign-out',
  NOOP: 'noop', // nada cambia (p. ej., otra confirmación de «sin sesión»)
});

/** Cambios que abren una generación nueva: todo lo cargado para la anterior se descarta. */
export const NEW_GENERATION = new Set([
  SESSION_CHANGE.EMPTY,
  SESSION_CHANGE.INITIAL,
  SESSION_CHANGE.SIGN_IN,
  SESSION_CHANGE.ACCOUNT_SWITCH,
  SESSION_CHANGE.NEW_SESSION_SAME_USER,
  SESSION_CHANGE.SIGN_OUT,
]);

/** Lee el claim `session_id` del JWT de acceso sin verificarlo (la firma la valida el servidor en cada petición). */
export function decodeSessionId(accessToken) {
  if (typeof accessToken !== 'string') return null;
  const part = accessToken.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const claims = JSON.parse(globalThis.atob(base64));
    return typeof claims?.session_id === 'string' && claims.session_id ? claims.session_id : null;
  } catch {
    return null;
  }
}

/** { userId, sessionId } de una sesión de Supabase, o null si no hay sesión. */
export function sessionIdentity(session) {
  const userId = session?.user?.id;
  if (typeof userId !== 'string' || !userId) return null;
  return { userId, sessionId: decodeSessionId(session.access_token) };
}

/**
 * Clasifica un evento de Auth respecto a la sesión vigente.
 * `current`: undefined = aún no se conoce (arranque); null = sin sesión; { userId, sessionId } = sesión vigente.
 */
export function classifyAuthEvent(current, event, session) {
  const next = event === 'SIGNED_OUT' ? null : sessionIdentity(session);
  if (!next) {
    if (current === undefined) return SESSION_CHANGE.EMPTY;
    return current ? SESSION_CHANGE.SIGN_OUT : SESSION_CHANGE.NOOP;
  }
  if (current === undefined) return SESSION_CHANGE.INITIAL;
  if (current === null) return SESSION_CHANGE.SIGN_IN;
  if (current.userId !== next.userId) return SESSION_CHANGE.ACCOUNT_SWITCH;
  if (current.sessionId && next.sessionId && current.sessionId !== next.sessionId) return SESSION_CHANGE.NEW_SESSION_SAME_USER;
  if (event === 'TOKEN_REFRESHED') return SESSION_CHANGE.TOKEN_REFRESH;
  if (event === 'USER_UPDATED') return SESSION_CHANGE.USER_UPDATED;
  return SESSION_CHANGE.RECONFIRM;
}

// cyrb53 (dominio público): resumen rápido y determinista de 53 bits. No es una frontera criptográfica: solo evita que los
// mensajes entre pestañas lleven identificadores en claro y separa una sesión de la siguiente.
function cyrb53(text, seed) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Seudónimo de la sesión (usuario + sesión) para los mensajes entre pestañas y los registros del navegador. */
export function sessionScope(identity) {
  if (!identity?.userId) return null;
  const text = `${identity.userId}:${identity.sessionId || 'sin-sesion'}`;
  return `s${cyrb53(text, 7)}${cyrb53(text, 1031)}`;
}
