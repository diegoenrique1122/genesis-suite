// F8 de diciembre · Revisión visual de «Campañas» en REVISIÓN (genesis-f5-review, tmavvpogmyhecocmhrtz). SIEMPRE simulación.
// Nunca producción. Exige F8 instalada y el procesamiento de correo APAGADO (no lo enciende).
//   node tools/review/with-review-keys.mjs tools/review/f8-visual-review.mjs start
//     → crea cuentas QA temporales (Coach Élite, Super Admin, Coach Evolución y 6 atletas), una campaña ya simulada y otra en
//       espera; escribe los accesos en .lab/f8/visual/accesos.local.txt (ignorado por Git), compila esta copia contra revisión
//       y la sirve en http://127.0.0.1:5334 hasta Ctrl+C o «cleanup». Si la corrida ya estaba abierta, solo vuelve a servir.
//   node tools/review/with-review-keys.mjs tools/review/f8-visual-review.mjs cleanup
//     → detiene el servidor, borra SOLO lo de esa corrida (cuentas, campañas, reglas, permisos, auditoría), restaura los ajustes
//       y las cuotas, compara con la instantánea completa tomada antes de crear nada y borra los accesos.
//   node tools/review/with-review-keys.mjs tools/review/f8-visual-review.mjs status
// La contraseña (aleatoria, la misma para todas las cuentas de la corrida) solo existe en accesos.local.txt: nunca se imprime.
// Los tokens de baja de la campaña simulada no salen de la base.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as rv from './f6-review-common.mjs';

const DIR = resolve(rv.REPO, '.lab/f8/visual');
const RUN_FILE = resolve(DIR, 'run.json');
const ACCESS_FILE = resolve(DIR, 'accesos.local.txt');
const STOP_FILE = resolve(DIR, 'STOP');
const PORT = 5334;
const APP = `http://127.0.0.1:${PORT}`;
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const fail = (message) => { console.error(`F8 visual · ${message}`); process.exit(1); };
const keys = rv.reviewKeys();
const admin = rv.adminClient(keys.adminKey);
const action = process.argv[2];

const ACCOUNTS = [
  { key: 'ce', type: 'COACH', name: 'Coach Élite Visual QA', path: '/coach?view=campaigns', use: 've «Campañas» con sus atletas' },
  { key: 'sa', type: 'COACH', name: 'Super Admin Visual QA', path: '/super-admin?view=campaigns', use: 've «Campañas» de plataforma (coaches), pausa global y límites' },
  { key: 'cv', type: 'COACH', name: 'Coach Evolución Visual QA', path: '/coach', use: 'no debe ver «Campañas»' },
  { key: 'a1', type: 'ATHLETE', name: 'Atleta Uno QA', path: '/client', use: 'permiso de ofertas concedido; Preferencias → correos de su coach' },
  { key: 'a2', type: 'ATHLETE', name: 'Atleta Dos QA' },
  { key: 'a3', type: 'ATHLETE', name: 'Atleta Tres QA' },
  { key: 'a4', type: 'ATHLETE', name: 'Atleta Cuatro QA' },
  { key: 'np', type: 'ATHLETE', name: 'Atleta sin permiso QA' },
  { key: 'su', type: 'ATHLETE', name: 'Atleta suprimida QA' },
];
const ATHLETES = ACCOUNTS.filter((a) => a.type === 'ATHLETE');
const OPTED_IN = ['a1', 'a2', 'a3', 'a4', 'su'];
const CONTENT = JSON.stringify({
  es: { subject: 'Nuevo bloque de verano', preheader: 'Plazas para julio', body: 'Hola,\nabrimos el bloque de verano. Responde a este correo si te interesa.', cta_label: 'Ver el bloque', cta_url: 'https://qa.genesis.example/bloque' },
  en: { subject: 'New summer block', preheader: 'Spots for July', body: 'Hi,\nthe summer block is open. Reply to this email if you are interested.', cta_label: 'See the block', cta_url: 'https://qa.genesis.example/block' },
});

