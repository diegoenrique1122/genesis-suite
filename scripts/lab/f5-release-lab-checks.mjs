// F5 · Publicación · comprobaciones sobre la COPIA RESTAURADA de producción (laboratorio desechable genesis-restore, Docker).
//   GENESIS_LAB=genesis-restore node scripts/lab/f5-release-lab-checks.mjs --expected <respaldo>/expected-fingerprint-f5.json [--out f]
// Requiere el lote F5 aplicado (huella after_all del ensayo de tools/release/rehearse-batch.mjs --batch f5). Textos SQL leídos del
// blob de Git de HEAD y fijados por sha256 (tools/release/batch-f5.mjs).
// L · Autocomprobación de F5.7: revierte F5.7, ejecuta la migración tres veces en una transacción que se revierte, con marcas de
//     tiempo por tramo y los bloqueos que mantiene al final; durante la primera, otra sesión lee «Hoy» (tarjetas de todos los
//     coaches y cobertura de todos los atletas) y pide sin espera bloqueos de escritura sobre las mismas tablas. Después la aplica
//     de verdad (huella after_all).
// R · Reversión con datos registrados DESPUÉS de aplicar F5 (cuentas f0-*@example.test confirmadas; la copia se restaura después):
//     sesión F5 (omisión por dolor y sustitución del catálogo), sesión v1, declaración de Disciplina, referencia del coach y
//     posposición de una tarjeta F5 y otra F4. Revierte F5.7 → F5.2b → F5.2 → F5.1 comprobando la huella de cada paso, que las
//     sesiones, Disciplina, decisiones F4, registro de la cola y auditoría quedan byte a byte, y que las decisiones y referencias
//     F5 pasan al archivo privado; escribe con todo revertido (v2 y Disciplina sí, revisión F5 no); reaplica en orden
//     (huellas exactas del ensayo) y comprueba que el archivo vuelve, los hechos se reconstruyen y las posposiciones siguen.
//     Los datos reales de la copia (otras cuentas) no cambian en ningún paso.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal } from './f0-lib.mjs';
import { BATCH_F5 } from '../../tools/release/batch-f5.mjs';
import { FINGERPRINT_SQL, sha256 } from '../../tools/release/release-common.mjs';

if (F0_LAB.id !== 'genesis-restore') fail('estas comprobaciones se ejecutan solo en la copia restaurada (GENESIS_LAB=genesis-restore).');
const argValue = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const expectedPath = argValue('--expected');
if (!expectedPath) fail('falta --expected <respaldo>/expected-fingerprint-f5.json');
const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
if (expected.batch !== 'f5' || expected.pass !== true) fail('la huella esperada no es la de un ensayo F5 superado.');
const out = resolve(REPO, argValue('--out', '.lab/f5/release-lab-checks.json'));

const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const blob = (path, hash) => {
  const r = spawnSync('git', ['show', `HEAD:${path}`], { cwd: REPO, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail(`no se pudo leer ${path} de HEAD`);
  if (sha256(r.stdout) !== hash) fail(`${path} en HEAD no es el texto probado.`);
  if (r.stdout.includes(0x0d)) fail(`${path} contiene CR.`);
  return r.stdout.toString('utf8');
};
const TEXT = BATCH_F5.map((m) => ({ ...m, up: blob(m.path, m.sha256), down: blob(m.revert, m.revertSha256) }));
const HARNESS = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8').replace(/\r\n/g, '\n');
const PHASE_SQL = readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').replace(/\r\n/g, '\n')
  .split('\n').filter((l) => !l.startsWith('--')).join(' ');
const body = (sql) => sql.split('\n').filter((l) => !/^\s*(begin|commit);\s*$/i.test(l)).join('\n');

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 600) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 600)}`}`);
};
const sql = (text, what) => {
  const r = psqlLocal(text, { single: false, tuples: true });
  if (r.status !== 0) throw new Error(`${what}: ${r.stderr.slice(0, 800)}`);
  return r.stdout;
};
const lines = (stdout, prefix) => stdout.split('\n').filter((l) => l.startsWith(prefix)).map((l) => l.slice(prefix.length));
const state = () => ({
  phase: sql(PHASE_SQL, 'huella de fase').trim().split('\n').filter(Boolean).pop(),
  catalog: JSON.parse(sql(FINGERPRINT_SQL, 'huella de catálogo').trim().split('\n').filter(Boolean).pop()),
});
const same = (a, b) => a.phase === b.phase && JSON.stringify(a.catalog) === JSON.stringify(b.catalog);
// Huella con el archivo privado de F5.2 retirado en una transacción revertida: debe ser exactamente la del ensayo.
const stateWithoutArchive = () => {
  const r = psqlLocal(`begin;\ndrop table private.f5_insights_archive;\nselect 'P|' || (${PHASE_SQL.replace(/;\s*$/, '')});\nselect 'C|' || (${FINGERPRINT_SQL.replace(/;\s*$/, '')})::text;\nrollback;`, { single: false, tuples: true });
  if (r.status !== 0) throw new Error(`huella sin archivo: ${r.stderr.slice(0, 600)}`);
  return { phase: lines(r.stdout, 'P|')[0], catalog: JSON.parse(lines(r.stdout, 'C|')[0]) };
};
const report = { at: new Date().toISOString(), commit: head, lab: F0_LAB.id, expected: { file: expectedPath, release_commit: expected.release_commit, backup_finished_at: expected.backup_finished_at }, lock_probe: [], apply_f57_ms: null, revert: {} };

