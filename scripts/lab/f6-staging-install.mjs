// F6 · Instalación persistente, registro y reversión verificables en el proyecto de REVISIÓN (tmavvpogmyhecocmhrtz). Nunca producción.
//   GENESIS_LAB=genesis-f6 node scripts/lab/f6-staging-install.mjs status
//   GENESIS_LAB=genesis-f6 node scripts/lab/f6-staging-install.mjs snapshot save|compare
//        -> tablas previas (recuentos y md5 con sus columnas anteriores), push y cron antes y después de instalar
//   GENESIS_LAB=genesis-f6 node scripts/lab/f6-staging-install.mjs rehearse [--local]
//        -> F6.1 + F6.2 + F6.3 y su reversión completa en UNA transacción que se revierte siempre (revisión, o Docker con --local)
//   GENESIS_LAB=genesis-f6 node scripts/lab/f6-staging-install.mjs apply f61|f62|f63 [--execute]
//   GENESIS_LAB=genesis-f6 node scripts/lab/f6-staging-install.mjs register f61|f62|f63 [--execute]
//   GENESIS_LAB=genesis-f6 node scripts/lab/f6-staging-install.mjs revert f63|f62|f61 [--execute]   (orden inverso)
//   GENESIS_LAB=genesis-f6 node scripts/lab/f6-staging-install.mjs function-hashes | function-status
// Sin --execute, apply/register/revert son ensayos que se revierten. Mismo procedimiento que F5 (scripts/lab/f5-staging-install.mjs):
// - el texto es el blob de Git del commit actual (sha256 comprobado, sin CR), nunca la copia de trabajo;
// - antes de aplicar, el catálogo debe ser EXACTAMENTE el estado previo probado; después, exactamente el medido en Docker
//   genesis-f6 (scripts/lab/f6-migration-cycle.mjs: base, afterF61, afterF62, applied);
// - las tablas previas (public, private, auth.users, auth.identities, storage) se comparan dentro de la transacción con las
//   columnas que tenían ANTES (F6.2 añade columnas a private.womens_performance_shares: los datos previos no deben cambiar);
// - además: huella de los objetos de push y de los trabajos de cron (iguales antes y después; ningún cron nuevo) y política de
//   retención con la ejecución real desactivada.
// La función Edge genesis-meal-evidence-retention se despliega aparte (ver docs/F6_CHECKPOINT.md) y nunca se programa.
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { F0_LAB, REPO, STAGING, assertStagingLink, fail, psqlLocal, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
// Huellas medidas en Docker genesis-f6 (.lab/f6/migration-cycle.json; ciclo 29/29): f54 = base (revisión hoy, F5.7);
// f61 = con F6.1; f62 = con F6.1 + F6.2; f63 = con las tres (misma al aplicar y al reaplicar). Cada reversión devuelve la anterior.
const STATES = {
  f54: '221|82|44|56|3ef67ee0aaeda80fcdc506d28592e88a|e0995e2c01eea2db2a1e02e48b615382|9529dbab208814e3e9ce94515dc55f65|7f9fb3ee301cab6d042932913af64371|dc2343178a931a5e0a17348d1e674cf3|b979a1f0c7a5cab65ba979e8b86c18e2',
  f61: '227|82|44|59|1bd4a47e6315dc504720076d4064dd30|e0995e2c01eea2db2a1e02e48b615382|a7784cf4df7915b46b69116dcfb82bf1|7f9fb3ee301cab6d042932913af64371|18280ed976f8724f9caec0ade9e70988|eb339ce637d3ceb20fd7c7c44c749cb0',
  f62: '234|82|45|61|1aef626a2d46068523040f18fb9dfb0d|e0995e2c01eea2db2a1e02e48b615382|ade2b03c55b367fc0d185a068e2f6882|7f9fb3ee301cab6d042932913af64371|4652031fe731fa69053b2ff7d6313d87|1a1cbf277aa18cde80c23207f75f51a6',
  f63: '238|82|46|65|756226c219e0169383eeb7d3a06c3303|e0995e2c01eea2db2a1e02e48b615382|91a8e3e7357a22d1b557367529bf91df|7f9fb3ee301cab6d042932913af64371|4b813fd633d94b02224e5921d0bd1b28|623d8716b783ae6fdf7e20c408476d70',
};
const MIGRATIONS = {
  f61: { version: '20261206010000', name: 'genesis_f6_meal_evidence_lifecycle', before: 'f54', after: 'f61', previous: '20261205040000' },
  f62: { version: '20261206020000', name: 'genesis_f6_womens_route', before: 'f61', after: 'f62', previous: '20261206010000' },
  f63: { version: '20261206030000', name: 'genesis_f6_preferences_metrics', before: 'f62', after: 'f63', previous: '20261206020000' },
};
const ORDER = ['f61', 'f62', 'f63'];
const FUNCTION = { slug: 'genesis-meal-evidence-retention', files: ['index.ts', 'retention.js', 'deno.json'] };
const NEW_TABLES = ['meal_evidence_policy', 'meal_evidence_lifecycle', 'meal_evidence_purge_runs', 'womens_performance_permissions',
  'womens_performance_clinical', 'email_preferences', 'email_preference_events', 'pilot_metric_events', 'pilot_nutrition_baselines'];
const TAG = '$f6_migration_text$';

// Tablas previas: filas y contenido con las columnas que tenían antes de F6.
const SNAP_BEFORE = `create temporary table f6_snap (t text primary key, cols text not null, n bigint, h text) on commit drop;
insert into f6_snap (t, cols)
select c.oid::regclass::text,
  coalesce((select string_agg(quote_ident(a.attname), ',' order by a.attnum) from pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '1')
from pg_class c join pg_namespace s on s.oid = c.relnamespace
where (s.nspname in ('public', 'private') and c.relkind = 'r')
   or c.oid in ('auth.users'::regclass, 'auth.identities'::regclass, 'storage.objects'::regclass, 'storage.buckets'::regclass);
do $snap$
declare r record; v_n bigint; v_h text;
begin
  for r in select t, cols from f6_snap loop
    execute format('select count(*), md5(coalesce(string_agg(x::text, %L order by x::text), %L)) from (select %s from %s) x', ',', '', r.cols, r.t)
      into v_n, v_h;
    update f6_snap set n = v_n, h = v_h where t = r.t;
  end loop;
end
$snap$;`;
const SNAP_CHANGED = `(select count(*)::text || ':' || coalesce(string_agg(s.t, ',' order by s.t) filter (where s.changed), 'none')
  from (select b.t, (to_regclass(b.t) is null or pg_temp.f6_snap_now(b.t, b.cols) is distinct from (b.n::text || '/' || b.h)) as changed from f6_snap b) s)`;
const SNAP_FN = `create function pg_temp.f6_snap_now(p_table text, p_cols text) returns text language plpgsql as $f$
declare v_n bigint; v_h text;
begin
  execute format('select count(*), md5(coalesce(string_agg(x::text, %L order by x::text), %L)) from (select %s from %s) x', ',', '', p_cols, p_table)
    into v_n, v_h;
  return v_n::text || '/' || v_h;
end
$f$;`;
// Objetos de push (funciones con su cuerpo y permisos, disparadores, tablas, columnas, políticas) y trabajos de cron.
const PUSH_SQL = `(select md5(concat_ws('#',
  (select string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')) || ':' || coalesce(p.proacl::text, ''), ',' order by p.oid::regprocedure::text)
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.proname ilike '%push%'),
  (select string_agg(pg_get_triggerdef(t.oid), ',' order by t.tgname) from pg_trigger t
     where not t.tgisinternal and t.tgrelid in ('public.push_subscriptions'::regclass, 'public.push_delivery_jobs'::regclass, 'public.system_notifications'::regclass)),
  (select string_agg(c.relname || ':' || coalesce(c.relacl::text, '') || ':' || c.relrowsecurity::text, ',' order by c.relname) from pg_class c
     where c.oid in ('public.push_subscriptions'::regclass, 'public.push_delivery_jobs'::regclass, 'public.system_notifications'::regclass)),
  (select string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' order by a.attrelid::regclass::text, a.attnum)
     from pg_attribute a where a.attrelid in ('public.push_subscriptions'::regclass, 'public.push_delivery_jobs'::regclass, 'public.system_notifications'::regclass) and a.attnum > 0 and not a.attisdropped),
  (select string_agg(tablename || '.' || policyname || ':' || cmd || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by tablename, policyname)
     from pg_policies where schemaname = 'public' and tablename in ('push_subscriptions', 'push_delivery_jobs', 'system_notifications')))))`;
const CRON_SQL = `(select case when to_regclass('cron.job') is null then 'sin-cron'
  else (xpath('/row/c/text()', query_to_xml('select count(*)::text || '':'' || coalesce(md5(string_agg(jobname || ''|'' || schedule || ''|'' || command || ''|'' || active::text, '','' order by jobid)), ''-'') as c from cron.job', false, true, '')))[1]::text end)`;
const CRON_F6_SQL = `(select case when to_regclass('cron.job') is null then 0
  else (xpath('/row/c/text()', query_to_xml('select count(*) as c from cron.job where command ilike ''%meal%evidence%'' or command ilike ''%retention%'' or jobname ilike ''%meal%evidence%''', false, true, '')))[1]::text::int end)`;
const NEW_ROWS_SQL = `(select string_agg(t || '=' || n::text, ',' order by t) from (select t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from private.%I', t), false, true, '')))[1]::text::int as n
  from unnest(array[${NEW_TABLES.map((t) => `'${t}'`).join(', ')}]) t) x)`;

const args = process.argv.slice(2);
const [action, which] = args;
const execute = args.includes('--execute');
const local = args.includes('--local');
const fingerprint = () => rowsStaging(`${FP_SQL} as fp`)[0].fp;
const stateOf = (fp) => Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');

function blob(path) {
  const buffer = execFileSync('git', ['show', `HEAD:${path}`], { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });
  if (buffer.includes(13)) fail(`${path}: el blob contiene CR.`);
  return buffer;
}
function migrationText(m) {
  const path = `supabase/migrations/${m.version}_${m.name}.sql`;
  const buffer = blob(path);
  const text = buffer.toString('utf8');
  if (text.includes(TAG)) fail('el texto contiene el delimitador reservado.');
  return { path, text, sha256: sha(buffer) };
}
function revertText(m) {
  const path = `supabase/rollbacks/${m.version}_${m.name}.revert.sql`;
  const buffer = blob(path);
  return { path, text: buffer.toString('utf8'), sha256: sha(buffer) };
}
const bodyOf = (text) => text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
function runFile(sqlText, label) {
  if (local) {
    if (F0_LAB.id !== 'genesis-f6') fail('--local solo en el laboratorio genesis-f6 (GENESIS_LAB=genesis-f6).');
    return psqlLocal(sqlText, { single: false, tuples: true });
  }
  const dir = resolve(REPO, '.lab/f6');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `staging-${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}
const errorLines = (out) => redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F6_/.test(l)).join(' ').slice(0, 900);
const stateCheck = (label, state) => `do $chk_${label}$ declare v text; begin select (${FP_SQL}) into v;
  if v <> '${STATES[state]}' then raise exception 'F6_STATE_MISMATCH ${label} %', v; end if; end $chk_${label}$;`;

if (action === 'function-hashes') {
  for (const file of FUNCTION.files) {
    const path = `supabase/functions/${FUNCTION.slug}/${file}`;
    console.log(`${sha(blob(path))}  ${path}`);
  }
  for (const m of ORDER.map((k) => MIGRATIONS[k])) {
    console.log(`${migrationText(m).sha256}  supabase/migrations/${m.version}_${m.name}.sql`);
    console.log(`${revertText(m).sha256}  supabase/rollbacks/${m.version}_${m.name}.revert.sql`);
  }
  process.exit(0);
}

if (local && action !== 'rehearse') fail('--local solo para rehearse.');
if (!local) assertStagingLink();

if (action === 'function-status') {
  const r = spawnSync(`npx --no-install supabase functions list --project-ref ${STAGING.ref} -o json`, { cwd: REPO, encoding: 'utf8', shell: true });
  if (r.status !== 0) fail(`no se pudo listar las funciones: ${redact(r.stderr).slice(-300)}`);
  const list = JSON.parse(r.stdout.slice(r.stdout.indexOf('[')));
  for (const f of list) console.log(`  ${f.slug} · v${f.version} · ${f.status} · verify_jwt ${f.verify_jwt}`);
  console.log(`F6 · funciones en revisión: ${list.length}; ${FUNCTION.slug} ${list.some((f) => f.slug === FUNCTION.slug) ? 'DESPLEGADA' : 'no desplegada'}`);
  process.exit(0);
}

// snapshot save|compare: filas y contenido de las tablas previas FUERA de transacción (antes de instalar y después), con las
// columnas que tenían antes; más las huellas de push y de cron. Solo recuentos y md5, en .lab/f6 (fuera de Git).
if (action === 'snapshot') {
  if (!['save', 'compare'].includes(which)) fail('uso: snapshot save|compare');
  const file = resolve(REPO, '.lab/f6/review-tables-before-install.json');
  const lit = (text) => `'${String(text).replace(/'/g, "''")}'`;
  const measure = (source) => rowsStaging(`select v.t, v.cols,
      (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s', v.t), false, true, '')))[1]::text as n,
      (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) as h from (select %s from %s) x', ',', '', v.cols, v.t), false, true, '')))[1]::text as h
    from (${source}) v order by v.t`);
  const digests = () => rowsStaging(`select ${PUSH_SQL} as push, ${CRON_SQL} as cron, ${CRON_F6_SQL} as cron_f6`)[0];
  if (which === 'save') {
    const tables = measure(`select c.oid::regclass::text as t,
        coalesce((select string_agg(quote_ident(a.attname), ',' order by a.attnum) from pg_attribute a
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '1') as cols
      from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where (s.nspname in ('public', 'private') and c.relkind = 'r')
         or c.oid in ('auth.users'::regclass, 'auth.identities'::regclass, 'storage.objects'::regclass, 'storage.buckets'::regclass)`);
    mkdirSync(resolve(REPO, '.lab/f6'), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), fingerprint: fingerprint(), ...digests(), tables }, null, 2)}\n`);
    console.log(`F6 · instantánea guardada: ${tables.length} tablas previas (recuentos y md5) · push ${digests().push} · ${file}`);
    process.exit(0);
  }
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  const now = measure(saved.tables.map((r) => `select ${lit(r.t)}::text as t, ${lit(r.cols)}::text as cols`).join(' union all '));
  const byName = new Map(now.map((r) => [r.t, r]));
  const changed = saved.tables.filter((r) => byName.get(r.t)?.n !== r.n || byName.get(r.t)?.h !== r.h);
  const d = digests();
  const good = changed.length === 0 && d.push === saved.push && d.cron === saved.cron && String(d.cron_f6) === '0';
  console.log(`F6 · comparación con la instantánea de ${saved.at}: ${saved.tables.length - changed.length}/${saved.tables.length} tablas previas idénticas (con sus columnas anteriores)
  ${changed.length ? `distintas: ${changed.map((r) => `${r.t} (${r.n} → ${byName.get(r.t)?.n ?? 'ausente'} filas)`).join(', ')}` : 'ninguna distinta'}
  push ${d.push === saved.push ? 'igual' : 'DISTINTO'} · cron ${d.cron === saved.cron ? 'igual' : 'DISTINTO'} · trabajos de retención ${d.cron_f6}
  ${good ? 'RESULTADO: correcto' : 'RESULTADO: NO superado'}`);
  process.exit(good ? 0 : 1);
}

if (action === 'status') {
  const fp = fingerprint();
  const rows = rowsStaging(`select
      (select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations where version >= '20261206000000') as f6,
      (select max(version) from supabase_migrations.schema_migrations) as last,
      (select count(*) from supabase_migrations.schema_migrations) as total,
      ${CRON_SQL} as cron, ${CRON_F6_SQL} as cron_f6, ${PUSH_SQL} as push`)[0];
  console.log(`F6 staging · estado del catálogo: ${stateOf(fp)}\n  huella ${fp}
  F6 registradas: ${rows.f6 ?? 'ninguna'} · última ${rows.last} · historial: ${rows.total}
  cron: ${rows.cron} · trabajos de retención: ${rows.cron_f6} · huella de push ${rows.push}`);
  process.exit(0);
}

if (action === 'rehearse') {
  const before = local ? null : fingerprint();
  if (!local && before !== STATES.f54) fail(`el catálogo de staging no es el estado previo probado (f54):\n  esperado ${STATES.f54}\n  actual   ${before}`);
  const mig = ORDER.map((k) => migrationText(MIGRATIONS[k]));
  const rev = ORDER.map((k) => revertText(MIGRATIONS[k]));
  // En Docker el laboratorio tiene F6 aplicada: dentro de la misma transacción se revierte primero hasta f54.
  const prefix = local ? `${bodyOf(rev[2].text)}\n${bodyOf(rev[1].text)}\n${bodyOf(rev[0].text)}\n` : '';
  const sql = `begin;
