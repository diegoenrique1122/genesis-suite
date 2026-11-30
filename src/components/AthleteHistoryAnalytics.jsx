import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useEffect, useState } from 'react';
import { Download, FileDown } from 'lucide-react';
import { readAthleteMonitoring } from '../services/athleteMonitoringService';
import { analyzeTraining, summarizeNutrition } from '../utils/athleteHistoryAnalytics';
import { formatLocalDate } from '../utils/trainingExecutionReport';

const DATA_LIMIT = 90;
const DISPLAY_LIMIT = 12;

const columns = {
  nutrition: ['Fecha del registro', 'Cumplidas', 'Parciales', 'No cumplidas', 'Pendientes', 'Referencias de evidencia', 'Comidas registradas'],
  groups: ['Grupo registrado', 'Series completadas', 'Con RIR', 'RIR ≤ 2', 'Volumen externo', 'Series con volumen'],
  estimates: ['Fecha', 'Ejercicio', 'Equipo registrado', 'Serie', 'Carga original', 'Unidad original', 'Repeticiones', 'RIR', 'e1RM'],
  recovery: ['Fecha de la sesión', 'Sueño declarado (h)', 'Sueño en telemetría (h)', 'VFC (ms)', 'FC en reposo (lpm)', 'Volumen de la sesión'],
};


const display = (value,locale) => typeof value === 'number' ? new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(value) : value ?? '—';
const dated = (value) => value ? formatLocalDate(value) : null;

