// F5.7 · EXPLAIN (ANALYZE, BUFFERS) en Docker genesis-f5 con la escala conservada
// (GENESIS_LAB=genesis-f5 F5_SCALE_SEED_ONLY=1 F5_SCALE_KEEP=1 node scripts/lab/f5-scale.mjs).
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-coverage-explain.mjs
// 1) La consulta de private.genesis_triage_coverage_days (texto EXACTO de F4, con $1..$3 en lugar de p_athlete, p_from y p_to),
//    preparada, para 3 atletas Élite de la escala y la ventana de la tendencia (dos semanas ISO cerradas):
//    - plan personalizado: el que F4 vuelve a construir en CADA llamada desde coverage_trend (100 por lectura a 149 atletas);
//    - plan genérico: el que PL/pgSQL (F5.7) reutiliza en la sesión tras 5 llamadas.
//    Se informan planificación, ejecución, búferes y la forma del plan (tipos de nodo y relaciones).
// 2) La lectura READ completa del coach de escala (rol authenticated, sus claims) con F5.7 y con F4 en la MISMA transacción
//    (la versión se cambia con la migración o su reversión, que se comprueban a sí mismas): ejecución y búferes.
// Todo en una transacción que se revierte; no cambia datos ni catálogo.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';
import { f4CoverageDaysBlock } from './f5-build-coverage-migration.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('usa GENESIS_LAB=genesis-f5');
const REPS = 3;
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const bodyOf = (path) => text(path).split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIGRATION = bodyOf('supabase/migrations/20261205040000_genesis_f5_triage_coverage_plan.sql');
const REVERT = bodyOf('supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql');
const F57_MD5 = '957beb27a9f7aa393259c61705f00dc9';
const FN_MD5 = "md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure), chr(13), ''))";
const installed = queryLocal(`select ${FN_MD5}`)[0][0] === F57_MD5 ? 'F57' : 'F4';

// Consulta de F4 con parámetros posicionales (se comprueba que se sustituyen todas las apariciones).
const block = f4CoverageDaysBlock();
let query = block.slice(block.indexOf('as $$\n') + 'as $$\n'.length, block.lastIndexOf('\n$$;'));
const counts = {};
for (const [name, pos] of [['p_athlete', '$1'], ['p_from', '$2'], ['p_to', '$3']]) {
  counts[name] = (query.match(new RegExp(`\\b${name}\\b`, 'g')) ?? []).length;
  query = query.replace(new RegExp(`\\b${name}\\b`, 'g'), pos);
}
if (/\bp_(athlete|from|to)\b/.test(query) || !counts.p_athlete || !counts.p_from || !counts.p_to) fail('sustitución de parámetros incompleta');
const queryMd5 = createHash('md5').update(query).digest('hex');

const coach = queryLocal("select u.id from public.users_master u where u.email = 'f0-f5scale-coach@example.test'")[0]?.[0];
if (!coach) fail('no hay coach de escala (F5_SCALE_SEED_ONLY=1 F5_SCALE_KEEP=1 node scripts/lab/f5-scale.mjs).');
const athletes = queryLocal(`select z.athlete_id, (now() at time zone z.zone)::date - (extract(isodow from (now() at time zone z.zone)::date)::integer - 1)
from private.genesis_triage_zones(array(select ap.id from public.athletes_profile ap join public.users_master u on u.id = ap.user_id
  where u.email like 'f0-f5scale-%' and upper(ap.b2c_plan) = 'ELITE')) z order by z.athlete_id limit 3`)
  .map(([id, mon]) => ({ id, mon }));
if (athletes.length !== 3) fail('faltan atletas Élite de escala');

