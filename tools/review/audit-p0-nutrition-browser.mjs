import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';

const app = process.env.GENESIS_REVIEW_APP_URL;
const api = process.env.GENESIS_REVIEW_API_URL;
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const email = process.env.GENESIS_QA_EMAIL;
const password = process.env.GENESIS_QA_PASSWORD;

if (![app, api, publicKey, email, password].every(Boolean)) {
  throw new Error('Missing isolated-review browser gate variables');
}

const client = createClient(api, publicKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { error: loginError } = await client.auth.signInWithPassword({ email, password });
if (loginError) throw loginError;

const executablePath = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
const browser = await chromium.launch({ executablePath });
const pageErrors = [];

try {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());

  await page.goto(app);
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(/\/client$/u);

  await page.goto(`${app}/client/disciplina`);
  await page.getByRole('heading', { name: 'Desayuno prescrito', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Cena prescrita', exact: true }).waitFor();
  assert.equal(
    await page.locator('h3').filter({ hasText: /prescrit[oa]/iu }).count(),
    2,
    'renders the real two-meal prescription instead of five fixed slots',
  );

  const breakfast = page.getByRole('heading', { name: 'Desayuno prescrito', exact: true }).locator('..').locator('..');
  await breakfast.getByRole('button', { name: 'Fallé', exact: true }).click();

  const numberInputs = page.locator('form input[type=number]');
  assert.equal(await numberInputs.count(), 3);
  await numberInputs.nth(0).fill('2.5');
  await numberInputs.nth(1).fill('8');
  await numberInputs.nth(2).fill('7500');
  await page.getByRole('button', { name: 'Guardar Auditoría Diaria', exact: true }).click();

  let payload;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const { data, error } = await client
      .from('daily_logs')
      .select('habits_data')
      .order('log_date', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    payload = data?.habits_data;
    if (payload?.schema_version === 4) break;
    await page.waitForTimeout(100);
  }

  assert.equal(payload?.schema_version, 4);
  assert.equal(payload?.meals?.length, 2);
  assert.equal(payload?.meals?.[0]?.status, 'NO');
  assert.equal(payload?.meals?.[0]?.photo_path, undefined, 'no evidence is invented');
  assert.ok(payload?.meals?.every((meal) => meal.meal_id && meal.plan_version_id));
  assert.deepEqual(pageErrors, []);
  console.log('Hosted review gate: 8/8 PASS');
} finally {
  await browser.close();
  await client.auth.signOut();
}