// Mismos ayudantes que la suite y los arneses de F8 (RPC reales con la sesión de cada cuenta).
const suite = readFileSync(resolve(rv.REPO, 'supabase/tests/f8/10_email_engine.sql'), 'utf8').replace(/\r\n/g, '\n');
const HELPERS = suite.slice(0, suite.indexOf('do $f8$'));

// Todo en UNA transacción. El escaneo y el reclamo exigen el procesamiento encendido: se enciende y se apaga dentro de ella, así
// que ninguna otra sesión (ni el cron) lo ve encendido. Termina sin dejar cambios en los ajustes.
const setupSql = (tag) => `begin;
${rv.reviewHarness}
${HELPERS}
do $setup$
declare ce uuid; sa uuid; cv uuid; j jsonb; it jsonb; cid uuid; wid uuid; lease uuid := gen_random_uuid(); v_quota integer; n integer := 0;
  ${ATHLETES.map((a) => `${a.key} uuid;`).join(' ')}
begin
  ce := pg_temp.f0_coach('ELITE', '${tag}-ce');
  sa := pg_temp.f0_super_admin('${tag}-sa');
  cv := pg_temp.f0_coach('EVOLUCION', '${tag}-cv');
  update public.coaches_profile set full_name = 'Coach Élite Visual QA', theme_id = 'emerald', instagram_handle = '@qa.campanas' where user_id = ce;
  update public.coaches_profile set full_name = 'Super Admin Visual QA' where user_id = sa;
  update public.coaches_profile set full_name = 'Coach Evolución Visual QA' where user_id = cv;
${ATHLETES.map((a) => `  ${a.key} := pg_temp.f0_athlete(ce, 'ELITE', '${tag}-${a.key}');
  update public.athletes_profile set full_name = ${lit(a.name)} where id = ${a.key};
  perform pg_temp.f0_seat(${a.key});`).join('\n')}
  insert into public.user_preferences (user_id, preferred_locale) select id, 'es' from auth.users where email like ${lit(`f0-${tag}-%@example.test`)}
    on conflict (user_id) do update set preferred_locale = excluded.preferred_locale;
${OPTED_IN.map((key) => `  perform pg_temp.f8_scope(pg_temp.f0_athlete_uid(${key}), 'COACH_OFFERS');`).join('\n')}
  insert into private.email_suppressions (email_hash, reason, source)
  select private.genesis_email_hash(u.email), 'HARD_BOUNCE', 'PROVIDER_WEBHOOK' from auth.users u where u.id = pg_temp.f0_athlete_uid(su);
  perform pg_temp.f8_f6(ce, 'ARTICLES_OFFERS', true);

  update private.email_settings set processing_enabled = true where id;
  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('name', 'Bloque de verano (ya simulada)', 'content', ${lit(CONTENT)}::jsonb,
    'audience', jsonb_build_object('segment', 'ALL_ATHLETES'))));
  cid := (j ->> 'id')::uuid;
  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', cid, 'expected_version', (j ->> 'draftVersion')::integer, 'confirm', true)));
  if j ->> 'status' is distinct from 'SCHEDULED' then raise exception 'F8V_SCHEDULE_FAILED'; end if;
  perform private.genesis_email_scan(clock_timestamp());
  j := pg_temp.f8_claim(lease, 10);
  for it in select * from jsonb_array_elements(coalesce(j -> 'items', '[]'::jsonb)) loop
    perform pg_temp.f8_settle(lease, (it ->> 'send_id')::uuid, 'SANDBOX_LOGGED');
    n := n + 1;
  end loop;
  if n <> 4 then raise exception 'F8V_SIMULATED_COUNT %', n; end if;
  perform private.genesis_email_scan(clock_timestamp());
  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('name', 'Recordatorio (en espera por cuota)', 'content', ${lit(CONTENT)}::jsonb,
    'audience', jsonb_build_object('segment', 'ALL_ATHLETES'))));
  wid := (j ->> 'id')::uuid;
  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', wid, 'expected_version', (j ->> 'draftVersion')::integer, 'confirm', true)));
  if j ->> 'status' is distinct from 'SCHEDULED' then raise exception 'F8V_SCHEDULE_FAILED'; end if;
  perform private.genesis_email_scan(clock_timestamp());
  select owner_daily_quota into v_quota from private.email_settings where id;
  update private.email_settings set owner_daily_quota = 4 where id;
  perform pg_temp.f8_claim(gen_random_uuid(), 10);
  update private.email_settings set owner_daily_quota = v_quota, processing_enabled = false where id;
  if (select count(*) from private.email_outbox where campaign_id = wid and status = 'queued' and reason = 'QUOTA_OWNER_DAILY') <> 4 then
    raise exception 'F8V_WAITING_COUNT';
  end if;
end $setup$;
commit;`;

