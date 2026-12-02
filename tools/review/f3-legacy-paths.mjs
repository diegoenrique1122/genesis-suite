// F3 · Verificación ADVERSARIAL del camino antiguo de escritura de Disciplina, con sesiones authenticated REALES de QA
// (Supabase Auth + PostgREST), contra el laboratorio Docker o el proyecto de revisión. Nunca producción.
//   GENESIS_LAB=genesis-f3 node tools/review/f3-legacy-paths.mjs --target local
//   node tools/review/with-review-keys.mjs tools/review/f3-legacy-paths.mjs
// Cada caso intenta escribir por INSERT/UPDATE directo de public.daily_logs, por public.save_daily_discipline_checkin o por
// athletes_profile.discipline_metrics, y comprueba el CONTRATO de F3 (solo el RPC de F3 escribe el registro diario) mirando lo
// que llega de verdad a: la fila guardada, las métricas que ve el coach (RANGE → dominio), la exportación Excel (misma función
// que exportService) y el resumen privado (genesis_discipline_snapshot). No basta con que el RPC de F3 rechace la operación.
// Cuentas qa-f3l-*-<corrida>@example.com; limpieza en `finally` con comprobación.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { buildDayView, rangeSummary } from '../../src/utils/disciplineToday.js';
import { disciplineExportRows } from '../../src/utils/disciplineExport.js';

