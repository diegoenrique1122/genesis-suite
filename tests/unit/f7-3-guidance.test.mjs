// F7.3 de diciembre · Recorridos, Playbook y Modo Ejemplo: selección de pasos por perfil, plan y compuertas (máximo 6, destino
// alternativo, omisión y control deshabilitado), progreso, aislamiento por cuenta y perfil del registro guardado, colocación de
// la tarjeta, textos ES/EN completos y sin promesas, guías filtradas, cartera ficticia por plan (tamaños, señales permitidas,
// identificadores que nunca navegan), cliente en memoria (lectura, decisiones, conflicto, analítica, rutas reales cerradas),
// CSV y nombre de archivo de ejemplo, paleta de la demo e inventario de salidas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TOUR_MAX_STEPS, TOUR_PROFILES, TOUR_STORAGE_PREFIX, TOUR_VERSIONS, athleteTourProfile, coachTourProfile, normalizeTourContext,
  placeTourCard, readTourRecord, selectTourSteps, shouldInviteTour, tourCatalog, tourFamily, tourProgress, tourReducer,
  tourStorageKey, writeTourRecord,
} from '../../src/guidance/tours.js';
import { guidanceText, guideText, tourStepText } from '../../src/guidance/guidanceText.js';
import { PLAYBOOK_IDS, selectGuides } from '../../src/guidance/playbook.js';
import {
  DEMO_ALLOWED_CATEGORIES, DEMO_ELITE_ONLY, DEMO_PLAN_SIZE, DEMO_RULES_VERSION, buildDemoPortfolio, demoCategoryAllowed, isDemoId,
} from '../../src/guidance/demoPortfolio.js';
import { DEMO_DISABLED, createDemoClient } from '../../src/guidance/demoClient.js';
import { DEMO_EXITS, demoPaletteItems } from '../../src/guidance/demoActions.js';
import { createTriageService } from '../../src/services/triageService.js';
import { fetchCommercialAnalytics } from '../../src/services/commercialAnalyticsService.js';
import { analyticsCsv, csvFileName, detailLinks } from '../../src/utils/commercialAnalytics.js';
import { athleteDestinations, buildCoachPaletteItems } from '../../src/utils/commandPalette.js';

const NOW = new Date('2026-12-08T15:00:00.000Z');
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const ids = (steps) => steps.map((step) => step.id);
const ALL_APPS = { trainerPro: true, architect: true, discipline: true, hormonal: true };