// ------------------------------------------------------------------------------------------------ L · F5.7
const F57 = TEXT[3];
const MARKS = [
  ['snapshot', 'create temporary table f5_coverage_data_before'],
  ['outputs_before', 'create temporary table f5_coverage_outputs_before'],
  ['replace', 'create or replace function'],
  ['outputs_after', 'create temporary table f5_coverage_outputs_after'],
  ['assert', 'do $assert$'],
];
const ms = "(extract(epoch from clock_timestamp()) * 1000)::bigint";
const probeText = () => {
  let text = body(F57.up);
  let from = 0;
  for (const [name, anchor] of MARKS) {
    const i = text.indexOf(anchor, from);
    if (i < 0) fail(`marca ${name} no encontrada en F5.7`);
    const mark = `select 'M|${name}|' || ${ms};\n`;
    text = `${text.slice(0, i)}${mark}${text.slice(i)}`;
    from = i + mark.length + anchor.length;
  }
  return `begin;\nselect 'M|start|' || ${ms};\n${text}\nselect 'M|end|' || ${ms};
select 'LOCKS|' || coalesce(jsonb_agg(x order by x.ns, x.rel, x.mode)::text, '[]') from (
  select l.locktype as type, l.mode, l.granted, n.nspname as ns, case when l.locktype = 'relation' then c.relname end as rel,
    case when l.locktype = 'object' then l.classid::regclass::text end as class
  from pg_catalog.pg_locks l left join pg_catalog.pg_class c on c.oid = l.relation left join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where l.pid = pg_backend_pid() and l.locktype in ('relation', 'object')) x;
select 'HOLD|' || ${ms};
select pg_sleep(6);
rollback;\n`;
};
const runAsync = (text) => new Promise((resolveRun) => {
  const args = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-At'];
  const child = spawn('docker', args);
  let stdout = ''; let stderr = ''; let onHold = null;
  child.stdout.on('data', (d) => { stdout += d; if (onHold && stdout.includes('HOLD|')) { const f = onHold; onHold = null; f(); } });
  child.stderr.on('data', (d) => { stderr += d; });
  child.stdin.end(text);
  const done = new Promise((r) => child.on('close', (status) => r({ status, stdout, stderr })));
  resolveRun({ hold: new Promise((r) => { onHold = r; }), done });
});

