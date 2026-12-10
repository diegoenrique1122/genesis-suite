// F7.4 de diciembre (entregable A) · Insignias personalizadas en el navegador. Nunca producción.
//   GENESIS_LAB=genesis-f7 node tools/review/f74-badges-browser.mjs                       → laboratorio Docker genesis-f7
//   GENESIS_LAB=genesis-f7 node tools/review/with-review-keys.mjs tools/review/f74-badges-browser.mjs --target review
//     → revisión (genesis-f5-review), SOLO con F7.4 ya instalada (lote aprobado por Diego): si la RPC no existe, se detiene
//       antes de crear nada. Cuentas QA por la API de Auth (f0-f74b<corrida>-<papel>@example.test) y limpieza propia.
// Compila esta copia contra el destino y recorre la matriz tema (oscuro/claro: preajuste del Coach Élite) × idioma
// (ES/EN: preferencia de la cuenta) × pantalla (escritorio 1280 px / móvil 390 px), con movimiento reducido.
// Cuentas sintéticas f0-f74b<corrida>-*@example.test: Coach Élite con atletas Élite, Evolución e Ignición con plaza (política B
// de Diego, 9 dic 2026), uno sin plaza y otro de un segundo coach (no debe aparecer).
// Por combinación: «Hoy», el tablero de flujo, la analítica, «Mi Tribu» y la ficha se abren SIN ninguna llamada a la RPC de
// insignias ni descarga de sus fragmentos; la vista «Insignias» sí (COACH_OVERVIEW). Se crea una insignia desde un ejemplo
// (teclado en los iconos), se otorga desde el gestor (resumen antes de confirmar, resultado del servidor) y desde la ficha
// (atleta fijo), se abre y cancela «Archivar». El atleta ve la tarjeta del portal sin llamadas, abre «Mis insignias», abre la
// nueva con Enter (MARK_SEEN), la cierra con Escape (el foco vuelve) y tras recargar sigue vista.
// Accesibilidad en cada superficie (gestor, editor, otorgar: formulario, resumen y resultado, archivar, otorgar desde la ficha,
// vitrina y detalle): nombres accesibles (árbol de Chromium), contraste del texto ≥ 4,5:1, iconos de controles sin texto y
// estado elegido ≥ 3:1, campos de texto ≥ 3:1, foco visible con Tab, objetivos ≥ 44 px, sin desbordamiento, sin textos del
// otro idioma y sin movimiento con «reducir». Capturas en .lab/f74/badges[-review]/<corrida>/. Limpieza: base idéntica a la
// instantánea (todas las tablas, auth y storage) y, en revisión, 0 cuentas QA de la corrida.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';
import { BADGES_PROFILE as PROFILE, axNames, disclosureGroups, measureSurface, tabWalk, unnamedControls } from './a11y-audit.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f7') throw new Error('usa GENESIS_LAB=genesis-f7');
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
const REVIEW = arg('--target') === 'review';
if (arg('--target') && !REVIEW) throw new Error('--target solo admite «review»');
const rv = REVIEW ? await import('./f6-review-common.mjs') : null;
const rk = REVIEW ? rv.reviewKeys() : null;
const k = REVIEW ? { apiUrl: rv.API, anonKey: rk.publicKey, serviceKey: rk.adminKey } : lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const PRODUCTION_REF = 'kfcprkjhlcimdfcxputm';
// En el laboratorio no se habla ni con producción ni con revisión; en revisión, solo producción está prohibida.
const FORBIDDEN = REVIEW ? [PRODUCTION_REF] : [PRODUCTION_REF, 'tmavvpogmyhecocmhrtz'];
const RUN = randomBytes(3).toString('hex');
const TAG = `f74b${RUN}`;
const OUT = resolve(REPO, REVIEW ? '.lab/f74/badges-review' : '.lab/f74/badges', RUN);
mkdirSync(OUT, { recursive: true });
const PORT = REVIEW ? 5324 : 5321;
const THEMES = { dark: '#0a0a0a', light: '#f5f5f5' };
const LOCALES = ['es', 'en'];
const ONLY = process.env.F74_A11Y_ONLY ? process.env.F74_A11Y_ONLY.split(',') : null;
const COMBOS = Object.keys(THEMES).flatMap((theme) => LOCALES.map((locale) => [theme, locale])).filter(([theme, locale]) => !ONLY || ONLY.includes(`${theme}-${locale}`));
const VIEWPORTS = [{ id: 'desktop', size: { width: 1280, height: 900 } }, { id: 'mobile', size: { width: 390, height: 844 } }];
const BADGE_RPC = 'genesis_coach_badges';
const CHUNKS = /\/assets\/(CoachBadgesManager|AwardBadgeDialog|AthleteBadges|BadgeTemplateEditor|demoBadges)-[\w-]+\.js$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const one = REVIEW ? (sql) => rv.one(sql) : (sql) => lab.queryLocal(sql.replace(/\s+/g, ' '))[0]?.[0] ?? '';
const psql = (sql) => {
  if (REVIEW) return rv.exec(`begin;\n${sql}\ncommit;`);
  const r = lab.psqlLocal(sql, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.slice(0, 600)}`);
  return r.stdout;
};
// ce: Coach Élite · ce2: otro Coach Élite · ae/av/ai: atletas Élite, Evolución e Ignición con plaza · anop: sin plaza ·
// be: atleta del otro coach.
const KEYS = ['ce', 'ce2', 'ae', 'av', 'ai', 'anop', 'be'];
const COACH_KEYS = ['ce', 'ce2'];
const created = [];
const password = `${randomBytes(18).toString('base64url')}A9!`;
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 900) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(16)} ${description}${detail ? ` · ${String(detail).slice(0, 260)}` : ''}`);
};

