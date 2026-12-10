// Alinea la copia restaurada (laboratorio desechable genesis-restore) con el entorno de producción en lo que el respaldo no
// recoge. Se ejecuta después de tools/release/restore-rehearse.mjs y antes de medir por HTTP o ensayar suites.
//   GENESIS_LAB=genesis-restore node scripts/lab/restore-lab-align.mjs --backup <respaldo>
// 1. Bloqueo de la interfaz antigua de Netlify. El respaldo (public/private) no incluye el esquema genesis_transition, pero sí
//    la configuración del rol authenticator (pgrst.db_pre_request = genesis_transition.block_legacy_origin): sin la función,
//    TODA petición a PostgREST falla con 3F000. Se instala tools/release/transition/legacy-origin-gate.sql (el mismo texto
//    aplicado en producción) y se comprueba que una petición con el origen de Netlify recibe 503 GENESIS_MOVED.
// 2. Zonas horarias. La imagen Docker (tzdata 2025b) lista 1 196 nombres en pg_timezone_names, 598 de ellos duplicados bajo
//    posix/; producción lista 598 sin posix/ (leído en solo lectura el 5 dic 2026) y la copia D13
//    private.genesis_time_zone_names, también 598. Se aparta el directorio posix/ del contenedor desechable para que
//    pg_timezone_names sea exactamente la copia, como en producción. No cambia ningún dato ni el catálogo de public/private.
// 3. pg_cron, http y el trabajo del push. El respaldo (public/private) no recoge extensiones ni cron.job. Si su historial
//    incluye 20261128051632_push_dispatch_schedule, producción tiene lo que esa migración crea: en el preflight de solo
//    lectura del 9 dic 2026, pg_cron 1.6.4, http 1.6 y el trabajo genesis-push-delivery-every-minute. Se crea igual que en
//    la migración, con los mismos esquemas, nombre, horario y orden. Sin secretos de Vault en la copia, el disparo del push
//    sale sin llamar a nadie (GENESIS_PUSH_DISPATCH_NOT_CONFIGURED). No cambia datos ni el catálogo de public/private.
//    Si el historial incluye también 20261209200100 (disparo de F7.6), se crea su trabajo igual que en esa migración.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { F0_LAB, REPO, fail, localKeys, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-restore') fail('solo para la copia restaurada (GENESIS_LAB=genesis-restore).');
const i = process.argv.indexOf('--backup');
if (i < 0) fail('falta --backup <respaldo>');
const backupDir = resolve(process.argv[i + 1]);
const roles = readFileSync(join(backupDir, 'roles.sql'), 'utf8');
const docker = (args, input) => spawnSync('docker', args, { encoding: 'utf8', input });

// 1. Bloqueo de Netlify
if (roles.includes('genesis_transition.block_legacy_origin')) {
  const present = queryLocal("select to_regprocedure('genesis_transition.block_legacy_origin()') is not null")[0][0] === 't';
  if (!present) {
    const r = docker(['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'],
      readFileSync(resolve(REPO, 'tools/release/transition/legacy-origin-gate.sql'), 'utf8'));
    if (r.status !== 0) fail(`no se pudo instalar el bloqueo: ${r.stderr.slice(0, 400)}`);
  }
  const md5 = queryLocal("select md5(pg_get_functiondef('genesis_transition.block_legacy_origin()'::regprocedure))")[0][0];
  const keys = localKeys();
  let status = 0;
  for (let attempt = 0; attempt < 10 && status !== 503; attempt += 1) {
    const res = await fetch(`${keys.apiUrl}/rest/v1/rpc/genesis_coach_triage`, { method: 'POST', body: '{"p_action":"READ","p_payload":{}}',
      headers: { apikey: keys.anonKey, Authorization: `Bearer ${keys.anonKey}`, 'Content-Type': 'application/json', Origin: 'https://genesis-os-pro.netlify.app' } });
    status = res.status;
    await res.text();
    if (status !== 503) await new Promise((r) => setTimeout(r, 1000));
  }
  if (status !== 503) fail(`el bloqueo no responde 503 (${status}).`);
  console.log(`  ✓ bloqueo de Netlify en la copia: función md5 ${md5}; origen de Netlify → 503`);
} else {
  console.log('  · el respaldo no configura el bloqueo de Netlify: nada que hacer');
}

