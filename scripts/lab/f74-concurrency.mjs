// F7.4 de diciembre · Concurrencia real de las insignias personalizadas (solo Docker local genesis-f7, con F7.4 aplicada).
//   GENESIS_LAB=genesis-f7 node scripts/lab/f74-concurrency.mjs
// Sesiones psql independientes con rol authenticated y la identidad del JWT (como el navegador; dos «dispositivos» = dos sesiones
// de Auth) compiten sobre lo mismo:
//   1. Tope de 24 con la transacción retenida: con 23 activas, A crea y retiene; B espera el bloqueo del coach y recibe
//      TEMPLATE_LIMIT. Quedan 24.
//   2. Carrera libre del tope (N rondas): crear frente a crear con 23 activas → exactamente una se crea.
//   3. Carrera libre restaurar frente a crear con 23 activas (N rondas) → exactamente una; nunca 25.
//   4. El bloqueo es por coach: otro Coach Élite crea a la vez sin esperar.
//   5. Misma plantilla, mismo atleta y mismo día con solicitudes distintas (A retiene): B espera y recibe ALREADY_AWARDED con la
//      entrega de A. Una fila.
//   6. Doble clic / reintento simultáneo (misma solicitud): AWARDED y ALREADY_AWARDED (sameRequest). Una fila.
//   7. Carrera libre de entregas (N rondas, solicitudes distintas): exactamente una AWARDED por ronda.
//   8. Edición con la misma revisión desde dos dispositivos: una UPDATED y la otra TEMPLATE_STALE.
//   9. «Vista» desde dos dispositivos del atleta: MARKED y ALREADY_SEEN; la fecha se fija una vez.
//  10. Las lecturas (vista del coach y vitrina) no esperan a una entrega en curso y la reflejan al confirmar.
// Los datos se confirman (las sesiones deben verlos) y se borran al final; el laboratorio vuelve a la misma huella de filas.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, assertLocalTarget, fail, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f7') fail('la concurrencia de F7.4 se ejecuta en el laboratorio genesis-f7 (GENESIS_LAB=genesis-f7).');
const ROUNDS = Number(process.env.F74_RACE_ROUNDS ?? 10);
const PSQL = ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 300) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';
const FOOTPRINT = `select md5(string_agg(t || '=' || n, ';' order by t)) from (
  select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where (s.nspname in ('public', 'private') or c.oid in ('auth.users'::regclass, 'auth.sessions'::regclass, 'auth.identities'::regclass))
    and c.relkind = 'r') x`;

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
    values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', 'f0-f74race-${tag}-${uid.slice(0, 6)}@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"${type}","full_name":"F74 race ${tag}"}', now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = '${uid}';
    commit;`.replace(/\n/g, ' '));
  return session(uid);
}
const asUser = (u) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: u.uid, role: 'authenticated', aal: 'aal1', session_id: u.sid })}', true);
set local role authenticated;`;

// Coach Élite con dos sesiones, 23 plantillas activas y un atleta activo y asignado (también con dos sesiones).
function setup(tag, { templates = 23 } = {}) {
  const c = user('COACH', `${tag}c`);
  c.second = session(c.uid);
  queryLocal(`update public.coaches_profile set b2b_plan = 'ELITE', full_name = 'Coach F74 ${tag}' where user_id = '${c.uid}';`);
  c.id = one(`select id from public.coaches_profile where user_id = '${c.uid}'`);
  if (templates > 0) {
    queryLocal(`insert into private.coach_badge_templates (coach_id, title, icon, accent)
      select '${c.id}', 'Base ' || g, 'MEDAL', 'GOLD' from generate_series(1, ${templates}) g;`.replace(/\n/g, ' '));
  }
  const a = user('ATHLETE', `${tag}a`);
  a.second = session(a.uid);
  queryLocal(`begin;
    update public.athletes_profile set coach_id = '${c.id}', b2c_plan = 'IGNICION', is_onboarded = true, legal_accepted = true,
      full_name = 'Atleta F74 ${tag}', gender = 'Masculino', age = 30, weight = 70, height = 175, goal = 'Recomposición'
    where user_id = '${a.uid}';
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    select id, coach_id, 'IGNICION', 'TRAINING', 8, 'WEEK', now() - interval '7 days', now() + interval '49 days', 'ACTIVE'
    from public.athletes_profile where user_id = '${a.uid}';
    commit;`.replace(/\n/g, ' '));
  a.id = one(`select id from public.athletes_profile where user_id = '${a.uid}'`);
  return { c, a };
}

