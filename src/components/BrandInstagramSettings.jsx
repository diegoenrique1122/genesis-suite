// F7.2b · «Instagram de tu marca (opcional)» dentro de «Acceso de tu marca · Élite». Escribe `coaches_profile.instagram_handle`
// del propio coach; la guarda de marca blanca de F6 lo rechaza en el servidor si el plan no es Élite. Valida antes de guardar.
import { useId, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useTheme } from '../contexts/ThemeContext';
import { instagramErrorMessage, instagramProfileUrl, normalizeInstagramHandle } from '../utils/instagramHandle.js';

const COPY = {
  es: {
    form: 'Instagram de tu marca',
    label: 'Instagram de tu marca (opcional)',
    help: 'Aparece como @usuario en la tarjeta de tu marca del portal de tus atletas y en el pie de sus reportes PDF. Solo en el plan Élite. Déjalo vacío para no mostrarlo.',
    placeholder: '@tumarca',
    preview: 'Así se verá:',
    newTab: '(se abre en una pestaña nueva)',
    save: 'Guardar Instagram',
    saving: 'Guardando…',
    saved: 'Instagram de tu marca guardado.',
    cleared: 'Instagram de tu marca retirado.',
    eliteRequired: 'Solo el plan Élite puede mostrar el Instagram de su marca.',
    failed: 'No se guardó el Instagram: ',
  },
  en: {
    form: 'Your brand Instagram',
    label: 'Your brand Instagram (optional)',
    help: 'Shown as @username on your brand card in your athletes’ portal and in the footer of their PDF reports. Elite plan only. Leave it empty to hide it.',
    placeholder: '@yourbrand',
    preview: 'Preview:',
    newTab: '(opens in a new tab)',
    save: 'Save Instagram',
    saving: 'Saving…',
    saved: 'Your brand Instagram was saved.',
    cleared: 'Your brand Instagram was removed.',
    eliteRequired: 'Only the Elite plan can show its brand Instagram.',
    failed: 'Instagram was not saved: ',
  },
};

const display = (stored) => {
  const result = normalizeInstagramHandle(stored);
  if (result.ok) return result.value ? `@${result.value}` : '';
  return typeof stored === 'string' ? stored : '';
};

export default function BrandInstagramSettings({ coach, onSaved }) {
  const { locale } = useLocale();
  const text = COPY[locale] || COPY.es;
  const { applyBrandInstagram } = useTheme();
  const id = useId();
  const [value, setValue] = useState(() => display(coach?.instagram_handle));
  const [saved, setSaved] = useState(() => normalizeInstagramHandle(coach?.instagram_handle).value ?? null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const result = normalizeInstagramHandle(value);
  const error = result.ok ? '' : instagramErrorMessage(result.error, locale);
  const url = result.ok && result.value ? instagramProfileUrl(result.value) : null;
  const unchanged = result.ok && (result.value ?? null) === saved;
  const inputId = `${id}-instagram`;
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;

  async function save(event) {
    event.preventDefault();
    if (busy || !result.ok || unchanged || !coach?.id) return;
    setBusy(true);
    setStatus(null);
    try {
      const { data, error: saveError } = await supabase.from('coaches_profile')
        .update({ instagram_handle: result.value })
        .eq('id', coach.id).eq('user_id', coach.user_id)
        .select('id, instagram_handle').single();
      if (saveError) throw saveError;
      if (data?.id !== coach.id) throw new Error(text.failed);
      const stored = normalizeInstagramHandle(data.instagram_handle).value ?? null;
      setSaved(stored);
      setValue(stored ? `@${stored}` : '');
      applyBrandInstagram?.(coach.id, stored);
      onSaved?.(data);
      setStatus({ type: 'success', message: stored ? text.saved : text.cleared });
    } catch (saveError) {
      const elite = /WHITE_LABEL_ELITE_REQUIRED/.test(`${saveError?.message ?? ''} ${saveError?.details ?? ''}`);
      setStatus({ type: 'error', message: elite ? text.eliteRequired : text.failed + (saveError?.message || '') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate aria-label={text.form} className="genesis-brand-instagram space-y-2" data-testid="brand-instagram-form">
      <label htmlFor={inputId} className="block text-sm font-bold">{text.label}</label>
      <p id={helpId} className="text-xs genesis-brand-instagram__help">{text.help}</p>
      <input
        id={inputId}
        type="text"
        value={value}
        onChange={(event) => { setValue(event.target.value); setStatus(null); }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${helpId} ${errorId}` : helpId}
        placeholder={text.placeholder}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={80}
        className="genesis-workflow-input"
      />
      <p id={errorId} className="text-xs genesis-brand-instagram__error" aria-live="polite">{error}</p>
      {url ? (
        <p className="text-xs genesis-brand-instagram__preview">
          {text.preview}{' '}
          <a href={url} target="_blank" rel="noopener noreferrer">
            @{result.value}
            <ExternalLink size={12} aria-hidden="true" />
            <span className="sr-only"> {text.newTab}</span>
          </a>
        </p>
      ) : null}
      <button type="submit" disabled={busy || !result.ok || unchanged} className="genesis-workflow-primary">
        {busy ? text.saving : text.save}
      </button>
      {status ? (
        <p role="status" className={`text-sm ${status.type === 'error' ? 'genesis-brand-instagram__error' : ''}`}>{status.message}</p>
      ) : null}
    </form>
  );
}
