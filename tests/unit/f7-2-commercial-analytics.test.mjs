// F7.2 de diciembre · Embudos y cohortes: estado en la URL, validación de parámetros antes de enviarlos, modelos de
// presentación (estados, denominadores, escalones), CSV de agregados (inyección de fórmulas, comillas, separadores y saltos de
// línea), enlaces autorizados del detalle, paleta Cmd+K y contraste AA del mapa de calor en todos los preajustes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CA_HEAT_MIX, CA_URL_KEYS, CSV_COLUMNS, aggregatePayload, cohortStartMonth, analyticsCsv, analyticsErrorCode, analyticsStateFromParams, analyticsText, cacheKey,
  cohortCell, cohortRows, columnLabel, coverageRows, csvCell, csvFileName, detailLinks, detailPayload, formatDelta, formatMonth,
  formatRate, funnelRows, heatLevel, nextAnalyticsParams, pageCount, rateDelta, withoutAnalyticsParams,
} from '../../src/utils/commercialAnalytics.js';
import { createAnalyticsCache, fetchCommercialAnalytics } from '../../src/services/commercialAnalyticsService.js';
import { ADMIN_VIEWS, ANALYTICS_URL_KEYS, COACH_VIEWS, nextViewParams, viewFromParam } from '../../src/utils/commandCenterViews.js';
import { buildAdminPaletteItems, buildCoachPaletteItems, paletteDefaults, searchPalette } from '../../src/utils/commandPalette.js';
import { buildSemanticTokens, contrastRatio, mixHex } from '../../src/utils/themeTokens.js';

const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// ------------------------------------------------------------------------------------------------ URL
test('estado en la URL: valores por defecto, desconocidos y plan solo para Super Admin', () => {
  assert.deepEqual(analyticsStateFromParams(new URLSearchParams(''), 'COACH'), { tab: 'FUNNEL', range: '90', measure: 'ACTIVITY', plan: 'ALL' });
  assert.deepEqual(analyticsStateFromParams(new URLSearchParams('ca=cohort&range=all&measure=vigency&plan=elite'), 'ADMIN'),
    { tab: 'COHORT', range: 'ALL', measure: 'VIGENCY', plan: 'ELITE' });
  assert.deepEqual(analyticsStateFromParams(new URLSearchParams('ca=constructor&range=365&measure=__proto__&plan=elite'), 'COACH'),
    { tab: 'FUNNEL', range: '90', measure: 'ACTIVITY', plan: 'ALL' });
  assert.equal(analyticsStateFromParams(new URLSearchParams('range=ALL'), 'COACH').range, '90', 'el slug es en minúsculas');
  assert.equal(nextAnalyticsParams('view=analytics', { tab: 'COHORT', range: '180' }).toString(), 'view=analytics&ca=cohort&range=180');
  assert.equal(nextAnalyticsParams('view=analytics&ca=cohort&range=180&x=1', { tab: 'FUNNEL', range: '90' }).toString(), 'view=analytics&x=1');
  assert.equal(nextAnalyticsParams('view=analytics', { plan: 'EVOLUCION' }, 'COACH').toString(), 'view=analytics', 'el coach no filtra por plan');
  assert.equal(nextAnalyticsParams('view=analytics', { plan: 'EVOLUCION', measure: 'CONTINUITY' }, 'ADMIN').toString(),
    'view=analytics&measure=continuity&plan=evolucion');
  assert.equal(withoutAnalyticsParams(new URLSearchParams('view=analytics&ca=cohort&range=30&measure=vigency&plan=elite&y=2')).toString(), 'view=analytics&y=2');
});

