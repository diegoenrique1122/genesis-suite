// F5.4 D5 - V9: la pantalla Disciplina (rama de integración) guarda y rehidrata con el candidato A2 aplicado, en genesis-a25 con una cuenta ficticia.
// Aplica A2 (RPC SECURITY DEFINER + REVOKE INSERT/UPDATE de authenticated), guarda desde el navegador por la RPC, recarga y comprueba lo leído; SIEMPRE revierte.
// Solo laboratorio. Uso: node tools/local-lab/a25/browser/f5-d5-browser.mjs   (requiere `npm i --no-save playwright-core` y Chrome/Edge)
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, assertTarget, record, results, sql, writeReport } from '../harness.mjs';
import { bootstrapLab } from '../bootstrap.mjs';
import { APP_URL, launch, login, newGuardedContext, startApp, watch } from './browser-harness.mjs';

const RUN = `d5b${randomBytes(3).toString('hex')}`;
const read = (f) => readFileSync(resolve(REPO, 'tools/local-lab/a25', f), 'utf8');
const APPLY = read('d5-A2-definer-revoke.apply.sql');
const REVERT = read('d5-A2-definer-revoke.revert.sql');
const priv = () => sql(`select has_table_privilege('authenticated','public.daily_logs','INSERT')::text||'/'||has_table_privilege('authenticated','public.daily_logs','UPDATE')::text;`)[0][0];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => { record(id, desc, String(expected), String(observed), pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`); return pass; };

assertTarget();
let app; let browser; let page; let prevPlan; let applied = false; let exitCode = 1; let userId;
try {
  const boot = await bootstrapLab({ run: RUN, probe: false });
  userId = boot.A.ath1.id;
  ok('V9.0', 'estado inicial: authenticated tiene INSERT y UPDATE', 'true/true', priv());
  prevPlan = sql(`select coalesce(b2c_plan::text,'') from public.athletes_profile where user_id='${userId}';`)[0][0];
  sql(`update public.athletes_profile set b2c_plan='ELITE' where user_id='${userId}';`); // la ruta exige la app «discipline» (solo Élite)
  sql(`delete from public.daily_logs where user_id='${userId}';`);
  sql(APPLY); applied = true;
  ok('V9.1', 'candidato A2 aplicado: authenticated sin INSERT ni UPDATE', 'false/false', priv());

  app = await startApp(boot.env);
  browser = await launch();
  const sink = { errors: [], bad: [], apiRequests: 0, blocked: new Set() };
  const context = await newGuardedContext(browser, { viewport: { width: 1100, height: 900 } }, sink);
  page = await context.newPage();
  watch(page, sink, 'disciplina');
  const dialogs = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  await login(page, boot.A.ath1.email, boot.credentials.ath1);
  await page.goto(`${APP_URL}/client/disciplina`);
  await page.locator('input[placeholder="Ej: 2.5"]').waitFor({ timeout: 30000 });
  await page.locator('input[placeholder="Ej: 2.5"]').fill('2.5');
  await page.locator('input[placeholder="Ej: 7.5"]').fill('7.5');
  await page.locator('input[placeholder="Ej: 10000"]').fill('9000');
  await page.getByRole('button', { name: /Guardar Auditoría Diaria/ }).click();
  for (let i = 0; i < 40 && !dialogs.length; i++) await new Promise((r) => setTimeout(r, 500));
  ok('V9.2', 'la pantalla guarda por la RPC con A2 aplicado (aviso de éxito, sin error)', 'true', String(dialogs.some((m) => /guardada exitosamente/.test(m))), dialogs.some((m) => /guardada exitosamente/.test(m)));
  const row = sql(`select count(*), max(habits_data->>'schema_version'), max(jsonb_array_length(habits_data->'meals')), max(habits_data#>>'{metrics,water}'), max(habits_data#>>'{metrics,steps}') from public.daily_logs where user_id='${userId}';`)[0].join('/');
  ok('V9.3', 'daily_logs tiene 1 registro v3 de 5 comidas con los valores enviados', '1/3/5/2.5/9000', row);
  await page.reload();
  await page.locator('input[placeholder="Ej: 2.5"]').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  const vals = [await page.locator('input[placeholder="Ej: 2.5"]').inputValue(), await page.locator('input[placeholder="Ej: 7.5"]').inputValue(), await page.locator('input[placeholder="Ej: 10000"]').inputValue()].join('/');
  ok('V9.4', 'tras recargar, la pantalla rehidrata desde daily_logs', '2.5/7.5/9000', vals);
  ok('V9.5', 'sin errores de página ni respuestas HTTP de error de la API durante el flujo', '0/0', `${sink.errors.length}/${sink.bad.length}${sink.bad.length ? ' ' + sink.bad.slice(0, 3).join(';') : ''}`);
  await context.close();
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.log('V9 error:', e.message);
  try { console.log('V9 diag: ruta', new URL(page.url()).pathname, '| texto:', (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300)); } catch { /* sin acción */ }
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { app?.stop(); } catch { /* sin acción */ }
  try { if (applied) sql(REVERT); } catch (e) { console.log('reversión:', e.message); }
  try { if (userId) sql(`update public.athletes_profile set b2c_plan=${prevPlan ? `'${prevPlan}'` : 'null'} where user_id='${userId}';`); } catch (e) { console.log('plan:', e.message); }
  try { if (userId) sql(`delete from public.daily_logs where user_id='${userId}'; update public.athletes_profile set discipline_metrics=null where user_id='${userId}';`); } catch { /* sin acción */ }
  try { ok('V9.6', 'revertido: authenticated vuelve a tener INSERT y UPDATE y la RPC vuelve a ser SECURITY INVOKER', 'true/true/false', `${priv().replace('/', '/')}/${sql(`select prosecdef::text from pg_proc where oid='public.save_daily_discipline_checkin(jsonb)'::regprocedure;`)[0][0]}`); } catch { /* sin acción */ }
  console.log(`RESUMEN V9 RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`f5d5browser-${RUN}`)}`);
  process.exit(results.every((r) => r.ok) && exitCode === 0 ? 0 : 1);
}
