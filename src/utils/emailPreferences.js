// F6.3 · Preferencias de correo (sin envío de correos en esta fase), sin dependencias: se prueba en Node con un cliente falso.
// Tres categorías; decisiones expresas con idioma, versión del texto, origen y fecha registrados por la RPC
// public.genesis_email_preferences (autoridad de servidor). B2B (coach): OPERATIONAL y ARTICLES_OFFERS. B2B2C (atleta):
// además COACH_FOLLOW_UP. Lo promocional nunca viene marcado.
export const EMAIL_TEXT_VERSION = 'email-2026-12-v1';
export const EMAIL_CATEGORIES = Object.freeze({
  B2B: Object.freeze(['OPERATIONAL', 'ARTICLES_OFFERS']),
  B2B2C: Object.freeze(['OPERATIONAL', 'COACH_FOLLOW_UP', 'ARTICLES_OFFERS']),
});
export const SIGNUP_EMAIL_KEY = 'genesis_email_signup';
const lang = (locale) => (locale === 'en' ? 'en' : 'es');

export async function emailPreferencesRpc(client, action, payload = {}) {
  const { data, error } = await client.rpc('genesis_email_preferences', { p_action: action, p_payload: payload });
  if (error) throw error;
  return data;
}

export const setPayload = ({ changes, locale, source = 'SETTINGS' }) => ({ locale: lang(locale), text_version: EMAIL_TEXT_VERSION, source, changes });
export const unsubscribePayload = ({ locale }) => ({ locale: lang(locale), text_version: EMAIL_TEXT_VERSION });

/** Diferencias entre lo guardado y el borrador (para enviar solo cambios reales). */
export function preferenceChanges(saved, draft, audience) {
  return (EMAIL_CATEGORIES[audience] ?? []).filter((category) => typeof draft?.[category] === 'boolean'
    && draft[category] !== Boolean(saved?.[category]?.granted)).map((category) => ({ category, granted: draft[category] }));
}

// ------------------------------------------------------------------------------------------------ alta
/** Metadatos del alta: solo lo que la persona marcó (casillas sin marcar por defecto), con idioma y versión del texto. */
export function signupEmailMetadata({ audience, coachFollowUp = false, articlesOffers = false, locale }) {
  const choice = { v: EMAIL_TEXT_VERSION, locale: lang(locale), articlesOffers: articlesOffers === true };
  if (audience === 'B2B2C') choice.coachFollowUp = coachFollowUp === true;
  return { [SIGNUP_EMAIL_KEY]: choice };
}

/** Cambios a registrar con origen SIGNUP a partir de los metadatos del alta (nada si no hay elección válida). */
export function signupChanges(meta, audience) {
  const choice = meta?.[SIGNUP_EMAIL_KEY];
  if (!choice || typeof choice !== 'object' || choice.v !== EMAIL_TEXT_VERSION) return null;
  const changes = [];
  if (EMAIL_CATEGORIES[audience]?.includes('COACH_FOLLOW_UP') && typeof choice.coachFollowUp === 'boolean') {
    changes.push({ category: 'COACH_FOLLOW_UP', granted: choice.coachFollowUp });
  }
  if (typeof choice.articlesOffers === 'boolean') changes.push({ category: 'ARTICLES_OFFERS', granted: choice.articlesOffers });
  return changes.length ? { locale: lang(choice.locale), changes } : null;
}

/**
 * Registra en el servidor la elección hecha en el alta (primera sesión) y la retira de los metadatos. Si falla, se reintenta
 * en la siguiente sesión; nunca bloquea la entrada. Una preferencia ya decidida en Ajustes no se sobrescribe.
 * Devuelve NONE | APPLIED | NOT_APPLICABLE | RETRY.
 */
export async function applySignupEmailChoiceWith(session, client) {
  const meta = session?.user?.user_metadata;
  if (!meta?.[SIGNUP_EMAIL_KEY]) return 'NONE';
  try {
    const current = await emailPreferencesRpc(client, 'READ');
    const pending = signupChanges(meta, current?.audience);
    const changes = (pending?.changes ?? []).filter((change) => !current?.preferences?.[change.category]?.explicit);
    if (pending && changes.length) {
      await emailPreferencesRpc(client, 'SET', setPayload({ changes, locale: pending.locale, source: 'SIGNUP' }));
    }
    await client.auth.updateUser({ data: { [SIGNUP_EMAIL_KEY]: null } });
    return 'APPLIED';
  } catch (error) {
    // Super Admin no tiene preferencias de correo de cliente: se retira la elección pendiente para no reintentar siempre.
    if (String(error?.message ?? '').includes('GENESIS_EMAIL_PREFERENCES_NOT_APPLICABLE')) {
      await client.auth.updateUser({ data: { [SIGNUP_EMAIL_KEY]: null } }).catch(() => {});
      return 'NOT_APPLICABLE';
    }
    return 'RETRY';
  }
}
