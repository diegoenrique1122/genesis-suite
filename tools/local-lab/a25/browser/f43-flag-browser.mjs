// Compuerta de compilación de la escritura v2 de Trainer Pro (VITE_TRAINER_PRO_V2_WRITE), verificada en el PAQUETE COMPILADO,
// SOLO en genesis-a25 y con cuentas ficticias. Se compilan tres paquetes (variable ausente, «false» y «true») fuera del repositorio
// (.lab, ignorado por Git) y se sirven con `vite preview`.
//   A  ausente + P-A:   guardado v1 (sin opciones de omisión ni sustitución), sin confirmación de «sin detalle»
//   A2 «false» + P-A:   igual que ausente
//   B  «true» + D4:     omisión y sustitución guardadas en v2; la referencia de progreso del original no cambia
//   C  «true» + P-A:    el servidor rechaza v2; UNA sola llamada, sin reintento en v1, sin filas
//   D  ausente + D4:    se vuelve al modo v1: la sustitución ya guardada sigue leyéndose con ambos nombres y fuera de la progresión
// SIEMPRE restaura la función inicial. Uso: node tools/local-lab/a25/browser/f43-flag-browser.mjs
import { randomBytes } from 'node:crypto';
import { record, results, sql, writeReport, assertTarget } from '../harness.mjs';
import { bootstrapLab } from '../bootstrap.mjs';
import { aclFingerprint, applyD4, applyPA, applyPB, fnDefB64, restoreDefinition } from '../pb-lab.mjs';
import { APP_URL, buildApp, launch, login, newGuardedContext, startPreview, watch } from './browser-harness.mjs';

