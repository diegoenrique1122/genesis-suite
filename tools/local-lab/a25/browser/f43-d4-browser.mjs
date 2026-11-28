// D4 - «Hice otro ejercicio»: recorrido atleta -> guardado -> coach en navegador, SOLO en genesis-a25 y con cuentas ficticias.
// Aplica P-A, P-B y D4 al laboratorio (en orden), guarda desde Trainer Pro una sesión con una sustitución y comprueba que el coach
// asignado ve ambos nombres y los datos ejecutados, que la referencia de progreso del ejercicio original no cambia, que los nombres
// inválidos se rechazan y que los históricos v1 y v2 con omisiones siguen legibles. Después revierte la RPC de D4 a P-B y comprueba
// cómo se muestra la sustitución guardada y qué ocurre al intentar otra. SIEMPRE restaura la función inicial.
// Uso: node tools/local-lab/a25/browser/f43-d4-browser.mjs
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { record, results, sql, writeReport, assertTarget } from '../harness.mjs';
import { bootstrapLab } from '../bootstrap.mjs';
import { aclFingerprint, applyD4, applyPA, applyPB, fnDefB64, restoreDefinition } from '../pb-lab.mjs';
import { buildWorkoutPerformanceData } from '../../../../src/utils/workoutPerformanceData.js';
import { APP_URL, evidenceDir, launch, login, newGuardedContext, startApp, watch } from './browser-harness.mjs';

