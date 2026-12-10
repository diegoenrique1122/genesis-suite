// F7.2 de diciembre · Embudos y Cohortes (Coach Élite: su cartera actual; Super Admin: red de coaches).
// - Carga perezosa: este módulo se importa con React.lazy y solo llama a la RPC al abrir la vista o al cambiar un filtro
//   efectivo (periodo, pestaña o plan). Cambiar de medida en cohortes reutiliza la respuesta: no llama otra vez.
// - Gráficos nativos: barras proporcionales (un solo tono, el acento) y mapa de calor en tabla; cada cifra lleva su texto,
//   su denominador y su estado (nunca solo color). Una línea de lectura describe la marca bajo el puntero o el foco.
// - Detalle al pulsar una etapa o una celda: paginado (25), con los campos mínimos y enlaces autorizados (ficha y chat).
// - CSV de agregados sin identificadores. Contrato: docs/F7_2_METRICS_CONTRACT.md.
// - F7.3: `client` permite el cliente en memoria del Modo Ejemplo; con `demo` el CSV se declara de ejemplo (nombre y fila
//   NOTE/EXAMPLE) y se construye solo con los datos ficticios. Los identificadores ficticios no generan enlaces.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Check, ChevronLeft, ChevronRight, CircleHelp, CircleSlash, Clock, Download, LoaderCircle, MessageSquare, Minus,
  RefreshCw, TriangleAlert, UserRound, X,
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext';
import { useNativeDialog } from './ui/useNativeDialog.js';
import { GenesisSectionHeading, GenesisSurface } from './ui/GenesisUi';
import { createAnalyticsCache, fetchCommercialAnalytics } from '../services/commercialAnalyticsService.js';
import {
  CA_DETAIL_STATUSES, CA_HEAT_MIX, CA_MEASURES, CA_PLANS, CA_RANGES, CA_TABS, aggregatePayload, analyticsCsv, analyticsErrorCode, cohortStartMonth,
  analyticsStateFromParams, analyticsText, browserTimeZone, cacheKey, cohortRows, columnLabel, coverageRows, csvFileName,
  detailLinks, detailPayload, formatDate, formatDelta, formatMonth, formatNumber, formatRate, funnelRows, nextAnalyticsParams,
  pageCount,
} from '../utils/commercialAnalytics.js';

const STATE_ICONS = { MEASURED: Check, FUTURE: Clock, EMPTY: Minus, OUT_OF_FORCE: CircleSlash, NO_EVIDENCE: CircleHelp, LOW_SAMPLE: TriangleAlert };

function StateGlyph({ state }) {
  const Icon = STATE_ICONS[state] || CircleHelp;
  return <Icon size={12} aria-hidden="true" className="genesis-ca__glyph" />;
}

