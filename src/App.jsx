import PlatformSignature from './components/PlatformSignature';
import {
  Fragment,
  useEffect,
  lazy,
  useMemo,
  Suspense,
} from 'react';

import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom';

import { ShieldAlert } from 'lucide-react';
import { useSessionState } from './session/sessionStore.js';
import { getHomeForRole } from './session/identityLoader.js';
import { pendingOnboardingRedirect } from './session/onboardingGate.js';
import { BootProvider, BootTask } from './components/session/BootIndicator.jsx';
import { InactivityWarning, SessionGate, SignOutButton } from './components/session/SessionUi.jsx';

import {
  GENESIS_MODES,
  canSwitchMode,
  getEntitlements,
} from './core';

import {
  useGenesisMode,
} from './contexts/useGenesisMode';


// ======================================================
// WHITE LABEL
// ======================================================

import {
  ThemeProvider,
} from './contexts/ThemeContext';

import { LocaleProvider, useLocale } from './contexts/LocaleContext';


// ======================================================
// PAGES
// ======================================================

const Login = lazy(() => import('./pages/Login'));
const RegisterAthlete = lazy(() => import('./pages/RegisterAthlete'));
const RegisterCoach = lazy(() => import('./pages/RegisterCoach'));
const SuperAdminDashboard = lazy(() => import('./pages/SuperAdminDashboard'));
const CoachDashboard = lazy(() => import('./pages/CoachDashboard'));
const CoachSettings = lazy(() => import('./pages/CoachSettings'));
const CoachNotifications = lazy(() => import('./pages/CoachNotifications'));
const ClientProfile = lazy(() => import('./pages/ClientProfile'));
const ClientDashboard = lazy(() => import('./pages/ClientDashboard'));
const ClientOnboarding = lazy(() => import('./pages/ClientOnboarding'));
const ElArquitecto = lazy(() => import('./pages/ElArquitecto'));
const MonitoreoDisciplina = lazy(() => import('./pages/MonitoreoDisciplina'));
const AppTrainerPro = lazy(() => import('./pages/AppTrainerPro'));
const WomensPerformance = lazy(() => import('./pages/WomensPerformance'));
// F7.4 de diciembre: vitrina «Mis insignias» del atleta (solo cuenta ATHLETE; lee sus datos al abrirse).
const AthleteBadges = lazy(() => import('./pages/AthleteBadges'));
// F8 de diciembre: página pública de baja de correos (sin sesión; el token llega en el fragmento y se borra al leerlo).
const EmailUnsubscribe = lazy(() => import('./pages/EmailUnsubscribe'));
import { WOMENS_PERFORMANCE_PATH } from './services/womensPerformanceService';
import SignupEmailConsentSync from './components/SignupEmailConsentSync';
const Chat = lazy(() => import('./pages/Chat'));


const SECURITY_COPY = {
  es: {
    signOut: 'Cerrar sesi\u00f3n', restricted: 'Acceso restringido', back: 'Volver al portal',
    defaultAccess: 'Tu cuenta no tiene autorizaci\u00f3n para acceder a este recurso.',
    validating: 'Validando seguridad Genesis...', identityTitle: 'Error de identidad', identityMessage: 'Genesis no pudo validar la identidad de esta sesi\u00f3n.',
    pendingTitle: 'Cuenta en revisi\u00f3n', pendingMessage: 'Tu solicitud de licencia o acceso est\u00e1 pendiente de revisi\u00f3n.',
    suspendedTitle: 'Cuenta suspendida', suspendedMessage: 'El acceso a esta cuenta se encuentra suspendido. Contacta con administraci\u00f3n.',
    invalidTitle: 'Estado de cuenta inv\u00e1lido', invalidMessage: 'Genesis no reconoce el estado actual de esta cuenta.',
    modeDenied: 'Tu rol o plan actual no permite utilizar este modo operacional.', coachProfileDenied: 'Genesis no encontr\u00f3 el perfil operacional Coach requerido para esta experiencia.',
    athleteProfileDenied: 'Genesis no encontr\u00f3 el perfil operacional Athlete requerido para esta experiencia.', appDenied: 'Esta aplicaci\u00f3n no est\u00e1 incluida en tu plan o no cumple las reglas de elegibilidad.',
  },
  en: {
    signOut: 'Sign out', restricted: 'Access restricted', back: 'Back to portal', defaultAccess: 'Your account is not authorized to access this resource.',
    validating: 'Validating Genesis security...', identityTitle: 'Identity error', identityMessage: 'Genesis could not validate this session identity.',
    pendingTitle: 'Account under review', pendingMessage: 'Your license or access request is pending review.',
    suspendedTitle: 'Account suspended', suspendedMessage: 'Access to this account is suspended. Contact administration.',
    invalidTitle: 'Invalid account state', invalidMessage: 'Genesis does not recognize the current account state.',
    modeDenied: 'Your current role or plan cannot use this operational mode.', coachProfileDenied: 'Genesis could not find the Coach operational profile required for this experience.',
    athleteProfileDenied: 'Genesis could not find the Athlete operational profile required for this experience.', appDenied: 'This application is not included in your plan or does not meet eligibility rules.',
  },
};
// ======================================================
// SECURITY SCREEN
// ======================================================

