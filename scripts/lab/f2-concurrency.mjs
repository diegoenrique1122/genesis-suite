// F2 · Concurrencia real de la propuesta automática (solo Docker local genesis-f2, con la migración de propuestas aplicada).
// Sesiones psql independientes, con rol authenticated y la identidad del JWT, compiten sobre la misma propuesta:
//   1. Intercalado determinista: A (atleta) completa la propuesta sin confirmar; B (coach) espera el bloqueo y, al confirmar A,
//      recibe la existente (created=false). Una sola versión.
//   2. Carrera libre repetida (N rondas): atleta y coach completan a la vez → exactamente una crea el borrador.
//   3. Dos PREPARE simultáneos sobre una revisión sin propuesta (anterior a F2) → una sola propuesta.
//   4. FULFILL frente a una nueva respuesta de encuesta del mismo atleta → sin interbloqueo; la propuesta antigua queda
//      SUPERSEDED (su borrador se conserva) y la nueva PENDING.
//   5. Guardado manual del coach frente a REGENERATE con la misma revisión del borrador → uno gana y el otro recibe
//      GENESIS_NUTRITION_STALE_REVISION; sin interbloqueo.
// Los datos se confirman (las sesiones deben verlos) y se borran al final; el laboratorio vuelve a 0 filas de prueba.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { F0_LAB, assertLocalTarget, fail, queryLocal } from './f0-lib.mjs';

if (!['genesis-f2', 'genesis-f3', 'genesis-f4'].includes(F0_LAB.id)) fail('la concurrencia de F2 se ejecuta en el laboratorio genesis-f2.');
const ROUNDS = Number(process.env.F2_RACE_ROUNDS ?? 10);
const PSQL = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';

