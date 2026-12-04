import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { shouldReloadOnAuthEvent } from '../utils/authReloadPolicy.js';

const STORAGE_KEY = 'genesis.preferred-locale';
const SUPPORTED_LOCALES = new Set(['es', 'en']);

const COPY = {
  es: {
    language: 'Idioma',
    transformationLogo: 'Una figura avanza sobre una base de código: mente y cuerpo en transformación',
    transformationArchitects: 'Arquitectos de transformación',
    changeLineOne: 'El cambio',
    changeLineTwo: 'empieza',
    changeLineThree: 'contigo.',
    transformationDescription: 'Reescribe tus hábitos. Fortalece tu mente. Transforma tu cuerpo con un plan y el acompañamiento de tu entrenador.',
    mind: 'MENTE', body: 'CUERPO', discipline: 'DISCIPLINA',
    welcomeBack: 'Tu próxima versión empieza aquí.',
    accessWelcome: 'Accede a tu espacio de entrenamiento, nutrición y progreso.',
    accessSecurity: 'Recupera el acceso a tu espacio de forma segura.',
    transformationSystem: 'SISTEMA DE TRANSFORMACIÓN',
    accessPortal: 'Portal de Acceso Restringido',
    credentialRecovery: 'Recuperación de credenciales',
    newPassword: 'Crea tu nueva contraseña',
    email: 'Correo electrónico',
    accountEmail: 'Correo de la cuenta',
    password: 'Contraseña',
    newPasswordLabel: 'Nueva contraseña',
    forgotPassword: '¿Olvidaste tu clave?',
    signIn: 'Iniciar sesión',
    recoveryHelp: 'Ingresa tu correo y te enviaremos un enlace seguro para restablecer tu contraseña.',
    back: 'Volver',
    sendLink: 'Enviar enlace',
    resetSecurity: 'Estás restableciendo tu contraseña de forma segura.',
    saveAndAccess: 'Guardar y acceder',
    athleteCodeQuestion: '¿Tu entrenador te envió un código?',
    createAthleteAccount: 'Crear cuenta de atleta',
    newCoachQuestion: '¿Eres entrenador y quieres unirte?',
    requestSaasLicense: 'Solicitar licencia SaaS',
    recoverySent: 'Correo de recuperación enviado. Revisa tu bandeja.',
    passwordUpdated: 'Contraseña actualizada con éxito.',
    errorPrefix: 'Error: ',
    athletePortal: 'Portal del atleta',
    athleteRegistrationSubtitle: 'Crea tu cuenta para iniciar tu programa.',
    createAndContinue: 'Crear cuenta y continuar',
    existingAccount: 'Ya tengo cuenta, iniciar sesión',
    accountCreatedVerify: 'Cuenta creada. Revisa tu correo electrónico para confirmar tu cuenta antes de continuar.',
    coachPortal: 'Solicitud para Genesis',
    coachRegistrationSubtitle: 'SaaS profesional para entrenadores B2B.',
    fullName: 'Nombre completo',
    businessEmail: 'Correo de negocio',
    masterPassword: 'Contraseña maestra',
    requestB2BLicense: 'Solicitar licencia B2B',
    backToLogin: 'Volver al inicio de sesión',
    missingName: 'Debes ingresar tu nombre completo.',
    invalidIdentity: 'Supabase no devolvió una identidad válida.',
    coachRequestSent: 'Solicitud enviada. Tu cuenta permanecerá bloqueada hasta que el Super Admin apruebe tu licencia.',
    coachAccountCreated: 'Solicitud creada. Revisa tu correo electrónico para confirmar tu cuenta. Después de confirmar, tu licencia seguirá pendiente de aprobación administrativa.',
  },
  en: {
    language: 'Language',
    transformationLogo: 'A figure advances over a code foundation: mind and body in transformation',
    transformationArchitects: 'Architects of transformation',
    changeLineOne: 'Change',
    changeLineTwo: 'starts',
    changeLineThree: 'with you.',
    transformationDescription: 'Rewrite your habits. Strengthen your mind. Transform your body with a plan and support from your coach.',
    mind: 'MIND', body: 'BODY', discipline: 'DISCIPLINE',
    welcomeBack: 'Your next chapter starts here.',
    accessWelcome: 'Access your training, nutrition and progress space.',
    accessSecurity: 'Securely recover access to your space.',
    transformationSystem: 'TRANSFORMATION SYSTEM',
    accessPortal: 'Restricted access portal',
    credentialRecovery: 'Credential recovery',
    newPassword: 'Create a new password',
    email: 'Email address',
    accountEmail: 'Account email',
    password: 'Password',
    newPasswordLabel: 'New password',
    forgotPassword: 'Forgot your password?',
    signIn: 'Sign in',
    recoveryHelp: 'Enter your email and we will send you a secure password reset link.',
    back: 'Back',
    sendLink: 'Send link',
    resetSecurity: 'You are securely resetting your password.',
    saveAndAccess: 'Save and sign in',
    athleteCodeQuestion: 'Did your coach send you a code?',
    createAthleteAccount: 'Create athlete account',
    newCoachQuestion: 'Are you a new B2B coach?',
    requestSaasLicense: 'Request SaaS license',
    recoverySent: 'Recovery email sent. Check your inbox.',
    passwordUpdated: 'Password updated successfully.',
    errorPrefix: 'Error: ',
    athletePortal: 'Athlete portal',
    athleteRegistrationSubtitle: 'Create your account to begin your program.',
    createAndContinue: 'Create account and continue',
    existingAccount: 'I already have an account, sign in',
    accountCreatedVerify: 'Account created. Check your email to confirm your account before continuing.',
    coachPortal: 'Apply to Genesis',
    coachRegistrationSubtitle: 'Professional SaaS for B2B coaches.',
    fullName: 'Full name',
    businessEmail: 'Business email',
    masterPassword: 'Master password',
    requestB2BLicense: 'Request B2B license',
    backToLogin: 'Back to sign in',
    missingName: 'Enter your full name.',
    invalidIdentity: 'Supabase did not return a valid identity.',
    coachRequestSent: 'Request sent. Your account will remain blocked until the Super Admin approves your license.',
    coachAccountCreated: 'Request created. Check your email to confirm your account. After confirmation, your license will remain pending administrative approval.',
  },
};

