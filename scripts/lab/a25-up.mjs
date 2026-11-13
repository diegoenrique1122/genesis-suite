// Levanta el laboratorio aislado genesis-a25 (F5.2). Nunca toca genesis-local-lab ni el remoto.
// Orden: Docker -> workdir generado -> start -> identidad del destino -> esquema (solo estructura,
// copiado del laboratorio histórico) -> A2.1-A2.3 (solo si faltan). No usa db reset.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dockerOrExit, supabase } from './lib.mjs';

const REPO = resolve(import.meta.dirname, '..', '..');
const WORKDIR = '.lab/a25';
const A25 = 'supabase_db_genesis-a25';
const HISTORIC = 'supabase_db_genesis-local-lab';
const MIGRATIONS = [
  '20261024234025_genesis_nutrition_domain_a21.sql',
  '20261030211351_genesis_nutrition_authoring_a22.sql',
  '20261031000001_genesis_nutrition_selection_a23.sql',
];

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
const psql = (container, sql) => run('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], { input: sql });
const psqlFile = (container, sql) => run('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-1', '-q'], { input: sql });
const fail = (msg) => { console.error(`A25: ${msg}`); process.exit(1); };
const label = (c) => run('docker', ['inspect', c, '--format', '{{index .Config.Labels "com.supabase.cli.project"}}']).stdout.trim();
const running = (c) => run('docker', ['ps', '--format', '{{.Names}}']).stdout.split('\n').includes(c);

dockerOrExit();

mkdirSync(resolve(REPO, WORKDIR, 'supabase', 'migrations'), { recursive: true });
copyFileSync(resolve(REPO, 'tools/local-lab/a25/config.toml'), resolve(REPO, WORKDIR, 'supabase/config.toml'));
if (!/^project_id = "genesis-a25"$/m.test(readFileSync(resolve(REPO, WORKDIR, 'supabase/config.toml'), 'utf8'))) fail('config sin project_id genesis-a25.');

if (running(A25)) console.log('A25: el stack ya está en marcha; se reutiliza.');
else supabase(['start'], { workdir: WORKDIR });

// Identidad inequívoca del destino antes de cargar SQL.
if (label(A25) !== 'genesis-a25') fail(`el contenedor ${A25} no pertenece al proyecto genesis-a25.`);
if (!run('docker', ['port', A25, '5432/tcp']).stdout.includes(':54422')) fail('el puerto de la base de destino no es 54422.');
console.log('A25: destino verificado (proyecto genesis-a25, puerto 54422).');

const hasBase = psql(A25, "select to_regclass('public.users_master') is not null;").stdout.trim() === 't';
if (!hasBase) {
  if (!running(HISTORIC)) fail('el laboratorio histórico no está en marcha: no hay origen para el esquema.');
  const dump = run('docker', ['exec', HISTORIC, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '--no-owner', '--schema=public', '--schema=private']);
  if (dump.status !== 0) fail('pg_dump (solo lectura) falló en el laboratorio histórico.');
  const raw = dump.stdout;
  writeFileSync(resolve(REPO, WORKDIR, 'schema.raw.sql'), raw);
  // El stack nuevo ya trae el esquema public y los privilegios por defecto de Supabase.
  const filtered = raw.split('\n')
    .filter((l) => l !== 'CREATE SCHEMA public;' && !l.startsWith('COMMENT ON SCHEMA public') && !l.startsWith('ALTER DEFAULT PRIVILEGES'))
    .join('\n');
  writeFileSync(resolve(REPO, WORKDIR, 'schema.filtered.sql'), filtered);
  const load = psqlFile(A25, filtered);
  if (load.status !== 0) fail(`la carga del esquema falló (transacción revertida):\n${load.stderr}`);
  console.log('A25: esquema base cargado (solo estructura, 0 filas).');
} else console.log('A25: esquema base ya presente; no se recarga.');

const hasNutrition = psql(A25, "select count(*) from pg_tables where tablename like 'athlete_nutrition%';").stdout.trim() !== '0';
if (!hasNutrition) {
  for (const f of MIGRATIONS) {
    const sql = readFileSync(resolve(REPO, 'supabase/migrations', f), 'utf8');
    const r = psqlFile(A25, sql);
    if (r.status !== 0) fail(`falló ${f}:\n${r.stderr}`);
    console.log(`A25: instalada ${f} (sha256 ${createHash('sha256').update(sql).digest('hex').slice(0, 16)}…)`);
  }
} else console.log('A25: nutrición ya instalada; no se reinstala.');

console.log('A25: listo. Ejecuta: npm run lab:a25:test');
