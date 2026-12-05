// F5 · Análisis de entrenamiento del coach (public.genesis_training_insights). Historial muestra el detalle completo; Entreno
// muestra un resumen con el editor de referencias y un enlace a Historial. Ambas pantallas leen la MISMA respuesta del servidor:
// aquí no se recalcula volumen, e1RM ni tendencias, y un dato ausente se muestra como ausente (nunca como cero).
// Nada de lo que se muestra es un diagnóstico; nada cambia la rutina ni el plan automáticamente.
import { useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { newRequestId, parseReferenceForm, toTrainingInsightsError, trainingInsightsErrorMessage } from '../services/trainingInsightsService.js';
import { useTrainingInsights } from '../hooks/useTrainingInsights.js';
import {
  MUSCLE_GROUP_CODES, decliningTrends, e1rmIn, energySummary, limitationLabel, muscleGroupName, notComparableLabel, patternName,
  recentPainSignals, referenceForScope, referenceScopeLabel, referenceStatusLabel, trendReasonLabel, trendStatusLabel, volumeRows,
  weekReferenceRows,
} from '../utils/trainingInsights.js';
import { executionReasonLabel } from '../utils/trainingExecutionReasons.js';
import { formatDay } from '../utils/coachTriage.js';

const DISPLAY_LIMIT = 24;

const COPY = {
  es: {
    title: 'Análisis de entrenamiento',
    summaryTitle: 'Análisis de entrenamiento · resumen',
    source: (r) => `Calculado por el servidor al abrir esta vista · reglas ${r.rules} · clasificación ${r.cls} · catálogo ${r.cat}.`,
    loading: 'Cargando el análisis de entrenamiento…',
    retry: 'Reintentar',
    reload: 'Actualizar análisis',
    window: (w) => `Últimas ${w.weeks} semanas (desde el ${w.from}) · ${w.sessions} sesiones guardadas · ${w.noDetail} sin series registradas.`,
    noSessions: 'Sin sesiones guardadas en la ventana: no hay volumen ni tendencias que mostrar.',
    energyTitle: 'Objetivo y contexto energético',
    safeguardGoal: 'Salvaguarda conservadora activa: objetivo de pérdida de grasa.',
    safeguardPlan: 'Salvaguarda conservadora activa: el plan vigente está por debajo del mantenimiento estimado.',
    safeguardNote: 'No demuestra un déficit real: el consumo es desconocido. Solo informa; tú decides y nada cambia automáticamente.',
    weekTitle: 'Semana actual frente a las referencias',
    prevWeekTitle: 'Semana anterior frente a las referencias',
    weekOf: (d) => `Semana del ${d}`,
    weekHint: 'Cuenta solo series ejecutadas con RIR 0–4, atribuidas una vez al grupo principal de cada ejercicio. RIR 5, RIR > 5 y las series sin RIR se muestran aparte y no cuentan frente a MV/MEV/MRV.',
    noWeekRows: 'Ningún grupo con series en esa semana ni referencias configuradas.',
    group: 'Grupo', sets04: 'Series RIR 0–4', refs: 'MV / MEV / MRV', scope: 'Ámbito', status: 'Estado',
    incomplete: (n) => `${n} ${n === 1 ? 'serie' : 'series'} sin RIR: comparación incompleta.`,
    trendsTitle: 'Tendencias de rendimiento (e1RM estimado)',
    trendsHint: 'Solo se marca «tendencia de rendimiento a la baja» cuando las tres últimas apariciones comparables cumplen A > B > C. Describe registros; no es un diagnóstico.',
    noDeclining: 'Sin tendencias de rendimiento a la baja con datos comparables.',
    noTrends: 'Sin ejercicios del catálogo con apariciones en la ventana.',
    exercise: 'Ejercicio', values: (u) => `e1RM A → B → C (${u}; de la más antigua a la más reciente)`, reason: 'Motivo',
    occurrences: 'Apariciones', limitations: 'Limitaciones', observations: 'Apariciones usadas',
    notComparableObs: 'no comparable',
    set: (o) => `serie ${o.set_number} · ${o.reps} rep · RIR ${o.rir}`,
    painTitle: 'Dolor o molestia informados',
    painNotice: 'Revísalo con el atleta y adapta lo que haga falta. Genesis no diagnostica.',
    noPain: 'Sin dolor o molestia informados en la ventana.',
    recentPain: (n, d) => `${n} ${n === 1 ? 'sesión' : 'sesiones'} con dolor o molestia en los últimos ${d} días.`,
    substitutedBy: 'sustituido por',
    skipped: (n) => `${n} ${n === 1 ? 'serie omitida' : 'series omitidas'}`,
    athleteNote: 'Nota del atleta',
    notComparableTitle: 'Ejercicios no comparables',
    notComparableHint: 'Personalizados, heredados sin identificador fiable o sustitutos escritos a mano: no entran en las tendencias.',
    lastDate: 'Última fecha',
    noNotComparable: 'Todos los ejercicios de la ventana tienen un identificador del catálogo.',
    volumeTitle: 'Volumen por semana y grupo',
    patternsTitle: 'Series por patrón de movimiento',
    week: 'Semana (lunes)', rir5: 'RIR 5', rirGt5: 'RIR > 5', unrecorded: 'RIR no registrado', total: 'Series ejecutadas', pattern: 'Patrón',
    noRows: 'Sin series ejecutadas en la ventana.',
    showing: (n, t) => `Se muestran ${n} de ${t} filas. El Excel incluye todas.`,
    methodTitle: 'Cómo se calcula',
    method: (p) => [
      `e1RM = carga (kg) × (1 + repeticiones / 30) (Epley). Solo series ejecutadas con carga > 0, ${p.minReps}–${p.maxReps} repeticiones y RIR entero ${p.rirMin}–${p.rirMax}; en cada sesión se usa la serie de mayor e1RM (a igualdad, la de menor número). Redondeo a 0,1 kg.`,
      'Un dato ausente (sin carga, sin repeticiones o sin RIR) nunca cuenta como cero: esa serie queda fuera del cálculo.',
      'Un RIR mayor significa más repeticiones en reserva, es decir, menos cercanía al fallo; no es «más esfuerzo».',
      'Una sustitución interrumpe la comparación del ejercicio prescrito; también un cambio de equipo o de prescripción.',
      'Las libras se convierten con 0,45359237 kg/lb. Las semanas van de lunes a domingo en la zona horaria del atleta.',
      'No se verifican descanso, tempo, rango de movimiento, orden de los ejercicios ni técnica.',
    ],
    refTitle: 'Referencias de volumen (MV / MEV / MRV)',
    refHint: 'Series semanales con RIR 0–4 por grupo muscular. No hay valores por defecto: sin configuración se muestra «Sin referencia configurada».',
    refGroup: 'Grupo muscular', refScope: 'Ámbito',
    scopeAthlete: 'Este atleta', scopeDefault: 'General del coach (atletas sin referencia propia)',
    current: 'Vigente en este ámbito', none: 'Sin referencia en este ámbito', applies: 'Se aplica a este atleta',
    noneApplies: 'Sin referencia configurada',
    emptyHint: 'Deja vacío el valor que no quieras fijar. Debe cumplirse MV ≤ MEV ≤ MRV (enteros de 0 a 100).',
    save: 'Guardar referencia', clear: 'Quitar referencia', saving: 'Guardando…',
    applied: (rev) => `Referencia guardada (revisión ${rev}).`,
    cleared: (rev) => `Referencia quitada (revisión ${rev}).`,
    replayed: 'La referencia ya estaba guardada: se confirmó el envío anterior.',
    unchanged: 'Sin cambios: la referencia ya tenía esos valores.',
    conflict: (rev) => `Otra sesión cambió esta referencia (revisión ${rev}). Los datos se recargaron: revisa y vuelve a guardar.`,
    readOnly: 'Solo lectura: configurar referencias requiere ser el coach asignado con plan Coach Evolución o Élite.',
    configureInTraining: 'Las referencias se configuran en la pestaña Entreno.',
    openTraining: 'Configurar referencias en Entreno',
    openHistory: 'Ver detalle en Historial',
    table: 'Tabla de resultados',
  },
  en: {
    title: 'Training analysis',
    summaryTitle: 'Training analysis · summary',
    source: (r) => `Computed by the server when this view opens · rules ${r.rules} · classification ${r.cls} · catalog ${r.cat}.`,
    loading: 'Loading the training analysis…',
    retry: 'Retry',
    reload: 'Refresh analysis',
    window: (w) => `Last ${w.weeks} weeks (since ${w.from}) · ${w.sessions} saved sessions · ${w.noDetail} without recorded sets.`,
    noSessions: 'No saved sessions in the window: there is no volume or trend to show.',
    energyTitle: 'Goal and energy context',
    safeguardGoal: 'Conservative safeguard active: fat-loss goal.',
    safeguardPlan: 'Conservative safeguard active: the current plan is below the estimated maintenance.',
    safeguardNote: 'It does not prove an actual deficit: intake is unknown. It only informs; you decide and nothing changes automatically.',
    weekTitle: 'Current week against the references',
    prevWeekTitle: 'Previous week against the references',
    weekOf: (d) => `Week of ${d}`,
    weekHint: 'Counts only completed sets with RIR 0–4, attributed once to each exercise’s primary group. RIR 5, RIR > 5 and sets without RIR are shown separately and do not count against MV/MEV/MRV.',
    noWeekRows: 'No group with sets that week and no references configured.',
    group: 'Group', sets04: 'RIR 0–4 sets', refs: 'MV / MEV / MRV', scope: 'Scope', status: 'Status',
    incomplete: (n) => `${n} ${n === 1 ? 'set' : 'sets'} without RIR: incomplete comparison.`,
    trendsTitle: 'Performance trends (estimated e1RM)',
    trendsHint: 'A “downward performance trend” is flagged only when the last three comparable occurrences satisfy A > B > C. It describes records; it is not a diagnosis.',
    noDeclining: 'No downward performance trend with comparable data.',
    noTrends: 'No catalog exercise with occurrences in the window.',
    exercise: 'Exercise', values: (u) => `e1RM A → B → C (${u}; oldest to most recent)`, reason: 'Reason',
    occurrences: 'Occurrences', limitations: 'Limitations', observations: 'Occurrences used',
    notComparableObs: 'not comparable',
    set: (o) => `set ${o.set_number} · ${o.reps} reps · RIR ${o.rir}`,
    painTitle: 'Reported pain or discomfort',
    painNotice: 'Review it with the athlete and adapt as needed. Genesis does not diagnose.',
    noPain: 'No pain or discomfort reported in the window.',
    recentPain: (n, d) => `${n} ${n === 1 ? 'session' : 'sessions'} with pain or discomfort in the last ${d} days.`,
    substitutedBy: 'substituted by',
    skipped: (n) => `${n} ${n === 1 ? 'skipped set' : 'skipped sets'}`,
    athleteNote: 'Athlete note',
    notComparableTitle: 'Non-comparable exercises',
    notComparableHint: 'Custom, legacy without a reliable id, or hand-typed substitutes: they are not part of the trends.',
    lastDate: 'Last date',
    noNotComparable: 'Every exercise in the window has a catalog id.',
    volumeTitle: 'Volume by week and group',
    patternsTitle: 'Sets by movement pattern',
    week: 'Week (Monday)', rir5: 'RIR 5', rirGt5: 'RIR > 5', unrecorded: 'RIR not recorded', total: 'Completed sets', pattern: 'Pattern',
    noRows: 'No completed sets in the window.',
    showing: (n, t) => `Showing ${n} of ${t} rows. The Excel file includes all of them.`,
    methodTitle: 'How it is computed',
    method: (p) => [
      `e1RM = load (kg) × (1 + reps / 30) (Epley). Only completed sets with load > 0, ${p.minReps}–${p.maxReps} reps and a whole RIR of ${p.rirMin}–${p.rirMax}; each session uses its highest-e1RM set (on a tie, the lowest set number). Rounded to 0.1 kg.`,
      'A missing value (no load, reps or RIR) never counts as zero: that set is left out of the calculation.',
      'A higher RIR means more reps in reserve, that is, further from failure; it is not “more effort”.',
      'A substitution interrupts the comparison of the prescribed exercise; so does a change of equipment or prescription.',
      'Pounds are converted at 0.45359237 kg/lb. Weeks run Monday to Sunday in the athlete’s time zone.',
      'Rest, tempo, range of motion, exercise order and technique are not verified.',
    ],
    refTitle: 'Volume references (MV / MEV / MRV)',
    refHint: 'Weekly RIR 0–4 sets per muscle group. There are no defaults: without a configuration, “No reference configured” is shown.',
    refGroup: 'Muscle group', refScope: 'Scope',
    scopeAthlete: 'This athlete', scopeDefault: 'Coach default (athletes without their own reference)',
    current: 'Current in this scope', none: 'No reference in this scope', applies: 'Applies to this athlete',
    noneApplies: 'No reference configured',
    emptyHint: 'Leave empty any value you do not want to set. MV ≤ MEV ≤ MRV must hold (whole numbers from 0 to 100).',
    save: 'Save reference', clear: 'Remove reference', saving: 'Saving…',
    applied: (rev) => `Reference saved (revision ${rev}).`,
    cleared: (rev) => `Reference removed (revision ${rev}).`,
    replayed: 'The reference was already saved: the previous submission was confirmed.',
    unchanged: 'No changes: the reference already had those values.',
    conflict: (rev) => `Another session changed this reference (revision ${rev}). The data was reloaded: review it and save again.`,
    readOnly: 'Read only: setting references requires being the assigned coach on the Coach Evolución or Élite plan.',
    configureInTraining: 'References are configured in the Training tab.',
    openTraining: 'Configure references in Training',
    openHistory: 'See details in History',
    table: 'Results table',
  },
};

const copyFor = (locale) => COPY[locale === 'en' ? 'en' : 'es'];
const fmt = (value, locale, digits = 1) => (typeof value === 'number' && Number.isFinite(value)
  ? new Intl.NumberFormat(locale === 'en' ? 'en' : 'es', { maximumFractionDigits: digits }).format(value) : '—');
const day = (value, locale) => formatDay(value, locale) ?? '—';
const refText = (row) => [row?.mv, row?.mev, row?.mrv].map((value) => (value ?? '—')).join(' / ');

function Table({ headings, rows, label, testId }) {
  return (
    <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={label} data-testid={testId}>
      <table className="w-full text-left text-xs text-neutral-300">
        <thead className="border-b border-neutral-700 text-neutral-400">
          <tr>{headings.map((heading) => <th key={heading} scope="col" className="p-2">{heading}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(({ id, cells }) => (
            <tr key={id} className="border-b border-neutral-800">
              {cells.map((cell, index) => <td key={headings[index]} className="p-2 align-top">{cell ?? '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LoadState({ state, locale, testId }) {
  const t = copyFor(locale);
  if (state.status === 'loading') {
    return <p role="status" data-testid={`${testId}-loading`} className="flex items-center gap-2 text-xs text-neutral-400"><Loader2 size={14} className="animate-spin" aria-hidden="true" />{t.loading}</p>;
  }
  if (state.status === 'error') {
    return (
      <div role="alert" data-testid={`${testId}-error`} className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
        {trainingInsightsErrorMessage(state.error, locale)}{' '}
        <button type="button" onClick={state.reload} className="underline">{t.retry}</button>
      </div>
    );
  }
  return null;
}

function SourceLine({ data, locale }) {
  const t = copyFor(locale);
  const w = data.window ?? {};
  return (
    <div className="space-y-1 text-xs text-neutral-400">
      <p data-testid="insights-window">{t.window({ weeks: w.weeks ?? '—', from: day(w.from_week, locale), sessions: w.sessions ?? 0, noDetail: w.sessions_without_detail ?? 0 })}</p>
      <p>{t.source({ rules: data.rules_version, cls: data.classification_version, cat: data.catalog_version })}</p>
    </div>
  );
}

function EnergyContext({ energy, locale }) {
  const t = copyFor(locale);
  const summary = energySummary(energy, locale);
  const lines = summary.lines;
  return (
    <section className="rounded-xl border border-neutral-800 p-4" aria-label={t.energyTitle} data-testid="insights-energy">
      <h4 className="text-sm font-bold text-white">{t.energyTitle}</h4>
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {lines.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 border-b border-neutral-900 py-1"><dt className="text-neutral-400">{label}</dt><dd className="text-right text-neutral-100">{value}</dd></div>
        ))}
      </dl>
      {summary.safeguard && (
        <p data-testid="insights-safeguard" className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-100">
          {summary.safeguardReason === 'FAT_LOSS_GOAL' ? t.safeguardGoal : t.safeguardPlan} {t.safeguardNote}
        </p>
      )}
    </section>
  );
}

function WeekReferences({ data, current, locale }) {
  const t = copyFor(locale);
  const rows = weekReferenceRows(data, { current });
  const weekStart = current ? data.window?.current_week : rows[0]?.week_start;
  return (
    <section className="rounded-xl border border-neutral-800 p-4" data-testid={current ? 'insights-week-current' : 'insights-week-previous'}>
      <h4 className="text-sm font-bold text-white">{current ? t.weekTitle : t.prevWeekTitle}</h4>
      {weekStart && <p className="mt-1 text-xs text-neutral-400">{t.weekOf(day(weekStart, locale))}</p>}
      {current && <p className="mt-1 text-xs text-neutral-400">{t.weekHint}</p>}
      {rows.length === 0 ? <p className="mt-3 text-sm text-neutral-400">{t.noWeekRows}</p> : (
        <Table label={t.table} headings={[t.group, t.sets04, t.refs, t.scope, t.status]} rows={rows.map((row) => ({
          id: `${row.week_start}:${row.group}`,
          cells: [muscleGroupName(row.group, locale), row.rir_0_4, row.reference_id ? refText(row) : '—',
            referenceScopeLabel(row.reference_scope, locale) || '—',
            <span key="status" data-status={row.status} className={row.status === 'ABOVE_MRV' ? 'font-bold text-amber-200' : ''}>
              {referenceStatusLabel(row.status, locale)}{row.incomplete ? ` · ${t.incomplete(row.unrecorded)}` : ''}
            </span>],
        }))} />
      )}
    </section>
  );
}

function TrendItem({ trend, unit, locale }) {
  const t = copyFor(locale);
  const name = locale === 'en' ? trend.name_en || trend.name : trend.name;
  const values = (trend.values_kg ?? []).map((value) => fmt(e1rmIn(value, unit), locale)).join(' → ');
  return (
    <li className="border-b border-neutral-800 py-3" data-testid="insights-trend" data-status={trend.status}>
      <p className="text-sm font-bold text-white">{name} · <span className={trend.status === 'DECLINING' ? 'text-amber-200' : 'text-neutral-300'}>{trendStatusLabel(trend.status, locale)}</span></p>
      <p className="mt-1 text-xs text-neutral-300">{t.values(unit)}: {values}</p>
      <p className="mt-1 text-xs text-neutral-400">{t.occurrences}: {trend.occurrences}{trend.reason ? ` · ${t.reason}: ${trendReasonLabel(trend.reason, locale)}` : ''}</p>
      {(trend.observations ?? []).length > 0 && (
        <ul className="mt-1 text-xs text-neutral-400">
          {trend.observations.map((obs) => (
            <li key={`${obs.session_id}:${obs.role}`}>{day(obs.local_date, locale)} · {obs.observation
              ? `${fmt(e1rmIn(obs.observation.e1rm_kg, unit), locale)} ${unit} (${t.set(obs.observation)})`
              : `${t.notComparableObs}${obs.reason ? ` (${trendReasonLabel(obs.reason, locale)})` : ''}`}</li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[11px] text-neutral-500">{t.limitations}: {(trend.limitations ?? []).map((code) => limitationLabel(code, locale)).join(' · ')}</p>
    </li>
  );
}

function Trends({ data, unit, locale, onlyDeclining = false }) {
  const t = copyFor(locale);
  const trends = onlyDeclining ? decliningTrends(data) : (data.trends ?? []);
  return (
    <section className="rounded-xl border border-neutral-800 p-4" data-testid="insights-trends">
      <h4 className="text-sm font-bold text-white">{t.trendsTitle}</h4>
      <p className="mt-1 text-xs text-neutral-400">{t.trendsHint}</p>
      {trends.length === 0
        ? <p className="mt-3 text-sm text-neutral-400">{onlyDeclining || (data.trends ?? []).length ? t.noDeclining : t.noTrends}</p>
        : <ul className="mt-2">{trends.map((trend) => <TrendItem key={trend.identity} trend={trend} unit={unit} locale={locale} />)}</ul>}
    </section>
  );
}

function PainSignals({ signals, locale, summaryDays = null }) {
  const t = copyFor(locale);
  return (
    <section className="rounded-xl border border-neutral-800 p-4" data-testid="insights-pain">
      <h4 className="text-sm font-bold text-white">{t.painTitle}</h4>
      {signals.length === 0 ? <p className="mt-2 text-sm text-neutral-400">{t.noPain}</p> : (
        <>
          <p className="mt-1 text-xs text-amber-100">{t.painNotice}</p>
          {summaryDays !== null && <p className="mt-1 text-xs text-neutral-300">{t.recentPain(signals.length, summaryDays)}</p>}
          <ul className="mt-2 space-y-2 text-xs text-neutral-300">
            {signals.map((signal) => (
              <li key={signal.session_id} className="rounded-lg border border-neutral-800 p-2">
                <p className="font-bold text-neutral-100">{day(signal.local_date, locale)}</p>
                {(signal.items ?? []).map((item) => (
                  <p key={item.exercise_index}>{item.exercise ?? '—'} · {executionReasonLabel('PAIN_OR_DISCOMFORT', locale)}
                    {item.substitution ? ` · ${t.substitutedBy} ${item.substitution.executed_name ?? '—'}` : ''}
                    {item.omission ? ` · ${t.skipped(item.omission.skipped_sets ?? 0)}` : ''}
                    {(item.substitution?.note || item.omission?.note) ? ` · ${t.athleteNote}: ${item.substitution?.note || item.omission?.note}` : ''}</p>
                ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Collapsible({ title, children, testId }) {
  return (
    <details className="rounded-xl border border-neutral-800 p-4" data-testid={testId}>
      <summary className="cursor-pointer text-sm font-bold text-white">{title}</summary>
      {children}
    </details>
  );
}

function Limited({ rows, locale, render }) {
  const t = copyFor(locale);
  return (
    <>
      {render(rows.slice(0, DISPLAY_LIMIT))}
      {rows.length > DISPLAY_LIMIT && <p className="mt-2 text-xs text-neutral-400">{t.showing(DISPLAY_LIMIT, rows.length)}</p>}
    </>
  );
}

/** Formulario de referencias del coach (Evolución/Élite). Un reintento tras un fallo de red reutiliza el mismo request_id. */
function ReferenceEditor({ athleteId, data, service, onSaved, refreshing, locale }) {
  const t = copyFor(locale);
  const [group, setGroup] = useState(MUSCLE_GROUP_CODES[0]);
  const [scope, setScope] = useState('ATHLETE');
  const [form, setForm] = useState(() => {
    const ref = referenceForScope(data, MUSCLE_GROUP_CODES[0], 'ATHLETE').active;
    return { mv: ref?.mv ?? '', mev: ref?.mev ?? '', mrv: ref?.mrv ?? '' };
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const pending = useRef(null);
  const current = referenceForScope(data, group, scope);
  const effective = current.effective;
  // Mientras se recarga la lectura, la revisión visible puede estar desfasada: no se envía nada hasta tener la nueva.
  const locked = busy || refreshing;

  const select = (nextGroup, nextScope) => {
    const ref = referenceForScope(data, nextGroup, nextScope).active;
    setGroup(nextGroup);
    setScope(nextScope);
    setForm({ mv: ref?.mv ?? '', mev: ref?.mev ?? '', mrv: ref?.mrv ?? '' });
    setNotice(null);
  };

  async function submit(action) {
    setNotice(null);
    let values = {};
    if (action === 'SET_REFERENCE') {
      const parsed = parseReferenceForm(form);
      if (!parsed.ok) { setNotice({ kind: 'error', text: trainingInsightsErrorMessage(parsed.code, locale) }); return; }
      values = parsed.values;
    }
    const intent = JSON.stringify({ action, scope, group, values, expected: current.revision, athleteId });
    const requestId = pending.current?.intent === intent ? pending.current.id : newRequestId();
    pending.current = { intent, id: requestId };
    setBusy(true);
    try {
      const result = await service.saveReference({ action, requestId, scope, athleteId, muscleGroup: group, expectedRevision: current.revision, values });
      pending.current = null;
      if (result.status === 'CONFLICT') setNotice({ kind: 'error', text: t.conflict(result.current_revision) });
      else if (result.status === 'UNCHANGED') setNotice({ kind: 'info', text: t.unchanged });
      else setNotice({ kind: 'ok', text: result.replayed ? t.replayed
        : action === 'CLEAR_REFERENCE' ? t.cleared(result.reference?.revision) : t.applied(result.reference?.revision) });
      if (result.status !== 'UNCHANGED') onSaved();
    } catch (error) {
      const mapped = toTrainingInsightsError(error);
      if (!mapped.retryable) pending.current = null;
      setNotice({ kind: 'error', text: trainingInsightsErrorMessage(mapped, locale) });
    } finally {
      setBusy(false);
    }
  }

  const field = (key, label) => (
    <label className="text-xs text-neutral-400">{label}
      <input inputMode="numeric" value={form[key]} onChange={(event) => setForm((prev) => ({ ...prev, [key]: event.target.value }))}
        aria-label={`${label} · ${muscleGroupName(group, locale)}`} className="genesis-workflow-input" maxLength={3} disabled={locked} />
    </label>
  );

  return (
    <section className="rounded-xl border border-cyan-900/50 p-4" data-testid="reference-editor" aria-busy={locked}>
      <h4 className="text-sm font-bold text-white">{t.refTitle}</h4>
      <p className="mt-1 text-xs text-neutral-400">{t.refHint}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-neutral-400">{t.refGroup}
          <select value={group} onChange={(event) => select(event.target.value, scope)} className="genesis-workflow-input" disabled={locked} data-testid="reference-group">
            {MUSCLE_GROUP_CODES.map((code) => <option key={code} value={code}>{muscleGroupName(code, locale)}</option>)}
          </select>
        </label>
        <label className="text-xs text-neutral-400">{t.refScope}
          <select value={scope} onChange={(event) => select(group, event.target.value)} className="genesis-workflow-input" disabled={locked} data-testid="reference-scope">
            <option value="ATHLETE">{t.scopeAthlete}</option>
            <option value="COACH_DEFAULT">{t.scopeDefault}</option>
          </select>
        </label>
      </div>
      <p className="mt-2 text-xs text-neutral-300" data-testid="reference-current">{current.active ? `${t.current}: ${refText(current.active)}` : t.none}
        {' · '}{effective ? `${t.applies}: ${refText(effective)} (${referenceScopeLabel(effective.scope, locale)})` : t.noneApplies}</p>
      <div className="mt-3 grid grid-cols-3 gap-3">{field('mv', 'MV')}{field('mev', 'MEV')}{field('mrv', 'MRV')}</div>
      <p className="mt-2 text-[11px] text-neutral-500">{t.emptyHint}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => submit('SET_REFERENCE')} disabled={locked} className="genesis-workflow-primary text-xs" data-testid="reference-save">
          {busy ? t.saving : t.save}</button>
        {current.active && <button type="button" onClick={() => submit('CLEAR_REFERENCE')} disabled={locked} className="genesis-workflow-secondary text-xs" data-testid="reference-clear">{t.clear}</button>}
      </div>
      <div role="status" aria-live="polite" data-testid="reference-notice">
        {notice && <p className={`mt-2 text-xs ${notice.kind === 'error' ? 'text-red-300' : notice.kind === 'ok' ? 'text-emerald-300' : 'text-neutral-300'}`}>{notice.text}</p>}
      </div>
    </section>
  );
}

/** Detalle completo para Historial. Recibe la lectura ya cargada (la misma que usan las exportaciones). */
export function TrainingInsightsHistory({ insights, unit = 'kg', onOpenTraining = null }) {
  const { locale } = useLocale();
  const t = copyFor(locale);
  const data = insights.data;
  const p = data?.params?.e1rm ?? {};
  return (
    <section className="space-y-3" aria-label={t.title} data-testid="insights-history">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-white">{t.title}</h3>
        {insights.status !== 'loading' && <button type="button" onClick={insights.reload} disabled={insights.refreshing} className="inline-flex items-center gap-1 text-xs text-cyan-300 underline disabled:opacity-45"><RefreshCw size={12} aria-hidden="true" className={insights.refreshing ? 'animate-spin' : ''} />{t.reload}</button>}
      </div>
      <LoadState state={insights} locale={locale} testId="insights-history" />
      {insights.status === 'ready' && data && (
        <>
          <SourceLine data={data} locale={locale} />
          {(data.window?.sessions ?? 0) === 0 && <p className="text-sm text-neutral-400" data-testid="insights-empty">{t.noSessions}</p>}
          <EnergyContext energy={data.energy} locale={locale} />
          <WeekReferences data={data} current locale={locale} />
          <WeekReferences data={data} current={false} locale={locale} />
          <p className="text-xs text-neutral-400">{data.can_edit_references ? t.configureInTraining : t.readOnly}{' '}
            {data.can_edit_references && onOpenTraining && <button type="button" onClick={onOpenTraining} className="underline text-cyan-300">{t.openTraining}</button>}</p>
          <Trends data={data} unit={unit} locale={locale} />
          <PainSignals signals={data.pain_signals ?? []} locale={locale} />
          <section className="rounded-xl border border-neutral-800 p-4" data-testid="insights-not-comparable">
            <h4 className="text-sm font-bold text-white">{t.notComparableTitle}</h4>
            <p className="mt-1 text-xs text-neutral-400">{t.notComparableHint}</p>
            {(data.not_comparable ?? []).length === 0 ? <p className="mt-2 text-sm text-neutral-400">{t.noNotComparable}</p> : (
              <Table label={t.table} headings={[t.exercise, t.reason, t.occurrences, t.lastDate]} rows={data.not_comparable.map((row) => ({
                id: `${row.reason}:${row.name}`, cells: [row.name || '—', notComparableLabel(row.reason, locale), row.occurrences, day(row.last_date, locale)],
              }))} />
            )}
          </section>
          <Collapsible title={t.volumeTitle} testId="insights-volume">
            <p className="mt-2 text-xs text-neutral-400">{t.weekHint}</p>
            {volumeRows(data).length === 0 ? <p className="mt-2 text-sm text-neutral-400">{t.noRows}</p> : (
              <Limited rows={volumeRows(data)} locale={locale} render={(rows) => (
                <Table label={t.table} headings={[t.week, t.group, 'RIR 0–4', t.rir5, t.rirGt5, t.unrecorded, t.total]} rows={rows.map((row) => ({
                  id: `${row.week_start}:${row.group}`, cells: [day(row.week_start, locale), muscleGroupName(row.group, locale), row.rir_0_4, row.rir_5, row.rir_gt_5, row.unrecorded, row.total],
                }))} />
              )} />
            )}
          </Collapsible>
          <Collapsible title={t.patternsTitle} testId="insights-patterns">
            {(data.patterns ?? []).length === 0 ? <p className="mt-2 text-sm text-neutral-400">{t.noRows}</p> : (
              <Table label={t.table} headings={[t.pattern, 'RIR 0–4', t.rir5, t.rirGt5, t.unrecorded, t.total]} rows={data.patterns.map((row) => ({
                id: row.pattern, cells: [patternName(row.pattern, locale), row.rir_0_4, row.rir_5, row.rir_gt_5, row.unrecorded, row.total],
              }))} />
            )}
          </Collapsible>
          <Collapsible title={t.methodTitle} testId="insights-method">
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-neutral-300">
              {t.method({ minReps: p.min_reps ?? '—', maxReps: p.max_reps ?? '—', rirMin: p.rir_min ?? '—', rirMax: p.rir_max ?? '—' }).map((line) => <li key={line}>{line}</li>)}
            </ul>
          </Collapsible>
        </>
      )}
    </section>
  );
}

/** Resumen para Entreno: semana actual, tendencias a la baja, dolor reciente, editor de referencias y enlace a Historial. */
export function TrainingInsightsSummary({ athleteId, unit = 'kg', onOpenHistory, client = supabase }) {
  const { locale } = useLocale();
  const t = copyFor(locale);
  const insights = useTrainingInsights(athleteId, client);
  const data = insights.data;
  const days = Number(data?.params?.pain_card_days) || null;
  return (
    <section className="bg-[#111] border border-neutral-800 p-6 rounded-3xl max-w-4xl mx-auto space-y-3" aria-label={t.summaryTitle} data-testid="insights-summary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-black uppercase text-neutral-400">{t.summaryTitle}</h2>
        <div className="flex flex-wrap gap-2">
          {insights.status !== 'loading' && <button type="button" onClick={insights.reload} disabled={insights.refreshing} className="genesis-workflow-secondary inline-flex items-center gap-1 text-xs disabled:opacity-45"><RefreshCw size={12} aria-hidden="true" className={insights.refreshing ? 'animate-spin' : ''} />{t.reload}</button>}
          {onOpenHistory && <button type="button" onClick={onOpenHistory} className="genesis-workflow-secondary text-xs" data-testid="insights-open-history">{t.openHistory}</button>}
        </div>
      </div>
      <LoadState state={insights} locale={locale} testId="insights-summary" />
      {insights.status === 'ready' && data && (
        <>
          <SourceLine data={data} locale={locale} />
          <EnergyContext energy={data.energy} locale={locale} />
          <WeekReferences data={data} current locale={locale} />
          <Trends data={data} unit={unit} locale={locale} onlyDeclining />
          <PainSignals signals={recentPainSignals(data)} locale={locale} summaryDays={days} />
          {data.can_edit_references
            ? <ReferenceEditor key={athleteId} athleteId={athleteId} data={data} service={insights.service} onSaved={insights.reload} refreshing={insights.refreshing} locale={locale} />
            : <p className="text-xs text-neutral-400" data-testid="reference-read-only">{t.readOnly}</p>}
        </>
      )}
    </section>
  );
}
