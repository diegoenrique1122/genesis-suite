// Barrido de interfaz, accesibilidad básica y rendimiento sobre el paquete SERVIDO por Cloudflare. Nunca escribe en producción.
//   GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev GENESIS_APP_COMMIT=<sha> \
//     node tools/review/with-review-keys.mjs tools/review/ui-sweep-browser.mjs [--production-public https://genesis-os.diegoenrique1122.workers.dev]
// Revisión (cuentas QA propias, limpieza en `finally`): Super Admin, coach Élite (ES), atleta Élite (EN) con VOLUMEN sintético
// (60 sesiones de Trainer Pro creadas a partir de una real del RPC y 180 días de telemetría) y atleta Evolución (ES).
// Por ruta y tamaño (escritorio 1280×900 y móvil 390×844) mide, sin umbrales universales:
//   desbordamiento horizontal; controles visibles sin nombre accesible; códigos internos, JSON, «undefined»/«NaN» y caracteres
//   corruptos en el texto visible (texto crudo, sin text-transform); mezcla de idioma; contraste WCAG del texto sobre fondo
//   sólido; foco visible en los primeros 12 elementos tabulables; errores de consola; peticiones a Supabase, duplicadas y
//   bytes transferidos; tiempos de navegación y LCP.
// --production-public: SOLO pantallas públicas (acceso y registro) del dominio oficial, con TODAS las llamadas a Supabase
// respondidas localmente (ninguna llega al proyecto de producción) y sin iniciar sesión.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { assertServedCandidate, servedApp } from './served-app.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const SERVED = servedApp();
if (!SERVED) throw new Error('ui-sweep-browser solo funciona con GENESIS_APP_URL (paquete servido por Cloudflare).');
const APP = SERVED.origin;
const REPO = resolve(import.meta.dirname, '../..');
const OUT = resolve(REPO, '.lab/acceptance/ui-sweep');
mkdirSync(OUT, { recursive: true });
const pi = process.argv.indexOf('--production-public');
const PROD_PUBLIC = pi >= 0 ? process.argv[pi + 1] : null;
if (PROD_PUBLIC && new URL(PROD_PUBLIC).hostname !== 'genesis-os.diegoenrique1122.workers.dev') throw new Error('--production-public solo admite el dominio oficial');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `uis${randomBytes(3).toString('hex')}`;
const DAY = 86400000;
const TZ = 'America/Bogota';
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
const password = `${randomBytes(24).toString('base64url')}A9!`;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
const SECRETS = [publicKey, adminKey, password];
const redact = (value) => {
  let text = String(value);
  for (const s of SECRETS) text = text.split(s).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
};
const log = (...p) => process.stdout.write(`${redact(p.join(' '))}\n`);
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label, locale = 'es') {
  const email = `qa-uis-${label}-${RUN}@example.com`;
  const fullName = `QA UI ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: locale }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, publicKey, OPTS);
  checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`);
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  return { id: user.id, email, client, profileId, fullName, label, locale };
}
const ROUTINE = [1, 2, 3].map((day) => ({ day, title: `UI Día ${day}`, exercises: [
  { name: 'Sentadilla', muscle: 'Pierna', sets: 3, reps: '8', rir: 2, restSets: '90s' },
  { name: 'Press de Banca', muscle: 'Pecho', sets: 3, reps: '8', rir: 2, restSets: '90s' },
  { name: 'Remo con Barra', muscle: 'Espalda', sets: 3, reps: '10', rir: 2, restSets: '90s' },
] }));
async function athlete(c, plan, label, locale) {
  const a = await actor('ATHLETE', label, locale);
  checked(await admin.from('athletes_profile').update({ coach_id: c.profileId, b2c_plan: plan, full_name: a.fullName, age: 31, weight: 78, height: 179, gender: 'Masculino', goal: 'MUSCLE_GAIN', is_onboarded: true, legal_accepted: true, routine_status: 'APPROVED', training_plan: ROUTINE }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  a.programId = checked(await admin.from('athlete_programs').insert({ athlete_id: a.profileId, coach_id: c.profileId, package_tier: plan, service_focus: 'BOTH', status: 'ACTIVE', duration_value: 200, duration_unit: 'DAY', starts_at: new Date(Date.now() - 190 * DAY).toISOString(), ends_at: new Date(Date.now() + 10 * DAY).toISOString() }).select('id').single(), `programa ${label}`).id;
  return a;
}

async function cleanup() {
  const users = created.users;
  const report = {};
  if (users.length) {
    checked(await admin.from('chat_messages').delete().in('sender_id', users), 'chat');
    checked(await admin.from('chat_messages').delete().in('recipient_id', users), 'chat');
    checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos');
    checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit');
  }
  if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos recurso');
  for (const id of [...users].reverse()) { const { error } = await admin.auth.admin.deleteUser(id); if (error) log('borrado QA falló:', error.message); }
  const countOf = async (table, column, values) => {
    if (!values.length) return 0;
    const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values);
    if (error) throw new Error(`contar ${table}: ${error.message}`);
    return count;
  };
  report.authUsers = 0;
  for (const id of users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) report.authUsers += 1; }
  report.usersMaster = await countOf('users_master', 'id', users);
  report.profiles = (await countOf('athletes_profile', 'id', created.athleteProfiles)) + (await countOf('coaches_profile', 'id', created.coachProfiles));
  report.sessions = await countOf('athlete_training_sessions', 'athlete_id', created.athleteProfiles);
  report.metrics = await countOf('athlete_daily_metrics', 'athlete_id', created.athleteProfiles);
  report.programs = await countOf('athlete_programs', 'athlete_id', created.athleteProfiles);
  report.notifications = (await countOf('system_notifications', 'recipient_id', users)) + (await countOf('system_notifications', 'resource_id', created.athleteProfiles));
  return report;
}

