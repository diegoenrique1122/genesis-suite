// F7.2 de diciembre · Lectura de la analítica comercial (RPC de solo lectura genesis_commercial_analytics).
// El panel llama aquí SOLO al abrir su vista o al cambiar un filtro efectivo; «Hoy», el tablero, el roster y la ficha no lo usan.
// La caché vive en el panel (por acción y payload): cambiar de medida en cohortes o volver a un filtro ya visto no llama otra vez.
import { CA_RPC, cacheKey } from '../utils/commercialAnalytics.js';

/** Llama a la RPC con un payload ya validado. Devuelve { data } o { error }. */
export async function fetchCommercialAnalytics(client, { action, payload }) {
  const { data, error } = await client.rpc(CA_RPC, { p_action: action, p_payload: payload });
  if (error) return { error };
  return { data };
}

/**
 * Caché acotada por clave (acción + payload) con lecturas en curso compartidas: dos peticiones iguales a la vez hacen una
 * sola llamada. `limit` acota la memoria (se descarta la entrada más antigua).
 */
export function createAnalyticsCache(fetcher, { limit = 24 } = {}) {
  const entries = new Map();
  const inflight = new Map();
  let calls = 0;
  return {
    get calls() { return calls; },
    peek(request) { return entries.get(cacheKey(request.action, request.payload)) ?? null; },
    async load(request, { force = false } = {}) {
      const key = cacheKey(request.action, request.payload);
      if (!force && entries.has(key)) return { data: entries.get(key), cached: true };
      if (inflight.has(key)) return inflight.get(key);
      calls += 1;
      const pending = fetcher(request).then((result) => {
        inflight.delete(key);
        if (!result.error) {
          entries.delete(key);
          entries.set(key, result.data);
          while (entries.size > limit) entries.delete(entries.keys().next().value);
        }
        return { ...result, cached: false };
      }, (error) => {
        inflight.delete(key);
        return { error, cached: false };
      });
      inflight.set(key, pending);
      return pending;
    },
    clear() { entries.clear(); },
  };
}