const day = (iso, delta) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + delta); return d.toISOString().slice(0, 10); };
const explainCov = (label, a) => `\\echo ==${label}
explain (analyze, buffers, format json) execute f5x_cov('${a.id}', '${day(a.mon, -14)}', '${day(a.mon, -1)}');`;
const explainRead = (label) => `set local role authenticated;
\\echo ==${label}
explain (analyze, buffers, format json) select public.genesis_coach_triage('READ', '{}'::jsonb);
reset role;`;
const TO = (target) => (target === 'F57'
  ? `${MIGRATION}\ndrop table f5_coverage_data_before, f5_coverage_acl_before, f5_coverage_outputs_before, f5_coverage_outputs_after;`
  : `${REVERT}\ndrop table f5_coverage_revert_data_before, f5_coverage_revert_acl_before, f5_coverage_revert_outputs_before, f5_coverage_revert_outputs_after;`);
const other = installed === 'F57' ? 'F4' : 'F57';

const parts = ['begin;', `prepare f5x_cov(uuid, date, date) as\n${query}`];
athletes.forEach((a, i) => {
  parts.push('set local plan_cache_mode = force_custom_plan;');
  for (let k = 0; k <= REPS; k += 1) parts.push(explainCov(`COV|custom|${i + 1}|${k}`, a));
  parts.push('set local plan_cache_mode = force_generic_plan;');
  for (let k = 0; k <= REPS; k += 1) parts.push(explainCov(`COV|generic|${i + 1}|${k}`, a));
});
parts.push('set local plan_cache_mode = auto;', 'deallocate f5x_cov;');
parts.push(`do $c$ begin perform set_config('request.jwt.claims', json_build_object('sub', '${coach}', 'role', 'authenticated', 'aal', 'aal1',
  'session_id', (select s.id from auth.sessions s where s.user_id = '${coach}' order by s.created_at limit 1))::text, true); end $c$;`);
for (const [phase, target] of [[1, installed], [2, other], [3, installed]]) {
  if (phase > 1) parts.push(`\\echo ==SKIP|${phase}`, TO(target));
  for (let k = 0; k <= REPS; k += 1) parts.push(explainRead(`READ|${target}#${phase}|${k}`));
}
parts.push('\\echo ==END', 'rollback;');

console.log(`F5.7 · EXPLAIN (ANALYZE, BUFFERS) en Docker ${F0_LAB.id} (instalada: ${installed}; ${REPS} medidas tras 1 de calentamiento)`);
const r = psqlLocal(parts.join('\n'), { single: false, tuples: true });
if (r.status !== 0) fail(`EXPLAIN no terminó: ${r.stderr.split('\n').filter((l) => /ERROR|GENESIS_/.test(l)).join(' ').slice(0, 600)}`);

// Bloques ==etiqueta seguidos del JSON de EXPLAIN.
const blocks = {};
let current = null;
for (const line of r.stdout.split('\n')) {
  if (line.startsWith('==')) { current = line.slice(2); blocks[current] = []; continue; }
  if (current) blocks[current].push(line);
}
const shape = (node, out = []) => {
  out.push(`${node['Node Type']}${node['Relation Name'] ? `:${node['Relation Name']}` : ''}${node['Index Name'] ? `/${node['Index Name']}` : ''}`);
  for (const child of node.Plans ?? []) shape(child, out);
  return out;
};
const parsed = Object.fromEntries(Object.entries(blocks).filter(([k]) => k !== 'END' && !k.startsWith('SKIP')).map(([k, lines]) => {
  const j = JSON.parse(lines.join('\n'))[0];
  const nodes = shape(j.Plan);
  return [k, { planningMs: j['Planning Time'] ?? 0, executionMs: j['Execution Time'], sharedHit: j.Plan['Shared Hit Blocks'],
    sharedRead: j.Plan['Shared Read Blocks'], tempWritten: j.Plan['Temp Written Blocks'], rows: j.Plan['Actual Rows'],
    planShapeMd5: createHash('md5').update(nodes.join('>')).digest('hex'), planNodes: nodes.length, shape: nodes }];
}));
const mean = (xs) => +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2);
const warm = (prefix) => Object.entries(parsed).filter(([k]) => k.startsWith(prefix) && !k.endsWith('|0')).map(([, v]) => v);
const coverage = {};
for (const mode of ['custom', 'generic']) {
  coverage[mode] = athletes.map((a, i) => {
    const xs = warm(`COV|${mode}|${i + 1}|`);
    return { athlete: i + 1, planningMs: mean(xs.map((x) => x.planningMs)), executionMs: mean(xs.map((x) => x.executionMs)),
      sharedHit: [...new Set(xs.map((x) => x.sharedHit))], sharedRead: [...new Set(xs.map((x) => x.sharedRead))], rows: [...new Set(xs.map((x) => x.rows))],
      planShapes: [...new Set(xs.map((x) => x.planShapeMd5))], planNodes: xs[0].planNodes };
  });
}
const sameShape = coverage.custom.every((c, i) => c.planShapes.length === 1 && coverage.generic[i].planShapes.length === 1
  && c.planShapes[0] === coverage.generic[i].planShapes[0]);
