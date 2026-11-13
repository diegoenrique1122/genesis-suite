import assert from 'node:assert/strict';
import {
  NUTRITION_ERROR_MESSAGES, canManageNutrition, createNutritionPlanService, describeNutritionError, nutritionErrorCode, programWritable, versionActions,
} from '../src/services/nutritionPlanService.js';

// Cliente simulado: registra consultas y RPC, y devuelve datos/errores configurables por tabla o RPC.
function fakeClient({ tables = {}, failTable = '', rpcResult = {}, user = { id: 'user-1' } } = {}) {
  const calls = { from: [], rpc: [] };
  return {
    calls,
    auth: { getUser: async () => (user ? { data: { user }, error: null } : { data: { user: null }, error: new Error('sin sesión') }) },
    from(table) {
      const call = { table, filters: [] };
      calls.from.push(call);
      const query = {
        select() { return query; },
        eq(field, value) { call.filters.push([field, value]); return query; },
        in(field, value) { call.filters.push([field, value]); return query; },
        order() { return query; },
        limit() { return query; },
        maybeSingle() { return query; },
        then(resolve, reject) {
          const error = table === failTable ? new Error('relation does not exist: secreto-interno') : null;
          return Promise.resolve({ data: error ? null : (tables[table] ?? null), error }).then(resolve, reject);
        },
      };
      return query;
    },
    async rpc(name, params) {
      calls.rpc.push({ name, params });
      return rpcResult[name] ?? { data: { status: 'OK' }, error: null };
    },
  };
}

// 1. Códigos y mensajes: solo texto conocido, nunca el mensaje crudo del servidor.
assert.equal(nutritionErrorCode({ message: 'x GENESIS_NUTRITION_STALE_REVISION y' }), 'GENESIS_NUTRITION_STALE_REVISION');
assert.equal(nutritionErrorCode({ details: 'GENESIS_NUTRITION_PENDING_REQUIRED' }), 'GENESIS_NUTRITION_PENDING_REQUIRED');
assert.equal(nutritionErrorCode({ message: 'otra cosa' }), null);
assert.equal(nutritionErrorCode(null), null);
const unknown = describeNutritionError({ message: 'permission denied for table athlete_nutrition_plans (secreto)' });
assert.equal(unknown.code, null);
assert.ok(!unknown.message.includes('secreto') && !unknown.message.includes('athlete_nutrition'));
for (const code of ['GENESIS_NUTRITION_STALE_REVISION', 'GENESIS_NUTRITION_STALE_SELECTION', 'GENESIS_NUTRITION_DRAFT_REQUIRED', 'GENESIS_NUTRITION_PENDING_REQUIRED']) {
  assert.equal(describeNutritionError({ message: code }).refresh, true, code);
}
for (const code of ['GENESIS_NUTRITION_COACH_FORBIDDEN', 'GENESIS_NUTRITION_REVIEW_INVALID', 'GENESIS_NUTRITION_VERSION_EXPIRED']) {
  assert.equal(describeNutritionError({ message: code }).refresh, false, code);
}
// Cada código conocido tiene un mensaje en español y ninguno filtra su identificador.
for (const [code, message] of Object.entries(NUTRITION_ERROR_MESSAGES)) {
  assert.ok(code.startsWith('GENESIS_NUTRITION_') && message.length > 10 && !message.includes('GENESIS_'), code);
}

// 2. Quién ve acciones: super admin y coach EVOLUCION/ELITE; el coach IGNICION y el atleta no.
assert.equal(canManageNutrition({ role: 'SUPER_ADMIN', coachPlan: null }), true);
assert.equal(canManageNutrition({ role: 'COACH', coachPlan: 'ELITE' }), true);
assert.equal(canManageNutrition({ role: 'COACH', coachPlan: 'EVOLUCION' }), true);
assert.equal(canManageNutrition({ role: 'COACH', coachPlan: 'IGNICION' }), false);
assert.equal(canManageNutrition({ role: 'COACH', coachPlan: null }), false);
assert.equal(canManageNutrition({ role: 'ATHLETE', coachPlan: 'ELITE' }), false);

