// Arnés de F0: destinos permitidos y ejecución de pruebas SQL sin residuos.
// Solo dos clases de destino: un laboratorio Docker local de la lista (genesis-f0 por defecto; genesis-f1 con
// GENESIS_LAB=genesis-f1) y el proyecto de revisión tmavvpogmyhecocmhrtz.
// Nunca imprime claves ni contraseñas (toda salida pasa por redact()).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { linkedQuery } from './linked-query.mjs';

export const REPO = resolve(import.meta.dirname, '..', '..');
const LABS = Object.freeze({
  'genesis-f0': { id: 'genesis-f0', api: 54461, db: 54462, container: 'supabase_db_genesis-f0', workdir: '.lab/f0', config: 'tools/local-lab/f0/config.toml' },
  'genesis-f1': { id: 'genesis-f1', api: 54481, db: 54482, container: 'supabase_db_genesis-f1', workdir: '.lab/f1', config: 'tools/local-lab/f1/config.toml' },
  'genesis-f2': { id: 'genesis-f2', api: 54491, db: 54492, container: 'supabase_db_genesis-f2', workdir: '.lab/f2lab', config: 'tools/local-lab/f2/config.toml' },
  'genesis-f3': { id: 'genesis-f3', api: 54501, db: 54502, container: 'supabase_db_genesis-f3', workdir: '.lab/f3lab', config: 'tools/local-lab/f3/config.toml' },
  'genesis-f4': { id: 'genesis-f4', api: 54511, db: 54512, container: 'supabase_db_genesis-f4', workdir: '.lab/f4lab', config: 'tools/local-lab/f4/config.toml' },
  'genesis-f5': { id: 'genesis-f5', api: 54521, db: 54522, container: 'supabase_db_genesis-f5', workdir: '.lab/f5lab', config: 'tools/local-lab/f5/config.toml' },
  'genesis-f6': { id: 'genesis-f6', api: 54531, db: 54532, container: 'supabase_db_genesis-f6', workdir: '.lab/f6lab', config: 'tools/local-lab/f6/config.toml' },
  'genesis-f7': { id: 'genesis-f7', api: 54541, db: 54542, container: 'supabase_db_genesis-f7', workdir: '.lab/f7lab', config: 'tools/local-lab/f7/config.toml' },
  'genesis-f8': { id: 'genesis-f8', api: 54551, db: 54552, container: 'supabase_db_genesis-f8', workdir: '.lab/f8lab', config: 'tools/local-lab/f8/config.toml' },
  // Copia restaurada de un respaldo de producción (tools/release/restore-rehearse.mjs, puertos 5447x). Desechable; sin correo,
  // Realtime ni funciones; los arneses solo crean y borran sus propias cuentas sintéticas.
  'genesis-restore': { id: 'genesis-restore', api: 54471, db: 54472, container: 'supabase_db_genesis-restore', workdir: '.lab/restore', config: 'tools/local-lab/f0/config.toml' },
});
const selectedLab = process.env.GENESIS_LAB || 'genesis-f0';
if (!LABS[selectedLab]) throw new Error(`GENESIS_LAB="${selectedLab}" no es un laboratorio admitido (${Object.keys(LABS).join(', ')}).`);
// Nombre histórico: describe el laboratorio local elegido, no solo el de F0.
export const F0_LAB = Object.freeze({ ...LABS[selectedLab] });
export const STAGING = Object.freeze({ ref: 'tmavvpogmyhecocmhrtz', name: 'genesis-f5-review' });

// Variables que podrían redirigir el CLI hacia otro proyecto.
const REDIRECTING_ENV = ['SUPABASE_PROJECT_ID', 'SUPABASE_PROJECT_REF', 'SUPABASE_DB_URL', 'DATABASE_URL', 'SUPABASE_YES'];

export function fail(message) {
  console.error(`F0: ${redact(message)}`);
  process.exit(1);
}

// Comprueba que el CLI de esta copia de trabajo está enlazado SOLO al proyecto de revisión.
export function assertStagingLink() {
  for (const name of REDIRECTING_ENV) {
    if (process.env[name]) throw new Error(`la variable ${name} está definida; desactívala antes de operar contra el remoto.`);
  }
  const refFile = resolve(REPO, 'supabase/.temp/project-ref');
  const linkedFile = resolve(REPO, 'supabase/.temp/linked-project.json');
  if (!existsSync(refFile)) throw new Error('no hay supabase/.temp/project-ref: el CLI no está enlazado.');
  const ref = readFileSync(refFile, 'utf8').trim();
  if (ref !== STAGING.ref) throw new Error(`el CLI está enlazado a "${ref}", no a ${STAGING.ref}. Detenido.`);
  if (existsSync(linkedFile)) {
    const linked = JSON.parse(readFileSync(linkedFile, 'utf8'));
    if (linked.ref !== STAGING.ref || linked.name !== STAGING.name) {
      throw new Error(`linked-project.json no coincide con ${STAGING.name} (${STAGING.ref}). Detenido.`);
    }
  }
  return ref;
}

