import { uiText } from '../i18n/interfaceText.js';
import { useTheme } from '../contexts/ThemeContext';
import AdminChatDock from '../components/AdminChatDock';
import AdminAnalytics from '../components/AdminAnalytics';
import PilotMetricsPanel from '../components/PilotMetricsPanel';
import { normalizeAdminPlan } from '../services/adminAnalytics';
import { accountStatusLabel, adminPlanLabel, coachRequestLabel } from '../utils/adminDisplayText.js';
import GenesisLoading from '../components/GenesisLoading';
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import {
  Users, ShieldAlert, CheckCircle2,
  Trash2, PauseCircle, PlayCircle, Loader2,
  Eye, Palette, UserCheck, RefreshCcw, Settings,
  Upload, AtSign, LayoutDashboard, Globe, Edit3, BarChart3, Funnel, Mail
} from 'lucide-react';
import LocaleToggle from '../components/LocaleToggle';
import { useLocale } from '../contexts/LocaleContext';
import NotificationCenter from '../components/NotificationCenter';
import CommandCenterShell from '../components/layout/CommandCenterShell';
import { buildAdminPaletteItems } from '../utils/commandPalette.js';
import { ADMIN_VIEWS, nextViewParams, viewFromParam } from '../utils/commandCenterViews.js';
import { matchesSearch } from '../utils/searchText.js';
import { BootTask } from '../components/session/BootIndicator.jsx';
import { SignOutButton } from '../components/session/SessionUi.jsx';
import HelpCenter, { HelpButton, TourInvitation } from '../components/guidance/GuidanceUi.jsx';
import { useGuidedTour } from '../components/guidance/useGuidedTour.jsx';
import { useSessionState } from '../session/sessionStore.js';

// F7.2 de diciembre: «Embudos y cohortes» se descarga solo al abrir su vista; el resumen, los atletas y los ajustes no la cargan.
const CommercialAnalyticsPanel = lazy(() => import('../components/CommercialAnalyticsPanel'));
// F8 de diciembre: «Campañas» (plataforma → coaches con permiso) también se descarga solo al abrir su vista.
const EmailCampaignsPanel = lazy(() => import('../components/email/EmailCampaignsPanel.jsx'));

const ADMIN_THEMES = [
  { id: 'dark', name: 'Dark Genesis', bg: 'bg-[#0a0a0a]', card: 'bg-[#111111]', border: 'border-neutral-800', text: 'text-white', accent: 'text-[#dfff00]' },
  { id: 'midnight', name: 'Midnight Blue', bg: 'bg-[#050B14]', card: 'bg-[#0A192F]', border: 'border-blue-900/50', text: 'text-blue-50', accent: 'text-blue-400' },
  { id: 'crimson', name: 'Crimson Force', bg: 'bg-[#1a0505]', card: 'bg-[#2a0808]', border: 'border-red-900/50', text: 'text-red-50', accent: 'text-red-500' },
  { id: 'cyberpunk', name: 'Cyberpunk Neon', bg: 'bg-[#0d0221]', card: 'bg-[#1a053a]', border: 'border-purple-500/30', text: 'text-pink-50', accent: 'text-cyan-400' },
  { id: 'emerald', name: 'Emerald Eco', bg: 'bg-[#021810]', card: 'bg-[#042f1f]', border: 'border-emerald-900/50', text: 'text-emerald-50', accent: 'text-emerald-400' },
  { id: 'light', name: 'Clean Light', bg: 'bg-neutral-50', card: 'bg-white', border: 'border-neutral-200', text: 'text-neutral-900', accent: 'text-blue-600' }
];

const LIFECYCLE_RECOVERY_STORAGE_KEY = 'genesis_lifecycle_recovery_v1';

const ADMIN_TOUR_CONTEXT = Object.freeze({ role: 'SUPER_ADMIN' });

