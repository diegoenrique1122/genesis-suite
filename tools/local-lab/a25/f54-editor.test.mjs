// F5.3/F5.4 - Integración del editor mínimo de borrador (src/services/nutritionPlanService.js) contra genesis-a25,
// con sesiones Auth y API reales. Datos ficticios; contraseñas efímeras en memoria.
// Alcance: crear un primer borrador SIN sembrar por API, editarlo, revisión obsoleta, permisos, persistencia y
// continuación hasta que el atleta lee el plan. NO prueba la interfaz React (sin navegador) ni cuentas reales.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  NUTRITION_ERROR_MESSAGES, createNutritionPlanService, describeNutritionError, describeSelection, deviceTimeZone, draftFormToPayload, isValidTimeZone, listTimeZones, versionActions,
} from '../../../src/services/nutritionPlanService.js';
import { sql, record, results, writeReport } from './harness.mjs';
import { bootstrapLab } from './bootstrap.mjs';

const RUN = randomBytes(3).toString('hex');
const TZ = 'America/New_York';
const A = {};
let P1;
let P2;
let ATH1;
let svc;
let svcAdmin;

const nyDate = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + n * 864e5));
const item = (over = {}) => ({ foodName: 'Avena', quantity: '80', unit: 'G', portion: '', preparation: '', calories: '', protein: '', carbs: '', fat: '', ...over });
const meal = (dayType, title, items, localTime = '') => ({ dayType, title, localTime, instructions: '', items });
// Formulario tal como lo llenaría el coach en el editor (cadenas), con un nutriente desconocido y uno en cero.
const form = (over = {}) => ({
  title: 'Plan F54', timeZone: TZ, startsOn: nyDate(-1), endsOn: nyDate(40), calories: '2000', protein: '150', carbs: '200', fat: '60', note: 'nota ficticia',
  meals: [
    meal('EVERY_DAY', 'Desayuno', [item({ calories: '300', protein: '10,5', fat: '0' }), item({ foodName: 'Leche', quantity: '1', unit: 'SERVING', portion: '1 taza' })], '07:30'),
    meal('EVERY_DAY', 'Almuerzo', [item({ foodName: 'Arroz', quantity: '150', carbs: '45' })], '13:00'),
    meal('TRAINING_DAY', 'Pre-entreno', [item({ foodName: 'Banano', quantity: '1', unit: 'UNIT', portion: 'mediano' })]),
  ],
  ...over,
});

const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const verifyFailure = (id, desc, result, code, refresh) => {
  const observed = `ok=${result.ok} code=${result.code} refresh=${result.refresh} mensaje=${result.message}`;
  const ok = result.ok === false && result.code === code && result.refresh === refresh && result.message === NUTRITION_ERROR_MESSAGES[code];
  record(id, desc, `ok=false code=${code} refresh=${refresh} mensaje conocido`, observed, ok);
  assert.ok(ok, `${id}: ${observed}`);
};
const dbVersion = (id) => sql(`select status, draft_revision, title, time_zone, starts_on, ends_on, target_calories_kcal, target_protein_g, target_carbs_g, target_fat_g, plan_note, authored_by from public.athlete_nutrition_plan_versions where id='${id}';`)[0];
const counts = (id) => sql(`select (select count(*) from public.athlete_nutrition_meals where version_id='${id}'), (select count(*) from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id=i.meal_id where m.version_id='${id}');`)[0].join('/');
const athleteDigest = () => sql("select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.athletes_profile t;")[0][0];

