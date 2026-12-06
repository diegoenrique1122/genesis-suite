// F6 · Evaluación de perfiles de compresión en NAVEGADORES REALES (solo local: no habla con ningún proyecto remoto).
//   node tools/review/f6-compression-profiles.mjs --photos .lab/f6/pd-photos [--browsers chrome,msedge,firefox,webkit]
//        [--out .lab/f6/compression]
// Requiere `npm i --no-save playwright-core@1.65.0` (los navegadores ya instalados). Fotos sin personas reales (Wikimedia
// Commons, fuera de Git): las que empiezan por «food» se evalúan como comida y el resto como físico.
// Mismo camino de codificación que src/services/photoCompressionService.js: createImageBitmap con la orientación de la
// imagen → canvas con suavizado «high» al tamaño planificado (lado mayor, sin ampliar) → canvas.toBlob(tipo, calidad).
// Para cada foto, lado mayor y formato (WebP y la alternativa JPEG) mide:
//   - bytes de salida;
//   - PSNR de codificación (salida frente al mismo lienzo sin codificar, mismo tamaño): pérdida del codificador;
//   - PSNR de detalle (salida reescalada al lado mayor más grande evaluado frente a ese lienzo sin codificar): pérdida total
//     por resolución + codificación, comparable entre candidatos.
// Guarda una lámina de recortes centrales al 100 % del candidato mayor (por foto) para la revisión visual.
// Calidad por perfil: la vigente de F1 (comida 0,65; físico 0,80); solo cambia el lado mayor.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright-core';

const REPO = resolve(import.meta.dirname, '..', '..');
const ORIGIN = 'http://compression.test';
const args = process.argv.slice(2);
const argValue = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const OUT = resolve(REPO, argValue('--out', '.lab/f6/compression'));
const PHOTOS = resolve(REPO, argValue('--photos', '.lab/f6/pd-photos'));
const wanted = argValue('--browsers', 'chrome,msedge,firefox,webkit').split(',');
const PLAN = {
  MEAL: { quality: 0.65, sides: [720, 800, 960, 1080], current: 720 },
  PHYSIQUE: { quality: 0.8, sides: [1080, 1280, 1440, 1600], current: 1080 },
};
mkdirSync(OUT, { recursive: true });

const executables = {
  chrome: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'],
  msedge: ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'],
};

const PAGE = '<!doctype html><meta charset="utf-8"><title>perfiles</title><body><script src="/harness.js"></script></body>';
const HARNESS = String.raw`
const psnr = (a, b) => {
  let se = 0; let n = 0;
  for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k += 1) { const d = a[i + k] - b[i + k]; se += d * d; n += 1; }
  return se === 0 ? 99 : Math.round(10 * Math.log10((255 * 255) / (se / n)) * 10) / 10;
};
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const draw = (source, w, h) => {
  const c = canvasOf(w, h);
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, w, h);
  return c;
};
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
window.measure = async (items, plan) => {
  const rows = [];
  const sheets = {};
  for (const item of items) {
    const bytes = Uint8Array.from(atob(item.base64), (ch) => ch.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), { imageOrientation: 'from-image' });
    const W = bmp.width; const H = bmp.height;
    const { quality, sides } = plan[item.profile];
    const dims = (side) => { const s = Math.min(1, side / Math.max(W, H)); return [Math.round(W * s), Math.round(H * s)]; };
    const [LW, LH] = dims(Math.max(...sides));
    const reference = draw(bmp, LW, LH);
    const refPixels = pixels(reference);
    const crop = { w: Math.min(360, LW), h: Math.min(360, LH) };
    crop.x = Math.round((LW - crop.w) / 2); crop.y = Math.round((LH - crop.h) / 2);
    const sheet = canvasOf(crop.w * sides.length, crop.h);
    const sg = sheet.getContext('2d');
    for (const [index, side] of sides.entries()) {
      const [w, h] = dims(side);
      const drawn = draw(bmp, w, h);
      const drawnPixels = pixels(drawn);
      for (const type of ['image/webp', 'image/jpeg']) {
        const blob = await new Promise((r) => { try { drawn.toBlob(r, type, quality); } catch { r(null); } });
        if (!blob || blob.type !== type) { rows.push({ photo: item.name, profile: item.profile, side, type, supported: false }); continue; }
        const decoded = await createImageBitmap(blob);
        const back = canvasOf(w, h); back.getContext('2d').drawImage(decoded, 0, 0);
        const encodePsnr = psnr(drawnPixels, pixels(back));
        const up = draw(decoded, LW, LH);
        decoded.close();
        const detailPsnr = psnr(refPixels, pixels(up));
        if (type === 'image/webp') sg.drawImage(up, crop.x, crop.y, crop.w, crop.h, index * crop.w, 0, crop.w, crop.h);
        rows.push({ photo: item.name, profile: item.profile, original: W + 'x' + H, side, width: w, height: h, type, quality,
          bytes: blob.size, encodePsnr, detailPsnr, supported: true });
        up.width = 0; back.width = 0;
      }
      drawn.width = 0;
    }
    bmp.close();
    sheets[item.name] = sheet.toDataURL('image/png');
    sheet.width = 0; reference.width = 0;
  }
  return { userAgent: navigator.userAgent, rows, sheets };
};
`;