// ------------------------------------------------------------------------------------------------ datos
function setupSql() {
  const harness = REVIEW ? rv.reviewHarness : readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
  return `${harness}
do $setup$
declare ce uuid; ce2 uuid; ae uuid; av uuid; ai uuid; anop uuid; be uuid;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  ce2 := pg_temp.f0_coach('ELITE', '${TAG}-ce2');
  update public.coaches_profile set full_name = 'Coach Elite Insignias QA', theme_id = 'dark', instagram_handle = '@qa.insignias' where user_id = ce;
  update public.coaches_profile set full_name = 'Otro Coach QA' where user_id = ce2;
  ae := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-ae');
  av := pg_temp.f0_athlete(ce, 'EVOLUCION', '${TAG}-av');
  ai := pg_temp.f0_athlete(ce, 'IGNICION', '${TAG}-ai');
  anop := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-anop');
  be := pg_temp.f0_athlete(ce2, 'ELITE', '${TAG}-be');
  update public.athletes_profile set full_name = 'Atleta Élite QA' where id = ae;
  update public.athletes_profile set full_name = 'Atleta Evolución QA' where id = av;
  update public.athletes_profile set full_name = 'Atleta Ignición QA' where id = ai;
  update public.athletes_profile set full_name = 'Atleta sin plaza QA' where id = anop;
  update public.athletes_profile set full_name = 'Atleta de otro coach QA' where id = be;
  perform pg_temp.f0_seat(ae);
  perform pg_temp.f0_seat(av);
  perform pg_temp.f0_seat(ai);
  perform pg_temp.f0_seat(be);
end $setup$;`;
}
function ids() {
  const json = one(`select json_object_agg(x.k, json_build_object('user', u.id, 'email', u.email, 'athlete', ap.id, 'coach', cp.id))::text
    from (values ${KEYS.map((key) => `('${key}')`).join(', ')}) x(k)
    join auth.users u on u.email ${REVIEW ? `= 'f0-${TAG}-' || x.k || '@example.test'` : `like 'f0-${TAG}-' || x.k || '-________@example.test'`}
    left join public.athletes_profile ap on ap.user_id = u.id
    left join public.coaches_profile cp on cp.user_id = u.id`);
  const parsed = JSON.parse(json);
  for (const key of KEYS) if (!parsed?.[key]?.user) throw new Error(`no se encontró la cuenta QA ${key}`);
  return parsed;
}
function buildBundle(outDir) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error(`compilación fallida: ${String(b.stderr).slice(-400)}`);
  return env;
}

// ------------------------------------------------------------------------------------------------ navegador
let browser = null;
let forbidden = 0;
const rpcLog = [];
async function open(locale) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[0].size, locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: 'America/Mexico_City', reducedMotion: 'reduce' });
  await ctx.addInitScript((value) => window.localStorage.setItem('genesis.preferred-locale', value), locale);
  await ctx.route('**/*', (route) => {
    if (FORBIDDEN.some((ref) => route.request().url().includes(ref))) { forbidden += 1; return route.abort(); }
    return route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const seen = { rpc: [], chunks: [] };
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (CHUNKS.test(url.pathname)) seen.chunks.push(url.pathname.split('/').pop().replace(/-[\w-]+\.js$/, ''));
    if (request.method() !== 'POST' || url.pathname !== `/rest/v1/rpc/${BADGE_RPC}`) return;
    let body = null;
    try { body = request.postDataJSON(); } catch { body = null; }
    seen.rpc.push(body?.p_action ?? '?');
    rpcLog.push(body?.p_action ?? '?');
  });
  return { ctx, page, seen };
}
async function dismissInvite(page) {
  const invite = page.getByTestId('tour-invitation-dismiss');
  try { await invite.waitFor({ state: 'visible', timeout: 2500 }); await invite.click(); } catch { /* sin invitación */ }
}
async function login(page, email, password, appUrl, landing) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await page.goto(`${appUrl}/`);
    await page.locator('input[type="email"]').first().waitFor();
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    try { await page.waitForURL(landing, { timeout: REVIEW ? 60000 : 25000 }); await dismissInvite(page); return; } catch { /* reloj del contenedor (PGRST303): reintento */ }
    await sleep(1500);
  }
  throw new Error(`no se pudo iniciar sesión como ${email.slice(0, 18)}…`);
}
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await sleep(600); };
const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const focusInfo = (page) => page.evaluate(() => {
  const el = document.activeElement;
  return {
    tag: el?.tagName ?? '',
    testid: el?.getAttribute('data-testid') ?? el?.closest('[data-testid]')?.getAttribute('data-testid') ?? '',
    dialog: el?.closest('dialog[open]')?.getAttribute('data-testid') ?? '',
    label: (el?.getAttribute('aria-label') || el?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
  };
});

// ------------------------------------------------------------------------------------------------ superficies
const SELECTORS = {
  manager: '[data-testid="badges-manager"]',
  editor: '[data-testid="badge-editor"]',
  'award-form': '[data-testid="award-dialog"]',
  'award-summary': '[data-testid="award-dialog"]',
  'award-result': '[data-testid="award-dialog"]',
  archive: '[data-testid="badge-archive-dialog"]',
  'profile-award': '[data-testid="award-dialog"]',
  showcase: '[data-testid="my-badges"]',
  detail: '[data-testid="my-badge-detail"]',
};
const results = {};
async function inspect(page, surface, combo, viewport) {
  const selector = SELECTORS[surface];
  const themeBg = THEMES[combo.theme];
  const key = `${combo.theme}-${combo.locale}-${viewport}`;
  await frames(page);
  const data = await page.evaluate(measureSurface, { selector, themeBg, profile: PROFILE });
  if (!data) throw new Error(`no se encontró ${surface} (${key})`);
  data.names = await axNames(page, selector);
  data.focus = await tabWalk(page, selector, themeBg, PROFILE);
  await page.locator(selector).screenshot({ path: resolve(OUT, `${surface}-${key}.png`), animations: 'disabled' });
  (results[surface] ||= {})[key] = data;
}
async function both(page, surface, combo) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport.size);
    await inspect(page, surface, combo, viewport.id);
  }
  await page.setViewportSize(VIEWPORTS[0].size);
}

