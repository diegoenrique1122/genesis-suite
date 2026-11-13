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

// Elimina claves, tokens y contraseñas de cualquier texto antes de mostrarlo. El CLI de Supabase
// imprime las claves del stack local al arrancar; esta función se aplica a toda salida que se muestre.
const REDACTED = '[REDACTADO]';
export function redact(text) {
  return String(text ?? '')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, REDACTED)
    .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, REDACTED)
    .replace(/("(?:JWT_SECRET|SECRET_KEY|SERVICE_ROLE_KEY|ANON_KEY|PUBLISHABLE_KEY|S3_PROTOCOL_ACCESS_KEY_(?:ID|SECRET))"\s*:\s*")[^"]*/g, `$1${REDACTED}`)
    .replace(/^((?:JWT_SECRET|SECRET_KEY|SERVICE_ROLE_KEY|ANON_KEY|PUBLISHABLE_KEY|DB_URL)=).*/gm, `$1${REDACTED}`)
    .replace(/(postgres(?:ql)?:\/\/[^:/\s"]+:)[^@\s"]+@/g, `$1${REDACTED}@`);
}

// Ejecuta el CLI de Supabase local. La salida se captura y solo se muestra redactada.
export function supabase(args, { workdir } = {}) {
  let full;
  try {
    full = buildArgs(args, workdir);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const r = spawnSync('npx', ['--no-install', 'supabase', ...full], { encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.stdout) process.stdout.write(redact(r.stdout));
  if (r.stderr) process.stderr.write(redact(r.stderr));
  if (r.status !== 0) {
    console.error(`LAB: falló "supabase ${args.join(' ')}" (código ${r.status}).`);
    process.exit(r.status ?? 1);
  }
}

// Ejecuta el CLI y devuelve stdout sin mostrarlo (para leer claves locales en memoria).
export function supabaseCapture(args, { workdir } = {}) {
  const full = buildArgs(args, workdir);
  const r = spawnSync('npx', ['--no-install', 'supabase', ...full], { encoding: 'utf8', shell: true });
  if (r.status !== 0) throw new Error(`LAB: falló "supabase ${args.join(' ')}" (código ${r.status}). ${redact(r.stderr).slice(-300)}`);
  return r.stdout;
}
