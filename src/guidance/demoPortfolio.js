// F7.3 de diciembre · Cartera de ejemplo del Modo Ejemplo del coach (pura y determinista para una fecha dada).
// - Atletas ficticios: hasta 5 en Ignición, 9 en Evolución y 10 en Élite, con los planes de atleta que cada coach puede vender.
// - Solo las señales que el plan del coach permite (mismas reglas que genesis_coach_triage): Élite añade Women's, inactividad y
//   cobertura, y solo sobre atletas Élite (Women's además sobre una atleta). El dolor informado solo existe con la escritura
//   v2 de Trainer Pro encendida (sin ella no hay omisiones ni sustituciones con motivo).
// - Identificadores con prefijo «demo-» que nunca son UUID: ni la paleta, ni el tablero, ni el detalle de la analítica
//   construyen enlaces a fichas o chats reales con ellos.
// - La analítica (Embudos y cohortes) solo se genera para Coach Élite y lleva la versión de reglas «ejemplo-datos-ficticios».
import { capacityFromServer } from '../utils/coachCapacity.js';

export const DEMO_ID_PREFIX = 'demo-';
export const DEMO_RULES_VERSION = 'ejemplo-datos-ficticios';
export const DEMO_PLAN_SIZE = Object.freeze({ IGNICION: 5, EVOLUCION: 9, ELITE: 10 });
const PLAN_LIMIT = Object.freeze({ IGNICION: 5, EVOLUCION: 15, ELITE: 149 });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BASE_CATEGORIES = ['CHAT', 'ROUTINE', 'GOAL_CHANGE', 'REASSESSMENT', 'GOAL_AMBIGUOUS', 'MILESTONE', 'RENEWAL', 'EXPIRED', 'PAIN_SIGNAL'];
const PRO_CATEGORIES = ['PROPOSAL', 'NUTRITION_END', 'PERFORMANCE_TREND', 'VOLUME_REFERENCE'];
const ELITE_CATEGORIES = ['WOMENS', 'INACTIVITY', 'COVERAGE'];
/** Categorías de «Hoy» que cada plan de coach puede recibir (contrato de genesis_coach_triage). */
export const DEMO_ALLOWED_CATEGORIES = Object.freeze({
  IGNICION: Object.freeze([...BASE_CATEGORIES]),
  EVOLUCION: Object.freeze([...BASE_CATEGORIES, ...PRO_CATEGORIES]),
  ELITE: Object.freeze([...BASE_CATEGORIES, ...PRO_CATEGORIES, ...ELITE_CATEGORIES]),
});
export const DEMO_ELITE_ONLY = Object.freeze([...ELITE_CATEGORIES]);

/** Acciones que ofrece el servidor por categoría (mismo contrato que «Hoy»). */
export const DEMO_ACTIONS = Object.freeze({
  CHAT: ['REPLY', 'SNOOZE', 'DISMISS'],
  WOMENS: ['REVIEW', 'SNOOZE', 'DISMISS'],
  PROPOSAL: ['REVIEW', 'SNOOZE', 'DISMISS'],
  ROUTINE: ['REVIEW', 'SNOOZE', 'DISMISS'],
  GOAL_CHANGE: ['REVIEW', 'SNOOZE', 'DISMISS'],
  REASSESSMENT: ['REVIEW', 'SNOOZE', 'DISMISS'],
  NUTRITION_END: ['REVIEW', 'SNOOZE', 'DISMISS'],
  PERFORMANCE_TREND: ['REVIEW', 'SNOOZE', 'DISMISS'],
  VOLUME_REFERENCE: ['REVIEW', 'SNOOZE', 'DISMISS'],
  PAIN_SIGNAL: ['REVIEW', 'SNOOZE', 'DISMISS'],
  INACTIVITY: ['REVIEW', 'REQUEST_INFO', 'SNOOZE', 'DISMISS'],
  COVERAGE: ['REVIEW', 'REQUEST_INFO', 'SNOOZE', 'DISMISS'],
  GOAL_AMBIGUOUS: ['REVIEW', 'REQUEST_INFO', 'SNOOZE', 'DISMISS'],
  RENEWAL: ['COORDINATE_RENEWAL', 'REVIEW', 'SNOOZE', 'DISMISS'],
  EXPIRED: ['COORDINATE_RENEWAL', 'REVIEW', 'DISMISS'],
  MILESTONE: ['CONGRATULATE', 'DISMISS'],
});

