// F5 · Catálogo versionado del servidor a partir del catálogo del coach (src/data/coachExerciseCatalog.js).
//   node scripts/lab/f5-catalog-sql.mjs            -> imprime el bloque INSERT de la versión f5-catalog-1
//   node scripts/lab/f5-catalog-sql.mjs --check    -> comprueba que la migración contiene exactamente ese bloque
// El servidor no lee el JavaScript: la migración lleva una copia fija. Si el catálogo cambia, se crea otra versión
// (f5-catalog-2) en una migración nueva; la versión 1 no se edita, así las sesiones guardadas conservan su clasificación.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { COACH_EXERCISE_CATALOG, MUSCLE_GROUPS } from '../../src/data/coachExerciseCatalog.js';

export const CATALOG_VERSION = 'f5-catalog-1';
export const MIGRATION = 'supabase/migrations/20261205010000_genesis_f5_training_execution_audit.sql';
// Código estable (ASCII) de cada grupo del catálogo. El texto del grupo es la etiqueta en español guardada en las rutinas.
export const MUSCLE_GROUP_CODES = Object.freeze({
  Pecho: 'CHEST', Espalda: 'BACK', Hombros: 'SHOULDERS', 'Bíceps': 'BICEPS', 'Tríceps': 'TRICEPS', Antebrazos: 'FOREARMS',
  'Cuádriceps': 'QUADRICEPS', Isquiosurales: 'HAMSTRINGS', 'Glúteos': 'GLUTES', Aductores: 'ADDUCTORS', Abductores: 'ABDUCTORS',
  Pantorrillas: 'CALVES', Core: 'CORE',
});
// Alias históricos del generador (TrainerProEngine.EXERCISE_ALIASES): nombre antiguo exacto -> nombre del catálogo.
export const HISTORICAL_ALIASES = Object.freeze({
  'Press de Banca Plano': 'Press de Banca',
  'Press Militar Sentado': 'Press Militar',
  'Dominadas (Pull-ups)': 'Dominadas',
  'Peso Muerto a 1 Pierna c/ Mochila': 'Peso Muerto a 1 Pierna',
});

const q = (value) => (value === null || value === undefined ? 'null' : `'${String(value).replaceAll("'", "''")}'`);
const arr = (values) => (values.length ? `array[${values.map(q).join(', ')}]::text[]` : `'{}'::text[]`);

export function catalogInsertSql() {
  const groups = MUSCLE_GROUPS.map((g) => g.id);
  if (groups.length !== Object.keys(MUSCLE_GROUP_CODES).length || groups.some((g) => !MUSCLE_GROUP_CODES[g])) {
    throw new Error('los grupos del catálogo no coinciden con MUSCLE_GROUP_CODES');
  }
  const aliasesFor = (name) => Object.entries(HISTORICAL_ALIASES).filter(([, target]) => target === name).map(([alias]) => alias).sort();
  const rows = [...COACH_EXERCISE_CATALOG]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => `  (${[q(CATALOG_VERSION), q(e.id), q(e.name), q(e.nameEn), q(MUSCLE_GROUP_CODES[e.muscle]), q(e.muscle),
      q(e.region || null), q(e.equipment), q(e.movement_pattern), arr(aliasesFor(e.name))].join(', ')})`);
  for (const target of Object.values(HISTORICAL_ALIASES)) {
    if (!COACH_EXERCISE_CATALOG.some((e) => e.name === target)) throw new Error(`alias sin destino en el catálogo: ${target}`);
  }
  return `insert into private.training_exercise_catalog
  (catalog_version, catalog_id, name_es, name_en, muscle_group, muscle_label_es, region, equipment, movement_pattern, aliases)
values
${rows.join(',\n')};`;
}

if (import.meta.url === `file:///${process.argv[1].replaceAll('\\', '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('f5-catalog-sql.mjs')) {
  const sql = catalogInsertSql();
  if (process.argv.includes('--check')) {
    const text = readFileSync(resolve(import.meta.dirname, '..', '..', MIGRATION), 'utf8').replace(/\r\n/g, '\n');
    const ok = text.includes(sql);
    console.log(ok ? `F5 catálogo: la migración contiene ${COACH_EXERCISE_CATALOG.length} entradas idénticas a ${CATALOG_VERSION}.`
      : 'F5 catálogo: la migración NO coincide con el catálogo del coach (crear otra versión, no editar la 1).');
    process.exit(ok ? 0 : 1);
  }
  process.stdout.write(`${sql}\n`);
}