async function lockProbe() {
  console.log('L · autocomprobación de F5.7 (transacción revertida) y bloqueos');
  check('L.0', 'Partida: lote F5 aplicado (huella after_all del ensayo)', same(state(), expected.after_all), JSON.stringify(state()).slice(0, 300));
  sql(F57.down, 'revertir F5.7');
  check('L.1', 'F5.7 revertida: huella exacta de antes de F5.7 en el ensayo', same(state(), expected.steps[3].before));
  for (let round = 1; round <= 3; round += 1) {
    const { hold, done } = await runAsync(probeText());
    let concurrent = null;
    const winner = await Promise.race([hold.then(() => 'hold'), done.then(() => 'done')]);
    if (winner === 'hold' && round === 1) {
      const t0 = Date.now();
      const r = psqlLocal(`set lock_timeout = '2s';
set statement_timeout = '30s';
select 'READ|' || count(*) from public.coaches_profile cp cross join lateral private.genesis_triage_cards(cp.id, cp.user_id, cp.b2b_plan, now(), null) x;
select 'DAYS|' || count(*) from public.athletes_profile ap cross join lateral private.genesis_triage_coverage_days(ap.id, current_date - 60, current_date) c;
select 'R1|' || ${ms};
begin;
lock table public.athlete_training_sessions, public.daily_logs, public.athletes_profile, public.coaches_profile, private.discipline_day_contexts,
  private.discipline_day_events, private.discipline_training_schedules, private.triage_decisions, private.triage_events,
  private.training_exercise_facts, private.training_exercise_occurrences, private.training_volume_references in row exclusive mode nowait;
select 'WRITE|ok';
rollback;`, { single: false, tuples: true });
      concurrent = { status: r.status, ms: Date.now() - t0, read: lines(r.stdout, 'READ|')[0] ?? null, days: lines(r.stdout, 'DAYS|')[0] ?? null,
        write_locks: lines(r.stdout, 'WRITE|')[0] ?? null, error: r.status === 0 ? null : r.stderr.slice(0, 300) };
    }
    const res = await done;
    if (res.status !== 0) throw new Error(`sonda F5.7 (${round}): ${res.stderr.slice(0, 600)}`);
    const marks = Object.fromEntries(lines(res.stdout, 'M|').map((l) => { const [k, v] = l.split('|'); return [k, Number(v)]; }));
    const locks = JSON.parse(lines(res.stdout, 'LOCKS|')[0] ?? '[]');
    const span = (a, b) => marks[b] - marks[a];
    const entry = {
      round,
      total_ms: span('start', 'end'),
      preflight_ms: span('start', 'snapshot'),
      snapshot_ms: span('snapshot', 'outputs_before'),
      outputs_before_ms: span('outputs_before', 'replace'),
      replace_ms: span('replace', 'outputs_after'),
      outputs_after_ms: span('outputs_after', 'assert'),
      assert_ms: span('assert', 'end'),
      self_check_ms: span('snapshot', 'replace') + span('outputs_after', 'end'),
      // Tablas e índices de la aplicación (public/private) por modo; aparte, catálogo del sistema (la fila de pg_proc de la
      // función reemplazada) y las tablas temporales propias de la migración (on commit drop).
      locks_persistent: locks.filter((l) => l.type === 'relation' && ['public', 'private'].includes(l.ns))
        .reduce((acc, l) => { acc[l.mode] = [...(acc[l.mode] ?? []), `${l.ns}.${l.rel}`]; return acc; }, {}),
      locks_system: locks.filter((l) => l.type === 'relation' && l.ns && !['public', 'private'].includes(l.ns) && !/^pg_(toast_)?temp_/.test(l.ns) && l.mode !== 'AccessShareLock')
        .map((l) => `${l.ns}.${l.rel}:${l.mode}`),
      locks_own_temp: locks.filter((l) => l.type === 'relation' && /^pg_(toast_)?temp_/.test(l.ns ?? '')).length,
      object_locks: locks.filter((l) => l.type === 'object').map((l) => `${l.class}:${l.mode}`),
      concurrent,
    };
    report.lock_probe.push(entry);
    console.log(`    ronda ${round}: total ${entry.total_ms} ms · autocomprobación ${entry.self_check_ms} ms · bloqueos ${Object.keys(entry.locks_persistent).join(', ')}`);
  }
  const first = report.lock_probe[0];
  const strong = report.lock_probe.flatMap((e) => Object.keys(e.locks_persistent)).filter((m) => m !== 'AccessShareLock');
  const system = [...new Set(report.lock_probe.flatMap((e) => e.locks_system))];
  check('L.2', 'Sobre tablas e índices de la aplicación (public/private) la migración solo toma AccessShareLock (lecturas); en el catálogo, solo la escritura de la fila de pg_proc de la función',
    strong.length === 0 && system.every((x) => /^pg_toast\.pg_toast_1255(_index)?:RowExclusiveLock$|^pg_catalog\.pg_proc[a-z_]*:RowExclusiveLock$/.test(x)),
    `${strong.join(',')} · ${system.join(',')}`);
  check('L.3', 'Durante la transacción abierta, otra sesión lee «Hoy» (tarjetas y cobertura) y obtiene sin espera bloqueos de escritura',
    first.concurrent && first.concurrent.status === 0 && first.concurrent.write_locks === 'ok' && first.concurrent.ms < 2000, JSON.stringify(first.concurrent));
  check('L.4', 'Tras las sondas revertidas sigue la huella de antes de F5.7', same(state(), expected.steps[3].before));
  const t0 = Date.now();
  sql(F57.up, 'aplicar F5.7');
  report.apply_f57_ms = Date.now() - t0;
  check('L.5', `F5.7 aplicada de verdad (${report.apply_f57_ms} ms con psql): huella after_all del ensayo`, same(state(), expected.after_all));
}

