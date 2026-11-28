// Renovación desde la ficha del atleta (navegador), SOLO genesis-a25 y cuentas ficticias. Aplica la migración 20261128120000 al
// laboratorio y SIEMPRE restaura la función inicial. Comprueba: vencimiento visible, renovación por el coach asignado con recarga
// desde el servidor, programa vigente sin formulario, coach ajeno sin acceso, informe de Entreno con su regla (programa activo)
// y dos pestañas con la misma ficha vencida (una sola renovación prospera).
// Uso: node tools/local-lab/a25/browser/f12-renewal-browser.mjs
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, record, results, sql, writeReport, assertTarget } from '../harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from '../bootstrap.mjs';
import { APP_URL, launch, login, newGuardedContext, startApp, watch } from './browser-harness.mjs';

const RUN = `rnb${randomBytes(3).toString('hex')}`;
const MIGRATION = readFileSync(resolve(REPO, 'supabase/migrations/20261128120000_genesis_program_renewal_close_expired.sql'), 'utf8');
const FN = "'public.genesis_coach_activate_athlete_program(uuid,text,text,integer,text,timestamptz)'::regprocedure";
const defB64 = () => sql(`select encode(convert_to(pg_get_functiondef(${FN}),'UTF8'),'base64');`).map((r) => r.join('|')).join('');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), pass);
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};

