// EVAL · Concurrencia real de «Actualizar evaluación» (solo Docker local genesis-f4, con EVAL aplicada).
//   GENESIS_LAB=genesis-f4 node scripts/lab/eval-concurrency.mjs
// Sesiones psql independientes, con rol authenticated y la identidad del JWT, compiten sobre el mismo atleta:
//   1. Dos pestañas del coach envían la solicitud a la vez (N rondas) → exactamente una abre; la otra ALREADY_OPEN;
//      un solo aviso al atleta.
//   2. Dos pestañas del atleta envían la misma solicitud a la vez (N rondas) → una envía; la otra STALE; una sola respuesta.
//   3. El coach reemplaza mientras el atleta envía (N rondas) → uno gana, el otro STALE; nunca dos solicitudes abiertas;
//      si gana el envío, sus respuestas se conservan; si gana el reemplazo, la anterior queda CANCELADA.
//   4. Reevaluación nutricional frente a cambio de objetivo a la vez (N rondas) → solo se abre uno de los dos canales.
//   5. Reabrir la encuesta frente a la solicitud de reevaluación (N rondas) → sin interbloqueo y estado coherente
//      (como mucho un canal de respuesta abierto para el atleta: la encuesta pendiente se rechaza mientras hay reevaluación).
//   6. Intercalado determinista: el coach retiene la solicitud sin confirmar; la segunda pestaña espera el bloqueo del perfil
//      y, al confirmar, recibe ALREADY_OPEN.
//   7. EVAL.5 · Datos que faltan (respuesta del cuestionario v1 sin actividad), si la migración está aplicada:
//      7.1 dos pestañas del atleta completan a la vez → una crea la revisión 2; la otra STALE; una sola revisión nueva;
//      7.2 completar frente a la solicitud de reevaluación nutricional del coach → sin interbloqueo; o completa primero (y
//          luego se abre la solicitud) o la solicitud gana y completar recibe REASSESSMENT_OPEN; nunca dos canales;
//      7.3 completar frente a la solicitud de cambio de objetivo → igual, con GOAL_CHANGE_OPEN.
// Los datos se confirman (las sesiones deben verlos) y se borran al final; el laboratorio vuelve a 0 filas de prueba.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, assertLocalTarget, fail, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f4') fail('la concurrencia de EVAL se ejecuta en el laboratorio genesis-f4 (GENESIS_LAB=genesis-f4).');
const ROUNDS = Number(process.env.EVAL_RACE_ROUNDS ?? 10);
const PSQL = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';
const q = (value) => `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;

// ---------- fixtures (confirmadas, sintéticas) ----------
const users = [];
function user(type, tag) {
  const uid = randomUUID();
  const sid = randomUUID();
  users.push(uid);
  queryLocal(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', 'f0-evalrace-${tag}-${uid.slice(0, 6)}@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"${type}","full_name":"EVAL race ${tag}"}', now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = '${uid}';
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${sid}', '${uid}', now(), now(), 'aal1');
    commit;`);
  return { uid, sid };
}
function coach() {
  const c = user('COACH', 'c');
  queryLocal(`update public.coaches_profile set b2b_plan = 'ELITE' where user_id = '${c.uid}';`);
  return c;
}
const ANSWERS = { goal: 'Ganar masa', foods: 'pollo, arroz, avena', allergies: 'Ninguna', avoid: '', schedule: 'Tardes', meals: '4',
  activityLevel: 'HIGH', trainingSessions: '5' };
