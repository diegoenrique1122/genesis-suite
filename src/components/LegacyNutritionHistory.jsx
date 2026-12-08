import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { exportHistoricPdf, exportHistoricXlsx } from '../utils/legacyNutritionExport';

// Calendario nutricional anterior al plan versionado, en modo histórico: solo lectura y claramente separado del plan
// vigente. No escribe nada.
export default function LegacyNutritionHistory({ calendar, athleteName, audience, brandInstagram = null }) {
  const { locale } = useLocale();
  if (!Array.isArray(calendar) || calendar.length === 0) return null;
  return (
    <details data-testid="legacy-history" className="rounded-3xl border border-neutral-700 bg-black/40 p-4">
      <summary className="cursor-pointer select-none text-xs font-black uppercase tracking-widest text-neutral-300">{uiText("Histórico heredado · solo lectura", locale)}</summary>
      <div className="mt-3 space-y-3">
        <p role="note" className="text-xs leading-relaxed text-neutral-400">
          {audience === 'coach'
            ? uiText("Calendario guardado antes de que este atleta pasara al plan versionado. No es su plan vigente y ya no se edita aquí. Puedes exportarlo como registro.", locale)
            : uiText("Calendario guardado antes de pasar al plan de tu coach. No es tu plan vigente; el plan vigente es el que aparece arriba. Puedes exportarlo como registro.", locale)}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => exportHistoricPdf(calendar, athleteName, { brandInstagram })} className="flex min-h-[40px] items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-red-400 hover:bg-red-500 hover:text-white">
            <FileText size={14} />{uiText(" Exportar histórico (PDF)", locale)}</button>
          <button type="button" onClick={() => exportHistoricXlsx(calendar, athleteName)} className="flex min-h-[40px] items-center gap-2 rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-green-400 hover:bg-green-500 hover:text-white">
            <FileSpreadsheet size={14} />{uiText(" Exportar histórico (Excel)", locale)}</button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-neutral-800">
          <table className="w-full min-w-[640px] text-left font-mono text-[10px]">
            <thead className="bg-neutral-900 uppercase tracking-widest text-neutral-400">
              <tr><th className="p-3">{uiText("Día", locale)}</th><th className="p-3">{uiText("Comida", locale)}</th><th className="p-3">{uiText("Alimentos", locale)}</th><th className="p-3">{uiText("Báscula", locale)}</th><th className="p-3">{uiText("Macros", locale)}</th></tr>
            </thead>
            <tbody className="divide-y divide-neutral-800/50">
              {calendar.map((r, i) => (
                <tr key={i}><td className="p-3 text-white">{uiText(r.day,locale)}</td><td className="p-3 text-neutral-300">{r.meal}</td><td className="p-3 text-neutral-300">{r.food}</td><td className="p-3 text-neutral-400">{r.scale}</td><td className="p-3 text-neutral-400">{r.macros}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}