${prefix}${stateCheck('base', 'f54')}
${SNAP_FN}
${SNAP_BEFORE}
create temporary table f6_aux on commit drop as select ${PUSH_SQL} as push, ${CRON_SQL} as cron;
${bodyOf(mig[0].text)}
${stateCheck('f61', 'f61')}
${bodyOf(mig[1].text)}
${stateCheck('f62', 'f62')}
${bodyOf(mig[2].text)}
${stateCheck('f63', 'f63')}
create temporary table f6_after on commit drop as select ${SNAP_CHANGED} as snap, ${PUSH_SQL} as push, ${CRON_SQL} as cron, ${CRON_F6_SQL} as cron_f6,
  ${NEW_ROWS_SQL} as new_rows,
  (select count(*) from private.meal_evidence_policy where active and not execute_enabled)::text || '/' || (select count(*) from private.meal_evidence_policy where execute_enabled)::text as policy;
${bodyOf(rev[2].text)}
${stateCheck('rev63', 'f62')}
${bodyOf(rev[1].text)}
${stateCheck('rev62', 'f61')}
${bodyOf(rev[0].text)}
${stateCheck('rev61', 'f54')}
do $end$
declare a record; x record; v_snap text;
begin
  select * into a from f6_after;
  select * into x from f6_aux;
  select ${SNAP_CHANGED} into v_snap;
  raise exception 'F6_REHEARSAL_OK snap=% push_same=% cron_same=% cron_f6=% policy=% new_rows=% snap_reverted=% archives=%',
    a.snap, (a.push = x.push)::text, (a.cron = x.cron)::text, a.cron_f6, a.policy, a.new_rows, v_snap,
    (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relname like 'f6\\_archive\\_%');