// 3. Programa editable: programado o activo y dentro de su vigencia.
const now = new Date('2026-11-13T12:00:00Z');
const future = '2026-12-01T00:00:00Z';
const past = '2026-11-01T00:00:00Z';
assert.equal(programWritable({ status: 'ACTIVE', ends_at: future }, now), true);
assert.equal(programWritable({ status: 'SCHEDULED', ends_at: future }, now), true);
for (const status of ['PAUSED', 'EXPIRED', 'CANCELLED', 'PENDING_ACTIVATION']) assert.equal(programWritable({ status, ends_at: future }, now), false, status);
assert.equal(programWritable({ status: 'ACTIVE', ends_at: past }, now), false);
assert.equal(programWritable({ status: 'ACTIVE', ends_at: null }, now), false);
assert.equal(programWritable(null, now), false);

// 4. Acciones por estado. No se exige que autor y revisor sean distintos (decisión de producto pendiente).
const program = { status: 'ACTIVE', ends_at: future };
const plan = { active_version_id: 'v-active' };
const act = (status, id = 'v-x', over = {}) => versionActions({ version: { id, status }, plan, program, canManage: true, now, ...over });
assert.deepEqual(act('DRAFT'), ['SUBMIT']);
assert.deepEqual(act('PENDING_REVIEW'), ['APPROVE', 'REJECT']);
assert.deepEqual(act('APPROVED'), ['SELECT']);
assert.deepEqual(act('APPROVED', 'v-active'), [], 'la versión vigente no se vuelve a seleccionar');
assert.deepEqual(act('REJECTED'), []);
assert.deepEqual(act('DRAFT', 'v-x', { canManage: false }), []);
assert.deepEqual(act('DRAFT', 'v-x', { program: { status: 'EXPIRED', ends_at: future } }), []);
assert.deepEqual(act('PENDING_REVIEW', 'v-x', { program: { status: 'ACTIVE', ends_at: past } }), []);

// 5. RPC: nombres y parámetros exactos, con la revisión que el servidor espera.
{
  const client = fakeClient();
  const service = createNutritionPlanService(client);
  const version = { id: 'v1', draft_revision: 3 };
  assert.deepEqual(await service.submitDraft({ programId: 'p1', version }), { ok: true, data: { status: 'OK' } });
  assert.deepEqual(client.calls.rpc[0], { name: 'genesis_submit_nutrition_draft', params: { p_program_id: 'p1', p_version_id: 'v1', p_expected_revision: 3 } });
  await service.reviewVersion({ programId: 'p1', version, decision: 'APPROVED', note: '  ok  ' });
  assert.deepEqual(client.calls.rpc[1], { name: 'genesis_review_nutrition_version', params: { p_program_id: 'p1', p_version_id: 'v1', p_expected_revision: 3, p_decision: 'APPROVED', p_note: 'ok' } });
  await service.selectVersion({ programId: 'p1', plan: { selection_revision: 7 }, version });
  assert.deepEqual(client.calls.rpc[2], { name: 'genesis_select_nutrition_version', params: { p_program_id: 'p1', p_version_id: 'v1', p_expected_selection_revision: 7 } });

  // Una revisión inválida se rechaza sin llamar al servidor.
  const before = client.calls.rpc.length;
  for (const bad of [{ decision: 'APPROVED', note: '   ' }, { decision: 'MAYBE', note: 'x' }, { decision: 'REJECTED', note: 'x'.repeat(4001) }, { decision: 'REJECTED', note: undefined }]) {
    const r = await service.reviewVersion({ programId: 'p1', version, ...bad });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'GENESIS_NUTRITION_REVIEW_INVALID');
  }
  assert.equal(client.calls.rpc.length, before);
}

