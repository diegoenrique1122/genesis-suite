// Escribe el texto EXACTO de una migración (o su reversión) desde Git, con su sha256 comprobado, para el editor SQL.
//   node tools/release/extract.mjs --commit <sha> --migration f0|fix [--revert] --out <archivo fuera del repo>
// No usar `git show ... > archivo` en Windows PowerShell 5.1: escribe UTF-16 y altera el texto.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MIGRATIONS, arg, assertOutsideRepo, fail, flag, gitBlob, migrationText, resolveCommit, sha256 } from './release-common.mjs';

const commit = resolveCommit(arg('--commit', { required: true }));
const migration = MIGRATIONS.find((m) => m.key === arg('--migration', { required: true }));
if (!migration) fail('--migration debe ser f0 o fix.');
const out = resolve(arg('--out', { required: true }));
assertOutsideRepo(out);
const buffer = flag('--revert') ? gitBlob(commit, migration.revert) : Buffer.from(migrationText(commit, migration), 'utf8');
writeFileSync(out, buffer);
console.log(`${flag('--revert') ? 'REVERSIÓN' : 'MIGRACIÓN'} ${migration.version}_${migration.name} · commit ${commit.slice(0, 7)} · sha256 ${sha256(buffer)} · ${buffer.length} bytes · ${out}`);
