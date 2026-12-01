// Compara el catálogo instalado del proyecto enlazado con una etapa del ensayo (solo lectura).
//   node tools/release/fingerprint.mjs --ref <ref> --expected <dir>/expected-fingerprint.json --stage base|after_f0|after_fix
//     [--preimage <dir del respaldo de la ventana>]
// Con after_f0/after_fix comprueba además que private.athlete_discipline_snapshots coincide exactamente con la copia de
// athletes_profile.discipline_metrics del respaldo (preimage.json; por defecto el del ensayo, o el de --preimage si el
// respaldo de la ventana es posterior al del ensayo) y que la columna quedó vacía.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { FINGERPRINT_SQL, arg, assertLinked, compareMaps, fail, remoteJson } from './release-common.mjs';

const ref = arg('--ref', { required: true });
const expectedFile = resolve(arg('--expected', { required: true }));
const stage = arg('--stage', { required: true });
assertLinked(ref);
const expected = JSON.parse(readFileSync(expectedFile, 'utf8'));
if (expected.ref !== ref) fail(`la huella esperada es de ${expected.ref}, no de ${ref}.`);
if (!['base', 'after_f0', 'after_fix'].includes(stage)) fail('--stage debe ser base, after_f0 o after_fix.');

const actual = remoteJson(FINGERPRINT_SQL);
const diffs = compareMaps('catálogo', expected[stage], actual);
let disciplineOk = true;
if (stage !== 'base') {
  const preimageDir = arg('--preimage') ? resolve(arg('--preimage')) : dirname(expectedFile);
  const preimage = JSON.parse(readFileSync(join(preimageDir, 'preimage.json'), 'utf8')).discipline_metrics ?? [];
  const archived = remoteJson(`select json_build_object(
    'archive', (select coalesce(json_agg(json_build_object('id', athlete_id, 'discipline_metrics', payload) order by athlete_id), '[]'::json) from private.athlete_discipline_snapshots),
    'left_in_column', (select count(*) from public.athletes_profile ap where to_jsonb(ap) -> 'discipline_metrics' is not null and to_jsonb(ap) -> 'discipline_metrics' <> 'null'::jsonb))::text`);
  const same = JSON.stringify(archived.archive) === JSON.stringify(preimage);
  disciplineOk = same && Number(archived.left_in_column) === 0;
  console.log(`  Disciplina: ${archived.archive.length} archivados (respaldo: ${preimage.length}) · copia exacta ${same} · quedan en la columna ${archived.left_in_column}`);
}
console.log(`HUELLA ${ref} · etapa ${stage}: ${diffs.length === 0 && disciplineOk ? 'IDÉNTICA al ensayo' : 'DISTINTA — detener'}`);
process.exit(diffs.length === 0 && disciplineOk ? 0 : 1);
