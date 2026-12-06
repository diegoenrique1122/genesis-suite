// F6.3 · Preferencias de correo: acceso con el cliente de la sesión. La lógica está en utils/emailPreferences.js.
import { supabase } from '../supabaseClient';
import { applySignupEmailChoiceWith, emailPreferencesRpc, setPayload, unsubscribePayload } from '../utils/emailPreferences.js';

export {
  EMAIL_CATEGORIES, EMAIL_TEXT_VERSION, preferenceChanges, signupChanges, signupEmailMetadata,
} from '../utils/emailPreferences.js';

export const readEmailPreferences = (client = supabase) => emailPreferencesRpc(client, 'READ');

/** changes: [{ category, granted }] solo con lo que cambió (el servidor ignora repeticiones). */
export function saveEmailPreferences({ changes, locale, source = 'SETTINGS', client = supabase }) {
  return emailPreferencesRpc(client, 'SET', setPayload({ changes, locale, source }));
}

export function unsubscribeEmail({ locale, client = supabase }) {
  return emailPreferencesRpc(client, 'UNSUBSCRIBE', unsubscribePayload({ locale }));
}

export const applySignupEmailChoice = (session, client = supabase) => applySignupEmailChoiceWith(session, client);
