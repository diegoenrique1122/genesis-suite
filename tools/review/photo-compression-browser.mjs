// F1 · Compresión de fotos en NAVEGADORES REALES (sin mocks de Canvas). Solo local: no habla con ningún proyecto remoto.
//   node tools/review/photo-compression-browser.mjs [--browsers chrome,msedge,webkit,firefox] [--out .lab/f1/compression]
// Sirve los módulos reales (src/utils/imageCompression.js y src/services/photoCompressionService.js) a una página de prueba
// y genera DENTRO del navegador fotos representativas (sin fotos reales de personas):
//   - comida 4032×3024 JPEG de cámara; físico 3024×4032 guardado apaisado con EXIF orientación 6 y GPS;
//   - pequeña 400×300; PNG con transparencia; JPEG forzado como alternativa; y archivos inválidos.
// Mide bytes antes/después, dimensiones, tipo real, orientación (píxel de una marca asimétrica), ausencia de EXIF/GPS en la
// salida, similitud visual (PSNR frente a una reducción sin pérdidas) y liberación de ImageBitmap, Canvas y object URLs.
// Guarda las salidas y una lámina comparativa en --out para la revisión visual. Requiere `npm i --no-save playwright-core`.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright-core';

const REPO = resolve(import.meta.dirname, '..', '..');
const ORIGIN = 'http://compression.test';
const args = process.argv.slice(2);
const argValue = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const OUT = resolve(REPO, argValue('--out', '.lab/f1/compression'));
const wanted = argValue('--browsers', 'chrome,msedge,webkit,firefox').split(',');
mkdirSync(OUT, { recursive: true });

const executables = {
  chrome: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'],
  msedge: ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'],
};

const PAGE = `<!doctype html><meta charset="utf-8"><title>compresión</title><body><script type="module" src="/harness.js"></script></body>`;

