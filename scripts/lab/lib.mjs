// Utilidades de los laboratorios locales de Genesis. Solo operan contra Supabase local (Docker).
import { spawnSync } from 'node:child_process';
import { resolve, relative, isAbsolute } from 'node:path';

// Subcomandos y banderas que apuntan al proyecto remoto: nunca se permiten aquí.
const FORBIDDEN = ['link', 'unlink', 'push', 'reset', '--linked', '--db-url', '--project-ref', '--no-backup'];
// Lista cerrada de comandos. `db reset` y `stop --no-backup` (borran datos) no están incluidos.
const ALLOWED = [['start'], ['stop'], ['status']];

const REPO = resolve(import.meta.dirname, '..', '..');
const LAB_ROOT = resolve(REPO, '.lab');

export function dockerOrExit() {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    console.error('LAB: el demonio de Docker no responde. Abre Docker Desktop y vuelve a ejecutar.');
    process.exit(1);
  }
  console.log(`LAB: Docker OK (servidor ${r.stdout.trim()}).`);
}

function buildArgs(args, workdir) {
  const positional = args.filter((a) => !a.startsWith('-'));
  const allowed = ALLOWED.some((cmd) => cmd.every((w, i) => positional[i] === w));
  if (args.some((a) => FORBIDDEN.includes(a)) || positional.some((a) => FORBIDDEN.includes(a)) || !allowed) {
    throw new Error(`LAB: comando de supabase no permitido: ${args.join(' ')}`);
  }
  if (!workdir) return args;
  const abs = resolve(REPO, workdir);
  const rel = relative(LAB_ROOT, abs);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`LAB: workdir fuera de .lab/: ${workdir}`);
  }
  return ['--workdir', abs, ...args];
}

// Ejecuta el CLI de Supabase local mostrando su salida.
export function supabase(args, { workdir } = {}) {
  let full;
  try {
    full = buildArgs(args, workdir);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const r = spawnSync('npx', ['--no-install', 'supabase', ...full], { stdio: 'inherit', shell: true });
  if (r.status !== 0) {
    console.error(`LAB: falló "supabase ${args.join(' ')}" (código ${r.status}).`);
    process.exit(r.status ?? 1);
  }
}

// Ejecuta el CLI y devuelve stdout sin mostrarlo (para leer claves locales en memoria).
export function supabaseCapture(args, { workdir } = {}) {
  const full = buildArgs(args, workdir);
  const r = spawnSync('npx', ['--no-install', 'supabase', ...full], { encoding: 'utf8', shell: true });
  if (r.status !== 0) throw new Error(`LAB: falló "supabase ${args.join(' ')}" (código ${r.status}).`);
  return r.stdout;
}
