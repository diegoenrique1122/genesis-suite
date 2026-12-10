// F7.2b · Pie de marca en los reportes PDF del atleta. Solo dibuja si el usuario de Instagram es válido (la pantalla que exporta
// decide con `brandInstagramFor`: marca Élite del coach autorizado). Se dibuja al final, sobre las páginas ya generadas y dentro
// del margen inferior: no añade páginas ni mueve el contenido del informe.
import { instagramProfileUrl, normalizeInstagramHandle } from './instagramHandle.js';

export const PDF_FOOTER_OFFSET_MM = 5;

export function drawPdfBrandFooter(doc, { instagram = null } = {}) {
  const handle = normalizeInstagramHandle(instagram);
  if (!handle.ok || !handle.value) return false;
  const url = instagramProfileUrl(handle.value);
  const label = `Instagram: @${handle.value}`;
  const pages = doc.getNumberOfPages();
  const height = doc.internal.pageSize.getHeight();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(90, 90, 90);
    doc.textWithLink(label, 14, height - PDF_FOOTER_OFFSET_MM, { url });
  }
  doc.setPage(pages);
  return true;
}
