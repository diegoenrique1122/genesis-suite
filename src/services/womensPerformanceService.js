import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';

export const WOMENS_PERFORMANCE_PATH = '/client/womens-performance';
export const WOMENS_FOCUS = {
  TRAINING: 'Entrenamiento',
  NUTRITION: 'Nutrición',
  RECOVERY: 'Recuperación y disciplina',
};

export async function womensPerformanceRequest(operation, args) {
  const { data, error } = await supabase.rpc(`genesis_womens_performance_${operation}`, args);
  if (error) throw error;
  return data;
}

export function useWomensPerformance({ enabled = true, athleteId = null } = {}) {
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((current) => current + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let request = 0;
    const read = async () => {
      const attempt = ++request;
      try {
        const data = await womensPerformanceRequest('read', { p_athlete: athleteId });
        if (active && attempt === request) setResult({ athleteId, revision, data, failed: false });
      } catch {
        if (active && attempt === request) setResult({ athleteId, revision, data: null, failed: true });
      }
    };
    void read();
    window.addEventListener('focus', read);
    const timer = athleteId ? window.setInterval(read, 30000) : null;
    return () => {
      active = false;
      window.removeEventListener('focus', read);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [enabled, athleteId, revision]);

  const current = enabled && result?.athleteId === athleteId && result.revision === revision ? result : null;
  // F6: mientras se recarga se conservan los últimos datos de la MISMA atleta (sin desmontar «Mi ruta» ni perder su mensaje).
  const shown = current ?? (enabled && result?.athleteId === athleteId && !result.failed ? result : null);
  return { data: shown?.data ?? null, failed: Boolean(current?.failed), loading: enabled && !current, refresh };
}
