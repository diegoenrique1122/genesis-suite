// Evidencia de concurrencia en la ÚLTIMA plaza (solo Docker local genesis-f0, con F0 aplicada).
// Sesiones psql reales e independientes compiten por la misma plaza. Escenarios:
//   1. Intercalado determinista: A activa y mantiene la transacción abierta; B espera el bloqueo de la fila del coach;
//      al confirmar A, B recibe GENESIS_COACH_ATHLETE_LIMIT_REACHED.
//   2. Carrera libre repetida (Ignición 4/5, dos activaciones simultáneas, N rondas): exactamente una gana.
//   3. Activación del coach frente a reasignación del Super Admin hacia el mismo coach (4/5): exactamente una gana.
//   4. Élite 148/149: dos activaciones simultáneas: exactamente una gana.
// Los datos se confirman (las sesiones deben verlos) y se borran al final; el laboratorio vuelve a 0 filas.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { F0_LAB, assertLocalTarget, fail, queryLocal } from './f0-lib.mjs';

const ROUNDS = Number(process.env.F0_RACE_ROUNDS ?? 10);
const PSQL = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${detail ? ` · ${detail}` : ''}`);
};

// ---------- fixtures (confirmadas) ----------
let seq = 0;
const users = [];
function userSql(type, tag) {
  const uid = randomUUID();
  const sid = randomUUID();
  users.push(uid);
  seq += 1;
  return {
    uid, sid,
    sql: `insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', 'f0-race-${tag}-${seq}@example.test', now(),
        '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"${type}","full_name":"F0 race ${tag}"}', now(), now());
      update public.users_master set account_status = 'ACTIVE' where id = '${uid}';
      insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${sid}', '${uid}', now(), now(), 'aal1');`,
  };
}
function coachSql(plan, tag) {
  const u = userSql('COACH', tag);
  u.sql += `\nupdate public.coaches_profile set b2b_plan = '${plan}' where user_id = '${u.uid}';`;
  return u;
}
function athleteSql(coach, plan, tag, seated) {
  const u = userSql('ATHLETE', tag);
  u.sql += `\nupdate public.athletes_profile set coach_id = (select id from public.coaches_profile where user_id = '${coach.uid}'),
      b2c_plan = '${plan}', is_onboarded = true, legal_accepted = true, full_name = 'F0 race', gender = 'Masculino',
      age = 30, weight = 70, height = 175, goal = 'Recomposición' where user_id = '${u.uid}';`;
  if (seated) {
    u.sql += `\ninsert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
      select ap.id, ap.coach_id, '${plan}', '${plan === 'IGNICION' ? 'TRAINING' : 'BOTH'}', 4, 'WEEK', now() - interval '1 day', now() + interval '27 days', 'ACTIVE'
      from public.athletes_profile ap where ap.user_id = '${u.uid}';`;
  }
  return u;
}
function commitFixtures(parts) {
  queryLocal(`begin;\n${parts.map((p) => p.sql).join('\n')}\ncommit;`);
  for (const p of parts) {
    const row = queryLocal(`select coalesce((select id::text from public.athletes_profile where user_id = '${p.uid}'), '')`)[0];
    p.athleteId = row?.[0] || null;
  }
}
function scenario(plan, seats, tag) {
  const coach = coachSql(plan, `${tag}-c`);
  const seated = Array.from({ length: seats }, (_, i) => athleteSql(coach, plan, `${tag}-s${i}`, true));
  const x = athleteSql(coach, plan, `${tag}-x`, false);
  const y = athleteSql(coach, plan, `${tag}-y`, false);
  commitFixtures([coach, ...seated, x, y]);
  return { coach, x, y };
}