const readRun = () => {
  if (!existsSync(RUN_FILE)) return null;
  const state = JSON.parse(readFileSync(RUN_FILE, 'utf8'));
  if (!/^f8v[0-9a-f]{6}$/.test(state.tag ?? '')) fail('run.json no es válido: no se toca nada.');
  return state;
};
const restrictToUser = (path) => {
  if (process.platform !== 'win32') return;
  const r = spawnSync('icacls', [path, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('no se pudieron restringir los permisos del archivo de accesos');
};

async function cleanup(state) {
  writeFileSync(STOP_FILE, 'stop\n');
  const tag = state.tag;
  // Los ajustes solo se restauran si los cambió la corrida (o nadie): un cambio ajeno posterior se conserva y se informa.
  rv.exec(`begin;
create temp table f8v_u on commit drop as select id from auth.users where email like ${lit(`f0-${tag}-%@example.test`)};
create temp table f8v_c on commit drop as select id from public.coaches_profile where user_id in (select id from f8v_u);
create temp table f8v_k on commit drop as select id from private.email_campaigns where coach_id in (select id from f8v_c) or created_by in (select id from f8v_u);
create temp table f8v_r on commit drop as select id from private.email_rules where coach_id in (select id from f8v_c)
  or (owner_kind = 'PLATFORM' and updated_by in (select id from f8v_u) and id::text <> all (${lit(`{${state.platformRules.join(',')}}`)}::text[]));
create temp table f8v_o on commit drop as select id from private.email_outbox where recipient_id in (select id from f8v_u) or coach_id in (select id from f8v_c)
  or campaign_id in (select id from f8v_k);
delete from private.email_events where outbox_id in (select id from f8v_o);
delete from private.email_provider_events where outbox_id in (select id from f8v_o);
delete from private.email_unsubscribe_tokens where outbox_id in (select id from f8v_o) or user_id in (select id from f8v_u);
delete from private.email_suppressions where email_hash in (select private.genesis_email_hash(u.email) from auth.users u where u.id in (select id from f8v_u));
delete from private.email_outbox where id in (select id from f8v_o);
delete from private.email_audit where actor_id in (select id from f8v_u) or entity_id in (select id from f8v_k) or entity_id in (select id from f8v_r);
delete from private.email_campaigns where id in (select id from f8v_k);
delete from private.email_rules where id in (select id from f8v_r);
delete from private.email_coach_consent_events where athlete_user_id in (select id from f8v_u) or coach_id in (select id from f8v_c);
delete from private.email_coach_consents where athlete_user_id in (select id from f8v_u) or coach_id in (select id from f8v_c);
delete from private.email_quota_usage where scope in (select 'COACH:' || id::text from f8v_c);
delete from private.email_quota_usage where scope in ('GLOBAL', 'PLATFORM');
insert into private.email_quota_usage select * from json_populate_recordset(null::private.email_quota_usage, ${lit(state.quota)}::json);
update private.email_settings s set global_pause = b.global_pause, global_daily_quota = b.global_daily_quota, global_monthly_quota = b.global_monthly_quota,
  owner_daily_quota = b.owner_daily_quota, recipient_daily_limit = b.recipient_daily_limit, recipient_weekly_limit = b.recipient_weekly_limit,
  batch_size = b.batch_size, max_attempts = b.max_attempts, lease_seconds = b.lease_seconds, idempotency_window_hours = b.idempotency_window_hours,
  updated_at = b.updated_at, updated_by = b.updated_by
from json_populate_record(null::private.email_settings, ${lit(state.settings)}::json) b
where s.id and (s.updated_by is null or s.updated_by in (select id from f8v_u));
delete from private.email_preference_events where user_id in (select id from f8v_u);
delete from private.email_preferences where user_id in (select id from f8v_u);
delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (select id from f8v_u));
commit;`);
  const like = lit(`f0-${tag}-%@example.test`);
  const userIds = [...new Set([...state.created, ...rv.rows(`select id::text as c1 from auth.users where email like ${like}`).map(([id]) => id)])];
  const athleteIds = userIds.length ? rv.rows(`select id::text as c1 from public.athletes_profile where user_id in (${userIds.map(lit).join(', ')})`).map(([id]) => id) : [];
  const failures = await rv.cleanupRun(admin, { userIds, athleteIds });
  const diffs = rv.diffSnapshots(state.before, rv.snapshot());
  const left = rv.one(`select count(*) as c1 from auth.users where email like ${like}`);
  const ok = !failures.length && !diffs.length && left === '0';
  console.log(`F8 visual · limpieza de ${tag}: ${ok ? 'correcta' : 'INCOMPLETA'} · cuentas restantes ${left} · tablas distintas de la instantánea inicial: ${diffs.join(', ') || 'ninguna'}${failures.length ? ` · errores: ${failures.slice(0, 3).join(' | ')}` : ''}`);
  if (!ok) { console.log('  run.json y accesos.local.txt se conservan para repetir «cleanup» tras revisar la causa.'); return false; }
  rmSync(ACCESS_FILE, { force: true });
  rmSync(RUN_FILE, { force: true });
  console.log('  accesos.local.txt y run.json borrados.');
  return true;
}

async function prepare() {
  const ready = rv.one(`select concat_ws('|', (to_regprocedure('public.genesis_email_studio(text,jsonb)') is not null)::text,
    (select processing_enabled::text || '/' || global_pause::text || '/' || delivery_mode from private.email_settings where id),
    (select count(*) from private.email_outbox where status in ('queued', 'sending', 'uncertain')) + (select count(*) from private.email_campaigns where status in ('SCHEDULED', 'SENDING'))
      + (select count(*) from private.email_rules where enabled),
    (select count(*) from auth.users where email like 'f0-%@example.test')) as c1`);
  if (ready !== 'true|false/false/sandbox|0|0') fail(`revisión no está lista (instalada|procesamiento/pausa/modo|trabajo|cuentas f0-* = ${ready}): no se crea nada.`);
  const tag = `f8v${randomBytes(3).toString('hex')}`;
  const password = `${randomBytes(18).toString('base64url')}A9!`;
  const state = {
    tag, at: new Date().toISOString(), created: [],
    settings: rv.one('select row_to_json(s)::text as c1 from private.email_settings s where id'),
    quota: rv.one(`select coalesce(json_agg(q), '[]'::json)::text as c1 from private.email_quota_usage q where scope in ('GLOBAL', 'PLATFORM')`),
    platformRules: rv.rows(`select id::text as c1 from private.email_rules where owner_kind = 'PLATFORM'`).map(([id]) => id),
    before: rv.snapshot(),
  };
  const save = () => writeFileSync(RUN_FILE, `${JSON.stringify(state, null, 2)}\n`);
  mkdirSync(DIR, { recursive: true });
  save();
  try {
    await rv.createAccounts(admin, tag, ACCOUNTS.map(({ key, type }) => ({ key, type })), state.created, password);
    save();
    rv.exec(setupSql(tag));
    const width = Math.max(...ACCOUNTS.map((a) => a.name.length));
    writeFileSync(ACCESS_FILE, '');
    restrictToUser(ACCESS_FILE);
    writeFileSync(ACCESS_FILE, [
      `F8 · Revisión visual de «Campañas» en genesis-f5-review · corrida ${tag}`,
      'Cuentas temporales: «cleanup» las borra junto con este archivo. No lo copies a Git, informes ni mensajes.',
      '', `Contraseña (todas las cuentas): ${password}`, '',
      ...ACCOUNTS.filter((a) => a.path).map((a) => `${a.name.padEnd(width)}  f0-${tag}-${a.key}@example.test\r\n${''.padEnd(width)}  ${APP}${a.path} · ${a.use}`), '',
    ].join('\r\n'));
  } catch (error) {
    save();
    console.error(`F8 visual · preparación fallida: ${error.message}. Se borra lo creado.`);
    await cleanup(state);
    process.exit(1);
  }
  console.log(`F8 visual · corrida ${tag}: ${ACCOUNTS.length} cuentas QA, una campaña simulada y otra en espera; procesamiento apagado`);
  return state;
}

async function serve() {
  const outDir = resolve(rv.REPO, '.lab/review-dist/f8-visual');
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith('GENESIS_') || name.startsWith('VITE_')) delete env[name];
  const vite = resolve(rv.REPO, 'node_modules/vite/bin/vite.js');
  const build = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir'],
    { cwd: rv.REPO, env: { ...env, VITE_SUPABASE_URL: rv.API, VITE_SUPABASE_ANON_KEY: keys.publicKey }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (build.status !== 0) fail(`compilación fallida: ${String(build.stderr).slice(-400)}`);
  const js = readdirSync(resolve(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(resolve(outDir, 'assets', f), 'utf8')).join('\n');
  if (!js.includes(new URL(rv.API).host) || js.includes(rv.FORBIDDEN_REF)) fail('el paquete no apunta solo a revisión: no se sirve.');
  rmSync(STOP_FILE, { force: true });
  const server = spawn(process.execPath, [vite, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: rv.REPO, env, stdio: 'ignore' });
  process.on('exit', () => server.kill());
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => process.exit(0));
  let up = false;
  for (let i = 0; i < 80 && !up; i += 1) {
    if (server.exitCode !== null) fail(`no se pudo servir en ${APP} (¿puerto ocupado?). La corrida sigue abierta: repite «start» o ejecuta «cleanup».`);
    try { up = (await fetch(APP)).ok; } catch { /* arrancando */ }
    if (!up) await sleep(300);
  }
  if (!up) fail(`${APP} no responde. La corrida sigue abierta: repite «start» o ejecuta «cleanup».`);
  console.log(`F8 visual · interfaz servida en ${APP} (solo revisión)\n  accesos: ${ACCESS_FILE}\n  Ctrl+C detiene el servidor; las cuentas siguen hasta «cleanup».`);
  while (!existsSync(STOP_FILE) && server.exitCode === null) await sleep(1000);
  rmSync(STOP_FILE, { force: true });
  console.log('F8 visual · servidor detenido.');
  process.exit(0);
}

const open = readRun();
if (action === 'status') {
  console.log(open ? `F8 visual · corrida abierta ${open.tag} (desde ${open.at}) · cuentas: ${rv.one(`select count(*) as c1 from auth.users where email like ${lit(`f0-${open.tag}-%`)}`)}` : 'F8 visual · no hay ninguna corrida abierta.');
} else if (action === 'cleanup') {
  if (!open) console.log('F8 visual · no hay ninguna corrida abierta.');
  else process.exit((await cleanup(open)) ? 0 : 1);
} else if (action === 'start') {
  if (open) console.log(`F8 visual · la corrida ${open.tag} ya estaba abierta: se vuelve a servir.`);
  else await prepare();
  await serve();
} else fail('uso: f8-visual-review.mjs start | cleanup | status');
