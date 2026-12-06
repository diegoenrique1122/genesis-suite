// F6.3 · Métricas del piloto (solo Super Admin): agregados por periodo, «Sin datos» cuando no hay muestras ni denominador,
// uso observado con fecha y proyección lineal rotulada. Exporta CSV de agregados (sin identificadores ni textos privados).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext';
import { supabase } from '../supabaseClient';
import { formatBytes, pilotMetricRows, pilotMetricsCsv } from '../utils/pilotMetrics.js';

const isoDay = (date) => date.toISOString().slice(0, 10);
const defaultRange = () => {
  const to = new Date();
  const from = new Date(to.getTime() - 29 * 86400000);
  return { from: isoDay(from), to: isoDay(to) };
};

export default function PilotMetricsPanel() {
  const { locale } = useLocale();
  const [range, setRange] = useState(defaultRange);
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');

  const load = useCallback(async () => {
    setStatus('loading');
    const { data: result, error } = await supabase.rpc('genesis_pilot_metrics', { p_from: range.from, p_to: range.to });
    if (error) { setStatus('error'); return; }
    setData(result);
    setStatus('ready');
  }, [range]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; };
  }, [load]);

  const rows = useMemo(() => pilotMetricRows(data), [data]);
  const groups = useMemo(() => [...new Set(rows.map((row) => row.group))], [rows]);
  const format = (row) => {
    if (row.value === null) return uiText('Sin datos', locale);
    if (row.unit === 'bytes') return formatBytes(row.value, locale);
    const value = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-ES', { maximumFractionDigits: 1 }).format(row.value);
    return row.unit ? `${value} ${row.unit}` : value;
  };
  const exportCsv = () => {
    const blob = new Blob([pilotMetricsCsv(data, rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `genesis-pilot-metrics-${range.from}-${range.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-5 rounded-2xl border border-neutral-800 bg-[#111] p-5" data-testid="pilot-metrics">
      <div>
        <h2 className="text-xl font-black text-white">{uiText('Métricas del piloto', locale)}</h2>
        <p className="mt-1 text-sm text-neutral-400">{uiText('Agregados sin identificadores, diarios, fotos ni textos privados. Sin muestras o sin denominador se muestra «Sin datos».', locale)}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-neutral-300">{uiText('Desde', locale)}
          <input type="date" className="mt-1 block rounded-xl border border-neutral-700 bg-black p-2 text-white" value={range.from} max={range.to}
            onChange={(event) => event.target.value && setRange((current) => ({ ...current, from: event.target.value }))} />
        </label>
        <label className="text-xs text-neutral-300">{uiText('Hasta', locale)}
          <input type="date" className="mt-1 block rounded-xl border border-neutral-700 bg-black p-2 text-white" value={range.to} min={range.from}
            onChange={(event) => event.target.value && setRange((current) => ({ ...current, to: event.target.value }))} />
        </label>
        <button type="button" onClick={() => void load()} disabled={status === 'loading'} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-neutral-700 px-3 text-xs font-bold text-white disabled:opacity-50">
          {status === 'loading' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}{uiText('Actualizar', locale)}
        </button>
        <button type="button" onClick={exportCsv} disabled={!data || status !== 'ready'} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-3 text-xs font-bold text-black disabled:opacity-50">
          <Download size={14} aria-hidden="true" />{uiText('Exportar CSV', locale)}
        </button>
      </div>
      {status === 'error' && <p role="alert" className="text-sm text-red-300">{uiText('No se pudieron cargar las métricas.', locale)}</p>}
      {data?.measuredAt && <p className="text-xs text-neutral-500">{uiText('Medido el ', locale)}{new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.measuredAt))}</p>}
      {groups.map((group) => (
        <div key={group} className="rounded-xl border border-neutral-800 p-4">
          <h3 className="text-sm font-bold text-white">{uiText(group, locale)}</h3>
          <dl className="mt-2 grid gap-2 sm:grid-cols-2">
            {rows.filter((row) => row.group === group).map((row) => (
              <div key={row.id} className="rounded-lg bg-black/40 p-3" data-metric={row.id}>
                <dt className="text-xs text-neutral-400">{group === 'Errores de permiso' && row.value !== null ? row.label : uiText(row.label, locale)}</dt>
                <dd className="mt-1 text-lg font-black text-white">{format(row)}</dd>
                {row.n !== null && row.n !== undefined && <dd className="text-[11px] text-neutral-500">{uiText('n = ', locale)}{row.n}</dd>}
                {row.note && <dd className="mt-1 text-[11px] text-neutral-500">{uiText(row.note, locale)}</dd>}
              </div>
            ))}
          </dl>
        </div>
      ))}
      {data && <p className="text-[11px] text-neutral-500">{uiText('Tiempo transcurrido y activo de preparación: sin una comparación con el método anterior no se afirma ningún ahorro.', locale)}</p>}
    </section>
  );
}