function SecurityScreen({
  title,
  message,
  allowLogout = true,
}) {
  // F7.2b: estados terminales (identidad, cuenta en revisión, suspendida o inválida). Sin giro: no es una carga. La salida usa
  // la misma operación que el resto de la app.
  return (

    <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col items-center justify-center p-8 text-center">

      <div className="w-16 h-16 rounded-full border border-neutral-700 bg-neutral-900 flex items-center justify-center text-[#dfff00] mb-6" aria-hidden="true">
        <ShieldAlert size={28} />
      </div>

      <h1 className="text-xl font-black uppercase tracking-widest mb-3">

        {title}

      </h1>

      <p className="text-sm text-neutral-400 font-mono max-w-lg">

        {message}

      </p>


      {allowLogout && (

        <SignOutButton
          showLabel
          iconSize={14}
          className="mt-8 inline-flex min-h-11 items-center gap-2 rounded-xl border border-neutral-700 px-4 text-[11px] uppercase font-bold text-neutral-300 hover:text-white transition-colors"
        />

      )}

    </div>
  );
}

function RouteLoading() {
  return <BootTask name="route" />;
}


// ======================================================
// ACCESS DENIED
// ======================================================

function AccessDenied({
  role,
  message = null,
}) {
  const { locale } = useLocale();
  const security = SECURITY_COPY[locale] || SECURITY_COPY.es;

  return (

    <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col items-center justify-center p-8 text-center">

      <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-500 text-2xl mb-6">

        !

      </div>


      <h1 className="text-xl font-black uppercase tracking-widest mb-3">
        {security.restricted}
      </h1>


      <p className="text-sm text-neutral-500 font-mono max-w-lg mb-8">

        {message || security.defaultAccess}

      </p>


      <a
        href={getHomeForRole(role)}
        className="bg-white text-black px-6 py-3 rounded-xl text-xs font-black uppercase tracking-widest"
      >
        {security.back}
      </a>

    </div>
  );
}


// ======================================================
// GENESIS PROTECTED ROUTE
// ======================================================

