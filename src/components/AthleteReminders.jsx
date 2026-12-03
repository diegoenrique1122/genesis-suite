// F4 · Recordatorios de continuidad del atleta (renovación, hito y retorno amable). Calculados al abrir por
// public.genesis_athlete_reminders: sin puntuaciones, sin promesas, sin cobros. Descartar es idempotente (request_id estable
// por recordatorio; un reintento reutiliza el mismo valor) y no borra ningún dato de origen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, Loader2, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext';
import { GenesisSurface } from './ui/GenesisUi';
import { describeReminder } from '../utils/coachTriage.js';
import { createTriageService, newRequestId, toTriageError, triageErrorMessage } from '../services/triageService.js';

const COPY = {
  es: { region: 'Recordatorios', dismiss: 'Descartar recordatorio', chat: 'Hablar con mi coach', discipline: 'Ir a Disciplina', retry: 'Reintentar', loadError: 'No se pudieron cargar tus recordatorios.' },
  en: { region: 'Reminders', dismiss: 'Dismiss reminder', chat: 'Talk to my coach', discipline: 'Go to Discipline', retry: 'Retry', loadError: 'Your reminders could not be loaded.' },
};

export default function AthleteReminders({ client = supabase }) {
  const navigate = useNavigate();
  const { locale } = useLocale();
  const lang = locale === 'en' ? 'en' : 'es';
  const t = COPY[lang];
  const service = useMemo(() => createTriageService(client), [client]);
  const [reminders, setReminders] = useState([]);
  const [status, setStatus] = useState('loading');
  const [busyKey, setBusyKey] = useState(null);
  const [itemError, setItemError] = useState(null);
  const requestIds = useRef(new Map());

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const data = await service.readReminders();
      setReminders(Array.isArray(data.reminders) ? data.reminders : []);
      setStatus('ready');
    } catch (error) {
      // Una cuenta que no es de atleta (o sin sesión) simplemente no tiene recordatorios.
      const failure = toTriageError(error);
      setReminders([]);
      setStatus(failure.code === 'GENESIS_REMINDERS_ACCESS_DENIED' || failure.code === 'GENESIS_REMINDERS_AUTH_REQUIRED' ? 'ready' : 'error');
    }
  }, [service]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  const dismiss = async (reminder) => {
    const id = `${reminder.key}|${reminder.stamp}`;
    const requestId = requestIds.current.get(id) || newRequestId();
    requestIds.current.set(id, requestId);
    setBusyKey(reminder.key);
    setItemError(null);
    try {
      const result = await service.dismissReminder({ requestId, key: reminder.key });
      if (result?.ok || result?.status === 'SOURCE_RESOLVED') {
        requestIds.current.delete(id);
        setReminders((current) => current.filter((item) => item.key !== reminder.key));
      }
    } catch (error) {
      const failure = toTriageError(error);
      if (!failure.retryable) requestIds.current.delete(id);
      setItemError({ key: reminder.key, text: triageErrorMessage(failure, lang), retryable: failure.retryable });
    } finally {
      setBusyKey(null);
    }
  };

  if (status === 'loading') return null;
  if (status === 'error') {
    return (
      <GenesisSurface className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm text-neutral-300" role="status">
        <span>{t.loadError}</span>
        <button type="button" onClick={() => void load()} className="genesis-control border border-neutral-700 px-3 text-xs font-bold">{t.retry}</button>
      </GenesisSurface>
    );
  }
  const items = reminders.map((reminder) => ({ reminder, view: describeReminder(reminder, lang) })).filter((item) => item.view);
  if (items.length === 0) return null;

  return (
    <section aria-label={t.region} className="space-y-3" data-testid="athlete-reminders">
      {items.map(({ reminder, view }) => (
        <GenesisSurface key={reminder.key} as="article" className="flex items-start gap-3 p-4" data-testid="athlete-reminder" data-category={reminder.category}>
          <BellRing size={18} className="mt-0.5 shrink-0 text-neutral-400" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-white">{view.title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-neutral-400">{view.text}</p>
            {view.cta ? (
              <button type="button" onClick={() => navigate(view.cta === 'CHAT' ? '/chat' : '/client/disciplina')}
                className="genesis-control mt-3 border border-neutral-700 px-3 text-xs font-bold text-neutral-200 hover:bg-white/5">
                {view.cta === 'CHAT' ? t.chat : t.discipline}
              </button>
            ) : null}
            {itemError?.key === reminder.key ? (
              <p role="alert" className="mt-2 text-xs text-red-200">
                {itemError.text}{' '}
                {itemError.retryable ? <button type="button" onClick={() => void dismiss(reminder)} className="underline">{t.retry}</button> : null}
              </p>
            ) : null}
          </div>
          <button type="button" onClick={() => void dismiss(reminder)} disabled={busyKey === reminder.key} aria-label={`${t.dismiss}: ${view.title}`}
            data-testid="athlete-reminder-dismiss"
            className="genesis-control grid min-w-11 shrink-0 place-items-center text-neutral-400 hover:bg-white/5 hover:text-white disabled:opacity-50">
            {busyKey === reminder.key ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <X size={16} aria-hidden="true" />}
          </button>
        </GenesisSurface>
      ))}
    </section>
  );
}
