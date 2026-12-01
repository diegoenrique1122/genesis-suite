// GENESIS F0 · Regresión cruzada de las 4 apps (TrainerPro, El Arquitecto, Disciplina, Women's Performance), del portal
// del coach y de la consola de Super Admin, en escritorio (1280×900) y móvil (390×844), con los 7 perfiles.
//
// Destino ÚNICO: laboratorio Docker local genesis-f0 (npm run lab:f0:up). Nunca el remoto ni producción: la URL de la
// API se comprueba antes de crear nada y el navegador aborta cualquier petición a *.supabase.co.
// Las claves locales se leen en memoria y no se imprimen. Al terminar se borran las cuentas ficticias (f0-ui-*) y se
// comprueba que el laboratorio vuelve a 0 filas en public/private.
//
// Requisitos: Chrome o Edge instalados y `npm i --no-save playwright-core@1.65.0` (no se añade al package.json).
// Uso: node tools/local-lab/f0/regression-browser.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { F0_LAB, REPO, localKeys, queryLocal } from '../../../scripts/lab/f0-lib.mjs';

const { chromium } = await import('playwright-core').catch(() => {
  console.error('F0 UI: falta playwright-core. Instálalo sin guardarlo: npm i --no-save playwright-core@1.65.0');
  process.exit(1);
});

const APP_PORT = 5198;
const app = `http://127.0.0.1:${APP_PORT}`;
const shots = resolve(REPO, F0_LAB.workdir, 'shots');
mkdirSync(shots, { recursive: true });
const keys = localKeys();
assert.equal(keys.apiUrl, `http://127.0.0.1:${F0_LAB.api}`, 'la API debe ser la del laboratorio local');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(keys.apiUrl, keys.serviceKey, options);
const password = `${randomBytes(18).toString('base64url')}A9!`;
const run = randomBytes(3).toString('hex');
const results = [];
const record = (id, description, ok, detail = '') => {
  results.push({ id, description, ok, detail });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(8)} ${description}${ok ? '' : `\n             → ${String(detail).slice(0, 300)}`}`);
};
const checked = (r) => { if (r.error) throw new Error(`${r.error.code ?? ''} ${r.error.message}`); return r.data; };

async function user(type, label) {
  const email = `f0-ui-${label}-${run}@example.test`;
  const created = checked(await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { genesis_registration_type: type, full_name: `F0 UI ${label}` },
  })).user;
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', created.id));
  return { id: created.id, email, label };
}
async function coach(plan, label) {
  const u = await user('COACH', label);
  u.profileId = checked(await admin.from('coaches_profile').update({ b2b_plan: plan, full_name: `F0 Coach ${label}` }).eq('user_id', u.id).select('id').single()).id;
  u.plan = plan;
  return u;
}
const ROUTINE = [{ day: 1, title: 'F0 Día 1', exercises: [{ name: 'Sentadilla', muscle: 'Pierna', sets: 3, reps: '8', rir: 2, restSets: '90s' }] }];
async function athlete(c, plan, label, { gender = 'Masculino', seat = true, focus } = {}) {
  const u = await user('ATHLETE', label);
  u.profileId = checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: plan, full_name: `F0 Atleta ${label}`, age: 30, weight: 72, height: 176, gender,
    goal: 'Recomposición', is_onboarded: true, legal_accepted: true, routine_status: 'APPROVED', training_plan: ROUTINE,
  }).eq('user_id', u.id).select('id').single()).id;
  if (seat) {
    checked(await admin.from('athlete_programs').insert({
      athlete_id: u.profileId, coach_id: c.profileId, package_tier: plan,
      service_focus: focus ?? (plan === 'IGNICION' ? 'TRAINING' : 'BOTH'), status: 'ACTIVE', duration_value: 4, duration_unit: 'WEEK',
      starts_at: new Date(Date.now() - 86400000).toISOString(), ends_at: new Date(Date.now() + 27 * 86400000).toISOString(),
    }));
  }
  return u;
}

function cleanup() {
  // Solo el laboratorio local: borra las filas de las cuentas f0-ui-* (como postgres; el laboratorio no tiene otros datos).
  queryLocal(`begin;
    create temp table f0_ui_users on commit drop as select id from auth.users where email like 'f0-ui-%@example.test';
    delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (select id from f0_ui_users));
    delete from public.athletes_profile where user_id in (select id from f0_ui_users);
    delete from public.coaches_profile where user_id in (select id from f0_ui_users);
    delete from public.users_master where id in (select id from f0_ui_users);
    delete from auth.users where id in (select id from f0_ui_users);
    commit;`);
  const left = queryLocal(`select coalesce(string_agg(format('%s=%s', t, n), ' '), '') from (
      select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r') x where n > 0`)[0]?.[0] ?? '';
  return left;
}

