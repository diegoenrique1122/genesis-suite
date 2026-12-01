// Ciclo de vida de las migraciones de F1 en el laboratorio local (solo Docker genesis-f1, espejo de staging):
//   A (base) -> semilla heredada -> aplicar (B) -> semilla con código -> revertir (C == A, datos conservados)
//   -> reaplicar (D == B, datos conservados).
//   GENESIS_LAB=genesis-f1 node scripts/lab/f1-migration-cycle.mjs [goals|indexes|all]
// La huella incluye funciones, políticas, permisos, Storage, disparadores, tablas e índices.
// Deja el laboratorio con las migraciones aplicadas y sin filas de prueba.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { F0_LAB, REPO, assertLocalTarget, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f1') fail('el ciclo de F1 solo se ejecuta en el laboratorio genesis-f1 (GENESIS_LAB=genesis-f1).');

export const F1_MIGRATIONS = Object.freeze({
  goals: {
    migration: 'supabase/migrations/20261201222303_genesis_f1_goal_contract.sql',
    revert: 'supabase/rollbacks/20261201222303_genesis_f1_goal_contract.revert.sql',
    applied: "select (to_regprocedure('private.genesis_goal_accepted(text)') is not null)::text",
  },
});

const FP = `select concat_ws('|',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')),
  (select count(*) from pg_policies where schemaname in ('public','private')),
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal),
  (select count(*) from pg_tables where schemaname in ('public','private')),
  (select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'),
  (select md5(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by schemaname, tablename, policyname)) from pg_policies where schemaname in ('public','private')),
  (select md5(coalesce((select string_agg(c.oid::regclass::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) x), ',' order by c.oid::regclass::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','S','p')), '')
     || coalesce((select string_agg(p.oid::regprocedure::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) x), ',' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')), ''))),
  (select md5(coalesce(string_agg(policyname || ':' || permissive || ':' || cmd || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by policyname), '')) from pg_policies where schemaname = 'storage' and tablename = 'objects'),
  (select md5(coalesce(string_agg(schemaname || '.' || indexname || ':' || indexdef, ',' order by schemaname, indexname), '')) from pg_indexes where schemaname in ('public','private'))
)`;

