// F2 · Carga en el laboratorio Docker el catálogo nutricional de REFERENCIA tal como lo versiona el repositorio
// (INSERT de 20261129041502 y alérgenos de 20261129044929) y comprueba que es idéntico al de staging (hash, solo lectura).
//   GENESIS_LAB=genesis-f2 node scripts/lab/f2-lab-catalog.mjs
// No copia datos de staging: solo los compara. Es idempotente (no hace nada si ya hay filas idénticas).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, assertLocalTarget, fail, psqlLocal, queryLocal, rowsStaging } from './f0-lib.mjs';

if (!['genesis-f1', 'genesis-f2', 'genesis-f3', 'genesis-f4', 'genesis-f7'].includes(F0_LAB.id)) fail('solo para los laboratorios genesis-f1/genesis-f2/genesis-f3/genesis-f4/genesis-f7.');
const HASH = `select md5(string_agg(concat_ws('|', source_code, fdc_id, name_es, description_en, array_to_string(aliases, ','), category,
  default_grams, basis_grams, calories_kcal, protein_g, carbs_g, fat_g, source_name, source_version, source_url, verified_at, active,
  array_to_string(allergens, ',')), E'\\n' order by source_code)) as h, count(*) as n from private.nutrition_food_catalog`;

const lines = readFileSync(resolve(REPO, 'supabase/migrations/20261129041502_nutrition_verified_food_catalog.sql'), 'utf8').split(/\r?\n/);
const start = lines.findIndex((l) => l.startsWith('insert into private.nutrition_food_catalog'));
const end = lines.findIndex((l, i) => i > start && /;\s*$/.test(l));
if (start < 0 || end < 0) fail('no se encontró el INSERT del catálogo en la migración.');
const insert = lines.slice(start, end + 1).join('\n');
const updates = readFileSync(resolve(REPO, 'supabase/migrations/20261129044929_nutrition_catalog_allergen_tags.sql'), 'utf8')
  .split(/\r?\n/).filter((l) => l.startsWith('update private.nutrition_food_catalog set allergens')).join('\n');

assertLocalTarget();
const [local] = queryLocal(HASH.replace(/\n/g, ' '));
if (Number(local[1]) === 0) {
  const r = psqlLocal(`${insert}\n${updates}\n`, { single: true, tuples: false });
  if (r.status !== 0) fail(`no se pudo cargar el catálogo: ${r.stderr.slice(0, 400)}`);
}
// Estados de preparación (F3, hallazgo P.45): la migración de F2 los fija con UPDATE sobre las filas existentes; en staging
// ya están. En un laboratorio cargado con el esquema posterior a F2 se aplican esos mismos UPDATE y se comparan con staging.
const PREP_HASH = "select md5(string_agg(source_code||':'||coalesce(preparation_state,'-'), ',' order by source_code)) as h from private.nutrition_food_catalog";
let samePrep = true;
if (queryLocal("select count(*) from information_schema.columns where table_schema='private' and table_name='nutrition_food_catalog' and column_name='preparation_state'")[0][0] === '1') {
  const f2 = readFileSync(resolve(REPO, 'supabase/migrations/20261202005535_genesis_f2_nutrition_proposals.sql'), 'utf8').split(/\r?\n/);
  const from = f2.findIndex((l) => l.startsWith('update private.nutrition_food_catalog c set preparation_state'));
  const to = f2.findIndex((l, i) => i > from && /;\s*$/.test(l));
  if (from < 0 || to < 0) fail('no se encontraron los estados de preparación en la migración de F2.');
  const r = psqlLocal(`${f2.slice(from, to + 1).join('\n')}\n`, { single: true, tuples: false });
  if (r.status !== 0) fail(`no se pudieron aplicar los estados de preparación: ${r.stderr.slice(0, 300)}`);
  samePrep = queryLocal(PREP_HASH)[0][0] === rowsStaging(PREP_HASH)[0].h;
}
const [after] = queryLocal(HASH.replace(/\n/g, ' '));
const [remote] = rowsStaging(HASH);
const same = after[0] === remote.h && Number(after[1]) === Number(remote.n) && samePrep;
console.log(`F2 · catálogo de referencia en ${F0_LAB.id}: ${after[1]} filas (staging ${remote.n}) · ${same ? 'idéntico a staging' : 'DISTINTO de staging'}`);
process.exit(same ? 0 : 1);