const QUEUE = Object.freeze({
  CHAT: 'CONTACT', WOMENS: 'CONTACT', PAIN_SIGNAL: 'CONTACT',
  PROPOSAL: 'REVIEWS', ROUTINE: 'REVIEWS', GOAL_CHANGE: 'REVIEWS', REASSESSMENT: 'REVIEWS',
  GOAL_AMBIGUOUS: 'CONTINUITY', MILESTONE: 'CONTINUITY', RENEWAL: 'CONTINUITY', EXPIRED: 'CONTINUITY', NUTRITION_END: 'CONTINUITY',
  INACTIVITY: 'RECORDS', COVERAGE: 'RECORDS', PERFORMANCE_TREND: 'RECORDS', VOLUME_REFERENCE: 'RECORDS',
});
const PRIORITY = Object.freeze({
  CHAT: 10, WOMENS: 10, PAIN_SIGNAL: 15, PROPOSAL: 30, ROUTINE: 30, GOAL_CHANGE: 30, REASSESSMENT: 30, INACTIVITY: 40,
  EXPIRED: 45, RENEWAL: 50, NUTRITION_END: 55, PERFORMANCE_TREND: 55, VOLUME_REFERENCE: 58, GOAL_AMBIGUOUS: 60, COVERAGE: 60, MILESTONE: 70,
});
const FILE_TAB = Object.freeze({
  PROPOSAL: 'nutrition', NUTRITION_END: 'nutrition', ROUTINE: 'training', PERFORMANCE_TREND: 'training', VOLUME_REFERENCE: 'training',
  PAIN_SIGNAL: 'history',
});

export const isDemoId = (value) => typeof value === 'string' && value.startsWith(DEMO_ID_PREFIX) && !UUID_RE.test(value);

// ------------------------------------------------------------------------------------------------ atletas ficticios
// plans: plan del atleta según el plan del coach (ausente = no forma parte de esa cartera).
const PEOPLE = Object.freeze([
  { n: '01', name: 'Ana Demo', gender: 'FEMALE', plans: { IGNICION: 'IGNICION', EVOLUCION: 'EVOLUCION', ELITE: 'ELITE' }, program: 'ACTIVE', start: 58, length: 84, manual: 1, cards: ['CHAT', 'REASSESSMENT'] },
  { n: '02', name: 'Bruno Demo', gender: 'MALE', plans: { IGNICION: 'IGNICION', EVOLUCION: 'IGNICION', ELITE: 'IGNICION' }, program: 'ACTIVE', start: 40, length: 84, manual: 2, routine: 'PENDING_AUDIT', cards: ['ROUTINE', 'PAIN_SIGNAL'] },
  { n: '03', name: 'Carla Demo', gender: 'FEMALE', plans: { IGNICION: 'IGNICION', EVOLUCION: 'EVOLUCION', ELITE: 'EVOLUCION' }, program: 'ACTIVE', start: 21, length: 84, manual: 0, cards: ['GOAL_CHANGE'] },
  { n: '04', name: 'Elena Demo', gender: 'FEMALE', plans: { IGNICION: 'IGNICION', EVOLUCION: 'IGNICION', ELITE: 'ELITE' }, program: 'ACTIVE', start: 75, length: 84, manual: 3, cards: ['RENEWAL', 'MILESTONE', 'GOAL_AMBIGUOUS'] },
  { n: '05', name: 'Fabio Demo', gender: 'MALE', plans: { IGNICION: 'IGNICION', EVOLUCION: 'IGNICION', ELITE: 'IGNICION' }, program: null, manual: null, cards: ['EXPIRED'] },
  { n: '06', name: 'Gala Demo', gender: 'FEMALE', plans: { EVOLUCION: 'EVOLUCION', ELITE: 'EVOLUCION' }, program: 'ACTIVE', start: 9, length: 84, manual: 1, cards: ['PROPOSAL'] },
  { n: '07', name: 'Hugo Demo', gender: 'MALE', plans: { EVOLUCION: 'EVOLUCION', ELITE: 'ELITE' }, program: 'ACTIVE', start: 47, length: 84, manual: 1, cards: ['PERFORMANCE_TREND'] },
  { n: '08', name: 'Inés Demo', gender: 'FEMALE', plans: { EVOLUCION: 'EVOLUCION', ELITE: 'ELITE' }, program: 'ACTIVE', start: 33, length: 84, manual: 0, cards: ['VOLUME_REFERENCE', 'NUTRITION_END', 'WOMENS'] },
  { n: '09', name: 'Julia Demo', gender: 'FEMALE', plans: { EVOLUCION: 'EVOLUCION', ELITE: 'ELITE' }, program: 'ACTIVE', start: 26, length: 84, manual: 0, cards: [] },
  { n: '10', name: 'Lucas Demo', gender: 'MALE', plans: { ELITE: 'ELITE' }, program: 'ACTIVE', start: 16, length: 84, manual: 6, cards: ['INACTIVITY', 'COVERAGE'] },
]);

