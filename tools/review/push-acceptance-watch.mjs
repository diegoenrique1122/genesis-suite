// Observador de SOLO LECTURA para la aceptación manual de push de una cuenta concreta.
//
// Lee, para un único destinatario, sus suscripciones, los avisos que recibe desde `--since` y los trabajos de entrega
// de esos avisos. Imprime una línea por cambio, redactada: identificadores cortos, familia del navegador, host del
// servicio push y estados. Nunca imprime endpoints, claves p256dh/auth, correos, títulos ni mensajes.
//
// No escribe nada, no invoca el despachador y no envía avisos: el evento de prueba lo dispara otra persona o paso,
// con su confirmación expresa. Se ejecuta desde un worktree enlazado al proyecto indicado en --ref (comprobado).
//
// Uso:
//   node tools/review/push-acceptance-watch.mjs --ref <project-ref> --recipient <uuid> --since <ISO> \
//        [--interval 20] [--minutes 20] [--once]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseArgs(argv) {
  const out = { interval: 20, minutes: 20, once: false };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--once') { out.once = true; continue; }
    const value = argv[i + 1];
    i += 1;
    if (key === '--ref') out.ref = value;
    else if (key === '--recipient') out.recipient = value;
    else if (key === '--since') out.since = value;
    else if (key === '--interval') out.interval = Number(value);
    else if (key === '--minutes') out.minutes = Number(value);
    else throw new Error(`Argumento desconocido: ${key}`);
  }
  if (!/^[a-z]{20}$/.test(out.ref || '')) throw new Error('--ref debe ser un project-ref de Supabase');
  if (!UUID_RE.test(out.recipient || '')) throw new Error('--recipient debe ser un UUID');
  if (!out.since || Number.isNaN(Date.parse(out.since))) throw new Error('--since debe ser una fecha ISO');
  if (!(out.interval >= 10)) throw new Error('--interval mínimo 10 s');
  if (!(out.minutes > 0 && out.minutes <= 60)) throw new Error('--minutes entre 1 y 60');
  return out;
}

// Solo la familia del navegador y el sistema; nunca la cadena completa.
export function userAgentFamily(ua) {
  if (!ua) return 'desconocido';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'otro';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'otro';
  return `${browser}/${os}`;
}

export function buildQuery(recipient, since) {
  // Valores ya validados (UUID e ISO); se citan igualmente como literales.
  const r = recipient.replace(/'/g, '');
  const s = new Date(since).toISOString();
  return `select json_build_object(
  'subs', (select coalesce(json_agg(json_build_object('id', left(id::text,8), 'created', created_at, 'ua', user_agent,
      'host', split_part(split_part(endpoint,'//',2),'/',1), 'disabled', disabled_at is not null, 'failures', failure_count)
      order by created_at), '[]'::json) from public.push_subscriptions where user_id = '${r}'::uuid),
  'notifs', (select coalesce(json_agg(json_build_object('id', left(id::text,8), 'type', type, 'resource', resource_type,
      'role', recipient_role, 'created', created_at) order by created_at), '[]'::json)
      from public.system_notifications where recipient_id = '${r}'::uuid and created_at >= '${s}'::timestamptz),
  'jobs', (select coalesce(json_agg(json_build_object('id', left(j.id::text,8), 'notif', left(j.notification_id::text,8),
      'sub', left(j.subscription_id::text,8), 'status', j.status, 'attempts', j.attempt_count, 'http', j.last_http_status,
      'error', j.last_error_code, 'delivered', j.delivered_at) order by j.created_at), '[]'::json)
      from public.push_delivery_jobs j join public.system_notifications n on n.id = j.notification_id
      where j.recipient_id = '${r}'::uuid and n.created_at >= '${s}'::timestamptz)
) as snapshot;`;
}

export function describeChanges(previous, current) {
  const lines = [];
  const prevSubs = new Map((previous?.subs || []).map((row) => [row.id, row]));
  for (const sub of current.subs) {
    const before = prevSubs.get(sub.id);
    const text = `suscripción ${sub.id} ${userAgentFamily(sub.ua)} host=${sub.host} creada=${sub.created} desactivada=${sub.disabled} fallos=${sub.failures}`;
    if (!before) lines.push(`${previous ? 'NUEVA ' : ''}${text}`);
    else if (before.disabled !== sub.disabled || before.failures !== sub.failures) lines.push(`CAMBIO ${text}`);
  }
  const prevNotifs = new Set((previous?.notifs || []).map((row) => row.id));
  for (const notif of current.notifs) {
    if (!prevNotifs.has(notif.id)) lines.push(`aviso ${notif.id} tipo=${notif.type} recurso=${notif.resource ?? 'null'} rol=${notif.role} creado=${notif.created}`);
  }
  const prevJobs = new Map((previous?.jobs || []).map((row) => [row.id, row]));
  for (const job of current.jobs) {
    const before = prevJobs.get(job.id);
    if (!before || before.status !== job.status || before.attempts !== job.attempts) {
      lines.push(`entrega ${job.id} aviso=${job.notif} suscripción=${job.sub} estado=${job.status} intentos=${job.attempts} http=${job.http ?? '-'} error=${job.error ?? '-'} entregada=${job.delivered ?? '-'}`);
    }
  }
  return lines;
}

function linkedRef() {
  try { return readFileSync(resolve('supabase/.temp/project-ref'), 'utf8').trim(); } catch { return null; }
}

// La CLI de Supabase del propio repositorio, ejecutada con Node y sin intérprete de órdenes (sin concatenar argumentos).
function supabaseCli() {
  const candidates = [resolve('node_modules/supabase/dist/supabase.js'), resolve(import.meta.dirname, '../../node_modules/supabase/dist/supabase.js')];
  const found = candidates.find(existsSync);
  if (!found) throw new Error('No se encontró la CLI de Supabase en node_modules');
  return found;
}

function snapshot(sqlFile) {
  const run = spawnSync(process.execPath, [supabaseCli(), 'db', 'query', '--linked', '-f', sqlFile, '-o', 'json'],
    { encoding: 'utf8', timeout: 120000 });
  const text = run.stdout || '';
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (run.status !== 0 || start < 0) throw new Error(`consulta fallida (salida ${run.status})`);
  const parsed = JSON.parse(text.slice(start, end + 1));
  const row = (parsed.rows || parsed)[0];
  return typeof row.snapshot === 'string' ? JSON.parse(row.snapshot) : row.snapshot;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const ref = linkedRef();
  if (ref !== args.ref) throw new Error(`El worktree actual está enlazado a ${ref ?? 'ninguno'}, no a ${args.ref}`);
  const dir = mkdtempSync(join(tmpdir(), 'genesis-push-watch-'));
  const sqlFile = join(dir, 'snapshot.sql');
  writeFileSync(sqlFile, buildQuery(args.recipient, args.since));
  const deadline = Date.now() + args.minutes * 60000;
  let previous = null;
  try {
    console.log(`observando destinatario ${args.recipient.slice(0, 8)} en ${args.ref} desde ${new Date(args.since).toISOString()} (solo lectura)`);
    for (;;) {
      try {
        const current = snapshot(sqlFile);
        for (const line of describeChanges(previous, current)) console.log(line);
        previous = current;
      } catch (error) {
        console.log(`ERROR ${error.message}`);
      }
      if (args.once || Date.now() >= deadline) break;
      await new Promise((done) => setTimeout(done, args.interval * 1000));
    }
    console.log('FIN observación');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/review/push-acceptance-watch.mjs')) {
  main().catch((error) => { console.error(`ERROR ${error.message}`); process.exit(1); });
}