assertTarget();
let app; let browser; let exitCode = 1; let A; let def0; let applied = false; const made = [];
try {
  const boot = await bootstrapLab({ run: RUN, probe: false });
  A = boot.A;
  const coachEId = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
  const athlete = async (label, programSql) => {
    const R = await addAthleteWithoutProgram({ env: boot.env, run: `${RUN}${label}`, label, coachUserId: A.coachE.id });
    sql(`update public.athletes_profile set full_name='Atleta ${label} RN', age=30, weight=80, height=175, gender='Masculino', goal='Pérdida de Grasa', legal_accepted=true, is_onboarded=true where id='${R.profileId}';`);
    if (programSql) sql(programSql(R.profileId));
    made.push(R);
    return R;
  };
  const prog = (status, startsAgo, endsIn) => (id) => `insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at) values ('${id}', '${coachEId}', 'IGNICION', 'TRAINING', '${status}', 4, 'WEEK', now() - interval '${startsAgo}', now() + interval '${endsIn}');`;
  const X1 = await athlete('vencido', prog('ACTIVE', '60 days', '-1 day'));
  const X2 = await athlete('vigente', prog('ACTIVE', '10 days', '18 days'));
  const X3 = await athlete('dospestanas', prog('ACTIVE', '60 days', '-2 days'));
  // Una sesión del programa vencido: debe seguir guardada tras renovar aunque el informe muestre solo el programa activo.
  const oldProgram = sql(`select id from public.athlete_programs where athlete_id='${X1.profileId}';`)[0][0];
  sql(`insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at) values ('${oldProgram}', '${X1.profileId}', '${coachEId}', 1, '2026-10-01', 'America/Bogota', '{"day":1,"title":"D1","exercises":[]}'::jsonb, '{}'::jsonb, now() - interval '40 days');`);
  const statuses = (id) => sql(`select status from public.athlete_programs where athlete_id='${id}' order by created_at, id;`).map((r) => r[0]).join(',');
  const open = (id) => Number(sql(`select count(*) from public.athlete_programs where athlete_id='${id}' and status in ('PENDING_ACTIVATION','SCHEDULED','ACTIVE','PAUSED');`)[0][0]);

  def0 = defB64();
  sql(MIGRATION); applied = true;
  ok('M0', 'migración aplicada solo en genesis-a25 (definición distinta de la inicial)', 'true', String(defB64() !== def0));

  app = await startApp(boot.env);
  browser = await launch();
  const sink = { errors: [], bad: [], apiRequests: 0, blocked: new Set(), tolerate: false };
  const newCoach = async (who, tag) => {
    const ctx = await newGuardedContext(browser, { viewport: { width: 1200, height: 1600 } }, sink);
    const page = await ctx.newPage();
    watch(page, sink, tag);
    const dialogs = [];
    page.on('dialog', async (d) => { dialogs.push({ type: d.type(), message: d.message() }); await d.accept(); });
    await login(page, A[who].email, boot.credentials[who]);
    return { ctx, page, dialogs };
  };

  // ---------- Coach asignado: ficha vencida ----------
  const c = await newCoach('coachE', 'coach');
  await c.page.goto(`${APP_URL}/coach/client/${X1.profileId}`);
  await c.page.getByTestId('program-card').waitFor({ timeout: 30000 });
  ok('R1', 'la ficha muestra el programa como «Vencido» con su fecha de vencimiento', 'expired/true', `${await c.page.getByTestId('program-status').getAttribute('data-state')}/${/Venció el/.test((await c.page.getByTestId('program-ends').innerText()) || '')}`);
  ok('R2', 'el coach asignado ve el formulario de renovación («Renovar programa») sobre un programa vencido', '1/renovar programa', `${await c.page.getByTestId('program-activate').count()}/${((await c.page.getByTestId('program-activate').innerText()) || '').trim().toLowerCase()}`);
  await c.page.locator('input[type="number"][min="1"][max="1200"]').first().fill('6');
  await c.page.getByTestId('program-activate').click();
  for (let i = 0; i < 40 && !c.dialogs.some((d) => d.type === 'alert'); i++) await sleep(250);
  const confirm = c.dialogs.find((d) => d.type === 'confirm')?.message ?? '';
  ok('R3', 'la renovación pide confirmar y explica que el programa vencido se cierra como EXPIRED sin tocar su historial', 'true', String(/Renovar/.test(confirm) && /EXPIRED/.test(confirm) && /historial/.test(confirm)));
  ok('R4', 'tras confirmar, el servidor cierra el vencido y crea el siguiente (6 semanas, ACTIVO) con un solo programa abierto', 'EXPIRED,ACTIVE/1/6 WEEK', `${statuses(X1.profileId)}/${open(X1.profileId)}/${sql(`select duration_value||' '||duration_unit from public.athlete_programs where athlete_id='${X1.profileId}' and status='ACTIVE';`)[0][0]}`);
  ok('R5', 'la pantalla se recarga desde el servidor: el programa pasa a «Vigente», muestra 6 WEEK y su nuevo vencimiento, y desaparece el formulario', 'active/true/true/0', `${await c.page.getByTestId('program-status').getAttribute('data-state')}/${/Vence el/.test((await c.page.getByTestId('program-ends').innerText()) || '')}/${/6 WEEK/.test((await c.page.getByTestId('program-card').innerText()) || '')}/${await c.page.getByTestId('program-activate').count()}`);
  ok('R6', 'la cuenta y la vinculación no cambian', 'ACTIVE/true', `${sql(`select account_status::text from public.users_master where id='${X1.id}';`)[0][0]}/${sql(`select (coach_id='${coachEId}')::text from public.athletes_profile where id='${X1.profileId}';`)[0][0]}`);
  await c.page.getByRole('button', { name: /^General$/ }).first().click();
  await c.page.getByTestId('athlete-statistics').locator(':scope > summary').click();
  await c.page.getByTestId('report-empty').waitFor({ timeout: 20000 });
  ok('R7', 'REGLA DEL INFORME SIN CAMBIOS: muestra solo el programa activo (vacío: el programa nuevo aún no tiene sesiones) y la sesión del programa vencido sigue guardada', '0/1', `${await c.page.getByTestId('session-card').count()}/${sql(`select count(*) from public.athlete_training_sessions where athlete_id='${X1.profileId}';`)[0][0]}`);

  // ---------- Programa vigente ----------
  await c.page.goto(`${APP_URL}/coach/client/${X2.profileId}`);
  await c.page.getByTestId('program-card').waitFor({ timeout: 30000 });
  ok('V1', 'un programa vigente se muestra «Vigente» y NO ofrece renovar ni activar otro', 'active/0', `${await c.page.getByTestId('program-status').getAttribute('data-state')}/${await c.page.getByTestId('program-activate').count()}`);
  ok('V2', 'el servidor sigue bloqueando por API la activación sobre un programa vigente', 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS/ACTIVE', `${((await A.coachE.client.rpc('genesis_coach_activate_athlete_program', { p_athlete_id: X2.profileId, p_package_tier: 'IGNICION', p_service_focus: 'TRAINING', p_duration_value: 4, p_duration_unit: 'WEEK', p_starts_at: new Date().toISOString() })).error?.message.match(/GENESIS_PROGRAM_[A-Z_]+/) || [''])[0]}/${statuses(X2.profileId)}`);

  // ---------- Coach ajeno ----------
  const f = await newCoach('coachE2', 'ajeno');
  await f.page.goto(`${APP_URL}/coach/client/${X3.profileId}`);
  await f.page.getByTestId('profile-not-found').waitFor({ timeout: 30000 });
  ok('F1', 'un coach ajeno no ve la ficha (Atleta no encontrado) ni el formulario de renovación', '1/0', `${await f.page.getByTestId('profile-not-found').count()}/${await f.page.getByTestId('program-activate').count()}`);
  ok('F2', 'por API tampoco puede renovar y el programa vencido queda sin cambios', 'GENESIS_PROGRAM_COACH_NOT_ASSIGNED/ACTIVE', `${((await A.coachE2.client.rpc('genesis_coach_activate_athlete_program', { p_athlete_id: X3.profileId, p_package_tier: 'IGNICION', p_service_focus: 'TRAINING', p_duration_value: 4, p_duration_unit: 'WEEK', p_starts_at: new Date().toISOString() })).error?.message.match(/GENESIS_PROGRAM_[A-Z_]+/) || [''])[0]}/${statuses(X3.profileId)}`);
  await f.ctx.close();

  // ---------- Dos pestañas con la misma ficha vencida ----------
  const t1 = await newCoach('coachE', 'pestana1');
  const t2 = await newCoach('coachE', 'pestana2');
  for (const t of [t1, t2]) {
    await t.page.goto(`${APP_URL}/coach/client/${X3.profileId}`);
    await t.page.getByTestId('program-activate').waitFor({ timeout: 30000 });
  }
  ok('T0', 'las dos pestañas ven el formulario de renovación sobre el mismo programa vencido', '1/1', `${await t1.page.getByTestId('program-activate').count()}/${await t2.page.getByTestId('program-activate').count()}`);
  await t1.page.getByTestId('program-activate').click();
  for (let i = 0; i < 40 && !t1.dialogs.some((d) => d.type === 'alert'); i++) await sleep(250);
  await t2.page.getByTestId('program-activate').click();
  for (let i = 0; i < 40 && !t2.dialogs.some((d) => d.type === 'alert'); i++) await sleep(250);
  const alert2 = t2.dialogs.find((d) => d.type === 'alert')?.message ?? '';
  ok('T1', 'la primera pestaña renueva y la segunda recibe el aviso de programa abierto, sin duplicar', 'EXPIRED,ACTIVE/1/true', `${statuses(X3.profileId)}/${open(X3.profileId)}/${/programa abierto/.test(alert2)}`);
  await c.ctx.close(); await t1.ctx.close(); await t2.ctx.close();
  const unexpected = sink.errors.filter((e) => !/Failed to load resource|400|403|ERR_FAILED/i.test(e));
  ok('E1', 'sin errores de página inesperados (los rechazos del servidor son esperados)', '0', String(unexpected.length));
  if (unexpected.length) console.log('detalle:', unexpected.slice(0, 4).join(' || '));
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.log('Renovación navegador error:', e.message);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { app?.stop(); } catch { /* sin acción */ }
  try {
    if (applied && def0) {
      sql(Buffer.from(def0, 'base64').toString('utf8'));
      applied = false;
      ok('Z', 'laboratorio restaurado: la función vuelve a su definición inicial (idéntica byte a byte)', 'true', String(defB64() === def0));
    }
  } catch (e) { console.log('restauración:', e.message); }
  try { for (const R of made) sql(`delete from public.athlete_training_sessions where athlete_id='${R.profileId}'; delete from public.athlete_programs where athlete_id='${R.profileId}'; delete from public.athletes_profile where id='${R.profileId}'; delete from public.users_master where id='${R.id}';`); } catch (e) { console.log('limpieza:', e.message); }
  console.log(`RESUMEN RENOVACIÓN NAVEGADOR RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`renewal-browser-${RUN}`)}`);
  process.exit(results.every((r) => r.ok) && exitCode === 0 ? 0 : 1);
}
