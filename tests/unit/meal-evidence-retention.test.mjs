// F6.1 · Función interna de retención de fotos de comida: lógica pura con un servidor y un Storage simulados que reproducen
// el contrato SQL (PLAN reclama, CONFIRM archiva solo si el objeto ya no existe). Fallos parciales, reintentos, caídas entre
// borrado y confirmación, idempotencia, rutas no canónicas, ejecución desactivada y validación de la petición.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BATCH,
  RetentionError,
  errorCode,
  parseRetentionRequest,
  runRetention,
} from '../../supabase/functions/genesis-meal-evidence-retention/retention.js';

const A = '11111111-1111-4111-8111-111111111111';
const meal = (n) => `${A}/daily_meals/meal-${n}.webp`; // formato anterior a F3
const f3meal = (n) => `${A}/daily_meals/2026-12-0${n}/desayuno_0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0${n}.webp`; // formato de F3
const tally = (out) => (out.results ?? []).reduce((acc, result) => ({ ...acc, [result]: (acc[result] ?? 0) + 1 }), {});

// Servidor simulado: objetos en Storage + filas de ciclo de vida; reproduce las reglas de la RPC de F6.1.
function fakeServer({ objects = [], due = [], executeEnabled = true, extraClaim = [] } = {}) {
  const storage = new Set(objects);
  const rows = new Map(due.map((path) => [path, { state: 'ACTIVE', attempts: 0, claimed: false, lastError: null }]));
  const calls = [];
  let runs = 0;
  const rpc = async (name, { p_action: action, p_payload: payload }) => {
    calls.push({ name, action, payload: structuredClone(payload) });
    if (name !== 'genesis_meal_evidence_purge') return { data: null, error: { message: 'unknown' } };
    if (action === 'PLAN') {
      runs += 1;
      const runId = `run-${runs}`;
      const candidates = [...rows.entries()].filter(([, row]) => row.state === 'ACTIVE').map(([path]) => ({ path }));
      if (!payload.claim) return { data: { runId, policyVersion: 'f6-docker-72h-24h', executeEnabled, candidates, ambiguous: [], counts: { candidates: candidates.length } }, error: null };
      if (!executeEnabled && payload.mode === 'EXECUTE') return { data: null, error: { message: 'GENESIS_MEAL_EVIDENCE_EXECUTION_DISABLED' } };
      const claimed = candidates.slice(0, payload.limit);
      for (const { path } of claimed) rows.get(path).claimed = runId;
      return { data: { runId, claimed: [...claimed, ...extraClaim.map((path) => ({ path }))] }, error: null };
    }
    if (action === 'CONFIRM') {
      const results = payload.results.map(({ path, outcome, error }) => {
        const row = rows.get(path);
        if (!row || row.claimed !== payload.run_id) return { path, result: 'NOT_CLAIMED' };
        row.claimed = false;
        if (outcome === 'FAILED') { row.attempts += 1; row.lastError = error; return { path, result: 'FAILED' }; }
        if (storage.has(path)) return { path, result: 'STILL_PRESENT' };
        row.state = 'ARCHIVED';
        return { path, result: 'ARCHIVED' };
      });
      for (const row of rows.values()) if (row.claimed === payload.run_id) row.claimed = false; // final: libera lo no confirmado
      // Mismo formato que la RPC real: recuentos por resultado de Storage y resultado por ruta.
      const outcomeOf = (path) => payload.results.find((r) => r.path === path)?.outcome;
      const archived = results.filter((r) => r.result === 'ARCHIVED');
      const counts = {
        deleted: archived.filter((r) => outcomeOf(r.path) === 'DELETED').length,
        absent: archived.filter((r) => outcomeOf(r.path) === 'ABSENT').length,
        failed: results.filter((r) => r.result === 'FAILED').length,
        stillPresent: results.filter((r) => r.result === 'STILL_PRESENT').length,
      };
      return { data: { runId: payload.run_id, counts, results }, error: null };
    }
    return { data: null, error: { message: 'unknown action' } };
  };
  const removeCalls = [];
  const remover = (behaviour = 'ok') => async (paths) => {
    removeCalls.push([...paths]);
    if (behaviour === 'throw') throw Object.assign(new Error('network down'), { name: 'FetchError' });
    if (behaviour === 'error') return { data: null, error: { statusCode: '503', message: `cannot delete ${paths[0]}` } };
    const removed = [];
    for (const path of paths) {
      if (behaviour === 'partial' && removed.length >= 1) continue; // Storage solo borra el primero
      if (storage.delete(path)) removed.push({ name: path });
    }
    return { data: removed, error: null };
  };
  return { rpc, remover, storage, rows, calls, removeCalls };
}

