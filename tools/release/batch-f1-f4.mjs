// Lote de publicación F1–F4 (incluida F3.1) para producción. Orden = orden de aplicación. Textos fijados por sha256 del blob de
// Git: son exactamente los registrados en revisión (tmavvpogmyhecocmhrtz) y probados en Docker en cada fase.
// F0 y la corrección del alta (tools/release/release-common.mjs, MIGRATIONS) ya están registradas en producción y no se tocan.
export const BATCH_F1_F4 = Object.freeze([
  ['f1-goals', '20261201222303', 'genesis_f1_goal_contract', 'f6ad8ef70df61d0b85a1e3ca24ed77ff52c0412f7285995b5a659ae559534c73', '9f7d50b8396639a50a0ac398c75e566878bea51c0d2596821b30f7ad60ed8d0a'],
  ['f1-index', '20261201225919', 'genesis_f1_notification_activity_index', '64b5ace7b6790bff021b4ceff0fc098a86ee43fb462cfa1b84de4ebaddcfc6a7', 'fc51fdcac5b62402d027bdf2d99f6b7346581dbbdf5a8babe1878aa1180b0513'],
  ['f2-proposals', '20261202005535', 'genesis_f2_nutrition_proposals', 'c24a67f06a0f23eb52c141e12b0ec26f4c40b6949237b160234c1eeeabb2405c', '85a6a46e90c7a5270c2dc1564fa03434c6131ea93fed40d560a62fa322475afe'],
  ['f2-schedule', '20261202011916', 'genesis_f2_nutrition_schedule', '8042603de6371ad76669ecaac1e22e38ed0b328091f2e3a2c98e2f43fb8cba8c', '1edd737c36d0a38de65ad0b33261784e01705e91dffa552b9cace661b42d06e2'],
  ['f2-queue', '20261202014755', 'genesis_f2_nutrition_schedule_queue', '23bcebd555257f13676bccdfc6057731079aa2e50c2fb5cfca88f4b21426d8a4', 'e6971577968268a15e88a6182ab1b2a36356e4f2a3662e03ec60d125e2b5e27b'],
  ['f2-review', '20261202032725', 'genesis_f2_nutrition_review_adjustments', 'fd04e30d141513876cc161ae6d6759141f0a7aa9a34072fb93b2ddc652575dce', 'ac73ae98e5ae4737ed46d148b396e2f42ecc68d40275a95c436339d22388f533'],
  ['f3-today', '20261202161645', 'genesis_f3_discipline_today', '36af478768408bf8d5d43d30fa71342842da41649bfec1bcda7e7d8ad86dddd5', '98b3d42ed5e5c38d483d0c43a34097cb14199f6dd71db330cc1968bbbc2b7eff'],
  ['f31-legacy', '20261202181702', 'genesis_f3_discipline_legacy_write_closure', 'ddb23caa777d01d04646ecf89b151d558ffbde26705ceb7882d0f50331d4529e', '9fa8a51e80885da84593972cc92cdde88c097105c0953a13b1e1d3a9822b51a6'],
  ['f4-triage', '20261202203000', 'genesis_f4_coach_triage', 'c1e87af54c0b3caec4684530004b547232c3edaf256d848e7e01ebd376938880', '83ca01dbbed237ec7da1f3f17e604b96003db5e1dd7bf89eb9dfd494ab91d4a5'],
].map(([key, version, name, sha256, revertSha256]) => Object.freeze({
  key, version, name, sha256, revertSha256,
  path: `supabase/migrations/${version}_${name}.sql`,
  revert: `supabase/rollbacks/${version}_${name}.revert.sql`,
})));

// Última versión que producción debe tener registrada antes del lote, y número de versiones del historial esperado.
export const BATCH_PREVIOUS = Object.freeze({ version: '20261130170000', history: 79 });

// Suites SQL que se ejecutan sobre la copia restaurada (cada una en una transacción que se revierte siempre).
// Las de fase usan el arnés de F0 (00_harness.sql + suite + 99_emit.sql); la del alta va sola, como en el ensayo de F0.
export const BATCH_SUITES = Object.freeze([
  ['f0', '10_characterization.sql'], ['f0', '20_plan_caps_permissions.sql'],
  ['f1', '10_goal_contract.sql'], ['f1', '20_notification_index.sql'],
  ['f2', '10_nutrition_proposals.sql'], ['f2', '20_nutrition_schedule.sql'], ['f2', '30_review_adjustments.sql'],
  ['f3', '10_discipline_today.sql'], ['f3', '20_legacy_paths.sql'],
  ['f4', '10_triage_rules.sql'], ['f4', '20_triage_rpc.sql'],
  ['onboarding', 'optional_photos_restore.sql'],
]);
