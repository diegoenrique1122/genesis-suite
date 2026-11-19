// Verificación de scripts/lint-changed.mjs sin tocar este repositorio: se ejecuta en repositorios Git temporales.
// Caso principal: si falta la referencia base (origin/beta), debe FALLAR con un mensaje claro, aunque haya cambios confirmados,
// en lugar de aprobar mirando solo los archivos sin confirmar.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve(import.meta.dirname, 'lint-changed.mjs');
const run = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const lint = (cwd, env = {}) => {
  const base = { ...process.env };
  delete base.LINT_CHANGED_BASE;
  return spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8', env: { ...base, ...env } });
};

function tempRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'lint-changed-'));
  run(dir, 'init', '-q');
  writeFileSync(path.join(dir, 'base.txt'), 'base\n');
  run(dir, 'add', '.');
  run(dir, 'commit', '-q', '-m', 'base');
  return dir;
}
const commitFile = (dir, name, text) => {
  mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  writeFileSync(path.join(dir, name), text);
  run(dir, 'add', '.');
  run(dir, 'commit', '-q', '-m', `add ${name}`);
};

const dirs = [];
try {
  // 1. Falta origin/beta y hay un cambio .js CONFIRMADO: falla, con mensaje claro y sin aprobar.
  const a = tempRepo(); dirs.push(a);
  commitFile(a, 'src/changed.js', 'export const x = 1;\n');
  const ra = lint(a);
  assert.equal(ra.status, 1, 'sin origin/beta debe terminar con código 1');
  assert.match(ra.stderr, /FAILED/, 'el mensaje debe decir que falló');
  assert.match(ra.stderr, /origin\/beta/, 'el mensaje debe nombrar la referencia que falta');
  assert.match(ra.stderr, /git fetch origin beta/, 'el mensaje debe indicar cómo corregirlo');
  assert.doesNotMatch(ra.stdout, /nothing to lint|linting/, 'no debe aprobar ni listar archivos sin la referencia');

  // 2. Falta origin/beta y no hay ningún cambio .js: también falla (no se puede afirmar que no hay cambios).
  const b = tempRepo(); dirs.push(b);
  const rb = lint(b);
  assert.equal(rb.status, 1, 'sin origin/beta falla aunque no haya archivos .js');
  assert.doesNotMatch(rb.stdout, /nothing to lint/);

  // 3. Con la referencia presente y solo cambios no lintables, aprueba con el mensaje esperado.
  const c = tempRepo(); dirs.push(c);
  run(c, 'update-ref', 'refs/remotes/origin/beta', 'HEAD');
  commitFile(c, 'notes.txt', 'solo texto\n');
  const rc = lint(c);
  assert.equal(rc.status, 0, 'con la referencia y sin .js/.jsx/.mjs cambiados debe aprobar');
  assert.match(rc.stdout, /nothing to lint/);

  // 4. Con la referencia presente, el cambio .js confirmado SÍ se considera (aquí falla después por no haber ESLint instalado en el repositorio temporal).
  const d = tempRepo(); dirs.push(d);
  run(d, 'update-ref', 'refs/remotes/origin/beta', 'HEAD');
  commitFile(d, 'src/changed.js', 'export const x = 1;\n');
  const rd = lint(d);
  assert.match(rd.stdout, /linting 1 file\(s\)/, 'el archivo confirmado debe entrar en la lista');
  assert.match(rd.stdout, /src\/changed\.js/);
  assert.equal(rd.status, 1, 'sin ESLint en el repositorio temporal debe fallar, no aprobar');
  assert.match(rd.stderr, /ESLint is not installed/);

  // 5b. Base elegida con LINT_CHANGED_BASE: se usa esa referencia (p. ej. el tronco de desarrollo) y el cambio confirmado entra en la lista.
  const e = tempRepo(); dirs.push(e);
  run(e, 'update-ref', 'refs/remotes/origin/rebuild/core-architecture', 'HEAD');
  commitFile(e, 'src/changed.js', 'export const x = 1;\n');
  const re = lint(e, { LINT_CHANGED_BASE: 'origin/rebuild/core-architecture' });
  assert.match(re.stdout, /linting 1 file\(s\) changed vs origin\/rebuild\/core-architecture/, 'usa la base elegida');
  assert.match(re.stdout, /src\/changed\.js/);
  // Sin origin/beta en ese repositorio y SIN la variable: sigue fallando (la base por defecto no se sustituye sola).
  const reDefault = lint(e);
  assert.equal(reDefault.status, 1, 'sin la variable se exige origin/beta');
  assert.match(reDefault.stderr, /origin\/beta/);
  // Base elegida que NO existe: falla nombrando esa base, nunca recurre a otra.
  const rMissing = lint(e, { LINT_CHANGED_BASE: 'origin/no-existe' });
  assert.equal(rMissing.status, 1);
  assert.match(rMissing.stderr, /base ref origin\/no-existe is not available/);
  assert.match(rMissing.stderr, /git fetch origin no-existe/);
  assert.doesNotMatch(rMissing.stdout, /nothing to lint|linting/);
  // Variable vacía o con espacios: equivale a no definirla.
  assert.match(lint(e, { LINT_CHANGED_BASE: '   ' }).stderr, /base ref origin\/beta is not available/);

  // 5. La documentación del propio script dice cómo se tratan los .mjs (solo análisis sintáctico).
  const text = execFileSync(process.execPath, ['-e', `process.stdout.write(require('node:fs').readFileSync(${JSON.stringify(SCRIPT)}, 'utf8'))`], { encoding: 'utf8' });
  assert.match(text, /\.mjs.*only PARSES|only PARSES/s, 'debe documentar que los .mjs solo se analizan sintácticamente');
  assert.doesNotMatch(text, /ESLint rules apply to \.mjs/i);
  console.log('verify-lint-changed OK');
} finally {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
}