// ---------- sesiones ----------
const focus = (plan) => (plan === 'IGNICION' ? 'TRAINING' : 'BOTH');
const asUser = (u) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: u.uid, role: 'authenticated', aal: 'aal1', session_id: u.sid })}', true);
set local role authenticated;`;
const activateSql = (coach, athleteId, plan) => `begin;
${asUser(coach)}
select 'RESULT|' || (public.genesis_coach_activate_athlete_program('${athleteId}'::uuid, '${plan}', '${focus(plan)}', 4, 'WEEK', null) ->> 'status');`;

class Session {
  constructor(label) {
    this.label = label;
    this.out = '';
    this.err = '';
    this.exited = false;
    this.proc = spawn('docker', PSQL, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stdout.on('data', (d) => { this.out += d; });
    this.proc.stderr.on('data', (d) => { this.err += d; });
    // Si psql termina antes de tiempo, escribir en su entrada no debe tumbar el proceso: se registra como resultado.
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
    if (/RESULT\|(ACTIVE|SCHEDULED)/.test(this.out)) return 'OK';
    if (/GENESIS_COACH_ATHLETE_LIMIT_REACHED/.test(this.err)) return 'LIMIT';
    return `OTRO:${(this.err || this.out).trim().split('\n').pop()}`;
  }
}
const seatsOf = (coach) => Number(queryLocal(`select count(distinct ap.id) from public.athletes_profile ap join public.athlete_programs pr on pr.athlete_id = ap.id
  where ap.coach_id = (select id from public.coaches_profile where user_id = '${coach.uid}') and pr.status in ('ACTIVE','SCHEDULED','PAUSED') and pr.ends_at > now()`)[0][0]);

async function race(sqlA, sqlB) {
  const a = new Session('A');
  const b = new Session('B');
  await Promise.all([a.pid(), b.pid()]);
  a.write(`${sqlA}\ncommit;`);
  b.write(`${sqlB}\ncommit;`);
  await Promise.all([a.end(''), b.end('')]);
  return [a.outcome(), b.outcome()];
}

function cleanup() {
  if (users.length === 0) return '';
  const list = users.map((u) => `'${u}'`).join(',');
  queryLocal(`begin;
    delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from public.athletes_profile where user_id in (${list});
    delete from public.coaches_profile where user_id in (${list});
    delete from public.users_master where id in (${list});
    delete from auth.users where id in (${list});
    commit;`);
  return queryLocal(`select coalesce(string_agg(format('%s=%s', t, n), ' '), '') from (
      select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r') x where n > 0`)[0]?.[0] ?? '';
}

