// F7.2b · Piezas de interfaz de la sesión: botón de salida único, bloqueo durante la salida y aviso de inactividad.
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, LogOut, RotateCcw } from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext.jsx';
import { useNativeDialog } from '../ui/useNativeDialog.js';
import { continueSession, requestSignOut, retrySignOut, useSessionState } from '../../session/sessionStore.js';
import { signOutErrorSummary } from '../../session/signOutOperation.js';
import { BootTask } from './BootIndicator.jsx';

const COPY = {
  es: {
    signOut: 'Cerrar sesión',
    failedTitle: 'No pudimos confirmar el cierre de sesión',
    failedBody: 'Por seguridad, esta vista sigue bloqueada y la sesión aún no se ha cerrado en el servidor. Revisa tu conexión y vuelve a intentarlo.',
    failedRemote: 'El cierre iniciado en otra pestaña no se confirmó.',
    detail: 'Detalle',
    retry: 'Reintentar cierre de sesión',
    warningTitle: 'Tu sesión está por cerrarse',
    warningBody: (seconds) => `Por inactividad, cerraremos tu sesión en ${seconds} s.`,
    warningHint: 'Si sigues aquí, elige «Seguir conectado».',
    stay: 'Seguir conectado',
    leave: 'Cerrar sesión ahora',
  },
  en: {
    signOut: 'Sign out',
    failedTitle: 'We could not confirm sign-out',
    failedBody: 'For your security, this view stays locked and the session has not been closed on the server yet. Check your connection and try again.',
    failedRemote: 'The sign-out started in another tab was not confirmed.',
    detail: 'Details',
    retry: 'Retry sign-out',
    warningTitle: 'Your session is about to end',
    warningBody: (seconds) => `Due to inactivity, you will be signed out in ${seconds} s.`,
    warningHint: 'If you are still here, choose “Stay signed in”.',
    stay: 'Stay signed in',
    leave: 'Sign out now',
  },
};

const useCopy = () => {
  const { locale } = useLocale();
  return COPY[locale] || COPY.es;
};

/**
 * Salida explícita de los tres roles. Todas las instancias usan la misma operación: un doble clic, dos botones o dos pestañas
 * no lanzan dos salidas desde esta pestaña. `showLabel` pinta el texto junto al icono.
 */
export function SignOutButton({ className = '', iconSize = 18, showLabel = false, labelClassName = '', dataTour = undefined }) {
  const text = useCopy();
  const session = useSessionState();
  const busy = session.signOut.status !== 'idle';
  return (
    <button
      type="button"
      onClick={() => { void requestSignOut('manual'); }}
      disabled={busy}
      aria-label={showLabel ? undefined : text.signOut}
      className={className}
      data-testid="sign-out"
      data-tour={dataTour}
    >
      <LogOut size={iconSize} aria-hidden="true" />
      {showLabel ? <span className={labelClassName}>{text.signOut}</span> : null}
    </button>
  );
}

/** Mientras la salida está en curso o falló, la vista protegida se desmonta y solo queda esta capa. */
export function SessionGate({ children }) {
  const session = useSessionState();
  if (session.signOut.status === 'idle') return children;
  if (session.signOut.status === 'failed') return <SignOutFailed signOut={session.signOut} />;
  return <BootTask name="signing-out" />;
}

function SignOutFailed({ signOut }) {
  const text = useCopy();
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const detail = signOutErrorSummary(signOut.error);
  return (
    <main className="genesis-signout-failed" data-testid="sign-out-failed">
      <section className="genesis-signout-failed__panel" role="alert" aria-labelledby="genesis-signout-failed-title">
        <AlertTriangle size={28} aria-hidden="true" className="genesis-signout-failed__icon" />
        <h1 id="genesis-signout-failed-title" ref={heading} tabIndex={-1}>{text.failedTitle}</h1>
        <p>{signOut.error ? text.failedBody : `${text.failedRemote} ${text.failedBody}`}</p>
        {detail ? <p className="genesis-signout-failed__detail">{text.detail}: {detail}</p> : null}
        <button type="button" className="genesis-signout-failed__retry" onClick={() => { void retrySignOut(); }}>
          <RotateCcw size={16} aria-hidden="true" />
          <span>{text.retry}</span>
        </button>
      </section>
    </main>
  );
}

/** Aviso accesible 60 s antes de vencer. Escape y el clic en el fondo equivalen a «Seguir conectado». */
export function InactivityWarning() {
  const text = useCopy();
  const session = useSessionState();
  const open = session.status === 'signed-in' && session.signOut.status === 'idle' && session.inactivity.phase === 'warning';
  const deadline = session.inactivity.deadline;
  const { ref, onBackdropClick } = useNativeDialog(open, continueSession);
  return (
    <dialog
      ref={ref}
      className="genesis-dialog genesis-inactivity"
      aria-labelledby="genesis-inactivity-title"
      aria-describedby="genesis-inactivity-body"
      onClick={onBackdropClick}
      data-testid="inactivity-warning"
    >
      {open ? (
        <div className="genesis-inactivity__panel">
          <h2 id="genesis-inactivity-title">{text.warningTitle}</h2>
          <WarningCountdown deadline={deadline} text={text} />
          <div className="genesis-inactivity__actions">
            <button type="button" className="genesis-inactivity__stay" onClick={() => { continueSession(); }} autoFocus>
              {text.stay}
            </button>
            <button type="button" className="genesis-inactivity__leave" onClick={() => { void requestSignOut('manual'); }}>
              {text.leave}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

/** Cuenta atrás del aviso. Se monta al abrirse: el reloj parte del momento de apertura y se actualiza cada segundo. */
function WarningCountdown({ deadline, text }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil(((deadline ?? now) - now) / 1000));
  return <p id="genesis-inactivity-body">{text.warningBody(seconds)} {text.warningHint}</p>;
}
