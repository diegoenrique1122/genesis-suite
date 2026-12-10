// F7.3 de diciembre · Contrato de los recorridos guiados (puro, sin DOM ni red).
// - Perfiles: Super Admin, Coach Ignición/Evolución/Élite y Atleta Ignición/Evolución/Élite.
// - Pasos: 4–6 por perfil, cada uno apunta a controles reales marcados con `data-tour`. Un paso que el plan o una compuerta
//   no permiten se omite. Si su control no está en pantalla se prueba el siguiente destino de su lista (p. ej. el botón de la
//   vista que lo contiene); si ninguno está, el paso se omite. Un control deshabilitado se señala con una nota de contexto.
// - Progreso: reductor con START/NEXT/PREV/SKIP; terminar = «completed», Saltar o Escape = «skipped».
// - Persistencia: SOLO { estado, versión } bajo una clave resumida por cuenta y perfil. Nada de contenido de la cuenta,
//   selecciones privadas ni credenciales. Una versión nueva del recorrido vuelve a invitar.
// - La guía explica acciones y enlaces: nunca guarda, aprueba, envía ni cambia nada por el usuario.
import { canCoachManageNutrition, canCoachUseEliteModule } from '../core/entitlements/appEligibility.js';

export const TOUR_STORAGE_PREFIX = 'genesis.guide.tour.v1.';
export const TOUR_MAX_STEPS = 6;
export const TOUR_STATUSES = Object.freeze(['completed', 'skipped']);
export const TOUR_PROFILES = Object.freeze([
  'SUPER_ADMIN', 'COACH_IGNICION', 'COACH_EVOLUCION', 'COACH_ELITE', 'ATHLETE_IGNICION', 'ATHLETE_EVOLUCION', 'ATHLETE_ELITE',
]);
/** Versión vigente de cada recorrido: subirla vuelve a mostrar la invitación (lo guardado con otra versión no cuenta). */
export const TOUR_VERSIONS = Object.freeze(Object.fromEntries(TOUR_PROFILES.map((profile) => [profile, 1])));

const PLANS = ['IGNICION', 'EVOLUCION', 'ELITE'];