// Código que corre en la página. Usa los módulos reales de la app.
const HARNESS = String.raw`
import { preparePhotoForUpload, isPreparedPhoto, storageAttributesFor } from '/src/services/photoCompressionService.js';
import { readImageHeader, compressionErrorMessage } from '/src/utils/imageCompression.js';

// --- Contabilidad de recursos (para comprobar que se liberan)
const created = { bitmaps: [], canvases: [], urls: 0, revoked: 0 };
const nativeCreateImageBitmap = window.createImageBitmap?.bind(window);
if (nativeCreateImageBitmap) window.createImageBitmap = async (...a) => { const b = await nativeCreateImageBitmap(...a); created.bitmaps.push(b); return b; };
const nativeCreateElement = document.createElement.bind(document);
document.createElement = (tag, ...rest) => { const el = nativeCreateElement(tag, ...rest); if (String(tag).toLowerCase() === 'canvas') created.canvases.push(el); return el; };
const nativeCreateURL = URL.createObjectURL.bind(URL); const nativeRevokeURL = URL.revokeObjectURL.bind(URL);
URL.createObjectURL = (o) => { created.urls += 1; return nativeCreateURL(o); };
URL.revokeObjectURL = (u) => { created.revoked += 1; return nativeRevokeURL(u); };
const resetCounters = () => { created.bitmaps.length = 0; created.canvases.length = 0; created.urls = 0; created.revoked = 0; };
const leaks = (extraCanvases = []) => ({
  openBitmaps: created.bitmaps.filter((b) => b.width !== 0).length,
  liveCanvases: created.canvases.filter((c) => !extraCanvases.includes(c) && (c.width !== 0 || c.height !== 0)).length,
  unrevokedUrls: created.urls - created.revoked,
});

// --- Generadores de fotos sintéticas con textura de cámara (determinista)
let seed = 1234567;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
function photoCanvas(w, h, painter) {
  const c = nativeCreateElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); painter(g, w, h);
  // ruido de sensor suave (bloques de 2 px para no inflar artificialmente el tamaño)
  const img = g.getImageData(0, 0, w, h); const d = img.data;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const n = (rand() - 0.5) * 14;
    for (const [dx, dy] of [[0,0],[1,0],[0,1],[1,1]]) { const i = ((y + dy) * w + (x + dx)) * 4; if (i < d.length) { d[i] += n; d[i+1] += n; d[i+2] += n; } }
  }
  g.putImageData(img, 0, 0);
  return c;
}
// Texturas con detalle a la escala de SALIDA (1–3 px tras reducir): sin ese detalle el tamaño medido no es representativo.
const hsl = (h, s, l, a = 1) => 'hsla(' + h + ',' + s + '%,' + l + '%,' + a + ')';
function speckles(g, cx, cy, rx, ry, count, size, color) {
  for (let k = 0; k < count; k += 1) {
    const t = rand() * Math.PI * 2; const r = Math.sqrt(rand());
    g.fillStyle = color(); g.beginPath();
    g.ellipse(cx + Math.cos(t) * rx * r, cy + Math.sin(t) * ry * r, size * (0.5 + rand()), size * (0.25 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2); g.fill();
  }
}
const meal = (g, w, h) => {
  // mesa de madera: vetas finas
  g.fillStyle = '#5a3b22'; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 2600; k += 1) { const y = rand() * h; g.strokeStyle = hsl(25 + rand() * 10, 45, 18 + rand() * 22, 0.35); g.lineWidth = 1 + rand() * 6; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (rand() - 0.5) * 60, w * 0.7, y + (rand() - 0.5) * 60, w, y + (rand() - 0.5) * 40); g.stroke(); }
  // plato con sombra y borde
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(w * 0.51, h * 0.53, w * 0.37, h * 0.41, 0, 0, Math.PI * 2); g.fill();
  const plate = g.createRadialGradient(w * 0.45, h * 0.45, 50, w / 2, h / 2, w * 0.36); plate.addColorStop(0, '#fbfaf6'); plate.addColorStop(1, '#d8d4c8');
  g.fillStyle = plate; g.beginPath(); g.ellipse(w / 2, h / 2, w * 0.36, h * 0.40, 0, 0, Math.PI * 2); g.fill();
  // arroz, verduras, carne y salsa
  speckles(g, w * 0.40, h * 0.40, w * 0.12, h * 0.15, 42000, 9, () => hsl(45, 30, 82 + rand() * 14));
  speckles(g, w * 0.60, h * 0.40, w * 0.11, h * 0.14, 9000, 26, () => hsl(95 + rand() * 40, 50 + rand() * 30, 22 + rand() * 25));
  speckles(g, w * 0.50, h * 0.64, w * 0.13, h * 0.11, 16000, 14, () => hsl(15 + rand() * 15, 55, 22 + rand() * 25));
  speckles(g, w * 0.36, h * 0.63, w * 0.06, h * 0.07, 7000, 11, () => hsl(28, 80, 35 + rand() * 20, 0.8));
  // cubiertos con brillo
  g.fillStyle = '#9ea4ab'; g.fillRect(w * 0.89, h * 0.18, 70, h * 0.62); g.fillStyle = '#e8ecf0'; g.fillRect(w * 0.89 + 12, h * 0.18, 10, h * 0.62);
};
// Físico: se pinta YA rotado para guardarse apaisado con orientación 6 (girar 90° a la derecha para verlo vertical).
// Marca roja en la esquina superior izquierda de la imagen VISIBLE = esquina inferior izquierda de los píxeles guardados.
const physiqueStoredLandscape = (g, w, h) => {
  // pared con textura y zócalo
  g.fillStyle = '#b9bcc0'; g.fillRect(0, 0, w, h);
  speckles(g, w / 2, h / 2, w * 0.75, h * 0.75, 30000, 18, () => hsl(210, 6, 66 + rand() * 14, 0.35));
  g.fillStyle = '#7d6a58'; g.fillRect(w * 0.93, 0, w * 0.07, h);
  // cuerpo: torso, brazos, cabeza con sombreado y textura de piel
  const skin = (x, y, rx, ry) => {
    const grad = g.createRadialGradient(x - rx * 0.2, y - ry * 0.3, 10, x, y, Math.max(rx, ry));
    grad.addColorStop(0, '#e0a98a'); grad.addColorStop(0.7, '#c58c6b'); grad.addColorStop(1, '#8f5f45');
    g.fillStyle = grad; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
    speckles(g, x, y, rx * 0.95, ry * 0.95, Math.round(rx * ry / 18), 5, () => hsl(20, 40, 45 + rand() * 25, 0.25));
  };
  skin(w * 0.50, h * 0.50, w * 0.30, h * 0.17);
  skin(w * 0.45, h * 0.27, w * 0.24, h * 0.05); skin(w * 0.45, h * 0.73, w * 0.24, h * 0.05);
  skin(w * 0.14, h * 0.50, h * 0.09, h * 0.08);
  speckles(g, w * 0.09, h * 0.50, h * 0.06, h * 0.08, 9000, 14, () => hsl(25, 30, 8 + rand() * 12)); // cabello
  // abdominales: líneas de sombra suaves
  for (let k = 0; k < 4; k += 1) { g.strokeStyle = 'rgba(110,60,40,0.35)'; g.lineWidth = 14; g.beginPath(); g.moveTo(w * (0.40 + k * 0.07), h * 0.42); g.lineTo(w * (0.40 + k * 0.07), h * 0.58); g.stroke(); }
  // pantalón corto con tejido
  g.fillStyle = '#23262d'; g.fillRect(w * 0.70, h * 0.34, w * 0.16, h * 0.32);
  for (let k = 0; k < 900; k += 1) { g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 2; const x = w * 0.70 + rand() * w * 0.16; g.beginPath(); g.moveTo(x, h * 0.34); g.lineTo(x + 20, h * 0.66); g.stroke(); }
  g.fillStyle = '#e01010'; g.fillRect(0, h - 220, 220, 220); // marca
};

function toJpegBytes(canvas, quality = 0.92) {
  return new Promise((r) => canvas.toBlob(async (b) => r(new Uint8Array(await b.arrayBuffer())), 'image/jpeg', quality));
}
function toPngBytes(canvas) { return new Promise((r) => canvas.toBlob(async (b) => r(new Uint8Array(await b.arrayBuffer())), 'image/png')); }

// Inserta un APP1 EXIF (big-endian) con Orientation y un puntero GPS con latitud, justo tras SOI.
function withExif(jpeg, orientation) {
  const u16 = (n) => [(n >> 8) & 255, n & 255]; const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const ifd0 = [...u16(2), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u16(0x8825), ...u16(4), ...u32(1), ...u32(38), ...u32(0)];
  const gps = [...u16(1), ...u16(0x0001), ...u16(2), ...u32(2), ...[78, 0, 0, 0], ...u32(0)]; // GPSLatitudeRef 'N'
  const tiff = [77, 77, ...u16(42), ...u32(8), ...ifd0, ...gps];
  const payload = [69, 120, 105, 102, 0, 0, ...tiff];
  const app1 = [0xff, 0xe1, ...u16(payload.length + 2), ...payload];
  const out = new Uint8Array(jpeg.length + app1.length); out.set(jpeg.subarray(0, 2), 0); out.set(app1, 2); out.set(jpeg.subarray(2), 2 + app1.length);
  return out;
}

async function decodeToCanvas(blob, w, h) {
  const bmp = await nativeCreateImageBitmap(blob, { imageOrientation: 'from-image' });
  const c = nativeCreateElement('canvas'); c.width = w ?? bmp.width; c.height = h ?? bmp.height;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close(); return c;
}
function psnr(a, b) {
  const da = a.getContext('2d').getImageData(0, 0, a.width, a.height).data; const db = b.getContext('2d').getImageData(0, 0, b.width, b.height).data;
  let se = 0; let n = 0; for (let i = 0; i < da.length; i += 4) { for (let k = 0; k < 3; k += 1) { const e = da[i+k] - db[i+k]; se += e * e; n += 1; } }
  const mse = se / n; return mse === 0 ? 99 : Math.round(10 * Math.log10((255 * 255) / mse) * 10) / 10;
}
const hasBytes = (bytes, text) => { const t = [...text].map((c) => c.charCodeAt(0)); outer: for (let i = 0; i <= bytes.length - t.length; i += 1) { for (let k = 0; k < t.length; k += 1) if (bytes[i+k] !== t[k]) continue outer; return true; } return false; };
const toDataUrl = (blob) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });

async function run(label, file, profile, options = {}) {
  resetCounters();
  const started = performance.now();
  try {
    const result = await preparePhotoForUpload(file, profile, options);
    const ms = Math.round(performance.now() - started);
    const out = new Uint8Array(await result.file.arrayBuffer());
    const header = readImageHeader(out);
    const attrs = storageAttributesFor(result.file);
    return { label, ok: true, ms, summary: result.summary, name: result.file.name, type: result.file.type, prepared: isPreparedPhoto(result.file),
      header, attrs, exifInOutput: hasBytes(out, 'Exif'), leaks: leaks(), blob: result.file };
  } catch (error) {
    return { label, ok: false, ms: Math.round(performance.now() - started), code: error.code ?? error.message, detail: String(error.detail ?? '').slice(0, 200), message: compressionErrorMessage(error, 'es'), leaks: leaks() };
  }
}

window.runSuite = async () => {
  const report = [];
  const keep = {};
  // 1) Comida de cámara
  const mealCanvas = photoCanvas(4032, 3024, meal);
  const mealBytes = await toJpegBytes(mealCanvas, 0.92);
  const mealRef = nativeCreateElement('canvas'); mealRef.width = 720; mealRef.height = 540; { const g = mealRef.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(mealCanvas, 0, 0, 720, 540); }
  const r1 = await run('comida-4032x3024', new File([mealBytes], 'IMG_4410.JPG', { type: 'image/jpeg' }), 'MEAL');
  if (r1.ok) { r1.psnr = psnr(mealRef, await decodeToCanvas(r1.blob, 720, 540)); keep.meal = await toDataUrl(r1.blob); }
  report.push(r1);

  // 2) Físico vertical guardado apaisado + EXIF orientación 6 + GPS
  const physStored = photoCanvas(4032, 3024, physiqueStoredLandscape);
  const physBytes = withExif(await toJpegBytes(physStored, 0.92), 6);
  const r2 = await run('fisico-exif6-gps', new File([physBytes], 'IMG_4411.JPG', { type: 'image/jpeg' }), 'PHYSIQUE');
  if (r2.ok) {
    const decoded = await decodeToCanvas(r2.blob);
    const px = decoded.getContext('2d').getImageData(20, 20, 1, 1).data;
    r2.markerTopLeftRed = px[0] > 180 && px[1] < 90 && px[2] < 90;
    r2.inputHasExif = hasBytes(physBytes, 'Exif');
    keep.physique = await toDataUrl(r2.blob);
    const physRef = await decodeToCanvas(new Blob([physBytes], { type: 'image/jpeg' }), 810, 1080);
    r2.psnr = psnr(physRef, decoded);
    // Lámina comparativa al 100 %: referencia sin pérdidas (izquierda) y salida (derecha), recortes de 360 px.
    const sheet = nativeCreateElement('canvas'); sheet.width = 1460; sheet.height = 740;
    const sg = sheet.getContext('2d'); sg.fillStyle = '#ffffff'; sg.fillRect(0, 0, sheet.width, sheet.height);
    const mealOut = r1.ok ? await decodeToCanvas(new Blob([Uint8Array.from(atob(keep.meal.split(',')[1]), (c) => c.charCodeAt(0))]), 720, 540) : mealRef;
    sg.drawImage(mealRef, 180, 90, 360, 360, 0, 0, 360, 360); sg.drawImage(mealOut, 180, 90, 360, 360, 370, 0, 360, 360);
    sg.drawImage(physRef, 225, 360, 360, 360, 740, 0, 360, 360); sg.drawImage(decoded, 225, 360, 360, 360, 1100, 0, 360, 360);
    sg.drawImage(mealRef, 0, 0, 720, 540, 0, 380, 360, 270); sg.drawImage(mealOut, 0, 0, 720, 540, 370, 380, 360, 270);
    sg.drawImage(physRef, 0, 0, 810, 1080, 740, 380, 270, 360); sg.drawImage(decoded, 0, 0, 810, 1080, 1100, 380, 270, 360);
    keep.sheet = sheet.toDataURL('image/png');
    // Barrido de calidad (medición para ajustar perfiles con evidencia): tamaño y PSNR por formato y calidad.
    const sweep = [];
    for (const [kind, refCanvas, srcBytes] of [['MEAL', mealRef, mealBytes], ['PHYSIQUE', physRef, physBytes]]) {
      const src = await decodeToCanvas(new Blob([srcBytes], { type: 'image/jpeg' }), refCanvas.width, refCanvas.height);
      for (const type of ['image/webp', 'image/jpeg']) for (const q of [0.55, 0.65, 0.75, 0.8, 0.85, 0.9]) {
        const blob = await new Promise((r) => src.toBlob(r, type, q));
        if (!blob || blob.type !== type) { sweep.push({ kind, type, q, supported: false }); continue; }
        sweep.push({ kind, type, q, bytes: blob.size, psnr: psnr(refCanvas, await decodeToCanvas(blob, refCanvas.width, refCanvas.height)) });
      }
    }
    window.__sweep = sweep;
  }
  report.push(r2);

  // 3) Mismo físico con la alternativa JPEG forzada (como en un navegador sin codificador WebP)
  const r3 = await run('fisico-alternativa-jpeg', new File([physBytes], 'IMG_4411.JPG', { type: 'image/jpeg' }), 'PHYSIQUE', { formats: ['image/jpeg'] });
  if (r3.ok) { const d = await decodeToCanvas(r3.blob); const px = d.getContext('2d').getImageData(20, 20, 1, 1).data; r3.markerTopLeftRed = px[0] > 180 && px[1] < 90 && px[2] < 90; }
  report.push(r3);

  // 4) Foto pequeña: no se amplía; si recodificar no reduce, se conserva el original
  const small = photoCanvas(400, 300, meal);
  report.push(await run('pequena-400x300', new File([await toJpegBytes(small, 0.6)], 'mini.jpg', { type: 'image/jpeg' }), 'MEAL'));

  // 5) PNG con transparencia (WebP conserva alfa; la alternativa JPEG rellena en blanco)
  const alpha = nativeCreateElement('canvas'); alpha.width = 1500; alpha.height = 1000; { const g = alpha.getContext('2d'); g.fillStyle = 'rgba(0,120,255,0.6)'; g.fillRect(200, 200, 1100, 600); }
  const alphaBytes = await toPngBytes(alpha);
  report.push(await run('png-transparente', new File([alphaBytes], 'captura.png', { type: 'image/png' }), 'MEAL'));
  const r5b = await run('png-transparente-jpeg', new File([alphaBytes], 'captura.png', { type: 'image/png' }), 'MEAL', { formats: ['image/jpeg'] });
  if (r5b.ok) { const d = await decodeToCanvas(r5b.blob); const px = d.getContext('2d').getImageData(5, 5, 1, 1).data; r5b.cornerWhite = px[0] > 240 && px[1] > 240 && px[2] > 240; }
  report.push(r5b);

  // 6) Archivos inválidos: ninguno se sube
  report.push(await run('jpeg-danado', new File([mealBytes.subarray(0, Math.floor(mealBytes.length * 0.6))], 'rota.jpg', { type: 'image/jpeg' }), 'MEAL'));
  // Un JPEG con datos tras el fin de imagen (como una «foto en movimiento») sí es válido.
  const motion = new Uint8Array(mealBytes.length + 2048); motion.set(mealBytes); motion.set([...'ftypmp42'].map((c) => c.charCodeAt(0)), mealBytes.length + 4);
  report.push(await run('jpeg-con-datos-tras-eoi', new File([motion], 'MVIMG.jpg', { type: 'image/jpeg' }), 'MEAL'));
  const heic = new Uint8Array(4096); heic.set([0, 0, 0, 0x18, ...[...'ftypheic'].map((c) => c.charCodeAt(0))]);
  report.push(await run('heic-no-decodificable', new File([heic], 'IMG_0001.HEIC', { type: 'image/heic' }), 'PHYSIQUE'));
  report.push(await run('gif-renombrado', new File([new TextEncoder().encode('GIF89a' + 'x'.repeat(200))], 'foto.jpg', { type: 'image/jpeg' }), 'MEAL'));
  const bomb = new Uint8Array([0x89, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0x4e, 0x20, 0, 0, 0x4e, 0x20, 8, 6, 0, 0, 0]);
  report.push(await run('png-20000x20000', new File([bomb], 'bomba.png', { type: 'image/png' }), 'MEAL'));
  report.push(await run('vacio', new File([], 'vacio.jpg', { type: 'image/jpeg' }), 'MEAL'));

  // 7) Camino <img> (sin createImageBitmap): también aplica orientación y revoca su object URL
  const savedCIB = window.createImageBitmap; window.createImageBitmap = undefined;
  const r7 = await run('fisico-sin-createImageBitmap', new File([physBytes], 'IMG_4411.JPG', { type: 'image/jpeg' }), 'PHYSIQUE');
  window.createImageBitmap = savedCIB;
  if (r7.ok) { const d = await decodeToCanvas(r7.blob); const px = d.getContext('2d').getImageData(20, 20, 1, 1).data; r7.markerTopLeftRed = px[0] > 180 && px[1] < 90 && px[2] < 90; }
  report.push(r7);

  for (const r of report) delete r.blob;
  return { report, keep, sweep: window.__sweep ?? [], userAgent: navigator.userAgent };
};

// Fotos reales sin personas (Wikimedia Commons; NCI en dominio público, Discóbolo CC BY-SA 4.0 y David CC BY-SA 3.0; solo en
// local, fuera de Git): mismo camino que la app, más barrido de calidad y recortes al 100 %.
window.runPhotos = async (list) => {
  const out = [];
  for (const item of list) {
    const bytes = Uint8Array.from(atob(item.base64), (c) => c.charCodeAt(0));
    const file = new File([bytes], item.name, { type: 'image/jpeg' });
    const result = await run(item.name, file, item.profile);
    if (!result.ok) { delete result.blob; out.push(result); continue; }
    const w = result.header.width; const h = result.header.height;
    const ref = await decodeToCanvas(file, w, h);
    const decoded = await decodeToCanvas(result.blob, w, h);
    result.psnr = psnr(ref, decoded);
    const crop = Math.min(400, w, h);
    const sx = Math.round((w - crop) / 2); const sy = Math.round((h - crop) / 2);
    const sheet = nativeCreateElement('canvas'); sheet.width = crop * 2 + 10; sheet.height = crop;
    const sg = sheet.getContext('2d'); sg.fillStyle = '#ffffff'; sg.fillRect(0, 0, sheet.width, sheet.height);
    sg.drawImage(ref, sx, sy, crop, crop, 0, 0, crop, crop); sg.drawImage(decoded, sx, sy, crop, crop, crop + 10, 0, crop, crop);
    result.sheet = sheet.toDataURL('image/png');
    result.output = await toDataUrl(result.blob);
    result.sweep = [];
    for (const type of ['image/webp', 'image/jpeg']) for (const q of [0.55, 0.65, 0.75, 0.8, 0.85, 0.9]) {
      const blob = await new Promise((r) => ref.toBlob(r, type, q));
      if (!blob || blob.type !== type) { result.sweep.push({ type, q, supported: false }); continue; }
      result.sweep.push({ type, q, bytes: blob.size, psnr: psnr(ref, await decodeToCanvas(blob, w, h)) });
    }
    delete result.blob;
    out.push(result);
  }
  return out;
};
window.harnessReady = true;
`;