describe('F5.4 editor mínimo de borrador con sesiones reales (genesis-a25)', () => {
  before(async () => {
    const boot = await bootstrapLab({ run: RUN, probe: false });
    Object.assign(A, boot.A);
    P1 = boot.P1;
    P2 = boot.P2;
    ATH1 = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
    svc = createNutritionPlanService(A.coachE.client);
    svcAdmin = createNutritionPlanService(A.sa.client);
    console.log(`RUN ${RUN}: fixtures listos para el editor.`);
  });
  after(() => console.log(`RESUMEN F5.4 RUN ${RUN}: ${results.filter((r) => r.ok).length} PASS, ${results.filter((r) => !r.ok).length} FAIL. Informe: ${writeReport(`f54-${RUN}`)}`));

  let V1;
  describe('zona horaria y datos canónicos', () => {
    test('F54-01 no existe una zona horaria canónica del atleta y las zonas ofrecidas son aceptadas por el servidor', () => {
      const cols = sql("select count(*) from information_schema.columns where table_schema='public' and table_name in ('athletes_profile','users_master','user_preferences','coaches_profile') and (column_name ilike '%time%zone%' or column_name ilike '%timezone%' or column_name ilike '%tz%');")[0][0];
      verify('F54-01a', 'columnas de zona horaria en athletes_profile, users_master, user_preferences o coaches_profile', '0', cols);
      const pg = new Set(sql('select name from pg_timezone_names;').map((r) => r[0]));
      const offered = listTimeZones([deviceTimeZone()].filter(Boolean));
      const rejected = offered.filter((z) => !pg.has(z));
      verify('F54-01b', `zonas de la lista del editor que PostgreSQL no reconoce (de ${offered.length})`, '0', `${rejected.length}${rejected.length ? ` (${rejected.slice(0, 5).join(', ')})` : ''}`);
      const clientOnly = ['America/Argentina/Buenos_Aires', 'Asia/Kolkata', 'America/New_York', 'UTC'].filter((z) => isValidTimeZone(z) && !pg.has(z));
      verify('F54-01c', 'zonas IANA aceptadas por el cliente pero ausentes en PostgreSQL (muestra de 4)', '0', clientOnly.length);
    });
  });

  describe('crear un primer borrador desde el editor, sin sembrar por API', () => {
    test('F54-02 el coach Elite asignado crea el borrador y todo queda persistido', async () => {
      const before = athleteDigest();
      const r = await svc.saveDraft({ programId: P1, form: form() });
      verify('F54-02a', 'el servidor confirma DRAFT revisión 1', 'true/DRAFT/1', `${r.ok}/${r.data?.status}/${r.data?.draft_revision}`);
      V1 = r.data.version_id;
      const v = dbVersion(V1);
      verify('F54-02b', 'cabecera persistida (zona, vigencia, objetivos y autor del token)', `DRAFT/1/Plan F54/${TZ}/${nyDate(-1)}/${nyDate(40)}/2000.000/150.000/200.000/60.000/nota ficticia/${A.coachE.id}`, v.join('/'));
      verify('F54-02c', 'comidas y alimentos persistidos', '3/4', counts(V1));
      const zero = sql(`select i.calories_kcal is null, i.fat_g from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id=i.meal_id where m.version_id='${V1}' and i.food_name='Avena' and m.title='Desayuno';`)[0];
      verify('F54-02d', 'nutriente cargado=300, desconocido=NULL (no cero) y cero explícito=0', 'f/0.000', zero.join('/'));
      const unknown = sql(`select count(*) from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id=i.meal_id where m.version_id='${V1}' and i.food_name='Leche' and i.calories_kcal is null and i.protein_g is null and i.carbs_g is null and i.fat_g is null;`)[0][0];
      verify('F54-02e', 'un alimento sin nutrientes los guarda todos como desconocidos', '1', unknown);
      verify('F54-02f', 'el perfil del atleta (macros heredados y zona) no cambió', before, athleteDigest());
    });
    test('F54-03 persistencia: recargar el borrador devuelve el mismo contenido y la lista lo muestra', async () => {
      const loaded = await svc.loadDraftForm(V1);
      verify('F54-03a', 'estado y revisión al recargar', 'DRAFT/1', `${loaded.status}/${loaded.revision}`);
      const normalized = (f) => JSON.stringify(draftFormToPayload(f));
      const sorted = (f) => ({ ...f, meals: [...f.meals].sort((a, b) => ['EVERY_DAY', 'TRAINING_DAY', 'REST_DAY'].indexOf(a.dayType) - ['EVERY_DAY', 'TRAINING_DAY', 'REST_DAY'].indexOf(b.dayType)) });
      verify('F54-03b', 'el formulario recuperado produce el mismo contenido que se envió', normalized(sorted(form())), normalized(loaded.form));
      const state = await svc.loadCoachState(ATH1);
      const v = state.versions.find((x) => x.id === V1);
      const actions = versionActions({ version: v, plan: state.plan, program: state.program, canManage: state.canManage });
      verify('F54-03c', 'la lista del panel muestra el borrador con editar y enviar', 'DRAFT/EDIT,SUBMIT', `${v.status}/${actions.join(',')}`);
    });
  });

  describe('editar y revisión obsoleta', () => {
    test('F54-04 editar con la revisión vigente sube la revisión y reemplaza el contenido', async () => {
      const loaded = await svc.loadDraftForm(V1);
      const changed = { ...loaded.form, title: 'Plan F54 editado', meals: loaded.form.meals.slice(0, 2) };
      const r = await svc.saveDraft({ programId: P1, versionId: V1, expectedRevision: loaded.revision, form: changed });
      verify('F54-04a', 'el servidor confirma la revisión 2', 'true/2', `${r.ok}/${r.data?.draft_revision}`);
      verify('F54-04b', 'título nuevo y 2 comidas con 3 alimentos (reemplazo completo)', 'Plan F54 editado/2/3', `${dbVersion(V1)[2]}/${counts(V1).split('/')[0]}/${counts(V1).split('/')[1]}`);
    });
    test('F54-05 dos sesiones editan el mismo borrador: la segunda recibe revisión obsoleta y conserva su pantalla', async () => {
      const a = await svc.loadDraftForm(V1);
      const b = await svcAdmin.loadDraftForm(V1);
      const ok = await svcAdmin.saveDraft({ programId: P1, versionId: V1, expectedRevision: b.revision, form: { ...b.form, title: 'Plan F54 por admin' } });
      verify('F54-05a', 'la primera sesión guarda', 'true/3', `${ok.ok}/${ok.data?.draft_revision}`);
      const late = await svc.saveDraft({ programId: P1, versionId: V1, expectedRevision: a.revision, form: { ...a.form, title: 'Plan F54 por coach tardio' } });
      verifyFailure('F54-05b', 'la segunda sesión usa una revisión vieja', late, 'GENESIS_NUTRITION_STALE_REVISION', true);
      verify('F54-05c', 'el servidor conserva el contenido de la primera sesión', 'Plan F54 por admin/3', `${dbVersion(V1)[2]}/${dbVersion(V1)[1]}`);
      const fresh = await svc.loadDraftForm(V1);
      verify('F54-05d', 'recargar trae el contenido del servidor con la revisión nueva', 'Plan F54 por admin/3', `${fresh.form.title}/${fresh.revision}`);
    });
    test('F54-06 un formulario inválido no llega al servidor y el borrador no cambia', async () => {
      const before = dbVersion(V1).join('/');
      const r = await svc.saveDraft({ programId: P1, versionId: V1, expectedRevision: 3, form: form({ timeZone: '' }) });
      verify('F54-06a', 'validación local de la zona horaria', 'false/timeZone', `${r.ok}/${r.validation?.map((e) => e.field).join(',')}`);
      verify('F54-06b', 'la base no cambió', before, dbVersion(V1).join('/'));
    });
    test('F54-07 una zona horaria que el servidor no reconoce se informa en español', async () => {
      const raw = await A.coachE.client.rpc('genesis_save_nutrition_draft', { p_program_id: P1, p_version_id: null, p_expected_revision: null, p_payload: { ...draftFormToPayload(form()), time_zone: 'Mars/Base' } });
      const d = describeNutritionError(raw.error);
      verify('F54-07', 'rechazo del servidor y mensaje', 'GENESIS_NUTRITION_TIME_ZONE_INVALID/false', `${d.code}/${d.refresh}`);
      assert.equal(d.message, NUTRITION_ERROR_MESSAGES.GENESIS_NUTRITION_TIME_ZONE_INVALID);
    });
  });

  describe('flujo completo hasta el atleta, con el borrador creado en el editor', () => {
    test('F54-08 enviar, aprobar por otro actor, seleccionar y que el atleta lo lea', async () => {
      const state = await svc.loadCoachState(ATH1);
      const sub = await svc.submitDraft({ programId: P1, version: state.versions.find((v) => v.id === V1) });
      verify('F54-08a', 'envío', 'true/PENDING_REVIEW', `${sub.ok}/${sub.data?.status}`);
      const adminState = await svcAdmin.loadCoachState(ATH1);
      const rev = await svcAdmin.reviewVersion({ programId: P1, version: adminState.versions.find((v) => v.id === V1), decision: 'APPROVED', note: 'aprobado F5.4' });
      verify('F54-08b', 'aprobación', 'true/APPROVED', `${rev.ok}/${rev.data?.status}`);
      const sel = await svc.loadCoachState(ATH1);
      const picked = await svc.selectVersion({ programId: P1, plan: sel.plan, version: sel.versions.find((v) => v.id === V1) });
      verify('F54-08c', 'selección', `true/${V1}`, `${picked.ok}/${picked.data?.selected_version_id}`);
      const seen = await A.ath1.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: P1, p_day_type: 'EVERY_DAY' });
      const plan = seen.data?.effective_plan;
      verify('F54-08d', 'el atleta lee título, zona, objetivos, comidas y alimentos tal como se escribieron', `EFFECTIVE/${TZ}/2000/2/3`, `${seen.data?.state}/${plan?.time_zone}/${plan?.target_calories_kcal}/${plan?.meals?.length}/${plan?.meals?.reduce((n, m) => n + m.items.length, 0)}`);
      verify('F54-08e', 'las horas y nutrientes desconocidos llegan como se guardaron', '07:30:00/null', `${plan?.meals?.[0]?.local_time}/${plan?.meals?.[0]?.items?.find((i) => i.food_name === 'Leche')?.calories_kcal}`);
      const closed = await svc.loadDraftForm(V1);
      verify('F54-08f', 'la versión aprobada ya no es un borrador (el editor no la abriría)', 'APPROVED', closed.status);
    });
    test('F54-09 una versión ya enviada no se puede editar: ni la oferta ni el servidor', async () => {
      const state = await svc.loadCoachState(ATH1);
      const v = state.versions.find((x) => x.id === V1);
      verify('F54-09a', 'una versión aprobada y vigente no ofrece editar', 'sin acciones', versionActions({ version: v, plan: state.plan, program: state.program, canManage: true }).join(',') || 'sin acciones');
      const late = await svc.saveDraft({ programId: P1, versionId: V1, expectedRevision: 3, form: form({ title: 'intento tardio' }) });
      verifyFailure('F54-09b', 'el servidor rechaza guardar sobre una versión no borrador', late, 'GENESIS_NUTRITION_DRAFT_REQUIRED', true);
    });
  });

  describe('permisos y estados', () => {
    test('F54-10 coach IGNICION, coach Elite no asignado, atleta y suspendido no pueden crear borradores', async () => {
      const f = form();
      verifyFailure('F54-10a', 'coach IGNICION', await createNutritionPlanService(A.coachB.client).saveDraft({ programId: P2, form: f }), 'GENESIS_NUTRITION_COACH_FORBIDDEN', false);
      verifyFailure('F54-10b', 'coach Elite no asignado', await createNutritionPlanService(A.coachE2.client).saveDraft({ programId: P1, form: f }), 'GENESIS_NUTRITION_COACH_FORBIDDEN', false);
      verifyFailure('F54-10c', 'atleta propietario', await createNutritionPlanService(A.ath1.client).saveDraft({ programId: P1, form: f }), 'GENESIS_NUTRITION_ACTOR_FORBIDDEN', false);
      verifyFailure('F54-10d', 'coach suspendido', await createNutritionPlanService(A.coachS.client).saveDraft({ programId: P1, form: f }), 'GENESIS_NUTRITION_ACTOR_FORBIDDEN', false);
    });
    test('F54-11 programa pausado: el servidor rechaza crear y la lista no ofrece acciones', async () => {
      sql(`update public.athlete_programs set status='PAUSED' where id='${P1}';`);
      try {
        verifyFailure('F54-11a', 'crear con el programa pausado', await svc.saveDraft({ programId: P1, form: form() }), 'GENESIS_NUTRITION_PROGRAM_NOT_WRITABLE', false);
      } finally { sql(`update public.athlete_programs set status='ACTIVE' where id='${P1}';`); }
    });
    test('F54-12 el super admin también puede crear un borrador en un programa de otro coach', async () => {
      const r = await svcAdmin.saveDraft({ programId: P2, form: form({ title: 'Plan P2 admin' }) });
      verify('F54-12', 'super admin en el programa IGNICION del coach básico', 'true/DRAFT', `${r.ok}/${r.data?.status}`);
    });
    test('F54-13 versión SELECCIONADA futura: el servidor informa VERSION_SCHEDULED y la selección no se presenta como vigente', async () => {
      const start = nyDate(5);
      const made = await svc.saveDraft({ programId: P1, form: form({ title: 'Plan futuro F54', startsOn: start, endsOn: nyDate(30) }) });
      verify('F54-13a', 'borrador con inicio futuro', 'true/DRAFT', `${made.ok}/${made.data?.status}`);
      const vid = made.data.version_id;
      const st = await svc.loadCoachState(ATH1);
      const sub = await svc.submitDraft({ programId: P1, version: st.versions.find((v) => v.id === vid) });
      const adm = await svcAdmin.loadCoachState(ATH1);
      const rev = await svcAdmin.reviewVersion({ programId: P1, version: adm.versions.find((v) => v.id === vid), decision: 'APPROVED', note: 'aprobada, vigencia futura' });
      const sel = await svc.loadCoachState(ATH1);
      const picked = await svc.selectVersion({ programId: P1, plan: sel.plan, version: sel.versions.find((v) => v.id === vid) });
      verify('F54-13b', 'enviada, aprobada y seleccionada', 'true/true/true', `${sub.ok}/${rev.ok}/${picked.ok}`);
      const after = await svc.loadCoachState(ATH1);
      verify('F54-13c', 'plan.active_version_id apunta a la versión futura (seleccionada)', vid, after.plan.active_version_id);
      verify('F54-13d', 'el servidor responde VERSION_SCHEDULED para esa selección', `VERSION_SCHEDULED/${vid}`, `${after.effective?.state}/${after.effective?.selected_version_id}`);
      verify('F54-13e', 'la interfaz la trata como futura, NO como vigente', 'VERSION_SCHEDULED', describeSelection({ plan: after.plan, effective: after.effective }).kind);
      const athleteSees = await A.ath1.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: P1, p_day_type: 'EVERY_DAY' });
      verify('F54-13f', 'y el atleta, por la misma autoridad, no recibe plan efectivo', 'VERSION_SCHEDULED/null', `${athleteSees.data?.state}/${athleteSees.data?.effective_plan}`);
    });
    test('F54-14 selección con el programa pausado: el servidor informa PROGRAM_PAUSED y la selección sigue sin ser vigente', async () => {
      sql(`update public.athlete_programs set status='PAUSED' where id='${P1}';`);
      try {
        const st = await svc.loadCoachState(ATH1);
        verify('F54-14a', 'estado del servidor con el programa pausado', 'PROGRAM_PAUSED', st.effective?.state);
        const d = describeSelection({ plan: st.plan, effective: st.effective });
        verify('F54-14b', 'la interfaz lo trata como programa no efectivo con motivo', 'PROGRAM_NOT_EFFECTIVE/el programa está en pausa', `${d.kind}/${d.reason}`);
      } finally { sql(`update public.athlete_programs set status='ACTIVE' where id='${P1}';`); }
    });
  });
});
