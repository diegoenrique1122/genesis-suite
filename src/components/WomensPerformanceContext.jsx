import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HeartPulse } from 'lucide-react';
import { canUseHormonal } from '../core/entitlements/appEligibility';
import { useWomensPerformance, womensPerformanceRequest, WOMENS_FOCUS, WOMENS_PERFORMANCE_PATH } from '../services/womensPerformanceService';

export function WomensPerformanceContext({ athlete, focus }) {
  const enabled = canUseHormonal({ role: 'ATHLETE', mode: 'ATHLETE', plan: athlete?.b2c_plan, gender: athlete?.gender });
  const { data } = useWomensPerformance({ enabled });
  if (!data?.available) return null;

  const share = data.share?.focus === focus ? data.share : null;
  return (
    <aside className="rounded-2xl border border-violet-500/30 bg-violet-950/25 p-4 text-sm">
      <Link to={WOMENS_PERFORMANCE_PATH} className="inline-flex items-center gap-2 font-semibold text-violet-200 hover:underline">
        <HeartPulse size={16} aria-hidden="true" /> Women’s Performance
      </Link>
      {share?.response ? <p className="mt-2 break-words text-neutral-200">Respuesta de tu entrenador: {share.response}</p>
        : share ? <p className="mt-2 text-neutral-300">Consulta enviada a tu entrenador.</p>
        : <p className="mt-2 text-neutral-300">Consulta tu registro privado y relaciona cómo te sentiste con esta actividad.</p>}
    </aside>
  );
}

export function WomensPerformanceCoach({ athleteId }) {
  const { data, loading, refresh } = useWomensPerformance({ enabled: Boolean(athleteId), athleteId });
  const [reply, setReply] = useState({ requestId: null, text: '' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const share = data?.share;
  if (loading || !share) return null;
  const replyText = reply.requestId === share.requestId ? reply.text : '';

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
      <h2 className="font-bold">Women’s Performance</h2>
      <p className="mt-2 text-sm text-neutral-300">La atleta compartió una consulta sobre {WOMENS_FOCUS[share.focus].toLowerCase()}.</p>
      {share.response && <p className="mt-2 break-words text-sm">Respuesta enviada: {share.response}</p>}
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <label className="block text-sm">
          {share.response ? 'Actualizar respuesta' : 'Responder a la atleta'}
          <textarea value={replyText} maxLength={500}
            onChange={(event) => setReply({ requestId: share.requestId, text: event.target.value })}
            className="mt-2 block w-full rounded-lg border border-violet-500/30 bg-black/30 p-3" required />
        </label>
        <p className="text-xs text-neutral-300">La respuesta aparece en la app correspondiente y queda como conversación. Los ajustes del programa se gestionan desde la ficha del atleta.</p>
        {failed && <p role="alert" className="text-sm text-rose-200">No se pudo enviar la respuesta. Es posible que la atleta haya retirado el acceso.</p>}
        <button type="submit" disabled={busy || !replyText.trim()} className="rounded-lg bg-violet-200 px-4 py-2 text-sm font-bold text-violet-950 disabled:opacity-50">
          Enviar respuesta
        </button>
      </form>
    </section>
  );
}