// ------------------------------------------------------------------------------------------------ R · reversión con datos
const F5_CATS = "('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL')";
const HASH_FN = `create function pg_temp.r_hash(a uuid, sids uuid[]) returns jsonb language plpgsql as $f$
declare r jsonb := '{}'::jsonb; v text;
begin
  select md5(coalesce(string_agg(to_jsonb(s)::text, ',' order by s.id), '')) into v from public.athlete_training_sessions s where s.athlete_id = a;
  r := r || jsonb_build_object('sessions', v, 'sessions_n', (select count(*) from public.athlete_training_sessions s where s.athlete_id = a));
  select md5(coalesce(string_agg(to_jsonb(s)::text, ',' order by s.id), '')) into v from public.athlete_training_sessions s where s.athlete_id is distinct from a;
  r := r || jsonb_build_object('sessions_other', v);
  select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) into v from private.discipline_day_events e where e.athlete_id = a;
  r := r || jsonb_build_object('discipline_events', v);
  select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) into v from private.discipline_day_events e where e.athlete_id is distinct from a;
  r := r || jsonb_build_object('discipline_events_other', v);
  select md5(coalesce(string_agg(to_jsonb(c)::text, ',' order by c.id), '')) into v from private.discipline_day_contexts c where c.athlete_id = a;
  r := r || jsonb_build_object('discipline_contexts', v);
  select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) into v from private.triage_decisions d where d.athlete_id = a and d.category not in ${F5_CATS};
  r := r || jsonb_build_object('f4_decisions', v);
  select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) into v from private.triage_decisions d where d.athlete_id = a and d.category in ${F5_CATS};
  r := r || jsonb_build_object('f5_decisions', v, 'f5_decisions_n', (select count(*) from private.triage_decisions d where d.athlete_id = a and d.category in ${F5_CATS}));
  -- Decisiones F4 de las demás cuentas (las F5 de todas las cuentas se archivan al revertir F5.2: se comprueban en f5_all).
  select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) into v from private.triage_decisions d where d.athlete_id is distinct from a and d.category not in ${F5_CATS};
  r := r || jsonb_build_object('f4_decisions_other', v);
  select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) into v from private.triage_decisions d where d.category in ${F5_CATS};
  r := r || jsonb_build_object('f5_all', v);
  select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) into v from private.triage_events e where e.athlete_id = a;
  r := r || jsonb_build_object('triage_events', v);
  select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) into v from private.triage_events e where e.athlete_id is distinct from a;
  r := r || jsonb_build_object('triage_events_other', v);
  select md5(coalesce(string_agg(to_jsonb(l)::text, ',' order by l.id), '')) into v from public.audit_logs l;
  r := r || jsonb_build_object('audit_logs', v, 'audit_logs_n', (select count(*) from public.audit_logs));
  select md5(coalesce(string_agg(to_jsonb(l)::text, ',' order by l.id), '')) into v from public.daily_logs l where l.user_id is distinct from (select user_id from public.athletes_profile where id = a);
  r := r || jsonb_build_object('daily_logs_other', v);
  if to_regclass('private.training_volume_references') is not null then
    execute 'select md5(coalesce(string_agg(to_jsonb(x)::text, '','' order by x.id), '''')) from private.training_volume_references x where x.athlete_id = $1' into v using a;
    r := r || jsonb_build_object('references', v);
    execute 'select md5(coalesce(string_agg(to_jsonb(x)::text, '','' order by x.id), '''')) from private.training_volume_references x' into v;
    r := r || jsonb_build_object('references_all', v);
  else r := r || jsonb_build_object('references', null, 'references_all', null); end if;
  if to_regclass('private.f5_insights_archive') is not null then
    execute 'select md5(coalesce(string_agg(x.row_data::text, '','' order by x.source, x.row_data::text), '''')) from private.f5_insights_archive x' into v;
    r := r || jsonb_build_object('archive', v, 'archive_n', (select count(*) from private.f5_insights_archive));
  else r := r || jsonb_build_object('archive', null, 'archive_n', 0); end if;
  if to_regclass('private.training_exercise_facts') is not null then
    execute 'select md5(coalesce(string_agg(to_jsonb(x)::text, '','' order by x.session_id, x.ord), '''')) from private.training_exercise_facts x where x.session_id = any($1)' into v using sids;
    r := r || jsonb_build_object('facts', v, 'facts_n', (select count(*) from private.training_exercise_facts));
  else r := r || jsonb_build_object('facts', null, 'facts_n', null); end if;
  return r;
end $f$;`;
// Lo que el archivo de F5.2 debe contener: las referencias y decisiones F5 tal como estaban (mismo orden canónico).
const ARCHIVE_EXPECTED = `create function pg_temp.r_archive_expected() returns text language sql as $f$
  select md5(coalesce(string_agg(x.d::text, ',' order by x.s, x.d::text), '')) || ':' || count(*) from (
    select 'training_volume_references' as s, to_jsonb(r) as d from private.training_volume_references r
    union all select 'triage_decisions', to_jsonb(d) from private.triage_decisions d where d.category in ${F5_CATS}) x;
$f$;`;
const hashes = (ids) => JSON.parse(lines(sql(`${HASH_FN}\nselect 'H|' || pg_temp.r_hash('${ids.athlete}', '${ids.sessions}'::uuid[])::text;`, 'huellas de datos'), 'H|')[0]);
const queue = (ids) => {
  const text = `begin;\n${HARNESS}
create function pg_temp.rq(co uuid, a uuid, st text) returns jsonb language sql as $f$
  select case when x like 'OK:%' then coalesce((select jsonb_agg(c order by c ->> 'key') from jsonb_array_elements(substr(x, 4)::jsonb -> 'cards') c), '[]'::jsonb)
    else to_jsonb(x) end
  from (select pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', jsonb_build_object('athlete_id', a, 'state', st))) as x) t;
$f$;
select 'Q|' || jsonb_build_object('open', pg_temp.rq('${ids.coach}', '${ids.athlete}', 'OPEN'), 'snoozed', pg_temp.rq('${ids.coach}', '${ids.athlete}', 'SNOOZED'))::text;
rollback;`;
  return JSON.parse(lines(sql(text, 'cola del coach'), 'Q|')[0]);
};
const EMPTY_MD5 = 'd41d8cd98f00b204e9800998ecf8427e';
const isF5 = (c) => ['PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL'].includes(c.category);
const f4Only = (cards) => JSON.stringify((Array.isArray(cards) ? cards : []).filter((c) => !isF5(c)));
const keys = (cards) => (Array.isArray(cards) ? cards : []).map((c) => c.key).sort();
const pick = (h, names) => Object.fromEntries(names.map((n) => [n, h[n]]));
const KEPT = ['sessions', 'sessions_n', 'sessions_other', 'discipline_events', 'discipline_events_other', 'discipline_contexts', 'f4_decisions',
  'f4_decisions_other', 'triage_events', 'triage_events_other', 'audit_logs', 'audit_logs_n', 'daily_logs_other'];