/** Almacenamiento en memoria con la interfaz de localStorage (y un modo que falla, como el bloqueado del navegador). */
function memoryStorage({ fail = false } = {}) {
  const map = new Map();
  return {
    map,
    getItem(key) { if (fail) throw new Error('blocked'); return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { if (fail) throw new Error('blocked'); map.set(key, String(value)); },
  };
}

// ------------------------------------------------------------------------------------------------ perfiles
test('perfiles: siete recorridos, familia y versión vigente; coach y atleta por plan', () => {
  assert.equal(TOUR_PROFILES.length, 7);
  for (const profile of TOUR_PROFILES) {
    assert.ok(tourFamily(profile), profile);
    assert.equal(TOUR_VERSIONS[profile], 1);
  }
  assert.equal(tourFamily('COACH_PLATINO'), null);
  assert.equal(coachTourProfile({ role: 'SUPER_ADMIN' }), 'COACH_ELITE', 'Super Admin en modo coach opera como Élite');
  assert.equal(coachTourProfile({ role: 'COACH', coachPlan: 'EVOLUCION' }), 'COACH_EVOLUCION');
  assert.equal(coachTourProfile({ role: 'COACH', coachPlan: null }), null, 'sin plan reconocido no hay recorrido');
  assert.equal(coachTourProfile({ role: 'ATHLETE', coachPlan: 'ELITE' }), null);
  assert.equal(athleteTourProfile({ athletePlan: 'ELITE' }), 'ATHLETE_ELITE');
  assert.equal(athleteTourProfile({}), 'ATHLETE_IGNICION');
});

// ------------------------------------------------------------------------------------------------ selección de pasos
test('coach Élite: seis pasos (Hoy, borradores, tablero, Ctrl/Cmd+K, entreno y Embudos y cohortes)', () => {
  const steps = selectTourSteps('COACH_ELITE', { analytics: true });
  assert.deepEqual(ids(steps), ['today', 'drafts', 'board', 'palette', 'training', 'analytics']);
  assert.equal(steps.length, TOUR_MAX_STEPS);
  assert.deepEqual(steps.find((step) => step.id === 'analytics'), { id: 'analytics', family: 'COACH', target: 'nav-ANALYTICS', state: 'visible' });
});

test('coach Élite sin analítica autorizada: marca Élite en su lugar, y sin marca si Ajustes no la ofrece', () => {
  assert.deepEqual(ids(selectTourSteps('COACH_ELITE', { role: 'SUPER_ADMIN', analytics: false })),
    ['today', 'drafts', 'board', 'palette', 'training', 'brand']);
  assert.deepEqual(ids(selectTourSteps('COACH_ELITE', { role: 'SUPER_ADMIN', analytics: false, whiteLabel: false })),
    ['today', 'drafts', 'board', 'palette', 'training']);
});

test('coach Ignición y Evolución: solo lo que su plan permite (sin borradores en Ignición, nunca analítica)', () => {
  assert.deepEqual(ids(selectTourSteps('COACH_IGNICION', { analytics: true })), ['today', 'reviews', 'board', 'palette', 'training']);
  assert.deepEqual(ids(selectTourSteps('COACH_EVOLUCION', { analytics: true })), ['today', 'drafts', 'board', 'palette', 'training']);
  assert.equal(normalizeTourContext('COACH_EVOLUCION', { analytics: true }).analytics, false);
  assert.equal(normalizeTourContext('COACH_IGNICION', {}).manageNutrition, false);
  assert.equal(normalizeTourContext('COACH_EVOLUCION', {}).manageNutrition, true);
  assert.equal(normalizeTourContext('COACH_EVOLUCION', {}).whiteLabel, false);
});

test('atleta: apps efectivas del plan más chat; Women’s solo si es elegible; Ayuda solo si queda hueco', () => {
  assert.deepEqual(ids(selectTourSteps('ATHLETE_IGNICION', { apps: { trainerPro: true } })), ['apps', 'trainerPro', 'chat', 'help']);
  assert.deepEqual(ids(selectTourSteps('ATHLETE_IGNICION', { apps: { architect: true } })), ['apps', 'architect', 'chat', 'help']);
  assert.deepEqual(ids(selectTourSteps('ATHLETE_EVOLUCION', { apps: { trainerPro: true, architect: true } })),
    ['apps', 'trainerPro', 'architect', 'chat', 'help']);
  assert.deepEqual(ids(selectTourSteps('ATHLETE_ELITE', { apps: ALL_APPS })), ['apps', 'trainerPro', 'architect', 'discipline', 'womens', 'chat']);
  assert.deepEqual(ids(selectTourSteps('ATHLETE_ELITE', { apps: { ...ALL_APPS, hormonal: false } })),
    ['apps', 'trainerPro', 'architect', 'discipline', 'chat', 'help'], 'no elegible para Women’s: sin «Mi ruta»');
});

test('Super Admin: panel operativo, licencias, analítica B2B, búsqueda y cerrar sesión', () => {
  assert.deepEqual(ids(selectTourSteps('SUPER_ADMIN')), ['overview', 'licenses', 'analytics', 'palette', 'signout']);
});

test('todos los perfiles con su contexto típico tienen entre 4 y 6 pasos', () => {
  const cases = [
    ['SUPER_ADMIN', {}], ['COACH_IGNICION', {}], ['COACH_EVOLUCION', {}], ['COACH_ELITE', { analytics: true }],
    ['ATHLETE_IGNICION', { apps: { trainerPro: true } }], ['ATHLETE_EVOLUCION', { apps: { trainerPro: true, architect: true } }],
    ['ATHLETE_ELITE', { apps: ALL_APPS }],
  ];
  for (const [profile, context] of cases) {
    const count = selectTourSteps(profile, context).length;
    assert.ok(count >= 4 && count <= TOUR_MAX_STEPS, `${profile}: ${count}`);
  }
  assert.deepEqual(selectTourSteps('NADIE', {}), []);
});

test('destino alternativo, omisión y control deshabilitado según la sonda de la pantalla', () => {
  const states = { 'today-queue-REVIEWS': 'missing', 'today-layout': 'hidden', 'nav-ANALYTICS': 'missing', search: 'visible' };
  const probe = (target) => states[target] ?? 'visible';
  const steps = selectTourSteps('COACH_ELITE', { analytics: true, probe });
  assert.deepEqual(ids(steps), ['today', 'drafts', 'board', 'palette', 'training'], 'sin «Embudos y cohortes» en pantalla se omite');
  assert.equal(steps.find((step) => step.id === 'drafts').target, 'nav-TODAY', 'fuera de «Hoy» se explica sobre su botón');
  assert.equal(steps.find((step) => step.id === 'board').target, 'nav-TODAY');
  const inToday = selectTourSteps('COACH_ELITE', { analytics: true, probe: () => 'visible' });
  assert.equal(inToday.find((step) => step.id === 'drafts').target, 'today-queue-REVIEWS');

  const disabled = selectTourSteps('ATHLETE_EVOLUCION', {
    apps: { trainerPro: true, architect: true },
    probe: (target) => (target === 'app-trainerPro' || target === 'app-architect' ? 'disabled' : 'visible'),
  });
  assert.deepEqual(disabled.filter((step) => step.state === 'disabled').map((step) => step.id), ['trainerPro', 'architect']);
  assert.deepEqual(selectTourSteps('SUPER_ADMIN', { probe: () => 'missing' }), [], 'sin controles no hay recorrido');
});

// ------------------------------------------------------------------------------------------------ progreso
test('progreso: empezar, avanzar, retroceder, terminar y saltar', () => {
  assert.equal(tourReducer(undefined, { type: 'START', total: 0 }).status, 'idle');
  let state = tourReducer(undefined, { type: 'START', total: 3 });
  assert.deepEqual(state, { status: 'running', index: 0, total: 3 });
  assert.deepEqual(tourProgress(state), { current: 1, total: 3, first: true, last: false });
  state = tourReducer(state, { type: 'PREV' });
  assert.equal(state.index, 0, 'no retrocede antes del primero');
  state = tourReducer(tourReducer(state, { type: 'NEXT' }), { type: 'NEXT' });
  assert.deepEqual(tourProgress(state), { current: 3, total: 3, first: false, last: true });
  assert.equal(tourReducer(state, { type: 'NEXT' }).status, 'completed');
  assert.equal(tourReducer(tourReducer(undefined, { type: 'START', total: 4 }), { type: 'SKIP' }).status, 'skipped', 'Saltar desde el primer paso');
  assert.equal(tourReducer({ status: 'completed', index: 2, total: 3 }, { type: 'NEXT' }).status, 'completed');
  assert.equal(tourReducer(state, { type: 'RESET' }).status, 'idle');
  assert.deepEqual(tourProgress(null), { current: 0, total: 0, first: true, last: false });
});

// ------------------------------------------------------------------------------------------------ persistencia
test('clave por cuenta y perfil, sin el identificador en claro', () => {
  const user = '11111111-2222-4333-8444-555555555555';
  const key = tourStorageKey(user, 'COACH_ELITE');
  assert.ok(key.startsWith(TOUR_STORAGE_PREFIX));
  assert.ok(!key.includes(user) && !UUID_ANY.test(key));
  assert.notEqual(key, tourStorageKey(user, 'COACH_EVOLUCION'));
  assert.notEqual(key, tourStorageKey('66666666-2222-4333-8444-555555555555', 'COACH_ELITE'));
  assert.equal(key, tourStorageKey(user, 'COACH_ELITE'), 'determinista');
  assert.equal(tourStorageKey(null, 'COACH_ELITE'), null);
  assert.equal(tourStorageKey(user, 'COACH_PLATINO'), null);
});

test('registro: solo estado y versión, aislado por cuenta y perfil; versiones viejas y errores no cuentan', () => {
  const storage = memoryStorage();
  const a = 'user-a';
  const b = 'user-b';
  assert.equal(readTourRecord(storage, a, 'ATHLETE_ELITE'), null);
  assert.equal(shouldInviteTour(readTourRecord(storage, a, 'ATHLETE_ELITE')), true);
  assert.equal(writeTourRecord(storage, a, 'ATHLETE_ELITE', 'completed'), true);
  assert.deepEqual(readTourRecord(storage, a, 'ATHLETE_ELITE'), { status: 'completed', version: 1 });
  assert.equal(shouldInviteTour(readTourRecord(storage, a, 'ATHLETE_ELITE')), false);
  assert.equal(readTourRecord(storage, b, 'ATHLETE_ELITE'), null, 'otra cuenta en el mismo dispositivo');
  assert.equal(readTourRecord(storage, a, 'COACH_ELITE'), null, 'otro perfil de la misma cuenta');
  assert.deepEqual([...storage.map.values()].map((raw) => JSON.parse(raw)), [{ s: 'completed', v: 1 }], 'nada de contenido de la cuenta');

  assert.equal(writeTourRecord(storage, a, 'ATHLETE_ELITE', 'opened'), false, 'solo completado o saltado');
  storage.map.set(tourStorageKey(a, 'SUPER_ADMIN'), JSON.stringify({ s: 'skipped', v: 0 }));
  assert.equal(readTourRecord(storage, a, 'SUPER_ADMIN'), null, 'una versión anterior vuelve a invitar');
  storage.map.set(tourStorageKey(a, 'COACH_IGNICION'), '{roto');
  assert.equal(readTourRecord(storage, a, 'COACH_IGNICION'), null);
  const blocked = memoryStorage({ fail: true });
  assert.equal(writeTourRecord(blocked, a, 'COACH_IGNICION', 'skipped'), false);
  assert.equal(readTourRecord(blocked, a, 'COACH_IGNICION'), null);
  assert.equal(readTourRecord(null, a, 'COACH_IGNICION'), null);
});

// ------------------------------------------------------------------------------------------------ colocación
test('tarjeta: centrada sin destino, a la derecha de la barra lateral, debajo, encima o anclada abajo', () => {
  const viewport = { width: 1280, height: 720 };
  const card = { width: 352, height: 220 };
  assert.equal(placeTourCard({ card, viewport }).side, 'center');
  const rail = placeTourCard({ target: { top: 200, left: 16, width: 240, height: 44 }, card, viewport });
  assert.equal(rail.side, 'right');
  assert.equal(rail.left, 16 + 240 + 12);
  assert.equal(placeTourCard({ target: { top: 80, left: 900, width: 44, height: 44 }, card, viewport }).side, 'below');
  assert.equal(placeTourCard({ target: { top: 600, left: 700, width: 200, height: 60 }, card, viewport }).side, 'above');
  const small = placeTourCard({ target: { top: 120, left: 10, width: 370, height: 500 }, card: { width: 366, height: 260 }, viewport: { width: 390, height: 640 } });
  assert.equal(small.side, 'bottom');
  assert.ok(small.left >= 12 && small.top >= 12);
});

// ------------------------------------------------------------------------------------------------ textos
test('textos ES/EN: mismas claves, todos los pasos y guías con contenido y sin promesas de ahorro', () => {
  const es = guidanceText('es');
  const en = guidanceText('en');
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  for (const key of Object.keys(es)) assert.equal(typeof es[key], typeof en[key], key);
  assert.equal(es.demoBanner, 'Modo demostración · Datos ficticios');
  assert.equal(es.demoDisabled, 'Acción deshabilitada en modo ejemplo');
  assert.equal(es.demoEnter, 'Explorar con cartera de ejemplo');
  assert.equal(es.counter(2, 5), 'Paso 2 de 5');
  const all = [];
  const contexts = [{ plan: 'ELITE', v2Write: true }, { plan: 'IGNICION', v2Write: false }];
  for (const family of ['COACH', 'ATHLETE', 'SUPER_ADMIN']) {
    for (const def of tourCatalog(family)) {
      for (const locale of ['es', 'en']) {
        for (const context of contexts) {
          const text = tourStepText(family, def.id, locale, context);
          assert.ok(text.title && text.body, `${family}.${def.id}.${locale}`);
          all.push(text.title, text.body);
        }
      }
    }
  }
  for (const id of PLAYBOOK_IDS) {
    for (const locale of ['es', 'en']) {
      const guide = guideText(id, locale, { v2Write: false });
      assert.ok(guide.title, id);
      assert.equal(guide.steps.length, 3, `${id}.${locale}`);
      all.push(guide.title, ...guide.steps);
    }
  }
  const promise = /ahorr|minutos|en segundos|garantiz|save time|saves you|minutes|guarantee/i;
  assert.deepEqual(all.filter((text) => promise.test(text)), []);
});

test('textos que dependen de la escritura v2: sustituciones y dolor solo con la compuerta encendida', () => {
  const on = tourStepText('ATHLETE', 'trainerPro', 'es', { v2Write: true }).body;
  const off = tourStepText('ATHLETE', 'trainerPro', 'es', { v2Write: false }).body;
  assert.match(on, /sustitución/);
  assert.doesNotMatch(off, /sustitución/);
  assert.match(tourStepText('COACH', 'training', 'es', { plan: 'ELITE', v2Write: true }).body, /dolor/i);
  assert.doesNotMatch(tourStepText('COACH', 'training', 'es', { plan: 'ELITE', v2Write: false }).body, /dolor/i);
  assert.doesNotMatch(tourStepText('COACH', 'training', 'en', { plan: 'IGNICION', v2Write: false }).body, /trend|inactivity/i,
    'Ignición no recibe tendencias ni inactividad');
  assert.match(guideText('athlete-workout', 'en', { v2Write: true }).steps[1], /substitution/);
  assert.doesNotMatch(guideText('athlete-workout', 'en', { v2Write: false }).steps[1], /substitution/);
});

// ------------------------------------------------------------------------------------------------ Playbook
test('guías: por rol, plan, apps efectivas y compuertas', () => {
  const guideIds = (profile, context) => selectGuides(profile, context).map((guide) => guide.id);
  assert.deepEqual(guideIds('COACH_IGNICION', {}), ['coach-today', 'coach-renewals'], 'revisar borradores exige Evolución o Élite');
  assert.deepEqual(guideIds('COACH_EVOLUCION', {}), ['coach-today', 'coach-draft', 'coach-renewals']);
  assert.deepEqual(guideIds('COACH_ELITE', { role: 'SUPER_ADMIN' }), ['coach-today', 'coach-draft', 'coach-renewals']);
  assert.deepEqual(guideIds('ATHLETE_ELITE', { apps: ALL_APPS }), ['athlete-workout', 'athlete-portions', 'athlete-discipline', 'athlete-womens']);
  assert.deepEqual(guideIds('ATHLETE_ELITE', { apps: { ...ALL_APPS, hormonal: false } }), ['athlete-workout', 'athlete-portions', 'athlete-discipline'],
    'una atleta no elegible para Women’s no ve esa guía');
  assert.deepEqual(guideIds('ATHLETE_IGNICION', { apps: { architect: true } }), ['athlete-portions']);
  assert.deepEqual(guideIds('SUPER_ADMIN', {}), []);
  const women = selectGuides('ATHLETE_ELITE', { apps: ALL_APPS }, 'en').find((guide) => guide.id === 'athlete-womens');
  assert.match(women.steps[1], /Permission for your Elite coach/);
});

// ------------------------------------------------------------------------------------------------ cartera de ejemplo
test('cartera de ejemplo: tamaño por plan, solo señales permitidas y nunca un UUID', () => {
  assert.deepEqual(DEMO_PLAN_SIZE, { IGNICION: 5, EVOLUCION: 9, ELITE: 10 });
  for (const plan of ['IGNICION', 'EVOLUCION', 'ELITE']) {
    for (const v2Write of [false, true]) {
      const portfolio = buildDemoPortfolio({ plan, now: NOW, v2Write });
      assert.equal(portfolio.roster.length, DEMO_PLAN_SIZE[plan], plan);
      assert.ok(plan === 'IGNICION' ? portfolio.roster.length <= 5 : portfolio.roster.length >= 8 && portfolio.roster.length <= 10);
      const byId = new Map(portfolio.roster.map((athlete) => [athlete.id, athlete]));
      for (const card of portfolio.cards) {
        assert.ok(DEMO_ALLOWED_CATEGORIES[plan].includes(card.category), `${plan}: ${card.category}`);
        assert.ok(byId.has(card.athlete.id), 'cada tarjeta es de un atleta de la cartera');
        if (DEMO_ELITE_ONLY.includes(card.category)) assert.equal(byId.get(card.athlete.id).b2c_plan, 'ELITE', card.category);
        if (card.category === 'PAIN_SIGNAL') assert.equal(v2Write, true, 'sin v2 no hay dolor informado');
      }
      assert.equal(portfolio.cards.some((card) => card.category === 'PAIN_SIGNAL'), v2Write);
      const text = JSON.stringify(portfolio);
      assert.doesNotMatch(text, UUID_ANY, 'ningún identificador puede abrir una ficha o un chat reales');
      for (const athlete of portfolio.roster) {
        assert.ok(isDemoId(athlete.id) && isDemoId(athlete.user_id));
        assert.deepEqual(athleteDestinations({ role: 'COACH', coachPlan: plan, athlete }), []);
      }
      assert.equal(portfolio.analytics, plan === 'ELITE' ? true : null);
      assert.ok(portfolio.capacity && portfolio.capacity.plan === plan);
    }
  }
  const elite = buildDemoPortfolio({ plan: 'ELITE', now: NOW, v2Write: true });
  const categories = new Set(elite.cards.map((card) => card.category));
  for (const category of ['WOMENS', 'INACTIVITY', 'COVERAGE', 'PROPOSAL', 'PERFORMANCE_TREND']) assert.ok(categories.has(category), category);
  const ign = buildDemoPortfolio({ plan: 'IGNICION', now: NOW });
  assert.ok(!ign.cards.some((card) => ['PROPOSAL', 'PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'NUTRITION_END', ...DEMO_ELITE_ONLY].includes(card.category)));
  assert.equal(demoCategoryAllowed({ coachPlan: 'ELITE', athletePlan: 'ELITE', gender: 'MALE', category: 'WOMENS' }), false);
  assert.deepEqual(buildDemoPortfolio({ plan: 'ELITE', now: NOW }), buildDemoPortfolio({ plan: 'ELITE', now: NOW }), 'determinista');
  assert.equal(buildDemoPortfolio({ plan: 'PLATINO', now: NOW }).plan, 'IGNICION');
});

test('cartera de ejemplo: recuentos y plazas coherentes con el roster ficticio', () => {
  const portfolio = buildDemoPortfolio({ plan: 'EVOLUCION', now: NOW });
  const { roster, stats } = portfolio;
  assert.equal(stats.total, roster.length);
  assert.equal(stats.waiting, roster.filter((athlete) => !athlete.program).length);
  assert.equal(stats.active, roster.filter((athlete) => athlete.program?.status === 'ACTIVE').length);
  assert.equal(stats.pending, roster.filter((athlete) => athlete.program && athlete.routine_status === 'PENDING_AUDIT').length);
  assert.equal(portfolio.capacity.active, roster.filter((athlete) => athlete.program).length);
  assert.equal(portfolio.capacity.serverLimit, 15);
});

// ------------------------------------------------------------------------------------------------ cliente en memoria
test('cliente de ejemplo: lectura de «Hoy» filtrada y ordenada, con el formato del servidor', async () => {
  const portfolio = buildDemoPortfolio({ plan: 'ELITE', now: NOW, v2Write: true });
  const client = createDemoClient(portfolio, { now: () => NOW });
  const service = createTriageService(client);
  const open = await service.read({});
  assert.equal(open.ok, true);
  assert.equal(open.rules_version, DEMO_RULES_VERSION);
  assert.equal(open.cards.length, portfolio.cards.length);
  const priorities = open.cards.map((card) => card.priority);
  assert.deepEqual(priorities, [...priorities].sort((a, b) => a - b));
  assert.equal(open.totals.OPEN, portfolio.cards.length);
  const contact = await service.read({ queue: 'CONTACT' });
  assert.ok(contact.cards.length > 0 && contact.cards.every((card) => card.queue === 'CONTACT'));
  assert.equal(contact.counts.CONTACT.OPEN, contact.cards.length);
  const search = await service.read({ search: 'lucas' });
  assert.ok(search.cards.length > 0 && search.cards.every((card) => card.athlete.name === 'Lucas Demo'));
  const one = await service.read({ athleteId: 'demo-athlete-04' });
  assert.ok(one.cards.every((card) => card.athlete.id === 'demo-athlete-04'));
  assert.deepEqual(client.calls().map((call) => call.name), Array(4).fill('genesis_coach_triage'));
});

test('cliente de ejemplo: aplazar, descartar y reabrir solo en memoria, con conflicto de revisión', async () => {
  const portfolio = buildDemoPortfolio({ plan: 'EVOLUCION', now: NOW });
  const client = createDemoClient(portfolio, { now: () => NOW });
  const service = createTriageService(client);
  const [card] = (await service.read({})).cards;
  const snoozed = await service.decide('SNOOZE', card, { requestId: 'r1', days: 3 });
  assert.equal(snoozed.status, 'APPLIED');
  assert.equal(snoozed.state, 'SNOOZED');
  assert.equal(snoozed.snooze_until, new Date(NOW.getTime() + 3 * 86400000).toISOString());
  assert.ok(!(await service.read({})).cards.some((item) => item.key === card.key));
  assert.ok((await service.read({ state: 'SNOOZED' })).cards.some((item) => item.key === card.key));
  const stale = await service.decide('DISMISS', card, { requestId: 'r2', reason: 'HANDLED' });
  assert.deepEqual(stale, { ok: false, status: 'CONFLICT' }, 'la tarjeta vista con una revisión anterior no se pisa');
  const fresh = (await service.read({ state: 'SNOOZED' })).cards.find((item) => item.key === card.key);
  const reopened = await service.decide('REOPEN', fresh, { requestId: 'r3' });
  assert.equal(reopened.state, 'OPEN');
  assert.equal(reopened.revision, 2);
  const milestone = buildDemoPortfolio({ plan: 'ELITE', now: NOW }).cards.find((item) => item.category === 'MILESTONE');
  const eliteClient = createDemoClient(buildDemoPortfolio({ plan: 'ELITE', now: NOW }), { now: () => NOW });
  const refused = await createTriageService(eliteClient).decide('SNOOZE', milestone, { requestId: 'r4', days: 1 });
  assert.equal(refused.status, 'NOT_ALLOWED', 'misma lista de acciones que el servidor');
  const untouched = buildDemoPortfolio({ plan: 'EVOLUCION', now: NOW });
  assert.ok(untouched.cards.every((item) => item.state === 'OPEN' && item.revision === 0), 'la cartera original no cambia');
});

test('cliente de ejemplo: analítica solo para Élite, métrica descartada y rutas reales cerradas', async () => {
  const elite = createDemoClient(buildDemoPortfolio({ plan: 'ELITE', now: NOW }), { now: () => NOW });
  const funnel = await fetchCommercialAnalytics(elite, { action: 'FUNNEL', payload: { range: '90', zone: 'UTC' } });
  assert.equal(funnel.data.view, 'FUNNEL');
  assert.equal(funnel.data.rulesVersion, DEMO_RULES_VERSION);
  assert.equal(funnel.data.stages[0].id, 'ENTRY');
  const cohort = await fetchCommercialAnalytics(elite, { action: 'COHORT', payload: { range: '180', zone: 'UTC' } });
  assert.equal(cohort.data.view, 'COHORT');
  const detail = await fetchCommercialAnalytics(elite, { action: 'DETAIL', payload: { view: 'FUNNEL', stage: 'PROGRAM', status: 'REACHED', range: '90', zone: 'UTC', page: 0 } });
  assert.ok(detail.data.items.length > 0);
  for (const item of detail.data.items) assert.deepEqual(detailLinks(item), {}, 'el detalle no enlaza a fichas ni chats');
  const evo = createDemoClient(buildDemoPortfolio({ plan: 'EVOLUCION', now: NOW }));
  assert.match((await fetchCommercialAnalytics(evo, { action: 'FUNNEL', payload: {} })).error.message, /ACCESS_DENIED/);

  assert.deepEqual(await elite.rpc('genesis_pilot_metric', { p_kind: 'TRIAGE_VIEW' }), { data: null, error: null });
  for (const name of ['get_coach_roster_activity', 'genesis_coach_athlete_capacity', 'genesis_athlete_reminders', 'genesis_send_chat']) {
    assert.equal((await elite.rpc(name, {})).error.message, DEMO_DISABLED, name);
  }
  assert.throws(() => elite.from('athletes_profile'), new RegExp(DEMO_DISABLED));
  assert.throws(() => elite.storage.from('evidence'), new RegExp(DEMO_DISABLED));
  assert.throws(() => elite.channel('genesis-notifications:x'), new RegExp(DEMO_DISABLED));
  assert.throws(() => elite.functions.invoke('send-email'), new RegExp(DEMO_DISABLED));
  assert.ok(Object.isFrozen(elite));
});

// ------------------------------------------------------------------------------------------------ exportación y paleta
test('CSV de ejemplo: primera fila rotulada como ficticia y nombre de archivo propio', async () => {
  const elite = createDemoClient(buildDemoPortfolio({ plan: 'ELITE', now: NOW }), { now: () => NOW });
  const { data } = await fetchCommercialAnalytics(elite, { action: 'FUNNEL', payload: { range: '90', zone: 'UTC' } });
  const example = analyticsCsv(data, 'es', { example: true }).split('\r\n');
  assert.match(example[1], /^COACH,FUNNEL,90,.*,ejemplo-datos-ficticios,NOTE,EXAMPLE,/, 'la primera fila de datos es la nota de ejemplo');
  assert.match(example[1], /Datos ficticios/);
  assert.match(analyticsCsv(data, 'en', { example: true }).split('\r\n')[1], /fictional/i);
  assert.doesNotMatch(analyticsCsv(data, 'es'), /EXAMPLE/);
  assert.match(csvFileName(data, { example: true }), /^genesis-ejemplo-datos-ficticios-coach-funnel-90-2026-12-08\.csv$/);
  assert.match(csvFileName(data), /^genesis-analitica-/);
});

test('paleta en la demo: las vistas funcionan; acciones y atletas ficticios solo avisan, sin rutas', () => {
  const real = buildCoachPaletteItems({
    locale: 'es', role: 'COACH', coachPlan: 'ELITE', analyticsVisible: true, invitationsVisible: true,
    roster: [{ id: '00000000-0000-4000-8000-000000000001', user_id: '00000000-0000-4000-8000-000000000002', full_name: 'Atleta Real', b2c_plan: 'ELITE' }],
  });
  assert.ok(real.some((item) => item.group === 'ATHLETES'), 'el catálogo real sí tiene atletas');
  const portfolio = buildDemoPortfolio({ plan: 'ELITE', now: NOW });
  const items = demoPaletteItems(real, portfolio.roster, 'es');
  assert.ok(!JSON.stringify(items).includes('Atleta Real'), 'los atletas reales no se mezclan con la demo');
  assert.ok(items.every((item) => item.action.type === 'view' || item.action.type === 'demo-blocked'));
  assert.ok(!items.some((item) => item.action.to), 'ningún destino navegable');
  assert.deepEqual(items.filter((item) => item.action.type === 'view').map((item) => item.id),
    real.filter((item) => item.action?.type === 'view').map((item) => item.id));
  const athletes = items.filter((item) => item.group === 'ATHLETES');
  assert.equal(athletes.length, portfolio.roster.length);
  assert.ok(athletes.every((item) => item.hint === 'Ficha de ejemplo (no disponible)'));
});

test('inventario de salidas de la demo: cerrar sesión e inactividad reales; fichas, chat y ajustes bloqueados', () => {
  assert.equal(DEMO_EXITS.SIGN_OUT, 'REAL');
  assert.equal(DEMO_EXITS.INACTIVITY, 'REAL');
  for (const key of ['TRIAGE_REVIEW', 'TRIAGE_CHAT_ACTIONS', 'BOARD_OPEN_FILE', 'ROSTER_OPEN_FILE', 'TRACKING_OPEN_FILE', 'COMMUNICATIONS', 'SETTINGS', 'NOTIFICATIONS', 'PALETTE_NAVIGATION', 'ACQUISITION_CODES']) {
    assert.equal(DEMO_EXITS[key], 'BLOCKED', key);
  }
  assert.equal(DEMO_EXITS.INVITATIONS, 'HIDDEN');
  assert.equal(DEMO_EXITS.ANALYTICS_EXPORT, 'EXAMPLE_FILE');
  assert.ok(Object.isFrozen(DEMO_EXITS));
});
