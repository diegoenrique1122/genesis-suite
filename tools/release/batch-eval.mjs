// Lote de publicación EVAL (continuidad de evaluación y propuesta) para producción: dos migraciones, en este orden.
//   1. EVAL  20261204230000: «Actualizar evaluación», siguiente paso único, canal único, origen y versión del cuestionario.
//   2. EVAL.5 20261204234500: EV-15 en el servidor (solo los módulos solicitados, validación estricta de los enviados) y
//      datos que faltan del cuestionario vigente (COMPLETE_MISSING). Exige EVAL y la huella exacta de sus tres funciones.
// Textos fijados por sha256 del blob de Git: son exactamente los registrados en revisión (tmavvpogmyhecocmhrtz,
// scripts/lab/evaluation-staging-install.mjs y scripts/lab/evaluation-answers-staging-install.mjs) y probados en Docker
// (suites 69/69 y 56/56, ciclos aplicar/revertir/reaplicar 10/10 y 11/11, concurrencia 13/13 y regresiones F0–F4, D13 y push).
// Reversión en orden inverso: primero EVAL.5 (devuelve la huella exacta de EVAL) y después EVAL.
// NO se aplica sin la aprobación expresa de Diego: respaldo fresco → ensayo sobre ese respaldo → apply-batch --batch eval.
export const BATCH_EVAL = Object.freeze([
  ['eval-continuity', '20261204230000', 'genesis_evaluation_continuity', '6cba73bb8e50ee23b9f45f019a78a15222bdd5e83622e0d47bd475118830a18a', '377ab14e2e8738d7a2fae75144ebc412f8d31c679c2e909015340b9e0ce5aaed'],
  ['eval-answers-contract', '20261204234500', 'genesis_evaluation_answers_contract', 'ec8479397044b7104906bab8bf029df3c04f8ed9af8d1d5a623be884cc86c4b2', '74810fa0698e5a4e9b2ca6c742f8a0599bc03a014f62332efb80b317cac15905'],
].map(([key, version, name, sha256, revertSha256]) => Object.freeze({
  key, version, name, sha256, revertSha256,
  path: `supabase/migrations/${version}_${name}.sql`,
  revert: `supabase/rollbacks/${version}_${name}.revert.sql`,
})));

// Producción tras D13 (lectura del 2026-12-04): 89 versiones, la última D13; tras el lote, 91. EVAL no depende de PUSH-ST: si PUSH-ST se
// publica antes, esta referencia pasa a { version: '20261204170000', history: 90 } y el ensayo se repite sobre un respaldo
// tomado después (rehearse-batch exige que el respaldo termine exactamente en la versión indicada).
export const BATCH_EVAL_PREVIOUS = Object.freeze({ version: '20261204031242', history: 89 });

// La suite propia y lo que toca EVAL: encuesta y propuesta (F2), cambio de objetivo y reevaluación (F1), Hoy (F3) y bandeja (F4).
export const BATCH_EVAL_SUITES = Object.freeze([
  ['f0', '10_characterization.sql'], ['f0', '20_plan_caps_permissions.sql'],
  ['f1', '10_goal_contract.sql'], ['f2', '10_nutrition_proposals.sql'], ['f2', '20_nutrition_schedule.sql'], ['f2', '30_review_adjustments.sql'],
  ['f3', '10_discipline_today.sql'], ['f4', '10_triage_rules.sql'], ['f4', '20_triage_rpc.sql'],
  ['evaluation', '10_evaluation_continuity.sql'], ['evaluation', '20_answers_contract.sql'],
]);