const sqlText = (value) => JSON.stringify(value).replace(/'/g, "''");
const cb = (u, action, payload = {}) => `begin;
${asUser(u)}
select 'RESULT|' || public.genesis_coach_badges('${action}', '${sqlText(payload)}'::jsonb)::text;`;
const active = (c) => Number(one(`select count(*) from private.coach_badge_templates where coach_id = '${c.id}' and archived_at is null`));
const awardsOf = (a) => Number(one(`select count(*) from private.coach_badge_awards where athlete_id = '${a.id}'`));
const template = (c, title) => {
  const r = queryLocal(`select id, revision from private.coach_badge_templates where coach_id = '${c.id}' and title = '${title.replace(/'/g, "''")}'`)[0] ?? [];
  return { id: r[0], revision: Number(r[1]) };
};
const newTemplate = (c, title) => one(`insert into private.coach_badge_templates (coach_id, title, icon, accent)
  values ('${c.id}', '${title}', 'TROPHY', 'EMERALD') returning id`);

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
    const code = this.err.match(/GENESIS_[A-Z_0-9]+(:[A-Z_]+)?/);
    return code ? code[0] : `OTRO:${this.err.trim().split('\n').pop()}`;
  }
}
const parse = (outcome) => (outcome.startsWith('{') ? JSON.parse(outcome) : { error: outcome });
const label = (outcome) => {
  const j = parse(outcome);
  if (j.error) return j.error;
  return j.outcome + (j.outcome === 'ALREADY_AWARDED' ? (j.sameRequest ? ':same' : ':other') : '');
};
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
async function held(u, action, payload) {
  const s = new Session();
  const pid = await s.pid();
  s.write(cb(u, action, payload));
  for (let i = 0; i < 100 && !/RESULT\||ERROR/.test(s.out + s.err); i++) await sleep(50);
  return { s, pid };
}

function cleanup() {
  if (users.length === 0) return;
  const list = users.map((u) => `'${u}'`).join(',');
  queryLocal(`begin;
    delete from private.coach_badge_awards where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from private.coach_badge_templates where coach_id in (select id from public.coaches_profile where user_id in (${list}));
    delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (${list}));
    delete from public.athletes_profile where user_id in (${list});
    delete from public.coaches_profile where user_id in (${list});
    delete from public.users_master where id in (${list});
    delete from auth.users where id in (${list});
    commit;`.replace(/\n/g, ' '));
}

