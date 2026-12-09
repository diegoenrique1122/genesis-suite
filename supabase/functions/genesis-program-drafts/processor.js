// GENESIS OS — F7.6 · Procesador de borradores automáticos (lógica pura; la función Edge solo la envuelve).
//
// Reclama UNA tarea cada vez (public.genesis_program_draft_worker CLAIM con arriendo), pide su contexto al servidor, calcula
// con la copia idéntica del motor de src/ y entrega el resultado (COMMIT_NUTRITION o COMMIT_TRAINING). El servidor vuelve a
// validar todo: revisión vigente, permisos, cifras, alergias y zona. Este código nunca aprueba, activa, envía correos ni avisos,
// ni borra. Se detiene al agotar el lote o el presupuesto de tiempo; lo que no termina espera a la siguiente pasada.
// Respuesta: recuentos y códigos, sin datos de atletas.
import { proposalPayload } from '../_shared/genesis-engine/services/nutritionProposalService.js';
import { legacyFoodPreferences } from '../_shared/genesis-engine/utils/legacyFoodPreferences.js';
import { buildTrainingDraft } from '../_shared/genesis-engine/utils/trainingDraftEngine.js';

export const DEFAULT_BUDGET_MS = 25000;
export const MAX_TASKS = 20;
const WORKER = 'genesis_program_draft_worker';

export class ProcessorError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

// Cuerpo de la petición: {} o { limit: 1..20 }. Nada más.
export function parseProcessorRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new ProcessorError('PROGRAM_DRAFTS_REQUEST_INVALID');
  const keys = Object.keys(body);
  if (keys.some((key) => key !== 'limit')) throw new ProcessorError('PROGRAM_DRAFTS_REQUEST_INVALID');
  if (body.limit === undefined) return { limit: null };
  if (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > MAX_TASKS) throw new ProcessorError('PROGRAM_DRAFTS_REQUEST_INVALID');
  return { limit: body.limit };
}

const codeOf = (value) => String(value || 'UNKNOWN').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 60) || 'UNKNOWN';

async function call(rpc, action, payload) {
  const { data, error } = await rpc(WORKER, { p_action: action, p_payload: payload });
  if (error) {
    const text = [error.message, error.details, error.hint].filter(Boolean).join(' ');
    throw new ProcessorError(codeOf(text.match(/GENESIS_[A-Z_]+/)?.[0] ?? 'RPC_ERROR'), 502);
  }
  return data;
}

// Cuerpo de FULFILL igual que el navegador (createNutritionProposalService().generate) con las entradas del servidor.
export function nutritionFulfillPayload(context) {
  const { survey, catalog, proposal, zone } = context;
  const { payload } = proposalPayload({
    survey,
    profile: survey?.profile || {},
    catalog: Array.isArray(catalog) ? catalog : [],
    foodGroups: legacyFoodPreferences(survey?.legacyPreferences),
    precisionMode: proposal?.precisionMode,
    timeZone: zone.timeZone,
    timeZoneSource: zone.source,
    now: new Date(context.now),
    clarifications: proposal?.allergyClarifications ?? [],
  });
  if (zone.confirmed) payload.time_zone_confirmed = true;
  return payload;
}

export function trainingResult(context) {
  const draft = buildTrainingDraft({ inputs: context.inputs ?? {}, now: context.now });
  return { status: draft.status, plan: draft.plan, rationale: draft.rationale, engineVersion: draft.engineVersion,
    rulesVersion: draft.rulesVersion };
}

// Resultado compacto de una tarea (sin identificadores de atletas).
const outcomeOf = (result) => {
  if (!result || result.ok === false) return result?.code === 'LEASE_LOST' ? 'LEASE_LOST' : 'ERROR';
  if (result.state === 'DONE') return result.outcome || 'DONE';
  return result.state || 'DONE';
};

async function processTask(rpc, task) {
  const lease = { taskId: task.taskId, leaseId: task.leaseId };
  const context = await call(rpc, 'CONTEXT', lease);
  if (!context || context.ok === false || context.skip || context.state) return outcomeOf(context);
  let action;
  let payload;
  try {
    if (context.service === 'TRAINING') {
      action = 'COMMIT_TRAINING';
      payload = { ...lease, result: trainingResult(context) };
    } else if (context.service === 'NUTRITION') {
      action = 'COMMIT_NUTRITION';
      payload = { ...lease, proposalId: context.proposal.id, proposalRevision: context.proposal.revision,
        fulfill: nutritionFulfillPayload(context) };
    } else {
      throw new Error('service');
    }
  } catch {
    return outcomeOf(await call(rpc, 'FAIL', { ...lease, code: 'ENGINE_ERROR' }));
  }
  return outcomeOf(await call(rpc, action, payload));
}

// Una pasada: hasta `limit` tareas (o el lote del servidor) dentro de `budgetMs`.
export async function runProgramDrafts({ rpc, clock = () => Date.now() }, { limit = null, budgetMs = DEFAULT_BUDGET_MS } = {}) {
  const started = clock();
  const outcomes = {};
  let claimed = 0;
  let errors = 0;
  let enabled = true;
  let max = limit;
  while ((max === null || claimed < max) && clock() - started < budgetMs) {
    const batch = await call(rpc, 'CLAIM', { limit: 1 });
    enabled = batch?.enabled !== false;
    if (max === null) max = Math.min(MAX_TASKS, Number(batch?.batchSize) || 8);
    const task = Array.isArray(batch?.tasks) ? batch.tasks[0] : null;
    if (!enabled || !task) break;
    claimed += 1;
    let outcome;
    try {
      outcome = await processTask(rpc, task);
    } catch (error) {
      errors += 1;
      outcome = error instanceof ProcessorError ? error.code : 'ERROR';
      // El servidor recupera el arriendo vencido (reintento con espera); un FAIL explícito acorta la espera si responde.
      try { await call(rpc, 'FAIL', { taskId: task.taskId, leaseId: task.leaseId, code: outcome }); } catch { /* el arriendo vence */ }
    }
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
  }
  return { ok: true, enabled, claimed, outcomes, errors, elapsedMs: clock() - started };
}
