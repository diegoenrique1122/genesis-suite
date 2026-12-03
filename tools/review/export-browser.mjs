// Exportación PDF/Excel desde la INTERFAZ (coach → perfil del atleta), con sesiones reales contra Supabase de revisión.
//   node tools/review/with-review-keys.mjs tools/review/cloudflare-review-build.mjs && \
//     node tools/review/with-review-keys.mjs tools/review/export-browser.mjs                    (paquete compilado de revisión
//                                                                                                con vite preview, puerto 5193)
//   GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev \
//     node tools/review/with-review-keys.mjs tools/review/export-browser.mjs                    (candidata servida por Cloudflare)
// Comprueba, en escritorio y móvil, que las cuatro descargas del coach (calendario semanal PDF/Excel e historial PDF/Excel)
// producen archivos con la firma real (%PDF / ZIP de XLSX), que los módulos diferidos (jspdf, xlsx) llegan del mismo origen
// con 200 y tipo JavaScript, y que no hay errores de página. Además (S.*) simula una publicación nueva con la pestaña abierta:
// el módulo diferido de la publicación anterior ya no existe y Cloudflare responde index.html; la app debe recargar UNA vez
// (staleBundleRecovery, vite:preloadError) y la exportación debe funcionar tras la recarga. Cuentas qa-export-*-<corrida>@example.com; limpieza en
// `finally` con comprobación. Nunca producción.
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { assertServedCandidate, servedApp } from './served-app.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const API = `https://${REF}.supabase.co`;
const REPO = resolve(import.meta.dirname, '../..');
const SERVED = servedApp();
const APP = SERVED?.origin ?? 'http://127.0.0.1:5193';
const RUN = randomBytes(4).toString('hex');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
const password = `${randomBytes(24).toString('base64url')}A9!`;
const admin = createClient(API, adminKey, OPTS);
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const results = [];
const ok = (id, desc, pass, observed) => { results.push({ id, desc, pass, observed }); console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | ${observed}`); };
const users = [];

async function actor(type, label) {
  const email = `qa-export-${label}-${RUN}@example.com`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: `QA export ${label}` } }), `alta ${label}`).user;
  users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: 'es' }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, publicKey, OPTS);
  checked(await client.auth.signInWithPassword({ email, password }), `sesión ${label}`);
  return { id: user.id, email, client };
}

const VIEWPORTS = {
  escritorio: { viewport: { width: 1280, height: 900 } },
  movil: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

let browser; let dev; let fatal = null; let lastPage = null;
const residue = {};
try {
  if (SERVED) {
    const bundle = await assertServedCandidate(SERVED);
    ok('K0.S', `paquete servido por ${SERVED.host}: commit esperado y paquete apto`, bundle.commitOk && !bundle.problems.length, bundle.commit);
  }
  const coach = await actor('COACH', 'coach');
  const athlete = await actor('ATHLETE', 'athlete');
  const cp = checked(await admin.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('user_id', coach.id).select('id').single(), 'plan coach');
  const ap = checked(await admin.from('athletes_profile').update({
    coach_id: cp.id, full_name: `QA export ${RUN}`, age: 30, weight: 80, height: 175, gender: 'Masculino', goal: 'MUSCLE_GAIN',
    is_onboarded: true, legal_accepted: true, b2c_plan: 'ELITE', routine_status: 'APPROVED',
    training_plan: [{ day: 1, title: 'Rutina QA', exercises: [{ name: 'Press de Banca', muscle: 'Pecho', sets: 3, reps: '6-8', rir: 2, restSets: '120s' }] }],
    custom_macros: { totals: { protein: 150, carbs: 200, fats: 60 }, weekly_calendar: [{ day: 'Lunes', meal: 'Comida QA', food: 'Arroz y pollo', scale: '150 g', macros: '40 P', reason: 'QA exportación' }] },
  }).eq('user_id', athlete.id).select('id').single(), 'perfil atleta');
  // Solo entrenamiento: sin programa de nutrición la ficha muestra el calendario semanal heredado (con sus exportaciones).
  checked(await admin.from('athlete_programs').insert({ athlete_id: ap.id, coach_id: cp.id, package_tier: 'IGNICION', service_focus: 'TRAINING', status: 'ACTIVE', duration_value: 4, duration_unit: 'WEEK', starts_at: new Date(Date.now() - 86400000).toISOString(), ends_at: new Date(Date.now() + 27 * 86400000).toISOString() }), 'programa');
  checked(await athlete.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: 'America/Bogota', p_performance_data: {} }), 'sesión de entrenamiento');

  if (!SERVED) {
    // Paquete COMPILADO (vite:preloadError solo existe en compilación): el de revisión de cloudflare-build.
    const info = JSON.parse(readFileSync(resolve(REPO, 'dist-cloudflare/review/version.json'), 'utf8'));
    if (info.target !== 'review' || info.supabase_ref !== REF) throw new Error('dist-cloudflare/review no es la compilación de revisión');
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (k.startsWith('GENESIS_') || k.startsWith('VITE_')) delete env[k];
    dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5193', '--strictPort', '--outDir', 'dist-cloudflare/review'], { cwd: REPO, env, stdio: 'ignore' });
    for (let i = 0; ; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } if (i > 80) throw new Error('vite preview no respondió'); await new Promise((r) => setTimeout(r, 250)); }
  }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  const openSession = async (vp) => {
    const context = await browser.newContext({ ...VIEWPORTS[vp], locale: 'es-ES', acceptDownloads: true });
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname.endsWith('.supabase.co') && url.origin !== API) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    lastPage = page;
    page.setDefaultTimeout(30000);
    const errors = [];
    const scripts = [];
    page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
    page.on('response', (r) => { if (r.request().resourceType() === 'script') scripts.push({ url: r.url(), status: r.status(), type: r.headers()['content-type'] ?? '' }); });
    await page.goto(`${APP}/`);
    await page.locator('input[type="email"]').first().fill(coach.email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(/\/coach/, { timeout: 60000 });
    return { context, page, errors, scripts };
  };
  const openHistory = async (page) => {
    await page.goto(`${APP}/coach/client/${ap.id}?tab=history`);
    await page.locator('[data-testid="athlete-statistics"] > summary').click(); // en móvil el texto «Ver estadísticas» se oculta
    await page.getByText('Historial y cumplimiento').first().waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Descargar PDF' && !b.disabled), null, { timeout: 60000 });
    return page.getByRole('button', { name: 'Descargar PDF', exact: true });
  };
  const fileFacts = async (file, ext) => {
    const bytes = readFileSync(await file.path());
    const signature = ext === 'pdf' ? bytes.subarray(0, 4).toString('latin1') === '%PDF' : bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    return { name: file.suggestedFilename(), size: bytes.length, signature };
  };

  for (const vp of ['escritorio', 'movil']) {
    const { context, page, errors, scripts } = await openSession(vp);

    const download = async (button, ext) => {
      const before = scripts.length;
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), button.click()]);
      return { ...(await fileFacts(file, ext)), lazy: scripts.slice(before) };
    };

    // Calendario semanal (pestaña de nutrición)
    await page.goto(`${APP}/coach/client/${ap.id}?tab=nutrition`);
    await page.getByText('Edición del Calendario Semanal').first().waitFor();
    const calPdf = await download(page.getByRole('button', { name: 'PDF', exact: true }).first(), 'pdf');
    ok(`${vp}.1`, 'calendario semanal → PDF', calPdf.signature && calPdf.name.endsWith('.pdf') && calPdf.size > 1000, `${calPdf.name.replace(/QA_export_\w+/, 'QA_export_<corrida>')} · ${calPdf.size} B`);
    const calXlsx = await download(page.getByRole('button', { name: 'Excel', exact: true }).first(), 'xlsx');
    ok(`${vp}.2`, 'calendario semanal → Excel', calXlsx.signature && calXlsx.name.endsWith('.xlsx') && calXlsx.size > 1000, `${calXlsx.name.replace(/QA_export_\w+/, 'QA_export_<corrida>')} · ${calXlsx.size} B`);

    // Historial y cumplimiento (pestaña de historial); recarga directa de la ruta profunda
    const pdfButton = await openHistory(page);
    const histPdf = await download(pdfButton, 'pdf');
    ok(`${vp}.3`, 'historial → PDF', histPdf.signature && histPdf.size > 1000, `${histPdf.name.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, '<uuid>')} · ${histPdf.size} B`);
    const histXlsx = await download(page.getByRole('button', { name: 'Exportar Excel', exact: true }), 'xlsx');
    ok(`${vp}.4`, 'historial → Excel', histXlsx.signature && histXlsx.size > 1000, `${histXlsx.name.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, '<uuid>')} · ${histXlsx.size} B`);

    const appOrigin = new URL(APP).origin;
    const foreign = scripts.filter((s) => new URL(s.url).origin !== appOrigin);
    const bad = scripts.filter((s) => s.status !== 200 || !/javascript/.test(s.type));
    ok(`${vp}.5`, 'módulos JS (incluidos los diferidos de exportación) del mismo origen, 200 y tipo JavaScript', !foreign.length && !bad.length && scripts.length > 3 && calPdf.lazy.length + histXlsx.lazy.length + calXlsx.lazy.length + histPdf.lazy.length > 0,
      `${scripts.length} módulos (${calPdf.lazy.length + calXlsx.lazy.length + histPdf.lazy.length + histXlsx.lazy.length} diferidos al exportar) · ajenos ${foreign.length} · fallidos ${bad.length}`);
    ok(`${vp}.6`, 'sin errores de página', errors.length === 0, errors.length ? errors.join(' | ') : '0');
    await context.close();
  }

  // S. Publicación nueva con la pestaña abierta: el primer módulo diferido que pide la exportación «ya no existe» y el servidor
  // responde index.html (comportamiento comprobado de Cloudflare, S.13 de cloudflare-verify-served).
  {
    const { context, page, errors } = await openSession('escritorio');
    const pdfButton = await openHistory(page);
    const indexHtml = await (await fetch(`${APP}/`)).text();
    let stale = null;
    await page.route('**/*.js', (route) => {
      const req = route.request();
      if (stale === null && req.resourceType() === 'script' && new URL(req.url()).origin === new URL(APP).origin) {
        stale = new URL(req.url()).pathname;
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: indexHtml });
      }
      return route.continue();
    });
    const reloaded = page.waitForEvent('load', { timeout: 30000 }).then(() => true, () => false);
    await pdfButton.click();
    const didReload = await reloaded;
    const mark = await page.evaluate(() => sessionStorage.getItem('genesis:stale-bundle-reload-at'));
    ok('S.1', 'módulo de una publicación anterior → una sola recarga con marca anti-bucle', Boolean(stale) && didReload && Boolean(mark),
      `módulo sustituido ${stale ? stale.replace(/^\/assets\//, '') : 'ninguno'} · recarga ${didReload} · marca ${mark ? 'sí' : 'no'}`);
    ok('S.2', 'tras la recarga sigue en la ruta profunda', page.url().includes(`/coach/client/${ap.id}`), page.url().replace(ap.id, '<uuid>'));
    const again = await openHistory(page);
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), again.click()]);
    const facts = await fileFacts(file, 'pdf');
    ok('S.3', 'tras la recarga la exportación PDF funciona', facts.signature && facts.size > 1000, `${facts.size} B`);
    ok('S.4', 'sin errores de página no gestionados', errors.length === 0, errors.length ? errors.join(' | ') : '0');
    await context.close();
  }
} catch (error) {
  fatal = error;
  await lastPage?.screenshot({ path: resolve(REPO, `.lab/review-evidence/export-fallo-${RUN}.png`), fullPage: true }).catch(() => {});
  console.log(`FATAL: ${String(error?.stack ?? error).split('\n').slice(0, 3).join(' ')}`);
} finally {
  await browser?.close();
  dev?.kill();
  for (const id of [...users].reverse()) await admin.auth.admin.deleteUser(id);
  if (users.length) {
    residue.auth = (await Promise.all(users.map((id) => admin.auth.admin.getUserById(id)))).filter((r) => r.data?.user).length;
    residue.users_master = (await admin.from('users_master').select('id', { count: 'exact', head: true }).in('id', users)).count ?? -1;
    residue.athletes = (await admin.from('athletes_profile').select('id', { count: 'exact', head: true }).in('user_id', users)).count ?? -1;
    residue.coaches = (await admin.from('coaches_profile').select('id', { count: 'exact', head: true }).in('user_id', users)).count ?? -1;
  }
  const clean = Object.values(residue).every((n) => n === 0);
  ok('Z', 'limpieza: cuentas, users_master y perfiles de la corrida', clean, JSON.stringify(residue));
  const passed = results.filter((r) => r.pass).length;
  const dir = resolve(REPO, '.lab/review-evidence');
  mkdirSync(dir, { recursive: true });
  const evidence = resolve(dir, `export-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), app: SERVED ? APP : 'vite local', target: REF, fatal: fatal ? String(fatal.message).slice(0, 300) : null, results }, null, 2));
  console.log(`RESUMEN EXPORTACIÓN ${RUN}: ${passed} PASS, ${results.length - passed} FAIL${fatal ? ' (con error fatal)' : ''}. Evidencia: ${evidence}`);
  process.exitCode = fatal || passed !== results.length ? 1 : 0;
}
