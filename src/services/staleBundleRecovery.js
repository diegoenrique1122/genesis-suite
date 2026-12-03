// Recuperación ante un paquete antiguo tras una publicación nueva.
// Los módulos llevan hash en el nombre y cada publicación sustituye el conjunto completo. Una pestaña abierta antes de publicar
// puede pedir un módulo que ya no existe: Cloudflare responde con index.html (alternativa SPA) y el import() dinámico falla.
// Vite emite entonces `vite:preloadError`; aquí se recarga UNA vez la página para obtener el index.html vigente (que nunca se
// guarda en caché: Cache-Control max-age=0 y el service worker no intercepta peticiones). Si el fallo se repite en poco
// tiempo, no se recarga de nuevo (sin bucles) y el error sigue su curso normal.
export const STALE_BUNDLE_RELOAD_KEY = 'genesis:stale-bundle-reload-at';
export const STALE_BUNDLE_RELOAD_WINDOW_MS = 30_000;

export function shouldReloadForStaleBundle(storage, now = Date.now()) {
  let last;
  try { last = Number(storage?.getItem(STALE_BUNDLE_RELOAD_KEY) ?? 0) || 0; } catch { return false; }
  if (now - last < STALE_BUNDLE_RELOAD_WINDOW_MS) return false;
  try { storage?.setItem(STALE_BUNDLE_RELOAD_KEY, String(now)); } catch { return false; }
  return true;
}

export function installStaleBundleRecovery(win = globalThis.window, storage = globalThis.sessionStorage) {
  if (!win?.addEventListener) return () => {};
  const onPreloadError = (event) => {
    if (!shouldReloadForStaleBundle(storage)) return;
    event.preventDefault();
    win.location.reload();
  };
  win.addEventListener('vite:preloadError', onPreloadError);
  return () => win.removeEventListener('vite:preloadError', onPreloadError);
}
