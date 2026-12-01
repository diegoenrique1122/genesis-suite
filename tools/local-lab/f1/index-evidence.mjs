// F1 · Bloque C: evidencia de índices con datos SINTÉTICOS en Docker (genesis-f1). Nunca copia datos de producción.
//   GENESIS_LAB=genesis-f1 node tools/local-lab/f1/index-evidence.mjs [--keep-data] [--out docs/audits/f1-index-evidence.json]
// Para cada índice candidato: consulta real de la app (con RLS y el rol authenticated), ANALYZE de los datos,
// EXPLAIN (ANALYZE, BUFFERS) antes y después (2 calentamientos + 7 medidas, mediana), tamaño del índice y coste de escritura
// (inserciones en una transacción revertida, con y sin el índice). Cada índice se crea y se retira aquí: la decisión de
// conservarlo se toma con estas cifras y se instala con su propia migración. No se usa enable_seqscan=off.
// Al terminar borra todos los datos sintéticos (salvo --keep-data) y comprueba que no queda ninguno.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from '../../../scripts/lab/lib.mjs';
import { F0_LAB, REPO, assertLocalTarget, psqlLocal, queryLocal } from '../../../scripts/lab/f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f1') throw new Error('solo en el laboratorio genesis-f1 (GENESIS_LAB=genesis-f1).');
const args = process.argv.slice(2);
const keepData = args.includes('--keep-data');
const OUT = resolve(REPO, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'docs/audits/f1-index-evidence-2026-12-01.json');
const RUNS = 7;
const WARMUP = 2;

const sql = (text) => {
  const r = psqlLocal(text, { single: false, tuples: true });
  if (r.status !== 0) throw new Error(redact(r.stderr).split('\n').filter((l) => /ERROR|DETAIL|CONTEXT/.test(l)).join(' ').slice(0, 800));
  return r;
};
const value = (text) => queryLocal(text)[0]?.[0] ?? '';
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

// ------------------------------------------------------------------------------------------------ datos sintéticos
const PREFIX = 'f1idx-';
const argNumber = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
// Escala por defecto: 40 coaches Élite y 3000 atletas. --notifications-per-athlete permite medir a menor volumen.
const SCALE = { coaches: 40, athletes: 3000, wall: 30000, room: 6000, privatePerAthlete: 50, notificationsPerAthlete: argNumber('--notifications-per-athlete', 100), adminNotifications: 1000 };
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;

