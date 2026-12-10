import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, ClipboardList, Loader2 } from 'lucide-react';
import { listTrainingHistory } from '../services/trainingHistoryService';
import { buildSessionReport, formatCompletedAt, formatLocalDate, summarizeTrainingHistory } from '../utils/trainingExecutionReport';

import AthleteHistoryAnalytics from './AthleteHistoryAnalytics';
import { kilogramsToPounds } from '../core/measurementUnits';
import { executionReasonLabel } from '../utils/trainingExecutionReasons';

const HISTORY_LIMIT = 50;
const NO_RECORD = 'Sin registro';

const Cell = ({ cell, unit, testId, setState }) => {
  const { locale } = useLocale();
  if (setState === 'SKIPPED') {
    return <span data-testid={testId} data-state="skipped" className="genesis-text-warning font-bold">{uiText("Omitida", locale)}</span>;
  }
  if (setState === 'UNREADABLE') {
    return <span data-testid={testId} data-state="unreadable" className="text-red-300 italic">{uiText("No interpretable", locale)}</span>;
  }
  if (cell.state === 'RECORDED') {
    return (
      <span data-testid={testId} data-state="recorded" className="text-white font-bold">
        {cell.value}{unit ? ` ${unit}` : ''}
      </span>
    );
  }
  return <span data-testid={testId} data-state="absent" className="text-neutral-600 italic">{uiText(NO_RECORD, locale)}</span>;
};

// F5: motivo, nota y autoría guardados por el servidor en una sustitución u omisión. Sin diagnóstico.
function ExecutionAudit({ audit, timeZone, testId, children }) {
  const { locale } = useLocale();
  if (!audit?.reason) return null;
  const recordedAt = audit.recordedAt ? formatCompletedAt(audit.recordedAt, timeZone, locale) : '';

  return (
    <div data-testid={testId} className="mt-1 space-y-1">
      <p className="text-[10px] font-mono text-neutral-300">{children}{uiText("Motivo: ", locale)}<strong>{executionReasonLabel(audit.reason, locale)}</strong>
        {audit.note ? <>{uiText(" · Nota del atleta: ", locale)}«{audit.note}»</> : null}
        {audit.recordedByRole === 'ATHLETE' ? uiText(" · Registrado por el atleta", locale) : null}
        {recordedAt ? ` · ${recordedAt}` : ''}
      </p>
      {audit.reason === 'PAIN_OR_DISCOMFORT' && (
        <p data-testid={`${testId}-pain`} className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-[10px] font-mono text-red-200">{uiText("Dolor o molestia informados: revísalo con el atleta y adapta lo que haga falta. Genesis no diagnostica.", locale)}</p>
      )}
    </div>
  );
}

