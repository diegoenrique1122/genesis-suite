// F7.4 de diciembre · Ciclo de la migración de insignias personalizadas en Docker (genesis-f7): aplicar, revertir y reaplicar,
// sin entregas y con entregas.
//   GENESIS_LAB=genesis-f7 node scripts/lab/f74-migration-cycle.mjs
// Escenario A (sin filas F7.4): aplicar cambia la huella sin cambiar datos; aplicar dos veces se niega; revertir devuelve la huella
// EXACTA de la base; revertir dos veces se niega; un archivo a medias bloquea la aplicación; reaplicar devuelve la misma huella que
// la primera aplicación.
// Escenario B (con plantillas y entregas) en UNA transacción que se revierte siempre (arnés de F0, cuentas f0-*@example.test):
// revertir NO borra ningún logro: archiva las dos tablas en private.f74_archive_* (idénticas, sin acceso de clientes) y no toca
// Fénix, perfiles ni programas; reaplicar las recupera tal cual (misma vitrina, misma vista del coach, mismas reglas y la misma
// huella de catálogo que una aplicación limpia). Termina con F7.4 aplicada y sin filas (laboratorio listo para los E2E).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f7') fail('el ciclo de F7.4 se ejecuta en el laboratorio genesis-f7 (GENESIS_LAB=genesis-f7).');
const NAME = '20261209010000_genesis_f7_4_custom_badges';
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIG = text(`supabase/migrations/${NAME}.sql`);
const REV = text(`supabase/rollbacks/${NAME}.revert.sql`);
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ').replace(/\s+/g, ' ').trim();
// Filas que F7.4 lee o no debe tocar (cuentas, perfiles, programas, Fénix, zonas de F4, avisos y auditoría).
const SOURCES = ['auth.users', 'public.users_master', 'public.coaches_profile', 'public.athletes_profile', 'public.athlete_programs',
  'public.badges_dictionary', 'public.athlete_earned_badges', 'public.system_notifications', 'public.audit_logs',
  'public.athlete_nutrition_plans', 'private.discipline_training_schedules'];
const DATA_HASH = `select md5(concat_ws('|', ${SOURCES.map((t) => `(select coalesce(md5(string_agg(x::text, ',' order by x::text)), '-') || count(*) from ${t} x)`).join(', ')}))`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const one = (sql) => queryLocal(sql)[0]?.[0] ?? '';
const fingerprint = () => queryLocal(FP)[0].join('|');
const data = () => one(DATA_HASH);
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const inTx = (...parts) => run(`begin;\n${parts.join('\n')}\nrollback;`);
const applied = () => one("select (to_regprocedure('public.genesis_coach_badges(text,jsonb)') is not null)::text") === 'true';
const archives = () => Number(one("select count(*) from pg_tables where schemaname = 'private' and tablename like 'f74\\_archive\\_%'"));
const rows = () => Number(one('select (select count(*) from private.coach_badge_templates) + (select count(*) from private.coach_badge_awards)'));
const residue = () => Number(one("select count(*) from auth.users where email like 'f0-%@example.test'"));

const hashFn = `create function pg_temp.f74b_hash(p_table text) returns text language plpgsql as $h$
declare v text;
begin
  if to_regclass(p_table) is null then return 'absent'; end if;
  execute format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || %L || count(*) from %s x', ',', 'empty', '#', p_table) into v;
  return v;
end $h$;`;

