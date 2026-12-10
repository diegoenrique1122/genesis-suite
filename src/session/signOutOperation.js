// F7.2b · Una sola operación de salida, segura ante doble clic y llamadas simultáneas (sin dependencias: se prueba en Node con
// un cliente falso).
//
// Comportamiento verificado en @supabase/auth-js 2.112.2 (node_modules, GoTrueClient._signOut):
//   - `signOut()` usa por defecto `scope: 'global'`: cerraría TODAS las sesiones del usuario, también en otros dispositivos.
//   - Ante un error remoto distinto de 401/403/404 o «sesión ausente», la SDK BORRA IGUALMENTE la sesión local y devuelve el
//     error: tras un fallo ya no quedaría credencial para reintentar.
// Por eso: (1) se revoca en el servidor SOLO la sesión actual (`admin.signOut(jwt, 'local')`, la misma llamada POST
// /logout?scope=local que hace la SDK) conservando la sesión local; si falla, la vista sigue bloqueada y se puede reintentar;
// (2) confirmada la revocación (o si la sesión ya no existía), `auth.signOut({ scope: 'local' })` retira la sesión local y avisa
// a las demás pestañas. Esa segunda llamada repite POST /logout y recibe 403 session_not_found, que la SDK ignora.

const IGNORED_STATUS = new Set([401, 403, 404]);

/** Errores que la SDK trata como «la sesión ya no existe en el servidor»: la salida se da por confirmada. */
export function isConfirmedSignOutError(error) {
  if (!error) return true;
  if (error.name === 'AuthSessionMissingError') return true;
  return error.name === 'AuthApiError' && IGNORED_STATUS.has(Number(error.status));
}

/** Texto breve del error para la pantalla (sin datos de la sesión). */
export function signOutErrorSummary(error) {
  if (!error) return '';
  const status = Number(error.status);
  const message = typeof error.message === 'string' ? error.message.slice(0, 160) : '';
  return Number.isFinite(status) && status > 0 ? `${message || 'Error'} (${status})` : message || 'Error';
}

export function createSignOutOperation(client) {
  let inflight = null;
  const run = async () => {
    try {
      const { data, error: sessionError } = await client.auth.getSession();
      if (sessionError && sessionError.name !== 'AuthSessionMissingError') return { ok: false, error: sessionError };
      const token = data?.session?.access_token;
      if (token) {
        const { error } = await client.auth.admin.signOut(token, 'local');
        if (!isConfirmedSignOutError(error)) return { ok: false, error };
      }
      // Revocación confirmada: retirar la sesión local. Un error aquí no deshace la confirmación del servidor (la SDK borra
      // la sesión local en cualquier caso salvo con scope 'others').
      await client.auth.signOut({ scope: 'local' });
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error };
    }
  };
  return function signOutCurrentSession() {
    if (!inflight) inflight = run().finally(() => { inflight = null; });
    return inflight;
  };
}
