// Copia de los OBJETOS de Storage de un proyecto dentro de un respaldo de tools/release/backup.mjs, con verificación de bytes.
//   node tools/release/storage-backup.mjs --ref <ref> --out <directorio del respaldo, FUERA del repo>            (ensayo)
//   node tools/release/storage-backup.mjs --ref <ref> --out <directorio del respaldo, FUERA del repo> --execute
// Descarga cada bucket con `supabase storage cp -r ss:///<bucket>` (CLI enlazado a <ref>; credenciales del CLI, nada en disco)
// a <out>/storage/<bucket>/<ruta> y escribe <out>/storage-manifest.json: por objeto, bytes, sha256 y coincidencia de tamaño y
// ETag MD5 con storage.objects. No imprime nombres de objetos (pueden contener identificadores de personas).
// Los archivos contienen fotos reales: el directorio debe estar fuera de Git y de la nube, con ACL solo del usuario y SYSTEM.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { REPO, arg, assertLinked, cliRows, fail } from './release-common.mjs';

const ref = arg('--ref', { required: true });
const out = resolve(arg('--out', { required: true }));
const execute = process.argv.includes('--execute');
assertLinked(ref);
if (!relative(REPO, out).startsWith('..')) fail('el respaldo debe quedar FUERA del repositorio.');
if (!existsSync(join(out, 'manifest.json'))) fail(`${out} no es un respaldo de backup.mjs (falta manifest.json).`);
const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
if (manifest.ref !== ref) fail(`el respaldo es de ${manifest.ref}, no de ${ref}.`);

const rows = cliRows(`select bucket_id, name, (metadata->>'size')::bigint as size, replace(metadata->>'eTag', '"', '') as etag
  from storage.objects order by bucket_id, name`);
const buckets = [...new Set(rows.map((r) => r.bucket_id))].sort();
const total = rows.reduce((n, r) => n + Number(r.size ?? 0), 0);
console.log(`STORAGE ${ref}: ${rows.length} objetos · ${total} B · buckets ${buckets.join(', ') || 'ninguno'}`);
if (!execute) { console.log('Ensayo: no se descargó nada (añade --execute).'); process.exit(0); }

const dir = join(out, 'storage');
mkdirSync(dir, { recursive: true });
// El CLI 2.x interpreta un destino absoluto de Windows («C:\…») como no local (LegacyStorageUnsupportedOperationError):
// se descarga con destino RELATIVO desde <out>/storage, con el CLI local del repositorio (npx no lo resuelve fuera de él).
const cli = join(REPO, 'node_modules', '.bin', process.platform === 'win32' ? 'supabase.cmd' : 'supabase');
if (!existsSync(cli)) fail(`no existe el CLI local de Supabase (${cli}); ejecuta npm ci.`);
const redact = (text) => text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
// El CLI deja supabase/.temp (versión y proyecto enlazado) en su directorio de trabajo: se retira al terminar.
const cliTemp = join(dir, 'supabase');
if (buckets.includes('supabase')) fail('un bucket se llama «supabase» y chocaría con la carpeta temporal del CLI.');
const hadCliTemp = existsSync(cliTemp);
process.on('exit', () => { if (!hadCliTemp) rmSync(cliTemp, { recursive: true, force: true }); });
for (const bucket of buckets) {
  if (existsSync(join(dir, bucket))) fail(`${join(dir, bucket)} ya existe: usa un respaldo nuevo (no se mezclan descargas).`);
  const r = spawnSync(`"${cli}" storage cp -r "ss:///${bucket}" "${bucket}" --project-ref ${ref} --experimental -j 4`, {
    cwd: dir, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) {
    const tail = redact(`${r.stdout ?? ''}${r.stderr ?? ''}`).split('\n').filter((l) => /error|Error/.test(l)).slice(-3).join('\n');
    fail(`descarga de ${bucket} fallida (código ${r.status}).${tail ? `\n${tail}` : ''}`);
  }
}

const files = [];
const problems = [];
let verified = 0;
for (const r of rows) {
  const path = join(dir, r.bucket_id, ...r.name.split('/'));
  if (!existsSync(path)) { problems.push(`${r.bucket_id}: falta un objeto`); files.push({ bucket: r.bucket_id, name: r.name, present: false }); continue; }
  const data = readFileSync(path);
  const md5 = createHash('md5').update(data).digest('hex');
  const sizeOk = Number(r.size) === data.length;
  const etagOk = !r.etag || r.etag.includes('-') ? null : r.etag === md5;
  if (sizeOk && etagOk !== false) verified += 1; else problems.push(`${r.bucket_id}: tamaño ${sizeOk} · etag ${etagOk}`);
  files.push({ bucket: r.bucket_id, name: r.name, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), size_matches: sizeOk, etag_md5_matches: etagOk });
}
const byBucket = {};
for (const f of files) {
  byBucket[f.bucket] ??= { objects: 0, bytes: 0 };
  byBucket[f.bucket].objects += 1;
  byBucket[f.bucket].bytes += f.bytes ?? 0;
}
writeFileSync(join(out, 'storage-manifest.json'), `${JSON.stringify({ ref, created_at: new Date().toISOString(), objects: rows.length, bytes: total, verified, by_bucket: byBucket, files }, null, 2)}\n`);
console.log(`STORAGE ${ref}: ${verified}/${rows.length} objetos con bytes verificados · ${JSON.stringify(byBucket)} · problemas ${problems.length}`);
for (const p of [...new Set(problems)]) console.log(`  ${p}`);
process.exit(verified === rows.length ? 0 : 1);
