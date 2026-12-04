// Defecto D11 (aceptación posterior a Cloudflare, 3 dic 2026): cada carga leía 2–3 veces el rol, la marca, la firma, el acceso
// directo y el idioma. Los contextos ya cargan al montarse y Supabase emite además INITIAL_SESSION al suscribirse y SIGNED_IN
// cada vez que confirma de nuevo la misma sesión (p. ej. al volver a la pestaña), igual que TOKEN_REFRESHED.
// Solo se omiten esas confirmaciones de la MISMA cuenta ya cargada. Se recarga siempre al entrar otra cuenta, al cerrar sesión
// y ante USER_UPDATED o PASSWORD_RECOVERY; las recargas por foco, visibilidad e intervalo de cada contexto no cambian.
export function shouldReloadOnAuthEvent(event, sessionUserId, loadedUserId) {
  if (event === 'INITIAL_SESSION') return false;
  if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && loadedUserId !== undefined && (sessionUserId ?? null) === loadedUserId) return false;
  return true;
}