// ---------- medición en la página ----------
const AUDIT = () => {
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  const nameOf = (el) => {
    const by = el.getAttribute('aria-labelledby');
    const labelled = by ? by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
    const labels = el.labels ? [...el.labels].map((l) => l.textContent).join(' ') : '';
    const imgAlt = [...el.querySelectorAll('img[alt],svg[aria-label]')].map((i) => i.getAttribute('alt') || i.getAttribute('aria-label')).join(' ');
    return [el.getAttribute('aria-label'), labelled, labels, el.getAttribute('title'), el.textContent, imgAlt, el.getAttribute('placeholder'), el.getAttribute('value') && el.type === 'submit' ? el.value : ''].filter(Boolean).join(' ').trim();
  };
  const describe = (el) => `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.split(/\s+/).slice(0, 2).join('.')}` : ''}`;
  const unnamed = [...document.querySelectorAll('button,a[href],[role="button"],input:not([type="hidden"]),select,textarea')].filter(visible).filter((el) => !nameOf(el)).map(describe);
  // Texto crudo visible (sin text-transform) nodo a nodo.
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (!t || !n.parentElement || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(n.parentElement.tagName) || !visible(n.parentElement)) continue;
    texts.push({ t, el: n.parentElement });
  }
  const all = texts.map((x) => x.t);
  const grab = (re) => [...new Set(all.filter((t) => re.test(t)).map((t) => t.slice(0, 90)))].slice(0, 8);
  const codes = grab(/\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b|\b(IGNICION|EVOLUCION|ELITE|FAT_LOSS|MUSCLE_GAIN|MAINTENANCE|RECOMPOSITION|PENDING|ACTIVE|SUSPENDED|EXPIRED|APPROVED|DRAFT|REVIEW_REQUIRED|WEEK|MONTH|YEAR|TRAINING|NUTRITION|BOTH)\b/);
  const broken = grab(/Ã[\u0080-\u00BF¡-¿]|Â[\u0080-\u00BF ¡-¿]|\uFFFD|\\u00[0-9a-fA-F]{2}/);
  const junk = grab(/\bundefined\b|\bNaN\b|\[object Object\]|^null$|\{\s*"[a-z_]+"\s*:/);
  // Contraste sobre fondo sólido (se omiten fondos con imagen o degradado).
  const rgb = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage && s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c && c.a > 0.95) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  const lowContrast = [];
  let measured = 0;
  const seenEl = new Set();
  for (const { t, el } of texts) {
    if (seenEl.has(el) || t.length < 2) continue;
    seenEl.add(el);
    const s = getComputedStyle(el);
    const fg = rgb(s.color); const bg = bgOf(el);
    if (!fg || !bg || fg.a < 0.95 || el.closest('button:disabled,[aria-disabled="true"],input:disabled')) continue;
    measured += 1;
    const L1 = lum(fg); const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize); const bold = Number(s.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio < need) lowContrast.push({ t: t.slice(0, 40), ratio: Math.round(ratio * 100) / 100, size, below3: ratio < 3 });
  }
  return {
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    unnamed: [...new Set(unnamed)].slice(0, 10), unnamedCount: unnamed.length,
    codes, broken, junk, words: all.join(' \u2022 ').slice(0, 20000),
    contrast: { measured, below: lowContrast.length, below3: lowContrast.filter((x) => x.below3).length, samples: lowContrast.sort((a, b) => a.ratio - b.ratio).slice(0, 5) },
  };
};
const PERF = () => {
  const nav = performance.getEntriesByType('navigation')[0];
  const res = performance.getEntriesByType('resource');
  const lcp = performance.getEntriesByType('largest-contentful-paint').pop();
  return {
    dcl: Math.round(nav?.domContentLoadedEventEnd ?? 0), load: Math.round(nav?.loadEventEnd ?? 0), lcp: Math.round(lcp?.startTime ?? 0),
    transfer: Math.round((nav?.transferSize ?? 0) + res.reduce((s, r) => s + (r.transferSize || 0), 0)),
    js: Math.round(res.filter((r) => /\.js(\?|$)/.test(r.name)).reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), 0)),
    jsFiles: res.filter((r) => /\.js(\?|$)/.test(r.name)).length,
  };
};
const ES_IN_EN = /\b(Guardar|Cancelar|Entrenamiento|Nutrición|Semana|Hoy|Atleta|Cerrar sesión|Enviar|Comidas?|Cargando|Volver|Ajustes|Historial|Disciplina|Avisos)\b/;
const EN_IN_ES = /\b(Save|Cancel|Week|Today|Send|Meals?|Loading|Back|Settings|History|Notifications|Sign out)\b/;

async function focusAudit(page) {
  await page.evaluate(() => document.activeElement?.blur?.());
  const out = { tabbed: 0, noIndicator: [] };
  {
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        const indicator = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
        return { indicator, what: `${el.tagName.toLowerCase()}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}` };
      });
      if (!r) continue;
      out.tabbed += 1;
      if (!r.indicator) out.noIndicator.push(r.what);
    }
  }
  return out;
}

const rows = [];
async function sweep(browser, { label, who, routes, viewport, locale, prodPublic = false }) {
  const context = await browser.newContext({ locale: locale === 'en' ? 'en-US' : 'es-ES', viewport, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  let forbidden = 0;
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF) || (prodPublic && url.hostname.endsWith('.supabase.co'))) {
      if (url.hostname.includes(FORBIDDEN_REF) && !prodPublic) forbidden += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    if (url.host === new URL(prodPublic ? PROD_PUBLIC : APP).host || url.hostname === `${REF}.supabase.co`) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const requests = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(redact(m.text()).slice(0, 160)); });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${redact(e.message).slice(0, 160)}`));
  page.on('request', (r) => { if (r.url().includes('.supabase.co/')) requests.push(`${r.method()} ${r.url().replace(/[?&]apikey=[^&]+/, '')}${r.postData() ? ` ${r.postData().slice(0, 200)}` : ''}`); });
  const base = prodPublic ? PROD_PUBLIC : APP;
  if (who) {
    await page.goto(`${base}/`);
    await page.locator('input[type="email"]').first().fill(who.email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  }
  for (const route of routes) {
    consoleErrors.length = 0; requests.length = 0;
    const t0 = Date.now();
    await page.goto(`${base}${route}`, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    const settled = Date.now() - t0;
    await page.waitForTimeout(1200);
    const audit = await page.evaluate(AUDIT);
    const perf = await page.evaluate(PERF);
    const focus = await focusAudit(page);
    const counts = requests.reduce((m, r) => m.set(r, (m.get(r) ?? 0) + 1), new Map());
    const dupes = [...counts.entries()].filter(([, n]) => n > 1).map(([r, n]) => `${n}× ${r.replace(/https:\/\/[a-z]+\.supabase\.co/, '').slice(0, 140)}`);
    const mixRe = locale === 'en' ? ES_IN_EN : EN_IN_ES;
    const mixed = [...new Set((audit.words.match(new RegExp(mixRe.source, 'g')) ?? []))].slice(0, 8);
    const shot = `${label}-${route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root'}-${viewport.width}.png`.replace(/[0-9a-f]{8}_[0-9a-f]{4}_[0-9a-f]{4}_[0-9a-f]{4}_[0-9a-f]{12}/gi, 'id');
    await page.screenshot({ path: resolve(OUT, shot), fullPage: false });
    const row = {
      label, route: redact(route), viewport: `${viewport.width}x${viewport.height}`, locale, landed: redact(new URL(page.url()).pathname),
      overflow: audit.overflow, unnamed: audit.unnamedCount, unnamedSamples: audit.unnamed, codes: audit.codes, broken: audit.broken, junk: audit.junk, mixed,
      contrast: audit.contrast, focus, consoleErrors: [...new Set(consoleErrors)].slice(0, 5), supabaseRequests: requests.length, duplicates: dupes.slice(0, 6),
      perf: { ...perf, settled }, forbidden, shot,
    };
    rows.push(row);
    log(`${label} ${row.route} ${row.viewport} → ${row.landed} | desborde ${row.overflow}px | sin nombre ${row.unnamed} | códigos ${row.codes.length} | corruptos ${row.broken.length} | basura ${row.junk.length} | mezcla ${mixed.length} | contraste <4.5:${audit.contrast.below}/${audit.contrast.measured} (<3:${audit.contrast.below3}) | foco sin indicador ${focus.noIndicator.length}/${focus.tabbed} | consola ${row.consoleErrors.length} | supabase ${requests.length} (dup ${dupes.length}) | ${Math.round(perf.transfer / 1024)} KB, JS ${Math.round(perf.js / 1024)} KB/${perf.jsFiles} · DCL ${perf.dcl} · LCP ${perf.lcp} · estable ${settled} ms`);
  }
  await context.close();
}

let browser; let fatal = null;
try {
  const bundle = await assertServedCandidate(SERVED);
  log(`paquete servido: ${bundle.commit} (esperado ${bundle.expectedCommit}) apto=${bundle.commitOk}`);
  if (!bundle.commitOk) throw new Error('paquete servido distinto del esperado');
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  if (PROD_PUBLIC) {
    const prodInfo = await (await fetch(`${PROD_PUBLIC}/version.json`, { cache: 'no-store' })).json();
    log(`producción pública: ${prodInfo.target} ${prodInfo.commit} (sin sesión; Supabase respondido localmente)`);
    for (const [viewport, locale] of [[{ width: 1280, height: 900 }, 'es'], [{ width: 390, height: 844 }, 'es'], [{ width: 390, height: 844 }, 'en']]) {
      await sweep(browser, { label: `prod-publico-${locale}`, who: null, routes: ['/', '/register/athlete', '/register/coach'], viewport, locale, prodPublic: true });
    }
  }

  const sa = await actor('COACH', 'sa', 'es');
  checked(await admin.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', sa.id).select('id').single(), 'super admin');
  const cel = await actor('COACH', 'cel', 'es');
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('id', cel.profileId).select('id').single(), 'plan cel');
  const ael = await athlete(cel, 'ELITE', 'ael', 'en');
  const aev = await athlete(cel, 'EVOLUCION', 'aev', 'es');

  // Volumen: una sesión REAL por el RPC del atleta y 59 copias con fechas pasadas (mismo formato); 180 días de telemetría.
  const perfData = { schema_version: 1, weight_unit: 'KG', exercises: [0, 1, 2].map((i) => ({ exercise_index: i, sets: [1, 2, 3].map((n) => ({ set_number: n, weight: 60 + i * 10, reps: 8, rir: 2 })) })) };
  checked(await ael.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: TZ, p_performance_data: perfData }), 'sesión real');
  const real = checked(await admin.from('athlete_training_sessions').select('*').eq('athlete_id', ael.profileId).single(), 'leer sesión');
  const clones = [];
  for (let k = 1; clones.length < 59; k += 1) {
    if (k % 7 === 3 || k % 7 === 6) continue;
    const when = new Date(Date.now() - k * DAY);
    const copy = { ...real };
    delete copy.id;
    for (const key of ['created_at', 'updated_at']) delete copy[key];
    copy.local_date = when.toISOString().slice(0, 10);
    copy.completed_at = when.toISOString();
    copy.routine_day = (k % 3) + 1;
    if (copy.client_request_id !== undefined) copy.client_request_id = null;
    if (copy.idempotency_key !== undefined) copy.idempotency_key = `${RUN}-${k}`;
    clones.push(copy);
  }
  const ins = await admin.from('athlete_training_sessions').insert(clones);
  const metrics = Array.from({ length: 180 }, (_, k) => ({ athlete_id: ael.profileId, date: new Date(Date.now() - (k + 1) * DAY).toISOString().slice(0, 10), steps: 6000 + (k % 9) * 700, sleep_hours: 6 + (k % 5) * 0.4, hrv: 45 + (k % 11), rhr: 58 + (k % 6) }));
  const insM = await admin.from('athlete_daily_metrics').insert(metrics);
  log(`volumen sembrado: sesiones ${ins.error ? `ERROR ${ins.error.message}` : 'ok'} · telemetría ${insM.error ? `ERROR ${insM.error.message}` : '180 días'}`);
  const { count: sessionsCount } = await admin.from('athlete_training_sessions').select('id', { count: 'exact', head: true }).eq('athlete_id', ael.profileId);
  log(`  sesiones del atleta con volumen: ${sessionsCount}`);

  const coachRoutes = ['/coach', '/coach/notifications', '/coach/settings', ...['overview', 'training', 'nutrition', 'discipline', 'gallery', 'history'].map((t) => `/coach/client/${ael.profileId}?tab=${t}`), '/chat'];
  const athleteRoutes = ['/client', '/client/entrenamiento', '/client/arquitecto', '/client/disciplina', '/chat'];
  await sweep(browser, { label: 'coach-elite-es', who: cel, routes: coachRoutes, viewport: { width: 1280, height: 900 }, locale: 'es' });
  await sweep(browser, { label: 'coach-elite-es', who: cel, routes: coachRoutes, viewport: { width: 390, height: 844 }, locale: 'es' });
  await sweep(browser, { label: 'atleta-elite-en', who: ael, routes: athleteRoutes, viewport: { width: 390, height: 844 }, locale: 'en' });
  await sweep(browser, { label: 'atleta-elite-en', who: ael, routes: athleteRoutes, viewport: { width: 1280, height: 900 }, locale: 'en' });
  await sweep(browser, { label: 'atleta-evo-es', who: aev, routes: athleteRoutes.slice(0, 4), viewport: { width: 390, height: 844 }, locale: 'es' });
  await sweep(browser, { label: 'superadmin-es', who: sa, routes: ['/super-admin'], viewport: { width: 1280, height: 900 }, locale: 'es' });
  await sweep(browser, { label: 'superadmin-es', who: sa, routes: ['/super-admin'], viewport: { width: 390, height: 844 }, locale: 'es' });
} catch (error) {
  fatal = redact(error?.stack || error?.message || error).slice(0, 800);
  log('ERROR:', fatal);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  let report = null;
  try { report = await cleanup(); } catch (error) { log('limpieza con error:', redact(error.message)); }
  const left = report ? Object.entries(report).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`) : ['desconocido'];
  writeFileSync(resolve(OUT, `ui-sweep-${RUN}.json`), JSON.stringify({ run: RUN, served: APP, rows, cleanup: report }, null, 2));
  log(`\nBARRIDO ${RUN}: ${rows.length} pantallas medidas${fatal ? ' · con error fatal' : ''} · limpieza: ${left.length ? left.join(' ') : 'sin restos'}`);
  log(`detalle: .lab/acceptance/ui-sweep/ui-sweep-${RUN}.json`);
  process.exitCode = fatal || left.length ? 1 : 0;
}
