// F5 · Concurrencia real de las referencias MV/MEV/MRV, del guardado auditado de Trainer Pro y de las decisiones sobre
// tarjetas F5 (solo Docker local genesis-f5, con F5.1 y F5.2 aplicadas). Sesiones psql independientes con rol authenticated y
// la identidad del JWT (dos «dispositivos» del mismo coach = dos sesiones de Auth):
//   1. Misma referencia (grupo y ámbito) y misma revisión esperada: A guarda y retiene la transacción; B espera el bloqueo y,
//      al confirmar A, recibe CONFLICT con la revisión actual. Una sola fila.
//   2. Doble clic / reintento simultáneo (mismo request_id): una se aplica y la otra se devuelve como repetición; una fila.
//   3. Grupos distintos y ámbitos distintos a la vez: todas se aplican, sin interbloqueo; la del atleta prevalece.
//   4. Reintento retrasado de una petición antigua tras un cambio más nuevo: repetición, no pisa.
//   5. request_id reutilizado con otro contenido o por otro coach: REQUEST_REUSED, sin cambios.
//   6. La lectura no espera a un guardado en curso ni escribe; tras confirmar, lo refleja.
//   7. Trainer Pro: doble envío simultáneo de la misma sesión auditada (motivo de dolor): una sesión; el otro envío recibe la
//      ya guardada (already_completed). La tarjeta de dolor aparece una sola vez.
//   8. Tarjeta de dolor: aplazar frente a descartar con la misma revisión → exactamente una gana.
//   9. Carrera libre repetida (N rondas): guardar frente a quitar la misma referencia con la misma revisión → una gana.
// Los datos se confirman (las sesiones deben verlos) y se borran al final; el laboratorio vuelve a sus recuentos iniciales.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, assertLocalTarget, fail, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('la concurrencia de F5 se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const ROUNDS = Number(process.env.F5_RACE_ROUNDS ?? 10);
const PSQL = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 300) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${detail && !ok ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';
const COUNTS = `select coalesce(string_agg(format('%s=%s', t, n), ' ' order by t), '') from (
  select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
  from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r') x where n > 0`;

const users = [];
function session(uid) {
  const sid = randomUUID();
  queryLocal(`insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${sid}', '${uid}', now(), now(), 'aal1');`);
  return { uid, sid };
}
function user(type, tag) {
  const uid = randomUUID();
  users.push(uid);
  queryLocal(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', 'f0-f5race-${tag}-${uid.slice(0, 6)}@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"${type}","full_name":"F5 race ${tag}"}', now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = '${uid}';
    commit;`.replace(/\n/g, ' '));
  return session(uid);
}
const asUser = (u) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: u.uid, role: 'authenticated', aal: 'aal1', session_id: u.sid })}', true);
set local role authenticated;`;
const ROUTINE = JSON.stringify([1, 2, 3].map((day) => ({ day, title: `Día ${day}`, exercises: [
  { name: 'Press de Banca', muscle: 'Pecho', catalog_id: 'exercise-press-de-banca', sets: 3, reps: '8', rir: '2' },
  { name: 'Remo con Barra', muscle: 'Espalda', sets: 3, reps: '10', rir: '2' }] })));

// Coach Élite (dos sesiones) con un atleta Élite: programa activo con entrenamiento y rutina aprobada.
function setup() {
  const c = user('COACH', 'c');
  c.second = session(c.uid);
  queryLocal(`update public.coaches_profile set b2b_plan = 'ELITE', subscription_tier = 'ELITE' where user_id = '${c.uid}';`);
  c.id = one(`select id from public.coaches_profile where user_id = '${c.uid}'`);
  const a = user('ATHLETE', 'a');
  queryLocal(`begin;
    update public.athletes_profile set coach_id = '${c.id}', b2c_plan = 'ELITE', is_onboarded = true, legal_accepted = true,
      full_name = 'F5 race a', gender = 'Masculino', age = 30, weight = 80, height = 180, goal = 'MUSCLE_GAIN',
      training_plan = '${ROUTINE}'::jsonb, routine_status = 'APPROVED'
    where user_id = '${a.uid}';
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    select id, coach_id, 'ELITE', 'BOTH', 40, 'DAY', now() - interval '5 days', now() + interval '35 days', 'ACTIVE'
    from public.athletes_profile where user_id = '${a.uid}';
    commit;`.replace(/\n/g, ' '));
  a.id = one(`select id from public.athletes_profile where user_id = '${a.uid}'`);
  return { c, a };
}

const sqlText = (value) => JSON.stringify(value).replace(/'/g, "''");
const insights = (u, action, payload) => `begin;
${asUser(u)}
select 'RESULT|' || coalesce(r ->> 'status', '') || '|' || coalesce(r ->> 'replayed', '') || '|' || coalesce(r #>> '{reference,revision}', r ->> 'current_revision', '')
from (select public.genesis_training_insights('${action}', '${sqlText(payload)}'::jsonb) r) x;`;
const setRef = (u, a, { group = 'CHEST', scope = 'ATHLETE', expected = 0, requestId = randomUUID(), mv = null, mev = 8, mrv = 16 } = {}) =>
  insights(u, 'SET_REFERENCE', { request_id: requestId, scope, muscle_group: group, expected_revision: expected, mv, mev, mrv,
    ...(scope === 'ATHLETE' ? { athlete_id: a.id } : {}) });
const clearRef = (u, a, { group = 'CHEST', scope = 'ATHLETE', expected = 0, requestId = randomUUID() } = {}) =>
  insights(u, 'CLEAR_REFERENCE', { request_id: requestId, scope, muscle_group: group, expected_revision: expected,
    ...(scope === 'ATHLETE' ? { athlete_id: a.id } : {}) });
const refRows = (c, group = 'CHEST', scope = 'ATHLETE') => queryLocal(`select revision, coalesce(mv::text, '-') || '/' || coalesce(mev::text, '-') || '/' || coalesce(mrv::text, '-')
  from private.training_volume_references where coach_id = '${c.id}' and muscle_group = '${group}' and scope = '${scope}' order by revision`);
const PAIN_SESSION = { schema_version: 2, weight_unit: 'KG', contract_revision: 'f5-execution-1', exercises: [
  { exercise_index: 0, omission: { reason: 'PAIN_OR_DISCOMFORT' }, sets: [
    { set_number: 1, status: 'COMPLETED', weight: 60, reps: 8, rir: 2 }, { set_number: 2, status: 'SKIPPED' }, { set_number: 3, status: 'SKIPPED' }] }] };
const complete = (a, day, payload) => `begin;
${asUser(a)}
select 'RESULT|' || coalesce(r ->> 'already_completed', '') || '|' || coalesce(r ->> 'id', r ->> 'session_id', '')
from (select public.genesis_athlete_complete_training_session(${day}, 'America/Bogota', '${sqlText(payload)}'::jsonb) r) x;`;
const decide = (u, action, a, card, { expected = 0, requestId = randomUUID(), days = null, reason = null } = {}) => `begin;
${asUser(u)}
select 'RESULT|' || coalesce(r ->> 'status', '') || '|' || coalesce(r ->> 'replayed', '') || '|' || coalesce(r ->> 'revision', r ->> 'current_revision', '')
from (select public.genesis_coach_triage('${action}', '${sqlText({ request_id: requestId, athlete_id: a.id, card_key: card.key, fact_stamp: card.stamp,
  expected_revision: expected, ...(days ? { days } : {}), ...(reason ? { reason } : {}) })}'::jsonb) r) x;`;
// Lecturas como un usuario: la primera fila es la de set_config; solo cuentan las filas marcadas con «ROW».
const asRows = (u, select) => queryLocal(`begin; ${asUser(u).replace(/\n/g, ' ')} ${select} commit;`.replace(/\n/g, ' '))
  .filter((row) => row[0] === 'ROW').map((row) => row.slice(1));
const painCards = (c, a) => asRows(c, `select 'ROW', x ->> 'key', x ->> 'stamp' from jsonb_array_elements(public.genesis_coach_triage('READ', '${sqlText({ athlete_id: a.id })}'::jsonb) -> 'cards') x
  where x ->> 'category' = 'PAIN_SIGNAL';`).map(([key, stamp]) => ({ key, stamp }));

class Session {
  constructor() {
    this.out = '';
    this.err = '';
    this.exited = false;
    this.proc = spawn('docker', PSQL, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stdout.on('data', (d) => { this.out += d; });
    this.proc.stderr.on('data', (d) => { this.err += d; });
    this.proc.stdin.on('error', (e) => { this.err += `\n[stdin ${e.code}]`; });
    this.closed = new Promise((r) => this.proc.on('close', (code) => { this.exited = true; r(code); }));
  }
  write(sql) { if (!this.exited && this.proc.stdin.writable) this.proc.stdin.write(`${sql}\n`); }
  async pid() {
    this.write("select 'PID|' || pg_backend_pid();");
    for (let i = 0; i < 100 && !/PID\|\d+/.test(this.out); i++) await sleep(50);
    return Number(this.out.match(/PID\|(\d+)/)?.[1]);
  }
  async end(sql = 'commit;') {
    this.write(`${sql}\n\\q`);
    if (!this.exited) this.proc.stdin.end();
    return this.closed;
  }
  outcome() {
    const m = this.out.match(/RESULT\|([^\n]*)/);
    if (m) return m[1];
    if (/deadlock/i.test(this.err)) return 'DEADLOCK';
    const code = this.err.match(/GENESIS_[A-Z_0-9]+/);
    return code ? code[0] : `OTRO:${this.err.trim().split('\n').pop()}`;
  }
}
async function waitBlocked(pid, by) {
  let blockers = '';
  for (let i = 0; i < 100; i++) {
    blockers = queryLocal(`select coalesce(wait_event_type, '') || '|' || array_to_string(pg_blocking_pids(${pid}), ',') from pg_stat_activity where pid = ${pid}`)[0]?.join('|') ?? '';
    if (blockers.startsWith('Lock|')) break;
    await sleep(50);
  }
  return blockers === `Lock|${by}` ? 'ok' : blockers;
}
async function race(sqlA, sqlB) {
  const a = new Session();
  const b = new Session();
  await Promise.all([a.pid(), b.pid()]);
  a.write(`${sqlA}\ncommit;`);
  b.write(`${sqlB}\ncommit;`);
  await Promise.all([a.end(''), b.end('')]);
  return [a.outcome(), b.outcome()];
}
const status = (outcome) => outcome.split('|')[0];
const run = (sql) => queryLocal(`${sql.replace(/\n/g, ' ')} commit;`);

function cleanup() {
  if (users.length === 0) return;
  const list = users.map((u) => `'${u}'`).join(',');
  queryLocal(`begin;
    delete from private.triage_events where actor_id in (${list});
    delete from private.triage_decisions where actor_id in (${list});
    delete from private.training_volume_references where author_user_id in (${list});
    delete from public.athlete_training_sessions where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from public.system_notifications where recipient_id in (${list});
    delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from public.athletes_profile where user_id in (${list});
    delete from public.coaches_profile where user_id in (${list});
    delete from public.users_master where id in (${list});
    delete from auth.users where id in (${list});
    commit;`.replace(/\n/g, ' '));
}

let baseline = '';
try {
  assertLocalTarget();
  if (one("select (to_regprocedure('public.genesis_training_insights(text,jsonb)') is not null and to_regprocedure('private.genesis_f5_execution_params()') is not null)::text") !== 'true') {
    fail('F5.1 y F5.2 no están aplicadas en genesis-f5.');
  }
  if (one("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  baseline = one(COUNTS);
  console.log(`F5 · concurrencia de referencias, guardado auditado y tarjetas F5 · Docker local ${F0_LAB.id}`);

  console.log('\n▶ 1. Dos sesiones del mismo coach, misma referencia y misma revisión esperada');
  {
    const { c, a } = setup();
    const s1 = new Session();
    const s2 = new Session();
    const [pidA, pidB] = await Promise.all([s1.pid(), s2.pid()]);
    s1.write(setRef(c, a, { mev: 8, mrv: 16 }));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    check('1.1', 'A (móvil) guarda MEV 8 / MRV 16 con la transacción abierta', /RESULT\|APPLIED\|false\|1/.test(s1.out), s1.err.trim().split('\n').pop());
    s2.write(`${setRef(c.second, a, { mev: 10, mrv: 20 })}\ncommit;`);
    check('1.2', 'B (escritorio) espera el bloqueo de la referencia que retiene A', (await waitBlocked(pidB, pidA)) === 'ok');
    await s1.end('commit;');
    await s2.end('');
    check('1.3', 'al confirmar A, B recibe CONFLICT con la revisión actual (1); no pisa', s2.outcome() === 'CONFLICT||1', s2.outcome());
    const rows = refRows(c).map((r) => r.join(':')).join(' ');
    check('1.4', 'una sola fila: la de A (revisión 1, -/8/16)', rows === '1:-/8/16', rows);
  }

  console.log('\n▶ 2. Doble clic / reintento simultáneo con el mismo request_id');
  {
    const { c, a } = setup();
    const req = randomUUID();
    const [ra, rb] = await race(setRef(c, a, { requestId: req }), setRef(c.second, a, { requestId: req }));
    check('2.1', 'una petición se aplica y la otra se devuelve como repetición (misma revisión)', [ra, rb].sort().join(' ') === 'APPLIED|false|1 APPLIED|true|1', `${ra} ${rb}`);
    check('2.2', 'una sola fila', refRows(c).length === 1, refRows(c).length);
  }

  console.log('\n▶ 3. Grupos y ámbitos distintos a la vez');
  {
    const { c, a } = setup();
    const [ra, rb] = await race(setRef(c, a, { group: 'CHEST' }), setRef(c.second, a, { group: 'BACK', mev: 10, mrv: 18 }));
    check('3.1', 'dos grupos: ambos se aplican sin conflicto ni interbloqueo', status(ra) === 'APPLIED' && status(rb) === 'APPLIED', `${ra} ${rb}`);
    const [rc, rd] = await race(setRef(c, a, { group: 'QUADRICEPS', scope: 'COACH_DEFAULT', mev: 6, mrv: 12 }),
      setRef(c.second, a, { group: 'QUADRICEPS', mev: 9, mrv: 14 }));
    check('3.2', 'mismo grupo en ámbitos distintos (general y atleta): ambos se aplican', status(rc) === 'APPLIED' && status(rd) === 'APPLIED', `${rc} ${rd}`);
    const effective = asRows(c, `select 'ROW', x #>> '{effective,scope}' || ':' || (x #>> '{effective,mrv}')
      from jsonb_array_elements(public.genesis_training_insights('READ', '${sqlText({ athlete_id: a.id })}'::jsonb) -> 'references') x
      where x ->> 'group' = 'QUADRICEPS';`)[0]?.[0] ?? '';
    check('3.3', 'la referencia del atleta prevalece sobre la general (ATHLETE, MRV 14)', effective === 'ATHLETE:14', effective);
  }

  console.log('\n▶ 4. Reintento retrasado de una petición antigua tras un cambio más nuevo');
  {
    const { c, a } = setup();
    const old = randomUUID();
    run(setRef(c, a, { requestId: old, mev: 8, mrv: 16 }));
    run(setRef(c.second, a, { expected: 1, mev: 9, mrv: 18 }));
    const late = run(setRef(c, a, { requestId: old, mev: 8, mrv: 16 }));
    const rows = refRows(c).map((r) => r.join(':')).join(' ');
    check('4.1', 'el reintento retrasado es una repetición (revisión 1) y no sustituye el valor vigente (revisión 2, 9/18)',
      late.some((row) => row.join('|') === 'RESULT|APPLIED|true|1') && rows === '1:-/8/16 2:-/9/18', `${JSON.stringify(late)} ${rows}`);
  }

  console.log('\n▶ 5. request_id reutilizado con otro contenido o por otro coach');
  {
    const { c, a } = setup();
    const other = setup();
    const req = randomUUID();
    run(setRef(c, a, { requestId: req }));
    const [r1] = await race(setRef(c, a, { requestId: req, expected: 1, mev: 12, mrv: 20 }), 'select 1;');
    const [r2] = await race(setRef(other.c, other.a, { requestId: req }), 'select 1;');
    check('5.1', 'mismo request_id con otro contenido: GENESIS_TRAINING_INSIGHTS_REQUEST_REUSED', r1 === 'GENESIS_TRAINING_INSIGHTS_REQUEST_REUSED', r1);
    check('5.2', 'mismo request_id desde otro coach: REQUEST_REUSED, sin filas para ese coach', r2 === 'GENESIS_TRAINING_INSIGHTS_REQUEST_REUSED' && refRows(other.c).length === 0, r2);
    check('5.3', 'la referencia original no cambia (una fila, revisión 1)', refRows(c).map((r) => r.join(':')).join(' ') === '1:-/8/16');
  }

  console.log('\n▶ 6. La lectura no espera a un guardado en curso ni escribe');
  {
    const { c, a } = setup();
    const s1 = new Session();
    await s1.pid();
    s1.write(setRef(c, a, { mev: 8, mrv: 16 }));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    const read = (u) => `begin;\n${asUser(u)}\nselect 'RESULT|' || coalesce((select coalesce(x #>> '{athlete,revision}', 'none') from jsonb_array_elements(public.genesis_training_insights('READ', '${sqlText({ athlete_id: a.id })}'::jsonb) -> 'references') x where x ->> 'group' = 'CHEST'), 'missing');`;
    const started = Date.now();
    const [during] = await race(read(c.second), 'select 1;');
    const elapsed = Date.now() - started;
    check('6.1', 'durante el guardado, otra sesión lee al momento el estado confirmado (sin referencia)', during === 'none' && elapsed < 5000, `${during} en ${elapsed} ms`);
    await s1.end('commit;');
    const [after] = await race(read(c.second), 'select 1;');
    check('6.2', 'tras confirmar, la lectura refleja la revisión 1 y las lecturas no crean filas', after === '1' && refRows(c).length === 1, `${after}/${refRows(c).length}`);
  }

  console.log('\n▶ 7. Trainer Pro: doble envío simultáneo de la misma sesión auditada');
  let painFixture = null;
  {
    const { c, a } = setup();
    const [ra, rb] = await race(complete(a, 1, PAIN_SESSION), complete({ uid: a.uid, sid: session(a.uid).sid }, 1, PAIN_SESSION));
    const sessions = one(`select count(*) from public.athlete_training_sessions where athlete_id = '${a.id}'`);
    const flags = [ra, rb].map((r) => r.split('|')[0]).sort().join(',');
    check('7.1', 'una sola sesión; un envío la crea y el otro recibe la ya guardada (already_completed)', sessions === '1' && flags === 'false,true', `${sessions} · ${ra} ${rb}`);
    const stored = one(`select (performance_data #>> '{exercises,0,omission,reason}') || '/' || (performance_data #>> '{exercises,0,omission,recorded_by_role}') || '/' || (performance_data ->> 'contract_revision')
      from public.athlete_training_sessions where athlete_id = '${a.id}'`);
    check('7.2', 'la sesión guarda la omisión con motivo, autor fijado por el servidor y la revisión del contrato', stored === 'PAIN_OR_DISCOMFORT/ATHLETE/f5-execution-1', stored);
    const cards = painCards(c, a);
    check('7.3', 'la tarjeta de dolor aparece una sola vez (sello = sesión)', cards.length === 1, JSON.stringify(cards));
    if (one("select to_regclass('private.training_exercise_facts') is not null") === 't') {
      const facts = one(`select (select count(distinct f.session_id) from private.training_exercise_facts f where f.athlete_id = '${a.id}')
        || '/' || ((select md5(string_agg(to_jsonb(f)::text, ',' order by f.session_id, f.ord)) from private.training_exercise_facts f
          where f.athlete_id = '${a.id}')
        = (select md5(string_agg(to_jsonb(d)::text, ',' order by d.session_id, d.ord)) from private.genesis_training_exercise_facts(
          array(select s.id from public.athlete_training_sessions s where s.athlete_id = '${a.id}')) d))::text`);
      check('7.4', 'F5.2b: los hechos de esa sesión se derivan una sola vez y son exactamente la derivación', facts === '1/true', facts);
    }
    painFixture = { c, a, card: cards[0] };
  }

  console.log('\n▶ 8. Tarjeta de dolor: aplazar frente a descartar con la misma revisión');
  {
    const { c, a, card } = painFixture;
    const [ra, rb] = await race(decide(c, 'SNOOZE', a, card, { days: 1 }), decide(c.second, 'DISMISS', a, card, { reason: 'HANDLED' }));
    const state = queryLocal(`select state, revision from private.triage_decisions where actor_id = '${c.uid}' and card_key = '${card.key}'`)[0] ?? [];
    check('8.1', 'exactamente una gana y la otra recibe CONFLICT; una decisión con revisión 1', [status(ra), status(rb)].sort().join('/') === 'APPLIED/CONFLICT' && state[1] === '1',
      `${ra} ${rb} ${state.join('/')}`);
    check('8.2', 'la tarjeta deja de estar pendiente para ese coach', painCards(c, a).length === 0);
  }

  console.log(`\n▶ 9. Carrera libre: guardar frente a quitar la misma referencia con la misma revisión, ${ROUNDS} rondas`);
  {
    let ok = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const { c, a } = setup();
      run(setRef(c, a, { mev: 8, mrv: 16 }));
      const [ra, rb] = await race(setRef(c, a, { expected: 1, mev: 10, mrv: 20 }), clearRef(c.second, a, { expected: 1 }));
      seen.push(`${status(ra)}/${status(rb)}`);
      const rows = refRows(c);
      if ([status(ra), status(rb)].sort().join('/') === 'APPLIED/CONFLICT' && rows.length === 2 && rows[1][0] === '2') ok += 1;
    }
    check('9.1', 'en cada ronda exactamente una gana (revisión 2) y la otra recibe CONFLICT; sin interbloqueos', ok === ROUNDS, `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
  }
} catch (error) {
  check('X', 'ejecución', false, error.message);
} finally {
  cleanup();
  const left = one(COUNTS);
  check('Z', 'limpieza: recuentos de public/private iguales a los iniciales y 0 cuentas f0-*',
    left === baseline && one("select count(*) from auth.users where email like 'f0-%@example.test'") === '0', `${baseline} → ${left}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nF5 · concurrencia: ${results.length - failed}/${results.length} correctas.`);
  mkdirSync(resolve(REPO, '.lab/f5'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f5/concurrency-result.json'), JSON.stringify({ at: new Date().toISOString(), lab: F0_LAB.id, rounds: ROUNDS, baseline, results }, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}
