// F4 · Pestaña «Hoy» del coach: bandeja de decisiones en cuatro colas (contacto, revisiones, continuidad y registros).
// Lee public.genesis_coach_triage (calculado al abrir, sin cron). Las acciones solo cambian el estado de la TARJETA del coach
// (aplazar, descartar, reabrir, información pedida): nunca aprueban, rechazan, envían mensajes ni cambian prescripciones.
// Pedir información, felicitar y coordinar renovación abren el chat con un borrador editable que exige confirmación.
// F7.1: misma lectura y mismas acciones en dos disposiciones, «Decisiones de hoy» (lista) y «Tablero de flujo» (columnas a
// partir del roster ya cargado). Cambiar de disposición con los filtros por defecto no vuelve a leer.
// F7.3: en Modo Ejemplo (`demo`) el cliente es el de memoria; «Revisar», las acciones de chat y «Abrir ficha» no navegan:
// avisan «Acción deshabilitada en modo ejemplo». Aplazar, descartar y reabrir cambian solo la memoria de la demo.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Inbox, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { recordPilotMetric } from '../services/pilotMetricsService.js';
import { useLocale } from '../contexts/LocaleContext';
import { GenesisEmptyState, GenesisSectionHeading, GenesisSurface } from './ui/GenesisUi';
import CoachFlowBoard from './CoachFlowBoard.jsx';
import {
  SEARCH_MAX, SNOOZE_DAYS, TRIAGE_QUEUES, TRIAGE_STATES, buildChatTriageState, describeMutationResult, describeNotEvaluable,
  describeTriageCard, describeTriageState, formatInstant, isChatAction, programDraftServices, triageLabels,
} from '../utils/coachTriage.js';
import { createTriageService, newRequestId, toTriageError, triageErrorMessage } from '../services/triageService.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAN = { es: { ELITE: 'Élite', EVOLUCION: 'Evolución', IGNICION: 'Ignición' }, en: { ELITE: 'Elite', EVOLUCION: 'Evolution', IGNICION: 'Ignition' } };

const COPY = {
  es: {
    title: 'Hoy',
    description: 'Decisiones del día calculadas al abrir. La prioridad es administrativa: no es un diagnóstico ni una predicción. Nada se envía solo.',
    refresh: 'Actualizar',
    computedAt: 'Calculado',
    all: 'Todas',
    queues: 'Colas',
    state: 'Estado',
    search: 'Buscar atleta',
    searchButton: 'Buscar',
    clearSearch: 'Quitar búsqueda',
    loading: 'Cargando la bandeja…',
    retry: 'Reintentar',
    loadMore: 'Cargar más',
    showing: (n, total) => `Mostrando ${n} de ${total}`,
    emptyTitle: { OPEN: 'Nada pendiente aquí.', SNOOZED: 'No hay tarjetas aplazadas.', INFO_REQUESTED: 'No hay tarjetas con información pedida.', DISMISSED: 'No hay tarjetas descartadas.' },
    emptyText: 'Cuando haya algo que decidir sobre tus atletas aparecerá aquí con su motivo, fecha y evidencia.',
    errorTitle: 'No se pudo cargar la bandeja.',
    unknown: 'Desconocido',
    notEvaluableTitle: (n) => `${n} ${n === 1 ? 'atleta' : 'atletas'} sin seguimiento evaluable (no son alertas)`,
    snoozeFor: 'Aplazar durante',
    days: (n) => `${n} ${n === 1 ? 'día' : 'días'}`,
    dismissAs: 'Descartar como',
    cancel: 'Cancelar',
    actionsFor: (title) => `Acciones: ${title}`,
    chatHint: 'Abre el chat con un borrador editable; enviar exige tu confirmación.',
    layout: 'Disposición de «Hoy»',
    list: 'Decisiones de hoy',
    board: 'Tablero de flujo',
    reviewService: (name) => `Revisar ${name.toLowerCase()}`,
  },
  en: {
    title: 'Today',
    description: 'Today’s decisions, computed when you open this tab. Priority is administrative: not a diagnosis or a prediction. Nothing is sent automatically.',
    refresh: 'Refresh',
    computedAt: 'Computed',
    all: 'All',
    queues: 'Queues',
    state: 'State',
    search: 'Search athlete',
    searchButton: 'Search',
    clearSearch: 'Clear search',
    loading: 'Loading the inbox…',
    retry: 'Retry',
    loadMore: 'Load more',
    showing: (n, total) => `Showing ${n} of ${total}`,
    emptyTitle: { OPEN: 'Nothing pending here.', SNOOZED: 'No snoozed cards.', INFO_REQUESTED: 'No cards with information requested.', DISMISSED: 'No dismissed cards.' },
    emptyText: 'When there is something to decide about your athletes it will appear here with its reason, date and evidence.',
    errorTitle: 'The inbox could not be loaded.',
    unknown: 'Unknown',
    notEvaluableTitle: (n) => `${n} ${n === 1 ? 'athlete' : 'athletes'} without an evaluable follow-up (not alerts)`,
    snoozeFor: 'Snooze for',
    days: (n) => `${n} ${n === 1 ? 'day' : 'days'}`,
    dismissAs: 'Dismiss as',
    cancel: 'Cancel',
    actionsFor: (title) => `Actions: ${title}`,
    chatHint: 'Opens the chat with an editable draft; sending requires your confirmation.',
    layout: '“Today” layout',
    list: 'Today’s decisions',
    board: 'Flow board',
    reviewService: (name) => `Review ${name.toLowerCase()}`,
  },
};

