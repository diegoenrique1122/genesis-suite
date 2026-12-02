// F3 · Concurrencia real de Disciplina «Hoy» (solo Docker local genesis-f3, con la migración de F3 aplicada).
// Sesiones psql independientes con rol authenticated y la identidad del JWT (como el navegador) compiten sobre el mismo día:
//   1. Misma comida, dos dispositivos con la misma revisión esperada: A escribe y retiene el bloqueo; B espera y, al confirmar
//      A, recibe GENESIS_DISCIPLINE_CONFLICT. Una sola declaración aplicada.
//   2. Misma petición (doble clic / reintento simultáneo, mismo request_id): una se aplica y la otra devuelve replayed=true;
//      un solo evento.
//   3. Ítems distintos a la vez (comida 1 y comida 2 con revisión 0): ambos se aplican, sin interbloqueo; revisión del día 2.
//   4. Petición retrasada: el reintento de una petición antigua llega después de un cambio más nuevo → replayed, no pisa.
//   5. Caminos antiguos (RPC retirado y UPDATE directo) frente a una escritura F3 en curso: rechazados al momento (F3.1).
//   6. Lecturas simultáneas del día abierto: el contexto previsto no se duplica.
//   7. Carrera libre repetida (N rondas) de dos dispositivos sobre la misma comida: exactamente uno gana cada vez.
// Los datos se confirman (las sesiones deben verlos) y se borran al final; el laboratorio vuelve a 0 filas de prueba.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { F0_LAB, assertLocalTarget, fail, queryLocal } from './f0-lib.mjs';

if (!['genesis-f3', 'genesis-f4'].includes(F0_LAB.id)) fail('la concurrencia de F3 se ejecuta en el laboratorio genesis-f3.');
const ROUNDS = Number(process.env.F3_RACE_ROUNDS ?? 10);
const TZ = 'America/Bogota';
const PSQL = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';