/** Familia del perfil (catálogo de pasos y textos). */
export function tourFamily(profile) {
  if (profile === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (/^COACH_(IGNICION|EVOLUCION|ELITE)$/.test(String(profile))) return 'COACH';
  if (/^ATHLETE_(IGNICION|EVOLUCION|ELITE)$/.test(String(profile))) return 'ATHLETE';
  return null;
}

/**
 * Perfil del recorrido del Command Center del coach. El Super Admin en modo coach opera con capacidades Élite (como
 * getEntitlements). Un coach sin plan reconocido no tiene recorrido.
 */
export function coachTourProfile({ role = 'COACH', coachPlan = null } = {}) {
  if (role === 'SUPER_ADMIN') return 'COACH_ELITE';
  if (role !== 'COACH' || !PLANS.includes(coachPlan)) return null;
  return `COACH_${coachPlan}`;
}

/** Perfil del recorrido del portal del atleta (los pasos dependen de las apps efectivas, no solo del plan). */
export function athleteTourProfile({ athletePlan = null } = {}) {
  return `ATHLETE_${PLANS.includes(athletePlan) ? athletePlan : 'IGNICION'}`;
}

// ------------------------------------------------------------------------------------------------ catálogo de pasos
// targets: destinos `data-tour` en orden de preferencia. when: elegibilidad por plan, apps o compuertas.
// optional: solo entra si queda hueco dentro del máximo.
const STEPS = Object.freeze({
  // Los pasos de «Hoy» van juntos: fuera de esa vista, borradores y tablero se explican sobre el botón «Hoy» (sin navegar:
  // abrir la vista leería datos y registraría una métrica, y la guía no hace nada por el usuario).
  COACH: Object.freeze([
    { id: 'today', targets: ['nav-TODAY'] },
    { id: 'drafts', targets: ['today-queue-REVIEWS', 'nav-TODAY'], when: (c) => c.manageNutrition },
    { id: 'reviews', targets: ['today-queue-REVIEWS', 'nav-TODAY'], when: (c) => !c.manageNutrition },
    { id: 'board', targets: ['today-layout', 'nav-TODAY'] },
    { id: 'palette', targets: ['search'] },
    { id: 'training', targets: ['nav-TRACKING'] },
    { id: 'analytics', targets: ['nav-ANALYTICS'], when: (c) => c.analytics },
    { id: 'brand', targets: ['settings'], when: (c) => !c.analytics && c.whiteLabel },
  ]),
  ATHLETE: Object.freeze([
    { id: 'apps', targets: ['athlete-apps'] },
    { id: 'trainerPro', targets: ['app-trainerPro'], when: (c) => c.apps.trainerPro },
    { id: 'architect', targets: ['app-architect'], when: (c) => c.apps.architect },
    { id: 'discipline', targets: ['app-discipline'], when: (c) => c.apps.discipline },
    { id: 'womens', targets: ['app-hormonal'], when: (c) => c.apps.hormonal },
    { id: 'chat', targets: ['app-chat'], when: (c) => c.chat },
    { id: 'help', targets: ['help'], optional: true },
  ]),
  SUPER_ADMIN: Object.freeze([
    { id: 'overview', targets: ['nav-DASHBOARD'] },
    { id: 'licenses', targets: ['admin-requests', 'nav-DASHBOARD'] },
    { id: 'analytics', targets: ['nav-ANALYTICS'] },
    { id: 'palette', targets: ['search'] },
    { id: 'signout', targets: ['signout'] },
  ]),
});

export const tourCatalog = (family) => STEPS[family] || [];

/** Contexto normalizado: plan, permisos efectivos y compuertas (nada de contenido de la cuenta). */
export function normalizeTourContext(profile, context = {}) {
  const family = tourFamily(profile);
  const plan = String(profile || '').split('_').slice(1).join('_') || null;
  const apps = context.apps || {};
  const role = context.role || (family === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : family === 'COACH' ? 'COACH' : 'ATHLETE');
  return {
    family,
    plan: family === 'SUPER_ADMIN' ? null : plan,
    role,
    manageNutrition: family === 'COACH' && canCoachManageNutrition({ role, coachPlan: plan }),
    // La pantalla que monta el recorrido puede afinar la marca con la compuerta real de Ajustes (p. ej. Super Admin en modo coach).
    whiteLabel: family === 'COACH' && (typeof context.whiteLabel === 'boolean'
      ? context.whiteLabel
      : canCoachUseEliteModule({ role, coachPlan: plan, module: 'whiteLabel' })),
    // «Embudos y cohortes» es solo de Coach Élite; la pantalla confirma además que la vista está autorizada.
    analytics: family === 'COACH' && plan === 'ELITE' && context.analytics === true,
    apps: {
      trainerPro: apps.trainerPro === true,
      architect: apps.architect === true,
      discipline: apps.discipline === true,
      hormonal: apps.hormonal === true,
    },
    chat: context.chat !== false,
    v2Write: context.v2Write === true,
  };
}

/** Primer destino disponible: 'visible' o 'disabled' (un control oculto o ausente pasa al siguiente). */
function resolveTarget(targets, probe) {
  for (const target of targets) {
    const state = probe(target);
    if (state === 'visible' || state === 'disabled') return { target, state };
  }
  return null;
}

/**
 * Pasos del recorrido para un perfil. `context.probe(target)` informa del estado del control en pantalla
 * ('visible' | 'disabled' | 'hidden' | 'missing'); sin sonda se asume visible (pruebas de contrato).
 * Devuelve como mucho TOUR_MAX_STEPS pasos: [{ id, family, target, state }].
 */
export function selectTourSteps(profile, context = {}) {
  const family = tourFamily(profile);
  if (!family) return [];
  const c = normalizeTourContext(profile, context);
  const probe = typeof context.probe === 'function' ? context.probe : () => 'visible';
  const eligible = [];
  for (const def of STEPS[family]) {
    if (def.when && !def.when(c)) continue;
    const resolved = resolveTarget(def.targets, probe);
    if (!resolved) continue;
    eligible.push({ id: def.id, family, target: resolved.target, state: resolved.state, optional: Boolean(def.optional) });
  }
  const required = eligible.filter((step) => !step.optional).slice(0, TOUR_MAX_STEPS);
  let room = TOUR_MAX_STEPS - required.length;
  return eligible
    .filter((step) => {
      if (!step.optional) return required.includes(step);
      if (room <= 0) return false;
      room -= 1;
      return true;
    })
    .map((step) => ({ id: step.id, family: step.family, target: step.target, state: step.state }));
}

// ------------------------------------------------------------------------------------------------ progreso
export const TOUR_IDLE = Object.freeze({ status: 'idle', index: 0, total: 0 });

export function tourReducer(state = TOUR_IDLE, action = {}) {
  switch (action.type) {
    case 'START':
      return Number.isInteger(action.total) && action.total > 0 ? { status: 'running', index: 0, total: action.total } : TOUR_IDLE;
    case 'NEXT':
      if (state.status !== 'running') return state;
      return state.index + 1 >= state.total ? { ...state, status: 'completed' } : { ...state, index: state.index + 1 };
    case 'PREV':
      if (state.status !== 'running') return state;
      return { ...state, index: Math.max(0, state.index - 1) };
    case 'SKIP':
      return state.status === 'running' ? { ...state, status: 'skipped' } : state;
    case 'RESET':
      return TOUR_IDLE;
    default:
      return state;
  }
}

export function tourProgress(state) {
  const total = Math.max(0, state?.total || 0);
  const current = total ? Math.min(total, (state?.index || 0) + 1) : 0;
  return { current, total, first: current <= 1, last: total > 0 && current === total };
}

// ------------------------------------------------------------------------------------------------ persistencia
// cyrb53 (dominio público): resumen determinista de 53 bits. No es criptografía: solo evita guardar el identificador en claro
// y separa cuentas y perfiles en el mismo dispositivo.
function cyrb53(text, seed = 0) {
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

/** Clave por cuenta y perfil; null sin cuenta o con un perfil desconocido. */
export function tourStorageKey(userId, profile) {
  if (!userId || typeof userId !== 'string' || !TOUR_PROFILES.includes(profile)) return null;
  const text = `${userId}|${profile}`;
  return `${TOUR_STORAGE_PREFIX}${cyrb53(text, 11)}${cyrb53(text, 2027)}`;
}

/** Registro guardado ({ status, version }) o null si no hay, no es válido o es de otra versión del recorrido. */
export function readTourRecord(storage, userId, profile) {
  const key = tourStorageKey(userId, profile);
  if (!key || !storage) return null;
  let raw;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!TOUR_STATUSES.includes(value?.s) || value?.v !== TOUR_VERSIONS[profile]) return null;
    return { status: value.s, version: value.v };
  } catch {
    return null;
  }
}

