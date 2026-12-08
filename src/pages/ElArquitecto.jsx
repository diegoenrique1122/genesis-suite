import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { FOOD_DATABASE } from '../utils/nutritionFoodCatalog';
import NutritionSurvey from '../components/NutritionSurvey';
import { WomensPerformanceContext } from '../components/WomensPerformanceContext';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import NutritionEffectivePlan from '../components/NutritionEffectivePlan';
import { useTheme } from '../contexts/ThemeContext';
import { brandInstagramFor } from '../utils/instagramHandle.js';
import { drawPdfBrandFooter } from '../utils/pdfBrandFooter.js';
import {
  ArrowLeft, Utensils, Activity, Flame, Zap,
  Target, Beaker, Calendar, ShoppingCart,
  ShieldCheck, FileText, FileSpreadsheet, ChevronDown, ChevronUp, Lock, Timer,
  Bell, X, Info, Loader2, CheckCircle2, Scale
} from 'lucide-react';
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, BarElement, Title, Tooltip, Legend, Filler } from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import LegacyNutritionHistory from '../components/LegacyNutritionHistory';
import { hasLegacyCalendar } from '../utils/legacyNutritionExport';
import { isNoRows, requireWrittenRow, describeConcurrencyError } from '../utils/writeResult';
import { startRevalidation } from '../utils/revalidation';
import { summarizeLegacyEdits } from '../utils/legacyEdits';
import { goalLabel, goalReviewMessage } from '../utils/goalContract.js';
import { legacyMacroTotals } from '../utils/legacyMacros.js';
import { BootTask } from '../components/session/BootIndicator.jsx';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Title, Tooltip, Legend, Filler);

// Mapas de Colores para Banners
const getAlertClasses = (color) => {
  const map = {
    red: { bg: 'bg-red-500/10', border: 'border-red-500/30', text: 'text-red-500' },
    blue: { bg: 'bg-blue-500/10', border: 'border-blue-500/30', text: 'text-blue-500' },
    amber: { bg: 'bg-amber-500/10', border: 'border-amber-500/30', text: 'text-amber-500' },
    green: { bg: 'bg-green-500/10', border: 'border-green-500/30', text: 'text-green-500' },
    purple: { bg: 'bg-purple-500/10', border: 'border-purple-500/30', text: 'text-purple-500' }
  };
  return map[color] || map.amber;
};

const getChartColorObj = (colorString) => {
  const colors = {
    blue: { border: '#3b82f6', bg: 'rgba(59, 130, 246, 0.2)' },
    orange: { border: '#f97316', bg: 'rgba(249, 115, 22, 0.2)' },
    slate: { border: '#64748b', bg: 'rgba(100, 116, 139, 0.2)' },
    red: { border: '#ef4444', bg: 'rgba(239, 68, 68, 0.2)' },
    green: { border: '#22c55e', bg: 'rgba(34, 197, 94, 0.2)' },
    amber: { border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.2)' }
  };
  return colors[colorString] || colors.blue;
};

const DynamicIcon = ({ name, size = 20, className = "" }) => {
  const IconMap = { Activity, ShoppingCart, Beaker, Info, ShieldCheck, FileText, Zap, Flame };
  const IconComponent = IconMap[name] || Info;
  return <IconComponent size={size} className={className} />;
};

// Base de datos de alimentos


// Mensaje para una escritura heredada rechazada: el servidor ya no deja guardar lo heredado con programa de nutrición.
const isLegacyFrozen = (error) => /GENESIS_NUTRITION_LEGACY_FROZEN/.test(error?.message || '');
const legacyWriteMessage = (error) => (isLegacyFrozen(error)
  ? 'No se guardó nada. Tu coach activó un programa con plan nutricional y esta pantalla estaba desactualizada: tu plan ahora es el que aprueba tu coach. Vamos a recargarla.'
  : isNoRows(error)
    ? 'No se guardó nada: el servidor no aplicó el cambio (tu sesión o tus permisos pueden haber cambiado). Recarga la página e inténtalo de nuevo.'
    : describeConcurrencyError(error) || 'Error: ' + (error?.message || 'No se pudo guardar.'));

