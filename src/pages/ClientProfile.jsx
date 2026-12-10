import CoachExerciseLibrary from '../components/CoachExerciseLibrary';
import { MUSCLE_GROUPS, exerciseDisplayName, groupLabel, regionLabel } from '../data/coachExerciseCatalog';
import { insertCatalogExercise, routineDayAtOffset, routineDraftIssue, updateDraftExercise } from '../utils/coachRoutineDraft';
import ProtocolStatusHelp from '../components/ProtocolStatusHelp';
import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import GoalChangePanel from '../components/GoalChangePanel';
import ProtocolReassessmentPanel from '../components/ProtocolReassessmentPanel';
import { routineStatusOptions } from '../utils/evaluationContract.js';
import AthleteStatisticsCard from '../components/AthleteStatisticsCard';
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { PROFILE_TABS, paramForView, viewFromParam } from '../utils/commandCenterViews.js';
import { supabase } from '../supabaseClient';
import {
  ArrowLeft, User, Image as ImageIcon, BarChart3, Activity, Loader2,
  Dumbbell, CheckCircle2, Lock, Plus, MessageSquareQuote, Utensils,
  Target, LayoutDashboard, Camera,
  Save, Calendar, FileText, FileSpreadsheet, Edit3, Bell,
  X, Medal
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { brandInstagramFor } from '../utils/instagramHandle.js';
import { drawPdfBrandFooter } from '../utils/pdfBrandFooter.js';
import NutritionVersionsPanel from '../components/NutritionVersionsPanel';
import TrainingDraftPanel from '../components/TrainingDraftPanel';
import {
  centimetersToFeetInches,
  formatMeasurementInput,
  kilogramsToPounds,
} from '../core/measurementUnits';
import CoachMonitoringPanel from '../components/CoachMonitoringPanel';
import { WomensPerformanceCoach } from '../components/WomensPerformanceContext';
import TrainingExecutionReport from '../components/TrainingExecutionReport';
import { TrainingInsightsSummary } from '../components/TrainingInsightsPanel';
import { createEvidenceSignedUrl } from '../services/evidenceStorageService';

// 🔥 IMPORTACIONES CLAVE CORREGIDAS PARA EL PDF Y EXCEL
import LegacyNutritionHistory from '../components/LegacyNutritionHistory';
import { hasLegacyCalendar } from '../utils/legacyNutritionExport';
import { OPEN_PROGRAM_MESSAGE, describeConcurrencyError, isNoRows, isOpenProgramExists, requireWrittenRow } from '../utils/writeResult';
import { canCoachEditTraining, canCoachUseEliteModule } from '../core/entitlements/appEligibility.js';
import { getSellableAthletePlans } from '../core/plans/planDefinitions.js';
import { ATHLETE_LIMIT_MESSAGE, CUSTOM_PLAN_STUDY_MESSAGE, buildCustomPlanStudyRequest, capacityFromServer, describeAthleteLimitError } from '../utils/coachCapacity.js';
import { programActivationConfirmText, programPlanLabel, programSummaryText } from '../utils/programActivationText.js';
import { goalLabel, goalNeedsClarification, goalReviewMessage } from '../utils/goalContract.js';
import { legacyMacroTotals } from '../utils/legacyMacros.js';
import ProgressZipButton from '../components/ProgressZipButton';
import { BootTask } from '../components/session/BootIndicator.jsx';

// F7.4 de diciembre: «Otorgar insignia» (Coach Élite) se descarga y lee datos solo al pulsarlo; abrir la ficha no lo carga.
const AwardBadgeDialog = lazy(() => import('../components/badges/AwardBadgeDialog.jsx'));

const roundToHalf = (num) => Math.round(num * 2) / 2;

// Íconos disponibles para que el Coach personalice sus botones
const AVAILABLE_ICONS = [
  { id: 'Activity', name: 'Gráfica / Estudio' },
  { id: 'ShoppingCart', name: 'Carrito / Pesaje' },
  { id: 'Beaker', name: 'Ciencia / Hacks' },
  { id: 'Info', name: 'Información / Teoría' },
  { id: 'ShieldCheck', name: 'Seguridad / Reglas' },
  { id: 'FileText', name: 'Documento / Recetas' },
  { id: 'Zap', name: 'Energía / Tips' },
  { id: 'Flame', name: 'Fuego / Quemadores' }
];

const DEFAULT_CHART = {
  enabled: true, type: 'line', yAxisLabel: 'Masa Muscular (Kg)',
  labels: 'Semana 0, Semana 2, Semana 4, Semana 6, Semana 8, Semana 10, Semana 12',
  datasets: [
    { id: '1', label: 'Grupo A (Peri-Entreno)', data: '0, 0.7, 1.5, 2.3, 3.0, 3.7, 4.2', color: 'blue' },
    { id: '2', label: 'Grupo B (Control)', data: '0, 0.2, 0.4, 0.6, 0.8, 0.9, 1.1', color: 'slate' }
  ]
};


const generateDefaultWeeklyCalendar = (meals) => {
  const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const calendar = [];
  days.forEach(day => {
    meals.forEach((m, idx) => {
      let foodItem = ""; let scaleGrams = ""; let why = "";
      if(idx === 0) { foodItem = "Huevos Enteros + Claras extras"; scaleGrams = `${Math.floor(m.f/5)} Ent + ${Math.round(m.p/3.6)} Clar`; why = "Alto valor biológico al despertar"; }
      if(idx === 1) { foodItem = day === 'Lunes' || day === 'Miércoles' || day === 'Viernes' ? "Pechuga de Pollo + Arroz Jazmín" : "Pescado Blanco + Papa/Camote"; scaleGrams = `${Math.round(m.p*4.5)}g Prot / ${Math.round(m.c*3.5)}g Carb`; why = "Carbohidratos complejos para energía sostenida"; }
      if(idx === 2) { foodItem = "Aislado de Suero + Crema de Arroz"; scaleGrams = `${roundToHalf(m.p/25)} scoop(s) / ${Math.round(m.c*1.2)}g Crema`; why = "Absorción ultra-rápida (Peri-Entrenamiento)"; }
      if(idx === 3) { foodItem = "Carne Magra o Lomo + Aguacate"; scaleGrams = `${Math.round(m.p*4.8)}g Carne / ${Math.round(m.f*6.6)}g Aguacate`; why = "Grasas saludables post-entrenamiento lejano"; }
      if(idx === 4) { foodItem = "Queso Cottage + Almendras"; scaleGrams = `${Math.round(m.p*8.3)}g Cottage / ${Math.round(m.f*2)}g Almendras`; why = "Caseína (Digestión nocturna lenta)"; }
      calendar.push({ day, meal: `Comida ${idx + 1}`, food: foodItem, scale: scaleGrams, macros: `${m.p}g P | ${m.c}g C | ${m.f}g G`, reason: why });
    });
  });
  return calendar;
};

// Puerta del plan versionado: cualquier programa con nutrición (NUTRITION o BOTH, en cualquier estado). La decide el servidor (RLS incluida).
async function queryNutritionGate(athleteProfileId) {
  try {
    const { data, error } = await supabase
      .from('athlete_programs')
      .select('id')
      .eq('athlete_id', athleteProfileId)
      .in('service_focus', ['NUTRITION', 'BOTH'])
      .limit(1)
      .maybeSingle();
    return { has: Boolean(data), error: error || null };
  } catch (error) {
    return { has: false, error };
  }
}

// Avisos cuando el servidor rechaza la escritura heredada (GENESIS_NUTRITION_LEGACY_FROZEN). Nada se reintenta solo.
const FROZEN_NOT_SAVED = 'Este atleta ya usa el plan versionado, así que los cambios de macros y calendario heredados NO se guardaron. '
  + 'Tus ediciones de alertas, herramientas y gráfica siguen en pantalla y TODAVÍA NO se han guardado: ya puedes guardarlas con «Guardar alertas, herramientas y gráfica». ';
const FROZEN_MESSAGE_CONFIRMED = `${FROZEN_NOT_SAVED}El plan que ve el atleta se edita en «Versiones del plan nutricional», que se vuelve a cargar ahora.`;
const FROZEN_MESSAGE_UNCONFIRMED = `${FROZEN_NOT_SAVED}No se pudo confirmar la carga de «Versiones del plan nutricional»: si no aparece, guarda tus ediciones y recarga la página.`;

// La ficha se monta UNA vez por atleta de la ruta (key = :id): al cambiar de atleta se descarta todo el estado anterior
// (datos, editor, pestañas) y cualquier respuesta tardía de una carga anterior se aplica a una instancia ya desmontada,
// por lo que no puede reintroducir datos ni acciones de otro atleta.
// F7.1: la pestaña vive en la URL (?tab=): cambiar de pestaña la actualiza, y recargar o usar Atrás/Adelante la conserva sin
// volver a montar la ficha (la clave ya no incluye la pestaña; sigue incluyendo el atleta y el alcance de ?evaluar=).
// F7.6: identificador de borrador aceptado en ?borrador= (cualquier otro valor se ignora).
const DRAFT_PARAM_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default function ClientProfile() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  // Enlaces de la bandeja «Hoy» (F4) y del resto de la app: pestaña explícita; cualquier otro valor abre «General».
  const activeTab = viewFromParam(PROFILE_TABS, searchParams.get('tab'));
  const selectTab = useCallback((tab) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('tab', paramForView(PROFILE_TABS, tab) || 'overview');
      return next;
    });
  }, [setSearchParams]);
  // EVAL: ?evaluar=nutrition|training abre «Actualizar evaluación» con ese alcance preseleccionado.
  const initialEvaluation = ['nutrition', 'training'].includes(searchParams.get('evaluar')) ? searchParams.get('evaluar') : null;
  // F7.6: ?borrador=<id> (desde «Hoy») lleva al borrador automático exacto de la pestaña; no vuelve a montar la ficha.
  const focusDraft = DRAFT_PARAM_RE.test(searchParams.get('borrador') || '') ? searchParams.get('borrador') : null;
  return <ClientProfileContent key={`${id}:${initialEvaluation || ''}`} activeTab={activeTab} setActiveTab={selectTab} initialEvaluation={initialEvaluation} focusDraft={focusDraft} />;
}

