// Utilidades del laboratorio local de Genesis. Solo opera contra Supabase local (Docker).
import { spawnSync } from 'node:child_process';

// Subcomandos y banderas que apuntan al proyecto remoto: nunca se permiten aquí.
const FORBIDDEN = ['link', 'unlink', 'push', '--linked', '--db-url', '--project-ref'];
// Único conjunto de comandos que el laboratorio puede lanzar.
const ALLOWED = new Set(['start', 'stop', 'status', 'db reset']);

export function dockerOrExit() {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    console.error('LAB: el demonio de Docker no responde. Abre Docker Desktop y vuelve a ejecutar.');
    process.exit(1);
  }
  console.log(`LAB: Docker OK (servidor ${r.stdout.trim()}).`);
}

export function supabase(args) {
  const bad = args.find((a) => FORBIDDEN.includes(a));
  const cmd = args.filter((a) => !a.startsWith('-')).join(' ');
  if (bad || !ALLOWED.has(cmd)) {
    console.error(`LAB: comando de supabase no permitido: ${args.join(' ')}`);
    process.exit(1);
  }
  const r = spawnSync('npx', ['--no-install', 'supabase', ...args], { stdio: 'inherit', shell: true });
  if (r.status !== 0) {
    console.error(`LAB: falló "supabase ${args.join(' ')}" (código ${r.status}).`);
    process.exit(r.status ?? 1);
  }
}
