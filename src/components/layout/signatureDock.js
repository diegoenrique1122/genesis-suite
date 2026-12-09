// F7.3 de diciembre · Una sola firma de la plataforma a la vez. Con el Command Center montado y una ventana de escritorio
// (≥ 1024 px, donde se ve la barra lateral), la firma va acoplada al pie de la barra lateral y la flotante no se dibuja; en
// cualquier otro caso (móvil, portal del atleta, otras pantallas) se mantiene la flotante de siempre.
import { useSyncExternalStore } from 'react';

const DESKTOP_QUERY = '(min-width: 1024px)';
let docks = 0;
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());

/** El Command Center registra su hueco al montarse; devuelve la función que lo retira al desmontarse. */
export function registerSignatureDock() {
  docks += 1;
  emit();
  return () => {
    docks = Math.max(0, docks - 1);
    emit();
  };
}

const subscribeDocks = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useSignatureDocked = () => useSyncExternalStore(subscribeDocks, () => docks > 0, () => false);

const desktopMatch = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DESKTOP_QUERY) : null);
const subscribeDesktop = (listener) => {
  const media = desktopMatch();
  if (!media) return () => {};
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
};
export const useDesktopViewport = () => useSyncExternalStore(subscribeDesktop, () => Boolean(desktopMatch()?.matches), () => false);
