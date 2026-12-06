// Lote de publicación F5 (lote de diciembre: Trainer Pro auditado, volumen y tendencias, alertas en «Hoy») para producción:
// cuatro migraciones, en este orden.
//   1. F5.1  20261205010000: contrato de ejecución auditado (motivo para sustituir y omitir, catálogo versionado, autor y hora
//      del servidor). Exige D4 sin cambios (huella de la implementación privada de la RPC de Trainer Pro).
//   2. F5.2  20261205020000: volumen, e1RM y tendencias, referencias del coach, contexto energético y tres categorías nuevas en la
//      cola de F4. Exige F5.1 y las cuatro funciones de la cola de F4 sin cambios.
//   3. F5.2b 20261205030000: hechos derivados al registrar la sesión (rendimiento). Exige F5.2.
//   4. F5.7  20261205040000: cobertura de Disciplina en PL/pgSQL con la consulta de F4 sin cambios (rendimiento de «Hoy»).
//      Exige F5.2b y la cobertura de F4; se comprueba a sí misma (salida idéntica) al instalarse.
// Textos fijados por sha256 del blob de Git: son exactamente los registrados en revisión (tmavvpogmyhecocmhrtz, historial 101,
// scripts/lab/f5-staging-install.mjs) y probados en Docker genesis-f5 (suites F5 119/119, ciclos aplicar/revertir/reaplicar,
// equivalencia, concurrencia y regresiones F0–F4, D13 y EVAL). Ninguno contiene CR.
// Reversión en orden inverso: F5.7 primero (las reversiones de F5.2b y F5.2 no tocan la cobertura), después F5.2b, F5.2 y F5.1.
// Las reversiones conservan sesiones, auditorías y decisiones (F5.2 guarda referencias y decisiones F5 en
// private.f5_insights_archive y las devuelve al reinstalar).
export const BATCH_F5 = Object.freeze([
  ['f5-execution-audit', '20261205010000', 'genesis_f5_training_execution_audit', '1ecf86c596aaad999347fd168ae6379859ad0e728b2e1eb087f60ffd18dd6a42', '47eb6d28adfeb895fe320a5239c8c22de365ad1db298d3be871f841c2456f161'],
  ['f5-training-insights', '20261205020000', 'genesis_f5_training_insights', '10f14f79ca8bb9054af8cf9620f66388838268df07f8f618db148e493631aa98', '0d42bb5ade5bcec2508f2320b9c1db37ff68ceb5dd962731bafbf58fc36ceca4'],
  ['f5-insights-facts', '20261205030000', 'genesis_f5_training_insights_facts', '9dbe3439ae25f815b3c9e8fa2a7694d7a024fa8a87d0c42a00d7c9186f9a5999', 'd8468e9eae8351967e6c7ac42da73aa341b18bf2174097918598513ab10a9566'],
  ['f5-coverage-plan', '20261205040000', 'genesis_f5_triage_coverage_plan', '1b957441635c40a99a98782b29add76776d4d708bcfcd2df1a8b41f4fa965144', '4018c3247ef28aa29b0712303950eb06b8f351d9c8ae5e4600e817330e63c1a8'],
].map(([key, version, name, sha256, revertSha256]) => Object.freeze({
  key, version, name, sha256, revertSha256,
  path: `supabase/migrations/${version}_${name}.sql`,
  revert: `supabase/rollbacks/${version}_${name}.revert.sql`,
})));

// Producción tras EVAL (lectura del 2026-12-05): 91 versiones, la última EVAL.5; tras el lote, 95. PUSH-ST (20261204170000) no
// está en producción y no forma parte de este lote: si se publicara antes, esta referencia cambia y el ensayo se repite sobre un
// respaldo tomado después (rehearse-batch exige que el respaldo termine exactamente en la versión indicada).
export const BATCH_F5_PREVIOUS = Object.freeze({ version: '20261204234500', history: 91 });

// Regresión acumulada completa: la suite propia de F5 (contrato, lectura y tarjetas, hechos y plan de la cobertura) y todo lo que
// F5 toca o lee: F0 (planes y permisos), alta, F1 (objetivo), F2 (propuesta y plan, contexto energético), F3 (Disciplina y el
// puente con Trainer Pro), F4 (reglas y RPC de la cola), EVAL y D13.
export const BATCH_F5_SUITES = Object.freeze([
  ['f0', '10_characterization.sql'], ['f0', '20_plan_caps_permissions.sql'], ['onboarding', 'optional_photos_restore.sql'],
  ['f1', '10_goal_contract.sql'], ['f1', '20_notification_index.sql'],
  ['f2', '10_nutrition_proposals.sql'], ['f2', '20_nutrition_schedule.sql'], ['f2', '30_review_adjustments.sql'],
  ['f3', '10_discipline_today.sql'], ['f3', '20_legacy_paths.sql'],
  ['f4', '10_triage_rules.sql'], ['f4', '20_triage_rpc.sql'],
  ['evaluation', '10_evaluation_continuity.sql'], ['evaluation', '20_answers_contract.sql'],
  ['d13', '10_time_zone_catalog.sql'],
  ['f5', '10_execution_contract.sql'], ['f5', '20_training_insights.sql'], ['f5', '30_training_facts.sql'], ['f5', '40_triage_coverage_plan.sql'],
]);
