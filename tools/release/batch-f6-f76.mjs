// Lote de publicación F6–F7.6 (lote de diciembre: evidencia de comidas y Women's «Mi ruta», analítica comercial, insignias
// personalizadas y borradores automáticos del programa) para producción: siete migraciones, en este orden.
//   1. F6.1  20261206010000: ciclo de vida de la evidencia de comidas (metadatos versionados; la purga NO se programa).
//   2. F6.2  20261206020000: Women's «Mi ruta» (consentimiento activo).
//   3. F6.3  20261206030000: marca blanca, preferencias de correo y métricas del piloto.
//   4. F7.2  20261207010000: analítica comercial (solo lectura de datos existentes).
//   5. F7.4  20261209010000: insignias personalizadas del coach.
//   6. F7.6  20261209200000: borradores automáticos del programa (cinco tablas en private; procesamiento APAGADO al instalar).
//   7. F7.6  20261209200100: disparo cada minuto (pg_cron + http + Vault); sale sin hacer nada sin secretos o apagado.
// Textos fijados por sha256 del blob de Git: son exactamente los registrados en revisión (tmavvpogmyhecocmhrtz: F6 en el
// historial 104, F7.2 en el 105, F7.4 en el 106 y F7.6 en el 108, con sus instaladores scripts/lab/f6*-staging-install.mjs,
// f72, f74 y f76) y probados en Docker (genesis-f6 y genesis-f7: suites propias, ciclos aplicar/revertir/reaplicar y
// regresiones). Ninguno contiene CR.
// Reversión en orden inverso: primero el disparo de F7.6, después F7.6 (archiva sus filas en private.f76_archive_*), F7.4,
// F7.2, F6.3, F6.2 y F6.1.
// Fuera del lote y de su ventana: programar la purga de fotos (F6, decisión aparte), reiniciar atletas reales (F7.5) y las
// banderas de compilación (V2 e invitaciones), que siguen apagadas. La activación del procesador de F7.6 es un paso aparte,
// controlado y sin relleno de la cartera (scripts de activación de la ventana).
export const BATCH_F6_F76 = Object.freeze([
  ['f6-meal-evidence', '20261206010000', 'genesis_f6_meal_evidence_lifecycle', 'd5dc13a9e40204c213a42111587a3b6d237e4c701430f79b484f0ca905e57497', '92c5123c30940957c13ed411adf7fd477d92c4b28255f45560b5b19c8917916a'],
  ['f6-womens-route', '20261206020000', 'genesis_f6_womens_route', '3e6457cb5e0e2eac62f0fe869abd946b5017feffe135311d53547f8e3bc66fa4', 'bcfbd6a2222705a3eeccba5ab9b195341fd742854ae4a7e25ec080a6609e9794'],
  ['f6-preferences-metrics', '20261206030000', 'genesis_f6_preferences_metrics', '26a2dc4c65cbd1562af8fe718510a544822514a5b9367e0f7584b7493ea8d8ff', '55c1ac7c89f8ae9192e70bb2d208b2d775b6da54613541e25e3fa733e58fa330'],
  ['f72-commercial-analytics', '20261207010000', 'genesis_f7_2_commercial_analytics', '00aaadcd6ad434d62271d35302eb5b762860583437fea76f6dcb70125fed2c52', '0bf0c810aa30e91496ed235c3689ba31b3f9de195cc4de44070b836804c92428'],
  ['f74-custom-badges', '20261209010000', 'genesis_f7_4_custom_badges', 'b2db1543f399cabcc40ea9348a0ad929190cfa7e6c8ca3d9c7aea5fe573f0ab8', 'ed8267a84086bb570870e7e6be46dd356797de9e62b4efb0b79f49cf45d5a8b0'],
  ['f76-program-drafts', '20261209200000', 'genesis_f7_6_program_drafts', 'dd2dd191f8f8d5fef032b0d4fc7b4306a493510c78d84689b35f49008ec8e405', '745ba58a5e6836ec2b6fd29b92bf14195347307ed06da99d8f823eb21ba11c35'],
  ['f76-dispatch', '20261209200100', 'genesis_f7_6_program_drafts_dispatch', '525517084feb65a2148ce9e195b709fb66d4d06d8facf3764e60c66f87362e84', 'f45863358122dffbde650065cf5a53abf84f2ee040f142a6a2360a0c30cf8ab1'],
].map(([key, version, name, sha256, revertSha256]) => Object.freeze({
  key, version, name, sha256, revertSha256,
  path: `supabase/migrations/${version}_${name}.sql`,
  revert: `supabase/rollbacks/${version}_${name}.revert.sql`,
})));