const REF = 'tmavvpogmyhecocmhrtz';
const TARGET = process.argv.includes('--target') ? process.argv[process.argv.indexOf('--target') + 1] : 'review';
if (!['review', 'local'].includes(TARGET)) throw new Error('--target review|local');
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `f3l${randomBytes(3).toString('hex')}`;
const TZ = 'America/Bogota';
const lab = await import('../../scripts/lab/f0-lib.mjs');
let API; let publicKey; let adminKey;
if (TARGET === 'local') {
  const k = lab.localKeys();
  API = k.apiUrl; publicKey = k.anonKey; adminKey = k.serviceKey;
} else {
  API = `https://${REF}.supabase.co`;
  publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
  adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
  if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
}
const password = `${randomBytes(24).toString('base64url')}A9!`;
const SECRETS = [publicKey, adminKey, password];
const redact = (value) => {
  let text = String(value);
  for (const secret of SECRETS) text = text.split(secret).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
};
const log = (...parts) => process.stdout.write(`${redact(parts.join(' '))}\n`);
const checked = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.message}`); return result.data; };
const results = [];
const ok = (id, desc, pass, observed) => {
  results.push({ id, desc, pass: Boolean(pass), observed: redact(observed) });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | observado: ${observed}`);
};
const localDate = (days = 0, tz = TZ) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
// Fixture de un registro ANTERIOR a F3 (como los que ya existen en la base): se escribe como mantenimiento, con la marca
// explícita que la guarda exige; nunca desde una sesión de usuario.
function fixtureLegacyRow(userId, date, payload) {
  const sql = `select set_config('genesis.discipline_writer', 'f3', true);
insert into public.daily_logs (user_id, log_date, habits_data) values ('${userId}', '${date}', '${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb);
select 'FIXTURE_OK';`;
  if (TARGET === 'local') {
    const r = lab.psqlLocal(sql, { single: true, tuples: true });
    if (r.status !== 0) throw new Error(`fixture: ${r.stderr.slice(0, 200)}`);
  } else {
    const r = lab.queryStaging({ sql: `begin;\n${sql}\ncommit;` });
    if (r.status !== 0 || !/FIXTURE_OK/.test(r.stdout)) throw new Error(`fixture: ${redact(r.stderr || r.stdout).slice(0, 200)}`);
  }
}

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label) {
  const email = `qa-f3l-${label}-${RUN}@example.com`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: `QA F3L ${label}` } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  const client = createClient(API, publicKey, OPTS);
  checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`);
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  return { id: user.id, client, profileId, label };
}
async function coach(plan, label) {
  const c = await actor('COACH', label);
  checked(await admin.from('coaches_profile').update({ b2b_plan: plan, subscription_tier: plan }).eq('id', c.profileId).select('id').single(), `plan ${label}`);
  return c;
}
async function athlete(c, plan, label) {
  const a = await actor('ATHLETE', label);
  checked(await admin.from('athletes_profile').update({ coach_id: c.profileId, b2c_plan: plan, full_name: `QA F3L ${label}`, age: 31, weight: 78, height: 179,
    gender: 'Masculino', goal: 'MUSCLE_GAIN', is_onboarded: true, legal_accepted: true }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  a.programId = checked(await admin.from('athlete_programs').insert({ athlete_id: a.profileId, coach_id: c.profileId, package_tier: plan, service_focus: 'BOTH', status: 'ACTIVE',
    duration_value: 4, duration_unit: 'WEEK', starts_at: new Date(Date.now() - 6 * 86400000).toISOString(), ends_at: new Date(Date.now() + 27 * 86400000).toISOString() }).select('id').single(), `programa ${label}`).id;
  return a;
}
async function plan(c, a) {
  const meals = [1, 2, 3].map((n) => ({ week_day: 0, day_type: 'EVERY_DAY', meal_number: n, title: `Comida ${n}`, items: [{ position: 1, food_name: 'Arroz', quantity: 100, quantity_unit: 'G' }] }));
  const saved = checked(await c.client.rpc('genesis_save_nutrition_draft', { p_program_id: a.programId, p_version_id: null, p_expected_revision: null,
    p_payload: { title: 'Plan F3L', time_zone: TZ, starts_on: localDate(-6), target_calories_kcal: 2300, target_protein_g: 140, target_carbs_g: 270, target_fat_g: 70, meals } }), 'borrador');
  checked(await c.client.rpc('genesis_submit_nutrition_draft', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision }), 'enviar');
  checked(await c.client.rpc('genesis_review_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision, p_decision: 'APPROVED', p_note: 'F3L' }), 'aprobar');
  checked(await c.client.rpc('genesis_select_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_selection_revision: 0 }), 'seleccionar');
  a.version = saved.version_id;
  a.meals = checked(await admin.from('athlete_nutrition_meals').select('id,meal_number').eq('version_id', saved.version_id).order('meal_number'), 'comidas').map((m) => m.id);
}
const f3 = (who, action, date, payload = {}, athleteId = null) => who.client.rpc('genesis_discipline', { p_action: action, p_athlete: athleteId, p_local_date: date, p_payload: payload });
const legacyPayload = (extra = {}) => ({ time_zone: TZ, metrics: { water: '3', sleep: '8', steps: '9000' }, training: { completed: 'YES' },
  meals: [{ meal_num: 1, status: 'YES' }], ...extra });
const rowsOf = async (a) => checked(await admin.from('daily_logs').select('log_date,habits_data').eq('user_id', a.id).order('log_date'), 'filas');
const rowOn = async (a, date) => (await rowsOf(a)).find((r) => r.log_date === date)?.habits_data ?? null;
const err = (r) => (r.error ? (r.error.code ? `${r.error.code}:` : '') + (r.error.message || '').slice(0, 90) : 'OK');
const rejected = (r) => Boolean(r.error);
// Lo que ve el coach Élite: hechos del servidor → dominio (métricas) y la misma exportación que el Excel.
async function observe(c, a) {
  const range = checked(await f3(c, 'RANGE', null, { days: 7 }, a.profileId), `RANGE ${a.label}`);
  const views = range.days.map(buildDayView);
  const summary = rangeSummary(views);
  const exported = disciplineExportRows(checked(await c.client.from('daily_logs').select('log_date, compliance_score, habits_data').eq('user_id', a.id).order('log_date'), 'export'));
  const snapshot = await c.client.rpc('genesis_discipline_snapshot', { p_athlete: a.profileId });
  return { range, views, summary, exported, snapshot: snapshot.data ?? null };
}

let fatal = null;
try {
  const today = localDate(0);
  const yesterday = localDate(-1);
  const ce = await coach('EVOLUCION', 'ce');
  const cl = await coach('ELITE', 'cl');
  const ae = await athlete(ce, 'EVOLUCION', 'ae');
  const al = await athlete(cl, 'ELITE', 'al');
  const am = await athlete(cl, 'ELITE', 'am');
  for (const a of [al, am]) {
    await plan(cl, a);
    checked(await f3(a, 'READ', null, { device_time_zone: TZ }), `READ ${a.label}`); // captura lo previsto de hoy
  }
  checked(await f3(am, 'DECLARE_MEAL', today, { request_id: randomUUID(), expected_revision: 0, plan_version_id: am.version, meal_id: am.meals[0], status: 'NO_REALIZADO' }), 'F3 am');
  const amBefore = await rowOn(am, today);
  const legacyRetired = (r) => /GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED/.test(r.error?.message ?? '');

  // L.1 Atleta no Élite: ninguna vía escribe Disciplina.
  {
    const ins = await ae.client.from('daily_logs').insert({ user_id: ae.id, log_date: today, habits_data: legacyPayload() });
    const rpc = await ae.client.rpc('save_daily_discipline_checkin', { p_payload: legacyPayload() });
    fixtureLegacyRow(ae.id, localDate(-3), legacyPayload({ schema_version: 4, source: 'MANUAL_DISCIPLINE' }));
    const upd = await ae.client.from('daily_logs').update({ habits_data: legacyPayload({ metrics: { water: '19' } }) }).eq('user_id', ae.id).eq('log_date', localDate(-3)).select('log_date');
    const rows = await rowsOf(ae);
    const f3read = await f3(ae, 'READ', null, {});
    ok('L.1', 'atleta no Élite: INSERT directo, RPC antiguo y UPDATE directo rechazados; solo queda su registro histórico intacto; F3 no elegible',
      rejected(ins) && rejected(rpc) && rejected(upd) && rows.length === 1 && rows[0].habits_data.metrics.water === '3' && /NOT_ELIGIBLE/.test(f3read.error?.message ?? ''),
      `insert=${err(ins)} rpc=${err(rpc)} update=${err(upd)}/${upd.data?.length ?? '-'} filas=${rows.length} agua=${rows[0]?.habits_data?.metrics?.water} f3=${err(f3read)}`);
  }

  // L.2 Otro atleta intentando escribir datos ajenos.
  {
    const ins = await al.client.from('daily_logs').insert({ user_id: am.id, log_date: yesterday, habits_data: legacyPayload() });
    const upd = await al.client.from('daily_logs').update({ habits_data: legacyPayload() }).eq('user_id', am.id).eq('log_date', today).select('log_date');
    const alRows = await rowsOf(al);
    const amNow = await rowOn(am, today);
    const amYesterday = await rowOn(am, yesterday);
    ok('L.2', 'atleta ajeno: INSERT con user_id de otro y UPDATE de su día rechazados; no se crea ninguna fila (ni ajena ni propia por reescritura) y el día F3 ajeno queda intacto',
      rejected(ins) && (rejected(upd) || (upd.data ?? []).length === 0) && alRows.length === 0 && amYesterday === null && JSON.stringify(amNow) === JSON.stringify(amBefore),
      `insert=${err(ins)} update=${err(upd)}/${upd.data?.length ?? '-'} filas_al=${alRows.length} am_ayer=${amYesterday ? 'creada' : 'no'} am_hoy_intacto=${JSON.stringify(amNow) === JSON.stringify(amBefore)}`);
  }

  // L.3 Atleta Élite con formato antiguo fuera de hoy/ayer: comidas versionadas «YES» de hace 5 días y RPC antiguo con zona
  // elegida para caer en otra fecha.
  {
    const fiveAgo = localDate(-5);
    const forgedMeals = al.meals.map((id, i) => ({ meal_num: i + 1, status: 'YES', meal_id: id, plan_version_id: al.version }));
    const ins = await al.client.from('daily_logs').insert({ user_id: al.id, log_date: fiveAgo, habits_data: { schema_version: 4, source: 'MANUAL_DISCIPLINE', time_zone: TZ,
      plan_version_id: al.version, resolved_day_type: 'EVERY_DAY', metrics: { water: 3, sleep: 8, steps: 9000 }, training: { completed: 'YES' }, meals: forgedMeals } });
    const shifted = await al.client.rpc('save_daily_discipline_checkin', { p_payload: legacyPayload({ time_zone: 'Pacific/Kiritimati' }) });
    const rows = await rowsOf(al);
    const o = await observe(cl, al);
    const dayFive = o.views.find((v) => v.localDate === fiveAgo);
    ok('L.3', 'Élite con formato antiguo fuera de la ventana: rechazado; el coach no ve adherencia inventada en días cerrados ni filas nuevas en la exportación',
      rejected(ins) && rejected(shifted) && rows.length === 0 && o.summary.nutrition.closed.done === 0 && dayFive?.nutrition.metrics.planned === 0 && o.exported.length === 0,
      `insert=${err(ins)} rpc_zona=${err(shifted)} filas=${rows.map((r) => r.log_date).join(',') || 0} hechas_cerradas=${o.summary.nutrition.closed.done} previstas_d-5=${dayFive?.nutrition.metrics.planned} export=${o.exported.length}`);
  }

  // L.4 Registro antiguo intentando sobrescribir un día F3.
  {
    const rpc = await am.client.rpc('save_daily_discipline_checkin', { p_payload: legacyPayload() });
    const asLegacy = await am.client.from('daily_logs').update({ habits_data: legacyPayload({ schema_version: 4 }) }).eq('user_id', am.id).eq('log_date', today).select('log_date');
    const forgedF3 = await am.client.from('daily_logs').update({ habits_data: { ...amBefore, revision: 99, meals: amBefore.meals.map((m) => ({ ...m, status: 'REALIZADO' })) } }).eq('user_id', am.id).eq('log_date', today).select('log_date');
    const amNow = await rowOn(am, today);
    ok('L.4', 'el RPC antiguo y el UPDATE directo (como registro antiguo o falseando el F3) no sobrescriben el día F3',
      rejected(rpc) && rejected(asLegacy) && rejected(forgedF3) && JSON.stringify(amNow) === JSON.stringify(amBefore),
      `rpc=${err(rpc)} update_antiguo=${err(asLegacy)} update_f3=${err(forgedF3)} intacto=${JSON.stringify(amNow) === JSON.stringify(amBefore)}`);
  }

  // L.5 Registro directo con estados o referencias que el RPC de F3 rechazaría (versión de esquema 5.0, «YES», fuera de rango,
  // foto ajena, revisión inventada), en un día con lo previsto ya capturado.
  {
    const forged = { schema_version: 5.0, source: 'MANUAL_DISCIPLINE', time_zone: TZ, local_date: today, revision: 7,
      meals: [
        { key: `meal:${al.version}:${al.meals[0]}`, meal_id: al.meals[0], plan_version_id: al.version, meal_num: 1, status: 'REALIZADO', revision: 1, photo_path: `${am.profileId}/daily_meals/ajena.webp` },
        { key: `meal:${al.version}:${al.meals[1]}`, meal_id: al.meals[1], plan_version_id: al.version, meal_num: 2, status: 'YES', revision: 1 },
      ],
      extras: [], habits: { water: 99, sleep: 30, steps: -5, revision: 1 }, training_declaration: { status: 'REALIZADO', revision: 1 } };
    const ins = await al.client.from('daily_logs').insert({ user_id: al.id, log_date: today, habits_data: forged });
    const insText = await al.client.from('daily_logs').insert({ user_id: al.id, log_date: yesterday, habits_data: { ...forged, schema_version: '5' } });
    // JavaScript escribe 5.0 como 5: el «5.0» literal solo viaja en un cuerpo HTTP crudo (cualquier cliente puede enviarlo).
    const token = (await al.client.auth.getSession()).data.session.access_token;
    const raw = await fetch(`${API}/rest/v1/daily_logs`, { method: 'POST', headers: { apikey: publicKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: al.id, log_date: today, habits_data: forged }).replace('"schema_version":5,', '"schema_version":5.0,') });
    const rawBody = raw.ok ? '' : (await raw.text()).slice(0, 120);
    const o = await observe(cl, al);
    const todayView = o.views.find((v) => v.localDate === today);
    ok('L.5', 'registro directo con forma F3 falsificada (5.0, «YES», agua 99, foto ajena): rechazado; el coach ve 0 de 3 con registro, hábitos sin dato y nada exportado',
      rejected(ins) && rejected(insText) && !raw.ok && todayView.nutrition.metrics.registered === 0 && todayView.nutrition.metrics.planned === 3
        && todayView.habits.water === null && o.exported.length === 0,
      `insert_5=${err(ins)} insert_'5'=${err(insText)} http_crudo_5.0=${raw.status}${rawBody ? `:${rawBody}` : ''} registradas=${todayView.nutrition.metrics.registered}/${todayView.nutrition.metrics.planned} agua=${todayView.habits.water} export=${o.exported.length}`);
  }

  // L.6 Edición concurrente por los dos caminos (F3 frente a RPC antiguo e INSERT directo, a la vez), en 3 atletas nuevos.
  {
    const rounds = [];
    for (let i = 0; i < 3; i += 1) {
      const a = await athlete(cl, 'ELITE', `race${i}`);
      const [r3, rl, rd] = await Promise.all([
        f3(a, 'SAVE_HABITS', today, { request_id: randomUUID(), expected_revision: 0, water: '2', device_time_zone: TZ }),
        a.client.rpc('save_daily_discipline_checkin', { p_payload: legacyPayload({ metrics: { water: '7', sleep: '7', steps: '1' } }) }),
        a.client.from('daily_logs').insert({ user_id: a.id, log_date: today, habits_data: legacyPayload({ metrics: { water: '8' } }) }),
      ]);
      const row = await rowOn(a, today);
      rounds.push({ f3: err(r3), legacy: err(rl), direct: err(rd), schema: row?.schema_version, water: row?.habits?.water, legacy_inside: Boolean(row?.legacy), rev: row?.revision });
    }
    ok('L.6', 'concurrencia entre caminos: en cada ronda F3 se aplica y los otros dos se rechazan; el registro final es F3 (revisión 1), sin datos del camino antiguo dentro',
      rounds.every((r) => r.f3 === 'OK' && r.legacy !== 'OK' && r.direct !== 'OK' && r.schema === 5 && Number(r.water) === 2 && !r.legacy_inside && r.rev === 1),
      JSON.stringify(rounds));
  }

  // L.7 Resumen privado: el atleta no puede falsearlo escribiendo athletes_profile.discipline_metrics.
  {
    const upd = await am.client.from('athletes_profile').update({ discipline_metrics: { schema_version: 4, metrics: { water: 50 }, training: { completed: 'YES' } } }).eq('id', am.profileId).select('id');
    const o = await observe(cl, am);
    ok('L.7', 'el resumen privado de Disciplina no se puede falsear desde el perfil; el coach sigue viendo el registro F3',
      rejected(upd) && o.snapshot?.schema_version === 5 && o.snapshot?.revision === amBefore.revision,
      `update=${err(upd)} resumen_schema=${o.snapshot?.schema_version} revision=${o.snapshot?.revision}`);
  }

  // L.8 El camino legítimo sigue funcionando y es lo único que llega a métricas, exportación y coach.
  {
    const r = await f3(am, 'DECLARE_MEAL', today, { request_id: randomUUID(), expected_revision: 0, plan_version_id: am.version, meal_id: am.meals[1], status: 'REALIZADO' });
    const o = await observe(cl, am);
    const v = o.views.find((x) => x.localDate === today);
    const retired = legacyRetired(await am.client.rpc('save_daily_discipline_checkin', { p_payload: legacyPayload() }));
    ok('L.8', 'F3 sigue escribiendo; el coach ve exactamente lo declarado por F3 (1 realizada y 1 no realizada de 3) y la exportación solo la fila F3; el RPC antiguo responde que está retirado',
      !r.error && v.nutrition.metrics.done === 1 && v.nutrition.metrics.notDone === 1 && v.nutrition.metrics.planned === 3
        && o.exported.length === 1 && o.exported[0].Formato === 'F3' && o.exported[0].Comidas_Realizadas === 1 && retired,
      `f3=${err(r)} hechas=${v.nutrition.metrics.done} no=${v.nutrition.metrics.notDone} previstas=${v.nutrition.metrics.planned} export=${o.exported.map((e) => `${e.Formato}:${e.Comidas_Realizadas}`).join(',')} retirado=${retired}`);
  }
} catch (error) {
  fatal = error;
  log(`FATAL: ${error.stack ?? error.message}`);
} finally {
  const report = {};
  try {
    if (created.users.length) {
      checked(await admin.from('system_notifications').delete().in('recipient_id', created.users), 'avisos');
      if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos atletas');
      checked(await admin.from('daily_logs').delete().in('user_id', created.users), 'diarios');
    }
    for (const id of created.users) await admin.auth.admin.deleteUser(id);
    report.users = 0;
    for (const id of created.users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) report.users += 1; }
    report.logs = created.users.length ? (await admin.from('daily_logs').select('*', { count: 'exact', head: true }).in('user_id', created.users)).count : 0;
    report.profiles = created.athleteProfiles.length ? (await admin.from('athletes_profile').select('*', { count: 'exact', head: true }).in('id', created.athleteProfiles)).count : 0;
    ok('Z', 'limpieza: 0 cuentas, registros diarios y perfiles QA', report.users === 0 && report.logs === 0 && report.profiles === 0, `${report.users}/${report.logs}/${report.profiles}`);
  } catch (error) {
    ok('Z', 'limpieza', false, `falló: ${error.message}`);
  }
  const pass = results.filter((r) => r.pass).length;
  mkdirSync(resolve(REPO, '.lab/review-evidence'), { recursive: true });
  const evidence = resolve(REPO, '.lab/review-evidence', `f3-legacy-${TARGET}-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), target: TARGET === 'local' ? 'genesis-f3 (Docker)' : REF, fatal: fatal ? redact(fatal.message) : null, results }, null, 2));
  log(`RESUMEN F3 CAMINO ANTIGUO ${TARGET.toUpperCase()} ${RUN}: ${pass} PASS, ${results.length - pass} FAIL${fatal ? ' (con error fatal)' : ''}. Evidencia: ${evidence.replace(REPO, '.')}`);
  process.exit(results.length && pass === results.length && !fatal ? 0 : 1);
}
