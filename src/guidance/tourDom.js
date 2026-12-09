// F7.3 de diciembre · Utilidades de DOM de los recorridos: localizar el control de un paso, su estado y a dónde devolver el foco.
// Los controles se marcan con `data-tour`; si hay varios (barra lateral de escritorio y navegación móvil) vale el visible.

const selector = (target) => `[data-tour="${String(target).replace(/["\\]/g, '')}"]`;
const isShown = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';

/** Primer control visible con ese destino, o null. */
export function findTourTarget(target) {
  if (!target || typeof document === 'undefined') return null;
  for (const node of document.querySelectorAll(selector(target))) {
    if (isShown(node)) return node;
  }
  return null;
}

/** Estado del destino en pantalla: 'visible', 'disabled', 'hidden' (existe pero no se ve) o 'missing'. */
export function probeTourTarget(target) {
  if (!target || typeof document === 'undefined') return 'missing';
  let hidden = false;
  for (const node of document.querySelectorAll(selector(target))) {
    if (!isShown(node)) {
      hidden = true;
      continue;
    }
    return node.disabled || node.getAttribute('aria-disabled') === 'true' ? 'disabled' : 'visible';
  }
  return hidden ? 'hidden' : 'missing';
}

/** Devuelve el foco al control de origen o, si ya no está, a la Ayuda o al contenido principal. */
export function restoreTourFocus(origin) {
  if (typeof document === 'undefined') return null;
  const candidates = [origin, findTourTarget('help'), document.getElementById('genesis-cc-main')];
  for (const node of candidates) {
    if (node?.isConnected && isShown(node) && !node.disabled) {
      node.focus({ preventScroll: true });
      if (document.activeElement === node) return node;
    }
  }
  return null;
}

export const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** Almacenamiento del dispositivo si está disponible (modo privado o bloqueado: null, y nada se guarda). */
export function deviceStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
