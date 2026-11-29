import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowLeft, Dumbbell, HeartPulse, Utensils } from 'lucide-react';
import GenesisAppShell from '../components/layout/GenesisAppShell';
import { GenesisSurface } from '../components/ui/GenesisUi';
import { supabase } from '../supabaseClient';
import { listTrainingHistory } from '../services/trainingHistoryService';
import { readAthleteMonitoring } from '../services/athleteMonitoringService';
import { useWomensPerformance, womensPerformanceRequest, WOMENS_FOCUS } from '../services/womensPerformanceService';
import { summarizeNutrition } from '../utils/athleteHistoryAnalytics';
import { analyzeWomensPerformance } from '../utils/womensPerformanceInsights';
import { buildWomensPerformanceGuidance } from '../utils/womensPerformanceGuidance';

const symptoms = { CRAMPS: 'Cólicos', HEADACHE: 'Dolor de cabeza', BLOATING: 'Hinchazón', FATIGUE: 'Fatiga' };
const inputClass = 'mt-1 block w-full rounded-xl border genesis-brand-border bg-[var(--genesis-surface)] p-3 text-white';
const buttonClass = 'rounded-xl genesis-brand-button px-4 py-2.5 font-semibold disabled:opacity-50';
const todayKey = () => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const empty = { period_start: false, energy: '', recovery: '', symptoms: [] };

function DailyContext({ athleteId, coachId, day, apps }) {
  const { locale } = useLocale();
  const [context, setContext] = useState(null);
  useEffect(() => {
    let active = true;
    async function read() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user.id) return;
      const [training, monitoring] = await Promise.allSettled([
        coachId ? listTrainingHistory({ athleteId, coachId, includePastPrograms: true, limit: 50 }) : [],
        readAthleteMonitoring({ athleteId, userId: session.user.id, limit: 90 }),
      ]);
      if (!active) return;
      const manual = monitoring.status === 'fulfilled' ? monitoring.value.manual : null;
      const wearable = monitoring.status === 'fulfilled' ? monitoring.value.wearable : null;
      setContext({
        athleteId,
        sessions: training.status === 'fulfilled' ? training.value : null,
        nutrition: manual && !manual.error ? summarizeNutrition(manual.data || []) : null,
        manual: manual && !manual.error ? (manual.data || []).filter((row) => row.habits_data?.source === 'MANUAL_DISCIPLINE') : null,
        wearable: wearable && !wearable.error ? wearable.data || [] : null,
      });
    }
    void read();
    return () => { active = false; };
  }, [athleteId, coachId]);

  const state = context?.athleteId === athleteId ? context : null;
  const sessions = state?.sessions?.filter((session) => session.local_date === day).length;
  const nutrition = state?.nutrition?.find((entry) => entry.date === day);
  const manualSleep = state?.manual?.find((entry) => entry.log_date === day)?.habits_data?.metrics?.sleep;
  const wearableSleep = state?.wearable?.find((entry) => entry.date === day)?.sleep_hours;
  const modules = [
    [apps?.trainerPro, Dumbbell, 'Entrenamiento', '/client/entrenamiento', state?.sessions === null ? 'Historial no disponible.' : sessions ? `${sessions} sesiones registradas.` : 'Sin sesiones en los registros cargados.'],
    [apps?.architect, Utensils, 'Nutrición', '/client/arquitecto', state?.nutrition === null ? 'Registro no disponible.' : nutrition ? `${nutrition.yes} de ${nutrition.slots} comidas declaradas como cumplidas.` : 'Sin registro de comidas para este día.'],
    [apps?.discipline, Activity, 'Disciplina', '/client/disciplina', state?.manual === null || state?.wearable === null
      ? 'Una fuente de recuperación no está disponible.'
      : `Sueño declarado: ${manualSleep === null || manualSleep === undefined || manualSleep === '' ? '—' : manualSleep + ' h'} · Telemetría: ${wearableSleep == null ? '—' : wearableSleep + ' h'}`],
  ];

  return (
    <GenesisSurface className="space-y-4 p-5">
      <div>
        <h2 className="text-lg font-bold text-white">{uiText("Tu actividad del ", locale)}{day}</h2>
        <p className="text-sm text-neutral-300">{uiText("Sesiones y registros de las otras apps, reunidos por fecha.", locale)}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {modules.filter(([allowed]) => allowed).map(([, Icon, label, path, summary]) => (
          <Link key={path} to={path} className="rounded-xl border genesis-brand-border p-4 text-neutral-200 transition hover:border-[var(--genesis-accent)]">
            <Icon size={19} className="mb-2 genesis-brand-text" aria-hidden="true" />
            <span className="block font-bold">{uiText(label, locale)}</span>
            <span className="mt-1 block text-xs text-neutral-300">{state ? summary : uiText("Cargando registros…", locale)}</span>
          </Link>
        ))}
      </div>
    </GenesisSurface>
  );
}