test('petición: DRY_RUN y lote máximo por defecto; modos y límites estrictos', () => {
  assert.deepEqual(parseRetentionRequest(undefined), { mode: 'DRY_RUN', limit: MAX_BATCH });
  assert.deepEqual(parseRetentionRequest({ mode: 'execute_synthetic', limit: 3 }), { mode: 'EXECUTE_SYNTHETIC', limit: 3 });
  for (const bad of [{ mode: 'PURGE' }, { limit: 0 }, { limit: 51 }, { limit: 2.5 }, { limit: '10x' }, { mode: 'DRY_RUN', path: meal(1) }]) {
    assert.throws(() => parseRetentionRequest(bad), (e) => e instanceof RetentionError && e.code === 'RETENTION_REQUEST_INVALID');
  }
});

test('códigos de error estables y sin datos (nunca la ruta ni el mensaje libre)', () => {
  assert.equal(errorCode({ statusCode: '503', message: `cannot delete ${meal(1)}` }), 'STORAGE_503');
  assert.equal(errorCode({ name: 'FetchError' }), 'STORAGE_FETCHERROR');
  assert.match(errorCode({ code: 'x'.repeat(200) }), /^[A-Z0-9_]{1,60}$/);
  assert.equal(errorCode(null), 'STORAGE_STORAGE_ERROR');
});

test('DRY_RUN no reclama ni borra: solo recuentos', async () => {
  const s = fakeServer({ objects: [meal(1), meal(2)], due: [meal(1), meal(2)] });
  const out = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'DRY_RUN', limit: 50 });
  assert.equal(out.candidates, 2);
  assert.equal(s.removeCalls.length, 0);
  assert.deepEqual(s.calls.map((c) => c.action), ['PLAN']);
  assert.equal(s.calls[0].payload.claim, undefined);
  assert.equal(s.storage.size, 2);
  assert.ok(!JSON.stringify(out).includes('daily_meals'), 'la respuesta no expone rutas');
});

test('EXECUTE con la política desactivada: 409 y nada se borra', async () => {
  const s = fakeServer({ objects: [meal(1)], due: [meal(1)], executeEnabled: false });
  await assert.rejects(runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE', limit: 5 }),
    (e) => e.code === 'RETENTION_EXECUTION_DISABLED' && e.status === 409);
  assert.equal(s.removeCalls.length, 0);
  assert.equal(s.storage.size, 1);
});

test('borrado normal (formatos F3 y anterior): DELETED → ARCHIVED; la segunda pasada es idempotente (no llama a Storage)', async () => {
  const s = fakeServer({ objects: [meal(1), f3meal(2)], due: [meal(1), f3meal(2)] });
  const first = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  assert.deepEqual(tally(first), { ARCHIVED: 2 });
  assert.equal(s.storage.size, 0);
  const confirm = s.calls.find((c) => c.action === 'CONFIRM');
  assert.deepEqual(confirm.payload.results.map((r) => r.outcome), ['DELETED', 'DELETED']);
  const second = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  assert.equal(second.claimed, 0);
  assert.equal(s.removeCalls.length, 1, 'sin candidatos no hay llamada a Storage');
});

test('lote acotado: solo se reclama y borra el límite pedido', async () => {
  const paths = [1, 2, 3, 4, 5].map(meal);
  const s = fakeServer({ objects: paths, due: paths });
  const out = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 2 });
  assert.equal(out.claimed, 2);
  assert.equal(s.removeCalls[0].length, 2);
  assert.equal(s.storage.size, 3);
});