const RUN = `flg${randomBytes(3).toString('hex')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), pass);
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
const ex = (name, sets, rir = 2) => ({ name, muscle: 'X', sets, reps: '8-10', rir, restSets: '90s' });
const plan = [1, 2, 3, 4, 5, 6].map((d) => ({ day: d, title: `Rutina Alfa D${d}`, exercises: [ex('Press de Banca', 3), ex('Remo con Barra', 2), ex('Peso Muerto', 2, 1)] }));
const json = (v) => JSON.stringify(v).replace(/'/g, "''");
const TZ = 'America/Bogota';

assertTarget();
let preview; let browser; let exitCode = 1; let A; let profileA; let def0; let defPA; let applied = false; let orig; let env; let credentials;
const sink = { errors: [], bad: [], apiRequests: 0, blocked: new Set(), tolerate: false };
try {
  const boot = await bootstrapLab({ run: RUN, probe: false });
  A = boot.A; env = boot.env; credentials = boot.credentials;
  profileA = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
  orig = sql(`select coalesce(b2c_plan::text,''), coalesce(routine_status,''), coalesce(full_name,'') from public.athletes_profile where id='${profileA}';`)[0];
  sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}';
    update public.athletes_profile set full_name='Atleta A FLG', b2c_plan='ELITE', routine_status='APPROVED', training_plan='${json(plan)}'::jsonb where id='${profileA}';`);
  const dbRow = (day, extra = '') => sql(`select performance_data::text from public.athlete_training_sessions where athlete_id='${profileA}' and routine_day=${day} ${extra} order by completed_at desc limit 1;`)[0]?.join('|');
  const dbCount = (day) => Number(sql(`select count(*) from public.athlete_training_sessions where athlete_id='${profileA}' and routine_day=${day};`)[0][0]);
  const dbTotal = () => Number(sql(`select count(*) from public.athlete_training_sessions where athlete_id='${profileA}';`)[0][0]);

  // Sesión anterior del MISMO día de rutina con el ejercicio original sin sustituir (Remo 50 KG × 10, RIR 2).
  const programId = sql(`select id from public.athlete_programs where athlete_id='${profileA}' order by created_at desc limit 1;`)[0][0];
  const coachId = sql(`select coach_id from public.athletes_profile where id='${profileA}';`)[0][0];
  sql(`insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
    values ('${programId}', '${profileA}', '${coachId}', 1, '2026-11-01', '${TZ}', '${json(plan[0])}'::jsonb, '${json({ schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 1, exercise_name: 'Remo con Barra', sets: [{ set_number: 1, reps: 10, weight: 50, rir: 2 }] }] })}'::jsonb, now() - interval '20 days');`);

  // Tres paquetes compilados (variable ausente, «false» y «true»).
  const dist = { absent: buildApp(env, 'absent', 'absent'), false: buildApp(env, 'false', 'false'), on: buildApp(env, 'true', 'on') };
  ok('K0', 'se compilaron los tres paquetes (variable ausente, false y true) fuera del repositorio', '3', String(Object.keys(dist).length));

  def0 = fnDefB64();
  const acl0 = aclFingerprint();
  applyPA(); applied = true; defPA = fnDefB64();
  browser = await launch();

  const athletePage = async (distName, { dialogs } = {}) => {
    if (preview) { preview.stop(); await sleep(800); }
    preview = await startPreview(dist[distName]);
    const ctx = await newGuardedContext(browser, { viewport: { width: 430, height: 1900 } }, sink);
    const page = await ctx.newPage();
    watch(page, sink, `atleta-${distName}`);
    const log = { alerts: [], confirms: [], rpc: 0 };
    page.on('dialog', async (d) => { if (d.type() === 'confirm') { log.confirms.push(d.message()); return d.accept(); } log.alerts.push(d.message()); return d.accept(); });
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/rpc/genesis_athlete_complete_training_session')) log.rpc += 1; });
    await login(page, A.ath1.email, credentials.ath1);
    await page.goto(`${APP_URL}/client/entrenamiento`);
    await page.locator('input[aria-label="Press de Banca serie 1 peso"]').waitFor({ timeout: 30000 });
    await page.getByRole('button', { name: 'KG', exact: true }).click();
    return { ctx, page, log, ...(dialogs ?? {}) };
  };
  const f = (page, name, set, what) => page.locator(`input[aria-label="${name} serie ${set} ${what}"]`);
  const goDay = (page, n) => page.getByRole('button', { name: new RegExp(`Día\\s*${n}`) }).first().click();
  const waitAlert = async (log, re) => { for (let i = 0; i < 40 && !log.alerts.some((m) => re.test(m)); i++) await sleep(250); return log.alerts.some((m) => re.test(m)); };
  const controls = async (page) => ({
    omit: await page.locator('button[aria-label$=" omitir"]').count(),
    remaining: await page.locator('button[aria-label$="omitir series restantes"]').count(),
    substitute: await page.locator('button[aria-label$="hice otro ejercicio"]').count(),
  });
  const coachPage = async () => {
    const ctx = await newGuardedContext(browser, { viewport: { width: 1200, height: 2200 } }, sink);
    const page = await ctx.newPage();
    watch(page, sink, 'coach');
    await login(page, A.coachE.email, credentials.coachE);
    await page.goto(`${APP_URL}/coach/client/${profileA}`);
    await page.getByRole('button', { name: /^General$/ }).first().click();
  await page.getByTestId('athlete-statistics').locator(':scope > summary').click();
    await page.getByTestId('session-card').first().waitFor({ timeout: 30000 });
    return { ctx, page };
  };
  const cellState = async (c, id) => `${await c.getByTestId(id).getAttribute('data-state')}:${((await c.getByTestId(id).innerText()) || '').trim()}`;

  // ================= A: variable AUSENTE contra P-A =================
  let { ctx, page, log } = await athletePage('absent');
  const ca = await controls(page);
  ok('A1', 'compuerta ausente: no se ofrecen omisiones, «omitir series restantes» ni sustituciones', '0/0/0', `${ca.omit}/${ca.remaining}/${ca.substitute}`);
  ok('A2', 'compuerta ausente: no aparece la columna «Estado»', '0', String(await page.getByText('Estado', { exact: true }).count()));
  await goDay(page, 2);
  await f(page, 'Press de Banca', 1, 'peso').fill('60'); await f(page, 'Press de Banca', 1, 'repeticiones').fill('8'); await f(page, 'Press de Banca', 1, 'RIR').fill('1');
  await f(page, 'Press de Banca', 3, 'repeticiones').fill('6');
  await f(page, 'Remo con Barra', 1, 'peso').fill('0'); await f(page, 'Remo con Barra', 1, 'repeticiones').fill('0'); await f(page, 'Remo con Barra', 1, 'RIR').fill('0');
  ok('A3', 'el resumen del día solo habla de lo que v1 puede guardar', '3 con datos · 4 sin registrar', ((await page.getByTestId('execution-summary').innerText()) || '').trim());
  await page.getByRole('button', { name: /Completar Día 2/ }).click();
  ok('A4', 'el guardado v1 funciona contra P-A y no pide confirmación', 'true/0', `${await waitAlert(log, /completado y guardado/)}/${log.confirms.length}`);
  const d2 = JSON.parse(dbRow(2));
  ok('A5', 'BD: formato 1, sin estado por serie, cero conservado, series sin dato ausentes', '1/false/0,0,0/[0,1]', `${d2.schema_version}/${JSON.stringify(d2).includes('status')}/${[d2.exercises[1].sets[0].weight, d2.exercises[1].sets[0].reps, d2.exercises[1].sets[0].rir]}/[${d2.exercises.map((e) => e.exercise_index)}]`);
  log.alerts.length = 0;
  await goDay(page, 3);
  await page.getByRole('button', { name: /Completar Día 3/ }).click();
  ok('A6', 'finalizar sin detalle en v1: recorrido anterior, sin confirmación, se guarda {}', 'true/0/{}', `${await waitAlert(log, /completado y guardado/)}/${log.confirms.length}/${dbRow(3)}`);
  await ctx.close();

  // ================= A2: variable «false» contra P-A =================
  ({ ctx, page, log } = await athletePage('false'));
  const cf = await controls(page);
  ok('A7', 'compuerta «false»: mismas opciones ausentes', '0/0/0', `${cf.omit}/${cf.remaining}/${cf.substitute}`);
  await goDay(page, 4);
  await f(page, 'Peso Muerto', 1, 'repeticiones').fill('5');
  await page.getByRole('button', { name: /Completar Día 4/ }).click();
  ok('A8', 'con «false» también se guarda en v1 contra P-A', 'true/1', `${await waitAlert(log, /completado y guardado/)}/${JSON.parse(dbRow(4)).schema_version}`);
  await ctx.close();

  // ================= B: compuerta ENCENDIDA contra D4 =================
  applyPB(); applyD4();
  ok('B0', 'P-B y D4 aplicadas en orden solo en genesis-a25; propietario, privilegios y comentario intactos', acl0, aclFingerprint());
  ({ ctx, page, log } = await athletePage('on'));
  const cb = await controls(page);
  ok('B1', 'compuerta encendida: aparecen omitir (7 series), omitir series restantes (3) y sustituciones (3)', '7/3/3', `${cb.omit}/${cb.remaining}/${cb.substitute}`);
  const refBefore = (await page.locator('section').filter({ hasText: 'Referencia de progreso' }).first().innerText()) || '';
  ok('B2', 'antes de guardar, la referencia de Remo con Barra sale de la sesión anterior (50 KG)', 'true', String(/Remo con Barra[\s\S]*Última serie: 50 KG × 10 reps · RIR 2/.test(refBefore)));
  await f(page, 'Press de Banca', 1, 'peso').fill('60'); await f(page, 'Press de Banca', 1, 'repeticiones').fill('8'); await f(page, 'Press de Banca', 1, 'RIR').fill('1');
  await page.locator('button[aria-label="Press de Banca serie 2 omitir"]').click();
  await page.locator('button[aria-label="Remo con Barra hice otro ejercicio"]').click();
  await page.locator('input[aria-label="Remo con Barra ejercicio ejecutado"]').fill('Remo con Mancuerna');
  await f(page, 'Remo con Barra', 1, 'peso').fill('40'); await f(page, 'Remo con Barra', 1, 'repeticiones').fill('10'); await f(page, 'Remo con Barra', 1, 'RIR').fill('1');
  await page.locator('button[aria-label="Remo con Barra serie 2 omitir"]').click();
  await page.getByRole('button', { name: /Completar Día 1/ }).click();
  ok('B3', 'con la compuerta encendida se guarda en v2 contra D4', 'true', String(await waitAlert(log, /completado y guardado/)));
  const d1 = JSON.parse(dbRow(1, `and local_date <> '2026-11-01'`));
  const e1 = d1.exercises.find((e) => e.exercise_index === 1);
  ok('B4', 'BD: formato 2, omitida, sustitución con prescrito y ejecutado', '2/COMPLETED,SKIPPED/Remo con Barra/Remo con Mancuerna', `${d1.schema_version}/${d1.exercises[0].sets.map((s) => s.status)}/${e1.exercise_name}/${e1.substitution.executed_name}`);
  await page.reload();
  await f(page, 'Press de Banca', 1, 'peso').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'KG', exact: true }).click();
  await page.getByText(/Última serie: 60 KG × 8 reps · RIR 1/).first().waitFor({ timeout: 15000 }).catch(() => {});
  const refOn = (await page.locator('section').filter({ hasText: 'Referencia de progreso' }).first().innerText()) || '';
  ok('B5', 'encendida: la referencia del original sigue en 50 KG y no incorpora los 40 KG del sustituto', 'true/false', `${/Remo con Barra[\s\S]*Última serie: 50 KG × 10 reps · RIR 2/.test(refOn)}/${/40 KG/.test(refOn)}`);
  await ctx.close();

  // ================= C: compuerta ENCENDIDA contra P-A (RPC sin v2) =================
  restoreDefinition(defPA);
  ({ ctx, page, log } = await athletePage('on'));
  const before = dbTotal();
  await goDay(page, 5);
  await page.locator('button[aria-label="Press de Banca serie 2 omitir"]').click();
  await f(page, 'Press de Banca', 1, 'repeticiones').fill('5');
  sink.tolerate = true;
  await page.getByRole('button', { name: /Completar Día 5/ }).click();
  const rejected = await waitAlert(log, /no es compatible/);
  await sleep(2500);
  sink.tolerate = false;
  ok('C1', 'el servidor rechaza v2 y la pantalla avisa que la versión no es compatible', 'true', String(rejected));
  ok('C2', 'una sola llamada a la RPC: no hay reintento automático en v1', '1', String(log.rpc));
  ok('C3', 'no se guardó nada, ni siquiera una versión reducida en v1', `0/${before}`, `${dbCount(5)}/${dbTotal()}`);
  await ctx.close();
  applyPB(); applyD4();

  // ================= D: variable AUSENTE contra D4 (volver al modo v1) =================
  ({ ctx, page, log } = await athletePage('absent'));
  const cd = await controls(page);
  ok('D1', 'tras volver al modo v1 no se ofrecen omisiones ni sustituciones', '0/0/0', `${cd.omit}/${cd.remaining}/${cd.substitute}`);
  const refOff = (await page.locator('section').filter({ hasText: 'Referencia de progreso' }).first().innerText()) || '';
  ok('D2', 'modo v1: la sustitución ya guardada queda fuera de la progresión del original (50 KG, no 40) y el ejercicio no sustituido (Press 60 KG) cuenta', 'true/false/true', `${/Remo con Barra[\s\S]*Última serie: 50 KG × 10 reps · RIR 2/.test(refOff)}/${/40 KG/.test(refOff)}/${/Press de Banca[\s\S]*Última serie: 60 KG × 8 reps · RIR 1/.test(refOff)}`);
  await goDay(page, 6);
  await f(page, 'Press de Banca', 1, 'repeticiones').fill('7');
  await page.getByRole('button', { name: /Completar Día 6/ }).click();
  ok('D3', 'modo v1 contra D4: la RPC acepta el guardado v1 (los dos formatos conviven)', 'true/1', `${await waitAlert(log, /completado y guardado/)}/${JSON.parse(dbRow(6)).schema_version}`);
  await ctx.close();
  const co = await coachPage();
  ok('D4', 'el coach, con el paquete en modo v1, ve las 6 sesiones (anterior, v1 con y sin detalle, v2 con sustitución, v1 de los días 4 y 6)', '6', String(await co.page.getByTestId('session-card').count()));
  const newDay1 = co.page.getByTestId('session-card').filter({ hasText: 'Día 1' }).first();
  await newDay1.getByRole('button').first().click();
  await newDay1.getByTestId('executed-1').waitFor({ timeout: 10000 });
  ok('D5', 'modo v1: la sustitución ya guardada sigue mostrando el ejercicio ejecutado y sus datos, y la omisión sigue como «Omitida»', 'true/recorded:40 KG/skipped:Omitida', `${/Ejecutado: Remo con Mancuerna/.test((await newDay1.getByTestId('executed-1').innerText()) || '')}/${await cellState(newDay1, 'w-1-1')}/${await cellState(newDay1, 'r-0-2')}`);
  const day2Card = co.page.getByTestId('session-card').filter({ hasText: 'Día 2' }).first();
  await day2Card.getByRole('button').first().click();
  await day2Card.getByTestId('exercise-0').waitFor({ timeout: 10000 });
  ok('D6', 'las sesiones v1 guardadas en modo v1 se leen con el rótulo de formato anterior y sin «Omitida»', '1/0', `${await day2Card.getByTestId('legacy-format').count()}/${await day2Card.locator('[data-state="skipped"]').count()}`);
  await co.ctx.close();

  const unexpected = sink.errors.filter((e) => !/Failed to load resource|400|ERR_FAILED|Genesis Trainer Pro completion|Genesis training completion RPC/i.test(e));
  ok('E1', 'sin errores de página inesperados (los del rechazo del modo C son esperados)', '0', String(unexpected.length));
  if (unexpected.length) console.log('detalle:', unexpected.slice(0, 4).join(' || '));
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.log('Compuerta navegador error:', e.message);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { preview?.stop(); } catch { /* sin acción */ }
  try {
    if (applied && def0) {
      restoreDefinition(def0);
      applied = false;
      ok('Z', 'laboratorio restaurado: la función vuelve a su definición inicial (idéntica byte a byte)', 'true', String(fnDefB64() === def0));
    }
  } catch (e) { console.log('restauración:', e.message); }
  try { if (profileA) sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}'; update public.athletes_profile set b2c_plan=nullif('${orig?.[0] ?? ''}',''), routine_status=nullif('${orig?.[1] ?? ''}',''), training_plan=null, coach_note=null, full_name=nullif('${orig?.[2] ?? ''}','') where id='${profileA}';`); } catch (e) { console.log('restauración A:', e.message); }
  console.log(`RESUMEN COMPUERTA V2 NAVEGADOR RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`flag-browser-${RUN}`)}`);
  process.exit(results.every((r) => r.ok) && exitCode === 0 ? 0 : 1);
}