/** Guarda SOLO el estado final y la versión. Devuelve false si no se pudo (p. ej. almacenamiento bloqueado). */
export function writeTourRecord(storage, userId, profile, status) {
  const key = tourStorageKey(userId, profile);
  if (!key || !storage || !TOUR_STATUSES.includes(status)) return false;
  try {
    storage.setItem(key, JSON.stringify({ s: status, v: TOUR_VERSIONS[profile] }));
    return true;
  } catch {
    return false;
  }
}

/** La invitación inicial solo aparece si el recorrido vigente no se completó ni se saltó en esta cuenta y perfil. */
export const shouldInviteTour = (record) => !record;

// ------------------------------------------------------------------------------------------------ colocación de la tarjeta
const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Posición de la tarjeta del paso respecto al control resaltado (coordenadas de la ventana). Sin destino: centrada.
 * Para controles de la columna izquierda (barra lateral) se prefiere la derecha; si no, debajo, encima y, como último
 * recurso, anclada abajo.
 */
export function placeTourCard({ target = null, card, viewport, margin = 12, gap = 12 } = {}) {
  const vw = viewport?.width || 0;
  const vh = viewport?.height || 0;
  const cw = Math.min(card?.width || 0, Math.max(0, vw - margin * 2));
  const ch = card?.height || 0;
  if (!target) return { side: 'center', top: Math.max(margin, (vh - ch) / 2), left: Math.max(margin, (vw - cw) / 2) };
  const right = vw - (target.left + target.width) - gap - margin;
  const below = vh - (target.top + target.height) - gap - margin;
  const above = target.top - gap - margin;
  const sideTop = clamp(target.top, margin, vh - ch - margin);
  const alignedLeft = clamp(target.left, margin, vw - cw - margin);
  const leftRail = target.left + target.width <= vw * 0.35;
  if (leftRail && right >= cw) return { side: 'right', top: sideTop, left: target.left + target.width + gap };
  if (below >= ch) return { side: 'below', top: target.top + target.height + gap, left: alignedLeft };
  if (above >= ch) return { side: 'above', top: target.top - gap - ch, left: alignedLeft };
  if (right >= cw) return { side: 'right', top: sideTop, left: target.left + target.width + gap };
  return { side: 'bottom', top: Math.max(margin, vh - ch - margin), left: alignedLeft };
}
