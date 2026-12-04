import { uiText } from '../i18n/interfaceText.js';
import { programTierLabel } from '../utils/programActivationText.js';
import GenesisLoading from '../components/GenesisLoading';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useTheme } from '../contexts/ThemeContext';
import {
  Users, Activity, ArrowRight, ShieldCheck,
  Settings, UserPlus, LogOut, MessageSquare, Globe, Copy, Check, X, Lock,
  ChartNoAxesCombined, Inbox
} from 'lucide-react';
import CoachInvitations from '../components/CoachInvitations';
import CoachTriagePanel from '../components/CoachTriagePanel';
import { canCoachSellAthletePlan, getCoachCapacityState } from '../core/plans/planDefinitions.js';
import { isCoachAthleteInvitationsEnabled } from '../utils/invitationFlags';
import { useLocale } from '../contexts/LocaleContext';
import NotificationCenter from '../components/NotificationCenter';
import GenesisAppShell from '../components/layout/GenesisAppShell';
import {
  GenesisEmptyState,
  GenesisMetric,
  GenesisSectionHeading,
  GenesisSurface,
} from '../components/ui/GenesisUi';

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

  const [activeTab, setActiveTab] = useState('ROSTER');

  const [showAcquisitionModal, setShowAcquisitionModal] = useState(false);
  const [copiedCode, setCopiedCode] = useState(null);