test('vistas del Command Center: «analytics» existe y sus filtros solo viven en su vista', () => {
  assert.equal(viewFromParam(COACH_VIEWS, 'analytics'), 'ANALYTICS');
  assert.equal(viewFromParam(ADMIN_VIEWS, 'analytics'), 'ANALYTICS');
  assert.equal(nextViewParams('', COACH_VIEWS, 'ANALYTICS').toString(), 'view=analytics');
  assert.equal(nextViewParams('view=analytics&ca=cohort&range=30', COACH_VIEWS, 'ANALYTICS').toString(), 'view=analytics&ca=cohort&range=30');
  assert.equal(nextViewParams('view=analytics&ca=cohort&range=30&measure=vigency&x=1', COACH_VIEWS, 'TODAY').toString(), 'view=today&x=1');
  assert.equal(nextViewParams('view=analytics&ca=cohort&plan=elite', ADMIN_VIEWS, 'DASHBOARD').toString(), '');
  // F7.1 intacto: layout solo en «Hoy».
  assert.equal(nextViewParams('view=today&layout=board', COACH_VIEWS, 'ANALYTICS').toString(), 'view=analytics');
});

test('carga perezosa: el Command Center no importa el módulo del panel (solo el fragmento perezoso lo trae)', () => {
  // Medido en la compilación: si commandCenterViews importa utils/commercialAnalytics.js, el fragmento compartido del
  // Command Center pasa de ~0,8 KB a ~27 KB y el coach lo descarga aunque nunca abra la analítica.
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  for (const file of ['src/utils/commandCenterViews.js', 'src/utils/commandPalette.js', 'src/pages/CoachDashboard.jsx', 'src/pages/SuperAdminDashboard.jsx']) {
    const staticImports = read(file).split(/\r?\n/).filter((line) => /^\s*import\s/.test(line));
    assert.ok(!staticImports.some((line) => /commercialAnalytics|CommercialAnalyticsPanel/.test(line)), `${file} importa el módulo de la analítica`);
  }
  for (const file of ['src/pages/CoachDashboard.jsx', 'src/pages/SuperAdminDashboard.jsx']) {
    assert.match(read(file), /lazy\(\(\) => import\('\.\.\/components\/CommercialAnalyticsPanel'\)\)/, `${file} sin import perezoso`);
  }
  assert.deepEqual([...ANALYTICS_URL_KEYS], ['ca', 'range', 'measure', 'plan']);
  assert.equal(CA_URL_KEYS, ANALYTICS_URL_KEYS);
});

// ------------------------------------------------------------------------------------------------ parámetros
test('payload del agregado: se valida antes de enviarlo', () => {
  assert.deepEqual(aggregatePayload({ scope: 'COACH', tab: 'FUNNEL', range: '90', zone: 'America/Mexico_City' }),
    { action: 'FUNNEL', payload: { range: '90', zone: 'America/Mexico_City' } });
  assert.deepEqual(aggregatePayload({ scope: 'COACH', tab: 'COHORT', range: 'ALL', plan: 'ELITE' }), { action: 'COHORT', payload: { range: 'ALL' } },
    'el coach nunca envía plan');
  assert.deepEqual(aggregatePayload({ scope: 'ADMIN', tab: 'FUNNEL', range: '30', plan: 'EVOLUCION' }), { action: 'FUNNEL', payload: { range: '30', plan: 'EVOLUCION' } });
  assert.deepEqual(aggregatePayload({ scope: 'ADMIN', tab: 'FUNNEL', range: '30', plan: 'ALL' }), { action: 'FUNNEL', payload: { range: '30' } });
  for (const bad of [
    { scope: 'ATHLETE', tab: 'FUNNEL', range: '90' },
    { scope: 'COACH', tab: 'DETAIL', range: '90' },
    { scope: 'COACH', tab: 'FUNNEL', range: '365' },
    { scope: 'COACH', tab: 'FUNNEL', range: 90 },
    { scope: 'COACH', tab: 'FUNNEL', range: '90', zone: "UTC'; drop" },
    { scope: 'COACH', tab: 'FUNNEL', range: '90', zone: '../etc' },
    { scope: 'ADMIN', tab: 'FUNNEL', range: '90', plan: 'PRO' },
  ]) assert.throws(() => aggregatePayload(bad), /GENESIS_ANALYTICS_CLIENT_/, JSON.stringify(bad));
});

