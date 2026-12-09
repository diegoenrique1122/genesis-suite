// F7.4 de diciembre · Vista «Insignias» del Command Center (solo Coach Élite). Se descarga con React.lazy y solo llama a la
// RPC al abrirse (una lectura: COACH_OVERVIEW) y tras cada cambio confirmado por el servidor.
// - Activas (máx. 24) con vista previa, entregas, «Otorgar», «Editar» y «Archivar»; archivadas con «Restaurar».
// - Entregas recientes a los atletas que el coach tiene asignados hoy (el servidor ya filtra las de reasignados).
// - Los mensajes de éxito salen SOLO de la respuesta del servidor. En el Modo Ejemplo, `client` es el de memoria.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, ChevronDown, Medal, Pencil, Plus, RotateCcw, Send, X } from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext';
import { supabase } from '../../supabaseClient';
import { useNativeDialog } from '../ui/useNativeDialog.js';
import { GenesisEmptyState, GenesisSectionHeading, GenesisSurface } from '../ui/GenesisUi';
import BadgeMedallion from './BadgeMedallion.jsx';
import BadgeTemplateEditor from './BadgeTemplateEditor.jsx';
import AwardBadgeDialog from './AwardBadgeDialog.jsx';
import { nextDialogKey } from './badgeIcons.js';
import { archiveBadgeTemplate, loadCoachBadges, restoreBadgeTemplate } from '../../services/coachBadgesService.js';
import {
  BADGE_LIMITS, badgeErrorCode, badgeErrorMessage, badgeText, formatAwardDay, templateOutcome,
} from '../../utils/coachBadges.js';