let code = 1;
try {
  assertLocalTarget();
  if (queryLocal("select to_regprocedure('private.genesis_assert_coach_capacity(uuid,uuid)') is not null")[0][0] !== 't') fail('F0 no está aplicada en el laboratorio local.');
  if (queryLocal("select count(*) from auth.users where email like 'f0-%@example.test'")[0][0] !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  console.log(`F0 · concurrencia en la última plaza · Docker local ${F0_LAB.id}`);

  // 1. Intercalado determinista.
  console.log('\n▶ 1. A activa la 5.ª plaza y no confirma; B intenta la 6.ª');
  {
    const { coach, x, y } = scenario('IGNICION', 4, 'det');
    const a = new Session('A');
    const b = new Session('B');
    const [pidA, pidB] = await Promise.all([a.pid(), b.pid()]);
    a.write(activateSql(coach, x.athleteId, 'IGNICION'));
    for (let i = 0; i < 100 && !/RESULT\|/.test(a.out); i++) await sleep(50);
    check('1.1', 'A obtiene la 5.ª plaza (transacción abierta)', /RESULT\|ACTIVE/.test(a.out), /RESULT\|ACTIVE/.test(a.out) ? '' : a.err.trim().split('\n').slice(-2).join(' '));
    b.write(`${activateSql(coach, y.athleteId, 'IGNICION')}\ncommit;`);
    let blockers = '';
    for (let i = 0; i < 100; i++) {
      blockers = queryLocal(`select coalesce(wait_event_type, '') || '|' || array_to_string(pg_blocking_pids(${pidB}), ',') from pg_stat_activity where pid = ${pidB}`)[0]?.join('|') ?? '';
      if (blockers.startsWith('Lock|')) break;
      await sleep(50);
    }
    check('1.2', 'B queda esperando el bloqueo de la fila del coach que retiene A', blockers === `Lock|${pidA}`, `espera=${blockers}`);
    await a.end('commit;');
    await b.end('');
    check('1.3', 'al confirmar A, B recibe GENESIS_COACH_ATHLETE_LIMIT_REACHED', b.outcome() === 'LIMIT', b.outcome());
    check('1.4', 'plazas ocupadas al final: 5 de 5', seatsOf(coach) === 5, `ocupadas=${seatsOf(coach)}`);
  }

  // 2. Carrera libre repetida.
  console.log(`\n▶ 2. Carrera libre Ignición 4/5, ${ROUNDS} rondas de 2 activaciones simultáneas`);
  {
    let ok = 0;
    const seen = [];
    for (let r = 0; r < ROUNDS; r++) {
      const { coach, x, y } = scenario('IGNICION', 4, `r${r}`);
      const out = await race(activateSql(coach, x.athleteId, 'IGNICION'), activateSql(coach, y.athleteId, 'IGNICION'));
      const exactlyOne = out.filter((o) => o === 'OK').length === 1 && out.filter((o) => o === 'LIMIT').length === 1;
      if (exactlyOne && seatsOf(coach) === 5) ok += 1;
      seen.push(out.join('/'));
    }
    check('2.1', `en cada ronda gana exactamente una y quedan 5/5 (${ok}/${ROUNDS})`, ok === ROUNDS, [...new Set(seen)].join(' ; '));
  }

  // 3. Activación frente a reasignación hacia el mismo coach.
  console.log('\n▶ 3. Activación del coach (4/5) frente a reasignación del Super Admin hacia ese coach');
  {
    const { coach, x } = scenario('IGNICION', 4, 'mix');
    const other = coachSql('ELITE', 'mix-o');
    const moved = athleteSql(other, 'IGNICION', 'mix-m', true);
    const admin = userSql('COACH', 'mix-sa');
    commitFixtures([other, moved, admin]);
    queryLocal(`update public.users_master set role = 'SUPER_ADMIN' where id = '${admin.uid}'`);
    const reassignSql = `begin;
${asUser(admin)}
with u as (update public.athletes_profile set coach_id = (select id from public.coaches_profile where user_id = '${coach.uid}') where id = '${moved.athleteId}' returning 1)
select 'RESULT|ACTIVE' from u;`;
    const out = await race(activateSql(coach, x.athleteId, 'IGNICION'), reassignSql);
    check('3.1', 'exactamente una de las dos operaciones obtiene la plaza', out.filter((o) => o === 'OK').length === 1 && out.filter((o) => o === 'LIMIT').length === 1, out.join('/'));
    check('3.2', 'el coach queda en 5/5', seatsOf(coach) === 5, `ocupadas=${seatsOf(coach)}`);
  }

  // 4. Élite en la plaza 149.
  console.log('\n▶ 4. Élite 148/149, dos activaciones simultáneas');
  {
    const { coach, x, y } = scenario('ELITE', 148, 'eli');
    const out = await race(activateSql(coach, x.athleteId, 'ELITE'), activateSql(coach, y.athleteId, 'ELITE'));
    check('4.1', 'exactamente una gana la plaza 149', out.filter((o) => o === 'OK').length === 1 && out.filter((o) => o === 'LIMIT').length === 1, out.join('/'));
    check('4.2', 'el coach Élite queda en 149/149', seatsOf(coach) === 149, `ocupadas=${seatsOf(coach)}`);
  }

  const passed = results.filter(Boolean).length;
  console.log(`\nF0 · concurrencia: ${passed}/${results.length} correctas.`);
  code = passed === results.length ? 0 : 1;
} catch (error) {
  console.error(`F0 · concurrencia: ${error.message}`);
} finally {
  try {
    const left = cleanup();
    console.log(left === '' ? 'F0 · limpieza: laboratorio local de nuevo en 0 filas (public/private).' : `F0 · RESIDUOS tras limpiar: ${left}`);
    if (left !== '') code = 1;
  } catch (error) {
    console.error(`F0 · la limpieza falló: ${error.message}`);
    code = 1;
  }
  process.exit(code);
}
