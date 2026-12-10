// Lote de publicación F8 (lote de diciembre: motor de correos y campañas, SIEMPRE en simulación) para producción: dos
// migraciones, en este orden.
//   1. 20261210010000: cola privada, reglas, campañas, consentimientos con ámbito de coach, baja y ajustes (15 tablas en
//      private). El procesamiento nace APAGADO, en «sandbox» (CHECK) y con todas las reglas desactivadas.
//   2. 20261210010100: disparo cada minuto (pg_cron + http + Vault). Con el procesamiento apagado sale sin hacer nada.
// Textos fijados por sha256 del blob de Git: son exactamente los registrados en revisión (tmavvpogmyhecocmhrtz, historial
// 108 → 110, scripts/lab/f8-staging-install.mjs) y probados en Docker genesis-f8. Ninguno contiene CR.
// Reversión en orden inverso: primero el disparo y después el motor. Sin filas de F8 elimina sus tablas; con filas las archiva
// en private.f8_archive_* y reaplicar las recupera. Las bajas que escribieron en F6 se conservan siempre.
// Fuera del lote y de su ventana: encender el procesamiento, los secretos de Vault del disparo, el proveedor, el dominio
// remitente, DNS y cualquier envío real (docs/EMAIL_DELIVERABILITY_CLOUDFLARE_CHECKLIST.md).
export const BATCH_F8 = Object.freeze([
  ['f8-email-engine', '20261210010000', 'genesis_f8_email_engine', '8de5e838b599f37da6f909a3586c8c1e05481cbb1d6e970db197d720f0cbcb75', 'e439ef07987e172b09674b620a9cd9780d092b6b096b93b47f0da2adcc813a05'],
  ['f8-email-dispatch', '20261210010100', 'genesis_f8_email_dispatch', 'dd2e5377adb0a3661b097dc899d753ed85f04244e3c72ebe1ff19feb5279f4a3', '5497de044f33ed6aa7bb2c913929a66ac1b11307ca80f2653291a5b760953717'],
].map(([key, version, name, sha256, revertSha256]) => Object.freeze({
  key, version, name, sha256, revertSha256,
  path: `supabase/migrations/${version}_${name}.sql`,
  revert: `supabase/rollbacks/${version}_${name}.revert.sql`,
})));

// Producción tras la Fase 7 (CLOSING_REPORT_F7_6, L.8): 102 versiones, la última el disparo de F7.6; tras el lote, 104. Se
// confirma con el preflight de solo lectura y con el respaldo fresco (rehearse-batch exige que el respaldo termine aquí).
export const BATCH_F8_PREVIOUS = Object.freeze({ version: '20261209200100', history: 102 });

// Regresión acumulada completa y la suite de F8. La de F7.6 presupone su procesador APAGADO y en producción está encendido
// desde la ventana de la Fase 7 (CLOSING_REPORT_F8, F.8): se apaga solo dentro de su transacción, que siempre se revierte.
const F76_STARTS_OFF = 'update private.program_draft_settings set processing_enabled = false where id;';
// Las métricas de F6 suman TODA la plataforma entre ayer y hoy, y producción ya tiene uso real de «Hoy» desde la Fase 7: P.23
// contaba sus 7 tarjetas más las reales (falla igual en la copia SIN F8). Se apartan solo dentro de la transacción revertida.
const F6_METRICS_ALONE = 'delete from private.pilot_metric_events; delete from private.triage_decisions; delete from private.pilot_nutrition_baselines;';
export const BATCH_F8_SUITES = Object.freeze([
  ['f0', '10_characterization.sql'], ['f0', '20_plan_caps_permissions.sql'], ['onboarding', 'optional_photos_restore.sql'],
  ['f1', '10_goal_contract.sql'], ['f1', '20_notification_index.sql'],
  ['f2', '10_nutrition_proposals.sql'], ['f2', '20_nutrition_schedule.sql'], ['f2', '30_review_adjustments.sql'],
  ['f3', '10_discipline_today.sql'], ['f3', '20_legacy_paths.sql'],
  ['f4', '10_triage_rules.sql'], ['f4', '20_triage_rpc.sql'],
  ['evaluation', '10_evaluation_continuity.sql'], ['evaluation', '20_answers_contract.sql'],
  ['d13', '10_time_zone_catalog.sql'],
  ['f5', '10_execution_contract.sql'], ['f5', '20_training_insights.sql'], ['f5', '30_training_facts.sql'], ['f5', '40_triage_coverage_plan.sql'],
  ['f6', '10_meal_evidence.sql'], ['f6', '20_womens_route.sql'], ['f6', '30_permissions_preferences_metrics.sql', F6_METRICS_ALONE], ['f6', '40_push_regression.sql'],
  ['f7', '10_commercial_analytics.sql'], ['f7', '20_custom_badges.sql'],
  ['f76', '10_program_drafts.sql', F76_STARTS_OFF],
  ['f8', '10_email_engine.sql'],
]);

// Reversión: sin filas de uso, las tablas se eliminan y reaplicar vuelve a sembrar la fila de ajustes (otra hora) y la clave
// de los tokens (otra clave aleatoria y otra hora). El resto de columnas debe ser idéntico. Con filas, todo queda en
// private.f8_archive_* byte a byte.
export const BATCH_F8_REVERT = Object.freeze({
  archives: Object.freeze({ schema: 'private', prefix: 'f8_archive_' }),
  reseeded: Object.freeze({
    'private.email_settings': Object.freeze(['updated_at']),
    'private.email_token_keys': Object.freeze(['secret', 'created_at']),
  }),
});

// Funciones Edge del lote (árboles de Git aceptados en revisión) y la copia del motor que importan.
export const BATCH_F8_FUNCTIONS = Object.freeze({
  'genesis-email-dispatch': 'f5237f92657c309bcfb89b479acd57c4e62eb8ea',
  'genesis-email-unsubscribe': '6788c1d6dd5009dc9d531dcb3ee9b139d2c52347',
  'genesis-email-webhook': '7ce98c0d4e6609e38a3ef40d72a0916b81717cc2',
});
export const BATCH_F8_SHARED_TREE = 'ba0a8ab69c6303c9272d73a4d74f4ca449107622';
export const BATCH_F8_JOB = 'genesis-email-every-minute';
export const BATCH_F8_VAULT = Object.freeze(['genesis_email_url', 'genesis_email_key']);
export const BATCH_F8_TABLES = Object.freeze(['email_audit', 'email_campaign_revisions', 'email_campaigns', 'email_coach_consent_events',
  'email_coach_consents', 'email_events', 'email_outbox', 'email_provider_events', 'email_quota_usage', 'email_rules',
  'email_scan_state', 'email_settings', 'email_suppressions', 'email_token_keys', 'email_unsubscribe_tokens'].map((t) => `private.${t}`));
// Variables de las funciones que abrirían el camino del proveedor: en esta ventana no puede existir ninguna.
export const BATCH_F8_FORBIDDEN_ENV = Object.freeze(['EMAIL_DELIVERY_MODE', 'EMAIL_PROVIDER_API_KEY', 'EMAIL_FROM_ADDRESS',
  'EMAIL_WEBHOOK_SECRET', 'GENESIS_FUNCTIONS_PUBLIC_URL']);
