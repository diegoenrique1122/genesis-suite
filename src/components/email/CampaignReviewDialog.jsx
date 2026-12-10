// F8 de diciembre · Revisar y programar una campaña (borrador): audiencia AGREGADA en este momento (total, elegibles y
// exclusiones por motivo, sin nombres ni direcciones), límites que se aplican, vista previa y cuándo. Programar exige marcar la
// confirmación y congela la revisión (contenido y audiencia). Todo es simulación en este lote.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, FlaskConical, RotateCcw, X } from 'lucide-react';
import { useNativeDialog } from '../ui/useNativeDialog.js';
import EmailPreview from './EmailPreview.jsx';
import { campaignAudience, getCampaign, scheduleCampaign } from '../../services/emailStudioService.js';
import {
  contentFieldMessage, defaultScheduleInput, draftErrors, editableContent, emailStudioErrorCode, emailStudioErrorMessage,
  emailStudioText, parseScheduleInput, reasonRows, segmentLabel,
} from '../../utils/emailStudio.js';

export function AudienceSummary({ audience, locale, testId = 'email-audience' }) {
  const t = emailStudioText(locale);
  const excluded = Math.max(0, (Number(audience?.total) || 0) - (Number(audience?.eligible) || 0));
  const rows = reasonRows(audience?.excluded, locale);
  return (
    <div className="genesis-em__audience" data-testid={testId}>
      <dl className="genesis-em__totals">
        <div><dt>{t.audienceTotal}</dt><dd data-testid={`${testId}-total`}>{Number(audience?.total) || 0}</dd></div>
        <div data-tone="good"><dt>{t.audienceEligible}</dt><dd data-testid={`${testId}-eligible`}>{Number(audience?.eligible) || 0}</dd></div>
        <div><dt>{t.audienceExcluded}</dt><dd data-testid={`${testId}-excluded`}>{excluded}</dd></div>
      </dl>
      <h4 className="genesis-ca__h4">{t.audienceReasons}</h4>
      {rows.length === 0 ? <p className="genesis-cb__note">{t.audienceNone}</p> : (
        <ul className="genesis-em__reasons" data-testid={`${testId}-reasons`}>
          {rows.map((row) => (
            <li key={row.reason} data-reason={row.reason}><span>{row.label}</span><strong>{row.count}</strong></li>
          ))}
        </ul>
      )}
      <p className="genesis-cb__note">{t.audienceNote}</p>
    </div>
  );
}

export function LimitsSummary({ limits, locale }) {
  const t = emailStudioText(locale);
  if (!limits) return null;
  return (
    <div className="genesis-em__limits" data-testid="email-limits">
      <ul className="genesis-em__reasons">
        <li><span>{t.limitGlobalDaily}</span><strong>{t.usedToday(limits.usedToday?.global ?? 0, limits.globalDaily)}</strong></li>
        <li><span>{t.limitGlobalMonthly}</span><strong>{t.usedMonth(limits.usedMonth?.global ?? 0, limits.globalMonthly)}</strong></li>
        <li><span>{t.limitOwnerDaily}</span><strong>{t.usedToday(limits.usedToday?.owner ?? 0, limits.ownerDaily)}</strong></li>
      </ul>
      <p className="genesis-cb__note">{t.limitRecipient(limits.recipientDaily, limits.recipientWeekly)}</p>
      <p className="genesis-cb__note">{t.limitsNote}</p>
    </div>
  );
}