// ---------- fixtures (confirmadas) ----------
const users = [];
function user(type, tag) {
  const uid = randomUUID();
  const sid = randomUUID();
  users.push(uid);
  queryLocal(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', 'f0-f2race-${tag}-${uid.slice(0, 6)}@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"${type}","full_name":"F2 race ${tag}"}', now(), now());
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
// Atleta con programa y una revisión de encuesta. withTrigger=false simula una revisión anterior a F2 (sin propuesta).
function athlete(c, { withTrigger = true } = {}) {
  const a = user('ATHLETE', 'a');
  queryLocal(`begin;
    update public.athletes_profile set coach_id = (select id from public.coaches_profile where user_id = '${c.uid}'), b2c_plan = 'ELITE',
      is_onboarded = true, legal_accepted = true, full_name = 'F2 race', gender = 'Masculino', age = 29, weight = 77, height = 181,
      goal = 'MUSCLE_GAIN' where user_id = '${a.uid}';
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    select id, coach_id, 'ELITE', 'BOTH', 4, 'WEEK', now() - interval '1 day', now() + interval '27 days', 'ACTIVE'
    from public.athletes_profile where user_id = '${a.uid}';
    insert into private.nutrition_survey_requests (athlete_id, revision, pending) select id, 1, false from public.athletes_profile where user_id = '${a.uid}';
    ${withTrigger ? '' : 'set local session_replication_role = replica;'}
    insert into private.nutrition_survey_answers (athlete_id, revision, answers)
    select id, 1, '{"goal":"Ganar","foods":"pollo, arroz","allergies":"Ninguna","avoid":"","schedule":"Tardes","meals":"3","activityLevel":"HIGH","trainingSessions":"5"}'::jsonb
    from public.athletes_profile where user_id = '${a.uid}';
    commit;`);
  a.id = one(`select id from public.athletes_profile where user_id = '${a.uid}'`);
  return a;
}
const job = (a) => {
  const [id, revision, state, version] = queryLocal(`select id, revision, state, coalesce(version_id::text, '') from private.nutrition_proposals
    where athlete_id = '${a.id}' order by survey_revision desc limit 1`)[0] ?? [];
  return { id, revision: Number(revision), state, version };
};
const versionsOf = (a) => Number(one(`select count(*) from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans n on n.id = v.plan_id where n.athlete_id = '${a.id}'`));

// Resultado del motor con las cifras del servidor (calculadas antes como postgres: la sesión authenticated no puede).
function payload(a, revision) {
  const t = JSON.parse(one(`select private.genesis_nutrition_engine_targets('${a.id}', ${revision})::text`));
  const meals = [];
  for (let d = 1; d <= 7; d += 1) for (let m = 1; m <= 3; m += 1) {
    meals.push({ week_day: d, day_type: 'EVERY_DAY', meal_number: m, title: `Día ${d} · comida ${m}`,
      items: [{ position: 1, food_name: 'Alimento', quantity: 100, quantity_unit: 'G' }] });
  }
  return {
    engine_status: 'READY',
    // Ajustes de la revisión: sin zona del plan, el coach confirma la zona de forma explícita (el atleta podría omitirlo).
    time_zone_confirmed: true,
    rationale: { engineVersion: 'genesis-architect-engine/2.0.0', rulesVersion: 'nutrition-rules/2026-12-v1', status: 'READY',
      source: { kind: 'NUTRITION_SURVEY', surveyRevision: revision }, inputs: {} },
    draft: { title: 'Carrera F2', time_zone: 'America/Bogota', starts_on: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      target_calories_kcal: t.calories, target_protein_g: t.protein, target_carbs_g: t.carbs, target_fat_g: t.fat, meals },
  };
}
const asUser = (u) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: u.uid, role: 'authenticated', aal: 'aal1', session_id: u.sid })}', true);
set local role authenticated;`;
const rpc = (u, action, a, j, rev, body) => `begin;
${asUser(u)}
select 'RESULT|' || coalesce(public.genesis_nutrition_proposal('${action}', '${a.id}'::uuid, ${j ? `'${j}'::uuid` : 'null'}, ${rev ?? 'null'},
  ${body ? `'${JSON.stringify(body).replace(/'/g, "''")}'::jsonb` : 'null'})->>'created', 'null');`;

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
    const code = this.err.match(/GENESIS_[A-Z_]+/);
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
  if (one("select (to_regprocedure('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)') is not null)::text") !== 'true') fail('la migración de propuestas no está aplicada en genesis-f2.');
  if (one("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  console.log(`F2 · concurrencia de la propuesta automática · Docker local ${F0_LAB.id}`);

  console.log('\n▶ 1. A (atleta) completa y no confirma; B (coach) completa la misma propuesta');
  {
    const c = coach();
    const a = athlete(c);
    const j = job(a);
    const s1 = new Session();
    const s2 = new Session();
    const [pidA, pidB] = await Promise.all([s1.pid(), s2.pid()]);
    s1.write(rpc(a, 'FULFILL', a, j.id, j.revision, payload(a, 1)));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    check('1.1', 'A crea el borrador (transacción abierta)', /RESULT\|true/.test(s1.out), s1.err.trim().split('\n').pop());
    s2.write(`${rpc(c, 'FULFILL', a, j.id, j.revision, payload(a, 1))}\ncommit;`);
    let blockers = '';
    for (let i = 0; i < 100; i++) {
      blockers = queryLocal(`select coalesce(wait_event_type, '') || '|' || array_to_string(pg_blocking_pids(${pidB}), ',') from pg_stat_activity where pid = ${pidB}`)[0]?.join('|') ?? '';
      if (blockers.startsWith('Lock|')) break;
      await sleep(50);
    }
    check('1.2', 'B espera el bloqueo que retiene A', blockers === `Lock|${pidA}`, `espera=${blockers}`);
    await s1.end('commit;');
    await s2.end('');
    check('1.3', 'al confirmar A, B recibe la propuesta existente (created=false)', s2.outcome() === 'false', s2.outcome());
    check('1.4', 'una sola versión creada y la propuesta READY', versionsOf(a) === 1 && job(a).state === 'READY', `versiones=${versionsOf(a)} estado=${job(a).state}`);
  }

  console.log(`\n▶ 2. Carrera libre: atleta y coach completan a la vez, ${ROUNDS} rondas`);
  {
    const c = coach();
    let ok = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const a = athlete(c);
      const j = job(a);
      const [ra, rb] = await race(rpc(a, 'FULFILL', a, j.id, j.revision, payload(a, 1)), rpc(c, 'FULFILL', a, j.id, j.revision, payload(a, 1)));
      seen.push(`${ra}/${rb}`);
      if ([ra, rb].sort().join('/') === 'false/true' && versionsOf(a) === 1) ok += 1;
    }
    check('2.1', 'en cada ronda exactamente una crea el borrador y la otra recibe el existente', ok === ROUNDS, `${ok}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
  }

  console.log('\n▶ 3. Dos PREPARE simultáneos sobre una revisión anterior a F2 (sin propuesta)');
  {
    const c = coach();
    const c2 = { uid: c.uid, sid: c.sid };
    const a = athlete(c, { withTrigger: false });
    const before = one(`select count(*) from private.nutrition_proposals where athlete_id = '${a.id}'`);
    const [ra, rb] = await race(rpc(c, 'PREPARE', a, null, null, null), rpc(c2, 'PREPARE', a, null, null, null));
    const after = one(`select count(*) from private.nutrition_proposals where athlete_id = '${a.id}'`);
    check('3.1', 'antes no había propuesta (no hay generación masiva para revisiones anteriores)', before === '0');
    check('3.2', 'exactamente un PREPARE la crea; el otro recibe la misma', [ra, rb].sort().join('/') === 'false/true' && after === '1', `${ra}/${rb} · propuestas=${after}`);
  }

  const answers = { goal: 'Ganar', foods: 'pollo, arroz', allergies: 'Ninguna', avoid: '', schedule: 'Tardes', meals: '4', activityLevel: 'HIGH', trainingSessions: '5' };
  const surveySave = (a) => `begin;
${asUser(a)}
select 'RESULT|' || (public.genesis_nutrition_survey(null, 'SAVE', 2, '${JSON.stringify(answers)}'::jsonb)->>'revision');`;

  console.log(`\n▶ 4. FULFILL frente a una nueva respuesta de encuesta del mismo atleta, ${ROUNDS} rondas`);
  {
    const c = coach();
    let clean = 0;
    let consistent = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const a = athlete(c);
      const j = job(a);
      queryLocal(`update private.nutrition_survey_requests set revision = 2, pending = true where athlete_id = '${a.id}';`);
      const [ra, rb] = await race(rpc(a, 'FULFILL', a, j.id, j.revision, payload(a, 1)), surveySave(a));
      seen.push(`${ra}/${rb}`);
      const states = one(`select string_agg(survey_revision || '=' || state, ',' order by survey_revision) from private.nutrition_proposals where athlete_id = '${a.id}'`);
      if (ra !== 'DEADLOCK' && rb === '2') clean += 1;
      // La revisión 1 nunca queda abierta: SUPERSEDED (con su borrador conservado si FULFILL ganó) y la 2 PENDING.
      if (states === '1=SUPERSEDED,2=PENDING' && versionsOf(a) === (ra === 'true' ? 1 : 0)) consistent += 1;
    }
    check('4.1', 'sin interbloqueo: en todas las rondas ambas operaciones terminan', clean === ROUNDS, `${clean}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
    check('4.2', 'estado final coherente: revisión 1 SUPERSEDED (borrador conservado si se creó) y revisión 2 PENDING', consistent === ROUNDS, `${consistent}/${ROUNDS}`);
    // Orden inverso, determinista: FULFILL retiene su transacción; la respuesta espera y después reemplaza la tarea.
    const a = athlete(c);
    const j = job(a);
    queryLocal(`update private.nutrition_survey_requests set revision = 2, pending = true where athlete_id = '${a.id}';`);
    const s1 = new Session();
    const s2 = new Session();
    const [pidA, pidB] = await Promise.all([s1.pid(), s2.pid()]);
    s1.write(rpc(a, 'FULFILL', a, j.id, j.revision, payload(a, 1)));
    for (let i = 0; i < 100 && !/RESULT\|/.test(s1.out); i++) await sleep(50);
    s2.write(`${surveySave(a)}\ncommit;`);
    let blockers = '';
    for (let i = 0; i < 100; i++) {
      blockers = queryLocal(`select coalesce(wait_event_type, '') || '|' || array_to_string(pg_blocking_pids(${pidB}), ',') from pg_stat_activity where pid = ${pidB}`)[0]?.join('|') ?? '';
      if (blockers.startsWith('Lock|')) break;
      await sleep(50);
    }
    await s1.end('commit;');
    await s2.end('');
    const states = one(`select string_agg(survey_revision || '=' || state, ',' order by survey_revision) from private.nutrition_proposals where athlete_id = '${a.id}'`);
    check('4.3', 'FULFILL primero: la respuesta espera, después reemplaza la tarea READY (SUPERSEDED) y su borrador se conserva',
      s1.outcome() === 'true' && blockers === `Lock|${pidA}` && s2.outcome() === '2' && states === '1=SUPERSEDED,2=PENDING' && versionsOf(a) === 1,
      `${s1.outcome()}/${s2.outcome()} espera=${blockers} ${states} versiones=${versionsOf(a)}`);
  }

  console.log(`\n▶ 6. Guardado de un borrador (función anterior a F2) frente a una nueva respuesta de encuesta, ${ROUNDS} rondas`);
  {
    const c = coach();
    let clean = 0;
    const seen = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const a = athlete(c);
      const program = one(`select id from public.athlete_programs where athlete_id = '${a.id}'`);
      queryLocal(`update private.nutrition_survey_requests set revision = 2, pending = true where athlete_id = '${a.id}';`);
      const draft = payload(a, 1).draft;
      const saveDraft = `begin;
${asUser(c)}
select 'RESULT|' || (public.genesis_save_nutrition_draft('${program}'::uuid, null, null, '${JSON.stringify(draft).replace(/'/g, "''")}'::jsonb)->>'status');`;
      const [ra, rb] = await race(saveDraft, surveySave(a));
      seen.push(`${ra}/${rb}`);
      if (ra === 'DRAFT' && rb === '2') clean += 1;
    }
    check('6.1', 'sin interbloqueo: el borrador se guarda y la encuesta se responde en todas las rondas', clean === ROUNDS, `${clean}/${ROUNDS} · ${[...new Set(seen)].join(' ')}`);
  }

  console.log('\n▶ 5. Guardado manual del coach frente a REGENERATE con la misma revisión del borrador');
  {
    const c = coach();
    const a = athlete(c);
    let j = job(a);
    queryLocal('select 1;');
    const s = new Session();
    await s.pid();
    s.write(`${rpc(a, 'FULFILL', a, j.id, j.revision, payload(a, 1))}\ncommit;`);
    await s.end('');
    j = job(a);
    const program = one(`select id from public.athlete_programs where athlete_id = '${a.id}'`);
    const rev = one(`select draft_revision from public.athlete_nutrition_plan_versions where id = '${j.version}'`);
    const p = payload(a, 1);
    const manual = { ...p.draft, meals: p.draft.meals.map((m) => (m.week_day === 2 ? { ...m, title: `${m.title} (manual)` } : m)) };
    const regen = { rationale: p.rationale, draft: { ...p.draft, meals: p.draft.meals.map((m) => (m.week_day === 3 ? { ...m, title: `${m.title} (regenerada)` } : m)) } };
    const saveSql = `begin;
${asUser(c)}
select 'RESULT|' || (public.genesis_save_nutrition_draft('${program}'::uuid, '${j.version}'::uuid, ${rev}, '${JSON.stringify(manual).replace(/'/g, "''")}'::jsonb)->>'status');`;
    const [ra, rb] = await race(saveSql, rpc(c, 'REGENERATE', a, j.id, Number(rev), regen));
    const outcomes = [ra, rb].sort().join('/');
    check('5.1', 'uno gana y el otro recibe GENESIS_NUTRITION_STALE_REVISION (nunca se pisan en silencio)',
      outcomes === 'DRAFT/GENESIS_NUTRITION_STALE_REVISION' || outcomes === 'GENESIS_NUTRITION_STALE_REVISION/false', `${ra}/${rb}`);
    check('5.2', 'sin interbloqueo', ra !== 'DEADLOCK' && rb !== 'DEADLOCK');
    check('5.3', 'la revisión del borrador avanzó exactamente una vez',
      one(`select draft_revision from public.athlete_nutrition_plan_versions where id = '${j.version}'`) === String(Number(rev) + 1));
  }
  code = results.every(Boolean) ? 0 : 1;
} catch (error) {
  console.error(`F2 concurrencia: ${error.message}`);
} finally {
  const left = cleanup();
  check('L', 'limpieza: 0 filas de prueba en public/private', left === '', left);
  console.log(`\nF2 · concurrencia: ${results.filter(Boolean).length}/${results.length} correctas.`);
  process.exit(results.every(Boolean) && code === 0 ? 0 : 1);
}
