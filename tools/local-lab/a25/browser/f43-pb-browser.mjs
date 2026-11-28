// P-B (primera entrega) - recorrido atleta -> guardado -> coach en navegador, SOLO en genesis-a25 y con cuentas ficticias.
// Aplica P-A y P-B al laboratorio (en orden), guarda desde Trainer Pro una sesión parcial con omisión, serie sin registro y ceros,
// una sesión finalizada sin detalle (con confirmación) y una de solo omitidas; el coach asignado las abre junto a un histórico v1.
// Al final comprueba la reversión de la RPC (el coach sigue leyendo la sesión v2; la pantalla del atleta falla con mensaje claro) y
// SIEMPRE restaura la función a su definición inicial. Uso: node tools/local-lab/a25/browser/f43-pb-browser.mjs
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { record, results, sql, writeReport, assertTarget } from '../harness.mjs';
import { bootstrapLab } from '../bootstrap.mjs';
import { aclFingerprint, applyPA, applyPB, fnDefB64, restoreDefinition } from '../pb-lab.mjs';
import { buildWorkoutPerformanceData } from '../../../../src/utils/workoutPerformanceData.js';
import { APP_URL, evidenceDir, launch, login, newGuardedContext, startApp, watch } from './browser-harness.mjs';

const RUN = `pbb${randomBytes(3).toString('hex')}`;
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
let app; let browser; let exitCode = 1; let A; let profileA; let def0; let defPA; let applied = false; let orig; let hist1;
try {
  const boot = await bootstrapLab({ run: RUN, probe: false });
  A = boot.A;
  profileA = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
  orig = sql(`select coalesce(b2c_plan::text,''), coalesce(routine_status,''), coalesce(full_name,'') from public.athletes_profile where id='${profileA}';`)[0];
  sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}';
    update public.athletes_profile set full_name='Atleta A PB', b2c_plan='ELITE', routine_status='APPROVED', training_plan='${json(plan)}'::jsonb where id='${profileA}';`);
  const dbRow = (day) => sql(`select performance_data::text from public.athlete_training_sessions where athlete_id='${profileA}' and routine_day=${day};`)[0]?.join('|');
  const dbCount = (day) => Number(sql(`select count(*) from public.athlete_training_sessions where athlete_id='${profileA}' and routine_day=${day};`)[0][0]);

  // Histórico v1 guardado con la RPC ORIGINAL (antes de aplicar P-A y P-B).
  def0 = fnDefB64();
  const v1 = buildWorkoutPerformanceData({ routineDay: 4, routine: plan[3], executionData: { '4:0:1': { weight: '55', reps: '9', rir: '2' }, '4:0:3': { reps: '6' } }, weightUnit: 'KG', schemaVersion: 1 });
  const rv1 = await A.ath1.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 4, p_time_zone: TZ, p_performance_data: v1 });
  ok('N0', 'histórico v1 guardado con la RPC original antes de las migraciones', 'sin error', rv1.error ? rv1.error.message : 'sin error');
  hist1 = dbRow(4);
  const acl0 = aclFingerprint();
  applyPA(); applied = true; defPA = fnDefB64(); applyPB();
  ok('N1', 'P-A y P-B aplicadas en orden solo en genesis-a25; privilegios y comentario de la función intactos', acl0, aclFingerprint());

  app = await startApp(boot.env);
  browser = await launch();
  const shots = evidenceDir(RUN);
  const sink = { errors: [], bad: [], apiRequests: 0, blocked: new Set(), tolerate: false };

  // ---------- Atleta: Trainer Pro ----------
  const ctxA = await newGuardedContext(browser, { viewport: { width: 430, height: 1500 } }, sink);
  const pa = await ctxA.newPage();
  watch(pa, sink, 'atleta');
  const alerts = []; const confirms = []; let confirmAnswer = true;
  pa.on('dialog', async (d) => {
    if (d.type() === 'confirm') { confirms.push(d.message()); return confirmAnswer ? d.accept() : d.dismiss(); }
    alerts.push(d.message()); return d.accept();
  });
  await login(pa, A.ath1.email, boot.credentials.ath1);
  await pa.goto(`${APP_URL}/client/entrenamiento`);
  const f = (name, set, what) => pa.locator(`input[aria-label="${name} serie ${set} ${what}"]`);
  const row = (e, s) => pa.getByTestId(`set-row-${e}-${s}`);
  const state = async (e, s) => row(e, s).getAttribute('data-state');
  await f('Press de Banca', 1, 'peso').waitFor({ timeout: 30000 });
  await pa.getByRole('button', { name: 'KG', exact: true }).click();

  // Día 1: Press: serie 1 completada, 2 omitida, 3 sin registrar. Remo: serie 1 en cero y «Omitir series restantes». Peso Muerto sin tocar.
  await f('Press de Banca', 1, 'peso').fill('60');
  await f('Press de Banca', 1, 'repeticiones').fill('8');
  await f('Press de Banca', 1, 'RIR').fill('1');
  await pa.locator('button[aria-label="Press de Banca serie 2 omitir"]').click();
  await f('Remo con Barra', 1, 'peso').fill('0');
  await f('Remo con Barra', 1, 'repeticiones').fill('0');
  await f('Remo con Barra', 1, 'RIR').fill('0');
  await pa.locator('button[aria-label="Remo con Barra omitir series restantes"]').click();
  ok('U1', 'checklist: serie 1 completada, serie 2 omitida y serie 3 sin registrar (Press)', 'completed/skipped/unrecorded', [await state(0, 1), await state(0, 2), await state(0, 3)].join('/'));
  ok('U2', 'una serie omitida bloquea sus campos', 'true/true/true', [await f('Press de Banca', 2, 'peso').isDisabled(), await f('Press de Banca', 2, 'repeticiones').isDisabled(), await f('Press de Banca', 2, 'RIR').isDisabled()].join('/'));
  ok('U3', '«Omitir series restantes» conserva la serie completada (los ceros siguen visibles) y omite la restante', '0/0/0/completed/skipped', [await f('Remo con Barra', 1, 'peso').inputValue(), await f('Remo con Barra', 1, 'repeticiones').inputValue(), await f('Remo con Barra', 1, 'RIR').inputValue(), await state(1, 1), await state(1, 2)].join('/'));
  ok('U4', 'el ejercicio sin acciones queda sin registrar', 'unrecorded/unrecorded', `${await state(2, 1)}/${await state(2, 2)}`);
  ok('U5', 'resumen del día: completadas, omitidas y sin registrar', '2 completadas · 2 omitidas · 3 sin registrar', ((await pa.getByTestId('execution-summary').innerText()) || '').trim());
  await pa.screenshot({ path: join(shots, 'atleta-checklist-dia1.png'), fullPage: true });
  await pa.getByRole('button', { name: /Completar Día 1/ }).click();
  for (let i = 0; i < 40 && !alerts.length; i++) await sleep(250);
  ok('S1', 'con acciones registradas se guarda sin pedir confirmación de «sin detalle»', '0/true', `${confirms.length}/${alerts.some((m) => /completado y guardado/.test(m))}`);
  const d1 = JSON.parse(dbRow(1));
  ok('S2', 'BD: formato 2; Press = completada + omitida (la serie 3 no existe); Remo = cero conservado + omitida; Peso Muerto no viaja', '2/COMPLETED,SKIPPED/0,0,0,COMPLETED,SKIPPED/[0,1]', `${d1.schema_version}/${d1.exercises[0].sets.map((s) => s.status)}/${[d1.exercises[1].sets[0].weight, d1.exercises[1].sets[0].reps, d1.exercises[1].sets[0].rir, d1.exercises[1].sets[0].status, d1.exercises[1].sets[1].status].join(',')}/[${d1.exercises.map((e) => e.exercise_index)}]`);

  // Referencia de progreso en la pantalla del atleta: usa solo la serie completada con carga.
  await pa.reload();
  await f('Press de Banca', 1, 'peso').waitFor({ timeout: 30000 });
  await pa.getByRole('button', { name: 'KG', exact: true }).click();
  await pa.getByText(/Última serie: 60 KG × 8 reps · RIR 1/).first().waitFor({ timeout: 15000 }).catch(() => {});
  const refText = (await pa.locator('section').filter({ hasText: 'Referencia de progreso' }).first().innerText()) || '';
  ok('P1', 'la progresión del atleta usa la serie completada (60 KG × 8, RIR 1) y no una omitida ni el cero', 'true', String(/Última serie: 60 KG × 8 reps · RIR 1/.test(refText)));

  // Día 2: finalizar sin detalle. Primero se descarta la confirmación (no se guarda), luego se acepta.
  const goDay = async (n) => pa.getByRole('button', { name: new RegExp(`Día\\s*${n}`) }).first().click();
  await goDay(2);
  alerts.length = 0; confirms.length = 0; confirmAnswer = false;
  await pa.getByRole('button', { name: /Completar Día 2/ }).click();
  for (let i = 0; i < 20 && !confirms.length; i++) await sleep(250);
  await sleep(800);
  ok('S3', 'sin series registradas pide confirmación explícita; al descartarla no se guarda nada', 'true/0/0', `${/sin detalle/.test(confirms[0] || '')}/${dbCount(2)}/${alerts.length}`);
  confirmAnswer = true; confirms.length = 0;
  await pa.getByRole('button', { name: /Completar Día 2/ }).click();
  for (let i = 0; i < 40 && !alerts.length; i++) await sleep(250);
  const d2 = JSON.parse(dbRow(2));
  ok('S4', 'al confirmar se guarda como sesión sin detalle: schema_version 2 y exercises []', '1/2/[]', `${confirms.length}/${d2.schema_version}/${JSON.stringify(d2.exercises)}`);

  // Día 3: solo omitidas (acciones registradas): no pide confirmación y se conservan.
  await goDay(3);
  alerts.length = 0; confirms.length = 0;
  await pa.locator('button[aria-label="Remo con Barra omitir series restantes"]').click();
  await pa.getByRole('button', { name: /Completar Día 3/ }).click();
  for (let i = 0; i < 40 && !alerts.length; i++) await sleep(250);
  const d3 = JSON.parse(dbRow(3));
  ok('S5', 'solo series omitidas: sin confirmación y conservadas (SKIPPED, SKIPPED)', '0/SKIPPED,SKIPPED', `${confirms.length}/${d3.exercises[0].sets.map((s) => s.status)}`);
  await ctxA.close();

  // ---------- Coach asignado ----------
  const ctxC = await newGuardedContext(browser, { viewport: { width: 1200, height: 1800 } }, sink);
  const pc = await ctxC.newPage();
  watch(pc, sink, 'coach');
  await login(pc, A.coachE.email, boot.credentials.coachE);
  const openCoach = async () => {
    await pc.goto(`${APP_URL}/coach/client/${profileA}`);
    await pc.getByRole('button', { name: /^General$/ }).first().click();
  await pc.getByTestId('athlete-statistics').locator(':scope > summary').click();
    await pc.getByTestId('session-card').first().waitFor({ timeout: 30000 });
  };
  await openCoach();
  ok('R0', 'el coach asignado ve las 4 sesiones (3 nuevas v2 y el histórico v1)', '4', String(await pc.getByTestId('session-card').count()));
  const card = (n) => pc.getByTestId('session-card').filter({ hasText: `Día ${n}` }).first();
  const cellState = async (c, id) => `${await c.getByTestId(id).getAttribute('data-state')}:${((await c.getByTestId(id).innerText()) || '').trim()}`;
  await card(1).getByRole('button').first().click();
  const c1 = card(1);
  await c1.getByTestId('exercise-0').waitFor({ timeout: 10000 });
  ok('R1', 'sesión parcial: serie 1 completada con valores (60 KG, 8, 1)', 'recorded:60 KG/recorded:8/recorded:1', [await cellState(c1, 'w-0-1'), await cellState(c1, 'r-0-1'), await cellState(c1, 'i-0-1')].join('/'));
  ok('R2', 'omisión explícita: la serie 2 se ve «Omitida» en peso, repeticiones y RIR', 'skipped:Omitida/skipped:Omitida/skipped:Omitida', [await cellState(c1, 'w-0-2'), await cellState(c1, 'r-0-2'), await cellState(c1, 'i-0-2')].join('/'));
  ok('R3', 'serie sin registro: la serie 3 se ve «Sin registro»', 'absent:Sin registro/absent:Sin registro/absent:Sin registro', [await cellState(c1, 'w-0-3'), await cellState(c1, 'r-0-3'), await cellState(c1, 'i-0-3')].join('/'));
  ok('R4', 'cero registrado: Remo serie 1 se ve 0 KG / 0 / 0 (valor, no «Sin registro») y la serie 2 «Omitida»', 'recorded:0 KG/recorded:0/recorded:0/skipped:Omitida', [await cellState(c1, 'w-1-1'), await cellState(c1, 'r-1-1'), await cellState(c1, 'i-1-1'), await cellState(c1, 'r-1-2')].join('/'));
  const ex2 = await c1.getByTestId('exercise-2').locator('[data-state="absent"]').count();
  ok('R5', 'ejercicio sin acciones: 6 «Sin registro» y ningún valor ni omitida', '6/0/0', `${ex2}/${await c1.getByTestId('exercise-2').locator('[data-state="recorded"]').count()}/${await c1.getByTestId('exercise-2').locator('[data-state="skipped"]').count()}`);
  ok('R6', 'una sesión v2 no muestra el rótulo de formato anterior', '0', String(await c1.getByTestId('legacy-format').count()));
  await pc.screenshot({ path: join(shots, 'coach-sesion-v2.png'), fullPage: true });

  await card(2).getByRole('button').first().click();
  await card(2).getByTestId('no-detail').waitFor({ timeout: 10000 });
  ok('R7', 'sesión finalizada sin detalle (v2, exercises []): mensaje y rutina guardada visible', 'Sesión finalizada sin series registradas/3', `${((await card(2).getByTestId('no-detail').innerText()) || '').trim()}/${await card(2).locator('[data-testid^="exercise-"]').count()}`);
  await card(3).getByRole('button').first().click();
  await card(3).getByTestId('exercise-1').waitFor({ timeout: 10000 });
  ok('R8', 'sesión de solo omitidas: se muestra con detalle y las dos series «Omitida»', 'false/skipped:Omitida/skipped:Omitida', `${(await card(3).getByTestId('no-detail').count()) > 0}/${await cellState(card(3), 'r-1-1')}/${await cellState(card(3), 'r-1-2')}`);
  await card(4).getByRole('button').first().click();
  await card(4).getByTestId('exercise-0').waitFor({ timeout: 10000 });
  const c4 = card(4);
  ok('R9', 'histórico v1: rótulo de formato anterior, series con dato y «Sin registro» (nunca «Omitida»)', '1/recorded:55 KG/absent:Sin registro/0', `${await c4.getByTestId('legacy-format').count()}/${await cellState(c4, 'w-0-1')}/${await cellState(c4, 'w-0-2')}/${await c4.locator('[data-state="skipped"]').count()}`);
  ok('R10', 'el histórico v1 guardado antes de las migraciones no cambió', 'true', String(dbRow(4) === hist1));

  // ---------- Reversión de la RPC con el recorrido ya guardado ----------
  restoreDefinition(defPA);
  ok('V1', 'RPC revertida de P-B a P-A (definición idéntica a la de P-A)', 'true', String(fnDefB64() === defPA));
  await openCoach();
  await card(1).getByRole('button').first().click();
  await card(1).getByTestId('exercise-0').waitFor({ timeout: 10000 });
  ok('V2', 'con la RPC revertida el coach sigue leyendo la sesión v2 ya guardada (lectura por tabla, no por RPC)', 'recorded:60 KG/skipped:Omitida', `${await cellState(card(1), 'w-0-1')}/${await cellState(card(1), 'r-0-2')}`);
  const ctxB = await newGuardedContext(browser, { viewport: { width: 430, height: 1500 } }, sink);
  const pb = await ctxB.newPage();
  watch(pb, sink, 'atleta-revertida');
  const alertsB = [];
  pb.on('dialog', async (d) => { alertsB.push(d.message()); await d.accept(); });
  await login(pb, A.ath1.email, boot.credentials.ath1);
  await pb.goto(`${APP_URL}/client/entrenamiento`);
  await pb.locator('input[aria-label="Press de Banca serie 1 peso"]').waitFor({ timeout: 30000 });
  await pb.getByRole('button', { name: /Día\s*5/ }).first().click();
  await pb.locator('input[aria-label="Press de Banca serie 1 repeticiones"]').fill('5');
  sink.tolerate = true;
  await pb.getByRole('button', { name: /Completar Día 5/ }).click();
  for (let i = 0; i < 40 && !alertsB.length; i++) await sleep(250);
  ok('V3', 'con la RPC revertida la pantalla nueva (formato 2) no guarda y muestra el mensaje de versión no compatible: la pantalla debe revertirse ANTES que la RPC', '0/true', `${dbCount(5)}/${alertsB.some((m) => /no es compatible/.test(m))}`);
  sink.tolerate = false;
  await ctxB.close();
  await ctxC.close();
  const unexpected = sink.errors.filter((e) => !/Failed to load resource|400|ERR_FAILED|Genesis Trainer Pro completion|Genesis training completion RPC/i.test(e));
  ok('E1', 'sin errores de página inesperados durante el recorrido (los de la reversión son esperados)', '0', String(unexpected.length));
  if (unexpected.length) console.log('detalle:', unexpected.slice(0, 4).join(' || '));
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.log('P-B navegador error:', e.message);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { app?.stop(); } catch { /* sin acción */ }
  try {
    if (applied && def0) {
      restoreDefinition(def0);
      applied = false;
      const same = fnDefB64() === def0;
      ok('Z', 'laboratorio restaurado: la función vuelve a su definición inicial (idéntica byte a byte)', 'true', String(same));
    }
  } catch (e) { console.log('restauración:', e.message); }
  try { if (profileA) sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}'; update public.athletes_profile set b2c_plan=nullif('${orig?.[0] ?? ''}',''), routine_status=nullif('${orig?.[1] ?? ''}',''), training_plan=null, coach_note=null, full_name=nullif('${orig?.[2] ?? ''}','') where id='${profileA}';`); } catch (e) { console.log('restauración A:', e.message); }
  console.log(`RESUMEN P-B NAVEGADOR RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`pb-browser-${RUN}`)}`);
  process.exit(results.every((r) => r.ok) && exitCode === 0 ? 0 : 1);
}
