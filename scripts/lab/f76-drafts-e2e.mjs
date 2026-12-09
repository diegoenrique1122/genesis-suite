// F7.6 · De extremo a extremo en el laboratorio Docker genesis-f7: disparo real (pg_cron → Vault → http) a la función Edge real
// (supabase functions serve) con la copia del motor, RPC reales y cuentas sintéticas f0-f76e2e*@example.test.
// Requisitos:
//   GENESIS_LAB=genesis-f7 node scripts/lab/f76-migration-cycle.mjs     (F7.6 aplicada, sin filas, procesamiento apagado)
//   GENESIS_LAB=genesis-f7 node scripts/lab/f2-lab-catalog.mjs          (catálogo de referencia, idéntico al de revisión)
//   copia de supabase/functions/{genesis-program-drafts,_shared} en .lab/f7lab/supabase/functions y, en otra terminal,
//   npx supabase functions serve genesis-program-drafts --workdir .lab/f7lab --no-verify-jwt
//   GENESIS_LAB=genesis-f7 node scripts/lab/f76-drafts-e2e.mjs
// Recorridos: ambos servicios en los dos órdenes (encuesta → programa y programa → encuesta), solo nutrición, solo
// entrenamiento, faltan datos, alergia no reconocida, restricción, limitación y sin zona. El «navegador» se cierra tras enviar:
// nadie llama a la función; la prepara el disparo programado. Paridad del borrador con el motor del navegador (Node frente a
// Deno), dos procesadores a la vez, caída a mitad del trabajo, revisión y aprobación por el coach y lo que ve el atleta.
// Limpia siempre lo suyo (cuentas, filas y los secretos de Vault que haya creado) y deja el procesamiento apagado. Nunca
// imprime claves.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { F0_LAB, REPO, assertLocalTarget, fail, psqlLocal, queryLocal } from './f0-lib.mjs';
import { nutritionFulfillPayload, trainingResult } from '../../supabase/functions/genesis-program-drafts/processor.js';

if (F0_LAB.id !== 'genesis-f7') fail('solo para el laboratorio genesis-f7 (GENESIS_LAB=genesis-f7).');
assertLocalTarget();

const TAG = `f76e2e${Date.now().toString(36)}`;
const KONG = 'http://supabase_kong_genesis-f7:8000';
const WAIT_MS = Number(process.env.F76_E2E_WAIT_MS ?? 240000);
const SECRETS = ['genesis_program_drafts_url', 'genesis_program_drafts_key'];
const env = (() => {
  const r = spawnSync(`npx --no-install supabase status -o env --workdir ${F0_LAB.workdir}`, { cwd: REPO, encoding: 'utf8', shell: true });
  if (r.status !== 0) fail('supabase status falló.');
  const out = {};
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)="?(.*?)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  if (out.API_URL !== `http://127.0.0.1:${F0_LAB.api}`) fail('API local inesperada.');
  for (const key of ['SECRET_KEY', 'ANON_KEY', 'PUBLISHABLE_KEY']) if (!out[key]) fail(`falta ${key} en el estado local.`);
  return out;
})();
const FN = `${env.API_URL}/functions/v1/genesis-program-drafts`;
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const SUITE = text('supabase/tests/f76/10_program_drafts.sql');
const HELPERS = SUITE.slice(0, SUITE.indexOf('do $suite$'));

