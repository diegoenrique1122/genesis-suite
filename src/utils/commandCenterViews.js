// F7.1 · Vistas del Command Center y pestañas de la ficha en la URL (?view= / ?layout= / ?tab=), para que la recarga, los
// enlaces directos y Atrás/Adelante conserven la ubicación. Los valores desconocidos vuelven a la vista por defecto.
// F7.2 de diciembre: vista «Embudos y cohortes» (analytics) para Coach Élite y Super Admin; sus filtros (?ca=, ?range=,
// ?measure=, ?plan=) solo viven dentro de esa vista.
// F7.4 de diciembre: vista «Insignias» (badges) solo para el Coach Élite; el Super Admin no otorga insignias.
// F8 de diciembre: vista «Campañas» (campaigns) para el Coach Élite (sus atletas) y el Super Admin (coaches con permiso).

/** Parámetros de URL propios de «Embudos y cohortes»: se borran al salir de esa vista. Viven aquí (y no en
 * utils/commercialAnalytics.js) para que el módulo del panel no viaje en el fragmento compartido del Command Center. */
export const ANALYTICS_URL_KEYS = Object.freeze(['ca', 'range', 'measure', 'plan']);
export const COACH_VIEWS = Object.freeze({
  roster: 'ROSTER', today: 'TODAY', tracking: 'TRACKING', analytics: 'ANALYTICS', badges: 'BADGES', campaigns: 'CAMPAIGNS',
});
export const ADMIN_VIEWS = Object.freeze({
  overview: 'DASHBOARD', athletes: 'ATHLETES', settings: 'SETTINGS', metrics: 'METRICS', analytics: 'ANALYTICS', campaigns: 'CAMPAIGNS',
});
export const PROFILE_TABS = Object.freeze({
  overview: 'OVERVIEW', training: 'TRAINING', nutrition: 'NUTRITION', discipline: 'DISCIPLINE', gallery: 'GALLERY', history: 'HISTORY',
});
export const TODAY_LAYOUTS = Object.freeze(['list', 'board']);

const slugOf = (table, value) => Object.keys(table).find((key) => table[key] === value) || null;

/** Vista interna a partir del parámetro de la URL (o la primera del catálogo). */
export function viewFromParam(table, param) {
  return Object.hasOwn(table, String(param || '')) ? table[param] : Object.values(table)[0];
}

/** Parámetro de URL de una vista interna (o null si no existe). */
export const paramForView = (table, view) => slugOf(table, view);

/** Disposición de «Hoy»: lista (por defecto) o tablero. */
export const layoutFromParam = (param) => (param === 'board' ? 'board' : 'list');

/**
 * Nuevos parámetros de búsqueda al cambiar de vista. Conserva los ajenos; la vista por defecto no se escribe (URL limpia) y
 * `layout` solo se conserva en «Hoy» y los filtros de la analítica solo en su vista.
 */
export function nextViewParams(current, table, view, { layout } = {}) {
  const params = new URLSearchParams(current);
  const slug = paramForView(table, view);
  const fallback = Object.values(table)[0];
  if (!slug || view === fallback) params.delete('view');
  else params.set('view', slug);
  const keepLayout = table === COACH_VIEWS && view === 'TODAY';
  if (!keepLayout) params.delete('layout');
  else if (layout === 'board') params.set('layout', 'board');
  else if (layout === 'list') params.delete('layout');
  if (view !== 'ANALYTICS') for (const key of ANALYTICS_URL_KEYS) params.delete(key);
  return params;
}
