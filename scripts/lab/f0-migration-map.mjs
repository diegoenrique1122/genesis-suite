// Mapa del historial de migraciones: archivos de supabase/migrations frente a supabase_migrations.schema_migrations
// del proyecto de revisión. SOLO LECTURA: no repara ni modifica el historial remoto; propone los comandos de
// reconciliación para que se decidan aparte.
//   node scripts/lab/f0-migration-map.mjs [--out docs/F0_MIGRATION_HISTORY_MAP.md]
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, STAGING, fail, rowsStaging } from './f0-lib.mjs';

const outIndex = process.argv.indexOf('--out');
const out = outIndex >= 0 ? process.argv[outIndex + 1] : null;

// Normalización para comparar contenido con independencia de cómo se partió en sentencias al aplicarse:
// sin comentarios de línea, sin espacios ni puntos y coma, sin begin/commit, sin retornos de carro.
const normalize = (text) => text.replace(/\r/g, '').replace(/--[^\n]*/g, '').replace(/\b(begin|commit)\s*;/gi, '')
  .replace(/[\s;]+/g, '').toLowerCase();
const hash = (text) => createHash('md5').update(normalize(text)).digest('hex');

try {
  const local = readdirSync(resolve(REPO, 'supabase/migrations')).filter((f) => /^\d+_.+\.sql$/.test(f)).sort()
    .map((f) => {
      const [, version, name] = f.match(/^(\d+)_(.+)\.sql$/);
      return { version, name, file: f, hash: hash(readFileSync(resolve(REPO, 'supabase/migrations', f), 'utf8')) };
    });
  const remote = rowsStaging(`select version, name, coalesce(array_length(statements, 1), 0) as n,
      array_to_string(statements, E'\\n') as body from supabase_migrations.schema_migrations order by version`)
    .map((r) => ({ version: String(r.version), name: r.name, statements: r.n, hash: hash(r.body ?? ''), head: (r.body ?? '').split('\n').find((l) => l.trim()) ?? '' }));

  const byName = new Map(remote.map((r) => [r.name, r]));
  const localNames = new Set(local.map((l) => l.name));
  const rows = local.map((l) => {
    const r = byName.get(l.name);
    if (!r) return { ...l, remoteVersion: '—', status: 'SOLO_LOCAL', content: '—' };
    return {
      ...l,
      remoteVersion: r.version,
      status: r.version === l.version ? 'IGUAL' : 'VERSION_DISTINTA',
      content: r.hash === l.hash ? 'equivalente' : 'difiere',
    };
  });
  const remoteOnly = remote.filter((r) => !localNames.has(r.name));
  const count = (s) => rows.filter((r) => r.status === s).length;

  const lines = [];
  lines.push('# Mapa del historial de migraciones · main frente a genesis-f5-review');
  lines.push('');
  lines.push(`Generado el ${new Date().toISOString().slice(0, 10)} con \`node scripts/lab/f0-migration-map.mjs\` (solo lectura) contra \`${STAGING.ref}\`.`);
  lines.push('**No se ha reparado nada.** Los comandos de la última sección son una propuesta pendiente de decisión.');
  lines.push('');
  lines.push(`- Archivos locales: ${local.length} · versiones remotas: ${remote.length}`);
  lines.push(`- Misma versión y nombre: ${count('IGUAL')} · mismo nombre con otra versión: ${count('VERSION_DISTINTA')} · solo locales: ${count('SOLO_LOCAL')} · solo remotas: ${remoteOnly.length}`);
  lines.push(`- Contenido (normalizado: sin comentarios, espacios ni begin/commit): equivalente en ${rows.filter((r) => r.content === 'equivalente').length}, difiere en ${rows.filter((r) => r.content === 'difiere').length}.`);
  lines.push('');
  lines.push('`supabase db push --dry-run` se detiene antes de comparar porque el remoto tiene versiones que no existen en `supabase/migrations/`');
  lines.push('(las de «otra versión» y las «solo remotas»). Mientras no se reconcilie, las migraciones del proyecto de revisión se ejecutan');
  lines.push('a mano en el editor SQL con el archivo probado, se registran con su propia versión mediante un procedimiento guardado');
  lines.push('(hash del texto + catálogo = estado probado) y se verifican con las huellas de catálogo de `npm run lab:f0:up`.');
  lines.push('');
  lines.push('## Correspondencia por archivo');
  lines.push('');
  lines.push('| Archivo local | Versión remota | Estado | Contenido |');
  lines.push('|---|---|---|---|');
  for (const r of rows) lines.push(`| \`${r.file}\` | ${r.remoteVersion} | ${r.status} | ${r.content} |`);
  lines.push('');
  lines.push('## Solo en el remoto');
  lines.push('');
  // Relación probable: archivo local con el mismo prefijo de dos palabras (p. ej. una migración aplicada en dos partes).
  const related = (name) => {
    const key = name.split('_').slice(0, 2).join('_');
    return local.filter((l) => l.name.startsWith(key)).map((l) => `\`${l.file}\``).join(', ') || '—';
  };
  lines.push('| Versión remota | Nombre | Sentencias | Relación probable en main | Primera línea |');
  lines.push('|---|---|---|---|---|');
  for (const r of remoteOnly) lines.push(`| ${r.version} | \`${r.name}\` | ${r.statements} | ${related(r.name)} | ${r.head.replace(/\|/g, '\\|').slice(0, 90)} |`);
  lines.push('');
  lines.push('«Contenido difiere» significa que el texto normalizado del archivo no coincide con las sentencias registradas en el remoto.');
  lines.push('Causas habituales: una migración aplicada en dos partes (ver «Relación probable»), un archivo editado después de');
  lines.push('aplicarse o una aplicación por API con el texto ajustado. Hay que revisarlas una a una antes de cualquier reparación.');
  lines.push('Las dos `genesis_f5_review_base_*` son la carga del esquema base (P3-base) del proyecto de revisión y no tienen archivo en `main`.');
  lines.push('`20261130170000_genesis_onboarding_optional_photos_restore` tiene su archivo en la rama `fix/alta-fotos-opcionales`, no en esta;');
  lines.push('la «relación probable» de esa fila es solo coincidencia de prefijo. Deja de ser «solo remota» cuando esa rama se integre.');
  lines.push('');
  lines.push('## Propuesta de reconciliación (NO ejecutada)');
  lines.push('');
  lines.push('Opción A — alinear el remoto con los archivos de `main` (reescribe solo el historial, no el esquema):');
  lines.push('');
  lines.push('```');
  for (const r of rows.filter((x) => x.status === 'VERSION_DISTINTA')) {
    lines.push(`supabase migration repair --linked --status reverted ${r.remoteVersion}   # ${r.name}`);
    lines.push(`supabase migration repair --linked --status applied  ${r.version}   # ${r.name}`);
  }
  lines.push('```');
  lines.push('');
  lines.push('Las versiones solo remotas no tienen archivo en `main`: antes de marcarlas como revertidas hay que decidir si se');
  lines.push('incorporan como archivos (`supabase db pull` o copia de sus sentencias) o si su efecto ya está cubierto por migraciones');
  lines.push('posteriores. Hacerlo a ciegas dejaría el historial sin rastro de cambios que sí existen en el esquema.');
  lines.push('');
  lines.push('Opción B — no tocar el historial del proyecto de revisión (desechable) y reconciliar solo cuando se decida publicar en');
  lines.push('producción, verificando allí `supabase migration list --linked` en una copia de trabajo enlazada a producción.');
  const text = `${lines.join('\n')}\n`;
  if (out) {
    writeFileSync(resolve(REPO, out), text);
    console.log(`F0: mapa escrito en ${out}`);
  } else {
    process.stdout.write(text);
  }
  console.log(`F0: IGUAL=${count('IGUAL')} VERSION_DISTINTA=${count('VERSION_DISTINTA')} SOLO_LOCAL=${count('SOLO_LOCAL')} SOLO_REMOTA=${remoteOnly.length} · contenido equivalente=${rows.filter((r) => r.content === 'equivalente').length} difiere=${rows.filter((r) => r.content === 'difiere').length}`);
} catch (error) {
  fail(error.message);
}
