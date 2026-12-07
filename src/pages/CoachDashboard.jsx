import { uiText } from '../i18n/interfaceText.js';
import { programTierLabel } from '../utils/programActivationText.js';
import GenesisLoading from '../components/GenesisLoading';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useTheme } from '../contexts/ThemeContext';
import {
  Users, Activity, ArrowRight, ShieldCheck,
  Settings, UserPlus, LogOut, MessageSquare, Globe, Copy, Check, X, Lock,
  ChartNoAxesCombined, Inbox, Funnel
} from 'lucide-react';
import CoachInvitations from '../components/CoachInvitations';
import CoachTriagePanel from '../components/CoachTriagePanel';
import { canCoachSellAthletePlan } from '../core/plans/planDefinitions.js';
import { isCoachAthleteInvitationsEnabled } from '../utils/invitationFlags';
import { useLocale } from '../contexts/LocaleContext';
import NotificationCenter from '../components/NotificationCenter';
import CommandCenterShell from '../components/layout/CommandCenterShell';
import LocaleToggle from '../components/LocaleToggle';
import { useNativeDialog } from '../components/ui/useNativeDialog.js';
import { capacityFromServer } from '../utils/coachCapacity.js';
import { buildCoachPaletteItems } from '../utils/commandPalette.js';
import { COACH_VIEWS, layoutFromParam, nextViewParams, viewFromParam } from '../utils/commandCenterViews.js';
import {
  GenesisEmptyState,
  GenesisMetric,
  GenesisSectionHeading,
  GenesisSurface,
} from '../components/ui/GenesisUi';

// F7.2 de diciembre: «Embudos y cohortes» se descarga solo al abrir su vista (Coach Élite); el resto del panel no la carga.
const CommercialAnalyticsPanel = lazy(() => import('../components/CommercialAnalyticsPanel'));

const formatRosterActivityDate = (dateKey, emptyLabel = 'Sin registro') => {
  if (!dateKey || typeof dateKey !== 'string') return emptyLabel;

  const [year, month, day] = dateKey.split('-');

  if (!year || !month || !day) return dateKey;

  return `${month}/${day}/${year}`;
};

