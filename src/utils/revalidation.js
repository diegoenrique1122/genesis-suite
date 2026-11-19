// Revalidación de una lectura del servidor sin Realtime: se vuelve a leer cuando el usuario regresa a la pestaña (visibilitychange/focus),
// cuando la red se recupera (online) y, mientras la pestaña está visible, cada cierto tiempo (para cruzar el cambio de día o de vigencia).
// El servidor sigue siendo la autoridad: esta utilidad solo decide CUÁNDO volver a preguntar, nunca qué mostrar.
//
// Comportamiento real (sin prometer horas exactas: el navegador puede retrasar temporizadores y la red puede tardar o fallar):
// - Nunca solapa dos lecturas y no actúa con la pestaña oculta (ni lee ni programa lecturas; al volver a verla, el propio evento revalida).
// - visibilitychange/focus y el temporizador respetan un intervalo mínimo. Si el evento llega DENTRO de ese intervalo no se pierde: se programa UN
//   solo intento posterior, cuando se cumpla el intervalo desde la última lectura; más eventos mientras tanto no programan más intentos.
// - Si un evento llega mientras hay una lectura en curso, se programa UN intento posterior tras terminarla (la lectura en curso pudo empezar antes del cambio).
// - `online` salta el intervalo (la red acaba de volver) y cancela cualquier intento programado, porque ya lee.
// - Un intento posterior que se dispara con la pestaña oculta se descarta; el siguiente evento de visibilidad lo reemplaza.
// - stop() quita los oyentes y los temporizadores; después de stop() no se vuelve a llamar a `refresh`.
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
  setDelay = (fn, ms) => setTimeout(fn, ms),
  clearDelay = (id) => clearTimeout(id),
} = {}) {
  let stopped = false;
  let inFlight = false;
  let pending = false; // hubo un evento que no pudo leer; hace falta UN intento posterior
  let deferred = null;
  let last = now();
  const hidden = () => Boolean(doc) && doc.visibilityState === 'hidden';

  const cancelDeferred = () => {
    if (deferred !== null) {
      clearDelay(deferred);
      deferred = null;
    }
  };
  const scheduleDeferred = () => {
    if (stopped || deferred !== null) return; // un solo intento programado a la vez
    const wait = Math.max(0, last + minIntervalMs - now());
    deferred = setDelay(() => {
      deferred = null;
      void trigger();
    }, wait);
  };

  async function trigger({ force = false } = {}) {
    if (stopped) return false;
    if (hidden()) return false; // sin actividad en pestaña oculta; el siguiente evento de visibilidad revalida
    if (inFlight) {
      pending = true;
      return false;
    }
    const t = now();
    if (!force && t - last < minIntervalMs) {
      pending = true;
      scheduleDeferred();
      return false;
    }
    cancelDeferred();
    pending = false;
    inFlight = true;
    last = t;
    try {
      await refresh();
    } catch {
      // Quien llama informa sus propios errores; aquí solo se evita que una lectura fallida detenga las siguientes.
    } finally {
      inFlight = false;
      if (pending && !stopped) scheduleDeferred();
    }
    return true;
  }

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
      cancelDeferred();
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      win?.removeEventListener?.('focus', onFocus);
      win?.removeEventListener?.('online', onOnline);
      clearTimer(timer);
    },
  };
}