function seed() {
  if (value(`select count(*) from auth.users where email like '${PREFIX}%'`) !== '0') throw new Error('ya hay datos sintéticos f1idx-*: se ejecuta con el laboratorio limpio.');
  const started = Date.now();
  sql(`begin;
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', '${PREFIX}coach-' || g || '@example.test', now(),
         '{"provider":"email","providers":["email"]}', jsonb_build_object('genesis_registration_type', 'COACH', 'full_name', 'F1 idx coach ' || g), now(), now()
  from generate_series(1, ${SCALE.coaches}) g;
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', '${PREFIX}athlete-' || g || '@example.test', now(),
         '{"provider":"email","providers":["email"]}', jsonb_build_object('genesis_registration_type', 'ATHLETE', 'full_name', 'F1 idx atleta ' || g), now(), now()
  from generate_series(1, ${SCALE.athletes}) g;
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', '${PREFIX}admin@example.test', now(),
         '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"F1 idx admin"}', now(), now());
  update public.users_master set account_status = 'ACTIVE' where id in (select id from auth.users where email like '${PREFIX}%');
  update public.users_master set role = 'SUPER_ADMIN' where id = (select id from auth.users where email = '${PREFIX}admin@example.test');
  update public.coaches_profile set b2b_plan = 'ELITE' where user_id in (select id from auth.users where email like '${PREFIX}coach-%');
  with a as (select ap.id, row_number() over (order by u.email) rn from public.athletes_profile ap join auth.users u on u.id = ap.user_id where u.email like '${PREFIX}athlete-%'),
       c as (select cp.id, row_number() over (order by u.email) rn from public.coaches_profile cp join auth.users u on u.id = cp.user_id where u.email like '${PREFIX}coach-%')
  update public.athletes_profile ap set coach_id = c.id, b2c_plan = 'ELITE' from a join c on c.rn = ((a.rn - 1) % ${SCALE.coaches}) + 1 where ap.id = a.id;
  insert into auth.sessions (id, user_id, created_at, updated_at, aal)
  select gen_random_uuid(), id, now(), now(), 'aal1' from auth.users where email in ('${PREFIX}admin@example.test', '${PREFIX}coach-1@example.test', '${PREFIX}athlete-1@example.test');
  commit;`);

  // Volumen: las tablas medidas se cargan sin disparadores (difusión de chat, avisos, colas push y capacidad), solo en Docker.
  sql(`begin;
  set local session_replication_role = replica;
  create temp table f1_athletes as
    select ap.id as athlete_id, ap.user_id as athlete_user, ap.coach_id, cp.user_id as coach_user, row_number() over (order by ap.id) rn
    from public.athletes_profile ap join public.coaches_profile cp on cp.id = ap.coach_id join auth.users u on u.id = ap.user_id
    where u.email like '${PREFIX}athlete-%';
  -- Programas: uno vencido y uno vigente por atleta (created_by = el coach que lo creó).
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status, created_by, created_at)
  select athlete_id, coach_id, 'ELITE', 'BOTH', 12, 'WEEK', now() - interval '200 days', now() - interval '116 days', 'EXPIRED', coach_user, now() - interval '200 days' from f1_athletes
  union all
  select athlete_id, coach_id, 'ELITE', 'BOTH', 12, 'WEEK', now() - interval '20 days', now() + interval '64 days', 'ACTIVE', coach_user, now() - interval '20 days' from f1_athletes;
  -- Cambios de objetivo históricos (uno por cada dos atletas).
  insert into private.athlete_goal_changes (athlete_id, coach_id, status, revision, before_profile, answers, request_note, review_note, requested_at, reviewed_at)
  select athlete_id, coach_id, 'APPROVED', 3, '{"goal":"Recomposición"}'::jsonb, '{"goal":"MAINTENANCE"}'::jsonb, 'Aclarar', 'Aprobado', now() - interval '60 days', now() - interval '55 days'
  from f1_athletes where rn % 2 = 0;
  -- Chat: muro global, sala de coaches y conversaciones privadas coach ↔ atleta, repartidas en 180 días.
  insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message, created_at)
  select a.athlete_user, 'F1 idx', 'ATHLETE', 'GLOBAL_WALL', null, 'Mensaje sintético ' || g, now() - (g || ' minutes')::interval * 8
  from generate_series(1, ${SCALE.wall}) g join f1_athletes a on a.rn = (g % ${SCALE.athletes}) + 1;
  insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message, created_at)
  select a.coach_user, 'F1 idx', 'COACH', 'COACHES_ROOM', null, 'Mensaje de sala ' || g, now() - (g || ' minutes')::interval * 40
  from generate_series(1, ${SCALE.room}) g join f1_athletes a on a.rn = (g % ${SCALE.athletes}) + 1;
  insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message, created_at)
  select case when g % 2 = 0 then a.coach_user else a.athlete_user end, 'F1 idx', case when g % 2 = 0 then 'COACH' else 'ATHLETE' end, 'PRIVATE',
         case when g % 2 = 0 then a.athlete_user else a.coach_user end, 'Privado ' || g, now() - ((a.rn * 7 + g * 90) || ' minutes')::interval
  from f1_athletes a cross join generate_series(1, ${SCALE.privatePerAthlete}) g;
  -- Avisos: 100 por atleta, 1000 para el Super Admin y uno por cada mensaje privado para el coach (como hace el producto).
  insert into public.system_notifications (recipient_role, recipient_id, title, message, type, read, created_at)
  select 'ATHLETE', a.athlete_user, 'Aviso', 'Aviso sintético', 'INFO', g % 3 <> 0, now() - ((g * 37 + a.rn) || ' minutes')::interval
  from f1_athletes a cross join generate_series(1, ${SCALE.notificationsPerAthlete}) g;
  insert into public.system_notifications (recipient_role, recipient_id, title, message, type, read, created_at)
  select 'SUPER_ADMIN', (select id from auth.users where email = '${PREFIX}admin@example.test'), 'Actividad', 'Aviso sintético', 'INFO', true, now() - (g || ' minutes')::interval * 180
  from generate_series(1, ${SCALE.adminNotifications}) g;
  commit;`);
  sql('analyze public.athletes_profile; analyze public.coaches_profile; analyze public.users_master; analyze public.athlete_programs; analyze private.athlete_goal_changes; analyze public.chat_messages; analyze public.system_notifications;');
  const counts = Object.fromEntries(queryLocal(`select 'athlete_programs', count(*) from public.athlete_programs union all select 'athlete_goal_changes', count(*) from private.athlete_goal_changes
    union all select 'chat_messages', count(*) from public.chat_messages union all select 'system_notifications', count(*) from public.system_notifications
    union all select 'users_master', count(*) from public.users_master`).map(([k, v]) => [k, Number(v)]));
  return { seconds: Math.round((Date.now() - started) / 1000), counts };
}