async function launch(name) {
  if (name === 'chrome' || name === 'msedge') {
    const executablePath = executables[name].find(existsSync);
    if (!executablePath) return null;
    return chromium.launch({ executablePath, headless: true });
  }
  try {
    return await (name === 'webkit' ? webkit : firefox).launch({ headless: true });
  } catch (error) {
    console.log(`  (${name} no disponible: ${String(error.message).split('\n')[0].slice(0, 120)})`);
    return null;
  }
}

const expectations = (b, r) => {
  const byLabel = Object.fromEntries(r.report.map((x) => [x.label, x]));
  const checks = [];
  const add = (id, desc, ok, observed) => checks.push({ id, desc, ok: Boolean(ok), observed });
  const meal = byLabel['comida-4032x3024'];
  add('C1', 'Comida 4032×3024 → 720×540, tipo verificado y nombre coherente',
    meal.ok && meal.header?.width === 720 && meal.header?.height === 540 && ['image/webp', 'image/jpeg'].includes(meal.type) && meal.name.endsWith(`.${meal.attrs.extension}`),
    meal.ok ? `${meal.summary.originalBytes} B → ${meal.summary.outputBytes} B, ${meal.type}, ${meal.header.width}×${meal.header.height}, PSNR ${meal.psnr} dB, ${meal.ms} ms` : meal.code);
  const phys = byLabel['fisico-exif6-gps'];
  add('C2', 'Físico con EXIF 6: sale vertical 810×1080 con la marca arriba a la izquierda (orientación aplicada)',
    phys.ok && phys.header?.width === 810 && phys.header?.height === 1080 && phys.markerTopLeftRed,
    phys.ok ? `${phys.summary.originalBytes} B → ${phys.summary.outputBytes} B, ${phys.type}, ${phys.header.width}×${phys.header.height}, marca ${phys.markerTopLeftRed}, PSNR ${phys.psnr} dB, ${phys.ms} ms` : phys.code);
  add('C3', 'Metadatos: la entrada tenía EXIF/GPS y la salida no', phys.ok && phys.inputHasExif && !phys.exifInOutput, phys.ok ? `entrada ${phys.inputHasExif} · salida ${phys.exifInOutput}` : phys.code);
  const jpeg = byLabel['fisico-alternativa-jpeg'];
  add('C4', 'Alternativa JPEG verificable: image/jpeg, .jpg, 810×1080 y orientación correcta',
    jpeg.ok && jpeg.type === 'image/jpeg' && jpeg.name.endsWith('.jpg') && jpeg.header?.type === 'image/jpeg' && jpeg.header.width === 810 && jpeg.markerTopLeftRed,
    jpeg.ok ? `${jpeg.summary.outputBytes} B, ${jpeg.name}` : jpeg.code);
  const small = byLabel['pequena-400x300'];
  add('C5', 'Pequeña 400×300: no se amplía y la salida no pesa más que el original',
    small.ok && small.header?.width === 400 && small.header?.height === 300 && small.summary.outputBytes <= small.summary.originalBytes,
    small.ok ? `${small.summary.originalBytes} → ${small.summary.outputBytes} B, recodificada ${small.summary.reencoded} (${small.summary.reason ?? '—'})` : small.code);
  const png = byLabel['png-transparente'];
  add('C6', 'PNG con transparencia: se recodifica a un tipo de salida (no se sube PNG) con 720×480',
    png.ok && png.type !== 'image/png' && png.header?.width === 720 && png.header?.height === 480, png.ok ? `${png.type}, ${png.summary.outputBytes} B` : png.code);
  const pngJpeg = byLabel['png-transparente-jpeg'];
  add('C7', 'PNG transparente por la alternativa JPEG: fondo blanco, no negro', pngJpeg.ok && pngJpeg.cornerWhite, pngJpeg.ok ? `esquina blanca ${pngJpeg.cornerWhite}` : pngJpeg.code);
  const err = (label, code, id, desc) => { const x = byLabel[label]; add(id, desc, !x.ok && x.code === code && Boolean(x.message), x.ok ? 'se aceptó' : `${x.code}`); };
  err('jpeg-danado', 'PHOTO_INCOMPLETE', 'E1', 'JPEG truncado (60 %): rechazado antes de decodificarlo «a medias»');
  const motion = byLabel['jpeg-con-datos-tras-eoi'];
  add('C9', 'JPEG con datos tras el fin de imagen (foto en movimiento): se acepta y se recodifica', motion.ok && motion.header?.width === 720, motion.ok ? motion.type : motion.code);
  err('heic-no-decodificable', 'PHOTO_HEIC_NOT_DECODABLE', 'E2', 'HEIC que el navegador no decodifica: se explica, no se promete soporte');
  err('gif-renombrado', 'PHOTO_UNSUPPORTED_TYPE', 'E3', 'GIF renombrado a .jpg: rechazado por su tipo real');
  err('png-20000x20000', 'PHOTO_DIMENSIONS_TOO_LARGE', 'E4', 'PNG de 29 bytes que declara 20 000×20 000: rechazado antes de decodificar');
  err('vacio', 'PHOTO_EMPTY', 'E5', 'Archivo vacío: rechazado');
  const img = byLabel['fisico-sin-createImageBitmap'];
  add('C8', 'Sin createImageBitmap: decodifica con <img>, orientación correcta y object URL revocado',
    img.ok && img.markerTopLeftRed && img.header?.width === 810 && img.leaks.unrevokedUrls === 0, img.ok ? `marca ${img.markerTopLeftRed}, URLs sin revocar ${img.leaks.unrevokedUrls}` : img.code);
  const leaky = r.report.filter((x) => x.leaks.openBitmaps || x.leaks.liveCanvases || x.leaks.unrevokedUrls);
  add('R1', 'Recursos liberados en todos los casos (ImageBitmap cerrados, Canvas a 0×0, object URLs revocados)', leaky.length === 0,
    leaky.map((x) => `${x.label}:${JSON.stringify(x.leaks)}`).join(' ') || '0 fugas');
  add('P1', 'Todas las salidas aceptadas son archivos preparados (la subida rechaza los no preparados)', r.report.filter((x) => x.ok).every((x) => x.prepared), '');
  return checks;
};

