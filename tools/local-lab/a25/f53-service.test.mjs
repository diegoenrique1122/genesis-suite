// F5.3 - Integración del servicio de ciclo de vida del plan nutricional (src/services/nutritionPlanService.js)
// contra genesis-a25, con sesiones Auth y API reales. Datos ficticios; contraseñas efímeras en memoria.
// Alcance: lo que el panel del coach hace (cargar, enviar, revisar, seleccionar) y su manejo de errores y
// revisiones obsoletas. NO prueba la interfaz React (sin navegador) ni cuentas reales de beta/remoto.
// Los borradores se siembran con la RPC real de guardado: la edición de comidas aún no tiene interfaz.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createNutritionPlanService, NUTRITION_ERROR_MESSAGES, versionActions, programWritable } from '../../../src/services/nutritionPlanService.js';
import { sql, record, results, writeReport } from './harness.mjs';
import { bootstrapLab } from './bootstrap.mjs';

const RUN = randomBytes(3).toString('hex');
const TZ = 'America/New_York';
const A = {};
let P1;
let P2;
let ATH1; // id de athletes_profile (el panel recibe el id de perfil)
let ATH2;
let svc; // servicio con la sesión del coach Elite asignado
let svcAdmin;

const nyDate = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + n * 864e5));
const item = (kcal) => ({ position: 1, food_name: 'Alimento sintetico', quantity: 100, quantity_unit: 'G', calories_kcal: kcal, protein_g: 10, carbs_g: 20, fat_g: 5, nutrient_source: 'COACH_DECLARED' });
const payload = (title) => ({
  title, time_zone: TZ, starts_on: nyDate(-1), ends_on: nyDate(40), target_calories_kcal: 2000, target_protein_g: 150, target_carbs_g: 200, target_fat_g: 60,
  plan_note: 'ficticio', meals: [{ day_type: 'EVERY_DAY', meal_number: 1, title: 'Comida sintetica', local_time: '08:00', instructions: '', items: [item(300)] }],
});
// Siembra de un borrador con la RPC real (equivale a lo que hará el editor de F5.4).
async function seedDraft(client, program, title) {
  const { data, error } = await client.rpc('genesis_save_nutrition_draft', { p_program_id: program, p_version_id: null, p_expected_revision: null, p_payload: payload(title) });
  assert.ok(!error, `seed ${title}: ${error?.message}`);
  return data.version_id;
}
const stateOf = async (service, athlete) => service.loadCoachState(athlete);
const versionOf = (state, id) => state.versions.find((v) => v.id === id);
const dbStatus = (id) => sql(`select status from public.athlete_nutrition_plan_versions where id='${id}';`)[0][0];
const dbActive = (planId) => sql(`select coalesce(active_version_id::text,'-'), selection_revision from public.athlete_nutrition_plans where id='${planId}';`)[0].join('/');

const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
// Un fallo del servidor debe llegar al coach como mensaje conocido en español, nunca como texto crudo.
const verifyFailure = (id, desc, result, code, refresh) => {
  const observed = `ok=${result.ok} code=${result.code} refresh=${result.refresh} mensaje=${result.message}`;
  const ok = result.ok === false && result.code === code && result.refresh === refresh && result.message === NUTRITION_ERROR_MESSAGES[code];
  record(id, desc, `ok=false code=${code} refresh=${refresh} mensaje conocido`, observed, ok);
  assert.ok(ok, `${id}: ${observed}`);
};

