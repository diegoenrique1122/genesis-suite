// F7.1 · Paleta Cmd+K / Ctrl+K del Command Center: catálogo de destinos a partir de datos YA cargados (sin lecturas nuevas).
// - Coach: vistas del panel, acciones publicadas y, por atleta del roster autorizado, solo los destinos que su plan permite
//   (General, Entreno, Nutrición si el plan gestiona nutrición, Seguimiento si es Élite, Chat si el atleta tiene cuenta).
// - Super Admin: vistas y acciones administrativas publicadas sobre lo ya cargado (coaches, atletas con nombre/plan/coach y
//   solicitudes pendientes). Nunca diarios, mensajes ni datos de Women's Performance: no forman parte de lo cargado.
// - F7.2 de diciembre: «Embudos y cohortes» para el Super Admin y, en el coach, solo si el panel lo autoriza (Coach Élite).
// - F7.4 de diciembre: «Insignias» solo para el Coach Élite (el Super Admin no otorga insignias).
// - F8 de diciembre: «Campañas» (correos, automatizaciones) para el Coach Élite autorizado por el panel y el Super Admin.
// Las palabras clave incluyen el nombre del destino en ES y EN: la búsqueda funciona igual en los dos idiomas.
import { canCoachManageNutrition, canCoachUseEliteModule } from '../core/entitlements/appEligibility.js';
import { rankEntries } from './searchText.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lang = (locale) => (locale === 'en' ? 'en' : 'es');

export const PALETTE_GROUPS = Object.freeze(['VIEWS', 'ACTIONS', 'ATHLETES', 'COACHES', 'REQUESTS']);

const TEXT = {
  es: {
    groups: { VIEWS: 'Vistas', ACTIONS: 'Acciones', ATHLETES: 'Atletas', COACHES: 'Coaches', REQUESTS: 'Solicitudes' },
    roster: 'Mi Tribu', today: 'Hoy', board: 'Tablero de flujo', tracking: 'Seguimiento', chat: 'Chat',
    notifications: 'Notificaciones', settings: 'Ajustes', codes: 'Códigos de invitación', invitations: 'Invitaciones nominales',
    overview: 'General', training: 'Entreno', nutrition: 'Nutrición', discipline: 'Seguimiento',
    adminOverview: 'Resumen', athletes: 'Atletas', adminSettings: 'Ajustes', metrics: 'Métricas del piloto',
    refresh: 'Actualizar datos', requests: 'Cola de solicitudes', approvals: 'Aprobaciones pendientes',
    viewAthletes: 'Ver sus atletas', coachDetail: 'Ver detalle', pendingCoach: 'Licencia pendiente',
    athleteDirectory: 'Ver en el directorio de atletas', request: 'Abrir solicitud', unnamed: 'Sin nombre', unknownCoach: 'Coach',
    analytics: 'Embudos y cohortes', analyticsTerms: 'analítica embudo cohortes conversión retención renovación',
    badges: 'Insignias', badgesTerms: 'insignias logros reconocimiento otorgar medalla',
    campaigns: 'Campañas', campaignsTerms: 'campañas correo correos email automatizaciones boletín envíos',
  },
  en: {
    groups: { VIEWS: 'Views', ACTIONS: 'Actions', ATHLETES: 'Athletes', COACHES: 'Coaches', REQUESTS: 'Requests' },
    roster: 'My Roster', today: 'Today', board: 'Flow board', tracking: 'Tracking', chat: 'Chat',
    notifications: 'Notifications', settings: 'Settings', codes: 'Invitation codes', invitations: 'Named invitations',
    overview: 'Overview', training: 'Training', nutrition: 'Nutrition', discipline: 'Tracking',
    adminOverview: 'Overview', athletes: 'Athletes', adminSettings: 'Settings', metrics: 'Pilot metrics',
    refresh: 'Refresh data', requests: 'Request queue', approvals: 'Pending approvals',
    viewAthletes: 'View their athletes', coachDetail: 'View details', pendingCoach: 'Pending license',
    athleteDirectory: 'View in the athlete directory', request: 'Open request', unnamed: 'Unnamed', unknownCoach: 'Coach',
    analytics: 'Funnels and cohorts', analyticsTerms: 'analytics funnel cohorts conversion retention renewal',
    badges: 'Badges', badgesTerms: 'badges achievements recognition award medal',
    campaigns: 'Campaigns', campaignsTerms: 'campaigns email emails automations newsletter sends',
  },
};

/** Ambos idiomas como palabras clave: «nutricion» y «nutrition» encuentran lo mismo con la interfaz en ES o en EN. */
const both = (key) => [TEXT.es[key], TEXT.en[key]];

