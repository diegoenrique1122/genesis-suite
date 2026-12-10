// F7.4 de diciembre · Tamaño compilado de la base frente a la candidata, con el método de F7.3 (igual en las dos):
//   node tools/review/f74-bundle-size.mjs [--base bbea90c]
// - Compilación de `npm run verify` (vite build, sin variables VITE_*), en .lab/f74/size/{base,candidate} (ignorado por Git).
//   La base se extrae con `git archive` en .lab/f74/size/base-src; no se toca ninguna otra copia de trabajo.
// - JS inicial = script de entrada + modulepreload de index.html; total = todos los .js de dist/assets; CSS = todos los .css.
// - gzip nivel 9 por archivo y suma.
// Escribe .lab/f74/size/bundle-size.{txt,json}: tabla, archivos iniciales, fragmentos nuevos y los que cambian más de 1 KiB.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const REPO = resolve(import.meta.dirname, '../..');
const BASE = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'bbea90c';
const OUT = resolve(REPO, '.lab/f74/size');
const git = (...args) => spawnSync('git', args, { cwd: REPO, encoding: 'utf8' }).stdout.trim();

function build(cwd, outDir) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('VITE_') || key.startsWith('GENESIS_')) delete env[key];
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'],
    { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error(`compilación fallida en ${cwd}: ${String(b.stderr).slice(-400)}`);
}
const gz = (file) => gzipSync(readFileSync(file), { level: 9 }).length;
const chunkName = (file) => file.replace(/-[A-Za-z0-9_-]{8}\.(js|css)$/, '');
function measure(outDir) {
  const assets = join(outDir, 'assets');
  const files = readdirSync(assets).filter((name) => statSync(join(assets, name)).isFile());
  const js = files.filter((f) => f.endsWith('.js'));
  const css = files.filter((f) => f.endsWith('.css'));
  const html = readFileSync(join(outDir, 'index.html'), 'utf8');
  const initial = [...new Set([...html.matchAll(/<(?:script[^>]*\bsrc|link[^>]*rel="modulepreload"[^>]*\bhref)="\/?assets\/([\w.-]+\.js)"/g)].map((m) => m[1]))];
  const size = (list) => list.reduce((a, f) => a + statSync(join(assets, f)).size, 0);
  const gzip = (list) => list.reduce((a, f) => a + gz(join(assets, f)), 0);
  // Varios archivos pueden compartir nombre (p. ej., otro index-*.js perezoso): se agrupan por nombre sumando.
  const chunks = {};
  for (const f of js) {
    const entry = (chunks[chunkName(f)] ||= { files: 0, bytes: 0, gzip: 0 });
    entry.files += 1;
    entry.bytes += statSync(join(assets, f)).size;
    entry.gzip += gz(join(assets, f));
  }
  return {
    initial: initial.map((f) => ({ name: chunkName(f), file: f, bytes: statSync(join(assets, f)).size, gzip: gz(join(assets, f)) })),
    initialBytes: size(initial), initialGzip: gzip(initial),
    jsFiles: js.length, jsBytes: size(js), jsGzip: gzip(js),
    cssFiles: css.length, cssBytes: size(css), cssGzip: gzip(css),
    chunks,
  };
}
const kib = (n) => `${(n / 1024).toFixed(1).replace('.', ',')} KiB`;
const delta = (a, b) => `${b - a >= 0 ? '+' : ''}${b - a} B (${(((b - a) / a) * 100).toFixed(2).replace('.', ',')} %)`;

const head = git('rev-parse', '--short', 'HEAD');
const dirty = Boolean(git('status', '--porcelain', '--', 'src'));
rmSync(OUT, { recursive: true, force: true });
mkdirSync(resolve(OUT, 'base-src'), { recursive: true });
const archive = spawnSync('git', ['archive', '--format=tar', BASE], { cwd: REPO, maxBuffer: 512 * 1024 * 1024 });
if (archive.status !== 0) throw new Error('git archive falló');
// Ruta relativa: el tar de Git para Windows interpreta «C:» como un host remoto.
const untar = spawnSync('tar', ['-x', '-C', '.lab/f74/size/base-src'], { cwd: REPO, input: archive.stdout, maxBuffer: 512 * 1024 * 1024 });
if (untar.status !== 0) throw new Error(`tar falló: ${String(untar.stderr).slice(0, 200)}`);
build(resolve(OUT, 'base-src'), resolve(OUT, 'base'));
build(REPO, resolve(OUT, 'candidate'));
const b = measure(resolve(OUT, 'base'));
const c = measure(resolve(OUT, 'candidate'));

