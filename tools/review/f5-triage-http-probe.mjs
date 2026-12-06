// F5.7 · Sobrecoste HTTP real de la lectura de «Hoy» (POST /rest/v1/rpc/genesis_coach_triage READ con sesión real de coach), para
// sumarlo al tiempo de servidor medido a escala dentro de una transacción revertida (scripts/lab/f5-staging-scale.mjs).
//   node tools/review/with-review-keys.mjs tools/review/f5-triage-http-probe.mjs        → revisión (genesis-f5-review)
//   GENESIS_LAB=genesis-f5 node tools/review/f5-triage-http-probe.mjs --target local     → laboratorio Docker
// Por qué así: a escala, los datos no pueden confirmarse en revisión sin efectos (el chat dispara avisos; las sesiones son
// inmutables). La sonda usa UN coach QA Élite propio sin atletas (cola vacía): el tiempo HTTP de su lectura es red + pasarela +
// verificación del JWT + PostgREST + la misma RPC (con su comprobación de permisos) con trabajo de datos casi nulo. Su tiempo
// de servidor se mide aparte (misma RPC, mismo rol) y se descuenta. Se mide también la petición mínima sin sesión (401) que se
// usó en F5.5/F5.6, para comparar métodos.
// Cuenta qa-f5http-coach-<corrida>@example.com; limpieza en `finally` con comprobación de residuos. Nunca producción.
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const TARGET = process.argv.includes('--target') ? process.argv[process.argv.indexOf('--target') + 1] : 'review';
if (!['review', 'local'].includes(TARGET)) throw new Error('--target review|local');
const N = Number(process.env.F5_HTTP_PROBE_RUNS ?? 30);
const WARMUP = 3;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `f5h${randomBytes(3).toString('hex')}`;
const lab = await import('../../scripts/lab/f0-lib.mjs');
let API; let publicKey; let adminKey;
if (TARGET === 'local') {
  if (lab.F0_LAB.id !== 'genesis-f5') throw new Error('Con --target local usa GENESIS_LAB=genesis-f5');
  const k = lab.localKeys();
  API = k.apiUrl; publicKey = k.anonKey; adminKey = k.serviceKey;
} else {
  API = `https://${REF}.supabase.co`;
  publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
  adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
  if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
}
if (API.includes(FORBIDDEN_REF)) throw new Error('destino prohibido');
const password = `${randomBytes(24).toString('base64url')}A9!`;
const SECRETS = [publicKey, adminKey, password];
const redact = (value) => {
  let text = String(value);
  for (const s of SECRETS) text = text.split(s).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
};
const log = (...parts) => process.stdout.write(`${redact(parts.join(' '))}\n`);
const checked = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.message}`); return result.data; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const stats = (xs) => ({ n: xs.length, p50: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), max: +Math.max(...xs).toFixed(1),
  mean: +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) });
const sqlRows = (sql) => (TARGET === 'local' ? lab.queryLocal(sql.replace(/\s+/g, ' ')).map((r) => r) : lab.rowsStaging(sql).map((row) => Object.values(row).map(String)));

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], coachProfiles: [] };
const report = { at: new Date().toISOString(), target: TARGET === 'local' ? 'Docker genesis-f5' : `${REF} (genesis-f5-review)`, run: RUN, runs: N, warmup: WARMUP };
let exit = 1;
try {
  if (TARGET === 'review') {
    for (const key of [publicKey, adminKey]) {
      const r = await fetch(`${API}/auth/v1/settings`, { headers: { apikey: key } });
      if (r.status !== 200) throw new Error(`una clave no autentica contra ${REF} (HTTP ${r.status})`);
    }
  }
  const email = `qa-f5http-coach-${RUN}@example.com`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true,
    user_metadata: { genesis_registration_type: 'COACH', full_name: `QA F5 HTTP ${RUN}` } }), 'createUser').user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), 'activar');
  const profileId = checked(await admin.from('coaches_profile').select('id').eq('user_id', user.id).single(), 'perfil').id;
  created.coachProfiles.push(profileId);
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('id', profileId).select('id').single(), 'plan');
  const client = createClient(API, publicKey, OPTS);
  const session = checked(await client.auth.signInWithPassword({ email, password }), 'signIn').session;

  const post = async (auth) => {
    const t0 = performance.now();
    const res = await fetch(`${API}/rest/v1/rpc/genesis_coach_triage`, {
      method: 'POST',
      headers: { apikey: publicKey, 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${session.access_token}` } : {}) },
      body: JSON.stringify({ p_action: 'READ', p_payload: {} }),
    });
    const body = await res.text();
    return { ms: performance.now() - t0, status: res.status, bytes: Buffer.byteLength(body), encoding: res.headers.get('content-encoding') };
  };
  for (let i = 0; i < WARMUP; i += 1) await post(true);
  const auth = [];
  for (let i = 0; i < N; i += 1) auth.push(await post(true));
  for (let i = 0; i < WARMUP; i += 1) await post(false);
  const anon = [];
  for (let i = 0; i < N; i += 1) anon.push(await post(false));
  report.authenticatedRead = { ...stats(auth.map((x) => x.ms)), statuses: [...new Set(auth.map((x) => x.status))], bytes: auth[0].bytes,
    errors: auth.filter((x) => x.status !== 200).length };
  report.unauthenticated401 = { ...stats(anon.map((x) => x.ms)), statuses: [...new Set(anon.map((x) => x.status))] };

  // Tiempo de servidor de la MISMA lectura (mismo coach, rol authenticated, sus claims), en una transacción que se revierte.
  const serverSql = `do $p$
declare t0 timestamptz; v_sid uuid; v jsonb; out text := ''; v_err text;
begin
  select s.id into v_sid from auth.sessions s where s.user_id = '${user.id}' order by s.created_at desc limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', '${user.id}', 'role', 'authenticated', 'aal', 'aal1', 'session_id', v_sid)::text, true);
  for k in 1..${WARMUP + N} loop
    execute 'set local role authenticated';
    t0 := clock_timestamp();
    v := public.genesis_coach_triage('READ', '{}'::jsonb);
    if k > ${WARMUP} then out := out || round(extract(epoch from clock_timestamp() - t0) * 1000, 2)::text || ','; end if;
    execute 'reset role';
  end loop;
  raise exception 'F5_HTTP_PROBE_SERVER %|%', rtrim(out, ','), (v ->> 'ok');
end $p$;`;
  let raw;
  if (TARGET === 'local') {
    const r = lab.psqlLocal(serverSql, { single: false, tuples: true });
    raw = `${r.stdout}\n${r.stderr}`;
  } else {
    const dir = resolve(REPO, '.lab/f5');
    mkdirSync(dir, { recursive: true });
    const file = resolve(dir, `http-probe-${process.pid}.sql`);
    writeFileSync(file, serverSql);
    try { const r = lab.queryStaging({ file }); raw = `${r.stdout}\n${r.stderr}`; } finally { rmSync(file, { force: true }); }
  }
  const m = raw.match(/F5_HTTP_PROBE_SERVER ([0-9.,]+)\|(\w+)/);
  if (!m) throw new Error(`tiempo de servidor no obtenido: ${redact(raw).slice(0, 300)}`);
  const server = m[1].split(',').map(Number);
  report.serverSameRead = { ...stats(server), ok: m[2] === 'true' };
  report.httpOverhead = {
    note: 'lectura HTTP autenticada (cola vacía) menos el tiempo de servidor de la misma lectura',
    mean: +(report.authenticatedRead.mean - report.serverSameRead.mean).toFixed(1),
    p95: +(report.authenticatedRead.p95 - report.serverSameRead.p50).toFixed(1),
    max: +(report.authenticatedRead.max - Math.min(...server)).toFixed(1),
  };
  log(`F5.7 · sonda HTTP en ${report.target} (${N} lecturas tras ${WARMUP} de calentamiento)`);
  log(`  READ autenticada real (cola vacía, ${report.authenticatedRead.bytes} B): p50 ${report.authenticatedRead.p50} · p95 ${report.authenticatedRead.p95} · máx ${report.authenticatedRead.max} · media ${report.authenticatedRead.mean} ms · estados ${report.authenticatedRead.statuses.join('/')}`);
  log(`  servidor de la misma lectura: media ${report.serverSameRead.mean} · máx ${report.serverSameRead.max} ms`);
  log(`  sobrecoste HTTP: media ${report.httpOverhead.mean} · p95 ${report.httpOverhead.p95} · máx ${report.httpOverhead.max} ms`);
  log(`  petición mínima sin sesión (método de F5.5/F5.6): p95 ${report.unauthenticated401.p95} · media ${report.unauthenticated401.mean} ms · estados ${report.unauthenticated401.statuses.join('/')}`);
  exit = report.authenticatedRead.errors === 0 && report.serverSameRead.ok ? 0 : 1;
} catch (error) {
  log(`ERROR ${String(error?.message ?? error).split('\n')[0].slice(0, 300)}`);
} finally {
  const users = created.users;
  try {
    if (users.length) {
      checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos QA');
      checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit_logs QA');
    }
    for (const id of users) { const { error } = await admin.auth.admin.deleteUser(id); if (error) log('borrado de cuenta QA falló:', error.message); }
    let left = 0;
    for (const id of users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) left += 1; }
    const count = async (table, column, values) => {
      if (!values.length) return 0;
      const { count: n, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values);
      if (error) throw new Error(`contar ${table}: ${error.message}`);
      return n;
    };
    report.residue = { authUsers: left, usersMaster: await count('users_master', 'id', users),
      coachProfiles: await count('coaches_profile', 'id', created.coachProfiles),
      notifications: await count('system_notifications', 'recipient_id', users),
      triageEvents: Number(sqlRows(`select count(*) as n from private.triage_events where actor_id in (${users.map((u) => `'${u}'`).join(',') || "'00000000-0000-0000-0000-000000000000'"})`)[0][0]) };
    const clean = Object.values(report.residue).every((n) => n === 0);
    log(`  limpieza: ${clean ? 'sin residuos' : `RESIDUOS ${JSON.stringify(report.residue)}`}`);
    if (!clean) exit = 1;
  } catch (error) {
    log(`ERROR en la limpieza: ${String(error?.message ?? error).slice(0, 300)}`);
    exit = 1;
  }
  mkdirSync(resolve(REPO, '.lab/f5'), { recursive: true });
  writeFileSync(resolve(REPO, `.lab/f5/http-probe-${TARGET}.json`), `${redact(JSON.stringify(report, null, 2))}\n`);
  process.exit(exit);
}