test('payload del detalle: etapa por rol, estado, mes, columna, medida y página acotada', () => {
  const coach = { tab: 'FUNNEL', range: '90', zone: 'UTC' };
  assert.deepEqual(detailPayload({ scope: 'COACH', base: coach, stage: 'S10', status: 'FUTURE', page: 2 }),
    { action: 'DETAIL', payload: { range: '90', zone: 'UTC', view: 'FUNNEL', stage: 'S10', status: 'FUTURE', page: '2' } });
  assert.throws(() => detailPayload({ scope: 'COACH', base: coach, stage: 'LICENSE' }), /STAGE/);
  assert.throws(() => detailPayload({ scope: 'ADMIN', base: coach, stage: 'S4' }), /STAGE/);
  assert.throws(() => detailPayload({ scope: 'COACH', base: coach, stage: 'S4', status: 'ALL' }), /STATUS/);
  for (const page of [-1, 401, 1.5, '1']) assert.throws(() => detailPayload({ scope: 'COACH', base: coach, stage: 'S4', page }), /PAGE/);
  const cohort = { tab: 'COHORT', range: 'ALL', zone: null };
  assert.deepEqual(detailPayload({ scope: 'COACH', base: cohort, month: '2026-11', column: 'S4', measure: 'VIGENCY' }),
    { action: 'DETAIL', payload: { range: 'ALL', view: 'COHORT', month: '2026-11', column: 'S4', measure: 'VIGENCY', page: '0' } });
  assert.deepEqual(detailPayload({ scope: 'ADMIN', base: { ...cohort, plan: 'ELITE' }, month: '2026-01', column: 'M6', measure: 'CONTINUITY' }).payload,
    { range: 'ALL', plan: 'ELITE', view: 'COHORT', month: '2026-01', column: 'M6', measure: 'CONTINUITY', page: '0' });
  assert.throws(() => detailPayload({ scope: 'COACH', base: cohort, month: '2026-13', column: 'S4', measure: 'ACTIVITY' }), /MONTH/);
  assert.throws(() => detailPayload({ scope: 'COACH', base: cohort, month: '2026-11', column: 'S3', measure: 'ACTIVITY' }), /COLUMN/);
  assert.throws(() => detailPayload({ scope: 'COACH', base: cohort, month: '2026-11', column: 'M1', measure: 'ACTIVITY' }), /COLUMN/);
  assert.throws(() => detailPayload({ scope: 'ADMIN', base: cohort, month: '2026-11', column: 'M7', measure: 'ACTIVITY' }), /COLUMN/);
  assert.throws(() => detailPayload({ scope: 'ADMIN', base: cohort, month: '2026-11', column: 'M1', measure: 'RETENTION' }), /MEASURE/);
});

test('caché por acción y payload, lecturas en curso compartidas y errores del servidor', async () => {
  assert.equal(cacheKey('FUNNEL', { range: '90', zone: 'UTC' }), cacheKey('FUNNEL', { zone: 'UTC', range: '90' }));
  assert.notEqual(cacheKey('FUNNEL', { range: '90' }), cacheKey('COHORT', { range: '90' }));
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push([name, args]); return { data: { ok: calls.length }, error: null }; } };
  const cache = createAnalyticsCache((request) => fetchCommercialAnalytics(client, request), { limit: 2 });
  const a = { action: 'FUNNEL', payload: { range: '90' } };
  const [first, second] = await Promise.all([cache.load(a), cache.load(a)]);
  assert.deepEqual(first.data, { ok: 1 });
  assert.equal(second.data.ok, 1);
  assert.deepEqual(calls, [['genesis_commercial_analytics', { p_action: 'FUNNEL', p_payload: { range: '90' } }]]);
  assert.equal((await cache.load(a)).cached, true);
  assert.equal((await cache.load(a, { force: true })).data.ok, 2);
  await cache.load({ action: 'COHORT', payload: { range: '90' } });
  await cache.load({ action: 'COHORT', payload: { range: '30' } });
  assert.equal(cache.peek(a), null, 'la caché está acotada');
  const failing = createAnalyticsCache(async () => ({ error: { message: 'GENESIS_ANALYTICS_PLAN_REQUIRED' } }));
  assert.equal((await failing.load(a)).error.message, 'GENESIS_ANALYTICS_PLAN_REQUIRED');
  assert.equal(failing.peek(a), null, 'un error no se guarda');
  assert.equal(analyticsErrorCode({ message: 'GENESIS_ANALYTICS_PLAN_REQUIRED' }), 'GENESIS_ANALYTICS_PLAN_REQUIRED');
  assert.equal(analyticsErrorCode({ message: 'x', details: 'GENESIS_ANALYTICS_RANGE_INVALID' }), 'INVALID');
  assert.equal(analyticsErrorCode({ code: 'PGRST202', message: 'Could not find the function' }), 'UNAVAILABLE');
  assert.equal(analyticsErrorCode(new Error('network')), 'ERROR');
});