export default function CoachDashboard() {
  const navigate = useNavigate();
  const { theme } = useTheme();
  const { locale } = useLocale();
  const copy = (es, en) => (locale === 'en' ? en : es);

  const [loading, setLoading] = useState(true);
  const [coachProfile, setCoachProfile] = useState(null);
  const [roster, setRoster] = useState([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, active: 0, waiting: 0 });

  // F7.1: la vista vive en la URL (?view=today&layout=board): recarga, enlaces directos y Atrás/Adelante la conservan.
  const [searchParams, setSearchParams] = useSearchParams();
  // F7.2: la vista de analítica solo existe para un COACH con plan Élite; cualquier otro perfil cae en «Mi Tribu».
  const analyticsAllowed = theme?.role !== 'SUPER_ADMIN' && coachProfile?.b2b_plan === 'ELITE';
  const requestedTab = viewFromParam(COACH_VIEWS, searchParams.get('view'));
  const activeTab = requestedTab === 'ANALYTICS' && !analyticsAllowed ? 'ROSTER' : requestedTab;
  const todayLayout = layoutFromParam(searchParams.get('layout'));
  const selectView = useCallback((view, options = {}) => {
    setSearchParams((current) => nextViewParams(current, COACH_VIEWS, view, options));
  }, [setSearchParams]);

  // Plazas con los datos y topes del servidor (genesis_coach_athlete_capacity: 5, 15 o 149).
  const [capacity, setCapacity] = useState({ status: 'loading', state: null });

  const [showAcquisitionModal, setShowAcquisitionModal] = useState(false);
  const closeAcquisition = useCallback(() => setShowAcquisitionModal(false), []);
  const { ref: acquisitionRef, onBackdropClick: onAcquisitionBackdrop } = useNativeDialog(showAcquisitionModal, closeAcquisition);
  // Copiar: el éxito se muestra solo tras confirmar el portapapeles; un error conserva el botón y se anuncia.
  const [copyState, setCopyState] = useState({ code: null, status: 'idle' });
  const copyTimer = useRef(null);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
const fetchDashboardData = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return navigate('/');

      const { data: coachData } = await supabase.from('coaches_profile').select('*').eq('user_id', session.user.id).single();
      setCoachProfile(coachData);

      const [
        { data: athletesData, error: athletesError },
        { data: activityData, error: activityError },
        capacityResult,
      ] = await Promise.all([
        supabase
          .from('athletes_profile')
          .select('id, user_id, full_name, b2c_plan, routine_status')
          .eq('coach_id', coachData.id)
          .order('created_at', { ascending: false }),

        supabase.rpc('get_coach_roster_activity'),
        supabase.rpc('genesis_coach_athlete_capacity'),
      ]);

      // Si la función no responde (o no aplica, p. ej. Super Admin en modo coach), no se inventa un recuento en el cliente.
      const serverCapacity = capacityResult?.error ? null : capacityFromServer(capacityResult?.data);
      setCapacity(serverCapacity
        ? { status: 'ready', state: serverCapacity }
        : { status: /GENESIS_CAPACITY_COACH_REQUIRED/.test(String(capacityResult?.error?.message || '')) ? 'not-applicable' : 'unavailable', state: null });

      if (athletesError) throw athletesError;
      if (activityError) throw activityError;

      const athleteIds =
        (athletesData || []).map((athlete) => athlete.id);

      let programsData = [];

      if (athleteIds.length > 0) {
        const {
          data: loadedPrograms,
          error: programsError,
        } = await supabase
          .from('athlete_programs')
          .select(
            'athlete_id, status, starts_at, ends_at, created_at'
          )
          .eq('coach_id', coachData.id)
          .in('athlete_id', athleteIds)
          .in('status', [
            'SCHEDULED',
            'ACTIVE',
            'PAUSED',
          ])
          .order('created_at', { ascending: false });

        if (programsError) throw programsError;

        programsData = loadedPrograms || [];
      }

      const programByAthleteId = new Map();

      programsData.forEach((program) => {
        if (!programByAthleteId.has(program.athlete_id)) {
          programByAthleteId.set(
            program.athlete_id,
            program
          );
        }
      });

      const activityByAthleteId = new Map(
        (activityData || []).map((row) => [
          row.athlete_id,
          row,
        ])
      );

      // Identidad canónica: nunca excluir clientes comparando nombres.
      const realClients = (athletesData || [])
        .filter((athlete) => athlete.user_id !== session.user.id)
        .map((athlete) => ({
          ...athlete,
          activity: activityByAthleteId.get(athlete.id) || null,
          program: programByAthleteId.get(athlete.id) || null,
        }));

      setRoster(realClients);

      const hasActivatedProgram = (athlete) =>
        ['SCHEDULED', 'ACTIVE', 'PAUSED'].includes(
          athlete.program?.status
        );

      setStats({
        total: realClients.length,
        pending: realClients.filter(
          (athlete) =>
            hasActivatedProgram(athlete) &&
            athlete.routine_status === 'PENDING_AUDIT'
        ).length,
        active: realClients.filter(
          (athlete) => athlete.program?.status === 'ACTIVE'
        ).length,
        waiting: realClients.filter(
          (athlete) => !athlete.program
        ).length,
      });
    } catch (err) { console.error("Error:", err); } finally { setLoading(false); }
    }, [navigate]);
  useEffect(() => {
    let cancelled = false;

    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchDashboardData();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [fetchDashboardData]);

  const handleCopy = async (code, label) => {
    if (!code || copyState.status === 'copying') return;
    setCopyState({ code, label, status: 'copying' });
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard');
      await navigator.clipboard.writeText(code);
    } catch {
      setCopyState({ code, label, status: 'error' });
      return;
    }
    setCopyState({ code, label, status: 'copied' });
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => {
      setCopyState((current) => (current.code === code && current.status === 'copied' ? { code: null, status: 'idle' } : current));
    }, 2000);
  };

  const handleLogout = async () => { await supabase.auth.signOut(); navigate('/'); };

  // Paleta: solo lo ya cargado (roster autorizado del coach); destinos filtrados por el plan del coach.
  const paletteItems = useMemo(() => buildCoachPaletteItems({
    locale,
    role: theme?.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'COACH',
    coachPlan: coachProfile?.b2b_plan ?? null,
    roster,
    invitationsVisible: isCoachAthleteInvitationsEnabled() && canCoachSellAthletePlan(coachProfile?.b2b_plan, 'IGNICION'),
    analyticsVisible: analyticsAllowed,
  }), [locale, theme?.role, coachProfile?.b2b_plan, roster, analyticsAllowed]);

  const handlePaletteSelect = useCallback((item) => {
    const action = item?.action;
    if (!action) return;
    if (action.type === 'view') {
      selectView(action.view, { layout: action.view === 'TODAY' ? action.layout || 'list' : undefined });
    } else if (action.type === 'navigate') {
      navigate(action.to);
    } else if (action.command === 'acquisition') {
      setShowAcquisitionModal(true);
    } else if (action.command === 'invitations') {
      selectView('ROSTER');
      window.requestAnimationFrame(() => {
        const target = document.getElementById('coach-invitations-anchor');
        target?.scrollIntoView({ block: 'start' });
        target?.focus({ preventScroll: true });
      });
    }
  }, [navigate, selectView]);

  if (loading) return <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><GenesisLoading /></div>;

  const brand = theme?.brandColor || '#3b82f6';
  const isElite = coachProfile?.b2b_plan === 'ELITE';
  // Venta de códigos y tope de atletas activos desde la fuente única de planes (F0). El servidor aplica lo mismo.
  const canSellEvo = canCoachSellAthletePlan(coachProfile?.b2b_plan, 'EVOLUCION');
  const canSellElite = canCoachSellAthletePlan(coachProfile?.b2b_plan, 'ELITE');
  // Plazas: SIEMPRE la respuesta del servidor (activos, programados y en pausa vigentes frente al tope del plan).
  const seatState = capacity.state;
  const seatLimit = seatState ? (seatState.serverLimit ?? seatState.limit) : null;
  const invitationsVisible = isCoachAthleteInvitationsEnabled() && canCoachSellAthletePlan(coachProfile?.b2b_plan, 'IGNICION');

  // Un código sin asignar no se puede copiar (en ES y en EN): se decide por el dato, no por el texto mostrado.
  const pendingCode = copy('Pendiente Súper Admin', 'Pending Super Admin');
  const inviteCode = (stored, prefix) => stored || (coachProfile?.coach_code ? `${prefix}-${coachProfile.coach_code}` : null);
  const codeIGN = inviteCode(coachProfile?.invite_code_ignicion, 'IGN');
  const codeEVO = inviteCode(coachProfile?.invite_code_evolucion, 'EVO');
  const codePRO = inviteCode(coachProfile?.invite_code_elite, 'PRO');

  const coachFirstName =
    (coachProfile?.full_name || 'Coach').split(' ')[0];

  const viewLabels = {
    ROSTER: copy('Mi Tribu', 'My Roster'),
    TODAY: copy('Hoy', 'Today'),
    TRACKING: copy('Seguimiento', 'Tracking'),
    ANALYTICS: copy('Embudos y cohortes', 'Funnels and cohorts'),
  };
  const navigation = [
    { id: 'ROSTER', icon: Users },
    { id: 'TODAY', icon: Inbox },
    { id: 'TRACKING', icon: ChartNoAxesCombined },
    ...(analyticsAllowed ? [{ id: 'ANALYTICS', icon: Funnel }] : []),
  ].map((item) => ({
    ...item,
    label: viewLabels[item.id],
    active: activeTab === item.id,
    onSelect: () => selectView(item.id),
  }));
  const currentLabel = activeTab === 'TODAY' && todayLayout === 'board'
    ? `${viewLabels.TODAY} · ${copy('Tablero de flujo', 'Flow board')}`
    : viewLabels[activeTab];

  // Plazas en la barra lateral (escritorio). En «Mi Tribu» se repiten en el resumen (también en móvil).
  const seatIndicator = seatState ? (
    <div className="genesis-cc__seat" data-testid="coach-seat-indicator" data-state={seatState.atLimit ? 'full' : 'available'}>
      <span>{copy('Plazas del plan', 'Plan seats')}</span>
      <strong>{seatState.active} / {seatLimit}</strong>
      {seatState.atLimit ? <span className="genesis-text-warning">{copy('Tope alcanzado', 'Limit reached')}</span> : null}
    </div>
  ) : capacity.status === 'not-applicable' ? (
    <div className="genesis-cc__seat" data-testid="coach-seat-indicator" data-state="not-applicable">
      <span>{copy('Plazas del plan', 'Plan seats')}</span>
      <span>{copy('No aplica a Super Admin en modo coach', 'Not applicable to Super Admin in coach mode')}</span>
    </div>
  ) : null;

  const actions = (
    <>
      <button
        type="button"
        onClick={() => navigate('/coach/settings')}
        className="genesis-control genesis-press grid min-h-11 min-w-11 place-items-center text-neutral-400 transition-colors hover:bg-white/5 hover:text-white"
        aria-label={copy('Ajustes', 'Settings')}
      >
        <Settings size={18} />
      </button>

      <NotificationCenter
        panelClass="bg-[#111] text-white"
        borderClass="border-neutral-800"
        accentClass="text-blue-400"
      />

      <button
        type="button"
        onClick={handleLogout}
        className="genesis-control genesis-press grid min-h-11 min-w-11 place-items-center text-neutral-500 transition-colors hover:bg-red-500/10 hover:text-red-300"
        aria-label={copy('Cerrar sesión', 'Sign out')}
      >
        <LogOut size={18} />
      </button>
    </>
  );
  return (
    <CommandCenterShell
      className="genesis-profile-dashboard"
      locale={locale}
      brandName="Genesis OS"
      workspaceLabel={copy('Centro de Control', 'Command Center')}
      currentLabel={currentLabel}
      sidebarExtra={seatIndicator}
      sidebarFooter={<LocaleToggle compact className="w-full justify-center" />}
      palette={{ items: paletteItems, onSelect: handlePaletteSelect, coverage: copy(`${roster.length} atletas del roster`, `${roster.length} roster athletes`) }}
      eyebrow={copy('Portal Coach', 'Coach Portal')}
      title={`${copy('Hola', 'Hello')}, ${coachFirstName}`}
      description={copy(
        'Gestiona atletas, auditorías, comunicación y herramientas desde un solo espacio.',
        'Manage athletes, reviews, communication, and tools from one workspace.'
      )}
      badge={programTierLabel(coachProfile?.b2b_plan, locale) || copy('Sin plan', 'No plan')}
      navigation={navigation}
      actions={actions}
    >
{/* ========================================================= */}
        {/* PESTAÑA 1: MI TRIBU (COMMAND CENTER ORIGINAL) */}
        {/* ========================================================= */}
        {activeTab === 'ROSTER' && (
          <div className="genesis-enter space-y-6">
            <div className="grid gap-4 md:grid-cols-5">
              <GenesisSurface className="genesis-profile-summary p-6 md:col-span-2">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-neutral-500">
                  {copy('Prioridad operativa', 'Operational priority')}
                </p>
                <h2 className="mt-2 text-xl font-black tracking-tight text-white">
                  {stats.pending}{' '}
                  {copy('auditorías pendientes', 'pending reviews')}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-neutral-400">
                  {stats.waiting}{' '}
                  {copy(
                    'atletas esperan activación.',
                    'athletes are waiting for activation.'
                  )}
                </p>
                {stats.total > 0 && (
                  <div className="mt-5">
                    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
                      <span className="text-neutral-300">
                        {copy('Programas activos', 'Active programs')}
                      </span>
                      <span className="font-semibold tabular-nums text-white">
                        {stats.active} / {stats.total}
                      </span>
                    </div>
                    <meter
                      className="genesis-roster-meter"
                      min={0}
                      max={stats.total}
                      value={stats.active}
                      aria-label={copy('Atletas con programa activo', 'Athletes with an active program')}
                    />
                  </div>
                )}
                {seatState ? (
                  <p data-testid="coach-seat-usage" data-state={seatState.atLimit ? 'full' : 'available'} className="mt-4 text-xs text-neutral-400">
                    {copy('Plazas del plan', 'Plan seats')}: <span className="font-semibold tabular-nums text-white">{seatState.active} / {seatLimit}</span>
                    <span className="mt-1 block text-[11px] text-neutral-400">
                      {copy('Cuenta el servidor: programas activos, programados y en pausa vigentes.', 'Counted by the server: active, scheduled and paused programs in force.')}
                    </span>
                    {seatState.atLimit && (
                      <span className="mt-1 block genesis-text-warning" role="note">
                        {seatState.requiresCustomPlanStudy
                          ? copy('Tope Élite alcanzado: solicita un estudio de plan a medida desde la ficha del atleta.', 'Elite limit reached: request a custom plan study from the athlete file.')
                          : copy('Tope del plan alcanzado: libera una plaza o solicita un cambio de plan en Ajustes.', 'Plan limit reached: free a seat or request a plan change in Settings.')}
                      </span>
                    )}
                  </p>
                ) : capacity.status === 'unavailable' ? (
                  <p data-testid="coach-seat-usage" data-state="unavailable" className="mt-4 text-xs text-neutral-400">
                    {copy('Plazas del plan: no se pudieron consultar ahora. El servidor aplica el tope igualmente al activar.', 'Plan seats: could not be read right now. The server still enforces the limit on activation.')}
                  </p>
                ) : null}
              </GenesisSurface>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:col-span-3">
                <GenesisMetric
                  label={copy('Roster', 'Roster')}
                  value={stats.total}
                  icon={Users}
                  accent={brand}
                />

                <GenesisMetric
                  label={copy('Activos', 'Active')}
                  value={stats.active}
                  icon={ShieldCheck}
                  accent={brand}
                />

                <GenesisMetric
                  label={copy('Auditorías', 'Reviews')}
                  value={stats.pending}
                  icon={Activity}
                  accent="#f59e0b"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <GenesisSurface
                as="button"
                type="button"
                onClick={() => navigate('/chat')}
                className="genesis-lift group flex w-full items-center justify-between gap-4 p-5 text-left hover:border-neutral-600"
                style={{ '--genesis-accent': brand }}
              >
                <div className="flex items-center gap-4">
                  <div
                    className="genesis-metric__icon"
                    aria-hidden="true"
                  >
                    {isElite ? (
                      <Globe size={20} />
                    ) : (
                      <MessageSquare size={20} />
                    )}
                  </div>

                  <div>
                    <h2 className="text-sm font-bold text-white">
                      {copy(
                        'Red de Comunicaciones',
                        'Communications'
                      )}
                    </h2>

                    <p className="mt-1 text-xs leading-relaxed text-neutral-400">
                      {isElite
                        ? copy(
                            'Muro Global, Sala Coaches y Chat 1-a-1',
                            'Global Wall, Coaches Room, and 1:1 Chat'
                          )
                        : copy(
                            'Chat Directo 1-a-1 con Atletas',
                            'Direct 1:1 Chat with Athletes'
                          )}
                    </p>
                  </div>
                </div>

                <ArrowRight
                  size={18}
                  className="shrink-0 text-neutral-600 transition-colors group-hover:text-white"
                  aria-hidden="true"
                />
              </GenesisSurface>

              <GenesisSurface
                as="button"
                type="button"
                onClick={() => setShowAcquisitionModal(true)}
                aria-haspopup="dialog"
                className="genesis-lift group flex w-full items-center justify-between gap-4 p-5 text-left hover:border-neutral-600"
                style={{ '--genesis-accent': brand }}
              >
                <div className="flex items-center gap-4">
                  <div
                    className="genesis-metric__icon"
                    aria-hidden="true"
                  >
                    <UserPlus size={20} />
                  </div>

                  <div>
                    <h2 className="text-sm font-bold text-white">
                      {copy(
                        'Adquisición de Clientes',
                        'Client Acquisition'
                      )}
                    </h2>

                    <p className="mt-1 text-xs leading-relaxed text-neutral-400">
                      {copy(
                        'Gestiona tus códigos de invitación B2C',
                        'Manage your B2C invitation codes'
                      )}
                    </p>
                  </div>
                </div>

                <ArrowRight
                  size={18}
                  className="shrink-0 text-neutral-600 transition-colors group-hover:text-white"
                  aria-hidden="true"
                />
              </GenesisSurface>
            </div>
            {invitationsVisible && (
              <div id="coach-invitations-anchor" tabIndex={-1} className="scroll-mt-40 outline-none">
                <CoachInvitations coachPlan={coachProfile?.b2b_plan ?? null} />
              </div>
            )}
            <GenesisSurface className="p-6">
              <GenesisSectionHeading
                title={copy(
                  'Radar Global de Atletas',
                  'Global Athlete Radar'
                )}
                description={copy(
                  'Supervisa actividad, cumplimiento y estado operativo de tu roster.',
                  'Monitor activity, compliance, and operational status across your roster.'
                )}
              />

              <div className="mt-5">
                {roster.length === 0 ? (
                  <GenesisEmptyState
                    icon={Users}
                    title={copy(
                      'Aún no tienes atletas asignados.',
                      'You have no athletes assigned yet.'
                    )}
                    description={copy(
                      'Cuando un atleta se vincule contigo aparecerá aquí con su actividad y estado.',
                      'When an athlete is linked to you, their activity and status will appear here.'
                    )}
                  />
                ) : (
                  <div className="space-y-3">                  {roster.map((athlete) => (
                    <button
                      key={athlete.id}
                      onClick={() => navigate(`/coach/client/${athlete.id}`)}
                      className="genesis-press w-full genesis-bg border genesis-border hover:border-neutral-600 rounded-2xl p-4 transition-colors group text-left"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center gap-4">

                        {/* IDENTIDAD */}
                        <div className="flex items-center gap-4 lg:w-56 shrink-0">
                          <div className="w-10 h-10 rounded-xl bg-neutral-900 border genesis-border flex items-center justify-center font-black uppercase text-sm group-hover:bg-white group-hover:text-black transition-colors">
                            {athlete.full_name?.substring(0, 2)}
                          </div>

                          <div>
                            <h3 className="text-sm font-black uppercase tracking-widest text-white">
                              {athlete.full_name}
                            </h3>

                            <p className="text-[10px] font-mono text-neutral-500">
                              {copy('Plan:', 'Plan:')} {programTierLabel(athlete.b2c_plan, locale) ?? ''}
                            </p>
                          </div>
                        </div>

                        {/* ACTIVIDAD CANÓNICA */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 w-full">

                          <div className="bg-neutral-950 border genesis-border rounded-xl px-3 py-2">
                            <p className="text-[8px] font-black uppercase tracking-widest text-amber-500 mb-1">
                              {copy("Auto-reporte manual", "Manual self-report")}
                            </p>

                            <p className="text-[10px] font-mono text-white">
                              {copy('Último:', 'Last:')} {formatRosterActivityDate(
                                 athlete.activity?.last_manual_date,
                                 copy('Sin registro', 'No record')
                               )}
                            </p>

                            <p className="text-[9px] font-mono text-neutral-500 mt-1">
                              {copy('Compliance:', 'Compliance:')} {
                                athlete.activity?.manual_compliance_score === null ||
                                athlete.activity?.manual_compliance_score === undefined
                                  ? copy('No evaluado', 'Not evaluated')
                                  : `${athlete.activity.manual_compliance_score}%`
                              }
                            </p>
                          </div>

                          <div className="bg-neutral-950 border border-blue-900/30 rounded-xl px-3 py-2">
                            <p className="text-[8px] font-black uppercase tracking-widest text-blue-400 mb-1">{uiText("Wearable", locale)}</p>

                            <p className="text-[10px] font-mono text-white">
                              {copy('Último:', 'Last:')} {formatRosterActivityDate(
                                 athlete.activity?.last_wearable_date,
                                 copy('Sin registro', 'No record')
                               )}
                            </p>

                            <p className="text-[9px] font-mono text-neutral-500 mt-1">
                              {athlete.activity?.last_wearable_date
                                ? copy('Telemetría registrada', 'Telemetry recorded')
                                : copy('Sin telemetría', 'No telemetry')}
                            </p>
                          </div>

                        </div>

                        {/* ESTADO OPERACIONAL */}
                        <div className="flex items-center gap-3 lg:w-44 lg:justify-end shrink-0">

                          {!athlete.program ? (
                            <span className="text-[9px] bg-neutral-800 text-neutral-400 px-3 py-1 rounded-full font-bold uppercase tracking-widest">
                              {copy("En Sala de Espera", "Waiting Room")}
                            </span>

                          ) : athlete.program.status === 'SCHEDULED' ? (
                            <span className="text-[9px] bg-blue-500/10 border border-blue-500/30 text-blue-400 px-3 py-1 rounded-full font-bold uppercase tracking-widest">
                              {copy("Programado", "Scheduled")}
                            </span>

                          ) : athlete.program.status === 'PAUSED' ? (
                            <span className="text-[9px] bg-amber-500/10 border border-amber-500/30 text-amber-400 px-3 py-1 rounded-full font-bold uppercase tracking-widest">
                              {copy("Pausado", "Paused")}
                            </span>

                          ) : athlete.routine_status === 'PENDING_AUDIT' ? (
                            <span className="text-[9px] bg-yellow-500/10 border border-yellow-500/30 text-yellow-500 px-3 py-1 rounded-full font-bold uppercase tracking-widest animate-pulse">
                              {copy("Requiere Auditoría", "Requires Review")}
                            </span>

                          ) : (
                            <span className="text-[9px] bg-green-500/10 border border-green-500/30 text-green-500 px-3 py-1 rounded-full font-bold uppercase tracking-widest">
                              {copy("Activo / Auditado", "Active / Reviewed")}
                            </span>
                          )}

                          <ArrowRight
                            size={16}
                            className="text-neutral-600 group-hover:text-white"
                          />
                        </div>

                      </div>
                    </button>
                  ))}
                </div>
              )}
              </div>
            </GenesisSurface>
          </div>
        )}
        {activeTab === 'TODAY' && (
          <CoachTriagePanel roster={roster} layout={todayLayout} onLayoutChange={(layout) => selectView('TODAY', { layout })} />
        )}
        {activeTab === 'ANALYTICS' && analyticsAllowed && (
          <Suspense fallback={<div className="flex justify-center py-10" role="status"><GenesisLoading /></div>}>
            <CommercialAnalyticsPanel scope="COACH" />
          </Suspense>
        )}
        {activeTab === 'TRACKING' && (
          <section className="genesis-enter space-y-4">
            <GenesisSectionHeading title={copy('Seguimiento de atletas', 'Athlete tracking')} />

            {roster.length === 0 ? (
              <GenesisSurface className="p-5">
                <GenesisEmptyState
                  icon={Users}
                  title={copy('Aún no tienes atletas asignados.', 'You have no athletes assigned yet.')}
                />
              </GenesisSurface>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <GenesisMetric
                    label={copy('Atletas con autorreporte', 'Athletes with a self-report')}
                    value={`${roster.filter((athlete) => athlete.activity?.last_manual_date).length} / ${stats.total}`}
                    icon={Users}
                    accent={brand}
                  />
                  <GenesisMetric
                    label={copy('Atletas con datos de wearable', 'Athletes with wearable data')}
                    value={`${roster.filter((athlete) => athlete.activity?.last_wearable_date).length} / ${stats.total}`}
                    icon={Activity}
                    accent={brand}
                  />
                </div>

                <ul className="space-y-3">
                  {roster.map((athlete) => (
                    <li key={athlete.id}>
                      <GenesisSurface
                        as="button"
                        type="button"
                        onClick={() => navigate(`/coach/client/${athlete.id}?tab=overview`)}
                        className="genesis-press flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 text-left"
                      >
                        <span className="min-w-0 break-words font-bold text-white">
                          {athlete.full_name}
                        </span>
                        <span className="flex items-center gap-2 text-sm text-neutral-300">
                          {copy('Ver estadísticas e historial', 'View statistics and history')}
                          <ArrowRight size={16} aria-hidden="true" />
                        </span>
                      </GenesisSurface>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
      {/* MODAL CÓDIGOS · F7.1: diálogo nativo (Escape, foco atrapado y devuelto), fondo fijo; copiar con confirmación real. */}
      <dialog
        ref={acquisitionRef}
        onClick={onAcquisitionBackdrop}
        className="genesis-dialog genesis-modal-panel"
        aria-labelledby="coach-acquisition-title"
        data-testid="coach-acquisition-dialog"
      >
        {showAcquisitionModal ? (
          <GenesisSurface
            className="relative w-full overflow-hidden p-6 shadow-2xl"
            style={{ '--genesis-accent': brand }}
          >
            <button
              type="button"
              onClick={closeAcquisition}
              className="genesis-press absolute right-5 top-5 z-20 flex h-11 w-11 items-center justify-center rounded-xl border genesis-border bg-neutral-950/80 text-neutral-400 transition-colors hover:text-white"
              aria-label={copy(
                'Cerrar adquisición de clientes',
                'Close client acquisition'
              )}
            >
              <X size={18} />
            </button>

            <div
              className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-amber-500/10 blur-3xl"
              aria-hidden="true"
            />

            <div className="relative">
              <div className="mb-6 pr-12">
                <div className="mb-3 flex items-center gap-3">
                  <div
                    className="genesis-metric__icon"
                    aria-hidden="true"
                  >
                    <UserPlus size={20} />
                  </div>

                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-neutral-400">{uiText("Genesis B2C", locale)}</p>

                    <h2
                      id="coach-acquisition-title"
                      className="mt-1 text-lg font-bold text-white"
                    >
                      {copy(
                        'Adquisición B2C',
                        'B2C Acquisition'
                      )}
                    </h2>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-neutral-400">
                  {copy(
                    'Comparte estos códigos únicos con tus clientes. Al ingresarlos en su registro, se vincularán a tu Roster.',
                    'Share these unique codes with your clients. When entered during registration, they will be linked to your roster.'
                  )}
                </p>
              </div>

              <div className="space-y-3">
                {[
                  { id: 'IGN', code: codeIGN, allowed: true, label: copy('Plan Ignición (Básico)', 'Ignition Plan (Basic)'), name: copy('Ignición', 'Ignition'), tone: 'text-neutral-400' },
                  { id: 'EVO', code: codeEVO, allowed: canSellEvo, label: copy('Plan Evolución (Pro)', 'Evolution Plan (Pro)'), name: copy('Evolución', 'Evolution'), tone: 'genesis-text-info' },
                  { id: 'PRO', code: codePRO, allowed: canSellElite, label: copy('Plan Élite 360°', 'Elite 360° Plan'), name: copy('Élite', 'Elite'), tone: 'genesis-text-accent' },
                ].map((row) => {
                  const copied = copyState.status === 'copied' && copyState.code === row.code;
                  return (
                    <div key={row.id} className="relative flex items-center justify-between gap-4 overflow-hidden rounded-2xl border genesis-border bg-neutral-950/70 p-4 transition-colors hover:border-neutral-600" data-testid={`acquisition-code-${row.id}`}>
                      {!row.allowed && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center bg-neutral-950/80 backdrop-blur-[1px]">
                          <Lock
                            size={16}
                            className="mr-2 text-neutral-400"
                            aria-hidden="true"
                          />

                          <span className="text-[9px] font-black uppercase tracking-widest text-neutral-400">
                            {copy(
                              'Plan No Autorizado',
                              'Plan Not Authorized'
                            )}
                          </span>
                        </div>
                      )}

                      <div className="min-w-0">
                        <p className={`flex items-center gap-1 text-[9px] font-black uppercase tracking-widest ${row.tone}`}>
                          {row.id === 'PRO' ? <ShieldCheck size={10} aria-hidden="true" /> : null}
                          {row.label}
                        </p>

                        <p className="mt-1 truncate font-mono text-sm font-bold text-white">
                          {row.code || pendingCode}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCopy(row.code, row.name)}
                        disabled={!row.code || !row.allowed || copyState.status === 'copying'}
                        className="genesis-press flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border genesis-border bg-neutral-900 text-neutral-300 transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                        aria-label={copy(`Copiar código ${row.name}`, `Copy ${row.name} code`)}
                        data-state={copied ? 'copied' : 'idle'}
                      >
                        {copied ? (
                          <Check
                            size={16}
                            className="genesis-text-success"
                            aria-hidden="true"
                          />
                        ) : (
                          <Copy size={16} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              <p
                role={copyState.status === 'error' ? 'alert' : 'status'}
                aria-live="polite"
                data-testid="acquisition-copy-status"
                data-state={copyState.status}
                className={`mt-4 min-h-5 text-xs ${copyState.status === 'error' ? 'genesis-text-danger' : 'genesis-text-success'}`}
              >
                {copyState.status === 'copied'
                  ? copy(`Código ${copyState.label} copiado.`, `${copyState.label} code copied.`)
                  : copyState.status === 'error'
                    ? copy('No se pudo copiar. Selecciona el código y cópialo manualmente.', 'Could not copy. Select the code and copy it manually.')
                    : ''}
              </p>
            </div>
          </GenesisSurface>
        ) : null}
      </dialog>
    </CommandCenterShell>
  );
}
