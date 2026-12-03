// F4 · Concurrencia real de la bandeja «Hoy» y de los recordatorios (solo Docker local genesis-f4, con F4 aplicada).
// Sesiones psql independientes con rol authenticated y la identidad del JWT (como el navegador; dos «dispositivos» del mismo
// coach = dos sesiones de Auth) compiten sobre la misma tarjeta:
//   1. Dos sesiones, misma tarjeta y misma revisión esperada: A aplaza y retiene la transacción; B intenta descartar, espera el
//      bloqueo de la tarjeta y, al confirmar A, recibe CONFLICT con la revisión y el estado actuales. Una sola decisión.
//   2. Doble clic / reintento simultáneo (mismo request_id): una se aplica y la otra se devuelve como repetición; un evento.
//   3. Tarjetas distintas a la vez: ambas se aplican, sin interbloqueo.
//   4. Petición retrasada: el reintento de una petición antigua llega después de un cambio más nuevo → repetición, no pisa.
//   5. request_id reutilizado con otro contenido o por otro coach: rechazado (GENESIS_TRIAGE_REQUEST_REUSED), sin cambios.
//   6. La lectura no espera a una decisión en curso ni escribe nada; tras confirmar, refleja la decisión.
//   7. Recordatorio del atleta: doble clic (mismo request_id) y dos pestañas (request_id distintos) → un solo descarte.
//   8. Carrera libre repetida (N rondas): aplazar frente a descartar con la misma revisión → exactamente uno gana.
// Los datos se confirman (las sesiones deben verlos) y se borran al final; el laboratorio vuelve a 0 filas de prueba.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, assertLocalTarget, fail, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f4') fail('la concurrencia de F4 se ejecuta en el laboratorio genesis-f4 (GENESIS_LAB=genesis-f4).');
const ROUNDS = Number(process.env.F4_RACE_ROUNDS ?? 10);
const PSQL = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 300) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';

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
    values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', 'f0-f4race-${tag}-${uid.slice(0, 6)}@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"${type}","full_name":"F4 race ${tag}"}', now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = '${uid}';
    commit;`);
  return session(uid);
}
const asUser = (u) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: u.uid, role: 'authenticated', aal: 'aal1', session_id: u.sid })}', true);
set local role authenticated;`;

// Coach Élite con dos sesiones y dos atletas Élite con objetivo heredado ambiguo (tarjeta goal_ambiguous) y un programa en
// ventana de renovación (recordatorio del atleta).
function setup() {
  const c = user('COACH', 'c');
  c.second = session(c.uid);
  queryLocal(`update public.coaches_profile set b2b_plan = 'ELITE' where user_id = '${c.uid}';`);
  c.id = one(`select id from public.coaches_profile where user_id = '${c.uid}'`);
  const athletes = ['a', 'b'].map((tag) => {
    const a = user('ATHLETE', tag);
    queryLocal(`begin;
      update public.athletes_profile set coach_id = '${c.id}', b2c_plan = 'ELITE', is_onboarded = true, legal_accepted = true,
        full_name = 'F4 race ${tag}', gender = 'Masculino', age = 30, weight = 80, height = 180, goal = 'Recomposición'
      where user_id = '${a.uid}';
      insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
      select id, coach_id, 'ELITE', 'BOTH', 40, 'DAY', now() - interval '35 days', now() + interval '5 days', 'ACTIVE'
      from public.athletes_profile where user_id = '${a.uid}';
      commit;`);
    a.id = one(`select id from public.athletes_profile where user_id = '${a.uid}'`);
    a.program = one(`select id from public.athlete_programs where athlete_id = '${a.id}'`);
    a.key = `goal_ambiguous:${a.id}`;
    a.stamp = one(`select md5(goal::text) from public.athletes_profile where id = '${a.id}'`);
    return a;
  });
  return { c, a: athletes[0], b: athletes[1] };
}