const ids = () => Object.fromEntries(queryLocal(`select 'admin', u.id, (select s.id from auth.sessions s where s.user_id = u.id limit 1) from auth.users u where u.email = '${PREFIX}admin@example.test'
  union all select 'coach', u.id, (select s.id from auth.sessions s where s.user_id = u.id limit 1) from auth.users u where u.email = '${PREFIX}coach-1@example.test'
  union all select 'athlete', u.id, (select s.id from auth.sessions s where s.user_id = u.id limit 1) from auth.users u where u.email = '${PREFIX}athlete-1@example.test'
  union all select 'writerAthlete', u.id, null from auth.users u where u.email = '${PREFIX}athlete-2@example.test'
  union all select 'writerCoach', u.id, null from auth.users u where u.email = '${PREFIX}coach-2@example.test'`)
  .map(([k, id, session]) => [k, { id, session }]));

// ------------------------------------------------------------------------------------------------ medición
function walk(node, acc = { nodes: [], hit: 0, read: 0 }) {
  acc.nodes.push(`${node['Node Type']}${node['Index Name'] ? `(${node['Index Name']})` : ''}${node['Relation Name'] && !node['Index Name'] ? `(${node['Relation Name']})` : ''}`);
  for (const child of node.Plans ?? []) walk(child, acc);
  return acc;
}

function explainOnce(query, who) {
  const claims = who ? `select set_config('request.jwt.claims', '${JSON.stringify({ sub: who.id, role: 'authenticated', aal: 'aal1', session_id: who.session })}', true);
  select set_config('request.jwt.claim.sub', '${who.id}', true); set local role authenticated;` : '';
  const r = sql(`begin; ${claims} explain (analyze, buffers, format json) ${query}; rollback;`);
  const text = r.stdout.trim().split('\n').filter((l) => !/^(BEGIN|ROLLBACK|SET|set_config|\s*$)/.test(l) && !/^[0-9a-f-]{36}$/.test(l.trim()) && !l.trim().startsWith('{"sub"')).join('\n');
  const start = text.indexOf('[');
  const plan = JSON.parse(text.slice(start))[0];
  const top = plan.Plan;
  const tree = walk(top);
  return {
    ms: plan['Execution Time'],
    planningMs: plan['Planning Time'],
    rows: top['Actual Rows'],
    sharedHit: top['Shared Hit Blocks'] ?? 0,
    sharedRead: top['Shared Read Blocks'] ?? 0,
    plan: tree.nodes.join(' > '),
  };
}

