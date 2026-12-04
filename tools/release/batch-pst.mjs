// Lote de publicación PUSH-ST (prueba de push de la propia cuenta) para producción: una migración, una función nueva.
// Texto fijado por sha256 del blob de Git: es exactamente el registrado en revisión (tmavvpogmyhecocmhrtz,
// scripts/lab/push-self-test-staging-install.mjs) y probado en Docker (suite push 29/29, ciclo aplicar/revertir/reaplicar).
// NO se aplica sin la aprobación expresa de Diego: respaldo fresco → ensayo sobre ese respaldo → apply-batch --batch pst.
export const BATCH_PST = Object.freeze([
  ['pst-self-test', '20261204170000', 'genesis_push_self_test', 'cc6a304de3ae317200827f6c867a9bd09f4f94de782534bfb04b955b3ec6104a', 'af1eba392949d37eab1ad824d14c21de8495c8ee77a751925bfda90383465530'],
].map(([key, version, name, sha256, revertSha256]) => Object.freeze({
  key, version, name, sha256, revertSha256,
  path: `supabase/migrations/${version}_${name}.sql`,
  revert: `supabase/rollbacks/${version}_${name}.revert.sql`,
})));

// Producción tras D13 (lectura del 2026-12-04): 89 versiones, la última D13.
export const BATCH_PST_PREVIOUS = Object.freeze({ version: '20261204031242', history: 89 });

// La suite propia (aislamiento, límite, idioma, rol, permisos y firma) y F0 como control.
export const BATCH_PST_SUITES = Object.freeze([
  ['f0', '10_characterization.sql'], ['f0', '20_plan_caps_permissions.sql'],
  ['push', '10_push_self_test.sql'],
]);
