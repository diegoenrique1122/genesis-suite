// F8 de diciembre · Página pública de baja de correos (/correo/baja#t=…). Sin sesión y sin redirecciones a destinos del
// usuario: el único enlace de salida es la portada de Genesis. El token llega en el FRAGMENTO (nunca viaja al servidor de la
// aplicación ni queda en sus registros); se lee una vez y se borra de la barra de direcciones y del historial con
// history.replaceState. Abrir la página no cambia nada: describe la baja (DESCRIBE) y solo el botón la aplica (APPLY), ambas
// por POST a la función genesis-email-unsubscribe sin cookies ni referente. La baja de un clic de los clientes de correo
// (RFC 8058) usa la URL de la función directamente.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, MailX, RotateCcw } from 'lucide-react';
import { useLocale } from '../contexts/LocaleContext';
import LocaleToggle from '../components/LocaleToggle';
import { EMAIL_UNSUBSCRIBE_FUNCTION, senderName, tokenFromHash, unsubscribeText } from '../utils/emailStudio.js';

const endpoint = () => {
  const base = String(import.meta.env?.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  return base ? `${base}/functions/v1/${EMAIL_UNSUBSCRIBE_FUNCTION}` : null;
};

async function post(action, token) {
  const url = endpoint();
  if (!url) return { ok: false, code: 'UNAVAILABLE' };
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token }),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
    });
    if (!response.ok) return { ok: false, code: 'UNAVAILABLE' };
    const data = await response.json();
    return data && typeof data === 'object' ? data : { ok: false, code: 'UNAVAILABLE' };
  } catch {
    return { ok: false, code: 'UNAVAILABLE' };
  }
}

// El token se lee UNA vez por carga de la página (antes de limpiar el fragmento).
function takeToken() {
  if (typeof window === 'undefined') return null;
  const token = tokenFromHash(window.location.hash);
  if (window.location.hash) {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
  }
  return token;
}

export default function EmailUnsubscribe() {
  const { locale } = useLocale();
  const t = unsubscribeText(locale);
  const [token] = useState(takeToken);
  const [state, setState] = useState(() => (token ? { status: 'checking' } : { status: 'missing' }));
  const headingRef = useRef(null);

  const describe = useCallback(async () => {
    if (!token) return;
    setState({ status: 'checking' });
    const data = await post('DESCRIBE', token);
    if (!data.ok) {
      setState({ status: data.code === 'TOKEN_EXPIRED' ? 'expired' : data.code === 'TOKEN_INVALID' ? 'invalid' : 'failed', retry: 'describe' });
      return;
    }
    setState({ status: data.alreadyApplied ? 'already' : 'ready', result: data });
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void describe(); });
    return () => { cancelled = true; };
  }, [describe]);

  useEffect(() => {
    if (state.status !== 'checking' && state.status !== 'applying') headingRef.current?.focus({ preventScroll: true });
  }, [state.status]);

  const apply = async () => {
    if (!token || state.status !== 'ready') return;
    const result = state.result;
    setState({ status: 'applying', result });
    const data = await post('APPLY', token);
    if (!data.ok) {
      setState({ status: data.code === 'TOKEN_EXPIRED' ? 'expired' : data.code === 'TOKEN_INVALID' ? 'invalid' : 'failed', retry: 'apply', result });
      return;
    }
    setState({ status: data.applied === false ? 'already' : 'done', result: data });
  };

  // Reintentar: tras un fallo al aplicar se vuelve a la confirmación; tras un fallo al describir se describe otra vez.
  function retry() {
    if (state.retry === 'apply' && state.result) setState({ status: 'ready', result: state.result });
    else void describe();
  }

  const result = state.result;
  const what = t.purposes[result?.purpose] || t.purposes.ARTICLES_OFFERS;
  const sender = senderName(result);
  const message = {
    checking: t.checking,
    applying: t.working,
    ready: t.describe(what, sender),
    already: t.already(what, sender),
    done: t.done(what, sender),
    expired: t.expired,
    invalid: t.invalid,
    missing: t.missing,
    failed: t.failed,
  }[state.status];
  const success = state.status === 'done' || state.status === 'already';

  return (
    <main className="genesis-unsub" data-testid="email-unsubscribe" data-state={state.status}>
      <section className="genesis-unsub__card" aria-labelledby="genesis-unsub-title">
        <div className="genesis-unsub__top">
          <img src="/genesis-transformation.svg" alt="" className="genesis-unsub__logo" aria-hidden="true" />
          <LocaleToggle compact />
        </div>
        <h1 id="genesis-unsub-title" ref={headingRef} tabIndex={-1}>
          {success ? <CheckCircle2 size={22} aria-hidden="true" /> : <MailX size={22} aria-hidden="true" />} {t.title}
        </h1>
        <p role={state.status === 'checking' || state.status === 'applying' ? 'status' : undefined} aria-live="polite"
          className="genesis-unsub__message" data-testid="email-unsubscribe-message">
          {message}
        </p>
        {success || state.status === 'ready' ? <p className="genesis-unsub__note">{t.operational}</p> : null}
        <div className="genesis-unsub__actions">
          {state.status === 'ready' || state.status === 'applying' ? (
            <button type="button" className="genesis-unsub__primary" onClick={() => void apply()} disabled={state.status === 'applying'}
              aria-busy={state.status === 'applying' ? 'true' : undefined} data-testid="email-unsubscribe-confirm">
              {t.confirm}
            </button>
          ) : null}
          {state.status === 'failed' ? (
            <button type="button" className="genesis-unsub__primary" data-testid="email-unsubscribe-retry"
              onClick={retry}>
              <RotateCcw size={16} aria-hidden="true" /> {t.retry}
            </button>
          ) : null}
          <a className="genesis-unsub__link" href="/" rel="noreferrer">{t.home}</a>
        </div>
      </section>
    </main>
  );
}