const results = [];
const report = { at: new Date().toISOString(), lab: F0_LAB.id, timings: {} };
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(6)} ${description}${ok ? '' : ` → ${String(detail).slice(0, 300)}`}`);
};
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
const rows = (sqlText) => queryLocal(sqlText.replace(/\s+/g, ' '));
// queryLocal separa columnas por «|»: una consulta de una sola columna se recompone tal cual.
const one = (sqlText) => rows(sqlText)[0]?.join('|') ?? null;
const exec = (sqlText) => {
  const r = psqlLocal(sqlText, { single: false, tuples: true });
  if (r.status !== 0) throw new Error(`SQL falló: ${r.stderr.slice(0, 400)}`);
  return r.stdout;
};
// Una consulta con la identidad de un usuario (arnés de F0). commit=false la revierte (lecturas).
function asUser(uid, sqlText, { commit = false } = {}) {
  const out = exec(`begin;\n${HARNESS}\nselect pg_temp.f0_as(${lit(uid)}::uuid, ${lit(sqlText)});\n${commit ? 'commit' : 'rollback'};`);
  return out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('OK:') || l.startsWith('ERR:')).pop() ?? '';
}
const json = (out) => (out.startsWith('OK:') ? JSON.parse(out.slice(3)) : null);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function call(body, key = env.SECRET_KEY, method = 'POST') {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.apikey = key;
  const response = await fetch(FN, { method, headers, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  let payload = null;
  try { payload = await response.json(); } catch { /* sin JSON */ }
  return { status: response.status, json: payload };
}

const MINE = `(select ap.id from public.athletes_profile ap join auth.users u on u.id = ap.user_id where u.email like '%${TAG}%')`;
const pending = () => Number(one(`select count(*) from private.program_draft_tasks where athlete_id in ${MINE}
  and state in ('PENDING', 'RUNNING', 'RETRY')`));
async function waitIdle(label) {
  const started = Date.now();
  while (Date.now() - started < WAIT_MS) {
    if (pending() === 0) {
      report.timings[label] = Date.now() - started;
      return true;
    }
    await sleep(3000);
  }
  report.timings[label] = null;
  return false;
}
const state = (athlete, service) => JSON.parse(one(`select coalesce(private.genesis_program_draft_service_state(${lit(athlete)}::uuid,
  ${lit(service)})::text, 'null')`));

let ids = null;
let createdSecrets = [];

function trainingAnswers(experience, days, minutes, equipment, limitations = '') {
  return `'${JSON.stringify({ experience, daysPerWeek: String(days), sessionMinutes: String(minutes), equipment, limitations }).replace(/'/g, "''")}'::jsonb`;
}

// Alta sintética confirmada (el procesador la ve desde otras transacciones). Devuelve los identificadores.
function seed(block) {
  const out = exec(`begin;
${HARNESS}
${HELPERS}
create temp table f76e2e_ids (k text primary key, v text not null);
do $seed$
${block}
$seed$;
select 'ID|' || k || '=' || v from f76e2e_ids order by k;
commit;`);
  return Object.fromEntries(out.split('\n').filter((l) => l.startsWith('ID|')).map((l) => l.slice(3).trim().split('=')));
}
const ok = (expr, label) => `out := ${expr};\n  if out not like 'OK:%' then raise exception '${label}: %', out; end if;`;

