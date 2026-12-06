// D10 · Contraste renderizado de los textos secundarios del registro (ES/EN, móvil y escritorio) en el paquete servido.
// Solo GET de páginas públicas; las llamadas a Supabase se responden localmente (no se crea ni se lee ninguna cuenta).
//   GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev node tools/review/register-contrast-browser.mjs
import { chromium } from 'playwright-core';
import { isLoopbackCandidate } from './served-app.mjs';

const APP = (process.env.GENESIS_APP_URL || '').replace(/\/$/, '');
const LOOPBACK = APP && isLoopbackCandidate(new URL(APP));
if (!LOOPBACK && !/^https:\/\/genesis-os(-review)?\.diegoenrique1122\.workers\.dev$/.test(APP)) throw new Error('GENESIS_APP_URL debe ser el Worker de revisión o el oficial (o, con GENESIS_APP_LOOPBACK=1, la candidata de revisión servida en local).');
const parse = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
let worst = Infinity; let measured = 0; let failures = 0;
try {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    for (const locale of ['es', 'en']) {
      for (const route of ['/register/athlete', '/register/coach']) {
        const context = await browser.newContext({ viewport });
        await context.addInitScript((l) => window.localStorage.setItem('genesis.preferred-locale', l), locale);
        const page = await context.newPage();
        await page.route('https://*.supabase.co/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
        await page.goto(`${APP}${route}`);
        await page.locator('.genesis-public-auth').waitFor({ timeout: 30000 });
        const rows = await page.evaluate(() => {
          const solid = (el) => { for (let n = el; n; n = n.parentElement) { const bg = getComputedStyle(n).backgroundColor; const a = bg.match(/[\d.]+/g); if (a && (a.length < 4 || Number(a[3]) === 1) && bg !== 'rgba(0, 0, 0, 0)') return bg; } return 'rgb(0, 0, 0)'; };
          return [...document.querySelectorAll('.genesis-public-auth .text-neutral-500')].filter((el) => el.innerText.trim())
            .map((el) => ({ t: el.innerText.trim().slice(0, 40), color: getComputedStyle(el).color, bg: solid(el), size: getComputedStyle(el).fontSize }));
        });
        const lang = await page.evaluate(() => document.documentElement.lang);
        if (lang !== locale) { failures += 1; console.log(`FAIL ${route}: idioma ${lang}, se esperaba ${locale}`); }
        for (const r of rows) {
          const value = ratio(parse(r.color), parse(r.bg));
          measured += 1; worst = Math.min(worst, value);
          if (value < 4.5) { failures += 1; console.log(`FAIL ${route} ${locale} ${viewport.width} «${r.t}» ${value.toFixed(2)}:1 (${r.color} sobre ${r.bg}, ${r.size})`); }
        }
        console.log(`  ${route} ${locale} ${viewport.width}px: ${rows.length} textos secundarios (lang=${lang}; p. ej. «${rows[0]?.t ?? ''}»)`);
        await context.close();
      }
    }
  }
} finally { await browser.close(); }
console.log(`${failures ? 'FAIL' : 'PASS'} D10 registro: ${measured} textos medidos, mínimo ${worst.toFixed(2)}:1, bajo 4,5:1: ${failures}`);
process.exit(failures || !measured ? 1 : 0);