const OTHER = ['sessions_other', 'discipline_events_other', 'f4_decisions_other', 'triage_events_other', 'daily_logs_other'];

const ROUTINE = `(select jsonb_agg(jsonb_build_object('day', rd.n, 'title', 'Día ' || rd.n, 'exercises', jsonb_build_array(
  jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 3, 'reps', '8', 'rir', '2'),
  jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 2, 'reps', '12-15', 'rir', '2'))) order by rd.n) from generate_series(1, 6) rd(n))`;
const F5_SESSION = '{"schema_version": 2, "weight_unit": "KG", "contract_revision": "f5-execution-1", "exercises": [{"exercise_index": 0, "omission": {"reason": "PAIN_OR_DISCOMFORT"}, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 95, "reps": 8, "rir": 2}, {"set_number": 2, "status": "SKIPPED"}]}, {"exercise_index": 1, "substitution": {"executed_name": "Elevaciones laterales en polea", "executed_catalog_id": "exercise-elevaciones-laterales-en-polea", "reason": "EQUIPMENT_UNAVAILABLE"}, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 7.5, "reps": 14, "rir": 3}]}]}';
const V1_SESSION = '{"schema_version": 1, "weight_unit": "KG", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 90, "reps": 8, "rir": 2}]}]}';
const V2_SESSION = '{"schema_version": 2, "weight_unit": "KG", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 92.5, "reps": 8, "rir": 2}]}]}';
const complete = (day, payload) => `pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(${day}, %L, %L::jsonb)::text', tz, '${payload}'))`;

