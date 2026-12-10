// F7.3 de diciembre · Piezas visibles de la guía: botón «Ayuda», invitación inicial al recorrido, panel de Ayuda (Playbook) y
// aviso del Modo Ejemplo. Textos ES/EN de guidanceText.js; foco visible y contraste con los tokens del tema.
import { CircleHelp, Compass, FlaskConical, X } from 'lucide-react';
import { useNativeDialog } from '../ui/useNativeDialog.js';
import { guidanceText } from '../../guidance/guidanceText.js';

/** Botón «Ayuda» (nombre accesible, abre un diálogo). */
export function HelpButton({ locale = 'es', onOpen, className = '' }) {
  const t = guidanceText(locale);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={t.help}
      data-tour="help"
      data-testid="help-open"
      className={className || 'genesis-control genesis-press grid min-h-11 min-w-11 place-items-center text-neutral-400 transition-colors hover:bg-white/5 hover:text-white'}
    >
      <CircleHelp size={18} aria-hidden="true" />
    </button>
  );
}

/** Invitación discreta, en la página (no flota ni tapa formularios): empezar o «Ahora no». */
export function TourInvitation({ locale = 'es', onStart, onDismiss }) {
  const t = guidanceText(locale);
  return (
    <section className="genesis-tour-invite genesis-enter" aria-label={t.inviteRegion} data-testid="tour-invitation">
      <span className="genesis-tour-invite__icon" aria-hidden="true"><Compass size={18} /></span>
      <div className="genesis-tour-invite__copy">
        <p className="genesis-tour-invite__title">{t.inviteTitle}</p>
        <p className="genesis-tour-invite__body">{t.inviteBody}</p>
      </div>
      <div className="genesis-tour-invite__actions">
        <button type="button" className="genesis-tour__button genesis-tour__button--primary" onClick={(event) => onStart(event.currentTarget)} data-testid="tour-invitation-start">
          {t.inviteStart}
        </button>
        <button type="button" className="genesis-tour__button" onClick={onDismiss} data-testid="tour-invitation-dismiss">{t.inviteLater}</button>
      </div>
    </section>
  );
}

/**
 * Panel de Ayuda. `tour`: { available, status: 'completed'|'skipped'|null, onStart }. `demo` (solo coach): { active, onEnter,
 * onExit } o null. `guides`: [{ id, title, steps }] ya filtradas por plan, apps y compuertas.
 */
export default function HelpCenter({ open, onClose, locale = 'es', tour = null, demo = null, guides = [] }) {
  const t = guidanceText(locale);
  const { ref, onBackdropClick } = useNativeDialog(open, onClose);
  const status = tour?.status === 'completed' ? t.tourDone : tour?.status === 'skipped' ? t.tourSkipped : t.tourNone;
  return (
    <dialog ref={ref} onClick={onBackdropClick} className="genesis-dialog genesis-help" aria-labelledby="genesis-help-title" data-testid="help-dialog">
      {open ? (
        <div className="genesis-help__panel">
          <div className="genesis-help__head">
            <h2 id="genesis-help-title" className="genesis-help__title">{t.helpTitle}</h2>
            <button type="button" className="genesis-help__close" onClick={onClose} aria-label={t.close} data-testid="help-close">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <p className="genesis-help__intro">{t.helpIntro}</p>

          <section className="genesis-help__section" aria-labelledby="genesis-help-tour">
            <h3 id="genesis-help-tour" className="genesis-help__h3">{t.tourSection}</h3>
            {tour?.available ? (
              <>
                <p className="genesis-help__note" data-testid="help-tour-status">{status}</p>
                <button type="button" className="genesis-tour__button genesis-tour__button--primary" onClick={tour.onStart} data-testid="help-tour">
                  {tour.status ? t.tourRepeat : t.tourStart}
                </button>
              </>
            ) : <p className="genesis-help__note">{t.tourUnavailable}</p>}
          </section>

          {demo ? (
            <section className="genesis-help__section" aria-labelledby="genesis-help-demo">
              <h3 id="genesis-help-demo" className="genesis-help__h3">{t.demoSection}</h3>
              <p className="genesis-help__note">{t.demoHelp}</p>
              <button type="button" className="genesis-tour__button" onClick={demo.active ? demo.onExit : demo.onEnter}
                data-testid="help-demo" data-state={demo.active ? 'active' : 'inactive'}>
                <FlaskConical size={14} aria-hidden="true" />
                {demo.active ? t.demoExit : t.demoEnter}
              </button>
            </section>
          ) : null}

          <section className="genesis-help__section" aria-labelledby="genesis-help-guides">
            <h3 id="genesis-help-guides" className="genesis-help__h3">{t.guidesSection}</h3>
            {guides.length ? (
              <ul className="genesis-help__guides" data-testid="help-guides">
                {guides.map((guide) => (
                  <li key={guide.id} data-guide={guide.id}>
                    <details className="genesis-help__guide">
                      <summary>{guide.title}</summary>
                      <ol aria-label={t.stepsLabel(guide.title)}>
                        {guide.steps.map((text) => <li key={text}>{text}</li>)}
                      </ol>
                    </details>
                  </li>
                ))}
              </ul>
            ) : <p className="genesis-help__note">{t.guidesEmpty}</p>}
          </section>
        </div>
      ) : null}
    </dialog>
  );
}

/** Aviso permanente del Modo Ejemplo (en la barra superior fija) con la salida y el último aviso de acción bloqueada. */
export function DemoBanner({ locale = 'es', notice = null, onExit }) {
  const t = guidanceText(locale);
  return (
    <div className="genesis-demo-banner" data-testid="demo-banner">
      <p className="genesis-demo-banner__label">
        <FlaskConical size={15} aria-hidden="true" />
        <strong>{t.demoBanner}</strong>
        <span className="genesis-demo-banner__hint">{t.demoBannerHint}</span>
      </p>
      <p className="genesis-demo-banner__notice" role="status" aria-live="polite" data-testid="demo-notice">
        {notice ? <span key={notice.id} data-notice-id={notice.id}>{t.demoDisabled}{notice.label ? ` · ${notice.label}` : ''}</span> : null}
      </p>
      <button type="button" className="genesis-demo-banner__exit" onClick={onExit} aria-label={t.demoExit} data-testid="demo-exit">
        {t.demoExitShort}
      </button>
    </div>
  );
}
