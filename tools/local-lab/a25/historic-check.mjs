// Comprobación INDEPENDIENTE y de SOLO LECTURA del laboratorio histórico (genesis-local-lab).
// No imprime datos personales: solo recuentos y huellas md5 calculadas dentro de la base.
//   node tools/local-lab/a25/historic-check.mjs capture   -> guarda la referencia en .lab/historic-ref.json
//   node tools/local-lab/a25/historic-check.mjs compare   -> vuelve a medir y compara con la referencia
// La referencia solo prueba estabilidad entre dos instantes (ambos registrados); no certifica el estado
// anterior a la referencia.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { HISTORIC_CONTAINER, containerProject, containerRunning, dockerOut } from '../../../scripts/lab/a25-lib.mjs';

const REPO = resolve(import.meta.dirname, '..', '..', '..');
const REF = resolve(REPO, '.lab', 'historic-ref.json');
const rowsMd5 = (t) => `select '${t}', count(*), md5(coalesce(jsonb_agg(to_jsonb(x) order by x.id)::text, '')) from ${t} x;`;
const SQL = `begin transaction read only;
${['public.users_master', 'public.coaches_profile', 'public.athletes_profile', 'public.athlete_programs', 'public.athlete_training_sessions'].map(rowsMd5).join('\n')}
select 'auth.users(ids)', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')) from auth.users;
select 'nutrition_tables', count(*), '-' from pg_tables where tablename like 'athlete_nutrition%';
select 'public_tables', count(*), '-' from pg_tables where schemaname = 'public';
select 'public_functions', count(*), '-' from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public';
commit;
`;

function measure() {
  if (!containerRunning(HISTORIC_CONTAINER)) throw new Error('el laboratorio histórico no está en marcha');
  if (containerProject(HISTORIC_CONTAINER) !== 'genesis-local-lab') throw new Error('el contenedor no es genesis-local-lab');
  const out = dockerOut(['exec', '-i', HISTORIC_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q', '-F', '|', '-v', 'ON_ERROR_STOP=1'], SQL);
  const rows = out.split('\n').filter(Boolean).map((l) => l.split('|'));
  if (rows.length !== 9 || rows.some((r) => r.length !== 3)) throw new Error(`salida inesperada (${rows.length} filas)`);
  return rows.map(([name, count, md5]) => ({ name, count: Number(count), md5 }));
}

const mode = process.argv[2];
try {
  if (mode === 'capture') {
    const ref = { captured_at: new Date().toISOString(), container: HISTORIC_CONTAINER, items: measure() };
    mkdirSync(resolve(REPO, '.lab'), { recursive: true });
    writeFileSync(REF, JSON.stringify(ref, null, 2));
    console.log(`HISTORICO referencia capturada ${ref.captured_at}`);
    for (const i of ref.items) console.log(`  ${i.name}: ${i.count} filas, ${i.md5}`);
  } else if (mode === 'compare') {
    if (!existsSync(REF)) throw new Error('no existe referencia: ejecuta primero "capture"');
    const ref = JSON.parse(readFileSync(REF, 'utf8'));
    const now = { captured_at: new Date().toISOString(), items: measure() };
    let diffs = 0;
    console.log(`HISTORICO comparación: referencia ${ref.captured_at} vs ahora ${now.captured_at}`);
    for (const r of ref.items) {
      const n = now.items.find((i) => i.name === r.name);
      const same = n && n.count === r.count && n.md5 === r.md5;
      if (!same) diffs += 1;
      console.log(`  ${same ? 'IGUAL' : 'DIFERENTE'} ${r.name}: ${r.count} -> ${n?.count}`);
    }
    console.log(`HISTORICO resultado: ${diffs === 0 ? 'sin cambios' : `${diffs} diferencias`}`);
    process.exit(diffs === 0 ? 0 : 1);
  } else {
    throw new Error('uso: historic-check.mjs capture|compare');
  }
} catch (e) {
  console.error(`HISTORICO: ${e.message}`);
  process.exit(1);
}