const ProtectedRoute = ({

  children,

  allowedRoles,

  requiredMode = null,

  requiredApp = null,

  // F7.5: solo el cuestionario inicial admite a un atleta con el alta pendiente.
  allowPendingOnboarding = false,

}) => {

  const {
    mode,
    switchMode,
  } = useGenesisMode();
  const { locale } = useLocale();
  const security = SECURITY_COPY[locale] || SECURITY_COPY.es;



  // ====================================================
  // CANONICAL IDENTITY (F7.2b)
  // ====================================================
  //
  // Una sola lectura por generación de sesión, compartida con Login, el tema y el idioma (session/sessionStore.js). Las
  // fuentes y las compuertas no cambian: users_master es la fuente del rol y del estado; los perfiles operacionales salen
  // de coaches_profile y athletes_profile.

  const session = useSessionState();

  const authData = {
    loading: session.status === 'unknown' || (session.status === 'signed-in' && (session.identity.status === 'loading' || session.identity.status === 'idle')),
    user: session.status === 'signed-in' ? { id: session.userId } : null,
    identity: session.identity.data?.identity ?? null,
    coachProfile: session.identity.data?.coachProfile ?? null,
    athleteProfile: session.identity.data?.athleteProfile ?? null,
    error: session.status === 'signed-in' && session.identity.status === 'error' ? session.identity.error : null,
  };


  // ====================================================
  // DERIVED SECURITY DATA
  // ====================================================

  const identity =
    authData.identity;


  const role =
    identity?.role || null;


  const accountStatus =
    identity?.account_status || null;


  /**
   * SUPER ADMIN obtiene capacidades Coach Elite
   * cuando opera en COACH MODE.
   *
   * Para un Coach normal usamos su plan real.
   */

  const coachPlan =

    role === 'SUPER_ADMIN'

      ? 'ELITE'

      : authData
          .coachProfile
          ?.b2b_plan ||
        'IGNICION';


  /**
   * El plan Athlete real se obtiene exclusivamente
   * del perfil operacional.
   *
   * SUPER_ADMIN recibe Elite por diseño cuando
   * entra en Athlete Mode.
   */

  const athletePlan =

    role === 'SUPER_ADMIN'

      ? 'ELITE'

      : authData
          .athleteProfile
          ?.b2c_plan ||
        'IGNICION';


  /**
   * ----------------------------------------------------
   * MODE AUTHORIZATION
   * ----------------------------------------------------
   */

  const modeAllowed =
    useMemo(() => {

      if (
        !role ||
        !requiredMode
      ) {

        return true;
      }


      return canSwitchMode({

        role,

        targetMode:
          requiredMode,

        coachPlan,
      });

    }, [
      role,
      requiredMode,
      coachPlan,
    ]);


  /**
   * ----------------------------------------------------
   * CENTRAL ENTITLEMENTS
   * ----------------------------------------------------
   */

  const entitlements =
    useMemo(() => {

      if (!role) {

        return null;
      }


      return getEntitlements({

        role,

        mode:
          requiredMode ||
          mode,

        coachPlan,

        athletePlan,

        gender:
          authData
            .athleteProfile
            ?.gender,

        selectedAppSingle:
          authData
            .athleteProfile
            ?.selected_app_single,
      });

    }, [
      role,
      requiredMode,
      mode,
      coachPlan,
      athletePlan,
      authData.athleteProfile,
    ]);


  // ====================================================
  // SYNCHRONIZE UI MODE
  // ====================================================
  //
  // IMPORTANTE:
  //
  // La ruta + identidad ya fueron validadas ANTES.
  //
  // localStorage NO autoriza.
  //
  // Solo recuerda el modo visual una vez que Genesis
  // confirma que ese modo está permitido.
  // ====================================================

  useEffect(() => {

    if (
      authData.loading ||
      !role ||
      !requiredMode ||
      !modeAllowed
    ) {

      return;
    }


    if (
      mode !== requiredMode
    ) {

      switchMode(
        requiredMode
      );
    }

  }, [
    authData.loading,
    role,
    requiredMode,
    modeAllowed,
    mode,
    switchMode,
  ]);


  // ====================================================
  // LOADING
  // ====================================================

  if (authData.loading) {

    return <BootTask name="identity" />;
  }


  // ====================================================
  // AUTH ERROR
  // ====================================================

  if (authData.error) {

    return (

      <SecurityScreen
        title={security.identityTitle}
        message={security.identityMessage}
      />
    );
  }


  // ====================================================
  // NO SESSION
  // ====================================================

  if (
    !authData.user ||
    !identity
  ) {

    return (
      <Navigate
        to="/"
        replace
      />
    );
  }


  // ====================================================
  // ACCOUNT STATUS
  // ====================================================

  if (
    accountStatus === 'PENDING'
  ) {

    return (

      <SecurityScreen
        title={security.pendingTitle}
        message={security.pendingMessage}
      />
    );
  }


  if (
    accountStatus === 'SUSPENDED'
  ) {

    return (

      <SecurityScreen
        title={security.suspendedTitle}
        message={security.suspendedMessage}
      />
    );
  }


  /**
   * FAIL CLOSED
   *
   * Cualquier estado desconocido queda bloqueado.
   */

  if (
    accountStatus !== 'ACTIVE'
  ) {

    return (

      <SecurityScreen
        title={security.invalidTitle}
        message={security.invalidMessage}
      />
    );
  }


  // ====================================================
  // ROLE GATE
  // ====================================================

  if (
    !allowedRoles.includes(role)
  ) {

    return (

      <Navigate
        to={getHomeForRole(role)}
        replace
      />
    );
  }


  // ====================================================
  // PENDING ONBOARDING GATE (F7.5)
  // ====================================================
  //
  // Un atleta sin el alta completada (cuenta nueva o reiniciada) va al cuestionario inicial desde cualquier ruta del
  // atleta: inicio de sesión, recarga, panel antiguo o enlace directo a una app. Antes de las compuertas de plan, para que
  // un enlace a una app fuera de su plan tampoco muestre otra pantalla.

  const onboardingRedirect = pendingOnboardingRedirect({
    role,
    athleteProfile: authData.athleteProfile,
    allowPendingOnboarding,
  });

  if (onboardingRedirect) {

    return (
      <Navigate
        to={onboardingRedirect}
        replace
      />
    );
  }


  // ====================================================
  // MODE GATE
  // ====================================================

  if (
    requiredMode &&
    !modeAllowed
  ) {

    return (

      <AccessDenied
        role={role}
        message={security.modeDenied}
      />
    );
  }


  // ====================================================
  // OPERATIONAL PROFILE GATE
  // ====================================================

  if (
    requiredMode ===
      GENESIS_MODES.COACH &&
    !authData.coachProfile
  ) {

    return (

      <AccessDenied
        role={role}
        message={security.coachProfileDenied}
      />
    );
  }


  if (
    requiredMode ===
      GENESIS_MODES.ATHLETE &&
    !authData.athleteProfile
  ) {

    return (

      <AccessDenied
        role={role}
        message={security.athleteProfileDenied}
      />
    );
  }


  // ====================================================
  // APP ENTITLEMENT GATE
  // ====================================================

  if (
    requiredApp &&
    !entitlements
      ?.apps
      ?.[requiredApp]
  ) {

    return (

      <AccessDenied
        role={role}
        message={security.appDenied}
      />
    );
  }


  // ====================================================
  // ACCESS GRANTED
  // ====================================================

  // El contenido protegido se vuelve a montar en cada generación: nada de una cuenta o sesión anterior sobrevive.
  return <Fragment key={session.generation}>{typeof children === 'function' ? children(entitlements) : children}</Fragment>;
};


