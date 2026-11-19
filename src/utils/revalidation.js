// Revalidación de una lectura del servidor sin Realtime: se vuelve a leer cuando el usuario regresa a la pestaña (visibilitychange/focus),
// cuando la red se recupera (online) y, mientras la pestaña está visible, cada cierto tiempo (para cruzar el cambio de día o de vigencia).
// El servidor sigue siendo la autoridad: esta utilidad solo decide CUÁNDO volver a preguntar, nunca qué mostrar.
//
// - Nunca solapa dos lecturas y no dispara con la pestaña oculta.
// - visibilitychange/focus y el temporizador respetan un intervalo mínimo; `online` lo salta (la red acaba de volver).
// - stop() quita los oyentes y el temporizador; después de stop() no se vuelve a llamar a `refresh`.
export const REVALIDATE_MIN_INTERVAL_MS = 20_000;
export const REVALIDATE_PERIOD_MS = 5 * 60_000;

export function startRevalidation({
  refresh,
  minIntervalMs = REVALIDATE_MIN_INTERVAL_MS,
  periodMs = REVALIDATE_PERIOD_MS,
  doc = typeof document === 'undefined' ? undefined : document,
  win = typeof window === 'undefined' ? undefined : window,
  now = () => Date.now(),
  setTimer = (fn, ms) => setInterval(fn, ms),
  clearTimer = (id) => clearInterval(id),
} = {}) {
  let stopped = false;
  let inFlight = false;
  let last = now();
  const hidden = () => Boolean(doc) && doc.visibilityState === 'hidden';

  const trigger = async ({ force = false } = {}) => {
    if (stopped || inFlight || hidden()) return false;
    const t = now();
    if (!force && t - last < minIntervalMs) return false;
    inFlight = true;
    last = t;
    try {
      await refresh();
    } catch {
      // Quien llama informa sus propios errores; aquí solo se evita que una lectura fallida detenga las siguientes.
    } finally {
      inFlight = false;
    }
    return true;
  };

  const onVisibility = () => { void trigger(); };
  const onFocus = () => { void trigger(); };
  const onOnline = () => { void trigger({ force: true }); };

  doc?.addEventListener?.('visibilitychange', onVisibility);
  win?.addEventListener?.('focus', onFocus);
  win?.addEventListener?.('online', onOnline);
  const timer = setTimer(() => { void trigger(); }, periodMs);

  return {
    trigger,
    stop() {
      if (stopped) return;
      stopped = true;
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      win?.removeEventListener?.('focus', onFocus);
      win?.removeEventListener?.('online', onOnline);
      clearTimer(timer);
    },
  };
}