export default function CampaignReviewDialog({ client, open, scope, brand, campaignId, locale, onClose, onScheduled }) {
  const t = emailStudioText(locale);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose);
  const [state, setState] = useState({ status: 'loading', campaign: null, audience: null, error: null });
  const [whenMode, setWhenMode] = useState('now');
  const [whenInput, setWhenInput] = useState(() => defaultScheduleInput());
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const headingRef = useRef(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = latest.current + 1;
    latest.current = ticket;
    setState((current) => ({ ...current, status: 'loading', error: null }));
    const [campaign, audience] = await Promise.all([getCampaign(client, campaignId), campaignAudience(client, campaignId)]);
    if (latest.current !== ticket) return;
    if (campaign.error || audience.error) {
      setState({ status: 'error', campaign: campaign.data ?? null, audience: null, error: emailStudioErrorCode(campaign.error || audience.error) });
      return;
    }
    setState({ status: 'ready', campaign: campaign.data, audience: audience.data, error: null });
  }, [client, campaignId]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  useEffect(() => {
    if (open && state.status === 'ready') headingRef.current?.focus({ preventScroll: true });
  }, [open, state.status]);

  const campaign = state.campaign;
  const content = editableContent(campaign?.draft?.content ?? {});
  const incomplete = campaign ? draftErrors({ name: campaign.name, content }, { complete: true }).content : null;
  const when = whenMode === 'later' ? parseScheduleInput(whenInput) : null;
  const whenInvalid = whenMode === 'later' && !when;
  const canSchedule = state.status === 'ready' && !incomplete && confirmed && !whenInvalid && !saving;

  const schedule = async () => {
    if (!canSchedule) return;
    setSaving(true);
    setError(null);
    const response = await scheduleCampaign(client, { id: campaign.id, draftVersion: campaign.draftVersion, when });
    setSaving(false);
    if (response.error) {
      const code = emailStudioErrorCode(response.error);
      setError(code);
      if (code.code === 'CAMPAIGN_CONFLICT') {
        setConfirmed(false);
        void load();
      }
      return;
    }
    onScheduled?.(response.data);
  };

  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-cb__dialog genesis-cb__dialog--wide genesis-cb__dialog--sheet"
      aria-labelledby="email-review-title" data-testid="email-review-dialog" data-state={state.status}>
      <div className="genesis-cb__dialog-head">
        <h2 id="email-review-title" ref={headingRef} tabIndex={-1}>{t.reviewTitle}{campaign ? ` · ${campaign.name}` : ''}</h2>
        <button type="button" className="genesis-ca__icon-button" onClick={onClose} aria-label={t.close}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="genesis-cb__dialog-body genesis-cb__form">
        <p className="genesis-em__sim" role="note"><FlaskConical size={16} aria-hidden="true" /> <span><strong>{t.simulationTitle}.</strong> {t.simulation}</span></p>
        {state.status === 'loading' ? <p role="status" className="genesis-cb__note">{t.reviewLoading}</p> : null}
        {state.status === 'error' ? (
          <div role="alert" className="genesis-cb__alert">
            <p>{t.reviewFailed} {emailStudioErrorMessage(state.error, locale)}</p>
            <button type="button" className="genesis-ca__button" onClick={() => void load()}><RotateCcw size={14} aria-hidden="true" /> {t.retry}</button>
          </div>
        ) : null}
        {state.status === 'ready' ? (
          <>
            <section className="genesis-em__block" aria-labelledby="email-review-audience">
              <h3 id="email-review-audience" className="genesis-ca__h3">{t.audienceTitle} · {segmentLabel(state.audience?.segment, locale)}</h3>
              <AudienceSummary audience={state.audience} locale={locale} />
            </section>
            <section className="genesis-em__block" aria-labelledby="email-review-limits">
              <h3 id="email-review-limits" className="genesis-ca__h3">{t.limitsTitle}</h3>
              <LimitsSummary limits={state.audience?.limits} locale={locale} />
            </section>
            <details className="genesis-cb__details genesis-em__block" data-testid="email-review-preview">
              <summary><ChevronDown size={14} aria-hidden="true" className="genesis-cb__chevron" /> {t.preview}</summary>
              <EmailPreview scope={scope} content={content} brand={brand} locale={locale} initialLocale={locale} testId="email-review-preview-body" />
            </details>
            <fieldset className="genesis-cb__fieldset genesis-em__block">
              <legend className="genesis-ca__h3">{t.when}</legend>
              <label className="genesis-em__radio">
                <input type="radio" name="email-when" value="now" checked={whenMode === 'now'} onChange={() => setWhenMode('now')} data-testid="email-when-now" />
                <span>{t.whenNow}</span>
              </label>
              <label className="genesis-em__radio">
                <input type="radio" name="email-when" value="later" checked={whenMode === 'later'} onChange={() => setWhenMode('later')} data-testid="email-when-later" />
                <span>{t.whenLater}</span>
              </label>
              {whenMode === 'later' ? (
                <div className="genesis-cb__field">
                  <label className="genesis-cb__label" htmlFor="email-when-input">{t.whenInput}</label>
                  <input id="email-when-input" type="datetime-local" value={whenInput} onChange={(event) => setWhenInput(event.target.value)}
                    aria-invalid={whenInvalid ? 'true' : undefined} aria-describedby="email-when-hint" data-testid="email-when-input" />
                  <span id="email-when-hint" className="genesis-cb__counter" data-state={whenInvalid ? 'error' : undefined}>
                    {whenInvalid ? t.whenInvalid : ''}
                  </span>
                </div>
              ) : null}
            </fieldset>
            <p className="genesis-cb__hint">{t.freezeNote}</p>
            {incomplete ? (
              <p role="alert" className="genesis-cb__alert" data-testid="email-review-incomplete">
                {incomplete === 'empty' ? t.incomplete : contentFieldMessage(incomplete, locale)}
              </p>
            ) : null}
            <label className="genesis-em__check">
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={Boolean(incomplete)}
                data-testid="email-review-confirm" />
              <span>{t.confirmCheck}</span>
            </label>
            {error ? <p role="alert" className="genesis-cb__alert" data-testid="email-review-error">{emailStudioErrorMessage(error, locale)}</p> : null}
          </>
        ) : null}
        <div className="genesis-cb__footer">
          <button type="button" className="genesis-ca__button" onClick={onClose}>{t.cancel}</button>
          <button type="button" className="genesis-ca__button genesis-ca__button--primary" onClick={() => void schedule()} disabled={!canSchedule}
            aria-busy={saving ? 'true' : undefined} data-testid="email-review-schedule">
            <FlaskConical size={14} aria-hidden="true" /> {t.scheduleButton}
          </button>
        </div>
      </div>
    </dialog>
  );
}