// Atleta con alta completa, programa activo y una revisión de encuesta respondida.
function athlete(c) {
  const a = user('ATHLETE', 'a');
  queryLocal(`begin;
    update public.athletes_profile set coach_id = (select id from public.coaches_profile where user_id = '${c.uid}'), b2c_plan = 'ELITE',
      is_onboarded = true, legal_accepted = true, full_name = 'EVAL race', gender = 'Masculino', age = 29, weight = 77, height = 181,
      goal = 'MUSCLE_GAIN' where user_id = '${a.uid}';
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    select id, coach_id, 'ELITE', 'BOTH', 4, 'WEEK', now() - interval '1 day', now() + interval '27 days', 'ACTIVE'
    from public.athletes_profile where user_id = '${a.uid}';
    insert into private.nutrition_survey_requests (athlete_id, revision, pending) select id, 1, false from public.athletes_profile where user_id = '${a.uid}';
    insert into private.nutrition_survey_answers (athlete_id, revision, answers)
    select id, 1, ${q(ANSWERS)} from public.athletes_profile where user_id = '${a.uid}';
    commit;`);
  a.id = one(`select id from public.athletes_profile where user_id = '${a.uid}'`);
  return a;
}
const asUser = (u) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: u.uid, role: 'authenticated', aal: 'aal1', session_id: u.sid })}', true);
set local role authenticated;`;
const reeval = (u, action, a, { request = null, revision = null, scopes = null, answers = null, note = null } = {}) => `begin;
${asUser(u)}
select 'RESULT|' || coalesce(public.genesis_protocol_reevaluation('${a.id}'::uuid, '${action}', ${request ? `'${request}'::uuid` : 'null'}, ${revision ?? 'null'},
  ${scopes ? q(scopes) : 'null'}, ${answers ? q(answers) : 'null'}, ${note ? `'${note.replace(/'/g, "''")}'` : 'null'})->'request'->>'status', 'null');`;
const goalRequest = (u, a) => `begin;
${asUser(u)}
select 'RESULT|' || coalesce(public.genesis_goal_change('${a.id}'::uuid, 'REQUEST', null, null, null, 'Revisar el objetivo')->'request'->>'status', 'OK');`;
const surveyReset = (u, a, revision) => `begin;
${asUser(u)}
select 'RESULT|' || coalesce((public.genesis_nutrition_survey('${a.id}'::uuid, 'RESET', ${revision}, null)->>'pending'), 'OK');`;
const open = (a) => one(`select count(*) from private.protocol_reassessment_requests where athlete_id = '${a.id}' and status in ('PENDING_ATHLETE','PENDING_COACH')`);
const statuses = (a) => one(`select coalesce(string_agg(status, ',' order by requested_at, id), '') from private.protocol_reassessment_requests where athlete_id = '${a.id}'`);
const openRequest = (a) => {
  const [id, revision, status] = queryLocal(`select id, revision, status from private.protocol_reassessment_requests
    where athlete_id = '${a.id}' and status in ('PENDING_ATHLETE','PENDING_COACH') order by requested_at desc limit 1`)[0] ?? [];
  return { id, revision: Number(revision), status };
};
const notices = (a, type) => one(`select count(*) from public.system_notifications where resource_id = '${a.id}' and type = '${type}'`);
const SCOPE_N = ['NUTRITION'];
const SCOPE_NT = ['NUTRITION', 'TRAINING'];
const SUBMIT = { nutrition: { ...ANSWERS, meals: '5', foods: 'pollo, arroz, avena, huevo' } };
const SUBMIT_T = { ...SUBMIT, training: { experience: 'INTERMEDIATE', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio', limitations: '' } };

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
    const m = this.out.match(/RESULT\|(\w+)/);
    if (m) return m[1];
    if (/deadlock/i.test(this.err)) return 'DEADLOCK';
    const code = this.err.match(/(PROTOCOL_REASSESSMENT|GOAL_CHANGE|NUTRITION_SURVEY|GENESIS)_[A-Z_]+/);
    return code ? code[0] : `OTRO:${this.err.trim().split('\n').pop()}`;
  }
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
const pair = (x, y) => [x, y].sort().join('/');

function cleanup() {
  if (users.length === 0) return '';
  const list = users.map((u) => `'${u}'`).join(',');
  queryLocal(`begin;
    delete from public.system_notifications where recipient_id in (${list});
    delete from private.protocol_reassessment_requests where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from private.athlete_goal_changes where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from private.nutrition_proposals where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from private.nutrition_survey_answers where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from private.nutrition_survey_requests where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from public.athletes_profile where user_id in (${list});
    delete from public.coaches_profile where user_id in (${list});
    delete from public.users_master where id in (${list});
    delete from auth.users where id in (${list});
    commit;`);
  return queryLocal(`select coalesce(string_agg(format('%s=%s', t, n), ' '), '') from (
      select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r'
        and c.oid::regclass::text not in ('private.nutrition_food_catalog', 'private.genesis_time_zone_names')) x where n > 0`)[0]?.[0] ?? '';
}

let code = 1;
try {
  assertLocalTarget();
  if (one("select (to_regprocedure('private.genesis_evaluation_summary(uuid)') is not null)::text") !== 'true') fail('EVAL no está aplicada en genesis-f4.');
  if (one("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  console.log(`EVAL · concurrencia de «Actualizar evaluación» · Docker local ${F0_LAB.id} · ${ROUNDS} rondas`);

  console.log('\n▶ 1. Dos pestañas del coach solicitan la actualización a la vez');
  {
    const c = coach();
    const c2 = { uid: c.uid, sid: c.sid };
    let ok = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const a = athlete(c);
      const [ra, rb] = await race(reeval(c, 'REQUEST', a, { scopes: SCOPE_N, note: 'Pestaña A' }),
        reeval(c2, 'REQUEST', a, { scopes: SCOPE_NT, note: 'Pestaña B' }));
      seen.push(pair(ra, rb));
      if (pair(ra, rb) === 'PENDING_ATHLETE/PROTOCOL_REASSESSMENT_ALREADY_OPEN' && open(a) === '1'
        && notices(a, 'PROTOCOL_REASSESSMENT_REQUEST') === '1') ok += 1;
    }
    check('1.1', 'en cada ronda exactamente una abre; la otra recibe ALREADY_OPEN; un solo aviso al atleta', ok === ROUNDS,
      `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
  }

  console.log('\n▶ 2. Dos pestañas del atleta envían la misma solicitud a la vez');
  {
    const c = coach();
    let ok = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const a = athlete(c);
      const s = new Session();
      await s.pid();
      s.write(`${reeval(c, 'REQUEST', a, { scopes: SCOPE_N, note: 'Actualiza tu evaluación' })}\ncommit;`);
      await s.end('');
      const r = openRequest(a);
      const a2 = { ...a };
      const [ra, rb] = await race(reeval(a, 'SUBMIT', a, { request: r.id, revision: r.revision, answers: SUBMIT }),
        reeval(a2, 'SUBMIT', a, { request: r.id, revision: r.revision, answers: { nutrition: { ...SUBMIT.nutrition, meals: '3' } } }));
      seen.push(pair(ra, rb));
      const after = openRequest(a);
      if (pair(ra, rb) === 'PENDING_COACH/PROTOCOL_REASSESSMENT_STALE' && after.status === 'PENDING_COACH' && after.revision === r.revision + 1
        && notices(a, 'PROTOCOL_REASSESSMENT_REVIEW') === '1') ok += 1;
    }
    check('2.1', 'en cada ronda una envía; la otra STALE; la revisión avanza una vez y el coach recibe un solo aviso', ok === ROUNDS,
      `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
  }

  console.log('\n▶ 3. El coach reemplaza mientras el atleta envía');
  {
    const c = coach();
    let consistent = 0;
    let replaceWon = 0;
    let submitWon = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const a = athlete(c);
      const s = new Session();
      await s.pid();
      s.write(`${reeval(c, 'REQUEST', a, { scopes: SCOPE_N, note: 'Primera solicitud' })}\ncommit;`);
      await s.end('');
      const r = openRequest(a);
      const [ra, rb] = await race(reeval(c, 'REPLACE', a, { request: r.id, revision: r.revision, scopes: SCOPE_NT, note: 'Añado entrenamiento' }),
        reeval(a, 'SUBMIT', a, { request: r.id, revision: r.revision, answers: SUBMIT }));
      seen.push(`${ra}/${rb}`);
      const st = statuses(a);
      const answersKept = one(`select (answers->'nutrition'->>'meals') from private.protocol_reassessment_requests where id = '${r.id}'`);
      if (ra === 'PENDING_ATHLETE' && rb === 'PROTOCOL_REASSESSMENT_STALE' && st === 'CANCELLED,PENDING_ATHLETE' && open(a) === '1') {
        replaceWon += 1; consistent += 1;
      } else if (ra === 'PROTOCOL_REASSESSMENT_STALE' && rb === 'PENDING_COACH' && st === 'PENDING_COACH' && answersKept === '5' && open(a) === '1') {
        submitWon += 1; consistent += 1;
      }
    }
    check('3.1', 'en cada ronda gana uno y el otro recibe STALE; una sola solicitud abierta; respuestas enviadas conservadas',
      consistent === ROUNDS, `${consistent}/${ROUNDS} (reemplazo ${replaceWon}, envío ${submitWon}) · ${[...new Set(seen)].join(' ')}`);
  }

  console.log('\n▶ 4. Reevaluación nutricional frente a cambio de objetivo, a la vez');
  {
    const c = coach();
    const c2 = { uid: c.uid, sid: c.sid };
    let ok = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const a = athlete(c);
      const [ra, rb] = await race(reeval(c, 'REQUEST', a, { scopes: SCOPE_N, note: 'Actualiza tu evaluación' }), goalRequest(c2, a));
      seen.push(`${ra}/${rb}`);
      const goals = one(`select count(*) from private.athlete_goal_changes where athlete_id = '${a.id}' and status in ('PENDING_ATHLETE','PENDING_COACH')`);
      const channels = Number(open(a)) + Number(goals);
      const coherent = (ra === 'PENDING_ATHLETE' && rb === 'GOAL_CHANGE_REASSESSMENT_OPEN')
        || (ra === 'PROTOCOL_REASSESSMENT_GOAL_CHANGE_OPEN' && rb === 'PENDING_ATHLETE');
      if (coherent && channels === 1) ok += 1;
    }
    check('4.1', 'en cada ronda solo se abre uno de los dos canales y el otro recibe un código accionable', ok === ROUNDS,
      `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
  }

  console.log('\n▶ 5. Reabrir la encuesta frente a la solicitud de reevaluación, a la vez');
  {
    const c = coach();
    const c2 = { uid: c.uid, sid: c.sid };
    let ok = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const a = athlete(c);
      const [ra, rb] = await race(surveyReset(c, a, 1), reeval(c2, 'REQUEST', a, { scopes: SCOPE_N, note: 'Actualiza tu evaluación' }));
      seen.push(`${ra}/${rb}`);
      const pending = one(`select pending::text from private.nutrition_survey_requests where athlete_id = '${a.id}'`);
      const noDeadlock = ra !== 'DEADLOCK' && rb !== 'DEADLOCK' && !ra.startsWith('OTRO') && !rb.startsWith('OTRO');
      // Si la reevaluación ganó, la encuesta no se reabrió. Si la encuesta se reabrió primero, la reevaluación nutricional
      // se admite (es el canal principal) y la encuesta pendiente queda bloqueada para respuesta directa (SAVE → REASSESSMENT_OPEN).
      const reevalFirst = rb === 'PENDING_ATHLETE' && ra === 'NUTRITION_SURVEY_REASSESSMENT_OPEN' && pending === 'false';
      const resetFirst = ra === 'true' && rb === 'PENDING_ATHLETE' && pending === 'true';
      if (noDeadlock && (reevalFirst || resetFirst) && open(a) === '1') ok += 1;
    }
    check('5.1', 'sin interbloqueo; la reevaluación queda abierta y la encuesta solo se reabre si llegó antes', ok === ROUNDS,
      `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
    // Con la encuesta reabierta y la reevaluación abierta, el atleta responde un único canal.
    const a = athlete(c);
    const s = new Session();
    await s.pid();
    s.write(`${surveyReset(c, a, 1)}\ncommit;`);
    s.write(`${reeval(c, 'REQUEST', a, { scopes: SCOPE_N, note: 'Actualiza tu evaluación' })}\ncommit;`);
    s.write(`begin;\n${asUser(a)}\nselect 'RESULT|' || (public.genesis_nutrition_survey(null, 'SAVE', 2, ${q(ANSWERS)})->>'revision');\ncommit;`);
    await s.end('');
    const next = one(`select private.genesis_evaluation_summary('${a.id}')->>'nextStep'`);
    check('5.2', 'encuesta pendiente + reevaluación abierta: responder la encuesta se rechaza y el siguiente paso es la reevaluación',
      /NUTRITION_SURVEY_REASSESSMENT_OPEN/.test(s.err) && next === 'REASSESSMENT_PENDING_ATHLETE', `${s.err.trim().split('\n').pop()} · ${next}`);
  }

  console.log('\n▶ 6. Intercalado determinista: la segunda pestaña espera el bloqueo del perfil');
  {
    const c = coach();
    const c2 = { uid: c.uid, sid: c.sid };
    const a = athlete(c);
    const s1 = new Session();
    const s2 = new Session();
    const [pidA, pidB] = await Promise.all([s1.pid(), s2.pid()]);
    s1.write(reeval(c, 'REQUEST', a, { scopes: SCOPE_N, note: 'Pestaña A' }));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    check('6.1', 'A abre la solicitud (transacción sin confirmar)', /RESULT\|PENDING_ATHLETE/.test(s1.out), s1.err.trim().split('\n').pop());
    s2.write(`${reeval(c2, 'REQUEST', a, { scopes: SCOPE_N, note: 'Pestaña B' })}\ncommit;`);
    let blockers = '';
    for (let i = 0; i < 100; i++) {
      blockers = queryLocal(`select coalesce(wait_event_type, '') || '|' || array_to_string(pg_blocking_pids(${pidB}), ',') from pg_stat_activity where pid = ${pidB}`)[0]?.join('|') ?? '';
      if (blockers.startsWith('Lock|')) break;
      await sleep(50);
    }
    check('6.2', 'B espera el bloqueo que retiene A', blockers === `Lock|${pidA}`, `espera=${blockers}`);
    await s1.end('commit;');
    await s2.end('');
    check('6.3', 'al confirmar A, B recibe ALREADY_OPEN y queda una sola solicitud', s2.outcome() === 'PROTOCOL_REASSESSMENT_ALREADY_OPEN' && open(a) === '1',
      `${s2.outcome()} · abiertas=${open(a)}`);
  }
  if (one("select (to_regprocedure('private.genesis_reassessment_answers(jsonb,jsonb,text)') is not null)::text") === 'true') {
    console.log('\n▶ 7. EVAL.5 · Completar solo los datos que faltan, en concurrencia');
    // Atleta con la respuesta del cuestionario v1 (sin actividad ni sesiones): el servidor pide solo esos dos datos.
    const V1 = Object.fromEntries(Object.entries(ANSWERS).filter(([key]) => !['activityLevel', 'trainingSessions'].includes(key)));
    const athleteV1 = (c) => {
      const a = athlete(c);
      queryLocal(`begin;
        delete from private.nutrition_proposals where athlete_id = '${a.id}';
        delete from private.nutrition_survey_answers where athlete_id = '${a.id}';
        insert into private.nutrition_survey_answers (athlete_id, revision, answers) values ('${a.id}', 1, ${q(V1)});
        commit;`);
      return a;
    };
    const complete = (u, a, revision, answers = { activityLevel: 'LIGHT', trainingSessions: '2' }) => `begin;
${asUser(u)}
select 'RESULT|' || (public.genesis_nutrition_survey(null, 'COMPLETE_MISSING', ${revision}, ${q(answers)})->>'revision');`;
    const revisions = (a) => one(`select count(*) from private.nutrition_survey_answers where athlete_id = '${a.id}'`);
    const goals = (a) => one(`select count(*) from private.athlete_goal_changes where athlete_id = '${a.id}' and status in ('PENDING_ATHLETE','PENDING_COACH')`);
    const clean = (x) => x !== 'DEADLOCK' && !x.startsWith('OTRO');
    {
      const c = coach();
      let ok = 0;
      const seen = [];
      for (let round = 0; round < ROUNDS; round += 1) {
        const a = athleteV1(c);
        const before = one(`select md5(answers::text) from private.nutrition_survey_answers where athlete_id = '${a.id}' and revision = 1`);
        const [ra, rb] = await race(complete(a, a, 1), complete({ ...a }, a, 1, { activityLevel: 'HIGH', trainingSessions: '5' }));
        seen.push(pair(ra, rb));
        const kept = one(`select md5(answers::text) from private.nutrition_survey_answers where athlete_id = '${a.id}' and revision = 1`) === before;
        const origin = one(`select answers->'origin'->>'kind' from private.nutrition_survey_answers where athlete_id = '${a.id}' and revision = 2`);
        if (pair(ra, rb) === '2/NUTRITION_SURVEY_STALE' && revisions(a) === '2' && kept && origin === 'MISSING_UPDATE') ok += 1;
      }
      check('7.1', 'dos pestañas completan a la vez: una crea la revisión 2 (MISSING_UPDATE), la otra STALE; la revisión 1 intacta', ok === ROUNDS,
        `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
    }
    {
      const c = coach();
      const c2 = { uid: c.uid, sid: c.sid };
      let ok = 0;
      let completeFirst = 0;
      const seen = [];
      for (let round = 0; round < ROUNDS; round += 1) {
        const a = athleteV1(c);
        const [ra, rb] = await race(complete(a, a, 1), reeval(c2, 'REQUEST', a, { scopes: SCOPE_N, note: 'Actualiza tu evaluación' }));
        seen.push(`${ra}/${rb}`);
        const first = ra === '2' && rb === 'PENDING_ATHLETE' && revisions(a) === '2';
        const second = ra === 'NUTRITION_SURVEY_REASSESSMENT_OPEN' && rb === 'PENDING_ATHLETE' && revisions(a) === '1';
        if (clean(ra) && clean(rb) && (first || second) && open(a) === '1') { ok += 1; if (first) completeFirst += 1; }
      }
      check('7.2', 'completar frente a la reevaluación nutricional: sin interbloqueo; uno primero y el otro coherente; un solo canal abierto',
        ok === ROUNDS, `${ok}/${ROUNDS} (completar primero ${completeFirst}) · ${[...new Set(seen)].join(' ')}`);
    }
    {
      const c = coach();
      let ok = 0;
      let completeFirst = 0;
      const seen = [];
      for (let round = 0; round < ROUNDS; round += 1) {
        const a = athleteV1(c);
        const [ra, rb] = await race(complete(a, a, 1), goalRequest({ uid: c.uid, sid: c.sid }, a));
        seen.push(`${ra}/${rb}`);
        const first = ra === '2' && rb === 'PENDING_ATHLETE' && revisions(a) === '2';
        const second = ra === 'NUTRITION_SURVEY_GOAL_CHANGE_OPEN' && rb === 'PENDING_ATHLETE' && revisions(a) === '1';
        if (clean(ra) && clean(rb) && (first || second) && goals(a) === '1') { ok += 1; if (first) completeFirst += 1; }
      }
      check('7.3', 'completar frente al cambio de objetivo: sin interbloqueo; uno primero y el otro coherente; un solo canal abierto',
        ok === ROUNDS, `${ok}/${ROUNDS} (completar primero ${completeFirst}) · ${[...new Set(seen)].join(' ')}`);
    }
  } else {
    console.log('\n(7. EVAL.5 no aplicada: se omiten las carreras de «datos que faltan»)');
  }
  code = results.every((r) => r.ok) ? 0 : 1;
} catch (error) {
  console.error(`EVAL concurrencia: ${error.message}`);
  check('X', 'ejecución', false, error.message);
} finally {
  const left = cleanup();
  check('L', 'limpieza: 0 filas de prueba en public/private', left === '', left);
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nEVAL · concurrencia: ${passed}/${results.length} correctas.`);
  mkdirSync(resolve(REPO, '.lab/eval'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/eval/concurrency-result.json'), JSON.stringify({ at: new Date().toISOString(), rounds: ROUNDS, results }, null, 2));
  process.exit(results.every((r) => r.ok) && code === 0 ? 0 : 1);
}