// ------------------------------------------------------------------------------------------------ formato y modelos
test('tasas: «Sin datos» sin denominador; 0 % solo medido; diferencias en puntos', () => {
  assert.equal(formatRate(null, 'es'), 'Sin datos');
  assert.equal(formatRate(undefined, 'en'), 'No data');
  assert.equal(formatRate(0, 'es'), '0 %');
  assert.equal(formatRate(12.5, 'es'), '12,5 %');
  assert.equal(formatRate(12.5, 'en'), '12.5 %');
  assert.equal(rateDelta(50, null), null);
  assert.equal(rateDelta(50, 42.3), 7.7);
  assert.equal(formatDelta(rateDelta(40, 50), 'es'), '−10 pp');
  assert.equal(formatDelta(0, 'en'), '±0 pp');
  assert.equal(formatDelta(null, 'es'), 'Sin datos');
  assert.equal(formatMonth('2026-11', 'en'), 'Nov 2026');
  assert.equal(columnLabel('S4', 'en'), 'W4');
  assert.equal(columnLabel('S4', 'es'), 'S4');
  assert.equal(columnLabel('M2', 'en'), 'M2');
  // Mes de inicio de las cohortes incluidas: en la zona pedida (1 sept 03:00 UTC aún es agosto en Ciudad de México).
  assert.equal(cohortStartMonth('2026-12-07T18:00:00Z', '90', 'UTC'), '2026-09');
  assert.equal(cohortStartMonth('2026-11-30T03:00:00Z', '90', 'America/Mexico_City'), '2026-08');
  assert.equal(cohortStartMonth('2026-11-30T03:00:00Z', '90', 'UTC'), '2026-09');
  assert.equal(cohortStartMonth('2026-12-07T18:00:00Z', 'ALL', 'UTC'), null);
  assert.equal(cohortStartMonth(null, '90'), null);
  assert.equal(pageCount(0, 25), 1);
  assert.equal(pageCount(51, 25), 3);
});

const FUNNEL = {
  scope: 'COACH', view: 'FUNNEL', rulesVersion: 'f72-commercial-1', range: '90', zone: 'America/Mexico_City',
  cut: '2026-12-07T18:00:00+00:00', window: { from: '2026-09-08T18:00:00+00:00', to: '2026-12-07T18:00:00+00:00' },
  population: { portfolio: 30, entries: 10, omittedAttribution: 1 },
  stages: [
    { id: 'ENTRY', count: 10, eligible: 10, future: 0, unknown: 0, rateGlobal: null, rateStep: null },
    { id: 'PROGRAM', count: 8, eligible: 10, future: 0, unknown: 0, rateGlobal: 80, rateStep: 80 },
    { id: 'PLAN', count: 6, eligible: 8, future: 0, unknown: 0, rateGlobal: 60, rateStep: 75 },
    { id: 'S4', count: 3, eligible: 4, future: 2, unknown: 0, rateGlobal: null, rateStep: 75 },
    { id: 'S8', count: 0, eligible: 0, future: 3, unknown: 0, rateGlobal: null, rateStep: null },
    { id: 'S10', count: 0, eligible: 0, future: 0, unknown: 0, rateGlobal: null, rateStep: null },
  ],
  indicators: {
    renewal: { eligible: 2, renewed: 1, future: 5, gapOverDays: 1, gapDays: 14, rate: 50 },
    survey: { eligible: 6, completed: 3, rate: 50 },
    invitations: { issued: 4, resolved: 0, accepted: 0, pending: 4, rate: null },
    activity: [{ id: 'S4', week: 3, eligible: 4, observable: 3, active: 2, uncovered: 1, future: 2, outOfForce: 0, state: 'MEASURED', rate: 66.7 }],
  },
  comparison: { available: true, window: { from: '2026-06-10T18:00:00+00:00', to: '2026-09-08T18:00:00+00:00' }, cut: '2026-09-08T18:00:00+00:00',
    stages: [{ id: 'ENTRY', count: 9 }, { id: 'PROGRAM', count: 6, rateStep: 66.7 }, { id: 'PLAN', count: 6, rateStep: 100 },
      { id: 'S4', count: 2, eligible: 5, rateStep: 40 }, { id: 'S8', count: 1, eligible: 2, rateStep: 50 }, { id: 'S10', count: 0, eligible: 0, rateStep: null }] },
  coverage: { programs: '2026-06-01T00:00:00+00:00', sessions: '2026-06-02T00:00:00+00:00', nutritionApprovals: null, discipline: null,
    surveys: null, invitations: '2026-11-30T00:00:00+00:00', licenseEvents: '2026-09-02T00:00:00+00:00' },
};

