// Utilidades de la prueba A2.5. Todo apunta a genesis-a25; ninguna clave ni contraseña se imprime.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact, supabaseCapture } from '../../../scripts/lab/lib.mjs';
import { labConfig } from '../../../scripts/lab/a25-lib.mjs';

export const REPO = resolve(import.meta.dirname, '..', '..', '..');
// Destino configurable (A25_ID / A25_PORT_BASE); por defecto genesis-a25. Nunca el laboratorio histórico.
export const CFG = labConfig();
export const CONTAINER = CFG.dbContainer;
const PSQL = ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q', '-F', '|', '-v', 'ON_ERROR_STOP=1'];

// Identidad inequívoca del destino. Aborta si no es genesis-a25.
export function assertTarget() {
  const lab = spawnSync('docker', ['inspect', CONTAINER, '--format', '{{index .Config.Labels "com.supabase.cli.project"}}'], { encoding: 'utf8' }).stdout.trim();
  if (lab !== CFG.id) throw new Error(`Destino incorrecto: etiqueta de proyecto "${lab}" (se esperaba ${CFG.id})`);
  const port = spawnSync('docker', ['port', CONTAINER, '5432/tcp'], { encoding: 'utf8' }).stdout;
  if (!port.includes(`:${CFG.db}`)) throw new Error(`Destino incorrecto: puerto de DB distinto de ${CFG.db}`);
}

// Lee URL y claves del stack local en memoria (nunca se imprimen).
export function labEnv() {
  const out = supabaseCapture(['status', '-o', 'env'], { workdir: CFG.workdir });
  const env = {};
  for (const line of out.split('\n')) {
    const m = line.match(/^([A-Z_]+)="?(.*?)"?\s*$/);
    if (m) env[m[1]] = m[2];
  }
  if (env.API_URL !== CFG.apiUrl) throw new Error(`API_URL inesperada: ${env.API_URL}`);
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

// Sesión psql independiente (una transacción propia) para probar concurrencia. Devuelve { code, out, err, ms }.
// Sin ON_ERROR_STOP=1 el código de salida no reflejaría un error: la base de PSQL ya lo incluye.
export function runSession(text) {
  assertTarget();
  const t0 = Date.now();
  const p = spawn('docker', PSQL, { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; });
  p.stdin.end(text);
  return new Promise((res) => p.on('close', (code) => res({ code, out: out.trim(), err: err.trim(), ms: Date.now() - t0 })));
}

export const results = [];
export function record(id, desc, expected, observed, ok) {
  const row = { id, desc, expected: redact(expected), observed: redact(observed), ok };
  results.push(row);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${row.expected} | observado: ${row.observed}`);
}

export function writeReport(run, extra = {}) {
  const dir = resolve(REPO, CFG.workdir);
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `results-${run}.json`);
  writeFileSync(file, JSON.stringify({ run, lab: CFG.id, generated_at: new Date().toISOString(), ...extra, results }, null, 2));
  return file;
}