export const paletteText = (locale) => TEXT[lang(locale)];

/**
 * Destinos de la ficha que la paleta ofrece por atleta (orden fijo). `nutrition` exige que el plan del coach gestione nutrición
 * (Ignición no: `nutritionOverride` falso); `discipline` exige el módulo Élite del coach.
 */
export const ATHLETE_DESTINATIONS = Object.freeze([
  { key: 'overview', tab: 'overview' },
  { key: 'training', tab: 'training' },
  { key: 'nutrition', tab: 'nutrition', requires: 'nutrition' },
  { key: 'discipline', tab: 'discipline', eliteModule: 'discipline' },
]);

export function athleteDestinations({ role = 'COACH', coachPlan, athlete }) {
  if (!athlete || !UUID_RE.test(String(athlete.id))) return [];
  const list = ATHLETE_DESTINATIONS
    .filter((item) => item.requires !== 'nutrition' || canCoachManageNutrition({ role, coachPlan }))
    .filter((item) => !item.eliteModule || canCoachUseEliteModule({ role, coachPlan, module: item.eliteModule }))
    .map((item) => ({ key: item.key, to: `/coach/client/${athlete.id}?tab=${item.tab}` }));
  if (UUID_RE.test(String(athlete.user_id || ''))) list.push({ key: 'chat', to: `/chat?con=${athlete.user_id}` });
  return list;
}

const analyticsItem = (t) => ({
  id: 'view:analytics', group: 'VIEWS', label: t.analytics, keywords: [...both('analytics'), ...both('analyticsTerms')],
  action: { type: 'view', view: 'ANALYTICS' },
});

const badgesItem = (t) => ({
  id: 'view:badges', group: 'VIEWS', label: t.badges, keywords: [...both('badges'), ...both('badgesTerms')],
  action: { type: 'view', view: 'BADGES' },
});

const campaignsItem = (t) => ({
  id: 'view:campaigns', group: 'VIEWS', label: t.campaigns, keywords: [...both('campaigns'), ...both('campaignsTerms')],
  action: { type: 'view', view: 'CAMPAIGNS' },
});

/**
 * Catálogo del coach. `roster`: atletas ya cargados por el panel ({ id, user_id, full_name }). `invitationsVisible`: la
 * compuerta de invitaciones está encendida y el plan puede venderlas (si no, no aparece). `analyticsVisible`: el panel
 * autoriza «Embudos y cohortes» (solo un COACH con plan Élite; se comprueba también aquí). `badgesVisible`: ídem para
 * «Insignias» (F7.4). `campaignsVisible`: ídem para «Campañas» (F8).
 */
export function buildCoachPaletteItems({
  locale = 'es', role = 'COACH', coachPlan = null, roster = [], invitationsVisible = false, analyticsVisible = false,
  badgesVisible = false, campaignsVisible = false,
} = {}) {
  const t = TEXT[lang(locale)];
  const items = [
    { id: 'view:roster', group: 'VIEWS', label: t.roster, keywords: both('roster'), action: { type: 'view', view: 'ROSTER' } },
    { id: 'view:today', group: 'VIEWS', label: t.today, keywords: both('today'), action: { type: 'view', view: 'TODAY' } },
    { id: 'view:board', group: 'VIEWS', label: t.board, keywords: both('board'), action: { type: 'view', view: 'TODAY', layout: 'board' } },
    { id: 'view:tracking', group: 'VIEWS', label: t.tracking, keywords: both('tracking'), action: { type: 'view', view: 'TRACKING' } },
    ...(analyticsVisible && role === 'COACH' && coachPlan === 'ELITE' ? [analyticsItem(t)] : []),
    ...(badgesVisible && role === 'COACH' && coachPlan === 'ELITE' ? [badgesItem(t)] : []),
    ...(campaignsVisible && role === 'COACH' && coachPlan === 'ELITE' ? [campaignsItem(t)] : []),
    { id: 'action:chat', group: 'ACTIONS', label: t.chat, keywords: both('chat'), action: { type: 'navigate', to: '/chat' } },
    { id: 'action:notifications', group: 'ACTIONS', label: t.notifications, keywords: both('notifications'), action: { type: 'navigate', to: '/coach/notifications' } },
    { id: 'action:settings', group: 'ACTIONS', label: t.settings, keywords: both('settings'), action: { type: 'navigate', to: '/coach/settings' } },
    { id: 'action:codes', group: 'ACTIONS', label: t.codes, keywords: both('codes'), action: { type: 'command', command: 'acquisition' } },
  ];
  if (invitationsVisible) {
    items.push({ id: 'action:invitations', group: 'ACTIONS', label: t.invitations, keywords: both('invitations'), action: { type: 'command', command: 'invitations' } });
  }
  for (const athlete of roster) {
    const name = String(athlete?.full_name || '').trim() || t.unnamed;
    for (const destination of athleteDestinations({ role, coachPlan, athlete })) {
      items.push({
        id: `athlete:${athlete.id}:${destination.key}`,
        group: 'ATHLETES',
        label: name,
        hint: t[destination.key],
        keywords: both(destination.key),
        action: { type: 'navigate', to: destination.to },
      });
    }
  }
  return items;
}

