// EVAL.5 · Ciclo aplicar → reaplicar → revertir → revertir → reaplicar de 20261204234500_genesis_evaluation_answers_contract
// en Docker.   GENESIS_LAB=genesis-f4 node scripts/lab/eval-answers-migration-cycle.mjs
// Parte del catálogo del laboratorio con EVAL aplicada (el mismo estado que revisión) y comprueba:
//   - la reversión devuelve la huella EXACTA del estado EVAL (funciones, políticas, permisos, índices, columnas y Storage);
//   - las guardas se niegan a aplicar dos veces o revertir dos veces sin cambiar nada;
//   - con una definición divergente instalada, la migración se niega (huella de las tres funciones sustituidas);
//   - ni la migración ni la reversión cambian datos; reaplicar deja la misma huella que la primera aplicación.
// Termina con EVAL.5 aplicada (el laboratorio queda como revisión tras instalarla).
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f4') fail('el ciclo de EVAL.5 se ejecuta en el laboratorio genesis-f4 (GENESIS_LAB=genesis-f4).');
const NAME = '20261204234500_genesis_evaluation_answers_contract';
// Texto canónico (blob de Git del árbol de trabajo indexado o de HEAD): sin CR, igual que el que se instala.
const gitText = (path) => {
  try { return execFileSync('git', ['show', `:${path}`], { cwd: REPO, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }); }
  catch { return execFileSync('git', ['show', `HEAD:${path}`], { cwd: REPO, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }); }
};
const MIGRATION = gitText(`supabase/migrations/${NAME}.sql`);
const REVERT = gitText(`supabase/rollbacks/${NAME}.revert.sql`);
const FP = gitText('scripts/lab/f3-fingerprint.sql').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ');
const DATA_HASH = `select md5(concat_ws('|',
  (select string_agg(to_jsonb(s)::text, ',' order by s.athlete_id, s.revision) from private.nutrition_survey_answers s),
  (select string_agg(to_jsonb(r)::text, ',' order by r.athlete_id) from private.nutrition_survey_requests r),
  (select string_agg(to_jsonb(q)::text, ',' order by q.id) from private.protocol_reassessment_requests q),
  (select string_agg(to_jsonb(g)::text, ',' order by g.id) from private.athlete_goal_changes g),
  (select string_agg(to_jsonb(p)::text, ',' order by p.id) from private.nutrition_proposals p),
  (select string_agg(concat_ws(':', a.id, a.goal, a.routine_status, a.is_onboarded, md5(coalesce(a.training_plan::text, ''))), ',' order by a.id) from public.athletes_profile a),
  (select count(*) from public.system_notifications)::text))`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const fingerprint = () => queryLocal(FP.replace(/\s+/g, ' '))[0].join('|');
const data = () => queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0];
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const evalApplied = () => queryLocal("select to_regprocedure('private.genesis_evaluation_summary(uuid)') is not null")[0][0] === 't';
const applied = () => queryLocal("select to_regprocedure('private.genesis_reassessment_answers(jsonb,jsonb,text)') is not null")[0][0] === 't';

let base = null;
let state = null;
try {
  console.log(`EVAL.5 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (!evalApplied()) fail('EVAL (20261204230000) no está aplicada en el laboratorio: EVAL.5 la requiere.');
  if (applied()) {
    const r = run(REVERT);
    if (r.status !== 0) fail(`no se pudo partir de la base (reversión): ${r.stderr.slice(0, 300)}`);
  }
  base = fingerprint();
  const dataBase = data();
  check('C.1', 'Base: EVAL aplicada y EVAL.5 ausente; se toma la huella del catálogo y de los datos', evalApplied() && !applied(), base);

  let r = run(MIGRATION);
  state = fingerprint();
  check('C.2', 'Aplicar sobre la base: correcto (huella de las tres funciones comprobada en el preflight y aserciones)', r.status === 0 && applied() && state !== base, r.stderr);
  check('C.2b', 'Aplicar no cambia datos', data() === dataBase);
  r = run(MIGRATION);
  check('C.3', 'Aplicar otra vez: rechazado (GENESIS_EVAL_ANSWERS_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_EVAL_ANSWERS_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(REVERT);
  check('C.4', 'Revertir: huella EXACTA del estado EVAL (definiciones restauradas y función nueva retirada)', r.status === 0 && fingerprint() === base && !applied(), r.stderr || fingerprint());
  check('C.4b', 'Revertir no cambia datos', data() === dataBase);
  r = run(REVERT);
  check('C.5', 'Revertir otra vez: rechazado (GENESIS_EVAL_ANSWERS_NOT_APPLIED) sin cambios', r.status !== 0 && /GENESIS_EVAL_ANSWERS_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, r.stderr);
  const drift = run(`begin; create or replace function private.genesis_protocol_training_base(p_answers jsonb) returns jsonb language sql immutable set search_path = '' as $$ select '{}'::jsonb $$;
    ${MIGRATION.replace(/^\s*begin;\s*$/m, '').replace(/^\s*commit;\s*$/m, '')} rollback;`);
  check('C.6', 'Catálogo divergente (otra definición instalada): la migración se niega (GENESIS_EVAL_ANSWERS_BASELINE_MISMATCH)',
    drift.status !== 0 && /GENESIS_EVAL_ANSWERS_BASELINE_MISMATCH/.test(drift.stderr) && fingerprint() === base, drift.stderr);
  const noEval = run(`begin; drop function private.genesis_evaluation_summary(uuid);
    ${MIGRATION.replace(/^\s*begin;\s*$/m, '').replace(/^\s*commit;\s*$/m, '')} rollback;`);
  check('C.6b', 'Sin EVAL: la migración se niega (GENESIS_EVAL_ANSWERS_REQUIRES_EVAL)',
    noEval.status !== 0 && /GENESIS_EVAL_ANSWERS_REQUIRES_EVAL/.test(noEval.stderr) && fingerprint() === base, noEval.stderr);
  r = run(MIGRATION);
  check('C.7', 'Reaplicar: misma huella que la primera aplicación', r.status === 0 && fingerprint() === state, r.stderr || fingerprint());
  check('C.7b', 'Reaplicar no cambia datos', data() === dataBase);
} catch (error) {
  check('C.X', 'ejecución del ciclo', false, error.message);
} finally {
  const failed = results.filter((x) => !x.ok).length;
  console.log(`EVAL.5 · ciclo: ${results.length - failed}/${results.length} correctas · base ${base} · eval5 ${state}`);
  mkdirSync(resolve(REPO, '.lab/eval'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/eval/answers-cycle-result.json'), JSON.stringify({ at: new Date().toISOString(), base, eval5: state, results }, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}