// Producción tras F5 (CLOSING_REPORT_F5 y memoria del 6 dic): 95 versiones, la última F5.7; tras el lote, 102. Se confirma con
// el preflight de solo lectura y con el respaldo fresco (rehearse-batch exige que el respaldo termine exactamente aquí).
export const BATCH_F6_F76_PREVIOUS = Object.freeze({ version: '20261205040000', history: 95 });

// Regresión acumulada completa: F0, alta, F1–F5, EVAL, D13 y las suites propias de F6, F7.2, F7.4 y F7.6.
export const BATCH_F6_F76_SUITES = Object.freeze([
  ['f0', '10_characterization.sql'], ['f0', '20_plan_caps_permissions.sql'], ['onboarding', 'optional_photos_restore.sql'],
  ['f1', '10_goal_contract.sql'], ['f1', '20_notification_index.sql'],
  ['f2', '10_nutrition_proposals.sql'], ['f2', '20_nutrition_schedule.sql'], ['f2', '30_review_adjustments.sql'],
  ['f3', '10_discipline_today.sql'], ['f3', '20_legacy_paths.sql'],
  ['f4', '10_triage_rules.sql'], ['f4', '20_triage_rpc.sql'],
  ['evaluation', '10_evaluation_continuity.sql'], ['evaluation', '20_answers_contract.sql'],
  ['d13', '10_time_zone_catalog.sql'],
  ['f5', '10_execution_contract.sql'], ['f5', '20_training_insights.sql'], ['f5', '30_training_facts.sql'], ['f5', '40_triage_coverage_plan.sql'],
  ['f6', '10_meal_evidence.sql'], ['f6', '20_womens_route.sql'], ['f6', '30_permissions_preferences_metrics.sql'], ['f6', '40_push_regression.sql'],
  ['f7', '10_commercial_analytics.sql'], ['f7', '20_custom_badges.sql'],
  ['f76', '10_program_drafts.sql'],
]);

// Reversión con datos, por diseño de F6 (CLOSING_REPORT_F6; escenario B de scripts/lab/f6-migration-cycle.mjs): una tabla F6
// con filas no se elimina; queda como private.f6_archive_<tabla> (mismo contenido, sin acceso de clientes) y reaplicar la
// recupera. En la copia de producción ocurre con los permisos de Women's: F6.2 los rellena desde la solicitud que ya existe.
// El ensayo compara el catálogo sin esos archivos, exige que cada uno sea byte a byte su tabla de origen y que no quede
// ninguno tras reaplicar. Cualquier otro archivo (por ejemplo private.f76_archive_*) sigue contando como diferencia.
// Filas semilla con su propia marca de tiempo: si la reversión elimina la tabla (sin datos de uso), reaplicar la siembra de
// nuevo a otra hora. Se comparan sin esa columna; el resto de columnas debe ser idéntico.
export const BATCH_F6_F76_REVERT = Object.freeze({
  archives: Object.freeze({ schema: 'private', prefix: 'f6_archive_' }),
  reseeded: Object.freeze({
    'private.meal_evidence_policy': Object.freeze(['created_at']),
    'private.program_draft_settings': Object.freeze(['updated_at']),
  }),
});