function SessionDetail({ report }) {
  const { locale } = useLocale();
  const unit = report.weightUnit;

  return (
    <div className="mt-4 space-y-4" data-testid="session-detail">
      <p className="text-[9px] font-mono text-neutral-500">{uiText("Rutina guardada en esta sesión: no cambia si después se edita el plan vigente.", locale)}{unit ? ` Unidad de peso registrada: ${unit}.` : uiText(" Esta sesión no registra unidad de peso.", locale)}
      </p>

      {report.contractRevision === 'f5-execution-1' && (
        <p data-testid="contract-revision" className="text-[9px] font-mono text-neutral-500">{uiText("Registro auditado (contrato f5-execution-1): motivo, autor y hora de sustituciones y omisiones fijados por el servidor.", locale)}</p>
      )}

      {report.format === 'V1' && report.status === 'DETAIL' && (
        <p data-testid="legacy-format" className="rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2 text-[10px] font-mono text-neutral-400">{uiText("Formato anterior: no distingue series omitidas. Las series sin dato se muestran como «", locale)}{uiText(NO_RECORD, locale)}{uiText("» y no se sabe si se omitieron.", locale)}</p>
      )}

      {report.status === 'NO_DETAIL' && (
        <p
          data-testid="no-detail"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[10px] font-mono genesis-text-warning"
        >{uiText("Sesión finalizada sin series registradas", locale)}</p>
      )}

      {!report.snapshotValid && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[10px] font-mono text-red-300">{uiText("La rutina guardada en esta sesión no tiene una estructura legible; no se puede comparar lo prescrito.", locale)}</p>
      )}

      {report.exercises.map((exercise) => (
        <div
          key={exercise.index}
          data-testid={`exercise-${exercise.index}`}
          className="rounded-2xl border border-neutral-800 bg-black p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-xs font-bold text-white">{exercise.index + 1}. {exercise.name}</h4>
            <span className="text-[9px] font-mono text-neutral-500">{uiText("Prescrito: ", locale)}{exercise.prescribed.sets ?? '—'}{uiText(" series", locale)}{exercise.prescribed.reps ? ` · ${exercise.prescribed.reps} reps` : ''}
              {exercise.prescribed.rir ? ` · RIR ${exercise.prescribed.rir}` : ''}
              {exercise.prescribed.rest ? ` · descanso ${exercise.prescribed.rest}` : ''}
            </span>
          </div>

          {exercise.executedName && (
            <p data-testid={`executed-${exercise.index}`} className="mt-2 text-[10px] font-mono text-cyan-300">{uiText("Ejecutado: ", locale)}<strong>{exercise.executedName}</strong>{uiText(" (sustitución del ejercicio prescrito).", locale)}{' '}{uiText("Las series de abajo son del ejercicio ejecutado y no se comparan con lo prescrito del original.", locale)}{exercise.sets.every((set) => set.state === 'UNRECORDED') ? uiText(" Sustituido, sin series registradas.", locale) : ''}
            </p>
          )}

          {exercise.substitutionAudit && (
            <ExecutionAudit audit={exercise.substitutionAudit} timeZone={report.timeZone} testId={`substitution-audit-${exercise.index}`}>
              {exercise.substitutionAudit.catalogId
                ? uiText("Ejercicio del catálogo (comparable en tendencias). ", locale)
                : uiText("Sin ejercicio del catálogo: no se compara en tendencias. ", locale)}
            </ExecutionAudit>
          )}

          {exercise.omission && (
            <ExecutionAudit audit={exercise.omission} timeZone={report.timeZone} testId={`omission-audit-${exercise.index}`}>
              {uiText("Series omitidas. ", locale)}
            </ExecutionAudit>
          )}

          {exercise.sets.length > 0 && (
            <table className="mt-3 w-full text-center text-[10px] font-mono">
              <thead>
                <tr className="text-[8px] uppercase text-neutral-600">
                  <th className="py-1">{uiText("Serie", locale)}</th>
                  <th>{uiText("Peso", locale)}{unit ? ` (${unit})` : ''}</th>
                  <th>{uiText("Reps", locale)}</th>
                  <th>{uiText("RIR", locale)}</th>
                </tr>
              </thead>
              <tbody>
                {exercise.sets.map((set) => (
                  <tr key={set.setNumber} className="border-t border-neutral-900">
                    <td className="py-1 text-neutral-500">{set.setNumber}</td>
                    <td><Cell cell={set.weight} unit={unit} setState={set.state} testId={`w-${exercise.index}-${set.setNumber}`} /></td>
                    <td><Cell cell={set.reps} setState={set.state} testId={`r-${exercise.index}-${set.setNumber}`} /></td>
                    <td><Cell cell={set.rir} setState={set.state} testId={`i-${exercise.index}-${set.setNumber}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {exercise.unassociated.length > 0 && (
            <div data-testid={`unassociated-${exercise.index}`} className="mt-3 text-[10px] font-mono genesis-text-warning">
              {exercise.unassociated.map((cells, i) => (
                <p key={i}>{uiText("Dato sin serie asociable: peso ", locale)}{cells.weight.state === 'RECORDED' ? `${cells.weight.value}${unit ? ` ${unit}` : ''}` : NO_RECORD}
                  {' · '}{uiText("reps ", locale)}{cells.reps.state === 'RECORDED' ? cells.reps.value : NO_RECORD}
                  {' · '}{uiText("RIR ", locale)}{cells.rir.state === 'RECORDED' ? cells.rir.value : NO_RECORD}
                </p>
              ))}
            </div>
          )}

          {exercise.limitations.map((text) => (
            <p key={text} className="mt-2 text-[9px] font-mono genesis-text-warning">{text}</p>
          ))}
        </div>
      ))}

      {report.orphans.map((orphan, index) => (
        <div key={`${orphan.label}-${index}`} data-testid="orphan" className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
          <h4 className="text-xs font-bold genesis-text-warning">{orphan.label}</h4>
          <p className="mt-1 text-[9px] font-mono genesis-text-warning">{orphan.reason}</p>
          {orphan.sets.map((set, i) => (
            <p key={i} className="mt-1 text-[10px] font-mono text-neutral-300">{uiText("Serie ", locale)}{set.setNumber ?? '—'}{uiText(": peso ", locale)}{set.weight.state === 'RECORDED' ? `${set.weight.value}${unit ? ` ${unit}` : ''}` : NO_RECORD}
              {' · '}{uiText("reps ", locale)}{set.reps.state === 'RECORDED' ? set.reps.value : NO_RECORD}
              {' · '}{uiText("RIR ", locale)}{set.rir.state === 'RECORDED' ? set.rir.value : NO_RECORD}
            </p>
          ))}
        </div>
      ))}

      <p className="text-[9px] font-mono text-neutral-600">
        «{uiText(NO_RECORD, locale)}{uiText("» significa que el atleta no dejó ese dato. «Omitida» significa que el atleta marcó que no hizo esa serie. Las sesiones en formato anterior no distinguen una de otra.", locale)}</p>
    </div>
  );
}

/**
 * Informe de solo lectura de las sesiones de entrenamiento guardadas de un atleta. Usa el servicio de
 * historial existente y los permisos actuales (RLS); no escribe nada. El estado se asocia al atleta cargado
 * para que, al cambiar de atleta, nunca se muestre el historial del anterior.
 */
export default function TrainingExecutionReport({ athleteId, userId, coachId, weighIns, unitSystem, onOpenTraining = null, brandInstagram = null }) {
  const { locale } = useLocale();
  const [state, setState] = useState({ key: null, status: 'loading', sessions: [] });
  const [expanded, setExpanded] = useState(null);
  const [revision, setRevision] = useState(0);
  const requestKey = `${athleteId}|${coachId}|${revision}`;

  useEffect(() => {
    let active = true;
    queueMicrotask(async () => {
      if (!active) return;
      try {
        const sessions = await listTrainingHistory({ athleteId, coachId, limit: HISTORY_LIMIT, includePastPrograms: true });
        if (active) setState({ key: requestKey, status: 'ready', sessions });
      } catch (error) {
        console.error('Genesis training report:', error?.message);
        if (active) setState({ key: requestKey, status: 'error', sessions: [] });
      }
    });
    return () => { active = false; };
  }, [athleteId, coachId, requestKey]);

  const retry = useCallback(() => {
    setState({ key: null, status: 'loading', sessions: [] });
    setRevision((current) => current + 1);
  }, []);

  // Solo se muestra lo que pertenece a la petición vigente de ESTE atleta.
  const current = state.key === requestKey ? state : { status: 'loading', sessions: [] };
  const reports = current.status === 'ready' ? current.sessions.map(buildSessionReport) : [];

  const sessions = summarizeTrainingHistory(reports);
  const weights = (weighIns ?? [])
    .filter((entry) => Number.isFinite(Number(entry.weight_recorded))
      && Number(entry.weight_recorded) > 0 && Number.isFinite(Date.parse(entry.created_at)))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 8);
  const weightChange = weights.length >= 2
    ? Number(weights[0].weight_recorded) - Number(weights.at(-1).weight_recorded)
    : null;
  const unit = unitSystem === 'IMPERIAL' ? 'lb' : 'kg';
  const measurement = (kg) => unit === 'lb' ? kilogramsToPounds(kg) : kg;
  const formatValue = (kg) => new Intl.NumberFormat(locale === 'en' ? 'en' : 'es', { maximumFractionDigits: 1 }).format(measurement(kg));
  const completedSets = sessions.reduce((sum, session) => sum + session.completedSets, 0);
  const skippedSets = sessions.reduce((sum, session) => sum + session.skippedSets, 0);
  const volumeSets = sessions.reduce((sum, session) => sum + session.volumeSets, 0);
  const recentVolume = sessions.filter((session) => session.volumeSets > 0).slice(0, 8);
  const maxVolume = Math.max(1, ...recentVolume.map((session) => session.volumeKg));
  const formatWeightDate = new Intl.DateTimeFormat(locale === 'en' ? 'en' : 'es', { dateStyle: 'medium' });
  const sessionTime = (report) => { const time = formatCompletedAt(report.completedAt, report.timeZone, locale); return time ? ` · ${time}` : ''; };

  return (
    <div className="bg-[#111] border border-neutral-800 p-6 rounded-3xl max-w-4xl mx-auto" data-testid="training-report">
      <div className="mb-4 flex items-center gap-2">
        <ClipboardList size={16} className="text-cyan-400" />
        <h2 className="text-lg font-bold tracking-tight text-white">{uiText("Estadísticas e historial del atleta", locale)}</h2>
      </div>
      <p className="mb-4 text-[9px] font-mono text-neutral-500">{uiText("Hasta ", locale)}{HISTORY_LIMIT}{uiText(" sesiones recientes guardadas con el entrenador asignado, incluidos sus programas anteriores.", locale)}</p>

      {current.status === 'loading' && (
        <p data-testid="report-loading" className="flex items-center gap-2 text-[10px] font-mono text-neutral-400">
          <Loader2 size={12} className="animate-spin" />{uiText(" Cargando sesiones...", locale)}</p>
      )}

      {current.status === 'error' && (
        <div data-testid="report-error" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-3 text-[10px] font-mono text-red-300">{uiText("No se pudo cargar el historial de entrenamiento.", locale)}{' '}
          <button type="button" onClick={retry} className="underline">{uiText("Reintentar", locale)}</button>
        </div>
      )}

      {current.status === 'ready' && reports.length === 0 && (
        <p data-testid="report-empty" className="rounded-2xl border-2 border-dashed border-neutral-800 py-8 text-center text-[11px] font-mono text-neutral-500">{uiText("No hay sesiones guardadas con este entrenador.", locale)}</p>
      )}

      <section className="mb-5 rounded-xl border border-neutral-800 p-4" aria-label={uiText("Historial de peso", locale)}>
        <h3 className="text-sm font-bold text-white">{uiText("Peso en los controles de progreso", locale)}</h3>
        {weighIns === null ? (
          <p className="mt-2 text-sm text-neutral-400">{uiText("No se pudieron cargar los pesajes.", locale)}</p>
        ) : weights.length === 0 ? (
          <p className="mt-2 text-sm text-neutral-400">{uiText("No hay pesajes fechados en los controles.", locale)}</p>
        ) : (
          <div>
            {weightChange !== null && (
              <p className="mt-2 text-sm text-neutral-300">{uiText("Cambio entre el primer y el último control mostrado: ", locale)}<strong>{weightChange > 0 ? '+' : ''}{formatValue(weightChange)} {unit}</strong>
              </p>
            )}
            <ul className="mt-2 divide-y divide-neutral-800">
              {weights.map((entry) => (
                <li key={entry.id} className="flex justify-between gap-3 py-2 text-sm text-neutral-300">
                  <time dateTime={entry.created_at}>{formatWeightDate.format(new Date(entry.created_at))}</time>
                  <strong>{formatValue(entry.weight_recorded)} {unit}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <AthleteHistoryAnalytics
        key={athleteId}
        athleteId={athleteId}
        userId={userId}
        reports={reports}
        sessions={sessions}
        weights={weights}
        weightsFailed={weighIns === null}
        unit={unit}
        measurement={measurement}
        trainingStatus={current.status}
        onOpenTraining={onOpenTraining}
        brandInstagram={brandInstagram}
      />

      {reports.length > 0 && (
        <section aria-label={uiText("Estadísticas de entrenamiento", locale)} className="mb-6 space-y-4">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              ['Sesiones guardadas', reports.length],
              [uiText("Series completadas", locale), completedSets],
              ['Omisiones registradas', skippedSets],
            ].map(([label, value]) => (
              <div key={uiText(label, locale)} className="rounded-xl border border-neutral-800 p-3">
                <dt className="text-xs text-neutral-400">{uiText(label, locale)}</dt>
                <dd className="text-xl font-bold tabular-nums text-white">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="rounded-xl border border-neutral-800 p-4">
            <h3 className="text-sm font-bold text-white">{uiText("Volumen externo por sesión", locale)}</h3>
            <p className="mt-1 text-xs text-neutral-400">
              {volumeSets}{uiText(" de ", locale)}{completedSets}{uiText(" series completadas tienen carga, unidad y repeticiones válidas. Las sesiones sin datos calculables quedan fuera de la gráfica.", locale)}</p>
            {recentVolume.length > 0 ? (
              <ol className="mt-4 space-y-3">
                {recentVolume.map((session) => (
                  <li key={session.id}>
                    <div className="mb-1 flex justify-between gap-3 text-xs text-neutral-300">
                      <span>{formatLocalDate(session.localDate, locale)}</span>
                      <span>{formatValue(session.volumeKg)} {unit}{uiText("·rep", locale)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded bg-neutral-800" aria-hidden="true">
                      <div className="h-full rounded bg-cyan-400" style={{ width: `${session.volumeKg / maxVolume * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ol>
            ) : <p className="mt-3 text-sm text-neutral-400">{uiText("Aún no hay volumen calculable.", locale)}</p>}
          </div>
          <h3 className="text-sm font-bold text-white">{uiText("Detalle de sesiones", locale)}</h3>
        </section>
      )}

      {reports.length > 0 && (
        <ul className="space-y-3">
          {reports.map((report) => {
            const open = expanded === report.id;
            return (
              <li key={report.id} data-testid="session-card" className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpanded(open ? null : report.id)}
                  className="flex w-full items-center justify-between gap-3 text-left"
                >
                  <span className="text-[11px] font-bold text-white">
                    {open ? <ChevronDown size={14} className="mr-1 inline" /> : <ChevronRight size={14} className="mr-1 inline" />}
                    {formatLocalDate(report.localDate,locale)}{sessionTime(report)}{uiText(" · Día ", locale)}{report.routineDay ?? '—'}
                    {report.routineTitle ? ` · ${report.routineTitle}` : ''}
                  </span>
                  <span className={`text-[9px] font-mono ${report.status === 'NO_DETAIL' ? 'genesis-text-warning' : 'text-neutral-500'}`}>
                    {report.status === 'NO_DETAIL' ? uiText("Sesión finalizada sin series registradas", locale) : uiText("Con series registradas", locale)}
                  </span>
                </button>
                {open && <SessionDetail report={report} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
