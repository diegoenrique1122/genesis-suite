// F5.7 · Benchmark de Docker antes/después (cobertura de F4 frente a F5.7) con el arnés de escala de F5 (scripts/lab/f5-scale.mjs),
// en corridas INDEPENDIENTES y alternadas para no favorecer a ninguna versión: F4 → F5.7 → F4 → F5.7 (F5_COVERAGE_AB_ROUNDS=2).
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-coverage-scale-ab.mjs
// Escenario congelado (se fija ANTES de medir y no cambia): coach Élite con 105 y con 149 atletas activos (siembra de F5:
// 9 semanas × 4 sesiones × 6 ejercicios × 4 series, 60 días de F3, chat y propuestas); por tamaño: 1 lectura en frío tras
// reiniciar el contenedor de la base, 3 de calentamiento y 30 secuenciales por HTTP real (PostgREST, JWT del coach), 4 clientes
// × 10 concurrentes, página por defecto (25), tiempo agotado a 10 s. Cada corrida siembra, mide y limpia (comprobado).
// Antes de cada corrida se fija la versión con la migración o su reversión (que se comprueban a sí mismas) y se anota la carga
// de la máquina virtual de Docker (otros laboratorios). Todas las corridas se informan; ninguna se descarta.
// Termina con F5.7 aplicada.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('usa GENESIS_LAB=genesis-f5');
const ROUNDS = Number(process.env.F5_COVERAGE_AB_ROUNDS ?? 2);
const RUNS = 30;
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const MIGRATION = text('supabase/migrations/20261205040000_genesis_f5_triage_coverage_plan.sql');
const REVERT = text('supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql');
const F57_MD5 = '957beb27a9f7aa393259c61705f00dc9';
const FN_MD5 = "md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure), chr(13), ''))";
const version = () => (queryLocal(`select ${FN_MD5}`)[0][0] === F57_MD5 ? 'F57' : 'F4');
const setVersion = (target) => {
  if (version() === target) return;
  const r = psqlLocal(target === 'F57' ? MIGRATION : REVERT, { single: false, tuples: true });
  if (r.status !== 0 || version() !== target) fail(`no se pudo fijar ${target}: ${r.stderr.slice(0, 300)}`);
};
const dockerLoad = () => spawnSync('docker', ['stats', '--no-stream', '--format', '{{.Name}} {{.CPUPerc}}'], { encoding: 'utf8' }).stdout
  .split('\n').filter(Boolean).map((l) => { const [name, cpu] = l.split(' '); return { name, cpu: Number(cpu.replace('%', '')) }; })
  .filter((x) => x.cpu >= 1).sort((a, b) => b.cpu - a.cpu).slice(0, 6);

const order = [];
for (let i = 0; i < ROUNDS; i += 1) order.push('F4', 'F57');
const runs = [];
console.log(`F5.7 · benchmark Docker antes/después: ${order.join(' → ')} (${RUNS} lecturas secuenciales por tamaño)`);
for (const [i, target] of order.entries()) {
  setVersion(target);
  const load = dockerLoad();
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [resolve(REPO, 'scripts/lab/f5-scale.mjs')], { cwd: REPO, encoding: 'utf8',
    env: { ...process.env, GENESIS_LAB: 'genesis-f5', F5_SCALE_RUNS: String(RUNS) }, maxBuffer: 16 * 1024 * 1024 });
  const result = JSON.parse(readFileSync(resolve(REPO, '.lab/f5/scale-result.json'), 'utf8'));
  const checks = (r.stdout.match(/F5 · escala: (\d+)\/(\d+) correctas/) ?? []).slice(1).map(Number);
  runs.push({ index: i + 1, version: target, exit: r.status, checks: { ok: checks[0], total: checks[1] }, seconds: +((Date.now() - t0) / 1000).toFixed(0),
    dockerLoadBefore: load, hardware: result.hardware, sizes: result.sizes });
  const line = (n) => { const s = result.sizes?.[n]; return s ? `${n}: media ${s.triage.mean.toFixed(0)} · p95 ${s.triage.p95.toFixed(0)} · máx ${s.triage.max.toFixed(0)} ms · frío ${s.cold.triageMs.toFixed(0)} · 4×10 media ${s.concurrent.mean.toFixed(0)} ms · errores ${s.triageErrors}` : `${n}: sin datos`; };
  console.log(`  ${i + 1}. ${target}: ${line(105)} | ${line(149)} · ${checks.join('/')} · carga previa ${load.map((x) => `${x.name.replace('supabase_', '')} ${x.cpu}%`).join(', ') || '< 1 %'}`);
}
setVersion('F57');
const agg = (target, n, key) => runs.filter((x) => x.version === target && x.sizes?.[n]).map((x) => x.sizes[n][key]);
const summary = {};
for (const target of ['F4', 'F57']) {
  summary[target] = {};
  for (const n of [105, 149]) {
    const seq = agg(target, n, 'triage');
    summary[target][n] = {
      runs: seq.length, means: seq.map((s) => +s.mean.toFixed(1)), p95s: seq.map((s) => +s.p95.toFixed(1)), maxes: seq.map((s) => +s.max.toFixed(1)),
      worstMean: +Math.max(...seq.map((s) => s.mean)).toFixed(1), worstMax: +Math.max(...seq.map((s) => s.max)).toFixed(1),
      cold: agg(target, n, 'cold').map((c) => +c.triageMs.toFixed(1)),
      concurrentMeans: agg(target, n, 'concurrent').map((s) => +s.mean.toFixed(1)),
      errors: agg(target, n, 'triageErrors').reduce((a, b) => a + b, 0) + agg(target, n, 'concurrentErrors').reduce((a, b) => a + b, 0),
      timeouts: agg(target, n, 'triageTimeouts').reduce((a, b) => a + b, 0) + agg(target, n, 'concurrentTimeouts').reduce((a, b) => a + b, 0),
      sqlMeans: agg(target, n, 'sqlTriage').map((s) => +s.mean.toFixed(1)),
    };
  }
}
const accepted = [105, 149].every((n) => summary.F57[n].runs === ROUNDS && summary.F57[n].worstMean < 1000 && summary.F57[n].worstMax < 2000
  && summary.F57[n].errors === 0 && summary.F57[n].timeouts === 0);
const report = { at: new Date().toISOString(), lab: F0_LAB.id, order, rounds: ROUNDS, sequentialRuns: RUNS,
  criterion: 'F5.7, cada corrida y tamaño: media HTTP < 1 000 ms, ninguna muestra > 2 000 ms, 0 errores y 0 tiempos agotados',
  accepted, summary, runs };
mkdirSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab'), { recursive: true });
writeFileSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab/f5.7-scale-ab.json'), `${JSON.stringify(report, null, 2)}\n`);
for (const n of [105, 149]) {
  console.log(`  ${n} atletas · F4 medias ${summary.F4[n].means.join(' / ')} ms → F5.7 medias ${summary.F57[n].means.join(' / ')} ms (peor máx F5.7 ${summary.F57[n].worstMax} ms; errores ${summary.F57[n].errors}, agotados ${summary.F57[n].timeouts})`);
}
console.log(`F5.7 · criterio en Docker: ${accepted ? 'CUMPLIDO' : 'NO cumplido'}`);
process.exit(accepted && runs.every((x) => x.exit === 0) ? 0 : 1);
