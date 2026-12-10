// F7.4 de diciembre · «Mis insignias» del atleta (/client/insignias). Móvil primero; el portal y su parte diaria no cargan
// nada de insignias: esta página lee su vitrina (MY_BADGES) solo al abrirse.
// - Insignias de su coach (copia guardada al entregarse: título, icono, color, fecha, nota y nombre del emisor; nunca el coach
//   actual tras una reasignación) con «Nueva» hasta abrir el detalle. Al abrirlo se marca como vista en el servidor
//   (idempotente) y «Nueva» desaparece solo con su respuesta.
// - Logros de Génesis (Fénix y demás) aparte, sin cambios en su evaluación automática.
// - El @usuario del emisor solo aparece si el servidor lo devuelve (emisor Coach Élite activo con usuario válido).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Award, Flame, RotateCcw, Sparkles, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext';
import GenesisAppShell from '../components/layout/GenesisAppShell';
import { GenesisSurface } from '../components/ui/GenesisUi';
import { useNativeDialog } from '../components/ui/useNativeDialog.js';
import BadgeMedallion from '../components/badges/BadgeMedallion.jsx';
import { nextDialogKey } from '../components/badges/badgeIcons.js';
import { loadMyBadges, markBadgeSeen } from '../services/coachBadgesService.js';
import {
  applySeen, badgeErrorCode, badgeErrorMessage, badgeText, formatAwardDay, formatAwardInstant, issuerHandle, showcaseModel,
} from '../utils/coachBadges.js';
import { instagramProfileUrl } from '../utils/instagramHandle.js';

function AwardDetail({ award, open, onClose, seenState, locale }) {
  const t = badgeText(locale);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose);
  const handle = issuerHandle(award);
  const url = handle ? instagramProfileUrl(handle) : null;
  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-cb__dialog genesis-cb__dialog--sheet" aria-labelledby="my-badge-title" data-testid="my-badge-detail">
      <div className="genesis-cb__dialog-head">
        <span className="genesis-cb__label">{award?.issuerIsCurrentCoach === false ? t.previousCoach : t.fromCoach}</span>
        <button type="button" className="genesis-ca__icon-button" onClick={onClose} aria-label={t.close}><X size={16} aria-hidden="true" /></button>
      </div>
      {award ? (
        <div className="genesis-cb__dialog-body genesis-cb__detail">
          <BadgeMedallion icon={award.icon} accent={award.accent} size={96} />
          <h2 id="my-badge-title" className="genesis-cb__detail-title">{award.title}</h2>
          {award.description ? <p className="genesis-cb__text">{award.description}</p> : null}
          <dl className="genesis-cb__summary">
            {award.note ? <div><dt>{t.detailNote}</dt><dd data-testid="my-badge-note">“{award.note}”</dd></div> : null}
            <div><dt>{t.detailDate}</dt><dd>{formatAwardDay(award.awardDay, locale)}</dd></div>
            <div>
              <dt>{t.detailIssuer}</dt>
              <dd data-testid="my-badge-issuer">
                {award.issuerName || t.issuerFallback}
                {url ? (
                  <> · <a href={url} target="_blank" rel="noopener noreferrer" className="genesis-cb__link" data-testid="my-badge-instagram">@{handle}<span className="sr-only"> ({t.instagram})</span></a></>
                ) : null}
              </dd>
            </div>
          </dl>
          <p role="status" aria-live="polite" className="genesis-cb__note" data-testid="my-badge-seen-state" data-state={seenState}>
            {seenState === 'saving' ? t.seenSaving : seenState === 'failed' ? t.seenFailed : ''}
          </p>
        </div>
      ) : null}
    </dialog>
  );
}