const DAY = 86400000;
const normalizePlan = (plan) => (['IGNICION', 'EVOLUCION', 'ELITE'].includes(plan) ? plan : 'IGNICION');
const at = (now, days, hours = 0) => new Date(now.getTime() - days * DAY - hours * 3600000).toISOString();
const dayOf = (now, days) => new Date(now.getTime() - days * DAY).toISOString().slice(0, 10);
const futureDay = (now, days) => new Date(now.getTime() + days * DAY).toISOString().slice(0, 10);
const round1 = (value) => Math.round(value * 10) / 10;
const rate = (numerator, denominator) => (denominator > 0 ? round1((numerator / denominator) * 100) : null);

/** Evidencia mínima por categoría con el formato que describe «Hoy» (fechas y denominadores, nada íntimo). */
function evidenceFor(category, now) {
  switch (category) {
    case 'CHAT': return { kind: 'UNANSWERED', occurred: at(now, 0, 5), evidence: { messages: 2, first_at: at(now, 0, 5), last_at: at(now, 0, 2) } };
    case 'WOMENS': return { kind: 'SHARED', occurred: at(now, 1, 3), evidence: { focus: 'RECOVERY', shared_at: at(now, 1, 3) } };
    case 'PAIN_SIGNAL': return {
      kind: 'REPORTED', occurred: at(now, 1, 6),
      evidence: { local_date: dayOf(now, 1), items: [{ exercise: 'Press militar', omission: { skipped_sets: 2 } }] },
    };
    case 'PROPOSAL': return { kind: 'DRAFT_READY', occurred: at(now, 0, 20), evidence: { state: 'READY', has_menu: true } };
    case 'ROUTINE': return { kind: 'PENDING_AUDIT', occurred: at(now, 2, 1), evidence: {} };
    case 'GOAL_CHANGE': return { kind: 'PENDING_COACH', occurred: at(now, 1, 9), evidence: { submitted_at: at(now, 1, 9) } };
    case 'REASSESSMENT': return { kind: 'PENDING_COACH', occurred: at(now, 3, 2), evidence: { submitted_at: at(now, 3, 2) } };
    case 'INACTIVITY': return {
      kind: 'ONGOING', occurred: at(now, 4, 0),
      evidence: { hours: 96, anchor: at(now, 4, 0), anchor_kind: 'TRAINER_PRO_SESSION', expected: { training_schedule: true, nutrition_plan: true } },
    };
    case 'COVERAGE': return {
      kind: 'TRAINING', occurred: at(now, 1, 0),
      evidence: { scope: 'TRAINING', prev_week: dayOf(now, 14), prev_registered: 4, prev_planned: 4, last_week: dayOf(now, 7), last_registered: 2, last_planned: 4, unknown_days: 0 },
    };
    case 'PERFORMANCE_TREND': return {
      kind: 'DECLINING', occurred: at(now, 2, 4),
      evidence: {
        name: 'Sentadilla trasera', name_en: 'Back squat', values_kg: [112.5, 108.8, 105.1],
        observations: [{ local_date: dayOf(now, 16) }, { local_date: dayOf(now, 9) }, { local_date: dayOf(now, 2) }],
      },
    };
    case 'VOLUME_REFERENCE': return {
      kind: 'ABOVE_MRV', occurred: at(now, 1, 2),
      evidence: { group: 'QUADRICEPS', reference_scope: 'COACH_DEFAULT', is_current: true, rir_0_4: 22, mrv: 18, week_start: dayOf(now, 3), unrecorded: 0 },
    };
    case 'GOAL_AMBIGUOUS': return { kind: 'INHERITED_TEXT', occurred: null, evidence: {} };
    case 'MILESTONE': return { kind: 'DAYS_60', occurred: at(now, 15, 0), evidence: { milestone: 60, sessions_recorded: 21, days_with_records: 37 } };
    case 'RENEWAL': return { kind: 'WINDOW', occurred: at(now, 5, 0), evidence: { ends_on: futureDay(now, 9), remaining_days: 9, window_from_on: dayOf(now, 5) } };
    case 'EXPIRED': return { kind: 'RECENTLY_EXPIRED', occurred: at(now, 5, 0), evidence: { ends_on: dayOf(now, 5), days_since: 5, window_days: 14 } };
    case 'NUTRITION_END': return { kind: 'NO_SUCCESSOR', occurred: at(now, 0, 1), evidence: { ends_on: futureDay(now, 6), remaining_days: 6, version_number: 2 } };
    default: return null;
  }
}

