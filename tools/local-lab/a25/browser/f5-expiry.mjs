// F5.3 - vencimiento de una versión del plan por PASO REAL DEL TIEMPO en genesis-a25 (sin simular la respuesta de la RPC y sin cambiar el reloj del sistema).
// La vigencia de una versión se evalúa en la zona horaria de la versión: `ends_on` es exclusivo (VERSION_EXPIRED cuando la fecha local alcanza `ends_on`).
// Para atravesar ese límite en pocos minutos se elige, al arrancar, una zona IANA cuya medianoche local esté a 4-14 minutos, y se autora (con las RPC reales)
// una versión con starts_on = hoy local y ends_on = mañana local. Si no hay ninguna zona en esa ventana, el script ESPERA a que la haya (máx. 75 min).
// Registra, con la hora de cada observación: lo que devolvió el servidor (lectura directa y las respuestas que recibió la propia pantalla, solo observadas)
// y lo que mostró la pantalla antes y después del vencimiento. Los eventos de visibilidad/red se disparan a mano: eso simula el EVENTO del navegador, no la respuesta.
// Modo alterno EXPIRY_KIND=program: el límite es el FIN DEL PROGRAMA (`ends_at`, instante exacto): tras autorar y seleccionar la versión con las RPC, se acorta `ends_at` del
// programa a ~100 s (preparación del escenario por SQL; la respuesta de la RPC sigue siendo la real) y se espera a que el servidor pase de EFFECTIVE a PROGRAM_EXPIRED.
// Modo EXPIRY_NO_EVENTS=1 (con EXPIRY_KIND=program y EXPIRY_SECS, por defecto 400): NO se dispara ningún evento manual. La pantalla queda quieta y visible; se mide cuándo la propia
// consulta periódica (5 min) recibe el vencimiento y cuándo lo muestra. Es la comprobación «por consulta periódica sin eventos» del checklist de revisión aislada.
// Datos ficticios; solo genesis-a25. Uso: [EXPIRY_KIND=program] [EXPIRY_NO_EVENTS=1] [EXPIRY_SECS=400] node tools/local-lab/a25/browser/f5-expiry.mjs
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CFG, assertTarget, labEnv, record, results, sql } from '../harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from '../bootstrap.mjs';
import { createNutritionPlanService } from '../../../../src/services/nutritionPlanService.js';
import { APP_URL, evidenceDir, launch, login, newGuardedContext, startApp, watch } from './browser-harness.mjs';

const RUN = `x${randomBytes(3).toString('hex')}`;
const KIND = process.env.EXPIRY_KIND === 'program' ? 'program' : 'version';
const NO_EVENTS = process.env.EXPIRY_NO_EVENTS === '1';
const PROGRAM_SECS = Number(process.env.EXPIRY_SECS) || (NO_EVENTS ? 400 : 100);
const EXPECT = KIND === 'program'
  ? { state: 'PROGRAM_EXPIRED', message: 'El periodo de tu programa terminó.', label: 'fin del programa (ends_at)' }
  : { state: 'VERSION_EXPIRED', message: 'La vigencia de la versión seleccionada terminó. Consulta con tu coach.', label: 'medianoche local de la versión (ends_on exclusivo)' };
const WINDOW = [240, 840]; // segundos hasta la medianoche local de la zona elegida
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hhmmss = (d = new Date()) => d.toISOString().slice(11, 19);
const clean = (t) => (t ?? '').replace(/\s+/g, ' ').trim();

function secondsToLocalMidnight(zone, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  return 86400 - (g('hour') * 3600 + g('minute') * 60 + g('second'));
}
const localDate = (zone, offsetDays = 0, now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date(now.getTime() + offsetDays * 864e5));

async function pickZone() {
  const zones = Intl.supportedValuesOf('timeZone').filter((z) => !/^Etc\/|^UTC|GMT/i.test(z));
  const deadline = Date.now() + 75 * 60_000;
  let announced = false;
  for (;;) {
    const best = zones.map((z) => [z, secondsToLocalMidnight(z)]).filter(([, s]) => s >= WINDOW[0] && s <= WINDOW[1]).sort((a, b) => a[1] - b[1])[0];
    if (best) return best;
    if (!announced) { console.log(`EXPIRY: ninguna zona con medianoche local entre ${WINDOW[0] / 60} y ${WINDOW[1] / 60} min (UTC ${hhmmss()}); espero la próxima ventana…`); announced = true; }
    if (Date.now() > deadline) throw new Error('no apareció una ventana de medianoche local en 75 minutos');
    await sleep(15_000);
  }
}

