// F7.6/F8 · Copia idéntica del motor (nutrición de El Arquitecto, borrador de entrenamiento y correos) para las funciones Edge.
//   node tools/engine-sync.mjs          -> regenera supabase/functions/_shared/genesis-engine/ desde src/
//   node tools/engine-sync.mjs --check  -> falla si la copia difiere de src/ (lo ejecuta la prueba unitaria de npm run verify)
// La función Edge no ve src/ al desplegarse: importa esta copia, con la misma estructura de carpetas para que las rutas
// relativas no cambien. Los archivos salen del cierre de imports relativos de los puntos de entrada (nada a mano). El
// contenido es el mismo carácter a carácter (solo se normalizan los finales de línea a LF, como en Git).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REPO = resolve(import.meta.dirname, '..');
export const SOURCE_ROOT = resolve(REPO, 'src');
export const TARGET_ROOT = resolve(REPO, 'supabase/functions/_shared/genesis-engine');
export const ENTRY_POINTS = Object.freeze(['services/nutritionProposalService.js', 'utils/legacyFoodPreferences.js',
  'utils/trainingDraftEngine.js', 'utils/emailTemplates.js', 'utils/emailTransport.js', 'utils/emailWebhook.js']);
const HEADER_NOTE = 'README.md';

// Fin de línea LF y un solo salto final: src/ tiene archivos anteriores con una línea en blanco al final, que git diff --check
// señalaría en la copia nueva; el contenido es el mismo.
const lf = (text) => text.replace(/\r\n/g, '\n').replace(/\n+$/, '\n');
const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/g;

// Cierre de imports relativos desde los puntos de entrada (rutas relativas a src/, con barras «/»).
export function engineFiles() {
  const seen = new Set();
  const queue = [...ENTRY_POINTS];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    const abs = resolve(SOURCE_ROOT, rel);
    if (!abs.startsWith(SOURCE_ROOT) || !existsSync(abs)) throw new Error(`motor: no existe src/${rel}`);
    seen.add(rel);
    const text = readFileSync(abs, 'utf8');
    for (const match of text.matchAll(IMPORT_RE)) {
      const spec = match[1];
      if (!spec.endsWith('.js')) throw new Error(`motor: src/${rel} importa «${spec}» sin extensión .js (Deno la exige)`);
      queue.push(posix.normalize(posix.join(posix.dirname(rel), spec)));
    }
    if (/\bimport\.meta\.env\b|\bwindow\.|\bdocument\.|\blocalStorage\b|from\s+['"](?!\.)/.test(text.replace(/^\s*\/\/.*$/gm, ''))) {
      throw new Error(`motor: src/${rel} usa el navegador, variables de Vite o paquetes externos; no puede ir a la función Edge`);
    }
  }
  return [...seen].sort();
}

const readme = (files) => `# Copia del motor para funciones Edge (F7.6 y F8)

Generada por \`node tools/engine-sync.mjs\` a partir de \`src/\`. **No se edita a mano**: \`npm run verify\` falla si difiere.
La usa \`supabase/functions/genesis-program-drafts\` para preparar borradores con el mismo código que el navegador, y las
funciones de correo de F8 (\`genesis-email-dispatch\`, \`genesis-email-unsubscribe\`, \`genesis-email-webhook\`) para
renderizar, simular o enviar y verificar firmas con el mismo código que la vista previa del Centro de mando.

${files.map((f) => `- \`${f}\``).join('\n')}
`;

function listTarget(dir = TARGET_ROOT, prefix = '') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const abs = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    return statSync(abs).isDirectory() ? listTarget(abs, rel) : [rel];
  });
}

// Diferencias entre src/ y la copia: archivos que faltan, sobran o cambian.
export function engineDiff() {
  const files = engineFiles();
  const expected = new Map(files.map((rel) => [rel, lf(readFileSync(resolve(SOURCE_ROOT, rel), 'utf8'))]));
  expected.set(HEADER_NOTE, readme(files));
  const present = new Set(listTarget());
  const problems = [];
  for (const [rel, text] of expected) {
    const abs = resolve(TARGET_ROOT, rel);
    if (!present.has(rel)) problems.push(`falta ${rel}`);
    else if (lf(readFileSync(abs, 'utf8')) !== text) problems.push(`difiere ${rel}`);
  }
  for (const rel of present) if (!expected.has(rel)) problems.push(`sobra ${rel}`);
  return { files, problems };
}

export function engineSync() {
  const files = engineFiles();
  if (existsSync(TARGET_ROOT)) rmSync(TARGET_ROOT, { recursive: true, force: true });
  for (const rel of files) {
    const abs = resolve(TARGET_ROOT, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, lf(readFileSync(resolve(SOURCE_ROOT, rel), 'utf8')));
  }
  writeFileSync(resolve(TARGET_ROOT, HEADER_NOTE), readme(files));
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--check')) {
    const { files, problems } = engineDiff();
    if (problems.length) {
      console.error(`Copia del motor desactualizada (${problems.join('; ')}). Ejecuta: node tools/engine-sync.mjs`);
      process.exit(1);
    }
    console.log(`Copia del motor idéntica a src/ (${files.length} archivos).`);
  } else {
    const files = engineSync();
    console.log(`Copia del motor regenerada en ${relative(REPO, TARGET_ROOT)} (${files.length} archivos).`);
  }
}
