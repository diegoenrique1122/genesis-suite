// Compara dos respaldos (snapshot.json) del mismo proyecto: antes (ventana) y después de aplicar F0 + corrección.
//   node tools/release/compare-snapshots.mjs <dir antes> <dir después>
// Diferencias admitidas: athletes_profile (solo si había discipline_metrics que archivar) y la tabla nueva
// private.athlete_discipline_snapshots; en el historial, exactamente +20261130160000 y +20261130170000.
import { join, resolve } from 'node:path';
import { compareMaps, fail, readJson } from './release-common.mjs';

const [beforeDir, afterDir] = process.argv.slice(2).map((d) => resolve(d ?? ''));
if (!beforeDir || !afterDir) fail('uso: compare-snapshots.mjs <dir antes> <dir después>');
const before = readJson(join(beforeDir, 'snapshot.json')).snapshot;
const after = readJson(join(afterDir, 'snapshot.json')).snapshot;
const discipline = (readJson(join(beforeDir, 'preimage.json')).discipline_metrics ?? []).length;
const allowed = new Set(['private.athlete_discipline_snapshots', ...(discipline > 0 ? ['athletes_profile'] : [])]);
const diffs = compareMaps('datos', before, after);
const unexpected = diffs.filter((t) => !allowed.has(t));
const archive = after['private.athlete_discipline_snapshots'];
const versions = (d) => new Set(readJson(join(d, 'history.json')).map((m) => m.version));
const added = [...versions(afterDir)].filter((v) => !versions(beforeDir).has(v)).sort();
const historyOk = JSON.stringify(added) === JSON.stringify(['20261130160000', '20261130170000']);
console.log(`DATOS: ${Object.keys(after).length - diffs.length} tablas idénticas · diferencias admitidas ${diffs.length - unexpected.length} · no admitidas ${unexpected.length}${unexpected.length ? ` (${unexpected.join(', ')})` : ''}`);
console.log(`ARCHIVO DE DISCIPLINA: ${archive?.n ?? 'ausente'} filas (respaldo previo: ${discipline}) · HISTORIAL: +${added.join(', +') || 'nada'}`);
const ok = unexpected.length === 0 && Number(archive?.n ?? -1) === discipline && historyOk;
console.log(ok ? 'RESULTADO: solo los cambios previstos.' : 'RESULTADO: hay diferencias no previstas — investigar antes de seguir.');
process.exit(ok ? 0 : 1);