test('embudo: barras proporcionales a la entrada, tasas del servidor y comparación por etapa', () => {
  const rows = funnelRows(FUNNEL);
  assert.deepEqual(rows.map((r) => r.share), [100, 80, 60, 30, 0, 0]);
  assert.equal(rows[3].future, 2);
  assert.equal(rows[3].rateGlobal, null, 'oculta con casos futuros');
  assert.equal(rows[1].delta, 13.3);
  assert.equal(rows[0].delta, null, 'la entrada no compara tasas');
  assert.equal(rows[5].delta, null);
  const hidden = funnelRows({ ...FUNNEL, comparison: { available: false, reason: 'SAMPLE' } });
  assert.ok(hidden.every((r) => r.previous === null && r.delta === null));
  assert.deepEqual(funnelRows({ stages: [{ id: 'ENTRY', count: 0 }] }).map((r) => r.share), [0]);
  assert.deepEqual(funnelRows(null), []);
});

const COHORT = {
  scope: 'COACH', view: 'COHORT', rulesVersion: 'f72-commercial-1', range: 'ALL', zone: 'UTC', cut: '2026-12-07T18:00:00+00:00',
  columns: ['S0', 'S4'],
  cohorts: [{
    month: '2026-11', units: 7, cells: {
      S0: {
        activity: { state: 'MEASURED', eligible: 7, observable: 6, active: 3, uncovered: 1, outOfForce: 0, future: 0, rate: 50 },
        vigency: { state: 'MEASURED', eligible: 7, known: 4, vigent: 4, unknown: 3, future: 0, rate: 100 },
        continuity: { state: 'NO_EVIDENCE', eligible: 7, known: 0, continuous: 0, unknown: 7, future: 0, rate: null },
      },
      S4: {
        activity: { state: 'FUTURE', eligible: 0, observable: 0, active: 0, uncovered: 0, outOfForce: 0, future: 7, rate: null },
        vigency: { state: 'FUTURE', eligible: 0, known: 0, vigent: 0, unknown: 0, future: 7, rate: null },
        continuity: { state: 'FUTURE', eligible: 0, known: 0, continuous: 0, unknown: 0, future: 7, rate: null },
      },
    },
  }, {
    month: '2026-10', units: 2, cells: {
      S0: {
        activity: { state: 'MEASURED', eligible: 2, observable: 2, active: 0, uncovered: 0, outOfForce: 0, future: 0, rate: 0 },
        vigency: { state: 'OUT_OF_FORCE', eligible: 0, known: 0, vigent: 0, unknown: 0, future: 0, rate: null },
        continuity: { state: 'MEASURED', eligible: 2, known: 2, continuous: 0, unknown: 0, future: 0, rate: 0 },
      },
    },
  }],
  indicators: { S2: { units: 9, eligible: 8, observable: 8, active: 3, uncovered: 0, outOfForce: 1, rate: 37.5, coverage: 100 } },
  best: { S2: { month: '2026-11', rate: 50, observable: 6 } },
  truncated: false,
  coverage: { programs: null, sessions: null },
  parameters: { minSample: 5, minCoverage: 0.8 },
};