describe('F5.3 servicio del plan nutricional con sesiones reales (genesis-a25)', () => {
  before(async () => {
    const boot = await bootstrapLab({ run: RUN, probe: false });
    Object.assign(A, boot.A);
    P1 = boot.P1;
    P2 = boot.P2;
    ATH1 = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
    ATH2 = sql(`select id from public.athletes_profile where user_id='${A.ath2.id}';`)[0][0];
    svc = createNutritionPlanService(A.coachE.client);
    svcAdmin = createNutritionPlanService(A.sa.client);
    console.log(`RUN ${RUN}: fixtures listos para F5.3.`);
  });
  after(() => console.log(`RESUMEN F5.3 RUN ${RUN}: ${results.filter((r) => r.ok).length} PASS, ${results.filter((r) => !r.ok).length} FAIL. Informe: ${writeReport(`f53-${RUN}`)}`));

  let PLAN;
  let V1;
  describe('flujo principal: sembrar, enviar, revisar, seleccionar y sincronizar', () => {
    test('F53-01 sin plan: el coach asignado ve el programa sin versiones y puede gestionar', async () => {
      const s = await stateOf(svc, ATH1);
      verify('F53-01', 'programa propio, sin plan ni versiones, canManage', `${P1}/null/0/true`, `${s.program?.id}/${s.plan}/${s.versions.length}/${s.canManage}`);
    });
    test('F53-02 con un borrador sembrado: una versión DRAFT con acción de enviar', async () => {
      V1 = await seedDraft(A.coachE.client, P1, 'F53 plan v1');
      const s = await stateOf(svc, ATH1);
      PLAN = s.plan.id;
      const v = versionOf(s, V1);
      const actions = versionActions({ version: v, plan: s.plan, program: s.program, canManage: s.canManage });
      verify('F53-02', 'estado DRAFT, revisión 1, acciones', 'DRAFT/1/EDIT,SUBMIT', `${v.status}/${v.draft_revision}/${actions.join(',')}`);
    });
    test('F53-03 enviar a revisión con el servicio', async () => {
      const s = await stateOf(svc, ATH1);
      const r = await svc.submitDraft({ programId: s.program.id, version: versionOf(s, V1) });
      verify('F53-03a', 'el servidor confirma PENDING_REVIEW', 'true/PENDING_REVIEW', `${r.ok}/${r.data?.status}`);
      const after = await stateOf(svc, ATH1);
      const actions = versionActions({ version: versionOf(after, V1), plan: after.plan, program: after.program, canManage: after.canManage });
      verify('F53-03b', 'tras recargar: PENDING_REVIEW con aprobar y rechazar', 'PENDING_REVIEW/APPROVE,REJECT', `${versionOf(after, V1).status}/${actions.join(',')}`);
    });
    test('F53-04 una revisión sin nota se rechaza antes de llegar al servidor', async () => {
      const s = await stateOf(svc, ATH1);
      const r = await svc.reviewVersion({ programId: s.program.id, version: versionOf(s, V1), decision: 'APPROVED', note: '   ' });
      verifyFailure('F53-04a', 'revisión sin nota', r, 'GENESIS_NUTRITION_REVIEW_INVALID', false);
      verify('F53-04b', 'la versión sigue pendiente en la base', 'PENDING_REVIEW', dbStatus(V1));
    });
    test('F53-05 un actor distinto (super admin) aprueba con nota', async () => {
      const s = await stateOf(svcAdmin, ATH1);
      verify('F53-05a', 'el super admin gestiona y ve la versión pendiente', 'true/PENDING_REVIEW', `${s.canManage}/${versionOf(s, V1)?.status}`);
      const r = await svcAdmin.reviewVersion({ programId: s.program.id, version: versionOf(s, V1), decision: 'APPROVED', note: 'aprobado en F5.3' });
      verify('F53-05b', 'el servidor confirma APPROVED', 'true/APPROVED', `${r.ok}/${r.data?.status}`);
      const after = await stateOf(svc, ATH1);
      const actions = versionActions({ version: versionOf(after, V1), plan: after.plan, program: after.program, canManage: after.canManage });
      verify('F53-05c', 'el coach ve APPROVED, la nota y la acción de seleccionar', 'APPROVED/aprobado en F5.3/SELECT', `${versionOf(after, V1).status}/${versionOf(after, V1).review_note}/${actions.join(',')}`);
    });
    test('F53-06 seleccionar y comprobar que el atleta lo recibe (sincronización)', async () => {
      const s = await stateOf(svc, ATH1);
      const r = await svc.selectVersion({ programId: s.program.id, plan: s.plan, version: versionOf(s, V1) });
      verify('F53-06a', 'el servidor confirma la selección', `true/${V1}/1`, `${r.ok}/${r.data?.selected_version_id}/${r.data?.selection_revision}`);
      const after = await stateOf(svc, ATH1);
      const actions = versionActions({ version: versionOf(after, V1), plan: after.plan, program: after.program, canManage: after.canManage });
      verify('F53-06b', 'la versión vigente ya no ofrece seleccionar', `${V1}/`, `${after.plan.active_version_id}/${actions.join(',')}`);
      const seen = await A.ath1.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: P1, p_day_type: 'EVERY_DAY' });
      verify('F53-06c', 'el atleta lee el plan que el coach seleccionó', `EFFECTIVE/${V1}`, `${seen.data?.state}/${seen.data?.effective_plan?.version_id}`);
    });
  });

  describe('revisiones obsoletas (dos vistas del mismo estado, servidor real)', () => {
    test('F53-07 enviar una versión que otra sesión ya envió', async () => {
      const v = await seedDraft(A.coachE.client, P1, 'F53 doble envio');
      const stale = await stateOf(svc, ATH1); // vista del coach
      const other = await stateOf(svcAdmin, ATH1); // vista del super admin
      const first = await svcAdmin.submitDraft({ programId: other.program.id, version: versionOf(other, v) });
      verify('F53-07a', 'la primera sesión envía', 'true', first.ok);
      const second = await svc.submitDraft({ programId: stale.program.id, version: versionOf(stale, v) });
      verifyFailure('F53-07b', 'la sesión con vista antigua intenta enviar', second, 'GENESIS_NUTRITION_DRAFT_REQUIRED', true);
      verify('F53-07c', 'tras recargar la versión figura como pendiente', 'PENDING_REVIEW', versionOf(await stateOf(svc, ATH1), v).status);
    });
    test('F53-08 enviar con una revisión de borrador vieja', async () => {
      const v = await seedDraft(A.coachE.client, P1, 'F53 revision vieja');
      const stale = await stateOf(svc, ATH1);
      const saved = await A.sa.client.rpc('genesis_save_nutrition_draft', { p_program_id: P1, p_version_id: v, p_expected_revision: 1, p_payload: payload('F53 revision vieja editada') });
      assert.ok(!saved.error, saved.error?.message);
      const r = await svc.submitDraft({ programId: stale.program.id, version: versionOf(stale, v) });
      verifyFailure('F53-08a', 'enviar con draft_revision obsoleta', r, 'GENESIS_NUTRITION_STALE_REVISION', true);
      verify('F53-08b', 'la versión sigue en borrador con el contenido nuevo', 'DRAFT/F53 revision vieja editada', `${dbStatus(v)}/${versionOf(await stateOf(svc, ATH1), v).title}`);
    });
    test('F53-09 revisar una versión que otra sesión ya revisó', async () => {
      const v = await seedDraft(A.coachE.client, P1, 'F53 doble revision');
      const sub = await A.coachE.client.rpc('genesis_submit_nutrition_draft', { p_program_id: P1, p_version_id: v, p_expected_revision: 1 });
      assert.ok(!sub.error, sub.error?.message);
      const staleCoach = await stateOf(svc, ATH1);
      const viewAdmin = await stateOf(svcAdmin, ATH1);
      const ok = await svcAdmin.reviewVersion({ programId: P1, version: versionOf(viewAdmin, v), decision: 'APPROVED', note: 'primera revision' });
      verify('F53-09a', 'la primera revisión se aplica', 'true', ok.ok);
      const late = await svc.reviewVersion({ programId: P1, version: versionOf(staleCoach, v), decision: 'REJECTED', note: 'revision tardia' });
      verifyFailure('F53-09b', 'la segunda revisión se rechaza', late, 'GENESIS_NUTRITION_PENDING_REQUIRED', true);
      verify('F53-09c', 'la versión conserva la primera decisión', 'APPROVED', dbStatus(v));
    });
    test('F53-10 seleccionar con una revisión de selección vieja', async () => {
      const vA = await seedDraft(A.coachE.client, P1, 'F53 sel A');
      const vB = await seedDraft(A.coachE.client, P1, 'F53 sel B');
      for (const v of [vA, vB]) {
        assert.ok(!(await A.coachE.client.rpc('genesis_submit_nutrition_draft', { p_program_id: P1, p_version_id: v, p_expected_revision: 1 })).error);
        assert.ok(!(await A.sa.client.rpc('genesis_review_nutrition_version', { p_program_id: P1, p_version_id: v, p_expected_revision: 1, p_decision: 'APPROVED', p_note: 'ok' })).error);
      }
      const stale = await stateOf(svc, ATH1);
      const fresh = await stateOf(svcAdmin, ATH1);
      const win = await svcAdmin.selectVersion({ programId: P1, plan: fresh.plan, version: versionOf(fresh, vA) });
      verify('F53-10a', 'la primera selección se aplica', `true/${vA}`, `${win.ok}/${win.data?.selected_version_id}`);
      const lose = await svc.selectVersion({ programId: P1, plan: stale.plan, version: versionOf(stale, vB) });
      verifyFailure('F53-10b', 'la selección con vista antigua se rechaza', lose, 'GENESIS_NUTRITION_STALE_SELECTION', true);
      verify('F53-10c', 'la versión vigente sigue siendo la ganadora', vA, dbActive(PLAN).split('/')[0]);
    });
  });

  describe('permisos y estados', () => {
    test('F53-11 coach IGNICION: solo lectura y el servidor rechaza sus intentos', async () => {
      const draftP2 = await seedDraft(A.sa.client, P2, 'F53 borrador P2'); // el super admin siembra en el programa del coach básico
      const svcB = createNutritionPlanService(A.coachB.client);
      const s = await stateOf(svcB, ATH2);
      verify('F53-11a', 'coach IGNICION: no gestiona y no ve borradores', 'false/0', `${s.canManage}/${s.versions.length}`);
      const r = await svcB.submitDraft({ programId: P2, version: { id: draftP2, draft_revision: 1 } });
      verifyFailure('F53-11b', 'coach IGNICION intenta enviar (aunque la interfaz no lo ofrezca)', r, 'GENESIS_NUTRITION_COACH_FORBIDDEN', false);
    });
    test('F53-12 coach Elite no asignado no ve el programa; el atleta no gestiona', async () => {
      const s2 = await stateOf(createNutritionPlanService(A.coachE2.client), ATH1);
      verify('F53-12a', 'coach Elite no asignado: sin programa (el panel no se muestra)', 'null', s2.program);
      const sa = await stateOf(createNutritionPlanService(A.ath1.client), ATH1);
      verify('F53-12b', 'atleta: no gestiona', 'false', sa.canManage);
      const r = await createNutritionPlanService(A.ath1.client).submitDraft({ programId: P1, version: { id: V1, draft_revision: 1 } });
      verifyFailure('F53-12c', 'el atleta intenta enviar', r, 'GENESIS_NUTRITION_ACTOR_FORBIDDEN', false);
      const susp = await createNutritionPlanService(A.coachS.client).submitDraft({ programId: P1, version: { id: V1, draft_revision: 1 } });
      verifyFailure('F53-12d', 'coach suspendido intenta enviar', susp, 'GENESIS_NUTRITION_ACTOR_FORBIDDEN', false);
    });
    test('F53-13 programa no editable: sin acciones y el servidor también rechaza', async () => {
      const v = await seedDraft(A.coachE.client, P1, 'F53 programa pausado');
      sql(`update public.athlete_programs set status='PAUSED' where id='${P1}';`);
      try {
        const s = await stateOf(svc, ATH1);
        const actions = versionActions({ version: versionOf(s, v), plan: s.plan, program: s.program, canManage: s.canManage });
        verify('F53-13a', 'programa pausado: no se ofrecen acciones', 'false/', `${programWritable(s.program)}/${actions.join(',')}`);
        const r = await svc.submitDraft({ programId: P1, version: versionOf(s, v) });
        verifyFailure('F53-13b', 'el servidor rechaza enviar en un programa pausado', r, 'GENESIS_NUTRITION_PROGRAM_NOT_WRITABLE', false);
      } finally { sql(`update public.athlete_programs set status='ACTIVE' where id='${P1}';`); }
    });
    test('F53-14 enviar un borrador sin comidas muestra el motivo en español', async () => {
      const { data, error } = await A.coachE.client.rpc('genesis_save_nutrition_draft', { p_program_id: P1, p_version_id: null, p_expected_revision: null, p_payload: { ...payload('F53 vacio'), meals: [] } });
      assert.ok(!error, error?.message);
      const s = await stateOf(svc, ATH1);
      const r = await svc.submitDraft({ programId: P1, version: versionOf(s, data.version_id) });
      verifyFailure('F53-14a', 'enviar sin comidas', r, 'GENESIS_NUTRITION_MEAL_CONTENT_REQUIRED', false);
      verify('F53-14b', 'el borrador sigue en DRAFT', 'DRAFT', dbStatus(data.version_id));
    });
  });
});
