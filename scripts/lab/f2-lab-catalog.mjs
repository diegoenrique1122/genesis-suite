// F2 · Carga en el laboratorio Docker el catálogo nutricional de REFERENCIA tal como lo versiona el repositorio
// (INSERT de 20261129041502 y alérgenos de 20261129044929) y comprueba que es idéntico al de staging (hash, solo lectura).
//   GENESIS_LAB=genesis-f2 node scripts/lab/f2-lab-catalog.mjs
// No copia datos de staging: solo los compara. Es idempotente (no hace nada si ya hay filas idénticas).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, assertLocalTarget, fail, psqlLocal, queryLocal, rowsStaging } from './f0-lib.mjs';

if (!['genesis-f1', 'genesis-f2'].includes(F0_LAB.id)) fail('solo para los laboratorios genesis-f1/genesis-f2.');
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
const [after] = queryLocal(HASH.replace(/\n/g, ' '));
const [remote] = rowsStaging(HASH);
const same = after[0] === remote.h && Number(after[1]) === Number(remote.n);
console.log(`F2 · catálogo de referencia en ${F0_LAB.id}: ${after[1]} filas (staging ${remote.n}) · ${same ? 'idéntico a staging' : 'DISTINTO de staging'}`);
process.exit(same ? 0 : 1);