test('cohortes: estados con texto, evidencia insuficiente sin color y escalones de una sola tonalidad', () => {
  assert.equal(heatLevel(null), null);
  assert.equal(heatLevel(0), 0);
  assert.equal(heatLevel(19.9), 0);
  assert.equal(heatLevel(20), 1);
  assert.equal(heatLevel(79.9), 3);
  assert.equal(heatLevel(100), 4);
  const activity = cohortRows(COHORT, 'ACTIVITY');
  assert.deepEqual(activity.map((r) => r.month), ['2026-11', '2026-10']);
  assert.deepEqual(activity[0].cells.map((c) => [c.column, c.state, c.rate, c.level, c.numerator, c.denominator, c.gap]),
    [['S0', 'MEASURED', 50, 2, 3, 6, 1], ['S4', 'FUTURE', null, null, 0, 0, 0]]);
  // 2 medidas < 5: tasa visible (0 %) pero sin color ni «mejor cohorte».
  assert.deepEqual(activity[1].cells.map((c) => [c.state, c.rate, c.level]), [['LOW_SAMPLE', 0, null], ['EMPTY', null, null]]);
  const vigency = cohortRows(COHORT, 'VIGENCY');
  assert.deepEqual(vigency[0].cells[0], { column: 'S0', state: 'LOW_SAMPLE', numerator: 4, denominator: 4, eligible: 7, gap: 3, outOfForce: 0, future: 0, rate: 100, level: null });
  assert.equal(vigency[1].cells[0].state, 'OUT_OF_FORCE');
  assert.equal(cohortRows(COHORT, 'CONTINUITY')[0].cells[0].state, 'NO_EVIDENCE');
  assert.equal(cohortCell({ activity: { state: 'MEASURED', observable: 5, active: 5, rate: 100 } }, 'ACTIVITY').level, 4);
  assert.equal(cohortCell(undefined, 'ACTIVITY').state, 'EMPTY');
  assert.deepEqual(coverageRows(COHORT.coverage), [{ id: 'programs', first: null }, { id: 'sessions', first: null }]);
  const t = analyticsText('en');
  for (const state of ['EMPTY', 'FUTURE', 'OUT_OF_FORCE', 'NO_EVIDENCE', 'MEASURED', 'LOW_SAMPLE']) {
    assert.ok(t.states[state] && t.stateHelp[state] && analyticsText('es').states[state], state);
  }
});

