// Lints only the .js/.jsx/.mjs files that differ from origin/beta:
// committed changes, staged/unstaged changes and new untracked files.
// Run `npm run lint` for the full-repo lint.
//
// What is actually checked (see eslint.config.js): the rule set (recommended, react-hooks, react-refresh) is attached
// only to `**/*.{js,jsx}`. `.mjs` files are passed to ESLint too, but no config object with rules matches them, so for
// `.mjs` ESLint only PARSES them: syntax errors fail, unused/undefined variables and the other rules are NOT checked.
//
// The base ref is required (default `origin/beta`, override with LINT_CHANGED_BASE=<ref>). If the base ref is not available (shallow or single-branch clone, no fetch) this script
// FAILS with exit code 1 instead of silently checking only uncommitted files, because that would approve confirmed
// committed changes without looking at them. Fix: `git fetch origin beta`.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

// Base de comparación: por defecto origin/beta. Otra rama (p. ej. el tronco de desarrollo origin/rebuild/core-architecture) se elige con la
// variable de entorno LINT_CHANGED_BASE; el script nunca adivina una base alternativa si la elegida no existe.
const BASE_REF = (process.env.LINT_CHANGED_BASE || '').trim() || 'origin/beta';
const LINTABLE = /\.(?:js|jsx|mjs)$/;

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

// -z gives NUL-separated, unquoted paths, so spaces and accents are safe.
function gitList(args, cwd) {
  return git(args, cwd).split('\0').filter(Boolean);
}

function refExists(ref, cwd) {
  try {
    git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd);
    return true;
  } catch {
    return false;
  }
}

const root = git(['rev-parse', '--show-toplevel'], process.cwd()).trim();
const candidates = new Set();

if (!refExists(BASE_REF, root)) {
  console.error(
    `lint-changed: FAILED - base ref ${BASE_REF} is not available here (shallow or single-branch clone, or no fetch). ` +
    `Committed changes cannot be compared, so nothing is approved. Fetch it (for example \`git fetch origin ${BASE_REF.replace(/^origin\//, '')}\`) or set LINT_CHANGED_BASE to a ref that exists, and retry.`
  );
  process.exit(1);
}

gitList(['diff', '--name-only', '-z', '--diff-filter=ACMR', `${BASE_REF}...HEAD`], root)
  .forEach((file) => candidates.add(file));

gitList(['diff', '--name-only', '-z', '--diff-filter=ACMR', 'HEAD'], root)
  .forEach((file) => candidates.add(file));
gitList(['ls-files', '-z', '--others', '--exclude-standard'], root)
  .forEach((file) => candidates.add(file));

const files = [...candidates]
  .filter((file) => LINTABLE.test(file) && existsSync(path.join(root, file)))
  .sort();

if (files.length === 0) {
  console.log(`lint-changed: no changed .js/.jsx/.mjs files vs ${BASE_REF}; nothing to lint.`);
  process.exit(0);
}

console.log(`lint-changed: linting ${files.length} file(s) changed vs ${BASE_REF}:`);
files.forEach((file) => console.log(`  ${file}`));

// Run ESLint through node itself: no .cmd shim, no shell, same on Windows and Linux.
const eslintBin = path.join(root, 'node_modules', 'eslint', 'bin', 'eslint.js');
if (!existsSync(eslintBin)) {
  console.error('lint-changed: ESLint is not installed (run npm ci first).');
  process.exit(1);
}

const result = spawnSync(process.execPath, [eslintBin, ...files], { cwd: root, stdio: 'inherit' });
process.exit(result.status ?? 1);