function ArchiveConfirm({ template, open, saving, error, onConfirm, onClose, locale }) {
  const t = badgeText(locale);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose);
  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-cb__dialog genesis-cb__dialog--small" aria-labelledby="badge-archive-title" data-testid="badge-archive-dialog">
      <div className="genesis-cb__dialog-head">
        <h2 id="badge-archive-title">{t.archive}</h2>
        <button type="button" className="genesis-ca__icon-button" onClick={onClose} aria-label={t.close}><X size={16} aria-hidden="true" /></button>
      </div>
      <div className="genesis-cb__dialog-body genesis-cb__form">
        <p className="genesis-cb__text">{template ? t.archiveConfirm(template.title) : ''}</p>
        {error ? <p role="alert" className="genesis-cb__alert">{badgeErrorMessage(error, locale)}</p> : null}
        <div className="genesis-cb__footer">
          <button type="button" className="genesis-ca__button" onClick={onClose}>{t.cancel}</button>
          <button type="button" className="genesis-ca__button genesis-ca__button--primary" onClick={onConfirm} disabled={saving} aria-busy={saving ? 'true' : undefined} data-testid="badge-archive-confirm">
            {t.archive}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default function CoachBadgesManager({ client = supabase }) {
  const { locale } = useLocale();
  const t = badgeText(locale);
  const [view, setView] = useState({ status: 'loading', data: null, error: null });
  const [notice, setNotice] = useState(null);
  const [editor, setEditor] = useState(null);
  const [archiveState, setArchiveState] = useState(null);
  const [award, setAward] = useState(null);
  const [restoring, setRestoring] = useState(null);
  const latest = useRef(0);
  const headingRef = useRef(null);

  // Si el control que tenía el foco desaparece con la recarga (p. ej. la tarjeta archivada), el foco pasa a «Activas».
  const ensureFocus = useCallback(() => {
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) headingRef.current?.focus({ preventScroll: false });
    });
  }, []);

  const load = useCallback(async ({ quiet = false } = {}) => {
    const ticket = latest.current + 1;
    latest.current = ticket;
    if (!quiet) setView((current) => ({ ...current, status: current.data ? 'refreshing' : 'loading', error: null }));
    const response = await loadCoachBadges(client);
    if (latest.current !== ticket) return null;
    if (response.error) {
      setView((current) => ({ status: current.data ? 'ready' : 'error', data: current.data, error: badgeErrorCode(response.error) }));
      return null;
    }
    setView({ status: 'ready', data: response.data, error: null });
    return response.data;
  }, [client]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  const data = view.data;
  const templates = data?.templates || [];
  const archived = data?.archived || [];
  const recent = data?.recent || [];
  const max = data?.params?.maxActiveTemplates ?? BADGE_LIMITS.maxActive;
  const activeCount = data?.activeCount ?? templates.length;
  const atLimit = activeCount >= max;

  const say = (text, tone = 'success') => setNotice({ id: nextDialogKey(), text, tone });

  const onSaved = async (result, action) => {
    // Se cierra (sin desmontar) para que el foco vuelva al botón que abrió el editor.
    setEditor((state) => (state ? { ...state, open: false } : state));
    say(templateOutcome(action, result, locale), result?.outcome === 'UNCHANGED' ? 'info' : 'success');
    if (result?.outcome !== 'UNCHANGED') await load({ quiet: true });
    ensureFocus();
  };

  // Otra pestaña cambió la insignia: se recarga y el editor recibe la versión actual (misma id, revisión nueva).
  const onStale = async (templateId) => {
    const fresh = await load({ quiet: true });
    return fresh?.templates?.find((item) => item.id === templateId) ?? null;
  };

  const confirmArchive = async () => {
    const template = archiveState?.template;
    if (!template || archiveState.saving) return;
    setArchiveState((state) => ({ ...state, saving: true, error: null }));
    const response = await archiveBadgeTemplate(client, template);
    if (response.error) {
      const code = badgeErrorCode(response.error);
      setArchiveState((state) => ({ ...state, saving: false, error: code }));
      if (code.code === 'TEMPLATE_STALE') {
        const fresh = await load({ quiet: true });
        const next = fresh?.templates?.find((item) => item.id === template.id);
        if (next) setArchiveState((state) => ({ ...state, template: next }));
      }
      return;
    }
    setArchiveState((state) => (state ? { ...state, open: false, saving: false } : state));
    say(templateOutcome('TEMPLATE_ARCHIVE', response.data, locale));
    await load({ quiet: true });
    ensureFocus();
  };

  const restore = async (template) => {
    if (restoring) return;
    setRestoring(template.id);
    const response = await restoreBadgeTemplate(client, template);
    setRestoring(null);
    if (response.error) {
      say(badgeErrorMessage(response.error, locale), 'danger');
      if (badgeErrorCode(response.error).code === 'TEMPLATE_STALE') await load({ quiet: true });
      return;
    }
    say(templateOutcome('TEMPLATE_RESTORE', response.data, locale));
    await load({ quiet: true });
    ensureFocus();
  };

  const openAward = (templateId = null) => setAward({ key: nextDialogKey(), open: true, templateId });
  const closeAward = useCallback(() => setAward((state) => (state ? { ...state, open: false } : state)), []);
  const closeEditor = useCallback(() => setEditor((state) => (state ? { ...state, open: false } : state)), []);
  const closeArchive = useCallback(() => setArchiveState((state) => (state ? { ...state, open: false } : state)), []);

  if (view.status === 'loading' && !data) {
    return (
      <section className="genesis-cb genesis-enter" data-testid="badges-manager" data-state="loading">
        <p role="status" className="genesis-cb__note">{t.loading}</p>
      </section>
    );
  }

  if (!data) {
    return (
      <section className="genesis-cb genesis-enter" data-testid="badges-manager" data-state="error">
        <GenesisSurface className="p-5" role="alert">
          <p className="genesis-cb__text">{t.loadFailedCoach} {badgeErrorMessage(view.error, locale)}</p>
          <button type="button" className="genesis-ca__button mt-3" onClick={() => void load()} data-testid="badges-retry">
            <RotateCcw size={14} aria-hidden="true" /> {t.retry}
          </button>
        </GenesisSurface>
      </section>
    );
  }

  return (
    <section className="genesis-cb genesis-enter" data-testid="badges-manager" data-state="ready" aria-busy={view.status === 'refreshing' ? 'true' : undefined}>
      <GenesisSectionHeading
        title={t.managerTitle}
        description={t.managerIntro}
        action={(
          <div className="genesis-cb__actions">
            <button type="button" className="genesis-ca__button genesis-ca__button--primary" onClick={() => openAward()} data-testid="badges-award-open">
              <Send size={14} aria-hidden="true" /> {t.award}
            </button>
            <button type="button" className="genesis-ca__button" onClick={() => setEditor({ key: nextDialogKey(), open: true, template: null })} disabled={atLimit} data-testid="badges-create">
              <Plus size={14} aria-hidden="true" /> {t.create}
            </button>
          </div>
        )}
      />

      <p className="genesis-cb__meta" data-testid="badges-active-count" data-at-limit={String(atLimit)}>
        {t.activeCount(activeCount, max)}{atLimit ? ` · ${t.limitReached}` : ''}
      </p>
      <p role="status" aria-live="polite" className="genesis-cb__notice" data-tone={notice?.tone} data-testid="badges-notice">{notice?.text || ''}</p>
      {view.error ? <p role="alert" className="genesis-cb__alert">{badgeErrorMessage(view.error, locale)}</p> : null}

      <GenesisSurface className="genesis-cb__panel">
        <h3 ref={headingRef} tabIndex={-1} className="genesis-ca__h3 genesis-cb__focus-target" data-testid="badges-templates-heading">{t.templates}</h3>
        {templates.length === 0 ? (
          <GenesisEmptyState icon={Medal} title={t.noTemplates} description="" />
        ) : (
          <ul className="genesis-cb__grid" data-testid="badges-templates">
            {templates.map((template) => (
              <li key={template.id} className="genesis-cb__card" data-testid="badge-template" data-template-id={template.id}>
                <div className="genesis-cb__card-head">
                  <BadgeMedallion icon={template.icon} accent={template.accent} size={52} />
                  <div className="genesis-cb__card-copy">
                    <h4 className="genesis-ca__h4">{template.title}</h4>
                    {template.description ? <p className="genesis-cb__text">{template.description}</p> : null}
                    <p className="genesis-cb__meta">{t.awardsCount(template.awardCount ?? 0)}</p>
                  </div>
                </div>
                <div className="genesis-cb__card-actions">
                  <button type="button" className="genesis-ca__link" onClick={() => openAward(template.id)} aria-label={`${t.awardThis} «${template.title}»`} data-testid="badge-award">
                    <Send size={14} aria-hidden="true" /> {t.awardThis}
                  </button>
                  <button type="button" className="genesis-ca__link" onClick={() => setEditor({ key: nextDialogKey(), open: true, template })} aria-label={`${t.edit} «${template.title}»`} data-testid="badge-edit">
                    <Pencil size={14} aria-hidden="true" /> {t.edit}
                  </button>
                  <button type="button" className="genesis-ca__link" onClick={() => setArchiveState({ key: nextDialogKey(), open: true, template, saving: false, error: null })} aria-label={`${t.archive} «${template.title}»`} data-testid="badge-archive">
                    <Archive size={14} aria-hidden="true" /> {t.archive}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </GenesisSurface>

      <GenesisSurface className="genesis-cb__panel">
        <details className="genesis-cb__details" data-testid="badges-archived">
          <summary>
            <ChevronDown size={14} aria-hidden="true" className="genesis-cb__chevron" /> {t.archived} ({archived.length})
          </summary>
          <p className="genesis-cb__note">{t.archivedHint}</p>
          {archived.length === 0 ? <p className="genesis-cb__note">{t.noArchived}</p> : (
            <ul className="genesis-cb__list">
              {archived.map((template) => (
                <li key={template.id} className="genesis-cb__row" data-testid="badge-archived" data-template-id={template.id}>
                  <BadgeMedallion icon={template.icon} accent={template.accent} size={36} />
                  <div className="genesis-cb__card-copy">
                    <strong className="genesis-cb__text">{template.title}</strong>
                    <span className="genesis-cb__meta">{t.awardsCount(template.awardCount ?? 0)}</span>
                  </div>
                  <button type="button" className="genesis-ca__link" onClick={() => void restore(template)} disabled={atLimit || restoring === template.id} aria-label={`${t.restore} «${template.title}»`} data-testid="badge-restore">
                    <RotateCcw size={14} aria-hidden="true" /> {t.restore}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </details>
      </GenesisSurface>

      <GenesisSurface className="genesis-cb__panel">
        <h3 className="genesis-ca__h3">{t.recent}</h3>
        {recent.length === 0 ? <p className="genesis-cb__note">{t.noRecent}</p> : (
          <ul className="genesis-cb__list" data-testid="badges-recent">
            {recent.map((item) => (
              <li key={item.id} className="genesis-cb__row" data-testid="badge-recent">
                <BadgeMedallion icon={item.icon} accent={item.accent} size={36} />
                <div className="genesis-cb__card-copy">
                  <strong className="genesis-cb__text">{item.title}</strong>
                  <span className="genesis-cb__meta">{item.athleteName || t.athleteFallback} · {formatAwardDay(item.awardDay, locale)}</span>
                  {item.note ? <span className="genesis-cb__meta genesis-cb__quote">“{item.note}”</span> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </GenesisSurface>

      {editor ? (
        <BadgeTemplateEditor
          key={editor.key}
          client={client}
          open={editor.open}
          template={editor.template}
          onClose={closeEditor}
          onSaved={onSaved}
          onStale={onStale}
        />
      ) : null}
      {archiveState ? (
        <ArchiveConfirm
          key={archiveState.key}
          template={archiveState.template}
          open={archiveState.open}
          saving={archiveState.saving}
          error={archiveState.error}
          onConfirm={() => void confirmArchive()}
          onClose={closeArchive}
          locale={locale}
        />
      ) : null}
      {award ? (
        <AwardBadgeDialog
          key={award.key}
          client={client}
          open={award.open}
          onClose={closeAward}
          initialTemplateId={award.templateId}
          templates={templates}
          onAwarded={() => void load({ quiet: true })}
        />
      ) : null}
    </section>
  );
}
