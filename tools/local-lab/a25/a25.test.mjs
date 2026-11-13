// F5.2 - Validación autenticada de nutrición A2.5 contra genesis-a25 (sesiones Auth y API reales).
// Datos ficticios; contraseñas efímeras en memoria; nada de claves ni tokens se imprime ni se guarda.
// Reutiliza los contratos A2.1-A2.3 ya cerrados; no repite la batería transaccional A2.3.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  CFG, REPO, assertTarget, labEnv, sql, sleep, holdProgramLock, waitForLockWaiters, record, results, writeReport,
} from './harness.mjs';

const RUN = randomBytes(3).toString('hex');
const TZ = 'America/New_York';
const NOAUTH = { auth: { persistSession: false, autoRefreshToken: false } };
const A = {}; // actores: { id, email, client }
let env;
let anon;
let P1;
let P2;
let PLAN1;
let origP1;
let INT0; // referencia de integridad del laboratorio aislado (tras cargar fixtures, antes de la primera RPC)
let INT1;

const nyDate = (offsetDays) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + offsetDays * 864e5));
const cell = (q) => sql(q)[0]?.[0];

const item = (position, name, kcal) => ({
  position, food_name: name, quantity: 100, quantity_unit: 'G', calories_kcal: kcal,
  protein_g: 10, carbs_g: 20, fat_g: 5, nutrient_source: 'COACH_DECLARED',
});
const meal = (day_type, meal_number, title) => ({
  day_type, meal_number, title, local_time: '08:00', instructions: '', items: [item(1, `${title} base`, 300)],
});
const payload = (title, over = {}) => ({
  title, time_zone: TZ, starts_on: nyDate(-1), ends_on: nyDate(40),
  target_calories_kcal: 2000, target_protein_g: 150, target_carbs_g: 200, target_fat_g: 60, plan_note: 'ficticio',
  meals: [meal('EVERY_DAY', 1, 'Desayuno sintetico'), meal('EVERY_DAY', 2, 'Almuerzo sintetico'), meal('TRAINING_DAY', 1, 'Pre-entreno sintetico')],
  ...over,
});

const save = (c, prog, ver, rev, p) => c.rpc('genesis_save_nutrition_draft', { p_program_id: prog, p_version_id: ver, p_expected_revision: rev, p_payload: p });
const submit = (c, prog, ver, rev) => c.rpc('genesis_submit_nutrition_draft', { p_program_id: prog, p_version_id: ver, p_expected_revision: rev });
const review = (c, prog, ver, rev, decision, note) => c.rpc('genesis_review_nutrition_version', { p_program_id: prog, p_version_id: ver, p_expected_revision: rev, p_decision: decision, p_note: note });
const select = (c, prog, ver, rev) => c.rpc('genesis_select_nutrition_version', { p_program_id: prog, p_version_id: ver, p_expected_selection_revision: rev });
const read = (c, prog, day = 'EVERY_DAY') => c.rpc('genesis_get_effective_nutrition_plan', { p_program_id: prog, p_day_type: day });
// El constructor de supabase-js solo envía la petición al encadenar then(): así se lanza en el momento.
const fire = (builder) => builder.then((r) => r);

const text = ({ data, error }) => (error ? `${error.code} ${error.message}` : `OK ${JSON.stringify(data).slice(0, 140)}`);

async function expectErr(id, desc, builder, re) {
  const r = await builder;
  const observed = text(r);
  const ok = !!r.error && re.test(`${r.error.code} ${r.error.message}`);
  record(id, desc, String(re), observed, ok);
  assert.ok(ok, `${id}: ${observed}`);
}
async function expectOk(id, desc, builder, check, expected) {
  const r = await builder;
  const observed = text(r);
  const ok = !r.error && !!check(r.data);
  record(id, desc, expected, observed, ok);
  assert.ok(ok, `${id}: ${observed}`);
  return r.data;
}
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};

// Autor: coach Elite asignado. Revisor: super admin. Devuelve el id de una versión APROBADA.
async function makeApproved(title, over = {}) {
  const s = await save(A.coachE.client, P1, null, null, payload(title, over));
  assert.ok(!s.error, `makeApproved/save ${text(s)}`);
  const id = s.data.version_id;
  const u = await submit(A.coachE.client, P1, id, 1);
  assert.ok(!u.error, `makeApproved/submit ${text(u)}`);
  const r = await review(A.sa.client, P1, id, 1, 'APPROVED', 'aprobado en prueba A2.5');
  assert.ok(!r.error, `makeApproved/review ${text(r)}`);
  return id;
}
const selRev = () => Number(cell(`select selection_revision from public.athlete_nutrition_plans where id='${PLAN1}';`));
const nutritionDigest = () => cell(`select md5(concat_ws('|',
  (select coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'') from public.athlete_nutrition_plans t),
  (select coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'') from public.athlete_nutrition_plan_versions t),
  (select coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'') from public.athlete_nutrition_meals t),
  (select coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'') from public.athlete_nutrition_meal_items t)));`);
const legacyDigest = () => cell(`select md5(concat_ws('|',${['users_master', 'coaches_profile', 'athletes_profile', 'athlete_training_sessions', 'daily_logs', 'athlete_daily_metrics']
  .map((t) => `(select coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'') from public.${t} t)`).join(',')}));`);