export default function AthleteBadges() {
  const { locale } = useLocale();
  const t = badgeText(locale);
  const [view, setView] = useState({ status: 'loading', coach: [], genesis: [], error: null });
  const [detail, setDetail] = useState(null);
  const [seenState, setSeenState] = useState('idle');
  const marking = useRef(new Set());

  const load = useCallback(async () => {
    setView((current) => ({ ...current, status: 'loading', error: null }));
    const response = await loadMyBadges(supabase);
    if (response.error) {
      setView({ status: 'error', coach: [], genesis: [], error: badgeErrorCode(response.error) });
      return;
    }
    const model = showcaseModel(response.data);
    setView({ status: 'ready', coach: model.coach, genesis: model.genesis, error: null });
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  const open = async (award) => {
    setDetail({ id: award.id, open: true, key: nextDialogKey() });
    if (award.seen || marking.current.has(award.id)) {
      setSeenState('idle');
      return;
    }
    marking.current.add(award.id);
    setSeenState('saving');
    const response = await markBadgeSeen(supabase, award.id);
    marking.current.delete(award.id);
    if (response.error) {
      setSeenState('failed');
      return;
    }
    setSeenState('idle');
    setView((current) => ({ ...current, coach: applySeen(current.coach, response.data?.award) }));
  };
  const close = useCallback(() => setDetail((current) => (current ? { ...current, open: false } : current)), []);

  const unseen = view.coach.filter((item) => !item.seen).length;
  const current = detail ? view.coach.find((item) => item.id === detail.id) ?? null : null;
  const empty = view.status === 'ready' && view.coach.length === 0 && view.genesis.length === 0;

  return (
    <GenesisAppShell
      title={t.mine}
      eyebrow={t.mineEyebrow}
      description={t.mineIntro}
      actions={(
        <Link to="/client" className="genesis-control inline-flex min-h-11 items-center gap-2 px-3 py-2 text-white" data-testid="my-badges-back">
          <ArrowLeft size={16} aria-hidden="true" /> {t.backToPortal}
        </Link>
      )}
    >
      <div className="genesis-cb genesis-cb--athlete mx-auto w-full max-w-3xl" data-testid="my-badges" data-state={view.status}>
        {view.status === 'loading' ? <p role="status" className="genesis-cb__note">{t.loading}</p> : null}
        {view.status === 'error' ? (
          <GenesisSurface className="p-5" role="alert">
            <p className="genesis-cb__text">{t.loadFailed} {badgeErrorMessage(view.error, locale)}</p>
            <button type="button" className="genesis-ca__button mt-3" onClick={() => void load()} data-testid="my-badges-retry">
              <RotateCcw size={14} aria-hidden="true" /> {t.retry}
            </button>
          </GenesisSurface>
        ) : null}

        {empty ? (
          <GenesisSurface className="genesis-cb__empty" data-testid="my-badges-empty">
            <Sparkles size={22} aria-hidden="true" className="genesis-cb__empty-icon" />
            <h2 className="genesis-ca__h3">{t.emptyTitle}</h2>
            <p className="genesis-cb__text">{t.emptyText}</p>
          </GenesisSurface>
        ) : null}

        {view.status === 'ready' && view.coach.length > 0 ? (
          <GenesisSurface className="genesis-cb__panel">
            <div className="genesis-cb__panel-head">
              <h2 className="genesis-ca__h3">{t.fromCoach}</h2>
              {unseen ? <span className="genesis-cb__pill" data-testid="my-badges-unseen">{t.unseenCount(unseen)}</span> : null}
            </div>
            <ul className="genesis-cb__showcase" data-testid="my-badges-coach">
              {view.coach.map((award) => (
                <li key={award.id}>
                  <button
                    type="button"
                    className="genesis-cb__award"
                    onClick={() => void open(award)}
                    aria-label={`${t.openDetail(award.title)}${award.seen ? '' : ` · ${t.newBadge}`}`}
                    aria-haspopup="dialog"
                    data-testid="my-badge"
                    data-award-id={award.id}
                    data-seen={String(Boolean(award.seen))}
                  >
                    <BadgeMedallion icon={award.icon} accent={award.accent} size={56} />
                    <span className="genesis-cb__award-copy">
                      <strong>{award.title}</strong>
                      <span className="genesis-cb__meta">{t.awardedOn(formatAwardDay(award.awardDay, locale))}</span>
                      <span className="genesis-cb__meta">{t.awardedBy(award.issuerName || t.issuerFallback)}</span>
                    </span>
                    {award.seen ? null : <span className="genesis-cb__pill" data-testid="my-badge-new">{t.newBadge}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </GenesisSurface>
        ) : null}

        {view.status === 'ready' && !empty ? (
          <GenesisSurface className="genesis-cb__panel" data-testid="my-badges-genesis">
            <h2 className="genesis-ca__h3">{t.fromGenesis}</h2>
            {view.genesis.length === 0 ? <p className="genesis-cb__note">{t.noGenesis}</p> : (
              <ul className="genesis-cb__list">
                {view.genesis.map((badge) => (
                  <li key={badge.id} className="genesis-cb__row" data-testid="my-genesis-badge" data-code={badge.code} data-source={badge.source}>
                    <span className="genesis-cb__genesis-icon" aria-hidden="true">
                      {badge.code === 'FENIX_12W' ? <Flame size={20} /> : <Award size={20} />}
                    </span>
                    <div className="genesis-cb__card-copy">
                      <strong className="genesis-cb__text">{badge.name || badge.code}</strong>
                      {badge.description ? <span className="genesis-cb__meta">{badge.description}</span> : null}
                      <span className="genesis-cb__meta">
                        {badge.source === 'GENESIS' ? t.genesisSource : t.legacySource}
                        {badge.awardedAt ? ` · ${formatAwardInstant(badge.awardedAt, locale)}` : ''}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </GenesisSurface>
        ) : null}
      </div>
      {detail ? (
        <AwardDetail key={detail.key} award={current} open={detail.open} onClose={close} seenState={seenState} locale={locale} />
      ) : null}
    </GenesisAppShell>
  );
}
