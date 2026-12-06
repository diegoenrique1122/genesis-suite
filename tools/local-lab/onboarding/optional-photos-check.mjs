// Ensayo de la corrección de fotos opcionales: migración + prueba en UNA transacción que siempre se revierte.
//   node tools/local-lab/onboarding/optional-photos-check.mjs --target local     (Docker genesis-f0, espejo de staging)
//   node tools/local-lab/onboarding/optional-photos-check.mjs --target staging   (solo tmavvpogmyhecocmhrtz, revertido)
// No persiste nada en ningún destino. No imprime claves.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..', '..', '..');
const STAGING_REF = 'tmavvpogmyhecocmhrtz';
const LAB = process.env.GENESIS_LAB || 'genesis-f0';
if (!['genesis-f0', 'genesis-f1', 'genesis-f2', 'genesis-f3', 'genesis-f4', 'genesis-f6'].includes(LAB)) { console.error(`ALTA: GENESIS_LAB="${LAB}" no admitido.`); process.exit(1); }
const CONTAINER = `supabase_db_${LAB}`;
const target = process.argv[process.argv.indexOf('--target') + 1];
const die = (m) => { console.error(`ALTA: ${m}`); process.exit(1); };
if (!['local', 'staging'].includes(target)) die('uso: --target local|staging');

// --installed: la corrección ya está aplicada; solo se ejecuta la prueba (sin anteponer la migración).
const installed = process.argv.includes('--installed');
const migration = installed ? '' : readFileSync(resolve(REPO, 'supabase/migrations/20261130170000_genesis_onboarding_optional_photos_restore.sql'), 'utf8')
  .split('\n').filter((l) => !/^\s*(begin|commit);\s*$/i.test(l)).join('\n');
const test = readFileSync(resolve(REPO, 'supabase/tests/onboarding/optional_photos_restore.sql'), 'utf8');
const sql = `${migration}\n${test}`;

let raw;
if (target === 'local') {
  const label = spawnSync('docker', ['inspect', CONTAINER, '--format', '{{index .Config.Labels "com.supabase.cli.project"}}'], { encoding: 'utf8' });
  if (label.status !== 0 || label.stdout.trim() !== LAB) die(`${CONTAINER} no es el laboratorio ${LAB}.`);
  const r = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-1', '-q'], { input: sql, encoding: 'utf8' });
  raw = `${r.stdout}\n${r.stderr}`;
} else {
  const refFile = resolve(REPO, 'supabase/.temp/project-ref');
  if (!existsSync(refFile) || readFileSync(refFile, 'utf8').trim() !== STAGING_REF) die(`el CLI no está enlazado a ${STAGING_REF}. Detenido.`);
  for (const v of ['SUPABASE_PROJECT_ID', 'SUPABASE_DB_URL', 'DATABASE_URL']) if (process.env[v]) die(`la variable ${v} está definida.`);
  mkdirSync(resolve(REPO, '.lab'), { recursive: true });
  const file = resolve(REPO, '.lab', `optional-photos-${process.pid}.sql`);
  writeFileSync(file, sql);
  try {
    const r = spawnSync(`npx --no-install supabase db query --linked -f "${file}"`, { cwd: REPO, encoding: 'utf8', shell: true });
    raw = `${r.stdout}\n${r.stderr}`;
  } finally {
    rmSync(file, { force: true });
  }
}

const m = raw.match(/F0_RESULTS_BEGIN([A-Za-z0-9+/=]+)F0_RESULTS_END/);
if (!m) die(`sin resultados: ${raw.split('\n').filter((l) => /ERROR|error/.test(l)).join(' ').slice(0, 600)}`);
const results = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
console.log(`ALTA · fotos opcionales · destino ${target === 'local' ? `Docker ${CONTAINER}` : STAGING_REF} · ${installed ? 'corrección ya instalada' : 'corrección aplicada dentro de la transacción'} · transacción revertida`);
for (const r of results) console.log(`  ${r.ok ? '✓' : '✗'} ${r.id.padEnd(4)} ${r.description}${r.ok ? '' : ` → ${r.detail ?? ''}`}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`ALTA · ${results.length - failed}/${results.length} correctas.`);
process.exit(failed === 0 ? 0 : 1);