assertTarget();
const timeline = [];
const note = (what, extra = {}) => { const row = { utc: new Date().toISOString(), what, ...extra }; timeline.push(row); console.log(`EXPIRY ${hhmmss()} ${what}${Object.keys(extra).length ? ' ' + JSON.stringify(extra) : ''}`); };

let zone;
let secs0;
if (KIND === 'version') [zone, secs0] = await pickZone();
else { zone = 'America/New_York'; secs0 = PROGRAM_SECS; }
let midnightAt = new Date(Date.now() + secs0 * 1000);
note(KIND === 'version' ? 'zona elegida' : 'modo programa', { kind: KIND, zone, segundosHastaElLimite: secs0, limiteEnUTC: midnightAt.toISOString() });
const startsOn = localDate(zone, KIND === 'version' ? 0 : -1);
const endsOn = localDate(zone, KIND === 'version' ? 1 : 30);

const boot = await bootstrapLab({ run: RUN, probe: false });
const { A, env } = boot;
const R = await addAthleteWithoutProgram({ env, run: RUN, label: 'vencimiento', coachUserId: A.coachE.id });
sql(`update public.athletes_profile set b2c_plan='ELITE', routine_status='APPROVED' where id='${R.profileId}';`);
sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
     values ('${R.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
const PROGRAM = sql(`select id from public.athlete_programs where athlete_id='${R.profileId}';`)[0][0];

// Versión real: borrador -> envío -> aprobación -> selección con las RPC (sin tocar tablas).
const svc = createNutritionPlanService(A.sa.client);
const form = { title: 'Plan vence a medianoche local', timeZone: zone, startsOn, endsOn, calories: '2000', protein: '120', carbs: '200', fat: '60', note: '',
  meals: [{ dayType: 'EVERY_DAY', title: 'Comida', localTime: '', instructions: '', items: [{ foodName: 'Arroz', quantity: '100', unit: 'G', portion: '', preparation: '', calories: '', protein: '', carbs: '', fat: '' }] }] };
const saved = await svc.saveDraft({ programId: PROGRAM, form });
if (!saved.ok) throw new Error(`borrador: ${saved.message}`);
const version = { id: saved.data.version_id, draft_revision: 1 };
const sub = await svc.submitDraft({ programId: PROGRAM, version });
const rev = await svc.reviewVersion({ programId: PROGRAM, version, decision: 'APPROVED', note: 'aprobada para la prueba de vencimiento' });
const st = await svc.loadCoachState(R.profileId);
const sel = await svc.selectVersion({ programId: PROGRAM, plan: st.plan, version });
if (!sub.ok || !rev.ok || !sel.ok) throw new Error(`autoría: ${sub.message ?? ''} ${rev.message ?? ''} ${sel.message ?? ''}`);
note('versión autorada y seleccionada con las RPC', { startsOn, endsOn, timeZone: zone });
if (KIND === 'program') {
  // Se acorta el fin del programa DESPUÉS de seleccionar (preparación del escenario); el límite es el instante guardado, no una respuesta simulada.
  sql(`update public.athlete_programs set ends_at = now() + interval '${secs0} seconds' where id='${PROGRAM}';`);
  const endsAt = sql(`select ends_at at time zone 'utc' from public.athlete_programs where id='${PROGRAM}';`)[0][0];
  midnightAt = new Date(`${endsAt.replace(' ', 'T')}Z`);
  note('fin del programa acortado por SQL', { ends_at_utc: midnightAt.toISOString() });
}

const readServer = async () => {
  const r = await R.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: PROGRAM, p_day_type: 'EVERY_DAY' });
  return { state: r.data?.state ?? `ERROR ${r.error?.code}`, evaluated_at: r.data?.evaluated_at ?? null, local_date: r.data?.effective_plan?.local_date ?? null, plan: Boolean(r.data?.effective_plan) };
};

