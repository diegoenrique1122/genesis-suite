// Utilidades de laboratorio para P-A, P-B y D4 (sustitución) (solo genesis-a25): aplicar las migraciones en orden, capturar la definición de la
// RPC privada y restaurarla. Nada de esto toca ningún proyecto remoto; assertTarget() aborta si el destino no es genesis-a25.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, assertTarget, sql } from './harness.mjs';

const read = (name) => readFileSync(resolve(REPO, 'supabase/migrations', name), 'utf8');
export const MIGRATION_PA = read('20261110120000_genesis_training_performance_required_fields_pa.sql');
export const MIGRATION_PB = read('20261120120000_genesis_training_performance_contract_pb.sql');
export const MIGRATION_D4 = read('20261125120000_genesis_training_substitution_d4.sql');
export const IMPL = "'private.genesis_athlete_complete_training_session_impl(integer,text,jsonb)'::regprocedure";

// Definición de la función en base64 (para conservar saltos de línea y comillas a través de psql).
export const fnDefB64 = () => sql(`select encode(convert_to(pg_get_functiondef(${IMPL}),'UTF8'),'base64');`).map((r) => r.join('|')).join('');
export const fnText = (b64 = fnDefB64()) => Buffer.from(b64, 'base64').toString('utf8');
export const aclFingerprint = () => sql(`select has_function_privilege('authenticated', ${IMPL}, 'EXECUTE')::text, has_function_privilege('anon', ${IMPL}, 'EXECUTE')::text, md5(coalesce(obj_description(${IMPL}, 'pg_proc'), '')), pg_get_userbyid(p.proowner), p.prosecdef::text from pg_proc p where p.oid = ${IMPL};`)[0].join('|');

export const applyPA = () => { assertTarget(); sql(MIGRATION_PA); };
export const applyPB = () => { assertTarget(); sql(MIGRATION_PB); };
export const applyD4 = () => { assertTarget(); sql(MIGRATION_D4); };
export const restoreDefinition = (b64) => { assertTarget(); sql(fnText(b64)); };
