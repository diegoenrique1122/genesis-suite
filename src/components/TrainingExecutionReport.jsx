import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, ClipboardList, Loader2 } from 'lucide-react';
import { listTrainingHistory } from '../services/trainingHistoryService';
import { buildSessionReport } from '../utils/trainingExecutionReport';

const HISTORY_LIMIT = 50;
const NO_RECORD = 'Sin registro';

const Cell = ({ cell, unit, testId, setState }) => {
  if (setState === 'SKIPPED') {
    return <span data-testid={testId} data-state="skipped" className="text-amber-300 font-bold">Omitida</span>;
  }
  if (setState === 'UNREADABLE') {
    return <span data-testid={testId} data-state="unreadable" className="text-red-300 italic">No interpretable</span>;
  }
  if (cell.state === 'RECORDED') {
    return (
      <span data-testid={testId} data-state="recorded" className="text-white font-bold">
        {cell.value}{unit ? ` ${unit}` : ''}
      </span>
    );
  }
  return <span data-testid={testId} data-state="absent" className="text-neutral-600 italic">{NO_RECORD}</span>;
};

function SessionDetail({ report }) {
  const unit = report.weightUnit;

  return (
    <div className="mt-4 space-y-4" data-testid="session-detail">
      <p className="text-[9px] font-mono text-neutral-500">
        Rutina guardada en esta sesión: no cambia si después se edita el plan vigente.
        {unit ? ` Unidad de peso registrada: ${unit}.` : ' Esta sesión no registra unidad de peso.'}
      </p>

      {report.format === 'V1' && report.status === 'DETAIL' && (
        <p data-testid="legacy-format" className="rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2 text-[10px] font-mono text-neutral-400">
          Formato anterior: no distingue series omitidas. Las series sin dato se muestran como «{NO_RECORD}» y no se sabe si se omitieron.
        </p>
      )}

      {report.status === 'NO_DETAIL' && (
        <p
          data-testid="no-detail"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[10px] font-mono text-amber-300"
        >
          Sesión finalizada sin series registradas
        </p>
      )}

      {!report.snapshotValid && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[10px] font-mono text-red-300">
          La rutina guardada en esta sesión no tiene una estructura legible; no se puede comparar lo prescrito.
        </p>
      )}

      {report.exercises.map((exercise) => (
        <div
          key={exercise.index}
          data-testid={`exercise-${exercise.index}`}
          className="rounded-2xl border border-neutral-800 bg-black p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-xs font-bold text-white">{exercise.index + 1}. {exercise.name}</h4>
            <span className="text-[9px] font-mono text-neutral-500">
              Prescrito: {exercise.prescribed.sets ?? '—'} series
              {exercise.prescribed.reps ? ` · ${exercise.prescribed.reps} reps` : ''}
              {exercise.prescribed.rir ? ` · RIR ${exercise.prescribed.rir}` : ''}
              {exercise.prescribed.rest ? ` · descanso ${exercise.prescribed.rest}` : ''}
            </span>
          </div>

          {exercise.executedName && (
            <p data-testid={`executed-${exercise.index}`} className="mt-2 text-[10px] font-mono text-cyan-300">
              Ejecutado: <strong>{exercise.executedName}</strong> (sustitución del ejercicio prescrito).
              {' '}Las series de abajo son del ejercicio ejecutado y no se comparan con lo prescrito del original.
              {exercise.sets.every((set) => set.state === 'UNRECORDED') ? ' Sustituido, sin series registradas.' : ''}
            </p>
          )}

          {exercise.sets.length > 0 && (
            <table className="mt-3 w-full text-center text-[10px] font-mono">
              <thead>
                <tr className="text-[8px] uppercase text-neutral-600">
                  <th className="py-1">Serie</th>
                  <th>Peso{unit ? ` (${unit})` : ''}</th>
                  <th>Reps</th>
                  <th>RIR</th>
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
            <div data-testid={`unassociated-${exercise.index}`} className="mt-3 text-[10px] font-mono text-amber-300">
              {exercise.unassociated.map((cells, i) => (
                <p key={i}>
                  Dato sin serie asociable: peso {cells.weight.state === 'RECORDED' ? `${cells.weight.value}${unit ? ` ${unit}` : ''}` : NO_RECORD}
                  {' · '}reps {cells.reps.state === 'RECORDED' ? cells.reps.value : NO_RECORD}
                  {' · '}RIR {cells.rir.state === 'RECORDED' ? cells.rir.value : NO_RECORD}
                </p>
              ))}
            </div>
          )}

          {exercise.limitations.map((text) => (
            <p key={text} className="mt-2 text-[9px] font-mono text-amber-300">{text}</p>
          ))}
        </div>
      ))}

      {report.orphans.map((orphan, index) => (
        <div key={`${orphan.label}-${index}`} data-testid="orphan" className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
          <h4 className="text-xs font-bold text-amber-300">{orphan.label}</h4>
          <p className="mt-1 text-[9px] font-mono text-amber-300">{orphan.reason}</p>
          {orphan.sets.map((set, i) => (
            <p key={i} className="mt-1 text-[10px] font-mono text-neutral-300">
              Serie {set.setNumber ?? '—'}: peso {set.weight.state === 'RECORDED' ? `${set.weight.value}${unit ? ` ${unit}` : ''}` : NO_RECORD}
              {' · '}reps {set.reps.state === 'RECORDED' ? set.reps.value : NO_RECORD}
              {' · '}RIR {set.rir.state === 'RECORDED' ? set.rir.value : NO_RECORD}
            </p>
          ))}
        </div>
      ))}

      <p className="text-[9px] font-mono text-neutral-600">
        «{NO_RECORD}» significa que el atleta no dejó ese dato. «Omitida» significa que el atleta marcó que no hizo esa serie. Las sesiones en formato anterior no distinguen una de otra.
      </p>
    </div>
  );
}