// Paridad de nutrición: lo que el navegador del atleta calcularía con lo que ve (sus RPC) y el mismo instante del cálculo.
function nutritionParity(athlete, athleteUser) {
  const pr = JSON.parse(one(`select jsonb_build_object('rationale', p.rationale, 'precisionMode', p.precision_mode,
    'clarifications', p.allergy_clarifications, 'version', to_jsonb(v), 'trace', p.trace)::text
    from private.nutrition_proposals p join public.athlete_nutrition_plan_versions v on v.id = p.version_id
    where p.athlete_id = ${lit(athlete)}::uuid and p.state = 'READY' order by p.survey_revision desc limit 1`));
  const generated = pr.trace.filter((e) => e.kind === 'GENERATED').pop();
  const survey = json(asUser(athleteUser, "select public.genesis_nutrition_survey(null, 'READ')::text"));
  const catalog = json(asUser(athleteUser, 'select public.genesis_nutrition_food_catalog(null)::text'));
  const context = { survey, catalog, now: pr.rationale.generatedAt,
    proposal: { precisionMode: pr.precisionMode, allergyClarifications: pr.clarifications },
    zone: { timeZone: pr.version.time_zone, source: generated?.timeZone && generated.timeZoneSource ? generated.timeZoneSource : 'ATHLETE_DEVICE',
      confirmed: generated?.timeZoneSource === 'CONFIRMED' } };
  const payload = nutritionFulfillPayload(context);
  const meals = rows(`select m.week_day || ':' || m.day_type || ':' || m.meal_number || ':' || m.title || ':' || coalesce(m.local_time::text, '-')
      || ':' || coalesce((select string_agg(i.position || '/' || i.food_name || '/' || i.quantity::text || '/' || i.quantity_unit, ';' order by i.position)
        from public.athlete_nutrition_meal_items i where i.meal_id = m.id), '')
    from public.athlete_nutrition_meals m where m.version_id = ${lit(pr.version.id)}::uuid
    order by m.week_day, m.day_type, m.meal_number`).map((r) => r[0]);
  const expectedMeals = [...payload.draft.meals].sort((a, b) => a.week_day - b.week_day || a.day_type.localeCompare(b.day_type)
    || a.meal_number - b.meal_number).map((m) => `${m.week_day}:${m.day_type}:${m.meal_number}:${m.title}:-:${(m.items ?? [])
      .map((i) => `${i.position}/${i.food_name}/${Number(i.quantity)}/${i.quantity_unit}`).join(';')}`);
  const normalizeQty = (line) => line.replace(/\/(\d+(?:\.\d+)?)\//g, (_, q) => `/${Number(q)}/`);
  const sameRationale = canonical(payload.rationale) === canonical(pr.rationale);
  const v = pr.version;
  const sameDraft = payload.draft.title === v.title && payload.draft.time_zone === v.time_zone && payload.draft.starts_on === v.starts_on
    && Number(payload.draft.target_calories_kcal) === Number(v.target_calories_kcal)
    && Number(payload.draft.target_protein_g) === Number(v.target_protein_g)
    && Number(payload.draft.target_carbs_g) === Number(v.target_carbs_g) && Number(payload.draft.target_fat_g) === Number(v.target_fat_g);
  const sameMeals = meals.length === expectedMeals.length && meals.every((line, i) => normalizeQty(line) === normalizeQty(expectedMeals[i]));
  return { ok: sameRationale && sameDraft && sameMeals, detail: `rationale=${sameRationale} draft=${sameDraft} meals=${sameMeals} (${meals.length}/${expectedMeals.length})`,
    timesUnassigned: meals.every((line) => line.split(':')[4] === '-') };
}
// Paridad de entrenamiento: mismas entradas que el contexto del servidor y mismo instante.
function trainingParity(athlete) {
  const draft = JSON.parse(one(`select to_jsonb(d)::text from private.training_plan_drafts d
    where d.athlete_id = ${lit(athlete)}::uuid and d.state <> 'SUPERSEDED' order by d.created_at desc limit 1`));
  const inputs = JSON.parse(one(`select (private.genesis_training_draft_inputs(ap.id) || jsonb_build_object('age', ap.age, 'gender', ap.gender,
      'trainingSessions', (select sa.answers->>'trainingSessions' from private.nutrition_survey_answers sa where sa.athlete_id = ap.id
        order by sa.revision desc limit 1),
      'currentRoutine', jsonb_build_object('status', coalesce(ap.routine_status, 'NEW'),
        'days', case when jsonb_typeof(ap.training_plan) = 'array' then jsonb_array_length(ap.training_plan) else 0 end)))::text
    from public.athletes_profile ap where ap.id = ${lit(athlete)}::uuid`));
  const result = trainingResult({ inputs, now: draft.rationale.generatedAt });
  const same = canonical(result.plan) === canonical(draft.generated_plan) && canonical(result.rationale) === canonical(draft.rationale)
    && result.status === draft.engine_status && result.engineVersion === draft.engine_version && result.rulesVersion === draft.rules_version;
  return { ok: same, draft, detail: `${result.status}/${draft.engine_status}` };
}
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

async function main() {
  console.log(`F7.6 · borradores de extremo a extremo en ${F0_LAB.id} (cron + Vault + http + Edge Runtime + RPC reales; datos sintéticos)`);
  // --- requisitos
  const ready = one(`select concat_ws('|', to_regclass('private.program_draft_tasks') is not null,
    to_regprocedure('private.genesis_dispatch_program_drafts()') is not null,
    (select processing_enabled from private.program_draft_settings where id),
    (select count(*) from private.program_draft_tasks), (select count(*) from private.nutrition_food_catalog),
    (select count(*) from cron.job where jobname = 'genesis-program-drafts-every-minute'))`);
  if (ready !== 't|t|f|0|26|1') fail(`laboratorio no preparado (${ready}): ejecuta el ciclo de migración y el catálogo de F2.`);
  const ping = await call({}).catch(() => null);
  if (!ping) fail('la función no responde: sírvela con «npx supabase functions serve genesis-program-drafts --workdir .lab/f7lab --no-verify-jwt».');
  check('P.01', 'Función servida: con la clave secreta responde 200, procesamiento apagado y nada reclamado',
    ping.status === 200 && ping.json?.ok === true && ping.json?.enabled === false && ping.json?.claimed === 0, JSON.stringify(ping.json));
  const denied = await Promise.all([call({}, null), call({}, env.ANON_KEY), call({}, env.PUBLISHABLE_KEY)]);
  const get = await call(null, env.SECRET_KEY, 'GET');
  const bad = await Promise.all([call({ limit: 21 }), call({ limit: 2, athlete: 'x' }), call({ limit: '3' })]);
  check('P.02', 'Sin clave, anónima o publicable: 401; GET: 405; cuerpo inválido: 400',
    denied.every((r) => r.status === 401) && get.status === 405 && bad.every((r) => r.status === 400 && r.json?.code === 'PROGRAM_DRAFTS_REQUEST_INVALID'),
    [...denied, get, ...bad].map((r) => r.status).join(','));

  // --- secretos de Vault del disparo (laboratorio; nunca se imprimen)
  for (const [name, value] of [[SECRETS[0], KONG], [SECRETS[1], env.SECRET_KEY]]) {
    const exists = one(`select count(*) from vault.secrets where name = ${lit(name)}`) !== '0';
    if (exists) exec(`select vault.update_secret((select id from vault.secrets where name = ${lit(name)}), ${lit(value)});`);
    else { exec(`select vault.create_secret(${lit(value)}, ${lit(name)});`); createdSecrets.push(name); }
  }
  check('P.03', 'Secretos del disparo en Vault (URL interna del laboratorio y clave secreta), sin imprimirlos',
    one(`select count(*) from vault.decrypted_secrets where name in (${SECRETS.map(lit).join(', ')}) and decrypted_secret <> ''`) === '2');

  // --- alta sintética: el atleta envía y cierra el navegador
  ids = seed(`declare
  ce uuid; cx uuid; a1 uuid; a2 uuid; n1 uuid; t1 uuid; m1 uuid; al uuid; l1 uuid; z1 uuid; out text;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-coach');
  cx := pg_temp.f0_coach('ELITE', '${TAG}-other');
  -- a1: encuesta → programa (ambos servicios) → respuestas de entrenamiento aprobadas.
  a1 := pg_temp.f76_athlete(ce, 'ELITE', '${TAG}-a1');
  ${ok("pg_temp.f0_as(pg_temp.f0_athlete_uid(a1), 'select public.genesis_report_time_zone(''America/Bogota'')::text')", 'a1 zona')}
  ${ok('pg_temp.f76_survey(pg_temp.f0_athlete_uid(a1))', 'a1 encuesta')}
  perform pg_temp.f0_seat(a1);
  ${ok(`pg_temp.f76_training_answers(ce, a1, ${trainingAnswers('INTERMEDIATE', 4, 60, 'Gimnasio completo')})`, 'a1 entrenamiento')}
  -- a2: programa → encuesta (orden inverso).
  a2 := pg_temp.f76_athlete(ce, 'ELITE', '${TAG}-a2', 'MUSCLE_GAIN');
  ${ok("pg_temp.f0_as(pg_temp.f0_athlete_uid(a2), 'select public.genesis_report_time_zone(''Europe/Madrid'')::text')", 'a2 zona')}
  perform pg_temp.f0_seat(a2);
  ${ok(`pg_temp.f76_survey(pg_temp.f0_athlete_uid(a2), pg_temp.f76_answers('{"meals": "4", "foods": "huevo, avena, pollo, arroz, plátano"}'))`, 'a2 encuesta')}
  ${ok(`pg_temp.f76_training_answers(ce, a2, ${trainingAnswers('BEGINNER', 3, 45, 'Mancuernas y bandas elásticas')})`, 'a2 entrenamiento')}
  -- n1: solo nutrición, con restricción reconocida (lácteos).
  n1 := pg_temp.f76_athlete(ce, 'IGNICION', '${TAG}-n1');
  ${ok("pg_temp.f0_as(pg_temp.f0_athlete_uid(n1), 'select public.genesis_report_time_zone(''America/Bogota'')::text')", 'n1 zona')}
  ${ok(`pg_temp.f76_survey(pg_temp.f0_athlete_uid(n1), pg_temp.f76_answers('{"allergies": "Lácteos"}'))`, 'n1 encuesta')}
  perform pg_temp.f76_program(n1, 'NUTRITION');
  -- t1: solo entrenamiento.
  t1 := pg_temp.f76_athlete(ce, 'IGNICION', '${TAG}-t1', 'MUSCLE_GAIN');
  perform pg_temp.f76_program(t1, 'TRAINING');
  ${ok(`pg_temp.f76_training_answers(ce, t1, ${trainingAnswers('ADVANCED', 5, 75, 'Gimnasio completo')})`, 't1 entrenamiento')}
  -- m1: entrenamiento sin respuestas (faltan datos).
  m1 := pg_temp.f76_athlete(ce, 'IGNICION', '${TAG}-m1');
  perform pg_temp.f76_program(m1, 'TRAINING');
  -- al: alergia no reconocida.
  al := pg_temp.f76_athlete(ce, 'IGNICION', '${TAG}-al');
  ${ok("pg_temp.f0_as(pg_temp.f0_athlete_uid(al), 'select public.genesis_report_time_zone(''America/Bogota'')::text')", 'al zona')}
  ${ok(`pg_temp.f76_survey(pg_temp.f0_athlete_uid(al), pg_temp.f76_answers('{"allergies": "Kiwi y lácteos"}'))`, 'al encuesta')}
  perform pg_temp.f76_program(al, 'NUTRITION');
  -- l1: limitación declarada (requiere revisión).
  l1 := pg_temp.f76_athlete(ce, 'IGNICION', '${TAG}-l1');
  perform pg_temp.f76_program(l1, 'TRAINING');
  ${ok(`pg_temp.f76_training_answers(ce, l1, ${trainingAnswers('INTERMEDIATE', 3, 60, 'Gimnasio completo', 'Molestia en la rodilla derecha al sentarme')})`, 'l1 entrenamiento')}
  -- z1: sin zona horaria (ni del plan ni del dispositivo).
  z1 := pg_temp.f76_athlete(ce, 'IGNICION', '${TAG}-z1');
  ${ok('pg_temp.f76_survey(pg_temp.f0_athlete_uid(z1))', 'z1 encuesta')}
  perform pg_temp.f76_program(z1, 'NUTRITION');
  insert into f76e2e_ids values ('ce', ce), ('cx', cx), ('a1', a1), ('a2', a2), ('n1', n1), ('t1', t1), ('m1', m1), ('al', al),
    ('l1', l1), ('z1', z1), ('a1u', pg_temp.f0_athlete_uid(a1)), ('a2u', pg_temp.f0_athlete_uid(a2)),
    ('n1u', pg_temp.f0_athlete_uid(n1));
end`);
  const tasks = Number(one(`select count(*) from private.program_draft_tasks where athlete_id in ${MINE} and state <> 'SUPERSEDED'`));
  check('J.01', 'Envío de encuestas, programas y respuestas: 10 tareas persistentes (una por servicio habilitado), ninguna procesada aún',
    tasks === 10 && pending() === 10, `${tasks} tareas, ${pending()} pendientes`);

  // --- navegador cerrado: solo el disparo programado (cron → Vault → http → función) prepara los borradores
  const enabledAt = one('select clock_timestamp()::text');
  exec('update private.program_draft_settings set processing_enabled = true where id;');
  const idle = await waitIdle('journeys');
  const cronRuns = Number(one(`select count(*) from cron.job_run_details d join cron.job j on j.jobid = d.jobid
    where j.jobname = 'genesis-program-drafts-every-minute' and d.start_time >= ${lit(enabledAt)}::timestamptz and d.status = 'succeeded'`));
  check('J.02', `Navegador cerrado: el disparo programado prepara todo sin ninguna llamada del cliente (${Math.round((report.timings.journeys ?? 0) / 1000)} s, ${cronRuns} disparos)`,
    idle && cronRuns >= 1, `pendientes ${pending()}`);

  const s = (k, service) => state(ids[k], service);
  const a1n = s('a1', 'NUTRITION');
  const a1t = s('a1', 'TRAINING');
  const ver = JSON.parse(one(`select to_jsonb(v)::text from public.athlete_nutrition_plan_versions v where v.id = ${lit(a1n?.ref)}::uuid`) ?? 'null');
  const a1draft = JSON.parse(one(`select to_jsonb(d)::text from private.training_plan_drafts d where d.id = ${lit(a1t?.ref)}::uuid`) ?? 'null');
  check('J.03', 'Ambos servicios (encuesta → programa): nutrición «Listo para revisar» (borrador DRAFT del atleta) y entrenamiento listo',
    a1n?.state === 'READY' && ver?.status === 'DRAFT' && ver?.origin === 'ATHLETE_PROPOSAL' && ver?.authored_by === ids.a1u
      && a1t?.state === 'READY' && Array.isArray(a1draft?.plan) && a1draft.plan.length === 4 && a1draft.rationale?.load === 'COACH_TO_SET',
    JSON.stringify({ a1n, a1t: a1t?.state, plan: a1draft?.plan?.length }));
  const a2n = s('a2', 'NUTRITION');
  const a2t = s('a2', 'TRAINING');
  check('J.04', 'Ambos servicios (programa → encuesta): los dos borradores preparados', a2n?.state === 'READY'
    && ['READY', 'REVIEW_REQUIRED'].includes(a2t?.state) && a2t?.ref, JSON.stringify({ a2n: a2n?.state, a2t }));
  const n1n = s('n1', 'NUTRITION');
  const milk = Number(one(`select count(*) from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id = i.meal_id
    join private.nutrition_food_catalog c on c.name_es = i.food_name where m.version_id = ${lit(n1n?.ref)}::uuid and 'MILK' = any(c.allergens)`));
  const n1items = Number(one(`select count(*) from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id = i.meal_id
    where m.version_id = ${lit(n1n?.ref)}::uuid`));
  check('J.05', 'Solo nutrición con restricción (lácteos): borrador listo sin ningún alimento con lácteos y sin tarea de entrenamiento',
    n1n?.state === 'READY' && n1items > 0 && milk === 0 && s('n1', 'TRAINING') === null, JSON.stringify({ n1n: n1n?.state, milk, n1items }));
  const t1t = s('t1', 'TRAINING');
  check('J.06', 'Solo entrenamiento: borrador preparado y sin tarea de nutrición', ['READY', 'REVIEW_REQUIRED'].includes(t1t?.state) && t1t?.ref
    && s('t1', 'NUTRITION') === null, JSON.stringify(t1t));
  const m1t = s('m1', 'TRAINING');
  check('J.07', 'Entrenamiento sin respuestas: «Faltan datos» con los cuatro campos indispensables y sin plan',
    m1t?.state === 'MISSING_DATA' && ['experience', 'daysPerWeek', 'sessionMinutes', 'equipment'].every((f) => m1t.missing.includes(f)), JSON.stringify(m1t));
  const aln = s('al', 'NUTRITION');
  check('J.08', 'Alergia no reconocida: «Faltan datos: aclaración de alergia» y ningún plan preparado',
    aln?.state === 'MISSING_DATA' && aln.missing.includes('allergyClarification')
      && one(`select count(*) from public.athlete_nutrition_plans pl join public.athlete_nutrition_plan_versions v on v.plan_id = pl.id
        where pl.athlete_id = ${lit(ids.al)}::uuid`) === '0', JSON.stringify(aln));
  const l1t = s('l1', 'TRAINING');
  const l1draft = JSON.parse(one(`select to_jsonb(d)::text from private.training_plan_drafts d where d.id = ${lit(l1t?.ref)}::uuid`) ?? 'null');
  check('J.09', 'Limitación declarada: «Requiere revisión» con el motivo y un plan editable', l1t?.state === 'REVIEW_REQUIRED'
    && (l1draft?.rationale?.reviewReasons ?? []).includes('LIMITATIONS_REPORTED') && Array.isArray(l1draft?.plan), JSON.stringify(l1t));
  const z1n = s('z1', 'NUTRITION');
  check('J.10', 'Sin zona horaria: «Faltan datos: zona horaria» (no se inventa)', z1n?.state === 'MISSING_DATA' && z1n.reason === 'TIME_ZONE',
    JSON.stringify(z1n));

  // --- paridad con el motor del navegador (Node) para lo que preparó la función (Deno)
  const p1 = nutritionParity(ids.a1, ids.a1u);
  const p2 = nutritionParity(ids.a2, ids.a2u);
  const p3 = nutritionParity(ids.n1, ids.n1u);
  check('J.11', 'Paridad de nutrición: explicación, cifras, días, comidas, alimentos y porciones idénticos al cálculo del navegador',
    p1.ok && p2.ok && p3.ok, [p1.detail, p2.detail, p3.detail].join(' | '));
  check('J.12', 'Horarios desconocidos: ninguna comida con hora asignada', p1.timesUnassigned && p2.timesUnassigned && p3.timesUnassigned);
  const tp = ['a1', 'a2', 't1', 'l1'].map((k) => trainingParity(ids[k]));
  check('J.13', 'Paridad de entrenamiento: plan, explicación y estado idénticos al motor de src con las mismas entradas',
    tp.every((r) => r.ok), tp.map((r) => r.detail).join(' | '));
  check('J.14', 'El perfil del atleta no cambia: sin rutina nueva ni estado de rutina tocado (el procesador solo prepara)',
    one(`select count(*) from public.athletes_profile where id in ${MINE} and (training_plan is not null or coalesce(routine_status, 'NEW') <> 'NEW')`) === '0'
      && one(`select count(*) from public.athlete_nutrition_plans where athlete_id in ${MINE} and active_version_id is not null`) === '0');

  // --- «Hoy»
  const today = json(asUser(ids.ce, `select public.genesis_coach_triage('READ', '{"state":"OPEN"}'::jsonb)::text`));
  const cards = (today?.cards ?? []).filter((c) => Object.values(ids).includes(c.athlete?.id));
  const drafts = cards.filter((c) => c.category === 'PROGRAM_DRAFT');
  const a1card = drafts.find((c) => c.athlete.id === ids.a1);
  check('J.15', '«Hoy»: una tarjeta PROGRAM_DRAFT por atleta (8), sin PROPOSAL duplicada, con el estado de cada servicio y su borrador',
    drafts.length === 8 && !cards.some((c) => c.category === 'PROPOSAL') && new Set(drafts.map((c) => c.athlete.id)).size === 8
      && a1card?.kind === 'READY' && (a1card?.evidence?.services ?? []).length === 2
      && a1card.evidence.services.every((x) => x.ref && x.state === 'READY'),
    JSON.stringify(drafts.map((c) => `${c.kind}:${(c.evidence?.services ?? []).map((x) => x.state).join('+')}`)));

  // --- dos procesadores a la vez (más el disparo programado)
  const concurrency = seed(`declare ce uuid := '${ids.ce}'::uuid; a uuid; i integer; out text;
begin
  for i in 1..12 loop
    a := pg_temp.f76_athlete(ce, 'IGNICION', '${TAG}-c' || i);
    ${ok("pg_temp.f0_as(pg_temp.f0_athlete_uid(a), 'select public.genesis_report_time_zone(''America/Bogota'')::text')", 'c zona')}
    ${ok('pg_temp.f76_survey(pg_temp.f0_athlete_uid(a))', 'c encuesta')}
    perform pg_temp.f76_program(a, 'NUTRITION');
    insert into f76e2e_ids values ('c' || i, a);
  end loop;
end`);
  const t0 = Date.now();
  const [r1, r2] = await Promise.all([call({ limit: 20 }), call({ limit: 20 })]);
  report.timings.concurrentCalls = Date.now() - t0;
  const idle2 = await waitIdle('concurrency');
  const cIds = Object.values(concurrency).map(lit).join(', ');
  const cStats = one(`select concat_ws('|', count(*) filter (where t.state = 'DONE' and t.outcome = 'READY'), count(*),
      max(t.attempts), (select count(*) from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans pl on pl.id = v.plan_id
        where pl.athlete_id in (${cIds})),
      (select count(*) from private.nutrition_proposals p where p.athlete_id in (${cIds}) and p.state = 'READY'))
    from private.program_draft_tasks t where t.athlete_id in (${cIds}) and t.state <> 'SUPERSEDED'`);
  const responses = [r1, r2];
  const leaked = responses.some((r) => Object.values(ids).concat(Object.values(concurrency)).some((id) => JSON.stringify(r.json).includes(id)));
  check('J.16', `Dos procesadores a la vez: 12 tareas, cada una una sola vez (un intento, una versión por propuesta) en ${Math.round(report.timings.concurrentCalls / 1000)} s`,
    idle2 && responses.every((r) => r.status === 200 && r.json?.ok === true && !r.json?.errors) && cStats === '12|12|1|12|12'
      && responses.reduce((n, r) => n + (r.json?.claimed ?? 0), 0) <= 12,
    `${cStats} · ${responses.map((r) => JSON.stringify(r.json)).join(' / ')}`);
  check('J.17', 'Las respuestas de la función solo traen recuentos y códigos (sin identificadores de atletas)', !leaked
    && responses.every((r) => Object.keys(r.json ?? {}).every((k) => ['ok', 'enabled', 'claimed', 'outcomes', 'errors', 'elapsedMs'].includes(k))));

  // --- caída a mitad del trabajo: arriendo tomado y nunca devuelto
  const crash = seed(`declare ce uuid := '${ids.ce}'::uuid; k uuid; t private.program_draft_tasks; claim jsonb; out text;
begin
  k := pg_temp.f76_athlete(ce, 'IGNICION', '${TAG}-k1');
  ${ok("pg_temp.f0_as(pg_temp.f0_athlete_uid(k), 'select public.genesis_report_time_zone(''America/Bogota'')::text')", 'k zona')}
  ${ok('pg_temp.f76_survey(pg_temp.f0_athlete_uid(k))', 'k encuesta')}
  perform pg_temp.f76_program(k, 'NUTRITION');
  t := pg_temp.f76_task(k, 'NUTRITION');
  claim := pg_temp.f76_claim(t.id);
  update private.program_draft_tasks set lease_expires_at = clock_timestamp() - interval '1 second' where id = t.id;
  insert into f76e2e_ids values ('k1', k), ('k1task', t.id);
end`);
  const idle3 = await waitIdle('crash');
  const kStats = one(`select concat_ws('|', t.state, t.outcome, t.attempts, (select count(*) from public.athlete_nutrition_plan_versions v
      join public.athlete_nutrition_plans pl on pl.id = v.plan_id where pl.athlete_id = t.athlete_id))
    from private.program_draft_tasks t where t.id = ${lit(crash.k1task)}::uuid`);
  check('J.18', `Caída a mitad del trabajo: el arriendo vence, la tarea vuelve con espera y se completa una sola vez (${Math.round((report.timings.crash ?? 0) / 1000)} s)`,
    idle3 && kStats === 'DONE|READY|2|1', kStats);

  // --- revisión y aprobación por el coach; lo que ve el atleta
  const read = json(asUser(ids.ce, `select public.genesis_program_drafts('READ', ${lit(ids.a1)}::uuid)::text`));
  check('J.19', 'Detalle del coach: respuestas usadas, resumen semanal y plan actual por servicio (EDITOR)',
    read?.access === 'EDITOR' && read?.nutrition?.answers?.meals === '3' && Array.isArray(read?.training?.draft?.plan)
      && read?.training?.inputs?.training?.experience === 'INTERMEDIATE', JSON.stringify(read).slice(0, 300));
  const foreign = asUser(ids.cx, `select public.genesis_program_drafts('READ', ${lit(ids.a1)}::uuid)::text`);
  check('J.20', 'Coach ajeno: sin acceso (42501)', foreign.startsWith('ERR:42501'), foreign);
  const approveN = asUser(ids.ce, `select public.genesis_program_drafts('APPROVE_NUTRITION', ${lit(ids.a1)}::uuid,
    ${lit(JSON.stringify({ versionId: ver.id, expectedRevision: ver.draft_revision }))}::jsonb)::text`, { commit: true });
  const approveT = asUser(ids.ce, `select public.genesis_program_drafts('APPROVE_TRAINING', ${lit(ids.a1)}::uuid,
    ${lit(JSON.stringify({ draftId: a1draft.id, expectedRevision: a1draft.revision, note: 'Revisado en el E2E' }))}::jsonb)::text`, { commit: true });
  const program = one(`select id from public.athlete_programs where athlete_id = ${lit(ids.a1)}::uuid order by created_at desc limit 1`);
  const effective = asUser(ids.a1u, `select public.genesis_get_effective_nutrition_plan(${lit(program)}::uuid, 'EVERY_DAY')::text`);
  const profile = one(`select concat_ws('|', routine_status, md5(training_plan::text) = md5(${lit(JSON.stringify(a1draft.plan))}::jsonb::text))
    from public.athletes_profile where id = ${lit(ids.a1)}::uuid`);
  check('J.21', 'Aprobación explícita por plan: el atleta ve la nutrición aprobada como vigente y su rutina es el plan revisado',
    approveN.startsWith('OK:') && approveT.startsWith('OK:') && effective.includes(ver.id) && profile === 'APPROVED|t'
      && one(`select count(*) from private.program_draft_approvals where athlete_id = ${lit(ids.a1)}::uuid and approved_by = ${lit(ids.ce)}::uuid`) === '2',
    `${approveN.slice(0, 120)} / ${approveT.slice(0, 120)} / ${effective.slice(0, 160)} / ${profile}`);
  const after = json(asUser(ids.ce, `select public.genesis_coach_triage('READ', '{"state":"OPEN"}'::jsonb)::text`));
  check('J.22', 'Tras aprobar los dos planes, la tarjeta del atleta desaparece de «Hoy»',
    !(after?.cards ?? []).some((c) => c.athlete?.id === ids.a1 && c.category === 'PROGRAM_DRAFT'));
}

function cleanup() {
  try {
    exec('update private.program_draft_settings set processing_enabled = false where id;');
    for (const name of createdSecrets) exec(`delete from vault.secrets where name = ${lit(name)};`);
    exec(`begin;
delete from private.triage_decisions where athlete_id in ${MINE};
delete from auth.users where email like '%${TAG}%';
commit;`);
    const left = one(`select (select count(*) from auth.users where email like '%${TAG}%') + (select count(*) from private.program_draft_tasks)
      + (select count(*) from private.training_plan_drafts) + (select count(*) from private.program_draft_approvals)
      + (select count(*) from private.athlete_reported_time_zones)`);
    const off = one('select processing_enabled::text from private.program_draft_settings where id');
    console.log(left === '0' && off === 'false'
      ? `  Limpieza: cuentas y filas ${TAG} eliminadas (quedan 0), procesamiento apagado${createdSecrets.length ? ', secretos de la prueba retirados' : ''}.`
      : `  Limpieza incompleta (quedan ${left}, procesamiento ${off}).`);
  } catch (error) {
    console.log(`  Limpieza con error: ${String(error?.message).slice(0, 200)}`);
  }
}

try {
  await main();
} catch (error) {
  check('J.ERR', 'La prueba terminó sin excepción', false, error?.message);
} finally {
  cleanup();
}
const failed = results.filter((r) => !r.ok).length;
mkdirSync(resolve(REPO, '.lab/f7'), { recursive: true });
writeFileSync(resolve(REPO, '.lab/f7/f76-drafts-e2e.json'), `${JSON.stringify({ ...report, results }, null, 2)}\n`);
console.log(`F7.6 E2E · ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
process.exit(failed ? 1 : 0);
