// F7.6 de diciembre · Ciclo de las dos migraciones de borradores automáticos en Docker (genesis-f7): aplicar, revertir y
// reaplicar, sin filas y con filas.
//   GENESIS_LAB=genesis-f7 node scripts/lab/f76-migration-cycle.mjs
// Escenario A (sin filas F7.6): aplicar cambia la huella sin cambiar datos y deja el procesamiento apagado; aplicar dos veces se
// niega; revertir la principal con el disparo programado se niega; revertir (disparo y principal) devuelve la huella EXACTA de
// la base, la restricción de «Hoy» de F5 y ningún trabajo de cron; revertir dos veces se niega; un archivo a medias bloquea la
// aplicación; reaplicar devuelve la misma huella que la primera aplicación.
// Escenario B (con tareas, borradores, aprobaciones, zonas y decisiones de «Hoy») en UNA transacción que se revierte siempre
// (arnés de F0, cuentas f0-*@example.test): revertir NO borra nada de lo preparado ni aprobado: archiva las cinco tablas en
// private.f76_archive_* (idénticas, sin acceso de clientes), «Hoy» vuelve a la tarjeta PROPOSAL de F5 y el resto de datos no
// cambia; reaplicar lo recupera tal cual (misma lectura del coach, mismo «Hoy», misma huella que una aplicación limpia) con el
// procesamiento apagado. Termina con F7.6 aplicada y sin filas (laboratorio listo para los E2E).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f7') fail('el ciclo de F7.6 se ejecuta en el laboratorio genesis-f7 (GENESIS_LAB=genesis-f7).');
const MAIN = '20261209200000_genesis_f7_6_program_drafts';
const DISPATCH = '20261209200100_genesis_f7_6_program_drafts_dispatch';
const JOB = 'genesis-program-drafts-every-minute';
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIG = text(`supabase/migrations/${MAIN}.sql`);
const MIG2 = text(`supabase/migrations/${DISPATCH}.sql`);
const REV = text(`supabase/rollbacks/${MAIN}.revert.sql`);
const REV2 = text(`supabase/rollbacks/${DISPATCH}.revert.sql`);
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
// Ayudantes de la suite SQL de F7.6 (todo lo anterior al primer bloque de comprobaciones).
const SUITE = text('supabase/tests/f76/10_program_drafts.sql');
const HELPERS = SUITE.slice(0, SUITE.indexOf('do $suite$'));
if (!HELPERS.includes('create function pg_temp.f76_claim')) fail('no se encontraron los ayudantes de la suite de F7.6.');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ').replace(/\s+/g, ' ').trim();
const F5_CATEGORY_DEF = "CHECK ((category = ANY (ARRAY['CHAT'::text, 'WOMENS'::text, 'INACTIVITY'::text, 'PROPOSAL'::text, 'ROUTINE'::text, 'GOAL_CHANGE'::text, 'REASSESSMENT'::text, 'GOAL_AMBIGUOUS'::text, 'RENEWAL'::text, 'EXPIRED'::text, 'MILESTONE'::text, 'NUTRITION_END'::text, 'COVERAGE'::text, 'RETURN'::text, 'PERFORMANCE_TREND'::text, 'VOLUME_REFERENCE'::text, 'PAIN_SIGNAL'::text])))";
// Filas que F7.6 lee o no debe tocar (cuentas, perfiles, programas, encuesta, propuestas, planes, reevaluaciones, avisos,
// auditoría y las decisiones de «Hoy» que no son PROGRAM_DRAFT).
const SOURCES = ['auth.users', 'public.users_master', 'public.coaches_profile', 'public.athletes_profile', 'public.athlete_programs',
  'private.nutrition_survey_requests', 'private.nutrition_survey_answers', 'private.nutrition_proposals',
  'public.athlete_nutrition_plans', 'public.athlete_nutrition_plan_versions', 'public.athlete_nutrition_meals',
  'private.protocol_reassessment_requests', 'public.system_notifications', 'public.audit_logs',
  "(select * from private.triage_decisions where category <> 'PROGRAM_DRAFT')"];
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
const applied = () => one("select (to_regclass('private.program_draft_tasks') is not null)::text") === 'true';
const dispatchApplied = () => one("select (to_regprocedure('private.genesis_dispatch_program_drafts()') is not null)::text") === 'true';
const jobs = () => Number(one(`select count(*) from cron.job where jobname = '${JOB}'`));
const archives = () => Number(one("select count(*) from pg_tables where schemaname = 'private' and tablename like 'f76\\_archive\\_%'"));
const rows = () => Number(one(`select (select count(*) from private.program_draft_tasks) + (select count(*) from private.training_plan_drafts)
  + (select count(*) from private.program_draft_approvals) + (select count(*) from private.athlete_reported_time_zones)
  + (select count(*) from private.triage_decisions where category = 'PROGRAM_DRAFT')`));
