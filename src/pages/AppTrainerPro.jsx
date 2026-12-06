import { COACH_EXERCISE_CATALOG, MUSCLE_GROUPS, exerciseDisplayName, groupLabel } from '../data/coachExerciseCatalog';
import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { trainerExerciseLabel, trainerSetLabel } from '../utils/trainerProLabels.js';
import GenesisLoading from '../components/GenesisLoading';
import { WomensPerformanceContext } from '../components/WomensPerformanceContext';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useTheme } from '../contexts/ThemeContext';
import {
  completeTrainingSession
} from '../services/trainingExecutionService';
import {
  listTrainingHistory
} from '../services/trainingHistoryService';
import {
  buildHistoricalProgressionRecommendations,
  generateWeeklyRoutine
} from '../utils/TrainerProEngine';
import {
  buildWorkoutPerformanceData,
  skipRemainingSets,
  substitutionKey,
  summarizeExecution,
  executionKey
} from '../utils/workoutPerformanceData';
import { isTrainerProV2WriteEnabled } from '../utils/trainerProFlags';
import { EXECUTION_NOTE_MAX, EXECUTION_REASONS, F5_CONTRACT_REVISION } from '../utils/trainingExecutionReasons';
import {
  ArrowLeft,
  Dumbbell,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Clock,
  AlertCircle,
  Send,
  MessageSquareQuote
} from 'lucide-react';

// Compuerta de compilación (VITE_TRAINER_PRO_V2_WRITE, apagada por defecto). Apagada: se guarda en el formato 1 y solo se
// ofrecen acciones que ese formato puede guardar. Encendida: omisiones, sustituciones y formato 2. No hay reintento
// automático en el formato 1 si el servidor rechaza un payload v2: perdería el significado de lo que registró el atleta.
const V2_WRITE = isTrainerProV2WriteEnabled();
const SET_GRID = V2_WRITE
  ? 'grid-cols-[36px_1fr_1fr_1fr_64px]'
  : 'grid-cols-[36px_1fr_1fr_1fr]';
// F5 (con la compuerta encendida): el ejercicio ejecutado puede elegirse del catálogo versionado (comparable en tendencias)
// o escribirse a mano (se guarda, pero no se compara). Motivo obligatorio al sustituir u omitir.
const CATALOG_BY_GROUP = MUSCLE_GROUPS.map((group) => ({
  id: group.id,
  entries: COACH_EXERCISE_CATALOG
    .filter((entry) => entry.muscle === group.id)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}));
const EMPTY_SUBSTITUTION = Object.freeze({ name: '', catalogId: '', reason: '', note: '' });
const catalogEntryName = (entry, locale) => (locale === 'en' && entry.nameEn ? entry.nameEn : entry.name);
const REASON_SELECT = 'w-full h-10 min-w-0 rounded-xl bg-black border border-neutral-800 px-3 text-[11px] font-bold text-white outline-none focus:border-neutral-600';

function PainNotice({ locale }) {
  return (
    <p role="note" className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-[9px] font-mono text-red-200">
      {uiText("Si sientes dolor, no continúes con ese ejercicio y avisa a tu coach. Genesis no diagnostica: tu coach revisará lo que registraste.", locale)}
    </p>
  );
}

