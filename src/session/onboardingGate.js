// F7.5 · Compuerta del alta pendiente. Un ATLETA cuyo perfil no tiene el alta completada (cuenta nueva o reiniciada) solo
// puede estar en el cuestionario inicial: el inicio de sesión, la recarga, el panel antiguo y cualquier enlace directo a una
// app del atleta lo llevan allí. Usa la identidad canónica de la sesión (identityLoader: athletes_profile.is_onboarded).
// Coach y Super Admin en modo atleta (inmersivo) no hacen el alta y no se ven afectados.
export const ONBOARDING_PATH = '/client/onboarding';

/**
 * Ruta a la que hay que llevar a la cuenta, o null si puede seguir en la ruta pedida.
 * @param {{ role: string|null, athleteProfile: { is_onboarded?: boolean }|null, allowPendingOnboarding?: boolean }} input
 */
export function pendingOnboardingRedirect({ role, athleteProfile, allowPendingOnboarding = false }) {
  if (role !== 'ATHLETE' || !athleteProfile) return null;
  if (athleteProfile.is_onboarded === true || allowPendingOnboarding) return null;
  return ONBOARDING_PATH;
}

/**
 * Tras completar el alta, la identidad de la sesión (la que consulta la compuerta) se relee ANTES de entrar al portal; si la
 * relectura falla o aún no refleja el alta, una recarga completa la vuelve a leer en lugar de rebotar al cuestionario.
 * @param {(path: string, options?: object) => void} navigate
 * @param {{ refresh: () => Promise<any>, reload?: (path: string) => void }} deps
 */
export async function enterPortalAfterOnboarding(navigate, { refresh, reload = (path) => window.location.assign(path) }) {
  const fresh = await refresh().catch(() => null);
  if (fresh?.athleteProfile?.is_onboarded === true) {
    navigate('/client', { replace: true });
    return 'navigate';
  }
  reload('/client');
  return 'reload';
}