export default function SuperAdminDashboard() {
  const navigate = useNavigate();
  const { locale } = useLocale();
  const copy = (es, en) => (locale === 'en' ? en : es);
  const [loading, setLoading] = useState(true);

  // PESTAÑAS MAESTRAS · F7.1: la vista vive en la URL (?view=athletes|settings|metrics): recarga y Atrás/Adelante la conservan.
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = viewFromParam(ADMIN_VIEWS, searchParams.get('view'));
  const setActiveTab = useCallback((view) => {
    setSearchParams((current) => nextViewParams(current, ADMIN_VIEWS, view));
  }, [setSearchParams]);

  const { theme, setAdminTheme, refreshTheme } = useTheme();
  const activeTheme = ADMIN_THEMES.find(item => item.id === theme.themeId) || ADMIN_THEMES[0];


  const [stats, setStats] = useState({ totalCoaches: 0, totalAthletes: 0, pendingCoaches: 0, pendingRequests: 0 });
  const [analyticsPlan, setAnalyticsPlan] = useState('ALL');
  const [athletes, setAthletes] = useState([]);
  const [athleteCoach, setAthleteCoach] = useState('ALL');
  const [athleteSearch, setAthleteSearch] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loadedAt, setLoadedAt] = useState(null);
  const [pendingCoaches, setPendingCoaches] = useState([]);
  const [activeCoaches, setActiveCoaches] = useState([]);
  const [requests, setRequests] = useState([]);
  const [highlightedRequestId, setHighlightedRequestId] = useState(null);

  const [globalSettings, setGlobalSettings] = useState({ watermark_url: '', instagram_handle: '@GenesisTech', watermark_opacity: 10, watermark_size: 50 });
  const [watermarkFile, setWatermarkFile] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [lifecycleAction, setLifecycleAction] = useState(null);
  const [lifecycleRecovery, setLifecycleRecovery] = useState(() => {
    try {
      const stored = sessionStorage.getItem(
        LIFECYCLE_RECOVERY_STORAGE_KEY
      );
      const parsed = stored ? JSON.parse(stored) : null;

      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof parsed.operationId === 'string' &&
        typeof parsed.targetUserId === 'string'
      ) {
        return parsed;
      }
    } catch {
      // El botón de reconciliación seguirá disponible para errores nuevos.
    }

    return null;
  });

  // Estados Edición Códigos
  const [editingCoachId, setEditingCoachId] = useState(null);
  const [editCodes, setEditCodes] = useState({ ign: '', evo: '', pro: '' });
  const [expandedCoachId, setExpandedCoachId] = useState(null);

  const changeTheme = (themeConfig) => {
    setAdminTheme(themeConfig.id);
  };

  const loadSuperAdminData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) return navigate('/');
      const results = await Promise.all([
        supabase.from('super_admin_settings').select('*').eq('id',1).maybeSingle(),
        supabase.from('coaches_profile').select('*').order('created_at',{ascending:false}),
        supabase.from('users_master').select('id, role, account_status, email'),
        supabase.from('athletes_profile').select('id, user_id, coach_id, full_name, b2c_plan, created_at'),
        supabase.from('admin_requests').select('*').eq('status','PENDING').order('created_at',{ascending:false}),
      ]);
      for (const result of results) if (result.error) throw result.error;
      const [settings,coaches,masters,athleteRows,requestRows] = results.map(result => result.data);
      if (settings) setGlobalSettings(settings);
      const users = new Map((masters || []).map(user => [user.id,user]));
      const fullCoaches = (coaches || []).filter(coach => (users.get(coach.user_id) || users.get(coach.id))?.role === 'COACH').map(coach => {
        const master = users.get(coach.user_id) || users.get(coach.id);
        const roster = (athleteRows || []).filter(athlete => athlete.coach_id === coach.id);
        return { ...coach, full_name:coach.full_name || 'Coach', account_status:master?.account_status || 'UNKNOWN',
          email:master?.email || coach.email || '—', total_athletes:roster.length,
          stats_ignicion:roster.filter(athlete => normalizeAdminPlan(athlete.b2c_plan)==='IGNICION').length,
          stats_evolucion:roster.filter(athlete => normalizeAdminPlan(athlete.b2c_plan)==='EVOLUCION').length,
          stats_elite:roster.filter(athlete => normalizeAdminPlan(athlete.b2c_plan)==='ELITE').length };
      });
      const pending = fullCoaches.filter(coach => coach.account_status === 'PENDING').sort((a,b)=>a.full_name.localeCompare(b.full_name));
      const directory = fullCoaches.filter(coach => coach.account_status !== 'PENDING').sort((a,b)=>b.total_athletes-a.total_athletes || a.full_name.localeCompare(b.full_name));
      const mappedRequests = (requestRows || []).map(request => ({ ...request, coach_data:fullCoaches.find(coach => coach.id===request.coach_id || coach.user_id===request.coach_id) }));
      setPendingCoaches(pending);
      setActiveCoaches(directory);
      setAthletes(athleteRows || []);
      setRequests(mappedRequests);
      setStats({totalCoaches:fullCoaches.filter(coach=>coach.account_status==='ACTIVE').length,totalAthletes:(athleteRows || []).length,pendingCoaches:pending.length,pendingRequests:mappedRequests.length});
      setLoadedAt(new Date());
    } catch (error) { setLoadError(error.message); }
    finally { setLoading(false); }
  }, [navigate]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void loadSuperAdminData();
    });
    return () => { cancelled = true; };
  }, [loadSuperAdminData]);

  const handleNotificationInboxChange = () => {
    loadSuperAdminData();
  };

  const handleNotificationOpen = (notification) => {
    if (notification?.type === 'ADMIN_REQUEST') {
      const requestId =
        notification.resource_type === 'ADMIN_REQUEST' &&
        typeof notification.resource_id === 'string'
          ? notification.resource_id
          : null;

      setActiveTab('DASHBOARD');
      setHighlightedRequestId(requestId);

      window.setTimeout(() => {
        document
          .getElementById(
            requestId
              ? `genesis-admin-request-${requestId}`
              : 'genesis-admin-request-queue'
          )
          ?.scrollIntoView({
            behavior: 'smooth',
            block: requestId ? 'center' : 'start',
          });
      }, 80);

      if (requestId) {
        window.setTimeout(() => {
          setHighlightedRequestId((current) =>
            current === requestId ? null : current
          );
        }, 3600);
      }

      return;
    }

    const athleteId =
      notification?.type === 'NEW_ATHLETE' &&
      notification.resource_type === 'ATHLETE' &&
      typeof notification.resource_id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        notification.resource_id
      )
        ? notification.resource_id
        : null;

    if (!athleteId) return;

    navigate(
      `/coach/client/${encodeURIComponent(athleteId)}`
    );
  };

  const handleApproveCoach = async (coach) => {
    try {
      const targetUserId = coach.user_id || coach.id;
      const baseNum = 100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
      await invokeAccountLifecycle({
        targetUserId,
        action: 'APPROVE'
      });
      const { error: profileError } = await supabase.from('coaches_profile').upsert({
        user_id: targetUserId,
        full_name: coach.full_name,
        invite_code_ignicion: `IGN-${baseNum}`,
        invite_code_evolucion: `EVO-${baseNum}`,
        invite_code_elite: `PRO-${baseNum}`
      }, { onConflict: 'user_id' });
      if (profileError) throw profileError;
      alert([uiText("✅ Licencia Aprobada. Códigos generados exitosamente.", locale)].join(''));
      loadSuperAdminData();
    } catch { alert(uiText("❌ Error al aprobar.", locale)); }
  };

  const rememberLifecycleRecovery = (payload) => {
    if (
      payload?.code !== 'HARD_DELETE_RECONCILIATION_REQUIRED' ||
      typeof payload?.operationId !== 'string' ||
      typeof payload?.targetUserId !== 'string'
    ) {
      return;
    }

    const recovery = {
      operationId: payload.operationId,
      targetUserId: payload.targetUserId,
      stage: typeof payload?.stage === 'string'
        ? payload.stage
        : 'FINALIZE'
    };

    try {
      sessionStorage.setItem(
        LIFECYCLE_RECOVERY_STORAGE_KEY,
        JSON.stringify(recovery)
      );
    } catch {
      // La reconciliación sigue disponible hasta cerrar esta pestaña.
    }

    setLifecycleRecovery(recovery);
  };

  const clearLifecycleRecovery = () => {
    try {
      sessionStorage.removeItem(LIFECYCLE_RECOVERY_STORAGE_KEY);
    } catch {
      // No impide actualizar el estado de esta pantalla.
    }

    setLifecycleRecovery(null);
  };

  const lifecycleErrorMessage = async (error, data) => {
    let payload =
      data && typeof data === 'object'
        ? data
        : null;

    try {
      const response = error?.context;
      const contextPayload = response?.clone
        ? await response.clone().json()
        : await response?.json?.();

      if (contextPayload && typeof contextPayload === 'object') {
        payload = contextPayload;
      }
    } catch {
      // Conserva el payload seguro ya disponible.
    }

    const code = payload?.code || 'LIFECYCLE_REQUEST_FAILED';
    const messages = {
      ACTOR_FORBIDDEN: 'Tu cuenta no tiene autoridad para ejecutar esta acción.',
      ACTOR_SESSION_INVALID: 'Tu sesión administrativa ya no es válida. Inicia sesión nuevamente.',
      AUTH_CLAIMS_INVALID: 'Genesis no pudo validar tu sesión administrativa.',
      AUTH_DELETE_FAILED: 'La eliminación de identidad quedó pendiente. La cuenta sigue bloqueada y puedes reconciliarla.',
      DATABASE_CLEANUP_FAILED: 'La limpieza de datos falló. La cuenta permanece suspendida y puedes reintentar.',
      DEPENDENCIES_EXIST: 'La cuenta conserva dependencias que impiden su eliminación.',
      HARD_DELETE_CONFIRMATION_REQUIRED: 'La confirmación de eliminación permanente no coincide.',
      HARD_DELETE_PREPARATION_FAILED: 'No fue posible preparar la eliminación. Intenta nuevamente.',
      HARD_DELETE_RECONCILIATION_REQUIRED: 'La eliminación quedó pendiente de reconciliación. Repite la confirmación para completarla de forma segura.',
      HARD_DELETE_RECOVERY_UNAVAILABLE: 'La reconciliación está temporalmente indisponible. Intenta nuevamente.',
      INVALID_TRANSITION: 'El estado actual de la cuenta no permite esa transición.',
      LAST_ACTIVE_SUPER_ADMIN: 'No se puede modificar al último SuperAdmin activo.',
      OPERATION_IN_PROGRESS: 'Ya hay una reconciliación en curso. Espera unos minutos antes de volver a intentarlo.',
      PREFLIGHT_UNAVAILABLE: 'La validación de seguridad está temporalmente indisponible.',
      SELF_ACTION_BLOCKED: 'No puedes ejecutar esta acción sobre tu propia cuenta.',
      STATUS_EXECUTION_FAILED: 'No fue posible cambiar el estado de la cuenta.',
      STORAGE_CLEANUP_FAILED: 'La limpieza de archivos falló. La cuenta permanece suspendida y puedes reintentar.',
      TARGET_NOT_FOUND: 'La cuenta seleccionada ya no existe.'
    };

    return {
      message: messages[code] || 'La operación de ciclo de vida no pudo completarse.',
      payload
    };
  };

  const invokeAccountLifecycle = async ({
    targetUserId,
    action,
    confirmation
  }) => {
    const body = {
      targetUserId,
      action
    };

    if (confirmation) {
      body.confirmation = confirmation;
    }

    const { data, error } =
      await supabase.functions.invoke(
        'genesis-account-lifecycle',
        { body }
      );

    if (error || data?.ok !== true) {
      const failure = await lifecycleErrorMessage(error, data);
      const lifecycleError = new Error(failure.message);
      lifecycleError.lifecyclePayload = failure.payload;
      throw lifecycleError;
    }

    return data;
  };

  const handleToggleCoachStatus = async (coachId, currentStatus) => {
    const action =
      currentStatus === 'ACTIVE'
        ? 'SUSPEND'
        : 'REACTIVATE';

    const actionLabel =
      action === 'SUSPEND'
        ? 'suspender'
        : 'reactivar';

    if (
      !window.confirm(
        [uiText("¿Confirmas que deseas ", locale), (actionLabel), " esta cuenta?"].join('')
      )
    ) {
      return;
    }

    try {
      setLifecycleAction({
        userId: coachId,
        action
      });

      const result = await invokeAccountLifecycle({
        targetUserId: coachId,
        action
      });

      alert(
        action === 'SUSPEND'
          ? `Cuenta suspendida. Sesiones revocadas: ${result.sessionsRevoked || 0}.`
          : 'Cuenta reactivada correctamente.'
      );

      await loadSuperAdminData();

    } catch (err) {
      alert([uiText("Error: ", locale), (err.message)].join(''));

    } finally {
      setLifecycleAction(null);
    }
  };

  const handleResumeLifecycleRecovery = async () => {
    const recovery = lifecycleRecovery;

    if (!recovery?.operationId || !recovery?.targetUserId) {
      return;
    }

    const expectedConfirmation =
      'HARD_DELETE:' + recovery.targetUserId;

    const confirmation = window.prompt(
      'La eliminación quedó pendiente de reconciliación. Para completarla escribe exactamente:\n\n' +
        expectedConfirmation,
      ''
    );

    if (confirmation === null) {
      return;
    }

    if (confirmation.trim() !== expectedConfirmation) {
      alert(uiText("La confirmación no coincide. La operación pendiente no fue modificada.", locale));
      return;
    }

    try {
      setLifecycleAction({
        userId: recovery.targetUserId,
        action: 'HARD_DELETE'
      });

      const result = await invokeAccountLifecycle({
        targetUserId: recovery.targetUserId,
        action: 'HARD_DELETE',
        confirmation: confirmation.trim()
      });

      clearLifecycleRecovery();

      alert(
        uiText("Reconciliación completada. Archivos retirados: ", locale) +
          (result.storageObjectsDeleted || 0) + '.'
      );

      await loadSuperAdminData();

    } catch (err) {
      rememberLifecycleRecovery(err?.lifecyclePayload);
      alert(uiText("Error: ", locale) + err.message);

    } finally {
      setLifecycleAction(null);
    }
  };

  const handleDeleteCoach = async (userId) => {
    const expectedConfirmation =
      `HARD_DELETE:${userId}`;

    const confirmation = window.prompt(
      `Esta operación es irreversible. Para continuar escribe exactamente:\n\n${expectedConfirmation}`
    );

    if (confirmation === null) {
      return;
    }

    if (confirmation.trim() !== expectedConfirmation) {
      alert(uiText("La confirmación no coincide. No se eliminó ninguna cuenta.", locale));
      return;
    }

    try {
      setLifecycleAction({
        userId,
        action: 'HARD_DELETE'
      });

      const result = await invokeAccountLifecycle({
        targetUserId: userId,
        action: 'HARD_DELETE',
        confirmation: confirmation.trim()
      });

      alert(
        `Cuenta eliminada. Archivos retirados: ${result.storageObjectsDeleted || 0}.`
      );

      await loadSuperAdminData();

    } catch (err) {
      rememberLifecycleRecovery(err?.lifecyclePayload);
      alert([uiText("Error: ", locale), (err.message)].join(''));

    } finally {
      setLifecycleAction(null);
    }
  };

  const handleResolveRequest = async (requestId, coachId, requestedPlan, newStatus) => {
    try {
      await supabase.from('admin_requests').update({ status: newStatus }).eq('id', requestId);
      if (newStatus === 'APPROVED' && requestedPlan) {
        await supabase.from('coaches_profile').update({ b2b_plan: requestedPlan }).or(`id.eq.${coachId},user_id.eq.${coachId}`);
      }
      loadSuperAdminData();
    } catch { alert(uiText("Error procesando solicitud.", locale)); }
  };

  const handleSaveCustomCodes = async (userId) => {
    try {
      await supabase.from('coaches_profile').upsert({ user_id: userId, invite_code_ignicion: editCodes.ign.toUpperCase(), invite_code_evolucion: editCodes.evo.toUpperCase(), invite_code_elite: editCodes.pro.toUpperCase() }, { onConflict: 'user_id' });
      alert(uiText("✅ Códigos actualizados correctamente.", locale)); setEditingCoachId(null); loadSuperAdminData();
    } catch { alert(uiText("❌ Error guardando códigos.", locale)); }
  };

  const handleSaveGlobalSettings = async (e) => {
    e.preventDefault();

    try {
      setSavingSettings(true);

      let finalUrl = globalSettings.watermark_url;

      if (watermarkFile) {
        const allowedMimeTypes = [
          'image/jpeg',
          'image/png',
          'image/webp'
        ];

        if (!allowedMimeTypes.includes(watermarkFile.type)) {
          throw new Error(
            'La marca de agua debe ser JPG, PNG o WEBP.'
          );
        }

        if (watermarkFile.size > 5 * 1024 * 1024) {
          throw new Error(
            'La marca de agua no puede superar 5 MB.'
          );
        }

        const fileExt = (
          watermarkFile.name.split('.').pop() || 'png'
        )
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');

        const filePath =
          `global/watermark_${Date.now()}.${fileExt}`;

        const { error: uploadErr } =
          await supabase.storage
            .from('genesis_brand_assets')
            .upload(
              filePath,
              watermarkFile,
              {
                cacheControl: '3600',
                upsert: false
              }
            );

        if (uploadErr) {
          throw uploadErr;
        }

        const { data } =
          supabase.storage
            .from('genesis_brand_assets')
            .getPublicUrl(filePath);

        if (!data?.publicUrl) {
          throw new Error(
            'Genesis no pudo generar la URL pública de la marca de agua.'
          );
        }

        finalUrl = data.publicUrl;
      }

      const { error: settingsError } =
        await supabase
          .from('super_admin_settings')
          .upsert({
            id: 1,
            watermark_url: finalUrl,
            instagram_handle:
              globalSettings.instagram_handle,
            watermark_opacity:
              globalSettings.watermark_opacity,
            watermark_size:
              globalSettings.watermark_size,
            updated_at: new Date().toISOString()
          });

      if (settingsError) {
        throw settingsError;
      }

      setWatermarkFile(null);
      await refreshTheme();

      alert(
        uiText("✅ Configuración Global Guardada.", locale)
      );

      await loadSuperAdminData();

    } catch (err) {
      console.error(
        'Genesis global branding error:',
        err
      );

      alert(
        [uiText("❌ Error guardando ajustes: ", locale), (err.message)].join('')
      );

    } finally {
      setSavingSettings(false);
    }
  };

  // Paleta: solo lo ya cargado por este panel (coaches, atletas con nombre/plan/coach y solicitudes pendientes).
  const paletteItems = useMemo(() => buildAdminPaletteItems({ locale, coaches: activeCoaches, pendingCoaches, athletes, requests }),
    [locale, activeCoaches, pendingCoaches, athletes, requests]);
  const scrollToId = (id) => window.setTimeout(() => {
    const target = document.getElementById(id);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target?.focus?.({ preventScroll: true });
  }, 80);
  // Detalle de un coach en el resumen (paleta y detalle de «Embudos y cohortes»).
  const openCoachDetail = (coachId) => { setActiveTab('DASHBOARD'); setExpandedCoachId(coachId); scrollToId(`genesis-admin-coach-${coachId}`); };
  const handlePaletteSelect = (item) => {
    const action = item?.action;
    if (!action) return;
    if (action.type === 'view') { setActiveTab(action.view); return; }
    switch (action.command) {
      case 'refresh': void loadSuperAdminData(); break;
      case 'requests': setActiveTab('DASHBOARD'); scrollToId('genesis-admin-request-queue'); break;
      case 'approvals': setActiveTab('DASHBOARD'); scrollToId('genesis-admin-pending-approvals'); break;
      case 'viewAthletes': setAthleteCoach(action.value); setAthleteSearch(''); setActiveTab('ATHLETES'); break;
      case 'coachDetail': openCoachDetail(action.value); break;
      case 'athleteDirectory': setAthleteCoach('ALL'); setAthleteSearch(action.value); setActiveTab('ATHLETES'); break;
      case 'request':
        setActiveTab('DASHBOARD');
        setHighlightedRequestId(action.value);
        scrollToId(`genesis-admin-request-${action.value}`);
        window.setTimeout(() => setHighlightedRequestId((current) => (current === action.value ? null : current)), 3600);
        break;
      default: break;
    }
  };

  // F7.3 de diciembre · Ayuda y recorrido del Super Admin (panel operativo, licencias, analítica B2B, búsqueda y salida).
  // Solo explica: no aprueba, suspende ni cambia nada.
  const { userId } = useSessionState();
  const [helpOpen, setHelpOpen] = useState(false);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const tour = useGuidedTour({ userId, profile: 'SUPER_ADMIN', locale, context: ADMIN_TOUR_CONTEXT });
  const startTour = tour.start;
  const startTourFromHelp = useCallback(() => {
    setHelpOpen(false);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => startTour(null)));
  }, [startTour]);

  // F7.2b: la carga del panel es una tarea de la capa de arranque (un solo indicador desde Login).
  if (loading) return <BootTask name="admin-dashboard" />;

  const allCoaches = [...activeCoaches, ...pendingCoaches];
  const knownCoachIds = new Set(allCoaches.map(coach => coach.id));
  const directoryAthletes = athletes.filter(athlete =>
    (athleteCoach === 'ALL' || (athleteCoach === 'UNASSIGNED' ? !knownCoachIds.has(athlete.coach_id) : athlete.coach_id === athleteCoach)) &&
    matchesSearch(athlete.full_name || '', athleteSearch));
  const viewAthletes = (coachId) => { setAthleteCoach(coachId); setAthleteSearch(''); setActiveTab('ATHLETES'); window.scrollTo({top:0,behavior:'smooth'}); };
  const viewLabels = {
    DASHBOARD: copy('Resumen', 'Overview'),
    ATHLETES: copy('Atletas', 'Athletes'),
    SETTINGS: copy('Ajustes', 'Settings'),
    METRICS: copy('Métricas del piloto', 'Pilot metrics'),
    ANALYTICS: copy('Embudos y cohortes', 'Funnels and cohorts'),
    CAMPAIGNS: copy('Campañas', 'Campaigns'),
  };
  const navigation = [
    { id: 'DASHBOARD', icon: LayoutDashboard },
    { id: 'ATHLETES', icon: Users },
    { id: 'SETTINGS', icon: Settings },
    { id: 'METRICS', icon: BarChart3 },
    { id: 'ANALYTICS', icon: Funnel },
    { id: 'CAMPAIGNS', icon: Mail },
  ].map((item) => ({ ...item, label: viewLabels[item.id], active: activeTab === item.id, onSelect: () => setActiveTab(item.id) }));
  // Cobertura de la paleta: lo cargado por las lecturas del panel (sin paginar: acotado por el máximo de filas de la API).
  const paletteCoverage = copy(`${athletes.length} atletas y ${allCoaches.length} coaches cargados`, `${athletes.length} athletes and ${allCoaches.length} coaches loaded`);
  if (loadError) return <div className="min-h-screen p-8 flex flex-col items-center justify-center gap-4" role="alert">
    <img src="/genesis-transformation.svg" alt={uiText("Genesis OS", locale)} className="w-16 h-16" />
    <h1>{copy('No pudimos actualizar el panel','Could not refresh the dashboard')}</h1>
    <p className="text-sm opacity-70">{loadError}</p>
    <button type="button" onClick={() => void loadSuperAdminData()} className="rounded-xl border border-current px-5 py-3">{copy('Reintentar','Retry')}</button>
  </div>;

  return (
    <CommandCenterShell
      className={`genesis-admin ${activeTheme.text} font-sans relative`}
      locale={locale}
      brandName={uiText("Genesis OS", locale)}
      workspaceLabel={copy("Súper Administrador", "Super Administrator")}
      currentLabel={viewLabels[activeTab]}
      title={`${copy("Súper Administrador", "Super Administrator")} · ${viewLabels[activeTab]}`}
      intro={false}
      navigation={navigation}
      sidebarFooter={<LocaleToggle compact className="w-full justify-center" />}
      palette={{ items: paletteItems, onSelect: handlePaletteSelect, coverage: paletteCoverage }}
      actions={(
        <>
          <HelpButton locale={locale} onOpen={() => setHelpOpen(true)} />
          <NotificationCenter
            showSystemActivity
            panelClass={activeTheme.card + " " + activeTheme.text}
            borderClass={activeTheme.border}
            accentClass={activeTheme.accent}
            onInboxChange={handleNotificationInboxChange}
            onNotificationOpen={handleNotificationOpen}
          />
          <LocaleToggle compact className="lg:hidden" />
          <SignOutButton iconSize={20} dataTour="signout" className="genesis-control genesis-press grid min-h-11 min-w-11 place-items-center text-red-500 transition-colors hover:text-red-400" />
        </>
      )}
    >
      <div className="relative z-10 space-y-10">
        {tour.invite ? (
          <TourInvitation locale={locale} onStart={(origin) => startTour(origin)} onDismiss={tour.dismissInvitation} />
        ) : null}

        {lifecycleRecovery && (
          <section className={`${activeTheme.card} border ${activeTheme.border} rounded-2xl p-5 shadow-xl flex flex-col gap-4 md:flex-row md:items-center md:justify-between`}>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-400">
                {copy("Reconciliación pendiente", "Pending reconciliation")}
              </p>
              <p className="mt-1 text-sm font-semibold">
                {copy("Una eliminación requiere completar su auditoría final de forma segura.", "A deletion requires a secure final audit to be completed.")}
              </p>
              <p className="mt-2 text-[10px] font-mono opacity-60 break-all">{copy('Operación:', 'Operation:')} {lifecycleRecovery.operationId} · {copy('Etapa:', 'Stage:')} {lifecycleRecovery.stage}</p>
            </div>
            <button
              type="button"
              onClick={handleResumeLifecycleRecovery}
              disabled={Boolean(lifecycleAction)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-[11px] font-black uppercase tracking-wider text-black transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {lifecycleAction?.action === 'HARD_DELETE'
                ? <Loader2 size={15} className="animate-spin" />
                : <RefreshCcw size={15} />}{uiText("Reconciliar eliminación", locale)}</button>
          </section>
        )}

        {/* ======================================================== */}
        {/* =================== TAB: DASHBOARD ===================== */}
        {/* ======================================================== */}
        {activeTab === 'DASHBOARD' && (
          <div className="genesis-enter space-y-10">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-neutral-500">{copy('Centro de operaciones', 'Operations center')}</p>
                <h2 className="mt-2 text-2xl font-black uppercase tracking-tight">{copy('Visión general del ecosistema', 'Ecosystem overview')}</h2>
                <p className="mt-2 max-w-2xl text-xs font-mono opacity-60">
                  {copy('Supervisa actividad, solicitudes y crecimiento de tus coaches desde un solo lugar.', 'Monitor activity, requests, and coach growth from one place.')}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs opacity-80"><button type="button" onClick={() => void loadSuperAdminData()} className="rounded-xl border border-current/25 p-3 flex items-center gap-2"><RefreshCcw size={14}/>{copy('Actualizar','Refresh')}</button>
                {copy('Actualizado:', 'Updated:')} {loadedAt?.toLocaleTimeString(locale)}
              </div>
            </div>

            {/* KPI GLOBALES */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className={`${activeTheme.card} bg-opacity-70 backdrop-blur-xl border ${activeTheme.border} p-6 genesis-panel rounded-3xl shadow-xl`}><p className="text-[11px] font-black uppercase tracking-widest opacity-60">{copy("Coaches Activos", "Active Coaches")}</p><h2 className="genesis-kpi-value text-4xl font-black font-mono mt-2">{stats.totalCoaches}</h2></div>
              <div className={`${activeTheme.card} bg-opacity-70 backdrop-blur-xl border ${activeTheme.border} p-6 genesis-panel rounded-3xl shadow-xl`}><p className="text-[11px] font-black uppercase tracking-widest opacity-60">{copy("Total Atletas", "Total Athletes")}</p><h2 className="genesis-kpi-value text-4xl font-black font-mono text-blue-400 mt-2">{stats.totalAthletes}</h2></div>
              <div className={`${activeTheme.card} bg-opacity-70 backdrop-blur-xl border ${activeTheme.border} p-6 genesis-panel rounded-3xl shadow-xl`}><p className="text-[11px] font-black uppercase tracking-widest opacity-60">{copy("Coaches Pendientes", "Pending Coaches")}</p><h2 className="genesis-kpi-value text-4xl font-black font-mono text-amber-500 mt-2">{stats.pendingCoaches}</h2></div>
              <div className={`${activeTheme.card} bg-opacity-70 backdrop-blur-xl border ${activeTheme.border} p-6 genesis-panel rounded-3xl shadow-xl`}><p className="text-[11px] font-black uppercase tracking-widest opacity-60">{copy("Peticiones Licencia", "License Requests")}</p><h2 className="genesis-kpi-value text-4xl font-black font-mono text-purple-400 mt-2">{stats.pendingRequests}</h2></div>
            </div>

            <AdminAnalytics coaches={allCoaches} athletes={athletes} plan={analyticsPlan} onPlanChange={setAnalyticsPlan} onViewAthletes={viewAthletes} className={`${activeTheme.card} border ${activeTheme.border}`} />

            <div id="genesis-admin-request-queue" tabIndex={-1} data-tour="admin-requests" className="scroll-mt-28 outline-none flex items-center justify-between border-b border-neutral-800/60 pb-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-500">{copy('Cola de solicitudes', 'Request queue')}</p>
                <p className="mt-1 text-xs opacity-60">{copy('Revisa cambios de licencia y peticiones pendientes.', 'Review license changes and pending requests.')}</p>
              </div>
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[10px] font-black text-amber-500">
                {requests.length}
              </span>
            </div>

            {/* PETICIONES DE CAMBIO DE PLAN */}
            {requests.length > 0 && (
              <div className={`bg-gradient-to-r from-amber-500/10 to-transparent border border-amber-500/30 p-8 genesis-panel rounded-3xl shadow-2xl backdrop-blur-lg`}>
                <h2 className="text-sm font-black uppercase tracking-widest text-amber-500 flex items-center gap-2 mb-6"><ShieldAlert size={20}/> {copy("Solicitudes de licencia", "License requests")}</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {requests.map((r) => {
                    const isHighlighted = highlightedRequestId === r.id;

                    return (
                      <div
                        id={`genesis-admin-request-${r.id}`}
                        key={r.id}
                        className={`${activeTheme.card} bg-opacity-80 border ${activeTheme.border} p-5 rounded-2xl transition-all duration-300 ${
                          isHighlighted
                            ? 'ring-2 ring-amber-400 shadow-[0_0_32px_rgba(245,158,11,0.35)]'
                            : ''
                        }`}
                      >
                      <h3 className="font-bold text-base">{r.coach_data?.full_name || uiText("Desconocido", locale)}</h3>
                      <p className="text-[10px] opacity-60 font-mono mb-3">{uiText("ID: ", locale)}{r.coach_data?.coach_code || '---'}</p>
                      <p className="text-xs font-mono mb-4">{copy("Solicita:", "Requests:")} <strong className="text-amber-500 uppercase bg-amber-500/10 px-2 py-1 rounded">{r.request_type === 'CUSTOM_PLAN_STUDY' ? copy('Estudio de plan a medida (Estudio)', 'Custom plan study') : coachRequestLabel(r.request_type, r.requested_plan, locale)}</strong></p>
                      {r.request_type === 'CUSTOM_PLAN_STUDY' && r.note && <p className="text-[11px] opacity-70 mb-4">{r.note}</p>}
                      <div className="flex gap-2 w-full">
                        <button onClick={() => handleResolveRequest(r.id, r.coach_id, r.requested_plan, 'REJECTED')} className="flex-1 py-2 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white transition-colors text-[10px] font-bold uppercase tracking-wider">{copy("Rechazar", "Reject")}</button>
                        <button onClick={() => handleResolveRequest(r.id, r.coach_id, r.requested_plan, 'APPROVED')} className="flex-1 py-2 rounded-xl bg-green-500/10 text-green-500 hover:bg-green-500 hover:text-white transition-colors text-[10px] font-bold uppercase tracking-wider">{copy("Aprobar", "Approve")}</button>
                      </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div id="genesis-admin-pending-approvals" tabIndex={-1} className="scroll-mt-28 flex items-center justify-between border-b border-neutral-800/60 pb-3 outline-none">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-500">{copy('Aprobaciones pendientes', 'Pending approvals')}</p>
                <p className="mt-1 text-xs opacity-60">{copy('Cuentas que requieren una decisión administrativa.', 'Accounts requiring an administrative decision.')}</p>
              </div>
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[10px] font-black text-amber-500">
                {pendingCoaches.length}
              </span>
            </div>

            {/* COACHES PENDIENTES */}
            {pendingCoaches.length > 0 && (
              <div className="bg-amber-500/10 border border-amber-500/50 p-8 genesis-panel rounded-3xl shadow-[0_0_40px_rgba(245,158,11,0.15)] backdrop-blur-lg">
                <h2 className="text-sm font-black uppercase tracking-widest text-amber-500 flex items-center gap-2 mb-6"><UserCheck size={20}/> {copy("Licencias Pendientes de Aprobación", "Licenses Pending Approval")}</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {pendingCoaches.map((c) => (
                    <div key={c.id} className={`${activeTheme.card} bg-opacity-80 border border-amber-500/30 p-5 rounded-2xl flex justify-between items-center`}>
                      <div><h3 className="font-bold text-base">{c.full_name}</h3><p className="text-[10px] opacity-60 font-mono">{c.email}</p></div>
                      <button onClick={() => handleApproveCoach(c)} className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black uppercase text-[10px] tracking-wider transition-all shadow-lg">{copy("Aprobar", "Approve")}</button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-b border-neutral-800/60 pb-3">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-400">{copy('Directorio de coaches', 'Coach directory')}</p>
              <p className="mt-1 text-xs opacity-60">{copy('Ordenado por cantidad de atletas para priorizar la gestión.', 'Sorted by athlete count to prioritize management.')}</p>
            </div>

            {/* COACHES ACTIVOS (ROSTER GLOBAL) */}
            <div className={`${activeTheme.card} bg-opacity-70 backdrop-blur-xl border ${activeTheme.border} p-8 genesis-panel rounded-3xl shadow-xl`}>
              <h2 className="text-sm font-black uppercase tracking-widest opacity-80 flex items-center gap-2 mb-6"><Users size={20}/> {copy("Directorio de entrenadores", "Coach directory")}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead>
                    <tr className={`border-b ${activeTheme.border} opacity-50 uppercase text-[10px] font-black tracking-widest`}>
                      <th className="pb-4 pl-2">{copy("Entrenador", "Coach")}</th><th className="pb-4">{copy("Códigos de acceso", "Access codes")}</th><th className="pb-4">{copy("Licencia", "B2B Tier")}</th><th className="pb-4">{copy("Atletas", "Athletes")}</th><th className="pb-4 text-center">{copy("Estado", "Status")}</th><th className="pb-4 text-right pr-2">{copy("Acciones", "Actions")}</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${activeTheme.border} divide-opacity-30`}>
                    {activeCoaches.map((c) => {
                      const codeIGN = c.invite_code_ignicion || (c.coach_code ? `IGN-${c.coach_code}` : 'N/A');
                      const codeEVO = c.invite_code_evolucion || (c.coach_code ? `EVO-${c.coach_code}` : 'N/A');
                      const codePRO = c.invite_code_elite || (c.coach_code ? `PRO-${c.coach_code}` : 'N/A');
                      const accountUserId = c.user_id || c.id;
                      const lifecycleBusy =
                        lifecycleAction?.userId === accountUserId;

                      return [
                        <tr key={`${c.id}-row`} id={`genesis-admin-coach-${c.id}`} className="scroll-mt-28 hover:bg-white/5 transition-colors">
                          <td className="py-4 pl-2"><p className="font-bold uppercase text-sm">{c.full_name}</p><p className="text-[10px] opacity-50">{c.email}</p></td>
                          <td className="py-4 pr-4">
                            {editingCoachId === c.user_id ? (
                              <div className="flex flex-col gap-2 bg-black/50 p-3 rounded-xl border border-neutral-700">
                                <input value={editCodes.ign} onChange={e => setEditCodes({...editCodes, ign: e.target.value})} className="bg-black text-xs text-white p-2 border border-neutral-700 rounded" placeholder={uiText("IGN", locale)} />
                                <input value={editCodes.evo} onChange={e => setEditCodes({...editCodes, evo: e.target.value})} className="bg-black text-xs text-white p-2 border border-neutral-700 rounded" placeholder={uiText("EVO", locale)} />
                                <input value={editCodes.pro} onChange={e => setEditCodes({...editCodes, pro: e.target.value})} className="bg-black text-xs text-white p-2 border border-neutral-700 rounded" placeholder={uiText("PRO", locale)} />
                                <div className="flex gap-2 mt-1">
                                  <button onClick={() => handleSaveCustomCodes(c.user_id)} className="flex-1 bg-green-600 text-white font-black py-2 rounded">{copy("Guardar", "Save")}</button>
                                  <button onClick={() => setEditingCoachId(null)} className="flex-1 bg-neutral-800 text-white font-black py-2 rounded">{copy("Cerrar", "Close")}</button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col gap-1 text-[10px] font-mono">
                                <span className="text-neutral-300">{uiText("IGN: ", locale)}{codeIGN}</span>
                                <span className="text-blue-300">{uiText("EVO: ", locale)}{codeEVO}</span>
                                <span className="text-amber-400">{uiText("PRO: ", locale)}{codePRO}</span>
                                <button onClick={() => { setEditingCoachId(c.user_id); setEditCodes({ ign: codeIGN, evo: codeEVO, pro: codePRO }); }} className="text-[9px] text-blue-500 mt-1 flex items-center gap-1"><Edit3 size={10}/> {copy("Editar", "Edit")}</button>
                              </div>
                            )}
                          </td>
                          <td className="py-4"><span className={`font-bold ${activeTheme.accent}`}>{adminPlanLabel(c.b2b_plan, locale)}</span></td>
                          <td className="py-4"><span className="font-bold">{copy('Total:', 'Total:')} {c.total_athletes}</span></td>
                          <td className="py-4 text-center"><span className={`px-2 py-1 rounded-full ${c.account_status === 'ACTIVE' ? 'bg-green-500/20 text-green-500' : 'bg-red-500/20 text-red-500'}`}>{accountStatusLabel(c.account_status, locale)}</span></td>
                          <td className="py-4 text-right pr-2 space-x-2">
                            <button
                              onClick={() => setExpandedCoachId((current) => current === c.id ? null : c.id)}
                              className={`p-2.5 rounded-xl border ${activeTheme.border} hover:bg-white/10 transition-colors bg-black/30`}
                              title={copy('Ver detalle', 'View details')}
                              aria-label={`${copy('Ver detalle de', 'View details for')} ${c.full_name}`}
                              aria-expanded={expandedCoachId === c.id}
                            >
                              <Eye size={16}/>
                            </button>
                            <button
                              onClick={() => handleToggleCoachStatus(accountUserId, c.account_status)}
                              disabled={Boolean(lifecycleAction)}
                              className={`p-2.5 rounded-xl border ${activeTheme.border} hover:bg-black/50 bg-black/30 disabled:cursor-not-allowed disabled:opacity-40`}
                              title={c.account_status === 'ACTIVE' ? uiText("Suspender cuenta", locale) : uiText("Reactivar cuenta", locale)}
                              aria-label={`${c.account_status === 'ACTIVE' ? copy('Suspender', 'Suspend') : copy('Reactivar', 'Reactivate')} ${c.full_name}`}
                            >
                              {lifecycleBusy && lifecycleAction.action !== 'HARD_DELETE'
                                ? <Loader2 size={16} className="animate-spin"/>
                                : c.account_status === 'ACTIVE'
                                  ? <PauseCircle size={16}/>
                                  : <PlayCircle size={16}/>}
                            </button>
                            <button
                              onClick={() => handleDeleteCoach(accountUserId)}
                              disabled={Boolean(lifecycleAction)}
                              className={`p-2.5 rounded-xl border ${activeTheme.border} hover:bg-red-500/20 hover:border-red-500/50 text-red-500 bg-black/30 transition-colors disabled:cursor-not-allowed disabled:opacity-40`}
                              title={uiText("Eliminar cuenta permanentemente", locale)}
                              aria-label={`${copy('Eliminar cuenta de', 'Delete account for')} ${c.full_name}`}
                            >
                              {lifecycleBusy && lifecycleAction.action === 'HARD_DELETE'
                                ? <Loader2 size={16} className="animate-spin"/>
                                : <Trash2 size={16}/>}
                            </button>
                          </td>
                        </tr>,
                        expandedCoachId === c.id ? (
                          <tr key={`${c.id}-detail`} className={activeTheme.border}>
                            <td colSpan="6" className={`border-b ${activeTheme.border} bg-black/20 p-4`}>
                              <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
                                <div>
                                  <p className="text-[9px] font-black uppercase tracking-widest opacity-50">{copy('Plan B2B', 'B2B plan')}</p>
                                  <p className="mt-1 text-xs font-bold">{adminPlanLabel(c.b2b_plan, locale)}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] font-black uppercase tracking-widest opacity-50">{copy('Total atletas', 'Total athletes')}</p>
                                  <p className="genesis-kpi-value mt-1 text-sm font-black">{c.total_athletes || 0}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] font-black uppercase tracking-widest text-neutral-400">{adminPlanLabel('IGNICION', locale)}</p>
                                  <p className="genesis-kpi-value mt-1 text-sm font-black">{c.stats_ignicion || 0}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] font-black uppercase tracking-widest text-blue-400">{adminPlanLabel('EVOLUCION', locale)}</p>
                                  <p className="genesis-kpi-value mt-1 text-sm font-black text-blue-300">{c.stats_evolucion || 0}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] font-black uppercase tracking-widest text-amber-400">{adminPlanLabel('ELITE', locale)}</p>
                                  <p className="genesis-kpi-value mt-1 text-sm font-black genesis-text-accent">{c.stats_elite || 0}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] font-black uppercase tracking-widest opacity-50">{copy('Estado', 'Status')}</p>
                                  <p className="mt-1 text-xs font-bold">{accountStatusLabel(c.account_status, locale)}</p>
                                </div>
                              </div>
                              <p className="mt-4 border-t border-neutral-800/60 pt-3 text-[10px] font-mono opacity-60">{c.email}</p>
                            </td>
                          </tr>
                        ) : null
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* =================== TAB: MY ROSTER ===================== */}
        {/* ======================================================== */}
        {activeTab === 'ATHLETES' && <section className={`genesis-enter ${activeTheme.card} border ${activeTheme.border} rounded-2xl p-5 space-y-5`}>
          <div><h2 className="text-xl font-black">{copy('Directorio de atletas','Athlete directory')}</h2><p className="mt-2 text-sm opacity-70">{copy('Vista administrativa de vinculación y plan. El seguimiento clínico permanece en la ficha autorizada del entrenador.','Administrative view of assignment and plan. Clinical monitoring remains in the authorized coach profile.')}</p></div>
          <div className="flex flex-wrap gap-3">
            <input className="admin-filter flex-1 min-w-0" aria-label={copy('Buscar atleta','Search athlete')} placeholder={copy('Buscar por nombre','Search by name')} value={athleteSearch} onChange={event=>setAthleteSearch(event.target.value)}/>
            <select className="admin-filter" aria-label={copy('Filtrar por entrenador','Filter by coach')} value={athleteCoach} onChange={event=>setAthleteCoach(event.target.value)}>
              <option value="ALL">{copy('Todos los entrenadores','All coaches')}</option><option value="UNASSIGNED">{copy('Sin entrenador disponible','No available coach')}</option>
              {allCoaches.map(coach=><option key={coach.id} value={coach.id}>{coach.full_name}</option>)}
            </select>
          </div>
          <p className="text-sm opacity-70">{directoryAthletes.length} / {athletes.length} {copy('atletas','athletes')}</p>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-current/20"><th className="p-3">{copy('Atleta','Athlete')}</th><th className="p-3">{copy('Entrenador','Coach')}</th><th className="p-3">{copy('Plan del atleta','Athlete plan')}</th></tr></thead><tbody>
            {directoryAthletes.map(athlete=><tr key={athlete.id} className="border-b border-current/10"><td className="p-3">{athlete.full_name || copy('Sin nombre','Unnamed')}</td><td className="p-3">{allCoaches.find(coach=>coach.id===athlete.coach_id)?.full_name || copy('Sin entrenador disponible','No available coach')}</td><td className="p-3">{adminPlanLabel(normalizeAdminPlan(athlete.b2c_plan), locale)}</td></tr>)}
          </tbody></table></div>
          {!directoryAthletes.length && <p className="py-8 text-center text-sm opacity-70">{copy('No hay atletas que coincidan con este filtro.','No athletes match this filter.')}</p>}
        </section>}

        {activeTab === 'METRICS' && <PilotMetricsPanel />}
        {activeTab === 'ANALYTICS' && (
          <Suspense fallback={<div className="flex justify-center py-10" role="status"><GenesisLoading /></div>}>
            <CommercialAnalyticsPanel scope="ADMIN" onOpenCoach={openCoachDetail} />
          </Suspense>
        )}
        {activeTab === 'CAMPAIGNS' && (
          <Suspense fallback={<div className="flex justify-center py-10" role="status"><GenesisLoading /></div>}>
            <EmailCampaignsPanel scope="PLATFORM" />
          </Suspense>
        )}

        {activeTab === 'SETTINGS' && (
           <div className="genesis-enter max-w-5xl mx-auto space-y-8">
            <div className={`${activeTheme.card} bg-opacity-70 backdrop-blur-xl border ${activeTheme.border} p-8 genesis-panel rounded-3xl shadow-xl`}>
              <div className="flex items-center gap-4 mb-8 border-b border-neutral-800/50 pb-6">
                <div className={`w-12 h-12 rounded-xl bg-black/30 flex items-center justify-center border ${activeTheme.border}`}><Palette className={activeTheme.accent} size={24}/></div>
                <div>
                  <h2 className="text-xl font-black uppercase tracking-tight">{copy("Apariencia del Sistema", "System Appearance")}</h2>
                  <p className="text-[11px] font-mono opacity-60 mt-1">{copy("Personaliza el ecosistema visual de tu panel de Súper Administrador.", "Customize the visual ecosystem of your Super Admin panel.")}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {ADMIN_THEMES.map(t => (
                  <button
                    key={t.id}
                    onClick={() => changeTheme(t)}
                    className={`p-5 rounded-2xl text-left transition-all duration-300 border ${activeTheme.id === t.id ? `${t.bg} border-white shadow-[0_0_20px_rgba(255,255,255,0.1)] scale-[1.02]` : `${activeTheme.card} ${activeTheme.border} hover:border-white/50 opacity-70 hover:opacity-100`}`}
                  >
                    <p className={`text-xs font-black uppercase tracking-widest ${activeTheme.id === t.id ? t.accent : ''}`}>{t.name}</p>
                    <div className="flex gap-2 mt-4">
                      <div className={`w-6 h-6 rounded-full ${t.bg} border border-neutral-600 shadow-inner`}></div>
                      <div className={`w-6 h-6 rounded-full ${t.card} border border-neutral-600 shadow-inner`}></div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className={`${activeTheme.card} bg-opacity-70 backdrop-blur-xl border ${activeTheme.border} p-8 genesis-panel rounded-3xl shadow-xl`}>
              <div className="flex items-center gap-4 mb-8 border-b border-neutral-800/50 pb-6">
                <div className={`w-12 h-12 rounded-xl bg-black/30 flex items-center justify-center border ${activeTheme.border}`}><Globe className={activeTheme.accent} size={24}/></div>
                <div>
                  <h2 className="text-xl font-black uppercase tracking-tight">{copy("Autoridad y Marca Global", "Global Authority and Branding")}</h2>
                  <p className="text-[11px] font-mono opacity-60 mt-1">{copy("Lo que subas aquí dominará el fondo del ecosistema de los Coaches Ignición y Evolución.", "Anything uploaded here will control the background across the Ignition and Evolution coach ecosystem.")}</p>
                </div>
              </div>

              <form onSubmit={handleSaveGlobalSettings} className="space-y-6">
                <div>
                  <label className="text-[10px] font-black uppercase opacity-60 block mb-3">{copy("Logotipo Maestro (Súper Admin)", "Master Logo (Super Admin)")}</label>
                  <div className="flex items-center gap-6">
                    <div className={`w-32 h-32 border-2 border-dashed ${activeTheme.border} rounded-2xl flex items-center justify-center bg-black/30 overflow-hidden relative group hover:border-white transition-colors`}>
                      {globalSettings.watermark_url ? <img src={globalSettings.watermark_url} alt={copy('Marca de Agua', 'Watermark')} className="w-full h-full object-contain p-2 opacity-50"/> : <Upload size={24} className="opacity-50"/>}
                      <input type="file" accept="image/*" aria-label={copy("Subir marca de agua", "Upload watermark")} onChange={(e) => setWatermarkFile(e.target.files[0])} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"/>
                    </div>
                    <p className="text-xs font-mono opacity-50 max-w-xs">{copy("Haz clic en el recuadro para subir una imagen PNG transparente de alta resolución.", "Click the box to upload a high-resolution transparent PNG image.")}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
                  <div className="bg-black/30 border border-neutral-800/50 rounded-2xl p-5">
                    <label className="text-[10px] font-black uppercase opacity-60 flex justify-between mb-3"><span>{copy("Opacidad Visual", "Visual Opacity")}</span> <span className={activeTheme.accent}>{globalSettings.watermark_opacity}%</span></label>
                    <input type="range" min="1" max="100" aria-label={copy("Opacidad Visual", "Visual Opacity")} value={globalSettings.watermark_opacity} onChange={(e) => setGlobalSettings({...globalSettings, watermark_opacity: e.target.value})} className="w-full accent-white"/>
                  </div>
                  <div className="bg-black/30 border border-neutral-800/50 rounded-2xl p-5">
                    <label className="text-[10px] font-black uppercase opacity-60 flex justify-between mb-3"><span>{copy("Tamaño en Pantalla", "On-screen Size")}</span> <span className={activeTheme.accent}>{globalSettings.watermark_size}%</span></label>
                    <input type="range" min="10" max="150" aria-label={copy("Tamaño en Pantalla", "On-screen Size")} value={globalSettings.watermark_size} onChange={(e) => setGlobalSettings({...globalSettings, watermark_size: e.target.value})} className="w-full accent-white"/>
                  </div>
                </div>

                <div className="pt-2">
                  <label className="text-[10px] font-black uppercase opacity-60 block mb-2">{copy("Firma Digital (Redes Sociales)", "Digital Signature (Social Media)")}</label>
                  <div className="relative">
                    <AtSign className="absolute left-4 top-1/2 -translate-y-1/2 opacity-50" size={18}/>
                    <input type="text" value={globalSettings.instagram_handle} onChange={(e) => setGlobalSettings({...globalSettings, instagram_handle: e.target.value})} placeholder={uiText("@TuUsuario", locale)} className={`w-full bg-black/50 border ${activeTheme.border} rounded-2xl pl-12 pr-4 py-4 text-sm font-mono outline-none focus:border-white transition-colors`}/>
                  </div>
                </div>

                <div className="pt-6 border-t border-neutral-800/50">
                  <button type="submit" disabled={savingSettings} className="bg-white hover:bg-neutral-200 text-black font-black uppercase tracking-widest text-[11px] py-4 px-8 rounded-xl transition-all shadow-xl disabled:opacity-50 flex items-center justify-center gap-2">
                    {savingSettings ? <Loader2 size={16} className="animate-spin"/> : <><CheckCircle2 size={16}/> {copy("Guardar marca global", "Save global branding")}</>}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
      <AdminChatDock />
      <HelpCenter
        open={helpOpen}
        onClose={closeHelp}
        locale={locale}
        tour={{ available: true, status: tour.record?.status ?? null, onStart: startTourFromHelp }}
      />
      {tour.element}
    </CommandCenterShell>
  );
}

