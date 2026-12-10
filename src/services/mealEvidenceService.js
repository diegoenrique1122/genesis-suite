// F6.1 · Estado de la evidencia de comidas (activa, revisada y archivada, vencida y archivada) y revisión del coach Élite.
// La foto archivada nunca se pide a Storage: se muestra su estado en texto, así no hay imágenes rotas.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { normalizeMealEvidence } from '../utils/mealEvidence.js';

export { MEAL_EVIDENCE_STATES, mealEvidenceLabel, normalizeMealEvidence } from '../utils/mealEvidence.js';

export async function readMealEvidenceStatus(athleteId, paths, client = supabase) {
  const unique = [...new Set(paths.filter((path) => typeof path === 'string' && path))].slice(0, 200);
  if (!athleteId || !unique.length) return {};
  const { data, error } = await client.rpc('genesis_meal_evidence_status', { p_athlete: athleteId, p_paths: unique });
  if (error) throw error;
  return normalizeMealEvidence(data, unique);
}

export async function markMealEvidenceReviewed({ athleteId, path, requestId = null, client = supabase }) {
  const { data, error } = await client.rpc('genesis_meal_evidence_review', { p_athlete: athleteId, p_path: path, p_request_id: requestId });
  if (error) throw error;
  return data;
}

/**
 * Estado de varias rutas. Si el servidor no responde (p. ej. F6 aún no instalada), devuelve `unknown: true` y la vista
 * conserva el comportamiento anterior (intenta la URL firmada y, si falla, muestra un marcador sin imagen rota).
 */
export function useMealEvidenceStatus(athleteId, paths) {
  const key = useMemo(() => [...new Set(paths.filter(Boolean))].sort().join('\n'), [paths]);
  const [result, setResult] = useState({ key: null, statuses: {}, unknown: false });
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!athleteId || !key) return undefined;
    let active = true;
    readMealEvidenceStatus(athleteId, key.split('\n'))
      .then((statuses) => { if (active) setResult({ key, statuses, unknown: false }); })
      .catch(() => { if (active) setResult({ key, statuses: {}, unknown: true }); });
    return () => { active = false; };
  }, [athleteId, key, revision]);

  const current = result.key === key ? result : { statuses: {}, unknown: false, loading: Boolean(key) };
  return { statuses: current.statuses, unknown: current.unknown, loading: Boolean(current.loading), refresh };
}