async function coachRun(page, seen, appUrl, combo, U, flow) {
  // Cero llamadas: «Mi Tribu», «Hoy», tablero de flujo, analítica y ficha.
  for (const [name, path, marker] of [
    ['roster', '/coach', null],
    ['today', '/coach?view=today', '[data-testid="coach-triage"]'],
    ['board', '/coach?view=today&layout=board', '[data-testid="flow-board"]'],
    ['analytics', '/coach?view=analytics', '[data-testid="ca-readout"], [data-testid="ca-funnel"], [data-testid="ca-funnel-empty"]'],
    ['profile', `/coach/client/${U.ae.athlete}`, '[data-testid="profile-award-badge"]'],
  ]) {
    const rpc = seen.rpc.length;
    const chunks = seen.chunks.length;
    await page.goto(`${appUrl}${path}`);
    await dismissInvite(page);
    if (marker) await page.locator(marker).first().waitFor();
    await settle(page);
    flow.zero[name] = { rpc: seen.rpc.slice(rpc), chunks: seen.chunks.slice(chunks) };
  }

  // Vista «Insignias»: una lectura al abrirse.
  let rpc = seen.rpc.length;
  let chunks = seen.chunks.length;
  await page.goto(`${appUrl}/coach?view=badges`);
  await dismissInvite(page);
  await page.locator(`${SELECTORS.manager}[data-state="ready"]`).waitFor();
  await settle(page);
  flow.open = { rpc: seen.rpc.slice(rpc), chunks: seen.chunks.slice(chunks) };
  await both(page, 'manager', combo);

  // Crear desde un ejemplo; el icono se cambia con las flechas.
  await page.getByTestId('badges-create').click();
  const editor = page.locator(SELECTORS.editor);
  await editor.locator('[data-testid="badge-title"]').waitFor();
  await frames(page);
  flow.openFocus = { editor: (await focusInfo(page)).dialog };
  await both(page, 'editor', combo);
  await editor.locator('[data-testid="badge-examples"] button').first().click();
  const title = `QA ${combo.theme} ${combo.locale} ${RUN}`;
  await editor.getByTestId('badge-title').fill(title);
  const icons = editor.locator('[data-testid="badge-icons"] input[type="radio"]');
  const iconBefore = await icons.evaluateAll((els) => els.find((el) => el.checked)?.value ?? '');
  await editor.locator('[data-testid="badge-icons"] input[type="radio"]:checked').focus();
  await page.keyboard.press('ArrowRight');
  const iconAfter = await icons.evaluateAll((els) => els.find((el) => el.checked)?.value ?? '');
  flow.iconKeys = `${iconBefore}>${iconAfter}`;
  // La relectura del gestor tras crear llega tarde (latencia real de revisión): «Otorgar» se abre antes de que llegue y la
  // insignia nueva debe aparecer igualmente, sin otra lectura del diálogo (A.fresh).
  const slow = { delayed: 0 };
  const slowReload = async (route) => {
    let body = null;
    try { body = route.request().postDataJSON(); } catch { body = null; }
    if (body?.p_action === 'COACH_OVERVIEW' && slow.delayed === 0) { slow.delayed += 1; await sleep(1500); }
    return route.fallback();
  };
  await page.route(`**/rest/v1/rpc/${BADGE_RPC}`, slowReload);
  rpc = seen.rpc.length;
  await editor.getByTestId('badge-save').click();
  await editor.waitFor({ state: 'hidden' });
  await page.locator('[data-testid="badges-notice"][data-tone="success"]').waitFor();
  flow.create = seen.rpc.slice(rpc);
  await frames(page);
  flow.editorReturn = (await focusInfo(page)).testid;

  // Otorgar desde el gestor: política B en la lista, resumen antes de confirmar y resultado del servidor.
  const openAt = seen.rpc.length;
  await page.getByTestId('badges-award-open').click();
  const dialog = page.locator(SELECTORS['award-form']);
  const select = dialog.getByTestId('award-recipient');
  await select.waitFor();
  await frames(page);
  flow.openFocus.award = (await focusInfo(page)).dialog;
  await dialog.locator('[data-testid="award-recipient"] option:not([value=""])').first().waitFor({ state: 'attached' });
  flow.recipients = await select.locator('option').evaluateAll((els) => els.filter((el) => el.value).map((el) => ({ value: el.value, disabled: el.disabled, text: el.textContent })));
  // La insignia recién creada aparece cuando llega la relectura retrasada del gestor; se mide el formulario ya completo.
  const freshLabel = dialog.locator('label', { hasText: title });
  await freshLabel.waitFor();
  await page.unroute(`**/rest/v1/rpc/${BADGE_RPC}`, slowReload);
  flow.fresh = { delayed: slow.delayed, dialogRpc: seen.rpc.slice(openAt) };
  await both(page, 'award-form', combo);
  await select.selectOption(U.ae.athlete);
  await freshLabel.click();
  await dialog.getByTestId('award-note').fill('Gran semana de entrenamiento');
  await dialog.getByTestId('award-review').click();
  await dialog.getByTestId('award-confirm').waitFor();
  await both(page, 'award-summary', combo);
  rpc = seen.rpc.length;
  await dialog.getByTestId('award-confirm-button').click();
  await dialog.getByTestId('award-result').waitFor();
  flow.award = { outcome: await dialog.getByTestId('award-result').getAttribute('data-outcome'), rpc: seen.rpc.slice(rpc) };
  await both(page, 'award-result', combo);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await frames(page);
  flow.awardReturn = (await focusInfo(page)).testid;

  // «Archivar» se abre y se cancela (nada cambia).
  const before = await page.getByTestId('badge-template').count();
  await page.getByTestId('badge-archive').first().click();
  await page.locator(SELECTORS.archive).getByTestId('badge-archive-confirm').waitFor();
  await frames(page);
  flow.openFocus.archive = (await focusInfo(page)).dialog;
  await both(page, 'archive', combo);
  await page.keyboard.press('Escape');
  await page.locator(SELECTORS.archive).waitFor({ state: 'hidden' });
  flow.archiveKept = before === await page.getByTestId('badge-template').count();

  // Otorgar desde la ficha (atleta Evolución fijo): abrir la ficha no llama; el botón sí.
  rpc = seen.rpc.length;
  chunks = seen.chunks.length;
  await page.goto(`${appUrl}/coach/client/${U.av.athlete}`);
  await page.getByTestId('profile-award-badge').waitFor();
  await settle(page);
  flow.zero.profileAv = { rpc: seen.rpc.slice(rpc), chunks: seen.chunks.slice(chunks) };
  await page.getByTestId('profile-award-badge').click();
  const fixed = page.locator(SELECTORS['profile-award']);
  await fixed.getByTestId('award-fixed-recipient').waitFor();
  await frames(page);
  flow.openFocus.profile = (await focusInfo(page)).dialog;
  await fixed.locator('label', { hasText: title }).waitFor();
  await both(page, 'profile-award', combo);
  await fixed.locator('label', { hasText: title }).click();
  await fixed.getByTestId('award-review').click();
  rpc = seen.rpc.length;
  await fixed.getByTestId('award-confirm-button').click();
  await fixed.getByTestId('award-result').waitFor();
  flow.profileAward = { outcome: await fixed.getByTestId('award-result').getAttribute('data-outcome'), rpc: seen.rpc.slice(rpc) };
  await page.keyboard.press('Escape');
  await fixed.waitFor({ state: 'hidden' });
  await frames(page);
  flow.profileReturn = (await focusInfo(page)).testid;
}

