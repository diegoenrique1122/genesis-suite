// F8 de diciembre · Única puerta del cliente a las RPC del motor de correos:
//   - genesis_email_studio: vista «Campañas» del Command Center (Coach Élite y Super Admin), solo al abrirse;
//   - genesis_email_consents: consentimientos con ámbito de coach y baja total en Ajustes.
// «Hoy», el tablero de flujo, la analítica, las insignias y la ficha no la llaman. `client` permite el cliente de memoria del
// Modo Ejemplo (F7.3). Devuelve siempre { data } o { error } (nunca lanza).
import {
  EMAIL_CONSENTS_RPC, EMAIL_STUDIO_RPC, campaignSavePayload, consentSetPayload, schedulePayload,
} from '../utils/emailStudio.js';

async function call(client, rpc, action, payload = {}) {
  try {
    const { data, error } = await client.rpc(rpc, { p_action: action, p_payload: payload });
    if (error) return { error };
    return { data };
  } catch (error) {
    return { error };
  }
}

export const callEmailStudio = (client, action, payload = {}) => call(client, EMAIL_STUDIO_RPC, action, payload);

export const loadEmailStudio = (client) => callEmailStudio(client, 'OVERVIEW');
export const setEmailRule = (client, trigger, enabled) => callEmailStudio(client, 'RULE_SET', { trigger, enabled: enabled === true });
export const saveCampaign = (client, draft) => callEmailStudio(client, 'CAMPAIGN_SAVE', campaignSavePayload(draft));
export const getCampaign = (client, id) => callEmailStudio(client, 'CAMPAIGN_GET', { campaign_id: id });
export const campaignAudience = (client, id) => callEmailStudio(client, 'CAMPAIGN_AUDIENCE', { campaign_id: id });
export const scheduleCampaign = (client, request) => callEmailStudio(client, 'CAMPAIGN_SCHEDULE', schedulePayload(request));
export const pauseCampaign = (client, id) => callEmailStudio(client, 'CAMPAIGN_PAUSE', { campaign_id: id });
export const resumeCampaign = (client, id) => callEmailStudio(client, 'CAMPAIGN_RESUME', { campaign_id: id });
export const cancelCampaign = (client, id) => callEmailStudio(client, 'CAMPAIGN_CANCEL', { campaign_id: id });
export const duplicateCampaign = (client, id) => callEmailStudio(client, 'CAMPAIGN_DUPLICATE', { campaign_id: id });
export const deleteCampaign = (client, id) => callEmailStudio(client, 'CAMPAIGN_DELETE', { campaign_id: id });
export const setEmailSettings = (client, changes) => callEmailStudio(client, 'SETTINGS_SET', changes);

export const readEmailConsents = (client) => call(client, EMAIL_CONSENTS_RPC, 'READ');
export const setEmailConsent = (client, request) => call(client, EMAIL_CONSENTS_RPC, 'SET', consentSetPayload(request));
/** Baja de todo salvo los avisos operativos: lo promocional de F6 y TODOS los consentimientos con ámbito de coach. */
export const unsubscribeAllEmail = (client, locale) => call(client, EMAIL_CONSENTS_RPC, 'UNSUBSCRIBE_ALL', { locale: locale === 'en' ? 'en' : 'es' });
