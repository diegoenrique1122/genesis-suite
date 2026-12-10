// F7.4 de diciembre · «Otorgar insignia»: la MISMA acción desde el gestor «Insignias» y desde la ficha del atleta.
// Pasos: elegir (atleta, insignia y nota) → confirmar (resumen) → resultado SOLO con la respuesta del servidor.
// - Se monta al abrirse: hasta entonces no hay ninguna lectura. Lee las plantillas activas (si el gestor no las pasa) y los
//   destinatarios (todos o el atleta de la ficha) con su elegibilidad según el servidor (política B).
// - Si el gestor las pasa, usa siempre su última lista: si el gestor termina de releer después de abrirse el diálogo (p. ej.
//   «Otorgar» justo tras crear una insignia), la nueva aparece sin otra lectura, sin reiniciar el paso y sin cambiar la elección.
// - Un identificador de solicitud por confirmación: el doble clic se bloquea y un reintento reutiliza el mismo (el servidor
//   devuelve la entrega existente). Volver a editar genera otro al confirmar de nuevo.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, LoaderCircle, RotateCcw, X } from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext';
import { useNativeDialog } from '../ui/useNativeDialog.js';
import BadgeMedallion from './BadgeMedallion.jsx';
import { awardBadge, loadBadgeRecipients, loadCoachBadges } from '../../services/coachBadgesService.js';
import {
  BADGE_LIMITS, activeAwardTemplates, awardOutcome, badgeErrorCode, badgeErrorMessage, badgeText, charCount, fieldErrorText,
  keepTemplateChoice, newRequestId, singleLine, validateNote,
} from '../../utils/coachBadges.js';
import { programTierLabel } from '../../utils/programActivationText.js';

const RETRYABLE = new Set(['NETWORK', 'AWARD_CONFLICT', 'UNKNOWN']);

