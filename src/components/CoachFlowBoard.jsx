// F7.1 · «Tablero de flujo»: vista alternativa de «Hoy». Reutiliza el roster que /coach ya cargó y las tarjetas ABIERTAS de la
// misma lectura de genesis_coach_triage; no lee nada más, no arrastra tarjetas ni crea una cola paralela. Cada tarjeta conserva
// sus acciones habituales (revisar, responder, aplazar, descartar…) con el mismo flujo que la lista.
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2 } from 'lucide-react';
import { FLOW_COLUMNS, buildFlowBoard } from '../utils/flowBoard.js';
import { describeTriageCard } from '../utils/coachTriage.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COPY = {
  es: {
    columns: {
      SURVEY_DRAFT: 'Encuesta / Borrador',
      ATTENTION: 'Pendiente de revisión / Atención',
      ACTIVE: 'Activo en seguimiento',
      MILESTONE_RENEWAL: 'Hito / Renovación',
    },
    notes: {
      SURVEY_DRAFT: 'Borradores, cálculos o datos pendientes y atletas sin programa activado.',
      ATTENTION: 'Esperan tu revisión o respuesta. Tiene prioridad si un atleta coincide en varias columnas.',
      ACTIVE: 'Programa activado y sin tarjeta abierta entre las cargadas. No significa «al día».',
      MILESTONE_RENEWAL: 'Hitos, renovaciones, programas vencidos y fin de la versión nutricional.',
    },
    empty: 'Nadie en esta columna.',
    roster: { WAITING_ROOM: 'Sin programa activado (sala de espera)', PENDING_AUDIT: 'Rutina pendiente de auditoría (según el roster)' },
    program: { SCHEDULED: 'Programado', ACTIVE: 'Programa activo', PAUSED: 'En pausa' },
    plan: { ELITE: 'Élite', EVOLUCION: 'Evolución', IGNICION: 'Ignición' },
    noCard: 'Sin tarjeta abierta entre las cargadas',
    openFile: 'Abrir ficha',
    outside: 'fuera del roster cargado',
    coverageComplete: (cards, roster) => `Cubre las ${cards} tarjetas abiertas y los ${roster} atletas del roster cargado.`,
    coveragePartial: (cards, total, roster) => `Cubre ${cards} de ${total ?? '¿?'} tarjetas abiertas y ${roster} atletas del roster. Un atleta sin tarjeta cargada no se considera al día: carga más para completar.`,
    noRoster: 'El roster no está disponible: el tablero muestra solo los atletas con tarjetas abiertas cargadas.',
    priority: 'Si un atleta tiene señales de varias columnas aparece una vez, en la de mayor prioridad: Atención > Encuesta / Borrador > Hito / Renovación > Activo.',
    loadMore: 'Cargar más tarjetas',
    count: (n) => (n === 1 ? '1 atleta' : `${n} atletas`),
  },
  en: {
    columns: {
      SURVEY_DRAFT: 'Survey / Draft',
      ATTENTION: 'Pending review / Attention',
      ACTIVE: 'Active, in follow-up',
      MILESTONE_RENEWAL: 'Milestone / Renewal',
    },
    notes: {
      SURVEY_DRAFT: 'Drafts, pending calculations or data, and athletes without an activated program.',
      ATTENTION: 'Waiting for your review or reply. It wins when an athlete matches several columns.',
      ACTIVE: 'Activated program and no open card among those loaded. It does not mean “up to date”.',
      MILESTONE_RENEWAL: 'Milestones, renewals, expired programs and nutrition versions ending.',
    },
    empty: 'Nobody in this column.',
    roster: { WAITING_ROOM: 'No activated program (waiting room)', PENDING_AUDIT: 'Routine pending review (per the roster)' },
    program: { SCHEDULED: 'Scheduled', ACTIVE: 'Active program', PAUSED: 'Paused' },
    plan: { ELITE: 'Elite', EVOLUCION: 'Evolution', IGNICION: 'Ignition' },
    noCard: 'No open card among those loaded',
    openFile: 'Open file',
    outside: 'outside the loaded roster',
    coverageComplete: (cards, roster) => `Covers all ${cards} open cards and the ${roster} athletes in the loaded roster.`,
    coveragePartial: (cards, total, roster) => `Covers ${cards} of ${total ?? '?'} open cards and ${roster} roster athletes. An athlete without a loaded card is not considered up to date: load more to complete it.`,
    noRoster: 'The roster is not available: the board only shows athletes with loaded open cards.',
    priority: 'An athlete with signals in several columns appears once, in the highest priority: Attention > Survey / Draft > Milestone / Renewal > Active.',
    loadMore: 'Load more cards',
    count: (n) => (n === 1 ? '1 athlete' : `${n} athletes`),
  },
};

