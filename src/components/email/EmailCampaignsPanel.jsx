// F8 de diciembre · Vista «Campañas» del Command Center: Coach Élite (scope COACH) y Super Admin (scope PLATFORM).
// Se descarga con React.lazy al abrir la vista y solo entonces llama a la RPC del estudio de correo (OVERVIEW) y tras cada acción
// confirmada por el servidor. «Hoy», el tablero, la analítica y las insignias no la cargan ni la llaman.
// - Simulación visible en todo momento (este lote no envía correos reales) y estado del procesamiento y de las cuotas.
// - Automatizaciones (nacen apagadas; activar solo cuenta hechos posteriores) con resultados y motivos de omisión.
// - Campañas: borradores con vista previa aislada, revisión de audiencia agregada y límites antes de programar, pausar,
//   reanudar, cancelar (con confirmación), duplicar (crea borrador) y eliminar borradores.
// - Super Admin: pausa global y límites (el interruptor de procesamiento es de solo lectura: lo enciende el lote de instalación).
// En el Modo Ejemplo (F7.3) no hay campañas: la vista lo explica y no llama a nada.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown, Copy, FlaskConical, Mail, Pause, Pencil, Play, Plus, RotateCcw, Send, Trash2, X, Ban, Eye,
} from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext';
import { supabase } from '../../supabaseClient';
import { useNativeDialog } from '../ui/useNativeDialog.js';
import { GenesisEmptyState, GenesisSectionHeading, GenesisSurface } from '../ui/GenesisUi';
import CampaignEditorDialog from './CampaignEditorDialog.jsx';
import CampaignReviewDialog from './CampaignReviewDialog.jsx';
import EmailPreview from './EmailPreview.jsx';
import {
  cancelCampaign, deleteCampaign, duplicateCampaign, getCampaign, loadEmailStudio, pauseCampaign, resumeCampaign, setEmailRule,
  setEmailSettings,
} from '../../services/emailStudioService.js';
import {
  SETTINGS_FIELDS, STUDIO_SEGMENTS, campaignStatusLabel, editableContent, emailStudioErrorCode, emailStudioErrorMessage,
  emailStudioText, formatWhen, reasonRows, segmentLabel, settingsChanges, statTotals, triggerLabel,
} from '../../utils/emailStudio.js';

let dialogSeq = 0;
const nextKey = () => { dialogSeq += 1; return dialogSeq; };

function StatChips({ stats, locale, testId }) {
  const t = emailStudioText(locale);
  const totals = statTotals(stats);
  const entries = Object.entries(totals).filter(([, n]) => n > 0);
  if (entries.length === 0) return <p className="genesis-cb__meta" data-testid={testId}>{t.statsNone}</p>;
  return (
    <ul className="genesis-em__chips" data-testid={testId}>
      {entries.map(([key, n]) => (
        <li key={key} data-stat={key}>{t.stats[key]} <strong>{n}</strong></li>
      ))}
    </ul>
  );
}

// Motivos agregados: lo omitido (`skippedReasons`) o lo que sigue en cola con motivo (`deferredReasons`: cuota, frecuencia, reintento).
function ReasonList({ reasons, locale, testId, deferred = false }) {
  const t = emailStudioText(locale);
  const rows = reasonRows(reasons, locale);
  if (rows.length === 0) return null;
  return (
    <details className="genesis-cb__details genesis-em__reason-details" data-kind={deferred ? 'deferred' : 'skipped'}>
      <summary><ChevronDown size={14} aria-hidden="true" className="genesis-cb__chevron" /> {deferred ? t.deferredReasons : t.skippedReasons}</summary>
      {deferred ? <p className="genesis-cb__meta">{t.deferredNote}</p> : null}
      <ul className="genesis-em__reasons" data-testid={testId}>
        {rows.map((row) => <li key={row.reason} data-reason={row.reason}><span>{row.label}</span><strong>{row.count}</strong></li>)}
      </ul>
    </details>
  );
}