// ======================================================
// MAIN APPLICATION
// ======================================================

export default function App() {

  return (

    <BrowserRouter>

      {/* F7.2b: idioma y capa de arranque por encima del tema; el tema y la sesión registran sus cargas como tareas de la capa. */}
      <LocaleProvider>

      <BootProvider>

      <ThemeProvider>

        <SignupEmailConsentSync />

        <SessionGate>
        <Suspense fallback={<RouteLoading />}>
        <Routes>


          {/* ============================================= */}
          {/* PUBLIC */}
          {/* ============================================= */}

          <Route
            path="/"
            element={<Login />}
          />


          <Route
            path="/register/coach"
            element={<RegisterCoach />}
          />


          <Route
            path="/register/athlete"
            element={<RegisterAthlete />}
          />


          <Route
            path="/correo/baja"
            element={<EmailUnsubscribe />}
          />


          {/* ============================================= */}
          {/* SUPER ADMIN */}
          {/* ============================================= */}

          <Route
            path="/super-admin"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                ]}
                requiredMode={
                  GENESIS_MODES.ADMIN
                }
              >

                <SuperAdminDashboard />

              </ProtectedRoute>
            }
          />


          {/* ============================================= */}
          {/* COACH MODE */}
          {/* ============================================= */}

          <Route
            path="/coach"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                ]}
                requiredMode={
                  GENESIS_MODES.COACH
                }
              >

                <CoachDashboard />

              </ProtectedRoute>
            }
          />


          <Route
            path="/coach/settings"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                ]}
                requiredMode={
                  GENESIS_MODES.COACH
                }
              >

                <CoachSettings />

              </ProtectedRoute>
            }
          />


          <Route
            path="/coach/notifications"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                ]}
                requiredMode={
                  GENESIS_MODES.COACH
                }
              >

                <CoachNotifications />

              </ProtectedRoute>
            }
          />


          <Route
            path="/coach/client/:id"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                ]}
                requiredMode={
                  GENESIS_MODES.COACH
                }
              >

                <ClientProfile />

              </ProtectedRoute>
            }
          />


          {/* ============================================= */}
          {/* ATHLETE MODE */}
          {/* ============================================= */}

          <Route
            path="/client"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                  'ATHLETE',
                ]}
                requiredMode={
                  GENESIS_MODES.ATHLETE
                }
              >

                {(access) => <ClientDashboard apps={access?.apps} />}

              </ProtectedRoute>
            }
          />


          {/* ============================================= */}
          {/* ATHLETE ONBOARDING */}
          {/* ============================================= */}
          {/*
              Solo una cuenta ATHLETE real debe ejecutar
              el onboarding comercial inicial.

              Los perfiles inmersivos de Coach/Admin
              no pasan por este formulario.
          */}

          <Route
            path="/client/onboarding"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'ATHLETE',
                ]}
                requiredMode={
                  GENESIS_MODES.ATHLETE
                }
                allowPendingOnboarding
              >

                <ClientOnboarding />

              </ProtectedRoute>
            }
          />


          {/* ============================================= */}
          {/* EL ARQUITECTO */}
          {/* ============================================= */}

          <Route
            path="/client/arquitecto"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                  'ATHLETE',
                ]}
                requiredMode={
                  GENESIS_MODES.ATHLETE
                }
                requiredApp="architect"
              >

                <ElArquitecto />

              </ProtectedRoute>
            }
          />


          {/* ============================================= */}
          {/* TRAINER PRO */}
          {/* ============================================= */}

          <Route
            path="/client/entrenamiento"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                  'ATHLETE',
                ]}
                requiredMode={
                  GENESIS_MODES.ATHLETE
                }
                requiredApp="trainerPro"
              >

                <AppTrainerPro />

              </ProtectedRoute>
            }
          />


          {/* ============================================= */}
          {/* DISCIPLINA */}
          {/* ============================================= */}

          <Route
            path="/client/disciplina"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                  'ATHLETE',
                ]}
                requiredMode={
                  GENESIS_MODES.ATHLETE
                }
                requiredApp="discipline"
              >

                <MonitoreoDisciplina />

              </ProtectedRoute>
            }
          />


          {/* F7.4 · Mis insignias: solo el atleta (el coach y el Super Admin no tienen vitrina propia). */}
          <Route
            path="/client/insignias"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'ATHLETE',
                ]}
                requiredMode={
                  GENESIS_MODES.ATHLETE
                }
              >

                <AthleteBadges />

              </ProtectedRoute>
            }
          />


          {/* ============================================= */}
          {/* WOMEN'S PERFORMANCE */}
          <Route path="/client/hormonal" element={<Navigate to={WOMENS_PERFORMANCE_PATH} replace />} />
          <Route
            path={WOMENS_PERFORMANCE_PATH}
            element={
              <ProtectedRoute allowedRoles={['ATHLETE']} requiredMode={GENESIS_MODES.ATHLETE} requiredApp="hormonal">
                {(access) => <WomensPerformance apps={access?.apps} />}
              </ProtectedRoute>
            }
          />

          {/* ============================================= */}
          {/* COMMUNICATION NETWORK */}
          {/* ============================================= */}
          {/*
              Chat todavía utiliza el ROLE real internamente.

              En una fase posterior lo volveremos
              MODE-AWARE para que un Coach Elite
              en Athlete Mode tenga experiencia Athlete.
          */}

          <Route
            path="/chat"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'SUPER_ADMIN',
                  'COACH',
                  'ATHLETE',
                ]}
              >

                <Chat />

              </ProtectedRoute>
            }
          />


          {/* ============================================= */}
          {/* FALLBACK */}
          {/* ============================================= */}

          <Route
            path="*"
            element={
              <Navigate
                to="/"
                replace
              />
            }
          />


        </Routes>
        </Suspense>
        </SessionGate>
        <InactivityWarning />
        <PlatformSignature />

      </ThemeProvider>

      </BootProvider>

      </LocaleProvider>

    </BrowserRouter>
  );
}