// 2. Zonas horarias
const tz = () => queryLocal(`select count(*), count(*) filter (where name like 'posix/%'),
  (select count(*) from (select name from pg_timezone_names except select name from private.genesis_time_zone_names) a),
  (select count(*) from (select name from private.genesis_time_zone_names except select name from pg_timezone_names) b)
  from pg_timezone_names`.replace(/\s+/g, ' '))[0].map(Number);
let [live, posix, liveOnly, copyOnly] = tz();
if (posix > 0) {
  const find = docker(['exec', F0_LAB.container, 'sh', '-c', 'find / -xdev -type d -name posix -path "*/share/zoneinfo/posix" 2>/dev/null']);
  const dirs = find.stdout.split('\n').filter(Boolean);
  if (dirs.length !== 1) fail(`directorio posix/ no localizado sin ambigüedad: ${dirs.join(', ')}`);
  const mv = docker(['exec', '-u', 'root', F0_LAB.container, 'mv', dirs[0], dirs[0].replace(/\/zoneinfo\/posix$/, '/posix-hidden-lab')]);
  if (mv.status !== 0) fail(`no se pudo apartar posix/: ${mv.stderr}`);
  [live, posix, liveOnly, copyOnly] = tz();
}
if (posix !== 0 || liveOnly !== 0 || copyOnly !== 0) fail(`zonas horarias distintas de la copia: ${live} vivas, ${posix} posix, ${liveOnly}/${copyOnly} de diferencia`);
console.log(`  ✓ zonas horarias: pg_timezone_names = copia D13 (${live} nombres, 0 posix/)`);

// 3. pg_cron, http y el trabajo del push
const PUSH_SCHEDULE = '20261128051632';
const DRAFTS_SCHEDULE = '20261209200100';
const history = JSON.parse(readFileSync(join(backupDir, 'history.json'), 'utf8'));
if (history.some((row) => String(row.version) === PUSH_SCHEDULE)) {
  const drafts = history.some((row) => String(row.version) === DRAFTS_SCHEDULE);
  const r = docker(['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'], [
    'create extension if not exists pg_cron with schema pg_catalog;',
    'create extension if not exists http with schema extensions;',
    "select cron.schedule('genesis-push-delivery-every-minute','* * * * *','select private.genesis_dispatch_push_queue();')",
    "  where not exists (select 1 from cron.job where jobname = 'genesis-push-delivery-every-minute');",
    ...(drafts ? ["select cron.schedule('genesis-program-drafts-every-minute','* * * * *','select private.genesis_dispatch_program_drafts();')",
      "  where not exists (select 1 from cron.job where jobname = 'genesis-program-drafts-every-minute');"] : []),
  ].join('\n'));
  if (r.status !== 0) fail(`no se pudieron crear pg_cron, http o el trabajo del push: ${r.stderr.slice(0, 400)}`);
  const [ext, jobs] = queryLocal(`select (select string_agg(extname || ' ' || extversion, ', ' order by extname) from pg_extension where extname in ('pg_cron', 'http')),
    (select string_agg(jobname || ' (' || schedule || ')', ', ' order by jobname) from cron.job)`.replace(/\s+/g, ' '))[0];
  const expectedJobs = `${drafts ? 'genesis-program-drafts-every-minute (* * * * *), ' : ''}genesis-push-delivery-every-minute (* * * * *)`;
  if (ext !== 'http 1.6, pg_cron 1.6.4' || jobs !== expectedJobs) fail(`programador distinto de producción: ${ext} · ${jobs}`);
  console.log(`  ✓ programador como en producción: ${ext}; trabajo ${jobs}`);
} else {
  console.log(`  · el historial del respaldo no incluye ${PUSH_SCHEDULE}: sin pg_cron ni http, como en el origen`);
}
