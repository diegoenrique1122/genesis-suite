// F7.4 de diciembre · Única puerta del cliente a las insignias personalizadas (RPC genesis_coach_badges).
// Solo la llaman el gestor «Insignias» del Command Center, el diálogo «Otorgar insignia» y la vitrina «Mis insignias», y solo
// al abrirse. «Hoy», el tablero de flujo, la analítica, el portal y la ficha no la llaman al cargar.
// `client` permite el cliente en memoria del Modo Ejemplo (F7.3). Devuelve siempre { data } o { error } (nunca lanza).
import {
  BADGE_RPC, archivePayload, awardPayload, templatePayload, updatePayload,
} from '../utils/coachBadges.js';

export async function callCoachBadges(client, action, payload = {}) {
  try {
    const { data, error } = await client.rpc(BADGE_RPC, { p_action: action, p_payload: payload });
    if (error) return { error };
    return { data };
  } catch (error) {
    return { error };
  }
}

export const loadCoachBadges = (client) => callCoachBadges(client, 'COACH_OVERVIEW');
export const loadBadgeRecipients = (client, athleteId = null) => callCoachBadges(client, 'COACH_RECIPIENTS', athleteId ? { athleteId } : {});
export const loadCoachAwards = (client, { athleteId = null, page = 0 } = {}) => callCoachBadges(client, 'COACH_AWARDS', { ...(athleteId ? { athleteId } : {}), page });
export const createBadgeTemplate = (client, value) => callCoachBadges(client, 'TEMPLATE_CREATE', templatePayload(value));
export const updateBadgeTemplate = (client, template, value) => callCoachBadges(client, 'TEMPLATE_UPDATE', updatePayload(template, value));
export const archiveBadgeTemplate = (client, template) => callCoachBadges(client, 'TEMPLATE_ARCHIVE', archivePayload(template));
export const restoreBadgeTemplate = (client, template) => callCoachBadges(client, 'TEMPLATE_RESTORE', archivePayload(template));
export const awardBadge = (client, request) => callCoachBadges(client, 'AWARD', awardPayload(request));
export const loadMyBadges = (client) => callCoachBadges(client, 'MY_BADGES');
export const markBadgeSeen = (client, awardId) => callCoachBadges(client, 'MARK_SEEN', { awardId });
