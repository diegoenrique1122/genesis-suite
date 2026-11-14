// Instala en genesis-a25 (solo en el laboratorio local; nunca en remoto) la propuesta de control de servidor de la
// coexistencia de nutrición heredada y versionada, para poder probarla. Idempotente.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runScript } from '../../../scripts/lab/a25-lib.mjs';
import { CONTAINER, REPO, assertTarget, sql } from './harness.mjs';

export const PROPOSAL = resolve(REPO, 'supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql');

export const legacyGuardInstalled = () => sql("select to_regprocedure('private.guard_athlete_legacy_nutrition()') is not null;")[0][0] === 't';

// Devuelve 'installed' o 'present'. Antes de instalar comprueba el destino y deja constancia del contenido.
export function installLegacyGuard() {
  assertTarget();
  if (legacyGuardInstalled()) return 'present';
  const text = readFileSync(PROPOSAL, 'utf8');
  runScript(CONTAINER, text);
  if (!legacyGuardInstalled()) throw new Error('La propuesta no quedó instalada en el laboratorio.');
  console.log(`LEGACY-GUARD instalada solo en ${CONTAINER} (sha256 ${createHash('sha256').update(text).digest('hex').slice(0, 16)}…)`);
  return 'installed';
}