/** Destino autorizado de la tarjeta (solo rutas conocidas; cualquier otra cosa no navega). */
function linkTarget(card) {
  const link = card?.link || {};
  if (link.path === '/chat') return { path: '/chat' };
  const match = /^\/coach\/client\/([0-9a-f-]{36})$/i.exec(String(link.path || ''));
  if (!match || !UUID_RE.test(match[1])) return null;
  const tab = ['nutrition', 'training', 'discipline', 'overview', 'history'].includes(link.tab) ? link.tab : 'overview';
  return { path: `${link.path}?tab=${tab}` };
}

function cardActions(card) {
  const offered = Array.isArray(card.actions) ? card.actions : [];
  if (card.state === 'OPEN') return offered;
  const nav = offered.filter((a) => a === 'REVIEW' || a === 'REPLY');
  return [...nav, 'REOPEN', ...(card.state !== 'DISMISSED' && offered.includes('DISMISS') ? ['DISMISS'] : [])];
}

export default function CoachTriagePanel({ client = supabase, roster = null, layout = 'list', onLayoutChange = null, demo = null }) {
  const navigate = useNavigate();
  const { locale } = useLocale();
  const lang = locale === 'en' ? 'en' : 'es';
  const t = COPY[lang];
  const labels = triageLabels(lang);
  const service = useMemo(() => createTriageService(client), [client]);

  const [queue, setQueue] = useState(null);
  const [state, setState] = useState('OPEN');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [envelope, setEnvelope] = useState(null);
  const [cards, setCards] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [notice, setNotice] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const [menu, setMenu] = useState(null);
  const pending = useRef(new Map());
  const sequence = useRef(0);
  const noticeRef = useRef(null);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setStatus((previous) => (previous === 'ready' ? 'refreshing' : 'loading'));
    setLoadError(null);
    try {
      const data = await service.read({ queue, state, search });
      if (current !== sequence.current) return;
      setEnvelope(data);
      setCards(Array.isArray(data.cards) ? data.cards : []);
      setCursor(data.next_cursor || null);
      setStatus('ready');
      // F6.3: denominador de la tasa de acción (tarjetas abiertas vistas hoy; el servidor guarda el máximo del día).
      const openTotal = Number(data?.totals?.OPEN);
      if (!queue && state === 'OPEN' && !search && Number.isInteger(openTotal)) recordPilotMetric('TRIAGE_VIEW', { count: openTotal }, client);
    } catch (error) {
      if (current !== sequence.current) return;
      setLoadError(toTriageError(error));
      setStatus('error');
    }
  }, [service, client, queue, state, search]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  // El tablero muestra TODAS las abiertas: al entrar en él se restablecen los filtros (si ya lo estaban, no se relee).
  const board = layout === 'board';
  useEffect(() => {
    if (!board) return undefined;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setQueue(null);
      setState('OPEN');
      setSearch('');
      setSearchInput('');
      setMenu(null);
    });
    return () => { cancelled = true; };
  }, [board]);

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    const current = sequence.current;
    setLoadingMore(true);
    try {
      const data = await service.read({ queue, state, search, cursor });
      if (current !== sequence.current) return;
      setCards((previous) => {
        const seen = new Set(previous.map((card) => card.key));
        return [...previous, ...(data.cards || []).filter((card) => !seen.has(card.key))];
      });
      setCursor(data.next_cursor || null);
      setEnvelope((previous) => ({ ...previous, ...data, cards: undefined }));
    } catch (error) {
      setNotice({ tone: 'error', text: triageErrorMessage(toTriageError(error), lang), retry: loadMore });
    } finally {
      setLoadingMore(false);
    }
  };

  const showNotice = (value) => {
    setNotice(value);
    queueMicrotask(() => noticeRef.current?.focus());
  };

  // Una decisión: request_id estable por intención (el reintento tras un fallo de red reutiliza el mismo valor).
  const decide = async (action, card, options = {}) => {
    const intent = `${card.key}|${card.revision}|${action}|${options.days ?? ''}|${options.reason ?? ''}`;
    const requestId = pending.current.get(intent) || newRequestId();
    pending.current.set(intent, requestId);
    setBusyKey(card.key);
    setMenu(null);
    try {
      const result = await service.decide(action, card, { requestId, ...options });
      pending.current.delete(intent);
      showNotice({ tone: result.ok ? 'ok' : 'warn', text: describeMutationResult(result, lang, { action, days: options.days }) });
      await load();
    } catch (error) {
      const failure = toTriageError(error);
      if (!failure.retryable) pending.current.delete(intent);
      showNotice({ tone: 'error', text: triageErrorMessage(failure, lang), retry: failure.retryable ? () => decide(action, card, options) : null });
    } finally {
      setBusyKey(null);
    }
  };

  const onAction = (action, card) => {
    if (demo && (action === 'REVIEW' || isChatAction(action))) {
      demo.onBlocked?.(labels.actions[action]);
      return;
    }
    if (action === 'REVIEW') {
      const target = linkTarget(card);
      if (target) navigate(target.path);
      return;
    }
    if (isChatAction(action)) {
      const navState = buildChatTriageState(action, card, lang);
      if (navState?.triage?.athleteUserId) navigate('/chat', { state: navState });
      return;
    }
    if (action === 'SNOOZE' || action === 'DISMISS') {
      setMenu((current) => (current?.key === card.key && current.kind === action ? null : { key: card.key, kind: action }));
      return;
    }
    if (action === 'REOPEN') void decide('REOPEN', card);
  };

  // F7.6: cada servicio de un borrador del programa abre su punto exacto de la ficha (pestaña y borrador).
  const openDraft = (entry) => {
    if (demo) {
      demo.onBlocked?.(t.reviewService(entry.serviceLabel));
      return;
    }
    if (entry.link) navigate(entry.link);
  };

  const submitSearch = (event) => {
    event.preventDefault();
    setSearch(searchInput.trim().slice(0, SEARCH_MAX));
  };
  const clearSearch = () => {
    setSearchInput('');
    setSearch('');
  };

  // Acciones de una tarjeta (lista y tablero): mismo flujo, mismos menús de aplazar y descartar.
  const renderActions = (card, title) => {
    const busy = busyKey === card.key;
    const menuOpen = menu?.key === card.key ? menu.kind : null;
    const dismissReasons = card.category === 'CHAT' ? ['ACKNOWLEDGED', 'HANDLED'] : ['HANDLED', 'NOT_RELEVANT'];
    const drafts = programDraftServices(card, lang).filter((entry) => entry.link);
    return (
      <>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t.actionsFor(title)}>
          {cardActions(card).map((action) => (action === 'REVIEW' && drafts.length ? drafts.map((entry) => (
            <button key={`REVIEW:${entry.service}`} type="button" disabled={busy} onClick={() => openDraft(entry)}
              data-action="REVIEW" data-service={entry.service}
              className="genesis-control genesis-press inline-flex items-center gap-2 border border-white bg-white px-3 text-xs font-bold text-black disabled:opacity-50">
              {t.reviewService(entry.serviceLabel)}
            </button>
          )) : (
            <button key={action} type="button" disabled={busy} onClick={() => onAction(action, card)}
              aria-expanded={action === 'SNOOZE' || action === 'DISMISS' ? menuOpen === action : undefined}
              title={isChatAction(action) && action !== 'REPLY' ? t.chatHint : undefined}
              data-action={action}
              className={`genesis-control genesis-press inline-flex items-center gap-2 border px-3 text-xs font-bold disabled:opacity-50 ${action === 'REVIEW' || action === 'REPLY' ? 'border-white bg-white text-black' : 'border-neutral-700 text-neutral-200 hover:bg-white/5'}`}>
              {busy && menuOpen == null && action === 'REOPEN' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
              {labels.actions[action]}
            </button>
          )))}
        </div>
        {menuOpen === 'SNOOZE' ? (
          <div role="group" aria-label={t.snoozeFor} className="genesis-enter mt-2 flex flex-wrap items-center gap-2 text-xs text-neutral-300">
            <span>{t.snoozeFor}</span>
            {SNOOZE_DAYS.map((n) => (
              <button key={n} type="button" disabled={busy} data-snooze={n} onClick={() => void decide('SNOOZE', card, { days: n })}
                className="genesis-control genesis-press border border-neutral-700 px-3 font-bold hover:bg-white/5">{t.days(n)}</button>
            ))}
            <button type="button" onClick={() => setMenu(null)} className="genesis-control px-3 text-neutral-400">{t.cancel}</button>
          </div>
        ) : null}
        {menuOpen === 'DISMISS' ? (
          <div role="group" aria-label={t.dismissAs} className="genesis-enter mt-2 flex flex-wrap items-center gap-2 text-xs text-neutral-300">
            <span>{t.dismissAs}</span>
            {dismissReasons.map((reason) => (
              <button key={reason} type="button" disabled={busy} data-reason={reason} onClick={() => void decide('DISMISS', card, { reason })}
                className="genesis-control genesis-press border border-neutral-700 px-3 font-bold hover:bg-white/5">{labels.reasons[reason]}</button>
            ))}
            <button type="button" onClick={() => setMenu(null)} className="genesis-control px-3 text-neutral-400">{t.cancel}</button>
          </div>
        ) : null}
      </>
    );
  };

  const total = envelope ? (queue ? envelope.counts?.[queue]?.[state] : envelope.totals?.[state]) ?? 0 : 0;
  const notEvaluable = describeNotEvaluable(envelope?.not_evaluable, lang);
  const computedAt = envelope?.server_time ? formatInstant(envelope.server_time, lang) : null;

  return (
    <section className="space-y-4" aria-labelledby="coach-triage-title" data-testid="coach-triage">
      <GenesisSectionHeading
        title={<span id="coach-triage-title">{t.title}</span>}
        description={t.description}
        action={(
          <div className="flex flex-wrap items-center gap-2">
            {onLayoutChange ? (
              <div className="genesis-layout-switch" role="group" aria-label={t.layout} style={{ '--index': board ? 1 : 0 }} data-testid="triage-layout" data-tour="today-layout">
                <span className="genesis-layout-switch__pill" aria-hidden="true" />
                <button type="button" aria-pressed={!board} onClick={() => onLayoutChange('list')} data-layout="list">{t.list}</button>
                <button type="button" aria-pressed={board} onClick={() => onLayoutChange('board')} data-layout="board">{t.board}</button>
              </div>
            ) : null}
            <button type="button" onClick={() => void load()} disabled={status === 'loading' || status === 'refreshing'}
              className="genesis-control genesis-press inline-flex items-center gap-2 border border-neutral-700 px-4 text-xs font-bold text-neutral-200 hover:bg-white/5 disabled:opacity-50">
              <RefreshCw size={14} aria-hidden="true" className={status === 'refreshing' ? 'animate-spin' : ''} />
              {t.refresh}
            </button>
          </div>
        )}
      />

      {board ? null : <GenesisSurface className="space-y-3 p-4">
        <div role="group" aria-label={t.queues} className="flex flex-wrap gap-2">
          {[null, ...TRIAGE_QUEUES].map((item) => {
            const count = envelope ? (item ? envelope.counts?.[item]?.[state] : envelope.totals?.[state]) ?? 0 : null;
            return (
              <button key={item || 'ALL'} type="button" aria-pressed={queue === item} onClick={() => setQueue(item)}
                data-testid={`triage-queue-${item || 'ALL'}`}
                data-tour={`today-queue-${item || 'ALL'}`}
                className={`genesis-control inline-flex items-center gap-2 border px-3 text-xs font-bold ${queue === item ? 'border-white bg-white text-black' : 'border-neutral-700 text-neutral-300 hover:bg-white/5'}`}>
                {item ? labels.queues[item] : t.all}
                {count != null ? <span className="tabular-nums">{count}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wide text-neutral-400">
            {t.state}
            <select value={state} onChange={(event) => setState(event.target.value)} data-testid="triage-state"
              className="genesis-control border border-neutral-700 bg-neutral-950 px-3 text-sm normal-case tracking-normal text-white">
              {TRIAGE_STATES.map((item) => <option key={item} value={item}>{labels.states[item]}</option>)}
            </select>
          </label>
          <form onSubmit={submitSearch} className="flex flex-1 items-end gap-2" role="search">
            <label className="flex flex-1 flex-col gap-1 text-[11px] font-bold uppercase tracking-wide text-neutral-400">
              {t.search}
              <input type="search" value={searchInput} maxLength={SEARCH_MAX} onChange={(event) => setSearchInput(event.target.value)}
                className="genesis-control border border-neutral-700 bg-neutral-950 px-3 text-sm normal-case tracking-normal text-white" />
            </label>
            <button type="submit" aria-label={t.searchButton}
              className="genesis-control grid min-w-11 place-items-center border border-neutral-700 text-neutral-200 hover:bg-white/5">
              <Search size={16} aria-hidden="true" />
            </button>
            {search ? (
              <button type="button" onClick={clearSearch} aria-label={t.clearSearch}
                className="genesis-control grid min-w-11 place-items-center border border-neutral-700 text-neutral-200 hover:bg-white/5">
                <X size={16} aria-hidden="true" />
              </button>
            ) : null}
          </form>
        </div>
        {computedAt ? <p className="text-[11px] text-neutral-500">{t.computedAt}: {computedAt} · {envelope.rules_version}</p> : null}
      </GenesisSurface>}
      {board && computedAt ? <p className="text-[11px] text-neutral-500">{t.computedAt}: {computedAt} · {envelope.rules_version}</p> : null}

      <div ref={noticeRef} tabIndex={-1} role="status" aria-live="polite" className="outline-none">
        {notice ? (
          <div data-testid="triage-notice" data-tone={notice.tone}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-sm ${notice.tone === 'error' ? 'border-red-500/40 bg-red-950/30 text-red-100' : notice.tone === 'warn' ? 'border-amber-500/40 bg-amber-950/30 text-amber-100' : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-100'}`}>
            <span>{notice.text}</span>
            <span className="flex gap-2">
              {notice.retry ? <button type="button" onClick={() => { const retry = notice.retry; setNotice(null); void retry(); }} className="genesis-control border border-current px-3 text-xs font-bold">{t.retry}</button> : null}
              <button type="button" onClick={() => setNotice(null)} aria-label={t.cancel} className="genesis-control grid min-w-11 place-items-center"><X size={14} aria-hidden="true" /></button>
            </span>
          </div>
        ) : null}
      </div>

      {!board && notEvaluable && (state === 'OPEN') && (!queue || queue === 'RECORDS') ? (
        <details className="rounded-2xl border border-neutral-800 bg-neutral-950/60 p-3 text-xs text-neutral-300" data-testid="triage-not-evaluable">
          <summary className="cursor-pointer font-bold">{t.notEvaluableTitle(notEvaluable.total)}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {notEvaluable.parts.map((part) => <li key={part}>{part}</li>)}
          </ul>
        </details>
      ) : null}

      {status === 'loading' ? (
        <p role="status" className="flex items-center gap-2 text-sm text-neutral-400">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> {t.loading}
        </p>
      ) : status === 'error' ? (
        <GenesisSurface className="p-5" role="alert">
          <GenesisEmptyState icon={Inbox} title={t.errorTitle} description={triageErrorMessage(loadError, lang)}
            action={<button type="button" onClick={() => void load()} className="genesis-control mt-3 border border-neutral-600 px-4 text-xs font-bold text-white">{t.retry}</button>} />
        </GenesisSurface>
      ) : board ? (
        <CoachFlowBoard roster={roster} cards={cards} envelope={envelope} cursor={cursor} loadingMore={loadingMore}
          onLoadMore={() => void loadMore()} locale={lang} renderActions={renderActions}
          onOpenFile={demo ? (label) => demo.onBlocked?.(label) : null} />
      ) : cards.length === 0 ? (
        <GenesisSurface className="p-5" data-testid="triage-empty">
          <GenesisEmptyState icon={Inbox} title={t.emptyTitle[state]} description={t.emptyText} />
        </GenesisSurface>
      ) : (
        <>
          <ul className="space-y-3" aria-busy={status === 'refreshing'} data-testid="triage-cards">
            {cards.map((card, index) => {
              const d = describeTriageCard(card, lang);
              const stateText = describeTriageState(card, lang);
              const titleId = `triage-card-${index}`;
              return (
                <li key={card.key}>
                  <GenesisSurface as="article" className="genesis-enter p-4" aria-labelledby={titleId} data-testid="triage-card"
                    data-category={card.category} data-kind={card.kind} data-state={card.state}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-neutral-500">
                          {labels.queues[card.queue]} · <span className="normal-case text-neutral-300">{card.athlete?.name || t.unknown}</span>
                          {card.athlete?.plan ? ` · ${PLAN[lang][card.athlete.plan] || card.athlete.plan}` : ''}
                        </p>
                        <h3 id={titleId} className="mt-1 break-words text-sm font-bold text-white">{d.title}</h3>
                      </div>
                      {stateText ? <span className="rounded-full border border-neutral-700 px-3 py-1 text-[11px] text-neutral-300">{stateText}</span> : null}
                    </div>
                    {d.lines.length ? (
                      <ul className="mt-2 space-y-1 text-xs text-neutral-300">
                        {d.lines.map((line) => <li key={line}>{line}</li>)}
                      </ul>
                    ) : null}
                    {d.unknowns.length ? <p className="mt-2 text-[11px] text-neutral-500">{d.unknowns.join(' ')}</p> : null}
                    {renderActions(card, d.title)}
                  </GenesisSurface>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-400">
            <span>{t.showing(cards.length, total)}</span>
            {cursor ? (
              <button type="button" onClick={() => void loadMore()} disabled={loadingMore} data-testid="triage-load-more"
                className="genesis-control inline-flex items-center gap-2 border border-neutral-700 px-4 font-bold text-neutral-200 hover:bg-white/5 disabled:opacity-50">
                {loadingMore ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
                {t.loadMore}
              </button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