const categoryDef = () => one(`select pg_get_constraintdef(c.oid) from pg_constraint c
  where c.conrelid = 'private.triage_decisions'::regclass and c.conname = 'triage_decisions_category_check'`);
const processing = () => one('select processing_enabled::text from private.program_draft_settings where id');
const residue = () => Number(one("select count(*) from auth.users where email like 'f0-%@example.test'"));

const hashFn = `create function pg_temp.f76b_hash(p_table text) returns text language plpgsql as $h$
declare v text;
begin
  if to_regclass(p_table) is null then return 'absent'; end if;
  execute format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || %L || count(*) from %s x', ',', 'empty', '#', p_table) into v;
  return v;
end $h$;
create function pg_temp.f76b_decisions() returns text language sql as $h$
  select coalesce(md5(string_agg(x::text, ',' order by x::text)), 'empty') || '#' || count(*)
  from private.triage_decisions x where x.category = 'PROGRAM_DRAFT' $h$;`;
const TABLES = ['program_draft_tasks', 'training_plan_drafts', 'program_draft_approvals', 'athlete_reported_time_zones'];

const scenarioB = (appliedFingerprint) => `${HARNESS}
${HELPERS}
${hashFn}
create function pg_temp.f76b_data() returns text language sql as $h$ ${DATA_HASH} $h$;
create temp table f76b (k text primary key, v text not null) on commit drop;
create function pg_temp.f76b_v(p_k text) returns text language sql as $v$ select v from f76b where k = p_k $v$;
do $f76b$
declare
  ce uuid; a uuid; au uuid; b uuid; bu uuid; c uuid; cu uuid;
  t private.program_draft_tasks; claim jsonb; j jsonb; d private.training_plan_drafts; ver public.athlete_nutrition_plan_versions;
  out text; card jsonb;
begin
  ce := pg_temp.f0_coach('ELITE', 'f76b-coach');
  update private.program_draft_settings set processing_enabled = true where id;
  -- a: ambos servicios listos; entrenamiento editado y aprobado por el coach.
  a := pg_temp.f76_athlete(ce, 'ELITE', 'f76b-a'); au := pg_temp.f0_athlete_uid(a);
  perform pg_temp.f0_as(au, 'select public.genesis_report_time_zone(''America/Bogota'')::text');
  perform pg_temp.f76_survey(au);
  perform pg_temp.f0_seat(a);
  perform pg_temp.f76_training_answers(ce, a, jsonb_build_object('experience', 'INTERMEDIATE', 'daysPerWeek', '4',
    'sessionMinutes', '60', 'equipment', 'Gimnasio', 'limitations', ''));
  t := pg_temp.f76_task(a, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  perform pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(a, 1)));
  t := pg_temp.f76_task(a, 'TRAINING');
  claim := pg_temp.f76_claim(t.id);
  perform pg_temp.f76_worker('CONTEXT', claim);
  perform pg_temp.f76_worker('COMMIT_TRAINING', claim || jsonb_build_object('result', pg_temp.f76_training_result('READY', pg_temp.f76_plan(4))));
  select * into d from private.training_plan_drafts where id = (pg_temp.f76_task(a, 'TRAINING')).draft_ref;
  perform pg_temp.f76_drafts(ce, 'SAVE_TRAINING', a, jsonb_build_object('draftId', d.id, 'expectedRevision', 1,
    'plan', jsonb_set(d.plan, '{0,title}', '"Editado por el coach"'::jsonb)));
  out := pg_temp.f76_drafts(ce, 'APPROVE_TRAINING', a, jsonb_build_object('draftId', d.id, 'expectedRevision', 2, 'note', 'Revisado'));
  -- b: nutrición aprobada (seleccionada) por el coach.
  b := pg_temp.f76_athlete(ce, 'IGNICION', 'f76b-b'); bu := pg_temp.f0_athlete_uid(b);
  perform pg_temp.f0_as(bu, 'select public.genesis_report_time_zone(''Europe/Madrid'')::text');
  perform pg_temp.f76_survey(bu);
  perform pg_temp.f76_program(b, 'NUTRITION');
  t := pg_temp.f76_task(b, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  perform pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(b, 1, 'Europe/Madrid')));
  select * into ver from public.athlete_nutrition_plan_versions where id = (pg_temp.f76_task(b, 'NUTRITION')).draft_ref;
  out := out || ' / ' || pg_temp.f76_drafts(ce, 'APPROVE_NUTRITION', b, jsonb_build_object('versionId', ver.id, 'expectedRevision', ver.draft_revision));
  -- c: nutrición lista para revisar; el coach aplaza su tarjeta de «Hoy».
  c := pg_temp.f76_athlete(ce, 'IGNICION', 'f76b-c'); cu := pg_temp.f0_athlete_uid(c);
  perform pg_temp.f0_as(cu, 'select public.genesis_report_time_zone(''America/Mexico_City'')::text');
  perform pg_temp.f76_survey(cu);
  perform pg_temp.f76_program(c, 'NUTRITION');
  t := pg_temp.f76_task(c, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  j := pg_temp.f76_worker('CONTEXT', claim);
  perform pg_temp.f76_worker('COMMIT_NUTRITION', claim || jsonb_build_object('proposalId', j -> 'proposal' ->> 'id',
    'proposalRevision', (j -> 'proposal' ->> 'revision')::int, 'fulfill', pg_temp.f76_fulfill(c, 1, 'America/Mexico_City')));
  card := pg_temp.f76_card(pg_temp.f76_today(ce), 'PROGRAM_DRAFT', c);
  out := out || ' / ' || pg_temp.f0_as(ce, format('select public.genesis_coach_triage(''SNOOZE'', %L::jsonb)::text', jsonb_build_object(
    'request_id', gen_random_uuid(), 'athlete_id', c, 'card_key', card ->> 'key', 'fact_stamp', card ->> 'stamp',
    'expected_revision', (card ->> 'revision')::int, 'days', 1)));
  perform pg_temp.f0_record('B.1', 'Con datos: tareas, borradores (uno editado y aprobado), aprobaciones de ambos servicios, zonas y una decisión de «Hoy»',
    out not like '%ERR:%' and (select count(*) from private.program_draft_approvals) = 2
      and exists (select 1 from private.training_plan_drafts where state = 'APPROVED' and edit_count = 1)
      and (select count(*) from private.athlete_reported_time_zones) = 3
      and (select count(*) from private.triage_decisions where category = 'PROGRAM_DRAFT') = 1, out);
  insert into f76b values ('ce', ce), ('a', a), ('b', b), ('c', c), ('cu', cu),
    ('h_tasks', pg_temp.f76b_hash('private.program_draft_tasks')), ('h_drafts', pg_temp.f76b_hash('private.training_plan_drafts')),
    ('h_approvals', pg_temp.f76b_hash('private.program_draft_approvals')),
    ('h_zones', pg_temp.f76b_hash('private.athlete_reported_time_zones')), ('h_decisions', pg_temp.f76b_decisions()),
    ('read_a', pg_temp.f76_drafts(ce, 'READ', a)), ('read_b', pg_temp.f76_drafts(ce, 'READ', b)),
    ('read_c', pg_temp.f76_drafts(ce, 'READ', c)), ('today', coalesce(pg_temp.f76_today(ce)::text, 'null')),
    ('data', pg_temp.f76b_data());
end
$f76b$;
-- El ayudante f76_task devuelve el tipo de fila de la cola (dependencia que en producción no existe): se retira antes de revertir.
drop function pg_temp.f76_task(uuid, text);
${body(REV2)}
${body(REV)}
do $f76b_reverted$
declare ce uuid := pg_temp.f76b_v('ce')::uuid; out text; s text; today jsonb;
begin
  perform pg_temp.f0_record('B.2', 'Revertir con filas: las cinco tablas quedan archivadas e idénticas (mismas filas); ninguna activa; nada borrado',
    pg_temp.f76b_hash('private.f76_archive_program_draft_tasks') = pg_temp.f76b_v('h_tasks')
    and pg_temp.f76b_hash('private.f76_archive_training_plan_drafts') = pg_temp.f76b_v('h_drafts')
    and pg_temp.f76b_hash('private.f76_archive_program_draft_approvals') = pg_temp.f76b_v('h_approvals')
    and pg_temp.f76b_hash('private.f76_archive_athlete_reported_time_zones') = pg_temp.f76b_v('h_zones')
    and pg_temp.f76b_hash('private.f76_archive_triage_decisions') = pg_temp.f76b_v('h_decisions')
    and pg_temp.f76b_v('h_tasks') not like 'empty%'
    and to_regclass('private.program_draft_tasks') is null and to_regclass('private.training_plan_drafts') is null
    and not exists (select 1 from private.triage_decisions where category = 'PROGRAM_DRAFT'),
    pg_temp.f76b_hash('private.f76_archive_program_draft_tasks') || ' / ' || pg_temp.f76b_v('h_tasks'));
  out := pg_temp.f0_as(ce, format('select public.genesis_program_drafts(''READ'', %L::uuid)::text', pg_temp.f76b_v('a')));
  s := pg_temp.f0_as(pg_temp.f76b_v('cu')::uuid, 'select public.genesis_report_time_zone(''America/Bogota'')::text');
  perform pg_temp.f0_record('B.3', 'Revertir con filas: las RPC desaparecen para el cliente (42883) y no queda el disparo programado',
    out like 'ERR:42883%' and s like 'ERR:42883%' and to_regprocedure('private.genesis_dispatch_program_drafts()') is null
      and not exists (select 1 from cron.job where jobname = '${JOB}'), out || ' / ' || s);
  out := pg_temp.f0_as(ce, 'select count(*)::text from private.f76_archive_program_draft_tasks');
  perform pg_temp.f0_record('B.4', 'El archivo no es accesible para clientes (42501): RLS activada y sin permisos para anon, authenticated ni service_role',
    out like 'ERR:42501%'
    and (select bool_and(relrowsecurity) from pg_class where relnamespace = 'private'::regnamespace and relname like 'f76\\_archive\\_%')
    and (select count(*) from pg_class where relnamespace = 'private'::regnamespace and relname like 'f76\\_archive\\_%' and relkind = 'r') = 5
    and not has_table_privilege('authenticated', 'private.f76_archive_program_draft_tasks', 'SELECT')
    and not has_table_privilege('anon', 'private.f76_archive_training_plan_drafts', 'SELECT')
    and not has_table_privilege('service_role', 'private.f76_archive_program_draft_approvals', 'SELECT'), out);
  today := pg_temp.f76_today(ce);
  perform pg_temp.f0_record('B.5', 'Revertir: «Hoy» vuelve a F5 (restricción original, sin PROGRAM_DRAFT; la propuesta pendiente reaparece como PROPOSAL)',
    today is not null and pg_temp.f76_card(today, 'PROGRAM_DRAFT', pg_temp.f76b_v('c')::uuid) is null
      and pg_temp.f76_card(today, 'PROPOSAL', pg_temp.f76b_v('c')::uuid) is not null
      and (select pg_get_constraintdef(k.oid) from pg_constraint k where k.conrelid = 'private.triage_decisions'::regclass
           and k.conname = 'triage_decisions_category_check') = '${F5_CATEGORY_DEF.replace(/'/g, "''")}',
    left(coalesce(today::text, 'null'), 400));
  perform pg_temp.f0_record('B.6', 'Revertir con filas: cuentas, perfiles, programas, encuestas, propuestas, planes, avisos, auditoría y otras decisiones intactos',
    pg_temp.f76b_data() = pg_temp.f76b_v('data'));
end
$f76b_reverted$;
${body(MIG)}
${body(MIG2)}
do $f76b_reapplied$
declare ce uuid := pg_temp.f76b_v('ce')::uuid; fp text;
begin
  perform pg_temp.f0_record('B.7', 'Reaplicar recupera exactamente lo archivado (cinco tablas, mismas filas) y no deja archivos',
    pg_temp.f76b_hash('private.program_draft_tasks') = pg_temp.f76b_v('h_tasks')
    and pg_temp.f76b_hash('private.training_plan_drafts') = pg_temp.f76b_v('h_drafts')
    and pg_temp.f76b_hash('private.program_draft_approvals') = pg_temp.f76b_v('h_approvals')
    and pg_temp.f76b_hash('private.athlete_reported_time_zones') = pg_temp.f76b_v('h_zones')
    and pg_temp.f76b_decisions() = pg_temp.f76b_v('h_decisions')
    and not exists (select 1 from pg_class where relnamespace = 'private'::regnamespace and relname like 'f76\\_archive\\_%'),
    pg_temp.f76b_hash('private.program_draft_tasks') || ' / ' || pg_temp.f76b_v('h_tasks'));
  -- Igual salvo el interruptor del procesamiento, que vuelve apagado (B.9).
  perform pg_temp.f0_record('B.8', 'Reaplicar: la lectura del coach (tres atletas) y su «Hoy» responden igual que antes de revertir',
    pg_temp.f76_j(pg_temp.f76_drafts(ce, 'READ', pg_temp.f76b_v('a')::uuid)) - 'processingEnabled'
      = pg_temp.f76_j(pg_temp.f76b_v('read_a')) - 'processingEnabled'
    and pg_temp.f76_j(pg_temp.f76_drafts(ce, 'READ', pg_temp.f76b_v('b')::uuid)) - 'processingEnabled'
      = pg_temp.f76_j(pg_temp.f76b_v('read_b')) - 'processingEnabled'
    and pg_temp.f76_j(pg_temp.f76_drafts(ce, 'READ', pg_temp.f76b_v('c')::uuid)) - 'processingEnabled'
      = pg_temp.f76_j(pg_temp.f76b_v('read_c')) - 'processingEnabled'
    and pg_temp.f76_j(pg_temp.f76b_v('read_a')) ->> 'access' = 'EDITOR'
    and coalesce(pg_temp.f76_today(ce)::text, 'null') = pg_temp.f76b_v('today'),
    (select string_agg(x.k || ':' || coalesce((select string_agg(e.key, ',') from jsonb_each(x.now) e
        where e.value is distinct from x.before -> e.key), '='), ' ')
     from (values ('a', pg_temp.f76_j(pg_temp.f76_drafts(ce, 'READ', pg_temp.f76b_v('a')::uuid)), pg_temp.f76_j(pg_temp.f76b_v('read_a'))),
                  ('b', pg_temp.f76_j(pg_temp.f76_drafts(ce, 'READ', pg_temp.f76b_v('b')::uuid)), pg_temp.f76_j(pg_temp.f76b_v('read_b'))),
                  ('c', pg_temp.f76_j(pg_temp.f76_drafts(ce, 'READ', pg_temp.f76b_v('c')::uuid)), pg_temp.f76_j(pg_temp.f76b_v('read_c'))),
                  ('hoy', pg_temp.f76_today(ce), pg_temp.f76b_v('today')::jsonb)) x(k, now, before)));
  perform pg_temp.f0_record('B.9', 'Reaplicar: el procesamiento vuelve APAGADO (encenderlo es una decisión explícita) y el disparo programado existe',
    not (select processing_enabled from private.program_draft_settings where id)
      and exists (select 1 from cron.job where jobname = '${JOB}'));
  fp := (${FP.replace(/;\s*$/, '')});
  perform pg_temp.f0_record('B.10', 'Tras recuperar: el catálogo es idéntico al de una aplicación limpia (misma huella)',
    fp = '${appliedFingerprint.replace(/'/g, "''")}', fp);
  perform pg_temp.f0_record('B.11', 'Tras recuperar: el resto de los datos sigue intacto', pg_temp.f76b_data() = pg_temp.f76b_v('data'));
end
$f76b_reapplied$;
${EMIT}`;