// ------------------------------------------------------------------------------------------------ CSV
/** Lector CSV RFC 4180 mínimo para comprobar la ida y vuelta. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i += 1; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

test('CSV: protección contra fórmulas, comillas, separadores y saltos de línea', () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('-2+3'), "'-2+3");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('\tcmd'), "'\tcmd");
  assert.equal(csvCell('\rcmd'), `"'\rcmd"`);
  assert.equal(csvCell(-3.5), '-3.5', 'los números no se alteran');
  assert.equal(csvCell(0), '0');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(Number.NaN), '');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('línea 1\nlínea 2'), '"línea 1\nlínea 2"');
  assert.equal(csvCell('dice "hola"'), '"dice ""hola"""');
  const tricky = ['=1+1', 'a,"b";c\r\nd', '@x', '-1', 'ok'];
  const round = parseCsv(`${tricky.map(csvCell).join(',')}\r\n`);
  assert.deepEqual(round, [["'=1+1", 'a,"b";c\r\nd', "'@x", "'-1", 'ok']]);
});

test('CSV del embudo y de cohortes: periodo, corte, conteos, denominadores y cobertura; sin identificadores', () => {
  for (const [data, locale] of [[FUNNEL, 'es'], [COHORT, 'en'], [{ ...FUNNEL, scope: 'ADMIN', plan: 'ELITE', population: { entries: 5, licenseUnknown: 2 },
    indicators: { traction15: { count: 1, eligible: 4, rate: 25 }, elitePlan: { count: 2, eligible: 5, rate: 40, basis: 'CURRENT' } },
    comparison: { available: false, reason: 'COVERAGE' } }, 'es']]) {
    const csv = analyticsCsv(data, locale);
    assert.ok(csv.endsWith('\r\n'));
    assert.ok(!/[^\r]\n/.test(csv.replace(/"[^"]*"/g, '')), 'solo CRLF fuera de comillas');
    const rows = parseCsv(csv);
    assert.deepEqual(rows[0], CSV_COLUMNS);
    assert.ok(rows.slice(1).every((r) => r.length === CSV_COLUMNS.length), 'mismo número de columnas en cada fila');
    assert.ok(!UUID_ANY.test(csv), 'sin identificadores');
    const col = (name) => CSV_COLUMNS.indexOf(name);
    assert.ok(rows.slice(1).every((r) => r[col('cut')] && r[col('range')] === data.range && r[col('scope')] === data.scope));
    assert.ok(rows.some((r) => r[col('section')] === 'COVERAGE'));
  }
  const cohortWindow = parseCsv(analyticsCsv({ ...COHORT, range: '90' }, 'es'))[1][CSV_COLUMNS.indexOf('window_from')];
  assert.equal(cohortWindow, '2026-09', 'cohortes: primer mes incluido como inicio de la ventana');
  const funnel = parseCsv(analyticsCsv(FUNNEL, 'es'));
  const col = (name) => CSV_COLUMNS.indexOf(name);
  const s4 = funnel.find((r) => r[col('section')] === 'STAGE' && r[col('id')] === 'S4');
  assert.deepEqual([s4[col('numerator')], s4[col('denominator')], s4[col('rate_pct')], s4[col('rate_global_pct')], s4[col('future')]], ['3', '4', '75', '', '2']);
  assert.equal(funnel.find((r) => r[col('id')] === 'ENTRY')[col('denominator')], '', 'la entrada no tiene denominador');
  assert.ok(funnel.some((r) => r[col('section')] === 'COMPARISON' && r[col('id')] === 'S4' && r[col('cut')] === FUNNEL.comparison.cut));
  const invitations = funnel.find((r) => r[col('id')] === 'INVITATIONS');
  assert.deepEqual([invitations[col('numerator')], invitations[col('denominator')], invitations[col('rate_pct')]], ['0', '0', ''], 'sin denominador: tasa vacía, nunca 0 %');
  const cohort = parseCsv(analyticsCsv(COHORT, 'en'));
  assert.equal(cohort.filter((r) => r[col('section')] === 'COHORT_CELL').length, 2 * 2 * 3, 'cohortes × columnas × medidas');
  const low = cohort.find((r) => r[col('id')] === '2026-10:S0:ACTIVITY');
  assert.deepEqual([low[col('state')], low[col('numerator')], low[col('denominator')], low[col('rate_pct')]], ['LOW_SAMPLE', '0', '2', '0']);
  assert.ok(cohort.some((r) => r[col('section')] === 'BEST_COHORT' && r[col('cohort_month')] === '2026-11'));
  assert.equal(analyticsCsv(null), `${CSV_COLUMNS.join(',')}\r\n`);
  assert.equal(csvFileName(FUNNEL), 'genesis-analitica-coach-funnel-90-2026-12-07.csv');
});

// ------------------------------------------------------------------------------------------------ detalle y paleta
test('detalle: ficha y chat solo con identificadores válidos', () => {
  assert.deepEqual(detailLinks({ athleteId: UUID(1), userId: UUID(2) }), { profile: `/coach/client/${UUID(1)}?tab=overview`, chat: `/chat?con=${UUID(2)}` });
  assert.deepEqual(detailLinks({ athleteId: UUID(1), userId: null }), { profile: `/coach/client/${UUID(1)}?tab=overview` });
  assert.deepEqual(detailLinks({ athleteId: '../admin', userId: 'x' }), {});
});

test('paleta: «Embudos y cohortes» solo para Coach Élite autorizado y siempre para el Super Admin', () => {
  const roster = [{ id: UUID(1), user_id: UUID(2), full_name: 'Ángela Núñez' }];
  const ids = (items) => paletteDefaults(items).map((i) => i.id);
  assert.ok(!ids(buildCoachPaletteItems({ coachPlan: 'ELITE', roster })).includes('view:analytics'), 'sin autorización del panel no aparece');
  assert.ok(!ids(buildCoachPaletteItems({ coachPlan: 'EVOLUCION', roster, analyticsVisible: true })).includes('view:analytics'));
  assert.ok(!ids(buildCoachPaletteItems({ coachPlan: 'ELITE', role: 'SUPER_ADMIN', roster, analyticsVisible: true })).includes('view:analytics'));
  const elite = buildCoachPaletteItems({ coachPlan: 'ELITE', roster, analyticsVisible: true });
  assert.deepEqual(ids(elite).slice(0, 5), ['view:roster', 'view:today', 'view:board', 'view:tracking', 'view:analytics']);
  for (const query of ['embudo', 'funnel', 'cohortes', 'cohorts', 'analitica', 'retencion']) assert.equal(searchPalette(elite, query)[0]?.id, 'view:analytics', query);
  const admin = buildAdminPaletteItems({ locale: 'en' });
  assert.ok(ids(admin).includes('view:analytics'));
  assert.equal(searchPalette(admin, 'funnels')[0]?.id, 'view:analytics');
  assert.equal(searchPalette(admin, 'metricas')[0]?.id, 'view:metrics', 'F7.1 intacto');
  assert.deepEqual(admin.find((i) => i.id === 'view:analytics').action, { type: 'view', view: 'ANALYTICS' });
});

// ------------------------------------------------------------------------------------------------ contraste
const PRESETS = {
  dark: { brandColor: '#dfff00', bgColor: '#0a0a0a', cardColor: '#111111', borderColor: '#262626', textColor: '#ffffff' },
  midnight: { brandColor: '#60a5fa', bgColor: '#050B14', cardColor: '#0A192F', borderColor: '#1e3a5f', textColor: '#eff6ff' },
  crimson: { brandColor: '#ef4444', bgColor: '#1a0505', cardColor: '#2a0808', borderColor: '#5f1d1d', textColor: '#fef2f2' },
  cyberpunk: { brandColor: '#22d3ee', bgColor: '#0d0221', cardColor: '#1a053a', borderColor: '#6b21a8', textColor: '#fdf2f8' },
  emerald: { brandColor: '#34d399', bgColor: '#021810', cardColor: '#042f1f', borderColor: '#14532d', textColor: '#ecfdf5' },
  light: { brandColor: '#2563eb', bgColor: '#f5f5f5', cardColor: '#ffffff', borderColor: '#d4d4d4', textColor: '#171717' },
};

test('contraste AA: texto de celdas y leyenda sobre los 5 escalones, tinta del botón y foco, en todos los preajustes', () => {
  // Preajustes publicados y acentos extremos de marca blanca sobre el tema oscuro y el claro.
  const themes = Object.entries(PRESETS);
  for (const accent of ['#ffffff', '#000000', '#ff00ff', '#ffff00']) {
    themes.push([`dark+${accent}`, { ...PRESETS.dark, brandColor: accent }], [`light+${accent}`, { ...PRESETS.light, brandColor: accent }]);
  }
  for (const [id, theme] of themes) {
    for (const mix of CA_HEAT_MIX) {
      const cell = mixHex(theme.cardColor, theme.brandColor, mix / 100);
      assert.ok(contrastRatio(theme.textColor, cell) >= 4.5, `${id} texto sobre escalón ${mix} %`);
    }
    const tokens = buildSemanticTokens(theme);
    assert.ok(contrastRatio(tokens['--genesis-accent-ink'], theme.brandColor) >= 4.5, `${id} botón principal`);
    const pressed = mixHex(theme.cardColor, theme.brandColor, 0.16);
    assert.ok(contrastRatio(theme.textColor, pressed) >= 4.5, `${id} opción seleccionada`);
    for (const surface of [theme.bgColor, theme.cardColor]) {
      assert.ok(contrastRatio(tokens['--genesis-text-muted'], surface) >= 4.5, `${id} notas`);
      assert.ok(contrastRatio(tokens['--genesis-accent-text'], surface) >= 3, `${id} anillo de foco`);
    }
  }
});