const integritySnapshot = () => ({
  captured_at: new Date().toISOString(),
  legacy: legacyDigest(),
  programs_sin_updated_at: cell("select md5(coalesce(jsonb_agg(to_jsonb(t) - 'updated_at' order by id)::text,'')) from public.athlete_programs t;"),
});
const snap = (d) => ({
  state: d?.state, selected_version_id: d?.selected_version_id, selection_revision: d?.selection_revision,
  version_id: d?.effective_plan?.version_id, meals: d?.effective_plan?.meals?.length,
});
const setP1 = (set) => sql(`update public.athlete_programs set ${set} where id='${P1}';`);
const restoreP1 = () => setP1(`status='ACTIVE', service_focus='BOTH', starts_at='${origP1.starts}', ends_at='${origP1.ends}'`);

// Dos llamadas simultáneas con solapamiento verificable: una sesión de control retiene FOR UPDATE sobre
// el programa; ambas RPC deben quedar bloqueadas (pg_stat_activity) antes de liberar el bloqueo.
async function overlap(id, fn, programId, launchers) {
  const holder = await holdProgramLock(programId);
  let pending;
  let waiters = [];
  let readMs = null;
  let during = null;
  const pre = await read(A.ath1.client, P1); // estado esperado: las escrituras bloqueadas aún no confirmaron nada
  assert.ok(!pre.error, `${id}: lectura previa ${text(pre)}`);
  try {
    pending = launchers.map((l) => fire(l()));
    waiters = await waitForLockWaiters(fn, launchers.length);
    // Control de no bloqueo de lecturas, mientras las escrituras esperan.
    if (waiters.length === launchers.length) {
      const t0 = Date.now();
      during = await Promise.race([fire(read(A.ath1.client, P1)), sleep(8000).then(() => 'TIMEOUT')]);
      readMs = during === 'TIMEOUT' ? 'TIMEOUT' : Date.now() - t0;
    }
  } finally {
    await holder.release();
  }
  const out = await Promise.all(pending);
  const distinct = new Set(waiters.map((w) => w.pid)).size;
  // Con dos esperas sobre la misma fila, la primera espera al propietario (Lock:transactionid) y la
  // segunda espera a la primera (Lock:tuple); la cadena completa debe terminar en la sesión de control.
  const pids = new Set(waiters.map((w) => w.pid));
  const blocked = waiters.every((w) => w.event.startsWith('Lock:') && w.blockers.length > 0
    && w.blockers.every((b) => b === holder.pid || pids.has(b))) && waiters.some((w) => w.blockers.includes(holder.pid));
  const ok = waiters.length === launchers.length && distinct === launchers.length && blocked;
  record(`${id}.overlap`, 'solapamiento verificado: ambas RPC bloqueadas a la vez, la cadena termina en la sesión de control',
    `${launchers.length} backends distintos en espera de Lock, cadena de bloqueo hasta pid ${holder.pid}`,
    `${waiters.length} backends [${waiters.map((w) => `${w.pid}:${w.event}<-${w.blockers.join('+')}`).join(', ')}]; `, ok);
  assert.ok(ok, `${id}: solapamiento no verificado`);
  // La lectura debe terminar a tiempo, sin error, y mostrar el estado previo (sin efectos de escrituras sin confirmar).
  const expectedSnap = JSON.stringify(snap(pre.data));
  const gotSnap = typeof readMs === 'number' ? JSON.stringify(snap(during.data)) : String(readMs);
  const readOk = typeof readMs === 'number' && !during.error && during.data?.state === 'EFFECTIVE' && gotSnap === expectedSnap;
  record(`${id}.read`, 'lectura del atleta durante el bloqueo: sin error y con el estado previo', `sin error, EFFECTIVE, ${expectedSnap}`,
    typeof readMs === 'number' ? `${during.error ? `ERROR ${during.error.code} ${during.error.message}` : 'sin error'}, ${gotSnap} (${readMs} ms)` : 'TIMEOUT', readOk);
  assert.ok(readOk, `${id}: lectura durante el bloqueo incorrecta`);
  return out;
}

