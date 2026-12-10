import { drawPdfBrandFooter } from './pdfBrandFooter.js';

const HEAD = ['Día', 'Comida', 'Alimentos Sugeridos', 'Gr. Báscula', 'Aporte Macros', 'Justificación Clínica'];

export const hasLegacyCalendar = (customMacros) =>
  Array.isArray(customMacros?.weekly_calendar) && customMacros.weekly_calendar.length > 0;

const safeName = (name) => String(name || 'atleta').trim().replace(/\s+/g, '_');
export const historicFileName = (name, ext) => `Historico_calendario_heredado_${safeName(name)}.${ext}`;

export async function exportHistoricPdf(calendar, athleteName, { brandInstagram = null } = {}) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF('landscape');
  doc.setFillColor(10, 10, 10);
  doc.rect(0, 0, 300, 30, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFontSize(16);
  doc.text('CALENDARIO NUTRICIONAL HEREDADO (HISTÓRICO)', 14, 16);
  doc.setFontSize(9);
  doc.text('Datos anteriores al plan versionado. No es el plan vigente del atleta.', 14, 24);
  autoTable(doc, {
    startY: 40,
    head: [HEAD],
    body: calendar.map((r) => [r.day, r.meal, r.food, r.scale, r.macros, r.reason]),
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: [20, 20, 20], textColor: [245, 158, 11] },
  });
  drawPdfBrandFooter(doc, { instagram: brandInstagram });
  doc.save(historicFileName(athleteName, 'pdf'));
}

export async function exportHistoricXlsx(calendar, athleteName) {
  const XLSX = await import('xlsx');
  const rows = calendar.map((r) => ({ 'Día': r.day, 'Comida': r.meal, 'Alimentos Recomendados': r.food, 'Gramaje en Báscula': r.scale, 'Aporte Real (Macros)': r.macros, 'Propósito Clínico': r.reason }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 10 }, { wch: 10 }, { wch: 35 }, { wch: 25 }, { wch: 20 }, { wch: 40 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Histórico heredado');
  XLSX.writeFile(wb, historicFileName(athleteName, 'xlsx'));
}
