// F7.3 de diciembre · Acciones del Modo Ejemplo fuera de los paneles: qué hace cada salida del panel del coach con la demo
// activa. Todo lo que guardaría, aprobaría, enviaría, invitaría, exportaría datos reales o abriría una ficha o un chat queda
// «deshabilitado en modo ejemplo»; solo cambiar de vista (y lo que vive en la memoria de la demo) sigue funcionando.
import { guidanceText } from './guidanceText.js';

/** Inventario de salidas del panel del coach y su comportamiento en la demo (lo documenta el informe y lo prueban las unitarias). */
export const DEMO_EXITS = Object.freeze({
  VIEW_SWITCH: 'ALLOWED',
  LAYOUT_SWITCH: 'ALLOWED',
  TRIAGE_SNOOZE: 'MEMORY',
  TRIAGE_DISMISS: 'MEMORY',
  TRIAGE_REOPEN: 'MEMORY',
  TRIAGE_FILTERS: 'MEMORY',
  ANALYTICS_FILTERS: 'MEMORY',
  ANALYTICS_DETAIL: 'MEMORY',
  ANALYTICS_EXPORT: 'EXAMPLE_FILE',
  // F7.4: «Insignias» (cartera Élite): crear, editar, archivar, restaurar y otorgar viven en la memoria de la demo.
  BADGES_TEMPLATES: 'MEMORY',
  BADGES_AWARD: 'MEMORY',
  TRIAGE_REVIEW: 'BLOCKED',
  TRIAGE_CHAT_ACTIONS: 'BLOCKED',
  BOARD_OPEN_FILE: 'BLOCKED',
  ROSTER_OPEN_FILE: 'BLOCKED',
  TRACKING_OPEN_FILE: 'BLOCKED',
  COMMUNICATIONS: 'BLOCKED',
  ACQUISITION_CODES: 'BLOCKED',
  INVITATIONS: 'HIDDEN',
  SETTINGS: 'BLOCKED',
  NOTIFICATIONS: 'BLOCKED',
  PALETTE_NAVIGATION: 'BLOCKED',
  SIGN_OUT: 'REAL',
  INACTIVITY: 'REAL',
});

/**
 * Paleta en la demo: las vistas siguen funcionando; las acciones del catálogo real y los atletas ficticios se marcan como
 * bloqueados (sin destino). Ningún elemento lleva una ruta: no hay forma de navegar a una ficha, un chat o los ajustes.
 */
export function demoPaletteItems(items = [], roster = [], locale = 'es') {
  const t = guidanceText(locale);
  const base = items
    .filter((item) => item.group !== 'ATHLETES')
    .map((item) => (item.action?.type === 'view' ? item : { ...item, action: { type: 'demo-blocked', label: item.label } }));
  const athletes = roster.map((athlete) => ({
    id: `demo:${athlete.id}`,
    group: 'ATHLETES',
    label: athlete.full_name,
    hint: t.demoAthleteHint,
    keywords: [],
    action: { type: 'demo-blocked', label: t.demoFile },
  }));
  return [...base, ...athletes];
}