export default function AwardBadgeDialog({
  client, open, onClose, athlete = null, initialTemplateId = null, templates: providedTemplates = null, onAwarded = null,
}) {
  const { locale } = useLocale();
  const t = badgeText(locale);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose);
  const [reloadKey, setReloadKey] = useState(0);
  // Plantillas del gestor: el diálogo no las vuelve a leer y toma siempre la última lista (providedRef y el efecto de abajo);
  // recargar el gestor detrás del diálogo no reinicia el paso en curso.
  const fromManager = providedTemplates !== null;
  const providedRef = useRef(providedTemplates);
  const [load, setLoad] = useState({ status: 'loading', templates: [], recipients: [], error: null });
  const [step, setStep] = useState('form');
  const [athleteId, setAthleteId] = useState(athlete?.id ?? '');
  const [templateId, setTemplateId] = useState(initialTemplateId ?? '');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);
  const requestRef = useRef(null);
  const pendingRef = useRef(false);
  const headingRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(async () => {
      if (cancelled) return;
      setLoad((current) => ({ ...current, status: 'loading', error: null }));
      const [overview, recipients] = await Promise.all([
        fromManager && reloadKey === 0 ? Promise.resolve(null) : loadCoachBadges(client),
        loadBadgeRecipients(client, athlete?.id ?? null),
      ]);
      if (cancelled) return;
      const error = overview?.error || recipients.error;
      if (error) {
        setLoad({ status: 'error', templates: [], recipients: [], error: badgeErrorCode(error) });
        return;
      }
      // Sin lectura propia, la lista es la del gestor en este momento (no la de cuando se abrió el diálogo).
      const activeTemplates = activeAwardTemplates(overview ? overview.data?.templates : providedRef.current);
      const items = recipients.data?.items || [];
      setLoad({ status: 'ready', templates: activeTemplates, recipients: items, error: null });
      setTemplateId((current) => keepTemplateChoice(activeTemplates, current));
      setAthleteId((current) => {
        if (athlete?.id) return athlete.id;
        const eligible = items.filter((item) => item.eligible);
        return eligible.some((item) => item.id === current) ? current : eligible.length === 1 ? eligible[0].id : '';
      });
    });
    return () => { cancelled = true; };
  }, [client, athlete?.id, fromManager, reloadKey]);

  // El gestor terminó de releer: el formulario muestra su lista nueva sin otra lectura y conserva la elección si sigue en ella.
  useEffect(() => {
    providedRef.current = providedTemplates;
    if (!providedTemplates || step !== 'form' || load.status !== 'ready') return undefined;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const active = activeAwardTemplates(providedTemplates);
      setLoad((current) => (current.status === 'ready' ? { ...current, templates: active } : current));
      setTemplateId((current) => keepTemplateChoice(active, current));
    });
    return () => { cancelled = true; };
  }, [providedTemplates, step, load.status]);

  // Cada paso nuevo lleva el foco a su encabezado (lector de pantalla y teclado).
  useEffect(() => {
    if (open) headingRef.current?.focus({ preventScroll: true });
  }, [step, open]);

  const recipient = useMemo(() => load.recipients.find((item) => item.id === athleteId) ?? null, [load.recipients, athleteId]);
  const template = useMemo(() => load.templates.find((item) => item.id === templateId) ?? null, [load.templates, templateId]);
  const noteCheck = validateNote(note);
  const recipientName = recipient?.name || athlete?.name || t.athleteFallback;
  const canReview = load.status === 'ready' && Boolean(recipient?.eligible) && Boolean(template) && noteCheck.ok;

  const toConfirm = () => {
    if (!canReview) return;
    requestRef.current = newRequestId();
    setSubmitError(null);
    setStep('confirm');
  };

  const submit = useCallback(async () => {
    if (pendingRef.current || !template || !recipient) return;
    pendingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    const response = await awardBadge(client, {
      templateId: template.id, athleteId: recipient.id, note: noteCheck.value, requestId: requestRef.current,
    });
    pendingRef.current = false;
    setSubmitting(false);
    if (response.error) {
      setSubmitError(badgeErrorCode(response.error));
      return;
    }
    setResult(response.data);
    setStep('result');
    onAwarded?.(response.data);
  }, [client, template, recipient, noteCheck.value, onAwarded]);

  const backToForm = (reload = false) => {
    setStep('form');
    setSubmitError(null);
    requestRef.current = null;
    if (reload) setReloadKey((value) => value + 1);
  };

  const another = () => {
    setResult(null);
    setNote('');
    setTemplateId(load.templates.length === 1 ? load.templates[0].id : '');
    if (!athlete?.id) setAthleteId('');
    backToForm(true);
  };

  const outcome = result ? awardOutcome(result, { title: template?.title, athleteName: recipientName }, locale) : null;
  const eligibleCount = load.recipients.filter((item) => item.eligible).length;

  const renderForm = () => {
    if (load.status === 'loading') {
      return <p role="status" className="genesis-cb__note"><LoaderCircle size={14} className="genesis-ca__spin" aria-hidden="true" /> {t.loading}</p>;
    }
    if (load.status === 'error') {
      return (
        <div role="alert" className="genesis-cb__alert">
          <p>{badgeErrorMessage(load.error, locale)}</p>
          {load.error?.code !== 'DEMO_DISABLED' ? (
            <button type="button" className="genesis-ca__button" onClick={() => setReloadKey((value) => value + 1)}>
              <RotateCcw size={14} aria-hidden="true" /> {t.retry}
            </button>
          ) : null}
        </div>
      );
    }
    return (
      <form
        className="genesis-cb__form"
        onSubmit={(event) => { event.preventDefault(); toConfirm(); }}
        noValidate
      >
        {athlete?.id ? (
          <div className="genesis-cb__fixed" data-testid="award-fixed-recipient">
            <span className="genesis-cb__label">{t.recipient}</span>
            <strong>{recipientName}</strong>
            {recipient?.plan ? <span className="genesis-cb__meta">{programTierLabel(recipient.plan, locale)}</span> : null}
            {recipient && !recipient.eligible ? (
              <p className="genesis-cb__alert" role="alert" data-testid="award-recipient-ineligible">
                {badgeErrorMessage({ code: 'RECIPIENT_NOT_ELIGIBLE', detail: recipient.reason }, locale)}
              </p>
            ) : null}
          </div>
        ) : (
          <label className="genesis-cb__field">
            <span className="genesis-cb__label">{t.recipient}</span>
            <select value={athleteId} onChange={(event) => setAthleteId(event.target.value)} data-testid="award-recipient" required>
              <option value="">{t.chooseRecipient}</option>
              {load.recipients.map((item) => (
                <option key={item.id} value={item.id} disabled={!item.eligible}>
                  {(item.name || t.athleteFallback)}{item.plan ? ` · ${programTierLabel(item.plan, locale)}` : ''}{item.eligible ? '' : ` · ${t.reasons[item.reason] || t.ineligible}`}
                </option>
              ))}
            </select>
            <span className="genesis-cb__note">{eligibleCount ? t.recipientsPolicy : t.noRecipients}</span>
          </label>
        )}

        <fieldset className="genesis-cb__fieldset">
          <legend className="genesis-cb__label">{t.template}</legend>
          {load.templates.length === 0 ? (
            <p className="genesis-cb__note" data-testid="award-no-templates">{t.noActiveTemplates}</p>
          ) : (
            <div className="genesis-cb__template-options" data-testid="award-templates">
              {load.templates.map((item) => (
                <label key={item.id} className="genesis-cb__choice genesis-cb__choice--template">
                  <input
                    type="radio"
                    name="award-template"
                    value={item.id}
                    checked={templateId === item.id}
                    onChange={() => setTemplateId(item.id)}
                    className="genesis-cb__choice-input"
                  />
                  <span className="genesis-cb__choice-face">
                    <BadgeMedallion icon={item.icon} accent={item.accent} size={36} />
                    <span className="genesis-cb__choice-text">
                      <strong>{item.title}</strong>
                      {item.description ? <span>{item.description}</span> : null}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <label className="genesis-cb__field">
          <span className="genesis-cb__label">{t.note}</span>
          <textarea
            rows={3}
            value={note}
            placeholder={t.notePlaceholder}
            onChange={(event) => setNote(singleLine(event.target.value))}
            onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
            aria-invalid={noteCheck.ok ? undefined : 'true'}
            aria-describedby="award-note-help"
            data-testid="award-note"
          />
          <span id="award-note-help" className="genesis-cb__counter" data-state={noteCheck.ok ? 'ok' : 'error'}>
            {t.counter(charCount(note.trim()), BADGE_LIMITS.noteMax)}
            {noteCheck.ok ? '' : ` · ${fieldErrorText(noteCheck.error, locale, BADGE_LIMITS.noteMax)}`}
          </span>
        </label>
        <p className="genesis-cb__note">{t.dailyRule}</p>
        <div className="genesis-cb__footer">
          <button type="button" className="genesis-ca__button" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className="genesis-ca__button genesis-ca__button--primary" disabled={!canReview} data-testid="award-review">
            {t.review}
          </button>
        </div>
      </form>
    );
  };

  const renderConfirm = () => (
    <div className="genesis-cb__form" data-testid="award-confirm">
      <dl className="genesis-cb__summary">
        <div><dt>{t.recipient}</dt><dd data-testid="award-summary-athlete">{recipientName}</dd></div>
        <div>
          <dt>{t.template}</dt>
          <dd className="genesis-cb__summary-badge" data-testid="award-summary-template">
            <BadgeMedallion icon={template?.icon} accent={template?.accent} size={40} />
            <span><strong>{template?.title}</strong>{template?.description ? <span className="genesis-cb__meta">{template.description}</span> : null}</span>
          </dd>
        </div>
        <div><dt>{t.note.replace(/ \(.*\)$/, '')}</dt><dd data-testid="award-summary-note">{noteCheck.value || t.noNote}</dd></div>
      </dl>
      <p className="genesis-cb__note">{t.confirmText}</p>
      {submitError ? (
        <div role="alert" className="genesis-cb__alert" data-testid="award-error" data-code={submitError.code}>
          <p>{badgeErrorMessage(submitError, locale)}</p>
        </div>
      ) : null}
      <div className="genesis-cb__footer">
        <button type="button" className="genesis-ca__button" onClick={() => backToForm(Boolean(submitError && !RETRYABLE.has(submitError.code)))} disabled={submitting}>
          {t.back}
        </button>
        <button
          type="button"
          className="genesis-ca__button genesis-ca__button--primary"
          onClick={() => void submit()}
          disabled={submitting || Boolean(submitError && !RETRYABLE.has(submitError.code))}
          aria-busy={submitting ? 'true' : undefined}
          data-testid="award-confirm-button"
        >
          {submitting ? <><LoaderCircle size={14} className="genesis-ca__spin" aria-hidden="true" /> {t.awarding}</>
            : submitError && RETRYABLE.has(submitError.code) ? <><RotateCcw size={14} aria-hidden="true" /> {t.retry}</> : t.confirm}
        </button>
      </div>
    </div>
  );

  const renderResult = () => (
    <div className="genesis-cb__form" data-testid="award-result" data-outcome={result?.outcome} data-same-request={String(Boolean(result?.sameRequest))}>
      <div className="genesis-cb__result" data-tone={outcome?.tone}>
        <BadgeMedallion icon={result?.award?.icon} accent={result?.award?.accent} size={56} />
        <p role="status">{outcome?.tone === 'success' ? <Check size={14} aria-hidden="true" /> : null} {outcome?.text}</p>
      </div>
      <div className="genesis-cb__footer">
        <button type="button" className="genesis-ca__button" onClick={another} data-testid="award-another">{t.awardAnother}</button>
        <button type="button" className="genesis-ca__button genesis-ca__button--primary" onClick={onClose}>{t.close}</button>
      </div>
    </div>
  );

  const heading = step === 'confirm' ? t.confirmTitle : t.awardTitle;
  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-cb__dialog" aria-labelledby="award-dialog-title" data-testid="award-dialog">
      <div className="genesis-cb__dialog-head">
        <h2 id="award-dialog-title" ref={headingRef} tabIndex={-1}>{heading}</h2>
        <button type="button" className="genesis-ca__icon-button" onClick={onClose} aria-label={t.close}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="genesis-cb__dialog-body">
        {step === 'form' ? renderForm() : step === 'confirm' ? renderConfirm() : renderResult()}
      </div>
    </dialog>
  );
}
