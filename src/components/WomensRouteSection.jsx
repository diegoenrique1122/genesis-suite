// F6.2 · «Mi ruta» (Women's Performance): objetivo, bloque, semana y actividad de hoy desde las versiones vigentes;
// «Seguir el plan» no cambia nada; «Pedir adaptación» envía tema + resumen opcional por la cola del coach (F4) con un
// identificador de envío estable para que un reintento no duplique; permiso, solicitud y declaración clínica separados.
// Nada de esta pantalla modifica cargas, series, calorías, macros ni suplementos, ni infiere ovulación, fertilidad u hormonas.
import { useEffect, useMemo, useState } from 'react';
import { Compass, ShieldAlert } from 'lucide-react';
import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { GenesisSurface } from './ui/GenesisUi';
import { womensPerformanceRequest, WOMENS_FOCUS } from '../services/womensPerformanceService';
import { GOAL_LABELS } from '../utils/goalContract.js';
import { programFocusLabel, programPlanLabel } from '../utils/programActivationText.js';
import { formatLocalDate } from '../utils/trainingExecutionReport.js';
import { CLINICAL_FIELDS, clinicalArgs, clinicalChoice, newClientRequestId, womensRouteView } from '../utils/womensRoute.js';
import { recordPilotMetric } from '../services/pilotMetricsService.js';

const inputClass = 'mt-1 block w-full rounded-xl border genesis-brand-border bg-[var(--genesis-surface)] p-3 text-white';
const buttonClass = 'rounded-xl genesis-brand-button px-4 py-2.5 font-semibold disabled:opacity-50';
const secondaryClass = 'rounded-xl border genesis-brand-border px-4 py-2.5 text-sm font-semibold genesis-brand-text disabled:opacity-50';
const CLINICAL_LABELS = {
  pregnancy: 'Embarazo',
  postpartum: 'Posparto',
  otherCondition: 'Otra condición en seguimiento profesional',
  unexpectedAbsence: 'Ausencia inesperada del período',
};
const deviceZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
};

function Fact({ label, value }) {
  const { locale } = useLocale();
  return (
    <div className="rounded-xl genesis-brand-tint p-3">
      <span className="block text-xs text-neutral-300">{label}</span>
      <strong className="text-white">{value ?? uiText('Sin informar', locale)}</strong>
    </div>
  );
}

