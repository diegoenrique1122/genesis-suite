// Ciclo de vida de la migración de F0 en el laboratorio local (solo Docker genesis-f0):
//   A (base) -> semilla con discipline_metrics -> aplicar (B) -> revertir (C == A, dato restaurado) -> reaplicar (D == B).
// Prueba que la reversión devuelve el catálogo exacto y que el resumen de Disciplina no se pierde en ningún sentido.
// Deja el laboratorio con F0 aplicada y sin filas de prueba. Los SQL viajan en UTF-8 por la entrada estándar de psql.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertLocalTarget, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

const MIGRATION = 'supabase/migrations/20261130160000_genesis_f0_plan_caps_permissions.sql';
const REVERT = 'supabase/rollbacks/20261130160000_genesis_f0_plan_caps_permissions.revert.sql';
const FP = `select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')), ',' order by p.oid::regprocedure::text))
  || '|' || (select md5(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by schemaname, tablename, policyname)) from pg_policies where schemaname in ('public','private'))
  || '|' || (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal)
  || '|' || (select count(*) from pg_tables where schemaname in ('public','private'))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'`;
const SEED_PAYLOAD = '{"f0_seed": true, "water": "2", "meals": [{"meal_num": 1, "status": "YES"}]}';

// queryLocal separa columnas por «|»: se vuelve a unir la fila completa (funciones|políticas|disparadores|tablas).
const fingerprint = () => queryLocal(FP)[0].join('|');
const run = (file) => {
  const r = psqlLocal(readFileSync(resolve(REPO, file), 'utf8'), { single: false, tuples: false });
  if (r.status !== 0) fail(`${file} falló: ${redact(r.stderr).split('\n').filter((l) => /ERROR|CONTEXT/.test(l)).join(' ').slice(0, 500)}`);
};
const value = (sql) => queryLocal(sql)[0]?.[0] ?? '';
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(4)} ${description}${ok ? '' : ` → ${detail}`}`);
};

try {
  assertLocalTarget();
  if (value("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  if (value("select to_regprocedure('private.genesis_coach_plan_athlete_cap(text)') is null") !== 't') fail('F0 ya está aplicada: el ciclo parte de la base (npm run lab:f0:up sobre un laboratorio nuevo).');
  console.log('F0 · ciclo de la migración en Docker local genesis-f0');

  const a = fingerprint();
  // Semilla comprometida: un atleta con resumen de Disciplina en el perfil, como podría existir en producción.
  queryLocal(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', 'f0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'f0-cycle-seed@example.test', now(),
            '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"ATHLETE","full_name":"F0 ciclo"}', now(), now());
    update public.athletes_profile set discipline_metrics = '${SEED_PAYLOAD}'::jsonb where user_id = 'f0000000-0000-4000-8000-000000000001';
    commit;`);
  const seedSql = "select discipline_metrics::text from public.athletes_profile where user_id = 'f0000000-0000-4000-8000-000000000001'";
  const original = value(seedSql);
  check('S', 'semilla con discipline_metrics en el perfil', original.includes('f0_seed'), original);

  run(MIGRATION);
  const b = fingerprint();
  check('B1', 'aplicar: el perfil queda sin el resumen', value(seedSql) === '', value(seedSql));
  check('B2', 'aplicar: el resumen está en el archivo privado, idéntico',
    value("select (payload = '" + SEED_PAYLOAD + "'::jsonb)::text from private.athlete_discipline_snapshots s join public.athletes_profile ap on ap.id = s.athlete_id where ap.user_id = 'f0000000-0000-4000-8000-000000000001'") === 'true');

  run(REVERT);
  const c = fingerprint();
  check('C1', 'revertir: catálogo idéntico a la base (funciones, políticas, disparadores, tablas)', c === a, `${a} vs ${c}`);
  check('C2', 'revertir: el resumen vuelve al perfil sin cambios',
    value(`select (discipline_metrics = '${SEED_PAYLOAD}'::jsonb)::text from public.athletes_profile where user_id = 'f0000000-0000-4000-8000-000000000001'`) === 'true');

  run(MIGRATION);
  const d = fingerprint();
  check('D1', 'reaplicar: mismo catálogo que la primera aplicación', d === b, `${b} vs ${d}`);

  queryLocal(`begin;
    delete from public.athletes_profile where user_id = 'f0000000-0000-4000-8000-000000000001';
    delete from public.users_master where id = 'f0000000-0000-4000-8000-000000000001';
    delete from auth.users where id = 'f0000000-0000-4000-8000-000000000001';
    commit;`);
  const left = value(`select coalesce(string_agg(format('%s=%s', t, n), ' '), '') from (
      select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r') x where n > 0`);
  check('L', 'limpieza: 0 filas en public/private', left === '', left);

  console.log(`\nHuellas  A base ${a}\n         B F0   ${b}\n         C rev  ${c}\n         D F0   ${d}`);
  const ok = results.every(Boolean);
  console.log(`F0 · ciclo: ${results.filter(Boolean).length}/${results.length} correctas. El laboratorio queda con F0 aplicada.`);
  process.exit(ok ? 0 : 1);
} catch (error) {
  fail(error.message);
}