const fetchDashboardData = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return navigate('/');

      const { data: coachData } = await supabase.from('coaches_profile').select('*').eq('user_id', session.user.id).single();
      setCoachProfile(coachData);

      const [
        { data: athletesData, error: athletesError },
        { data: activityData, error: activityError },
      ] = await Promise.all([
        supabase
          .from('athletes_profile')
          .select('id, user_id, full_name, b2c_plan, routine_status')
          .eq('coach_id', coachData.id)
          .order('created_at', { ascending: false }),

        supabase.rpc('get_coach_roster_activity'),
      ]);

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

  const handleCopy = (code) => {
    if (!code || code === 'N/A') return;
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleLogout = async () => { await supabase.auth.signOut(); navigate('/'); };

  if (loading) return <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><GenesisLoading /></div>;

  const brand = theme?.brandColor || '#3b82f6';
  const isElite = coachProfile?.b2b_plan === 'ELITE';
  // Venta de códigos y tope de atletas activos desde la fuente única de planes (F0). El servidor aplica lo mismo.
  const canSellEvo = canCoachSellAthletePlan(coachProfile?.b2b_plan, 'EVOLUCION');
  const canSellElite = canCoachSellAthletePlan(coachProfile?.b2b_plan, 'ELITE');
  const seatState = getCoachCapacityState({ plan: coachProfile?.b2b_plan, activeCount: stats.active });

  const codeIGN = coachProfile?.invite_code_ignicion || (coachProfile?.coach_code ? `IGN-${coachProfile.coach_code}` : copy('Pendiente Súper Admin', 'Pending Super Admin'));
  const codeEVO = coachProfile?.invite_code_evolucion || (coachProfile?.coach_code ? `EVO-${coachProfile.coach_code}` : copy('Pendiente Súper Admin', 'Pending Super Admin'));
  const codePRO = coachProfile?.invite_code_elite || (coachProfile?.coach_code ? `PRO-${coachProfile.coach_code}` : copy('Pendiente Súper Admin', 'Pending Super Admin'));

  const coachFirstName =
    (coachProfile?.full_name || 'Coach').split(' ')[0];

  const navigation = [
    {
      id: 'ROSTER',
      label: copy('Mi Tribu', 'My Roster'),
      icon: Users,
      active: activeTab === 'ROSTER',
      onSelect: () => setActiveTab('ROSTER'),
    },
    {
      id: 'TODAY',
      label: copy('Hoy', 'Today'),
      icon: Inbox,
      active: activeTab === 'TODAY',
      onSelect: () => setActiveTab('TODAY'),
    },
    {
      id: 'TRACKING',
      label: copy('Seguimiento', 'Tracking'),
      icon: ChartNoAxesCombined,
      active: activeTab === 'TRACKING',
      onSelect: () => setActiveTab('TRACKING'),
    },
  ];

  const actions = (
    <>
      <button
        type="button"
        onClick={() => navigate('/coach/settings')}
        className="genesis-control grid min-h-11 min-w-11 place-items-center text-neutral-400 transition-colors hover:bg-white/5 hover:text-white"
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
        className="genesis-control grid min-h-11 min-w-11 place-items-center text-neutral-500 transition-colors hover:bg-red-500/10 hover:text-red-300"
        aria-label={copy('Cerrar sesión', 'Sign out')}
      >
        <LogOut size={18} />
      </button>
    </>
  );
  return (
    <GenesisAppShell
      className="genesis-profile-dashboard"
      brandName="Genesis OS"
      contextLabel={copy('Centro de Control', 'Command Center')}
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
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-300">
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
                {seatState.plan && (
                  <p data-testid="coach-seat-usage" data-state={seatState.atLimit ? 'full' : 'available'} className="mt-4 text-xs text-neutral-400">
                    {copy('Plazas del plan', 'Plan seats')}: <span className="font-semibold tabular-nums text-white">{stats.active} / {seatState.limit}</span>
                    {seatState.atLimit && (
                      <span className="mt-1 block text-amber-300">
                        {seatState.requiresCustomPlanStudy
                          ? copy('Tope Élite alcanzado: solicita un estudio de plan a medida desde la ficha del atleta.', 'Elite limit reached: request a custom plan study from the athlete file.')
                          : copy('Tope del plan alcanzado: libera una plaza o solicita un cambio de plan en Ajustes.', 'Plan limit reached: free a seat or request a plan change in Settings.')}
                      </span>
                    )}
                  </p>
                )}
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
                className="group flex w-full items-center justify-between gap-4 p-5 text-left transition-all hover:-translate-y-0.5 hover:border-neutral-600"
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
                className="group flex w-full items-center justify-between gap-4 p-5 text-left transition-all hover:-translate-y-0.5 hover:border-neutral-600"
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
            {isCoachAthleteInvitationsEnabled() && <CoachInvitations coachPlan={coachProfile?.b2b_plan ?? null} />}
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
                      className="w-full genesis-bg border genesis-border hover:border-neutral-600 rounded-2xl p-4 transition-all group text-left"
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
        {activeTab === 'TODAY' && <CoachTriagePanel />}
        {activeTab === 'TRACKING' && (
          <section className="space-y-4">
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
                        className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4 text-left"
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
      {/* MODAL CÓDIGOS (Se mantiene intacto) */}
      {showAcquisitionModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md animate-in fade-in"
          role="presentation"
        >
          <GenesisSurface
            className="relative w-full max-w-md overflow-hidden p-6 shadow-2xl"
            style={{ '--genesis-accent': brand }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="coach-acquisition-title"
          >
            <button
              type="button"
              onClick={() => setShowAcquisitionModal(false)}
              className="absolute right-5 top-5 z-20 flex h-9 w-9 items-center justify-center rounded-xl border genesis-border bg-neutral-950/80 text-neutral-500 transition-colors hover:text-white"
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
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-neutral-500">{uiText("Genesis B2C", locale)}</p>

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
                    'Comparte estos códigos únicos contus clientes. Al ingresarlos en su registro, se vincularán a tu Roster.',
                    'Share these unique codes with your clients. When entered during registration, they will be linked to your roster.'
                  )}
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4 rounded-2xl border genesis-border bg-neutral-950/70 p-4 transition-colors hover:border-neutral-600">
                  <div className="min-w-0">
                    <p className="text-[9px] font-black uppercase tracking-widest text-neutral-500">
                      {copy(
                        'Plan Ignición (Básico)',
                        'Ignition Plan (Basic)'
                      )}
                    </p>

                    <p className="mt-1 truncate font-mono text-sm font-bold text-white">
                      {codeIGN}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy(codeIGN)}
                    disabled={codeIGN.includes('Pendiente')}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border genesis-border bg-neutral-900 text-neutral-400 transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label={copy(
                      'Copiar código Ignición',
                      'Copy Ignition code'
                    )}
                  >
                    {copiedCode === codeIGN ? (
                      <Check
                        size={16}
                        className="text-green-500"
                      />
                    ) : (
                      <Copy size={16} />
                    )}
                  </button>
                </div>

                <div className="relative flex items-center justify-between gap-4 overflow-hidden rounded-2xl border genesis-border bg-neutral-950/70 p-4 transition-colors hover:border-blue-500/50">
                  {!canSellEvo && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center bg-neutral-950/80 backdrop-blur-[1px]">
                      <Lock
                        size={16}
                        className="mr-2 text-neutral-500"
                      />

                      <span className="text-[9px] font-black uppercase tracking-widest text-neutral-500">
                        {copy(
                          'Plan No Autorizado',
                          'Plan Not Authorized'
                        )}
                      </span>
                    </div>
                  )}

                  <div className="min-w-0">
                    <p className="text-[9px] font-black uppercase tracking-widest text-blue-500">
                      {copy(
                        'Plan Evolución (Pro)',
                        'Evolution Plan (Pro)'
                      )}
                    </p>

                    <p className="mt-1 truncate font-mono text-sm font-bold text-white">
                      {codeEVO}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy(codeEVO)}
                    disabled={codeEVO.includes('Pendiente')}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border genesis-border bg-neutral-900 text-neutral-400 transition-colors hover:text-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label={copy(
                      'Copiar código Evolución',
                      'Copy Evolution code'
                    )}
                  >
                    {copiedCode === codeEVO ? (
                      <Check
                        size={16}
                        className="text-green-500"
                      />
                    ) : (
                      <Copy size={16} />
                    )}
                  </button>
                </div>

                <div className="relative flex items-center justify-between gap-4 overflow-hidden rounded-2xl border genesis-border bg-neutral-950/70 p-4 transition-colors hover:border-amber-500/50">
                  {!canSellElite && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center bg-neutral-950/80 backdrop-blur-[1px]">
                      <Lock
                        size={16}
                        className="mr-2 text-neutral-500"
                      />

                      <span className="text-[9px] font-black uppercase tracking-widest text-neutral-500">
                        {copy(
                          'Plan No Autorizado',
                          'Plan Not Authorized'
                        )}
                      </span>
                    </div>
                  )}

                  <div className="min-w-0">
                    <p className="flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-amber-500">
                      <ShieldCheck size={10} />

                      {copy(
                        'Plan Élite 360°',
                        'Elite 360° Plan'
                      )}
                    </p>

                    <p className="mt-1 truncate font-mono text-sm font-bold text-amber-400">
                      {codePRO}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy(codePRO)}
                    disabled={codePRO.includes('Pendiente')}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border genesis-border bg-neutral-900 text-neutral-400 transition-colors hover:text-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label={copy(
                      'Copiar código Élite',
                      'Copy Elite code'
                    )}
                  >
                    {copiedCode === codePRO ? (
                      <Check
                        size={16}
                        className="text-green-500"
                      />
                    ) : (
                      <Copy size={16} />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </GenesisSurface>
        </div>
      )}
    </GenesisAppShell>
  );
}