function ConfirmDialog({ open, title, body, confirmLabel, saving, error, locale, onConfirm, onClose, testId }) {
  const t = emailStudioText(locale);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose);
  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-cb__dialog genesis-cb__dialog--small" aria-labelledby={`${testId}-title`} data-testid={testId}>
      <div className="genesis-cb__dialog-head">
        <h2 id={`${testId}-title`}>{title}</h2>
        <button type="button" className="genesis-ca__icon-button" onClick={onClose} aria-label={t.close}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="genesis-cb__dialog-body genesis-cb__form">
        <p className="genesis-cb__text">{body}</p>
        {error ? <p role="alert" className="genesis-cb__alert">{emailStudioErrorMessage(error, locale)}</p> : null}
        <div className="genesis-cb__footer">
          <button type="button" className="genesis-ca__button" onClick={onClose}>{t.keep}</button>
          <button type="button" className="genesis-ca__button genesis-ca__button--primary" onClick={onConfirm} disabled={saving}
            aria-busy={saving ? 'true' : undefined} data-testid={`${testId}-confirm`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function CampaignViewDialog({ client, open, scope, brand, campaignId, locale, onClose }) {
  const t = emailStudioText(locale);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose);
  const [state, setState] = useState({ status: 'loading', campaign: null, error: null });
  useEffect(() => {
    let active = true;
    queueMicrotask(async () => {
      const response = await getCampaign(client, campaignId);
      if (!active) return;
      setState(response.error
        ? { status: 'error', campaign: null, error: emailStudioErrorCode(response.error) }
        : { status: 'ready', campaign: response.data, error: null });
    });
    return () => { active = false; };
  }, [client, campaignId]);
  const campaign = state.campaign;
  const content = editableContent(campaign?.revision?.content ?? campaign?.draft?.content ?? {});
  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-cb__dialog genesis-cb__dialog--wide genesis-cb__dialog--sheet"
      aria-labelledby="email-view-title" data-testid="email-view-dialog" data-state={state.status}>
      <div className="genesis-cb__dialog-head">
        <h2 id="email-view-title">{campaign ? campaign.name : t.viewTitle}</h2>
        <button type="button" className="genesis-ca__icon-button" onClick={onClose} aria-label={t.close}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="genesis-cb__dialog-body genesis-cb__form">
        {state.status === 'loading' ? <p role="status" className="genesis-cb__note">{t.loading}</p> : null}
        {state.status === 'error' ? <p role="alert" className="genesis-cb__alert">{emailStudioErrorMessage(state.error, locale)}</p> : null}
        {campaign ? (
          <>
            <dl className="genesis-cb__summary">
              <div><dt>{t.segment}</dt><dd>{segmentLabel(campaign.segment, locale)}</dd></div>
              <div><dt>{campaignStatusLabel(campaign.status, locale)}</dt><dd>
                {campaign.revision ? `${t.revision(campaign.revision.no)} · ${t.frozenAt(formatWhen(campaign.revision.frozenAt, locale))}` : ''}
                {campaign.scheduledFor ? ` · ${t.scheduledFor(formatWhen(campaign.scheduledFor, locale))}` : ''}
              </dd></div>
            </dl>
            <StatChips stats={campaign.stats} locale={locale} testId="email-view-stats" />
            <ReasonList reasons={campaign.deferredReasons} locale={locale} testId="email-view-deferred" deferred />
            <ReasonList reasons={campaign.skippedReasons} locale={locale} testId="email-view-reasons" />
            <EmailPreview scope={scope} content={content} brand={brand} locale={locale} initialLocale={locale} testId="email-view-preview" />
          </>
        ) : null}
        <div className="genesis-cb__footer">
          <button type="button" className="genesis-ca__button" onClick={onClose}>{t.close}</button>
        </div>
      </div>
    </dialog>
  );
}