export default function AppTrainerPro() {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const { theme } = useTheme();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [completingTraining, setCompletingTraining] = useState(false);
  const [athlete, setAthlete] = useState(null);

  const [environment, setEnvironment] = useState('GYM');
  const [activeDay, setActiveDay] = useState(1);
  const [routineStatus, setRoutineStatus] = useState('NEW');
  const [weightUnit, setWeightUnit] = useState('LB');
  const [executionData, setExecutionData] = useState({});
  // «Hice otro ejercicio»: nombre ejecutado por ejercicio prescrito (clave día:índice). Indefinido = sin sustitución.
  const [substitutionData, setSubstitutionData] = useState({});
  // F5: motivo y nota de las series omitidas por ejercicio (clave día:índice). Solo viaja si hay series omitidas.
  const [omissionData, setOmissionData] = useState({});
  const [trainingHistory, setTrainingHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);

  useEffect(() => {
    let isActive = true;

    const loadAthleteData = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();

        if (!session) {
          navigate('/');
          return;
        }

        const { data, error } = await supabase
          .from('athletes_profile')
          .select('*')
          .eq('user_id', session.user.id)
          .single();

        if (error) throw error;
        if (!isActive) return;

        setAthlete(data);

        if (
          data.training_location
            ?.toLowerCase()
            .includes('casa')
        ) {
          setEnvironment('HOME');
        }

        if (data.routine_status) {
          setRoutineStatus(data.routine_status);
        }

      } catch (error) {
        if (isActive) {
          console.error(
            'Error cargando Trainer Pro:',
            error
          );
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void loadAthleteData();

    return () => {
      isActive = false;
    };
  }, [navigate]);

  useEffect(() => {
    let isActive = true;

    const athleteId = athlete?.id;

    if (
      !athleteId ||
      routineStatus !== 'APPROVED'
    ) {
      return undefined;
    }

    const loadTrainingHistory = async () => {
      try {
        setHistoryLoading(true);

        const history =
          await listTrainingHistory({
            athleteId,
            coachId: athlete?.coach_id
          });

        if (isActive) {
          setTrainingHistory(history);
          setHistoryError(false);
        }
      } catch (error) {
        if (isActive) {
          setTrainingHistory([]);
          setHistoryError(true);
        }

        console.error(
          'Genesis Trainer Pro history:',
          error
        );
      } finally {
        if (isActive) {
          setHistoryLoading(false);
        }
      }
    };

    void loadTrainingHistory();

    return () => {
      isActive = false;
    };
  }, [athlete?.id, athlete?.coach_id, routineStatus, historyRevision]);

  const isElite = athlete?.b2c_plan?.toUpperCase() === 'ELITE';

  // 🔑 CRÍTICO: Si el status NO es NEW, leemos de la Base de Datos.
  const displayRoutine = (routineStatus !== 'NEW' && athlete?.training_plan)
    ? athlete.training_plan
    : generateWeeklyRoutine({ environment, isElite });

  const currentDayRoutine = displayRoutine.find(d => d.day === activeDay) || displayRoutine[0];

  const historicalRecommendations =
    routineStatus === 'APPROVED' &&
    currentDayRoutine
      ? buildHistoricalProgressionRecommendations({
          routineDay: activeDay,
          exercises: currentDayRoutine.exercises,
          history: trainingHistory,
          weightUnit
        })
      : [];

  const handleExecutionFieldChange = ({
    routineDay,
    exerciseIndex,
    setNumber,
    field,
    value
  }) => {
    const key =
      executionKey(
        routineDay,
        exerciseIndex,
        setNumber
      );

    setExecutionData((current) => ({
      ...current,

      [key]: {
        ...(current[key] || {}),
        [field]: value
      }
    }));
  };
  // Omitir / deshacer una serie. Una serie omitida no conserva valores y no se puede editar hasta deshacerla.
  const handleToggleSkipSet = ({ routineDay, exerciseIndex, setNumber }) => {
    const key = executionKey(routineDay, exerciseIndex, setNumber);

    setExecutionData((current) => {
      const existing = current[key] || {};

      return {
        ...current,
        [key]: existing.skipped === true
          ? { weight: '', reps: '', rir: '', skipped: false }
          : { weight: '', reps: '', rir: '', skipped: true }
      };
    });
  };

  // «Omitir series restantes»: marca como omitidas las series sin ningún dato y conserva las ya completadas.
  const handleSkipRemaining = ({ routineDay, exerciseIndex, prescribedSets }) => {
    setExecutionData((current) =>
      skipRemainingSets({
        routineDay,
        exerciseIndex,
        prescribedSets,
        executionData: current
      })
    );
  };

  const handleSubstitutionChange = ({ routineDay, exerciseIndex, value }) => {
    const key = substitutionKey(routineDay, exerciseIndex);

    setSubstitutionData((current) => {
      if (value === undefined) {
        const rest = { ...current };
        delete rest[key];
        return rest;
      }

      return { ...current, [key]: value };
    });
  };

  // F5: cambia un campo de la sustitución (nombre, ejercicio del catálogo, motivo o nota) sin perder los demás.
  const handleSubstitutionPatch = ({ routineDay, exerciseIndex, patch }) => {
    const key = substitutionKey(routineDay, exerciseIndex);

    setSubstitutionData((current) => ({
      ...current,
      [key]: { ...EMPTY_SUBSTITUTION, ...(current[key] || {}), ...patch }
    }));
  };

  const handleOmissionPatch = ({ routineDay, exerciseIndex, patch }) => {
    const key = substitutionKey(routineDay, exerciseIndex);

    setOmissionData((current) => ({
      ...current,
      [key]: { reason: '', note: '', ...(current[key] || {}), ...patch }
    }));
  };

  const handleSendToCoach = async () => {
    try {
      setSaving(true);
      const { error } = await supabase
        .from('athletes_profile')
        .update({
          training_plan: displayRoutine,
          routine_status: 'PENDING_AUDIT'
        })
        .eq('id', athlete.id);

      if (error) throw error;
      setRoutineStatus('PENDING_AUDIT');
      alert(uiText("✅ Plan enviado con éxito al Coach.", locale));
    } catch (err) {
      alert(uiText("❌ Error al conectar con el servidor.", locale));
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleCompleteDay = async () => {
    const routineDay = activeDay;

    try {
      setCompletingTraining(true);

      const timeZone =
        Intl.DateTimeFormat()
          .resolvedOptions()
          .timeZone;

      const performanceData =
        buildWorkoutPerformanceData({
          routineDay,
          routine: currentDayRoutine,
          executionData,
          weightUnit,
          schemaVersion: V2_WRITE ? 2 : 1,
          substitutions: V2_WRITE ? substitutionData : {},
          contractRevision: V2_WRITE ? F5_CONTRACT_REVISION : null,
          omissions: V2_WRITE ? omissionData : {},
          locale
        });

      // Formato 2: sin ninguna serie registrada u omitida (una sustitución sin series tampoco cuenta) se pide confirmación.
      // Formato 1 (compuerta apagada): se conserva el recorrido anterior, sin confirmación ({} = finalizada sin detalle).
      if (V2_WRITE && !performanceData.exercises.some((entry) => Array.isArray(entry.sets) && entry.sets.length > 0)) {
        const confirmed = window.confirm(
          uiText("No registraste ninguna serie. Se guardará como sesión finalizada sin detalle. ¿Quieres finalizar de todos modos?", locale)
        );

        if (!confirmed) {
          return;
        }
      }

      const result =
        await completeTrainingSession({
          routineDay,
          timeZone,
          performanceData
        });

      setHistoryRevision(current => current + 1);

      if (result.already_completed) {
        alert(
          [uiText("✅ El Día ", locale), (routineDay), " ya estaba registrado en tu historial."].join('')
        );
        return;
      }

      alert(
        [uiText("✅ Día ", locale), (routineDay), " completado y guardado en tu historial."].join('')
      );
    } catch (error) {
      console.error(
        'Genesis Trainer Pro completion:',
        error
      );

      alert(
        `❌ ${uiText(error?.message || 'No fue posible registrar el entrenamiento.', locale)}`
      );
    } finally {
      setCompletingTraining(false);
    }
  };

  if (loading) return <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><GenesisLoading /></div>;

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white font-sans pb-24 overflow-x-hidden">

      {/* NAVBAR CON LOGO */}
      <nav className="border-b border-neutral-800 bg-[#0a0a0a]/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-md mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button aria-label={uiText("Atrás", locale)} onClick={() => navigate('/client')} className="text-neutral-500 hover:text-white transition-colors"><ArrowLeft size={20} /></button>
            <div className="flex items-center gap-2">
              {theme.logoUrl ? <img src={theme.logoUrl} alt={uiText("Coach Logo", locale)} className="h-6 object-contain" /> : <Dumbbell size={16} style={{ color: theme.brandColor }} />}
              <h1 className="text-sm font-black uppercase tracking-widest">{uiText("Trainer Pro", locale)}</h1>
            </div>
          </div>
        </div>
      </nav>

      <main className="max-w-md mx-auto px-4 py-6 space-y-6">
        <WomensPerformanceContext athlete={athlete} focus="TRAINING" />

        {/* BANNER DE NOTA DEL COACH */}
        {routineStatus === 'APPROVED' && athlete?.coach_note && (
           <div className="bg-gradient-to-r from-blue-900/40 to-blue-600/10 border border-blue-500/30 rounded-2xl p-5 shadow-[0_0_20px_rgba(59,130,246,0.1)] relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/10 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2 pointer-events-none"></div>
              <div className="flex gap-3 mb-2">
                <MessageSquareQuote size={18} className="text-blue-400 shrink-0" />
                <h3 className="text-xs font-black uppercase tracking-widest text-blue-400 mt-0.5">{uiText("Nota de tu Entrenador", locale)}</h3>
              </div>
              <p className="text-[11px] text-white font-mono leading-relaxed pl-7 italic">"{athlete.coach_note}"</p>
           </div>
        )}

        <div className="space-y-4">
          <div><h2 className="text-2xl font-black uppercase tracking-tight">{uiText("Matriz Biomecánica", locale)}</h2></div>

          {routineStatus === 'NEW' && (
            <div className="bg-blue-500/10 border border-blue-500/30 rounded-2xl p-4">
              <h3 className="text-xs font-black uppercase tracking-widest text-blue-500 mb-1">{uiText("Estructura Generada", locale)}</h3>
              <p className="text-[10px] text-blue-300/70 font-mono mb-3">{uiText("Revisa el plan y envíalo a tu Coach para su auditoría.", locale)}</p>
              <button onClick={handleSendToCoach} disabled={saving} className="w-full py-3 rounded-xl font-black uppercase text-[10px] flex items-center justify-center gap-2 genesis-brand-button" style={{ backgroundColor: theme.brandColor }}>
                {saving ? <Loader2 size={14} className="animate-spin" /> : <><Send size={14}/>{uiText(" Enviar al Coach para Auditoría", locale)}</>}
              </button>
            </div>
          )}

          {routineStatus === 'PENDING_AUDIT' && (
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-2xl p-4 flex gap-3">
              <Clock size={18} className="text-yellow-500 shrink-0" />
              <div>
                <h3 className="text-xs font-black uppercase text-yellow-500 mb-1">{uiText("Auditoría Pendiente", locale)}</h3>
                <p className="text-[10px] text-yellow-500/70 font-mono">{uiText("Plan en la mesa de tu Coach. Te notificaremos cuando esté 100% aprobada.", locale)}</p>
              </div>
            </div>
          )}

          {routineStatus === 'APPROVED' && !athlete?.coach_note && (
             <div className="bg-green-500/10 border border-green-500/30 rounded-2xl p-4 flex gap-3">
               <ShieldCheck size={18} className="text-green-500 shrink-0" />
               <div>
                 <h3 className="text-xs font-black uppercase text-green-500 mb-1">{uiText("Aprobada por tu Coach", locale)}</h3>
                 <p className="text-[10px] text-green-500/70 font-mono">{uiText("Rutina validada. Sigue estrictamente los descansos y RIR.", locale)}</p>
               </div>
             </div>
          )}
        </div>

        {/* DIAS SCROLLER */}
        <div className={routineStatus === 'NEW' ? 'opacity-50 pointer-events-none' : ''}>
          <div className="flex overflow-x-auto gap-2 pb-2 scrollbar-hide snap-x">
            {displayRoutine.map(day => (
              <button
                key={day.day} onClick={() => setActiveDay(day.day)}
                className={`snap-center shrink-0 w-20 flex flex-col items-center justify-center p-3 rounded-2xl border transition-all ${activeDay === day.day ? 'bg-[#111] border-neutral-600 shadow-lg' : 'bg-black border-neutral-800 opacity-60'}`}
              >
                <span className="text-[9px] font-black uppercase text-neutral-500 mb-1">{uiText("Día", locale)}</span>
                <span className="text-xl font-black font-mono" style={{ color: activeDay === day.day ? theme.brandColor : 'white' }}>{day.day}</span>
              </button>
            ))}
          </div>
        </div>

        {/* RUTINA DEL DIA */}
        <div className={`space-y-4 genesis-fade ${routineStatus === 'NEW' ? 'opacity-50 pointer-events-none' : ''}`}>
          <div className="border-b border-neutral-800 pb-3">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h3 className="text-lg font-black uppercase text-white">{currentDayRoutine.title}</h3>
                <p className="text-[10px] text-neutral-500 font-mono mt-1">{currentDayRoutine.exercises.length}{uiText(" Ejercicios Asignados", locale)}</p>
              </div>

              {routineStatus === 'APPROVED' && (
                <div className="shrink-0">
                  <span className="text-[7px] font-black uppercase tracking-widest text-neutral-600 block mb-1 text-center">{uiText("Peso", locale)}</span>

                  <div className="flex rounded-xl overflow-hidden border border-neutral-800 bg-black">
                    {['LB', 'KG'].map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        aria-pressed={weightUnit === unit}
                        onClick={() => setWeightUnit(unit)}
                        className={`px-3 py-2 text-[9px] font-black transition-colors ${
                          weightUnit === unit
                            ? 'genesis-unit-selected'
                            : 'genesis-unit-option'
                        }`}
                      >
                        {unit}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {routineStatus === 'APPROVED' && (
            <section className="rounded-2xl border border-cyan-500/20 bg-cyan-500/5 p-4">
              <div className="flex items-center gap-2">
                <Dumbbell
                  size={16}
                  className="text-cyan-400"
                />
                <h3 className="text-[10px] font-black uppercase tracking-widest text-cyan-300">{uiText("Referencia de progreso", locale)}</h3>
              </div>

              {historyLoading ? (
                <p className="mt-2 text-[10px] font-mono text-cyan-200/70">{uiText("Analizando tus sesiones compatibles...", locale)}</p>
              ) : historyError ? (
                <p className="mt-2 text-[10px] font-mono genesis-text-warning">{uiText("No pudimos consultar tu historial. Intenta abrir esta pantalla nuevamente.", locale)}</p>
              ) : historicalRecommendations.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {historicalRecommendations.map(
                    recommendation => (
                      <div
                        key={`${recommendation.exercise}-${recommendation.sourceSessionId}`}
                        className="rounded-xl border border-cyan-500/10 bg-black/30 p-3"
                      >
                        <p className="text-[10px] font-bold text-white">
                          {recommendation.exercise}: {recommendation.message}
                        </p>
                        <p className="mt-1 text-[9px] font-mono text-neutral-500">{uiText("Última serie: ", locale)}{recommendation.actualWeight} {recommendation.weightUnit}
                          {' × '}
                          {recommendation.actualReps}{uiText(" reps · RIR ", locale)}{recommendation.actualRIR}
                        </p>
                      </div>
                    )
                  )}
                </div>
              ) : (
                <p className="mt-2 text-[10px] font-mono text-neutral-500">{uiText("Aún no hay historial compatible para este día y unidad de peso.", locale)}</p>
              )}

              <p className="mt-3 text-[9px] font-mono text-cyan-200/60">{uiText("Referencia informativa: tu rutina aprobada no se modifica automáticamente.", locale)}</p>
            </section>
          )}

          <div className="space-y-4">
            {currentDayRoutine.exercises.map((exe, index) => (
              <div key={index} className="bg-[#111] border border-neutral-800 rounded-3xl p-5 relative overflow-hidden">
                <div className="flex items-start justify-between mb-4">
                  <div className="pr-8">
                    <span className="genesis-muscle-label text-[8px] font-black uppercase px-2 py-0.5 rounded mb-2 inline-block border">{exe.muscle}</span>
                    <h4 className="font-bold text-sm text-white leading-tight">{exerciseDisplayName(exe,locale)}</h4>
                    {exe.execution&&<p className="mt-2 whitespace-pre-wrap text-xs text-neutral-400">{exe.execution}</p>}
                  </div>
                  <div className="w-8 h-8 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center shrink-0"><span className="text-xs font-black text-neutral-500">{index + 1}</span></div>
                </div>

                <div className="grid grid-cols-4 gap-2 text-[10px] font-mono mb-4">
                  <div className="bg-black rounded-xl p-2 text-center border border-neutral-800/50"><span className="text-neutral-500 font-black uppercase text-[7px] block mb-1">{uiText("Sets", locale)}</span><span className="text-white font-bold">{exe.sets}</span></div>
                  <div className="bg-black rounded-xl p-2 text-center border border-neutral-800/50"><span className="text-neutral-500 font-black uppercase text-[7px] block mb-1">{uiText("Reps", locale)}</span><span className="text-white font-bold">{exe.reps}</span></div>
                  <div className="bg-black rounded-xl p-2 text-center border border-neutral-800/50"><span className="text-neutral-500 font-black uppercase text-[7px] block mb-1">{uiText("RIR", locale)}</span><span className="text-white font-bold">{exe.rir}</span></div>
                  <div className="bg-black rounded-xl p-2 text-center border border-neutral-800/50"><span className="text-neutral-500 font-black uppercase text-[7px] block mb-1">{uiText("Desc.", locale)}</span><span className="text-white font-bold">{exe.restSets}</span></div>
                </div>

                {routineStatus === 'APPROVED' && (
                  <div className="border-t border-neutral-800 pt-4 space-y-2">
                    {V2_WRITE && (substitutionData[substitutionKey(activeDay, index)] === undefined ? (
                      <button
                        type="button"
                        aria-label={trainerExerciseLabel(exe.name, 'substitute', locale)}
                        onClick={() =>
                          handleSubstitutionChange({
                            routineDay: activeDay,
                            exerciseIndex: index,
                            value: { ...EMPTY_SUBSTITUTION }
                          })
                        }
                        className="w-full rounded-xl border border-neutral-800 py-2 text-[8px] font-black uppercase tracking-widest text-neutral-500 hover:text-white"
                      >{uiText("Hice otro ejercicio", locale)}</button>
                    ) : (
                      <div data-testid={`substitution-${index}`} className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 space-y-2">
                        <p className="text-[9px] font-mono text-cyan-200/80">{uiText("Prescrito: ", locale)}{exe.name}{uiText(" · Ejecutado:", locale)}</p>
                        {(() => {
                          const substitution = substitutionData[substitutionKey(activeDay, index)] || EMPTY_SUBSTITUTION;

                          return (
                            <>
                              <select
                                aria-label={trainerExerciseLabel(exe.name, 'catalog', locale)}
                                value={substitution.catalogId}
                                onChange={(event) => {
                                  const entry = COACH_EXERCISE_CATALOG.find((item) => item.id === event.target.value);

                                  handleSubstitutionPatch({
                                    routineDay: activeDay,
                                    exerciseIndex: index,
                                    patch: entry
                                      ? { catalogId: entry.id, name: catalogEntryName(entry, locale) }
                                      : { catalogId: '', name: '' }
                                  });
                                }}
                                className={REASON_SELECT}
                              >
                                <option value="">{uiText("Escribir el nombre (sin catálogo)", locale)}</option>
                                {CATALOG_BY_GROUP.map((group) => (
                                  <optgroup key={group.id} label={groupLabel(group.id, locale)}>
                                    {group.entries
                                      .filter((entry) => entry.id !== exe.catalog_id)
                                      .map((entry) => (
                                        <option key={entry.id} value={entry.id}>{catalogEntryName(entry, locale)}</option>
                                      ))}
                                  </optgroup>
                                ))}
                              </select>
                              {substitution.catalogId === '' && (
                                <p className="text-[8px] font-mono text-amber-200/70">{uiText("Sin ejercicio del catálogo se guarda igual, pero no se compara en las tendencias.", locale)}</p>
                              )}
                              <select
                                aria-label={trainerExerciseLabel(exe.name, 'reason', locale)}
                                aria-required="true"
                                value={substitution.reason}
                                onChange={(event) =>
                                  handleSubstitutionPatch({
                                    routineDay: activeDay,
                                    exerciseIndex: index,
                                    patch: { reason: event.target.value }
                                  })
                                }
                                className={REASON_SELECT}
                              >
                                <option value="">{uiText("Motivo (obligatorio)", locale)}</option>
                                {EXECUTION_REASONS.map((reason) => (
                                  <option key={reason.code} value={reason.code}>{locale === 'en' ? reason.en : reason.es}</option>
                                ))}
                              </select>
                              <input
                                type="text"
                                maxLength={EXECUTION_NOTE_MAX}
                                aria-label={trainerExerciseLabel(exe.name, 'note', locale)}
                                value={substitution.note}
                                onChange={(event) =>
                                  handleSubstitutionPatch({
                                    routineDay: activeDay,
                                    exerciseIndex: index,
                                    patch: { note: event.target.value }
                                  })
                                }
                                placeholder={uiText("Nota opcional para tu coach", locale)}
                                className={REASON_SELECT}
                              />
                              {substitution.reason === 'PAIN_OR_DISCOMFORT' && <PainNotice locale={locale} />}
                            </>
                          );
                        })()}
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={120}
                            aria-label={trainerExerciseLabel(exe.name, 'performed', locale)}
                            value={(substitutionData[substitutionKey(activeDay, index)] || EMPTY_SUBSTITUTION).name}
                            readOnly={(substitutionData[substitutionKey(activeDay, index)] || EMPTY_SUBSTITUTION).catalogId !== ''}
                            onChange={(event) =>
                              handleSubstitutionPatch({
                                routineDay: activeDay,
                                exerciseIndex: index,
                                patch: { name: event.target.value }
                              })
                            }
                            placeholder={uiText("¿Qué ejercicio hiciste?", locale)}
                            className="w-full h-10 min-w-0 rounded-xl bg-black border border-neutral-800 px-3 text-[11px] font-bold text-white outline-none focus:border-neutral-600 read-only:opacity-60"
                          />
                          <button
                            type="button"
                            aria-label={[(exe.name), uiText(" quitar sustitución", locale)].join('')}
                            onClick={() =>
                              handleSubstitutionChange({
                                routineDay: activeDay,
                                exerciseIndex: index,
                                value: undefined
                              })
                            }
                            className="h-10 shrink-0 rounded-xl border border-neutral-800 px-3 text-[8px] font-black uppercase text-neutral-500"
                          >{uiText("Quitar", locale)}</button>
                        </div>
                        <p className="text-[8px] font-mono text-cyan-200/60">{uiText("Las series de abajo se registrarán como del ejercicio ejecutado.", locale)}</p>
                      </div>
                    ))}

                    <div className={`grid ${SET_GRID} gap-2 px-1`}>
                      <span className="text-[7px] font-black uppercase text-neutral-600 text-center">{uiText("Set", locale)}</span>

                      <span className="text-[7px] font-black uppercase text-neutral-600 text-center">{uiText("Peso ", locale)}{weightUnit}
                      </span>

                      <span className="text-[7px] font-black uppercase text-neutral-600 text-center">{uiText("Reps", locale)}</span>

                      <span className="text-[7px] font-black uppercase text-neutral-600 text-center">{uiText("RIR", locale)}</span>

                      {V2_WRITE && (
                        <span className="text-[7px] font-black uppercase text-neutral-600 text-center">{uiText("Estado", locale)}</span>
                      )}
                    </div>

                    {Array.from(
                      {
                        length:
                          Number.parseInt(
                            exe.sets,
                            10
                          )
                      },
                      (_, setIndex) => {
                        const setNumber =
                          setIndex + 1;

                        const key =
                          executionKey(
                            activeDay,
                            index,
                            setNumber
                          );

                        const setData =
                          executionData[key] || {};

                        return (
                          <div
                            key={setNumber}
                            data-testid={`set-row-${index}-${setNumber}`}
                            data-state={
                              setData.skipped === true
                                ? 'skipped'
                                : ['weight', 'reps', 'rir'].some((f) => String(setData[f] ?? '').trim() !== '')
                                  ? 'completed'
                                  : 'unrecorded'
                            }
                            className={`grid ${SET_GRID} gap-2 items-center`}
                          >
                            <div className="h-10 rounded-xl bg-black border border-neutral-800 flex items-center justify-center">
                              <span className="text-[10px] font-black text-neutral-500">
                                {setNumber}
                              </span>
                            </div>

                            <input
                              type="number"
                              min="0"
                              max="5000"
                              step="0.5"
                              inputMode="decimal"
                              aria-label={trainerSetLabel(exe.name, setNumber, 'weight', locale)}
                              disabled={setData.skipped === true}
                              value={setData.weight ?? ''}
                              onChange={(event) =>
                                handleExecutionFieldChange({
                                  routineDay: activeDay,
                                  exerciseIndex: index,
                                  setNumber,
                                  field: 'weight',
                                  value: event.target.value
                                })
                              }
                              placeholder="—"
                              className="w-full h-10 min-w-0 rounded-xl bg-black border border-neutral-800 px-2 text-center text-[11px] font-bold font-mono text-white outline-none focus:border-neutral-600 disabled:opacity-40"
                            />

                            <input
                              type="number"
                              min="0"
                              max="1000"
                              step="1"
                              inputMode="numeric"
                              aria-label={trainerSetLabel(exe.name, setNumber, 'reps', locale)}
                              disabled={setData.skipped === true}
                              value={setData.reps ?? ''}
                              onChange={(event) =>
                                handleExecutionFieldChange({
                                  routineDay: activeDay,
                                  exerciseIndex: index,
                                  setNumber,
                                  field: 'reps',
                                  value: event.target.value
                                })
                              }
                              placeholder="—"
                              className="w-full h-10 min-w-0 rounded-xl bg-black border border-neutral-800 px-2 text-center text-[11px] font-bold font-mono text-white outline-none focus:border-neutral-600 disabled:opacity-40"
                            />

                            <input
                              type="number"
                              min="0"
                              max="10"
                              step="0.5"
                              inputMode="decimal"
                              aria-label={trainerSetLabel(exe.name, setNumber, 'rir', locale)}
                              disabled={setData.skipped === true}
                              value={setData.rir ?? ''}
                              onChange={(event) =>
                                handleExecutionFieldChange({
                                  routineDay: activeDay,
                                  exerciseIndex: index,
                                  setNumber,
                                  field: 'rir',
                                  value: event.target.value
                                })
                              }
                              placeholder="—"
                              className="w-full h-10 min-w-0 rounded-xl bg-black border border-neutral-800 px-2 text-center text-[11px] font-bold font-mono text-white outline-none focus:border-neutral-600 disabled:opacity-40"
                            />

                            {V2_WRITE && (
                            <button
                              type="button"
                              aria-label={trainerSetLabel(exe.name, setNumber, setData.skipped === true ? 'unskip' : 'skip', locale)}
                              onClick={() =>
                                handleToggleSkipSet({
                                  routineDay: activeDay,
                                  exerciseIndex: index,
                                  setNumber
                                })
                              }
                              className={`h-10 rounded-xl border text-[8px] font-black uppercase ${
                                setData.skipped === true
                                  ? 'border-amber-500/40 bg-amber-500/10 genesis-text-warning'
                                  : 'border-neutral-800 text-neutral-500'
                              }`}
                            >
                              {setData.skipped === true ? uiText("Deshacer", locale) : uiText("Omitir", locale)}
                            </button>
                            )}
                          </div>
                        );
                      }
                    )}

                    {V2_WRITE && Array.from({ length: Number.parseInt(exe.sets, 10) || 0 }, (_, setIndex) =>
                      executionData[executionKey(activeDay, index, setIndex + 1)]?.skipped === true
                    ).some(Boolean) && (() => {
                      const omission = omissionData[substitutionKey(activeDay, index)] || { reason: '', note: '' };

                      return (
                        <div data-testid={`omission-${index}`} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
                          <p className="text-[9px] font-mono text-amber-200/80">{uiText("Series omitidas: indica el motivo.", locale)}</p>
                          <select
                            aria-label={trainerExerciseLabel(exe.name, 'omissionReason', locale)}
                            aria-required="true"
                            value={omission.reason}
                            onChange={(event) =>
                              handleOmissionPatch({
                                routineDay: activeDay,
                                exerciseIndex: index,
                                patch: { reason: event.target.value }
                              })
                            }
                            className={REASON_SELECT}
                          >
                            <option value="">{uiText("Motivo (obligatorio)", locale)}</option>
                            {EXECUTION_REASONS.map((reason) => (
                              <option key={reason.code} value={reason.code}>{locale === 'en' ? reason.en : reason.es}</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            maxLength={EXECUTION_NOTE_MAX}
                            aria-label={trainerExerciseLabel(exe.name, 'omissionNote', locale)}
                            value={omission.note}
                            onChange={(event) =>
                              handleOmissionPatch({
                                routineDay: activeDay,
                                exerciseIndex: index,
                                patch: { note: event.target.value }
                              })
                            }
                            placeholder={uiText("Nota opcional para tu coach", locale)}
                            className={REASON_SELECT}
                          />
                          {omission.reason === 'PAIN_OR_DISCOMFORT' && <PainNotice locale={locale} />}
                        </div>
                      );
                    })()}

                    {V2_WRITE && (
                    <button
                      type="button"
                      aria-label={[(exe.name), uiText(" omitir series restantes", locale)].join('')}
                      onClick={() =>
                        handleSkipRemaining({
                          routineDay: activeDay,
                          exerciseIndex: index,
                          prescribedSets: Number.parseInt(exe.sets, 10)
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-neutral-800 py-2 text-[8px] font-black uppercase tracking-widest text-neutral-500 hover:text-white"
                    >{uiText("Omitir series restantes", locale)}</button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {routineStatus === 'APPROVED' && (() => {
            const summary = summarizeExecution({
              routineDay: activeDay,
              routine: currentDayRoutine,
              executionData
            });

            return (
              <p
                data-testid="execution-summary"
                className="mt-4 text-center text-[9px] font-mono text-neutral-500"
              >
                {V2_WRITE
                  ? [(summary.completed), uiText(" completadas · ", locale), (summary.skipped), uiText(" omitidas · ", locale), (summary.unrecorded), uiText(" sin registrar", locale)].join('')
                  : [(summary.completed), " con datos · ", (summary.unrecorded), uiText(" sin registrar", locale)].join('')}
              </p>
            );
          })()}

          <button
            className="w-full mt-6 py-4 rounded-2xl font-black uppercase tracking-widest text-[11px] flex items-center justify-center gap-2 transition-all hover:brightness-110 shadow-[0_0_20px_rgba(0,0,0,0.3)] disabled:opacity-50 genesis-brand-button"
            style={{ backgroundColor: theme.brandColor }}
            disabled={routineStatus !== 'APPROVED' || completingTraining}
            onClick={handleCompleteDay}
          >
            {routineStatus === 'APPROVED' ? (
               <><CheckCircle2 size={16} />{uiText(" Completar Día ", locale)}{activeDay}</>
            ) : (
               <><AlertCircle size={16} />{uiText(" Bloqueado: Esperando Auditoría del Coach", locale)}</>
            )}
          </button>
        </div>

      </main>
    </div>
  );
}
