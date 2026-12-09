// F7.4 de diciembre · Crear o editar una insignia del Coach Élite, con vista previa en vivo y ejemplos editables.
// La validación replica la del servidor (título 3–48, descripción ≤ 140, icono y color de catálogos cerrados) y el servidor
// decide al guardar (tope de 24, título único entre las activas, revisión). Editar sin cambios no llama al servidor.
// Si otra pestaña cambió la insignia (TEMPLATE_STALE), se carga la versión actual y se conserva lo escrito para revisarlo.
import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useNativeDialog } from '../ui/useNativeDialog.js';
import BadgeMedallion from './BadgeMedallion.jsx';
import { BADGE_ICON_COMPONENTS } from './badgeIcons.js';
import { createBadgeTemplate, updateBadgeTemplate } from '../../services/coachBadgesService.js';
import {
  BADGE_ACCENTS, BADGE_ICONS, BADGE_LIMITS, badgeColors, badgeContentHint, badgeErrorCode, badgeErrorMessage, badgeExamples,
  badgeText, charCount, draftMatchesTemplate, fieldErrorText, singleLine, validateTemplateDraft,
} from '../../utils/coachBadges.js';

const emptyDraft = { title: '', description: '', icon: 'MEDAL', accent: 'GOLD' };
const draftOf = (template) => (template
  ? { title: template.title, description: template.description || '', icon: template.icon, accent: template.accent }
  : { ...emptyDraft });