const all = { at: new Date().toISOString(), browsers: {} };
let failures = 0;
for (const name of wanted) {
  const browser = await launch(name);
  if (!browser) { all.browsers[name] = { available: false }; continue; }
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const external = [];
    await page.route('**/*', async (route) => {
      const raw = route.request().url();
      // WebKit también enruta blob:/data: (las URL de objeto de la propia página): se dejan pasar sin tocarlas.
      if (raw.startsWith('blob:') || raw.startsWith('data:')) return route.continue();
      const url = new URL(raw);
      if (url.origin !== ORIGIN) { external.push(url.origin); return route.abort(); }
      if (url.pathname === '/' || url.pathname === '/index.html') return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
      if (url.pathname === '/harness.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: HARNESS });
      const file = resolve(REPO, `.${url.pathname}`);
      if (!file.startsWith(resolve(REPO, 'src')) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: readFileSync(file, 'utf8') });
    });
    await page.goto(`${ORIGIN}/`);
    await page.waitForFunction(() => window.harnessReady === true, null, { timeout: 30000 });
    const result = await page.evaluate(() => window.runSuite());
    const checks = expectations(name, result);
    failures += checks.filter((c) => !c.ok).length + (external.length ? 1 : 0);
    console.log(`\n▶ ${name} · ${result.userAgent}`);
    for (const c of checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.id.padEnd(3)} ${c.desc}${c.observed ? ` — ${c.observed}` : ''}`);
    console.log(`  ${external.length ? '✗' : '✓'} N   sin peticiones fuera de la página de prueba (${external.length})`);
    for (const [key, dataUrl] of Object.entries(result.keep)) {
      const [, mime, b64] = /^data:([^;]+);base64,(.*)$/.exec(dataUrl) ?? [];
      if (b64) writeFileSync(join(OUT, `${name}-${key}.${mime.split('/')[1] === 'jpeg' ? 'jpg' : mime.split('/')[1]}`), Buffer.from(b64, 'base64'));
    }
    all.browsers[name] = { available: true, userAgent: result.userAgent, checks, report: result.report, sweep: result.sweep };
    const photosDir = argValue('--photos', null);
    if (photosDir) {
      const dir = resolve(REPO, photosDir);
      const list = readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).map((f) => ({
        name: f, profile: /^food/i.test(f) ? 'MEAL' : 'PHYSIQUE', base64: readFileSync(join(dir, f)).toString('base64'),
      }));
      const photos = await page.evaluate((items) => window.runPhotos(items), list);
      console.log('  Fotos reales sin personas (camino real de la app):');
      for (const p of photos) {
        if (!p.ok) { console.log(`    ✗ ${p.label}: ${p.code}`); failures += 1; continue; }
        console.log(`    ✓ ${p.label} [${p.summary.profile}] ${p.summary.originalWidth}×${p.summary.originalHeight} ${Math.round(p.summary.originalBytes / 1024)} KB → ${p.header.width}×${p.header.height} ${p.type} ${Math.round(p.summary.outputBytes / 1024)} KB (−${p.summary.reduction} %), PSNR ${p.psnr} dB, ${p.ms} ms`);
        console.log(`      barrido: ${p.sweep.map((s) => (s.supported === false ? `${s.type.slice(6)} q${s.q} no admitido` : `${s.type.slice(6)} q${s.q} ${Math.round(s.bytes / 1024)} KB/${s.psnr}`)).join(' | ')}`);
        for (const [key, dataUrl] of [['comparacion', p.sheet], ['salida', p.output]]) {
          const [, mime, b64] = /^data:([^;]+);base64,(.*)$/.exec(dataUrl) ?? [];
          if (b64) writeFileSync(join(OUT, `${name}-${p.label.replace(/\.\w+$/, '')}-${key}.${mime.split('/')[1] === 'jpeg' ? 'jpg' : mime.split('/')[1]}`), Buffer.from(b64, 'base64'));
        }
        delete p.sheet; delete p.output;
      }
      all.browsers[name].photos = photos;
    }
    if (result.sweep.length) {
      console.log('  Barrido (KB · PSNR dB):');
      for (const kind of ['MEAL', 'PHYSIQUE']) {
        for (const type of ['image/webp', 'image/jpeg']) {
          const row = result.sweep.filter((s) => s.kind === kind && s.type === type)
            .map((s) => (s.supported === false ? `q${s.q} no admitido` : `q${s.q} ${Math.round(s.bytes / 1024)} KB · ${s.psnr}`));
          console.log(`    ${kind.padEnd(8)} ${type.padEnd(10)} ${row.join(' | ')}`);
        }
      }
    }
    await context.close();
  } finally {
    await browser.close();
  }
}
writeFileSync(join(OUT, 'report.json'), `${JSON.stringify(all, null, 2)}\n`);
const ran = Object.entries(all.browsers).filter(([, v]) => v.available).map(([k]) => k);
console.log(`\nCOMPRESIÓN EN NAVEGADOR · probados: ${ran.join(', ') || 'ninguno'} · no disponibles: ${Object.entries(all.browsers).filter(([, v]) => !v.available).map(([k]) => k).join(', ') || 'ninguno'} · fallos: ${failures}`);
process.exit(failures === 0 && ran.length > 0 ? 0 : 1);
