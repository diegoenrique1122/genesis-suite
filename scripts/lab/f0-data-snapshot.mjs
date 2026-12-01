// Instantánea de SOLO LECTURA de los datos del proyecto de revisión: filas y hash por tabla (public, private,
// auth.users, storage.objects y el historial de migraciones). Sirve para demostrar que aplicar F0 y ejecutar las suites
// conserva los datos previos y no deja residuos.
//   node scripts/lab/f0-data-snapshot.mjs --save .lab/f0/snap-antes.json
//   node scripts/lab/f0-data-snapshot.mjs --compare .lab/f0/snap-antes.json
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, fail, rowsStaging } from './f0-lib.mjs';

const SQL = `select t, n, h from (
  select c.oid::regclass::text as t,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s', c.oid::regclass), false, true, '')))[1]::text as n,
    (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) as h from %s x', ',', '', c.oid::regclass), false, true, '')))[1]::text as h
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where (s.nspname in ('public', 'private') and c.relkind = 'r')
     or c.oid in ('auth.users'::regclass, 'storage.objects'::regclass, 'storage.buckets'::regclass)
) x order by t`;

const mode = process.argv[2];
const file = process.argv[3];
if (!['--save', '--compare'].includes(mode) || !file) fail('uso: --save <archivo> | --compare <archivo>');

try {
  const now = Object.fromEntries(rowsStaging(SQL).map((r) => [r.t, { n: Number(r.n), h: r.h }]));
  if (mode === '--save') {
    writeFileSync(resolve(REPO, file), JSON.stringify({ at: new Date().toISOString(), tables: now }, null, 2));
    console.log(`F0: instantánea guardada (${Object.keys(now).length} tablas, ${Object.values(now).reduce((a, b) => a + b.n, 0)} filas).`);
  } else {
    const before = JSON.parse(readFileSync(resolve(REPO, file), 'utf8')).tables;
    const names = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort();
    let same = 0;
    for (const t of names) {
      const a = before[t];
      const b = now[t];
      if (a && b && a.n === b.n && a.h === b.h) { same += 1; continue; }
      console.log(`  ≠ ${t}: antes ${a ? `${a.n} filas` : 'no existía'} · ahora ${b ? `${b.n} filas` : 'no existe'}${a && b && a.n === b.n ? ' (mismo número de filas, contenido distinto)' : ''}`);
    }
    console.log(`F0: ${same}/${names.length} tablas idénticas en filas y contenido.`);
  }
} catch (error) {
  fail(error.message);
}