async function athleteRun(page, seen, appUrl, combo, flow) {
  // Portal: la tarjeta no llama.
  await settle(page);
  flow.zero.portal = { rpc: [...seen.rpc], chunks: [...seen.chunks] };
  const card = page.locator('[data-tour="app-badges"]').first();
  await card.waitFor();
  await card.click();
  await page.waitForURL(/\/client\/insignias/);
  await page.locator(`${SELECTORS.showcase}[data-state="ready"]`).waitFor();
  await settle(page);
  flow.showcaseOpen = [...seen.rpc];
  await both(page, 'showcase', combo);
  const fresh = page.getByTestId('my-badge').filter({ has: page.getByTestId('my-badge-new') });
  const newBefore = await fresh.count();
  await fresh.first().focus();
  const rpc = seen.rpc.length;
  const marked = page.waitForResponse((response) => new URL(response.url()).pathname === `/rest/v1/rpc/${BADGE_RPC}` && (response.request().postData() || '').includes('MARK_SEEN'), { timeout: 15000 }).catch(() => null);
  await page.keyboard.press('Enter');
  const detail = page.locator(SELECTORS.detail);
  await detail.locator('[data-testid="my-badge-seen-state"]').waitFor({ state: 'attached' });
  await frames(page);
  flow.detailFocus = (await focusInfo(page)).dialog;
  flow.markSeenStatus = (await marked)?.status() ?? 0;
  // idle → saving → idle (guardado) o failed.
  await detail.locator('[data-testid="my-badge-seen-state"]:not([data-state="saving"])').waitFor({ state: 'attached' });
  flow.seenState = await detail.getByTestId('my-badge-seen-state').getAttribute('data-state');
  flow.markSeen = seen.rpc.slice(rpc);
  flow.detail = {
    note: await detail.getByTestId('my-badge-note').innerText().catch(() => ''),
    issuer: await detail.getByTestId('my-badge-issuer').innerText().catch(() => ''),
    instagram: await detail.getByTestId('my-badge-instagram').getAttribute('href').catch(() => ''),
  };
  await both(page, 'detail', combo);
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'hidden' });
  await frames(page);
  flow.detailReturn = (await focusInfo(page)).testid;
  flow.newAfterClose = await fresh.count();
  await page.reload();
  await page.locator(`${SELECTORS.showcase}[data-state="ready"]`).waitFor();
  flow.newAfterReload = await page.getByTestId('my-badge').filter({ has: page.getByTestId('my-badge-new') }).count();
  flow.newBefore = newBefore;
}

