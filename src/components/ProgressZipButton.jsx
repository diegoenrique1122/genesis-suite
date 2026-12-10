// F6.4 · Descarga opcional del ZIP verificado de fotos de evaluación corporal (alta y progreso; nunca comidas).
import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext';
import { buildProgressZip } from '../services/progressZipService.js';

export default function ProgressZipButton({ photoSets, fileLabel = 'atleta' }) {
  const { locale } = useLocale();
  const [state, setState] = useState({ status: 'idle' });
  if (!photoSets?.length) return null;

  const download = async () => {
    setState({ status: 'working' });
    try {
      const { zip, included, missing } = await buildProgressZip({ photoSets });
      const url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `genesis-progreso-${fileLabel}-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setState({ status: 'done', included, missing });
    } catch {
      setState({ status: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-1" data-testid="progress-zip">
      <button type="button" onClick={download} disabled={state.status === 'working'}
        className="inline-flex min-h-10 w-fit items-center gap-2 rounded-xl border border-neutral-700 px-3 text-[11px] font-bold text-white hover:border-neutral-500 disabled:opacity-50">
        {state.status === 'working' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
        {uiText('Descargar ZIP verificado', locale)}
      </button>
      {state.status === 'done' && (
        <p role="status" className="text-[11px] text-neutral-400">
          {uiText('ZIP verificado: ', locale)}{state.included}{uiText(' fotos', locale)}{state.missing ? <>{' · '}{state.missing}{uiText(' no disponibles', locale)}</> : null}
        </p>
      )}
      {state.status === 'error' && <p role="alert" className="text-[11px] text-red-300">{uiText('No se pudo generar un ZIP verificado. No se descargó nada.', locale)}</p>}
      <p className="text-[10px] text-neutral-500">{uiText('Copia de alta y progreso (sin comidas). Por sí sola no autoriza ningún borrado.', locale)}</p>
    </div>
  );
}