let vite;
let browser;
let exitCode = 1;
try {
  console.log(`F0 UI · destino: Docker local ${F0_LAB.id} (${keys.apiUrl}) · app ${app}`);
  if (cleanup() !== '') throw new Error('el laboratorio local no está vacío antes de empezar: no se mezclan datos.');

  // 7 perfiles + atletas de apoyo para los topes.
  const superAdmin = await user('COACH', 'sa');
  checked(await admin.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', superAdmin.id));
  const ci = await coach('IGNICION', 'ci');
  const ce = await coach('EVOLUCION', 'ce');
  const cl = await coach('ELITE', 'cl');
  const ai = await athlete(ci, 'IGNICION', 'ai');
  for (let i = 2; i <= 5; i += 1) await athlete(ci, 'IGNICION', `ai${i}`);
  const ciPending = await athlete(ci, 'IGNICION', 'ai-pend', { seat: false });
  const ae = await athlete(ce, 'EVOLUCION', 'ae');
  const cePending = await athlete(ce, 'IGNICION', 'ae-pend', { seat: false });
  const al = await athlete(cl, 'ELITE', 'al', { gender: 'Femenino' });

  const env = { ...process.env, VITE_SUPABASE_URL: keys.apiUrl, VITE_SUPABASE_ANON_KEY: keys.anonKey };
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(APP_PORT), '--strictPort'], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; ; i += 1) {
    try { if ((await fetch(app)).ok) break; } catch { /* esperando a Vite */ }
    if (i > 150) throw new Error('Vite no respondió');
    await new Promise((r) => setTimeout(r, 200));
  }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath });

  const VIEWPORTS = {
    escritorio: { viewport: { width: 1280, height: 900 } },
    movil: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  };

  async function session(who, vpName) {
    const ctx = await browser.newContext({ ...VIEWPORTS[vpName], locale: 'es-ES' });
    // Cortafuegos: ninguna petición puede salir hacia un proyecto Supabase remoto.
    await ctx.route('https://*.supabase.co/**', (route) => route.abort());
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.dismiss());
    await page.goto(app);
    await page.locator('input[type=email]').fill(who.email);
    await page.locator('input[type=password]').fill(password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL(/\/(coach|client|super-admin)(\/onboarding)?$/);
    return { ctx, page, errors };
  }

  async function visit(s, who, vpName, path, id) {
    await s.page.goto(app + path);
    await s.page.waitForLoadState('networkidle').catch(() => {});
    await s.page.waitForTimeout(400);
    const text = await s.page.evaluate(() => document.body.innerText || '');
    await s.page.screenshot({ path: resolve(shots, `${who.label}-${vpName}-${path.replace(/[^a-z0-9]+/gi, '_')}.png`), fullPage: false });
    const overflow = await s.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const ok = s.errors.length === 0 && text.trim().length > 40;
    record(id, `${who.label} · ${vpName} · ${path} (${new URL(s.page.url()).pathname})${overflow > 2 ? ` · desborde horizontal ${overflow}px` : ''}`, ok, s.errors.join(' | ') || `texto visible: ${text.trim().length} caracteres`);
    s.errors.length = 0;
  }

  const plans = [
    [superAdmin, ['/super-admin']],
    [ci, ['/coach', '/coach/settings', `/coach/client/${ai.profileId}`]],
    [ce, ['/coach', '/coach/settings', `/coach/client/${ae.profileId}`]],
    [cl, ['/coach', '/coach/settings', `/coach/client/${al.profileId}`]],
    [ai, ['/client', '/client/entrenamiento', '/client/arquitecto']],
    [ae, ['/client', '/client/entrenamiento', '/client/arquitecto']],
    [al, ['/client', '/client/entrenamiento', '/client/arquitecto', '/client/disciplina', '/client/womens-performance']],
  ];

  console.log('\n▶ Recorrido de pantallas (sin errores de página y con contenido visible)');
  let n = 0;
  for (const vpName of Object.keys(VIEWPORTS)) {
    for (const [who, paths] of plans) {
      const s = await session(who, vpName);
      for (const path of paths) await visit(s, who, vpName, path, `R${String(++n).padStart(2, '0')}`);
      await s.ctx.close();
    }
  }

  console.log('\n▶ Reglas de F0 en la interfaz');
  for (const vpName of Object.keys(VIEWPORTS)) {
    // (a) Ignición al tope: 5/5 y botón de activar bloqueado para el n.º 6.
    let s = await session(ci, vpName);
    await s.page.goto(`${app}/coach/client/${ciPending.profileId}`);
    const cap = s.page.locator('[data-testid=coach-capacity]');
    await cap.waitFor();
    record(`U.a.${vpName}`, `Ignición: la ficha muestra 5/5 y bloquea activar al n.º 6 (${vpName})`,
      (await cap.getAttribute('data-state')) === 'full' && /5 \/ 5/.test(await cap.innerText()) && await s.page.locator('[data-testid=program-activate]').isDisabled(),
      await cap.innerText());
    await s.page.goto(`${app}/coach/client/${ai.profileId}?tab=training`);
    await s.page.waitForTimeout(800);
    record(`U.a2.${vpName}`, `Ignición: la edición de rutinas queda bloqueada (${vpName})`,
      await s.page.getByText('La edición y aprobación de rutinas requiere el plan Coach Evolución o Élite.').isVisible());
    await s.page.goto(`${app}/coach`);
    const seats = s.page.locator('[data-testid=coach-seat-usage]');
    await seats.waitFor();
    record(`U.a3.${vpName}`, `Ignición: el panel muestra plazas 5 / 5 (${vpName})`, /5 \/ 5/.test(await seats.innerText()), await seats.innerText());
    await s.ctx.close();

    // (b) Evolución: edita rutinas, no ofrece Élite y no ve Disciplina.
    s = await session(ce, vpName);
    await s.page.goto(`${app}/coach/client/${ae.profileId}?tab=training`);
    await s.page.waitForTimeout(800);
    const locked = await s.page.getByText('La edición y aprobación de rutinas requiere el plan Coach Evolución o Élite.').isVisible();
    const disabledFieldsets = await s.page.locator('fieldset[disabled]').count();
    record(`U.b1.${vpName}`, `Evolución: la rutina se puede editar y aprobar (${vpName})`, !locked && disabledFieldsets === 0, `bloqueo visible=${locked}, fieldsets deshabilitados=${disabledFieldsets}`);
    await s.page.goto(`${app}/coach/client/${cePending.profileId}`);
    await s.page.locator('[data-testid=program-activate]').waitFor();
    const options = await s.page.locator('select option').evaluateAll((els) => els.map((e) => e.value));
    record(`U.b2.${vpName}`, `Evolución: el selector de plan no ofrece Élite (${vpName})`, options.includes('EVOLUCION') && !options.includes('ELITE'), options.join(','));
    await s.page.goto(`${app}/coach/client/${ae.profileId}`);
    await s.page.getByRole('button', { name: /Seguimiento/ }).click();
    const eliteOnly = s.page.locator('[data-testid=discipline-elite-only]');
    await eliteOnly.waitFor();
    record(`U.b3.${vpName}`, `Evolución: Disciplina indica que es exclusiva Élite (${vpName})`, await eliteOnly.isVisible());
    record(`U.b4.${vpName}`, `Evolución: la telemetría indica que es exclusiva Élite (${vpName})`, await s.page.locator('[data-testid=telemetry-elite-only]').isVisible());
    await s.ctx.close();

    // (c) Élite: ofrece Élite, ve Disciplina sin aviso de exclusividad.
    s = await session(cl, vpName);
    await s.page.goto(`${app}/coach/client/${al.profileId}`);
    await s.page.getByRole('button', { name: /Seguimiento/ }).click();
    await s.page.waitForTimeout(800);
    record(`U.c1.${vpName}`, `Élite: Disciplina disponible sin aviso de exclusividad (${vpName})`, (await s.page.locator('[data-testid=discipline-elite-only]').count()) === 0);
    await s.ctx.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nF0 UI · ${results.length - failed.length}/${results.length} comprobaciones correctas. Capturas: ${F0_LAB.workdir}/shots`);
  exitCode = failed.length === 0 ? 0 : 1;
} catch (error) {
  console.error(`F0 UI: ${error.message}`);
  exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  vite?.kill();
  try {
    const left = cleanup();
    console.log(left === '' ? 'F0 UI · limpieza: laboratorio local de nuevo en 0 filas (public/private).' : `F0 UI · RESIDUOS tras limpiar: ${left}`);
    if (left !== '') exitCode = 1;
  } catch (error) {
    console.error(`F0 UI · la limpieza falló: ${error.message}`);
    exitCode = 1;
  }
  process.exit(exitCode);
}