const sqlText = (value) => JSON.stringify(value).replace(/'/g, "''");
const decide = (u, action, a, { expected = 0, requestId = randomUUID(), days = null, reason = null } = {}) => `begin;
${asUser(u)}
select 'RESULT|' || coalesce(r ->> 'status', '') || '|' || coalesce(r ->> 'replayed', '') || '|' || coalesce(r ->> 'revision', r ->> 'current_revision', '')
from (select public.genesis_coach_triage('${action}', '${sqlText({ request_id: requestId, athlete_id: a.id, card_key: a.key, fact_stamp: a.stamp,
  expected_revision: expected, ...(days ? { days } : {}), ...(reason ? { reason } : {}) })}'::jsonb) r) x;`;
const dismissReminder = (a, requestId, key) => `begin;
${asUser(a)}
select 'RESULT|' || coalesce(r ->> 'status', '') || '|' || coalesce(r ->> 'replayed', '')
from (select public.genesis_athlete_reminders('DISMISS', '${sqlText({ request_id: requestId, key })}'::jsonb) r) x;`;
const decision = (c, a) => queryLocal(`select state, revision from private.triage_decisions where actor_id = '${c.uid}' and card_key = '${a.key}'`)[0] ?? [];
const eventsOf = (uid) => Number(one(`select count(*) from private.triage_events where actor_id = '${uid}'`));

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

function cleanup() {
  if (users.length === 0) return '';
  const list = users.map((u) => `'${u}'`).join(',');
  queryLocal(`begin;
    delete from public.system_notifications where recipient_id in (${list});
    delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from public.athletes_profile where user_id in (${list});
    delete from public.coaches_profile where user_id in (${list});
    delete from public.users_master where id in (${list});
    delete from auth.users where id in (${list});
    commit;`);
  return queryLocal(`select coalesce(string_agg(format('%s=%s', t, n), ' '), '') from (
      select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r'
        and c.oid::regclass::text <> 'private.nutrition_food_catalog') x where n > 0`)[0]?.[0] ?? '';
}

try {
  assertLocalTarget();
  if (one("select (to_regprocedure('public.genesis_coach_triage(text,jsonb)') is not null)::text") !== 'true') fail('F4 no está aplicada en genesis-f4.');
  if (one("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  if (one("select (private.genesis_goal_code('Recomposición') is null)::text") !== 'true') fail('el objetivo del fixture ya no es ambiguo.');
  console.log(`F4 · concurrencia de la bandeja «Hoy» · Docker local ${F0_LAB.id}`);

  console.log('\n▶ 1. Dos sesiones del mismo coach, misma tarjeta y misma revisión esperada');
  {
    const { c, a } = setup();
    const s1 = new Session();
    const s2 = new Session();
    const [pidA, pidB] = await Promise.all([s1.pid(), s2.pid()]);
    s1.write(decide(c, 'SNOOZE', a, { days: 3 }));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    check('1.1', 'A (móvil) aplaza 3 días con la transacción abierta', /RESULT\|APPLIED\|false\|1/.test(s1.out), s1.err.trim().split('\n').pop());
    s2.write(`${decide(c.second, 'DISMISS', a, { reason: 'HANDLED' })}\ncommit;`);
    check('1.2', 'B (escritorio) espera el bloqueo de la tarjeta que retiene A', (await waitBlocked(pidB, pidA)) === 'ok');
    await s1.end('commit;');
    await s2.end('');
    check('1.3', 'al confirmar A, B recibe CONFLICT con la revisión actual (1); no pisa', s2.outcome() === 'CONFLICT|false|1', s2.outcome());
    const [state, revision] = decision(c, a);
    check('1.4', 'una sola decisión: la de A (SNOOZED, revisión 1); dos eventos auditados (aplicada y conflicto)',
      state === 'SNOOZED' && revision === '1' && eventsOf(c.uid) === 2, `${state}/${revision}/${eventsOf(c.uid)}`);
  }

  console.log('\n▶ 2. Doble clic / reintento simultáneo con el mismo request_id');
  {
    const { c, a } = setup();
    const req = randomUUID();
    const [ra, rb] = await race(decide(c, 'SNOOZE', a, { requestId: req, days: 1 }), decide(c.second, 'SNOOZE', a, { requestId: req, days: 1 }));
    check('2.1', 'una petición se aplica y la otra se devuelve como repetición (mismo resultado)', [ra, rb].sort().join(' ') === 'APPLIED|false|1 APPLIED|true|1', `${ra} ${rb}`);
    const [state, revision] = decision(c, a);
    check('2.2', 'un solo evento y revisión 1', eventsOf(c.uid) === 1 && state === 'SNOOZED' && revision === '1', `eventos=${eventsOf(c.uid)} ${state}/${revision}`);
  }

  console.log('\n▶ 3. Tarjetas distintas a la vez (dos atletas, revisión 0)');
  {
    const { c, a, b } = setup();
    const [ra, rb] = await race(decide(c, 'DISMISS', a, { reason: 'HANDLED' }), decide(c.second, 'SNOOZE', b, { days: 7 }));
    check('3.1', 'ambas se aplican sin conflicto ni interbloqueo', status(ra) === 'APPLIED' && status(rb) === 'APPLIED', `${ra} ${rb}`);
    check('3.2', 'dos decisiones independientes', decision(c, a)[0] === 'DISMISSED' && decision(c, b)[0] === 'SNOOZED');
  }

  console.log('\n▶ 4. Petición retrasada que llega después de un cambio más nuevo');
  {
    const { c, a } = setup();
    const old = randomUUID();
    queryLocal(`${decide(c, 'SNOOZE', a, { requestId: old, days: 3 }).replace(/\n/g, ' ')} commit;`);
    queryLocal(`${decide(c.second, 'REOPEN', a, { expected: 1 }).replace(/\n/g, ' ')} commit;`);
    const late = queryLocal(`${decide(c, 'SNOOZE', a, { requestId: old, days: 3 }).replace(/\n/g, ' ')} commit;`);
    const [state, revision] = decision(c, a);
    check('4.1', 'el reintento retrasado se reconoce como repetición y no sustituye el estado más reciente (OPEN, revisión 2)',
      late.some((row) => row.join('|') === 'RESULT|APPLIED|true|1') && state === 'OPEN' && revision === '2' && eventsOf(c.uid) === 2,
      `${JSON.stringify(late)} ${state}/${revision}`);
  }

  console.log('\n▶ 5. request_id reutilizado con otro contenido o por otro coach');
  {
    const { c, a } = setup();
    const other = setup();
    const req = randomUUID();
    queryLocal(`${decide(c, 'SNOOZE', a, { requestId: req, days: 1 }).replace(/\n/g, ' ')} commit;`);
    const [r1] = await race(decide(c, 'SNOOZE', a, { requestId: req, days: 7, expected: 1 }), 'select 1;');
    const [r2] = await race(decide(other.c, 'DISMISS', other.a, { requestId: req }), 'select 1;');
    const [state, revision] = decision(c, a);
    check('5.1', 'mismo request_id con otro contenido: GENESIS_TRIAGE_REQUEST_REUSED', r1 === 'GENESIS_TRIAGE_REQUEST_REUSED', r1);
    check('5.2', 'mismo request_id desde otro coach: GENESIS_TRIAGE_REQUEST_REUSED, sin decisión para ese coach',
      r2 === 'GENESIS_TRIAGE_REQUEST_REUSED' && decision(other.c, other.a).length === 0, r2);
    check('5.3', 'la decisión original no cambia (SNOOZED, revisión 1, un evento)', state === 'SNOOZED' && revision === '1' && eventsOf(c.uid) === 1);
  }

  console.log('\n▶ 6. La lectura no espera a una decisión en curso ni escribe');
  {
    const { c, a } = setup();
    const s1 = new Session();
    await s1.pid();
    s1.write(decide(c, 'DISMISS', a, { reason: 'NOT_RELEVANT' }));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    const read = (u) => `begin;\n${asUser(u)}\nselect 'RESULT|' || coalesce((select x ->> 'state' || ':' || (x ->> 'revision') from jsonb_array_elements(public.genesis_coach_triage('READ', '${sqlText({ athlete_id: a.id })}'::jsonb) -> 'cards') x where x ->> 'key' = '${a.key}'), 'none');`;
    const started = Date.now();
    const [during] = await race(read(c.second), 'select 1;');
    const elapsed = Date.now() - started;
    check('6.1', 'durante la decisión, otra sesión lee al momento el estado confirmado (OPEN, revisión 0)', during === 'OPEN:0' && elapsed < 5000, `${during} en ${elapsed} ms`);
    await s1.end('commit;');
    const [after] = await race(read(c.second), 'select 1;');
    const [dismissed] = await race(read(c.second).replace("'{\"athlete_id\"", "'{\"state\":\"DISMISSED\",\"athlete_id\""), 'select 1;');
    check('6.2', 'tras confirmar: la tarjeta sale de «Pendientes» y aparece en «Descartadas» (revisión 1); las lecturas no crean eventos',
      after === 'none' && dismissed === 'DISMISSED:1' && eventsOf(c.uid) === 1, `${after}/${dismissed}/${eventsOf(c.uid)}`);
  }

  console.log('\n▶ 7. Recordatorio del atleta: doble clic y dos pestañas');
  {
    const { a } = setup();
    const key = `renewal:${a.program}`;
    const req = randomUUID();
    const [ra, rb] = await race(dismissReminder(a, req, key), dismissReminder(a, req, key));
    check('7.1', 'doble clic (mismo request_id): una se aplica y la otra es repetición', [ra, rb].sort().join(' ') === 'APPLIED|false APPLIED|true', `${ra} ${rb}`);
    const { a: b } = setup();
    const keyB = `renewal:${b.program}`;
    const [rc, rd] = await race(dismissReminder(b, randomUUID(), keyB), dismissReminder(b, randomUUID(), keyB));
    check('7.2', 'dos pestañas (request_id distintos): un descarte aplicado y el otro ALREADY_DISMISSED; revisión 1',
      [rc, rd].sort().join(' ') === 'ALREADY_DISMISSED|false APPLIED|false'
        && one(`select revision from private.triage_decisions where actor_id = '${b.uid}' and card_key = '${keyB}'`) === '1', `${rc} ${rd}`);
  }

  console.log(`\n▶ 8. Carrera libre: aplazar frente a descartar con la misma revisión, ${ROUNDS} rondas`);
  {
    let ok = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const { c, a } = setup();
      const [ra, rb] = await race(decide(c, 'SNOOZE', a, { days: 1 }), decide(c.second, 'DISMISS', a, { reason: 'HANDLED' }));
      seen.push(`${status(ra)}/${status(rb)}`);
      const [, revision] = decision(c, a);
      if ([status(ra), status(rb)].sort().join('/') === 'APPLIED/CONFLICT' && revision === '1') ok += 1;
    }
    check('8.1', 'en cada ronda exactamente una gana y la otra recibe CONFLICT; sin interbloqueos', ok === ROUNDS, `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
  }
} catch (error) {
  check('X', 'ejecución', false, error.message);
} finally {
  const left = cleanup();
  check('Z', 'limpieza: 0 filas de prueba en public/private (solo el catálogo de referencia)', left === '', left);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nF4 · concurrencia: ${results.length - failed}/${results.length} correctas.`);
  mkdirSync(resolve(REPO, '.lab/f4'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f4/concurrency-result.json'), JSON.stringify({ at: new Date().toISOString(), rounds: ROUNDS, results }, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}