/** Una categoría entra en la cartera si el plan del coach la permite y, si es exclusiva de Élite, el atleta es Élite. */
export function demoCategoryAllowed({ coachPlan, athletePlan, gender, category, v2Write = false }) {
  if (!DEMO_ALLOWED_CATEGORIES[coachPlan]?.includes(category)) return false;
  if (category === 'PAIN_SIGNAL' && !v2Write) return false;
  if (DEMO_ELITE_ONLY.includes(category) && athletePlan !== 'ELITE') return false;
  if (category === 'WOMENS' && gender !== 'FEMALE') return false;
  return true;
}

/**
 * Cartera de ejemplo para el plan del coach. `now` fija las fechas (pruebas deterministas). `v2Write` refleja la compuerta
 * de escritura v2 de Trainer Pro de esta compilación.
 */
export function buildDemoPortfolio({ plan = 'IGNICION', now = new Date(), v2Write = false } = {}) {
  const coachPlan = normalizePlan(plan);
  const people = PEOPLE.filter((person) => person.plans[coachPlan]).slice(0, DEMO_PLAN_SIZE[coachPlan]);
  const roster = [];
  const cards = [];
  for (const person of people) {
    const id = `${DEMO_ID_PREFIX}athlete-${person.n}`;
    const userId = `${DEMO_ID_PREFIX}user-${person.n}`;
    const athletePlan = person.plans[coachPlan];
    roster.push({
      id,
      user_id: userId,
      full_name: person.name,
      b2c_plan: athletePlan,
      routine_status: person.routine || 'ACTIVE',
      activity: {
        last_manual_date: person.manual == null ? null : dayOf(now, person.manual),
        manual_compliance_score: person.manual == null ? null : Math.max(40, 92 - person.manual * 8),
        last_wearable_date: null,
      },
      program: person.program ? { status: person.program, starts_at: at(now, person.start), ends_at: futureDay(now, person.length - person.start) } : null,
    });
    for (const category of person.cards) {
      if (!demoCategoryAllowed({ coachPlan, athletePlan, gender: person.gender, category, v2Write })) continue;
      const spec = evidenceFor(category, now);
      cards.push({
        key: `${category.toLowerCase()}:${DEMO_ID_PREFIX}${person.n}`,
        stamp: `${DEMO_ID_PREFIX}${person.n}:${category}`,
        revision: 0,
        state: 'OPEN',
        queue: QUEUE[category],
        category,
        kind: spec.kind,
        priority: PRIORITY[category],
        occurred_at: spec.occurred,
        athlete: { id, name: person.name, plan: athletePlan },
        program_id: null,
        evidence: spec.evidence,
        actions: [...DEMO_ACTIONS[category]],
        link: { path: `/coach/client/${id}`, tab: FILE_TAB[category] || 'overview', athlete_user_id: userId },
      });
    }
  }
  const activated = (athlete) => ['SCHEDULED', 'ACTIVE', 'PAUSED'].includes(athlete.program?.status);
  const stats = {
    total: roster.length,
    pending: roster.filter((athlete) => activated(athlete) && athlete.routine_status === 'PENDING_AUDIT').length,
    active: roster.filter((athlete) => athlete.program?.status === 'ACTIVE').length,
    waiting: roster.filter((athlete) => !athlete.program).length,
  };
  const seats = roster.filter(activated).length;
  return {
    plan: coachPlan,
    now: now.toISOString(),
    roster,
    cards,
    stats,
    capacity: capacityFromServer({ plan: coachPlan, active: seats, limit: PLAN_LIMIT[coachPlan] }),
    analytics: coachPlan === 'ELITE' ? true : null,
  };
}