const RUN = `d4b${randomBytes(3).toString('hex')}`;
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
let app; let browser; let exitCode = 1; let A; let profileA; let def0; let defPB; let applied = false; let orig; let hHist; let hOmit;
try {
  const boot = await bootstrapLab({ run: RUN, probe: false });
  A = boot.A;
  profileA = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
  orig = sql(`select coalesce(b2c_plan::text,''), coalesce(routine_status,''), coalesce(full_name,'') from public.athletes_profile where id='${profileA}';`)[0];
  sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}';
    update public.athletes_profile set full_name='Atleta A D4', b2c_plan='ELITE', routine_status='APPROVED', training_plan='${json(plan)}'::jsonb where id='${profileA}';`);
  const dbRow = (day, extra = '') => sql(`select performance_data::text from public.athlete_training_sessions where athlete_id='${profileA}' and routine_day=${day} ${extra} order by completed_at desc limit 1;`)[0]?.join('|');
  const dbCount = (day) => Number(sql(`select count(*) from public.athlete_training_sessions where athlete_id='${profileA}' and routine_day=${day};`)[0][0]);
  const dbHash = (day) => sql(`select md5(performance_data::text || workout_snapshot::text || id::text) from public.athlete_training_sessions where athlete_id='${profileA}' and routine_day=${day};`).map((r) => r[0]).join(',');

  // Histórico v1 con la RPC ORIGINAL, y una sesión v2 con omisión con P-A y P-B (antes de D4).
  def0 = fnDefB64();
  const acl0 = aclFingerprint();
  const v1 = buildWorkoutPerformanceData({ routineDay: 4, routine: plan[3], executionData: { '4:0:1': { weight: '55', reps: '9', rir: '2' }, '4:0:3': { reps: '6' } }, weightUnit: 'KG', schemaVersion: 1 });
  ok('N0', 'histórico v1 guardado con la RPC original', 'sin error', (await A.ath1.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 4, p_time_zone: TZ, p_performance_data: v1 })).error?.message ?? 'sin error');
  applyPA(); applied = true; applyPB(); defPB = fnDefB64();
  const omit = buildWorkoutPerformanceData({ routineDay: 2, routine: plan[1], executionData: { '2:0:1': { weight: '60', reps: '8', rir: '1' }, '2:0:2': { skipped: true } }, weightUnit: 'KG', schemaVersion: 2 });
  ok('N1', 'sesión v2 con omisión guardada con P-B antes de D4', 'sin error', (await A.ath1.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 2, p_time_zone: TZ, p_performance_data: omit })).error?.message ?? 'sin error');
  hHist = dbHash(4); hOmit = dbHash(2);
  applyD4();
  ok('N2', 'D4 aplicada en orden solo en genesis-a25; propietario, privilegios y comentario intactos', acl0, aclFingerprint());
  ok('N3', 'los históricos v1 y v2 con omisión no cambiaron al aplicar D4', `${hHist}/${hOmit}`, `${dbHash(4)}/${dbHash(2)}`);

  // Sesión anterior del MISMO día de rutina con el ejercicio original sin sustituir (Remo 50 KG × 10, RIR 2).
  const programId = sql(`select id from public.athlete_programs where athlete_id='${profileA}' order by created_at desc limit 1;`)[0][0];
  const coachId = sql(`select coach_id from public.athletes_profile where id='${profileA}';`)[0][0];
  const original = { schema_version: 2, weight_unit: 'KG', exercises: [{ exercise_index: 1, exercise_name: 'Remo con Barra', sets: [{ set_number: 1, status: 'COMPLETED', reps: 10, weight: 50, rir: 2 }] }] };
  sql(`insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
    values ('${programId}', '${profileA}', '${coachId}', 1, '2026-11-01', '${TZ}', '${json(plan[0])}'::jsonb, '${json(original)}'::jsonb, now() - interval '20 days');`);

  app = await startApp(boot.env);
  browser = await launch();
  const shots = evidenceDir(RUN);
  const sink = { errors: [], bad: [], apiRequests: 0, blocked: new Set(), tolerate: false };

  // ---------- Atleta ----------
  const ctxA = await newGuardedContext(browser, { viewport: { width: 430, height: 1700 } }, sink);
  const pa = await ctxA.newPage();
  watch(pa, sink, 'atleta');
  const alerts = []; const confirms = [];
  pa.on('dialog', async (d) => { if (d.type() === 'confirm') { confirms.push(d.message()); return d.accept(); } alerts.push(d.message()); return d.accept(); });
  await login(pa, A.ath1.email, boot.credentials.ath1);
  await pa.goto(`${APP_URL}/client/entrenamiento`);
  const f = (name, set, what) => pa.locator(`input[aria-label="${name} serie ${set} ${what}"]`);
  const waitAlert = async (re) => { for (let i = 0; i < 40 && !alerts.some((m) => re.test(m)); i++) await sleep(250); return alerts.some((m) => re.test(m)); };
  await f('Press de Banca', 1, 'peso').waitFor({ timeout: 30000 });
  await pa.getByRole('button', { name: 'KG', exact: true }).click();

  // Referencia previa del ejercicio original (Remo): viene de la sesión anterior (50 KG).
  const refBefore = (await pa.locator('section').filter({ hasText: 'Referencia de progreso' }).first().innerText()) || '';
  ok('P0', 'antes de guardar, la referencia de Remo con Barra sale de la sesión anterior (50 KG × 10, RIR 2)', 'true', String(/Remo con Barra[\s\S]*Última serie: 50 KG × 10 reps · RIR 2/.test(refBefore)));

  await f('Press de Banca', 1, 'peso').fill('60');
  await f('Press de Banca', 1, 'repeticiones').fill('8');
  await f('Press de Banca', 1, 'RIR').fill('1');
  await pa.locator('button[aria-label="Remo con Barra hice otro ejercicio"]').click();
  await pa.locator('input[aria-label="Remo con Barra ejercicio ejecutado"]').fill('  Remo   con Mancuerna ');
  await f('Remo con Barra', 1, 'peso').fill('40');
  await f('Remo con Barra', 1, 'repeticiones').fill('10');
  await f('Remo con Barra', 1, 'RIR').fill('1');
  await pa.locator('button[aria-label="Remo con Barra serie 2 omitir"]').click();
  ok('U1', 'checklist: el ejercicio sustituido muestra el prescrito y el campo del ejecutado; sus series se registran como del ejecutado', 'true/true', `${await pa.getByTestId('substitution-1').getByText('Prescrito: Remo con Barra', { exact: false }).count() > 0}/${await pa.getByTestId('substitution-1').getByText('Las series de abajo se registrarán como del ejercicio ejecutado', { exact: false }).count() > 0}`);

  // Validación del cliente: nombre vacío e igual al prescrito se rechazan antes de enviar; no se guarda nada.
  const rowsBefore = dbCount(1);
  await pa.locator('button[aria-label="Peso Muerto hice otro ejercicio"]').click();
  await pa.getByRole('button', { name: /Completar Día 1/ }).click();
  const emptyAlert = await waitAlert(/Escribe el nombre del ejercicio que hiciste/);
  ok('V1', 'nombre ejecutado vacío: aviso claro y no se guarda nada', 'true/true', `${emptyAlert}/${dbCount(1) === rowsBefore}`);
  alerts.length = 0;
  await pa.locator('input[aria-label="Peso Muerto ejercicio ejecutado"]').fill('  peso   MUERTO ');
  await pa.getByRole('button', { name: /Completar Día 1/ }).click();
  const sameAlert = await waitAlert(/debe ser distinto del prescrito/);
  ok('V2', 'nombre igual al prescrito (mayúsculas y espacios): aviso claro y no se guarda nada', 'true/true', `${sameAlert}/${dbCount(1) === rowsBefore}`);
  alerts.length = 0;
  await pa.locator('button[aria-label="Peso Muerto quitar sustitución"]').click();
  ok('V3', '«Quitar» elimina la sustitución abierta', '0', String(await pa.getByTestId('substitution-2').count()));
  await pa.screenshot({ path: join(shots, 'atleta-sustitucion.png'), fullPage: true });
  confirms.length = 0;
  await pa.getByRole('button', { name: /Completar Día 1/ }).click();
  ok('S1', 'la sesión con acciones se guarda', 'true/0', `${await waitAlert(/completado y guardado/)}/${confirms.length}`);
  const saved = JSON.parse(dbRow(1, `and local_date <> '2026-11-01'`));
  const e1 = saved.exercises.find((e) => e.exercise_index === 1);
  ok('S2', 'BD: el índice y el nombre del prescrito se conservan y el ejecutado se guarda normalizado', 'Remo con Barra/Remo con Mancuerna/2', `${e1.exercise_name}/${e1.substitution.executed_name}/${saved.schema_version}`);
  ok('S3', 'BD: las series de la entrada sustituida guardan 40 × 10 RIR 1 completada y la 2 omitida; el ejercicio sin sustitución no lleva la clave', 'COMPLETED:40:10:1/SKIPPED/false', `${e1.sets[0].status}:${e1.sets[0].weight}:${e1.sets[0].reps}:${e1.sets[0].rir}/${e1.sets[1].status}/${'substitution' in saved.exercises.find((e) => e.exercise_index === 0)}`);

  // La referencia de progreso del ejercicio ORIGINAL no cambia por la sustitución.
  await pa.reload();
  await f('Press de Banca', 1, 'peso').waitFor({ timeout: 30000 });
  await pa.getByRole('button', { name: 'KG', exact: true }).click();
  await pa.getByText(/Última serie: 60 KG × 8 reps · RIR 1/).first().waitFor({ timeout: 15000 }).catch(() => {});
  const refAfter = (await pa.locator('section').filter({ hasText: 'Referencia de progreso' }).first().innerText()) || '';
  ok('P1', 'tras guardar, la referencia de Remo con Barra sigue siendo la de la sesión anterior (50 KG), no la del sustituto (40 KG)', 'true/false', `${/Remo con Barra[\s\S]*Última serie: 50 KG × 10 reps · RIR 2/.test(refAfter)}/${/40 KG/.test(refAfter)}`);
  ok('P2', 'el ejercicio no sustituido de la misma sesión (Press 60 KG) sí alimenta su referencia', 'true', String(/Press de Banca[\s\S]*Última serie: 60 KG × 8 reps · RIR 1/.test(refAfter)));
  await ctxA.close();

  // ---------- Coach asignado ----------
  const ctxC = await newGuardedContext(browser, { viewport: { width: 1200, height: 2000 } }, sink);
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
  ok('R0', 'el coach asignado ve las 4 sesiones (día 1 anterior, día 1 nuevo con sustitución, día 2 con omisión y el histórico v1)', '4', String(await pc.getByTestId('session-card').count()));
  const day1New = pc.getByTestId('session-card').filter({ hasText: 'Día 1' }).first(); // la más reciente
  const day1Old = pc.getByTestId('session-card').filter({ hasText: 'Día 1' }).nth(1);
  const cellState = async (c, id) => `${await c.getByTestId(id).getAttribute('data-state')}:${((await c.getByTestId(id).innerText()) || '').trim()}`;
  await day1New.getByRole('button').first().click();
  await day1New.getByTestId('exercise-1').waitFor({ timeout: 10000 });
  const head = ((await day1New.getByTestId('exercise-1').locator('h4').innerText()) || '').trim();
  const executed = ((await day1New.getByTestId('executed-1').innerText()) || '').trim();
  ok('R1', 'el informe muestra ambos nombres: prescrito «Remo con Barra» y ejecutado «Remo con Mancuerna»', 'true/true', `${/Remo con Barra/.test(head)}/${/Ejecutado: Remo con Mancuerna/.test(executed)}`);
  ok('R2', 'el informe aclara que las series son del ejecutado y no se comparan con el prescrito', 'true', String(/no se comparan con lo prescrito del original/.test(executed)));
  ok('R3', 'datos ejecutados: 40 KG, 10 reps, RIR 1 en la serie 1 y «Omitida» en la 2', 'recorded:40 KG/recorded:10/recorded:1/skipped:Omitida', [await cellState(day1New, 'w-1-1'), await cellState(day1New, 'r-1-1'), await cellState(day1New, 'i-1-1'), await cellState(day1New, 'r-1-2')].join('/'));
  ok('R4', 'el ejercicio no sustituido (Press) se ve sin nombre ejecutado y con sus valores', '0/recorded:60 KG', `${await day1New.getByTestId('executed-0').count()}/${await cellState(day1New, 'w-0-1')}`);
  await pc.screenshot({ path: join(shots, 'coach-sustitucion.png'), fullPage: true });
  await day1Old.getByRole('button').first().click();
  await day1Old.getByTestId('exercise-1').waitFor({ timeout: 10000 });
  ok('R5', 'la sesión anterior del mismo día, sin sustitución, no muestra ejecutado y conserva 50 KG', '0/recorded:50 KG', `${await day1Old.getByTestId('executed-1').count()}/${await cellState(day1Old, 'w-1-1')}`);
  const card = (n) => pc.getByTestId('session-card').filter({ hasText: `Día ${n}` }).first();
  await card(2).getByRole('button').first().click();
  await card(2).getByTestId('exercise-0').waitFor({ timeout: 10000 });
  ok('R6', 'la sesión v2 con omisión guardada antes de D4 sigue mostrando completada y «Omitida»', 'recorded:60 KG/skipped:Omitida', `${await cellState(card(2), 'w-0-1')}/${await cellState(card(2), 'r-0-2')}`);
  await card(4).getByRole('button').first().click();
  await card(4).getByTestId('exercise-0').waitFor({ timeout: 10000 });
  ok('R7', 'el histórico v1 sigue legible con el rótulo de formato anterior y sin «Omitida» ni ejecutado', '1/0/0', `${await card(4).getByTestId('legacy-format').count()}/${await card(4).locator('[data-state="skipped"]').count()}/${await card(4).locator('[data-testid^="executed-"]').count()}`);

  // ---------- Reversión parcial: RPC D4 -> P-B ----------
  restoreDefinition(defPB);
  ok('V4', 'RPC revertida de D4 a P-B (definición idéntica a la de P-B)', 'true', String(fnDefB64() === defPB));
  await openCoach();
  const day1Again = pc.getByTestId('session-card').filter({ hasText: 'Día 1' }).first();
  await day1Again.getByRole('button').first().click();
  await day1Again.getByTestId('executed-1').waitFor({ timeout: 10000 });
  ok('V5', 'con la RPC revertida el coach sigue viendo ambos nombres y los datos ejecutados de la sustitución ya guardada', 'true/recorded:40 KG', `${/Remo con Mancuerna/.test((await day1Again.getByTestId('executed-1').innerText()) || '')}/${await cellState(day1Again, 'w-1-1')}`);
  const ctxB = await newGuardedContext(browser, { viewport: { width: 430, height: 1700 } }, sink);
  const pb = await ctxB.newPage();
  watch(pb, sink, 'atleta-revertida');
  const alertsB = [];
  pb.on('dialog', async (d) => { alertsB.push(d.message()); await d.accept(); });
  await login(pb, A.ath1.email, boot.credentials.ath1);
  await pb.goto(`${APP_URL}/client/entrenamiento`);
  await pb.locator('input[aria-label="Press de Banca serie 1 peso"]').waitFor({ timeout: 30000 });
  await pb.getByRole('button', { name: /Día\s*5/ }).first().click();
  await pb.locator('button[aria-label="Remo con Barra hice otro ejercicio"]').click();
  await pb.locator('input[aria-label="Remo con Barra ejercicio ejecutado"]').fill('Remo en polea');
  await pb.locator('input[aria-label="Remo con Barra serie 1 repeticiones"]').fill('8');
  sink.tolerate = true;
  await pb.getByRole('button', { name: /Completar Día 5/ }).click();
  for (let i = 0; i < 40 && !alertsB.length; i++) await sleep(250);
  ok('V6', 'con la RPC en P-B, la pantalla con sustitución no guarda y avisa que un ejercicio no coincide con la rutina aprobada: la pantalla debe revertirse ANTES que la RPC', '0/true', `${dbCount(5)}/${alertsB.some((m) => /no coincide con tu rutina aprobada/.test(m))}`);
  sink.tolerate = false;
  await ctxB.close();
  await ctxC.close();
  const unexpected = sink.errors.filter((e) => !/Failed to load resource|400|ERR_FAILED|Genesis Trainer Pro completion|Genesis training completion RPC/i.test(e));
  ok('E1', 'sin errores de página inesperados (los de la reversión son esperados)', '0', String(unexpected.length));
  if (unexpected.length) console.log('detalle:', unexpected.slice(0, 4).join(' || '));
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.log('D4 navegador error:', e.message);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { app?.stop(); } catch { /* sin acción */ }
  try {
    if (applied && def0) {
      restoreDefinition(def0);
      applied = false;
      ok('Z', 'laboratorio restaurado: la función vuelve a su definición inicial (idéntica byte a byte)', 'true', String(fnDefB64() === def0));
    }
  } catch (e) { console.log('restauración:', e.message); }
  try { if (profileA) sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}'; update public.athletes_profile set b2c_plan=nullif('${orig?.[0] ?? ''}',''), routine_status=nullif('${orig?.[1] ?? ''}',''), training_plan=null, coach_note=null, full_name=nullif('${orig?.[2] ?? ''}','') where id='${profileA}';`); } catch (e) { console.log('restauración A:', e.message); }
  console.log(`RESUMEN D4 NAVEGADOR RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`d4-browser-${RUN}`)}`);
  process.exit(results.every((r) => r.ok) && exitCode === 0 ? 0 : 1);
}