export default function BadgeTemplateEditor({ client, open, template = null, onClose, onSaved, onStale }) {
  const { locale } = useLocale();
  const { theme } = useTheme();
  const t = badgeText(locale);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose);
  const [current, setCurrent] = useState(template);
  const [draft, setDraft] = useState(() => draftOf(template));
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const pendingRef = useRef(false);
  const titleRef = useRef(null);
  const mode = current ? 'edit' : 'create';

  useEffect(() => {
    if (open) titleRef.current?.focus({ preventScroll: true });
  }, [open]);

  const check = validateTemplateDraft(draft);
  const hint = badgeContentHint(draft.title, draft.description);
  const showErrors = touched || draft.title.length > 0;
  const set = (patch) => {
    setDraft((value) => ({ ...value, ...patch }));
    setError(null);
  };

  const save = async (event) => {
    event.preventDefault();
    setTouched(true);
    if (!check.ok || pendingRef.current) return;
    if (mode === 'edit' && draftMatchesTemplate(check.value, current)) {
      onSaved?.({ outcome: 'UNCHANGED', template: current }, 'TEMPLATE_UPDATE');
      return;
    }
    pendingRef.current = true;
    setSaving(true);
    setError(null);
    const response = mode === 'edit'
      ? await updateBadgeTemplate(client, current, check.value)
      : await createBadgeTemplate(client, check.value);
    pendingRef.current = false;
    setSaving(false);
    if (response.error) {
      const code = badgeErrorCode(response.error);
      setError(code);
      if (code.code === 'TEMPLATE_STALE' && current) {
        const fresh = await onStale?.(current.id);
        if (fresh) setCurrent(fresh);
      }
      return;
    }
    onSaved?.(response.data, mode === 'edit' ? 'TEMPLATE_UPDATE' : 'TEMPLATE_CREATE');
  };

  const titleError = showErrors ? check.errors.title : null;
  const descriptionError = check.errors.description;
  const preview = check.value;

  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-cb__dialog genesis-cb__dialog--wide" aria-labelledby="badge-editor-title" data-testid="badge-editor" data-mode={mode}>
      <form onSubmit={save} noValidate>
        <div className="genesis-cb__dialog-head">
          <h2 id="badge-editor-title">{mode === 'edit' ? t.editorEdit : t.editorCreate}</h2>
          <button type="button" className="genesis-ca__icon-button" onClick={onClose} aria-label={t.close}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="genesis-cb__dialog-body genesis-cb__editor">
          <div className="genesis-cb__editor-fields">
            {mode === 'create' ? (
              <fieldset className="genesis-cb__fieldset">
                <legend className="genesis-cb__label">{t.examples}</legend>
                <div className="genesis-cb__examples" data-testid="badge-examples">
                  {badgeExamples(locale).map((example) => (
                    <button
                      key={example.key}
                      type="button"
                      className="genesis-cb__example"
                      onClick={() => set({ title: example.title, description: example.description, icon: example.icon, accent: example.accent })}
                      data-example={example.key}
                    >
                      {example.title}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <label className="genesis-cb__field">
              <span className="genesis-cb__label">{t.title}</span>
              <input
                ref={titleRef}
                type="text"
                value={draft.title}
                onChange={(event) => set({ title: singleLine(event.target.value) })}
                onBlur={() => setTouched(true)}
                aria-invalid={titleError ? 'true' : undefined}
                aria-describedby="badge-title-help"
                autoComplete="off"
                data-testid="badge-title"
              />
              <span id="badge-title-help" className="genesis-cb__counter" data-state={titleError ? 'error' : 'ok'}>
                {t.counter(charCount(draft.title.trim()), BADGE_LIMITS.titleMax)}
                {titleError ? ` · ${fieldErrorText(titleError, locale, BADGE_LIMITS.titleMax)}` : ''}
              </span>
            </label>

            <label className="genesis-cb__field">
              <span className="genesis-cb__label">{t.description}</span>
              <textarea
                rows={2}
                value={draft.description}
                onChange={(event) => set({ description: singleLine(event.target.value) })}
                onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
                aria-invalid={descriptionError ? 'true' : undefined}
                aria-describedby="badge-description-help"
                data-testid="badge-description"
              />
              <span id="badge-description-help" className="genesis-cb__counter" data-state={descriptionError ? 'error' : 'ok'}>
                {t.counter(charCount(draft.description.trim()), BADGE_LIMITS.descriptionMax)}
                {descriptionError ? ` · ${fieldErrorText(descriptionError, locale, BADGE_LIMITS.descriptionMax)}` : ''}
              </span>
            </label>

            <fieldset className="genesis-cb__fieldset">
              <legend className="genesis-cb__label">{t.icon}</legend>
              <div className="genesis-cb__icon-options" data-testid="badge-icons">
                {BADGE_ICONS.map((code) => {
                  const Icon = BADGE_ICON_COMPONENTS[code];
                  return (
                    <label key={code} className="genesis-cb__choice genesis-cb__choice--icon" title={t.icons[code]}>
                      <input
                        type="radio"
                        name="badge-icon"
                        value={code}
                        checked={draft.icon === code}
                        onChange={() => set({ icon: code })}
                        aria-label={t.icons[code]}
                        className="genesis-cb__choice-input"
                      />
                      <span className="genesis-cb__choice-face"><Icon size={20} aria-hidden="true" /></span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="genesis-cb__fieldset">
              <legend className="genesis-cb__label">{t.accent}</legend>
              <div className="genesis-cb__accent-options" data-testid="badge-accents">
                {BADGE_ACCENTS.map((code) => (
                  <label key={code} className="genesis-cb__choice genesis-cb__choice--accent">
                    <input
                      type="radio"
                      name="badge-accent"
                      value={code}
                      checked={draft.accent === code}
                      onChange={() => set({ accent: code })}
                      className="genesis-cb__choice-input"
                    />
                    <span className="genesis-cb__choice-face">
                      <span className="genesis-cb__swatch" style={{ background: badgeColors(code, theme || {}).ring }} aria-hidden="true" />
                      {t.accents[code]}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {hint ? <p className="genesis-cb__hint" data-testid="badge-content-hint" data-hint={hint}>{t.contentHint}</p> : null}
            {mode === 'edit' ? <p className="genesis-cb__note">{t.editNote}</p> : null}
          </div>

          <aside className="genesis-cb__preview" aria-label={t.preview} data-testid="badge-preview">
            <span className="genesis-cb__label">{t.preview}</span>
            <BadgeMedallion icon={draft.icon} accent={draft.accent} size={84} />
            <strong className="genesis-cb__preview-title">{preview.title || draft.title || t.title}</strong>
            {preview.description ? <p className="genesis-cb__preview-text">{preview.description}</p> : null}
            <p className="genesis-cb__note">{t.previewNote}</p>
          </aside>
        </div>
        {error ? (
          <div role="alert" className="genesis-cb__alert genesis-cb__alert--inline" data-testid="badge-editor-error" data-code={error.code}>
            <p>{badgeErrorMessage(error, locale)}</p>
          </div>
        ) : null}
        <div className="genesis-cb__footer genesis-cb__footer--sticky">
          <button type="button" className="genesis-ca__button" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className="genesis-ca__button genesis-ca__button--primary" disabled={saving || (touched && !check.ok)} aria-busy={saving ? 'true' : undefined} data-testid="badge-save">
            {saving ? <><LoaderCircle size={14} className="genesis-ca__spin" aria-hidden="true" /> {t.saving}</> : t.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}
