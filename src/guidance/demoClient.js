// F7.3 de diciembre · Cliente en memoria del Modo Ejemplo. Sustituye a Supabase SOLO dentro de los paneles reutilizados
// («Hoy», tablero de flujo y Embudos y cohortes) mientras la demo está activa:
// - genesis_coach_triage: lectura filtrada (cola, estado, búsqueda) y decisiones (aplazar, descartar, reabrir) en memoria.
// - genesis_commercial_analytics: embudo, cohortes y detalle ficticios (solo cartera Élite).
// - genesis_pilot_metric: se descarta (la demo no mide nada).
// - genesis_coach_badges (F7.4): insignias en memoria de la cartera Élite (demoBadges.js, descargado al primer uso).
// - Cualquier otra RPC devuelve GENESIS_DEMO_DISABLED; from(), storage y channel() lanzan error: ninguna ruta de datos real
//   puede usarse por accidente. No hay red: todo ocurre en este objeto y se pierde al salir, recargar o cambiar de cuenta.
import { TRIAGE_QUEUES, TRIAGE_STATES } from '../utils/coachTriage.js';
import { matchesSearch } from '../utils/searchText.js';
import { DEMO_RULES_VERSION, demoCohort, demoDetail, demoFunnel } from './demoPortfolio.js';

export const DEMO_DISABLED = 'GENESIS_DEMO_DISABLED';
const disabled = () => {
  throw new Error(DEMO_DISABLED);
};
const clone = (value) => JSON.parse(JSON.stringify(value));

export function createDemoClient(portfolio, { now = () => new Date(), locale = 'es' } = {}) {
  const cards = new Map((portfolio?.cards || []).map((card) => [card.key, clone(card)]));
  const log = [];
  let badgeStore = null;

  const visible = (state) => [...cards.values()].filter((card) => card.state === state);

  function read(payload = {}) {
    const state = TRIAGE_STATES.includes(payload.state) ? payload.state : 'OPEN';
    const queue = TRIAGE_QUEUES.includes(payload.queue) ? payload.queue : null;
    const search = String(payload.search || '').slice(0, 60);
    const counts = Object.fromEntries(TRIAGE_QUEUES.map((item) => [item, Object.fromEntries(TRIAGE_STATES.map((st) => [st, 0]))]));
    const totals = Object.fromEntries(TRIAGE_STATES.map((st) => [st, 0]));
    for (const card of cards.values()) {
      if (search && !matchesSearch(card.athlete?.name || '', search)) continue;
      counts[card.queue][card.state] += 1;
      totals[card.state] += 1;
    }
    const list = visible(state)
      .filter((card) => (!queue || card.queue === queue) && (!search || matchesSearch(card.athlete?.name || '', search))
        && (!payload.athlete_id || card.athlete?.id === payload.athlete_id))
      .sort((a, b) => a.priority - b.priority || String(b.occurred_at || '').localeCompare(String(a.occurred_at || '')) || a.key.localeCompare(b.key));
    return {
      ok: true,
      server_time: now().toISOString(),
      computed: true,
      rules_version: DEMO_RULES_VERSION,
      plan: portfolio?.plan || null,
      filters: { state, queue, search: search || null },
      counts,
      totals,
      not_evaluable: { total: 0, reasons: {} },
      cards: clone(list.slice(0, 25)),
      next_cursor: null,
      page_size: 25,
    };
  }

  function decide(action, payload = {}) {
    const card = cards.get(payload.card_key);
    if (!card) return { ok: false, status: 'SOURCE_RESOLVED' };
    if (Number.isInteger(payload.expected_revision) && payload.expected_revision !== card.revision) return { ok: false, status: 'CONFLICT' };
    const at = now();
    if (action === 'SNOOZE') {
      if (![1, 3, 7].includes(Number(payload.days)) || !card.actions.includes('SNOOZE')) return { ok: false, status: 'NOT_ALLOWED' };
      card.state = 'SNOOZED';
      card.snooze_until = new Date(at.getTime() + Number(payload.days) * 86400000).toISOString();
      card.reason = null;
    } else if (action === 'DISMISS') {
      if (!card.actions.includes('DISMISS')) return { ok: false, status: 'NOT_ALLOWED' };
      card.state = 'DISMISSED';
      card.reason = payload.reason || 'HANDLED';
      card.snooze_until = null;
    } else if (action === 'REQUEST_INFO') {
      card.state = 'INFO_REQUESTED';
      card.reason = payload.reason || 'INFO_REQUESTED';
      card.snooze_until = null;
    } else if (action === 'REOPEN') {
      card.state = 'OPEN';
      card.reason = null;
      card.snooze_until = null;
    } else {
      return { ok: false, status: 'NOT_ALLOWED' };
    }
    card.decided_at = at.toISOString();
    card.revision += 1;
    return { ok: true, status: 'APPLIED', key: card.key, athlete_id: card.athlete.id, state: card.state, reason: card.reason ?? null, snooze_until: card.snooze_until ?? null, revision: card.revision };
  }

  function analytics(action, payload = {}) {
    if (!portfolio?.analytics) return { data: null, error: { message: 'GENESIS_ANALYTICS_ACCESS_DENIED' } };
    const base = { now: now(), range: payload.range || '90', zone: payload.zone || 'UTC' };
    if (action === 'FUNNEL') return { data: demoFunnel(base), error: null };
    if (action === 'COHORT') return { data: demoCohort(base), error: null };
    if (action === 'DETAIL') return { data: demoDetail(portfolio, payload), error: null };
    return { data: null, error: { message: 'GENESIS_ANALYTICS_ACTION_INVALID' } };
  }

  async function rpc(name, params = {}) {
    const action = params?.p_action ?? null;
    log.push({ name, action });
    if (name === 'genesis_coach_triage') {
      return { data: action === 'READ' ? read(params.p_payload) : decide(action, params.p_payload), error: null };
    }
    if (name === 'genesis_commercial_analytics') return analytics(action, params.p_payload);
    if (name === 'genesis_pilot_metric') return { data: null, error: null };
    if (name === 'genesis_coach_badges') {
      if (!badgeStore) {
        const { createDemoBadgeStore } = await import('./demoBadges.js');
        badgeStore ??= createDemoBadgeStore(portfolio, { now, locale });
      }
      return badgeStore.call(action, params?.p_payload ?? {});
    }
    return { data: null, error: { message: DEMO_DISABLED } };
  }

  return Object.freeze({
    demo: true,
    rpc,
    from: disabled,
    channel: disabled,
    removeChannel: disabled,
    storage: Object.freeze({ from: disabled }),
    functions: Object.freeze({ invoke: disabled }),
    /** Registro de llamadas (pruebas): nombre de la función y acción. */
    calls: () => log.map((entry) => ({ ...entry })),
  });
}