end
$end$;
`;
  const r = runFile(sql, 'rehearse');
  const out = `${r.stdout}\n${r.stderr}`;
  const ok = out.match(/F6_REHEARSAL_OK snap=(\d+):(\S+) push_same=(\w+) cron_same=(\w+) cron_f6=(\d+) policy=(\S+) new_rows=(\S+) snap_reverted=(\d+):(\S+) archives=(\d+)/);
  if (!ok) fail(`ensayo combinado no superado: ${errorLines(out)}`);
  if (!local && fingerprint() !== before) fail('el ensayo dejó cambios en staging (no debería).');
  const [, tables, changed, pushSame, cronSame, cronF6, policy, newRows, tablesRev, changedRev, archives] = ok;
  const good = changed === 'none' && changedRev === 'none' && pushSame === 'true' && cronSame === 'true' && cronF6 === '0' && policy === '1/0' && archives === '0';
  console.log(`F6 · ensayo combinado en ${local ? `Docker ${F0_LAB.id}` : `staging ${STAGING.ref}`} (revertido; F6.1 ${mig[0].sha256.slice(0, 12)}…, F6.2 ${mig[1].sha256.slice(0, 12)}…, F6.3 ${mig[2].sha256.slice(0, 12)}…)
  huellas dentro del ensayo: f54 → f61 → f62 → f63 (las cuatro IDÉNTICAS a las medidas en Docker); reversión f63 → f62 → f61 → f54 (idénticas)
  tablas previas comparadas tras aplicar: ${tables}; con filas o contenido distintos: ${changed}
  tablas previas comparadas tras revertir: ${tablesRev}; con filas o contenido distintos: ${changedRev}; tablas de archivo: ${archives}
  objetos de push iguales: ${pushSame} · trabajos de cron iguales: ${cronSame} · cron de retención: ${cronF6}
  política activa sin ejecución real / con ejecución real: ${policy}
  filas en las tablas nuevas tras aplicar: ${newRows}
  ${good ? 'RESULTADO: correcto' : 'RESULTADO: NO superado'}`);
  process.exit(good ? 0 : 1);
}

if (!['apply', 'register', 'revert'].includes(action) || !MIGRATIONS[which]) {
  fail('uso: f6-staging-install.mjs status | snapshot save|compare | rehearse [--local] | apply|register|revert f61|f62|f63 [--execute] | function-hashes | function-status');
}
const M = MIGRATIONS[which];

if (action === 'apply') {
  const { path, text, sha256 } = migrationText(M);
  const before = fingerprint();
  if (before === STATES[M.after]) fail(`${M.name} ya está aplicada en staging (catálogo = estado ${M.after}); no se reaplica.`);
  if (before !== STATES[M.before]) fail(`el catálogo de staging no es el estado previo probado (${M.before}):\n  esperado ${STATES[M.before]}\n  actual   ${before}`);
  if (!execute) {
    const r = runFile(`begin;