function measure(query, who) {
  for (let i = 0; i < WARMUP; i += 1) explainOnce(query, who);
  const runs = Array.from({ length: RUNS }, () => explainOnce(query, who));
  return {
    medianMs: round(median(runs.map((r) => r.ms))),
    minMs: round(Math.min(...runs.map((r) => r.ms))),
    maxMs: round(Math.max(...runs.map((r) => r.ms))),
    rows: runs[0].rows,
    sharedHitBlocks: runs[0].sharedHit,
    sharedReadBlocks: runs[0].sharedRead,
    plan: runs[0].plan,
    planStable: runs.every((r) => r.plan === runs[0].plan),
  };
}

// Coste de escritura: N inserciones en una transacción revertida (sin disparadores para aislar el mantenimiento de índices).
function writeCost(insertSql) {
  const once = () => {
    const r = sql(`begin; set local session_replication_role = replica;
      do $w$ declare t0 timestamptz := clock_timestamp(); begin ${insertSql}; raise notice 'F1_WRITE_MS %', extract(epoch from clock_timestamp() - t0) * 1000; end $w$;
      rollback;`);
    return Number(/F1_WRITE_MS ([\d.]+)/.exec(r.stderr)?.[1]);
  };
  once();
  return round(median([once(), once(), once(), once(), once()]), 1);
}

const vacuum = (table) => { const r = psqlLocal(`vacuum analyze ${table};`, { single: false, tuples: true }); if (r.status !== 0) throw new Error(redact(r.stderr).slice(0, 300)); };
const indexSize = (name) => Number(value(`select coalesce(pg_relation_size(to_regclass('${name}')), 0)`));

