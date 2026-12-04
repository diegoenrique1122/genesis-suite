// Lote de publicación D13 (bloque de cierre posterior a Cloudflare) para producción: una migración, copia privada de los
// nombres de zona horaria. Texto fijado por sha256 del blob de Git: es exactamente el registrado en revisión
// (tmavvpogmyhecocmhrtz, scripts/lab/d13-staging-install.mjs) y probado en Docker (ciclo, suites y latencia).
export const BATCH_D13 = Object.freeze([
  ['d13-time-zones', '20261204031242', 'genesis_time_zone_catalog_d13', '1d1800865037dc5f2a25b0e1b78c076affbeb133c7b3a884168a58709f0f526d', 'c1d32ada34043e60636868673d00436ee822df1d0199034613a5d73fe6f58e75'],
].map(([key, version, name, sha256, revertSha256]) => Object.freeze({
  key, version, name, sha256, revertSha256,
  path: `supabase/migrations/${version}_${name}.sql`,
  revert: `supabase/rollbacks/${version}_${name}.revert.sql`,
})));

// Producción tras el lote F1–F4: 88 versiones, la última F4.
export const BATCH_D13_PREVIOUS = Object.freeze({ version: '20261202203000', history: 88 });

// Suites que cubren lo que toca D13 (validación de zona de F3 y zonas de la bandeja F4) más la propia, y F0 como control.
export const BATCH_D13_SUITES = Object.freeze([
  ['f0', '10_characterization.sql'], ['f0', '20_plan_caps_permissions.sql'],
  ['f3', '10_discipline_today.sql'], ['f3', '20_legacy_paths.sql'],
  ['f4', '10_triage_rules.sql'], ['f4', '20_triage_rpc.sql'],
  ['d13', '10_time_zone_catalog.sql'],
]);
