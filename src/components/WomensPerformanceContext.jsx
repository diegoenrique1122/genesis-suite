import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HeartPulse } from 'lucide-react';
import { canUseHormonal } from '../core/entitlements/appEligibility';
import { useWomensPerformance, womensPerformanceRequest, WOMENS_FOCUS, WOMENS_PERFORMANCE_PATH } from '../services/womensPerformanceService';
import { analyzeWomensPerformance } from '../utils/womensPerformanceInsights';
import { buildWomensPerformanceCoachDraft, buildWomensPerformanceGuidance } from '../utils/womensPerformanceGuidance';

export function WomensPerformanceContext({ athlete, focus }) {
  const { locale } = useLocale();
  const enabled = canUseHormonal({ role: 'ATHLETE', mode: 'ATHLETE', plan: athlete?.b2c_plan, gender: athlete?.gender });
  const { data } = useWomensPerformance({ enabled });
  if (!data?.available) return null;

  const share = data.share?.focus === focus ? data.share : null;
  const guidance = buildWomensPerformanceGuidance(analyzeWomensPerformance(data.checkins), focus,
    { professionalReview: data.guard?.professionalReview === true });
  return (
    <aside className="rounded-2xl border border-violet-500/30 bg-violet-950/25 p-4 text-sm">
      <Link to={WOMENS_PERFORMANCE_PATH} className="inline-flex items-center gap-2 font-semibold text-violet-200 hover:underline">
        <HeartPulse size={16} aria-hidden="true" />{uiText(" Women’s Performance", locale)}</Link>
      <div className="mt-3 rounded-xl border border-violet-500/20 bg-black/20 p-3">
        <p className="font-semibold text-violet-100">{uiText(guidance.title, locale)}</p>
        <p className="mt-1 text-neutral-300">{uiText(guidance.summary, locale)}</p>
        <p className="mt-2 text-xs text-neutral-400">{uiText(guidance.actions[0], locale)}</p>
        <p className="mt-2 text-xs text-neutral-400">{uiText("Orientación informativa: nunca modifica automáticamente tu plan aprobado.", locale)}</p>
      </div>
      {share?.response ? <p className="mt-2 break-words text-neutral-200">{uiText("Respuesta de tu entrenador: ", locale)}{share.response}</p>
        : share ? <p className="mt-2 text-neutral-300">{uiText("Consulta enviada a tu entrenador.", locale)}</p>
        : <p className="mt-2 text-neutral-300">{uiText("Consulta tu registro privado y relaciona cómo te sentiste con esta actividad.", locale)}</p>}
    </aside>
  );
}

export function WomensPerformanceCoach({ athleteId }) {
  const { locale } = useLocale();
  const { data, loading, refresh } = useWomensPerformance({ enabled: Boolean(athleteId), athleteId });
  const [reply, setReply] = useState({ requestId: null, text: '' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const share = data?.share;
  if (loading || !share) return null;
  const replyText = reply.requestId === share.requestId ? reply.text : '';
  const professionalReview = share.professionalReview === true;
  const guidance = share.summary || professionalReview
    ? buildWomensPerformanceGuidance(share.summary ?? {}, share.focus, { professionalReview }) : null;

  function useSuggestedDraft() {
    const text = buildWomensPerformanceCoachDraft(guidance, { summaryShared: Boolean(share.summary) }).map((part) => uiText(part, locale)).join(' ').slice(0, 500);
    setReply({ requestId: share.requestId, text });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!replyText.trim() || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await womensPerformanceRequest('reply', { p_athlete: athleteId, p_request: share.requestId, p_response: replyText });
      setReply({ requestId: null, text: '' });
      refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-violet-500/30 bg-[#171222] p-5 text-white">
      <h2 className="font-bold">{uiText("Women’s Performance", locale)}</h2>
      <p className="mt-2 text-sm text-neutral-300">{uiText("La atleta compartió una consulta sobre ", locale)}{uiText(WOMENS_FOCUS[share.focus],locale).toLowerCase()}.</p>
      {professionalReview && (
        <p role="note" className="mt-3 rounded-xl border border-amber-300/40 bg-amber-200/10 p-3 text-sm text-amber-50">
          {uiText("Revisión profesional recomendada: la atleta declaró una situación que requiere criterio profesional. No propongas aumentar el déficit ni la exigencia desde esta consulta.", locale)}
        </p>
      )}
      {share.summary && (
        <div className="mt-3 grid gap-2 rounded-xl border border-violet-500/20 bg-black/20 p-3 text-sm sm:grid-cols-3">
          <p><span className="block text-xs text-neutral-400">{uiText("Energía · 28 días", locale)}</span>{share.summary.averageEnergy ?? '—'}{share.summary.averageEnergy != null ? '/5' : ''}</p>
          <p><span className="block text-xs text-neutral-400">{uiText("Recuperación · 28 días", locale)}</span>{share.summary.averageRecovery ?? '—'}{share.summary.averageRecovery != null ? '/5' : ''}</p>
          <p><span className="block text-xs text-neutral-400">{uiText("Días con síntomas", locale)}</span>{share.summary.symptomDays}/{share.summary.observedDays}</p>
          <p className="text-xs text-neutral-400 sm:col-span-3">{uiText("Resumen compartido con consentimiento. No incluye fechas ni registros diarios.", locale)}</p>
        </div>
      )}
      {guidance && (
        <div className="mt-3 rounded-xl border border-amber-300/25 bg-amber-200/10 p-3 text-sm">
          <p className="font-bold text-amber-100">{uiText(guidance.title, locale)}</p>
          <p className="mt-1 text-neutral-200">{uiText(guidance.summary, locale)}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-neutral-300">
            {guidance.actions.map((action) => <li key={action}>{uiText(action, locale)}</li>)}
          </ul>
          <button type="button" onClick={useSuggestedDraft}
            className="mt-3 rounded-lg border border-amber-200/40 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-100/10">
            {uiText("Usar como borrador editable", locale)}
          </button>
          <p className="mt-2 text-xs text-neutral-400">{uiText("La sugerencia no cambia entrenamiento, nutrición ni recuperación. El coach decide, edita y envía.", locale)}</p>
        </div>
      )}
      {share.response && <p className="mt-2 break-words text-sm">{uiText("Respuesta enviada: ", locale)}{share.response}</p>}
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <label className="block text-sm">
          {share.response ? uiText("Actualizar respuesta", locale) : uiText("Responder a la atleta", locale)}
          <textarea value={replyText} maxLength={500}
            onChange={(event) => setReply({ requestId: share.requestId, text: event.target.value })}
            className="mt-2 block w-full rounded-lg border border-violet-500/30 bg-black/30 p-3" required />
        </label>
        <p className="text-xs text-neutral-300">{uiText("La respuesta aparece en la app correspondiente y queda como conversación. Los ajustes del programa se gestionan desde la ficha del atleta.", locale)}</p>
        {failed && <p role="alert" className="text-sm text-rose-200">{uiText("No se pudo enviar la respuesta. Es posible que la atleta haya retirado el acceso.", locale)}</p>}
        <button type="submit" disabled={busy || !replyText.trim()} className="rounded-lg bg-violet-200 px-4 py-2 text-sm font-bold text-violet-950 disabled:opacity-50">{uiText("Enviar respuesta", locale)}</button>
      </form>
    </section>
  );
}
