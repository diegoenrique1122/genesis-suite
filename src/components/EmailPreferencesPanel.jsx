// F6.3 · Preferencias de correo en Ajustes (atleta B2B2C y coach B2B). Cada cambio se registra en el servidor con idioma,
// versión del texto, origen y fecha; la baja retira todo lo promocional en un paso.
// F8 de diciembre (aditivo): si el motor de correos está instalado, el atleta ve además los permisos con ámbito de SU coach
// actual («Seguimiento por correo» y «Ofertas y novedades», revocables y separados de F6) y «Darme de baja de todo» retira
// también esos permisos y omite lo pendiente (RPC de permisos de correo). Sin F8 instalado, todo sigue exactamente como en F6.
import { useEffect, useState } from 'react';
import { Loader2, Mail } from 'lucide-react';
import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext';
import { supabase } from '../supabaseClient';
import {
  EMAIL_CATEGORIES, preferenceChanges, readEmailPreferences, saveEmailPreferences, unsubscribeEmail,
} from '../services/emailPreferencesService.js';
import { readEmailConsents, setEmailConsent, unsubscribeAllEmail } from '../services/emailStudioService.js';
import { CONSENT_PURPOSES, consentText, emailStudioErrorCode, emailStudioErrorMessage, formatWhen } from '../utils/emailStudio.js';

const LABELS = {
  OPERATIONAL: ['Avisos operativos', 'Cuenta, seguridad y cambios del servicio que necesitas conocer.'],
  COACH_FOLLOW_UP: ['Seguimiento de tu coach', 'Recordatorios y mensajes de seguimiento de tu coach por correo.'],
  ARTICLES_OFFERS: ['Artículos y ofertas', 'Contenidos, novedades y promociones de Genesis.'],
};
const SOURCE_LABELS = { SIGNUP: 'en el alta', SETTINGS: 'en Ajustes', UNSUBSCRIBE: 'por baja' };

// Permisos con ámbito de coach (F8). null = módulo no instalado o no aplicable: la sección no aparece.
async function readScoped() {
  const response = await readEmailConsents(supabase);
  if (response.error) return null;
  return response.data && typeof response.data === 'object' ? response.data : null;
}

class ScopedError extends Error {
  constructor(error) {
    super('GENESIS_EMAIL_SCOPED');
    this.scoped = emailStudioErrorCode(error);
  }
}

