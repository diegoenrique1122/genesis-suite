// Utilidades de la prueba A2.5. Todo apunta a genesis-a25; ninguna clave ni contraseña se imprime.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseCapture } from '../../../scripts/lab/lib.mjs';

export const REPO = resolve(import.meta.dirname, '..', '..', '..');
export const CONTAINER = 'supabase_db_genesis-a25';
const PSQL = ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q', '-F', '|', '-v', 'ON_ERROR_STOP=1'];

// Identidad inequívoca del destino. Aborta si no es genesis-a25.
export function assertTarget() {
  const lab = spawnSync('docker', ['inspect', CONTAINER, '--format', '{{index .Config.Labels "com.supabase.cli.project"}}'], { encoding: 'utf8' }).stdout.trim();
  if (lab !== 'genesis-a25') throw new Error(`Destino incorrecto: etiqueta de proyecto "${lab}"`);
  const port = spawnSync('docker', ['port', CONTAINER, '5432/tcp'], { encoding: 'utf8' }).stdout;
  if (!port.includes(':54422')) throw new Error('Destino incorrecto: puerto de DB distinto de 54422');
}

// Lee URL y claves del stack local en memoria (nunca se imprimen).
export function labEnv() {
  const out = supabaseCapture(['status', '-o', 'env'], { workdir: '.lab/a25' });
  const env = {};
  for (const line of out.split('\n')) {
    const m = line.match(/^([A-Z_]+)="?(.*?)"?\s*$/);
    if (m) env[m[1]] = m[2];
  }
  if (env.API_URL !== 'http://127.0.0.1:54421') throw new Error(`API_URL inesperada: ${env.API_URL}`);
  if (!env.ANON_KEY || !env.SERVICE_ROLE_KEY) throw new Error('El CLI no devolvió las claves locales.');
  return env;
}

// SQL como postgres en genesis-a25. Devuelve filas como arrays de texto.
export function sql(text, vars = {}) {
  assertTarget();
  const args = [...PSQL];
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`);
  const r = spawnSync('docker', args, { input: text, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`SQL falló: ${r.stderr.trim()}`);
  return r.stdout.split('\n').filter(Boolean).map((l) => l.split('|'));
}

export async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// Sesión SQL que retiene FOR UPDATE sobre la fila del programa hasta release().
export async function holdProgramLock(programId) {
  if (!/^[0-9a-f-]{36}$/.test(programId)) throw new Error('programId inválido');
  assertTarget();
  const p = spawn('docker', PSQL, { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; });
  const closed = new Promise((res) => p.on('close', res));
  p.stdin.write(`begin;\nselect 'HELD|'||pg_backend_pid()||'|'||id from public.athlete_programs where id='${programId}' for update;\n`);
  for (let i = 0; i < 100 && !out.includes('HELD|'); i++) await sleep(100);
  const m = out.match(/HELD\|(\d+)\|/);
  if (!m) { p.kill(); throw new Error(`No se obtuvo el bloqueo: ${err}`); }
  return {
    pid: Number(m[1]),
    async release() { p.stdin.write('commit;\n\\q\n'); await closed; },
  };
}

// Espera a que `count` backends estén bloqueados (Lock) ejecutando `fn`; devuelve pid, evento y bloqueadores.
export async function waitForLockWaiters(fn, count, timeoutMs = 20000) {
  const start = Date.now();
  let rows = [];
  while (Date.now() - start < timeoutMs) {
    rows = sql(`select pid, wait_event_type||':'||wait_event, array_to_string(pg_blocking_pids(pid),',') from pg_stat_activity where datname='postgres' and state='active' and wait_event_type='Lock' and pid<>pg_backend_pid() and query ilike '%${fn}%';`);
    if (rows.length >= count) break;
    await sleep(150);
  }
  return rows.map(([pid, event, blockers]) => ({ pid: Number(pid), event, blockers: blockers ? blockers.split(',').map(Number) : [] }));
}

export const results = [];
export function record(id, desc, expected, observed, ok) {
  results.push({ id, desc, expected, observed, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
}

export function writeReport(run) {
  const dir = resolve(REPO, '.lab', 'a25');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `results-${run}.json`);
  writeFileSync(file, JSON.stringify({ run, generated_at: new Date().toISOString(), results }, null, 2));
  return file;
}