export default function WomensPerformance({ apps }) {
  const { locale } = useLocale();
  const { data, failed, loading, refresh } = useWomensPerformance();
  const [day, setDay] = useState(todayKey);
  const [draft, setDraft] = useState(null);
  const [focus, setFocus] = useState('TRAINING');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [shareSummary, setShareSummary] = useState(true);

  const record = data?.checkins?.find((checkin) => checkin.day === day);
  const insight = analyzeWomensPerformance(data?.checkins);
  const guidance = ['TRAINING', 'NUTRITION', 'RECOVERY'].map((item) => buildWomensPerformanceGuidance(insight, item));
  const form = draft?.day === day ? draft.value : record ?? empty;
  const change = (field, value) => setDraft({ day, value: { ...form, [field]: value } });

  async function save(operation, args, success) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await womensPerformanceRequest(operation, args);
      setMessage({ text: success });
      refresh();
    } catch {
      setMessage({ error: true, text: 'No se pudo guardar el cambio. Revisa los campos e inténtalo de nuevo.' });
    } finally {
      setBusy(false);
    }
  }

  const saveCheckin = (event) => {
    event.preventDefault();
    if (!form.period_start && !form.energy && !form.recovery && !form.symptoms.length) {
      setMessage({ error: true, text: 'Añade al menos una observación para guardar.' });
      return;
    }
    void save('checkin', {
      p_day: day, p_period_start: form.period_start, p_energy: form.energy ? Number(form.energy) : null,
      p_recovery: form.recovery ? Number(form.recovery) : null, p_symptoms: form.symptoms,
    }, 'Registro guardado.');
  };

  return (
    <GenesisAppShell title={uiText("Women’s Performance", locale)} contextLabel={uiText("Registro privado", locale)} eyebrow={uiText("Tu evolución", locale)}
      description={uiText("Registra cómo te sientes y revisa tus observaciones junto a tu actividad.", locale)}
      actions={<Link to="/client" className="genesis-control inline-flex items-center gap-2 px-3 py-2 text-white"><ArrowLeft size={16} aria-hidden="true" />{uiText(" Mi panel", locale)}</Link>}>
      <div className="mx-auto max-w-4xl space-y-5">
        {loading && !busy && <p role="status" className="text-neutral-300">{uiText("Cargando tu registro…", locale)}</p>}
        {failed && <p role="alert" className="text-rose-200">{uiText("No se pudo cargar el registro. ", locale)}<button type="button" onClick={refresh} className="underline">{uiText("Reintentar", locale)}</button></p>}
        {!loading && !failed && !data?.available && <p className="text-neutral-300">{uiText("Women’s Performance no está disponible para tu perfil actual.", locale)}</p>}
        {data?.available && (
          <>
            <GenesisSurface className="p-5 sm:p-6">
              <div className="mb-4 flex gap-3">
                <HeartPulse size={23} className="mt-1 genesis-brand-text" aria-hidden="true" />
                <div>
                  <h2 className="text-lg font-bold text-white">{uiText("Registro personal", locale)}</h2>
                  <p className="text-sm text-neutral-300">{uiText("El inicio del período, los síntomas y tus valoraciones quedan en tu cuenta.", locale)}</p>
                </div>
              </div>
              <form onSubmit={saveCheckin} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <label className="text-sm text-neutral-200">{uiText("Fecha", locale)}<input type="date" className={inputClass} value={day} max={todayKey()} min="1900-01-01" required
                      onChange={(event) => { setDay(event.target.value); setDraft(null); }} />
                  </label>
                  {[['energy', uiText("Energía percibida", locale)], ['recovery', uiText("Recuperación percibida", locale)]].map(([field, label]) => (
                    <label key={field} className="text-sm text-neutral-200">{uiText(label, locale)}
                      <select className={inputClass} value={form[field] ?? ''} onChange={(event) => change(field, event.target.value)}>
                        <option value="">{uiText("Sin registrar", locale)}</option>
                        {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}{value === 1 ? uiText(" · Muy baja", locale) : value === 5 ? uiText(" · Muy alta", locale) : ''}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-sm text-neutral-100">
                  <input type="checkbox" checked={form.period_start} onChange={(event) => change('period_start', event.target.checked)} />{uiText("Mi período empezó en esta fecha", locale)}</label>
                <fieldset>
                  <legend className="text-sm font-semibold text-white">{uiText("Síntomas observados", locale)}</legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {Object.entries(symptoms).map(([id, label]) => (
                      <label key={id} className="flex items-center gap-2 rounded-lg border genesis-brand-border px-3 py-2 text-sm text-neutral-200">
                        <input type="checkbox" checked={form.symptoms.includes(id)}
                          onChange={(event) => change('symptoms', event.target.checked ? [...form.symptoms, id] : form.symptoms.filter((value) => value !== id))} />
                        {uiText(label, locale)}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <button type="submit" disabled={busy || !day} className={buttonClass}>{record ? uiText("Actualizar registro", locale) : uiText("Guardar registro", locale)}</button>
              </form>
            </GenesisSurface>

            {day && <DailyContext athleteId={data.athleteId} coachId={data.coachId} day={day} apps={apps} />}

            <GenesisSurface className="space-y-4 p-5">
              <div>
                <h2 className="text-lg font-bold text-white">{uiText("Análisis personalizado", locale)}</h2>
                <p className="text-sm text-neutral-300">{uiText("Se basa en tus propios registros. No diagnostica ni prescribe cambios por una fase estimada.", locale)}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl genesis-brand-tint p-3"><span className="block text-xs text-neutral-300">{uiText("Energía · 28 días", locale)}</span><strong>{insight.averageEnergy ?? '—'}{insight.averageEnergy !== null ? '/5' : ''}</strong></div>
                <div className="rounded-xl genesis-brand-tint p-3"><span className="block text-xs text-neutral-300">{uiText("Recuperación · 28 días", locale)}</span><strong>{insight.averageRecovery ?? '—'}{insight.averageRecovery !== null ? '/5' : ''}</strong></div>
                <div className="rounded-xl genesis-brand-tint p-3"><span className="block text-xs text-neutral-300">{uiText("Días con síntomas", locale)}</span><strong>{insight.symptomDays}/{insight.observedDays}</strong></div>
                <div className="rounded-xl genesis-brand-tint p-3"><span className="block text-xs text-neutral-300">{uiText("Día desde el último inicio", locale)}</span><strong>{insight.cycleDay ?? '—'}</strong></div>
              </div>
              <ul className="space-y-2 text-sm text-neutral-200">
                {insight.signals.map((signal) => <li key={signal} className="rounded-xl border genesis-brand-border p-3">{uiText(signal, locale)}</li>)}
              </ul>
              <p className="text-xs text-neutral-400">{uiText("La ventana del ciclo es orientativa y solo aparece con datos suficientes. El entrenamiento y la nutrición se ajustan por respuesta individual, no por calendario únicamente.", locale)}</p>
              <div className="grid gap-3 md:grid-cols-3">
                {guidance.map((item) => (
                  <article key={item.focus} className="rounded-xl border genesis-brand-border p-4">
                    <p className="text-xs font-bold uppercase tracking-wide genesis-brand-text">{uiText(WOMENS_FOCUS[item.focus], locale)}</p>
                    <h3 className="mt-2 font-bold text-white">{uiText(item.title, locale)}</h3>
                    <p className="mt-1 text-sm text-neutral-300">{uiText(item.summary, locale)}</p>
                    <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-neutral-300">
                      {item.actions.map((action) => <li key={action}>{uiText(action, locale)}</li>)}
                    </ul>
                  </article>
                ))}
              </div>
              <p className="text-xs text-neutral-400">{uiText("Estas sugerencias son editables y orientativas. Nunca sustituyen el criterio del coach ni modifican planes aprobados.", locale)}</p>
            </GenesisSurface>

            <GenesisSurface className="space-y-3 p-5">
              <h2 className="text-lg font-bold text-white">{uiText("Consultar a mi entrenador", locale)}</h2>
              <p className="text-sm text-neutral-300">{uiText("Si eliges compartir, tu entrenador asignado verá el tema de consulta y podrá responder. Tu registro personal permanece privado. Puedes retirar el acceso desde aquí.", locale)}</p>
              {data.share ? (
                <>
                  <p className="text-sm text-neutral-200">{uiText("Tema compartido: ", locale)}<strong>{uiText(WOMENS_FOCUS[data.share.focus], locale)}</strong></p>
                  {data.share.response && <p className="break-words rounded-xl genesis-brand-tint p-3 text-sm text-white">{data.share.response}</p>}
                  <button type="button" disabled={busy} onClick={() => save('share', { p_focus: null }, 'Acceso retirado.')}
                    className="rounded-lg border genesis-brand-border px-4 py-2 text-sm genesis-brand-text">{uiText("Retirar acceso", locale)}</button>
                </>
              ) : data.coachId ? (
                <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void save('share', { p_focus: focus, p_share_summary: shareSummary }, 'Tema compartido.'); }}>
                  <label className="text-sm text-neutral-200">{uiText("Tema de consulta", locale)}<select className={inputClass} value={focus} onChange={(event) => setFocus(event.target.value)}>
                      {Object.entries(WOMENS_FOCUS).map(([value, label]) => <option key={value} value={value}>{uiText(label, locale)}</option>)}
                    </select>
                  </label>
                  <label className="flex max-w-md items-start gap-2 rounded-xl border genesis-brand-border p-3 text-sm text-neutral-200">
                    <input type="checkbox" className="mt-1" checked={shareSummary} onChange={(event) => setShareSummary(event.target.checked)} />
                    {uiText("Compartir también un resumen de tendencias. El entrenador no verá fechas ni registros diarios.", locale)}
                  </label>
                  <button type="submit" disabled={busy} className={buttonClass}>{uiText("Compartir tema", locale)}</button>
                </form>
              ) : <p className="text-sm text-neutral-400">{uiText("Aún no tienes un entrenador asignado.", locale)}</p>}
            </GenesisSurface>

            <GenesisSurface className="space-y-3 p-5">
              <h2 className="text-lg font-bold text-white">{uiText("Historial privado", locale)}</h2>
              {data.legacyPeriodStart && <p className="text-sm text-neutral-300">{uiText("Inicio guardado en el registro anterior: ", locale)}{data.legacyPeriodStart}</p>}
              {data.checkins.length ? (
                <ul className="divide-y divide-[var(--genesis-border)]">
                  {data.checkins.map((entry) => (
                    <li key={entry.day} className="py-3">
                      <button type="button" className="font-semibold genesis-brand-text hover:underline"
                        onClick={() => { setDay(entry.day); setDraft(null); }}>{entry.day}</button>
                      <p className="mt-1 text-sm text-neutral-300">{[
                        entry.period_start ? uiText("Inicio del período", locale) : null,
                        entry.energy != null ? [uiText("Energía ", locale), (entry.energy), "/5"].join('') : null,
                        entry.recovery != null ? [uiText("Recuperación ", locale), (entry.recovery), "/5"].join('') : null,
                        ...entry.symptoms.map((id) => uiText(symptoms[id],locale)),
                      ].filter(Boolean).join(' · ')}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-neutral-300">{uiText("Todavía no hay registros nuevos.", locale)}</p>}
            </GenesisSurface>
          </>
        )}
        {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'text-rose-200' : 'genesis-brand-text'}>{uiText(message.text, locale)}</p>}
      </div>
    </GenesisAppShell>
  );
}