// ------------------------------------------------------------------------------------------------ candidatos
const CANDIDATES = (u) => [
  {
    id: 'IDX-1',
    table: 'public.chat_messages',
    index: 'public.chat_messages_channel_created_idx',
    create: 'create index chat_messages_channel_created_idx on public.chat_messages (channel_type, created_at)',
    reason: 'Chat.jsx: muro global y sala de coaches filtran channel_type y ordenan por created_at (sin límite). Ningún índice contiene channel_type.',
    queries: [
      { id: 'muro-global (coach Élite)', who: u.coach, sql: "select * from public.chat_messages where channel_type = 'GLOBAL_WALL' order by created_at asc" },
      { id: 'sala-coaches (coach Élite)', who: u.coach, sql: "select * from public.chat_messages where channel_type = 'COACHES_ROOM' order by created_at asc" },
    ],
    write: `insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message)
      select '${u.writerAthlete.id}', 'F1 idx w', 'ATHLETE', 'GLOBAL_WALL', null, 'w' || g from generate_series(1, 5000) g`,
  },
  {
    id: 'IDX-2',
    table: 'public.chat_messages',
    index: 'public.chat_messages_private_pair_idx',
    create: "create index chat_messages_private_pair_idx on public.chat_messages (sender_id, recipient_id, created_at) where channel_type = 'PRIVATE'",
    reason: 'Chat.jsx: conversación privada = (emisor, receptor) OR (receptor, emisor), orden por created_at. Hoy combina los índices sueltos de sender_id y recipient_id.',
    queries: [
      { id: 'privado coach ↔ atleta (coach)', who: u.coach, sql: `select * from public.chat_messages where channel_type = 'PRIVATE' and ((sender_id = '${u.coach.id}' and recipient_id = '${u.athlete.id}') or (sender_id = '${u.athlete.id}' and recipient_id = '${u.coach.id}')) order by created_at asc` },
    ],
    write: `insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message)
      select '${u.writerCoach.id}', 'F1 idx w', 'COACH', 'PRIVATE', '${u.writerAthlete.id}', 'w' || g from generate_series(1, 5000) g`,
  },
  {
    id: 'IDX-3',
    table: 'public.system_notifications',
    index: 'public.system_notifications_created_idx',
    create: 'create index system_notifications_created_idx on public.system_notifications (created_at desc)',
    reason: 'NotificationCenter: actividad del sistema del Super Admin = recipient_id <> yo, created_at desc, límite 12. Ningún índice ordena solo por fecha.',
    queries: [
      { id: 'actividad del sistema (Super Admin)', who: u.admin, sql: `select id, recipient_role, recipient_id, title, message, type, resource_type, resource_id, read, created_at from public.system_notifications where recipient_id <> '${u.admin.id}' order by created_at desc limit 12` },
      { id: 'bandeja propia (atleta) — control', who: u.athlete, sql: `select id, title, read, created_at from public.system_notifications where recipient_id = '${u.athlete.id}' order by created_at desc limit 30` },
    ],
    write: `insert into public.system_notifications (recipient_role, recipient_id, title, message, type)
      select 'ATHLETE', '${u.writerAthlete.id}', 'w', 'w', 'INFO' from generate_series(1, 5000) g`,
  },
  {
    id: 'IDX-4',
    table: 'public.athlete_programs',
    index: 'public.athlete_programs_created_by_idx',
    create: 'create index athlete_programs_created_by_idx on public.athlete_programs (created_by)',
    reason: 'Clave foránea sin índice: borrar una cuenta (users_master) ejecuta SET NULL sobre athlete_programs.created_by.',
    queries: [
      { id: 'SET NULL al borrar una cuenta (local, revertido)', who: null, sql: `update public.athlete_programs set created_by = null where created_by = '${u.coach.id}'` },
    ],
    write: null,
  },
  {
    id: 'IDX-5',
    table: 'private.athlete_goal_changes',
    index: 'private.athlete_goal_changes_coach_idx',
    create: 'create index athlete_goal_changes_coach_idx on private.athlete_goal_changes (coach_id)',
    reason: 'Clave foránea sin índice: borrar un coach ejecuta SET NULL sobre athlete_goal_changes.coach_id.',
    queries: [
      { id: 'SET NULL al borrar un coach (local, revertido)', who: null, sql: `update private.athlete_goal_changes set coach_id = null where coach_id = (select id from public.coaches_profile where user_id = '${u.coach.id}')` },
    ],
    write: null,
  },
];

function cleanup() {
  sql(`begin;
    set local session_replication_role = replica;
    delete from public.chat_messages where sender_name like 'F1 idx%';
    delete from public.system_notifications where recipient_id in (select id from auth.users where email like '${PREFIX}%');
    delete from private.athlete_goal_changes where athlete_id in (select ap.id from public.athletes_profile ap join auth.users u on u.id = ap.user_id where u.email like '${PREFIX}%');
    delete from public.athlete_programs where athlete_id in (select ap.id from public.athletes_profile ap join auth.users u on u.id = ap.user_id where u.email like '${PREFIX}%');
    delete from auth.sessions where user_id in (select id from auth.users where email like '${PREFIX}%');
    delete from public.athletes_profile where user_id in (select id from auth.users where email like '${PREFIX}%');
    delete from public.coaches_profile where user_id in (select id from auth.users where email like '${PREFIX}%');
    delete from public.users_master where id in (select id from auth.users where email like '${PREFIX}%');
    delete from auth.users where email like '${PREFIX}%';
    commit;`);
  const left = value(`select coalesce(string_agg(format('%s=%s', t, n), ' '), '') from (
      select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r') x where n > 0`);
  return left;
}