const sink = { blocked: new Set(), errors: [], apiRequests: 0, bad: [], tolerate: false };
const app = await startApp(labEnv());
const browser = await launch();
const dir = evidenceDir(RUN);
const pageResponses = []; // lo que RECIBIÓ la propia pantalla (solo se observa; no se intercepta ni se sustituye)
let exitCode = 1;
try {
  const context = await newGuardedContext(browser, { viewport: { width: 1280, height: 900 }, timezoneId: 'America/Bogota' }, sink);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  watch(page, sink, 'vencimiento');
  page.on('response', async (resp) => {
    if (!resp.url().includes('/rest/v1/rpc/genesis_get_effective_nutrition_plan')) return;
    try { const body = await resp.json(); pageResponses.push({ utc: new Date().toISOString(), status: resp.status(), state: body?.state ?? null, evaluated_at: body?.evaluated_at ?? null }); } catch { /* cuerpo no disponible */ }
  });
  await login(page, R.email, R.password);
  await page.goto(`${APP_URL}/client/arquitecto`);
  await page.getByText('Plan vigente').first().waitFor();
  const screenText = async () => clean(await page.locator('body').textContent());
  const screen = async () => {
    const t = await screenText();
    return { planVigente: /Plan vigente/.test(t), titulo: /Plan vence a medianoche local/.test(t), vencida: t.includes(EXPECT.message.replace(' Consulta con tu coach.', '')), actualizado: clean(await page.getByTestId('nutrition-updated').textContent().catch(() => '')) };
  };
  const server0 = await readServer();
  const screen0 = await screen();
  note('ANTES del vencimiento', { servidor: server0, pantalla: screen0 });
  record('EXP-01', 'antes del límite: el servidor devuelve EFFECTIVE y la pantalla muestra «Plan vigente» con el título', 'EFFECTIVE / plan vigente visible', `${server0.state} / ${screen0.planVigente && screen0.titulo ? 'plan vigente visible' : 'no visible'}`, server0.state === 'EFFECTIVE' && screen0.planVigente && screen0.titulo);

  // Espera real hasta la medianoche local; se sondea el servidor sin eventos en la pantalla.
  let serverAfter = null;
  const giveUp = midnightAt.getTime() + (NO_EVENTS ? 360_000 : 240_000);
  while (Date.now() < giveUp) {
    const left = midnightAt.getTime() - Date.now();
    await sleep(left > 30_000 ? 15_000 : 3_000);
    const s = await readServer();
    if (s.state !== 'EFFECTIVE') { serverAfter = s; break; }
  }
  const firstExpiredAt = new Date();
  note('PRIMERA lectura del servidor distinta de EFFECTIVE', { servidor: serverAfter, segundosTrasElLimiteEstimado: Math.round((firstExpiredAt.getTime() - midnightAt.getTime()) / 1000) });
  record('EXP-02', `tras cruzar el límite (${EXPECT.label}) el servidor devuelve ${EXPECT.state} sin plan efectivo`, `${EXPECT.state} / sin plan`, `${serverAfter?.state} / ${serverAfter?.plan ? 'con plan' : 'sin plan'}`, serverAfter?.state === EXPECT.state && serverAfter.plan === false);

  const screenStale = await screen();
  const pageGotExpiredBefore = pageResponses.some((r) => r.state === EXPECT.state);
  note('pantalla SIN eventos tras el vencimiento', { pantalla: screenStale, laPantallaYaRecibioVencida: pageGotExpiredBefore });
  record('EXP-03', 'observación: sin evento de revalidación la pantalla puede seguir mostrando el plan hasta su próxima consulta (intento periódico de 5 min o evento)', 'informativo', pageGotExpiredBefore ? 'la pantalla ya había consultado y mostró el vencimiento por su cuenta' : `${screenStale.planVigente ? 'sigue mostrando «Plan vigente» (desactualizada)' : 'ya no muestra el plan'}`, true);

  if (NO_EVENTS) {
    // Sin ningún evento manual: se espera a que la PROPIA pantalla consulte (temporizador periódico) y muestre el vencimiento.
    const limitMs = midnightAt.getTime();
    let shownAt = null;
    const waitUntil = limitMs + 360_000;
    while (Date.now() < waitUntil) {
      if (await page.getByText(EXPECT.message).count()) { shownAt = Date.now(); break; }
      await sleep(2_000);
    }
    const firstExpiredResp = pageResponses.find((r) => r.state === EXPECT.state);
    const screenAfterNoEvents = await screen();
    const tickTimes = pageResponses.map((r) => r.utc.slice(11, 19));
    note('SIN eventos manuales', { limiteUTC: midnightAt.toISOString(), consultasDeLaPantalla: tickTimes, primeraRespuestaVencida: firstExpiredResp ?? null, segundosDesdeElLimiteHastaVerlo: shownAt ? Math.round((shownAt - limitMs) / 1000) : null, pantalla: screenAfterNoEvents });
    record('EXP-06', 'sin ningún evento manual la propia consulta periódica recibe el vencimiento y la pantalla deja de mostrar el plan como vigente', `${EXPECT.state} mostrado por la pantalla, sin plan`, `${shownAt ? `mostrado ${Math.round((shownAt - limitMs) / 1000)} s tras el límite` : 'no se mostró en 6 min'}; plan visible: ${screenAfterNoEvents.planVigente || screenAfterNoEvents.titulo}`, Boolean(shownAt) && !screenAfterNoEvents.planVigente && !screenAfterNoEvents.titulo);
    record('EXP-07', 'las consultas de la pantalla fueron periódicas (≈5 min entre una y otra) y ninguna la disparó un evento manual', 'intervalos ≈300 s', pageResponses.slice(1).map((r, i) => Math.round((Date.parse(r.utc) - Date.parse(pageResponses[i].utc)) / 1000)).join('/') + ' s', pageResponses.length >= 3 && pageResponses.slice(1).every((r, i) => { const d = (Date.parse(r.utc) - Date.parse(pageResponses[i].utc)) / 1000; return d >= 290 && d <= 330; }));
    await page.screenshot({ path: resolve(dir, `vencimiento-${KIND}-sin-eventos.png`), fullPage: true }).catch(() => {});
    await context.close();
    exitCode = 0;
  } else {
  // Revalidación: se dispara el EVENTO de red del navegador (simulado); la respuesta es la real del servidor.
  const fromEvent = Date.now();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByText(EXPECT.message).waitFor({ timeout: 20000 }).catch(() => {});
  const screenAfter = await screen();
  note('DESPUÉS de la revalidación', { pantalla: screenAfter, milisegundosHastaVerlo: Date.now() - fromEvent });
  record('EXP-04', 'tras revalidar, la pantalla muestra el aviso de vigencia terminada y ya no muestra el plan como vigente', 'aviso + sin plan vigente', `${screenAfter.vencida ? 'aviso' : 'sin aviso'} + ${screenAfter.planVigente || screenAfter.titulo ? 'plan visible' : 'sin plan vigente'}`, screenAfter.vencida && !screenAfter.planVigente && !screenAfter.titulo);
  await page.screenshot({ path: resolve(dir, `vencimiento-${KIND}-despues.png`), fullPage: true }).catch(() => {});
  const lastPage = pageResponses.at(-1);
  record('EXP-05', `la última respuesta recibida por la pantalla fue la real del servidor (${EXPECT.state})`, EXPECT.state, String(lastPage?.state), lastPage?.state === EXPECT.state);
  await context.close();
  }
} finally {
  await browser.close();
  app.stop();
  const fails = results.filter((r) => !r.ok).length;
  const report = { run: RUN, kind: KIND, lab: CFG.id, generated_at: new Date().toISOString(), zone, startsOn, endsOn, limiteEnUTC: midnightAt.toISOString(), timeline, respuestasRecibidasPorLaPantalla: pageResponses, results };
  writeFileSync(resolve(dir, `vencimiento-${KIND}.json`), JSON.stringify(report, null, 2));
  console.log(`RESUMEN VENCIMIENTO RUN ${RUN}: ${results.length - fails} PASS, ${fails} FAIL. Evidencia: ${dir}`);
  exitCode = fails === 0 ? 0 : 1;
}
process.exit(exitCode);