function RuleRow({ rule, locale, busy, onToggle }) {
  const t = emailStudioText(locale);
  const label = triggerLabel(rule.trigger, locale);
  const id = `email-rule-${rule.trigger.toLowerCase()}`;
  return (
    <li className="genesis-em__rule" data-testid="email-rule" data-trigger={rule.trigger} data-enabled={String(Boolean(rule.enabled))}>
      <div className="genesis-em__rule-head">
        <div className="genesis-cb__card-copy">
          <h4 className="genesis-ca__h4" id={`${id}-label`}>{label.title}</h4>
          <p className="genesis-cb__meta" id={`${id}-desc`}>{label.description}</p>
          {rule.enabled && rule.activatedAt ? <p className="genesis-cb__meta">{t.since(formatWhen(rule.activatedAt, locale))}</p> : null}
        </div>
        {/* Mientras guarda no se deshabilita (el foco del teclado se perdería): aria-disabled y el clic se ignora. */}
        <button type="button" role="switch" aria-checked={Boolean(rule.enabled)} aria-labelledby={`${id}-label`} aria-describedby={`${id}-desc`}
          className="genesis-em__switch" onClick={() => { if (!busy) onToggle(rule); }} aria-disabled={busy ? 'true' : undefined}
          aria-busy={busy ? 'true' : undefined} data-testid="email-rule-toggle">
          <span className="genesis-em__switch-track" aria-hidden="true"><span className="genesis-em__switch-thumb" /></span>
          <span className="genesis-em__switch-text">{rule.enabled ? t.on : t.off}</span>
        </button>
      </div>
      <div className="genesis-em__rule-stats">
        <span className="genesis-cb__meta">{t.last30}:</span>
        <StatChips stats={rule.stats} locale={locale} testId="email-rule-stats" />
      </div>
      <ReasonList reasons={rule.deferredReasons} locale={locale} testId="email-rule-deferred" deferred />
      <ReasonList reasons={rule.skippedReasons} locale={locale} testId="email-rule-reasons" />
    </li>
  );
}