export default function WomensRouteSection({ data, refresh }) {
  const { locale } = useLocale();
  const lang = locale === 'en' ? 'en' : 'es';
  const [route, setRoute] = useState(null);
  const [routeFailed, setRouteFailed] = useState(false);
  const [mode, setMode] = useState(null);
  const [focus, setFocus] = useState('TRAINING');
  const [includeSummary, setIncludeSummary] = useState(false);
  const [clientRequestId, setClientRequestId] = useState(null);
  const [grantSummary, setGrantSummary] = useState(false);
  const [clinical, setClinical] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    womensPerformanceRequest('route', { p_device_zone: deviceZone() })
      .then((value) => { if (active) { setRoute(value); setRouteFailed(false); } })
      .catch(() => { if (active) setRouteFailed(true); });
    return () => { active = false; };
  }, [revision]);

  const view = useMemo(() => womensRouteView(route), [route]);
  const share = data?.share ?? null;
  const permission = data?.permission ?? null;
  const eliteCoach = data?.eliteCoach === true;
  const professionalReview = data?.guard?.professionalReview === true || view.professionalReview;
  const clinicalForm = clinical ?? Object.fromEntries(CLINICAL_FIELDS.map((field) => [field, clinicalChoice(data?.clinical?.[field])]));

  async function run(operation, args, success, after) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await womensPerformanceRequest(operation, args);
      after?.(result);
      setMessage({ text: success(result) });
      refresh();
      setRevision((value) => value + 1);
    } catch (error) {
      if (error?.code === '42501') recordPilotMetric('PERMISSION_ERROR', { code: 'WOMENS_PERFORMANCE' });
      setMessage({ error: true, text: 'No se pudo guardar el cambio. Revisa tu conexión e inténtalo de nuevo.' });
    } finally {
      setBusy(false);
    }
  }

  const openAdaptation = () => {
    setMode('ADAPT');
    setMessage(null);
    setClientRequestId((current) => current ?? newClientRequestId());
  };
  const submitAdaptation = (event) => {
    event.preventDefault();
    const requestId = clientRequestId ?? newClientRequestId();
    setClientRequestId(requestId);
    void run('share', { p_focus: focus, p_share_summary: includeSummary, p_client_request_id: requestId },
      (result) => (result?.deduplicated ? 'Tu solicitud ya estaba enviada. No se creó otra.' : 'Solicitud de adaptación enviada a tu coach.'),
      () => { setClientRequestId(null); setMode(null); });
  };

  const block = view.block;
  const weekText = view.week ? (view.weeks ? `${view.week} / ${view.weeks}` : String(view.week)) : null;
  const nutrition = view.today?.nutrition;
  const nutritionText = nutrition?.state === 'PLANNED'
    ? [nutrition.versionNumber ? `${uiText('Versión', locale)} ${nutrition.versionNumber}` : null, nutrition.versionTitle,
      nutrition.meals !== null ? `${nutrition.meals} ${uiText('comidas', locale)}` : null].filter(Boolean).join(' · ')
    : nutrition?.state === 'NO_PLAN' ? uiText('Sin plan nutricional vigente hoy', locale) : null;
  const dayTypeText = view.today?.dayType === 'TRAINING' ? uiText('Día de entrenamiento', locale)
    : view.today?.dayType === 'REST' ? uiText('Día de descanso', locale) : null;

  return (
    <GenesisSurface className="space-y-4 p-5 sm:p-6" aria-labelledby="womens-route-title">
      <div className="flex gap-3">
        <Compass size={23} className="mt-1 genesis-brand-text" aria-hidden="true" />
        <div>
          <h2 id="womens-route-title" className="text-lg font-bold text-white">{uiText('Mi ruta', locale)}</h2>
          <p className="text-sm text-neutral-300">{uiText('Tu objetivo, tu bloque y tu actividad de hoy según las versiones vigentes. Lo que no está registrado aparece como sin informar.', locale)}</p>
        </div>
      </div>

      {professionalReview && (
        <div role="note" className="flex gap-3 rounded-xl border border-amber-300/40 bg-amber-200/10 p-3 text-sm text-amber-50">
          <ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>{uiText('Revisión profesional recomendada. Por lo que declaraste, no se sugerirá aumentar el déficit ni la exigencia, y tu plan no cambia automáticamente. Consulta con un profesional de salud.', locale)}</p>
        </div>
      )}

      {routeFailed && <p role="alert" className="text-sm text-rose-200">{uiText('No se pudo cargar tu ruta. ', locale)}<button type="button" className="underline" onClick={() => setRevision((value) => value + 1)}>{uiText('Reintentar', locale)}</button></p>}
      {!route && !routeFailed && <p role="status" className="text-sm text-neutral-300">{uiText('Cargando tu ruta…', locale)}</p>}
      {view.available && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label={uiText('Objetivo', locale)} value={view.goal ? GOAL_LABELS[view.goal][lang] : null} />
          <Fact label={uiText('Bloque', locale)} value={block ? [programPlanLabel(block.packageTier, locale), programFocusLabel(block.serviceFocus, locale)].filter(Boolean).join(' · ') || null : null} />
          <Fact label={uiText('Semana', locale)} value={weekText} />
          <Fact label={uiText('Hoy', locale)} value={view.localDate ? formatLocalDate(view.localDate, lang) : null} />
          <Fact label={uiText('Tipo de día', locale)} value={dayTypeText} />
          <Fact label={uiText('Nutrición de hoy', locale)} value={nutritionText || null} />
          <Fact label={uiText('Sesiones registradas hoy', locale)} value={view.today?.trainingSessions ?? null} />
          <Fact label={uiText('Energía y recuperación de hoy', locale)} value={view.today && (view.today.energy || view.today.recovery)
            ? `${view.today.energy ?? '—'}/5 · ${view.today.recovery ?? '—'}/5` : null} />
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="button" className={secondaryClass} disabled={busy}
          onClick={() => { setMode(null); setMessage({ text: 'Sigues con tu plan aprobado. No se cambió nada.' }); }}>
          {uiText('Seguir el plan', locale)}
        </button>
        <button type="button" className={buttonClass} disabled={busy || !eliteCoach || mode === 'ADAPT'} onClick={openAdaptation}>
          {uiText('Pedir adaptación', locale)}
        </button>
      </div>
      {!eliteCoach && <p className="text-sm text-neutral-300">{uiText('Pedir adaptación requiere un coach asignado con plan Élite.', locale)}</p>}

      {mode === 'ADAPT' && eliteCoach && (
        <form className="space-y-3 rounded-xl border genesis-brand-border p-4" onSubmit={submitAdaptation}>
          <label className="block text-sm text-neutral-200">{uiText('Tema', locale)}
            <select className={inputClass} value={focus} onChange={(event) => setFocus(event.target.value)}>
              {Object.entries(WOMENS_FOCUS).map(([value, label]) => <option key={value} value={value}>{uiText(label, locale)}</option>)}
            </select>
          </label>
          <label className="flex items-start gap-2 text-sm text-neutral-200">
            <input type="checkbox" className="mt-1" checked={includeSummary} onChange={(event) => setIncludeSummary(event.target.checked)} />
            {uiText('Incluir un resumen de tendencias (promedios de energía y recuperación). Tu coach no verá fechas ni registros diarios.', locale)}
          </label>
          <p className="text-xs text-neutral-400">{uiText('Tu coach recibe la solicitud en su cola de seguimiento y decide. Nada cambia en tu plan hasta que tu coach lo apruebe.', locale)}</p>
          <div className="flex flex-wrap gap-3">
            <button type="submit" className={buttonClass} disabled={busy}>{uiText('Enviar solicitud', locale)}</button>
            <button type="button" className={secondaryClass} disabled={busy} onClick={() => { setMode(null); setClientRequestId(null); }}>{uiText('Cancelar', locale)}</button>
          </div>
        </form>
      )}

      {share && (
        <div className="space-y-2 rounded-xl border genesis-brand-border p-4 text-sm">
          <p className="text-neutral-200">{uiText('Solicitud activa: ', locale)}<strong>{uiText(WOMENS_FOCUS[share.focus], locale)}</strong>
            {share.shareSummary ? uiText(' · con resumen de tendencias', locale) : uiText(' · sin resumen', locale)}</p>
          {share.response && <p className="break-words rounded-xl genesis-brand-tint p-3 text-white">{share.response}</p>}
          <button type="button" className={secondaryClass} disabled={busy}
            onClick={() => run('withdraw', { p_request: share.requestId }, () => 'Solicitud retirada. Tu permiso se mantiene.')}>
            {uiText('Retirar solicitud', locale)}
          </button>
        </div>
      )}

      <div className="space-y-3 rounded-xl border genesis-brand-border p-4 text-sm">
        <h3 className="font-bold text-white">{uiText('Permiso de tu coach Élite', locale)}</h3>
        <p className="text-neutral-300">{uiText('El permiso deja que tu coach Élite vea tus solicitudes de adaptación y, si lo autorizas, el resumen de tendencias. Tu registro diario sigue siendo privado. Si cambias de coach o de plan, el permiso se retira solo.', locale)}</p>
        {permission ? (
          <>
            <p className="text-neutral-200">{uiText('Permiso concedido', locale)}{permission.shareSummary ? uiText(' · con resumen de tendencias', locale) : uiText(' · sin resumen', locale)}</p>
            <button type="button" className={secondaryClass} disabled={busy}
              onClick={() => run('permission', { p_grant: false, p_share_summary: false }, () => 'Permiso retirado. Tu coach ya no ve tus solicitudes.')}>
              {uiText('Retirar permiso', locale)}
            </button>
          </>
        ) : eliteCoach ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-start gap-2 text-neutral-200">
              <input type="checkbox" className="mt-1" checked={grantSummary} onChange={(event) => setGrantSummary(event.target.checked)} />
              {uiText('Permitir también el resumen de tendencias', locale)}
            </label>
            <button type="button" className={buttonClass} disabled={busy}
              onClick={() => run('permission', { p_grant: true, p_share_summary: grantSummary }, () => 'Permiso concedido.')}>
              {uiText('Conceder permiso', locale)}
            </button>
          </div>
        ) : <p className="text-neutral-400">{uiText('Sin permiso: no tienes un coach Élite asignado.', locale)}</p>}
      </div>

      <form className="space-y-3 rounded-xl border genesis-brand-border p-4 text-sm"
        onSubmit={(event) => { event.preventDefault(); void run('clinical', clinicalArgs(clinicalForm), () => 'Declaración guardada.', () => setClinical(null)); }}>
        <h3 className="font-bold text-white">{uiText('Situaciones que requieren revisión profesional', locale)}</h3>
        <p className="text-neutral-300">{uiText('Opcional y privado. «Sin indicar» no se interpreta como «no». No se infiere ovulación, fertilidad ni hormonas, y la falta de registros no se interpreta como ausencia del período.', locale)}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {CLINICAL_FIELDS.map((field) => (
            <label key={field} className="text-neutral-200">{uiText(CLINICAL_LABELS[field], locale)}
              <select className={inputClass} value={clinicalForm[field]} onChange={(event) => setClinical({ ...clinicalForm, [field]: event.target.value })}>
                <option value="">{uiText('Sin indicar', locale)}</option>
                <option value="YES">{uiText('Sí', locale)}</option>
                <option value="NO">{uiText('No', locale)}</option>
              </select>
            </label>
          ))}
        </div>
        <button type="submit" className={buttonClass} disabled={busy || clinical === null}>{uiText('Guardar declaración', locale)}</button>
      </form>

      {message && <p role={message.error ? 'alert' : 'status'} className={message.error ? 'text-rose-200' : 'genesis-brand-text'}>{uiText(message.text, locale)}</p>}
    </GenesisSurface>
  );
}