function seed() {
  const text = `begin;\n${HARNESS}
create temp table r_ids (k text primary key, v text not null);
do $r1$
declare
  tz text := 'America/Bogota';
  today date := (now() at time zone 'America/Bogota')::date;
  mon date; co uuid; a uuid; au uuid; d date; ver uuid := gen_random_uuid(); x text; q jsonb; c jsonb; c4 jsonb;
begin
  mon := today - (extract(isodow from today)::integer - 1);
  co := pg_temp.f0_coach('ELITE', 'f5rel-co');
  a := pg_temp.f0_athlete(co, 'ELITE', 'f5rel-a');
  au := pg_temp.f0_athlete_uid(a);
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select a, ap.coach_id, 'ELITE', 'BOTH', 12, 'WEEK', ((today - 30)::timestamp at time zone tz), ((today + 54)::timestamp at time zone tz), 'ACTIVE'
  from public.athletes_profile ap where ap.id = a;
  update public.athletes_profile set training_plan = ${ROUTINE}, routine_status = 'APPROVED', goal = 'MAINTENANCE' where id = a;
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
  values (a, today - 30, tz, '{1,2,3,4,5,6,7}', '{}', co, 'COACH');
  for d in select g::date from generate_series(mon - 14, mon - 1, interval '1 day') g loop
    insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
    values (a, d, tz, (d::timestamp + interval '7 hours') at time zone tz, 'SCHEDULE', true,
      jsonb_build_object('state', 'PLANNED', 'version_id', ver, 'meals', jsonb_build_array(jsonb_build_object('meal_id', 'm1'),
        jsonb_build_object('meal_id', 'm2'), jsonb_build_object('meal_id', 'm3'))), 'f5rel');
    perform pg_temp.f0_daily_log_fixture(au, d, jsonb_build_object('schema_version', 5, 'time_zone', tz, 'local_date', d, 'revision', 1,
      'meals', case when d < mon - 7 then jsonb_build_array(jsonb_build_object('key', 'meal:' || ver || ':m1', 'status', 'REALIZADO'),
        jsonb_build_object('key', 'meal:' || ver || ':m2', 'status', 'REALIZADO'), jsonb_build_object('key', 'meal:' || ver || ':m3', 'status', 'REALIZADO'))
        else jsonb_build_array(jsonb_build_object('key', 'meal:' || ver || ':m1', 'status', 'REALIZADO')) end));
  end loop;
  x := ${complete(1, F5_SESSION)};
  if x not like 'OK:%' or (substr(x, 4)::jsonb -> 'performance_data' ->> 'contract_revision') is distinct from 'f5-execution-1' then raise exception 'R1 sesión F5: %', left(x, 300); end if;
  x := ${complete(2, V1_SESSION)};
  if x not like 'OK:%' then raise exception 'R1 sesión v1: %', left(x, 300); end if;
  x := pg_temp.f0_discipline(au, 'DECLARE_TRAINING', today - 1, jsonb_build_object('status', 'REALIZADO', 'expected_revision', 0));
  if x not like 'OK:%' then raise exception 'R1 Disciplina: %', left(x, 300); end if;
  x := pg_temp.f0_as(co, format('select public.genesis_training_insights(%L, %L::jsonb)::text', 'SET_REFERENCE', jsonb_build_object('request_id', gen_random_uuid(),
    'scope', 'ATHLETE', 'athlete_id', a, 'muscle_group', 'CHEST', 'mv', 1, 'mev', 2, 'mrv', 2, 'expected_revision', 0)));
  if x not like 'OK:%' or substr(x, 4)::jsonb ->> 'status' <> 'APPLIED' then raise exception 'R1 referencia: %', left(x, 300); end if;
  x := pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', jsonb_build_object('athlete_id', a, 'state', 'OPEN')));
  if x not like 'OK:%' then raise exception 'R1 cola: %', left(x, 300); end if;
  q := substr(x, 4)::jsonb -> 'cards';
  select e into c from jsonb_array_elements(q) e where e ->> 'category' = 'PAIN_SIGNAL' order by e ->> 'key' limit 1;
  select e into c4 from jsonb_array_elements(q) e where e ->> 'key' like 'coverage:%' order by e ->> 'key' limit 1;
  if c is null or c4 is null then raise exception 'R1 tarjetas: %', left(q::text, 400); end if;
  foreach c in array array[c, c4] loop
    x := pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'SNOOZE', jsonb_build_object('request_id', gen_random_uuid(),
      'athlete_id', a, 'card_key', c ->> 'key', 'fact_stamp', c ->> 'stamp', 'expected_revision', (c ->> 'revision')::integer, 'days', 3)));
    if x not like 'OK:%' or substr(x, 4)::jsonb ->> 'status' <> 'APPLIED' then raise exception 'R1 posponer %: %', c ->> 'key', left(x, 300); end if;
  end loop;
  insert into r_ids values ('coach', co), ('athlete', a), ('athlete_user', au),
    ('sessions', (select array_agg(s.id order by s.id)::text from public.athlete_training_sessions s where s.athlete_id = a));
end
$r1$;
select 'ID|' || k || '|' || v from r_ids;
commit;`;
  return Object.fromEntries(lines(sql(text, 'escrituras tras F5'), 'ID|').map((l) => l.split('|')));
}