function ClientProfileContent({ activeTab, setActiveTab, initialEvaluation = null, focusDraft = null }) {
  const { locale } = useLocale();
  const { id } = useParams();
  const navigate = useNavigate();
  const { theme } = useTheme();

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [athlete, setAthlete] = useState(null);
  // F7.2b: Instagram de la marca Élite del coach autorizado de este atleta, de la marca ya cargada (cero peticiones).
  const brandInstagram = brandInstagramFor({ theme, athleteCoachId: athlete?.coach_id });
  // Plan B2B del coach que abre la ficha. Las capacidades salen de planDefinitions (F0); el servidor sigue decidiendo.
  const [coachPlan, setCoachPlan] = useState(null);
  const [coachProfileId, setCoachProfileId] = useState(null);
  const [capacityPayload, setCapacityPayload] = useState(null);
  const [studyRequest, setStudyRequest] = useState('idle');
  const canEditTraining = canCoachEditTraining({ coachPlan });
  const canUseDiscipline = canCoachUseEliteModule({ coachPlan, module: 'discipline' });
  const sellablePlans = getSellableAthletePlans(coachPlan);
  // F7.4: misma acción que en «Insignias», con el atleta de la ficha preseleccionado. El servidor vuelve a comprobar plan,
  // asignación y estado; el Super Admin no otorga insignias.
  const canAwardBadges = theme?.role === 'COACH' && coachPlan === 'ELITE' && Boolean(coachProfileId) && athlete?.coach_id === coachProfileId;
  const [badgeDialog, setBadgeDialog] = useState(null);
  const closeBadgeDialog = useCallback(() => setBadgeDialog((state) => (state ? { ...state, open: false } : state)), []);
  const [allPhotos, setAllPhotos] = useState([]);
  const [photoLoadFailed, setPhotoLoadFailed] = useState(false);
  const [signedGalleryUrls, setSignedGalleryUrls] = useState({
    front: null,
    side: null,
    back: null
  });
  const [gallerySigning, setGallerySigning] = useState(false);
  const [gallerySigningError, setGallerySigningError] = useState('');
  const [selectedWeekFilter, setSelectedWeekFilter] = useState(0);

  // ⚡ ANCHOR V4: ESTADO GLOBAL DEL PROTOCOLO
  const [routineStatus, setRoutineStatus] = useState('NEW');

  // 🏋️ ESTADOS ENTRENAMIENTO
  const [editablePlan, setEditablePlan] = useState(null);
  const [coachNote, setCoachNote] = useState('');
  const [activeDayCoach, setActiveDayCoach] = useState(1);
  const [exerciseLibraryTarget, setExerciseLibraryTarget] = useState(null);
  const [calculatedCurrentDay, setCalculatedCurrentDay] = useState(1);

  // EVAL: «Actualizar evaluación» con alcance preseleccionado (desde Nutrición o con ?evaluar=nutrition|training).
  const [evaluationScope, setEvaluationScope] = useState(initialEvaluation);
  const requestEvaluation = (scope) => { setEvaluationScope(scope); setActiveTab('OVERVIEW'); };

  // 🍎 ESTADOS NUTRICIÓN
  const [editProtein, setEditProtein] = useState(0);
  const [editCarbs, setEditCarbs] = useState(0);
  const [editFats, setEditFats] = useState(0);
  // Un campo vacío es «sin dato», no 0: las calorías solo se calculan con los tres valores.
  const editCalories = [editProtein, editCarbs, editFats].some((value) => value === '' || value === null) ? '' : Math.round((editProtein * 4) + (editCarbs * 4) + (editFats * 9));
  // Resultado de la estimación inicial cuando no hay datos suficientes (peso u objetivo): se muestra y no se inventa.
  const [macroReview, setMacroReview] = useState(null);
  const [weeklyCalendar, setWeeklyCalendar] = useState([]);
  const [selectedCalendarDay, setSelectedCalendarDay] = useState('Lunes');
  const [isSavingDiet, setIsSavingDiet] = useState(false);
  const [program, setProgram] = useState(null);
  // Referencia de «ahora» solo para mostrar el vencimiento; se refresca al leer el programa del servidor.
  const [programNowMs, setProgramNowMs] = useState(() => Date.now());
  const [programPlan, setProgramPlan] = useState('IGNICION');
  const [programFocus, setProgramFocus] = useState('TRAINING');
  const [programDurationValue, setProgramDurationValue] = useState(4);
  const [programDurationUnit, setProgramDurationUnit] = useState('WEEK');
  const [programActivating, setProgramActivating] = useState(false);
  const [programError, setProgramError] = useState('');
  const [coachUnitSystem, setCoachUnitSystem] = useState('METRIC');
  // null = sin comprobar (o la comprobación falló); true = usa el plan versionado; false = solo el plan heredado.
  const [usesVersionedNutrition, setUsesVersionedNutrition] = useState(null);
  // Cambia para volver a montar (y recargar) el panel de versiones cuando el servidor confirma que el atleta ya tiene programa de nutrición.
  const [nutritionPanelKey, setNutritionPanelKey] = useState(0);

  // 🧰 ESTADOS CUSTOMIZACIÓN
  const [editAlerts, setEditAlerts] = useState([]);
  const [editTools, setEditTools] = useState([]);
  const [editChart, setEditChart] = useState(DEFAULT_CHART);

  useEffect(() => {
    let cancelled = false;

    const signSelectedGallery = async () => {
      if (activeTab !== 'GALLERY') {
        return;
      }

      const photoSet = allPhotos.find(
        (photo) =>
          photo.week_number === selectedWeekFilter
      );

      // Evita conservar imágenes de otra semana durante el cambio.
      setSignedGalleryUrls({
        front: null,
        side: null,
        back: null
      });

      setGallerySigningError('');

      if (!photoSet) {
        return;
      }

      setGallerySigning(true);

      try {
        const [
          frontResult,
          sideResult,
          backResult
        ] = await Promise.all([
          createEvidenceSignedUrl(
            photoSet.front_path || photoSet.front_url
          ),
          createEvidenceSignedUrl(
            photoSet.side_path || photoSet.side_url
          ),
          createEvidenceSignedUrl(
            photoSet.back_path || photoSet.back_url
          )
        ]);

        if (!cancelled) {
          setSignedGalleryUrls({
            front: frontResult.signedUrl,
            side: sideResult.signedUrl,
            back: backResult.signedUrl
          });
        }

      } catch (error) {
        console.error(
          'Genesis gallery signed URLs:',
          error
        );

        if (!cancelled) {
          setSignedGalleryUrls({
            front: null,
            side: null,
            back: null
          });

          setGallerySigningError(
            error?.message ||
            'No fue posible autorizar temporalmente las fotografías.'
          );
        }

      } finally {
        if (!cancelled) {
          setGallerySigning(false);
        }
      }
    };

    signSelectedGallery();

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    selectedWeekFilter,
    allPhotos
  ]);

  const fetchExpediente = useCallback(async () => {
    let athleteLoaded = false;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const { data: coachData } = await supabase.from('coaches_profile').select('id, b2b_plan').eq('user_id', session.user.id).maybeSingle();
      setCoachPlan(coachData?.b2b_plan ?? null);
      setCoachProfileId(coachData?.id ?? null);

      const { data: preferences, error: preferencesError } = await supabase
        .from('user_preferences')
        .select('coach_admin_unit_system, preferred_unit_system')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if (preferencesError) throw preferencesError;

      setCoachUnitSystem(
        preferences?.coach_admin_unit_system ||
        preferences?.preferred_unit_system ||
        'METRIC'
      );

      const { data: profileData, error: profileError } = await supabase.from('athletes_profile').select('*').or(`id.eq.${id},user_id.eq.${id}`).maybeSingle();
      // Un id que no es UUID (22P02) equivale a «no existe»; cualquier otro error es una carga fallida, no un atleta ausente.
      if (profileError && profileError.code !== '22P02') throw profileError;
      if (!profileData) return setLoading(false);

      athleteLoaded = true;
      setAthlete(profileData);
      // El plan propuesto para activar/renovar debe ser uno que este coach pueda vender (F0); si no, el más alto que sí puede.
      const sellableForCoach = getSellableAthletePlans(coachData?.b2b_plan);
      const clampPlan = (plan) => (sellableForCoach.length === 0 || sellableForCoach.includes(plan) ? plan : sellableForCoach[sellableForCoach.length - 1]);
      const initialPlan = clampPlan(profileData.b2c_plan || 'IGNICION');
      setProgramPlan(initialPlan);
      setProgramFocus(initialPlan === 'IGNICION' ? 'TRAINING' : 'BOTH');

      const { data: programData, error: programLoadError } = await supabase
        .from('athlete_programs')
        .select('id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status')
        .eq('athlete_id', profileData.id)
        .in('status', ['ACTIVE', 'SCHEDULED', 'PAUSED'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (programLoadError) {
        console.warn('No se pudo cargar el programa comercial:', programLoadError);
        setProgram(null);
      } else if (programData) {
        setProgram(programData);
        const programPlanForCoach = clampPlan(programData.package_tier);
        setProgramPlan(programPlanForCoach);
        setProgramFocus(programPlanForCoach === programData.package_tier ? programData.service_focus : (programPlanForCoach === 'IGNICION' ? 'TRAINING' : 'BOTH'));
        setProgramDurationValue(programData.duration_value);
        setProgramDurationUnit(programData.duration_unit);
      }

      // Misma puerta que El Arquitecto: cualquier programa con nutrición (NUTRITION o BOTH, en cualquier estado)
      // lleva al atleta al plan versionado.
      const gate = await queryNutritionGate(profileData.id);
      setUsesVersionedNutrition(gate.error ? null : gate.has);

      // ESTADOS BÁSICOS
      if (profileData.training_plan) setEditablePlan(profileData.training_plan);
      if (profileData.coach_note) setCoachNote(profileData.coach_note);

      // ANCHOR V4: Única fuente de verdad
      setRoutineStatus(profileData.routine_status || 'NEW');

      // CARGA DE CUSTOMIZACIONES B2B
      if (profileData.coach_customizations) {
        setEditAlerts(profileData.coach_customizations.alerts || []);
        setEditTools(profileData.coach_customizations.tools || []);
        setEditChart(profileData.coach_customizations.chart || DEFAULT_CHART);
      } else {
        // Sin personalizaciones guardadas no se siembran alertas ni herramientas de ejemplo: guardarlas las haria pasar por instrucciones del coach.
        setEditAlerts([]);
        setEditTools([]);
        setEditChart(DEFAULT_CHART);
      }

      // CARGA DE NUTRICIÓN Y CALENDARIO
      let initialTotals; let initialMeals;
      if (profileData.custom_macros) {
        setMacroReview(null);
        initialTotals = profileData.custom_macros.totals;
        initialMeals = profileData.custom_macros.meals;
        if (profileData.custom_macros.weekly_calendar?.length > 0) {
          setWeeklyCalendar(profileData.custom_macros.weekly_calendar);
        } else {
          setWeeklyCalendar(generateDefaultWeeklyCalendar(initialMeals));
        }
      } else {
        const base = legacyMacroTotals(profileData.weight, profileData.goal);
        setMacroReview(base.available ? null : base);
        initialTotals = base.available ? base.totals : { protein: '', carbs: '', fats: '' };
        const dist = [ { p: 0.2, c: 0.20, f: 0.25 }, { p: 0.2, c: 0.25, f: 0.30 }, { p: 0.2, c: 0.30, f: 0.00 }, { p: 0.2, c: 0.15, f: 0.25 }, { p: 0.2, c: 0.10, f: 0.20 } ];
        initialMeals = base.available ? dist.map(d => ({ p: Math.round(initialTotals.protein * d.p), c: Math.round(initialTotals.carbs * d.c), f: Math.round(initialTotals.fats * d.f) })) : [];
        setWeeklyCalendar(generateDefaultWeeklyCalendar(initialMeals));
      }

      setEditProtein(initialTotals.protein); setEditCarbs(initialTotals.carbs); setEditFats(initialTotals.fats);

      // CÁLCULO DEL DÍA ACTUAL
      if (programData?.starts_at) {
        const start = new Date(programData.starts_at); start.setHours(0,0,0,0);
        const diffDays = Math.floor((new Date().setHours(0,0,0,0) - start) / (1000 * 60 * 60 * 24));
        if (diffDays >= 0) { const day=routineDayAtOffset(profileData.training_plan,diffDays);setCalculatedCurrentDay(day);setActiveDayCoach(day); }
      }

      const { data: photosData, error: photosError } = await supabase.from('athlete_photos').select('*').eq('athlete_id', profileData.id).order('week_number', { ascending: true });
      setPhotoLoadFailed(Boolean(photosError));
      setAllPhotos(photosData || []);

    } catch (error) {
      console.error("Error:", error);
      // Sin el atleta cargado no hay nada que mostrar: se informa la falla (con reintento) en vez de «no encontrado».
      if (!athleteLoaded) setLoadFailed(true);
    } finally { setLoading(false); }
  }, [id]);

  // La carga se difiere un microtask (mismo patrón que NutritionEffectivePlan) y se cancela al desmontar.
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void fetchExpediente();
    });
    return () => { active = false; };
  }, [fetchExpediente]);

  const formatCoachWeight = (weightKg) => {
    const numericWeight = Number.parseFloat(weightKg);
    if (!Number.isFinite(numericWeight) || numericWeight <= 0) return 'N/A';
    return coachUnitSystem === 'IMPERIAL'
      ? `${formatMeasurementInput(kilogramsToPounds(numericWeight))} lb`
      : `${formatMeasurementInput(numericWeight)} kg`;
  };

  const formatCoachHeight = (heightCm) => {
    const numericHeight = Number.parseFloat(heightCm);
    if (!Number.isFinite(numericHeight) || numericHeight <= 0) return 'N/A';

    if (coachUnitSystem === 'IMPERIAL') {
      const imperialHeight = centimetersToFeetInches(numericHeight);
      return imperialHeight
        ? `${imperialHeight.feet} ft ${imperialHeight.inches} in`
        : 'N/A';
    }

    return `${formatMeasurementInput(numericHeight, 0)} cm`;
  };

  const handleCalendarCellChange = (indexInArray, field, value) => {
    const updated = [...weeklyCalendar]; updated[indexInArray][field] = value; setWeeklyCalendar(updated);
  };

  // 🔔 FUNCIONES BANNERS
  const handleAddAlert = () => setEditAlerts([...editAlerts, { id: `alert_${Date.now()}`, color: 'amber', title: 'Nueva Alerta', desc: 'Instrucción para el atleta...' }]);
  const handleRemoveAlert = (id) => setEditAlerts(editAlerts.filter(a => a.id !== id));
  const handleAlertChange = (id, field, value) => setEditAlerts(editAlerts.map(a => a.id === id ? { ...a, [field]: value } : a));

  // 🧰 FUNCIONES HERRAMIENTAS
  const handleAddTool = () => {
    if (editTools.length >= 6) return alert(uiText("Máximo 6 herramientas permitidas.", locale));
    setEditTools([...editTools, { id: `tool_${Date.now()}`, icon: 'Info', shortTitle: 'Botón', title: 'Título Modal', content: 'Contenido...', showChart: false }]);
  };
  const handleRemoveTool = (id) => setEditTools(editTools.filter(t => t.id !== id));
  const handleToolChange = (id, field, value) => setEditTools(editTools.map(t => t.id === id ? { ...t, [field]: value } : t));

  // 📈 FUNCIONES GRÁFICA
  const handleChartChange = (field, value) => setEditChart({ ...editChart, [field]: value });
  const handleAddDataset = () => {
    if (editChart.datasets.length >= 4) return alert(uiText("Máximo 4 líneas/barras para no saturar.", locale));
    setEditChart({ ...editChart, datasets: [...editChart.datasets, { id: `ds_${Date.now()}`, label: 'Nueva Serie', data: '0, 1, 2, 3', color: 'blue' }] });
  };
  const handleRemoveDataset = (id) => setEditChart({ ...editChart, datasets: editChart.datasets.filter(d => d.id !== id) });
  const handleDatasetChange = (id, field, value) => setEditChart({ ...editChart, datasets: editChart.datasets.map(d => d.id === id ? { ...d, [field]: value } : d) });

  // ⚡ ANCHOR V4: CAMBIAR ESTADO GLOBAL DEL PROTOCOLO
  const handleStatusChange = async (newStatus) => {
    try {
      requireWrittenRow(await supabase.from('athletes_profile').update({ routine_status: newStatus }).eq('id', athlete.id).select('id'));
      setRoutineStatus(newStatus);
      setAthlete({ ...athlete, routine_status: newStatus });
      alert(newStatus === 'APPROVED' ? "✅ Expediente APROBADO y Desbloqueado." : uiText("🔒 Expediente en AUDITORÍA y Bloqueado.", locale));
    } catch(err) { alert(String(err?.message || '').includes('GENESIS_ROUTINE_RESET_RETIRED') ? uiText("Volver a «Nuevo» ya no está disponible: no reinicia la evaluación y ocultaba la rutina aprobada. Para pedir datos nuevos usa «Actualizar evaluación» en General.", locale) : isNoRows(err) ? uiText("No se guardó nada: el servidor no aplicó el cambio de estado (puede que este atleta ya no esté asignado a ti). El estado mostrado no cambió; recarga la página.", locale) : describeConcurrencyError(err) || uiText("Error al cambiar estado: ", locale) + err.message); }
  };

  // Vuelve a leer la puerta del plan versionado SIN recargar la pantalla (así no se pierden las ediciones sin guardar). El servidor manda:
  // - serverSaysNutrition (el servidor respondió FROZEN): hay programa de nutrición aunque esta lectura falle o no devuelva fila.
  // - expectNutrition (la RPC confirmó la activación de un programa con nutrición): si la lectura falla o no devuelve fila NO se sabe el estado,
  //   así que la bandera queda en «sin comprobar» (null) y no se permiten escrituras heredadas hasta verificarlo recargando la página.
  // - sin pistas: una lectura sin fila significa que no hay programa de nutrición (false); si falla, null.
  // Si la puerta queda en true se vuelve a montar el panel de versiones; que el panel cargue bien lo informa el propio panel.
  const refreshNutritionGate = async (athleteProfileId, { serverSaysNutrition = false, expectNutrition = false } = {}) => {
    const gate = await queryNutritionGate(athleteProfileId);
    let has;
    if (!gate.error && gate.has) has = true;
    else if (serverSaysNutrition) has = true;
    else if (gate.error || expectNutrition) has = null;
    else has = false;
    setUsesVersionedNutrition(has);
    if (has === true) setNutritionPanelKey((key) => key + 1);
    return { has, confirmed: !gate.error && gate.has };
  };

  // 🍎 GUARDAR NUTRICIÓN Y UI
  const handleSaveNutritionOverride = async () => {
    setIsSavingDiet(true);
    try {
      if (usesVersionedNutrition !== false) {
        if (usesVersionedNutrition === null) throw new Error('No se pudo comprobar el plan de este atleta. Recarga la página.');
        // Con programa de nutrición, los macros y el calendario heredados no se tocan (no se envían en la escritura).
        // Se guardan las alertas generales, la caja de herramientas y la gráfica, que siguen visibles para el atleta.
        const next = { ...(athlete.coach_customizations || {}), alerts: editAlerts, tools: editTools, chart: editChart };
        requireWrittenRow(await supabase.from('athletes_profile').update({ coach_customizations: next }).eq('id', athlete.id).select('id'));
        setAthlete({ ...athlete, coach_customizations: next });
        alert(uiText("✅ Alertas, herramientas y gráfica guardadas. El plan nutricional que ve el atleta es el de «Versiones del plan nutricional».", locale));
        return;
      }
      if ([editProtein, editCarbs, editFats].some((value) => value === '' || value === null || !Number.isFinite(Number(value)))) {
        alert(uiText("Completa proteína, carbohidratos y grasas antes de guardar.", locale));
        return;
      }
      const dist = [ { p: 0.2, c: 0.20, f: 0.25 }, { p: 0.2, c: 0.25, f: 0.30 }, { p: 0.2, c: 0.30, f: 0.00 }, { p: 0.2, c: 0.15, f: 0.25 }, { p: 0.2, c: 0.10, f: 0.20 } ];
      const newMeals = dist.map(d => ({ p: Math.round(editProtein * d.p), c: Math.round(editCarbs * d.c), f: Math.round(editFats * d.f) }));
      const custom_macros = { totals: { calories: editCalories, protein: editProtein, carbs: editCarbs, fats: editFats }, meals: newMeals, weekly_calendar: weeklyCalendar };
      const coach_customizations = { alerts: editAlerts, tools: editTools, chart: editChart };

      requireWrittenRow(await supabase.from('athletes_profile').update({
        custom_macros: custom_macros, coach_customizations: coach_customizations
      }).eq('id', athlete.id).select('id'));
      alert([uiText("✅ Módulo Nutricional Guardado. Asegúrate de tener el \"Estado Global\" en APROBADO para que el atleta lo vea.", locale)].join(''));
    } catch (err) {
      const frozen = /GENESIS_NUTRITION_LEGACY_FROZEN/.test(err?.message || '');
      if (frozen) {
        // El programa pudo activarse desde otra sesión. Se adapta la pantalla sin recargarla ni reintentar: las ediciones siguen en los estados locales.
        const gate = await refreshNutritionGate(athlete.id, { serverSaysNutrition: true });
        alert(gate.confirmed ? FROZEN_MESSAGE_CONFIRMED : FROZEN_MESSAGE_UNCONFIRMED);
        return;
      }
      alert(isNoRows(err)
          ? uiText("No se guardó nada: el servidor no aplicó el cambio (puede que este atleta ya no esté asignado a ti o que tus permisos hayan cambiado). Recarga la página antes de reintentar.", locale)
          : describeConcurrencyError(err) || uiText("Error guardando cambios: ", locale) + err.message);
    } finally { setIsSavingDiet(false); }
  };

  const handleChangeAthletePlan = (newPlan) => {
    setProgramPlan(newPlan);
    setProgramFocus(newPlan === 'IGNICION' ? 'TRAINING' : 'BOTH');
  };

  // Vuelve a leer el programa abierto (y el plan del atleta) desde el servidor: la pantalla nunca da por hecho el resultado.
  const reloadProgramState = useCallback(async (athleteProfileId) => {
    const { data: programData, error: programReloadError } = await supabase
      .from('athlete_programs')
      .select('id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status')
      .eq('athlete_id', athleteProfileId)
      .in('status', ['ACTIVE', 'SCHEDULED', 'PAUSED'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (programReloadError) return false;

    const { data: profileRow, error: profileReloadError } = await supabase
      .from('athletes_profile')
      .select('b2c_plan, selected_app_single')
      .eq('id', athleteProfileId)
      .maybeSingle();

    if (profileReloadError) return false;

    setProgramNowMs(Date.now());
    setProgram(programData || null);

    if (programData) {
      setProgramPlan(programData.package_tier);
      setProgramFocus(programData.service_focus);
      setProgramDurationValue(programData.duration_value);
      setProgramDurationUnit(programData.duration_unit);
    }

    if (profileRow) {
      setAthlete((current) => (current && current.id === athleteProfileId ? { ...current, ...profileRow } : current));
    }

    return true;
  }, []);

  // Vencimiento: el servidor decide al activar (cierra como EXPIRED el programa cuyo plazo terminó); aquí solo se muestra.
  const programEndsMs = program?.ends_at ? new Date(program.ends_at).getTime() : null;
  const programExpired = programEndsMs !== null && programEndsMs <= programNowMs;
  const showProgramForm = !program || programExpired;

  // Plazas del plan (5 / 15 / 149). Si la lectura falla (p. ej. la función aún no existe en ese proyecto), no se bloquea:
  // el servidor aplica el tope igualmente al activar. El formulario solo se muestra si el atleta no ocupa plaza.
  const capacityState = showProgramForm ? capacityFromServer(capacityPayload) : null;
  useEffect(() => {
    if (!athlete?.id || !showProgramForm || !coachPlan) return undefined;
    let active = true;
    supabase.rpc('genesis_coach_athlete_capacity').then(({ data, error }) => {
      if (active) setCapacityPayload(error ? null : data);
    });
    return () => { active = false; };
  }, [athlete?.id, showProgramForm, coachPlan, program?.id]);

  const handleRequestCustomPlanStudy = async () => {
    if (!coachProfileId || !capacityState || studyRequest === 'sending' || studyRequest === 'sent') return;
    setStudyRequest('sending');
    const { error } = await supabase.from('admin_requests').insert(
      buildCustomPlanStudyRequest({ coachId: coachProfileId, active: capacityState.active, limit: capacityState.limit })
    );
    setStudyRequest(error ? 'error' : 'sent');
    if (error) alert([uiText("No se envió la solicitud: ", locale), error.message].join(''));
  };

  const handleActivateAthleteProgram = async () => {
    const durationValue = Number.parseInt(String(programDurationValue), 10);

    if (!Number.isInteger(durationValue) || durationValue < 1 || durationValue > 1200) {
      alert(uiText("La duración debe ser un número entero entre 1 y 1200.", locale));
      return;
    }

    const confirmText = programActivationConfirmText({
      plan: programPlan,
      durationValue,
      durationUnit: programDurationUnit,
      renewal: programExpired,
      locale,
    });

    if (!window.confirm(confirmText)) {
      return;
    }

    setProgramActivating(true);
    setProgramError('');

    try {
      const { data, error } = await supabase.rpc(
        'genesis_coach_activate_athlete_program',
        {
          p_athlete_id: athlete.id,
          p_package_tier: programPlan,
          p_service_focus: programFocus,
          p_duration_value: durationValue,
          p_duration_unit: programDurationUnit,
          p_starts_at: new Date().toISOString()
        }
      );

      if (error) throw error;

      if (!data?.ok) {
        throw new Error(data?.code || 'GENESIS_PROGRAM_ACTIVATION_FAILED');
      }

      setProgram(data);
      setAthlete({
        ...athlete,
        b2c_plan: data.package_tier,
        selected_app_single:
          data.service_focus === 'NUTRITION'
            ? 'NUTRITION'
            : 'TRAINING'
      });

      // Con la respuesta confirmada, el estado se recarga desde el servidor (programa abierto, plan y vencimiento).
      await reloadProgramState(athlete.id);

      // Solo si el programa confirmado incluye nutrición se vuelve a leer la puerta del plan versionado (no se asume: la decide el servidor).
      // Un programa solo de entrenamiento no toca la bandera. Un fallo de esta lectura no convierte la activación en error.
      let nutritionNote = '';
      if (['NUTRITION', 'BOTH'].includes(data.service_focus ?? programFocus)) {
        const gate = await refreshNutritionGate(athlete.id, { expectNutrition: true });
        nutritionNote = gate.confirmed
          ? ' La sección «Versiones del plan nutricional» ya admite borradores para este atleta.'
          : ' No se pudo confirmar el plan versionado de este atleta: la activación sí se realizó, pero recarga la página antes de editar su nutrición (mientras tanto no se guardan cambios de nutrición).';
      }

      const endsAtLabel = data.ends_at
        ? new Intl.DateTimeFormat(locale==='en'?'en-US':'es-US', { dateStyle: 'medium' }).format(new Date(data.ends_at))
        : 'fecha no disponible';

      // EVAL: activar el programa no crea ni aprueba una dieta ni una rutina (no debe parecerlo).
      alert(`${uiText('Programa activado correctamente. Vence el', locale)} ${endsAtLabel}.${uiText(nutritionNote, locale)} ${uiText('Activar el programa no crea ni aprueba una dieta ni una rutina: prepara, revisa y aprueba cada plan desde Nutrición y Entreno.', locale)}`);
    } catch (error) {
      const message = describeConcurrencyError(error)
        || (isOpenProgramExists(error) ? OPEN_PROGRAM_MESSAGE : null)
        || uiText(describeAthleteLimitError(error), locale)
        || error?.message || 'No se pudo activar el programa.';
      setProgramError(message);
      alert([uiText("Error al activar el programa: ", locale), (message)].join(''));
    } finally {
      setProgramActivating(false);
    }
  };

  const handleExChange = (dayIndex, exIndex, field, value) => {
    if (!canEditTraining) return;
    setEditablePlan(plan=>updateDraftExercise(plan,dayIndex,exIndex,field,value));
  };
  const handleAddExercise = (dayIndex) => {
    if (!canEditTraining) return;
    setEditablePlan(plan=>plan.map((day,index)=>index!==dayIndex?day:{...day,exercises:[...(day.exercises||[]),{name:'Nuevo Ejercicio',muscle:'Personalizado',type:'Adicional',sets:3,reps:'10',rir:1,restSets:'90s',technique:'Coach',execution:''}]}));
    setExerciseLibraryTarget(null);
  };
  const handleRemoveExercise = (dayIndex, exIndex) => {
    if (!canEditTraining) return;
    setEditablePlan(plan=>plan.map((day,index)=>index!==dayIndex?day:{...day,exercises:day.exercises.filter((_,i)=>i!==exIndex)}));
    setExerciseLibraryTarget(null);
  };
  const handleCatalogPick = entry => {
    if (!canEditTraining || !exerciseLibraryTarget) return;
    setEditablePlan(plan=>insertCatalogExercise(plan,exerciseLibraryTarget.dayNumber,entry,exerciseLibraryTarget.replaceIndex));
    if(exerciseLibraryTarget.replaceIndex!==null)setExerciseLibraryTarget(null);
  };
  const handleCreateDay = () => {
    if(!canEditTraining)return;
    const next=editablePlan?.length?Math.max(...editablePlan.map(day=>Number(day.day)||0))+1:1;
    if(next>7)return;
    setEditablePlan(plan=>[...(plan||[]),{day:next,title:uiText('Día',locale)+' '+next,exercises:[]}]);
    setActiveDayCoach(next);
    setExerciseLibraryTarget({dayNumber:next,replaceIndex:null});
  };

  // F7.6: el servidor ya aprobó el borrador (y guardó la rutina anterior); aquí solo se refleja en el editor de la ficha, sin
  // recargar el resto (no se pisan cambios sin guardar de otras pestañas).
  const handleDraftApproved = (plan) => {
    if (!Array.isArray(plan)) return;
    setEditablePlan(plan);
    setRoutineStatus('APPROVED');
    setAthlete((current) => (current ? { ...current, training_plan: plan, routine_status: 'APPROVED' } : current));
  };

  const handleApproveRoutine = async () => {
    const issue=routineDraftIssue(editablePlan);
    if(issue){alert(uiText(issue,locale));return;}
    try {
      // Un guardado cuenta solo si el servidor actualizó exactamente una fila: con 0 filas (RLS, atleta reasignado) no hubo guardado.
      requireWrittenRow(await supabase.from('athletes_profile').update({
        routine_status: 'APPROVED',
        training_plan: editablePlan,
        coach_note: coachNote
      }).eq('id', athlete.id).select('id'));
      setAthlete({ ...athlete, routine_status: 'APPROVED' });
      setRoutineStatus('APPROVED');
      alert(uiText("✅ Protocolo Élite Guardado y Aprobado.", locale));
    } catch (err) {
      // Con 0 filas no se cambia el estado mostrado ni se anuncia éxito; los errores del servidor mantienen el aviso de siempre.
      alert(isNoRows(err)
        ? uiText("No se pudo confirmar que se guardara la aprobación. El estado mostrado no cambió; recarga la página para comprobar el resultado antes de reintentar", locale)
        : uiText("❌ Error de guardado.", locale));
    }
  };

  if (loading) return <><BootTask name="client-profile" /><div data-testid="profile-loading" hidden /></>;
  if (loadFailed) return (
    <div data-testid="profile-load-failed" className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center gap-4">
      <p className="text-red-500">{uiText("No se pudo cargar el expediente del atleta.", locale)}</p>
      <button type="button" data-testid="profile-retry" onClick={() => { setLoadFailed(false); setLoading(true); void fetchExpediente(); }} className="px-4 py-2 rounded-xl bg-neutral-900 border border-neutral-700 text-xs font-black uppercase tracking-widest text-white">{uiText("Reintentar", locale)}</button>
    </div>
  );
  if (!athlete) return <div data-testid="profile-not-found" className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><p className="text-red-500">{uiText("Atleta no encontrado", locale)}</p></div>;

  const currentDayCoach = editablePlan?.find(d => d.day === activeDayCoach) || editablePlan?.[0];
  const availablePhotoWeeks = [
    ...new Set(
      allPhotos
        .map((photo) => Number(photo.week_number))
        .filter((week) => Number.isFinite(week))
    )
  ].sort((a, b) => a - b);

  const currentPhotoSet = allPhotos.find(
    (photo) =>
      Number(photo.week_number) ===
      Number(selectedWeekFilter)
  );


  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white font-sans pb-20">

      {/* NAVBAR B2B */}
      <div className="sticky top-0 z-40 bg-[#0a0a0a]/90 backdrop-blur-md border-b border-neutral-800 px-4 py-4 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <button onClick={() => navigate('/coach')} className="flex items-center gap-2 text-neutral-500 hover:text-white mb-2 text-[10px] font-black uppercase tracking-widest"><ArrowLeft size={14} />{uiText(" Volver al Roster", locale)}</button>

          {/* PANEL DE CONTROL SUPERIOR */}
          <div className="flex flex-col md:flex-row justify-between items-center bg-[#111] border border-neutral-800 rounded-3xl p-4 shadow-xl gap-4 mb-6 mt-4">
            <div>
              <h2 className="text-sm md:text-lg font-black uppercase tracking-widest text-white flex items-center gap-2">
                <Target size={18} className="text-amber-500"/>{uiText(" Estado Global del Protocolo", locale)}</h2>
              <p className="mt-2 text-xs text-neutral-400">{uiText("Controla la revisión y el acceso al registro de entrenamientos. No reinicia evaluaciones, no borra planes y no cambia el objetivo: para pedir datos nuevos usa «Actualizar evaluación» y para cambiar la meta, «Cambio de objetivo», ambos en General.", locale)}</p>
              <ProtocolStatusHelp />
            </div>
            <div className="flex items-center gap-3 w-full md:w-auto">
              <select
                value={routineStatus}
                aria-label={uiText("Estado Global del Protocolo",locale)}
                onChange={(e) => handleStatusChange(e.target.value)}
                className={`w-full md:w-auto text-xs font-black uppercase tracking-widest p-3 rounded-xl outline-none appearance-none cursor-pointer transition-colors ${routineStatus === 'APPROVED' ? 'bg-green-500/10 text-green-500 border border-green-500/30' : routineStatus === 'PENDING_AUDIT' ? 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/30' : 'bg-red-500/10 text-red-500 border border-red-500/30'}`}
              >
                {/* EVAL: «Nuevo» solo describe el estado inicial; volver a él está retirado (no es un reinicio de evaluación). */}
                {routineStatusOptions(routineStatus).map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{uiText(option.label, locale)}</option>)}
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-black uppercase tracking-tight">{uiText("Expediente 360°", locale)}</h1>
              </div>
              <p className="text-xs text-neutral-400 font-mono mt-0.5">{uiText("Atleta: ", locale)}<span className="font-bold text-white uppercase">{athlete.full_name || uiText("Sin Nombre", locale)}</span>{uiText(" | Plan: ", locale)}<span style={{ color: theme?.brandColor || '#f59e0b' }} className="font-bold">{programPlanLabel(athlete.b2c_plan, locale) || uiText("N/A", locale)}</span></p>
              {canAwardBadges ? (
                <button
                  type="button"
                  className="genesis-ca__button mt-3"
                  onClick={() => setBadgeDialog((state) => ({ key: (state?.key ?? 0) + 1, open: true }))}
                  data-testid="profile-award-badge"
                >
                  <Medal size={14} aria-hidden="true" /> {locale === 'en' ? 'Award badge' : 'Otorgar insignia'}
                </button>
              ) : null}
            </div>

            <div className="flex overflow-x-auto w-full sm:w-auto gap-2 pb-1 scrollbar-hide">
              <button type="button" aria-pressed={activeTab === 'OVERVIEW'} onClick={() => setActiveTab('OVERVIEW')} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'OVERVIEW' ? 'bg-white text-black' : 'bg-neutral-900 text-neutral-500 hover:text-white border border-neutral-800'}`}><LayoutDashboard size={14}/>{uiText(" General", locale)}</button>
              <button type="button" aria-pressed={activeTab === 'TRAINING'} onClick={() => setActiveTab('TRAINING')} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'TRAINING' ? 'bg-white text-black' : 'bg-neutral-900 text-neutral-500 hover:text-white border border-neutral-800'}`}><Dumbbell size={14}/>{uiText(" Entreno", locale)}</button>
              <button type="button" aria-pressed={activeTab === 'NUTRITION'} onClick={() => setActiveTab('NUTRITION')} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'NUTRITION' ? 'bg-white text-black shadow border border-amber-500/30' : 'bg-neutral-900 text-neutral-500 hover:text-white border border-neutral-800'}`}><Utensils size={14}/>{uiText(" Nutrición y UI", locale)}</button>
              <button type="button" aria-pressed={activeTab === 'DISCIPLINE'} onClick={() => setActiveTab('DISCIPLINE')} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'DISCIPLINE' ? 'bg-white text-black' : 'bg-neutral-900 text-neutral-500 hover:text-white border border-neutral-800'}`}><Activity size={14}/>{uiText(" Seguimiento", locale)}</button>
              <button type="button" aria-pressed={activeTab === 'GALLERY'} onClick={() => setActiveTab('GALLERY')} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'GALLERY' ? 'bg-white text-black' : 'bg-neutral-900 text-neutral-500 hover:text-white border border-neutral-800'}`}><Camera size={14}/>{uiText(" Galería", locale)}</button>
              <button type="button" aria-pressed={activeTab === 'HISTORY'} onClick={() => setActiveTab('HISTORY')} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${activeTab === 'HISTORY' ? 'bg-cyan-400 text-black shadow-[0_0_15px_rgba(34,211,238,0.32)]' : 'bg-neutral-900 text-cyan-300 hover:text-white border border-cyan-900/50'}`}><BarChart3 size={14}/>{uiText(" Historial", locale)}</button>
            </div>
          </div>
        </div>
      </div>

      {badgeDialog ? (
        <Suspense fallback={<span role="status" className="sr-only">{locale === 'en' ? 'Loading…' : 'Cargando…'}</span>}>
          <AwardBadgeDialog
            key={badgeDialog.key}
            client={supabase}
            open={badgeDialog.open}
            onClose={closeBadgeDialog}
            athlete={{ id: athlete.id, name: athlete.full_name || '' }}
          />
        </Suspense>
      ) : null}

      <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-8">

        {/* ================================================== */}
        {/* 📊 PESTAÑA: VISTA GENERAL (OVERVIEW COMPLETO)       */}
        {/* ================================================== */}
        {activeTab === 'OVERVIEW' && (
          <div className="space-y-6">
          <ProtocolReassessmentPanel key={evaluationScope || 'default'} athleteId={athlete.id} coach athleteGender={athlete.gender} athleteName={athlete.full_name || ''} initialScope={evaluationScope} onOpenNutrition={() => { setEvaluationScope(null); setActiveTab('NUTRITION'); }}/>
          <GoalChangePanel athleteId={athlete.id} coach onChanged={profile=>setAthlete(current=>({...current,goal:profile.goal}))}/>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 genesis-enter">
            <div className="space-y-6">
              <div className="bg-[#111] border border-neutral-800 p-6 rounded-3xl h-fit">
                <h2 className="text-xs font-black uppercase text-neutral-400 mb-6 flex items-center gap-2"><User size={16} style={{ color: theme?.brandColor || '#f59e0b' }}/>{uiText(" Biometría Base", locale)}</h2>
                <div className="space-y-4">
                  <div className="flex justify-between border-b border-neutral-800/50 pb-3"><span className="text-xs text-neutral-500">{uiText("Género", locale)}</span><span className="text-sm font-bold uppercase text-white">{uiText(athlete.gender,locale) || uiText("N/A", locale)}</span></div>
                  <div className="flex justify-between border-b border-neutral-800/50 pb-3"><span className="text-xs text-neutral-500">{uiText("Edad", locale)}</span><span className="text-sm font-bold text-white">{athlete.age || 0}{uiText(" años", locale)}</span></div>
                  <div className="flex justify-between border-b border-neutral-800/50 pb-3"><span className="text-xs text-neutral-500">{uiText("Peso Base", locale)}</span><span className="text-sm font-bold text-white">{formatCoachWeight(athlete.weight)}</span></div>
                  <div className="flex justify-between border-b border-neutral-800/50 pb-3"><span className="text-xs text-neutral-500">{uiText("Altura", locale)}</span><span className="text-sm font-bold text-white">{formatCoachHeight(athlete.height)}</span></div>
                   <div className="flex justify-between border-b border-neutral-800/50 pb-3"><span className="text-xs text-neutral-500">{uiText("Objetivo", locale)}</span><span className="text-sm font-black text-blue-400" data-testid="profile-goal">{goalLabel(athlete.goal,locale) || uiText("N/A", locale)}{goalNeedsClarification(athlete.goal) && <span data-testid="profile-goal-clarify" className="ml-2 rounded border border-amber-500/40 px-1 text-[9px] uppercase text-amber-400">{uiText("por aclarar", locale)}</span>}</span></div>
                  <div className="flex justify-between border-b border-neutral-800/50 pb-3"><span className="text-xs text-neutral-500">{uiText("Lesiones", locale)}</span><span className="text-[10px] font-mono text-red-400 max-w-[60%] text-right">{athlete.injuries || uiText("Ninguna", locale)}</span></div>
                </div>
              </div>

              {program && (
                <div data-testid="program-card" className="bg-[#111] border border-neutral-800 p-6 rounded-3xl relative overflow-hidden">
                  <h2 className="text-xs font-black uppercase text-neutral-400 mb-4 flex items-center gap-2">
                    <Calendar size={16} />{uiText(" Programa contratado", locale)}</h2>
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      data-testid="program-status"
                      data-state={
                        programExpired
                          ? 'expired'
                          : program.status === 'SCHEDULED'
                            ? 'scheduled'
                            : program.status === 'PAUSED'
                              ? 'paused'
                              : 'active'
                      }
                      className={`text-[9px] px-3 py-1 rounded-full font-black uppercase tracking-widest border ${
                        programExpired
                          ? 'bg-red-500/10 border-red-500/30 text-red-400'
                          : 'bg-green-500/10 border-green-500/30 text-green-400'
                      }`}
                    >
                      {programExpired
                        ? uiText("Vencido", locale)
                        : program.status === 'SCHEDULED'
                          ? uiText("Programado", locale)
                          : program.status === 'PAUSED'
                            ? uiText("Pausado", locale)
                            : uiText("Vigente", locale)}
                    </span>
                    <span className="text-[11px] font-mono text-neutral-300">
                      {programSummaryText({ plan: program.package_tier, focus: program.service_focus, durationValue: program.duration_value, durationUnit: program.duration_unit, locale })}
                    </span>
                  </div>
                  {program.ends_at && (
                    <p data-testid="program-ends" className="text-[10px] font-mono text-neutral-500 mt-3">
                      {programExpired ? uiText("Venció el ", locale) : uiText("Vence el ", locale)}
                      {new Intl.DateTimeFormat(locale==='en'?'en-US':'es-US', { dateStyle: 'medium' }).format(new Date(program.ends_at))}
                    </p>
                  )}
                  {programExpired && (
                    <p className="text-[10px] text-amber-400 mt-3">{uiText("El plazo terminó. Renueva el programa para que el atleta pueda volver a registrar entrenamientos. Al confirmar, el programa vencido se cierra y se crea el siguiente; su historial se conserva.", locale)}</p>
                  )}
                </div>
              )}
              {showProgramForm && (
                <div className="bg-[#111] border border-green-900/50 p-6 rounded-3xl relative overflow-hidden">
                  <h2 className="text-xs font-black uppercase text-green-400 mb-4 flex items-center gap-2">
                    <Calendar size={16} /> {programExpired ? uiText("Renovar programa", locale) : uiText("Configurar programa", locale)}
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500">{uiText("Enfoque contratado", locale)}{programPlan === 'IGNICION' ? (
                        <select
                          value={programFocus}
                          onChange={(event) => setProgramFocus(event.target.value)}
                          className="mt-2 w-full bg-black border border-neutral-700 rounded-xl p-3 text-xs text-white"
                        >
                          <option value="TRAINING">{uiText("Entrenamiento", locale)}</option>
                          <option value="NUTRITION">{uiText("Nutrición", locale)}</option>
                        </select>
                      ) : (
                        <div className="mt-2 w-full bg-black border border-neutral-800 rounded-xl p-3 text-xs text-white">{uiText("Nutrición + Entrenamiento", locale)}</div>
                      )}
                    </label>

                    <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500">{uiText("Duración", locale)}<div className="mt-2 grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="1"
                          max="1200"
                          value={programDurationValue}
                          onChange={(event) => setProgramDurationValue(event.target.value)}
                          className="w-full bg-black border border-neutral-700 rounded-xl p-3 text-xs text-white"
                        />
                        <select
                          value={programDurationUnit}
                          onChange={(event) => setProgramDurationUnit(event.target.value)}
                          className="w-full bg-black border border-neutral-700 rounded-xl p-3 text-xs text-white"
                        >
                          <option value="DAY">{uiText("Días", locale)}</option>
                          <option value="WEEK">{uiText("Semanas", locale)}</option>
                          <option value="MONTH">{uiText("Meses", locale)}</option>
                          <option value="YEAR">{uiText("Años", locale)}</option>
                        </select>
                      </div>
                    </label>
                  </div>

                  <p className="text-[10px] text-neutral-500 mt-4">{uiText("El servidor calculará la fecha de vencimiento. El atleta no puede modificar estos valores.", locale)}</p>

                  {capacityState && (
                    <div data-testid="coach-capacity" data-state={capacityState.atLimit ? 'full' : 'available'} className="mt-4 rounded-xl border border-neutral-800 bg-black/40 p-3 text-[11px] text-neutral-300">
                      <p>{uiText("Atletas activos de tu plan", locale)}: <strong className="tabular-nums text-white">{capacityState.active} / {capacityState.limit}</strong></p>
                      {capacityState.atLimit && (
                        <div role="alert" data-testid="coach-capacity-limit" className="mt-2 genesis-text-warning">
                          <p>{uiText(capacityState.requiresCustomPlanStudy ? CUSTOM_PLAN_STUDY_MESSAGE : ATHLETE_LIMIT_MESSAGE, locale)}</p>
                          {capacityState.requiresCustomPlanStudy ? (
                            <button type="button" data-testid="custom-plan-study-request" onClick={handleRequestCustomPlanStudy} disabled={studyRequest === 'sending' || studyRequest === 'sent'} className="genesis-workflow-secondary mt-3 text-xs">
                              {studyRequest === 'sent' ? uiText("Solicitud de estudio enviada al Súper Admin", locale) : uiText("Solicitar estudio de plan a medida", locale)}
                            </button>
                          ) : (
                            <button type="button" onClick={() => navigate('/coach/settings')} className="genesis-workflow-secondary mt-3 text-xs">{uiText("Ver opciones de plan en Ajustes", locale)}</button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {programError && (
                    <p className="text-xs text-red-400 mt-3">{programError}</p>
                  )}

                  <button
                    data-testid="program-activate"
                    onClick={handleActivateAthleteProgram}
                    disabled={programActivating || Boolean(capacityState?.atLimit)}
                    className="mt-4 w-full bg-green-600 disabled:bg-neutral-700 text-white font-black uppercase text-[10px] px-4 py-3 rounded-xl"
                  >
                    {programActivating ? (programExpired ? uiText("Renovando programa...", locale) : uiText("Activando programa...", locale)) : (programExpired ? uiText("Renovar programa", locale) : uiText("Activar programa contratado", locale))}
                  </button>
                </div>
              )}
              {sellablePlans.length > 1 && showProgramForm && (
                <div className="bg-[#111] border border-neutral-800 p-6 rounded-3xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-32 h-32 opacity-5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2" style={{ backgroundColor: theme?.brandColor || '#f59e0b' }}></div>
                  <h2 className="text-xs font-black uppercase text-neutral-400 mb-4 flex items-center gap-2 relative z-10"><Target size={16} style={{ color: theme?.brandColor || '#f59e0b' }}/>{uiText(" Gestión de Suscripción VIP", locale)}</h2>
                  <div className="flex items-center justify-between relative z-10 bg-black/50 p-4 rounded-xl border border-neutral-800">
                    <div>
                      <p className="text-[10px] font-black uppercase text-neutral-500 mb-1">{uiText("Plan Actual", locale)}</p>
                      <p className="text-sm font-bold text-white">{programPlanLabel(athlete.b2c_plan, locale) || uiText("N/A", locale)}</p>
                    </div>
                    <div>
                      <select
                        value={programPlan}
                        onChange={(e) => handleChangeAthletePlan(e.target.value)}
                        className="bg-black border border-neutral-700 rounded-xl p-2 text-xs font-mono font-bold uppercase text-white outline-none cursor-pointer"
                      >
                        {sellablePlans.includes('IGNICION') && <option value="IGNICION">{uiText("Plan Ignición", locale)}</option>}
                        {sellablePlans.includes('EVOLUCION') && <option value="EVOLUCION">{uiText("Plan Evolución", locale)}</option>}
                        {sellablePlans.includes('ELITE') && <option value="ELITE">{uiText("Plan Élite 360", locale)}</option>}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-6">
              <div className="bg-[#111] border border-neutral-800 p-6 rounded-3xl">
                <h2 className="text-sm font-bold flex items-center gap-2"><Camera size={16}/>{uiText(" Registro visual inicial", locale)}</h2>
                {photoLoadFailed ? <p className="mt-3 text-sm text-red-300">{uiText("No fue posible consultar las fotos iniciales. Su estado no está confirmado.", locale)}</p> : <>
                  <p className="mt-3 text-2xl font-black" data-testid="initial-photo-count">{['front','side','back'].filter(view => {
                    const baseline = allPhotos.find(row => row.week_number === 0);
                    return baseline?.[`${view}_path`] || baseline?.[`${view}_url`];
                  }).length}/3 <span className="text-sm font-normal text-neutral-400">{uiText("vistas registradas", locale)}</span></p>
                  <p className="mt-3 text-xs leading-relaxed text-neutral-400">{uiText("Las fotos son opcionales. Complementa la evaluación con el peso, el rendimiento y los hábitos registrados.", locale)}</p>
                </>}
              </div>

              <WomensPerformanceCoach key={athlete.id} athleteId={athlete.id} />
            </div>
          </div>
          </div>
        )}

        {/* =================================================================================== */}
        {/* 🍎 PESTAÑA DE NUTRICIÓN Y CONSTRUCTOR B2B (COACH OVERRIDE)                          */}
        {/* =================================================================================== */}
        {activeTab === 'NUTRITION' && (
          <div className="space-y-6 genesis-fade">
            {athlete?.id ? <NutritionVersionsPanel key={nutritionPanelKey} athleteId={athlete.id} athleteUserId={athlete.user_id} focusDraft={focusDraft} onRequestEvaluation={() => requestEvaluation('nutrition')} /> : null}
            <div role="note" className="rounded-2xl border border-neutral-700 bg-black/40 p-4 text-xs leading-relaxed text-neutral-300">
              {usesVersionedNutrition === true ? (
                <>
                  <strong className="text-white">{uiText("Este atleta usa el plan versionado.", locale)}</strong>{uiText(" Lo que ve en El Arquitecto es la versión seleccionada en «Versiones del plan nutricional». Para cambiarlo: crea o edita un borrador, envíalo a revisión, apruébalo y selecciónalo. Los macros y el calendario heredados siguen guardados como histórico, pero no se le muestran como plan y no se pueden editar mientras tenga un programa con nutrición. Las alertas, la caja de herramientas y la gráfica sí se le muestran y se editan aquí abajo.", locale)}</>
              ) : usesVersionedNutrition === false ? (
                <>
                  <strong className="text-white">{uiText("Este atleta no tiene un programa con nutrición.", locale)}</strong>{uiText(" Ve el plan heredado que se edita en esta pantalla. Cuando se active un programa con nutrición pasará a ver el plan versionado: los macros y el calendario heredados se conservarán guardados como histórico, pero dejarán de mostrarse como plan y de poder editarse; las alertas, herramientas y gráfica seguirán editándose.", locale)}</>
              ) : (
                <>{uiText("No pudimos comprobar si este atleta usa el plan versionado, así que la edición está bloqueada. Recarga la página para reintentar.", locale)}</>
              )}
            </div>
            {usesVersionedNutrition !== null && (
            <div className={`grid grid-cols-1 gap-6 ${usesVersionedNutrition === false ? 'lg:grid-cols-2' : ''}`}>

              {/* 1. MACROS GLOBALES (heredado: solo sin programa de nutrición) */}
              {usesVersionedNutrition === false && (
              <div className="bg-[#111] border border-neutral-800 rounded-3xl p-6 shadow-xl">
                <h3 className="text-xs font-black uppercase tracking-widest text-neutral-400 mb-4 flex items-center gap-2"><Target size={14}/>{uiText(" Override Metabólico (Macros Totales)", locale)}</h3>
                {macroReview && <p role="note" data-testid="macro-review" className="mb-4 rounded-xl border border-amber-500/30 p-3 text-xs text-amber-200">{String(macroReview.reason || '').startsWith('GOAL_') ? goalReviewMessage(athlete.goal, locale) : uiText("No hay peso registrado: no se propone un reparto inicial. Escribe los valores manualmente.", locale)}</p>}
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-black border border-neutral-800 rounded-xl p-3"><label className="text-[9px] font-black uppercase text-blue-400 block mb-1">{uiText("Proteína (g)", locale)}</label><input type="number" value={editProtein} onChange={(e)=>setEditProtein(Number(e.target.value))} className="w-full bg-transparent text-xl font-mono text-white outline-none"/></div>
                  <div className="bg-black border border-neutral-800 rounded-xl p-3"><label className="text-[9px] font-black uppercase text-amber-500 block mb-1">{uiText("Carbohidratos (g)", locale)}</label><input type="number" value={editCarbs} onChange={(e)=>setEditCarbs(Number(e.target.value))} className="w-full bg-transparent text-xl font-mono text-white outline-none"/></div>
                  <div className="bg-black border border-neutral-800 rounded-xl p-3"><label className="text-[9px] font-black uppercase text-red-400 block mb-1">{uiText("Grasas (g)", locale)}</label><input type="number" value={editFats} onChange={(e)=>setEditFats(Number(e.target.value))} className="w-full bg-transparent text-xl font-mono text-white outline-none"/></div>
                  <div className="bg-neutral-900 border border-neutral-700 rounded-xl p-3 flex flex-col justify-center"><label className="text-[9px] font-black uppercase text-neutral-500 block mb-1">{uiText("Calorías Totales", locale)}</label><span className="text-2xl font-black text-white">{editCalories} <span className="text-xs text-neutral-500">{uiText("kcal", locale)}</span></span></div>
                </div>
              </div>
              )}

              {/* 2. BANNERS DINÁMICOS (alertas generales: se conservan con programa) */}
              <div className="bg-[#111] border border-neutral-800 rounded-3xl p-6 shadow-xl flex flex-col">
                <div className="flex justify-between items-center border-b border-neutral-800 pb-4 mb-4">
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-widest text-neutral-400 flex items-center gap-2"><Bell size={14}/>{uiText(" Banners de Alerta del Coach", locale)}</h3>
                    <p className="text-[9px] font-mono text-neutral-500 mt-1">{uiText("Aparecerán de colores en la pantalla del atleta.", locale)}</p>
                  </div>
                  <button onClick={handleAddAlert} className="text-[9px] font-bold uppercase bg-neutral-900 border border-neutral-700 px-3 py-1.5 rounded-lg text-white hover:bg-neutral-800 flex items-center gap-1"><Plus size={12}/>{uiText(" Añadir", locale)}</button>
                </div>
                <div className="flex-1 space-y-3 max-h-[250px] overflow-y-auto pr-2">
                  {editAlerts.length === 0 && <p className="text-xs text-neutral-600 font-mono text-center py-4">{uiText("No hay banners activos.", locale)}</p>}
                  {editAlerts.map(alert => (
                    <div key={alert.id} className="bg-black border border-neutral-800 rounded-2xl p-3 flex flex-col gap-2 relative">
                      <button type="button" aria-label={uiText("Eliminar alerta", locale)} onClick={() => handleRemoveAlert(alert.id)} className="absolute top-3 right-3 text-neutral-600 hover:text-red-500"><X size={14}/></button>
                      <select value={alert.color} onChange={(e) => handleAlertChange(alert.id, 'color', e.target.value)} className="bg-neutral-900 border border-neutral-700 rounded p-1.5 text-[10px] font-bold outline-none text-white w-2/3">
                        <option value="red">{uiText("🔴 Rojo (Máxima/Innegociable)", locale)}</option><option value="amber">{uiText("🟠 Ámbar (Aviso/Nota)", locale)}</option><option value="blue">{uiText("🔵 Azul (Info/Teoría)", locale)}</option><option value="green">{uiText("🟢 Verde (Éxito/Motivación)", locale)}</option><option value="purple">{uiText("🟣 Púrpura (Especial)", locale)}</option>
                      </select>
                      <input type="text" value={alert.title} onChange={(e) => handleAlertChange(alert.id, 'title', e.target.value)} placeholder={uiText("Título del Banner...", locale)} className="w-full bg-neutral-900 border border-neutral-700 rounded p-2 text-xs font-bold text-white outline-none"/>
                      <textarea value={alert.desc} onChange={(e) => handleAlertChange(alert.id, 'desc', e.target.value)} placeholder={uiText("Mensaje que se abre al tocar...", locale)} className="w-full bg-neutral-900 border border-neutral-700 rounded p-2 text-[10px] font-mono text-neutral-300 outline-none h-12 resize-none"/>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            )}

            {usesVersionedNutrition !== null && (<>
            {/* 3. CAJA DE HERRAMIENTAS CLÍNICAS */}
            <div className="bg-[#111] border border-neutral-800 rounded-3xl p-6 shadow-xl space-y-4">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-neutral-800 pb-4">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-widest text-white flex items-center gap-2"><LayoutDashboard size={18} className="text-blue-500"/>{uiText(" Caja de Herramientas Dinámica (Botones)", locale)}</h3>
                  <p className="text-[10px] font-mono text-neutral-400 mt-1">{uiText("Crea botones en la parte inferior de la app del atleta. Cada botón abre un Pop-up con la información que elijas.", locale)}</p>
                </div>
                <button onClick={handleAddTool} className="text-[10px] font-bold uppercase tracking-widest bg-blue-600 hover:bg-blue-500 px-4 py-2 rounded-lg text-white flex items-center gap-2 transition-colors"><Plus size={12}/>{uiText(" Agregar Botón", locale)}</button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 max-h-[400px] overflow-y-auto pr-2">
                {editTools.map(tool => (
                  <div key={tool.id} className="bg-black border border-neutral-800 rounded-2xl p-4 relative group">
                    <button type="button" aria-label={uiText("Eliminar herramienta", locale)} onClick={() => handleRemoveTool(tool.id)} className="absolute top-2 right-2 text-neutral-600 hover:text-red-500"><X size={16}/></button>

                    <div className="flex gap-2 mb-3">
                      <div className="w-1/3">
                        <label className="text-[8px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Ícono", locale)}</label>
                        <select value={tool.icon} onChange={(e) => handleToolChange(tool.id, 'icon', e.target.value)} className="w-full bg-neutral-900 border border-neutral-700 rounded p-1.5 text-[10px] text-white outline-none cursor-pointer">
                          {AVAILABLE_ICONS.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                        </select>
                      </div>
                      <div className="w-2/3">
                        <label className="text-[8px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Nombre Corto", locale)}</label>
                        <input type="text" value={tool.shortTitle} onChange={(e) => handleToolChange(tool.id, 'shortTitle', e.target.value)} placeholder={uiText("Ej: Pesaje", locale)} className="w-full bg-neutral-900 border border-neutral-700 rounded p-1.5 text-[10px] font-bold text-white outline-none"/>
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-neutral-800 pt-3">
                      <div>
                        <label className="text-[8px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Título Grande", locale)}</label>
                        <input type="text" value={tool.title} onChange={(e) => handleToolChange(tool.id, 'title', e.target.value)} placeholder={uiText("Ej: Reglas de Pesaje Semanal", locale)} className="w-full bg-neutral-900 border border-neutral-700 rounded p-2 text-xs font-bold text-white outline-none"/>
                      </div>
                      <div>
                        <label className="text-[8px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Contenido de Lectura", locale)}</label>
                        <textarea value={tool.content} onChange={(e) => handleToolChange(tool.id, 'content', e.target.value)} placeholder={uiText("Escribe todo el texto, hacks o estudios aquí...", locale)} className="w-full bg-neutral-900 border border-neutral-700 rounded p-2 text-[10px] font-mono text-neutral-300 outline-none h-20 resize-y"/>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer mt-2 bg-neutral-950 p-2 rounded-lg border border-neutral-800">
                        <input type="checkbox" checked={tool.showChart} onChange={(e) => handleToolChange(tool.id, 'showChart', e.target.checked)} className="w-3 h-3 rounded bg-neutral-900 border-neutral-700 text-blue-500 focus:ring-0"/>
                        <span className="text-[9px] font-bold uppercase text-neutral-400">{uiText("Mostrar Gráfica Interactiva", locale)}</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 4. CONSTRUCTOR DE LA GRÁFICA */}
            {editTools.some(t => t.showChart) && (
              <div className="bg-[#111] border border-blue-900/30 rounded-3xl p-6 shadow-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 opacity-10 bg-blue-500 rounded-full blur-3xl"></div>
                <div className="flex justify-between items-center border-b border-neutral-800 pb-4 mb-4 relative z-10">
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-widest text-blue-400 flex items-center gap-2"><Activity size={18}/>{uiText(" Constructor de Gráfica Interactiva", locale)}</h3>
                    <p className="text-[10px] font-mono text-neutral-500 mt-1">{uiText("Has elegido mostrar una gráfica en una de tus herramientas. Configúrala aquí.", locale)}</p>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer bg-black px-4 py-2 rounded-xl border border-neutral-800">
                    <span className="text-[10px] font-black uppercase text-neutral-400">{uiText("Motor Activo:", locale)}</span>
                    <input type="checkbox" checked={editChart.enabled} onChange={(e) => handleChartChange('enabled', e.target.checked)} className="w-4 h-4 rounded bg-neutral-900 border-neutral-700 text-blue-500 focus:ring-0"/>
                  </label>
                </div>

                {editChart.enabled && (
                  <div className="bg-black/50 border border-neutral-800 rounded-2xl p-5 space-y-5 relative z-10">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div className="md:col-span-2">
                        <label className="text-[9px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Tipo de Gráfico", locale)}</label>
                        <select value={editChart.type} onChange={(e) => handleChartChange('type', e.target.value)} className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-2 text-xs font-bold text-white outline-none cursor-pointer">
                          <option value="line">{uiText("📈 Gráfico de Líneas (Tendencias)", locale)}</option>
                          <option value="bar">{uiText("📊 Gráfico de Barras (Comparativa)", locale)}</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="text-[9px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Etiqueta Eje Y (Lateral)", locale)}</label>
                        <input type="text" value={editChart.yAxisLabel} onChange={(e) => handleChartChange('yAxisLabel', e.target.value)} placeholder={uiText("Ej: Masa Muscular (Kg)", locale)} className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-2 text-xs text-white outline-none focus:border-blue-500"/>
                      </div>
                      <div className="col-span-2 md:col-span-4">
                        <label className="text-[9px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Etiquetas Eje X (Separadas por coma)", locale)}</label>
                        <input type="text" value={editChart.labels} onChange={(e) => handleChartChange('labels', e.target.value)} placeholder={uiText("Ene, Feb, Mar, Abr, May...", locale)} className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-2 text-xs font-mono text-white outline-none focus:border-blue-500"/>
                      </div>
                    </div>

                    <div className="border-t border-neutral-800 pt-5">
                      <div className="flex justify-between items-center mb-4">
                        <span className="text-[10px] uppercase font-black tracking-widest text-neutral-400">{uiText("Series de Datos (", locale)}{editChart.datasets?.length || 0}/4)</span>
                        <button onClick={handleAddDataset} className="text-[9px] font-bold uppercase tracking-widest bg-blue-900/20 border border-blue-900/50 text-blue-400 px-3 py-1.5 rounded-lg flex items-center gap-1 hover:bg-blue-600 hover:text-white transition-colors"><Plus size={12}/>{uiText(" Añadir Línea/Barra", locale)}</button>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {editChart.datasets?.map(ds => (
                          <div key={ds.id} className="bg-neutral-950 border border-neutral-800 rounded-xl p-3 flex flex-col gap-3 relative group">
                            <button type="button" aria-label={uiText("Eliminar serie", locale)} onClick={() => handleRemoveDataset(ds.id)} className="absolute top-3 right-3 text-neutral-600 hover:text-red-500"><X size={14}/></button>
                            <div className="flex gap-2 w-[90%]">
                              <input type="text" value={ds.label} onChange={(e) => handleDatasetChange(ds.id, 'label', e.target.value)} placeholder={uiText("Nombre de la Leyenda", locale)} className="flex-1 bg-black border border-neutral-800 rounded p-1.5 text-xs font-bold text-white outline-none focus:border-neutral-500"/>
                              <select value={ds.color} onChange={(e) => handleDatasetChange(ds.id, 'color', e.target.value)} className={`bg-black border border-neutral-800 rounded p-1.5 text-[10px] font-bold outline-none cursor-pointer w-24 ${ds.color === 'blue' ? 'text-blue-500' : ds.color === 'red' ? 'text-red-500' : ds.color === 'green' ? 'text-green-500' : ds.color === 'amber' ? 'text-amber-500' : ds.color === 'orange' ? 'text-orange-500' : 'text-slate-400'}`}>
                                <option value="blue">{uiText("🔵 Azul", locale)}</option><option value="orange">{uiText("🟠 Naranja", locale)}</option><option value="slate">{uiText("⚪ Gris", locale)}</option><option value="red">{uiText("🔴 Rojo", locale)}</option><option value="green">{uiText("🟢 Verde", locale)}</option><option value="amber">{uiText("🟡 Ámbar", locale)}</option>
                              </select>
                            </div>
                            <input type="text" value={ds.data} onChange={(e) => handleDatasetChange(ds.id, 'data', e.target.value)} placeholder={uiText("Valores con comas (Ej: 10, 20, 30, 40)", locale)} className="w-full bg-black border border-neutral-800 rounded p-2 text-xs font-mono text-neutral-400 outline-none focus:border-white"/>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            </>)}

            {usesVersionedNutrition === false && (
            <>
            {/* 5. EDITOR DEL CALENDARIO VIP Y BOTÓN DE PDF (AQUÍ CORREGIMOS EL AUTO-TABLE) */}
            <div className="bg-[#111] border border-neutral-800 rounded-3xl p-6 shadow-xl space-y-6">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-neutral-800 pb-4">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-widest text-white flex items-center gap-2">
                    <Edit3 size={18} className="text-amber-500"/>{uiText(" Edición del Calendario Semanal", locale)}</h3>
                  <p className="text-[10px] text-neutral-500 font-mono mt-1">{uiText("Cambia la fuente de alimentos o aporta razones clínicas día por día.", locale)}</p>
                </div>
                <div className="flex gap-1 overflow-x-auto w-full md:w-auto scrollbar-hide">
                  {['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo','Todos'].map(d => (
                    <button key={d} type="button" onClick={() => setSelectedCalendarDay(d)} className={`px-3 py-1.5 rounded-xl text-[10px] font-mono font-bold uppercase transition-all whitespace-nowrap ${selectedCalendarDay === d ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/20' : 'bg-black text-neutral-400 border border-neutral-800 hover:text-white'}`}>{uiText(d,locale)}</button>
                  ))}
                </div>
              </div>

              {/* 🔥 BOTÓN DE PDF CORREGIDO */}
              <div className="flex gap-2">
                <button onClick={async () => {
                  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
                    import('jspdf'),
                    import('jspdf-autotable'),
                  ]);
                  const doc = new jsPDF('landscape');
                  doc.setFillColor(10, 10, 10); doc.rect(0, 0, 300, 30, 'F');
                  doc.setTextColor(245, 158, 11); doc.setFontSize(18); doc.text('CALENDARIO NUTRICIONAL VIP', 14, 20);
                  const rows = weeklyCalendar.map(r => [r.day, r.meal, r.food, r.scale, r.macros, r.reason]);

                  // Sintaxis correcta para autoTable
                  autoTable(doc, {
                    startY: 40,
                    head: [['Día', 'Comida', 'Alimentos Sugeridos', 'Gr. Báscula', 'Aporte Macros', 'Justificación Clínica']],
                    body: rows,
                    theme: 'grid',
                    styles: { fontSize: 8, cellPadding: 3 },
                    headStyles: { fillColor: [20, 20, 20], textColor: [245, 158, 11] },
                    columnStyles: { 0: { fontStyle: 'bold' }, 4: { fontStyle: 'bold', textColor: [59, 130, 246] } }
                  });
                  drawPdfBrandFooter(doc, { instagram: brandInstagram });
                  doc.save(`Calendario_VIP_${athlete?.full_name?.replace(/\s+/g, '_')}.pdf`);
                }} className="bg-red-500/10 text-red-500 border border-red-500/30 hover:bg-red-500 hover:text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors flex items-center gap-2">
                  <FileText size={14}/>{uiText(" PDF", locale)}</button>

                <button onClick={async () => {
                  const XLSX = await import('xlsx');
                  const rows = weeklyCalendar.map(r => ({ 'Día': r.day, 'Comida': r.meal, 'Alimentos Recomendados': r.food, 'Gramaje en Báscula': r.scale, 'Aporte Real (Macros)': r.macros, 'Propósito Clínico': r.reason }));
                  const ws = XLSX.utils.json_to_sheet(rows); ws['!cols'] = [{wch: 10}, {wch: 10}, {wch: 35}, {wch: 25}, {wch: 20}, {wch: 40}];
                  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Calendario VIP"); XLSX.writeFile(wb, `Calendario_VIP_${athlete?.full_name?.replace(/\s+/g, '_')}.xlsx`);
                }} className="bg-green-500/10 text-green-500 border border-green-500/30 hover:bg-green-500 hover:text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors flex items-center gap-2">
                  <FileSpreadsheet size={14}/>{uiText(" Excel", locale)}</button>
              </div>

              <div className="space-y-4 max-h-[400px] overflow-y-auto pr-2">
                {weeklyCalendar
                  .map((item, indexInArray) => ({ item, indexInArray }))
                  .filter(({ item }) => selectedCalendarDay === 'Todos' || item.day === selectedCalendarDay)
                  .map(({ item, indexInArray }) => (
                    <div key={indexInArray} className="bg-black border border-neutral-800 rounded-2xl p-4 space-y-3 hover:border-neutral-700 transition-colors">
                      <div className="flex justify-between items-center border-b border-neutral-800/80 pb-2">
                        <span className="text-xs font-black uppercase text-amber-500 tracking-wider">{item.day} • {item.meal}</span>
                        <input type="text" value={item.macros} onChange={(e) => handleCalendarCellChange(indexInArray, 'macros', e.target.value)} placeholder={uiText("Aporte Macros", locale)} className="bg-neutral-900 border border-neutral-800 rounded px-2 py-1 text-[10px] font-mono text-blue-400 outline-none text-right focus:border-blue-500 w-48"/>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                        <div><label className="text-[8px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Alimento", locale)}</label><input type="text" value={item.food} onChange={(e) => handleCalendarCellChange(indexInArray, 'food', e.target.value)} className="w-full bg-neutral-900 border border-neutral-800 rounded-lg p-2 text-white outline-none focus:border-amber-500"/></div>
                        <div><label className="text-[8px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Báscula", locale)}</label><input type="text" value={item.scale} onChange={(e) => handleCalendarCellChange(indexInArray, 'scale', e.target.value)} className="w-full bg-neutral-900 border border-neutral-800 rounded-lg p-2 text-white outline-none focus:border-amber-500"/></div>
                        <div><label className="text-[8px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Justificación", locale)}</label><input type="text" value={item.reason} onChange={(e) => handleCalendarCellChange(indexInArray, 'reason', e.target.value)} className="w-full bg-neutral-900 border border-neutral-800 rounded-lg p-2 text-neutral-300 outline-none focus:border-amber-500"/></div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            </>
            )}

            {usesVersionedNutrition === true && hasLegacyCalendar(athlete?.custom_macros) && (
              <LegacyNutritionHistory audience="coach" calendar={athlete.custom_macros.weekly_calendar} athleteName={athlete?.full_name} brandInstagram={brandInstagram} />
            )}

            {usesVersionedNutrition !== null && (
            <button onClick={handleSaveNutritionOverride} disabled={isSavingDiet} className="w-full bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-widest text-xs py-5 rounded-2xl transition-all shadow-[0_0_20px_rgba(245,158,11,0.2)] disabled:opacity-50 flex items-center justify-center gap-2">
              {isSavingDiet ? <Loader2 size={18} className="animate-spin" /> : <><Save size={18}/> {usesVersionedNutrition ? uiText("Guardar alertas, herramientas y gráfica", locale) : uiText("Guardar Macros, UI y Calendario Nutricional", locale)}</>}
            </button>
            )}
          </div>
        )}

        {/* =================================================================================== */}
        {/* 🏋️ PESTAÑA: ENTRENAMIENTO (DONDE SE APRUEBA LA RUTINA TAMBIÉN)                      */}
        {/* =================================================================================== */}
        {activeTab === 'TRAINING' && (
          <div className="space-y-6 genesis-enter">
            {athlete?.id ? <TrainingDraftPanel athleteId={athlete.id} athleteUserId={athlete.user_id} focusDraft={focusDraft} onApproved={handleDraftApproved} onRequestEvaluation={() => requestEvaluation('training')} /> : null}
            <div className="bg-[#111] border border-neutral-800 p-6 rounded-3xl relative overflow-hidden max-w-4xl mx-auto">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                <div className="flex items-center gap-3">
                  <h2 className="text-xs font-black uppercase text-neutral-400 flex items-center gap-2"><Dumbbell size={16} style={{ color: theme?.brandColor || '#f59e0b' }}/>{uiText(" Edición de Arquitectura B2B", locale)}</h2>
                  <span className="text-[9px] bg-blue-500/20 border border-blue-500/30 text-blue-400 px-3 py-1 rounded-full font-black uppercase tracking-widest flex items-center gap-1 shadow-[0_0_10px_rgba(59,130,246,0.2)]">
                    <Target size={10} />{uiText(" Hoy Toca: Día ", locale)}{calculatedCurrentDay}
                  </span>
                </div>
              </div>

              {!canEditTraining && editablePlan && (
                 <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 backdrop-blur-md">
                   <div className="text-center max-w-sm px-6">
                     <div className="w-12 h-12 rounded-full bg-neutral-900 flex items-center justify-center border border-neutral-800 mx-auto mb-4"><Lock size={20} className="text-neutral-400" /></div>
                     <h3 className="font-black uppercase text-lg text-white mb-2">{uiText("Override Bloqueado", locale)}</h3>
                     <p className="text-[11px] text-neutral-400 font-mono mb-6">{uiText("La edición y aprobación de rutinas requiere el plan Coach Evolución o Élite.", locale)}</p>
                   </div>
                 </div>
              )}

              {editablePlan ? (
                <fieldset disabled={!canEditTraining} className={`space-y-6 min-w-0 ${!canEditTraining ? 'opacity-30 pointer-events-none blur-sm' : ''}`}>
                  <div className="bg-neutral-900/50 border border-neutral-800 rounded-2xl p-4">
                    <label className="text-[10px] font-black uppercase text-neutral-500 flex items-center gap-2 mb-2"><MessageSquareQuote size={14} style={{ color: theme?.brandColor || '#f59e0b' }}/>{uiText(" Anuncio Especial para la Rutina", locale)}</label>
                    <textarea value={coachNote} onChange={(e) => setCoachNote(e.target.value)} placeholder={uiText("Escribe instrucciones especiales que el atleta verá como un banner en su app...", locale)} className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-xs font-mono text-white outline-none h-20 resize-none" />
                  </div>

                  <div className="flex overflow-x-auto gap-2 pb-2 scrollbar-hide border-b border-neutral-800">
                    {editablePlan.map(day => (
                      <button key={day.day} onClick={() => {setActiveDayCoach(day.day);setExerciseLibraryTarget(null);}} className={`px-4 py-3 rounded-t-xl text-[10px] font-bold uppercase transition-all ${activeDayCoach === day.day ? 'bg-neutral-800 text-white border-b-2 border-white' : day.day === calculatedCurrentDay ? 'bg-blue-900/20 text-blue-400' : 'bg-transparent text-neutral-500 hover:text-white'}`}>{uiText("Día ", locale)}{day.day} {day.day === calculatedCurrentDay && uiText("(Hoy)", locale)}
                      </button>
                    ))}
                    {canEditTraining&&editablePlan.length<7&&<button type="button" onClick={handleCreateDay} className="genesis-workflow-secondary shrink-0 text-xs">{uiText('Añadir día',locale)}</button>}
                  </div>

                  {currentDayCoach && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                        <span className="text-[11px] font-bold text-white uppercase">{currentDayCoach.title}</span>
                        <button type="button" onClick={() => setExerciseLibraryTarget({dayNumber:currentDayCoach.day,replaceIndex:null})} className="genesis-workflow-secondary flex items-center gap-1 text-xs"><Plus size={14}/>{uiText('Biblioteca de ejercicios',locale)}</button>
                      </div>
                      {canEditTraining&&exerciseLibraryTarget?.dayNumber===currentDayCoach.day&&<CoachExerciseLibrary key={`${athlete.id}:${currentDayCoach.day}:${exerciseLibraryTarget.replaceIndex??'add'}`} dayNumber={currentDayCoach.day} exercises={currentDayCoach.exercises||[]} replaceIndex={exerciseLibraryTarget.replaceIndex} onSelect={handleCatalogPick} onCustom={()=>handleAddExercise(editablePlan.indexOf(currentDayCoach))} onClose={()=>setExerciseLibraryTarget(null)}/>}
                      {(currentDayCoach.exercises || []).map((exe, exIndex) => {
                        const dayIndex = editablePlan.indexOf(currentDayCoach);
                        return (
                          <div key={exIndex} data-testid="coach-exercise-row" className="bg-black border border-neutral-800 rounded-2xl p-4 flex gap-4">
                            <div className="flex-1 min-w-0 space-y-3">
                              <input aria-label={uiText('Nombre del ejercicio',locale)+' '+(exIndex+1)} value={exerciseDisplayName(exe,locale)} onChange={(e) => handleExChange(dayIndex, exIndex, 'name', e.target.value)} className="bg-transparent text-sm font-bold text-white outline-none w-full border-b border-neutral-800 pb-1 focus:border-neutral-500"/>
                              <div className="flex flex-wrap items-end gap-3">
                                <label className="min-w-40 flex-1 text-xs text-neutral-400">{uiText('Grupo muscular',locale)}<select aria-label={uiText('Grupo muscular del ejercicio',locale)+' '+(exIndex+1)} value={exe.muscle||'Personalizado'} onChange={e=>handleExChange(dayIndex,exIndex,'muscle',e.target.value)} className="genesis-workflow-input"><option value="Personalizado">{uiText('Personalizado',locale)}</option>{exe.muscle&&!MUSCLE_GROUPS.some(group=>group.id===exe.muscle)&&exe.muscle!=='Personalizado'&&<option value={exe.muscle}>{exe.muscle}</option>}{MUSCLE_GROUPS.map(group=><option key={group.id} value={group.id}>{groupLabel(group.id,locale)}</option>)}</select></label>
                                <button type="button" onClick={()=>setExerciseLibraryTarget({dayNumber:currentDayCoach.day,replaceIndex:exIndex})} className="genesis-workflow-secondary text-xs">{uiText('Sustituir desde biblioteca',locale)}</button>
                              </div>
                              {exe.catalog_id&&<p className="text-xs text-neutral-400">{regionLabel(exe.muscle,exe.muscle_region,locale)}</p>}
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <div><label className="text-[8px] uppercase text-neutral-500 font-bold block mb-1">{uiText("Sets", locale)}</label><input aria-label={uiText("Sets", locale)+' '+(exIndex+1)} value={exe.sets} onChange={(e) => handleExChange(dayIndex, exIndex, 'sets', e.target.value)} className="w-full bg-neutral-900 rounded p-1.5 text-xs text-center border border-neutral-800 outline-none text-white"/></div>
                                <div><label className="text-[8px] uppercase text-neutral-500 font-bold block mb-1">{uiText("Reps", locale)}</label><input aria-label={uiText("Reps", locale)+' '+(exIndex+1)} value={exe.reps} onChange={(e) => handleExChange(dayIndex, exIndex, 'reps', e.target.value)} className="w-full bg-neutral-900 rounded p-1.5 text-xs text-center border border-neutral-800 outline-none text-white"/></div>
                                <div><label className="text-[8px] uppercase text-neutral-500 font-bold block mb-1">{uiText("RIR (Fallo)", locale)}</label><input aria-label={uiText("RIR (Fallo)", locale)+' '+(exIndex+1)} value={exe.rir} onChange={(e) => handleExChange(dayIndex, exIndex, 'rir', e.target.value)} className="w-full bg-neutral-900 rounded p-1.5 text-xs text-center border border-neutral-800 outline-none text-white"/></div>
                                <div><label className="text-[8px] uppercase text-neutral-500 font-bold block mb-1">{uiText("Descanso", locale)}</label><input aria-label={uiText("Descanso", locale)+' '+(exIndex+1)} value={exe.restSets} onChange={(e) => handleExChange(dayIndex, exIndex, 'restSets', e.target.value)} className="w-full bg-neutral-900 rounded p-1.5 text-xs text-center border border-neutral-800 outline-none text-white"/></div>
                              </div>
                              <label className="block text-xs text-neutral-400">{uiText('Indicaciones del ejercicio',locale)}<textarea value={exe.execution||''} onChange={e=>handleExChange(dayIndex,exIndex,'execution',e.target.value)} className="genesis-workflow-input" rows={2}/></label>
                            </div>
                            <button type="button" aria-label={uiText('Quitar ejercicio',locale)+' '+(exIndex+1)} onClick={() => handleRemoveExercise(dayIndex, exIndex)} className="text-neutral-600 hover:text-red-500 mt-2"><X size={16}/></button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* ANCHOR V4: BOTÓN DE GUARDADO Y APROBACIÓN GLOBAL DEL PROTOCOLO */}
                  <button onClick={handleApproveRoutine} className="w-full mt-4 flex justify-center gap-2 bg-green-700 hover:bg-green-800 text-white font-black uppercase tracking-widest text-[10px] py-4 rounded-xl shadow-[0_0_15px_rgba(34,197,94,0.3)]">
                    <CheckCircle2 size={16}/>{uiText(" Guardar Override y Aprobar Protocolo General", locale)}</button>
                </fieldset>
              ) : (<div className="py-12 text-center border-2 border-dashed border-neutral-800 rounded-2xl"><p className="text-xs font-mono text-neutral-500">{uiText("Atleta no ha generado su matriz base en Trainer Pro.", locale)}</p>{canEditTraining&&<button type="button" onClick={handleCreateDay} className="genesis-workflow-primary mt-4">{uiText('Preparar rutina desde biblioteca',locale)}</button>}</div>)}
            </div>
            <TrainingInsightsSummary key={athlete.id} athleteId={athlete.id} unit={coachUnitSystem === 'IMPERIAL' ? 'lb' : 'kg'} onOpenHistory={() => setActiveTab('HISTORY')} />
          </div>
        )}

        {/* =================================================================================== */}
        {/* 📊 PESTAÑA: MONITOREO CANÓNICO DE DISCIPLINA + WEARABLE                            */}
        {/* =================================================================================== */}
        {activeTab === 'DISCIPLINE' && (
          <div className="genesis-enter max-w-5xl mx-auto">
            <CoachMonitoringPanel athlete={athlete} disciplineEnabled={canUseDiscipline} onOpenNutrition={() => setActiveTab('NUTRITION')} onOpenTraining={() => setActiveTab('TRAINING')} />
          </div>
        )}

        {/* =================================================================================== */}
        {/* 📷 PESTAÑA: GALERÍA VISUAL                                                          */}
        {/* =================================================================================== */}
        {activeTab === 'GALLERY' && (
          <div className="space-y-6 genesis-fade max-w-5xl mx-auto">

            <div className="bg-[#111] border border-neutral-800 p-6 rounded-3xl">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6 border-b border-neutral-800 pb-4">
                <div>
                  <h2 className="text-sm font-black uppercase text-white flex items-center gap-2">
                    <Camera size={18} style={{ color: theme?.brandColor || '#f59e0b' }}/>{uiText(" Galería de Evaluación Corporal", locale)}</h2>
                  <p className="text-[10px] text-neutral-500 font-mono mt-1">{uiText("Fotos opcionales de frente, perfil y espalda. Un espacio vacío indica que no se compartió esa vista.", locale)}</p>
                  <div className="mt-3"><ProgressZipButton photoSets={allPhotos} fileLabel={String(athlete?.id ?? '').slice(0, 8) || 'atleta'} /></div>
                </div>

                <div className="flex gap-2 overflow-x-auto w-full md:w-auto pb-1 scrollbar-hide">
                  {availablePhotoWeeks.map((wk) => (
                    <button
                      key={wk}
                      onClick={() => setSelectedWeekFilter(wk)}
                      className={`px-3 py-1.5 rounded-xl text-[10px] font-mono font-bold uppercase transition-all ${selectedWeekFilter === wk ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/20' : 'bg-neutral-900 text-neutral-400 border border-neutral-800 hover:text-white'}`}
                    >
                      {wk === 0 ? uiText("Semana 0 (Inicio)", locale) : [uiText("Semana ", locale), (wk)].join('')}
                    </button>
                  ))}
                </div>
              </div>

              {currentPhotoSet ? (
                <div className="space-y-4">
                  {currentPhotoSet.weight_recorded && (
                    <p className="text-xs font-mono text-neutral-400 bg-black border border-neutral-800 px-4 py-2 rounded-xl w-fit">{uiText("Peso en esta fecha: ", locale)}<strong className="text-amber-500">{formatCoachWeight(currentPhotoSet.weight_recorded)}</strong>
                    </p>
                  )}

                  {gallerySigning && (
                    <div className="text-[10px] font-mono text-neutral-500 flex items-center gap-2">
                      <Loader2 size={12} className="animate-spin" />{uiText("Autorizando evidencia privada...", locale)}</div>
                  )}

                  {gallerySigningError && (
                    <div className="text-[10px] font-mono text-red-400 border border-red-500/30 bg-red-500/10 rounded-xl px-3 py-2">
                      {gallerySigningError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-black border border-neutral-800 rounded-2xl p-3 relative group">
                      <div className="aspect-[3/4] rounded-xl overflow-hidden bg-neutral-900 mb-2">
                        {signedGalleryUrls.front ? (<img src={signedGalleryUrls.front || undefined} alt={uiText("Frente", locale)} className="w-full h-full object-cover group-hover:scale-105 transition-transform cursor-pointer" role="button" tabIndex={0} onClick={() => signedGalleryUrls.front && window.open(signedGalleryUrls.front, '_blank', 'noopener,noreferrer')} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.click(); } }} />) : <div className="h-full flex items-center justify-center p-4 text-center text-xs text-neutral-500">{gallerySigning ? uiText("Cargando foto…", locale) : currentPhotoSet.front_path || currentPhotoSet.front_url ? uiText("Foto no disponible", locale) : uiText("Sin foto de frente", locale)}</div>}
                      </div>
                      <span className="text-[10px] font-black uppercase text-neutral-400 tracking-widest block text-center">{uiText("1. Frente", locale)}</span>
                    </div>

                    <div className="bg-black border border-neutral-800 rounded-2xl p-3 relative group">
                      <div className="aspect-[3/4] rounded-xl overflow-hidden bg-neutral-900 mb-2">
                        {signedGalleryUrls.side ? (<img src={signedGalleryUrls.side || undefined} alt={uiText("Perfil", locale)} className="w-full h-full object-cover group-hover:scale-105 transition-transform cursor-pointer" role="button" tabIndex={0} onClick={() => signedGalleryUrls.side && window.open(signedGalleryUrls.side, '_blank', 'noopener,noreferrer')} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.click(); } }} />) : <div className="h-full flex items-center justify-center p-4 text-center text-xs text-neutral-500">{gallerySigning ? uiText("Cargando foto…", locale) : currentPhotoSet.side_path || currentPhotoSet.side_url ? uiText("Foto no disponible", locale) : uiText("Sin foto de perfil", locale)}</div>}
                      </div>
                      <span className="text-[10px] font-black uppercase text-neutral-400 tracking-widest block text-center">{uiText("2. Perfil / Lado", locale)}</span>
                    </div>

                    <div className="bg-black border border-neutral-800 rounded-2xl p-3 relative group">
                      <div className="aspect-[3/4] rounded-xl overflow-hidden bg-neutral-900 mb-2">
                        {signedGalleryUrls.back ? (<img src={signedGalleryUrls.back || undefined} alt={uiText("Espalda", locale)} className="w-full h-full object-cover group-hover:scale-105 transition-transform cursor-pointer" role="button" tabIndex={0} onClick={() => signedGalleryUrls.back && window.open(signedGalleryUrls.back, '_blank', 'noopener,noreferrer')} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.click(); } }} />) : <div className="h-full flex items-center justify-center p-4 text-center text-xs text-neutral-500">{gallerySigning ? uiText("Cargando foto…", locale) : currentPhotoSet.back_path || currentPhotoSet.back_url ? uiText("Foto no disponible", locale) : uiText("Sin foto de espalda", locale)}</div>}
                      </div>
                      <span className="text-[10px] font-black uppercase text-neutral-400 tracking-widest block text-center">{uiText("3. Espalda", locale)}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center border-2 border-dashed border-neutral-800 rounded-2xl space-y-2">
                  <ImageIcon size={32} className="text-neutral-700 mx-auto" />
                  <p className="text-xs font-mono text-neutral-500">{uiText("No hay fotos registradas para la Semana ", locale)}{selectedWeekFilter}.</p>
                </div>
              )}
            </div>

          </div>
        )}

        {activeTab === 'HISTORY' && (
          <div className="genesis-enter">
            <AthleteStatisticsCard key={athlete.id}>
              <TrainingExecutionReport
                key={`${athlete.id}:${program?.id ?? 'sin-programa'}`}
                athleteId={athlete.id}
                userId={athlete.user_id}
                coachId={athlete.coach_id}
                weighIns={photoLoadFailed ? null : allPhotos}
                unitSystem={coachUnitSystem}
                onOpenTraining={() => setActiveTab('TRAINING')}
                brandInstagram={brandInstagram}
              />
            </AthleteStatisticsCard>
          </div>
        )}

      </div>
    </div>
  );
}