function SettingsCard({ client, data, locale, onChanged, say }) {
  const t = emailStudioText(locale);
  const saved = data.settings || {};
  const [draft, setDraft] = useState(() => Object.fromEntries(SETTINGS_FIELDS.map((f) => [f.key, String(saved[f.key] ?? '')])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const { payload, errors } = settingsChanges(saved, draft);

  const run = async (changes, message) => {
    setBusy(true);
    setError(null);
    const response = await setEmailSettings(client, changes);
    setBusy(false);
    if (response.error) {
      setError(emailStudioErrorCode(response.error));
      return;
    }
    onChanged(response.data);
    say(message);
  };

  const saveLimits = (event) => {
    event.preventDefault();
    if (errors.length) return;
    if (Object.keys(payload).length === 0) { say(t.settingsUnchanged, 'info'); return; }
    void run(payload, t.settingsSaved);
  };

  const paused = Boolean(data.processing?.globalPause);
  return (
    <GenesisSurface className="genesis-cb__panel" data-testid="email-settings">
      <h3 className="genesis-ca__h3">{t.settingsTitle}</h3>
      <p className="genesis-cb__note">{t.settingsHint}</p>
      <div className="genesis-em__pause">
        <div className="genesis-cb__card-copy">
          <strong className="genesis-cb__text">{t.globalPause}</strong>
          <span className="genesis-cb__meta">{t.globalPauseHint}</span>
        </div>
        <button type="button" className={`genesis-ca__button${paused ? ' genesis-ca__button--primary' : ''}`} disabled={busy}
          onClick={() => void run({ global_pause: !paused }, paused ? t.globalResumedDone : t.globalPausedDone)} data-testid="email-global-pause"
          data-paused={String(paused)}>
          {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />} {paused ? t.resumeAll : t.pauseAll}
        </button>
      </div>
      <form className="genesis-em__settings-form" onSubmit={saveLimits} noValidate>
        {SETTINGS_FIELDS.map((field) => {
          const invalid = errors.includes(field.key);
          return (
            <div key={field.key} className="genesis-cb__field">
              <label className="genesis-cb__label" htmlFor={`email-setting-${field.key}`}>{t.settingsLabels[field.key]}</label>
              <input id={`email-setting-${field.key}`} inputMode="numeric" value={draft[field.key]} autoComplete="off"
                onChange={(event) => setDraft((value) => ({ ...value, [field.key]: event.target.value }))}
                aria-invalid={invalid ? 'true' : undefined} aria-describedby={`email-setting-${field.key}-hint`}
                data-testid={`email-setting-${field.key}`} />
              <span id={`email-setting-${field.key}-hint`} className="genesis-cb__counter" data-state={invalid ? 'error' : undefined}>
                {invalid ? t.settingsInvalid(t.settingsLabels[field.key]) : `${field.min}–${field.max}`}
              </span>
            </div>
          );
        })}
        {error ? <p role="alert" className="genesis-cb__alert">{emailStudioErrorMessage(error, locale)}</p> : null}
        <div className="genesis-cb__footer">
          <button type="submit" className="genesis-ca__button genesis-ca__button--primary" disabled={busy || errors.length > 0}
            data-testid="email-settings-save">
            {t.settingsSave}
          </button>
        </div>
      </form>
    </GenesisSurface>
  );
}

function CampaignCard({ campaign, locale, busy, onAction }) {
  const t = emailStudioText(locale);
  const status = campaign.status;
  const action = (name, Icon, label, testId) => (
    <button type="button" className="genesis-ca__link" onClick={() => onAction(name, campaign)} disabled={busy}
      aria-label={`${label} «${campaign.name}»`} data-testid={testId}>
      <Icon size={14} aria-hidden="true" /> {label}
    </button>
  );
  return (
    <li className="genesis-cb__card genesis-em__campaign" data-testid="email-campaign" data-campaign-id={campaign.id} data-status={status}>
      <div className="genesis-cb__card-copy">
        <div className="genesis-em__campaign-head">
          <h4 className="genesis-ca__h4">{campaign.name}</h4>
          <span className="genesis-em__status" data-status={status}>{campaignStatusLabel(status, locale)}</span>
        </div>
        <p className="genesis-cb__meta">{t.segment}: {segmentLabel(campaign.segment, locale)}</p>
        {campaign.scheduledFor && status !== 'DRAFT' ? <p className="genesis-cb__meta">{t.scheduledFor(formatWhen(campaign.scheduledFor, locale))}</p> : null}
        {status === 'PAUSED' && campaign.pauseReason === 'OWNER' ? <p className="genesis-cb__meta">{t.pausedReason}</p> : null}
        {status !== 'DRAFT' ? <StatChips stats={campaign.stats} locale={locale} testId="email-campaign-stats" /> : null}
        {status !== 'DRAFT' ? <ReasonList reasons={campaign.deferredReasons} locale={locale} testId="email-campaign-deferred" deferred /> : null}
        {status !== 'DRAFT' ? <ReasonList reasons={campaign.skippedReasons} locale={locale} testId="email-campaign-reasons" /> : null}
      </div>
      <div className="genesis-cb__card-actions">
        {status === 'DRAFT' ? (
          <>
            {action('edit', Pencil, t.edit, 'email-campaign-edit')}
            {action('review', Send, t.review, 'email-campaign-review')}
          </>
        ) : action('view', Eye, t.view, 'email-campaign-view')}
        {status === 'SCHEDULED' || status === 'SENDING' ? action('pause', Pause, t.pause, 'email-campaign-pause') : null}
        {status === 'PAUSED' ? action('resume', Play, t.resume, 'email-campaign-resume') : null}
        {['SCHEDULED', 'SENDING', 'PAUSED'].includes(status) ? action('cancel', Ban, t.cancelCampaign, 'email-campaign-cancel') : null}
        {action('duplicate', Copy, t.duplicate, 'email-campaign-duplicate')}
        {status === 'DRAFT' && !campaign.revision ? action('delete', Trash2, t.remove, 'email-campaign-delete') : null}
      </div>
    </li>
  );
}

export default function EmailCampaignsPanel({ scope = 'COACH', client = supabase, demo = null }) {
  const { locale } = useLocale();
  const t = emailStudioText(locale);
  const [view, setView] = useState({ status: demo ? 'demo' : 'loading', data: null, error: null });
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null);
  const [editor, setEditor] = useState(null);
  const [review, setReview] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const latest = useRef(0);
  const headingRef = useRef(null);

  const say = useCallback((text, tone = 'success') => setNotice({ id: nextKey(), text, tone }), []);

  const ensureFocus = useCallback(() => {
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) headingRef.current?.focus({ preventScroll: false });
    });
  }, []);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (demo) return null;
    const ticket = latest.current + 1;
    latest.current = ticket;
    if (!quiet) setView((current) => ({ ...current, status: current.data ? 'refreshing' : 'loading', error: null }));
    const response = await loadEmailStudio(client);
    if (latest.current !== ticket) return null;
    if (response.error) {
      setView((current) => ({ status: current.data ? 'ready' : 'error', data: current.data, error: emailStudioErrorCode(response.error) }));
      return null;
    }
    setView({ status: 'ready', data: response.data, error: null });
    return response.data;
  }, [client, demo]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  const data = view.data;
  const brand = data?.owner?.brand ?? null;
  const segments = Array.isArray(data?.segments) && data.segments.length ? data.segments : STUDIO_SEGMENTS[scope];

  const toggleRule = async (rule) => {
    if (busy) return;
    setBusy(`rule:${rule.trigger}`);
    const response = await setEmailRule(client, rule.trigger, !rule.enabled);
    setBusy(null);
    if (response.error) { say(emailStudioErrorMessage(response.error, locale), 'danger'); return; }
    setView({ status: 'ready', data: response.data, error: null });
    say(rule.enabled ? t.ruleOff : t.ruleOn);
  };

  const runCampaignAction = async (name, campaign) => {
    if (busy) return;
    if (name === 'edit') {
      const full = await getCampaign(client, campaign.id);
      if (full.error) { say(emailStudioErrorMessage(full.error, locale), 'danger'); await load({ quiet: true }); return; }
      setEditor({ key: nextKey(), open: true, campaign: full.data });
      return;
    }
    if (name === 'review') { setReview({ key: nextKey(), open: true, campaignId: campaign.id }); return; }
    if (name === 'view') { setViewer({ key: nextKey(), open: true, campaignId: campaign.id }); return; }
    if (name === 'cancel' || name === 'delete') {
      setConfirm({ key: nextKey(), open: true, kind: name, campaign, saving: false, error: null });
      return;
    }
    const call = { pause: pauseCampaign, resume: resumeCampaign, duplicate: duplicateCampaign }[name];
    if (!call) return;
    setBusy(`campaign:${campaign.id}`);
    const response = await call(client, campaign.id);
    setBusy(null);
    if (response.error) {
      say(emailStudioErrorMessage(response.error, locale), 'danger');
      await load({ quiet: true });
      return;
    }
    say({ pause: t.pausedDone, resume: t.resumed, duplicate: t.duplicated }[name]);
    await load({ quiet: true });
    ensureFocus();
  };

  const confirmAction = async () => {
    const state = confirm;
    if (!state || state.saving) return;
    setConfirm((current) => ({ ...current, saving: true, error: null }));
    const response = state.kind === 'cancel' ? await cancelCampaign(client, state.campaign.id) : await deleteCampaign(client, state.campaign.id);
    if (response.error) {
      setConfirm((current) => ({ ...current, saving: false, error: emailStudioErrorCode(response.error) }));
      return;
    }
    setConfirm((current) => (current ? { ...current, open: false, saving: false } : current));
    if (state.kind === 'cancel') {
      const skipped = Number(response.data?.skippedReasons?.CAMPAIGN_CANCELLED) || 0;
      say(t.cancelled(skipped));
    } else {
      say(t.deleted);
    }
    await load({ quiet: true });
    ensureFocus();
  };

  const onSaved = async (campaign, { unchanged }) => {
    setEditor((state) => (state ? { ...state, open: false } : state));
    say(unchanged ? t.settingsUnchanged : t.saved, unchanged ? 'info' : 'success');
    if (!unchanged) await load({ quiet: true });
    ensureFocus();
  };

  const onScheduled = async () => {
    setReview((state) => (state ? { ...state, open: false } : state));
    say(t.scheduled);
    await load({ quiet: true });
    ensureFocus();
  };

  // Respuesta de una acción que devuelve el resumen completo (ajustes): se pinta sin otra lectura.
  function showOverview(next) {
    setView({ status: 'ready', data: next, error: null });
  }

  const closeEditor = useCallback(() => setEditor((state) => (state ? { ...state, open: false } : state)), []);
  const closeReview = useCallback(() => setReview((state) => (state ? { ...state, open: false } : state)), []);
  const closeViewer = useCallback(() => setViewer((state) => (state ? { ...state, open: false } : state)), []);
  const closeConfirm = useCallback(() => setConfirm((state) => (state ? { ...state, open: false } : state)), []);

  const banner = (
    <p className="genesis-em__sim" role="note" data-testid="email-simulation-banner">
      <FlaskConical size={16} aria-hidden="true" />
      <span><strong>{t.simulationTitle}.</strong> {t.simulation}</span>
    </p>
  );

  if (view.status === 'demo') {
    return (
      <section className="genesis-cb genesis-em genesis-enter" data-testid="email-campaigns" data-state="demo" data-scope={scope}>
        <GenesisSectionHeading title={t.title} description={scope === 'PLATFORM' ? t.introPlatform : t.introCoach} />
        {banner}
        <GenesisSurface className="genesis-cb__panel">
          <GenesisEmptyState icon={Mail} title={t.demoTitle} description={t.demoBody} />
        </GenesisSurface>
      </section>
    );
  }

  if (view.status === 'loading' && !data) {
    return (
      <section className="genesis-cb genesis-em genesis-enter" data-testid="email-campaigns" data-state="loading" data-scope={scope}>
        <p role="status" className="genesis-cb__note">{t.loading}</p>
      </section>
    );
  }

  if (!data) {
    return (
      <section className="genesis-cb genesis-em genesis-enter" data-testid="email-campaigns" data-state="error" data-scope={scope}>
        <GenesisSurface className="p-5" role="alert">
          <p className="genesis-cb__text">{t.loadFailed} {emailStudioErrorMessage(view.error, locale)}</p>
          <button type="button" className="genesis-ca__button mt-3" onClick={() => void load()} data-testid="email-retry">
            <RotateCcw size={14} aria-hidden="true" /> {t.retry}
          </button>
        </GenesisSurface>
      </section>
    );
  }

  const limits = data.limits || {};
  const processing = data.processing || {};
  const rules = Array.isArray(data.rules) ? data.rules : [];
  const campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];

  return (
    <section className="genesis-cb genesis-em genesis-enter" data-testid="email-campaigns" data-state="ready" data-scope={scope}
      aria-busy={view.status === 'refreshing' ? 'true' : undefined}>
      <GenesisSectionHeading
        title={t.title}
        description={scope === 'PLATFORM' ? t.introPlatform : t.introCoach}
        action={(
          <div className="genesis-cb__actions">
            <button type="button" className="genesis-ca__button genesis-ca__button--primary" onClick={() => setEditor({ key: nextKey(), open: true, campaign: null })}
              data-testid="email-campaign-new">
              <Plus size={14} aria-hidden="true" /> {t.newCampaign}
            </button>
            <button type="button" className="genesis-ca__button" onClick={() => void load()} data-testid="email-refresh">
              <RotateCcw size={14} aria-hidden="true" /> {t.refresh}
            </button>
          </div>
        )}
      />
      {banner}
      <ul className="genesis-em__status-row" data-testid="email-processing">
        <li data-tone={processing.enabled ? 'good' : 'muted'} data-processing={String(Boolean(processing.enabled))}>
          <strong>{processing.enabled ? t.processingOn : t.processingOff}</strong>
          {!processing.enabled ? <span>{t.processingOffHint}</span> : null}
        </li>
        {processing.globalPause ? (
          <li data-tone="warning" data-paused="true"><strong>{t.paused}</strong><span>{t.pausedHint}</span></li>
        ) : null}
        <li><strong>{t.limitGlobalDaily}</strong><span>{t.usedToday(limits.usedToday?.global ?? 0, limits.globalDaily ?? 0)}</span></li>
        <li><strong>{t.limitOwnerDaily}</strong><span>{t.usedToday(limits.usedToday?.owner ?? 0, limits.ownerDaily ?? 0)}</span></li>
      </ul>
      <p role="status" aria-live="polite" className="genesis-cb__notice" data-tone={notice?.tone} data-testid="email-notice">{notice?.text || ''}</p>
      {view.error ? <p role="alert" className="genesis-cb__alert">{emailStudioErrorMessage(view.error, locale)}</p> : null}

      <GenesisSurface className="genesis-cb__panel">
        <h3 className="genesis-ca__h3">{t.automations}</h3>
        <p className="genesis-cb__note">{scope === 'PLATFORM' ? t.automationsHintPlatform : t.automationsHintCoach}</p>
        <ul className="genesis-cb__list" data-testid="email-rules">
          {rules.map((rule) => (
            <RuleRow key={rule.trigger} rule={rule} locale={locale} busy={busy === `rule:${rule.trigger}`} onToggle={(r) => void toggleRule(r)} />
          ))}
        </ul>
      </GenesisSurface>

      <GenesisSurface className="genesis-cb__panel">
        <h3 ref={headingRef} tabIndex={-1} className="genesis-ca__h3 genesis-cb__focus-target" data-testid="email-campaigns-heading">{t.campaigns}</h3>
        {campaigns.length === 0 ? (
          <GenesisEmptyState icon={Mail} title={t.noCampaigns} description={t.noCampaignsHint} />
        ) : (
          <ul className="genesis-cb__grid" data-testid="email-campaign-list">
            {campaigns.map((campaign) => (
              <CampaignCard key={campaign.id} campaign={campaign} locale={locale} busy={busy === `campaign:${campaign.id}`}
                onAction={(name, item) => void runCampaignAction(name, item)} />
            ))}
          </ul>
        )}
      </GenesisSurface>

      {scope === 'PLATFORM' && data.settings ? (
        <SettingsCard key={data.settings.updated_at || 'settings'} client={client} data={data} locale={locale}
          onChanged={showOverview} say={say} />
      ) : null}

      {editor ? (
        <CampaignEditorDialog key={editor.key} client={client} open={editor.open} scope={scope} brand={brand} segments={segments}
          campaign={editor.campaign} locale={locale} onClose={closeEditor} onSaved={(c, o) => void onSaved(c, o)} />
      ) : null}
      {review ? (
        <CampaignReviewDialog key={review.key} client={client} open={review.open} scope={scope} brand={brand} campaignId={review.campaignId}
          locale={locale} onClose={closeReview} onScheduled={() => void onScheduled()} />
      ) : null}
      {viewer ? (
        <CampaignViewDialog key={viewer.key} client={client} open={viewer.open} scope={scope} brand={brand} campaignId={viewer.campaignId}
          locale={locale} onClose={closeViewer} />
      ) : null}
      {confirm ? (
        <ConfirmDialog
          key={confirm.key}
          open={confirm.open}
          title={confirm.kind === 'cancel' ? t.cancelTitle : t.deleteTitle}
          body={confirm.kind === 'cancel' ? t.cancelBody(confirm.campaign.name) : t.deleteBody(confirm.campaign.name)}
          confirmLabel={confirm.kind === 'cancel' ? t.cancelCampaign : t.remove}
          saving={confirm.saving}
          error={confirm.error}
          locale={locale}
          onConfirm={() => void confirmAction()}
          onClose={closeConfirm}
          testId={confirm.kind === 'cancel' ? 'email-cancel-dialog' : 'email-delete-dialog'}
        />
      ) : null}
    </section>
  );
}
