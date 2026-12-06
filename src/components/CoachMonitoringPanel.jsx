import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import NutritionEffectivePlan from './NutritionEffectivePlan';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, CalendarDays, Dumbbell, Footprints, HeartPulse, Loader2, Moon, RefreshCw, Utensils, Watch } from 'lucide-react';
import { readAthleteWearable } from '../services/athleteMonitoringService';
import { createEvidenceSignedUrl } from '../services/evidenceStorageService';
import { markMealEvidenceReviewed, mealEvidenceLabel, useMealEvidenceStatus } from '../services/mealEvidenceService.js';
import { recordPilotMetric } from '../services/pilotMetricsService.js';
import { disciplineErrorMessage, newRequestId, readDisciplineRange, setTrainingSchedule, toDisciplineError } from '../services/disciplineService.js';
import { buildDayView, formatMetrics, rangeSummary, statusLabel } from '../utils/disciplineToday.js';

const WEEKDAYS = { es: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'], en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] };
const card = 'bg-[#111] border border-neutral-800 p-5 md:p-6 rounded-3xl';
const valueOrDash = (value, suffix = '') => (value === null || value === undefined || value === '' ? '—' : `${value}${suffix}`);
const shortDate = (localDate, locale) => {
  if (!localDate) return '';
  const [y, m, d] = localDate.split('-').map(Number);
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
};

async function openEvidence(path) {
  try {
    const { signedUrl } = await createEvidenceSignedUrl(path);
    if (signedUrl) window.open(signedUrl, '_blank', 'noopener,noreferrer');
  } catch (error) {
    console.error('Genesis coach meal evidence:', error);
  }
}

// F6.1 · Evidencia de una comida para el coach Élite: abrir la foto activa, marcarla revisada (empieza el plazo de 24 h de la
// política) o ver que ya está archivada. Si el estado no se puede leer, se conserva «Ver foto» como antes.
function MealEvidence({ athleteId, path, evidence, locale }) {
  const [state, setState] = useState({ saving: false, error: false, requestId: null });
  if (!path) return null;
  const status = evidence.statuses[path];
  const archived = status ? mealEvidenceLabel(status.state) : null;
  if (archived) {
    return <span className="text-neutral-400" data-testid="coach-meal-evidence" data-state={status.state}>{uiText(archived, locale)}</span>;
  }
  const review = async () => {
    const requestId = state.requestId ?? newRequestId();
    setState({ saving: true, error: false, requestId });
    try {
      await markMealEvidenceReviewed({ athleteId, path, requestId });
      setState({ saving: false, error: false, requestId: null });
      evidence.refresh();
    } catch (reviewError) {
      if (reviewError?.code === '42501') recordPilotMetric('PERMISSION_ERROR', { code: 'MEAL_EVIDENCE_REVIEW' });
      setState({ saving: false, error: true, requestId });
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-testid="coach-meal-evidence" data-state={status?.state ?? 'UNKNOWN'}>
      <button type="button" onClick={() => openEvidence(path)} className="underline text-blue-300">{uiText('Ver foto', locale)}</button>
      {status?.state === 'ACTIVE' && (status.reviewedAt
        ? <span className="text-neutral-400">{uiText('Revisada', locale)}{status.dueAt ? <>{' · '}{uiText('se archiva el ', locale)}{new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(status.dueAt))}</> : null}</span>
        : <button type="button" disabled={state.saving} onClick={review} className="underline text-emerald-300 disabled:opacity-50">{uiText('Marcar evidencia revisada', locale)}</button>)}
      {state.error && <span role="alert" className="text-red-300">{uiText('No se pudo marcar. Reintenta.', locale)}</span>}
    </span>
  );
}

function ScheduleEditor({ athleteId, range, onSaved, locale }) {
  const latest = range?.schedules?.[0] ?? null;
  const initial = useMemo(() => {
    const pattern = {};
    for (let d = 1; d <= 7; d += 1) pattern[d] = latest?.training_days?.includes(d) ? 'TRAINING' : latest?.rest_days?.includes(d) ? 'REST' : null;
    return pattern;
  }, [latest]);
  const [pattern, setPattern] = useState(initial);
  const [from, setFrom] = useState(range?.today ?? '');
  const [zone, setZone] = useState(range?.time_zone ?? '');
  const [zoneConfirmed, setZoneConfirmed] = useState(Boolean(range?.time_zone));
  const [note, setNote] = useState('');
  const [state, setState] = useState({});

  const cycle = (d) => setPattern((p) => ({ ...p, [d]: p[d] === 'TRAINING' ? 'REST' : p[d] === 'REST' ? null : 'TRAINING' }));
  const save = async (retry = false) => {
    const requestId = retry && state.requestId ? state.requestId : newRequestId();
    setState({ saving: true, requestId });
    try {
      await setTrainingSchedule({ athleteId, requestId, expectedScheduleId: latest?.id ?? null,
        trainingDays: Object.keys(pattern).filter((d) => pattern[d] === 'TRAINING').map(Number),
        restDays: Object.keys(pattern).filter((d) => pattern[d] === 'REST').map(Number),
        effectiveFrom: from, timeZone: zone.trim(), note: note.trim() || null });
      setState({ savedAt: true });
      onSaved();
    } catch (error) {
      const err = toDisciplineError(error);
      setState({ error: err.code, conflict: err.conflict, requestId: err.retryable ? requestId : null });
    }
  };
  const days = WEEKDAYS[locale === 'en' ? 'en' : 'es'];
  return (
    <div className={card} data-testid="training-schedule-editor">
      <h3 className="text-xs font-black uppercase text-neutral-300 flex items-center gap-2"><CalendarDays size={16} className="text-amber-500" />{uiText('Calendario de entrenamiento', locale)}</h3>
      <p className="text-[11px] text-neutral-500 mt-1">{uiText('Define qué días de la semana son de entrenamiento y cuáles de descanso. Se aplica desde la fecha indicada (hoy o futura): los días pasados no cambian. Un día sin definir queda con planificación desconocida.', locale)}</p>
      {latest ? (
        <p className="text-[11px] text-neutral-400 mt-2" data-testid="schedule-current">
          {uiText('Vigente desde ', locale)}{latest.effective_from}{' · '}{latest.time_zone}{' · '}
          {uiText('entreno: ', locale)}{latest.training_days.map((d) => days[d - 1]).join(', ') || '—'}{' · '}
          {uiText('descanso: ', locale)}{latest.rest_days.map((d) => days[d - 1]).join(', ') || '—'}
        </p>
      ) : <p className="text-[11px] genesis-text-warning mt-2">{uiText('Sin calendario: la planificación de entrenamiento del atleta es desconocida.', locale)}</p>}
      <div className="grid grid-cols-7 gap-1 mt-3" role="group" aria-label={uiText('Días de la semana', locale)}>
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <button key={d} type="button" onClick={() => cycle(d)} data-weekday={d} data-value={pattern[d] ?? 'NONE'}
            className={`rounded-lg py-2 text-[10px] font-bold border ${pattern[d] === 'TRAINING' ? 'bg-green-500/20 border-green-500/50 text-green-300' : pattern[d] === 'REST' ? 'bg-blue-500/15 border-blue-500/40 text-blue-200' : 'bg-neutral-900 border-neutral-800 text-neutral-500'}`}>
            {days[d - 1]}<span className="block text-[9px] font-normal">{pattern[d] === 'TRAINING' ? uiText('Entreno', locale) : pattern[d] === 'REST' ? uiText('Descanso', locale) : uiText('Sin definir', locale)}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
        <label className="text-[11px] text-neutral-400">{uiText('Desde', locale)}
          <input type="date" value={from} min={range?.today ?? undefined} onChange={(e) => setFrom(e.target.value)} data-testid="schedule-from"
            className="mt-1 w-full bg-neutral-900 border border-neutral-800 rounded-lg px-2 py-1.5 text-white" /></label>
        <label className="text-[11px] text-neutral-400">{uiText('Zona horaria del calendario', locale)}
          <input value={zone} onChange={(e) => { setZone(e.target.value); setZoneConfirmed(false); }} placeholder={uiText('Ej.: America/Bogota', locale)} data-testid="schedule-zone"
            className="mt-1 w-full bg-neutral-900 border border-neutral-800 rounded-lg px-2 py-1.5 text-white" /></label>
      </div>
      {(!range?.time_zone || zone !== range.time_zone) && (
        <label className="flex items-center gap-2 text-[11px] text-neutral-300 mt-2">
          <input type="checkbox" checked={zoneConfirmed} onChange={(e) => setZoneConfirmed(e.target.checked)} data-testid="schedule-zone-confirm" />
          {uiText('Confirmo que esta es la zona horaria del atleta.', locale)}
        </label>
      )}
      <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={uiText('Nota (opcional)', locale)} aria-label={uiText('Nota (opcional)', locale)}
        className="mt-2 w-full bg-neutral-900 border border-neutral-800 rounded-lg px-2 py-1.5 text-xs" />
      <div className="flex flex-wrap items-center gap-3 mt-3">
        <button type="button" disabled={state.saving || !from || !zone.trim() || !zoneConfirmed || !Object.values(pattern).some(Boolean)} onClick={() => save(false)}
          data-testid="schedule-save" className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold disabled:opacity-40">{state.saving ? uiText('Guardando…', locale) : uiText('Guardar calendario', locale)}</button>
        {state.savedAt && <span className="text-[11px] text-green-400" role="status">{uiText('Calendario guardado.', locale)}</span>}
        {state.error && (
          <span className="text-[11px] text-red-300" role="alert">{disciplineErrorMessage(state.error, locale)}
            {state.requestId && <button type="button" className="underline ml-2" onClick={() => save(true)}>{uiText('Reintentar', locale)}</button>}
            {state.conflict && <button type="button" className="underline ml-2" onClick={onSaved}>{uiText('Recargar', locale)}</button>}
          </span>
        )}
      </div>
      {range?.schedules?.length > 1 && (
        <details className="mt-3 text-[11px] text-neutral-500">
          <summary className="cursor-pointer">{uiText('Historial del calendario', locale)}</summary>
          <ul className="mt-2 space-y-1">
            {range.schedules.map((s) => <li key={s.id}>{s.created_at?.slice(0, 16).replace('T', ' ')}{' · '}{uiText('desde ', locale)}{s.effective_from}{' · '}{s.training_days.map((d) => days[d - 1]).join(', ') || '—'}{' / '}{s.rest_days.map((d) => days[d - 1]).join(', ') || '—'}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function DayDetail({ athleteId, day, view, onOpenTraining, locale }) {
  const n = view.nutrition;
  const photoPaths = useMemo(() => [...n.items.map((i) => i.photoPath), ...n.superseded.map((d) => d.photoPath), ...n.extras.map((e) => e.photoPath)].filter(Boolean), [n]);
  const evidence = useMealEvidenceStatus(athleteId, photoPaths);
  const t = view.training;
  const ctx = day.context;
  return (
    <div className="space-y-4" data-testid="coach-day-detail" data-date={view.localDate}>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-neutral-800 bg-black p-4" data-testid="coach-planned">
          <p className="text-[10px] uppercase tracking-widest font-black text-neutral-500">{uiText('Previsto', locale)}</p>
          <p className="text-xs mt-2">{uiText('Tipo de día: ', locale)}<strong>{view.dayType.value === 'TRAINING' ? uiText('Entrenamiento', locale) : view.dayType.value === 'REST' ? uiText('Descanso', locale) : uiText('Sin definir', locale)}</strong>
            <span className="text-neutral-500">{' · '}{uiText({ SCHEDULE: 'calendario', ATHLETE_DECLARED: 'declarado por el atleta', UNKNOWN: 'desconocido' }[view.dayType.source] || '', locale)}</span></p>
          <p className="text-xs mt-1">{uiText('Entrenamiento: ', locale)}{uiText({ PLANNED: 'previsto', REST: 'no programado (descanso)', UNKNOWN: 'planificación desconocida', NOT_APPLICABLE: 'no incluido' }[t.planning], locale)}</p>
          <p className="text-xs mt-1">{uiText('Nutrición: ', locale)}
            {n.planning === 'KNOWN' ? <>{n.items.length}{uiText(' comidas', locale)}{n.versionNumber ? <>{' · '}{uiText('versión ', locale)}{n.versionNumber}</> : null}</>
              : uiText({ NONE: 'sin comidas previstas ese día', DAY_TYPE_REQUIRED: 'falta el tipo de día (plan con variantes)', NO_PLAN: 'sin plan vigente', NOT_APPLICABLE: 'no incluida', UNKNOWN: 'sin registro de lo previsto', READ_FAILED: 'error al leer el plan', LEGACY: 'registro anterior a la actualización (se muestra, no se cuenta)' }[n.planning] || '', locale)}</p>
          {day.contexts_count > 1 && <p className="text-[11px] genesis-text-warning mt-2">{uiText('Lo previsto cambió durante el día (', locale)}{day.contexts_count}{uiText(' instantáneas). Se muestra la última.', locale)}</p>}
        </div>
        <div className="rounded-2xl border border-neutral-800 bg-black p-4" data-testid="coach-trainer-pro">
          <p className="text-[10px] uppercase tracking-widest font-black text-neutral-500">{uiText('Registro de Trainer Pro', locale)}</p>
          {t.sessions.length === 0 ? <p className="text-xs text-neutral-400 mt-2">{uiText('Sin sesiones registradas ese día.', locale)}</p> : t.sessions.map((s) => (
            <div key={s.id} className="mt-2 text-xs">
              <p className="font-bold">{uiText('Día ', locale)}{s.routineDay}{s.title ? ` · ${s.title}` : ''}{s.format ? ` · ${s.format}` : ''}</p>
              <p className="text-neutral-400">
                {s.summary === 'NO_DETAIL' ? uiText('Sesión registrada; ejecución detallada no disponible.', locale)
                  : <>{s.completedSets}{uiText(' completadas, ', locale)}{s.skippedSets}{uiText(' omitidas, ', locale)}{s.unrecordedSets}{uiText(' sin dato, de ', locale)}{s.prescribedSets}</>}
              </p>
              <p>{s.status ? statusLabel(s.status, locale) : uiText('Sin clasificar (detalle insuficiente)', locale)}</p>
            </div>
          ))}
          {t.additionalActivity && <p className="text-[11px] text-neutral-400 mt-2">{uiText('Actividad adicional (fuera de lo programado), sin penalización.', locale)}</p>}
          {t.sessions.length > 0 && onOpenTraining && <button type="button" onClick={onOpenTraining} className="mt-2 text-[11px] underline">{uiText('Ver detalle en Entreno', locale)}</button>}
        </div>
        <div className="rounded-2xl border border-neutral-800 bg-black p-4" data-testid="coach-self-report">
          <p className="text-[10px] uppercase tracking-widest font-black text-neutral-500">{uiText('Autorreporte del atleta', locale)}</p>
          <p className="text-xs mt-2">{uiText('Entrenamiento declarado: ', locale)}{t.declaration ? statusLabel(t.declaration.status, locale) : '—'}{t.declarationIsHistorical ? ` (${uiText('histórico; manda la sesión', locale)})` : ''}</p>
          {t.declaration?.note && <p className="text-[11px] text-yellow-100/80 mt-1">{t.declaration.note}</p>}
          {t.legacyDeclaration && <p className="text-[11px] text-neutral-500 mt-1">{uiText('Registro anterior a la actualización: ', locale)}{t.legacyDeclaration.completed}{uiText(' (pudo ser el valor preseleccionado; no se cuenta).', locale)}</p>}
          <p className="text-xs mt-2">{uiText('Agua ', locale)}{valueOrDash(view.habits.water, ' L')}{' · '}{uiText('Sueño ', locale)}{valueOrDash(view.habits.sleep, ' h')}{' · '}{uiText('Pasos ', locale)}{valueOrDash(view.habits.steps)}</p>
          {view.habits.note && <p className="text-[11px] text-yellow-100/80 mt-1">{view.habits.note}</p>}
        </div>
      </div>

      <div className="rounded-2xl border border-neutral-800 bg-black p-4" data-testid="coach-meals">
        <p className="text-[10px] uppercase tracking-widest font-black text-neutral-500 mb-2">{uiText('Comidas: previsto y declarado', locale)}</p>
        {n.items.length === 0 && n.superseded.length === 0 && n.legacyMeals.length === 0 && n.extras.length === 0
          ? <p className="text-xs text-neutral-400">{uiText('Sin comidas previstas ni declaradas.', locale)}</p> : (
            <ul className="space-y-1 text-xs">
              {n.items.map((i) => (
                <li key={i.key} className="flex flex-wrap items-center gap-2" data-testid="coach-meal">
                  <span>{i.title || `${uiText('Comida ', locale)}${i.number}`}</span><span className="text-neutral-500">·</span>
                  <strong>{statusLabel(i.status, locale)}</strong>
                  {i.provenance === 'LEGACY' && <span className="text-neutral-500">{uiText('(anterior a la actualización)', locale)}</span>}
                  <MealEvidence athleteId={athleteId} path={i.photoPath} evidence={evidence} locale={locale} />
                </li>
              ))}
              {n.superseded.map((d) => (
                <li key={d.key} className="text-neutral-400">{d.title || `${uiText('Comida ', locale)}${d.number}`}{' · '}{statusLabel(d.status, locale)}{' · '}{uiText('versión ', locale)}{d.versionNumber ?? '—'}{' '}{uiText('(superada ese día; no se cuenta)', locale)}
                  {d.photoPath && <span className="ml-2"><MealEvidence athleteId={athleteId} path={d.photoPath} evidence={evidence} locale={locale} /></span>}</li>
              ))}
              {n.legacyMeals.map((m, i) => <li key={`l${i}`} className="text-neutral-500">{m.title || `${uiText('Comida ', locale)}${m.number}`}{' · '}{statusLabel(m.status, locale)}{' '}{uiText('(registro anterior a la actualización; se muestra, no se cuenta)', locale)}</li>)}
              {n.extras.map((e) => <li key={e.key} className="text-neutral-400">{uiText('Fuera del plan: ', locale)}{e.label || '—'}{e.photoPath && <span className="ml-2"><MealEvidence athleteId={athleteId} path={e.photoPath} evidence={evidence} locale={locale} /></span>}</li>)}
            </ul>
          )}
      </div>

      <div className="rounded-2xl border border-neutral-800 bg-black p-4" data-testid="coach-missing">
        <p className="text-[10px] uppercase tracking-widest font-black text-neutral-500 mb-2">{uiText('Datos faltantes', locale)}</p>
        <ul className="text-xs space-y-1">
          {view.pending.map((p, i) => <li key={p.key || i}>{p.scope === 'DAY_TYPE' ? uiText('Tipo de día sin declarar (plan con variantes)', locale) : p.scope === 'TRAINING' ? uiText('Entrenamiento previsto sin registro', locale) : <>{uiText('Sin registrar: ', locale)}{p.title || `${uiText('Comida ', locale)}${p.number}`}</>}</li>)}
          {view.flags.contextUnknown && <li className="genesis-text-warning">{uiText('Planificación desconocida para parte del día: no se calcula adherencia de ese ámbito.', locale)}</li>}
          {view.flags.detailInsufficient && <li className="genesis-text-warning">{uiText('Sesión sin detalle suficiente: cuenta como registrada, no como incumplimiento.', locale)}</li>}
          {view.habits.water === null && view.habits.sleep === null && view.habits.steps === null && <li className="text-neutral-500">{uiText('Hábitos sin dato (no se registran como 0).', locale)}</li>}
          {view.pending.length === 0 && !view.flags.contextUnknown && !view.flags.detailInsufficient && <li className="text-neutral-500">{uiText('Nada pendiente con lo previsto.', locale)}</li>}
        </ul>
      </div>

      <details className="rounded-2xl border border-neutral-800 bg-black p-4 text-[11px] text-neutral-400" data-testid="coach-technical">
        <summary className="cursor-pointer font-bold">{uiText('Detalle técnico (trazabilidad)', locale)}</summary>
        <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 font-mono break-all">
          <dt>{uiText('Zona del día', locale)}</dt><dd>{day.record?.time_zone ?? '—'}</dd>
          <dt>{uiText('Revisión del registro', locale)}</dt><dd>{day.record?.revision ?? '—'}</dd>
          <dt>{uiText('Última escritura (servidor)', locale)}</dt><dd>{day.record?.last_updated ?? '—'}</dd>
          <dt>{uiText('Lo previsto, capturado', locale)}</dt><dd>{ctx?.captured_at ?? '—'}</dd>
          <dt>{uiText('Versión nutricional', locale)}</dt><dd>{ctx?.nutrition?.version_id ?? '—'}</dd>
          <dt>{uiText('Resolución', locale)}</dt><dd>{ctx?.nutrition?.resolution ?? ctx?.nutrition?.state ?? '—'}</dd>
          <dt>{uiText('Calendario', locale)}</dt><dd>{ctx?.schedule_id ?? day.day_type?.schedule_id ?? '—'}</dd>
          <dt>{uiText('Sesiones', locale)}</dt><dd>{t.sessions.map((s) => s.id).join(', ') || '—'}</dd>
        </dl>
      </details>
    </div>
  );
}

export default function CoachMonitoringPanel({ athlete, onOpenNutrition, onOpenTraining, disciplineEnabled = true }) {
  const { locale } = useLocale();
  const [loading, setLoading] = useState(Boolean(disciplineEnabled));
  const [error, setError] = useState(null);
  const [range, setRange] = useState(null);
  const [selected, setSelected] = useState(null);
  const [wearableRows, setWearableRows] = useState([]);
  const athleteId = athlete?.id;

  const load = useCallback(async () => {
    if (!athleteId || !disciplineEnabled) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const [data, wearable] = await Promise.all([
        readDisciplineRange({ athleteId, days: 7 }),
        readAthleteWearable({ athleteId, limit: 7 }),
      ]);
      if (wearable.error) throw wearable.error;
      setRange(data);
      setWearableRows(wearable.data || []);
      setSelected((cur) => cur ?? data?.today ?? null);
    } catch (loadError) {
      console.error('Genesis coach monitoring load:', loadError);
      setError(toDisciplineError(loadError).code);
    } finally {
      setLoading(false);
    }
  }, [athleteId, disciplineEnabled]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const views = useMemo(() => (range?.days ?? []).map((d) => ({ raw: d, view: buildDayView(d) })), [range]);
  const summary = useMemo(() => rangeSummary(views.map((v) => v.view)), [views]);
  const current = views.find((v) => v.view.localDate === selected) ?? views.at(-1) ?? null;

  if (!disciplineEnabled) {
    return (
      <div className="space-y-6">
        <div className={card}><p data-testid="discipline-elite-only" className="text-xs font-mono text-neutral-400">{uiText('Disciplina es un módulo exclusivo del plan Coach Élite. Con tu plan no se consulta el registro diario del atleta.', locale)}</p></div>
        <div className={card}><p data-testid="telemetry-elite-only" className="text-xs font-mono text-neutral-400">{uiText('La telemetría de seguimiento es exclusiva del plan Coach Élite.', locale)}</p></div>
      </div>
    );
  }
  if (loading && !range) {
    return <div className={`${card} flex items-center justify-center gap-3 text-neutral-400`}><Loader2 size={18} className="animate-spin" /><span className="text-xs font-mono">{uiText('Cargando seguimiento...', locale)}</span></div>;
  }
  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/30 p-6 rounded-3xl" role="alert">
        <div className="flex items-center gap-2 text-red-400 font-black uppercase text-xs tracking-widest mb-2"><AlertTriangle size={16} />{uiText(' Error de seguimiento', locale)}</div>
        <p className="text-xs font-mono text-red-200/80">{disciplineErrorMessage(error, locale)}</p>
        <button type="button" onClick={load} className="mt-3 text-xs underline">{uiText('Reintentar', locale)}</button>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="coach-discipline">
      <details className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.03] p-4">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold text-white">
          <span className="flex items-center gap-2"><Utensils size={16} className="text-emerald-400" />{uiText('Referencia nutricional para seguimiento', locale)}</span>
          <span className="text-xs font-normal text-neutral-400">{uiText('Ver lo previsto', locale)}</span>
        </summary>
        <p className="mt-3 text-xs text-neutral-400">{uiText('Úsala para contrastar el plan vigente con el cumplimiento declarado. La creación y edición del plan viven en Nutrición.', locale)}</p>
        <div className="mt-3"><NutritionEffectivePlan athleteId={athlete.id} context onOpenNutrition={onOpenNutrition} /></div>
      </details>

      <div className={card} data-testid="coach-week-summary">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-xs font-black uppercase text-neutral-300 flex items-center gap-2"><Activity size={16} className="text-amber-500" />{uiText('Seguimiento de los últimos 7 días', locale)}</h2>
            <p className="text-[10px] text-neutral-500 mt-1">{uiText('Adherencia sobre lo reportado y cobertura sobre lo previsto, por ámbito. Hoy queda abierto; sin puntuación global.', locale)}{range?.time_zone ? ` · ${range.time_zone}` : ''}</p>
          </div>
          <button type="button" onClick={load} className="self-start inline-flex items-center gap-1 text-[11px] text-neutral-400 underline"><RefreshCw size={12} />{uiText('Actualizar', locale)}</button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[['nutrition', Utensils, 'Nutrición'], ['training', Dumbbell, 'Entrenamiento']].map(([scope, Icon, label]) => (
            <div key={scope} className="rounded-2xl bg-black border border-neutral-800 p-4" data-testid={`week-${scope}`}>
              <p className="text-[10px] uppercase tracking-widest font-black text-neutral-500 flex items-center gap-2"><Icon size={14} />{uiText(label, locale)}</p>
              <p className="text-xs mt-2"><span className="text-neutral-500">{uiText('Días cerrados: ', locale)}</span><strong data-testid={`week-${scope}-closed`}>{formatMetrics(summary[scope].closed, locale)}</strong></p>
              <p className="text-xs mt-1"><span className="text-neutral-500">{uiText('Hoy (abierto): ', locale)}</span><span data-testid={`week-${scope}-open`}>{formatMetrics(summary[scope].open, locale)}</span></p>
              {summary[scope].unknownDays > 0 && <p className="text-[11px] genesis-text-warning mt-1">{summary[scope].unknownDays}{uiText(' día(s) sin planificación conocida: no cuentan en el denominador.', locale)}</p>}
              {summary[scope].legacyDays > 0 && <p className="text-[11px] text-neutral-400 mt-1">{summary[scope].legacyDays}{uiText(' día(s) con registros anteriores a la actualización: se muestran, no se cuentan.', locale)}</p>}
              {summary[scope].readFailedDays > 0 && <p className="text-[11px] text-red-300 mt-1">{uiText('Lectura del plan fallida hoy: no se calcula.', locale)}</p>}
            </div>
          ))}
        </div>
        <p className="text-[11px] text-neutral-500 mt-3">{uiText('Hábitos: sin objetivos definidos, se muestran como dato y no como cumplimiento.', locale)}</p>
        <div className="flex gap-2 overflow-x-auto mt-4 pb-1" role="tablist" aria-label={uiText('Días', locale)}>
          {views.map(({ view }) => (
            <button key={view.localDate} type="button" role="tab" aria-selected={view.localDate === current?.view.localDate} onClick={() => setSelected(view.localDate)}
              data-date={view.localDate}
              className={`shrink-0 rounded-xl px-3 py-2 text-[11px] border ${view.localDate === current?.view.localDate ? 'bg-white text-black border-white' : 'bg-neutral-900 border-neutral-800 text-neutral-300'}`}>
              <span className="capitalize block font-bold">{shortDate(view.localDate, locale)}</span>
              <span className="block text-[9px]">{view.dayStatus === 'OPEN' ? uiText('abierto', locale) : view.flags.contextUnknown && view.nutrition.planning === 'UNKNOWN' ? uiText('sin previsto', locale) : `${view.nutrition.metrics.registered + view.training.metrics.registered}/${view.nutrition.metrics.planned + view.training.metrics.planned}`}</span>
            </button>
          ))}
        </div>
      </div>

      {current && <DayDetail athleteId={athleteId} day={current.raw} view={current.view} onOpenTraining={onOpenTraining} locale={locale} />}

      <ScheduleEditor key={range?.schedules?.[0]?.id ?? 'none'} athleteId={athlete.id} range={range} onSaved={load} locale={locale} />

      <div className="bg-[#111] border border-blue-900/30 p-6 rounded-3xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6">
          <div>
            <h2 className="text-xs font-black uppercase text-neutral-300 flex items-center gap-2"><Watch size={16} className="text-blue-400" />{uiText(' Telemetría Wearable', locale)}</h2>
            <p className="text-[10px] text-neutral-500 font-mono mt-1">{uiText('Fuente: athlete_daily_metrics · nunca fusionada con auto-reporte manual', locale)}</p>
          </div>
          <span className="text-[9px] font-black uppercase tracking-widest px-3 py-1.5 rounded-full bg-blue-500/10 border border-blue-900/40 text-blue-300 w-fit">{wearableRows.length}{uiText(' día(s) con telemetría', locale)}</span>
        </div>
        {wearableRows.length ? (
          <div className="space-y-2">
            {wearableRows.map((row) => (
              <div key={row.date} className="bg-black/60 border border-neutral-800 rounded-xl p-3 grid grid-cols-2 md:grid-cols-5 gap-2 text-[10px] font-mono">
                <span className="text-white font-bold">{row.date}</span>
                <span className="text-neutral-400 flex items-center gap-1"><Footprints size={12} />{valueOrDash(row.steps)}</span>
                <span className="text-neutral-400 flex items-center gap-1"><Moon size={12} />{valueOrDash(row.sleep_hours, 'h')}</span>
                <span className="text-neutral-400 flex items-center gap-1"><Activity size={12} />{valueOrDash(row.hrv, 'ms')}</span>
                <span className="text-neutral-400 flex items-center gap-1"><HeartPulse size={12} />{valueOrDash(row.rhr, 'bpm')}</span>
              </div>
            ))}
          </div>
        ) : <div className="py-8 text-center border-2 border-dashed border-blue-900/20 rounded-2xl"><p className="text-xs font-mono text-neutral-500">{uiText('Sin telemetría wearable registrada.', locale)}</p></div>}
      </div>
    </div>
  );
}
