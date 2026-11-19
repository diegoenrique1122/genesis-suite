// F5.3 - respuestas REALES de la RPC de lectura efectiva (genesis_get_effective_nutrition_plan) y de supabase-js ante sesión expirada, firma inválida,
// anónimo, permisos revocados, cuenta suspendida, programa inexistente, dato inválido y conexión rechazada, y su clasificación en src/utils/readErrors.js.
// Solo genesis-a25, cuentas ficticias. Lo que no se puede provocar en el laboratorio (5xx, 429, tiempos de espera de PostgreSQL) queda en verify-read-errors.mjs
// como respuesta documentada/simulada y NO se presenta como probado aquí. Los cambios de datos (cuenta suspendida, coach desasignado) se restauran.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { bootstrapLab } from './bootstrap.mjs';
import { READ_ERROR, ReadFailure, classifyReadError } from '../../../src/utils/readErrors.js';

const RUN = randomBytes(3).toString('hex');
const NOAUTH = { auth: { persistSession: false, autoRefreshToken: false } };
let boot;
let A;
let P1;
let env;

const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const sign = (payload, secret) => { const h = b64({ alg: 'HS256', typ: 'JWT' }); const p = b64(payload); return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`; };
const tokenOf = async (u) => (await u.client.auth.getSession()).data.session.access_token;
const payloadOf = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
const withJwt = (jwt, url) => createClient(url ?? env.API_URL, env.ANON_KEY, { ...NOAUTH, global: { headers: jwt ? { Authorization: `Bearer ${jwt}` } : {} } });

// Llama a la RPC como lo hace la pantalla del atleta y devuelve lo observado + la clasificación.
async function read(client, programId = P1, dayType = 'EVERY_DAY') {
  try {
    const r = await client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: programId, p_day_type: dayType });
    if (!r.error) return { status: r.status, code: null, message: null, kind: null, state: r.data?.state };
    return { status: r.status, code: r.error.code ?? null, message: r.error.message, kind: classifyReadError(new ReadFailure(r.error, r.status)) };
  } catch (error) {
    return { status: null, code: null, message: String(error?.message), kind: classifyReadError(error) };
  }
}
const show = (r) => `${r.status}/${r.code ?? '-'}/${(r.message ?? r.state ?? '').slice(0, 48)}`;

describe('F5.3 lectura efectiva: errores reales y su clasificación (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    boot = await bootstrapLab({ run: `err${RUN}`, probe: false });
    ({ A, P1, env } = boot);
  });
  after(() => {
    console.log(`RESUMEN F5 ERRORES DE LECTURA RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`f5readerr-${RUN}`)}`);
  });

  test('ERR-01 sesión válida del propietario: sin error', async () => {
    const r = await read(withJwt(await tokenOf(A.ath1)));
    verify('ERR-01', 'propietario con sesión válida', '200/-/ sin error', `${r.status}/${r.code ?? '-'}/${r.kind === null ? ' sin error' : r.kind}`);
  });

  test('ERR-02 sesión expirada, firma inválida y token malformado: SESSION (no es una denegación de permisos)', async () => {
    const good = await tokenOf(A.ath1);
    const payload = payloadOf(good);
    const expired = await read(withJwt(sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 3600 }, env.JWT_SECRET)));
    verify('ERR-02a', 'JWT expirado (firmado con la clave local, exp en el pasado)', '401/PGRST303/JWT expired -> SESSION', `${expired.status}/${expired.code}/${expired.message} -> ${expired.kind}`);
    const badSig = await read(withJwt(sign(payload, 'otra-clave-ficticia')));
    verify('ERR-02b', 'firma inválida', `401/PGRST301 -> ${READ_ERROR.SESSION}`, `${badSig.status}/${badSig.code} -> ${badSig.kind}`);
    const malformed = await read(withJwt('no-es-un-jwt'));
    verify('ERR-02c', 'token malformado', `401/PGRST301 -> ${READ_ERROR.SESSION}`, `${malformed.status}/${malformed.code} -> ${malformed.kind}`);
  });

  test('ERR-03 sin sesión (solo clave anónima): 401 42501 -> SESSION; token autenticado sin usuario: AUTH_REQUIRED -> SESSION', async () => {
    const anon = await read(withJwt(null));
    verify('ERR-03a', 'anónimo sin permiso de EXECUTE', `401/42501 -> ${READ_ERROR.SESSION}`, `${anon.status}/${anon.code} -> ${anon.kind}`);
    // Rol authenticated sin `sub`: auth.uid() es nulo dentro de la RPC.
    const noSub = await read(withJwt(sign({ role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 }, env.JWT_SECRET)));
    verify('ERR-03b', 'JWT con rol authenticated y sin usuario', `-> ${READ_ERROR.SESSION}`, `${show(noSub)} -> ${noSub.kind}`, noSub.kind === READ_ERROR.SESSION);
  });

  test('ERR-04 denegaciones comprobadas: la RPC responde GENESIS_NUTRITION_PROGRAM_FORBIDDEN con el mismo código para todos los motivos', async () => {
    const other = await read(withJwt(await tokenOf(A.ath2)));
    verify('ERR-04a', 'atleta ajeno', `400/P0001/GENESIS_NUTRITION_PROGRAM_FORBIDDEN -> ${READ_ERROR.DENIED}`, `${other.status}/${other.code}/${other.message} -> ${other.kind}`);
    const unassigned = await read(withJwt(await tokenOf(A.coachE2)));
    verify('ERR-04b', 'coach no asignado', `-> ${READ_ERROR.DENIED}`, `${show(unassigned)} -> ${unassigned.kind}`, unassigned.kind === READ_ERROR.DENIED);
    const missing = await read(withJwt(await tokenOf(A.ath1)), '00000000-0000-0000-0000-000000000000');
    verify('ERR-04c', 'programa inexistente', `-> ${READ_ERROR.DENIED}`, `${show(missing)} -> ${missing.kind}`, missing.kind === READ_ERROR.DENIED);
    // El motivo NO es distinguible desde el cliente: mismo código y mismo mensaje.
    verify('ERR-04d', 'el cliente no puede distinguir el motivo (mismo estado, código y mensaje)', '1', String(new Set([other, unassigned, missing].map(show)).size));
  });

  test('ERR-05 permisos revocados y cuenta suspendida mientras la sesión sigue siendo válida (se restauran)', async () => {
    const athToken = await tokenOf(A.ath1);
    const coachToken = await tokenOf(A.coachE);
    const uid = A.ath1.id;
    sql(`update public.users_master set account_status='SUSPENDED' where id='${uid}';`);
    try {
      const suspended = await read(withJwt(athToken));
      verify('ERR-05a', 'cuenta suspendida con el JWT aún vigente', `400/P0001 -> ${READ_ERROR.DENIED}`, `${suspended.status}/${suspended.code} -> ${suspended.kind}`);
    } finally { sql(`update public.users_master set account_status='ACTIVE' where id='${uid}';`); }
    const prev = sql(`select coach_id from public.athletes_profile where user_id='${uid}';`)[0][0];
    sql(`update public.athletes_profile set coach_id=(select id from public.coaches_profile where user_id='${A.coachE2.id}') where user_id='${uid}';`);
    try {
      const revoked = await read(withJwt(coachToken));
      verify('ERR-05b', 'el coach pierde la asignación del atleta con el JWT aún vigente', `400/P0001 -> ${READ_ERROR.DENIED}`, `${revoked.status}/${revoked.code} -> ${revoked.kind}`);
    } finally { sql(`update public.athletes_profile set coach_id='${prev}' where user_id='${uid}';`); }
    const back = await read(withJwt(athToken));
    verify('ERR-05c', 'restaurado el estado, la lectura vuelve a funcionar', '200', String(back.status));
  });

  test('ERR-06 lo que no es denegación ni sesión: dato inválido y conexión rechazada', async () => {
    const day = await read(withJwt(await tokenOf(A.ath1)), P1, 'OTRO');
    verify('ERR-06a', 'tipo de día inválido (error del cliente, no una denegación)', `400/P0001/GENESIS_NUTRITION_DAY_TYPE_INVALID -> ${READ_ERROR.UNKNOWN}`, `${day.status}/${day.code}/${day.message} -> ${day.kind}`);
    const down = await read(withJwt(await tokenOf(A.ath1), 'http://127.0.0.1:1'));
    verify('ERR-06b', 'conexión rechazada (puerto sin servicio)', `0/TypeError: fetch failed -> ${READ_ERROR.TEMPORARY}`, `${down.status}/${down.message} -> ${down.kind}`);
  });
});