/**
 * Informe de solo lectura de las sesiones de entrenamiento guardadas de un atleta. Usa el servicio de
 * historial existente y los permisos actuales (RLS); no escribe nada. El estado se asocia al atleta cargado
 * para que, al cambiar de atleta, nunca se muestre el historial del anterior.
 */
export default function TrainingExecutionReport({ athleteId, coachId }) {
  const [state, setState] = useState({ key: null, status: 'loading', sessions: [] });
  const [expanded, setExpanded] = useState(null);
  const [revision, setRevision] = useState(0);
  const requestKey = `${athleteId}|${coachId}|${revision}`;

  useEffect(() => {
    let active = true;
    queueMicrotask(async () => {
      if (!active) return;
      try {
        const sessions = await listTrainingHistory({ athleteId, coachId, limit: HISTORY_LIMIT });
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

  return (
    <div className="bg-[#111] border border-neutral-800 p-6 rounded-3xl max-w-4xl mx-auto mt-6" data-testid="training-report">
      <div className="mb-4 flex items-center gap-2">
        <ClipboardList size={16} className="text-cyan-400" />
        <h2 className="text-xs font-black uppercase text-neutral-400">Historial de ejecución (solo lectura)</h2>
      </div>
      <p className="mb-4 text-[9px] font-mono text-neutral-500">
        Alcance: sesiones guardadas del programa de entrenamiento activo del atleta (hasta {HISTORY_LIMIT}, las más recientes primero).
        Las sesiones de programas anteriores no se muestran aquí.
      </p>

      {current.status === 'loading' && (
        <p data-testid="report-loading" className="flex items-center gap-2 text-[10px] font-mono text-neutral-400">
          <Loader2 size={12} className="animate-spin" /> Cargando sesiones...
        </p>
      )}

      {current.status === 'error' && (
        <div data-testid="report-error" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-3 text-[10px] font-mono text-red-300">
          No se pudo cargar el historial de entrenamiento.{' '}
          <button type="button" onClick={retry} className="underline">Reintentar</button>
        </div>
      )}

      {current.status === 'ready' && reports.length === 0 && (
        <p data-testid="report-empty" className="rounded-2xl border-2 border-dashed border-neutral-800 py-8 text-center text-[11px] font-mono text-neutral-500">
          No hay sesiones guardadas en el programa de entrenamiento activo (o el atleta no tiene uno activo).
        </p>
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
                    {report.dateLabel}{report.timeLabel ? ` · ${report.timeLabel}` : ''} · Día {report.routineDay ?? '—'}
                    {report.routineTitle ? ` · ${report.routineTitle}` : ''}
                  </span>
                  <span className={`text-[9px] font-mono ${report.status === 'NO_DETAIL' ? 'text-amber-300' : 'text-neutral-500'}`}>
                    {report.status === 'NO_DETAIL' ? 'Sesión finalizada sin series registradas' : 'Con series registradas'}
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