const scenarioB = (appliedFingerprint) => `${HARNESS}
${hashFn}
create function pg_temp.f74b_data() returns text language sql as $h$ ${DATA_HASH} $h$;
create function pg_temp.f74b_cb(p_uid uuid, p_action text, p_payload jsonb default '{}'::jsonb) returns jsonb language plpgsql as $f$
declare v_out text;
begin
  v_out := pg_temp.f0_as(p_uid, format('select public.genesis_coach_badges(%L, %L::jsonb)::text', p_action, p_payload::text));
  if v_out like 'OK:%' then return nullif(substr(v_out, 4), '')::jsonb - 'serverTime'; end if;
  return jsonb_build_object('error', v_out);
end $f$;
create temp table f74b (k text primary key, v text not null) on commit drop;
create function pg_temp.f74b_v(p_k text) returns text language sql as $v$ select v from f74b where k = p_k $v$;
do $f74b$
declare ce uuid; a1 uuid; a2 uuid; t1 uuid; t2 uuid; t3 uuid; award1 uuid; j jsonb;
begin
  ce := pg_temp.f0_coach('ELITE', 'f74b-coach');
  update public.coaches_profile set full_name = 'Coach F74B', instagram_handle = '@f74b.brand' where user_id = ce;
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f74b-a1');
  a2 := pg_temp.f0_athlete(ce, 'IGNICION', 'f74b-a2');
  perform pg_temp.f0_seat(a1);
  perform pg_temp.f0_seat(a2);
  t1 := (pg_temp.f74b_cb(ce, 'TEMPLATE_CREATE', '{"title":"Constancia","description":"Cuatro semanas sin saltarte sesiones","icon":"CALENDAR_CHECK","accent":"GOLD"}') -> 'template' ->> 'id')::uuid;
  t2 := (pg_temp.f74b_cb(ce, 'TEMPLATE_CREATE', '{"title":"Técnica impecable","icon":"TARGET","accent":"SKY"}') -> 'template' ->> 'id')::uuid;
  t3 := (pg_temp.f74b_cb(ce, 'TEMPLATE_CREATE', '{"title":"Compromiso","icon":"HEART_HANDSHAKE","accent":"ROSE"}') -> 'template' ->> 'id')::uuid;
  perform pg_temp.f74b_cb(ce, 'TEMPLATE_ARCHIVE', jsonb_build_object('templateId', t3, 'revision', 1));
  j := pg_temp.f74b_cb(ce, 'AWARD', jsonb_build_object('templateId', t1, 'athleteId', a1, 'note', 'Un mes entero sin fallar', 'requestId', gen_random_uuid()));
  award1 := (j -> 'award' ->> 'id')::uuid;
  perform pg_temp.f74b_cb(ce, 'AWARD', jsonb_build_object('templateId', t2, 'athleteId', a2, 'requestId', gen_random_uuid()));
  perform pg_temp.f74b_cb(pg_temp.f0_athlete_uid(a1), 'MARK_SEEN', jsonb_build_object('awardId', award1));
  perform pg_temp.f0_record('B.1', 'Con datos: 3 plantillas (1 archivada) y 2 entregas (1 vista) a atletas Élite e Ignición',
    (select count(*) from private.coach_badge_templates where coach_id = pg_temp.f0_coach_pid(ce)) = 3
    and (select count(*) from private.coach_badge_awards where issuer_coach_id = pg_temp.f0_coach_pid(ce)) = 2
    and (select count(*) from private.coach_badge_awards where issuer_coach_id = pg_temp.f0_coach_pid(ce) and seen_at is not null) = 1, j::text);
  insert into f74b values ('ce', ce), ('a1', a1), ('t1', t1), ('award1', award1),
    ('a1u', pg_temp.f0_athlete_uid(a1)), ('a2u', pg_temp.f0_athlete_uid(a2)),
    ('h_tpl', pg_temp.f74b_hash('private.coach_badge_templates')), ('h_awd', pg_temp.f74b_hash('private.coach_badge_awards')),
    ('mine1', pg_temp.f74b_cb(pg_temp.f0_athlete_uid(a1), 'MY_BADGES')::text),
    ('mine2', pg_temp.f74b_cb(pg_temp.f0_athlete_uid(a2), 'MY_BADGES')::text),
    ('overview', pg_temp.f74b_cb(ce, 'COACH_OVERVIEW')::text), ('data', pg_temp.f74b_data());
end
$f74b$;
${body(REV)}
do $f74b_reverted$
declare ce uuid := pg_temp.f74b_v('ce')::uuid; out text;
begin
  perform pg_temp.f0_record('B.2', 'Revertir con entregas: las dos tablas quedan archivadas e idénticas (mismas filas); ninguna activa; ningún logro borrado',
    pg_temp.f74b_hash('private.f74_archive_coach_badge_templates') = pg_temp.f74b_v('h_tpl')
    and pg_temp.f74b_hash('private.f74_archive_coach_badge_awards') = pg_temp.f74b_v('h_awd')
    and pg_temp.f74b_v('h_awd') not like 'empty%'
    and to_regclass('private.coach_badge_templates') is null and to_regclass('private.coach_badge_awards') is null,
    pg_temp.f74b_hash('private.f74_archive_coach_badge_awards'));
  out := pg_temp.f0_as(ce, 'select public.genesis_coach_badges(''COACH_OVERVIEW'', ''{}'')::text');
  perform pg_temp.f0_record('B.3', 'Revertir con entregas: la RPC desaparece para el cliente (42883), sin auxiliares genesis_cb_* ni disparador de guarda',
    out like 'ERR:42883%'
    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname like 'genesis\\_cb\\_%')
    and not exists (select 1 from pg_trigger where tgname = 'trg_genesis_cb_guard_award'), out);
  out := pg_temp.f0_as(pg_temp.f74b_v('a1u')::uuid, 'select count(*)::text from private.f74_archive_coach_badge_awards');
  perform pg_temp.f0_record('B.4', 'El archivo no es accesible para clientes (42501): RLS activada y sin permisos para anon, authenticated ni service_role',
    out like 'ERR:42501%'
    and (select bool_and(relrowsecurity) from pg_class
         where oid in ('private.f74_archive_coach_badge_templates'::regclass, 'private.f74_archive_coach_badge_awards'::regclass))
    and not has_table_privilege('authenticated', 'private.f74_archive_coach_badge_awards', 'SELECT')
    and not has_table_privilege('anon', 'private.f74_archive_coach_badge_templates', 'SELECT')
    and not has_table_privilege('service_role', 'private.f74_archive_coach_badge_awards', 'SELECT'), out);
  perform pg_temp.f0_record('B.5', 'Revertir con entregas: cuentas, perfiles, programas, Fénix, zonas, avisos y auditoría intactos',
    pg_temp.f74b_data() = pg_temp.f74b_v('data'));
end
$f74b_reverted$;
${body(MIG)}
do $f74b_reapplied$
declare
  ce uuid := pg_temp.f74b_v('ce')::uuid; a1u uuid := pg_temp.f74b_v('a1u')::uuid; a2u uuid := pg_temp.f74b_v('a2u')::uuid;
  award1 uuid := pg_temp.f74b_v('award1')::uuid; j jsonb; fp text;
begin
  perform pg_temp.f0_record('B.6', 'Reaplicar recupera exactamente lo archivado (las dos tablas, mismas filas) y no deja archivos',
    pg_temp.f74b_hash('private.coach_badge_templates') = pg_temp.f74b_v('h_tpl')
    and pg_temp.f74b_hash('private.coach_badge_awards') = pg_temp.f74b_v('h_awd')
    and to_regclass('private.f74_archive_coach_badge_templates') is null and to_regclass('private.f74_archive_coach_badge_awards') is null);
  perform pg_temp.f0_record('B.7', 'Reaplicar: la vitrina de los dos atletas y la vista del coach responden exactamente igual que antes de revertir',
    pg_temp.f74b_cb(a1u, 'MY_BADGES')::text = pg_temp.f74b_v('mine1')
    and pg_temp.f74b_cb(a2u, 'MY_BADGES')::text = pg_temp.f74b_v('mine2')
    and pg_temp.f74b_cb(ce, 'COACH_OVERVIEW')::text = pg_temp.f74b_v('overview'), pg_temp.f74b_cb(a1u, 'MY_BADGES')::text);
  j := pg_temp.f74b_cb(ce, 'AWARD', jsonb_build_object('templateId', pg_temp.f74b_v('t1')::uuid, 'athleteId', pg_temp.f74b_v('a1')::uuid,
    'requestId', gen_random_uuid()));
  perform pg_temp.f0_record('B.8', 'Tras recuperar: la regla diaria sigue (ALREADY_AWARDED con la entrega recuperada) y «vista» sigue siendo idempotente',
    j ->> 'outcome' = 'ALREADY_AWARDED' and j -> 'award' ->> 'id' = award1::text
    and pg_temp.f74b_cb(a1u, 'MARK_SEEN', jsonb_build_object('awardId', award1)) ->> 'outcome' = 'ALREADY_SEEN', j::text);
  begin
    update private.coach_badge_awards set note = 'cambiada' where id = award1;
    perform pg_temp.f0_record('B.9', 'Tras recuperar: la guarda de inmutabilidad vuelve a estar activa', false, 'el UPDATE no se rechazó');
  exception when others then
    perform pg_temp.f0_record('B.9', 'Tras recuperar: la guarda de inmutabilidad vuelve a estar activa', sqlerrm like 'GENESIS_BADGES_AWARD_IMMUTABLE%', sqlerrm);
  end;
  fp := (${FP.replace(/;\s*$/, '')});
  perform pg_temp.f0_record('B.10', 'Tras recuperar: el catálogo es idéntico al de una aplicación limpia (misma huella)',
    fp = '${appliedFingerprint.replace(/'/g, "''")}', fp);
  perform pg_temp.f0_record('B.11', 'Tras recuperar: el resto de los datos sigue intacto', pg_temp.f74b_data() = pg_temp.f74b_v('data'));
end
$f74b_reapplied$;
${EMIT}`;

