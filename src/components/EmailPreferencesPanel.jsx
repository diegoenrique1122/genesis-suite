// F6.3 · Preferencias de correo en Ajustes (atleta B2B2C y coach B2B). Cada cambio se registra en el servidor con idioma,
// versión del texto, origen y fecha; la baja retira todo lo promocional en un paso. Esta fase no envía correos.
import { useEffect, useState } from 'react';
import { Loader2, Mail } from 'lucide-react';
import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext';
import {
  EMAIL_CATEGORIES, preferenceChanges, readEmailPreferences, saveEmailPreferences, unsubscribeEmail,
} from '../services/emailPreferencesService.js';

const LABELS = {
  OPERATIONAL: ['Avisos operativos', 'Cuenta, seguridad y cambios del servicio que necesitas conocer.'],
  COACH_FOLLOW_UP: ['Seguimiento de tu coach', 'Recordatorios y mensajes de seguimiento de tu coach por correo.'],
  ARTICLES_OFFERS: ['Artículos y ofertas', 'Contenidos, novedades y promociones de Genesis.'],
};
const SOURCE_LABELS = { SIGNUP: 'en el alta', SETTINGS: 'en Ajustes', UNSUBSCRIBE: 'por baja' };

export default function EmailPreferencesPanel({ brandColor = '#f59e0b' }) {
  const { locale } = useLocale();
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState({});
  const [status, setStatus] = useState('loading');
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let active = true;
    readEmailPreferences()
      .then((data) => { if (active) { setSaved(data); setDraft({}); setStatus('ready'); } })
      .catch((error) => { if (active) setStatus(String(error?.message ?? '').includes('NOT_APPLICABLE') ? 'not-applicable' : 'error'); });
    return () => { active = false; };
  }, []);

  if (status === 'not-applicable') return null;
  const audience = saved?.audience;
  const categories = EMAIL_CATEGORIES[audience] ?? [];
  const value = (category) => (typeof draft[category] === 'boolean' ? draft[category] : Boolean(saved?.preferences?.[category]?.granted));
  const changes = preferenceChanges(saved?.preferences, draft, audience);

  const run = async (operation, success) => {
    setStatus('saving');
    setMessage(null);
    try {
      const data = await operation();
      setSaved(data);
      setDraft({});
      setMessage({ text: success });
      setStatus('ready');
    } catch {
      setMessage({ error: true, text: 'No se pudieron guardar tus preferencias de correo.' });
      setStatus('ready');
    }
  };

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
              onChange={(event) => setDraft((current) => ({ ...current, [category]: event.target.checked }))} />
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
      {saved && (
        <>
          <p className="text-[11px] text-neutral-500">{uiText('Lo promocional solo se activa si lo marcas. Cada cambio queda registrado con su fecha, idioma y versión del texto.', locale)}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={status === 'saving' || changes.length === 0}
              onClick={() => run(() => saveEmailPreferences({ changes, locale }), 'Preferencias de correo guardadas.')}
              className="min-h-11 rounded-xl px-4 text-xs font-black uppercase tracking-widest text-black disabled:opacity-50" style={{ backgroundColor: brandColor }}>
              {uiText('Guardar correo', locale)}
            </button>
            <button type="button" disabled={status === 'saving'}
              onClick={() => run(() => unsubscribeEmail({ locale }), 'Baja registrada: solo quedan los avisos operativos.')}
              className="min-h-11 rounded-xl border border-neutral-700 px-4 text-xs font-bold text-neutral-200 underline-offset-2 hover:underline disabled:opacity-50">
              {uiText('Darme de baja de todo salvo los avisos operativos', locale)}
            </button>
          </div>
        </>
      )}
      {message && <p role={message.error ? 'alert' : 'status'} className={`text-xs ${message.error ? 'text-red-300' : 'text-neutral-300'}`}>{uiText(message.text, locale)}</p>}
    </fieldset>
  );
}
