import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { WomensPerformanceContext } from '../components/WomensPerformanceContext';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useTheme } from '../contexts/ThemeContext';
import { uploadAthletePhoto } from '../services/storageService';
import { preparePhotoForUpload } from '../services/photoCompressionService.js';
import { PhotoCompressionError, compressionErrorMessage } from '../utils/imageCompression.js';
import { createEvidenceSignedUrl } from '../services/evidenceStorageService';
import { mealEvidenceLabel, useMealEvidenceStatus } from '../services/mealEvidenceService.js';
import { recordPilotMetric } from '../services/pilotMetricsService.js';
import {
  discardMealPhoto, disciplineErrorMessage, newRequestId, prepareMealPhoto, readDisciplineDay, toDisciplineError,
  uploadMealPhoto, writeDiscipline,
} from '../services/disciplineService.js';
import {
  DECLARABLE_STATUSES, DISCIPLINE_STATUS, addDays, buildDayView, deviceTimeZone, formatMetrics, parseOptionalNumber, statusLabel,
} from '../utils/disciplineToday.js';
import {
  Activity, AlertTriangle, Archive, ArrowLeft, Calendar, Camera, CheckCircle2, ChevronDown, ChevronUp, Droplet, Dumbbell, Footprints,
  Image as ImageIcon, Loader2, MessageSquare, Moon, Plus, RefreshCw, Save, Scale, Utensils,
} from 'lucide-react';

const S = DISCIPLINE_STATUS;
const STATUS_STYLE = {
  REALIZADO: 'bg-green-500/20 text-green-400 border-green-500/50',
  PARCIAL: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/50',
  NO_REALIZADO: 'bg-red-500/20 text-red-400 border-red-500/50',
};
const card = 'bg-[#111] border border-neutral-800 rounded-3xl p-5 md:p-7 shadow-xl';
// F6.3: errores de permiso que se cuentan (solo el código, sin datos).
// Métrica F6.3 (apertura → primer guardado). Fuera del componente: la regla de pureza de React no admite Date.now en el cuerpo.
const elapsedMs = (since) => Date.now() - since;
const PERMISSION_CODES = new Set(['GENESIS_DISCIPLINE_ACCESS_DENIED', 'GENESIS_DISCIPLINE_WRITE_FORBIDDEN', 'GENESIS_DISCIPLINE_NOT_ELIGIBLE', 'GENESIS_DISCIPLINE_AUTH_REQUIRED']);

function dateLabel(localDate, locale) {
  if (!localDate) return '';
  const [y, m, d] = localDate.split('-').map(Number);
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

function timeLabel(instant, timeZone, locale) {
  const t = Date.parse(instant || '');
  if (!Number.isFinite(t)) return '';
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { hour: '2-digit', minute: '2-digit', timeZone: timeZone || undefined }).format(new Date(t));
  } catch {
    return '';
  }
}

function SaveState({ state, onRetry, onReload, locale }) {
  if (!state) return null;
  if (state.saving) return <span className="inline-flex items-center gap-1 text-[10px] text-neutral-400" role="status"><Loader2 size={12} className="animate-spin" />{uiText('Guardando…', locale)}</span>;
  if (state.conflict) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-[11px] genesis-text-warning" role="alert" data-testid="discipline-conflict">
        <AlertTriangle size={12} />{disciplineErrorMessage('GENESIS_DISCIPLINE_CONFLICT', locale)}
        <button type="button" onClick={onReload} className="underline font-bold">{uiText('Recargar', locale)}</button>
      </span>
    );
  }
  if (state.error) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-[11px] text-red-300" role="alert">
        <AlertTriangle size={12} />{disciplineErrorMessage(state.error, locale)}
        {state.pending && <button type="button" onClick={onRetry} className="underline font-bold">{uiText('Reintentar', locale)}</button>}
      </span>
    );
  }
  // F7.1: confirmación breve (entrada de 180 ms, sin movimiento con prefers-reduced-motion) SOLO cuando el servidor confirmó.
  if (state.savedAt) return <span className="genesis-enter-scale inline-flex items-center gap-1 text-[10px] text-green-400" role="status" data-testid="discipline-saved"><CheckCircle2 size={12} />{uiText('Guardado', locale)}</span>;
  return null;
}

function StatusButtons({ value, onChange, disabled, locale, name }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={name}>
      {DECLARABLE_STATUSES.map((status) => (
        <button key={status} type="button" disabled={disabled} aria-pressed={value === status} onClick={() => onChange(status)}
          data-status={status}
          className={`px-3 py-2 rounded-lg text-[11px] font-bold border transition-all disabled:opacity-40 ${value === status ? STATUS_STYLE[status] : 'bg-neutral-900 text-neutral-400 border-neutral-800 hover:text-white'}`}>
          {statusLabel(status, locale)}
        </button>
      ))}
    </div>
  );
}

// F6.1: una foto archivada (revisada o vencida) o no disponible se describe en texto; nunca se pide ni se muestra rota.
function PhotoThumb({ path, urls, locale, status }) {
  if (!path) return null;
  const archivedLabel = status ? mealEvidenceLabel(status.state) : null;
  if (archivedLabel) {
    return (
      <span className="inline-flex max-w-[11rem] items-center gap-1.5 rounded-xl border border-neutral-700 px-2 py-1.5 text-[10px] leading-tight text-neutral-300" data-testid="meal-evidence-state" data-state={status.state}>
        <Archive size={12} aria-hidden="true" className="shrink-0" />{uiText(archivedLabel, locale)}
      </span>
    );
  }
  const url = urls[path];
  return url
    ? <a href={url} target="_blank" rel="noreferrer noopener" className="block w-14 h-14 rounded-xl overflow-hidden border border-neutral-700"><img src={url} alt={uiText('Foto de la comida', locale)} className="w-full h-full object-cover" /></a>
    : <span className="w-14 h-14 rounded-xl border border-neutral-800 flex items-center justify-center text-neutral-600" role="img" aria-label={uiText(url === null ? 'Foto no disponible' : 'Cargando foto…', locale)}><ImageIcon size={16} aria-hidden="true" /></span>;
}