const fingerprint = () => queryLocal(FP)[0].join('|');
const run = (file) => {
  const r = psqlLocal(readFileSync(resolve(REPO, file), 'utf8'), { single: false, tuples: false });
  // Lanza (no sale del proceso) para que la limpieza de la semilla se ejecute también ante un fallo.
  if (r.status !== 0) throw new Error(`${file} falló: ${redact(r.stderr).split('\n').filter((l) => /ERROR|CONTEXT/.test(l)).join(' ').slice(0, 600)}`);
};
const value = (sql) => queryLocal(sql)[0]?.[0] ?? '';
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : ` → ${detail}`}`);
};

// Atletas de prueba con cuentas f0-cycle-*: la semilla se confirma (commit) para atravesar la aplicación y la reversión.
const SEEDS = {
  legacy: 'f1000000-0000-4000-8000-000000000001',
  coded: 'f1000000-0000-4000-8000-000000000002',
};
const seedUser = (id, tag) => queryLocal(`begin;
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', '${id}', 'authenticated', 'authenticated', 'f0-cycle-${tag}@example.test', now(),
          '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"ATHLETE","full_name":"F1 ciclo ${tag}"}', now(), now());
  commit;`);
const athleteRow = (id) => value(`select (to_jsonb(ap) - 'updated_at')::text from public.athletes_profile ap where ap.user_id = '${id}'`);
const tryUpdate = (id, assignment) => {
  const r = psqlLocal(`update public.athletes_profile set ${assignment} where user_id = '${id}';`, { single: true, tuples: true });
  return r.status === 0 ? 'OK' : `ERR:${redact(r.stderr).split('\n').find((l) => /ERROR/.test(l)) ?? ''}`;
};

function cycleGoals() {
  const { migration, revert, applied } = F1_MIGRATIONS.goals;
  if (value(applied) !== 'false') fail('el contrato de objetivos ya está aplicado: el ciclo parte de la base (laboratorio recién levantado).');
  console.log('F1 · ciclo de la migración de objetivos (genesis-f1)');
  const a = fingerprint();

  seedUser(SEEDS.legacy, 'legacy');
  queryLocal(`begin; update public.athletes_profile set goal = 'Recomposición', weight = 70,
    custom_macros = '{"totals":{"calories":2000,"protein":150,"carbs":200,"fats":60}}'::jsonb where user_id = '${SEEDS.legacy}'; commit;`);
  const legacyBefore = athleteRow(SEEDS.legacy);
  check('S1', 'semilla heredada: objetivo «Recomposición» con macros aprobadas', legacyBefore.includes('"goal": "Recomposición"'), legacyBefore);
  check('S2', 'base: un código nuevo todavía se rechaza (contrato anterior)', tryUpdate(SEEDS.legacy, "goal = 'MAINTENANCE'").startsWith('ERR'));

  run(migration);
  const b = fingerprint();
  check('B1', 'aplicar: la fila heredada no cambia (sin conversión masiva)', athleteRow(SEEDS.legacy) === legacyBefore);
  seedUser(SEEDS.coded, 'coded');
  check('B2', 'aplicar: se guarda un objetivo con código (MUSCLE_GAIN)', tryUpdate(SEEDS.coded, "goal = 'MUSCLE_GAIN', weight = 80") === 'OK');
  const codedBefore = athleteRow(SEEDS.coded);

  run(revert);
  const c = fingerprint();
  check('C1', 'revertir: catálogo idéntico a la base (funciones, políticas, permisos, Storage, índices)', c === a, `${a}\n             vs ${c}`);
  check('C2', 'revertir: la fila heredada sigue idéntica', athleteRow(SEEDS.legacy) === legacyBefore);
  check('C3', 'revertir: el objetivo con código se conserva (no se borra para recuperar el catálogo anterior)', athleteRow(SEEDS.coded) === codedBefore);
  check('C4', 'revertir: esa fila sigue siendo editable en otros campos (el validador solo revisa lo que cambia)',
    tryUpdate(SEEDS.coded, 'weight = 81') === 'OK' && value(`select goal from public.athletes_profile where user_id = '${SEEDS.coded}'`) === 'MUSCLE_GAIN');
  check('C5', 'revertir: sin F1 no se aceptan códigos nuevos (por eso la interfaz de F1 se retira antes)',
    tryUpdate(SEEDS.legacy, "goal = 'FAT_LOSS'").startsWith('ERR'));

  run(migration);
  const d = fingerprint();
  check('D1', 'reaplicar: mismo catálogo que la primera aplicación', d === b, `${b}\n             vs ${d}`);
  check('D2', 'reaplicar: filas heredada y con código intactas',
    athleteRow(SEEDS.legacy) === legacyBefore && value(`select goal from public.athletes_profile where user_id = '${SEEDS.coded}'`) === 'MUSCLE_GAIN');
  return { a, b, c, d };
}

function cleanup() {
  const ids = Object.values(SEEDS).map((id) => `'${id}'`).join(',');
  queryLocal(`begin;
    delete from public.athletes_profile where user_id in (${ids});
    delete from public.users_master where id in (${ids});
    delete from auth.users where id in (${ids});
    commit;`);
  const left = value(`select coalesce(string_agg(format('%s=%s', t, n), ' '), '') from (
      select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r') x where n > 0`);
  check('L', 'limpieza: 0 filas en public/private', left === '', left);
}

try {
  assertLocalTarget();
  if (value("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  const which = process.argv[2] ?? 'goals';
  if (!['goals'].includes(which)) fail('uso: f1-migration-cycle.mjs goals');
  const prints = cycleGoals();
  cleanup();
  console.log(`\nHuellas  A base ${prints.a}\n         B F1   ${prints.b}\n         C rev  ${prints.c}\n         D F1   ${prints.d}`);
  console.log(`F1 · ciclo: ${results.filter(Boolean).length}/${results.length} correctas. El laboratorio queda con la migración aplicada.`);
  process.exit(results.every(Boolean) ? 0 : 1);
} catch (error) {
  try { cleanup(); } catch { /* el error original es el relevante */ }
  fail(error.message);
}