const read = {};
for (const label of [`${installed}#1`, `${other}#2`, `${installed}#3`]) {
  const xs = warm(`READ|${label}|`);
  read[label] = { executionMs: mean(xs.map((x) => x.executionMs)), samples: xs.map((x) => +x.executionMs.toFixed(1)),
    sharedHit: [...new Set(xs.map((x) => x.sharedHit))], sharedRead: [...new Set(xs.map((x) => x.sharedRead))], tempWritten: [...new Set(xs.map((x) => x.tempWritten))] };
}
const readBy = (v) => Object.entries(read).filter(([k]) => k.startsWith(`${v}#`)).map(([, x]) => x);
const report = {
  at: new Date().toISOString(), lab: F0_LAB.id, installedAtStart: installed, reps: REPS,
  coverageQuery: { source: 'texto exacto de F4 (20261202203000) con $1..$3', md5: queryMd5, substitutions: counts,
    window: 'dos semanas ISO cerradas (lunes −14 a lunes −1), como coverage_trend', custom: coverage.custom, generic: coverage.generic,
    sameShapeCustomVsGeneric: sameShape, shapeCustom: parsed['COV|custom|1|1']?.shape, shapeGeneric: parsed['COV|generic|1|1']?.shape,
    note: 'la salida es la misma con cualquiera de los dos planes (equivalencia y suite C.08, 30 llamadas en una sesión: 5 personalizadas y el resto genéricas)' },
  read: { note: 'EXPLAIN (ANALYZE, BUFFERS) de la lectura READ completa; los búferes incluyen las funciones anidadas', phases: read,
    f4MeanMs: mean(readBy('F4').map((x) => x.executionMs)), f57MeanMs: mean(readBy('F57').map((x) => x.executionMs)) },
};
mkdirSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab'), { recursive: true });
writeFileSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab/f5.7-explain.json'), `${JSON.stringify(report, null, 2)}\n`);
for (const mode of ['custom', 'generic']) {
  for (const c of coverage[mode]) console.log(`  coverage_days atleta ${c.athlete} · plan ${mode === 'custom' ? 'personalizado' : 'genérico'}: planificación ${c.planningMs} ms · ejecución ${c.executionMs} ms · búferes ${c.sharedHit.join('/')} (leídos ${c.sharedRead.join('/')}) · ${c.planNodes} nodos · forma ${c.planShapes.map((s) => s.slice(0, 8)).join('/')}`);
}
console.log(`  misma forma de plan personalizado y genérico: ${sameShape ? 'sí' : 'NO'}`);
for (const [label, x] of Object.entries(read)) console.log(`  READ ${label}: ejecución media ${x.executionMs} ms (${x.samples.join(', ')}) · búferes ${x.sharedHit.join('/')} (leídos ${x.sharedRead.join('/')}, temporales ${x.tempWritten.join('/')})`);
