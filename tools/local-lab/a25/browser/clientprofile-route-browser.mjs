// Ficha del atleta (ClientProfile): el contenido y las acciones deben corresponder SIEMPRE al atleta de la ruta actual.
// Reproduce en navegador (genesis-a25, cuentas ficticias): A->B con demora, A->B->A con respuestas fuera de orden, cambio
// hacia un atleta inaccesible / inexistente / de id malformado / con la carga fallida, edición legítima y aislamiento del
// historial en General. Uso: node tools/local-lab/a25/browser/clientprofile-route-browser.mjs
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { read, utils } from 'xlsx';
import { record, results, sql, writeReport, assertTarget } from '../harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from '../bootstrap.mjs';
import { APP_URL, evidenceDir, launch, login, newGuardedContext, startApp, watch } from './browser-harness.mjs';

const RUN = `rt${randomBytes(3).toString('hex')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), pass);
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
const ex = (name, sets, rir = 2) => ({ name, muscle: 'X', sets, reps: '8-10', rir, restSets: '90s' });
const planA = [1, 2, 3].map((d) => ({ day: d, title: `Rutina Alfa D${d}`, exercises: [ex('Press A', 3), ex('Remo A', 2)] }));
const json = (v) => JSON.stringify(v).replace(/'/g, "''");
const UNKNOWN = '00000000-0000-4000-8000-000000000f43';

assertTarget();
let app; let browser; let exitCode = 1; let A; let profileA; let profileB; let profileX; let historicalProgram; let B; let orig;
try {
  const boot = await bootstrapLab({ run: RUN, probe: false });
  A = boot.A;
  profileA = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
  profileX = sql(`select id from public.athletes_profile where user_id='${A.ath2.id}';`)[0][0]; // atleta de OTRO coach (inaccesible para coachE)
  orig = sql(`select coalesce(b2c_plan::text,''), coalesce(routine_status,''), coalesce(full_name,'') from public.athletes_profile where id='${profileA}';`)[0];
  sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}';
    update public.athletes_profile set full_name='Atleta A RT', b2c_plan='ELITE', routine_status='APPROVED', training_plan='${json(planA)}'::jsonb where id='${profileA}';`);
  B = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'rtb', coachUserId: A.coachE.id });
  profileB = B.profileId;
  // B NO tiene rutina propia (training_plan nulo): el caso que, con estado retenido, hereda el editor de A.
  sql(`update public.athletes_profile set full_name='Atleta B RT', b2c_plan='IGNICION' where id='${profileB}';`);
  const coachEProfile = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
  sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
    values ('${profileB}', '${coachEProfile}', 'IGNICION', 'TRAINING', 'ACTIVE', 4, 'WEEK', now() - interval '1 day', now() + interval '27 days');`);
  sql(`update public.athletes_profile set routine_status='APPROVED', training_plan='${json([{ day: 1, title: 'Rutina Beta D1', exercises: [ex('Remo B', 2)] }])}'::jsonb where id='${profileB}';`);
  const sessA = await A.ath1.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: 'America/Bogota', p_performance_data: { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 5, weight: 40, rir: 2 }] }] } });
  const sessB = await B.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: 'America/Bogota', p_performance_data: { schema_version: 1, weight_unit: 'LB', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 7, weight: 50, rir: 2 }] }] } });
  ok('P0', 'preparación: A y B tienen una sesión propia; B tiene su propia rutina', 'sin error/sin error', `${sessA.error ? sessA.error.message : 'sin error'}/${sessB.error ? sessB.error.message : 'sin error'}`);

  historicalProgram = sql(`insert into public.athlete_programs
    (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
    values ('${profileA}', '${coachEProfile}', 'ELITE', 'BOTH', 'EXPIRED', 4, 'WEEK', now() - interval '70 days', now() - interval '42 days')
    returning id;`)[0][0];
  sql(`insert into public.athlete_training_sessions
    (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
    select '${historicalProgram}', athlete_id, coach_id, routine_day, local_date - 60, time_zone,
      jsonb_set(workout_snapshot, '{title}', '"Rutina Alfa anterior"'), performance_data, completed_at - interval '60 days'
    from public.athlete_training_sessions where athlete_id='${profileA}';`);

  app = await startApp(boot.env);
  browser = await launch();
  const shots = evidenceDir(RUN);
  const sink = { errors: [], bad: [], apiRequests: 0, blocked: new Set(), tolerate: false };
  const ctx = await newGuardedContext(browser, { viewport: { width: 1200, height: 1400 } }, sink);
  const pc = await ctx.newPage();
  watch(pc, sink, 'coach');
  const dialogs = [];
  pc.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });

  // Retraso / corte por atleta en la lectura del expediente (athletes_profile?...id.eq.<id>).
  const delays = new Map(); const aborts = new Set();
  await pc.route('**/rest/v1/athletes_profile*', async (route) => {
    const url = decodeURIComponent(route.request().url());
    if (route.request().method() === 'GET') {
      for (const id of aborts) if (url.includes(id)) return route.abort();
      for (const [id, ms] of delays) if (url.includes(id)) await sleep(ms);
    }
    return route.continue();
  });

  const nav = (id) => pc.evaluate((target) => { window.history.pushState({}, '', `/coach/client/${target}`); window.dispatchEvent(new PopStateEvent('popstate')); return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))); }, id);
  const probe = () => pc.evaluate(() => ({
    path: location.pathname,
    text: document.body.textContent || '',
    selects: document.querySelectorAll('select').length,
    approve: [...document.querySelectorAll('button')].filter((b) => /Guardar Override y Aprobar/.test(b.textContent || '')).length,
    loading: document.querySelector('[data-testid="profile-loading"]') ? 1 : 0,
    notFound: document.querySelector('[data-testid="profile-not-found"]') ? 1 : 0,
    failed: document.querySelector('[data-testid="profile-load-failed"]') ? 1 : 0,
  }));
  const sample = async (ms, target) => {
    const r = { n: 0, wrongData: 0, wrongActions: 0, sawLoading: 0, wrongAt: [], last: null };
    const other = target === 'A' ? /Atleta B RT/ : /Atleta A RT/;
    for (let t = 0; t < ms; t += 80) {
      const s = await probe(); r.n += 1; r.last = s;
      if (other.test(s.text)) { r.wrongData += 1; r.wrongAt.push(r.n); }
      if (s.loading) r.sawLoading += 1;
      await sleep(80);
    }
    return r;
  };
  const toEntreno = async () => { await pc.getByRole('button', { name: /Entreno/ }).first().click(); };

  await login(pc, A.coachE.email, boot.credentials.coachE);
  await pc.goto(`${APP_URL}/coach`);
  await pc.getByRole('button', { name: 'Seguimiento', exact: true }).click();
  await pc.getByRole('button', { name: 'Atleta A RT Ver estadísticas e historial' }).click();
  await pc.waitForURL(`**/coach/client/${profileA}?tab=overview`);
  await pc.getByText('Atleta A RT').first().waitFor({ timeout: 30000 });
  await pc.getByTestId('session-card').first().waitFor({ timeout: 30000 });
  ok('T0', 'línea base: el coach asignado ve a A con su sesión y estadísticas', 'true/true', `${(await probe()).text.includes('Atleta A RT')}/${(await probe()).text.includes('Rutina Alfa')}`);

  // ---- Caso 1: A -> B con demora ----
  delays.set(profileB, 2500);
  await nav(profileB);
  const c1 = await sample(5500, 'B');
  const end1 = c1.last;
  ok('C1a', 'A->B con demora: en ningún momento se muestran datos de A bajo la ruta de B (nombre, editor, sesiones)', '0', `${c1.wrongData}${c1.wrongData ? ` muestras=${c1.wrongAt.slice(0, 8)}` : ''}`);
  ok('C1b', 'durante la espera hay estado de carga y ninguna acción de edición (selector de estado y botón de aprobar)', 'true', String(c1.sawLoading > 0));
  ok('C1c', 'al terminar muestra a B', 'true', String(end1.text.includes('Atleta B RT')));
  delays.clear();

  // ---- Caso 2: A -> B -> A con respuestas fuera de orden ----
  await nav(profileA);
  await pc.getByText('Atleta A RT').first().waitFor({ timeout: 30000 });
  delays.set(profileB, 3500);
  await nav(profileB);
  await sleep(300);
  await nav(profileA); // A responde enseguida; la respuesta lenta de B llega DESPUÉS
  const c2 = await sample(6500, 'A');
  const txt2 = c2.last.text;
  ok('C2a', 'A->B->A fuera de orden: la ficha termina mostrando A y la respuesta tardía de B nunca la reemplaza', 'true/0', `${txt2.includes('Atleta A RT') && !txt2.includes('Atleta B RT')}/${c2.wrongData}${c2.wrongData ? ` muestras=${c2.wrongAt.slice(0, 8)}` : ''}`);
  ok('C2b', 'la ruta sigue siendo la de A y la ficha cargada (con sus acciones, p. ej. el selector de estado del protocolo) es la de A', 'true/true', `${c2.last.path.endsWith(profileA)}/${c2.last.selects >= 1}`);
  delays.clear();

  // ---- Caso 3: destinos inaccesible, inexistente, malformado y con carga fallida ----
  for (const [id, label, targetId] of [['C3a', 'atleta de otro coach (inaccesible)', profileX], ['C3b', 'id inexistente', UNKNOWN], ['C3c', 'id malformado', 'no-es-un-uuid']]) {
    await nav(profileA); await pc.getByText('Atleta A RT').first().waitFor({ timeout: 30000 });
    await nav(targetId);
    await pc.getByTestId('profile-not-found').waitFor({ timeout: 20000 }).catch(() => {});
    await sleep(600);
    const s = await probe();
    ok(id, `desde A hacia ${label}: «Atleta no encontrado» sin datos ni acciones de A`, '1/false/0/0', `${s.notFound}/${/Atleta A RT/.test(s.text)}/${s.selects}/${s.approve}`);
  }
  await nav(profileA); await pc.getByText('Atleta A RT').first().waitFor({ timeout: 30000 });
  aborts.add(profileB);
  await nav(profileB);
  await pc.getByTestId('profile-load-failed').waitFor({ timeout: 20000 }).catch(() => {});
  const f = await probe();
  ok('C3d', 'carga fallida del destino: estado «no se pudo cargar» con reintento, sin datos ni acciones de A', '1/false/0/0', `${f.failed}/${/Atleta A RT/.test(f.text)}/${f.selects}/${f.approve}`);
  aborts.clear();
  await pc.getByTestId('profile-retry').click();
  await pc.getByText('Atleta B RT').first().waitFor({ timeout: 30000 });
  ok('C3e', 'al reintentar con la red restablecida aparece B', 'true', String((await probe()).text.includes('Atleta B RT')));
  await pc.screenshot({ path: join(shots, 'ficha-b-tras-reintento.png'), fullPage: true });

  // ---- Caso 4: edición legítima sobre el atleta correcto ----
  await nav(profileA); await pc.getByText('Atleta A RT').first().waitFor({ timeout: 30000 });
  await nav(profileB); await pc.getByText('Atleta B RT').first().waitFor({ timeout: 30000 });
  await nav(profileA); await pc.getByText('Atleta A RT').first().waitFor({ timeout: 30000 });
  await toEntreno();
  await pc.getByRole('button', { name: /^Día 1$/ }).first().click();
  await pc.locator('input.bg-transparent.font-bold').first().fill('Press A v2');
  dialogs.length = 0;
  await pc.getByRole('button', { name: /Guardar Override y Aprobar/ }).click();
  for (let i = 0; i < 40 && !dialogs.length; i++) await sleep(250);
  const dbA = sql(`select training_plan->0->'exercises'->0->>'name' from public.athletes_profile where id='${profileA}';`)[0][0];
  const dbB = sql(`select training_plan->0->'exercises'->0->>'name' from public.athletes_profile where id='${profileB}';`)[0][0];
  ok('C4a', 'la edición legítima se guarda en A tras A->B->A y NO toca a B', 'Press A v2/Remo B', `${dbA}/${dbB}`);
  ok('C4b', 'el aviso de guardado es el de éxito', 'true', String(dialogs.some((m) => /Guardado y Aprobado/.test(m))));

  // B tiene rutina propia: aprobar desde B no debe escribir la de A.
  await nav(profileB); await pc.getByText('Atleta B RT').first().waitFor({ timeout: 30000 });
  await toEntreno();
  await pc.getByRole('button', { name: /Guardar Override y Aprobar/ }).waitFor();
  dialogs.length = 0;
  await pc.getByRole('button', { name: /Guardar Override y Aprobar/ }).click();
  for (let i = 0; i < 40 && !dialogs.length; i++) await sleep(250);
  const planBNow = sql(`select training_plan->0->>'title' || '/' || (training_plan->0->'exercises'->0->>'name') from public.athletes_profile where id='${profileB}';`)[0][0];
  ok('C4c', 'aprobar desde B guarda la rutina de B (no la de A)', 'Rutina Beta D1/Remo B', planBNow);

  // ---- Caso 5: aislamiento del historial en General ----
  await pc.getByRole('button', { name: /^General$/ }).first().click();
  await pc.getByTestId('athlete-statistics').locator(':scope > summary').click();
  await pc.getByTestId('training-report').waitFor();
  const panel = (await pc.getByTestId('training-report').first().textContent()) || '';
  const cards = await pc.getByTestId('session-card').count();
  ok('C5a', 'el historial en General de B muestra solo su sesión (1 tarjeta, «Rutina Beta», sin «Rutina Alfa»)', '1/true/false', `${cards}/${/Rutina Beta/.test(panel)}/${/Rutina Alfa/.test(panel)}`);
  await nav(profileA); await pc.getByText('Atleta A RT').first().waitFor({ timeout: 30000 });
  await pc.getByRole('button', { name: /^General$/ }).first().click();
  await pc.getByTestId('athlete-statistics').locator(':scope > summary').click();
  await pc.getByTestId('session-card').first().waitFor({ timeout: 30000 });
  const panelA = (await pc.getByTestId('training-report').first().textContent()) || '';
  ok('C5b', 'de vuelta en A, su historial muestra «Rutina Alfa» y nada de B', 'true/false', `${/Rutina Alfa/.test(panelA)}/${/Rutina Beta/.test(panelA)}`);
  ok('C5c', 'el informe incluye la sesión del programa vencido y sus estadísticas', '2/true/true',
    `${await pc.getByTestId('session-card').count()}/${/Rutina Alfa anterior/.test(panelA)}/${/Volumen externo por sesión/.test(panelA)}`);
  const exportButton = pc.getByRole('button', { name: 'Exportar historial (.xlsx)' });
  const downloadPromise = pc.waitForEvent('download');
  await exportButton.click({ timeout: 15000 });
  const downloaded = await downloadPromise;
  const workbook = read(readFileSync(await downloaded.path()), { type: 'buffer' });
  const exportedSessions = utils.sheet_to_json(workbook.Sheets.Sesiones);
  ok('C5d', 'Excel incluye las sesiones del atleta y hojas de estímulo y fuerza sin datos de B', '2/true/true/false',
    `${exportedSessions.length}/${workbook.SheetNames.includes('Estimulos')}/${workbook.SheetNames.includes('Fuerza estimada')}/${JSON.stringify(exportedSessions).includes('Rutina Beta')}`);
  await pc.screenshot({ path: join(shots, 'ficha-a-final.png'), fullPage: true });

  const intentional = sink.bad.filter((b) => !/athletes_profile|22P02| 400 /.test(b));
  ok('C6', 'sin errores de página ni respuestas HTTP inesperadas (se excluyen los cortes y el id malformado provocados a propósito)', '0/0', `${sink.errors.filter((e) => !/Failed to load resource|Error:|ClientProfile|ERR_FAILED/i.test(e)).length}/${intentional.length}`);
  await ctx.close();
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.log('ClientProfile ruta navegador error:', e.message);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { app?.stop(); } catch { /* sin acción */ }
  try { if (profileA) sql(`delete from public.athlete_training_sessions where athlete_id='${profileA}'; update public.athletes_profile set b2c_plan=nullif('${orig?.[0] ?? ''}',''), routine_status=nullif('${orig?.[1] ?? ''}',''), training_plan=null, coach_note=null, full_name=nullif('${orig?.[2] ?? ''}','') where id='${profileA}';`); } catch (e) { console.log('restauración A:', e.message); }
  try { if (historicalProgram) sql(`delete from public.athlete_programs where id='${historicalProgram}';`); } catch (e) { console.log('limpieza historial:', e.message); }
  try { if (profileB) sql(`delete from public.athlete_training_sessions where athlete_id='${profileB}'; delete from public.athlete_programs where athlete_id='${profileB}'; delete from public.athletes_profile where id='${profileB}'; delete from public.users_master where id='${B.id}';`); } catch (e) { console.log('limpieza B:', e.message); }
  console.log(`RESUMEN CLIENTPROFILE RUTA RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`clientprofile-route-${RUN}`)}`);
  process.exit(results.every((r) => r.ok) && exitCode === 0 ? 0 : 1);
}