let base = null;
let state = null;
try {
  console.log(`F7.6 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (archives() !== 0) fail('hay tablas private.f76_archive_* en el laboratorio: revísalas antes de ciclar (no se borran automáticamente).');
  if (applied()) {
    if (rows() !== 0) fail('F7.6 está aplicada con tareas, borradores, aprobaciones, zonas o decisiones: limpia antes los datos QA.');
    if (dispatchApplied()) {
      const r2 = run(REV2);
      if (r2.status !== 0) fail(`no se pudo revertir el disparo para partir de la base: ${r2.stderr.slice(0, 300)}`);
    }
    const r = run(REV);
    if (r.status !== 0) fail(`no se pudo partir de la base: ${r.stderr.slice(0, 300)}`);
  }
  base = fingerprint();
  const dataBase = data();
  const defBase = categoryDef();
  check('C.1', 'Base sin F7.6, sin archivos ni trabajo de cron, con la restricción de «Hoy» de F5; huella tomada',
    !applied() && !dispatchApplied() && archives() === 0 && jobs() === 0 && defBase === F5_CATEGORY_DEF, defBase);

  let r = run(MIG);
  check('C.2', 'Aplicar la principal: correcta (aserciones internas), cambia el catálogo, no cambia datos y nace apagada',
    r.status === 0 && fingerprint() !== base && data() === dataBase && processing() === 'false' && categoryDef().includes("'PROGRAM_DRAFT'"),
    r.stderr);
  r = run(MIG2);
  state = fingerprint();
  check('C.3', 'Aplicar el disparo: correcto, un trabajo de cron por minuto y procesamiento todavía apagado',
    r.status === 0 && jobs() === 1 && processing() === 'false' && data() === dataBase, r.stderr);
  r = run(MIG);
  const r2 = run(MIG2);
  check('C.4', 'Aplicar otra vez: ambas se niegan (ALREADY_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F76_ALREADY_APPLIED/.test(r.stderr) && r2.status !== 0 && /GENESIS_F76_DISPATCH_ALREADY_APPLIED/.test(r2.stderr)
      && fingerprint() === state && jobs() === 1, `${r.stderr} ${r2.stderr}`);
  r = run(REV);
  check('C.5', 'Revertir la principal con el disparo instalado: se niega (REVERT_DISPATCH_FIRST) sin cambios',
    r.status !== 0 && /GENESIS_F76_REVERT_DISPATCH_FIRST/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(REV2);
  const r3 = run(REV);
  check('C.6', 'Revertir sin filas (disparo y principal): huella EXACTA de la base, restricción de F5, sin cron, sin archivos ni cambios de datos',
    r.status === 0 && r3.status === 0 && fingerprint() === base && categoryDef() === F5_CATEGORY_DEF && jobs() === 0
      && archives() === 0 && data() === dataBase, `${r.stderr} ${r3.stderr}`);
  r = run(REV);
  const r4 = run(REV2);
  check('C.7', 'Revertir otra vez: ambas se niegan (NOT_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F76_REVERT_NOT_APPLIED/.test(r.stderr) && r4.status !== 0 && /GENESIS_F76_DISPATCH_REVERT_NOT_APPLIED/.test(r4.stderr)
      && fingerprint() === base, `${r.stderr} ${r4.stderr}`);
  r = inTx('create table private.f76_archive_program_draft_tasks (id uuid);', body(MIG));
  const r5 = run(MIG2);
  check('C.8', 'Archivo a medias: la principal se niega (ARCHIVE_INCOMPLETE); el disparo sin la principal también, sin cambios',
    r.status !== 0 && /GENESIS_F76_ARCHIVE_INCOMPLETE/.test(r.stderr) && r5.status !== 0 && /GENESIS_F76_DISPATCH_REQUIRES_F/.test(r5.stderr)
      && fingerprint() === base && jobs() === 0, `${r.stderr} ${r5.stderr}`);
  r = run(MIG);
  const r6 = run(MIG2);
  check('C.9', 'Reaplicar: misma huella que la primera aplicación y un solo trabajo de cron',
    r.status === 0 && r6.status === 0 && fingerprint() === state && jobs() === 1, r.stderr || r6.stderr || fingerprint());

  const b = psqlLocal(scenarioB(state), { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  else for (const item of emitted) check(item.id, item.description, item.ok, item.detail);
  check('C.10', 'Tras el escenario B: huella igual a la aplicada, sin filas F7.6 ni archivos, apagada, datos sin cambios y sin cuentas f0-*',
    fingerprint() === state && rows() === 0 && archives() === 0 && processing() === 'false' && jobs() === 1
      && data() === dataBase && residue() === 0);
} finally {
  const failed = results.filter((item) => !item.ok).length;
  mkdirSync(resolve(REPO, '.lab/f7'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f7/f76-migration-cycle.json'), `${JSON.stringify({ at: new Date().toISOString(), lab: F0_LAB.id,
    base, applied: state, tables: TABLES, results }, null, 2)}\n`);
  console.log(`F7.6 · ciclo de migración: ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
  process.exitCode = failed ? 1 : 0;
}