function HistoryTable({ headings, rows }) {
  const { locale } = useLocale();
  if (!rows.length) return <p className="mt-3 text-sm text-neutral-400">{uiText("No hay registros suficientes para este análisis.", locale)}</p>;

  return (
    <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={uiText("Tabla de resultados", locale)}>
      <table className="w-full text-left text-xs text-neutral-300">
        <thead className="border-b border-neutral-700 text-neutral-400">
          <tr>{headings.map((heading) => (
            <th key={uiText(heading, locale)} scope="col" className="p-2">{uiText(heading, locale)}</th>
          ))}</tr>
        </thead>
        <tbody>
          {rows.map(({ id, cells }) => (
            <tr key={id} className="border-b border-neutral-800">
              {cells.map((cell, index) => <td key={headings[index]} className="whitespace-nowrap p-2">{display(cell,locale)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function downloadHistory(sheets, athleteId) {
  const { utils, writeFile } = await import('xlsx');
  const book = utils.book_new();
  for (const [name, headings, rows] of sheets) {
    if (!rows.length) continue;
    const sheet = utils.aoa_to_sheet([headings, ...rows.map(({ cells }) => cells)]);
    utils.book_append_sheet(book, sheet, name);
  }
  writeFile(book, `historial-atleta-${athleteId}.xlsx`);
}

async function downloadHistoryPdf({ athleteId, unit, sessions, nutritionRows, groupRows, strengthRows, recoveryRows }) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF('landscape');
  doc.setFillColor(10, 10, 10);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(34, 211, 238);
  doc.setFontSize(16);
  doc.text('GENESIS OS · HISTORIAL Y CUMPLIMIENTO', 14, 15);
  doc.setTextColor(70, 70, 70);
  doc.setFontSize(8);
  doc.text(`Atleta ${athleteId} · Unidad ${unit} · Exportado ${new Date().toLocaleDateString()}`, 14, 21);
  let y = 32;
  const table = (title, headings, rows) => {
    doc.setTextColor(20, 20, 20); doc.setFontSize(11); doc.text(title, 14, y);
    autoTable(doc, { startY: y + 3, head: [headings], body: rows.map((row) => row.cells.map((value) => value ?? '—')), styles: { fontSize: 7 }, headStyles: { fillColor: [8, 145, 178] } });
    y = doc.lastAutoTable.finalY + 10;
    if (y > 175) { doc.addPage(); y = 18; }
  };
  table('Resumen de sesiones', ['Sesiones', 'Series completadas', 'Series omitidas', `Volumen (${unit}·rep)`], [{ cells: [sessions.length, sessions.reduce((sum, row) => sum + row.completedSets, 0), sessions.reduce((sum, row) => sum + row.skippedSets, 0), sessions.reduce((sum, row) => sum + (row.volumeKg || 0), 0)] }]);
  table('Cumplimiento nutricional registrado', columns.nutrition, nutritionRows);
  table('Distribución del estímulo', columns.groups, groupRows);
  table('Fuerza estimada', columns.estimates, strengthRows.slice(0, 30));
  table('Recuperación', columns.recovery, recoveryRows);
  doc.save(`historial-atleta-${athleteId}.pdf`);
}

export default function AthleteHistoryAnalytics({
  athleteId, userId, reports, sessions, weights, weightsFailed, unit, measurement, trainingStatus,
}) {
  const { locale } = useLocale();
  const [monitoring, setMonitoring] = useState(null);
  const [revision, setRevision] = useState(0);
  const [exportFailed, setExportFailed] = useState(false);

  useEffect(() => {
    if (!athleteId || !userId) return;
    let active = true;
    readAthleteMonitoring({ athleteId, userId, limit: DATA_LIMIT })
      .then(({ manual, wearable }) => {
        if (active) setMonitoring({
          manual: manual.error ? null : manual.data || [],
          wearable: wearable.error ? null : wearable.data || [],
        });
      })
      .catch(() => { if (active) setMonitoring({ manual: null, wearable: null }); });
    return () => { active = false; };
  }, [athleteId, userId, revision]);

  const nutrition = summarizeNutrition(monitoring?.manual ?? []);
  const { groups, patterns, estimates, recovered } = analyzeTraining(reports, sessions, monitoring?.manual ?? [], monitoring?.wearable ?? []);
  const nutritionRows = nutrition.map((row) => ({
    id: row.date, cells: [row.date, row.yes, row.partial, row.no, row.pending, row.evidence, row.slots],
  }));
  const distributionRows = (items) => items.map((row) => ({
    id: row.group, cells: [row.group, row.completed, row.withRir, row.lowRir, row.volumeSets ? measurement(row.volumeKg) : null, row.volumeSets],
  }));
  const groupRows = distributionRows(groups);
  const patternRows = distributionRows(patterns);
  const strengthRows = estimates.map((row) => ({
    id: row.sessionId + ':' + row.exerciseIndex,
    cells: [row.date, row.exercise, row.equipment || null, row.setNumber, row.weight, row.weightUnit, row.reps, row.rir, measurement(row.e1rmKg)],
  }));
  const recoveryRows = recovered.map((row) => ({
    id: row.sessionId,
    cells: [row.date, row.manualSleep, row.wearableSleep, row.hrv, row.rhr, row.volumeKg === null ? null : measurement(row.volumeKg)],
  }));

  const monitoringFailed = monitoring?.manual === null || monitoring?.wearable === null;
  const exportReady = Boolean(monitoring && !monitoringFailed && !weightsFailed && trainingStatus === 'ready'
    && (reports.length || nutritionRows.length || weights.length));
  const headings = {
    ...columns,
    groups: columns.groups.map((label) => label === 'Volumen externo' ? `Volumen externo (${unit}·rep)` : label),
    estimates: columns.estimates.map((label) => label === 'e1RM' ? `e1RM (${unit})` : label),
    recovery: columns.recovery.map((label) => label === 'Volumen de la sesión' ? `Volumen de la sesión (${unit}·rep)` : label),
  };

  async function exportWorkbook() {
    setExportFailed(false);
    try {
      await downloadHistory([
        ['Alcance', ['Concepto', 'Detalle'], [
          { cells: ['Entrenamiento', 'Sesiones recientes del entrenador asignado, con sus programas anteriores.'] },
          { cells: ['Nutrición', 'Auto-reporte manual por fecha. La referencia de foto no acredita disponibilidad, ingesta ni hora de la comida.'] },
          { cells: ['Recuperación', 'Coincidencia por fecha. Fuentes separadas y sin inferencia causal.'] },
          { cells: ['Fuerza', 'Epley por sesión. Series de 2 a 10 repeticiones, RIR 0–2 y carga positiva.'] },
        ]],
        ['Sesiones', ['Fecha', 'Rutina', 'Series completadas', 'Omisiones registradas', `Volumen (${unit}·rep)`, 'Series con volumen'], sessions.map((row, index) => ({
          cells: [reports[index].localDate, reports[index].routineTitle, row.completedSets, row.skippedSets, row.volumeSets ? measurement(row.volumeKg) : null, row.volumeSets],
        }))],
        ['Series', ['Fecha', 'Rutina', 'Ejercicio prescrito', 'Ejercicio ejecutado si hubo sustitución', 'Serie', 'Estado', 'Carga', 'Unidad', 'Repeticiones', 'RIR'],
          reports.flatMap((report) => report.exercises.flatMap((exercise) => exercise.sets
            .filter((set) => set.state !== 'UNRECORDED' || set.ambiguous)
            .map((set) => ({ cells: [report.localDate, report.routineTitle, exercise.name, exercise.executedName, set.setNumber,
              set.ambiguous ? 'AMBIGUA' : set.state, set.weight.value, report.weightUnit, set.reps.value, set.rir.value] }))))],
        ['Peso', ['Fecha del control', `Peso (${unit})`], weights.map((row) => ({ cells: [row.created_at, measurement(Number(row.weight_recorded))] }))],
        ['Nutricion', headings.nutrition, nutritionRows],
        ['Estimulos', headings.groups, groupRows],
        ['Patrones', ['Patrón registrado', ...headings.groups.slice(1)], patternRows],
        ['Fuerza estimada', headings.estimates, strengthRows],
        ['Recuperacion', headings.recovery, recoveryRows],
      ], athleteId);
    } catch {
      setExportFailed(true);
    }
  }

  async function exportPdf() {
    setExportFailed(false);
    try {
      await downloadHistoryPdf({ athleteId, unit, sessions, nutritionRows, groupRows, strengthRows, recoveryRows });
    } catch {
      setExportFailed(true);
    }
  }

  const sections = [
    ['groups', 'Distribución del estímulo', 'Grupos de la rutina guardada. Las sustituciones y los ejercicios sin grupo quedan sin clasificar. RIR ≤ 2 cuenta solo los registros con RIR disponible.', groupRows],
    ['patterns', 'Distribución por patrón', 'Conserva el patrón registrado en la rutina guardada. Esta vista agrupa las mismas series por otra dimensión.', patternRows],
    ['estimates', 'Fuerza estimada por sesión', 'Epley con 2 a 10 repeticiones y RIR de 0 a 2. Se excluyen sustituciones. Si falta el equipo, compara únicamente cuando confirmes que la variante y el equipo coinciden.', strengthRows],
    ['nutrition', 'Nutrición y evidencia registrada', 'Compara estas fechas con los pesajes de arriba. La evidencia cuenta referencias guardadas, no fotografías verificadas. El registro actual no distingue la hora de captura, recepción o consumo de cada comida.', nutritionRows],
    ['recovery', 'Entrenamiento y recuperación', 'Empareja por fecha el volumen con el sueño declarado y la telemetría de sueño, VFC y FC en reposo. La coincidencia de fechas no indica causa. El historial actual no incluye una medida de estrés.', recoveryRows],
  ];

  return (
    <section className="my-6 space-y-3" aria-label={uiText("Análisis longitudinales", locale)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-sm font-bold text-white">{uiText("Historial y cumplimiento", locale)}</h3><p className="mt-1 text-xs text-neutral-400">{uiText('Lectura longitudinal para decidir el siguiente ajuste; no sustituye una evaluación clínica.', locale)}</p></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!exportReady} onClick={exportPdf}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-neutral-600 px-3 text-xs font-bold text-neutral-100 disabled:opacity-45">
            <FileDown size={15} aria-hidden="true" />{uiText(' Descargar PDF', locale)}</button>
          <button type="button" disabled={!exportReady} onClick={exportWorkbook}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-cyan-700 px-3 text-xs font-bold text-cyan-200 disabled:opacity-45">
            <Download size={15} aria-hidden="true" />{uiText(" Exportar Excel", locale)}</button>
        </div>
      </div>
      <p className="text-xs text-neutral-400">{uiText("Hasta ", locale)}{DATA_LIMIT}{uiText(" registros diarios por fuente, además de las sesiones y pesajes cargados.", locale)}</p>
      {exportFailed && <p role="alert" className="text-sm text-red-300">{uiText("No se pudo generar el Excel. Intenta exportar de nuevo.", locale)}</p>}
      {!monitoring && <p role="status" className="text-xs text-neutral-400">{uiText("Cargando registros diarios…", locale)}</p>}
      {monitoringFailed && (
        <p role="alert" className="text-sm text-red-300">{uiText("No se pudieron cargar todas las fuentes.", locale)}{' '}
          <button type="button" className="underline" onClick={() => { setMonitoring(null); setRevision((current) => current + 1); }}>{uiText("Reintentar", locale)}</button>
        </p>
      )}
      {sections.map(([key, title, description, rows]) => (
        <details key={key} className="rounded-xl border border-neutral-800 p-4">
          <summary className="cursor-pointer text-sm font-bold text-white">{uiText(title, locale)}</summary>
          <p className="mt-2 text-xs text-neutral-400">{uiText(description, locale)}</p>
          <HistoryTable headings={key === 'patterns' ? ['Patrón registrado', ...headings.groups.slice(1)] : headings[key]} rows={rows.slice(0, DISPLAY_LIMIT).map((row) => ({
            ...row, cells: ['estimates', 'nutrition', 'recovery'].includes(key) ? [dated(row.cells[0]), ...row.cells.slice(1)] : row.cells,
          }))} />
          {rows.length > DISPLAY_LIMIT && <p className="mt-2 text-xs text-neutral-400">{uiText("Se muestran ", locale)}{DISPLAY_LIMIT}{uiText(" de ", locale)}{rows.length}{uiText(" filas. El Excel incluye todas las filas cargadas.", locale)}</p>}
        </details>
      ))}
    </section>
  );
}