test('fallo parcial: lo que Storage no borró y sigue existiendo queda STILL_PRESENT (activo) y se reintenta', async () => {
  const s = fakeServer({ objects: [meal(1), meal(2), meal(3)], due: [meal(1), meal(2), meal(3)] });
  const first = await runRetention({ rpc: s.rpc, removeObjects: s.remover('partial') }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  assert.deepEqual(tally(first), { ARCHIVED: 1, STILL_PRESENT: 2 });
  assert.equal([...s.rows.values()].filter((r) => r.state === 'ACTIVE').length, 2);
  const retry = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  assert.deepEqual(tally(retry), { ARCHIVED: 2 });
  assert.equal(s.storage.size, 0);
});

test('error de Storage (respuesta o excepción): FAILED con código saneado, sin archivar; el reintento lo completa', async () => {
  for (const behaviour of ['error', 'throw']) {
    const s = fakeServer({ objects: [meal(1)], due: [meal(1)] });
    const out = await runRetention({ rpc: s.rpc, removeObjects: s.remover(behaviour) }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
    assert.deepEqual(tally(out), { FAILED: 1 });
    const row = s.rows.get(meal(1));
    assert.equal(row.state, 'ACTIVE');
    assert.equal(row.attempts, 1);
    assert.match(row.lastError, /^STORAGE_[A-Z0-9_]+$/);
    assert.ok(!row.lastError.includes('daily_meals'));
    const retry = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
    assert.deepEqual(tally(retry), { ARCHIVED: 1 });
  }
});

test('caída entre el borrado y la confirmación: la siguiente pasada confirma la ausencia (ABSENT → ARCHIVED)', async () => {
  const s = fakeServer({ objects: [meal(1)], due: [meal(1)] });
  const crashingRpc = async (name, args) => {
    if (args.p_action === 'CONFIRM') return { data: null, error: { message: 'connection reset' } };
    return s.rpc(name, args);
  };
  await assert.rejects(runRetention({ rpc: crashingRpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 }),
    (e) => e.code === 'RETENTION_RPC_CONFIRM_FAILED' && e.status === 502);
  assert.equal(s.storage.size, 0, 'el objeto ya se borró');
  assert.equal(s.rows.get(meal(1)).state, 'ACTIVE', 'sin confirmación el SQL no cambia');
  s.rows.get(meal(1)).claimed = false; // vence la reserva de 10 min
  const retry = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  const confirm = s.calls.filter((c) => c.action === 'CONFIRM').pop();
  assert.deepEqual(confirm.payload.results.map((r) => r.outcome), ['ABSENT']);
  assert.deepEqual(tally(retry), { ARCHIVED: 1 });
});

test('referencia cambiada en paralelo: si el objeto vuelve a existir, el servidor no archiva (STILL_PRESENT)', async () => {
  const s = fakeServer({ objects: [meal(1)], due: [meal(1)] });
  const racing = async (paths) => {
    const result = await s.remover()(paths);
    s.storage.add(meal(1)); // otra escritura vuelve a subir el mismo objeto antes de confirmar
    return result;
  };
  const out = await runRetention({ rpc: s.rpc, removeObjects: racing }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  assert.deepEqual(tally(out), { STILL_PRESENT: 1 });
  assert.equal(s.rows.get(meal(1)).state, 'ACTIVE');
});

test('rutas no canónicas o heredadas ambiguas nunca llegan a Storage', async () => {
  const ambiguous = [`${A}/week_0/front.webp`, `${A}/daily_meals/../week_1/x.webp`, 'daily_meals/x.webp', `${A}/daily_meals/sub/x.webp`, `${A}/daily_meals/2026-12-01/extra/x.webp`, `${A}/daily_meals/2026-1-01/x.webp`, `${A}/daily_meals/..`, `${A}/daily_meals/a..webp`, null];
  const s = fakeServer({ objects: [meal(1)], due: [meal(1)], extraClaim: ambiguous });
  const out = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  assert.equal(out.rejected, ambiguous.length);
  assert.deepEqual(s.removeCalls, [[meal(1)]]);
});

test('solo rutas rechazadas: no se llama a Storage y se libera la reserva', async () => {
  const s = fakeServer({ extraClaim: [`${A}/week_2/progress.webp`] });
  const out = await runRetention({ rpc: s.rpc, removeObjects: s.remover() }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  assert.equal(out.rejected, 1);
  assert.equal(s.removeCalls.length, 0);
  assert.deepEqual(s.calls.map((c) => c.action), ['PLAN', 'CONFIRM']);
  assert.deepEqual(s.calls[1].payload.results, []);
});

test('errores de la RPC: código estable sin el mensaje del servidor', async () => {
  const rpc = async () => ({ data: null, error: { message: 'permission denied for table meal_evidence_lifecycle' } });
  await assert.rejects(runRetention({ rpc, removeObjects: async () => ({ data: [] }) }, { mode: 'DRY_RUN', limit: 1 }),
    (e) => e.code === 'RETENTION_RPC_PLAN_FAILED' && e.status === 502 && !e.message.includes('permission'));
});