const LocaleContext = createContext(null);

function getInitialLocale() {
  if (typeof window === 'undefined') return 'es';

  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (SUPPORTED_LOCALES.has(stored)) return stored;

  return window.navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'es';
}

export function LocaleProvider({ children }) {
  const [locale, setLocaleState] = useState(getInitialLocale);
  const request = useRef(0);
  const loadedUser = useRef(undefined);

  const saveLocale = useCallback(async (nextLocale) => {
    if (!SUPPORTED_LOCALES.has(nextLocale)) return;
    request.current += 1;
    setLocaleState(nextLocale);
    window.localStorage.setItem(STORAGE_KEY, nextLocale);

    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user?.id) return;

    const { error } = await supabase
      .from('user_preferences')
      .upsert(
        {
          user_id: session.user.id,
          preferred_locale: nextLocale,
        },
        { onConflict: 'user_id' }
      );

    if (error) console.error('Genesis locale preference:', error);
  }, []);

  useEffect(() => {
    let mounted = true;

    const loadStoredPreference = async (session) => {
      const ticket = ++request.current;
      if (!session?.user?.id) { loadedUser.current = null; return; }

      const { data, error } = await supabase
        .from('user_preferences')
        .select('preferred_locale')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if (error) {
        console.error('Genesis locale preference:', error);
        return;
      }
      // Solo una lectura correcta da la cuenta por cargada: si falla, la siguiente confirmación de sesión vuelve a leer.
      if (ticket === request.current) loadedUser.current = session.user.id;

      if (mounted && ticket === request.current && SUPPORTED_LOCALES.has(data?.preferred_locale)) {
        setLocaleState(data.preferred_locale);
        window.localStorage.setItem(STORAGE_KEY, data.preferred_locale);
      }
    };

    supabase.auth.getSession().then(({ data }) => loadStoredPreference(data.session));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!shouldReloadOnAuthEvent(event, session?.user?.id, loadedUser.current)) return;
      queueMicrotask(() => { void loadStoredPreference(session); });
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  const value = useMemo(() => ({
    locale,
    setLocale: saveLocale,
    t: (key) => COPY[locale]?.[key] || COPY.es[key] || key,
  }), [locale, saveLocale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

// The context and its consumer hook share this module.
// eslint-disable-next-line react-refresh/only-export-components
export function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) throw new Error('useLocale must be used inside LocaleProvider');
  return context;
}
