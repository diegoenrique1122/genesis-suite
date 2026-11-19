// Verificación sin base de datos de la clasificación de errores de lectura (src/utils/readErrors.js). Las respuestas de "reales" están copiadas de
// pruebas contra genesis-a25 (tools/local-lab/a25/f5-read-errors.test.mjs); las "documentadas/simuladas" no se pudieron provocar en el laboratorio.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { READ_ERROR, READ_ERROR_MESSAGES, ReadFailure, classifyReadError } from '../src/utils/readErrors.js';

const E = (message, code = null, status = null, extra = {}) => new ReadFailure({ message, code, details: null, hint: null, ...extra }, status);
const { DENIED, SESSION, TEMPORARY, UNKNOWN } = READ_ERROR;

const cases = [
  // ---- reales (genesis-a25) ----
  ['REAL jwt expirado: 401 PGRST303', E('JWT expired', 'PGRST303', 401), SESSION],
  ['REAL firma inválida: 401 PGRST301', E('No suitable key or wrong key type', 'PGRST301', 401), SESSION],
  ['REAL token malformado: 401 PGRST301', E('Expected 3 parts in JWT; got 1', 'PGRST301', 401), SESSION],
  ['REAL anónimo sin permiso de función: 401 42501', E('permission denied for function genesis_get_effective_nutrition_plan', '42501', 401), SESSION],
  ['REAL atleta ajeno / coach no asignado / cuenta suspendida / programa inexistente: 400 P0001 FORBIDDEN', E('GENESIS_NUTRITION_PROGRAM_FORBIDDEN', 'P0001', 400), DENIED],
  ['REAL tipo de día inválido: 400 P0001 DAY_TYPE_INVALID NO es una denegación', E('GENESIS_NUTRITION_DAY_TYPE_INVALID', 'P0001', 400), UNKNOWN],
  ['REAL sin conexión: status 0 «TypeError: fetch failed»', E('TypeError: fetch failed', '', 0), TEMPORARY],
  // ---- documentadas / simuladas ----
  ['DOC AUTH_REQUIRED (la RPC no ve usuario)', E('GENESIS_NUTRITION_AUTH_REQUIRED', 'P0001', 400), SESSION],
  ['DOC 403 con sesión válida', E('permission denied for table athlete_programs', '42501', 403), DENIED],
  ['DOC 42501 sin estado conocido', E('permission denied for table athlete_programs', '42501', null), DENIED],
  ['DOC 500', E('internal error', 'XX000', 500), TEMPORARY],
  ['DOC 502/503/504', E('Bad Gateway', '', 502), TEMPORARY],
  ['DOC 429', E('Too Many Requests', '', 429), TEMPORARY],
  ['DOC 408', E('Request Timeout', '', 408), TEMPORARY],
  ['DOC statement timeout 57014', E('canceling statement due to statement timeout', '57014', 500), TEMPORARY],
  ['DOC lock timeout 55P03', E('canceling statement due to lock timeout', '55P03', 400), TEMPORARY],
  ['DOC serialización 40001 / interbloqueo 40P01', E('could not serialize access', '40001', 409), TEMPORARY],
  ['DOC conexión 08006', E('connection failure', '08006', 503), TEMPORARY],
  ['DOC PGRST000 / PGRST003', E('Database client error. Retrying the connection.', 'PGRST000', 503), TEMPORARY],
  ['DOC "Failed to fetch" del navegador', new TypeError('Failed to fetch'), TEMPORARY],
  ['DOC NetworkError de Firefox', new TypeError('NetworkError when attempting to fetch resource.'), TEMPORARY],
  ['DOC excepción de red sin estado', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }), TEMPORARY],
  // ---- lo que NO se debe tomar por denegación ni por sesión ----
  ['400 desconocido', E('invalid input syntax for type uuid', '22P02', 400), UNKNOWN],
  ['error vacío', E(undefined, undefined, undefined), UNKNOWN],
  ['null', null, UNKNOWN],
  ['texto que solo menciona "permission" sin código ni estado', E('the permission model changed', 'P0001', 400), UNKNOWN],
  ['otro código GENESIS', E('GENESIS_NUTRITION_STALE_REVISION', 'P0001', 409), UNKNOWN],
];
for (const [name, failure, expected] of cases) assert.equal(classifyReadError(failure), expected, name);

// El estado puede venir en el propio objeto de error (clientes que lo incluyen) y también sin envoltorio.
assert.equal(classifyReadError({ message: 'x', code: '', status: 401 }), SESSION);
assert.equal(classifyReadError({ message: 'x', code: '', status: 503 }), TEMPORARY);
assert.equal(classifyReadError(new ReadFailure({ message: 'JWT expired', code: 'PGRST303' }, undefined)), SESSION, 'el código basta aunque falte el estado');
// Cada clase tiene un mensaje propio y ninguno filtra texto del servidor.
for (const kind of Object.values(READ_ERROR)) assert.ok(typeof READ_ERROR_MESSAGES[kind] === 'string' && READ_ERROR_MESSAGES[kind].length > 10, kind);
assert.notEqual(READ_ERROR_MESSAGES[DENIED], READ_ERROR_MESSAGES[SESSION]);
assert.notEqual(READ_ERROR_MESSAGES[SESSION], READ_ERROR_MESSAGES[TEMPORARY]);
assert.ok(!/GENESIS|PGRST|JWT|permission denied/i.test(Object.values(READ_ERROR_MESSAGES).join(' ')), 'los mensajes no muestran texto crudo del servidor');

// La pantalla del atleta usa la clasificación: denegación o sesión retiran el plan; temporal o desconocido lo conservan solo en una revalidación silenciosa.
const plan = readFileSync(new URL('../src/components/NutritionEffectivePlan.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
assert.match(plan, /classifyReadError\(loadError\)/);
assert.match(plan, /silent && hasResult\.current && \(kind === READ_ERROR\.TEMPORARY \|\| kind === READ_ERROR\.UNKNOWN\)/, 'solo temporal o desconocido conservan lo último');
assert.match(plan, /kind === READ_ERROR\.DENIED \|\| kind === READ_ERROR\.SESSION\) \{\s+setResult\(null\)/, 'denegación o sesión retiran el plan');
assert.match(plan, /status: rpcStatus/, 'se conserva el estado HTTP de la RPC');
assert.doesNotMatch(plan, /isForbidden/, 'ya no se infiere la denegación de dos textos');
console.log('verify-read-errors OK');
