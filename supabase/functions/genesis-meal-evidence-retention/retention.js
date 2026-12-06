// GENESIS OS — F6.1 · Lógica de la función interna de retención de evidencia de comidas (sin dependencias; la usa index.ts en
// Deno y la prueban las unitarias de Node con clientes simulados).
//
// Contrato:
//   · DRY_RUN (por defecto): solo simula (PLAN sin reclamar) y devuelve recuentos; no borra nada.
//   · EXECUTE: reclama un lote acotado (1–50) y borra con la API de Storage. El servidor lo rechaza mientras la política
//     tenga execute_enabled = false (estado de F6: desactivado hasta aprobar la política definitiva).
//   · EXECUTE_SYNTHETIC: igual, pero el servidor solo reclama objetos de cuentas @example.test (pruebas).
//   · El estado SQL solo cambia en CONFIRM, y el servidor archiva solo si el objeto ya no existe en storage.objects.
//   · Cualquier fallo de Storage se confirma como FAILED (reintento en otra ejecución); una caída entre el borrado y la
//     confirmación se recupera en la siguiente ejecución (el servidor vuelve a ofrecer el objeto ausente como ABSENT).

export const RETENTION_BUCKET = 'athlete_evidence';
export const RETENTION_MODES = Object.freeze(['DRY_RUN', 'EXECUTE', 'EXECUTE_SYNTHETIC']);
export const MAX_BATCH = 50;

const MEAL_PATH = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\/daily_meals\/(?:\d{4}-\d{2}-\d{2}\/)?[A-Za-z0-9._-]{1,200}$/;
// Rutas reconocidas: F3 (<atleta>/daily_meals/<AAAA-MM-DD>/<franja>_<uuid>.<ext>) y anterior a F3 (<atleta>/daily_meals/<archivo>).

/** Misma regla que private.genesis_meal_evidence_path_ok (sin la comprobación del atleta, que hace el servidor). */
export const isMealPath = (path) => typeof path === 'string' && MEAL_PATH.test(path) && !path.includes('..');

export class RetentionError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

/** Valida el cuerpo de la petición. Solo acepta { mode?, limit? }. */
export function parseRetentionRequest(body) {
  const value = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const extra = Object.keys(value).filter((key) => !['mode', 'limit'].includes(key));
  if (extra.length) throw new RetentionError('RETENTION_REQUEST_INVALID');
  const mode = value.mode === undefined ? 'DRY_RUN' : String(value.mode).toUpperCase();
  const limit = value.limit === undefined ? MAX_BATCH : Number(value.limit);
  if (!RETENTION_MODES.includes(mode) || !Number.isInteger(limit) || limit < 1 || limit > MAX_BATCH) {
    throw new RetentionError('RETENTION_REQUEST_INVALID');
  }
  return { mode, limit };
}

/** Código de error estable y sin datos (nunca rutas, claves ni mensajes libres). */
export function errorCode(error) {
  const raw = String(error?.code ?? error?.statusCode ?? error?.status ?? error?.name ?? 'STORAGE_ERROR');
  const code = raw.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 60);
  return code ? `STORAGE_${code}`.slice(0, 60) : 'STORAGE_ERROR';
}

async function purge(rpc, action, payload) {
  const { data, error } = await rpc('genesis_meal_evidence_purge', { p_action: action, p_payload: payload });
  if (error) {
    const message = String(error.message ?? '');
    if (message.includes('GENESIS_MEAL_EVIDENCE_EXECUTION_DISABLED')) throw new RetentionError('RETENTION_EXECUTION_DISABLED', 409);
    throw new RetentionError(`RETENTION_RPC_${action}_FAILED`, 502);
  }
  if (!data || typeof data !== 'object') throw new RetentionError(`RETENTION_RPC_${action}_INVALID`, 502);
  return data;
}

/**
 * Ejecuta una pasada.
 * @param {{ rpc: Function, removeObjects: (paths: string[]) => Promise<{data?: Array<{name: string}>|null, error?: unknown}> }} clients
 * @param {{ mode: string, limit: number }} request
 */
export async function runRetention({ rpc, removeObjects }, { mode, limit }) {
  if (mode === 'DRY_RUN') {
    const plan = await purge(rpc, 'PLAN', { limit, mode: 'DRY_RUN' });
    return {
      ok: true,
      mode,
      runId: plan.runId ?? null,
      policyVersion: plan.policyVersion ?? null,
      executeEnabled: Boolean(plan.executeEnabled),
      candidates: Array.isArray(plan.candidates) ? plan.candidates.length : 0,
      ambiguous: Array.isArray(plan.ambiguous) ? plan.ambiguous.length : 0,
      counts: plan.counts ?? {},
    };
  }

  const plan = await purge(rpc, 'PLAN', { limit, mode, claim: true });
  const claimed = Array.isArray(plan.claimed) ? plan.claimed : [];
  // Defensa en profundidad: nunca se envía a Storage una ruta que no sea de comida canónica.
  const paths = claimed.map((item) => item?.path).filter(isMealPath);
  const rejected = claimed.length - paths.length;
  if (!paths.length) {
    const confirm = await purge(rpc, 'CONFIRM', { run_id: plan.runId, results: [], final: true });
    return { ok: true, mode, runId: plan.runId, claimed: claimed.length, rejected, counts: confirm.counts ?? {} };
  }

  let results;
  try {
    const { data, error } = await removeObjects(paths);
    if (error) {
      const code = errorCode(error);
      results = paths.map((path) => ({ path, outcome: 'FAILED', error: code }));
    } else {
      const removed = new Set((Array.isArray(data) ? data : []).map((object) => object?.name));
      // Lo que Storage no devuelve como borrado ya no existía: ABSENT (el servidor comprueba que de verdad no está).
      results = paths.map((path) => ({ path, outcome: removed.has(path) ? 'DELETED' : 'ABSENT' }));
    }
  } catch (error) {
    const code = errorCode(error);
    results = paths.map((path) => ({ path, outcome: 'FAILED', error: code }));
  }

  const confirm = await purge(rpc, 'CONFIRM', { run_id: plan.runId, results, final: true });
  return {
    ok: true,
    mode,
    runId: plan.runId,
    claimed: claimed.length,
    rejected,
    counts: confirm.counts ?? {},
    results: Array.isArray(confirm.results) ? confirm.results.map((item) => item?.result) : [],
  };
}
