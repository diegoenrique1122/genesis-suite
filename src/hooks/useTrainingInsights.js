// F5 · Lectura de public.genesis_training_insights para un atleta (Historial y Entreno la usan por separado al abrirse).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { createTrainingInsightsService, toTrainingInsightsError } from '../services/trainingInsightsService.js';

/** Lectura del servidor para un atleta. Cada pestaña lee al abrirse; «Actualizar» vuelve a pedirla. */
export function useTrainingInsights(athleteId, client = supabase) {
  const service = useMemo(() => createTrainingInsightsService(client), [client]);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ key: null, status: 'loading', data: null, error: null });
  const key = `${athleteId}|${revision}`;

  useEffect(() => {
    if (!athleteId) return undefined;
    let active = true;
    Promise.resolve()
      .then(() => service.read(athleteId))
      .then((data) => { if (active) setState({ key, status: 'ready', data, error: null }); })
      .catch((error) => { if (active) setState({ key, status: 'error', data: null, error: toTrainingInsightsError(error) }); });
    return () => { active = false; };
  }, [service, athleteId, key]);

  const reload = useCallback(() => setRevision((current) => current + 1), []);
  // Durante una recarga del MISMO atleta se conserva la lectura anterior (marcada como «refreshing») para no desmontar el
  // editor ni perder su aviso; nunca se muestran datos de otro atleta.
  const stale = state.status === 'ready' && state.data?.athlete_id === athleteId;
  const current = state.key === key ? { ...state, refreshing: false }
    : stale ? { ...state, refreshing: true } : { status: 'loading', data: null, error: null, refreshing: false };
  return { ...current, reload, service };
}