function writesReverted(ids) {
  const text = `begin;\n${HARNESS}
create temp table r_out (k text primary key, v text);
do $r3$
declare tz text := 'America/Bogota'; today date := (now() at time zone 'America/Bogota')::date; au uuid := '${ids.athlete_user}'; co uuid := '${ids.coach}';
begin
  insert into r_out values ('v2', ${complete(3, V2_SESSION)});
  insert into r_out values ('f5', ${complete(4, F5_SESSION)});
  insert into r_out values ('discipline', pg_temp.f0_discipline(au, 'DECLARE_TRAINING', today - 1, jsonb_build_object('status', 'PARCIAL', 'expected_revision', 1)));
  insert into r_out values ('queue', left(pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', '{"limit":25}')), 3));
end
$r3$;
select 'W|' || k || '|' || left(v, 200) from r_out;
commit;`;
  return Object.fromEntries(lines(sql(text, 'escrituras con F5 revertida'), 'W|').map((l) => { const [k, ...v] = l.split('|'); return [k, v.join('|')]; }));
}

function writesReapplied(ids) {
  const text = `begin;\n${HARNESS}
create temp table r_out (k text primary key, v text);
do $r5$
declare tz text := 'America/Bogota'; au uuid := '${ids.athlete_user}';
begin
  insert into r_out values ('f5', ${complete(5, F5_SESSION)});
end
$r5$;
select 'W|' || k || '|' || left(v, 200) from r_out;
commit;`;
  return Object.fromEntries(lines(sql(text, 'escritura F5 tras reaplicar'), 'W|').map((l) => { const [k, ...v] = l.split('|'); return [k, v.join('|')]; }));
}