/**
 * Catálogo del Super Admin sobre lo que el panel ya cargó. Solo navegación y vistas: aprobar, suspender o borrar siguen en sus
 * botones con su confirmación habitual.
 */
export function buildAdminPaletteItems({ locale = 'es', coaches = [], pendingCoaches = [], athletes = [], requests = [] } = {}) {
  const t = TEXT[lang(locale)];
  const items = [
    { id: 'view:overview', group: 'VIEWS', label: t.adminOverview, keywords: both('adminOverview'), action: { type: 'view', view: 'DASHBOARD' } },
    { id: 'view:athletes', group: 'VIEWS', label: t.athletes, keywords: both('athletes'), action: { type: 'view', view: 'ATHLETES' } },
    { id: 'view:settings', group: 'VIEWS', label: t.adminSettings, keywords: both('adminSettings'), action: { type: 'view', view: 'SETTINGS' } },
    { id: 'view:metrics', group: 'VIEWS', label: t.metrics, keywords: both('metrics'), action: { type: 'view', view: 'METRICS' } },
    analyticsItem(t),
    campaignsItem(t),
    { id: 'action:refresh', group: 'ACTIONS', label: t.refresh, keywords: both('refresh'), action: { type: 'command', command: 'refresh' } },
    { id: 'action:requests', group: 'ACTIONS', label: t.requests, keywords: both('requests'), action: { type: 'command', command: 'requests' } },
    { id: 'action:approvals', group: 'ACTIONS', label: t.approvals, keywords: both('approvals'), action: { type: 'command', command: 'approvals' } },
  ];
  for (const coach of coaches) {
    const name = String(coach?.full_name || '').trim() || t.unknownCoach;
    const keywords = [coach?.email].filter((value) => typeof value === 'string' && value.includes('@'));
    items.push(
      { id: `coach:${coach.id}:athletes`, group: 'COACHES', label: name, hint: t.viewAthletes, keywords: [...keywords, ...both('viewAthletes')], action: { type: 'command', command: 'viewAthletes', value: coach.id } },
      { id: `coach:${coach.id}:detail`, group: 'COACHES', label: name, hint: t.coachDetail, keywords: [...keywords, ...both('coachDetail')], action: { type: 'command', command: 'coachDetail', value: coach.id } },
    );
  }
  for (const coach of pendingCoaches) {
    const name = String(coach?.full_name || '').trim() || t.unknownCoach;
    const keywords = [coach?.email].filter((value) => typeof value === 'string' && value.includes('@'));
    items.push({ id: `pending:${coach.id}`, group: 'COACHES', label: name, hint: t.pendingCoach, keywords: [...keywords, ...both('pendingCoach')], action: { type: 'command', command: 'approvals' } });
  }
  for (const athlete of athletes) {
    const name = String(athlete?.full_name || '').trim();
    if (!name) continue;
    items.push({ id: `athlete:${athlete.id}`, group: 'ATHLETES', label: name, hint: t.athleteDirectory, keywords: both('athletes'), action: { type: 'command', command: 'athleteDirectory', value: name } });
  }
  for (const request of requests) {
    const name = String(request?.coach_data?.full_name || '').trim() || t.unknownCoach;
    items.push({ id: `request:${request.id}`, group: 'REQUESTS', label: name, hint: t.request, keywords: both('requests'), action: { type: 'command', command: 'request', value: request.id } });
  }
  return items;
}

/** Entradas visibles sin consulta: vistas y acciones (en su orden). */
export const paletteDefaults = (items) => items.filter((item) => item.group === 'VIEWS' || item.group === 'ACTIONS');

/** Resultados de la paleta para una consulta (≥ 2 caracteres útiles), en orden determinista. */
export function searchPalette(items, query, { limit = 40 } = {}) {
  return rankEntries(items, query, { limit, groupOrder: PALETTE_GROUPS });
}