// ------------------------------------------------------------------------------------------------ analítica de ejemplo
const FUNNEL_TABLE = Object.freeze({
  30: { entry: 3, stages: [[2, 3, 0], [2, 2, 0], [0, 0, 2], [0, 0, 0], [0, 0, 0]] },
  90: { entry: 7, stages: [[6, 7, 0], [5, 6, 0], [3, 4, 1], [1, 2, 2], [0, 0, 1]] },
  180: { entry: 9, stages: [[8, 9, 0], [7, 8, 0], [5, 6, 1], [3, 4, 1], [2, 3, 1]] },
  ALL: { entry: 10, stages: [[9, 10, 0], [8, 9, 0], [6, 7, 1], [4, 5, 1], [3, 4, 1]] },
});
const FUNNEL_STAGES = ['PROGRAM', 'PLAN', 'S4', 'S8', 'S10'];
const COVERAGE_DAYS = { programs: 300, sessions: 290, nutritionApprovals: 280, discipline: 250, surveys: 270, invitations: 120 };

const windowFor = (now, range) => (range === 'ALL' ? null : { from: new Date(now.getTime() - Number(range) * DAY).toISOString(), to: now.toISOString() });

/** Respuesta FUNNEL ficticia (mismo formato que genesis_commercial_analytics para Coach Élite). */
export function demoFunnel({ now = new Date(), range = '90', zone = 'UTC' } = {}) {
  const table = FUNNEL_TABLE[range] || FUNNEL_TABLE[90];
  const stages = [{ id: 'ENTRY', count: table.entry, eligible: table.entry, future: 0, unknown: 0, rateGlobal: null, rateStep: null }];
  FUNNEL_STAGES.forEach((id, index) => {
    const [count, eligible, future] = table.stages[index];
    stages.push({
      id, count, eligible, future, unknown: 0,
      rateStep: rate(count, eligible),
      rateGlobal: future > 0 ? null : rate(count, table.entry),
    });
  });
  const comparison = range === 'ALL'
    ? { available: false, reason: 'ALL_RANGE' }
    : range === '30'
      ? { available: false, reason: 'SAMPLE' }
      : {
        available: true,
        window: { from: new Date(now.getTime() - 2 * Number(range) * DAY).toISOString(), to: new Date(now.getTime() - Number(range) * DAY).toISOString() },
        cut: new Date(now.getTime() - Number(range) * DAY).toISOString(),
        stages: [{ id: 'ENTRY', count: table.entry - 1 }, { id: 'PROGRAM', count: table.entry - 2, rateStep: rate(table.entry - 2, table.entry - 1) },
          { id: 'PLAN', count: table.entry - 3, rateStep: rate(table.entry - 3, table.entry - 2) }],
      };
  return {
    scope: 'COACH', view: 'FUNNEL', rulesVersion: DEMO_RULES_VERSION, range, zone, cut: now.toISOString(), window: windowFor(now, range),
    population: { portfolio: 10, entries: table.entry, omittedAttribution: 0 },
    stages,
    indicators: {
      renewal: { eligible: 3, renewed: 2, future: 2, gapOverDays: 0, gapDays: 14, rate: rate(2, 3) },
      survey: { eligible: table.entry, completed: Math.max(0, table.entry - 1), rate: rate(Math.max(0, table.entry - 1), table.entry) },
      invitations: { issued: 4, resolved: 3, accepted: 2, pending: 1, rate: rate(2, 3) },
      activity: [
        { id: 'S4', week: 3, eligible: 4, observable: 4, active: 3, uncovered: 0, future: 1, outOfForce: 0, state: 'MEASURED', rate: rate(3, 4) },
        { id: 'S8', week: 7, eligible: 2, observable: 2, active: 1, uncovered: 0, future: 2, outOfForce: 0, state: 'MEASURED', rate: rate(1, 2) },
      ],
    },
    comparison,
    coverage: Object.fromEntries(Object.entries(COVERAGE_DAYS).map(([key, days]) => [key, new Date(now.getTime() - days * DAY).toISOString()])),
  };
}

const monthOf = (now, back) => {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};