// ------------------------------------------------------------------------------------------------ ejecución
const ES_UI = ['Nueva insignia', 'Otorgar insignia', 'Archivar', 'Restaurar', 'Cerrar', 'Cancelar', 'Guardar', 'Activas', 'Archivadas', 'Entregas recientes',
  'Partir de un ejemplo', 'Título', 'Icono', 'Vista previa', 'Nota para el atleta', 'Revisar', 'Confirmar entrega', 'Nota de tu coach', 'Mis insignias'];
const EN_UI = ['New badge', 'Award badge', 'Archive', 'Restore', 'Close', 'Cancel', 'Save', 'Active', 'Archived', 'Recent awards',
  'Start from an example', 'Title', 'Icon', 'Preview', 'Note for the athlete', 'Review', 'Confirm award', 'Note from your coach', 'My badges'];
const report = { at: new Date().toISOString(), lab: REVIEW ? `genesis-f5-review (${lab.STAGING.ref})` : lab.F0_LAB.id, run: RUN };
let exit = 1;
let server = null;
let before = null;
let U = {};
const flows = {};
try {
  report.head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src', 'index.html', 'public', 'package.json', 'vite.config.js'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  console.log(`F7.4.A · insignias en el navegador en ${report.lab} · ${report.head.slice(0, 7)}${report.dirty ? ' + cambios' : ''} (${RUN})`);
  const outDir = resolve(REPO, '.lab/review-dist', REVIEW ? 'f74-badges-review' : 'f74-badges');
  const env = buildBundle(outDir);
  const assets = readdirSync(resolve(outDir, 'assets'));
  const js = assets.filter((f) => f.endsWith('.js')).map((f) => readFileSync(resolve(outDir, 'assets', f), 'utf8')).join('\n');
  check('K0', `paquete compilado contra ${REVIEW ? 'revisión' : 'el laboratorio'}, sin el ref de producción${REVIEW ? '' : ' ni el de revisión'}; candidata ${report.head.slice(0, 7)}${report.dirty ? ' + cambios sin commit' : ''}`,
    js.includes(API_HOST) && FORBIDDEN.every((ref) => !js.includes(ref)), `${assets.length} archivos`);
  // F7.4 debe estar instalada en el destino (en revisión, solo tras el lote aprobado): si no, se detiene antes de crear nada.
  if (one(`select (to_regprocedure('public.genesis_coach_badges(text,jsonb)') is not null and to_regclass('private.coach_badge_awards') is not null)::text`) !== 'true') {
    throw new Error(`F7.4 no está instalada en ${report.lab}: no se crea ninguna cuenta`);
  }
  if (Number(one(`select count(*) from auth.users where email like 'f0-%@example.test'`)) !== 0) throw new Error('hay cuentas f0-* de otra corrida');
  before = JSON.parse(one(SNAPSHOT_SQL));
  if (REVIEW) {
    await rv.createAccounts(rv.adminClient(k.serviceKey), TAG, KEYS.map((key) => ({ key, type: COACH_KEYS.includes(key) ? 'COACH' : 'ATHLETE' })), created, password);
  }
  psql(setupSql());
  U = ids();
  for (const u of Object.values(U)) if (!created.includes(u.user)) created.push(u.user);
  if (!REVIEW) {
    psql(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
      recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
      phone_change_token = '', reauthentication_token = '' where email like 'f0-${TAG}-%';`);
  }
  const appUrl = `http://127.0.0.1:${PORT}`;
  server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(appUrl)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();

  for (const [theme, locale] of COMBOS) {
    psql(`update public.coaches_profile set theme_id = '${theme}' where id = '${U.ce.coach}';
      insert into public.user_preferences(user_id, preferred_locale) select id, '${locale}' from auth.users where email like 'f0-${TAG}-%'
      on conflict (user_id) do update set preferred_locale = excluded.preferred_locale;`);
    const combo = { theme, locale };
    const flow = { zero: {} };
    flows[`${theme}-${locale}`] = flow;
    {
      const { ctx, page, seen } = await open(locale);
      try {
        await login(page, U.ce.email, password, appUrl, /\/coach(\/|$|\?)/);
        await coachRun(page, seen, appUrl, combo, U, flow);
      } finally { await ctx.close(); }
    }
    {
      const { ctx, page, seen } = await open(locale);
      try {
        await login(page, U.ae.email, password, appUrl, /\/client(\/|$|\?)/);
        await athleteRun(page, seen, appUrl, combo, flow);
      } finally { await ctx.close(); }
    }
    console.log(`  · ${theme}/${locale} recorrido`);
  }

  // ---------------------------------------------------------------------------------------------- comprobaciones
  const EXPECTED = COMBOS.length * VIEWPORTS.length;
  const worst = (list) => list.reduce((min, item) => (item.ratio < min.ratio ? item : min), { ratio: Infinity });
  for (const surface of Object.keys(SELECTORS)) {
    const entries = Object.entries(results[surface] || {});
    if (entries.length !== EXPECTED) { check(`X.${surface}`, `${surface}: recorrida en las ${EXPECTED} combinaciones`, false, `${entries.length}`); continue; }
    const unnamed = unnamedControls(entries);
    const disclosures = disclosureGroups(entries);
    check(`N.${surface}`, `${surface}: cada control y grupo tiene nombre accesible (árbol de Chromium)`, unnamed.length === 0 && (entries[0][1].names?.length ?? 0) > 0,
      unnamed.slice(0, 4).join(' · ') || `${entries[0][1].names.length} controles y grupos${disclosures.length ? ` (desplegable <details> nombrado por su resumen: ${disclosures.join(', ')})` : ' con nombre'}`);
    const textFails = entries.flatMap(([key, d]) => d.texts.filter((t) => !t.exempt && t.ratio < t.need).map((t) => ({ ...t, key })));
    const tw = entries.map(([key, d]) => ({ key, w: worst(d.texts.filter((t) => !t.exempt)) })).reduce((a, b) => (b.w.ratio < a.w.ratio ? b : a));
    check(`T.${surface}`, `${surface}: contraste del texto ≥ 4,5:1 (3:1 si es grande) en claro y oscuro`, textFails.length === 0,
      textFails.length ? textFails.slice(0, 3).map((t) => `${t.ratio}:1 «${t.text}» ${t.where} ${t.fg}/${t.bg} (${t.key})`).join(' · ') : `mínimo ${tw.w.ratio}:1 «${tw.w.text}» ${tw.w.where} (${tw.key})`);
    const icons = entries.flatMap(([key, d]) => d.graphics.filter((g) => !g.exempt).map((g) => ({ ...g, key })));
    if (icons.length) {
      const fails = icons.filter((g) => g.ratio < 3);
      const w = worst(icons);
      check(`I.${surface}`, `${surface}: iconos de controles sin texto ≥ 3:1`, fails.length === 0,
        fails.length ? fails.slice(0, 3).map((g) => `${g.ratio}:1 «${g.text}» (${g.key})`).join(' · ') : `mínimo ${w.ratio}:1 «${w.text}» (${w.key})`);
    }
    const stateItems = entries.flatMap(([key, d]) => d.state.map((s) => ({ ...s, key })));
    if (stateItems.length) {
      const fails = stateItems.filter((s) => s.ratio < 3);
      const w = worst(stateItems);
      check(`S.${surface}`, `${surface}: la opción elegida se distingue con un borde ≥ 3:1`, fails.length === 0,
        fails.length ? fails.slice(0, 3).map((s) => `${s.ratio}:1 «${s.text}» (${s.key})`).join(' · ') : `mínimo ${w.ratio}:1 «${w.text}» (${w.key})`);
    }
    const fields = entries.flatMap(([key, d]) => d.boundary.filter((b) => b.required).map((b) => ({ ...b, key })));
    if (fields.length) {
      const fails = fields.filter((b) => b.ratio < 3);
      const w = worst(fields);
      check(`B.${surface}`, `${surface}: cada campo de texto se identifica por su borde o su relleno ≥ 3:1`, fails.length === 0,
        fails.length ? `${fails.length} · ${[...new Set(fails.map((b) => `${b.ratio}:1 «${b.text}» (${b.key})`))].slice(0, 3).join(' · ')}` : `mínimo ${w.ratio}:1 «${w.text}» (${w.key})`);
    }
    const options = entries.flatMap(([, d]) => d.boundary.filter((b) => !b.required));
    if (options.length) report[`options.${surface}`] = Math.min(...options.map((b) => b.ratio));
    const bad = entries.flatMap(([key, d]) => d.focus.stops.filter((s) => !s.shown || s.ratio < 3)
      .map((s) => `${s.tag} «${s.text}» ${s.style} ${s.width}px ${s.color} sobre ${s.against} = ${s.ratio}:1 [${s.cls}] (${key})`));
    const empty = entries.filter(([, d]) => d.focus.stops.length === 0).map(([key]) => key);
    const minRing = Math.min(...entries.flatMap(([, d]) => d.focus.stops.map((s) => s.ratio)));
    check(`F.${surface}`, `${surface}: con Tab cada parada muestra foco visible (≥ 2 px, ≥ 3:1) sin quedar atrapado`, bad.length === 0 && empty.length === 0 && entries.every(([, d]) => !d.focus.trapped),
      bad.slice(0, 2).join(' · ') || (empty.length ? `sin paradas en ${empty.join(', ')}` : `${[...new Set(entries.map(([, d]) => d.focus.stops.length))].join('/')} paradas; anillo mínimo ${minRing}:1`));
    const small = entries.flatMap(([key, d]) => d.targets.filter((t) => t.w < 43.5 || t.h < 43.5).map((t) => `${t.where} «${t.text}» ${t.w}×${t.h} (${key})`));
    const minTarget = Math.min(...entries.flatMap(([, d]) => d.targets.map((t) => Math.min(t.w, t.h))));
    check(`G.${surface}`, `${surface}: objetivos táctiles ≥ 44 px`, small.length === 0, small.slice(0, 3).join(' · ') || `mínimo ${minTarget} px`);
    const overflow = entries.filter(([, d]) => d.overflow.page || d.overflow.outsideViewport.length || d.overflow.clipped.length)
      .map(([key, d]) => `${key}: ${d.overflow.page ? 'página ' : ''}${d.overflow.outsideViewport.join(',')} ${d.overflow.clipped.join(',')}`);
    check(`O.${surface}`, `${surface}: sin desbordamiento horizontal ni texto recortado (390 y 1280 px)`, overflow.length === 0, overflow.slice(0, 3).join(' · '));
    const leftovers = entries.flatMap(([key, d]) => {
      const locale = key.split('-')[1];
      const foreign = (locale === 'en' ? ES_UI : EN_UI).filter((s) => new RegExp(`(^|[^\\p{L}])${s}([^\\p{L}]|$)`, 'u').test(d.uiText));
      return [...(d.lang === locale ? [] : [`lang=${d.lang} (${key})`]), ...foreign.map((s) => `«${s}» (${key})`)];
    });
    check(`L.${surface}`, `${surface}: sin textos de interfaz del otro idioma y html lang correcto`, leftovers.length === 0, leftovers.slice(0, 4).join(' · '));
    const moving = entries.filter(([, d]) => d.motion.maxTransition > 0.001 || d.motion.animations > 0).map(([key, d]) => `${key}: ${d.motion.maxTransition}s/${d.motion.animations}`);
    check(`M.${surface}`, `${surface}: con «reducir movimiento» no hay transiciones ni animaciones (≤ 1 ms)`, moving.length === 0, moving.slice(0, 3).join(' · '));
    const themeOff = entries.filter(([key, d]) => d.theme !== key.split('-')[0]).map(([key, d]) => `${key}: ${d.theme}`);
    check(`Θ.${surface}`, `${surface}: el tema aplicado es el del coach en cada combinación`, themeOff.length === 0, themeOff.join(' · '));
  }
  const fl = Object.entries(flows);
  const every = (fn) => fl.length === COMBOS.length && fl.every(([, f]) => fn(f));
  const show = (fn) => [...new Set(fl.map(([, f]) => JSON.stringify(fn(f))))].join(' | ').slice(0, 300);
  for (const view of ['roster', 'today', 'board', 'analytics', 'profile', 'profileAv', 'portal']) {
    check(`Z.${view}`, `${{ roster: '«Mi Tribu»', today: '«Hoy»', board: 'tablero de flujo', analytics: 'analítica', profile: 'ficha (Élite)', profileAv: 'ficha (Evolución)', portal: 'portal del atleta' }[view]}: cero llamadas a la RPC de insignias y ningún fragmento de insignias descargado`,
      every((f) => f.zero[view] && f.zero[view].rpc.length === 0 && f.zero[view].chunks.length === 0), show((f) => f.zero[view]));
  }
  check('Z.open', 'la vista «Insignias» descarga su fragmento al abrirse y hace una sola lectura (COACH_OVERVIEW)',
    every((f) => f.open.rpc.join(',') === 'COACH_OVERVIEW' && f.open.chunks.includes('CoachBadgesManager')), show((f) => f.open));
  check('P.recipients', 'política B: Élite, Evolución e Ignición con plaza se pueden elegir; el atleta de otro coach no aparece',
    every((f) => {
      const byText = (needle) => f.recipients.find((r) => r.text.includes(needle));
      return ['Atleta Élite QA', 'Atleta Evolución QA', 'Atleta Ignición QA'].every((name) => byText(name) && !byText(name).disabled) && !byText('Atleta de otro coach QA');
    }), show((f) => f.recipients.map((r) => `${r.text}${r.disabled ? ' (no elegible)' : ''}`)));
  const READS = ['COACH_OVERVIEW', 'COACH_RECIPIENTS', 'COACH_AWARDS', 'MY_BADGES'];
  check('A.create', 'crear desde un ejemplo: una sola escritura (TEMPLATE_CREATE), el gestor se relee y avisa del éxito del servidor',
    every((f) => f.create.filter((a) => !READS.includes(a)).join(',') === 'TEMPLATE_CREATE'), show((f) => f.create));
  check('A.fresh', '«Otorgar» abierto antes de que llegue la relectura del gestor (retrasada 1,5 s): la insignia recién creada aparece sin otra lectura del diálogo',
    every((f) => f.fresh?.delayed === 1 && f.fresh.dialogRpc.join(',') === 'COACH_RECIPIENTS'), show((f) => f.fresh));
  check('A.openFocus', 'al abrirse, el foco entra en cada diálogo (editor, otorgar, archivar, otorgar desde la ficha y detalle del atleta)',
    every((f) => f.openFocus.editor === 'badge-editor' && f.openFocus.award === 'award-dialog' && f.openFocus.archive === 'badge-archive-dialog'
      && f.openFocus.profile === 'award-dialog' && f.detailFocus === 'my-badge-detail'), show((f) => [f.openFocus, f.detailFocus]));
  check('K.icons', 'iconos con teclado: la flecha cambia el icono elegido', every((f) => /^[A-Z_]+>[A-Z_]+$/.test(f.iconKeys) && f.iconKeys.split('>')[0] !== f.iconKeys.split('>')[1]), show((f) => f.iconKeys));
  check('A.award', 'otorgar desde el gestor: resumen, confirmación y resultado AWARDED del servidor (una sola llamada AWARD)',
    every((f) => f.award.outcome === 'AWARDED' && f.award.rpc.filter((a) => a === 'AWARD').length === 1), show((f) => f.award));
  check('A.profile', 'otorgar desde la ficha (atleta fijo): resultado AWARDED', every((f) => f.profileAward.outcome === 'AWARDED'), show((f) => f.profileAward));
  check('A.focus', 'al cerrar los diálogos el foco vuelve al botón que los abrió (gestor, otorgar y ficha)',
    every((f) => f.awardReturn === 'badges-award-open' && f.profileReturn === 'profile-award-badge' && ['badges-create', 'badges-templates-heading'].includes(f.editorReturn)),
    show((f) => [f.editorReturn, f.awardReturn, f.profileReturn]));
  check('A.archive', '«Archivar» se abre y Escape lo cancela sin cambiar nada', every((f) => f.archiveKept === true), show((f) => f.archiveKept));
  check('V.open', 'vitrina: el portal no llama; «Mis insignias» lee al abrirse (MY_BADGES)', every((f) => f.showcaseOpen.join(',') === 'MY_BADGES'), show((f) => f.showcaseOpen));
  check('V.seen', 'la nueva se abre con Enter, se marca vista en el servidor (MARK_SEEN), Escape devuelve el foco y tras recargar sigue vista',
    every((f) => f.markSeen.includes('MARK_SEEN') && f.markSeenStatus === 200 && f.seenState === 'idle' && f.detailReturn === 'my-badge' && f.newBefore >= 1
      && f.newAfterClose === f.newBefore - 1 && f.newAfterReload === f.newBefore - 1),
    show((f) => [f.markSeen, f.markSeenStatus, f.seenState, f.detailReturn, f.newBefore, f.newAfterClose, f.newAfterReload]));
  check('V.detail', 'detalle: nota del coach y emisor con su Instagram validado (sin «@» duplicada, enlace fijo)',
    every((f) => f.detail.note.includes('Gran semana') && f.detail.issuer.includes('Coach Elite Insignias QA') && f.detail.issuer.includes('@qa.insignias')
      && !f.detail.issuer.includes('@@') && f.detail.instagram === 'https://instagram.com/qa.insignias'),
    show((f) => f.detail));
  const writes = rpcLog.filter((a) => !READS.includes(a));
  const count = (a) => writes.filter((x) => x === a).length;
  check('W.writes', 'escrituras: solo las del recorrido (una creación y dos entregas por combinación, una marca de vista); nada archivado',
    count('TEMPLATE_CREATE') === COMBOS.length && count('AWARD') === 2 * COMBOS.length && count('MARK_SEEN') === COMBOS.length && writes.length === 4 * COMBOS.length,
    `${writes.length}: ${[...new Set(writes)].map((a) => `${a}×${count(a)}`).join(', ')}`);
  report.results = results;
  report.flows = flows;
  exit = 0;
} catch (error) {
  const lines = String(error?.stack ?? error).split('\n').map((l) => l.trim()).filter(Boolean);
  check('X', 'ejecución del arnés', false, lines.slice(0, 4).join(' · '));
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (before && REVIEW) {
    // Primero las filas de F7.4 y las plazas de la corrida (por correo QA: sirve aunque la preparación fallara a medias);
    // después, el resto de filas y las cuentas con la utilidad común de revisión (API de administración de Auth).
    let failures = [];
    try {
      rv.exec(`begin;
delete from private.coach_badge_awards where athlete_id in (select id from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'))
  or issuer_coach_id in (select id from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
delete from private.coach_badge_templates where coach_id in (select id from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
commit;`);
      const userIds = [...new Set([...created, ...rv.rows(`select id::text as c1 from auth.users where email like 'f0-${TAG}-%'`).map(([id]) => id)])];
      const athleteIds = Object.values(U).map((u) => u.athlete).filter(Boolean);
      failures = await rv.cleanupRun(rv.adminClient(k.serviceKey), { userIds, athleteIds });
    } catch (error) { failures.push(error.message); }
    const diffs = rv.diffSnapshots(before, rv.snapshot());
    const left = one(`select count(*) from auth.users where email like 'f0-${TAG}%'`);
    report.cleanup = { ok: failures.length === 0 && diffs.length === 0 && left === '0', changedTables: diffs, accountsLeft: left, errors: failures.slice(0, 3) };
    check('CLEAN', 'limpieza: solo datos QA de la corrida; base idéntica a la instantánea inicial (todas las tablas, auth y storage) y 0 cuentas QA',
      report.cleanup.ok, diffs.length ? diffs.join(', ') : `sin diferencias · cuentas ${left}${failures.length ? ` · ${failures.join(' | ')}` : ''}`);
  } else if (before) {
    const r = lab.psqlLocal(`begin;
delete from private.coach_badge_awards where athlete_id in (select id from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
delete from private.coach_badge_templates where coach_id in (select id from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
delete from public.audit_logs where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.system_notifications where recipient_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.user_preferences where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
delete from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.users_master where id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from auth.users where email like 'f0-${TAG}-%';
commit;`, { single: false, tuples: true });
    const after = JSON.parse(one(SNAPSHOT_SQL));
    const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
    check('CLEAN', 'limpieza: base del laboratorio idéntica a la instantánea inicial (todas las tablas, auth y storage)',
      r.status === 0 && diffs.length === 0, diffs.join(', ') || (r.status === 0 ? '' : String(r.stderr).slice(0, 300)));
  }
  check('PROD', REVIEW ? 'ninguna petición a producción' : 'ninguna petición a producción ni a revisión', forbidden === 0, `${forbidden}`);
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  const file = resolve(OUT, `f74-badges-${REVIEW ? 'review-' : ''}${RUN}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F7.4.A · insignias en el navegador: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${file}`);
  process.exit(report.pass ? 0 : 1);
}