let base = null;
let state = null;
try {
  console.log(`F7.4 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (archives() !== 0) fail('hay tablas private.f74_archive_* en el laboratorio: revísalas antes de ciclar (no se borran automáticamente).');
  if (applied()) {
    if (rows() !== 0) fail('F7.4 está aplicada con plantillas o entregas: limpia antes los datos QA (el ciclo no borra logros).');
    const r = run(REV);
    if (r.status !== 0) fail(`no se pudo partir de la base: ${r.stderr.slice(0, 300)}`);
  }
  base = fingerprint();
  const dataBase = data();
  check('C.1', 'Base sin F7.4 ni archivos y huella del catálogo tomada', !applied() && archives() === 0);

  let r = run(MIG);
  state = fingerprint();
  check('C.2', 'Aplicar F7.4: correcto (aserciones internas), cambia el catálogo y no cambia datos', r.status === 0 && state !== base && data() === dataBase, r.stderr);
  r = run(MIG);
  check('C.3', 'Aplicar otra vez: se niega (GENESIS_F74_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F74_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(REV);
  check('C.4', 'Revertir sin entregas: huella EXACTA de la base, sin archivos y sin cambios de datos',
    r.status === 0 && fingerprint() === base && archives() === 0 && data() === dataBase, r.stderr || fingerprint());
  r = run(REV);
  check('C.5', 'Revertir otra vez: se niega (GENESIS_F74_NOT_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F74_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, r.stderr);
  r = inTx('create table private.f74_archive_coach_badge_awards (id uuid);', body(MIG));
  check('C.6', 'Archivo a medias (solo una de las dos tablas): aplicar se niega (GENESIS_F74_ARCHIVE_INCOMPLETE) sin cambios',
    r.status !== 0 && /GENESIS_F74_ARCHIVE_INCOMPLETE/.test(r.stderr) && fingerprint() === base, r.stderr);
  r = run(MIG);
  check('C.7', 'Reaplicar: misma huella que la primera aplicación', r.status === 0 && fingerprint() === state, r.stderr || fingerprint());

  const b = psqlLocal(scenarioB(state), { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  else for (const item of emitted) check(item.id, item.description, item.ok, item.detail);
  check('C.8', 'Tras el escenario B: huella igual a la aplicada, sin filas F7.4 ni archivos, datos sin cambios y sin cuentas f0-*',
    fingerprint() === state && rows() === 0 && archives() === 0 && data() === dataBase && residue() === 0);
} finally {
  const failed = results.filter((item) => !item.ok).length;
  mkdirSync(resolve(REPO, '.lab/f7'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f7/f74-migration-cycle.json'), `${JSON.stringify({ at: new Date().toISOString(), lab: F0_LAB.id,
    base, applied: state, results }, null, 2)}\n`);
  console.log(`F7.4 · ciclo de migración: ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
  process.exitCode = failed ? 1 : 0;
}