${SNAP_FN}
${SNAP_BEFORE}
${bodyOf(text)}
do $dry$
begin
  raise exception 'F6_APPLY_DRY_RUN_OK snap=% fp=%', ${SNAP_CHANGED}, (${FP_SQL});
end $dry$;
`, `apply-dry-${which}`);
    const out = `${r.stdout}\n${r.stderr}`;
    const ok = out.match(/F6_APPLY_DRY_RUN_OK snap=(\d+):(\S+) fp=([0-9a-f|]+)/);
    if (!ok) fail(`ensayo de ${path} no superado: ${errorLines(out)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en staging (no debería).');
    const [, tables, changed, fp] = ok;
    console.log(`F6 · ensayo de aplicación de ${M.version} en staging: revertido (sha256 ${sha256.slice(0, 12)}…).
  huella dentro del ensayo ${fp}
  ${fp === STATES[M.after] ? `IDÉNTICA al estado ${M.after} probado en Docker` : `DISTINTA del estado ${M.after} probado en Docker`}
  tablas previas comparadas: ${tables}; con filas o contenido distintos: ${changed}`);
    process.exit(fp === STATES[M.after] && changed === 'none' ? 0 : 1);
  }
  const r = runFile(text, `apply-${which}`);
  if (r.status !== 0) fail(`aplicación de ${path} fallida (estado ${r.status}; la transacción no aplicó nada): ${errorLines(`${r.stdout}\n${r.stderr}`)}`);
  const after = fingerprint();
  if (after !== STATES[M.after]) fail(`aplicada, pero el catálogo NO es el estado probado (${M.after}):\n  esperado ${STATES[M.after]}\n  actual   ${after}`);
  console.log(`F6 · ${M.version} aplicada en staging. Catálogo idéntico al estado probado en Docker (${M.after}).\n  huella ${after}`);
  process.exit(0);
}