// F7.3: `onOpenFile` (Modo Ejemplo) sustituye la navegación a la ficha: los atletas ficticios no abren fichas reales.
export default function CoachFlowBoard({ roster, cards, envelope, cursor, loadingMore, onLoadMore, locale = 'es', renderActions, onOpenFile = null }) {
  const navigate = useNavigate();
  const lang = locale === 'en' ? 'en' : 'es';
  const t = COPY[lang];
  const openTotal = Number.isInteger(envelope?.totals?.OPEN) ? envelope.totals.OPEN : null;
  const board = useMemo(
    () => buildFlowBoard({ roster: roster || [], cards, complete: !cursor, openTotal }),
    [roster, cards, cursor, openTotal],
  );
  const { coverage } = board;

  return (
    <div className="space-y-3" data-testid="flow-board">
      <div
        className={`genesis-flow__coverage ${coverage.complete ? 'border border-[var(--genesis-border)]' : 'genesis-notice-warning'}`}
        role="note"
        data-testid="flow-board-coverage"
        data-complete={coverage.complete}
      >
        <p>{coverage.complete ? t.coverageComplete(coverage.cardsLoaded, coverage.rosterTotal) : t.coveragePartial(coverage.cardsLoaded, coverage.openTotal, coverage.rosterTotal)}</p>
        {roster ? null : <p className="mt-1">{t.noRoster}</p>}
        <p className="mt-1 genesis-text-muted">{t.priority}</p>
        {cursor ? (
          <button type="button" onClick={onLoadMore} disabled={loadingMore} data-testid="flow-board-load-more"
            className="genesis-control genesis-press mt-2 inline-flex items-center gap-2 border border-current px-4 text-xs font-bold disabled:opacity-50">
            {loadingMore ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
            {t.loadMore}
          </button>
        ) : null}
      </div>

      <div className="genesis-flow">
        {FLOW_COLUMNS.map((column) => {
          const items = board.columns[column];
          const headingId = `flow-column-${column}`;
          return (
            <section key={column} className="genesis-flow__column" aria-labelledby={headingId} data-testid="flow-column" data-column={column}>
              <div className="genesis-flow__column-head">
                <h3 id={headingId}>{t.columns[column]}</h3>
                <span className="genesis-flow__count"><span aria-hidden="true">{items.length}</span><span className="sr-only">{t.count(items.length)}</span></span>
              </div>
              <p className="genesis-flow__column-note">{t.notes[column]}</p>
              {items.length === 0 ? <p className="genesis-flow__column-note">{t.empty}</p> : (
                <ul className="grid gap-2" aria-labelledby={headingId}>
                  {items.map((item) => {
                    const fileTab = item.signals.some((signal) => signal.code === 'PENDING_AUDIT') ? 'training' : 'overview';
                    const meta = [item.plan ? t.plan[item.plan] || item.plan : null, item.programStatus ? t.program[item.programStatus] : null,
                      item.inRoster ? null : t.outside].filter(Boolean).join(' · ');
                    return (
                      <li key={item.athleteId} className="genesis-flow__item" data-testid="flow-item" data-athlete={item.athleteId} data-column={column}>
                        <h4>{item.name || '—'}</h4>
                        {meta ? <p className="genesis-flow__meta">{meta}</p> : null}
                        <ul className="genesis-flow__signals">
                          {item.signals.filter((signal) => signal.source === 'ROSTER').map((signal) => (
                            <li key={signal.code} data-signal={signal.code}>{t.roster[signal.code]}</li>
                          ))}
                          {item.withoutLoadedCard && column === 'ACTIVE' ? <li className="genesis-text-muted">{t.noCard}</li> : null}
                        </ul>
                        {item.cards.map((card) => {
                          const d = describeTriageCard(card, lang);
                          return (
                            <div key={card.key} className="mt-2 border-t border-[var(--genesis-border)] pt-2" data-testid="flow-card" data-category={card.category} data-kind={card.kind}>
                              <p className="text-xs font-bold text-[var(--genesis-text)]">{d.title}</p>
                              {renderActions ? renderActions(card, d.title) : null}
                            </div>
                          );
                        })}
                        {item.cards.length === 0 && item.inRoster && (onOpenFile || UUID_RE.test(String(item.athleteId))) ? (
                          <button type="button" onClick={() => (onOpenFile ? onOpenFile(t.openFile) : navigate(`/coach/client/${item.athleteId}?tab=${fileTab}`))} aria-label={`${t.openFile}: ${item.name || '—'}`}
                            className="genesis-control genesis-press mt-2 inline-flex items-center gap-2 border border-[var(--genesis-border)] px-3 text-xs font-bold text-[var(--genesis-text)]">
                            {t.openFile}<ArrowRight size={14} aria-hidden="true" />
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