let before = null;
try {
  assertLocalTarget();
  if (one("select (to_regprocedure('public.genesis_coach_badges(text,jsonb)') is not null)::text") !== 'true') fail('F7.4 no está aplicada en genesis-f7.');
  if (one("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  before = one(FOOTPRINT);
  console.log(`F7.4 · concurrencia de las insignias personalizadas · Docker local ${F0_LAB.id} · ${ROUNDS} rondas`);

  console.log('\n▶ 1. Tope de 24 con la transacción retenida (dos dispositivos del mismo coach, 23 activas)');
  {
    const { c } = setup('t1');
    const { s: s1, pid: pidA } = await held(c, 'TEMPLATE_CREATE', { title: 'Nueva A', icon: 'STAR', accent: 'SKY' });
    check('1.1', 'A crea la 24.ª con la transacción abierta', label(s1.outcome()) === 'CREATED', s1.outcome().slice(0, 120));
    const s2 = new Session();
    const pidB = await s2.pid();
    s2.write(`${cb(c.second, 'TEMPLATE_CREATE', { title: 'Nueva B', icon: 'STAR', accent: 'SKY' })}\ncommit;`);
    check('1.2', 'B espera el bloqueo del coach que retiene A', (await waitBlocked(pidB, pidA)) === 'ok');
    await s1.end('commit;');
    await s2.end('');
    check('1.3', 'al confirmar A, B recibe TEMPLATE_LIMIT; quedan exactamente 24 activas', label(s2.outcome()) === 'GENESIS_BADGES_TEMPLATE_LIMIT' && active(c) === 24,
      `${s2.outcome().slice(0, 120)} · activas=${active(c)}`);
  }

  console.log(`\n▶ 2. Carrera libre del tope: crear frente a crear con 23 activas, ${ROUNDS} rondas`);
  {
    const { c } = setup('t2');
    let ok = 0;
    const seen = new Set();
    for (let round = 0; round < ROUNDS; round += 1) {
      const [ra, rb] = await race(cb(c, 'TEMPLATE_CREATE', { title: `R${round} A`, icon: 'FLAME', accent: 'ROSE' }),
        cb(c.second, 'TEMPLATE_CREATE', { title: `R${round} B`, icon: 'FLAME', accent: 'ROSE' }));
      const pair = [label(ra), label(rb)].sort().join('/');
      seen.add(pair);
      if (pair === 'CREATED/GENESIS_BADGES_TEMPLATE_LIMIT' && active(c) === 24) ok += 1;
      queryLocal(`update private.coach_badge_templates set archived_at = now() where coach_id = '${c.id}' and title like 'R${round} %' and archived_at is null;`);
    }
    check('2.1', 'en cada ronda exactamente una se crea y la otra recibe TEMPLATE_LIMIT; nunca 25 activas', ok === ROUNDS, `${ok}/${ROUNDS} · ${[...seen].join(' ')}`);
  }

  console.log(`\n▶ 3. Carrera libre: restaurar una archivada frente a crear, con 23 activas, ${ROUNDS} rondas`);
  {
    const { c } = setup('t3');
    let ok = 0;
    const seen = new Set();
    for (let round = 0; round < ROUNDS; round += 1) {
      const archivedId = one(`insert into private.coach_badge_templates (coach_id, title, icon, accent, archived_at)
        values ('${c.id}', 'Archivada ${round}', 'SHIELD', 'VIOLET', now()) returning id`);
      const [ra, rb] = await race(cb(c, 'TEMPLATE_RESTORE', { templateId: archivedId, revision: 1 }),
        cb(c.second, 'TEMPLATE_CREATE', { title: `Alta ${round}`, icon: 'SHIELD', accent: 'VIOLET' }));
      const pair = [label(ra), label(rb)].sort();
      seen.add(pair.join('/'));
      const wins = pair.filter((x) => x === 'RESTORED' || x === 'CREATED').length;
      if (wins === 1 && pair.includes('GENESIS_BADGES_TEMPLATE_LIMIT') && active(c) === 24) ok += 1;
      queryLocal(`update private.coach_badge_templates set archived_at = now() where coach_id = '${c.id}'
        and (title = 'Archivada ${round}' or title = 'Alta ${round}') and archived_at is null;`.replace(/\n/g, ' '));
    }
    check('3.1', 'en cada ronda exactamente una (restaurar o crear) y la otra TEMPLATE_LIMIT; nunca 25 activas', ok === ROUNDS, `${ok}/${ROUNDS} · ${[...seen].join(' ')}`);
  }

  console.log('\n▶ 4. El bloqueo del tope es por coach');
  {
    const { c: x } = setup('t4x');
    const { c: y } = setup('t4y');
    const { s: s1 } = await held(x, 'TEMPLATE_CREATE', { title: 'Del coach X', icon: 'STAR', accent: 'GOLD' });
    const started = Date.now();
    const [ry] = await race(cb(y, 'TEMPLATE_CREATE', { title: 'Del coach Y', icon: 'STAR', accent: 'GOLD' }), 'select 1;');
    const elapsed = Date.now() - started;
    await s1.end('commit;');
    check('4.1', 'mientras X retiene su alta, otro Coach Élite crea al momento (sin esperar)', label(ry) === 'CREATED' && elapsed < 5000 && label(s1.outcome()) === 'CREATED',
      `${label(ry)} en ${elapsed} ms`);
  }

  console.log('\n▶ 5. Misma plantilla, atleta y día con solicitudes distintas (A retiene la transacción)');
  {
    const { c, a } = setup('t5', { templates: 0 });
    const t = newTemplate(c, 'Constancia');
    const { s: s1, pid: pidA } = await held(c, 'AWARD', { templateId: t, athleteId: a.id, requestId: randomUUID(), note: 'Desde el móvil' });
    const first = parse(s1.outcome());
    check('5.1', 'A entrega con la transacción abierta', first.outcome === 'AWARDED', s1.outcome().slice(0, 120));
    const s2 = new Session();
    const pidB = await s2.pid();
    s2.write(`${cb(c.second, 'AWARD', { templateId: t, athleteId: a.id, requestId: randomUUID(), note: 'Desde el escritorio' })}\ncommit;`);
    check('5.2', 'B espera a que A confirme (misma clave diaria)', (await waitBlocked(pidB, pidA)) === 'ok');
    await s1.end('commit;');
    await s2.end('');
    const second = parse(s2.outcome());
    check('5.3', 'B recibe ALREADY_AWARDED (otra solicitud) con la entrega de A y su nota; una sola fila',
      second.outcome === 'ALREADY_AWARDED' && second.sameRequest === false && second.award?.id === first.award?.id
        && second.award?.note === 'Desde el móvil' && awardsOf(a) === 1, `${s2.outcome().slice(0, 160)} · filas=${awardsOf(a)}`);
  }

  console.log('\n▶ 6. Doble clic / reintento simultáneo con la misma solicitud');
  {
    const { c, a } = setup('t6', { templates: 0 });
    const t = newTemplate(c, 'Técnica');
    const req = randomUUID();
    const [ra, rb] = await race(cb(c, 'AWARD', { templateId: t, athleteId: a.id, requestId: req }), cb(c.second, 'AWARD', { templateId: t, athleteId: a.id, requestId: req }));
    check('6.1', 'una AWARDED y la otra ALREADY_AWARDED (misma solicitud); una sola fila',
      [label(ra), label(rb)].sort().join(' ') === 'ALREADY_AWARDED:same AWARDED' && parse(ra).award?.id === parse(rb).award?.id && awardsOf(a) === 1,
      `${label(ra)} ${label(rb)} · filas=${awardsOf(a)}`);
  }

  console.log(`\n▶ 7. Carrera libre de entregas con solicitudes distintas, ${ROUNDS} rondas`);
  {
    const { c, a } = setup('t7', { templates: 0 });
    let ok = 0;
    const seen = new Set();
    for (let round = 0; round < ROUNDS; round += 1) {
      const t = newTemplate(c, `Ronda ${round}`);
      const [ra, rb] = await race(cb(c, 'AWARD', { templateId: t, athleteId: a.id, requestId: randomUUID() }),
        cb(c.second, 'AWARD', { templateId: t, athleteId: a.id, requestId: randomUUID() }));
      const pair = [label(ra), label(rb)].sort().join('/');
      seen.add(pair);
      if (pair === 'ALREADY_AWARDED:other/AWARDED' && parse(ra).award?.id === parse(rb).award?.id
        && Number(one(`select count(*) from private.coach_badge_awards where template_id = '${t}'`)) === 1) ok += 1;
      queryLocal(`update private.coach_badge_templates set archived_at = now() where id = '${t}';`);
    }
    check('7.1', 'en cada ronda exactamente una AWARDED y la otra recibe la misma entrega; sin interbloqueos ni filas dobles', ok === ROUNDS,
      `${ok}/${ROUNDS} · ${[...seen].join(' ')}`);
  }

  console.log('\n▶ 8. Edición con la misma revisión desde dos dispositivos');
  {
    const { c } = setup('t8', { templates: 0 });
    const t = newTemplate(c, 'Compromiso');
    const [ra, rb] = await race(cb(c, 'TEMPLATE_UPDATE', { templateId: t, revision: 1, title: 'Compromiso total', icon: 'HEART_HANDSHAKE', accent: 'ROSE' }),
      cb(c.second, 'TEMPLATE_UPDATE', { templateId: t, revision: 1, title: 'Compromiso diario', icon: 'SUNRISE', accent: 'GOLD' }));
    const after = queryLocal(`select title, revision from private.coach_badge_templates where id = '${t}'`)[0];
    const winner = parse(label(ra) === 'UPDATED' ? ra : rb).template?.title;
    check('8.1', 'una UPDATED y la otra TEMPLATE_STALE; queda la versión ganadora con revisión 2',
      [label(ra), label(rb)].sort().join(' ') === 'GENESIS_BADGES_TEMPLATE_STALE UPDATED' && after[1] === '2' && after[0] === winner,
      `${label(ra)} ${label(rb)} · ${after.join('/')}`);
  }

  console.log('\n▶ 9. «Vista» desde dos dispositivos del atleta');
  {
    const { c, a } = setup('t9', { templates: 0 });
    const t = newTemplate(c, 'Primer mes');
    const award = parse(queryLocal(`${cb(c, 'AWARD', { templateId: t, athleteId: a.id, requestId: randomUUID() }).replace(/\n/g, ' ')} commit;`)
      .map((row) => row.join('|')).find((line) => line.startsWith('RESULT|')).slice(7)).award;
    const [ra, rb] = await race(cb(a, 'MARK_SEEN', { awardId: award.id }), cb(a.second, 'MARK_SEEN', { awardId: award.id }));
    const seenAt = one(`select seen_at from private.coach_badge_awards where id = '${award.id}'`);
    check('9.1', 'una MARKED y la otra ALREADY_SEEN con la misma fecha; la fecha se fija una vez',
      [label(ra), label(rb)].sort().join(' ') === 'ALREADY_SEEN MARKED' && parse(ra).award?.seenAt === parse(rb).award?.seenAt && seenAt !== '',
      `${label(ra)} ${label(rb)}`);
  }

  console.log('\n▶ 10. Las lecturas no esperan a una entrega en curso');
  {
    const { c, a } = setup('t10', { templates: 0 });
    const t = newTemplate(c, 'Madrugador');
    const { s: s1 } = await held(c, 'AWARD', { templateId: t, athleteId: a.id, requestId: randomUUID() });
    const started = Date.now();
    const [overview, mine] = await race(cb(c.second, 'COACH_OVERVIEW'), cb(a, 'MY_BADGES'));
    const elapsed = Date.now() - started;
    check('10.1', 'durante la entrega, la vista del coach y la vitrina responden al momento con el estado confirmado (0 entregas)',
      parse(overview).recent?.length === 0 && parse(mine).coach?.length === 0 && elapsed < 5000, `${elapsed} ms`);
    await s1.end('commit;');
    const [overview2, mine2] = await race(cb(c.second, 'COACH_OVERVIEW'), cb(a, 'MY_BADGES'));
    check('10.2', 'al confirmar, ambas la reflejan (1 reciente, 1 en la vitrina como «Nueva»)',
      parse(overview2).recent?.length === 1 && parse(mine2).coach?.length === 1 && parse(mine2).unseen === 1, `${overview2.slice(0, 80)} ${mine2.slice(0, 80)}`);
  }
} catch (error) {
  check('X', 'ejecución', false, error.message);
} finally {
  cleanup();
  const after = before ? one(FOOTPRINT) : null;
  check('Z', 'limpieza: misma huella de filas que antes (public, private y cuentas) y 0 cuentas f0-*',
    before !== null && after === before && one("select count(*) from auth.users where email like 'f0-%@example.test'") === '0', `${before} → ${after}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nF7.4 · concurrencia: ${results.length - failed}/${results.length} correctas.`);
  mkdirSync(resolve(REPO, '.lab/f7'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f7/f74-concurrency.json'), `${JSON.stringify({ at: new Date().toISOString(), rounds: ROUNDS, results }, null, 2)}\n`);
  process.exit(failed === 0 ? 0 : 1);
}