async function launch(name) {
  if (name === 'chrome' || name === 'msedge') {
    const executablePath = executables[name].find(existsSync);
    return executablePath ? chromium.launch({ executablePath, headless: true }) : null;
  }
  try {
    return await (name === 'webkit' ? webkit : firefox).launch({ headless: true });
  } catch (error) {
    console.log(`  (${name} no disponible: ${String(error.message).split('\n')[0].slice(0, 120)})`);
    return null;
  }
}

const items = readdirSync(PHOTOS).filter((f) => /\.jpe?g$/i.test(f)).sort().map((f) => ({
  name: f, profile: /^food/i.test(f) ? 'MEAL' : 'PHYSIQUE', base64: readFileSync(join(PHOTOS, f)).toString('base64'),
}));
if (!items.length) throw new Error(`no hay fotos en ${PHOTOS}`);
const all = { at: new Date().toISOString(), plan: PLAN, photos: items.map((i) => ({ name: i.name, profile: i.profile })), browsers: {} };
for (const name of wanted) {
  const browser = await launch(name);
  if (!browser) { all.browsers[name] = { available: false }; continue; }
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const external = [];
    await page.route('**/*', async (route) => {
      const raw = route.request().url();
      if (raw.startsWith('blob:') || raw.startsWith('data:')) return route.continue();
      const url = new URL(raw);
      if (url.origin !== ORIGIN) { external.push(url.origin); return route.abort(); }
      if (url.pathname === '/harness.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: HARNESS });
      return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
    });
    await page.goto(`${ORIGIN}/`);
    const result = await page.evaluate(([list, plan]) => window.measure(list, plan), [items, PLAN]);
    for (const [photo, dataUrl] of Object.entries(result.sheets)) {
      writeFileSync(join(OUT, `${name}-${photo.replace(/\.\w+$/, '')}-recortes.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
    }
    all.browsers[name] = { available: true, userAgent: result.userAgent, external: [...new Set(external)], rows: result.rows };
    console.log(`${name} · ${result.userAgent.match(/(Chrome|Edg|Firefox|Version)\/[\d.]+/g)?.join(' ') ?? ''}`);
    for (const item of items) {
      for (const type of ['image/webp', 'image/jpeg']) {
        const row = result.rows.filter((r) => r.photo === item.name && r.type === type)
          .map((r) => (r.supported ? `${r.side}: ${(r.bytes / 1024).toFixed(0)} KB · cod ${r.encodePsnr} · det ${r.detailPsnr}` : `${r.side}: no admitido`));
        console.log(`  ${item.name.padEnd(22)} ${type.slice(6).padEnd(5)} ${row.join(' | ')}`);
      }
    }
    await context.close();
  } finally {
    await browser.close();
  }
}
writeFileSync(join(OUT, 'profiles.json'), `${JSON.stringify(all, null, 2)}\n`);
console.log(`F6 · perfiles de compresión: ${Object.values(all.browsers).filter((b) => b.available).length} navegador(es) · ${join(OUT, 'profiles.json')}`);
