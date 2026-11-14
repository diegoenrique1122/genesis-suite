// Instala en genesis-a25 (solo en el laboratorio local; nunca en remoto) la propuesta de control de servidor de la
// coexistencia de nutrición heredada y versionada, para poder probarla. Idempotente.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runScript } from '../../../scripts/lab/a25-lib.mjs';
import { CONTAINER, REPO, assertTarget, sql } from './harness.mjs';

export const PROPOSAL = resolve(REPO, 'supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql');

export const legacyGuardInstalled = () => sql("select to_regprocedure('private.guard_athlete_legacy_nutrition()') is not null;")[0][0] === 't';
// La revisión 2 añade el bloqueo de carrera; la revisión 1 no lo tenía.
// La revisión 3 retira private.athlete_has_nutrition_program (consultable por authenticated) y vuelve definidora la guarda.
export const helperPresent = () => sql("select to_regprocedure('private.athlete_has_nutrition_program(uuid)') is not null;")[0][0] === 't';
export const guardIsDefiner = () => sql("select coalesce((select prosecdef from pg_proc where oid = to_regprocedure('private.guard_athlete_legacy_nutrition()')), false);")[0][0] === 't';
// La revisión 4 añade el rechazo explícito fuera de READ COMMITTED (GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED).
export const isolationGuardInstalled = () => sql("select coalesce((select prosrc like '%GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED%' from pg_proc where oid = to_regprocedure('private.guard_athlete_legacy_nutrition()')), false);")[0][0] === 't';
export const revision3Installed = () => legacyGuardInstalled() && raceLockInstalled() && guardIsDefiner() && !helperPresent() && isolationGuardInstalled();
export const raceLockInstalled = () => sql("select to_regprocedure('private.lock_athlete_for_program()') is not null;")[0][0] === 't';

const DROP_ALL = `drop trigger if exists trg_guard_athlete_legacy_nutrition on public.athletes_profile;
drop trigger if exists trg_lock_athlete_for_program on public.athlete_programs;
drop function if exists private.guard_athlete_legacy_nutrition();
drop function if exists private.lock_athlete_for_program();
drop function if exists private.athlete_has_nutrition_program(uuid);`;

// Quita la propuesta del laboratorio (reversión documentada en la propia propuesta). Solo genesis-a25.
export function uninstallLegacyGuard() {
  assertTarget();
  runScript(CONTAINER, DROP_ALL);
  if (legacyGuardInstalled() || raceLockInstalled()) throw new Error('La reversión de la propuesta no se completó.');
}

// Devuelve 'installed', 'upgraded' o 'present'. Antes de instalar comprueba el destino y deja constancia del contenido.
export function installLegacyGuard() {
  assertTarget();
  if (revision3Installed()) return 'present';
  const upgrade = legacyGuardInstalled();
  if (upgrade) runScript(CONTAINER, DROP_ALL); // revisión anterior -> revisión 3: reversión y reinstalación
  const text = readFileSync(PROPOSAL, 'utf8');
  runScript(CONTAINER, text);
  if (!revision3Installed()) throw new Error('La propuesta no quedó instalada en el laboratorio.');
  console.log(`LEGACY-GUARD instalada solo en ${CONTAINER} (sha256 ${createHash('sha256').update(text).digest('hex').slice(0, 16)}…)`);
  return upgrade ? 'upgraded' : 'installed';
}
