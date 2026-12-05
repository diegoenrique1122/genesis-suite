// F5.2 · Equivalencia de la optimización de private.genesis_training_insight_rows en Docker genesis-f5.
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-insights-equivalence.mjs <cuerpo-anterior.sql> [correo-del-coach]
// Ejecuta el cuerpo anterior (archivo de migración previo a la optimización) y el actual (migración versionada) como sentencias
// preparadas sobre los MISMOS datos y la MISMA hora, en modo READ y CARDS para todos los atletas del coach, y compara el
// resultado completo (filas ordenadas, md5 y recuento). No escribe nada: todo ocurre en una transacción que se revierte.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('la equivalencia de F5.2 se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const [previousFile, coachEmail = 'f0-f5scale-coach@example.test'] = process.argv.slice(2);
if (!previousFile) fail('indica el archivo de la migración anterior a la optimización.');
const CURRENT = 'supabase/migrations/20261205020000_genesis_f5_training_insights.sql';

const bodyOf = (file) => {
  const sql = readFileSync(resolve(REPO, file), 'utf8').replace(/\r\n/g, '\n');
  const start = sql.indexOf('create or replace function private.genesis_training_insight_rows(');
  if (start < 0) fail(`${file}: no contiene private.genesis_training_insight_rows`);
  const from = sql.indexOf('as $$', start) + 'as $$'.length;
  const to = sql.indexOf('\n$$;', from);
  return sql.slice(from, to)
    .replace(/\bp_athletes\b/g, '$1').replace(/\bp_coach\b/g, '$2').replace(/\bp_now\b/g, '$3').replace(/\bp_mode\b/g, '$4');
};

const coach = queryLocal(`select cp.id from public.coaches_profile cp join public.users_master u on u.id = cp.user_id where u.email = '${coachEmail.replaceAll("'", "''")}'`)[0]?.[0];
if (!coach) fail(`no existe el coach ${coachEmail} en el laboratorio (siembra con F5_SCALE_SEED_ONLY=1 F5_SCALE_KEEP=1).`);
const ids = queryLocal(`select array_agg(ap.id order by ap.id)::text from public.athletes_profile ap where ap.coach_id = '${coach}'`)[0][0];
const at = queryLocal('select now()::text')[0][0];
const digest = (name, mode) => `select '${name}:${mode}', count(*), md5(coalesce(string_agg(r.athlete_id::text || '|' || r.kind || '|' || r.payload::text, E'\\n'
  order by r.athlete_id, r.kind, r.payload::text), '')) from ${name}('${ids}'::uuid[], '${coach}', '${at}'::timestamptz, '${mode}') r;`;
const text = `begin;
set local search_path to '';
create function pg_temp.f5_rows_previous(uuid[], uuid, timestamptz, text) returns table (athlete_id uuid, kind text, payload jsonb)
  language sql stable as $f$${bodyOf(previousFile)}$f$;
create function pg_temp.f5_rows_current(uuid[], uuid, timestamptz, text) returns table (athlete_id uuid, kind text, payload jsonb)
  language sql stable as $f$${bodyOf(CURRENT)}$f$;
${digest('pg_temp.f5_rows_previous', 'READ')}
${digest('pg_temp.f5_rows_current', 'READ')}
${digest('pg_temp.f5_rows_previous', 'CARDS')}
${digest('pg_temp.f5_rows_current', 'CARDS')}
select 'kinds:' || string_agg(k.kind || '=' || k.n, ',' order by k.kind) from (select r.kind, count(*) n
  from pg_temp.f5_rows_current('${ids}'::uuid[], '${coach}', '${at}'::timestamptz, 'READ') r group by r.kind) k;
rollback;`;
const r = psqlLocal(text, { single: false, tuples: true });
if (r.status !== 0) fail(r.stderr.slice(0, 1500));
const rows = r.stdout.trim().split('\n').filter((line) => line.includes('|') || line.startsWith('kinds:')).map((line) => line.split('|'));
const get = (key) => rows.find((row) => row[0] === key);
let ok = true;
for (const mode of ['READ', 'CARDS']) {
  const previous = get(`pg_temp.f5_rows_previous:${mode}`);
  const current = get(`pg_temp.f5_rows_current:${mode}`);
  const same = previous && current && previous[1] === current[1] && previous[2] === current[2] && Number(current[1]) > 0;
  ok &&= Boolean(same);
  console.log(`  ${same ? '✓' : '✗'} ${mode.padEnd(5)} anterior ${previous?.[1]} filas md5 ${previous?.[2]} · actual ${current?.[1]} filas md5 ${current?.[2]}`);
}
console.log(`  · ${rows.find((row) => row[0].startsWith('kinds:'))?.[0]} (READ, ${ids.split(',').length} atletas, hora fija ${at})`);
console.log(`F5.2 · equivalencia: ${ok ? 'IDÉNTICA' : 'DISTINTA'}`);
process.exit(ok ? 0 : 1);
