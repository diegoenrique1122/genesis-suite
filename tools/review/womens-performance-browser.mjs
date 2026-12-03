import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite local; se verifica antes de crear cuentas QA.
const SERVED = servedApp();
if (SERVED) console.log(`paquete servido ${SERVED.host} · commit ${(await assertServedCandidate(SERVED)).commit}`);

const api = 'https://tmavvpogmyhecocmhrtz.supabase.co';
const app = SERVED?.origin ?? 'http://127.0.0.1:5199';
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan claves del proyecto aislado de revisión');
const admin = createClient(api, adminKey, options);
const password = `${randomBytes(24).toString('base64url')}A9!`;
const run = randomBytes(4).toString('hex');
const users = [];
const checked = (result) => { if (result.error) throw result.error; return result.data; };

async function actor(type, label) {
  const email = `qa-womens-${label}-${run}@example.com`;
  const user = checked(await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { genesis_registration_type: type, full_name: `QA ${label}` },
  })).user;
  users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single());
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: 'es' }, { onConflict: 'user_id' }));
  const client = createClient(api, publicKey, options);
  checked(await client.auth.signInWithPassword({ email, password }));
  return { id: user.id, email, client };
}

let browser;
let dev;
try {
  const coach = await actor('COACH', 'coach');
  const athlete = await actor('ATHLETE', 'atleta');
  const other = await actor('COACH', 'ajeno');
  const coachProfile = checked(await admin.from('coaches_profile')
    .update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('user_id', coach.id).select('id').single());
  const athleteProfile = checked(await admin.from('athletes_profile').update({
    coach_id: coachProfile.id, full_name: 'QA Women Performance', age: 30, weight: 65, height: 165,
    gender: 'Femenino', goal: 'Recomposición', is_onboarded: true, legal_accepted: true, b2c_plan: 'ELITE',
  }).eq('user_id', athlete.id).select('id').single());

  for (let offset = 2; offset >= 0; offset -= 1) {
    const day = new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
    checked(await athlete.client.rpc('genesis_womens_performance_checkin', {
      p_day: day, p_period_start: offset === 2, p_energy: 2, p_recovery: 2,
      p_symptoms: offset === 1 ? ['FATIGUE'] : [],
    }));
  }
  checked(await athlete.client.rpc('genesis_womens_performance_share', { p_focus: 'NUTRITION', p_share_summary: true }));
  const shared = checked(await coach.client.rpc('genesis_womens_performance_read', { p_athlete: athleteProfile.id }));
  assert.equal(shared.available, true);
  assert.equal(shared.share.summary.observedDays, 3);
  assert.equal(shared.share.summary.averageEnergy, 2);
  assert.equal('checkins' in shared.share, false, 'el coach no recibe el diario privado');
  const foreign = checked(await other.client.rpc('genesis_womens_performance_read', { p_athlete: athleteProfile.id }));
  assert.equal(foreign.available, false);
  console.log('PASS resumen consentido sin diario y aislamiento de coach ajeno');

  const environment = { ...process.env, VITE_SUPABASE_URL: api, VITE_SUPABASE_ANON_KEY: publicKey };
  delete environment.GENESIS_REVIEW_ADMIN_KEY;
  delete environment.GENESIS_REVIEW_PUBLIC_KEY;
  dev = SERVED ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5199', '--strictPort'], { env: environment, stdio: 'ignore' });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(app)).ok) break; } catch { /* esperando Vite */ }
    if (attempt === 79) throw new Error('Vite no respondió');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const executablePath = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync);
  browser = await chromium.launch({ executablePath });
  const errors = [];
  async function pageFor(who) {
    const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(app);
    await page.locator('input[type=email]').fill(who.email);
    await page.locator('input[type=password]').fill(password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL(/\/(coach|client)$/u);
    return page;
  }

  const athletePage = await pageFor(athlete);
  await athletePage.goto(`${app}/client/womens-performance`);
  await athletePage.getByRole('heading', { name: 'Análisis personalizado', exact: true }).waitFor();
  await athletePage.getByText('Sugerencia de revisión individual', { exact: true }).first().waitFor();
  await athletePage.goto(`${app}/client/arquitecto`);
  await athletePage.getByText('Orientación informativa: nunca modifica automáticamente tu plan aprobado.', { exact: true }).waitFor();

  const coachPage = await pageFor(coach);
  await coachPage.goto(`${app}/coach/client/${athleteProfile.id}`);
  const panel = coachPage.getByRole('heading', { name: 'Women’s Performance', exact: true }).locator('..');
  await panel.getByText('Resumen compartido con consentimiento. No incluye fechas ni registros diarios.', { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Usar como borrador editable', exact: true }).click();
  const response = panel.locator('textarea');
  assert.ok((await response.inputValue()).length > 80);
  await panel.getByRole('button', { name: 'Enviar respuesta', exact: true }).click();
  await panel.getByText('Respuesta enviada:', { exact: false }).waitFor();
  await athletePage.reload();
  await athletePage.getByText('Respuesta de tu entrenador:', { exact: false }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS sugerencias por app, borrador editable, respuesta del coach y lectura de la atleta');
} finally {
  await browser?.close();
  dev?.kill();
  for (const id of users.reverse()) checked(await admin.auth.admin.deleteUser(id));
  console.log('PASS cuentas sintéticas Women’s Performance eliminadas');
}