if (action === 'register') {
  const { text, sha256 } = migrationText(M);
  const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp text;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${sha256}' then
    raise exception 'F6_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${M.version}' or name = '${M.name}') then
    raise exception 'F6_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${M.previous}') then
    raise exception 'F6_REGISTER_PREVIOUS_NOT_REGISTERED ${M.previous}';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F6_REGISTER_LATER_VERSION_PRESENT';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES[M.after]}' then
    raise exception 'F6_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${M.version}', '${M.name}', array[v_text], 'f6-staging-install; catalogo verificado = estado probado en Docker genesis-f6; sha256 ${sha256.slice(0, 12)}');
  ${execute ? '' : "raise exception 'F6_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${M.version}';`;
  const r = runFile(sql, `register-${which}`);
  const out = `${r.stdout}\n${r.stderr}`;
  const reason = out.match(/F6_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
  if (!execute) {
    if (reason === 'F6_REGISTER_DRY_RUN_OK') { console.log(`F6 · registro (ensayo) de ${M.version}: todas las guardas se cumplen; revertido.`); process.exit(0); }
    fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
  }
  if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
  const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
  if (!row || row.sha256_texto !== sha256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
  console.log(`F6 · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto.slice(0, 12)}… · historial con ${row.total} versiones.`);
  process.exit(0);
}

// revert: orden inverso (f63 → f62 → f61). Quita también la fila del historial en la MISMA transacción. Sin datos F6 el catálogo
// vuelve exactamente al estado previo; con datos, las tablas quedan como private.f6_archive_* (se informa y se conserva).
const { path: revPath, text: revText, sha256: revSha } = revertText(M);
const before = fingerprint();
if (before !== STATES[M.after]) fail(`el catálogo no es el estado con ${M.name} (${M.after}):\n  esperado ${STATES[M.after]}\n  actual   ${before}`);
const r = runFile(`begin;
${bodyOf(revText)}
do $unregister$
declare v_fp text; v_archives int;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F6_REVERT_LATER_VERSION_PRESENT';
  end if;
  delete from supabase_migrations.schema_migrations where version = '${M.version}' and name = '${M.name}';
  select (${FP_SQL}) into v_fp;
  select count(*) into v_archives from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relname like 'f6\\_archive\\_%';
  if v_fp <> '${STATES[M.before]}' and v_archives = 0 then
    raise exception 'F6_REVERT_STATE_MISMATCH %', v_fp;
  end if;
  ${execute ? '' : "raise exception 'F6_REVERT_DRY_RUN_OK fp=% archives=%', v_fp, v_archives;"}
end
$unregister$;
commit;
`, `revert-${which}`);
const out = `${r.stdout}\n${r.stderr}`;
if (!execute) {
  const ok = out.match(/F6_REVERT_DRY_RUN_OK fp=([0-9a-f|]+) archives=(\d+)/);
  if (!ok) fail(`ensayo de reversión no superado: ${errorLines(out)}`);
  console.log(`F6 · reversión (ensayo) de ${M.version} con ${revPath} (sha256 ${revSha.slice(0, 12)}…): revertido.
  huella ${ok[1]} ${ok[1] === STATES[M.before] ? `= estado ${M.before}` : `(distinta de ${M.before}; ${ok[2]} tabla(s) de archivo)`}`);
  process.exit(0);
}
if (r.status !== 0) fail(`reversión no realizada (la transacción no aplicó nada): ${errorLines(out)}`);
const after = fingerprint();
console.log(`F6 · ${M.version} revertida en staging y retirada del historial.\n  huella ${after} ${after === STATES[M.before] ? `= estado ${M.before}` : '(con tablas private.f6_archive_*; ver informe)'}`);