assertLocalTarget();
if (args.includes('--cleanup-only')) { const left = cleanup(); console.log(`Limpieza: ${left ? `quedan filas: ${left}` : '0 filas en public/private'}`); process.exit(left ? 1 : 0); }
const report = { at: new Date().toISOString(), lab: F0_LAB.id, postgres: value('select version()'), method: {
  runs: RUNS, warmup: WARMUP, statistic: 'mediana', explain: 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)', rls: 'rol authenticated con JWT de un usuario sintético',
  writeCost: 'mediana de 5 lotes de 5000 inserciones en transacción revertida, sin disparadores, con usuarios dedicados y VACUUM ANALYZE entre fases', seqscanForced: false,
  order: 'VACUUM ANALYZE → consultas sin índice → crear índice + ANALYZE → consultas con índice → escritura con índice → retirar índice + VACUUM → escritura sin índice → VACUUM',
}, scale: SCALE, candidates: [] };
let cleaned = false;
try {
  const before = queryLocal("select indexname from pg_indexes where indexname in ('chat_messages_channel_created_idx','chat_messages_private_pair_idx','system_notifications_created_idx','athlete_programs_created_by_idx','athlete_goal_changes_coach_idx')");
  if (before.length) throw new Error(`ya existen índices candidatos: ${before.flat().join(', ')}`);
  report.seed = seed();
  console.log(`Datos sintéticos: ${JSON.stringify(report.seed.counts)} (${report.seed.seconds} s)`);
  const users = ids();
  for (const c of CANDIDATES(users).filter((x) => !ONLY || ONLY.includes(x.id))) {
    const entry = { id: c.id, table: c.table, index: c.index, definition: c.create, reason: c.reason, queries: [] };
    // Sin tuplas muertas de fases anteriores: VACUUM ANALYZE antes de cada fase de medida.
    vacuum(c.table);
    const baseline = c.queries.map((q) => ({ id: q.id, before: measure(q.sql, q.who) }));
    sql(`${c.create}; analyze ${c.table};`);
    entry.sizeBytes = indexSize(c.index);
    baseline.forEach((b, i) => { b.after = measure(c.queries[i].sql, c.queries[i].who); });
    // La escritura se mide al final, con usuarios dedicados, y se limpia con VACUUM: no contamina las consultas.
    const writeAfter = c.write ? writeCost(c.write) : null;
    sql(`drop index ${c.index};`);
    vacuum(c.table);
    const writeBefore = c.write ? writeCost(c.write) : null;
    vacuum(c.table);
    entry.queries = baseline.map((b) => ({ ...b, speedup: round(b.before.medianMs / Math.max(b.after.medianMs, 0.001), 1) }));
    entry.writeCost = c.write ? { before5000Ms: writeBefore, after5000Ms: writeAfter, overheadPct: round(((writeAfter - writeBefore) / writeBefore) * 100, 1) } : null;
    report.candidates.push(entry);
    console.log(`\n${c.id} ${c.create}\n  tamaño ${Math.round(entry.sizeBytes / 1024)} KB${entry.writeCost ? ` · escritura 5000 filas ${writeBefore} → ${writeAfter} ms (${entry.writeCost.overheadPct} %)` : ''}`);
    for (const q of entry.queries) {
      console.log(`  ${q.id}: ${q.before.medianMs} → ${q.after.medianMs} ms (×${q.speedup}) · filas ${q.before.rows} · bloques ${q.before.sharedHitBlocks + q.before.sharedReadBlocks} → ${q.after.sharedHitBlocks + q.after.sharedReadBlocks}`);
      console.log(`    antes:   ${q.before.plan}${q.before.planStable ? '' : ' (plan variable)'}`);
      console.log(`    después: ${q.after.plan}${q.after.planStable ? '' : ' (plan variable)'}`);
    }
  }
} finally {
  if (!keepData) {
    const left = cleanup();
    cleaned = true;
    report.cleanup = { remainingRows: left || 'ninguna' };
    console.log(`\nLimpieza: ${left ? `quedan filas: ${left}` : '0 filas en public/private'}`);
  }
}
writeFileSync(OUT, `${JSON.stringify(report, null, 1)}\n`);
console.log(`Evidencia: ${OUT}${cleaned ? '' : ' (datos sintéticos conservados por --keep-data)'}`);