export default function EmailPreferencesPanel({ brandColor = '#f59e0b' }) {
  const { locale } = useLocale();
  const ct = consentText(locale);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState({});
  const [scoped, setScoped] = useState(null);
  const [scopedDraft, setScopedDraft] = useState({});
  const [status, setStatus] = useState('loading');
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([readEmailPreferences(), readScoped()])
      .then(([data, consents]) => {
        if (!active) return;
        setSaved(data);
        setDraft({});
        setScoped(consents);
        setScopedDraft({});
        setStatus('ready');
      })
      .catch((error) => { if (active) setStatus(String(error?.message ?? '').includes('NOT_APPLICABLE') ? 'not-applicable' : 'error'); });
    return () => { active = false; };
  }, []);

  if (status === 'not-applicable') return null;
  const audience = saved?.audience;
  const categories = EMAIL_CATEGORIES[audience] ?? [];
  const value = (category) => (typeof draft[category] === 'boolean' ? draft[category] : Boolean(saved?.preferences?.[category]?.granted));
  const changes = preferenceChanges(saved?.preferences, draft, audience);

  const coach = scoped?.role === 'ATHLETE' && scoped.coach?.id ? scoped.coach : null;
  const scopedSaved = (purpose) => Boolean(scoped?.consents?.[purpose]?.granted);
  const scopedValue = (purpose) => (typeof scopedDraft[purpose] === 'boolean' ? scopedDraft[purpose] : scopedSaved(purpose));
  const scopedChanges = coach ? CONSENT_PURPOSES.filter((purpose) => typeof scopedDraft[purpose] === 'boolean'
    && scopedDraft[purpose] !== scopedSaved(purpose)) : [];
  // Activar el seguimiento del coach exige la categoría «Seguimiento de tu coach» de F6 (marcada aquí o ya guardada).
  const followUpCategory = value('COACH_FOLLOW_UP');
  const scopedDisabled = (purpose) => status === 'saving' || (!scopedSaved(purpose) && (!coach?.eligible
    || (purpose === 'COACH_FOLLOW_UP' && !followUpCategory)));

  const reload = async () => {
    const [data, consents] = await Promise.all([readEmailPreferences(), readScoped()]);
    setSaved(data);
    setDraft({});
    setScoped(consents);
    setScopedDraft({});
  };

  const run = async (operation, success) => {
    setStatus('saving');
    setMessage(null);
    try {
      await operation();
      await reload();
      setMessage({ text: success });
    } catch (error) {
      const detail = error instanceof ScopedError ? emailStudioErrorMessage(error.scoped, locale) : null;
      setMessage({ error: true, text: detail || 'No se pudieron guardar tus preferencias de correo.', raw: Boolean(detail) });
      try { await reload(); } catch { /* se conserva lo ya cargado */ }
    }
    setStatus('ready');
  };

  // Primero F6 (el seguimiento con ámbito exige su categoría) y después los permisos con ámbito de coach.
  const saveAll = async () => {
    if (changes.length) await saveEmailPreferences({ changes, locale });
    for (const purpose of scopedChanges) {
      const response = await setEmailConsent(supabase, { purpose, granted: scopedDraft[purpose], coachId: coach.id, locale });
      if (response.error) throw new ScopedError(response.error);
    }
  };

  // Con F8 instalado, la baja total también retira los permisos con ámbito de coach y omite lo pendiente; si no, la de F6.
  const unsubscribeAll = async () => {
    if (scoped) {
      const response = await unsubscribeAllEmail(supabase, locale);
      if (!response.error) return;
      if (emailStudioErrorCode(response.error).code !== 'UNAVAILABLE') throw new ScopedError(response.error);
    }
    await unsubscribeEmail({ locale });
  };

  const pending = changes.length + scopedChanges.length;

  return (
    <fieldset className="space-y-3" data-testid="email-preferences">
      <legend className="mb-3 flex items-center gap-2 text-xs font-black uppercase tracking-widest text-neutral-300">
        <Mail size={16} style={{ color: brandColor }} aria-hidden="true" />{uiText('Correo electrónico', locale)}
      </legend>
      {status === 'loading' && <p className="flex items-center gap-2 text-xs text-neutral-400" role="status"><Loader2 size={14} className="animate-spin" aria-hidden="true" />{uiText('Cargando preferencias de correo…', locale)}</p>}
      {status === 'error' && <p className="text-xs text-red-300" role="alert">{uiText('No se pudieron cargar tus preferencias de correo.', locale)}</p>}
      {saved && categories.map((category) => {
        const entry = saved.preferences?.[category];
        return (
          <label key={category} className="flex items-start gap-3 rounded-xl border border-neutral-700 bg-black p-3 text-left">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={value(category)} disabled={status === 'saving'}
              onChange={(event) => setDraft((current) => ({ ...current, [category]: event.target.checked }))}
              data-testid={`email-preference-${category}`} />
            <span>
              <span className="block text-sm font-bold text-white">{uiText(LABELS[category][0], locale)}</span>
              <span className="block text-xs text-neutral-400">{uiText(LABELS[category][1], locale)}</span>
              {entry?.explicit && entry.decidedAt && (
                <span className="mt-1 block text-[11px] text-neutral-500">
                  {uiText('Decidido ', locale)}{uiText(SOURCE_LABELS[entry.source] ?? '', locale)}{' · '}
                  {new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { dateStyle: 'medium' }).format(new Date(entry.decidedAt))}
                </span>
              )}
            </span>
          </label>
        );
      })}
      {saved && coach ? (
        <div className="genesis-em-consent" data-testid="email-coach-consents" data-eligible={String(Boolean(coach.eligible))}>
          <p className="genesis-em-consent__title">{ct.title(coach.name || 'Coach')}</p>
          <p className="genesis-em-consent__note">{ct.intro(coach.name || 'Coach')}</p>
          {!coach.eligible ? <p className="genesis-em-consent__note" data-testid="email-coach-consents-ineligible">{ct.notEligible}</p> : null}
          {CONSENT_PURPOSES.map((purpose) => {
            const entry = scoped?.consents?.[purpose];
            const needsFollowUp = purpose === 'COACH_FOLLOW_UP' && coach.eligible && !followUpCategory && !scopedSaved(purpose);
            return (
              <label key={purpose} className="flex items-start gap-3 rounded-xl border border-neutral-700 bg-black p-3 text-left"
                data-testid="email-coach-consent" data-purpose={purpose}>
                <input type="checkbox" className="mt-1 h-4 w-4" checked={scopedValue(purpose)} disabled={scopedDisabled(purpose)}
                  onChange={(event) => setScopedDraft((current) => ({ ...current, [purpose]: event.target.checked }))}
                  data-testid={`email-coach-consent-${purpose}`} />
                <span>
                  <span className="block text-sm font-bold text-white">{ct[purpose][0]}</span>
                  <span className="block text-xs text-neutral-400">{ct[purpose][1]}</span>
                  {needsFollowUp ? <span className="mt-1 block text-[11px] text-neutral-400">{ct.needsFollowUp}</span> : null}
                  {entry?.decidedAt ? (
                    <span className="mt-1 block text-[11px] text-neutral-500">
                      {entry.source === 'REASSIGNMENT' ? ct.reassigned : ct.decided(formatWhen(entry.decidedAt, locale))}
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      ) : null}
      {saved && (
        <>
          <p className="text-[11px] text-neutral-500">{uiText('Lo promocional solo se activa si lo marcas. Cada cambio queda registrado con su fecha, idioma y versión del texto.', locale)}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={status === 'saving' || pending === 0}
              onClick={() => run(saveAll, 'Preferencias de correo guardadas.')}
              className="min-h-11 rounded-xl px-4 text-xs font-black uppercase tracking-widest text-black disabled:opacity-50" style={{ backgroundColor: brandColor }}
              data-testid="email-preferences-save">
              {uiText('Guardar correo', locale)}
            </button>
            <button type="button" disabled={status === 'saving'}
              onClick={() => run(unsubscribeAll, 'Baja registrada: solo quedan los avisos operativos.')}
              className="min-h-11 rounded-xl border border-neutral-700 px-4 text-xs font-bold text-neutral-200 underline-offset-2 hover:underline disabled:opacity-50"
              data-testid="email-unsubscribe-all">
              {uiText('Darme de baja de todo salvo los avisos operativos', locale)}
            </button>
          </div>
        </>
      )}
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={`text-xs ${message.error ? 'text-red-300' : 'text-neutral-300'}`} data-testid="email-preferences-message">
          {message.raw ? message.text : uiText(message.text, locale)}
        </p>
      )}
    </fieldset>
  );
}