function revertWithData() {
  console.log('R · reversión con datos registrados después de aplicar F5');
  check('R.0', 'Partida: lote F5 aplicado (huella after_all del ensayo)', same(state(), expected.after_all));
  const ids = seed();
  const sessionCount = ids.sessions.replace(/^\{|\}$/g, '').split(',').filter(Boolean).length;
  check('R.1', 'Escrituras tras F5 por las RPC reales: sesión F5 (omisión por dolor + sustitución del catálogo), sesión v1, Disciplina, referencia del coach y posposición de una tarjeta F5 (dolor) y otra F4 (cobertura)',
    sessionCount === 2, ids.sessions);
  const archiveExpected = lines(sql(`${ARCHIVE_EXPECTED}\nselect 'A|' || pg_temp.r_archive_expected();`, 'archivo esperado'), 'A|')[0];
  const h0 = hashes(ids);
  const q0 = queue(ids);
  report.revert.before = { hashes: h0, open_keys: keys(q0.open), snoozed_keys: keys(q0.snoozed) };
  check('R.2', 'Antes de revertir: hechos F5 de las 2 sesiones, 1 referencia, 1 decisión F5 y la cola tiene las 2 tarjetas pospuestas',
    h0.f5_decisions_n === 1 && h0.references && h0.facts && keys(q0.snoozed).length === 2 && keys(q0.snoozed).some((k) => k.startsWith('pain_signal:'))
      && keys(q0.snoozed).some((k) => k.startsWith('coverage:')), JSON.stringify({ h0, snoozed: keys(q0.snoozed) }));

  const steps = [];
  for (let i = 3; i >= 0; i -= 1) {
    const m = TEXT[i];
    const t0 = Date.now();
    sql(m.down, `revertir ${m.version}`);
    const elapsed = Date.now() - t0;
    const h = hashes(ids);
    const q = queue(ids);
    const archived = i <= 1;
    const fp = archived ? stateWithoutArchive() : state();
    steps.push({ version: m.version, revert_ms: elapsed, hashes: h, open_keys: keys(q.open), snoozed_keys: keys(q.snoozed) });
    check(`R.3.${m.version.slice(-6, -4)}`, `Revertir ${m.version} (${elapsed} ms): huella exacta de antes de ese paso en el ensayo${archived ? ' (sin contar el archivo privado)' : ''}`,
      same(fp, expected.steps[i].before), JSON.stringify(fp).slice(0, 300));
    check(`R.4.${m.version.slice(-6, -4)}`, 'Sesiones, Disciplina, decisiones F4, registro de la cola, auditoría y datos reales de la copia: idénticos byte a byte',
      JSON.stringify(pick(h, KEPT)) === JSON.stringify(pick(h0, KEPT)), JSON.stringify({ now: pick(h, KEPT), before: pick(h0, KEPT) }));
    if (i >= 2) {
      check(`R.5.${m.version.slice(-6, -4)}`, 'Decisiones y referencias F5 intactas y la cola del coach igual (tarjetas abiertas y pospuestas)',
        h.f5_decisions === h0.f5_decisions && h.references === h0.references && JSON.stringify(q) === JSON.stringify(q0),
        JSON.stringify({ f5: h.f5_decisions, refs: h.references, open: keys(q.open), snoozed: keys(q.snoozed) }));
    } else {
      check(`R.5.${m.version.slice(-6, -4)}`, 'Decisiones y referencias F5 en private.f5_insights_archive (todas las de la copia, idénticas; ninguna queda en la cola); la cola conserva todo F4 (pospuesta incluida) sin tarjetas F5',
        `${h.archive}:${h.archive_n}` === archiveExpected && h.f5_all === EMPTY_MD5 && h.f5_decisions_n === 0 && h.references === null
          && f4Only(q.open) === f4Only(q0.open) && f4Only(q.snoozed) === f4Only(q0.snoozed) && !q.open.some(isF5) && !q.snoozed.some(isF5),
        JSON.stringify({ archive: h.archive, expected: archiveExpected, n: h.archive_n, open: keys(q.open), snoozed: keys(q.snoozed) }));
    }
  }
  report.revert.steps = steps;

  const w = writesReverted(ids);
  const h1 = hashes(ids);
  report.revert.writes_reverted = { v2: w.v2?.slice(0, 3), f5: w.f5?.replace(/[0-9a-f-]{36}/g, '…'), discipline: w.discipline?.startsWith('OK:') ? 'OK:' : w.discipline, queue: w.queue };
  check('R.6', 'Con F5 revertida: sesión v2 sin revisión y Disciplina se registran; la revisión F5 se rechaza; la cola se lee',
    w.v2?.startsWith('OK:') && w.discipline?.startsWith('OK:') && w.f5?.startsWith('ERR:') && w.queue === 'OK:' && h1.sessions_n === 3
      && JSON.stringify(pick(h1, OTHER)) === JSON.stringify(pick(h0, OTHER)), JSON.stringify(report.revert.writes_reverted));

  const reapply = [];
  for (let i = 0; i < TEXT.length; i += 1) {
    const m = TEXT[i];
    const t0 = Date.now();
    sql(m.up, `reaplicar ${m.version}`);
    const elapsed = Date.now() - t0;
    reapply.push({ version: m.version, ms: elapsed });
    check(`R.7.${m.version.slice(-6, -4)}`, `Reaplicar ${m.version} (${elapsed} ms): huella exacta de después de ese paso en el ensayo`, same(i === 0 ? stateWithoutArchive() : state(), expected.steps[i].after),
      i === 0 ? "con el archivo privado de F5.2 aún presente (se retira al reaplicar F5.2): se compara sin él" : "");
  }
  report.revert.reapply = reapply;
  const h2 = hashes(ids);
  const q2 = queue(ids);
  report.revert.after = { hashes: h2, open_keys: keys(q2.open), snoozed_keys: keys(q2.snoozed) };
  check('R.8', 'Tras reaplicar: decisiones y referencias F5 devueltas byte a byte; archivo retirado; sesiones (incluida la escrita con F5 revertida), Disciplina, decisiones F4, registro y auditoría sin cambios',
    h2.f5_decisions === h0.f5_decisions && h2.references === h0.references && h2.f5_all === h0.f5_all && h2.references_all === h0.references_all && h2.archive === null
      && JSON.stringify(pick(h2, KEPT)) === JSON.stringify(pick(h1, KEPT)), JSON.stringify({ h2, h1 }));
  check('R.9', 'Hechos F5 de las sesiones originales reconstruidos idénticos y las dos tarjetas siguen pospuestas',
    h2.facts === h0.facts && JSON.stringify(keys(q2.snoozed)) === JSON.stringify(keys(q0.snoozed)), JSON.stringify({ facts: [h2.facts, h0.facts], snoozed: keys(q2.snoozed) }));
  const w2 = writesReapplied(ids);
  report.revert.write_reapplied = { f5: w2.f5?.slice(0, 3) };
  check('R.10', 'Con F5 reaplicada, la revisión F5 vuelve a registrarse; datos reales de la copia sin cambios en todo el ciclo',
    w2.f5?.startsWith('OK:') && JSON.stringify(pick(hashes(ids), OTHER)) === JSON.stringify(pick(h0, OTHER)), JSON.stringify(w2));
  check('R.11', 'Fin: huella after_all del ensayo', same(state(), expected.after_all));
}

try {
  console.log(`F5 · comprobaciones en la copia restaurada (${F0_LAB.id}) · HEAD ${head.slice(0, 12)}`);
  await lockProbe();
  revertWithData();
} catch (error) {
  check('X', 'ejecución', false, error.message);
} finally {
  const failed = results.filter((x) => !x.ok).length;
  console.log(`F5 · comprobaciones: ${results.length - failed}/${results.length} correctas`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ ...report, results }, null, 2)}\n`);
  process.exit(failed === 0 ? 0 : 1);
}
