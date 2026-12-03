// `supabase db query --linked -f <archivo>` con reintento ACOTADO solo para el fallo transitorio de la API de gestión al
// preparar el rol de acceso del CLI (LegacyDbConfigLoginRoleStatusError con 5xx, p. ej. 502 de Cloudflare delante de la API).
// Ese fallo ocurre ANTES de enviar el SQL, así que repetir es seguro también para escrituras: no hay ejecución parcial.
// Cualquier otro error (SQL, permisos, red durante la consulta) se devuelve tal cual, sin reintentar.
import { spawnSync } from 'node:child_process';

export const TRANSIENT_LOGIN_ROLE = /LegacyDbConfigLoginRoleStatusError[^\n]*status 5\d\d/;
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** @returns {{ status: number|null, stdout: string, stderr: string, attempts: number }} */
export function linkedQuery(file, { cwd, env, maxBuffer = 256 * 1024 * 1024, attempts = 4 } = {}) {
  let r;
  for (let i = 1; i <= attempts; i += 1) {
    r = spawnSync(`npx --no-install supabase db query --linked -f "${file}"`, { cwd, shell: true, encoding: 'utf8', maxBuffer, env });
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    if (r.status === 0 || !TRANSIENT_LOGIN_ROLE.test(out) || i === attempts) {
      return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', attempts: i };
    }
    pause(2000 * i);
  }
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', attempts };
}
