// Comprobación previa de SOLO LECTURA para F0 + corrección del alta, con veredicto.
//   node tools/release/preflight.mjs --ref <ref> [--out <archivo fuera del repo>]
// Exige que el CLI de esta copia esté enlazado a <ref>. No escribe en la base de datos.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, arg, assertLinked, assertOutsideRepo, cliRows, writeJson } from './release-common.mjs';

const ref = arg('--ref', { required: true });
const out = arg('--out');
assertLinked(ref);
if (out) assertOutsideRepo(out);

const sql = readFileSync(resolve(REPO, 'tools/release/prod-preflight.sql'), 'utf8');
const p = JSON.parse(cliRows(sql)[0].preflight);
const blockers = []; const warnings = []; const info = [];

if (p.history.f0_registered || p.history.fix_registered) {
  info.push(`F0 registrada: ${p.history.f0_registered}; corrección registrada: ${p.history.fix_registered}. No se reaplica nada.`);
} else {
  const missing = Object.entries(p.f0_baseline).filter(([, v]) => v !== true).map(([k]) => k);
  if (missing.length) blockers.push(`dependencias de F0 ausentes o distintas: ${missing.join(', ')} (F0 abortaría con GENESIS_F0_*)`);
  if (!p.onboarding.boundary) blockers.push('falta la frontera genesis_athlete_complete_onboarding');
  if (!p.onboarding.nominal_logic || !p.onboarding.invalid_code_marker) blockers.push('el alta no tiene la lógica de invitación nominal: la aserción final de la corrección fallaría');
  if (p.onboarding.requires_three_photos) {
    if (!p.onboarding.three_photos_anchor || !p.onboarding.storage_count_anchor) blockers.push('el alta exige 3 fotos pero sin las anclas probadas: la corrección abortaría');
    else info.push('corrección del alta: APLICA (el servidor exige hoy 3 fotos)');
  } else if (!p.onboarding.mojibake) {
    if (!p.onboarding.num_nonnulls) blockers.push('el alta ya no exige 3 fotos pero con otra forma: la aserción de la corrección fallaría; hay que revisarla');
    else info.push('corrección del alta: SIN CAMBIOS (ya restaurada); solo se registraría');
  } else info.push('corrección del alta: APLICA (solo texto del aviso)');
  if (!p.storage.athlete_evidence_bucket || p.storage.athlete_evidence_public !== false) blockers.push('bucket athlete_evidence ausente o público');
}
if (p.history.versions_after_f0 > 0) warnings.push(`${p.history.versions_after_f0} versiones posteriores a 20261130160000 en el historial: F0 quedaría fuera de orden para la CLI`);
const d = p.data_impact;
if (d.coaches_over_cap > 0) warnings.push(`${d.coaches_over_cap} coaches por encima de su tope: se conservan, pero no podrán activar más hasta bajar`);
if (d.coaches_by_plan?.SIN_PLAN) warnings.push(`${d.coaches_by_plan.SIN_PLAN} coaches sin plan: tope 0 con F0`);
if (d.non_elite_with_elite_code > 0) warnings.push(`${d.non_elite_with_elite_code} coaches no Élite con código Élite: ese código dejará de funcionar`);
if (d.ignicion_with_evolucion_code > 0) warnings.push(`${d.ignicion_with_evolucion_code} coaches Ignición con código Evolución: dejará de funcionar`);
if (d.non_elite_with_white_label > 0) warnings.push(`${d.non_elite_with_white_label} coaches no Élite con marca blanca: se conserva, pero no podrán cambiarla`);
if (d.athletes_with_discipline_under_non_elite > 0) warnings.push(`${d.athletes_with_discipline_under_non_elite} atletas con Disciplina bajo coach no Élite: su coach dejará de verla (el atleta la conserva)`);
if (d.womens_shares_to_non_elite > 0) warnings.push(`${d.womens_shares_to_non_elite} consentimientos de Women's hacia coaches no Élite: dejarán de leerse`);
info.push(`discipline_metrics a archivar: ${d.discipline_metrics_to_archive} perfiles (se mueven a private.athlete_discipline_snapshots con copia verificada)`);
info.push(`invitaciones nominales pendientes: ${d.pending_nominal_invitations ?? 'tabla ausente'}`);
info.push(`coaches por plan: ${JSON.stringify(d.coaches_by_plan)}`);
info.push(`Trainer Pro (informativo, no es dependencia): ${p.trainer_pro?.state ?? 'función ausente'} (${p.trainer_pro?.impl_hash ?? '—'})`);
info.push(`historial: ${p.history.total} versiones, última ${p.history.last}; invitación nominal: ${p.history.nominal_invitation ?? 'NO REGISTRADA'}; Women's insight sharing: ${p.history.womens_insight_sharing ?? 'NO REGISTRADA'}`);
info.push(`servidor: Postgres ${p.server.version}, zona ${p.server.timezone}`);

console.log(`PREFLIGHT ${ref}`);
for (const b of blockers) console.log(`  ✗ BLOQUEO  ${b}`);
for (const w of warnings) console.log(`  ! AVISO    ${w}`);
for (const i of info) console.log(`  · ${i}`);
const already = p.history.f0_registered || p.history.fix_registered;
console.log(`VEREDICTO: ${already ? 'YA APLICADA — no continuar con la aplicación' : blockers.length ? 'NO-GO' : 'GO (sujeto a aprobación y a revisar los avisos)'}`);
if (out) writeJson(out, { ref, at: new Date().toISOString(), preflight: p, blockers, warnings, info });
process.exit(blockers.length ? 2 : 0);
