// F8 de diciembre · Crear o editar el BORRADOR de una campaña: nombre interno, audiencia y contenido en español e inglés
// (asunto, texto de vista previa, mensaje en texto y botón opcional con enlace https), con contadores, validación en vivo (la
// misma regla que el servidor) y vista previa aislada. Guardar no envía nada; programar es un paso aparte con revisión.
// Si otra pestaña guardó antes (CAMPAIGN_CONFLICT), se carga la versión actual y se conserva lo escrito para revisarlo.
import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useNativeDialog } from '../ui/useNativeDialog.js';
import EmailPreview from './EmailPreview.jsx';
import { getCampaign, saveCampaign } from '../../services/emailStudioService.js';
import {
  CAMPAIGN_FIELDS, CAMPAIGN_LIMITS, charCount, contentFieldMessage, draftErrors, draftMatches, editableContent,
  emailStudioErrorCode, emailStudioErrorMessage, emailStudioText, segmentLabel,
} from '../../utils/emailStudio.js';

const draftOf = (campaign, segments) => ({
  name: campaign?.name ?? '',
  segment: campaign?.draft?.audience?.segment ?? campaign?.segment ?? segments[0],
  content: editableContent(campaign?.draft?.content ?? {}),
});

export default function CampaignEditorDialog({ client, open, scope, brand, segments, campaign = null, locale, onClose, onSaved }) {
  const t = emailStudioText(locale);
  // Al abrir, el foco va al nombre (no al botón de cerrar que elegiría el navegador).
  const nameRef = useRef(null);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose, { initialFocus: nameRef });
  const [current, setCurrent] = useState(campaign);
  const [draft, setDraft] = useState(() => draftOf(campaign, segments));
  const [contentLocale, setContentLocale] = useState(locale === 'en' ? 'en' : 'es');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const pending = useRef(false);
  const mode = current ? 'edit' : 'create';

  const errors = useMemo(() => draftErrors(draft), [draft]);
  const contentError = errors.content;
  const [errorLocale, errorField] = String(contentError || '').split('.');
  const fieldInvalid = (field) => Boolean(contentError) && errorLocale === contentLocale
    && (errorField === field || (errorField === 'cta' && (field === 'cta_label' || field === 'cta_url')));
  const showNameError = touched && errors.name;

  const set = (patch) => { setDraft((value) => ({ ...value, ...patch })); setError(null); };
  const setField = (field, value) => setDraft((state) => ({
    ...state, content: { ...state.content, [contentLocale]: { ...state.content[contentLocale], [field]: value } },
  }));

  const save = async (event) => {
    event.preventDefault();
    setTouched(true);
    if (errors.name || errors.content || pending.current) return;
    if (mode === 'edit' && draftMatches(current, draft)) {
      onSaved?.(current, { unchanged: true });
      return;
    }
    pending.current = true;
    setSaving(true);
    setError(null);
    const response = await saveCampaign(client, {
      id: current?.id ?? null, draftVersion: current?.draftVersion ?? null, name: draft.name, content: draft.content, segment: draft.segment,
    });
    pending.current = false;
    setSaving(false);
    if (response.error) {
      const code = emailStudioErrorCode(response.error);
      setError(code);
      if (code.code === 'CAMPAIGN_CONFLICT' && current?.id) {
        const fresh = await getCampaign(client, current.id);
        if (fresh.data) setCurrent(fresh.data);
      }
      return;
    }
    setCurrent(response.data);
    onSaved?.(response.data, { unchanged: false });
  };

  const fieldId = (field) => `email-campaign-${field}`;
  const limitOf = (field) => CAMPAIGN_LIMITS[field];
  const value = (field) => draft.content[contentLocale][field];

  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-cb__dialog genesis-cb__dialog--wide genesis-cb__dialog--sheet"
      aria-labelledby="email-campaign-editor-title" data-testid="email-campaign-editor">
      <div className="genesis-cb__dialog-head">
        <h2 id="email-campaign-editor-title">{mode === 'edit' ? t.editorEdit : t.editorNew}</h2>
        <button type="button" className="genesis-ca__icon-button" onClick={onClose} aria-label={t.close}><X size={16} aria-hidden="true" /></button>
      </div>
      <form className="genesis-cb__dialog-body genesis-em__editor" onSubmit={(event) => void save(event)} noValidate>
        <div className="genesis-cb__editor-fields">
          <div className="genesis-cb__field">
            <label className="genesis-cb__label" htmlFor={fieldId('name')}>{t.name}</label>
            <input id={fieldId('name')} ref={nameRef} value={draft.name} maxLength={120} autoComplete="off"
              onChange={(event) => set({ name: event.target.value })} aria-invalid={showNameError ? 'true' : undefined}
              aria-describedby={`${fieldId('name')}-hint`} data-testid="email-campaign-name" />
            <span id={`${fieldId('name')}-hint`} className="genesis-cb__counter" data-state={showNameError ? 'error' : undefined}>
              {showNameError ? emailStudioErrorMessage({ code: 'CAMPAIGN_NAME_INVALID', detail: null }, locale) : t.nameHint}
            </span>
          </div>
          <div className="genesis-cb__field">
            <label className="genesis-cb__label" htmlFor={fieldId('segment')}>{t.segment}</label>
            <select id={fieldId('segment')} value={draft.segment} onChange={(event) => set({ segment: event.target.value })}
              data-testid="email-campaign-segment">
              {segments.map((segment) => <option key={segment} value={segment}>{segmentLabel(segment, locale)}</option>)}
            </select>
          </div>
          <fieldset className="genesis-cb__fieldset">
            <legend className="genesis-cb__label">{t.language}</legend>
            <div className="genesis-ca__segmented" role="group" aria-label={t.language} data-testid="email-campaign-locale">
              {['es', 'en'].map((option) => (
                <button key={option} type="button" aria-pressed={contentLocale === option} onClick={() => setContentLocale(option)}
                  data-value={option}>
                  {option === 'es' ? 'Español' : 'English'}
                </button>
              ))}
            </div>
            <span className="genesis-cb__note">{t.languageHint}</span>
          </fieldset>
          {CAMPAIGN_FIELDS.map((field) => {
            const count = charCount(value(field));
            const over = count > limitOf(field);
            const Control = field === 'body' ? 'textarea' : 'input';
            return (
              <div key={field} className="genesis-cb__field">
                <label className="genesis-cb__label" htmlFor={fieldId(field)}>{t.fields[field]}</label>
                <Control
                  id={fieldId(field)}
                  value={value(field)}
                  onChange={(event) => setField(field, event.target.value)}
                  rows={field === 'body' ? 9 : undefined}
                  type={field === 'cta_url' ? 'url' : undefined}
                  inputMode={field === 'cta_url' ? 'url' : undefined}
                  autoComplete="off"
                  spellCheck={field === 'cta_url' ? false : undefined}
                  aria-invalid={over || fieldInvalid(field) ? 'true' : undefined}
                  aria-describedby={`${fieldId(field)}-counter`}
                  data-testid={`email-campaign-${field}`}
                />
                <span id={`${fieldId(field)}-counter`} className="genesis-cb__counter" data-state={over ? 'error' : undefined}>
                  {t.counter(count, limitOf(field))}
                  {field === 'body' ? ` · ${t.bodyHint}` : ''}
                  {field === 'cta_url' ? ` · ${t.ctaHint}` : ''}
                </span>
              </div>
            );
          })}
          <p className="genesis-cb__hint">{t.contentRules}</p>
          <p role="alert" className="genesis-em__inline-error" data-testid="email-campaign-content-error">
            {contentError && (touched || contentError.endsWith('cta_url') || contentError.endsWith('.cta'))
              ? contentFieldMessage(contentError, locale) : ''}
          </p>
          {error ? (
            <p role="alert" className="genesis-cb__alert" data-testid="email-campaign-save-error">{emailStudioErrorMessage(error, locale)}</p>
          ) : null}
        </div>
        <EmailPreview scope={scope} content={draft.content} brand={brand} locale={locale} initialLocale={contentLocale}
          key={contentLocale} testId="email-campaign-preview" />
        <div className="genesis-cb__footer genesis-em__editor-footer">
          <button type="button" className="genesis-ca__button" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className="genesis-ca__button genesis-ca__button--primary" disabled={saving}
            aria-busy={saving ? 'true' : undefined} data-testid="email-campaign-save">
            {saving ? t.saving : t.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}