export default function MonitoreoDisciplina() {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const { theme } = useTheme();
  const brand = theme?.brandColor || '#f59e0b';
  const zone = useMemo(() => deviceTimeZone(), []);

  const [read, setRead] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [items, setItems] = useState({});
  const [photoUrls, setPhotoUrls] = useState({});
  const [habits, setHabits] = useState({ water: '', sleep: '', steps: '', note: '' });
  const [habitsError, setHabitsError] = useState(null);
  const [trainingNote, setTrainingNote] = useState('');
  const [extraLabel, setExtraLabel] = useState('');
  const [athlete, setAthlete] = useState(null);
  const seq = useRef(0);
  const revisionRef = useRef(0);
  // F6.3: tiempo de apertura → primer guardado de cada día cargado (una medición por carga, fuera de la ruta crítica).
  const openedRef = useRef({ at: null, measured: true });

  const view = useMemo(() => (read && read.local_date ? buildDayView(read) : null), [read]);

  const load = useCallback(async (localDate = null) => {
    const mine = ++seq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await readDisciplineDay({ localDate, deviceTimeZone: zone });
      if (mine !== seq.current) return; // una lectura más reciente ya está en camino
      revisionRef.current = Number(data?.record?.revision) || 0;
      openedRef.current = { at: Date.now(), measured: false };
      setRead(data);
      setItems({});
      // Hábitos y nota se rellenan con lo guardado al cargar el día (vacío = sin dato).
      if (data?.local_date) {
        const loaded = buildDayView(data);
        setHabits({ water: loaded.habits.water ?? '', sleep: loaded.habits.sleep ?? '', steps: loaded.habits.steps ?? '', note: loaded.habits.note ?? '' });
        setTrainingNote(loaded.training.declaration?.note ?? '');
      }
    } catch (error) {
      if (mine === seq.current) setLoadError(toDisciplineError(error).code);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [zone]);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate('/'); return; }
      const { data } = await supabase.from('athletes_profile').select('*').eq('user_id', session.user.id).maybeSingle();
      if (active) setAthlete(data || null);
      if (active) await load(null);
    })();
    return () => { active = false; };
  }, [load, navigate]);

  // Estado de cada foto (F6.1) y URLs firmadas solo de las activas. Una URL que falla se recuerda como null (sin reintentos en
  // bucle) y se muestra como «Foto no disponible». Si el estado no se puede leer, se conserva el comportamiento anterior.
  const photoPaths = useMemo(() => (view ? [...view.nutrition.items.map((i) => i.photoPath), ...view.nutrition.superseded.map((i) => i.photoPath),
    ...view.nutrition.extras.map((e) => e.photoPath)].filter(Boolean) : []), [view]);
  const evidence = useMealEvidenceStatus(athlete?.id ?? null, photoPaths);
  useEffect(() => {
    if (evidence.loading) return undefined;
    const paths = photoPaths.filter((p) => !(p in photoUrls) && (evidence.unknown || !evidence.statuses[p] || evidence.statuses[p].state === 'ACTIVE'));
    if (paths.length === 0) return undefined;
    let active = true;
    Promise.all(paths.map(async (p) => {
      try { return [p, (await createEvidenceSignedUrl(p)).signedUrl || null]; } catch { return [p, null]; }
    })).then((pairs) => { if (active) setPhotoUrls((cur) => ({ ...cur, ...Object.fromEntries(pairs) })); });
    return () => { active = false; };
  }, [photoPaths, photoUrls, evidence.loading, evidence.unknown, evidence.statuses]);

  const setItem = (key, patch) => setItems((cur) => ({ ...cur, [key]: { ...(cur[key] || {}), ...patch } }));

  // Aplica la respuesta del servidor solo si no es más antigua que lo que ya se muestra (petición retrasada).
  const applyResult = (res) => {
    const rev = Number(res?.day_revision) || 0;
    if (rev < revisionRef.current) return;
    revisionRef.current = rev;
    setRead((cur) => (cur ? { ...cur, record: res.record } : cur));
  };

  const submit = async (key, action, payload, expected, { retry = false, onFail } = {}) => {
    const prev = items[key];
    const pending = retry && prev?.pending ? prev.pending : { requestId: newRequestId(), action, payload, expected };
    setItem(key, { saving: true, error: null, conflict: false, savedAt: null, pending });
    try {
      const res = await writeDiscipline({ action: pending.action, localDate: read.local_date, requestId: pending.requestId,
        expectedRevision: pending.expected, payload: pending.payload, deviceTimeZone: zone });
      applyResult(res);
      setItem(key, { saving: false, savedAt: true, pending: null });
      if (!openedRef.current.measured && openedRef.current.at) {
        openedRef.current.measured = true;
        recordPilotMetric('DISCIPLINE_SAVE', { durationMs: elapsedMs(openedRef.current.at) });
      }
      return res;
    } catch (error) {
      const err = toDisciplineError(error);
      if (PERMISSION_CODES.has(err.code)) recordPilotMetric('PERMISSION_ERROR', { code: err.code.replace(/^GENESIS_/, '') });
      setItem(key, { saving: false, error: err.code, conflict: err.conflict, pending: err.retryable ? pending : null });
      if (!err.retryable && onFail) await onFail(err);
      return null;
    }
  };

  const reload = () => load(read?.local_date ?? null);
  const writable = Boolean(read?.can_write);

  const declareMeal = (item, status, photoPath) => {
    const payload = { plan_version_id: item.versionId, meal_id: item.mealId, status: status ?? item.status };
    if (photoPath !== undefined) payload.photo_path = photoPath;
    return submit(item.key, 'DECLARE_MEAL', payload, item.revision, {
      // Si la declaración falla sin opción de reintento, la foto recién subida no queda huérfana.
      onFail: photoPath ? () => discardMealPhoto(photoPath) : undefined,
    });
  };

  const attachMealPhoto = async (item, file) => {
    if (!file || !read?.athlete_id) return;
    setItem(item.key, { saving: true, error: null, conflict: false });
    try {
      const prepared = await prepareMealPhoto(file);
      const path = await uploadMealPhoto({ athleteId: read.athlete_id, localDate: read.local_date, slot: `m${item.number || 0}`,
        uploadId: newRequestId(), prepared });
      await declareMeal(item, item.status, path);
    } catch (error) {
      if (error instanceof PhotoCompressionError) {
        setItem(item.key, { saving: false, error: null });
        alert(compressionErrorMessage(error, locale));
      } else {
        setItem(item.key, { saving: false, error: toDisciplineError(error).code });
      }
    }
  };

  const addExtra = async (file) => {
    const id = newRequestId();
    let photoPath;
    if (file) {
      try {
        const prepared = await prepareMealPhoto(file);
        photoPath = await uploadMealPhoto({ athleteId: read.athlete_id, localDate: read.local_date, slot: 'extra', uploadId: id, prepared });
      } catch (error) {
        if (error instanceof PhotoCompressionError) alert(compressionErrorMessage(error, locale));
        else setItem('extra:new', { error: toDisciplineError(error).code });
        return;
      }
    }
    const res = await submit('extra:new', 'LOG_EXTRA_MEAL', { extra_id: id, label: extraLabel, ...(photoPath ? { photo_path: photoPath } : {}) }, 0,
      { onFail: photoPath ? () => discardMealPhoto(photoPath) : undefined });
    if (res) setExtraLabel('');
  };

  const saveHabits = async (event) => {
    event.preventDefault();
    const water = parseOptionalNumber(habits.water, { max: 20 });
    const sleep = parseOptionalNumber(habits.sleep, { max: 24 });
    const steps = parseOptionalNumber(habits.steps, { max: 200000, integer: true });
    const bad = [['WATER', water], ['SLEEP', sleep], ['STEPS', steps]].find(([, r]) => r.error);
    if (bad) { setHabitsError(`GENESIS_DISCIPLINE_${bad[1].error === 'RANGE' ? 'RANGE' : 'INVALID'}_${bad[0]}`); return; }
    setHabitsError(null);
    await submit('habits', 'SAVE_HABITS', { water: water.value, sleep: sleep.value, steps: steps.value, note: habits.note }, view.habits.revision);
  };

  const declareDayType = async (value) => {
    const res = await submit('day_type', 'DECLARE_DAY_TYPE', { value }, Number(read?.record?.day_type_declaration?.revision) || 0);
    if (res) await load(read.local_date); // la variante prevista cambia: se vuelve a leer lo previsto
  };

  if (loading && !read) {
    return <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><Loader2 className="animate-spin text-amber-500" size={40} /></div>;
  }

  const nutrition = view?.nutrition;
  const training = view?.training;
  const isToday = read?.local_date && read.local_date === read.today;

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white font-sans pb-24 relative overflow-x-hidden" data-testid="discipline-today">
      <div className="absolute top-0 left-0 w-full h-96 opacity-10 pointer-events-none z-0" style={{ background: `linear-gradient(180deg, ${brand} 0%, transparent 100%)` }} />
      <nav className="relative z-10 border-b border-neutral-800 bg-[#0a0a0a]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-3xl mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-3">
          <button onClick={() => navigate('/client')} className="flex items-center gap-2 text-neutral-400 hover:text-white transition-colors text-[10px] font-black uppercase tracking-widest">
            <ArrowLeft size={16} />{uiText(' Volver al Portal', locale)}</button>
          {read?.today && (
            <div className="flex gap-1" role="group" aria-label={uiText('Día', locale)}>
              <button type="button" aria-pressed={isToday} onClick={() => load(read.today)} className={`px-3 py-1.5 rounded-lg text-[11px] font-bold ${isToday ? 'bg-white text-black' : 'bg-neutral-900 text-neutral-400'}`}>{uiText('Hoy', locale)}</button>
              <button type="button" aria-pressed={!isToday} onClick={() => load(addDays(read.today, -1))} className={`px-3 py-1.5 rounded-lg text-[11px] font-bold ${!isToday ? 'bg-white text-black' : 'bg-neutral-900 text-neutral-400'}`}>{uiText('Ayer', locale)}</button>
            </div>
          )}
        </div>
      </nav>

      <main className="max-w-3xl mx-auto px-4 md:px-6 py-6 md:py-8 relative z-10 space-y-6">
        <WomensPerformanceContext athlete={athlete} focus="RECOVERY" />

        <header>
          <h1 className="text-2xl font-black uppercase tracking-tight flex items-center gap-3">
            <Activity style={{ color: brand }} size={28} />{uiText('Disciplina · Hoy', locale)}</h1>
          {read?.local_date && (
            <p className="text-xs text-neutral-400 mt-2" data-testid="discipline-date">
              <span className="capitalize text-white font-bold">{dateLabel(read.local_date, locale)}</span>
              {' · '}{read.time_zone}{' · '}
              {uiText({ NUTRITION_PLAN: 'zona de tu plan', DAY_RECORD: 'zona original del día', TRAINING_SCHEDULE: 'zona de tu calendario', DISCIPLINE_RECORD: 'zona de tu último registro', DEVICE: 'zona de este dispositivo' }[read.time_zone_source] || 'zona', locale)}
            </p>
          )}
          {!writable && read?.local_date && <p className="text-[11px] text-neutral-500 mt-1">{uiText('Solo lectura: puedes registrar hoy y ayer.', locale)}</p>}
        </header>

        {/* Informe fotográfico de progreso: misma posición que antes de F3 (se despliega solo cuando lo pide el coach). */}
        <PhotoReport athlete={athlete} locale={locale} />

        {loadError && (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200 flex flex-wrap items-center gap-3" role="alert">
            <AlertTriangle size={16} />{disciplineErrorMessage(loadError, locale)}
            <button type="button" onClick={reload} className="underline font-bold">{uiText('Reintentar', locale)}</button>
          </div>
        )}

        {view && (
          <>
            {/* RESUMEN */}
            <section className={`${card} grid grid-cols-1 sm:grid-cols-2 gap-3`} aria-label={uiText('Resumen del día', locale)}>
              <div className="rounded-2xl bg-black/40 border border-neutral-800 p-4">
                <p className="text-[10px] uppercase tracking-widest text-neutral-500 font-black">{uiText('Nutrición', locale)}</p>
                <p className="text-sm font-bold mt-1" data-testid="nutrition-metrics">{formatMetrics(nutrition.metrics, locale)}</p>
              </div>
              <div className="rounded-2xl bg-black/40 border border-neutral-800 p-4">
                <p className="text-[10px] uppercase tracking-widest text-neutral-500 font-black">{uiText('Entrenamiento', locale)}</p>
                <p className="text-sm font-bold mt-1" data-testid="training-metrics">{formatMetrics(training.metrics, locale)}</p>
              </div>
            </section>

            {/* PREVISTO */}
            <section className={card} aria-labelledby="planned-title" data-testid="discipline-planned">
              <h2 id="planned-title" className="text-sm font-black uppercase tracking-widest text-neutral-300 mb-4 flex items-center gap-2"><Calendar size={16} style={{ color: brand }} />{uiText('Lo previsto', locale)}</h2>
              <ul className="space-y-2 text-sm">
                <li data-testid="planned-day-type">
                  <span className="text-neutral-400">{uiText('Tipo de día: ', locale)}</span>
                  <strong>{view.dayType.value === 'TRAINING' ? uiText('Entrenamiento', locale) : view.dayType.value === 'REST' ? uiText('Descanso', locale) : uiText('Sin definir', locale)}</strong>
                  <span className="text-neutral-500 text-xs">{' · '}{uiText({ SCHEDULE: 'calendario de tu coach', ATHLETE_DECLARED: 'declarado por ti', UNKNOWN: 'tu coach aún no definió tus días' }[view.dayType.source] || '', locale)}</span>
                </li>
                <li data-testid="planned-training">
                  <span className="text-neutral-400">{uiText('Entrenamiento: ', locale)}</span>
                  {uiText({ PLANNED: 'previsto', REST: 'no programado (descanso)', UNKNOWN: 'planificación desconocida', NOT_APPLICABLE: 'no incluido en tu programa' }[training.planning], locale)}
                </li>
                <li data-testid="planned-nutrition">
                  <span className="text-neutral-400">{uiText('Nutrición: ', locale)}</span>
                  {nutrition.planning === 'KNOWN' && (
                    <>{nutrition.items.length}{uiText(' comidas previstas', locale)}{nutrition.versionNumber ? <span className="text-neutral-500 text-xs">{' · '}{uiText('versión ', locale)}{nutrition.versionNumber}{' · '}{uiText({ VARIANT: nutrition.resolvedDayType === 'TRAINING_DAY' ? 'variante de entrenamiento' : 'variante de descanso', EVERY_DAY: 'plan para todos los días', EVERY_DAY_FALLBACK: 'plan general (no hay variante para este tipo de día)' }[nutrition.resolution] || '', locale)}</span> : null}</>
                  )}
                  {nutrition.planning === 'NONE' && uiText('tu plan no tiene comidas previstas para este día', locale)}
                  {nutrition.planning === 'DAY_TYPE_REQUIRED' && uiText('tu plan distingue entreno y descanso: falta saber qué día es hoy', locale)}
                  {nutrition.planning === 'NO_PLAN' && uiText('sin plan vigente para este día', locale)}
                  {nutrition.planning === 'NOT_APPLICABLE' && uiText('no incluida en tu programa', locale)}
                  {nutrition.planning === 'UNKNOWN' && uiText('no hay registro de lo previsto para este día', locale)}
                  {nutrition.planning === 'LEGACY' && uiText('registro anterior a la actualización (se muestra, no se cuenta)', locale)}
                  {nutrition.planning === 'READ_FAILED' && <span className="text-red-300">{uiText('no se pudo leer tu plan. ', locale)}<button type="button" onClick={reload} className="underline">{uiText('Reintentar', locale)}</button></span>}
                </li>
                {nutrition.scheduledStartsOn && <li className="text-xs text-neutral-500">{uiText('Hay un cambio de plan programado desde ', locale)}{nutrition.scheduledStartsOn}{uiText('; hoy sigue tu plan actual.', locale)}</li>}
              </ul>
              {(nutrition.planning === 'DAY_TYPE_REQUIRED' || view.dayType.source === 'ATHLETE_DECLARED') && writable && (
                <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4" data-testid="day-type-question">
                  <p className="text-sm font-bold">{uiText('¿Hoy es día de entrenamiento o de descanso?', locale)}</p>
                  <p className="text-xs text-neutral-400 mt-1">{uiText('Tu plan tiene comidas distintas para cada caso. Será una declaración tuya: no cambia tu calendario ni cuenta como entrenamiento.', locale)}</p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    {['TRAINING', 'REST'].map((value) => (
                      <button key={value} type="button" disabled={items.day_type?.saving} aria-pressed={view.dayType.value === value} onClick={() => declareDayType(value)}
                        className={`px-3 py-2 rounded-lg text-xs font-bold border ${view.dayType.value === value ? 'bg-white text-black border-white' : 'bg-neutral-900 border-neutral-800 text-neutral-300'}`}>
                        {value === 'TRAINING' ? uiText('Día de entrenamiento', locale) : uiText('Día de descanso', locale)}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2"><SaveState state={items.day_type} locale={locale} onReload={reload} onRetry={() => submit('day_type', null, null, null, { retry: true })} /></div>
                </div>
              )}
            </section>

            {/* COMIDAS */}
            {(nutrition.planning === 'KNOWN' || nutrition.superseded.length > 0 || nutrition.extras.length > 0 || nutrition.legacyMeals.length > 0 || writable) && (
              <section className={card} aria-labelledby="meals-title" data-testid="discipline-meals">
                <h2 id="meals-title" className="text-sm font-black uppercase tracking-widest text-neutral-300 mb-2 flex items-center gap-2"><Utensils size={16} style={{ color: brand }} />{uiText('Comidas', locale)}</h2>
                <p className="text-[11px] text-neutral-500 mb-4">{uiText('La foto es opcional: da contexto a tu coach, no demuestra lo que comiste ni las cantidades.', locale)}</p>
                <div className="space-y-3">
                  {nutrition.planning === 'KNOWN' && nutrition.items.map((item) => (
                    <div key={item.key} className="bg-black border border-neutral-800 rounded-2xl p-4 flex flex-col gap-3" data-testid="meal-item" data-meal-number={item.number}>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-bold">{item.title || `${uiText('Comida ', locale)}${item.number}`}</h3>
                          <p className="text-[11px] text-neutral-500">
                            {item.time ? `${item.time.slice(0, 5)} · ` : ''}
                            <span data-testid="meal-status">{statusLabel(item.status, locale)}</span>
                            {item.provenance === 'LEGACY' && <>{' · '}{uiText('registro anterior a la actualización', locale)}</>}
                          </p>
                        </div>
                        <PhotoThumb path={item.photoPath} urls={photoUrls} locale={locale} status={evidence.statuses[item.photoPath]} />
                      </div>
                      {writable && item.provenance !== 'LEGACY' && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between">
                          <StatusButtons value={item.status} disabled={items[item.key]?.saving} locale={locale}
                            name={`${uiText('Cumplimiento de ', locale)}${item.title || item.number}`} onChange={(status) => declareMeal(item, status)} />
                          <div className="flex flex-wrap items-center gap-2">
                            {item.status !== S.SIN_REGISTRAR && (
                              <button type="button" disabled={items[item.key]?.saving} onClick={() => declareMeal(item, S.SIN_REGISTRAR)} className="text-[11px] text-neutral-400 underline">{uiText('Quitar respuesta', locale)}</button>
                            )}
                            <label className="inline-flex items-center gap-1 text-[11px] text-neutral-300 border border-dashed border-neutral-700 rounded-lg px-2 py-1.5 cursor-pointer hover:border-white">
                              <Camera size={12} />{item.photoPath ? uiText('Cambiar foto', locale) : uiText('Añadir foto (opcional)', locale)}
                              <input type="file" accept="image/*" className="hidden" disabled={items[item.key]?.saving} data-testid="meal-photo-input"
                                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void attachMealPhoto(item, f); }} />
                            </label>
                            {item.photoPath && <button type="button" disabled={items[item.key]?.saving} onClick={() => declareMeal(item, item.status, null)} className="text-[11px] text-neutral-400 underline">{uiText('Quitar foto', locale)}</button>}
                          </div>
                        </div>
                      )}
                      <SaveState state={items[item.key]} locale={locale} onReload={reload} onRetry={() => submit(item.key, null, null, null, { retry: true })} />
                    </div>
                  ))}

                  {nutrition.superseded.length > 0 && (
                    <div className="rounded-2xl border border-neutral-800 p-4" data-testid="meals-superseded">
                      <p className="text-xs font-bold text-neutral-300">{uiText('Registrado con una versión o variante anterior de tu plan', locale)}</p>
                      <p className="text-[11px] text-neutral-500 mb-2">{uiText('Se conserva tal cual; no se cuenta en lo previsto ahora.', locale)}</p>
                      <ul className="space-y-1 text-[12px]">
                        {nutrition.superseded.map((d) => <li key={d.key}>{d.title || `${uiText('Comida ', locale)}${d.number}`}{d.versionNumber ? ` · ${uiText('versión ', locale)}${d.versionNumber}` : ''}{' · '}{statusLabel(d.status, locale)}</li>)}
                      </ul>
                    </div>
                  )}
                  {nutrition.legacyMeals.length > 0 && (
                    <div className="rounded-2xl border border-neutral-800 p-4">
                      <p className="text-xs font-bold text-neutral-300">{uiText('Registro anterior a la actualización', locale)}</p>
                      <ul className="space-y-1 text-[12px] mt-1">
                        {nutrition.legacyMeals.map((m, i) => <li key={i}>{m.title || `${uiText('Comida ', locale)}${m.number}`}{' · '}{statusLabel(m.status, locale)}</li>)}
                      </ul>
                    </div>
                  )}

                  <div className="rounded-2xl border border-neutral-800 p-4" data-testid="meals-extra">
                    <p className="text-xs font-bold text-neutral-300">{uiText('Comidas fuera del plan', locale)}</p>
                    <p className="text-[11px] text-neutral-500">{uiText('Para contexto de tu coach: no cuentan como cumplimiento ni incumplimiento.', locale)}</p>
                    {nutrition.extras.length > 0 && (
                      <ul className="mt-2 space-y-2">
                        {nutrition.extras.map((e) => (
                          <li key={e.key} className="flex items-center justify-between gap-2 text-[12px]">
                            <span>{e.label || uiText('Comida sin descripción', locale)}</span>
                            <span className="flex items-center gap-2"><PhotoThumb path={e.photoPath} urls={photoUrls} locale={locale} status={evidence.statuses[e.photoPath]} />
                              {writable && <button type="button" className="underline text-neutral-400" onClick={() => submit(e.key, 'LOG_EXTRA_MEAL', { extra_id: e.id, removed: true }, e.revision)}>{uiText('Quitar', locale)}</button>}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {writable && (
                      <div className="mt-3 flex flex-col sm:flex-row gap-2">
                        <input value={extraLabel} maxLength={80} onChange={(e) => setExtraLabel(e.target.value)} placeholder={uiText('Ej.: fruta a media tarde', locale)}
                          aria-label={uiText('Comida fuera del plan', locale)} className="flex-1 bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-2 text-sm" />
                        <button type="button" disabled={!extraLabel.trim() || items['extra:new']?.saving} onClick={() => addExtra(null)} className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-bold bg-white text-black disabled:opacity-40"><Plus size={14} />{uiText('Añadir', locale)}</button>
                        <label className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-bold border border-neutral-700 cursor-pointer"><Camera size={14} />{uiText('Con foto', locale)}
                          <input type="file" accept="image/*" className="hidden" data-testid="extra-photo-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addExtra(f); }} /></label>
                      </div>
                    )}
                    <SaveState state={items['extra:new']} locale={locale} onReload={reload} onRetry={() => submit('extra:new', null, null, null, { retry: true })} />
                  </div>
                </div>
              </section>
            )}

            {/* ENTRENAMIENTO */}
            <section className={card} aria-labelledby="training-title" data-testid="discipline-training">
              <h2 id="training-title" className="text-sm font-black uppercase tracking-widest text-neutral-300 mb-4 flex items-center gap-2"><Dumbbell size={16} style={{ color: brand }} />{uiText('Entrenamiento', locale)}</h2>
              {training.sessions.length > 0 ? (
                <div className="space-y-3">
                  {training.sessions.map((s) => (
                    <div key={s.id} className="rounded-2xl border border-neutral-800 bg-black p-4" data-testid="training-session">
                      <p className="text-sm font-bold">{uiText('Registrado en Trainer Pro · Día ', locale)}{s.routineDay}{s.title ? ` · ${s.title}` : ''}</p>
                      <p className="text-[11px] text-neutral-500">{timeLabel(s.completedAt, s.timeZone, locale)}</p>
                      <p className="text-xs mt-2" data-testid="training-session-summary">
                        {s.summary === 'NO_DETAIL' && uiText('Sesión registrada; ejecución detallada no disponible.', locale)}
                        {s.summary === 'ALL_COMPLETED' && <>{s.completedSets}{uiText(' de ', locale)}{s.prescribedSets}{uiText(' series completadas.', locale)}</>}
                        {(s.summary === 'PARTIAL' || s.summary === 'PARTIAL_INCOMPLETE_DETAIL') && <>{s.completedSets}{uiText(' series completadas y ', locale)}{s.skippedSets}{uiText(' omitidas de ', locale)}{s.prescribedSets}{'.'}</>}
                        {s.summary === 'ALL_SKIPPED' && uiText('Todas las series figuran como omitidas.', locale)}
                        {s.summary === 'INCOMPLETE_DETAIL' && <>{s.completedSets}{uiText(' de ', locale)}{s.prescribedSets}{uiText(' series con registro; el resto sin dato (no se considera omitido).', locale)}</>}
                      </p>
                      <button type="button" onClick={() => navigate('/client/entrenamiento')} className="mt-2 text-[11px] underline text-neutral-300">{uiText('Ver en Trainer Pro', locale)}</button>
                    </div>
                  ))}
                  {training.additionalActivity && <p className="text-xs text-neutral-400">{uiText('Hoy era descanso: se registra como actividad adicional, sin penalización.', locale)}</p>}
                  {training.declarationIsHistorical && <p className="text-xs text-neutral-500">{uiText('Tu autorreporte anterior se conserva como histórico: ', locale)}{statusLabel(training.declaration.status, locale)}</p>}
                </div>
              ) : training.planning === 'NOT_APPLICABLE' ? (
                <p className="text-sm text-neutral-400">{uiText('El entrenamiento no está incluido en tu programa.', locale)}</p>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-neutral-400">
                    {training.planning === 'PLANNED' && uiText('Tienes entrenamiento previsto. Si lo registras en Trainer Pro no hace falta declararlo aquí.', locale)}
                    {training.planning === 'REST' && uiText('Descanso previsto. Si entrenaste, puedes registrarlo: contará como actividad adicional, sin penalización.', locale)}
                    {training.planning === 'UNKNOWN' && uiText('Tu coach aún no definió tus días de entrenamiento. Puedes declarar si entrenaste.', locale)}
                  </p>
                  <p className="text-xs"><span className="text-neutral-400">{uiText('Tu respuesta: ', locale)}</span><strong data-testid="training-status">{training.declaration ? statusLabel(training.declaration.status, locale) : statusLabel(training.planning === 'REST' ? S.NO_PROGRAMADO : S.SIN_REGISTRAR, locale)}</strong></p>
                  {writable && (
                    <>
                      <StatusButtons value={training.declaration?.status} disabled={items.training?.saving} locale={locale} name={uiText('Entrenamiento declarado', locale)}
                        onChange={(status) => submit('training', 'DECLARE_TRAINING', { status, note: trainingNote }, training.declarationRevision)} />
                      <textarea value={trainingNote} maxLength={1000} onChange={(e) => setTrainingNote(e.target.value)} aria-label={uiText('Nota para tu coach (opcional)', locale)}
                        placeholder={uiText('Nota para tu coach (opcional)', locale)} className="w-full bg-neutral-900 border border-neutral-800 rounded-xl p-3 text-xs h-16 resize-none" />
                    </>
                  )}
                  <SaveState state={items.training} locale={locale} onReload={reload} onRetry={() => submit('training', null, null, null, { retry: true })} />
                </div>
              )}
              {training.legacyDeclaration && <p className="text-[11px] text-neutral-500 mt-3">{uiText('Registro anterior a la actualización: ', locale)}{training.legacyDeclaration.completed}{uiText(' (pudo ser el valor preseleccionado; no se cuenta).', locale)}</p>}
            </section>

            {/* HÁBITOS */}
            <section className={card} aria-labelledby="habits-title" data-testid="discipline-habits">
              <h2 id="habits-title" className="text-sm font-black uppercase tracking-widest text-neutral-300 mb-2 flex items-center gap-2"><Droplet size={16} style={{ color: brand }} />{uiText('Hábitos (opcional)', locale)}</h2>
              <p className="text-[11px] text-neutral-500 mb-4">{uiText('Deja vacío lo que no midas: se guarda como «sin dato», nunca como 0. Sin objetivos definidos, se registran como dato y no como cumplimiento.', locale)}</p>
              <form onSubmit={saveHabits} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[['water', Droplet, 'Agua (L)', 'Ej.: 2,5'], ['sleep', Moon, 'Sueño (h)', 'Ej.: 7,5'], ['steps', Footprints, 'Pasos', 'Ej.: 8000']].map(([field, Icon, label, hint]) => (
                    <label key={field} className="bg-black/50 border border-neutral-800 rounded-2xl p-4 block">
                      <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400 mb-2 flex items-center gap-2"><Icon size={14} />{uiText(label, locale)}</span>
                      <input inputMode="decimal" value={habits[field]} disabled={!writable} data-field={field} placeholder={uiText(hint, locale)}
                        onChange={(e) => { setHabits((h) => ({ ...h, [field]: e.target.value })); }}
                        className="w-full bg-transparent border-b border-neutral-800 text-white font-mono text-xl outline-none focus:border-white pb-1" />
                    </label>
                  ))}
                </div>
                <textarea value={habits.note} maxLength={1000} disabled={!writable} onChange={(e) => { setHabits((h) => ({ ...h, note: e.target.value })); }}
                  aria-label={uiText('Nota del día para tu coach (opcional)', locale)} placeholder={uiText('Nota del día para tu coach (opcional)', locale)}
                  className="w-full bg-neutral-900 border border-neutral-800 rounded-xl p-3 text-xs h-16 resize-none" />
                {habitsError && <p className="text-[11px] text-red-300" role="alert">{disciplineErrorMessage(habitsError, locale)}</p>}
                {writable && (
                  <button type="submit" disabled={items.habits?.saving} className="w-full bg-white hover:bg-neutral-200 text-black font-black uppercase tracking-widest text-[11px] py-3 rounded-xl disabled:opacity-50 flex items-center justify-center gap-2">
                    {items.habits?.saving ? <Loader2 size={16} className="animate-spin" /> : <><Save size={16} />{uiText('Guardar hábitos', locale)}</>}
                  </button>
                )}
                <SaveState state={items.habits} locale={locale} onReload={reload} onRetry={() => submit('habits', null, null, null, { retry: true })} />
              </form>
            </section>

            {/* QUÉ FALTA */}
            <section className={card} aria-labelledby="pending-title" data-testid="discipline-pending">
              <h2 id="pending-title" className="text-sm font-black uppercase tracking-widest text-neutral-300 mb-3">{uiText('Qué falta declarar', locale)}</h2>
              {view.pending.length === 0 ? <p className="text-sm text-neutral-400">{uiText('Nada pendiente con lo previsto.', locale)}</p> : (
                <ul className="space-y-1 text-sm">
                  {view.pending.map((p, i) => (
                    <li key={p.key || `${p.scope}-${i}`}>
                      {p.scope === 'DAY_TYPE' && uiText('Indicar si hoy es día de entrenamiento o de descanso', locale)}
                      {p.scope === 'NUTRITION' && <>{p.title || `${uiText('Comida ', locale)}${p.number}`}</>}
                      {p.scope === 'TRAINING' && uiText('Entrenamiento previsto', locale)}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* APOYO */}
            <section className={`${card} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
              <div>
                <p className="text-sm font-bold">{uiText('¿Necesitas apoyo con tu plan?', locale)}</p>
                <p className="text-xs text-neutral-400">{uiText('Escribe a tu coach por el chat de Genesis.', locale)}</p>
              </div>
              <button type="button" onClick={() => navigate('/chat')} className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-neutral-900 border border-neutral-700 text-xs font-bold"><MessageSquare size={14} />{uiText('Abrir chat', locale)}</button>
            </section>

            <button type="button" onClick={reload} className="mx-auto flex items-center gap-2 text-[11px] text-neutral-500 underline"><RefreshCw size={12} />{uiText('Actualizar', locale)}</button>
          </>
        )}

      </main>
    </div>
  );
}

// Informe fotográfico de progreso (sin cambios de comportamiento respecto a antes de F3).
function PhotoReport({ athlete, locale }) {
  const [showPhotoPanel, setShowPhotoPanel] = useState(false);
  const [weight, setWeight] = useState('');
  const [frontFile, setFrontFile] = useState(null);
  const [sideFile, setSideFile] = useState(null);
  const [backFile, setBackFile] = useState(null);
  const [uploadingCheckIn, setUploadingCheckIn] = useState(false);

  const handlePhotoReportSubmit = async (e) => {
    e.preventDefault();
    // Semana del protocolo en el momento del envío (misma regla que antes de F3).
    const diffDays = athlete?.program_start_date ? Math.floor((Date.now() - new Date(athlete.program_start_date).getTime()) / 86400000) : 0;
    const currentWeek = Math.max(1, Math.floor(diffDays / 7) + 1);
    if (!frontFile || !sideFile || !backFile || !weight) {
      return alert(uiText('⚠️ Faltan fotos o el peso para completar el Informe Fotográfico.', locale));
    }
    setUploadingCheckIn(true);
    try {
      // Se preparan las tres antes de subir ninguna: si una no se puede preparar, no queda un informe a medias.
      const front = await preparePhotoForUpload(frontFile, 'PHYSIQUE');
      const side = await preparePhotoForUpload(sideFile, 'PHYSIQUE');
      const back = await preparePhotoForUpload(backFile, 'PHYSIQUE');
      await uploadAthletePhoto(front.file, athlete.id, athlete.coach_id, 'front', currentWeek, weight);
      await uploadAthletePhoto(side.file, athlete.id, athlete.coach_id, 'side', currentWeek, weight);
      await uploadAthletePhoto(back.file, athlete.id, athlete.coach_id, 'back', currentWeek, weight);
      alert(uiText('✅ Informe Fotográfico enviado exitosamente. Tu Coach ha recibido tu actualización.', locale));
      setFrontFile(null);
      setSideFile(null);
      setBackFile(null);
      setWeight('');
      setShowPhotoPanel(false);
    } catch (err) {
      alert(err instanceof PhotoCompressionError
        ? compressionErrorMessage(err, locale)
        : uiText('❌ Error enviando informe: ', locale) + err.message);
    } finally {
      setUploadingCheckIn(false);
    }
  };

  const slots = [['1. Frente', frontFile, setFrontFile], ['2. Perfil', sideFile, setSideFile], ['3. Espalda', backFile, setBackFile]];
  return (
    <div className="bg-[#111] border border-neutral-800 rounded-3xl shadow-xl transition-all duration-300">
      <button type="button" onClick={() => setShowPhotoPanel(!showPhotoPanel)} aria-expanded={showPhotoPanel}
        className="w-full p-6 flex items-center justify-between cursor-pointer hover:bg-white/5 transition-colors rounded-3xl text-left">
        <span className="flex items-center gap-4">
          <span className="w-12 h-12 rounded-full bg-amber-500/10 flex items-center justify-center border border-amber-500/30 shrink-0"><Camera className="text-amber-500" size={24} /></span>
          <span>
            <span className="text-sm font-black uppercase tracking-widest text-white block">{uiText('Foto Informe para Coach', locale)}</span>
            <span className="text-[10px] font-mono text-neutral-400 mt-1 block">{uiText('Despliega este panel solo cuando tu Coach te solicite el informe visual corporal.', locale)}</span>
          </span>
        </span>
        {showPhotoPanel ? <ChevronUp className="text-neutral-500" /> : <ChevronDown className="text-neutral-500" />}
      </button>
      {showPhotoPanel && (
        <div className="p-6 pt-0 border-t border-neutral-800/50 mt-2">
          <form onSubmit={handlePhotoReportSubmit} className="space-y-6 pt-6">
            <div className="bg-black/50 border border-neutral-800 rounded-2xl p-4 sm:w-1/2">
              <label className="text-[10px] font-black uppercase tracking-widest text-amber-500/70 mb-2 flex items-center gap-2"><Scale size={14} />{uiText(' Peso Actual (KG)', locale)}</label>
              <input type="number" step="0.1" value={weight} onChange={(e) => setWeight(e.target.value)} required placeholder={uiText('Ej: 72.5', locale)} className="w-full bg-transparent border-b border-amber-500/30 text-white font-mono text-xl outline-none focus:border-amber-500 pb-1 transition-colors" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              {slots.map(([label, file, setFile]) => (
                <div key={label} className="bg-black/50 border border-neutral-800 rounded-2xl p-3 text-center flex flex-col items-center">
                  <span className="text-[9px] font-black uppercase text-neutral-400 mb-2">{uiText(label, locale)}</span>
                  <label className={`w-full aspect-[3/4] rounded-xl border-2 border-dashed flex flex-col items-center justify-center cursor-pointer transition-all ${file ? 'border-amber-500 bg-amber-500/10' : 'border-neutral-700 hover:border-amber-500'}`}>
                    {file ? <CheckCircle2 size={24} className="text-amber-500" /> : <Camera size={20} className="text-neutral-600" />}
                    <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files[0])} className="hidden" />
                  </label>
                </div>
              ))}
            </div>
            <button type="submit" disabled={uploadingCheckIn || !frontFile || !sideFile || !backFile || !weight} className="w-full bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-widest text-[11px] py-4 rounded-xl transition-all disabled:opacity-40 flex items-center justify-center gap-2">
              {uploadingCheckIn ? <Loader2 size={16} className="animate-spin" /> : <><CheckCircle2 size={16} />{uiText(' Enviar Expediente a mi Coach', locale)}</>}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
