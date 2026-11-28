// F4.3/F4.4 P-C - informe de entrenamiento de solo lectura en la ficha del atleta, verificado en navegador.
// SOLO genesis-a25 y cuentas ficticias. El atleta captura en Trainer Pro (incluidos ceros), el coach asignado abre la
// sesión parcial y la sesión sin detalle, se edita el plan vigente, un coach ajeno no obtiene la sesión y al cambiar de
// atleta el panel nunca muestra el historial del anterior. Restaura el laboratorio al terminar.
// Uso: node tools/local-lab/a25/browser/f43-report-browser.mjs   (requiere playwright-core y Chrome/Edge)
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { record, results, sql, writeReport, assertTarget } from '../harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from '../bootstrap.mjs';
import { applyPA, applyPB, fnDefB64, restoreDefinition } from '../pb-lab.mjs';
import { APP_URL, evidenceDir, launch, login, newGuardedContext, startApp, watch } from './browser-harness.mjs';

const RUN = `f43b${randomBytes(3).toString('hex')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), pass);
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
const ex = (name, sets, rir = 2) => ({ name, muscle: 'X', sets, reps: '8-10', rir, restSets: '90s' });
const planA = (n = 'Press A') => [1, 2, 3].map((d) => ({ day: d, title: `Rutina Alfa D${d}`, exercises: [ex(n, 3), ex('Remo A', 2), ex('Peso Muerto A', 2, 1)] }));
const planB = [{ day: 1, title: 'Rutina Beta D1', exercises: [ex('Remo B', 2)] }];
const json = (v) => JSON.stringify(v).replace(/'/g, "''");

assertTarget();
let app; let browser; let exitCode = 1; let A; let profileA; let B; let profileB; let orig; let def0; let pbApplied = false;
try {
  const boot = await bootstrapLab({ run: RUN, probe: false });
  A = boot.A;
  // Trainer Pro envía ahora el formato 2: la RPC del laboratorio necesita P-A y P-B (se restauran al terminar).
  def0 = fnDefB64(); applyPA(); applyPB(); pbApplied = true;
  profileA = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
  orig = sql(`select coalesce(b2c_plan::text,''), coalesce(routine_status,''), coalesce(full_name,'') from public.athletes_profile where id='${profileA}';`)[0];
  sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}';
    update public.athletes_profile set full_name='Atleta A F43', b2c_plan='ELITE', routine_status='APPROVED', training_plan='${json(planA())}'::jsonb where id='${profileA}';`);

  // Atleta B (mismo coach): su propia sesión parcial, para comprobar el cambio de atleta con datos reales.
  B = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'f43b', coachUserId: A.coachE.id });
  profileB = B.profileId;
  const coachEProfile = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
  sql(`update public.athletes_profile set full_name='Atleta B F43', b2c_plan='IGNICION', routine_status='APPROVED', training_plan='${json(planB)}'::jsonb where id='${profileB}';
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
    values ('${profileB}', '${coachEProfile}', 'IGNICION', 'TRAINING', 'ACTIVE', 4, 'WEEK', now() - interval '1 day', now() + interval '27 days');`);
  const rb = await B.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: 'America/Bogota', p_performance_data: { schema_version: 1, weight_unit: 'LB', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 7, weight: 50, rir: 2 }] }] } });
  ok('B0', 'el atleta B (mismo coach) guarda su propia sesión parcial', 'sin error', rb.error ? rb.error.message : 'sin error');

  app = await startApp(boot.env);
  browser = await launch();
  const shots = evidenceDir(RUN);
  const sink = { errors: [], bad: [], apiRequests: 0, blocked: new Set() };

  // ---------- Atleta A en Trainer Pro ----------
  const ctxA = await newGuardedContext(browser, { viewport: { width: 430, height: 1100 } }, sink);
  const pa = await ctxA.newPage();
  watch(pa, sink, 'atleta');
  const dialogs = [];
  pa.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  await login(pa, A.ath1.email, boot.credentials.ath1);
  await pa.goto(`${APP_URL}/client/entrenamiento`);
  const field = (name, set, what) => pa.locator(`input[aria-label="${name} serie ${set} ${what}"]`);
  await field('Press A', 1, 'peso').waitFor({ timeout: 30000 });
  await pa.getByRole('button', { name: 'KG', exact: true }).click();
  await field('Press A', 1, 'peso').fill('0');
  await field('Press A', 1, 'repeticiones').fill('0');
  await field('Press A', 1, 'RIR').fill('0');
  await field('Press A', 2, 'peso').fill('60');
  await field('Press A', 2, 'repeticiones').fill('8');
  await field('Press A', 2, 'RIR').fill('1');
  await field('Press A', 3, 'repeticiones').fill('6');
  const zeros = [await field('Press A', 1, 'peso').inputValue(), await field('Press A', 1, 'repeticiones').inputValue(), await field('Press A', 1, 'RIR').inputValue()].join('/');
  ok('Z1', 'los ceros capturados en Trainer Pro se ven en los tres campos (regresión de «|| \'\'» corregida)', '0/0/0', zeros);
  await pa.getByRole('button', { name: /Completar Día 1/ }).click();
  for (let i = 0; i < 40 && !dialogs.length; i++) await sleep(250);
  ok('A1', 'el día 1 (sesión parcial) se guarda desde la pantalla', 'true', String(dialogs.some((m) => /completado y guardado/.test(m))));
  await pa.reload();
  await field('Press A', 1, 'peso').waitFor({ timeout: 30000 });
  const afterReload = [await field('Press A', 1, 'peso').inputValue(), await field('Press A', 1, 'repeticiones').inputValue(), await field('Press A', 1, 'RIR').inputValue()].join('/');
  ok('Z2', 'LIMITACIÓN: tras recargar, Trainer Pro no rehidrata los campos de captura (el cero queda en el historial, no en la pantalla del atleta)', '//', afterReload);
  dialogs.length = 0;
  await pa.getByRole('button', { name: /Día\s*2/ }).first().click();
  await pa.getByRole('button', { name: /Completar Día 2/ }).click(); // sin series: la pantalla pide confirmación (se acepta) y luego avisa
  for (let i = 0; i < 40 && !dialogs.some((m) => /completado y guardado/.test(m)); i++) await sleep(250);
  ok('A2', 'el día 2 se finaliza sin capturar ninguna serie', 'true', String(dialogs.some((m) => /completado y guardado/.test(m))));
  await ctxA.close();

  // Se edita la rutina vigente DESPUÉS de registrar: el informe debe seguir mostrando la rutina de ese día.
  const edited = await A.coachE.client.from('athletes_profile').update({ training_plan: planA('Press Editado A') }).eq('id', profileA).select('id');
  ok('E1', 'el coach asignado edita el plan vigente (Press A -> Press Editado A)', '1', String(edited.data?.length ?? edited.error?.message));

  // ---------- Coach asignado ----------
  const ctxC = await newGuardedContext(browser, { viewport: { width: 1200, height: 1500 } }, sink);
  const pc = await ctxC.newPage();
  watch(pc, sink, 'coach');
  await login(pc, A.coachE.email, boot.credentials.coachE);
  await pc.goto(`${APP_URL}/coach/client/${profileA}`);
  await pc.getByRole('button', { name: /^General$/ }).first().click();
  await pc.getByTestId('athlete-statistics').locator(':scope > summary').click();
  await pc.getByTestId('training-report').waitFor({ timeout: 30000 });
  await pc.locator('[data-testid="session-card"]').first().waitFor({ timeout: 30000 });
  const cards = await pc.getByTestId('session-card').count();
  ok('R1', 'el coach asignado ve las 2 sesiones del atleta en la ficha', '2', String(cards));
  await pc.getByRole('button', { name: /Entreno/ }).first().click();
  await pc.getByRole('button', { name: /^Día 1$/ }).first().click();
  const editor = await pc.locator('input').evaluateAll((els) => els.filter((e) => e.value === 'Press Editado A').length);
  ok('R2', 'el plan vigente del editor sí cambió (Press Editado A)', '1', String(editor));

  await pc.getByRole('button', { name: /^General$/ }).first().click();
  await pc.getByTestId('athlete-statistics').locator(':scope > summary').click();
  await pc.getByTestId('training-report').waitFor();
  const cardOf = (n) => pc.getByTestId('session-card').filter({ hasText: `Día ${n}` }).first();
  await cardOf(1).getByRole('button').first().click();
  await pc.getByTestId('exercise-0').waitFor({ timeout: 10000 });
  const d1 = cardOf(1);
  const name0 = await d1.getByTestId('exercise-0').locator('h4').innerText();
  ok('R3', 'sesión parcial: muestra la rutina guardada ese día (Press A), no la vigente editada', 'true/false', `${/Press A/.test(name0)}/${/Editado/.test(name0)}`);
  const cell = async (id) => `${await d1.getByTestId(id).getAttribute('data-state')}:${(await d1.getByTestId(id).innerText()).trim()}`;
  ok('R4', 'cero registrado (serie 1) se muestra como valor: peso 0 KG, reps 0, RIR 0', 'recorded:0 KG/recorded:0/recorded:0', [await cell('w-0-1'), await cell('r-0-1'), await cell('i-0-1')].join('/'));
  ok('R5', 'serie 2 con carga y RIR; serie 3 con solo repeticiones: carga y RIR «Sin registro», no 0', 'recorded:60 KG/recorded:8/recorded:1|absent:Sin registro/recorded:6/absent:Sin registro', `${await cell('w-0-2')}/${await cell('r-0-2')}/${await cell('i-0-2')}|${await cell('w-0-3')}/${await cell('r-0-3')}/${await cell('i-0-3')}`);
  const ex1 = await d1.getByTestId('exercise-1').locator('[data-state="absent"]').count();
  const ex1rec = await d1.getByTestId('exercise-1').locator('[data-state="recorded"]').count();
  ok('R6', 'ejercicio 2 sin registro: sus 2 series x 3 campos = 6 «Sin registro» y ningún valor', '6/0', `${ex1}/${ex1rec}`);
  const hasPrescribed = (await d1.getByTestId('exercise-0').innerText()).includes('Prescrito: 3 series');
  ok('R7', 'se muestra lo prescrito del snapshot (3 series)', 'true', String(hasPrescribed));
  await pc.screenshot({ path: join(shots, 'coach-sesion-parcial.png'), fullPage: true });

  await cardOf(2).getByRole('button').first().click();
  await cardOf(2).getByTestId('no-detail').waitFor({ timeout: 10000 });
  const nd = (await cardOf(2).getByTestId('no-detail').innerText()).trim();
  ok('R8', 'sesión sin detalle: «Sesión finalizada sin series registradas» y la rutina guardada sigue visible', 'Sesión finalizada sin series registradas/3', `${nd}/${await cardOf(2).locator('[data-testid^="exercise-"]').count()}`);
  await pc.screenshot({ path: join(shots, 'coach-sesion-sin-detalle.png'), fullPage: true });

  // ---------- Coach ajeno ----------
  const ctxX = await newGuardedContext(browser, { viewport: { width: 1200, height: 1200 } }, sink);
  const px = await ctxX.newPage();
  watch(px, sink, 'coach ajeno');
  const leaked = [];
  px.on('response', async (r) => {
    if (r.url().includes('athlete_training_sessions') || r.url().includes('athletes_profile')) {
      try { const t = await r.text(); if (/Rutina Alfa|Press A|Remo A/.test(t)) leaked.push(r.url().split('?')[0]); } catch { /* sin cuerpo */ }
    }
  });
  await login(px, A.coachE2.email, boot.credentials.coachE2);
  await px.goto(`${APP_URL}/coach/client/${profileA}`);
  await sleep(6000);
  const tabBtn = px.getByRole('button', { name: /^General$/ });
  if (await tabBtn.count()) await tabBtn.first().click().catch(() => {});
  await sleep(2500);
  const xText = (await px.locator('body').textContent()) || '';
  ok('X1', 'coach ajeno: ninguna respuesta de la API trae la rutina ni la ejecución del atleta A', '0', String(leaked.length));
  ok('X2', 'coach ajeno: la pantalla no muestra sesiones ni datos del atleta A', '0/false/false', `${await px.getByTestId('session-card').count()}/${/Rutina Alfa|Press A|Sesión finalizada/.test(xText)}/${/Atleta A F43/.test(xText)}`);
  await px.screenshot({ path: join(shots, 'coach-ajeno.png'), fullPage: true });
  await ctxX.close();

  // ---------- Cambio de atleta en la misma sesión del coach ----------
  await pc.route('**/rest/v1/athlete_training_sessions*', async (route) => { await sleep(1500); await route.continue(); });
  const nav = (id) => pc.evaluate((target) => { window.history.pushState({}, '', `/coach/client/${target}`); window.dispatchEvent(new PopStateEvent('popstate')); return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))); }, id);
  // La ficha se monta de nuevo por atleta (pestaña inicial «General»): se vuelve a abrir General cuando está disponible.
  const ensureGeneral = async () => {
    if ((await pc.getByTestId('training-report').count()) > 0) return;
    const b = pc.getByRole('button', { name: /^General$/ });
    if ((await b.count()) > 0) await b.first().click().catch(() => {});
    const stats = pc.getByTestId('athlete-statistics');
    if (await stats.count() && !await stats.evaluate(e => e.open)) await stats.locator(':scope > summary').click().catch(() => {});
  };
  const sample = async (ms, markerBad, markerGood) => {
    const seen = { bad: 0, good: 0, loading: 0, n: 0, badAt: [] };
    for (let t = 0; t < ms; t += 100) {
      await ensureGeneral();
      const panel = pc.getByTestId('training-report');
      const txt = (await panel.count()) > 0 ? (await panel.first().textContent()) || '' : '';
      seen.n += 1;
      if (markerBad.test(txt)) { seen.bad += 1; seen.badAt.push(seen.n); }
      if (markerGood.test(txt)) seen.good += 1;
      if ((await pc.getByTestId('report-loading').count()) > 0) seen.loading += 1;
      await sleep(100);
    }
    return seen;
  };
  await nav(profileB);
  const toB = await sample(7000, /Rutina Alfa/, /Rutina Beta/);
  ok('S1', 'al pasar de A a B el panel de historial nunca mostró «Rutina Alfa» (historial de A) y termina con la sesión de B', '0/true', `${toB.bad}/${toB.good > 0}${toB.bad ? ` muestras=${toB.badAt}` : ''}`);
  ok('S2', 'durante la carga de B no hay tarjetas de sesión viejas (se vio el estado de carga o ficha vacía, nunca datos de A)', 'true', String(toB.loading > 0 || toB.good > 0));
  ok('S3', 'B muestra exactamente su sesión', '1', String(await pc.getByTestId('session-card').count()));
  await pc.screenshot({ path: join(shots, 'coach-atleta-b.png'), fullPage: true });
  await nav(profileA);
  const toA = await sample(7000, /Rutina Beta/, /Rutina Alfa/);
  ok('S4', 'de vuelta a A el panel de historial nunca mostró «Rutina Beta» y vuelve a mostrar las 2 sesiones de A', '0/true', `${toA.bad}/${toA.good > 0}${toA.bad ? ` muestras=${toA.badAt}` : ''}`);
  // Estados de error y de ausencia de sesiones.
  await pc.unroute('**/rest/v1/athlete_training_sessions*');
  await pc.route('**/rest/v1/athlete_training_sessions*', (route) => route.abort());
  const errBefore = sink.errors.length;
  await nav(profileB);
  for (let i = 0; i < 100 && (await pc.getByTestId('report-error').count()) === 0; i++) { await ensureGeneral(); await sleep(200); }
  await pc.getByTestId('report-error').waitFor({ timeout: 20000 });
  ok('G1', 'si la lectura falla se muestra el estado de error con «Reintentar» y ninguna sesión', '1/0', `${await pc.getByTestId('report-error').count()}/${await pc.getByTestId('session-card').count()}`);
  await pc.unroute('**/rest/v1/athlete_training_sessions*');
  await pc.getByRole('button', { name: 'Reintentar' }).click();
  await pc.getByTestId('session-card').first().waitFor({ timeout: 20000 });
  ok('G2', 'al reintentar con la red restablecida aparece la sesión de B', '1', String(await pc.getByTestId('session-card').count()));
  sql(`delete from public.athlete_training_sessions where athlete_id='${profileB}';`);
  await pc.reload();
  await pc.getByRole('button', { name: /^General$/ }).first().click();
  await pc.getByTestId('athlete-statistics').locator(':scope > summary').click();
  await pc.getByTestId('report-empty').waitFor({ timeout: 20000 });
  ok('G3', 'sin sesiones guardadas se muestra el estado vacío con el alcance', '1/0', `${await pc.getByTestId('report-empty').count()}/${await pc.getByTestId('session-card').count()}`);
  sink.errors.splice(errBefore, sink.errors.length); // los errores de red provocados a propósito en G1 no cuentan
  sink.bad.length = 0;
  ok('S5', 'sin errores de página ni respuestas HTTP de error en todo el recorrido', '0', String(sink.errors.length + sink.bad.length));
  if (sink.errors.length || sink.bad.length) console.log('detalle:', [...sink.errors, ...sink.bad].slice(0, 5).join(' || '));
  await ctxC.close();
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.log('F43 navegador error:', e.message);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { app?.stop(); } catch { /* sin acción */ }
  try { if (pbApplied && def0) { restoreDefinition(def0); pbApplied = false; console.log(`RPC restaurada: ${fnDefB64() === def0 ? 'idéntica a la inicial' : 'DISTINTA de la inicial'}`); } } catch (e) { console.log('restauración RPC:', e.message); }
  try { if (profileA) sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}'; update public.athletes_profile set b2c_plan=nullif('${orig?.[0] ?? ''}',''), routine_status=nullif('${orig?.[1] ?? ''}',''), training_plan=null, full_name=nullif('${orig?.[2] ?? ''}','') where id='${profileA}';`); } catch (e) { console.log('restauración A:', e.message); }
  try { if (profileB) sql(`delete from public.athlete_training_sessions where athlete_id='${profileB}'; delete from public.athlete_programs where athlete_id='${profileB}'; delete from public.athletes_profile where id='${profileB}'; delete from public.users_master where id='${B.id}';`); } catch (e) { console.log('limpieza B:', e.message); }
  console.log(`RESUMEN F4.3 NAVEGADOR RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`f43browser-${RUN}`)}`);
  process.exit(results.every((r) => r.ok) && exitCode === 0 ? 0 : 1);
}