// 6. Errores del servidor: mensaje conocido, bandera de recarga y sin filtrar texto crudo.
{
  const stale = fakeClient({ rpcResult: { genesis_submit_nutrition_draft: { data: null, error: { message: 'GENESIS_NUTRITION_STALE_REVISION', code: 'P0001' } } } });
  const r = await createNutritionPlanService(stale).submitDraft({ programId: 'p', version: { id: 'v', draft_revision: 1 } });
  assert.deepEqual([r.ok, r.code, r.refresh], [false, 'GENESIS_NUTRITION_STALE_REVISION', true]);
  assert.equal(r.message, NUTRITION_ERROR_MESSAGES.GENESIS_NUTRITION_STALE_REVISION);
  const odd = fakeClient({ rpcResult: { genesis_select_nutrition_version: { data: null, error: { message: 'connection reset by peer 10.0.0.5' } } } });
  const o = await createNutritionPlanService(odd).selectVersion({ programId: 'p', plan: { selection_revision: 0 }, version: { id: 'v' } });
  assert.deepEqual([o.ok, o.code, o.refresh], [false, null, false]);
  assert.ok(!o.message.includes('10.0.0.5'));
}

// 7. Carga del estado: un fallo nunca se convierte en una lista vacía; permisos y alcance correctos.
{
  const base = { users_master: { role: 'COACH', account_status: 'ACTIVE' }, coaches_profile: { b2b_plan: 'ELITE' },
    athlete_programs: { id: 'prog-1', status: 'ACTIVE', service_focus: 'BOTH', ends_at: future },
    athlete_nutrition_plans: { id: 'plan-1', active_version_id: null, selection_revision: 0 },
    athlete_nutrition_plan_versions: [{ id: 'v1', version_number: 1, status: 'DRAFT' }] };
  const ok = fakeClient({ tables: base });
  const s = await createNutritionPlanService(ok).loadCoachState('athlete-9');
  assert.equal(s.canManage, true);
  assert.equal(s.versions.length, 1);
  assert.deepEqual(ok.calls.from.find((c) => c.table === 'athlete_programs').filters[0], ['athlete_id', 'athlete-9']);
  assert.deepEqual(ok.calls.from.find((c) => c.table === 'athlete_nutrition_plans').filters[0], ['program_id', 'prog-1']);
  assert.deepEqual(ok.calls.from.find((c) => c.table === 'athlete_nutrition_plan_versions').filters[0], ['plan_id', 'plan-1']);

  for (const table of ['users_master', 'athlete_programs', 'athlete_nutrition_plans', 'athlete_nutrition_plan_versions']) {
    await assert.rejects(() => createNutritionPlanService(fakeClient({ tables: base, failTable: table })).loadCoachState('a'), /secreto-interno/, table);
  }
  await assert.rejects(() => createNutritionPlanService(fakeClient({ tables: base, user: null })).loadCoachState('a'));

  const ignicion = await createNutritionPlanService(fakeClient({ tables: { ...base, coaches_profile: { b2b_plan: 'IGNICION' } } })).loadCoachState('a');
  assert.equal(ignicion.canManage, false);
  const admin = await createNutritionPlanService(fakeClient({ tables: { ...base, users_master: { role: 'SUPER_ADMIN', account_status: 'ACTIVE' } } })).loadCoachState('a');
  assert.equal(admin.canManage, true);
  const suspended = await createNutritionPlanService(fakeClient({ tables: { ...base, users_master: { role: 'COACH', account_status: 'SUSPENDED' } } })).loadCoachState('a');
  assert.equal(suspended.canManage, false);
  const noProgram = await createNutritionPlanService(fakeClient({ tables: { ...base, athlete_programs: null } })).loadCoachState('a');
  assert.deepEqual([noProgram.program, noProgram.plan, noProgram.versions], [null, null, []]);
  const noPlan = await createNutritionPlanService(fakeClient({ tables: { ...base, athlete_nutrition_plans: null } })).loadCoachState('a');
  assert.deepEqual([noPlan.plan, noPlan.versions], [null, []]);
}

console.log('GENESIS_NUTRITION_PLAN_SERVICE_PASS');
