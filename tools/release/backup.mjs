// Respaldo lógico RECUPERABLE del proyecto antes de aplicar F0 + corrección del alta. Solo lectura sobre el proyecto.
//   node tools/release/backup.mjs --ref <ref> --out <directorio FUERA del repo>            (ensayo: no vuelca nada)
//   node tools/release/backup.mjs --ref <ref> --out <directorio FUERA del repo> --execute
// Contenido: roles.sql, schema.sql (public/private), data.sql (datos de todos los esquemas no internos, incluidos auth y
// storage), history.json (historial de migraciones, que el volcado de datos omite), preimage.json (definiciones de
// funciones, políticas, permisos y disparadores; DDL de políticas de storage.objects y de disparadores de auth.users;
// copia exacta de athletes_profile.discipline_metrics), snapshot.json (filas/hash por tabla y huella del catálogo) y
// manifest.json (sha256 de cada archivo). Los archivos de producción contienen datos personales: fuera de Git y de la nube.
// La recuperabilidad se demuestra con tools/release/restore-rehearse.mjs.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  FINGERPRINT_SQL, REPO, SNAPSHOT_SQL, arg, assertLinked, assertOutsideRepo, cliDump, cliRows, fail, flag, remoteJson, sha256, writeJson,
} from './release-common.mjs';

const ref = arg('--ref', { required: true });
const out = resolve(arg('--out', { required: true }));
const execute = flag('--execute');
assertLinked(ref);
assertOutsideRepo(out);
if (existsSync(out) && readdirSync(out).length) fail(`${out} ya existe y no está vacío.`);

const DUMPS = [
  ['roles.sql', '--role-only'],
  ['schema.sql', '-s public,private'],
  ['data.sql', '--data-only --use-copy'],
];
const HISTORY_SQL = 'select coalesce(json_agg(to_jsonb(m) order by m.version), \'[]\'::json)::text as history from supabase_migrations.schema_migrations m';
const PREIMAGE_SQL = `select json_build_object(
  'functions', (select json_agg(json_build_object('signature', p.oid::regprocedure::text, 'md5', md5(replace(pg_get_functiondef(p.oid), chr(13), '')), 'definition', pg_get_functiondef(p.oid)) order by p.oid::regprocedure::text)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'),
  'policies', (select json_agg(to_jsonb(x) order by schemaname, tablename, policyname) from pg_policies x where schemaname in ('public','private','storage')),
  'table_acl', (select json_agg(json_build_object('relation', c.oid::regclass::text, 'acl', c.relacl::text) order by c.oid::regclass::text)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','S','p')),
  'function_acl', (select json_agg(json_build_object('signature', p.oid::regprocedure::text, 'acl', p.proacl::text) order by p.oid::regprocedure::text)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')),
  'triggers', (select json_agg(json_build_object('relation', c.oid::regclass::text, 'name', t.tgname, 'definition', pg_get_triggerdef(t.oid)) order by c.oid::regclass::text, t.tgname)
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private','auth','storage') and not t.tgisinternal),
  'storage_policy_ddl', (select json_agg(format('drop policy if exists %I on storage.objects; create policy %I on storage.objects as %s for %s to %s%s%s;',
      policyname, policyname, permissive, cmd, array_to_string(roles, ', '),
      case when qual is not null then ' using (' || qual || ')' else '' end,
      case when with_check is not null then ' with check (' || with_check || ')' else '' end) order by policyname)
    from pg_policies where schemaname = 'storage' and tablename = 'objects'),
  'auth_trigger_ddl', (select json_agg(pg_get_triggerdef(t.oid) || ';' order by t.tgname) from pg_trigger t where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal),
  'discipline_metrics', (select json_agg(json_build_object('id', ap.id, 'discipline_metrics', to_jsonb(ap) -> 'discipline_metrics') order by ap.id)
    from public.athletes_profile ap where to_jsonb(ap) -> 'discipline_metrics' is not null and to_jsonb(ap) -> 'discipline_metrics' <> 'null'::jsonb)
)::text as preimage`;

if (!execute) {
  console.log(`RESPALDO (ensayo) ${ref} → ${out}`);
  for (const [file, args] of DUMPS) console.log(`  supabase db dump --linked ${args} -f ${join(out, file)}`);
  console.log('  + history.json, preimage.json, snapshot.json y manifest.json por consultas de solo lectura.');
  const r = spawnSync('npx --no-install supabase db dump --linked --data-only --dry-run', { cwd: REPO, shell: true, encoding: 'utf8' });
  console.log(`  comprobación del CLI (--dry-run del volcado de datos): ${r.status === 0 && r.stdout.includes('pg_dump') ? 'OK' : 'FALLÓ'}`);
  console.log('Repetir con --execute para volcar.');
  process.exit(r.status === 0 ? 0 : 1);
}

mkdirSync(out, { recursive: true });
const startedAt = new Date().toISOString();
const before = remoteJson(SNAPSHOT_SQL);
for (const [file, args] of DUMPS) {
  cliDump(args, join(out, file));
  console.log(`  ✓ ${file}`);
}
writeJson(join(out, 'history.json'), JSON.parse(cliRows(HISTORY_SQL)[0].history));
console.log('  ✓ history.json');
writeJson(join(out, 'preimage.json'), JSON.parse(cliRows(PREIMAGE_SQL)[0].preimage));
console.log('  ✓ preimage.json');
const after = remoteJson(SNAPSHOT_SQL);
const changed = Object.keys(after).filter((t) => JSON.stringify(after[t]) !== JSON.stringify(before[t]));
writeJson(join(out, 'snapshot.json'), { at: new Date().toISOString(), snapshot: after, fingerprint: remoteJson(FINGERPRINT_SQL), changed_during_backup: changed });
console.log(`  ✓ snapshot.json${changed.length ? ` · AVISO: ${changed.length} tablas cambiaron durante el respaldo (${changed.join(', ')}); repetir en ventana sin actividad` : ' · sin cambios durante el respaldo'}`);

const files = readdirSync(out).filter((f) => f !== 'manifest.json').sort()
  .map((name) => ({ name, bytes: statSync(join(out, name)).size, sha256: sha256(readFileSync(join(out, name))) }));
const tooling = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const cli = spawnSync('npx --no-install supabase --version', { cwd: REPO, shell: true, encoding: 'utf8' }).stdout.trim();
writeJson(join(out, 'manifest.json'), { ref, started_at: startedAt, finished_at: new Date().toISOString(), tooling_commit: tooling, supabase_cli: cli, files });
const total = Object.values(after).reduce((a, b) => a + Number(b.n), 0);
console.log(`RESPALDO ${ref}: ${files.length} archivos, ${Object.keys(after).length} tablas, ${total} filas. Manifiesto: ${join(out, 'manifest.json')}`);
process.exit(changed.length ? 3 : 0);
