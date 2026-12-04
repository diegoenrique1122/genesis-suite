// D13 · Ciclo aplicar → reaplicar → revertir → revertir → reaplicar de 20261204031242_genesis_time_zone_catalog_d13 en Docker.
//   GENESIS_LAB=genesis-f4 node scripts/lab/d13-migration-cycle.mjs
// Comprueba sobre el catálogo del laboratorio (F4 aplicada, D13 sin aplicar):
//   - la reversión devuelve la huella de catálogo EXACTA del estado base (mismos cuerpos de F3/F4, permisos e índices);
//   - aplicar dos veces y revertir dos veces se rechazan sin cambios;
//   - reaplicar deja la misma huella que la primera aplicación;
//   - los datos de personas no cambian (recuentos y huella de tablas de origen iguales antes y después).
// Termina en el estado base (D13 sin aplicar) salvo D13_END_APPLIED=1.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f4') fail('el ciclo de D13 se ejecuta en el laboratorio genesis-f4 (GENESIS_LAB=genesis-f4).');
const NAME = '20261204031242_genesis_time_zone_catalog_d13';
const MIGRATION = readFileSync(resolve(REPO, `supabase/migrations/${NAME}.sql`), 'utf8');
const REVERT = readFileSync(resolve(REPO, `supabase/rollbacks/${NAME}.revert.sql`), 'utf8');
const FP = readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ');
const DATA = `select concat_ws('|', (select count(*) from public.athletes_profile), (select count(*) from public.coaches_profile),
  (select count(*) from public.athlete_programs), (select count(*) from public.chat_messages), (select count(*) from public.daily_logs),
  (select count(*) from private.discipline_day_events), (select count(*) from private.discipline_training_schedules),
  (select count(*) from private.triage_decisions), (select count(*) from private.triage_events),
  (select md5(coalesce(string_agg(id::text || ':' || coalesce(time_zone, ''), ',' order by id), '')) from private.discipline_training_schedules),
  (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d))`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const q = (sql) => queryLocal(sql.replace(/\s+/g, ' '))[0].join('|');
const fingerprint = () => q(FP);
const data = () => q(DATA);
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const applied = () => queryLocal("select to_regclass('private.genesis_time_zone_names') is not null")[0][0] === 't';
const err = (r) => (r.stderr.match(/ERROR:\s+([A-Z0-9_]+)/) ?? [])[1] ?? r.stderr.slice(0, 200);

const report = { at: new Date().toISOString(), lab: F0_LAB.id };
try {
  console.log(`D13 · ciclo de la migración en Docker ${F0_LAB.id}`);
  if (applied()) fail('D13 ya está aplicada: el ciclo empieza en el estado base.');
  const base = fingerprint();
  const baseData = data();
  report.base = base;

  let r = run(MIGRATION);
  check('C.1', 'Aplicar sobre el estado base (comprobaciones internas de la migración en verde)', r.status === 0 && applied(), r.stderr);
  const after = fingerprint();
  report.after = after;
  check('C.2', 'La huella de catálogo cambia (tabla, funciones y cuerpos nuevos) y los datos de personas no', after !== base && data() === baseData, `${data()} vs ${baseData}`);

  r = run(MIGRATION);
  check('C.3', 'Reaplicar se rechaza (GENESIS_D13_PREFLIGHT_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_D13_PREFLIGHT_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === after, err(r));

  r = run(REVERT);
  check('C.4', 'Revertir devuelve la huella EXACTA del estado base (cuerpos de F3/F4, permisos, tablas e índices)', r.status === 0 && !applied() && fingerprint() === base, r.stderr || fingerprint());
  check('C.5', 'Datos de personas idénticos tras revertir', data() === baseData, `${data()} vs ${baseData}`);

  r = run(REVERT);
  check('C.6', 'Revertir dos veces se rechaza (GENESIS_D13_NOT_APPLIED) sin cambios', r.status !== 0 && /GENESIS_D13_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, err(r));

  r = run(MIGRATION);
  check('C.7', 'Reaplicar tras revertir deja la MISMA huella que la primera aplicación', r.status === 0 && fingerprint() === after, r.stderr || fingerprint());

  if (process.env.D13_END_APPLIED !== '1') {
    r = run(REVERT);
    check('C.8', 'Fin: laboratorio en el estado base', r.status === 0 && fingerprint() === base && data() === baseData, r.stderr);
  }
} catch (error) {
  check('C.X', 'ejecución del ciclo', false, error.message);
} finally {
  report.results = results;
  mkdirSync(resolve(REPO, '.lab/d13'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/d13/migration-cycle.json'), JSON.stringify(report, null, 2));
  const ok = results.filter((x) => x.ok).length;
  console.log(`D13 · ciclo: ${ok}/${results.length} correctas`);
  process.exit(ok === results.length ? 0 : 1);
}
