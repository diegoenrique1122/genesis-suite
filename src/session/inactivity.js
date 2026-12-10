// F7.2b · Salida por inactividad gestionada por la app (sin dependencias: se prueba en Node con reloj y temporizadores
// inyectados). No es una caducidad aplicada por el servidor: la sesión de Supabase sigue sus propias reglas y una política de
// servidor requeriría su propio encargo.
//
// Reglas:
//   - Super Admin: 20 min, siempre (ignora «Mantener conectado»).
//   - Coach y Atleta: 30 min si «Mantener conectado» no se marcó al iniciar esta sesión; sin límite si se marcó.
//   - Aviso 60 s antes de vencer. Solo «Seguir conectado» (o Escape en el aviso) reinicia el plazo mientras el aviso está abierto.
//   - El vencimiento se calcula desde la última actividad humana (eventos de confianza: puntero, teclado, rueda y toque).
//     Volver a la pestaña, despertar el equipo, renovar el token o una petición automática solo COMPRUEBAN el vencimiento;
//     nunca lo reinician. Una actividad posterior al vencimiento no revive la sesión.

export const INACTIVITY_LIMITS_MS = Object.freeze({
  SUPER_ADMIN: 20 * 60 * 1000,
  COACH: 30 * 60 * 1000,
  ATHLETE: 30 * 60 * 1000,
});
export const INACTIVITY_WARNING_MS = 60 * 1000;
/** Comprobación periódica de respaldo (los temporizadores se frenan en segundo plano y se detienen al suspender el equipo). */
export const INACTIVITY_TICK_MS = 15 * 1000;
/** Eventos que cuentan como actividad humana (solo si `event.isTrusted`). El desplazamiento programático no cuenta. */
export const HUMAN_ACTIVITY_EVENTS = Object.freeze(['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']);
/** Eventos que solo comprueban el vencimiento. */
export const RESUME_EVENTS = Object.freeze(['visibilitychange', 'focus', 'pageshow', 'online']);

/** Límite de inactividad en ms para un rol, o null si no aplica. */
export function inactivityLimitMs({ role, keepSignedIn = false, limits = INACTIVITY_LIMITS_MS } = {}) {
  if (role === 'SUPER_ADMIN') return limits.SUPER_ADMIN;
  if (role === 'COACH' || role === 'ATHLETE') return keepSignedIn ? null : limits[role];
  return null;
}

/** Fase en un instante: off (sin límite), active, warning o expired. */
export function inactivityPhase({ now, lastActivity, limitMs, warningMs = INACTIVITY_WARNING_MS }) {
  if (!limitMs || !Number.isFinite(lastActivity)) return { phase: 'off', deadline: null, warningAt: null };
  const deadline = lastActivity + limitMs;
  const warningAt = deadline - Math.min(warningMs, limitMs);
  if (now >= deadline) return { phase: 'expired', deadline, warningAt };
  if (now >= warningAt) return { phase: 'warning', deadline, warningAt };
  return { phase: 'active', deadline, warningAt };
}

/**
 * Controlador de una sesión. No toca el DOM: quien lo monta le pasa la actividad, las reanudaciones y la actividad de otras
 * pestañas de la MISMA sesión, y recibe los cambios de fase (`onChange`), la actividad aceptada para difundirla
 * (`onActivity`) y el vencimiento (`onExpire`, una sola vez por arranque).
 */
export function createInactivityController({
  now = () => Date.now(),
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
  warningMs = INACTIVITY_WARNING_MS,
  onChange = () => {},
  onActivity = () => {},
  onExpire = () => {},
} = {}) {
  let limitMs = null;
  let lastActivity = null;
  let timer = null;
  let expired = false;
  let current = { phase: 'off', deadline: null };

  const cancel = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  const publish = (phase, deadline) => {
    if (current.phase === phase && current.deadline === deadline) return;
    current = { phase, deadline };
    onChange({ phase, deadline, lastActivity });
  };

  const evaluate = () => {
    cancel();
    if (!limitMs || expired) {
      if (!expired) publish('off', null);
      return current.phase;
    }
    const at = now();
    const state = inactivityPhase({ now: at, lastActivity, limitMs, warningMs });
    if (state.phase === 'expired') {
      expired = true;
      publish('expired', state.deadline);
      onExpire({ deadline: state.deadline, lastActivity });
      return 'expired';
    }
    publish(state.phase, state.deadline);
    const next = state.phase === 'active' ? state.warningAt : state.deadline;
    timer = setTimer(evaluate, Math.max(0, next - at));
    return state.phase;
  };

  const phaseAt = (at) => inactivityPhase({ now: at, lastActivity, limitMs, warningMs }).phase;

  return {
    /** Arranca (o reinicia) para una sesión. `lastActivity` permite continuar el plazo tras recargar la página. */
    start({ limitMs: limit, lastActivity: last = null }) {
      cancel();
      expired = false;
      limitMs = limit || null;
      const at = now();
      lastActivity = Number.isFinite(last) && last <= at ? last : at;
      return evaluate();
    },
    stop() {
      cancel();
      limitMs = null;
      lastActivity = null;
      expired = false;
      publish('off', null);
    },
    /** Actividad humana en esta pestaña. Fuera de la fase activa no cuenta: solo comprueba el vencimiento. */
    recordActivity() {
      if (!limitMs || expired) return false;
      const at = now();
      if (phaseAt(at) !== 'active') {
        evaluate();
        return false;
      }
      if (at > lastActivity) lastActivity = at;
      onActivity(lastActivity);
      return true;
    },
    /** Actividad de otra pestaña de la misma sesión (marca de tiempo de su reloj). */
    applyRemoteActivity(at) {
      if (!limitMs || expired || !Number.isFinite(at) || at <= lastActivity) return false;
      const local = now();
      if (at > local + 5000) return false; // marcas del futuro: reloj desajustado o mensaje inválido
      if (inactivityPhase({ now: at, lastActivity, limitMs, warningMs }).phase === 'expired') return false;
      lastActivity = Math.min(at, local);
      evaluate();
      return true;
    },
    /** «Seguir conectado» (o Escape en el aviso): reinicia el plazo si aún no venció. */
    continueSession() {
      if (!limitMs || expired) return false;
      const at = now();
      if (phaseAt(at) === 'expired') {
        evaluate();
        return false;
      }
      lastActivity = at;
      onActivity(lastActivity);
      evaluate();
      return true;
    },
    /** Reanudación (pestaña visible, foco, despertar, conexión) o comprobación periódica: nunca reinicia el plazo. */
    check: () => evaluate(),
    get state() {
      return { ...current, lastActivity, limitMs, expired };
    },
  };
}