function docker(args, input) {
  const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`docker no responde: ${r.error.message}`);
  return r;
}

// Identidad inequívoca del laboratorio local antes de cualquier SQL.
export function assertLocalTarget() {
  const label = docker(['inspect', F0_LAB.container, '--format', '{{index .Config.Labels "com.supabase.cli.project"}}']);
  if (label.status !== 0) throw new Error(`${F0_LAB.container} no existe o no está en marcha (npm run lab:f0:up).`);
  if (label.stdout.trim() !== F0_LAB.id) throw new Error(`destino incorrecto: etiqueta "${label.stdout.trim()}" (se esperaba ${F0_LAB.id}).`);
  const port = docker(['port', F0_LAB.container, '5432/tcp']);
  if (port.status !== 0 || !port.stdout.includes(`:${F0_LAB.db}`)) throw new Error(`destino incorrecto: el puerto de la base no es ${F0_LAB.db}.`);
}

// psql dentro del contenedor local. single=true ejecuta todo el texto en una sola transacción (-1).
export function psqlLocal(sqlText, { single = true, tuples = true } = {}) {
  assertLocalTarget();
  const args = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'];
  if (single) args.push('-1');
  if (tuples) args.push('-At', '-F', '|');
  const r = docker(args, sqlText);
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

export function queryLocal(sqlText) {
  const r = psqlLocal(sqlText, { single: false });
  if (r.status !== 0) throw new Error(`SQL local falló: ${redact(r.stderr).trim().slice(0, 600)}`);
  return r.stdout.split('\n').filter(Boolean).map((line) => line.split('|'));
}

// Consulta al proyecto de revisión mediante el CLI (API de gestión). Comprueba el enlace antes de cada llamada.
export function queryStaging({ sql, file }) {
  assertStagingLink();
  // El SQL viaja siempre en un archivo: una consulta de varias líneas no sobrevive al intérprete de órdenes de Windows.
  let path = file;
  if (!path) {
    mkdirSync(resolve(REPO, F0_LAB.workdir), { recursive: true });
    path = resolve(REPO, F0_LAB.workdir, `query-${process.pid}-${Date.now()}.sql`);
    writeFileSync(path, sql);
  }
  if (!/^[\w:\\/. -]+$/.test(path)) throw new Error(`ruta de consulta no admitida: ${path}`);
  try {
    const r = linkedQuery(path, { cwd: REPO, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, SUPABASE_YES: '' } });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  } finally {
    if (!file) rmSync(path, { force: true });
  }
}

// Filas de una consulta de solo lectura en staging (JSON del CLI).
export function rowsStaging(sql) {
  const r = queryStaging({ sql });
  const text = r.stdout.trim();
  const start = text.indexOf('{');
  if (r.status !== 0 || start < 0) throw new Error(`consulta a staging falló: ${redact(r.stderr || r.stdout).trim().slice(0, 600)}`);
  return JSON.parse(text.slice(start)).rows ?? [];
}

// URL y claves del stack local elegido, solo en memoria (nunca se imprimen ni se escriben en disco).
export function localKeys() {
  assertLocalTarget();
  const r = spawnSync(`npx --no-install supabase status -o env --workdir ${F0_LAB.workdir}`, { cwd: REPO, encoding: 'utf8', shell: true });
  if (r.status !== 0) throw new Error(`supabase status falló: ${redact(r.stderr).slice(-300)}`);
  const env = {};
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^([A-Z_]+)="?(.*?)"?\s*$/);
    if (m) env[m[1]] = m[2];
  }
  if (env.API_URL !== `http://127.0.0.1:${F0_LAB.api}`) throw new Error(`API local inesperada: ${env.API_URL}`);
  if (!env.ANON_KEY || !env.SERVICE_ROLE_KEY) throw new Error('el CLI no devolvió las claves locales.');
  return { apiUrl: env.API_URL, anonKey: env.ANON_KEY, serviceKey: env.SERVICE_ROLE_KEY };
}

// Los resultados de una suite viajan codificados en base64 dentro de la excepción final que
// revierte la transacción: así el texto sobrevive a cualquier nivel de escape del CLI o de psql.
const MARKER = /F0_RESULTS_BEGIN([A-Za-z0-9+/=]+)F0_RESULTS_END/;
export function extractResults(rawText) {
  const m = String(rawText ?? '').match(MARKER);
  if (!m) return null;
  return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
}