function cohortCellFor(units, column, back) {
  const weeks = Number(column.slice(1));
  const ageWeeks = back * 4.3;
  if (weeks > ageWeeks) {
    return {
      activity: { state: 'FUTURE', eligible: 0, observable: 0, active: 0, uncovered: 0, outOfForce: 0, future: units, rate: null },
      vigency: { state: 'FUTURE', eligible: 0, known: 0, vigent: 0, unknown: 0, future: units, rate: null },
      continuity: { state: 'FUTURE', eligible: 0, known: 0, continuous: 0, unknown: 0, future: units, rate: null },
    };
  }
  const active = Math.max(0, units - Math.floor(weeks / 4) - (back % 2));
  const vigent = Math.max(0, units - Math.floor(weeks / 6));
  const continuous = Math.max(0, vigent - 1);
  return {
    activity: { state: 'MEASURED', eligible: units, observable: units, active, uncovered: 0, outOfForce: 0, future: 0, rate: rate(active, units) },
    vigency: { state: 'MEASURED', eligible: units, known: units, vigent, unknown: 0, future: 0, rate: rate(vigent, units) },
    continuity: { state: 'MEASURED', eligible: units, known: units, continuous, unknown: 0, future: 0, rate: rate(continuous, units) },
  };
}

/** Respuesta COHORT ficticia: cohortes mensuales con actividad, vigencia y continuidad por semana. */
export function demoCohort({ now = new Date(), range = '90', zone = 'UTC' } = {}) {
  const months = { 30: 2, 90: 4, 180: 6, ALL: 6 }[range] || 4;
  const columns = ['S0', 'S1', 'S2', 'S4', 'S8'];
  const sizes = [2, 1, 2, 2, 1, 2];
  const cohorts = [];
  for (let back = 0; back < months; back += 1) {
    const units = sizes[back] + (back === 2 ? 4 : 0);
    cohorts.push({ month: monthOf(now, back), units, cells: Object.fromEntries(columns.map((column) => [column, cohortCellFor(units, column, back)])) });
  }
  const indicators = {};
  const best = {};
  for (const column of columns) {
    const measured = cohorts.map((cohort) => ({ month: cohort.month, cell: cohort.cells[column].activity })).filter((item) => item.cell.state === 'MEASURED');
    const observable = measured.reduce((sum, item) => sum + item.cell.observable, 0);
    const active = measured.reduce((sum, item) => sum + item.cell.active, 0);
    const units = cohorts.reduce((sum, cohort) => sum + cohort.units, 0);
    indicators[column] = { units, eligible: observable, observable, active, uncovered: 0, outOfForce: 0, rate: rate(active, observable), coverage: 100 };
    const winner = measured.filter((item) => item.cell.observable >= 5).sort((a, b) => b.cell.rate - a.cell.rate)[0];
    if (winner) best[column] = { month: winner.month, rate: winner.cell.rate, observable: winner.cell.observable };
  }
  return {
    scope: 'COACH', view: 'COHORT', rulesVersion: DEMO_RULES_VERSION, range, zone, cut: now.toISOString(),
    columns, cohorts, indicators, best, truncated: false,
    coverage: Object.fromEntries(Object.entries(COVERAGE_DAYS).map(([key, days]) => [key, new Date(now.getTime() - days * DAY).toISOString()])),
    parameters: { minSample: 5, minCoverage: 0.8 },
  };
}

/** Detalle ficticio (etapa o celda): filas de la cartera de ejemplo, sin enlaces posibles (identificadores no UUID). */
export function demoDetail(portfolio, payload = {}) {
  const page = Math.max(0, Number(payload.page) || 0);
  const pageSize = 25;
  const roster = portfolio?.roster || [];
  const seed = String(payload.stage || payload.column || '') + String(payload.status || payload.measure || '');
  const take = Math.max(1, (seed.length % Math.max(1, roster.length)) + 1);
  const rows = roster.slice(0, Math.min(roster.length, payload.status && payload.status !== 'REACHED' ? Math.max(1, take - 2) : take));
  const items = rows.map((athlete) => ({
    athleteId: athlete.id,
    userId: athlete.user_id,
    name: athlete.full_name,
    plan: athlete.b2c_plan,
    status: athlete.program?.status === 'ACTIVE' ? 'ACTIVE' : 'OUT_OF_FORCE',
    registeredAt: athlete.program?.starts_at || null,
    programStart: athlete.program?.starts_at || null,
    programEnd: athlete.program?.ends_at || null,
    planAt: null,
    renewedAt: null,
  }));
  return { items: items.slice(page * pageSize, (page + 1) * pageSize), total: items.length, pageSize };
}