function Segmented({ label, options, value, onChange, testId }) {
  return (
    <div className="genesis-ca__segmented" role="group" aria-label={label} data-testid={testId}>
      {options.map((option) => (
        <button key={option.id} type="button" aria-pressed={value === option.id} onClick={() => onChange(option.id)} data-value={option.id}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Indicator({ locale, id, title, numerator, denominator, rate, notes = [], action = null }) {
  return (
    <div className="genesis-ca__indicator" data-indicator={id}>
      <dt>{title}</dt>
      <dd className="genesis-ca__indicator-value">{formatRate(rate, locale)}</dd>
      <dd className="genesis-ca__note">{formatNumber(numerator, locale)} / {formatNumber(denominator, locale)}</dd>
      {notes.filter(Boolean).map((note) => <dd key={note} className="genesis-ca__note">{note}</dd>)}
      {action}
    </div>
  );
}

export default function CommercialAnalyticsPanel({ scope = 'COACH', onOpenCoach = null, client = supabase, demo = null }) {
  const { locale } = useLocale();
  const t = analyticsText(locale);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // Estado derivado de la cadena de búsqueda (valor inmutable): un cambio de parámetros ajenos no cambia la petición.
  const query = searchParams.toString();
  const filters = useMemo(() => analyticsStateFromParams(new URLSearchParams(query), scope), [query, scope]);
  const { tab, range, measure, plan } = filters;
  const [zone, setZone] = useState(browserTimeZone);
  const [cache] = useState(() => createAnalyticsCache((request) => fetchCommercialAnalytics(client, request)));

  const request = useMemo(() => aggregatePayload({ scope, tab: filters.tab, range: filters.range, plan: filters.plan, zone }), [scope, filters, zone]);
  const requestKey = cacheKey(request.action, request.payload);
  const [view, setView] = useState({ key: null, status: 'loading', data: null, error: null });
  const latestKey = useRef(null);
  const [readout, setReadout] = useState('');

  const load = useCallback(async ({ force = false } = {}) => {
    const key = cacheKey(request.action, request.payload);
    latestKey.current = key;
    const cached = force ? null : cache.peek(request);
    if (cached) {
      setView({ key, status: 'ready', data: cached, error: null });
      return;
    }
    setView((current) => ({ key, status: 'loading', data: current.key === key ? current.data : null, error: null }));
    const result = await cache.load(request, { force });
    if (latestKey.current !== key) return;
    if (result.error) {
      // Zona del navegador fuera del catálogo del servidor: se repite con la zona por defecto del servidor.
      if (/GENESIS_ANALYTICS_ZONE_INVALID/.test(String(result.error?.message || '')) && request.payload.zone) {
        setZone(null);
        return;
      }
      setView({ key, status: 'error', data: null, error: analyticsErrorCode(result.error) });
      return;
    }
    setView({ key, status: 'ready', data: result.data, error: null });
  }, [cache, request]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  const update = useCallback((patch) => {
    setReadout('');
    setSearchParams((current) => nextAnalyticsParams(current, patch, scope), { replace: true });
  }, [scope, setSearchParams]);

  const data = view.key === requestKey && view.status === 'ready' ? view.data : null;
  const loading = view.status === 'loading' || view.key !== requestKey;

  // ------------------------------------------------------------------------------------------------ detalle
  const [detail, setDetail] = useState(null);
  const [detailView, setDetailView] = useState({ key: null, status: 'idle', data: null, error: null });
  const closeDetail = useCallback(() => setDetail(null), []);
  const { ref: detailRef, onBackdropClick } = useNativeDialog(Boolean(detail && detail.tab === tab), closeDetail);
  // El detalle pertenece a la pestaña en que se abrió: si Atrás/Adelante cambia la pestaña, no se pide.
  const activeDetail = detail && detail.tab === tab ? detail : null;
  const detailRequest = useMemo(() => {
    if (!activeDetail) return null;
    try {
      return detailPayload({ scope, base: { tab: filters.tab, range: filters.range, plan: filters.plan, zone }, ...activeDetail });
    } catch {
      return null;
    }
  }, [activeDetail, scope, filters, zone]);
  const detailKey = detailRequest ? cacheKey(detailRequest.action, detailRequest.payload) : null;
  const latestDetail = useRef(null);

  useEffect(() => {
    if (!detailRequest) return undefined;
    let cancelled = false;
    const key = cacheKey(detailRequest.action, detailRequest.payload);
    latestDetail.current = key;
    queueMicrotask(async () => {
      if (cancelled) return;
      const cached = cache.peek(detailRequest);
      if (cached) { setDetailView({ key, status: 'ready', data: cached, error: null }); return; }
      setDetailView({ key, status: 'loading', data: null, error: null });
      const result = await cache.load(detailRequest);
      if (cancelled || latestDetail.current !== key) return;
      setDetailView(result.error
        ? { key, status: 'error', data: null, error: analyticsErrorCode(result.error) }
        : { key, status: 'ready', data: result.data, error: null });
    });
    return () => { cancelled = true; };
  }, [cache, detailRequest]);

  const detailData = detailView.key === detailKey && detailView.status === 'ready' ? detailView.data : null;
  const openStage = (stage) => setDetail({ tab: 'FUNNEL', stage, status: 'REACHED', page: 0 });
  const openCell = (month, column) => setDetail({ tab: 'COHORT', month, column, measure, page: 0 });

  const exportCsv = () => {
    if (!data) return;
    const example = Boolean(demo);
    const blob = new Blob(['﻿', analyticsCsv(data, locale, { example })], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = csvFileName(data, { example });
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    // Revocar en el mismo tick puede cancelar la descarga en algunos navegadores.
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const errorMessage = (code) => t.errors[code] || t.loadError;
  const stageName = (id) => t.stages[scope][id] || id;

  // ------------------------------------------------------------------------------------------------ embudo
  const renderFunnel = () => {
    const rows = funnelRows(data);
    const entry = rows[0]?.count ?? 0;
    const comparison = data.comparison || {};
    return (
      <div className="space-y-5">
        <GenesisSurface className="space-y-4 p-4 sm:p-5" aria-labelledby="ca-funnel-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="ca-funnel-title" className="genesis-ca__h3">{t.tabs.FUNNEL}</h3>
            <p className="genesis-ca__note">{t.denominatorNote}</p>
          </div>
          {entry === 0 ? (
            <p className="genesis-ca__empty" data-testid="ca-funnel-empty">{t.emptyFunnel}</p>
          ) : (
            <ol className="genesis-ca__funnel" aria-label={t.funnelAria} data-testid="ca-funnel">
              {rows.map((row) => {
                const description = [
                  `${stageName(row.id)}: ${formatNumber(row.count, locale)}`,
                  row.index > 0 ? `${formatRate(row.rateStep, locale)} ${t.ofStep} (${formatNumber(row.count, locale)}/${formatNumber(row.eligible, locale)})` : null,
                  row.index > 0 ? `${formatRate(row.rateGlobal, locale)} ${t.ofEntry}` : null,
                  row.future ? `${formatNumber(row.future, locale)} ${t.pendingWindow}` : null,
                  row.unknown ? `${formatNumber(row.unknown, locale)} ${t.unknownDate}` : null,
                ].filter(Boolean).join(' · ');
                return (
                  <li key={row.id}>
                    <button type="button" className="genesis-ca__stage" onClick={() => openStage(row.id)} aria-label={`${description}. ${t.stageAction}`}
                      onMouseEnter={() => setReadout(description)} onFocus={() => setReadout(description)} data-stage={row.id}>
                      <span className="genesis-ca__stage-head">
                        <span className="genesis-ca__stage-name">{stageName(row.id)}</span>
                        <span className="genesis-ca__stage-count">{formatNumber(row.count, locale)}</span>
                      </span>
                      <span className="genesis-ca__track" aria-hidden="true">
                        <span className="genesis-ca__bar" style={{ width: `${row.share}%` }} />
                      </span>
                      <span className="genesis-ca__stage-meta">
                        {row.index > 0 ? (
                          <>
                            <span>{formatRate(row.rateStep, locale)} {t.ofStep}</span>
                            <span>{formatRate(row.rateGlobal, locale)} {t.ofEntry}</span>
                          </>
                        ) : <span>{t.stageHelp[scope].ENTRY}</span>}
                        {row.future ? <span className="genesis-ca__flag"><Clock size={12} aria-hidden="true" />{formatNumber(row.future, locale)} {t.pendingWindow}</span> : null}
                        {row.unknown ? <span className="genesis-ca__flag"><CircleHelp size={12} aria-hidden="true" />{formatNumber(row.unknown, locale)} {t.unknownDate}</span> : null}
                        {row.previous && row.index > 0 ? (
                          <span className="genesis-ca__compare">{t.comparisonPrev}: {formatNumber(row.previous.count, locale)} · {formatRate(row.previous.rateStep, locale)} · {t.comparisonDelta} {formatDelta(row.delta, locale)}</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          <p className="genesis-ca__readout" aria-live="polite" data-testid="ca-readout">{readout}</p>
          <p className="genesis-ca__note" data-testid="ca-comparison">
            {comparison.available
              ? `${t.comparison}: ${formatDate(comparison.window?.from, locale)} → ${formatDate(comparison.window?.to, locale)}`
              : t.comparisonHidden[comparison.reason] || ''}
          </p>
          <details className="genesis-ca__table-toggle">
            <summary>{t.tableView}</summary>
            <div className="genesis-ca__scroll">
              <table className="genesis-ca__table">
                <thead>
                  <tr>
                    <th scope="col">{t.status}</th><th scope="col">{t.reached}</th><th scope="col">{t.ofStep}</th>
                    <th scope="col">{t.ofEntry}</th><th scope="col">{t.pendingWindow}</th><th scope="col">{t.unknownDate}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{stageName(row.id)}</th>
                      <td>{formatNumber(row.count, locale)}{row.index > 0 ? ` / ${formatNumber(row.eligible, locale)}` : ''}</td>
                      <td>{row.index > 0 ? formatRate(row.rateStep, locale) : '—'}</td>
                      <td>{row.index > 0 ? formatRate(row.rateGlobal, locale) : '—'}</td>
                      <td>{formatNumber(row.future, locale)}</td>
                      <td>{formatNumber(row.unknown, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </GenesisSurface>
        {renderIndicators()}
      </div>
    );
  };

  const renderIndicators = () => {
    const ind = data.indicators || {};
    const pop = data.population || {};
    const link = (stage) => (
      <dd><button type="button" className="genesis-ca__link" onClick={() => openStage(stage)}>{t.stageAction}</button></dd>
    );
    return (
      <GenesisSurface className="space-y-4 p-4 sm:p-5" aria-labelledby="ca-indicators-title">
        <h3 id="ca-indicators-title" className="genesis-ca__h3">{t.indicators}</h3>
        <dl className="genesis-ca__indicators">
          {scope === 'COACH' ? (
            <>
              <Indicator locale={locale} id="renewal" title={t.renewal} numerator={ind.renewal?.renewed ?? 0} denominator={ind.renewal?.eligible ?? 0} rate={ind.renewal?.rate ?? null}
                notes={[t.renewalNote(ind.renewal?.gapDays ?? 14), ind.renewal?.future ? `${formatNumber(ind.renewal.future, locale)} ${t.pendingWindow}` : null,
                  `${formatNumber(ind.renewal?.gapOverDays ?? 0, locale)} ${t.renewalGap(ind.renewal?.gapDays ?? 14)}`]} action={link('RENEWAL')} />
              <Indicator locale={locale} id="survey" title={t.survey} numerator={ind.survey?.completed ?? 0} denominator={ind.survey?.eligible ?? 0} rate={ind.survey?.rate ?? null}
                action={link('SURVEY')} />
              <Indicator locale={locale} id="invitations" title={t.invitations} numerator={ind.invitations?.accepted ?? 0} denominator={ind.invitations?.resolved ?? 0}
                rate={ind.invitations?.rate ?? null} notes={[t.invitationsNote,
                  `${formatNumber(ind.invitations?.issued ?? 0, locale)} ${t.issued} · ${formatNumber(ind.invitations?.pending ?? 0, locale)} ${t.pending}`]} />
            </>
          ) : (
            <>
              <Indicator locale={locale} id="traction15" title={t.traction15} numerator={ind.traction15?.count ?? 0} denominator={ind.traction15?.eligible ?? 0}
                rate={ind.traction15?.rate ?? null} action={link('TRACTION_15')} />
              <Indicator locale={locale} id="elitePlan" title={t.elitePlan} numerator={ind.elitePlan?.count ?? 0} denominator={ind.elitePlan?.eligible ?? 0}
                rate={ind.elitePlan?.rate ?? null} />
            </>
          )}
        </dl>
        {scope === 'COACH' && Array.isArray(ind.activity) ? (
          <div className="space-y-2">
            <h4 className="genesis-ca__h4">{t.activityWeeks}</h4>
            <p className="genesis-ca__note">{t.activityNote}</p>
            <dl className="genesis-ca__indicators">
              {ind.activity.map((week) => (
                <div key={week.id} className="genesis-ca__indicator" data-indicator={`activity-${week.id}`} data-state={week.state}>
                  <dt>{stageName(week.id)}</dt>
                  <dd className="genesis-ca__indicator-value">
                    {week.state === 'MEASURED' ? formatRate(week.rate, locale) : <span className="genesis-ca__state"><StateGlyph state={week.state} />{t.states[week.state]}</span>}
                  </dd>
                  <dd className="genesis-ca__note">{formatNumber(week.active, locale)} {t.active} / {formatNumber(week.observable, locale)} {t.observable}</dd>
                  <dd className="genesis-ca__note">
                    {formatNumber(week.uncovered, locale)} {t.uncovered} · {formatNumber(week.outOfForce, locale)} {t.outOfForce} · {formatNumber(week.future, locale)} {t.futureUnits}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
        <div className="space-y-1" data-testid="ca-population">
          <h4 className="genesis-ca__h4">{t.population}</h4>
          {scope === 'COACH' ? (
            <>
              <p className="genesis-ca__note">{t.portfolio}: {formatNumber(pop.portfolio ?? 0, locale)} · {t.entries}: {formatNumber(pop.entries ?? 0, locale)}</p>
              <p className="genesis-ca__note">{t.omitted}: {formatNumber(pop.omittedAttribution ?? 0, locale)}</p>
            </>
          ) : (
            <>
              <p className="genesis-ca__note">{t.entries}: {formatNumber(pop.entries ?? 0, locale)}</p>
              <p className="genesis-ca__note">{t.licenseUnknown}: {formatNumber(pop.licenseUnknown ?? 0, locale)}</p>
            </>
          )}
        </div>
      </GenesisSurface>
    );
  };

  // ------------------------------------------------------------------------------------------------ cohortes
  const renderCohorts = () => {
    const columns = Array.isArray(data.columns) ? data.columns : [];
    const rows = cohortRows(data, measure);
    return (
      <div className="space-y-5">
        <GenesisSurface className="space-y-4 p-4 sm:p-5" aria-labelledby="ca-cohort-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 id="ca-cohort-title" className="genesis-ca__h3">{t.measures[measure]}</h3>
              <p className="genesis-ca__note">{t.measureHelp[measure]}</p>
              <p className="genesis-ca__note">{scope === 'COACH' ? t.cohortsCoachNote : t.cohortsAdminNote(data.monthDays ?? 30)}</p>
            </div>
            <Segmented label={t.measureLabel} value={measure} onChange={(value) => update({ measure: value })} testId="ca-measure"
              options={Object.values(CA_MEASURES).map((id) => ({ id, label: t.measures[id] }))} />
          </div>
          {rows.length === 0 ? (
            <p className="genesis-ca__empty" data-testid="ca-cohort-empty">{t.emptyCohorts}</p>
          ) : (
            <div className="genesis-ca__scroll">
              <table className="genesis-ca__heatmap" data-testid="ca-heatmap" data-measure={measure}>
                <caption className="sr-only">{`${t.tabs.COHORT} · ${t.measures[measure]}`}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t.cohortMonth}</th>
                    <th scope="col">{t.cohortUnits}</th>
                    {columns.map((column) => <th key={column} scope="col">{columnLabel(column, locale)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.month}>
                      <th scope="row">{formatMonth(row.month, locale)}</th>
                      <td className="genesis-ca__units">{formatNumber(row.units, locale)}</td>
                      {row.cells.map((cell) => {
                        const counts = `${formatNumber(cell.numerator, locale)}/${formatNumber(cell.denominator, locale)}`;
                        const description = [
                          `${formatMonth(row.month, locale)} · ${columnLabel(cell.column, locale)} · ${t.measures[measure]}`,
                          cell.rate !== null ? `${formatRate(cell.rate, locale)} (${counts})` : t.states[cell.state],
                          cell.state === 'LOW_SAMPLE' ? t.states.LOW_SAMPLE : null,
                          cell.gap ? `${formatNumber(cell.gap, locale)} ${measure === 'ACTIVITY' ? t.uncovered : t.unknown}` : null,
                          measure === 'ACTIVITY' && cell.outOfForce ? `${formatNumber(cell.outOfForce, locale)} ${t.outOfForce}` : null,
                          cell.future ? `${formatNumber(cell.future, locale)} ${t.futureUnits}` : null,
                        ].filter(Boolean).join(' · ');
                        return (
                          <td key={cell.column} className="genesis-ca__cell-wrap">
                            <button type="button" className="genesis-ca__cell" data-level={cell.level ?? 'none'} data-state={cell.state}
                              disabled={cell.state === 'EMPTY'} onClick={() => openCell(row.month, cell.column)}
                              onMouseEnter={() => setReadout(description)} onFocus={() => setReadout(description)}
                              aria-label={`${description}. ${t.cellAction}`}>
                              {cell.rate !== null ? (
                                <>
                                  <span className="genesis-ca__cell-rate">{formatRate(cell.rate, locale)}</span>
                                  <span className="genesis-ca__cell-n">
                                    {cell.state === 'LOW_SAMPLE' ? <StateGlyph state="LOW_SAMPLE" /> : null}{counts}
                                  </span>
                                </>
                              ) : (
                                <span className="genesis-ca__state"><StateGlyph state={cell.state} />{t.states[cell.state]}</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="genesis-ca__readout" aria-live="polite" data-testid="ca-readout">{readout}</p>
          <div className="genesis-ca__legend" aria-label={t.legend} role="group">
            <span className="genesis-ca__note">{t.legendScale}</span>
            <span className="genesis-ca__legend-scale">
              {CA_HEAT_MIX.map((_, level) => (
                <span key={level} className="genesis-ca__legend-step" data-level={level}>{`${level * 20}–${level === 4 ? 100 : level * 20 + 19}`}</span>
              ))}
            </span>
            <span className="genesis-ca__note">{t.legendNoFill}</span>
            <ul className="genesis-ca__legend-states">
              {['FUTURE', 'OUT_OF_FORCE', 'NO_EVIDENCE', 'LOW_SAMPLE', 'EMPTY'].map((state) => (
                <li key={state}><StateGlyph state={state} /><strong>{t.states[state]}</strong> {t.stateHelp[state]}</li>
              ))}
            </ul>
          </div>
          {data.truncated ? <p className="genesis-ca__note">{t.truncated}</p> : null}
        </GenesisSurface>
        {scope === 'COACH' ? (
          <GenesisSurface className="space-y-3 p-4 sm:p-5" aria-labelledby="ca-cohort-ind-title">
            <h3 id="ca-cohort-ind-title" className="genesis-ca__h3">{t.indicators} · {t.measures.ACTIVITY}</h3>
            <dl className="genesis-ca__indicators">
              {['S2', 'S4', 'S10'].map((column) => {
                const ind = data.indicators?.[column];
                const best = data.best?.[column];
                return (
                  <Indicator key={column} locale={locale} id={`cohort-${column}`} title={columnLabel(column, locale)} numerator={ind?.active ?? 0} denominator={ind?.observable ?? 0}
                    rate={ind?.rate ?? null} notes={[
                      ind ? `${formatNumber(ind.uncovered, locale)} ${t.uncovered} · ${formatNumber(ind.outOfForce, locale)} ${t.outOfForce}` : null,
                      best ? `${t.best}: ${formatMonth(best.month, locale)} · ${formatRate(best.rate, locale)} (${formatNumber(best.observable, locale)} ${t.observable})` : t.bestNone,
                    ]} />
                );
              })}
            </dl>
          </GenesisSurface>
        ) : null}
      </div>
    );
  };

  const renderCoverage = () => (
    <GenesisSurface className="space-y-2 p-4 sm:p-5" aria-labelledby="ca-coverage-title" data-testid="ca-coverage">
      <h3 id="ca-coverage-title" className="genesis-ca__h3">{t.coverage}</h3>
      <p className="genesis-ca__note">{t.coverageNote}</p>
      <dl className="genesis-ca__coverage">
        {coverageRows(data.coverage).map((source) => (
          <div key={source.id}>
            <dt>{t.sources[source.id]}</dt>
            <dd>{source.first ? formatDate(source.first, locale) : t.coverageNone}</dd>
          </div>
        ))}
      </dl>
    </GenesisSurface>
  );

  // ------------------------------------------------------------------------------------------------ diálogo de detalle
  const renderDetail = () => {
    if (!activeDetail) return null;
    const detail = activeDetail;
    const isFunnel = tab === 'FUNNEL';
    const title = isFunnel
      ? `${stageName(detail.stage)} · ${t.detailStatus[detail.status]}`
      : `${formatMonth(detail.month, locale)} · ${columnLabel(detail.column, locale)} · ${t.measures[detail.measure]}`;
    const pages = detailData ? pageCount(detailData.total, detailData.pageSize) : 1;
    return (
      <GenesisSurface className="genesis-ca__detail space-y-4 p-5" data-testid="ca-detail">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="genesis-ca__note">{t.detailOf}</p>
            <h3 id="ca-detail-title" className="genesis-ca__h3">{title}</h3>
          </div>
          <button type="button" className="genesis-ca__icon-button" onClick={closeDetail} aria-label={t.close}><X size={18} aria-hidden="true" /></button>
        </div>
        {isFunnel ? (
          <Segmented label={t.status} value={detail.status} onChange={(status) => setDetail((current) => ({ ...current, status, page: 0 }))} testId="ca-detail-status"
            options={CA_DETAIL_STATUSES.map((id) => ({ id, label: t.detailStatus[id] }))} />
        ) : null}
        {detailView.status === 'error' && detailView.key === detailKey ? (
          <p role="alert" className="genesis-text-danger text-sm">{errorMessage(detailView.error)}</p>
        ) : !detailData ? (
          <p role="status" className="genesis-ca__note"><LoaderCircle size={14} className="genesis-ca__spin" aria-hidden="true" /> {t.loading}</p>
        ) : detailData.items.length === 0 ? (
          <p className="genesis-ca__empty">{t.detailEmpty}</p>
        ) : (
          <ul className="genesis-ca__detail-list" data-testid="ca-detail-list">
            {detailData.items.map((item) => {
              const links = scope === 'COACH' ? detailLinks(item) : {};
              const dates = scope === 'COACH'
                ? [[t.registered, item.registeredAt], [t.programStart, item.programStart], [t.programEnd, item.programEnd], [t.planAt, item.planAt], [t.renewedAt, item.renewedAt]]
                : [[t.registered, item.registeredAt], [t.licenseAt, item.licenseAt], [t.firstAthleteAt, item.firstAthleteAt], [t.fifthAthleteAt, item.fifthAthleteAt]];
              return (
                <li key={item.athleteId || item.coachId}>
                  <div className="min-w-0">
                    <p className="genesis-ca__detail-name">{item.name || '—'}</p>
                    <p className="genesis-ca__note">
                      {item.plan ? `${t.plan}: ${t.plans[item.plan] || item.plan}` : null}
                      {item.status ? ` · ${t.status}: ${t.unitStatus[item.status] || item.status}` : null}
                    </p>
                    <p className="genesis-ca__note">
                      {dates.filter(([, value]) => value).map(([label, value]) => `${label}: ${formatDate(value, locale)}`).join(' · ')}
                    </p>
                  </div>
                  <div className="genesis-ca__detail-actions">
                    {links.profile ? (
                      <button type="button" className="genesis-ca__link" onClick={() => { closeDetail(); navigate(links.profile); }}><UserRound size={14} aria-hidden="true" />{t.openProfile}</button>
                    ) : null}
                    {links.chat ? (
                      <button type="button" className="genesis-ca__link" onClick={() => { closeDetail(); navigate(links.chat); }}><MessageSquare size={14} aria-hidden="true" />{t.openChat}</button>
                    ) : null}
                    {scope === 'ADMIN' && onOpenCoach && item.coachId ? (
                      <button type="button" className="genesis-ca__link" onClick={() => { closeDetail(); onOpenCoach(item.coachId); }}>
                        <UserRound size={14} aria-hidden="true" />{t.openCoach}
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {detailData ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="genesis-ca__note">{t.total(detailData.total)} · {t.page(detail.page + 1, pages)}</p>
            <div className="flex gap-2">
              <button type="button" className="genesis-ca__link" disabled={detail.page === 0}
                onClick={() => setDetail((current) => ({ ...current, page: current.page - 1 }))}><ChevronLeft size={14} aria-hidden="true" />{t.previous}</button>
              <button type="button" className="genesis-ca__link" disabled={detail.page + 1 >= pages}
                onClick={() => setDetail((current) => ({ ...current, page: current.page + 1 }))}>{t.next}<ChevronRight size={14} aria-hidden="true" /></button>
            </div>
          </div>
        ) : null}
      </GenesisSurface>
    );
  };

  // ------------------------------------------------------------------------------------------------ composición
  return (
    <section className="genesis-enter genesis-ca space-y-5" data-testid="commercial-analytics" data-scope={scope} aria-busy={loading}>
      <GenesisSectionHeading
        title={t.title}
        description={scope === 'COACH' ? t.coachIntro : t.adminIntro}
        action={(
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="genesis-ca__button" onClick={() => void load({ force: true })} disabled={loading}>
              <RefreshCw size={14} aria-hidden="true" className={loading ? 'genesis-ca__spin' : ''} />{t.refresh}
            </button>
            <button type="button" className="genesis-ca__button genesis-ca__button--primary" onClick={exportCsv} disabled={!data} data-testid="ca-export">
              <Download size={14} aria-hidden="true" />{t.exportCsv}
            </button>
          </div>
        )}
      />
      <div className="genesis-ca__filters">
        <Segmented label={t.title} value={tab} onChange={(value) => update({ tab: value })} testId="ca-tab"
          options={Object.values(CA_TABS).map((id) => ({ id, label: t.tabs[id] }))} />
        <Segmented label={t.rangeLabel} value={range} onChange={(value) => update({ range: value })} testId="ca-range"
          options={CA_RANGES.map((id) => ({ id, label: t.ranges[id] }))} />
        {scope === 'ADMIN' ? (
          <label className="genesis-ca__select">
            <span>{t.planLabel}</span>
            <select value={plan} onChange={(event) => update({ plan: event.target.value })} data-testid="ca-plan">
              {CA_PLANS.map((id) => <option key={id} value={id}>{t.plans[id]}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      {data ? (
        <p className="genesis-ca__meta" data-testid="ca-meta">
          {t.cut}: {formatDate(data.cut, locale, { time: true })} · {data.window?.from
            ? `${t.window}: ${formatDate(data.window.from, locale)} → ${formatDate(data.window.to, locale)}`
            : cohortStartMonth(data.cut, data.range, data.zone)
              ? `${t.cohortsFrom} ${formatMonth(cohortStartMonth(data.cut, data.range, data.zone), locale)}`
              : `${t.window}: ${t.windowAll}`}
          {' · '}{t.zone}: {data.zone} · {t.rulesVersion}: {data.rulesVersion}
        </p>
      ) : null}
      {view.status === 'error' && view.key === requestKey ? (
        <GenesisSurface className="space-y-3 p-5" role="alert" data-testid="ca-error">
          <p className="genesis-text-danger text-sm font-bold">{errorMessage(view.error)}</p>
          <button type="button" className="genesis-ca__button" onClick={() => void load({ force: true })}><RefreshCw size={14} aria-hidden="true" />{t.retry}</button>
        </GenesisSurface>
      ) : !data ? (
        <GenesisSurface className="p-5" data-testid="ca-loading">
          <p role="status" className="genesis-ca__note"><LoaderCircle size={14} className="genesis-ca__spin" aria-hidden="true" /> {t.loading}</p>
        </GenesisSurface>
      ) : (
        <>
          {data.view === 'FUNNEL' ? renderFunnel() : renderCohorts()}
          {renderCoverage()}
        </>
      )}
      <dialog ref={detailRef} onClick={onBackdropClick} className="genesis-dialog genesis-ca__dialog" aria-labelledby="ca-detail-title">
        {renderDetail()}
      </dialog>
    </section>
  );
}