describe('F5.2 A2.5 autenticada (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    env = labEnv();
    anon = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
    const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, NOAUTH);
    const pw = {};
    const names = ['sa', 'coachE', 'coachE2', 'coachB', 'coachS', 'ath1', 'ath2'];
    for (const n of names) {
      pw[n] = randomBytes(18).toString('base64url');
      const email = `a25-${RUN}-${n.toLowerCase()}@a25.test`;
      const { data, error } = await admin.auth.admin.createUser({ email, password: pw[n], email_confirm: true });
      assert.ok(!error, `createUser ${n}: ${error?.message}`);
      A[n] = { id: data.user.id, email };
    }
    // Usuario de sondeo para documentar el comportamiento del alta (T00).
    const probe = await admin.auth.admin.createUser({
      email: `a25-${RUN}-probe@a25.test`, password: randomBytes(18).toString('base64url'), email_confirm: true,
      user_metadata: { genesis_registration_type: 'ATHLETE' },
    });
    assert.ok(!probe.error, `createUser probe: ${probe.error?.message}`);
    A.probe = { id: probe.data.user.id };

    sql(readFileSync(resolve(REPO, 'tools/local-lab/a25/fixtures.sql'), 'utf8'), {
      sa_id: A.sa.id, sa_email: A.sa.email, coache_id: A.coachE.id, coache_email: A.coachE.email,
      coache2_id: A.coachE2.id, coache2_email: A.coachE2.email, coachb_id: A.coachB.id, coachb_email: A.coachB.email,
      coachs_id: A.coachS.id, coachs_email: A.coachS.email, ath1_id: A.ath1.id, ath1_email: A.ath1.email,
      ath2_id: A.ath2.id, ath2_email: A.ath2.email,
    });
    for (const n of names) {
      const client = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
      const { error } = await client.auth.signInWithPassword({ email: A[n].email, password: pw[n] });
      assert.ok(!error, `signIn ${n}: ${error?.message}`);
      A[n].client = client;
    }
    P1 = cell(`select p.id from public.athlete_programs p join public.athletes_profile a on a.id=p.athlete_id where a.user_id='${A.ath1.id}';`);
    P2 = cell(`select p.id from public.athlete_programs p join public.athletes_profile a on a.id=p.athlete_id where a.user_id='${A.ath2.id}';`);
    const [starts, ends] = sql(`select starts_at::text, ends_at::text from public.athlete_programs where id='${P1}';`)[0];
    origP1 = { starts, ends };
    INT0 = integritySnapshot();
    console.log(`RUN ${RUN}: fixtures listos (7 actores ficticios, 2 programas).`);
  });

  after(() => {
    const file = writeReport(RUN, { integrity: { alcance: `solo laboratorio aislado ${CFG.id}`, inicio: INT0, final: INT1 } });
    const fails = results.filter((r) => !r.ok).length;
    console.log(`RESUMEN RUN ${RUN}: ${results.length - fails} PASS, ${fails} FAIL. Informe: ${file}`);
  });

  describe('T - alta y sesiones', () => {
    test('T00 el trigger de alta no existe: el alta Auth no crea perfiles', () => {
      const triggers = Number(cell("select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid where c.relnamespace='auth'::regnamespace and not t.tgisinternal;"));
      const rows = Number(cell(`select (select count(*) from public.users_master where id='${A.probe.id}')+(select count(*) from public.athletes_profile where user_id='${A.probe.id}');`));
      verify('T00', 'triggers en auth.users / filas creadas para un alta con genesis_registration_type=ATHLETE', '0 / 0', `${triggers} / ${rows}`);
    });
    test('T01 cada sesión Auth real corresponde a su actor', async () => {
      for (const n of ['sa', 'coachE', 'coachE2', 'coachB', 'coachS', 'ath1', 'ath2']) {
        const { data, error } = await A[n].client.auth.getUser();
        verify(`T01.${n}`, 'getUser devuelve el id del fixture', A[n].id, error ? error.message : data.user.id);
      }
    });
    test('T02 anónimo no puede ejecutar las RPC', async () => {
      await expectErr('T02.read', 'anon lee plan efectivo', read(anon, P1), /42501|permission denied/i);
      await expectErr('T02.save', 'anon guarda borrador', save(anon, P1, null, null, payload('x')), /42501|permission denied/i);
    });
    test('T03 el esquema private no está expuesto por la API', async () => {
      const r = await A.coachE.client.schema('private').rpc('genesis_nutrition_write', { p_action: 'SAVE', p_program_id: P1, p_version_id: null, p_expected_revision: null, p_payload: {} });
      const observed = text(r);
      const ok = !!r.error && /PGRST106|schema|not found|invalid/i.test(`${r.error.code} ${r.error.message}`);
      record('T03', 'RPC private.genesis_nutrition_write vía REST', 'rechazo (esquema no expuesto)', observed, ok);
      assert.ok(ok, observed);
    });
  });

  let V1;
  let VSELF;
  let VEMPTY;
  describe('A - autoría y revisión', () => {
    test('A01-A06 actores no autorizados no pueden crear borradores', async () => {
      await expectErr('A01', 'atleta propietario guarda', save(A.ath1.client, P1, null, null, payload('x')), /GENESIS_NUTRITION_ACTOR_FORBIDDEN/);
      await expectErr('A02', 'otro atleta guarda', save(A.ath2.client, P1, null, null, payload('x')), /GENESIS_NUTRITION_ACTOR_FORBIDDEN/);
      await expectErr('A03a', 'coach básico no asignado guarda en P1', save(A.coachB.client, P1, null, null, payload('x')), /GENESIS_NUTRITION_COACH_FORBIDDEN/);
      await expectErr('A03b', 'coach IGNICION guarda en su propio programa P2', save(A.coachB.client, P2, null, null, payload('x')), /GENESIS_NUTRITION_COACH_FORBIDDEN/);
      await expectErr('A04', 'coach Elite no asignado guarda', save(A.coachE2.client, P1, null, null, payload('x')), /GENESIS_NUTRITION_COACH_FORBIDDEN/);
      await expectErr('A05', 'coach suspendido guarda', save(A.coachS.client, P1, null, null, payload('x')), /GENESIS_NUTRITION_ACTOR_FORBIDDEN/);
      verify('A06', 'ningún intento rechazado creó un plan en P1 ni P2', 0, cell(`select count(*) from public.athlete_nutrition_plans where program_id in ('${P1}','${P2}');`));
    });
    test('A07-A11 coach Elite asignado crea y valida borradores', async () => {
      const d = await expectOk('A07', 'coach Elite asignado crea borrador', save(A.coachE.client, P1, null, null, payload('A25 plan v1')),
        (x) => x.status === 'DRAFT' && x.draft_revision === 1, 'status DRAFT, draft_revision 1');
      V1 = d.version_id;
      PLAN1 = d.plan_id;
      verify('A07b', 'authored_by es la identidad del token', A.coachE.id, cell(`select authored_by from public.athlete_nutrition_plan_versions where id='${V1}';`));
      await expectErr('A08', 'revisión obsoleta', save(A.coachE.client, P1, V1, 7, payload('A25 plan v1')), /GENESIS_NUTRITION_STALE_REVISION/);
      await expectErr('A09', 'payload con authored_by suplantado', save(A.coachE.client, P1, V1, 1, { ...payload('A25 plan v1'), authored_by: A.sa.id }), /GENESIS_NUTRITION_PAYLOAD_FIELD_INVALID/);
      const bad = payload('A25 plan v1'); bad.meals[0].items[0].quantity = -2;
      await expectErr('A10', 'ítem inválido revierte todo el guardado', save(A.coachE.client, P1, V1, 1, bad), /^23514 /);
      verify('A10b', 'draft_revision sigue en 1 tras el rechazo', 1, cell(`select draft_revision from public.athlete_nutrition_plan_versions where id='${V1}';`));
      const e = await expectOk('A11a', 'borrador sin comidas', save(A.coachE.client, P1, null, null, payload('A25 vacio', { meals: [] })), (x) => x.status === 'DRAFT', 'status DRAFT');
      VEMPTY = e.version_id;
      await expectErr('A11b', 'enviar borrador sin comidas', submit(A.coachE.client, P1, VEMPTY, 1), /GENESIS_NUTRITION_MEAL_CONTENT_REQUIRED/);
      verify('A11c', 'el borrador sin comidas sigue DRAFT', 'DRAFT', cell(`select status from public.athlete_nutrition_plan_versions where id='${VEMPTY}';`));
    });
    test('A12-A16 envío y revisión por actores distintos', async () => {
      await expectErr('A12a', 'atleta envía', submit(A.ath1.client, P1, V1, 1), /GENESIS_NUTRITION_ACTOR_FORBIDDEN/);
      await expectErr('A12b', 'coach Elite no asignado envía', submit(A.coachE2.client, P1, V1, 1), /GENESIS_NUTRITION_COACH_FORBIDDEN/);
      await expectOk('A12c', 'coach asignado envía', submit(A.coachE.client, P1, V1, 1), (x) => x.status === 'PENDING_REVIEW', 'status PENDING_REVIEW');
      await expectErr('A13', 'guardar tras enviar', save(A.coachE.client, P1, V1, 1, payload('A25 plan v1')), /GENESIS_NUTRITION_DRAFT_REQUIRED/);
      await expectErr('A14a', 'atleta revisa', review(A.ath1.client, P1, V1, 1, 'APPROVED', 'x'), /GENESIS_NUTRITION_ACTOR_FORBIDDEN/);
      await expectErr('A14b', 'coach básico revisa', review(A.coachB.client, P1, V1, 1, 'APPROVED', 'x'), /GENESIS_NUTRITION_COACH_FORBIDDEN/);
      await expectErr('A14c', 'coach Elite no asignado revisa', review(A.coachE2.client, P1, V1, 1, 'APPROVED', 'x'), /GENESIS_NUTRITION_COACH_FORBIDDEN/);
      await expectErr('A14d', 'revisión sin nota', review(A.sa.client, P1, V1, 1, 'APPROVED', '   '), /GENESIS_NUTRITION_REVIEW_INVALID/);
      await expectErr('A14e', 'decisión inválida', review(A.sa.client, P1, V1, 1, 'MAYBE', 'nota'), /GENESIS_NUTRITION_REVIEW_INVALID/);
      await expectOk('A15', 'super admin aprueba', review(A.sa.client, P1, V1, 1, 'APPROVED', 'aprobado en prueba A2.5'), (x) => x.status === 'APPROVED', 'status APPROVED');
      verify('A15b', 'reviewed_by es la identidad del token del revisor', A.sa.id, cell(`select reviewed_by from public.athlete_nutrition_plan_versions where id='${V1}';`));
      await expectErr('A16', 'revisar de nuevo una versión ya revisada', review(A.sa.client, P1, V1, 1, 'REJECTED', 'otra vez'), /GENESIS_NUTRITION_PENDING_REQUIRED/);
    });
    test('A17 comportamiento observado: el mismo coach puede crear, enviar y revisar', async () => {
      const s = await save(A.coachE.client, P1, null, null, payload('A25 autorevision'));
      VSELF = s.data.version_id;
      await submit(A.coachE.client, P1, VSELF, 1);
      const r = await review(A.coachE.client, P1, VSELF, 1, 'APPROVED', 'autorevision observada');
      const ok = !r.error && r.data.status === 'APPROVED';
      record('A17', 'autor = revisor (coach Elite asignado) en la misma versión',
        'el contrato actual no separa autor y revisor (permitido)', text(r), ok);
      assert.ok(ok, text(r));
    });
  });

  describe('S - selección', () => {
    test('S01-S07 selección con revisión optimista y permisos', async () => {
      await expectErr('S01', 'seleccionar un borrador', select(A.coachE.client, P1, VEMPTY, 0), /GENESIS_NUTRITION_APPROVED_REQUIRED/);
      await expectErr('S02', 'revisión de selección obsoleta', select(A.coachE.client, P1, V1, 5), /GENESIS_NUTRITION_STALE_SELECTION/);
      await expectErr('S03a', 'atleta selecciona', select(A.ath1.client, P1, V1, 0), /GENESIS_NUTRITION_ACTOR_FORBIDDEN/);
      await expectErr('S03b', 'coach básico selecciona', select(A.coachB.client, P1, V1, 0), /GENESIS_NUTRITION_COACH_FORBIDDEN/);
      await expectErr('S03c', 'coach Elite no asignado selecciona', select(A.coachE2.client, P1, V1, 0), /GENESIS_NUTRITION_COACH_FORBIDDEN/);
      await expectErr('S03d', 'coach suspendido selecciona', select(A.coachS.client, P1, V1, 0), /GENESIS_NUTRITION_ACTOR_FORBIDDEN/);
      await expectOk('S04', 'coach asignado selecciona v1', select(A.coachE.client, P1, V1, 0),
        (x) => x.selected_version_id === V1 && x.selection_revision === 1 && x.selected_by === A.coachE.id, 'selection_revision 1, selected_by = coach');
      await expectOk('S05', 'reseleccionar la misma versión es idempotente', select(A.coachE.client, P1, V1, 1), (x) => x.selection_revision === 1, 'selection_revision 1');
      await expectErr('S06', 'cliente obsoleto intenta volver a una selección anterior', select(A.coachE.client, P1, VSELF, 0), /GENESIS_NUTRITION_STALE_SELECTION/);
      await expectOk('S07a', 'super admin selecciona otra versión', select(A.sa.client, P1, VSELF, 1), (x) => x.selection_revision === 2 && x.selected_by === A.sa.id, 'selection_revision 2, selected_by = super admin');
      await expectOk('S07b', 'coach vuelve a v1', select(A.coachE.client, P1, V1, 2), (x) => x.selection_revision === 3 && x.selected_version_id === V1, 'selection_revision 3');
    });
  });

  describe('R - lectura efectiva', () => {
    test('R01-R04 aislamiento y resolución del tipo de día', async () => {
      const d = await expectOk('R01', 'atleta propietario lee EVERY_DAY', read(A.ath1.client, P1, 'EVERY_DAY'),
        (x) => x.state === 'EFFECTIVE' && x.effective_plan.meals.length === 2 && x.effective_plan.resolved_day_type === 'EVERY_DAY', 'EFFECTIVE, 2 comidas EVERY_DAY');
      assert.equal(d.selected_version_id, V1);
      await expectOk('R02a', 'TRAINING_DAY reemplaza el conjunto completo', read(A.ath1.client, P1, 'TRAINING_DAY'),
        (x) => x.effective_plan.resolved_day_type === 'TRAINING_DAY' && x.effective_plan.meals.length === 1, 'TRAINING_DAY, 1 comida');
      await expectOk('R02b', 'REST_DAY sin comidas propias cae a EVERY_DAY', read(A.ath1.client, P1, 'REST_DAY'),
        (x) => x.effective_plan.resolved_day_type === 'EVERY_DAY' && x.effective_plan.meals.length === 2, 'EVERY_DAY, 2 comidas');
      await expectOk('R03a', 'coach asignado lee', read(A.coachE.client, P1), (x) => x.state === 'EFFECTIVE', 'EFFECTIVE');
      await expectOk('R03b', 'super admin lee', read(A.sa.client, P1), (x) => x.state === 'EFFECTIVE', 'EFFECTIVE');
      await expectErr('R03c', 'otro atleta lee', read(A.ath2.client, P1), /GENESIS_NUTRITION_PROGRAM_FORBIDDEN/);
      await expectErr('R03d', 'coach básico no asignado lee', read(A.coachB.client, P1), /GENESIS_NUTRITION_PROGRAM_FORBIDDEN/);
      await expectErr('R03e', 'coach Elite no asignado lee', read(A.coachE2.client, P1), /GENESIS_NUTRITION_PROGRAM_FORBIDDEN/);
      await expectErr('R03f', 'coach suspendido lee', read(A.coachS.client, P1), /GENESIS_NUTRITION_PROGRAM_FORBIDDEN/);
      await expectErr('R04', 'tipo de día inválido', read(A.ath1.client, P1, 'FESTIVO'), /GENESIS_NUTRITION_DAY_TYPE_INVALID/);
    });
  });

  describe('RLS - lectura directa y escrituras bloqueadas', () => {
    // Cobertura declarada: SELECT por REST de 7 roles autenticados + anon sobre las 4 tablas;
    // INSERT/UPDATE/DELETE por REST de 6 roles autenticados + anon sobre las 4 tablas.
    // NO cubre: upsert, TRUNCATE, service_role ni lectura por columnas.
    const ROLES = ['sa', 'coachE', 'ath1', 'ath2', 'coachB', 'coachE2', 'coachS'];
    const TABLES = ['athlete_nutrition_plans', 'athlete_nutrition_plan_versions', 'athlete_nutrition_meals', 'athlete_nutrition_meal_items'];
    const short = (t) => t.replace('athlete_nutrition_', '');
    const inList = (ids) => ids.map((i) => `'${i}'`).join(',');
    // Alcance: solo filas del plan de esta ejecución (el super admin ve también las de corridas anteriores).
    const scope = () => {
      const versions = sql(`select id, status from public.athlete_nutrition_plan_versions where plan_id='${PLAN1}';`);
      const vIds = versions.map((r) => r[0]);
      const approved = versions.filter((r) => r[1] === 'APPROVED').map((r) => r[0]);
      const meals = sql(`select id, version_id from public.athlete_nutrition_meals where version_id in (${inList(vIds)});`);
      const mIds = meals.map((r) => r[0]);
      const approvedMeals = meals.filter((r) => approved.includes(r[1])).map((r) => r[0]);
      const items = sql(`select id, meal_id from public.athlete_nutrition_meal_items where meal_id in (${inList(mIds)});`);
      const approvedItems = items.filter((r) => approvedMeals.includes(r[1])).map((r) => r[0]);
      return {
        athlete_nutrition_plans: { all: 1, approved: 1, filter: (q) => q.eq('id', PLAN1), sample: PLAN1 },
        athlete_nutrition_plan_versions: { all: vIds.length, approved: approved.length, filter: (q) => q.eq('plan_id', PLAN1), sample: V1 },
        athlete_nutrition_meals: { all: mIds.length, approved: approvedMeals.length, filter: (q) => q.in('version_id', vIds), sample: mIds[0] },
        athlete_nutrition_meal_items: { all: items.length, approved: approvedItems.length, filter: (q) => q.in('meal_id', mIds), sample: items[0][0] },
      };
    };
    test('RLS01 SELECT por rol y tabla (7 roles x 4 tablas + anon): editor y admin ven todo, propietario solo lo aprobado, el resto nada', async () => {
      const sc = scope();
      assert.ok(sc.athlete_nutrition_plan_versions.all > sc.athlete_nutrition_plan_versions.approved, 'el fixture debe incluir un borrador');
      const expectFor = { sa: 'all', coachE: 'all', ath1: 'approved', ath2: 0, coachB: 0, coachE2: 0, coachS: 0 };
      for (const n of ROLES) {
        for (const t of TABLES) {
          const r = await sc[t].filter(A[n].client.from(t).select('id'));
          const e = typeof expectFor[n] === 'number' ? expectFor[n] : sc[t][expectFor[n]];
          verify(`RLS01.${n}.${short(t)}`, 'filas visibles (alcance: plan de esta ejecución)', e, r.error ? `ERR ${r.error.code}` : r.data.length);
        }
      }
      for (const t of TABLES) {
        const r = await anon.from(t).select('id');
        verify(`RLS01.anon.${short(t)}`, 'anon lee la tabla', '42501', r.error?.code ?? 'sin error', r.error?.code === '42501');
      }
    });
    test('RLS04 INSERT/UPDATE/DELETE por REST rechazados (6 roles + anon x 4 tablas)', async () => {
      const sc = scope();
      const before = nutritionDigest();
      const mealOfV1 = sql(`select id from public.athlete_nutrition_meals where version_id='${V1}' limit 1;`)[0][0];
      const payloads = {
        athlete_nutrition_plans: { insert: { athlete_id: A.ath1.id, program_id: P1 }, update: { selection_revision: 99 } },
        athlete_nutrition_plan_versions: { insert: { plan_id: PLAN1, version_number: 99, title: 'x', time_zone: TZ, authored_by: A.sa.id }, update: { title: 'hackeado' } },
        athlete_nutrition_meals: { insert: { version_id: V1, meal_number: 9, title: 'x' }, update: { title: 'hackeado' } },
        athlete_nutrition_meal_items: { insert: { meal_id: mealOfV1, position: 9, food_name: 'x' }, update: { food_name: 'hackeado' } },
      };
      const clients = { ath1: A.ath1.client, ath2: A.ath2.client, coachE: A.coachE.client, coachB: A.coachB.client, coachE2: A.coachE2.client, sa: A.sa.client, anon };
      let attempts = 0;
      for (const [n, c] of Object.entries(clients)) {
        for (const t of TABLES) {
          const ins = await c.from(t).insert(payloads[t].insert);
          const upd = await c.from(t).update(payloads[t].update).eq('id', sc[t].sample);
          const del = await c.from(t).delete().eq('id', sc[t].sample);
          attempts += 3;
          verify(`RLS04.${n}.${short(t)}`, 'insert/update/delete directos', '42501/42501/42501', `${ins.error?.code}/${upd.error?.code}/${del.error?.code}`);
        }
      }
      verify('RLS04.digest', `tablas de nutrición sin cambios tras los ${attempts} intentos`, before, nutritionDigest());
    });
  });

  describe('ST - estados de lectura', () => {
    test('ST01-ST03 sin plan, sin selección y programa sin nutrición (P2, atleta 2)', async () => {
      await expectOk('ST01', 'programa de nutrición sin plan', read(A.ath2.client, P2), (x) => x.state === 'NO_PLAN', 'NO_PLAN');
      await expectOk('ST02a', 'super admin crea borrador en P2', save(A.sa.client, P2, null, null, payload('A25 P2 borrador')), (x) => x.status === 'DRAFT', 'DRAFT');
      await expectOk('ST02b', 'plan existente sin versión seleccionada', read(A.ath2.client, P2), (x) => x.state === 'NO_SELECTION', 'NO_SELECTION');
      await expectOk('ST02c', 'coach básico asignado (lector) ve NO_SELECTION', read(A.coachB.client, P2), (x) => x.state === 'NO_SELECTION', 'NO_SELECTION');
      sql(`update public.athlete_programs set service_focus='TRAINING' where id='${P2}';`);
      try {
        await expectOk('ST03', 'programa solo de entrenamiento', read(A.ath2.client, P2), (x) => x.state === 'PROGRAM_NOT_NUTRITION', 'PROGRAM_NOT_NUTRITION');
      } finally { sql(`update public.athlete_programs set service_focus='NUTRITION' where id='${P2}';`); }
    });
    test('ST04 estados del ciclo de vida del programa (P1)', async () => {
      try {
        setP1("status='PAUSED'");
        await expectOk('ST04a', 'programa pausado', read(A.ath1.client, P1), (x) => x.state === 'PROGRAM_PAUSED', 'PROGRAM_PAUSED');
        setP1("status='CANCELLED'");
        await expectOk('ST04b', 'programa cancelado', read(A.ath1.client, P1), (x) => x.state === 'PROGRAM_CANCELLED', 'PROGRAM_CANCELLED');
        setP1("status='EXPIRED'");
        await expectOk('ST04c', 'programa expirado por estado', read(A.ath1.client, P1), (x) => x.state === 'PROGRAM_EXPIRED', 'PROGRAM_EXPIRED');
        setP1("status='ACTIVE', starts_at=now()-interval '20 days', ends_at=now()-interval '1 day'");
        await expectOk('ST04d', 'programa activo con ventana vencida', read(A.ath1.client, P1), (x) => x.state === 'PROGRAM_EXPIRED', 'PROGRAM_EXPIRED');
        setP1("status='SCHEDULED', starts_at=now()+interval '5 days', ends_at=now()+interval '40 days'");
        await expectOk('ST04e', 'programa programado a futuro', read(A.ath1.client, P1), (x) => x.state === 'PROGRAM_SCHEDULED', 'PROGRAM_SCHEDULED');
        setP1("status='EXPIRED'");
        await expectErr('ST04f', 'un programa expirado no admite escritura', save(A.coachE.client, P1, null, null, payload('x')), /GENESIS_NUTRITION_PROGRAM_NOT_WRITABLE/);
      } finally { restoreP1(); }
      await expectOk('ST04g', 'programa restaurado vuelve a EFFECTIVE', read(A.ath1.client, P1), (x) => x.state === 'EFFECTIVE', 'EFFECTIVE');
    });
    test('ST05-ST07 ventanas de versión y comidas por día', async () => {
      const vFuture = await makeApproved('A25 futura', { starts_on: nyDate(5), ends_on: nyDate(30) });
      await expectOk('ST05a', 'seleccionar versión futura', select(A.coachE.client, P1, vFuture, selRev()), (x) => x.selected_version_id === vFuture, 'seleccionada');
      await expectOk('ST05b', 'versión con inicio futuro', read(A.ath1.client, P1), (x) => x.state === 'VERSION_SCHEDULED', 'VERSION_SCHEDULED');
      const vExp = await makeApproved('A25 vencida', { starts_on: nyDate(-20), ends_on: nyDate(-5) });
      await expectErr('ST06a', 'no se puede seleccionar una versión vencida', select(A.coachE.client, P1, vExp, selRev()), /GENESIS_NUTRITION_VERSION_EXPIRED/);
      // Preparación de fixture como postgres: la API no puede dejar activa una versión vencida.
      sql(`update public.athlete_nutrition_plans set active_version_id='${vExp}' where id='${PLAN1}';`);
      await expectOk('ST06b', 'versión activa vencida (fixture SQL)', read(A.ath1.client, P1), (x) => x.state === 'VERSION_EXPIRED', 'VERSION_EXPIRED');
      const vRest = await makeApproved('A25 solo reposo', { meals: [meal('REST_DAY', 1, 'Reposo sintetico')] });
      await expectOk('ST07a', 'seleccionar versión solo de reposo', select(A.coachE.client, P1, vRest, selRev()), (x) => x.selected_version_id === vRest, 'seleccionada');
      await expectOk('ST07b', 'día de entrenamiento sin comidas ni EVERY_DAY', read(A.ath1.client, P1, 'TRAINING_DAY'), (x) => x.state === 'NO_MEALS_FOR_DAY', 'NO_MEALS_FOR_DAY');
      await expectOk('ST07c', 'día de reposo con comida propia', read(A.ath1.client, P1, 'REST_DAY'), (x) => x.state === 'EFFECTIVE' && x.effective_plan.resolved_day_type === 'REST_DAY', 'EFFECTIVE REST_DAY');
      await expectOk('ST08', 'volver a v1 restablece EFFECTIVE', select(A.coachE.client, P1, V1, selRev()), (x) => x.selected_version_id === V1, 'v1 seleccionada');
      await expectOk('ST08b', 'lectura final', read(A.ath1.client, P1), (x) => x.state === 'EFFECTIVE', 'EFFECTIVE');
    });
  });

  describe('C - concurrencia con solapamiento verificado', () => {
    test('C1 dos guardados con la misma revisión (coach y super admin)', async () => {
      const s = await save(A.coachE.client, P1, null, null, payload('C1 base'));
      const vc = s.data.version_id;
      const out = await overlap('C1', 'genesis_save_nutrition_draft', P1, [
        () => save(A.coachE.client, P1, vc, 1, payload('C1 coach')),
        () => save(A.sa.client, P1, vc, 1, payload('C1 admin')),
      ]);
      const oks = out.filter((r) => !r.error);
      const errs = out.filter((r) => r.error);
      verify('C1.a', 'exactamente un guardado gana', '1 OK y 1 STALE_REVISION', `${oks.length} OK y ${errs.length} error (${errs.map((e) => e.error.message).join(',')})`,
        oks.length === 1 && errs.length === 1 && /GENESIS_NUTRITION_STALE_REVISION/.test(errs[0].error.message));
      const winner = out[0].error ? 'C1 admin' : 'C1 coach';
      verify('C1.b', 'el contenido final es el del ganador y la revisión sube una vez', `${winner} / rev 2`,
        `${cell(`select title from public.athlete_nutrition_plan_versions where id='${vc}';`)} / rev ${cell(`select draft_revision from public.athlete_nutrition_plan_versions where id='${vc}';`)}`);
    });
    test('C2 dos selecciones con la misma revisión (versiones distintas)', async () => {
      const vA = await makeApproved('C2 A');
      const vB = await makeApproved('C2 B');
      const rev = selRev();
      const out = await overlap('C2', 'genesis_select_nutrition_version', P1, [
        () => select(A.coachE.client, P1, vA, rev),
        () => select(A.sa.client, P1, vB, rev),
      ]);
      const oks = out.filter((r) => !r.error);
      const errs = out.filter((r) => r.error);
      verify('C2.a', 'exactamente una selección gana', '1 OK y 1 STALE_SELECTION', `${oks.length} OK y ${errs.length} error (${errs.map((e) => e.error.message).join(',')})`,
        oks.length === 1 && errs.length === 1 && /GENESIS_NUTRITION_STALE_SELECTION/.test(errs[0].error.message));
      const winnerVersion = out[0].error ? vB : vA;
      const winnerActor = out[0].error ? A.sa.id : A.coachE.id;
      verify('C2.b', 'versión activa, revisión y selector coinciden con el ganador', `${winnerVersion} / ${rev + 1} / ${winnerActor}`,
        sql(`select active_version_id, selection_revision, selected_by from public.athlete_nutrition_plans where id='${PLAN1}';`)[0].join(' / '));
    });
    test('C3 guardar contra enviar sobre el mismo borrador', async () => {
      const s = await save(A.coachE.client, P1, null, null, payload('C3 base'));
      const vd = s.data.version_id;
      const out = await overlap('C3', 'genesis_%_nutrition_draft', P1, [
        () => save(A.coachE.client, P1, vd, 1, payload('C3 guardado')),
        () => submit(A.sa.client, P1, vd, 1),
      ]);
      const oks = out.filter((r) => !r.error);
      const errs = out.filter((r) => r.error);
      verify('C3.a', 'exactamente una operación gana', '1 OK y 1 error STALE_REVISION o DRAFT_REQUIRED', `${oks.length} OK y ${errs.length} error (${errs.map((e) => e.error.message).join(',')})`,
        oks.length === 1 && errs.length === 1 && /GENESIS_NUTRITION_(STALE_REVISION|DRAFT_REQUIRED)/.test(errs[0].error.message));
      const saveWon = !out[0].error;
      const [status, rev] = sql(`select status, draft_revision from public.athlete_nutrition_plan_versions where id='${vd}';`)[0];
      verify('C3.b', 'estado final coherente con el ganador', saveWon ? 'DRAFT / 2' : 'PENDING_REVIEW / 1', `${status} / ${rev}`);
    });
    test('C4 doble revisión simultánea (coach aprueba, super admin rechaza)', async () => {
      const s = await save(A.coachE.client, P1, null, null, payload('C4 base'));
      const vr = s.data.version_id;
      await submit(A.coachE.client, P1, vr, 1);
      const out = await overlap('C4', 'genesis_review_nutrition_version', P1, [
        () => review(A.coachE.client, P1, vr, 1, 'APPROVED', 'coach aprueba'),
        () => review(A.sa.client, P1, vr, 1, 'REJECTED', 'admin rechaza'),
      ]);
      const oks = out.filter((r) => !r.error);
      const errs = out.filter((r) => r.error);
      verify('C4.a', 'exactamente una revisión gana', '1 OK y 1 PENDING_REQUIRED', `${oks.length} OK y ${errs.length} error (${errs.map((e) => e.error.message).join(',')})`,
        oks.length === 1 && errs.length === 1 && /GENESIS_NUTRITION_PENDING_REQUIRED/.test(errs[0].error.message));
      const coachWon = !out[0].error;
      verify('C4.b', 'estado y revisor finales coinciden con el ganador', coachWon ? `APPROVED / ${A.coachE.id}` : `REJECTED / ${A.sa.id}`,
        sql(`select status, reviewed_by from public.athlete_nutrition_plan_versions where id='${vr}';`)[0].join(' / '));
    });
  });

  describe('L - integridad del laboratorio aislado', () => {
    // Referencia INT0: capturada tras cargar los fixtures y antes de la primera RPC de esta corrida.
    // Final INT1: capturada al terminar las pruebas. Alcance: solo este laboratorio aislado; el
    // laboratorio histórico se comprueba aparte con historic-check.mjs.
    test('L01 las tablas heredadas y los programas no cambiaron entre el inicio y el final de las pruebas', () => {
      INT1 = integritySnapshot();
      verify('L01.legacy', `digest de users_master, coaches_profile, athletes_profile, training_sessions, daily_logs y daily_metrics (referencia ${INT0.captured_at}; final ${INT1.captured_at})`, INT0.legacy, INT1.legacy);
      verify('L01.programs', 'digest de athlete_programs sin updated_at (los casos ST modifican y restauran P1 y P2)', INT0.programs_sin_updated_at, INT1.programs_sin_updated_at);
    });
  });
});