export default function ElArquitecto() {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const { theme } = useTheme();

  const [loading, setLoading] = useState(true);
  const [athlete, setAthlete] = useState(null);
  // F7.2b: Instagram de la marca Élite de su coach (marca ya cargada; omitido si no es Élite o no coincide el coach).
  const brandInstagram = brandInstagramFor({ theme, athleteCoachId: athlete?.coach_id });
  const [coachName, setCoachName] = useState('Coach Élite');
  const [macros, setMacros] = useState({ calories: 0, protein: 0, carbs: 0, fats: 0 });
  // Sin peso u objetivo interpretable no se muestra un requerimiento inventado: se explica qué falta.
  const [macroReview, setMacroReview] = useState(null);
  const shownMacro = (value, unit = '') => (macroReview ? '—' : `${value}${unit}`);
  const [customWeeklyCalendar, setCustomWeeklyCalendar] = useState(null);
  const [nutritionProgramAvailable, setNutritionProgramAvailable] = useState(false);
  const [nutritionProgramResolved, setNutritionProgramResolved] = useState(false);
  // Lo escrito en las pantallas heredadas que no se pudo guardar porque se activó un programa con plan versionado ({ items } | null).
  const [legacyEditsNotice, setLegacyEditsNotice] = useState(null);

  const [vipExpanded, setVipExpanded] = useState(true);
  const [routineStatus, setRoutineStatus] = useState('NEW');

  // ⚖️ ESTADOS DE RECALIBRACIÓN BIOMÉTRICA (NUEVO)
  const [showRecalibration, setShowRecalibration] = useState(false);
  const [recalWeight, setRecalWeight] = useState('');
  // Solo lectura: la recalibración heredada ya no escribe el objetivo (se cambia con «Cambio de objetivo» y aprobación del coach).
  const [recalGoal, setRecalGoal] = useState(null);

  // 🧪 LABORATORIO
  const [showFoodLab, setShowFoodLab] = useState(false);
  const [selectedFoods, setSelectedFoods] = useState({ proteins: [], carbs: [], fats: [] });
  const [isGeneratingDiet, setIsGeneratingDiet] = useState(false);

  // 🧰 HERRAMIENTAS Y CUSTOMIZACIONES DEL COACH
  const [coachAlerts, setCoachAlerts] = useState([]);
  const [coachTools, setCoachTools] = useState([]);
  const [coachChart, setCoachChart] = useState({ enabled: false });

  const [selectedAlertModal, setSelectedAlertModal] = useState(null);
  const [selectedToolModal, setSelectedToolModal] = useState(null);

  const calculateMacros = useCallback((weightKg, goal) => {
    const base = legacyMacroTotals(weightKg, goal);
    setMacroReview(base.available ? null : base);
    if (base.available) setMacros(base.totals);
  }, []);

  const fetchAthleteData = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return navigate('/');

      const { data: profile } = await supabase.from('athletes_profile').select('*').eq('user_id', session.user.id).single();

      if (profile) {
        setAthlete(profile);
        const { data: nutritionProgram, error: nutritionProgramError } = await supabase
          .from('athlete_programs')
          .select('id, service_focus')
          .eq('athlete_id', profile.id)
          .in('service_focus', ['NUTRITION', 'BOTH'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (nutritionProgramError) {
          setNutritionProgramAvailable(true);
          setNutritionProgramResolved(true);
          throw nutritionProgramError;
        }
        const hasNutritionProgram = Boolean(nutritionProgram);
        setNutritionProgramAvailable(hasNutritionProgram);
        setNutritionProgramResolved(true);
        setRoutineStatus(profile.routine_status || 'NEW');

        if(profile.coach_id) {
          const { data: coachData } = await supabase.from('coaches_profile').select('full_name').eq('id', profile.coach_id).maybeSingle();
          if(coachData) setCoachName(coachData.full_name);
        }

        if (profile.coach_customizations) {
          setCoachAlerts(profile.coach_customizations.alerts || []);
          setCoachTools(profile.coach_customizations.tools || []);
          setCoachChart(profile.coach_customizations.chart || { enabled: false });
        } else {
          // Sin personalizaciones guardadas por el coach no hay alertas ni herramientas: no se inventan ejemplos como si fueran suyos.
          setCoachAlerts([]);
          setCoachTools([]);
          setCoachChart({ enabled: false });
        }

        // 🧠 LÓGICA DE INTERCEPCIÓN (RECALIBRACIÓN -> LABORATORIO -> AUDITORÍA)
        if (profile.routine_status === 'NEW' && !hasNutritionProgram) {
          // Alta inicial sin programa de nutrición: se pide el peso actual. (EVAL: el coach ya no puede devolver a «Nuevo» un
          // protocolo en curso; para pedir datos nuevos existe «Actualizar evaluación».)
          setShowRecalibration(true);
          setRecalWeight(profile.weight || '');
          setRecalGoal(profile.goal ?? null);
          setShowFoodLab(false);
        } else if (!hasNutritionProgram && profile.b2c_plan === 'ELITE' && !profile.food_preferences && !profile.custom_macros && profile.routine_status !== 'APPROVED') {
          // Si no es nuevo, pero no tiene comidas y no está aprobado, mostramos el laboratorio
          setShowRecalibration(false);
          setShowFoodLab(true);
        } else {
          setShowRecalibration(false);
          setShowFoodLab(false);
        }

        if (profile.custom_macros) {
            setMacroReview(null);
            setMacros(profile.custom_macros.totals);
            if (profile.custom_macros.weekly_calendar) setCustomWeeklyCalendar(profile.custom_macros.weekly_calendar);
        } else {
            calculateMacros(profile.weight, profile.goal);
        }
      }
    } catch (error) { console.error("Error:", error); } finally { setLoading(false); }
  }, [calculateMacros, navigate]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void fetchAthleteData();
    });
    const syncChannel = supabase.channel('athlete_sync')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'athletes_profile' }, () => {
        void fetchAthleteData();
      })
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(syncChannel);
    };
  }, [fetchAthleteData]);



  // Puerta del plan versionado al volver a la pestaña: si el coach activó (o retiró) un programa con nutrición mientras esta pantalla estaba
  // abierta, se recarga con la misma función de siempre. Una lectura fallida no cambia nada; nunca se recarga si la puerta no cambió
  // (así no se pisa lo que el atleta esté escribiendo). La escritura heredada sigue protegida en el servidor.
  const gateRef = useRef({ athleteId: null, available: false, resolved: false });
  const formRef = useRef({});
  useEffect(() => {
    formRef.current = { showRecalibration, showFoodLab, recalWeight, recalGoal, selectedFoods, storedWeight: athlete?.weight, storedGoal: athlete?.goal };
  });
  useEffect(() => {
    gateRef.current = { athleteId: athlete?.id ?? null, available: nutritionProgramAvailable, resolved: nutritionProgramResolved };
  }, [athlete?.id, nutritionProgramAvailable, nutritionProgramResolved]);
  useEffect(() => {
    const revalidation = startRevalidation({
      refresh: async () => {
        const { athleteId, available, resolved } = gateRef.current;
        if (!athleteId || !resolved) return;
        const { data, error } = await supabase
          .from('athlete_programs')
          .select('id')
          .eq('athlete_id', athleteId)
          .in('service_focus', ['NUTRITION', 'BOTH'])
          .limit(1)
          .maybeSingle();
        if (error) return;
        if (Boolean(data) !== available) {
          // Si el programa con nutrición se activó mientras el atleta escribía en una pantalla heredada, esas ediciones ya no se pueden guardar:
          // se conservan SOLO como aviso informativo (no se envía nada) y luego se recarga con la función de siempre.
          if (data) setLegacyEditsNotice(summarizeLegacyEdits(formRef.current));
          await fetchAthleteData();
        }
      },
    });
    return () => revalidation.stop();
  }, [fetchAthleteData]);

  // ⚖️ GUARDAR RECALIBRACIÓN (Paso 1 del Reset)
  const handleUpdateBiometrics = async () => {
    if (nutritionProgramAvailable) return alert(uiText("Tu programa nutricional se gestiona desde el plan aprobado por tu coach.", locale));
    if (!recalWeight) return alert(uiText("Completa tus datos biológicos.", locale));
    setIsGeneratingDiet(true);
    try {
      // EVAL: solo se actualiza el peso. Las preferencias y la dieta anteriores se conservan (antes se borraban para obligar a
      // crearlas de nuevo: era un reinicio encubierto).
      requireWrittenRow(await supabase.from('athletes_profile').update({
        weight: recalWeight,
      }).eq('id', athlete.id).select('id'));

      setAthlete({...athlete, weight: recalWeight});
      setShowRecalibration(false);

      // Si es élite y todavía no tiene preferencias ni dieta, el siguiente paso es el laboratorio. Si no, directo a auditoría.
      if (athlete.b2c_plan === 'ELITE' && !athlete.food_preferences && !athlete.custom_macros) {
        setShowFoodLab(true);
      } else {
        try {
          requireWrittenRow(await supabase.from('athletes_profile').update({ routine_status: 'PENDING_AUDIT' }).eq('id', athlete.id).select('id'));
        } catch (statusError) {
          // Los datos biométricos ya se guardaron, pero el envío a auditoría no: no se muestra éxito ni se cambia el estado local.
          alert(uiText("Tus datos biométricos se guardaron, pero no se pudo enviar a auditoría (", locale) + (isNoRows(statusError) ? uiText("el servidor no aplicó el cambio", locale) : (statusError?.message || 'error')) + uiText("). Recarga la página e inténtalo de nuevo.", locale));
          void fetchAthleteData();
          return;
        }
        setRoutineStatus('PENDING_AUDIT');
        alert(uiText("✅ Biometría actualizada. El Coach preparará tu nueva estructura.", locale));
      }
    } catch(e) { alert(legacyWriteMessage(e)); if (isLegacyFrozen(e)) { setLegacyEditsNotice(summarizeLegacyEdits(formRef.current)); void fetchAthleteData(); } } finally { setIsGeneratingDiet(false); }
  };

  const toggleFoodSelection = (category, id) => {
    setSelectedFoods(prev => {
      if (prev[category].includes(id)) return { ...prev, [category]: prev[category].filter(itemId => itemId !== id) };
      else return { ...prev, [category]: prev[category].length >= 5 ? prev[category] : [...prev[category], id] };
    });
  };

  // 🧪 GENERAR DIETA DESDE LABORATORIO (Paso 2 del Reset)
  const handleCompileDiet = async () => {
    if (nutritionProgramAvailable) return alert(uiText("Tu programa nutricional se gestiona desde el plan aprobado por tu coach.", locale));
    if (selectedFoods.proteins.length < 2 || selectedFoods.carbs.length < 2 || selectedFoods.fats.length < 2) return alert(uiText("Selecciona al menos 2 opciones de cada categoría.", locale));
    setIsGeneratingDiet(true);
    try {
      // Usamos los macros ya recalibrados en memoria (athlete.weight, athlete.goal)
      const base = legacyMacroTotals(athlete.weight, athlete.goal);
      if (!base.available) {
        alert(String(base.reason || '').startsWith('GOAL_') ? goalReviewMessage(athlete.goal, locale) : uiText("Completa tus datos biológicos.", locale));
        return;
      }
      const newMacros = base.totals;

      const dist = [ { p: 0.2, c: 0.20, f: 0.25 }, { p: 0.2, c: 0.25, f: 0.30 }, { p: 0.2, c: 0.30, f: 0.00 }, { p: 0.2, c: 0.15, f: 0.25 }, { p: 0.2, c: 0.10, f: 0.20 } ];
      const meals = dist.map(d => ({ p: Math.round(newMacros.protein * d.p), c: Math.round(newMacros.carbs * d.c), f: Math.round(newMacros.fats * d.f) }));
      const userProts = FOOD_DATABASE.proteins.filter(p => selectedFoods.proteins.includes(p.id)).map(p => p.name);
      const userCarbs = FOOD_DATABASE.carbs.filter(c => selectedFoods.carbs.includes(c.id)).map(c => c.name);
      const userFats = FOOD_DATABASE.fats.filter(f => selectedFoods.fats.includes(f.id)).map(f => f.name);

      const getRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];
      const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
      const generatedCalendar = [];

      days.forEach(day => {
        meals.forEach((m, idx) => {
          let foodItem; let scaleGrams; let why;
          const randP = getRandom(userProts); const randC = getRandom(userCarbs); const randF = getRandom(userFats);
          if (idx === 0) { foodItem = `${randP} + ${randC} + ${randF}`; scaleGrams = `${Math.round(m.p*4)}g Proteína / ${Math.round(m.c*4)}g Carbo / ${Math.round(m.f*4)}g Grasa (Aprox)`; why = "Energía matutina según tus preferencias."; }
          else if (idx === 2) { foodItem = `${randP} + ${randC}`; scaleGrams = `${Math.round(m.p*4.5)}g Proteína / ${Math.round(m.c*4)}g Carbo`; why = "Absorción rápida Peri-Entrenamiento. Cero grasas intencional."; }
          else { foodItem = `${randP} + ${randC} + ${randF}`; scaleGrams = `${Math.round(m.p*4.5)}g Proteína / ${Math.round(m.c*3.5)}g Carbo / ${Math.round(m.f*5)}g Grasa (Aprox)`; why = "Comida estructurada para saciedad y reparación."; }
          generatedCalendar.push({ day, meal: `Comida ${idx + 1}`, food: foodItem, scale: scaleGrams, macros: `${m.p}g P | ${m.c}g C | ${m.f}g G`, reason: why });
        });
      });

      const custom_macros = { totals: newMacros, meals: meals, weekly_calendar: generatedCalendar };

      requireWrittenRow(await supabase.from('athletes_profile').update({
        food_preferences: selectedFoods,
        custom_macros: custom_macros,
        routine_status: 'PENDING_AUDIT' // Manda todo a Auditoría
      }).eq('id', athlete.id).select('id'));

      setMacros(newMacros);
      setCustomWeeklyCalendar(generatedCalendar);
      setRoutineStatus('PENDING_AUDIT');
      setShowFoodLab(false);
      alert(uiText("✅ Datos Recalibrados. Dieta enviada al Coach para auditoría final.", locale));
    } catch (error) { alert(legacyWriteMessage(error)); if (isLegacyFrozen(error)) { setLegacyEditsNotice(summarizeLegacyEdits(formRef.current)); void fetchAthleteData(); } } finally { setIsGeneratingDiet(false); }
  };

  const getDynamicChartData = () => {
    if (!coachChart || !coachChart.enabled) return null;
    try {
      const labelsArray = coachChart.labels ? coachChart.labels.split(',').map(s => s.trim()) : [];
      const datasetsArray = (coachChart.datasets || []).map(ds => {
        const c = getChartColorObj(ds.color);
        const dataArr = typeof ds.data === 'string' ? ds.data.split(',').map(n => Number(n.trim()) || 0) : [];
        return { label: ds.label || 'Serie', data: dataArr, borderColor: c.border, backgroundColor: c.bg, borderWidth: coachChart.type === 'line' ? 3 : 1, fill: coachChart.type === 'line', tension: 0.4, pointBackgroundColor: c.border, pointBorderColor: '#fff', pointHoverRadius: 7 };
      });
      if(datasetsArray.length === 0) return null;
      return { labels: labelsArray, datasets: datasetsArray };
    } catch { return null; }
  };

  const dynamicChartOptions = {
    responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
    plugins: { legend: { position: 'top', labels: { color: '#cbd5e1', font: { size: 10 } } } },
    scales: {
      y: { title: { display: true, text: coachChart?.yAxisLabel || '', color: '#cbd5e1' }, grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#888' } },
      x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#888' } }
    }
  };

  const activeChartData = getDynamicChartData();

  // Alertas generales del coach: se muestran con y sin programa de nutrición.
  const alertsBlock = coachAlerts.length > 0 ? (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {coachAlerts.map(alert => {
        const colors = getAlertClasses(alert.color);
        return (
          <button
            key={alert.id}
            onClick={() => setSelectedAlertModal(alert)}
            className={`text-left rounded-2xl p-4 flex items-center gap-4 transition-all hover:scale-[1.02] shadow-lg border ${colors.bg} ${colors.border} ${colors.text}`}
          >
            <div className="shrink-0"><Bell size={24} /></div>
            <div className="flex-1 truncate">
              <h3 className="text-xs font-black uppercase tracking-widest truncate">{alert.title}</h3>
              <p className="text-[10px] font-mono opacity-80 truncate mt-0.5">{uiText("Toca para leer el mensaje...", locale)}</p>
            </div>
          </button>
        );
      })}
    </div>
  ) : null;

  if (loading) return <BootTask name="architect" />;

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white font-sans pb-24 relative overflow-hidden">

      {/* ⚖️ PANTALLA RECALIBRACIÓN BIOMÉTRICA (INTERCEPTOR CUANDO ES 'NEW') */}
      {showRecalibration && !nutritionProgramAvailable && (
        <div className="fixed inset-0 z-[60] bg-black/95 backdrop-blur-xl flex flex-col items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#111] border border-blue-500/30 rounded-3xl p-8 shadow-[0_0_50px_rgba(59,130,246,0.15)] relative">
            <div className="text-center mb-8">
              <div className="w-16 h-16 rounded-full bg-blue-500/10 border border-blue-500/50 flex items-center justify-center mx-auto mb-4 animate-pulse">
                <Scale className="text-blue-500" size={32}/>
              </div>
              <h1 className="text-2xl font-black uppercase tracking-widest text-white">{uiText("Recalibración Biométrica", locale)}</h1>
              <p className="text-xs text-neutral-400 font-mono mt-2">{uiText("Revisa tu peso actual para preparar el protocolo. Para cambiar el objetivo, solicita una evaluación a tu entrenador.", locale)}</p>
            </div>

            <div className="space-y-4 mb-8">
              <div className="bg-black border border-neutral-800 rounded-xl p-4">
                <label className="text-[10px] font-black uppercase tracking-widest text-blue-400 block mb-2">{uiText("Peso Actual (KG)", locale)}</label>
                <input type="number" value={recalWeight} onChange={(e) => setRecalWeight(e.target.value)} className="w-full bg-transparent text-2xl font-mono text-white outline-none border-b border-neutral-800 focus:border-blue-500 transition-colors" placeholder={uiText("Ej: 75.5", locale)}/>
              </div>
              <div className="bg-black border border-neutral-800 rounded-xl p-4">
                <label className="text-[10px] font-black uppercase tracking-widest text-amber-500 block mb-2">{uiText("Objetivo vigente", locale)}</label>
                <input readOnly aria-label={uiText("Objetivo vigente",locale)} value={goalLabel(athlete?.goal ?? recalGoal, locale) || uiText("Sin definir", locale)} className="w-full bg-transparent text-sm font-bold text-white py-2 border-b border-neutral-800"/>
              </div>
            </div>

            <button onClick={handleUpdateBiometrics} disabled={isGeneratingDiet} className="w-full bg-blue-600 hover:bg-blue-500 text-white font-black uppercase tracking-widest text-xs py-4 rounded-xl transition-all shadow-lg flex items-center justify-center gap-2">
              {isGeneratingDiet ? <Loader2 size={16} className="animate-spin"/> : <><Activity size={16}/>{uiText(" Iniciar Recalibración", locale)}</>}
            </button>
            {/* EVAL: el paso no bloquea la plataforma: siempre hay salida al portal. */}
            <button type="button" onClick={() => navigate('/client')} className="mt-4 flex w-full items-center justify-center gap-2 text-neutral-400 hover:text-white transition-colors text-[10px] font-black uppercase tracking-widest"><ArrowLeft size={16} />{uiText(" Volver al Portal", locale)}</button>
          </div>
        </div>
      )}

      {/* 🧪 LABORATORIO DE ALIMENTOS (POP-UP SECUESTRADOR - PASO 2) */}
      {showFoodLab && !showRecalibration && !nutritionProgramAvailable && (
        <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex flex-col items-center justify-start p-4 overflow-y-auto">
          <div className="max-w-5xl w-full bg-[#111] border border-amber-500/30 rounded-3xl p-8 mt-10 mb-10 shadow-[0_0_50px_rgba(245,158,11,0.1)] relative">
            <div className="text-center mb-8">
              <div className="w-16 h-16 rounded-full bg-amber-500/10 border border-amber-500/50 flex items-center justify-center mx-auto mb-4 animate-pulse"><Beaker className="text-amber-500" size={32}/></div>
              <h1 className="text-3xl font-black uppercase tracking-widest text-white">{uiText("Laboratorio Biológico", locale)}</h1>
              <p className="text-sm text-neutral-400 font-mono mt-2 max-w-xl mx-auto">{uiText("Selecciona de 2 a 5 opciones por categoría. Nuestro algoritmo cruzará tu biometría con tus gustos para ensamblar tu Calendario Semanal automático.", locale)}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
              {['proteins', 'carbs', 'fats'].map(cat => (
                <div key={cat} className={`bg-black/50 border rounded-2xl p-5 ${cat==='proteins'?'border-blue-900/30':cat==='carbs'?'border-amber-900/30':'border-red-900/30'}`}>
                  <h2 className={`text-sm font-black uppercase tracking-widest mb-4 border-b pb-2 ${cat==='proteins'?'text-blue-400 border-blue-900/30':cat==='carbs'?'text-amber-500 border-amber-900/30':'text-red-400 border-red-900/30'}`}>
                    {cat==='proteins'?uiText("Proteínas", locale):cat==='carbs'?uiText("Carbohidratos", locale):uiText("Grasas", locale)} ({selectedFoods[cat].length}/5)
                  </h2>
                  <div className="space-y-3">
                    {FOOD_DATABASE[cat].map(f => (
                      <label key={f.id} className={`flex flex-col p-3 rounded-xl cursor-pointer border transition-all ${selectedFoods[cat].includes(f.id) ? (cat==='proteins'?'bg-blue-900/20 border-blue-500':cat==='carbs'?'bg-amber-900/20 border-amber-500':'bg-red-900/20 border-red-500') : 'bg-neutral-900 border-neutral-800 hover:border-neutral-600'}`}>
                        <div className="flex items-center justify-between"><span className="text-xs font-bold text-white uppercase">{uiText(f.name, locale)}</span>
                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${selectedFoods[cat].includes(f.id) ? (cat==='proteins'?'bg-blue-500 border-blue-500':cat==='carbs'?'bg-amber-500 border-amber-500':'bg-red-500 border-red-500') : 'border-neutral-600'}`}>{selectedFoods[cat].includes(f.id) && <CheckCircle2 size={10} className="text-black"/>}</div></div>
                        <span className="text-[9px] font-mono text-neutral-500 mt-1">{f.bv}</span>
                        <input type="checkbox" className="hidden" checked={selectedFoods[cat].includes(f.id)} onChange={() => toggleFoodSelection(cat, f.id)} />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <button onClick={handleCompileDiet} disabled={isGeneratingDiet || selectedFoods.proteins.length < 2 || selectedFoods.carbs.length < 2 || selectedFoods.fats.length < 2} className="w-full bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-widest text-sm py-5 rounded-2xl transition-all shadow-[0_0_30px_rgba(245,158,11,0.3)] disabled:opacity-50 flex items-center justify-center gap-3">
              {isGeneratingDiet ? <Loader2 size={24} className="animate-spin"/> : <><Utensils size={24}/>{uiText(" Generar Mi Dieta y Enviar a Coach", locale)}</>}
            </button>
            <button type="button" onClick={() => navigate('/client')} className="mt-4 flex w-full items-center justify-center gap-2 text-neutral-400 hover:text-white transition-colors text-[10px] font-black uppercase tracking-widest"><ArrowLeft size={16} />{uiText(" Volver al Portal", locale)}</button>
          </div>
        </div>
      )}

      {/* 🔮 MODAL DE BANNERS DINÁMICOS */}
      {selectedAlertModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`bg-[#111] border rounded-3xl max-w-md w-full p-6 shadow-2xl relative genesis-enter-scale ${getAlertClasses(selectedAlertModal.color).border}`}>
            <button type="button" aria-label={uiText("Cerrar", locale)} onClick={() => setSelectedAlertModal(null)} className="absolute top-4 right-4 text-neutral-500 hover:text-white"><X size={20}/></button>
            <div className={`w-12 h-12 rounded-xl mb-4 flex items-center justify-center border ${getAlertClasses(selectedAlertModal.color).bg} ${getAlertClasses(selectedAlertModal.color).border} ${getAlertClasses(selectedAlertModal.color).text}`}><Bell size={20}/></div>
            <h2 className={`text-lg font-black uppercase mb-2 ${getAlertClasses(selectedAlertModal.color).text}`}>{selectedAlertModal.title}</h2>
            <p className="text-sm font-mono text-neutral-300 leading-relaxed whitespace-pre-wrap">{selectedAlertModal.desc}</p>
          </div>
        </div>
      )}

      {/* 🧰 MODAL DINÁMICO DE HERRAMIENTAS DEL COACH */}
      {selectedToolModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`bg-[#111] border border-blue-900/50 rounded-3xl w-full p-6 sm:p-8 shadow-[0_0_50px_rgba(37,99,235,0.1)] relative max-h-[90vh] overflow-y-auto ${selectedToolModal.showChart && coachChart?.enabled ? 'max-w-4xl' : 'max-w-2xl'}`}>
            <button type="button" aria-label={uiText("Cerrar", locale)} onClick={() => setSelectedToolModal(null)} className="absolute top-4 right-4 text-neutral-500 hover:text-white"><X size={20}/></button>
            <h2 className="text-xl font-black uppercase text-blue-400 mb-6 flex items-center gap-3">
              <DynamicIcon name={selectedToolModal.icon} size={24}/> {selectedToolModal.title}
            </h2>

            {selectedToolModal.showChart && coachChart?.enabled && activeChartData && (
              <div className="w-full h-[300px] bg-black/50 rounded-2xl p-4 border border-neutral-800 mb-6">
                {coachChart.type === 'bar' ? (
                  <Bar data={activeChartData} options={dynamicChartOptions} />
                ) : (
                  <Line data={activeChartData} options={dynamicChartOptions} />
                )}
              </div>
            )}

            <div className="prose prose-invert prose-sm font-mono text-neutral-300 whitespace-pre-wrap leading-relaxed">
              {selectedToolModal.content}
            </div>
          </div>
        </div>
      )}


      {/* -------------------- INTERFAZ PRINCIPAL DEL ATLETA -------------------- */}
      <div className="absolute top-0 left-0 w-full h-96 opacity-10 pointer-events-none z-0" style={{ background: `linear-gradient(180deg, ${theme?.brandColor || '#f59e0b'} 0%, transparent 100%)` }}></div>
      <nav className="relative z-10 border-b border-neutral-800 bg-[#0a0a0a]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <button onClick={() => navigate('/client')} className="flex items-center gap-2 text-neutral-400 hover:text-white transition-colors text-[10px] font-black uppercase tracking-widest"><ArrowLeft size={16} />{uiText(" Volver al Portal", locale)}</button>
        </div>
      </nav>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 relative z-10 space-y-6">
        {athlete?.id && <NutritionSurvey key={athlete.id} athleteId={athlete.id} />}
        <WomensPerformanceContext athlete={athlete} focus="NUTRITION" />

        {/* ENCABEZADO Y ESTADO */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-[#111] border border-neutral-800 rounded-3xl p-6 shadow-xl">
          <div className="text-center sm:text-left">
            <h1 className="text-2xl font-black uppercase tracking-tight flex items-center justify-center sm:justify-start gap-2">
              <Utensils style={{ color: theme?.brandColor || '#f59e0b' }} size={24}/>{uiText(" El Arquitecto", locale)}</h1>
            <p className="text-xs text-neutral-400 font-mono mt-1">{uiText("Coach: ", locale)}<strong className="text-white">{coachName}</strong></p>
          </div>
          <div className={`px-4 py-2 rounded-full flex items-center gap-2 text-[10px] font-black uppercase tracking-widest border ${routineStatus === 'APPROVED' ? 'bg-green-500/10 text-green-500 border-green-500/30' : 'bg-yellow-500/10 text-yellow-500 border-yellow-500/30'}`}>
            {routineStatus === 'APPROVED' ? <><ShieldCheck size={14}/>{uiText(" Aprobado por Coach", locale)}</> : <><Timer size={14}/>{uiText(" En Auditoría Clínica", locale)}</>}
          </div>
        </div>

        {nutritionProgramResolved && nutritionProgramAvailable && legacyEditsNotice ? (
          <div role="status" data-testid="legacy-edits-notice" className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-100">
            <p className="font-bold">{uiText("Tu coach activó un programa de nutrición mientras editabas.", locale)}</p>
            <p className="mt-1 text-xs text-amber-200">{uiText("Lo que habías escrito en la recalibración o en el laboratorio de alimentos NO se guardó y ya no se puede guardar desde esta pantalla: tu plan ahora es el que aprueba tu coach. Si algún dato te importa, díselo a tu coach.", locale)}</p>
            <ul className="mt-2 list-disc pl-5 text-xs text-amber-200">
              {legacyEditsNotice.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <button type="button" data-testid="legacy-edits-dismiss" onClick={() => setLegacyEditsNotice(null)} className="mt-3 rounded-lg border border-amber-500/40 px-3 py-1 text-xs font-bold">{uiText("Entendido", locale)}</button>
          </div>
        ) : null}

        {nutritionProgramResolved && nutritionProgramAvailable ? <NutritionEffectivePlan athleteId={athlete?.id} /> : null}

        {/* Con programa: las alertas generales del coach se conservan y el calendario heredado queda como histórico */}
        {nutritionProgramResolved && nutritionProgramAvailable ? alertsBlock : null}
        {nutritionProgramResolved && nutritionProgramAvailable && athlete?.b2c_plan === 'ELITE' && routineStatus === 'APPROVED' && hasLegacyCalendar({ weekly_calendar: customWeeklyCalendar })
          ? <LegacyNutritionHistory audience="athlete" calendar={customWeeklyCalendar} athleteName={athlete?.full_name} brandInstagram={brandInstagram} /> : null}

        {!nutritionProgramAvailable && <>
        {/* MACROS GLOBALES (legacy solo si no hay programa nutricional versionado) */}
        <div className="bg-[#111] border border-neutral-800 rounded-3xl p-6 shadow-xl relative">
          {routineStatus !== 'APPROVED' && (
             <div className="absolute inset-0 z-20 bg-[#0a0a0a]/60 backdrop-blur-sm flex flex-col items-center justify-center rounded-3xl">
                <ShieldCheck size={32} className="text-yellow-500 mb-2" />
                <span className="text-[10px] font-black text-yellow-500 uppercase tracking-widest bg-yellow-500/10 px-3 py-1 rounded-full border border-yellow-500/20">{uiText("Auditando Algoritmo...", locale)}</span>
             </div>
          )}
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-sm font-black uppercase tracking-widest text-neutral-400 flex items-center gap-2"><Target size={18} style={{ color: theme?.brandColor || '#f59e0b' }}/>{uiText(" Requerimiento Base Diario", locale)}</h2>
            <span className="text-xl font-black font-mono text-white bg-neutral-900 px-4 py-1 rounded-xl border border-neutral-800" data-testid="arquitecto-kcal">{shownMacro(macros.calories)} <span className="text-[10px] text-neutral-500">{uiText("KCAL", locale)}</span></span>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-black border border-neutral-800 rounded-2xl p-4 text-center"><span className="text-[9px] font-black uppercase tracking-widest text-blue-400 block mb-1">{uiText("Proteína", locale)}</span><span className="text-xl font-black font-mono text-white">{shownMacro(macros.protein, 'g')}</span></div>
            <div className="bg-black border border-neutral-800 rounded-2xl p-4 text-center"><span className="text-[9px] font-black uppercase tracking-widest text-amber-500 block mb-1">{uiText("Carbos", locale)}</span><span className="text-xl font-black font-mono text-white">{shownMacro(macros.carbs, 'g')}</span></div>
            <div className="bg-black border border-neutral-800 rounded-2xl p-4 text-center"><span className="text-[9px] font-black uppercase tracking-widest text-red-400 block mb-1">{uiText("Grasas", locale)}</span><span className="text-xl font-black font-mono text-white">{shownMacro(macros.fats, 'g')}</span></div>
          </div>
          {macroReview && <p role="note" data-testid="arquitecto-macro-review" className="mt-4 rounded-xl border border-amber-500/30 p-3 text-xs text-amber-200">{String(macroReview.reason || '').startsWith('GOAL_') ? goalReviewMessage(athlete?.goal, locale) : uiText("No hay peso registrado: el requerimiento se mostrará cuando lo registres.", locale)}</p>}
        </div>

        {alertsBlock}

        {/* CALENDARIO VIP */}
        <div className={`border rounded-3xl transition-all duration-500 shadow-xl overflow-hidden ${athlete?.b2c_plan === 'ELITE' ? 'bg-[#111] border-amber-500/30' : 'bg-black/50 border-neutral-800 opacity-60'}`}>
          <div role="button" tabIndex={0} aria-expanded={athlete?.b2c_plan === 'ELITE' ? vipExpanded : undefined} onClick={() => athlete?.b2c_plan === 'ELITE' ? setVipExpanded(!vipExpanded) : alert(uiText("Función exclusiva VIP.", locale))} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.click(); } }} className="p-6 flex items-center justify-between cursor-pointer hover:bg-white/5 transition-colors">
            <div className="flex items-center gap-4">
              <div className={`w-12 h-12 rounded-full flex items-center justify-center border shrink-0 ${athlete?.b2c_plan === 'ELITE' ? 'bg-amber-500/10 border-amber-500/30 text-amber-500' : 'bg-neutral-900 border-neutral-700 text-neutral-500'}`}><Calendar size={24}/></div>
              <div>
                <h2 className="text-sm font-black uppercase tracking-widest text-white flex items-center gap-2">{uiText("Calendario Nutricional Semanal ", locale)}{athlete?.b2c_plan === 'ELITE' && <span className="bg-amber-500 text-black text-[8px] px-2 py-0.5 rounded-sm">{uiText("VIP", locale)}</span>}</h2>
                <p className="text-[10px] font-mono text-neutral-400 mt-1">{uiText("El detalle exacto de tus comidas, días y pesos en báscula.", locale)}</p>
              </div>
            </div>
            {athlete?.b2c_plan === 'ELITE' && (vipExpanded ? <ChevronUp className="text-amber-500" /> : <ChevronDown className="text-amber-500" />)}
          </div>

          {vipExpanded && athlete?.b2c_plan === 'ELITE' && (
            <div className="relative p-6 pt-0 genesis-enter border-t border-amber-500/20 mt-2">

              {routineStatus !== 'APPROVED' && (
                <div className="absolute inset-0 z-20 bg-[#0a0a0a]/80 backdrop-blur-[8px] flex flex-col items-center justify-center rounded-b-3xl">
                  <div className="bg-black/90 border border-amber-500/30 p-8 rounded-3xl text-center shadow-2xl max-w-md mx-4 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-1 bg-amber-500 animate-pulse"></div>
                    <Lock size={48} className="text-amber-500 mx-auto mb-4 opacity-80" />
                    <h3 className="text-lg font-black text-white uppercase tracking-widest mb-2">{uiText("Protocolo en Auditoría", locale)}</h3>
                    <p className="text-xs font-mono text-neutral-400 leading-relaxed mb-4">{uiText("Hemos recibido tus datos y la IA generó el borrador. ", locale)}<br/><br/>{uiText("El Coach ", locale)}<strong>{coachName}</strong>{uiText(" está evaluándolo para asegurar que las porciones sean perfectas y seguras para ti.", locale)}</p>
                    <div className="inline-flex items-center gap-2 bg-amber-500/10 text-amber-500 border border-amber-500/30 px-4 py-2 rounded-full">
                      <Loader2 size={14} className="animate-spin" />
                      <span className="text-[10px] font-bold uppercase tracking-widest">{uiText("Esperando Aprobación", locale)}</span>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex gap-2 mb-6 mt-4">
                <button onClick={async () => {
                  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
                    import('jspdf'),
                    import('jspdf-autotable'),
                  ]);
                  const doc = new jsPDF('landscape'); doc.setFillColor(10, 10, 10); doc.rect(0, 0, 300, 30, 'F'); doc.setTextColor(245, 158, 11); doc.setFontSize(18); doc.text('CALENDARIO NUTRICIONAL VIP', 14, 20);
                  const rows = customWeeklyCalendar.map(r => [r.day, r.meal, r.food, r.scale, r.macros, r.reason]);
                  autoTable(doc, { startY: 40, head: [['Día', 'Comida', 'Alimentos Sugeridos', 'Gr. Báscula', 'Aporte Macros', 'Justificación Clínica']], body: rows, theme: 'grid', styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [20, 20, 20], textColor: [245, 158, 11] }, columnStyles: { 0: { fontStyle: 'bold' }, 4: { fontStyle: 'bold', textColor: [59, 130, 246] } } });
                  drawPdfBrandFooter(doc, { instagram: brandInstagram });
                  doc.save(`Calendario_VIP_${athlete?.full_name?.replace(/\s+/g, '_')}.pdf`);
                }} disabled={routineStatus !== 'APPROVED'} className="bg-red-500/10 text-red-500 border border-red-500/30 hover:bg-red-500 hover:text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors flex items-center gap-2 disabled:opacity-30 disabled:cursor-not-allowed"><FileText size={14}/>{uiText(" PDF", locale)}</button>
                <button onClick={async () => {
                  const XLSX = await import('xlsx');
                  const rows = customWeeklyCalendar.map(r => ({ 'Día': r.day, 'Comida': r.meal, 'Alimentos Recomendados': r.food, 'Gramaje en Báscula': r.scale, 'Aporte Real (Macros)': r.macros, 'Propósito Clínico': r.reason }));
                  const ws = XLSX.utils.json_to_sheet(rows); ws['!cols'] = [{wch: 10}, {wch: 10}, {wch: 35}, {wch: 25}, {wch: 20}, {wch: 40}];
                  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Calendario VIP"); XLSX.writeFile(wb, `Calendario_VIP_${athlete?.full_name?.replace(/\s+/g, '_')}.xlsx`);
                }} disabled={routineStatus !== 'APPROVED'} className="bg-green-500/10 text-green-500 border border-green-500/30 hover:bg-green-500 hover:text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors flex items-center gap-2 disabled:opacity-30 disabled:cursor-not-allowed"><FileSpreadsheet size={14}/>{uiText(" Excel", locale)}</button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-neutral-800">
                <table className="w-full text-left font-mono text-[10px] whitespace-nowrap min-w-[800px]">
                  <thead className="bg-neutral-900 text-neutral-400 uppercase tracking-widest">
                    <tr><th className="p-4">{uiText("Día", locale)}</th><th className="p-4">{uiText("Comida", locale)}</th><th className="p-4">{uiText("Alimentos (Tus Favoritos)", locale)}</th><th className="p-4">{uiText("Peso Estimado", locale)}</th><th className="p-4 text-amber-500">{uiText("Macros", locale)}</th><th className="p-4">{uiText("Justificación", locale)}</th></tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/50">
                    {(customWeeklyCalendar || []).map((row, i) => (
                      <tr key={i} className="hover:bg-white/5 transition-colors">
                        <td className="p-4 font-bold text-white">{row.day}</td>
                        <td className="p-4 text-neutral-300">{row.meal}</td>
                        <td className="p-4 text-white font-bold">{row.food}</td>
                        <td className="p-4 text-neutral-400">{row.scale}</td>
                        <td className="p-4 text-amber-500 font-bold bg-amber-500/5">{row.macros}</td>
                        <td className="p-4 text-neutral-500 text-[9px] truncate max-w-[200px]" title={row.reason}>{row.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        </>}

        {/* 5️⃣ CAJA DE HERRAMIENTAS DINÁMICA (CREADAS POR EL COACH) */}
        <div>
          <h3 className="text-[10px] font-black uppercase tracking-widest text-neutral-500 mb-3 px-2">{uiText("Caja de Herramientas Clínicas", locale)}</h3>
          {coachTools.length === 0 ? (
            <p className="text-xs text-neutral-600 font-mono italic px-2">{uiText("El coach aún no ha añadido herramientas.", locale)}</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {coachTools.map(tool => (
                <button
                  key={tool.id}
                  onClick={() => setSelectedToolModal(tool)}
                  className="bg-neutral-900 border border-neutral-800 hover:border-blue-500 hover:bg-blue-500/10 rounded-xl p-4 flex flex-col items-center justify-center gap-2 transition-all group"
                >
                  <DynamicIcon name={tool.icon} className="text-neutral-500 group-hover:text-blue-400" />
                  <span className="text-[9px] font-black uppercase tracking-widest text-neutral-400 group-hover:text-white truncate w-full text-center">
                    {tool.shortTitle}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

      </main>
    </div>
  );
}