const users = [];
function user(type, tag) {
  const uid = randomUUID();
  const sid = randomUUID();
  users.push(uid);
  queryLocal(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', 'f0-f3race-${tag}-${uid.slice(0, 6)}@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"${type}","full_name":"F3 race ${tag}"}', now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = '${uid}';
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${sid}', '${uid}', now(), now(), 'aal1');
    commit;`);
  return { uid, sid };
}
const asUser = (u) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: u.uid, role: 'authenticated', aal: 'aal1', session_id: u.sid })}', true);
set local role authenticated;`;

// Coach Élite y atleta Élite con programa BOTH y una versión de 3 comidas seleccionada por el coach (ruta real).
function setup() {
  const c = user('COACH', 'c');
  queryLocal(`update public.coaches_profile set b2b_plan = 'ELITE' where user_id = '${c.uid}';`);
  const a = user('ATHLETE', 'a');
  queryLocal(`begin;
    update public.athletes_profile set coach_id = (select id from public.coaches_profile where user_id = '${c.uid}'), b2c_plan = 'ELITE',
      is_onboarded = true, legal_accepted = true, full_name = 'F3 race', gender = 'Masculino', age = 29, weight = 77, height = 181,
      goal = 'MUSCLE_GAIN' where user_id = '${a.uid}';
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    select id, coach_id, 'ELITE', 'BOTH', 4, 'WEEK', now() - interval '1 day', now() + interval '27 days', 'ACTIVE'
    from public.athletes_profile where user_id = '${a.uid}';
    insert into public.athlete_nutrition_plans (athlete_id, program_id)
    select p.athlete_id, p.id from public.athlete_programs p join public.athletes_profile ap on ap.id = p.athlete_id where ap.user_id = '${a.uid}';
    commit;`);
  a.id = one(`select id from public.athletes_profile where user_id = '${a.uid}'`);
  a.program = one(`select id from public.athlete_programs where athlete_id = '${a.id}'`);
  const plan = one(`select id from public.athlete_nutrition_plans where athlete_id = '${a.id}'`);
  a.version = one(`with v as (insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on,
      target_calories_kcal, target_protein_g, target_carbs_g, target_fat_g, authored_by)
    values ('${plan}', 1, 'F3 race', '${TZ}', (now() at time zone '${TZ}')::date - 1, 2100, 150, 230, 65, '${c.uid}') returning id) select id from v`);
  queryLocal(`begin;
    insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title)
    select '${a.version}', 0, 'EVERY_DAY', m, 'Comida ' || m from generate_series(1, 3) m;
    insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
    select id, 1, 'Alimento', 100, 'G' from public.athlete_nutrition_meals where version_id = '${a.version}';
    update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp() where id = '${a.version}';
    update public.athlete_nutrition_plan_versions set status = 'APPROVED', reviewed_by = '${c.uid}', reviewed_at = clock_timestamp(), review_note = 'F3 race' where id = '${a.version}';
    commit;`);
  const sel = queryLocal(`begin; ${asUser(c)} select public.genesis_select_nutrition_version('${a.program}'::uuid, '${a.version}'::uuid, 0)::text; commit;`);
  if (!sel.length) fail('no se pudo seleccionar la versión del fixture.');
  a.meals = queryLocal(`select id from public.athlete_nutrition_meals where version_id = '${a.version}' order by meal_number`).map((r) => r[0]);
  a.today = one(`select (now() at time zone '${TZ}')::date`);
  // Primera lectura del día abierto: captura lo previsto.
  queryLocal(`begin; ${asUser(a)} select public.genesis_discipline('READ', null, null, '{}'::jsonb)::text; commit;`);
  return { c, a };
}

const rpc = (u, action, date, body) => `begin;
${asUser(u)}
select 'RESULT|' || coalesce((public.genesis_discipline('${action}', null, '${date}'::date, '${JSON.stringify(body).replace(/'/g, "''")}'::jsonb) ->> 'replayed'), 'null');`;
const meal = (a, i, status, expected, requestId = randomUUID()) => rpc(a, 'DECLARE_MEAL', a.today, {
  request_id: requestId, expected_revision: expected, plan_version_id: a.version, meal_id: a.meals[i], status });
const record = (a) => JSON.parse(one(`select habits_data::text from public.daily_logs where user_id = '${a.uid}' and log_date = '${a.today}'`) || 'null');
const events = (a) => Number(one(`select count(*) from private.discipline_day_events where athlete_id = '${a.id}'`));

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

function cleanup() {
  if (users.length === 0) return '';
  const list = users.map((u) => `'${u}'`).join(',');
  queryLocal(`begin;
    delete from public.system_notifications where recipient_id in (${list});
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

let code = 1;
try {
  assertLocalTarget();
  if (one("select (to_regprocedure('public.genesis_discipline(text,uuid,date,jsonb)') is not null)::text") !== 'true') fail('F3 no está aplicada en genesis-f3.');
  if (one("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  console.log(`F3 · concurrencia de Disciplina «Hoy» · Docker local ${F0_LAB.id}`);

  console.log('\n▶ 1. Dos dispositivos, misma comida y misma revisión esperada');
  {
    const { a } = setup();
    const s1 = new Session();
    const s2 = new Session();
    const [pidA, pidB] = await Promise.all([s1.pid(), s2.pid()]);
    s1.write(meal(a, 0, 'REALIZADO', 0));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    check('1.1', 'A (móvil) declara REALIZADO con la transacción abierta', /RESULT\|false/.test(s1.out), s1.err.trim().split('\n').pop());
    s2.write(`${meal(a, 0, 'NO_REALIZADO', 0)}\ncommit;`);
    check('1.2', 'B (escritorio) espera el bloqueo del día que retiene A', (await waitBlocked(pidB, pidA)) === 'ok');
    await s1.end('commit;');
    await s2.end('');
    check('1.3', 'al confirmar A, B recibe conflicto (su edición es obsoleta y no pisa)', s2.outcome() === 'GENESIS_DISCIPLINE_CONFLICT', s2.outcome());
    const r = record(a);
    check('1.4', 'queda una sola declaración: la de A, revisión 1', r?.meals?.length === 1 && r.meals[0].status === 'REALIZADO' && r.meals[0].revision === 1 && events(a) === 1,
      JSON.stringify(r?.meals?.map((m) => [m.status, m.revision])));
  }

  console.log('\n▶ 2. Doble clic / reintento simultáneo con el mismo request_id');
  {
    const { a } = setup();
    const req = randomUUID();
    const [ra, rb] = await race(meal(a, 1, 'PARCIAL', 0, req), meal(a, 1, 'PARCIAL', 0, req));
    check('2.1', 'una petición se aplica y la otra se devuelve como repetición', [ra, rb].sort().join('/') === 'false/true', `${ra}/${rb}`);
    check('2.2', 'un solo evento y revisión del día 1', events(a) === 1 && record(a)?.revision === 1, `eventos=${events(a)} rev=${record(a)?.revision}`);
  }

  console.log('\n▶ 3. Ítems distintos a la vez (comida 1 y comida 2, revisión 0)');
  {
    const { a } = setup();
    const [ra, rb] = await race(meal(a, 0, 'REALIZADO', 0), meal(a, 1, 'NO_REALIZADO', 0));
    const r = record(a);
    check('3.1', 'ambos se aplican sin conflicto ni interbloqueo', ra === 'false' && rb === 'false', `${ra}/${rb}`);
    check('3.2', 'dos declaraciones con su identidad y revisión del día 2', r?.meals?.length === 2 && r.revision === 2 && events(a) === 2, `rev=${r?.revision}`);
  }

  console.log('\n▶ 4. Petición retrasada que llega después de un cambio más nuevo');
  {
    const { a } = setup();
    const old = randomUUID();
    queryLocal(meal(a, 2, 'REALIZADO', 0, old).replace(/\n/g, ' ') + ' commit;');
    queryLocal(meal(a, 2, 'NO_REALIZADO', 1).replace(/\n/g, ' ') + ' commit;');
    const late = queryLocal(meal(a, 2, 'REALIZADO', 0, old).replace(/\n/g, ' ') + ' commit;');
    const r = record(a);
    check('4.1', 'el reintento retrasado se reconoce como repetición y no sustituye el estado más reciente',
      late.some((row) => row[0] === 'RESULT' && row[1] === 'true') && r.meals[0].status === 'NO_REALIZADO' && r.meals[0].revision === 2 && events(a) === 2,
      `${JSON.stringify(late)} ${r.meals[0].status}`);
  }

  console.log('\n▶ 5. Caminos antiguos frente a una escritura F3 en curso (F3.1: retirados)');
  {
    const { a } = setup();
    const s1 = new Session();
    const s2 = new Session();
    const s3 = new Session();
    await Promise.all([s1.pid(), s2.pid(), s3.pid()]);
    s1.write(rpc(a, 'SAVE_HABITS', a.today, { request_id: randomUUID(), expected_revision: 0, water: '2' }));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    // Con la transacción F3 abierta, el RPC antiguo y un UPDATE directo responden al momento: no esperan el bloqueo del día ni
    // pueden sobrescribirlo después.
    s2.write(`begin;\n${asUser(a)}\nselect 'RESULT|' || (public.save_daily_discipline_checkin('${JSON.stringify({ time_zone: TZ, metrics: { water: '3', sleep: '7', steps: '1000' }, training: { completed: 'YES' }, meals: [{ meal_num: 1, status: 'YES' }] })}'::jsonb) is not null)::text;\ncommit;`);
    s3.write(`begin;\n${asUser(a)}\nupdate public.daily_logs set habits_data = '{"schema_version":4}' where user_id = '${a.uid}';\nselect 'RESULT|direct-ok';\ncommit;`);
    for (let i = 0; i < 100 && !(s2.err.includes('ERROR') && s3.err.includes('ERROR')); i++) await sleep(50);
    check('5.1', 'con F3 en curso, el RPC antiguo (retirado) y el UPDATE directo (sin permiso) se rechazan al momento, sin esperar el bloqueo',
      /GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED/.test(s2.err) && /permission denied for table daily_logs/.test(s3.err), `${s2.outcome()}/${s3.err.trim().split('\n').pop()}`);
    await s1.end('commit;');
    await s2.end('');
    await s3.end('');
    const r = record(a);
    check('5.2', 'al confirmar F3, el registro es el de F3 (revisión 1, agua 2), sin rastro de los caminos antiguos',
      r.schema_version === 5 && r.revision === 1 && Number(r.habits.water) === 2 && !r.legacy, JSON.stringify({ rev: r.revision, water: r.habits.water, legacy: Boolean(r.legacy) }));
  }

  console.log('\n▶ 6. Lecturas simultáneas del día abierto');
  {
    const { a } = setup();
    queryLocal(`delete from private.discipline_day_contexts where athlete_id = '${a.id}'`);
    const read = `begin;\n${asUser(a)}\nselect 'RESULT|' || (public.genesis_discipline('READ', null, null, '{}'::jsonb) ->> 'day_status');`;
    const [ra, rb] = await race(read, read);
    const n = Number(one(`select count(*) from private.discipline_day_contexts where athlete_id = '${a.id}'`));
    check('6.1', 'dos lecturas a la vez capturan UNA sola instantánea de lo previsto', ra === 'OPEN' && rb === 'OPEN' && n === 1, `${ra}/${rb} contextos=${n}`);
  }

  console.log(`\n▶ 7. Carrera libre: dos dispositivos sobre la misma comida, ${ROUNDS} rondas`);
  {
    let ok = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const { a } = setup();
      const [ra, rb] = await race(meal(a, 0, 'REALIZADO', 0), meal(a, 0, 'PARCIAL', 0));
      seen.push(`${ra}/${rb}`);
      const r = record(a);
      if ([ra, rb].sort().join('/') === 'GENESIS_DISCIPLINE_CONFLICT/false' && r.meals.length === 1 && events(a) === 1) ok += 1;
    }
    check('7.1', 'en cada ronda exactamente uno gana y el otro recibe conflicto; sin interbloqueos', ok === ROUNDS, `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
  }
  code = results.every(Boolean) ? 0 : 1;
} catch (error) {
  check('X', 'ejecución', false, error.message);
} finally {
  const left = cleanup();
  check('Z', 'limpieza: 0 filas de prueba en public/private (solo el catálogo de referencia)', left === '', left);
  console.log(`\nF3 · concurrencia: ${results.filter(Boolean).length}/${results.length} correctas.`);
  process.exit(results.every(Boolean) ? 0 : 1);
}