const rows = [
  ['JS inicial (sin comprimir)', b.initialBytes, c.initialBytes],
  ['JS inicial (gzip)', b.initialGzip, c.initialGzip],
  ['JS total (sin comprimir)', b.jsBytes, c.jsBytes],
  ['JS total (gzip)', b.jsGzip, c.jsGzip],
  ['CSS (sin comprimir)', b.cssBytes, c.cssBytes],
  ['CSS (gzip)', b.cssGzip, c.cssGzip],
];
const added = Object.keys(c.chunks).filter((name) => !b.chunks[name]);
const removed = Object.keys(b.chunks).filter((name) => !c.chunks[name]);
const changed = Object.keys(c.chunks).filter((name) => b.chunks[name] && Math.abs(c.chunks[name].bytes - b.chunks[name].bytes) > 1024)
  .sort((x, y) => Math.abs(c.chunks[y].bytes - b.chunks[y].bytes) - Math.abs(c.chunks[x].bytes - b.chunks[x].bytes));
const lines = [
  `F7.4 · Tamaño compilado: base ${BASE} frente a candidata ${head}${dirty ? ' + cambios sin confirmar en src/' : ''}`,
  'Método (igual en las dos): compilación de npm run verify (vite build, sin variables VITE_*); script tools/review/f74-bundle-size.mjs:',
  '  JS inicial = script de entrada + modulepreload de index.html; total = todos los .js de dist/assets; CSS = todos los .css;',
  '  gzip nivel 9 por archivo y suma.',
  '',
  `| Medida | Base ${BASE} | Candidata | Diferencia |`,
  '|---|---|---|---|',
  ...rows.map(([label, x, y]) => `| ${label} | ${x} B (${kib(x)}) | ${y} B (${kib(y)}) | ${delta(x, y)} |`),
  '',
  `Archivos iniciales: base ${b.initial.length} (${b.initial.map((x) => `${x.name}.js`).join(', ')}); candidata ${c.initial.length} (${c.initial.map((x) => `${x.name}.js`).join(', ')}).`,
  'Iniciales, archivo a archivo (sin comprimir → gzip):',
  ...[...new Set([...b.initial, ...c.initial].map((x) => x.name))].map((name) => {
    const x = b.initial.find((i) => i.name === name);
    const y = c.initial.find((i) => i.name === name);
    return `  ${name}.js: ${x ? `${x.bytes} B (${x.gzip})` : '—'} → ${y ? `${y.bytes} B (${y.gzip})` : '—'}${x && y ? ` · ${y.bytes - x.bytes >= 0 ? '+' : ''}${y.bytes - x.bytes} B` : ''}`;
  }),
  `Archivos JS: base ${b.jsFiles}, candidata ${c.jsFiles}. Archivos CSS: base ${b.cssFiles}, candidata ${c.cssFiles}.`,
  `Fragmentos nuevos (perezosos salvo que figuren arriba como iniciales): ${added.map((n) => `${n}-*.js ${c.chunks[n].bytes} B (${c.chunks[n].gzip} B gzip)${c.chunks[n].files > 1 ? ` en ${c.chunks[n].files} archivos` : ''}`).join('; ') || 'ninguno'}.`,
  `Fragmentos retirados: ${removed.map((n) => `${n}-*.js`).join(', ') || 'ninguno'}.`,
  `Fragmentos que cambian más de 1 KiB (sumando los archivos del mismo nombre): ${changed.map((n) => `${n}-*.js${c.chunks[n].files > 1 || b.chunks[n].files > 1 ? ` (${b.chunks[n].files}→${c.chunks[n].files} archivos)` : ''} ${b.chunks[n].bytes} → ${c.chunks[n].bytes} B (${delta(b.chunks[n].bytes, c.chunks[n].bytes)}; gzip ${b.chunks[n].gzip} → ${c.chunks[n].gzip})`).join('; ') || 'ninguno'}.`,
];
writeFileSync(resolve(OUT, 'bundle-size.txt'), `${lines.join('\n')}\n`);
writeFileSync(resolve(OUT, 'bundle-size.json'), `${JSON.stringify({ base: BASE, head, dirty, at: new Date().toISOString(), baseBuild: b, candidate: c, added, removed, changed }, null, 2)}\n`);
console.log(lines.join('\n'));
