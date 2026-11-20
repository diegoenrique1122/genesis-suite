// F5.4 (propuesta) - rutas REALES de escritura/lectura del registro diario y de athletes_profile.discipline_metrics en genesis-a25, con cuentas ficticias.
// Sirve de evidencia para la propuesta de contrato (docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md §11); no cambia nada del producto. Restaura lo que modifica.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { bootstrapLab } from './bootstrap.mjs';

const RUN = randomBytes(3).toString('hex');
let A;
let profileId;
let userId;

const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const meal = (n, status = 'YES') => ({ meal_num: n, status, photo_path: null });
const payload = (meals) => ({ time_zone: 'America/Bogota', metrics: { water: '2', sleep: '7', steps: '1000' }, training: { completed: 'YES', difficulty_note: '' }, meals });
const rpc = async (client, meals) => {
  const r = await client.rpc('save_daily_discipline_checkin', { p_payload: payload(meals) });
  return { ok: !r.error, status: r.status, message: r.error?.message ?? null, row: Array.isArray(r.data) ? r.data[0] : r.data };
};

describe('F5.4 propuesta: rutas reales de discipline_metrics y daily_logs (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    const boot = await bootstrapLab({ run: `disc${RUN}`, probe: false });
    A = boot.A;
    userId = A.ath1.id;
    profileId = sql(`select id from public.athletes_profile where user_id='${userId}';`)[0][0];
    sql(`delete from public.daily_logs where user_id='${userId}';`);
    sql(`update public.athletes_profile set discipline_metrics=null where id='${profileId}';`);
  });
  after(() => {
    try { sql(`delete from public.daily_logs where user_id='${userId}'; update public.athletes_profile set discipline_metrics=null where id='${profileId}';`); } catch (e) { console.log('limpieza:', e.message); }
    console.log(`RESUMEN F5.4 RUTAS DE DISCIPLINA RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`f5disc-${RUN}`)}`);
  });

  test('DSC-01 la RPC exige exactamente 5 comidas y escribe daily_logs Y athletes_profile.discipline_metrics', async () => {
    const four = await rpc(A.ath1.client, [1, 2, 3, 4].map((n) => meal(n)));
    verify('DSC-01a', '4 comidas se rechazan', 'false/exactly 5', `${four.ok}/${(four.message ?? '').match(/exactly 5/) ? 'exactly 5' : four.message}`);
    const six = await rpc(A.ath1.client, [1, 2, 3, 4, 5, 6].map((n) => meal(n)));
    verify('DSC-01b', '6 comidas se rechazan', 'false', String(six.ok));
    const five = await rpc(A.ath1.client, [1, 2, 3, 4, 5].map((n) => meal(n, n === 1 ? 'YES' : 'PENDING')));
    verify('DSC-01c', '5 comidas se aceptan', 'true', String(five.ok), five.ok);
    const sv = sql(`select habits_data->>'schema_version', jsonb_array_length(habits_data->'meals'), (select (discipline_metrics = d.habits_data)::text from public.athletes_profile p where p.id='${profileId}') from public.daily_logs d where d.user_id='${userId}';`)[0];
    verify('DSC-01d', 'schema_version 3, 5 comidas y discipline_metrics IDÉNTICO a habits_data (dato duplicado)', '3/5/true', sv.join('/'));
    const again = await rpc(A.ath1.client, [1, 2, 3, 4, 5].map((n) => meal(n, 'NO')));
    const rows = sql(`select count(*), (habits_data->'meals'->0->>'status') from public.daily_logs where user_id='${userId}' group by 2;`)[0];
    verify('DSC-01e', 'un segundo guardado REEMPLAZA el registro del día (1 fila, estado de la comida 1 = NO)', '1/NO', rows.join('/'), again.ok && rows.join('/') === '1/NO');
  });

  test('DSC-02 el atleta puede escribir DIRECTO athletes_profile.discipline_metrics; el coach asignado no', async () => {
    const own = await A.ath1.client.from('athletes_profile').update({ discipline_metrics: { schema_version: 99, forjado: true } }).eq('id', profileId).select('id');
    verify('DSC-02a', 'el atleta actualiza su propio discipline_metrics (sin pasar por la RPC)', '1 fila/sin error', `${own.data?.length ?? 0} fila/${own.error ? own.error.message : 'sin error'}`);
    const stored = sql(`select discipline_metrics->>'schema_version' from public.athletes_profile where id='${profileId}';`)[0][0];
    verify('DSC-02b', 'el valor forjado quedó guardado', '99', stored);
    const coach = await A.coachE.client.from('athletes_profile').update({ discipline_metrics: { x: 1 } }).eq('id', profileId).select('id');
    verify('DSC-02c', 'el coach asignado no puede (campo protegido)', 'false/protected', `${!coach.error}/${(coach.error?.message ?? '').match(/protected/) ? 'protected' : (coach.error?.message ?? 'sin error')}`);
  });

  test('DSC-03 el atleta puede escribir DIRECTO daily_logs.habits_data sin validación de contenido', async () => {
    sql(`delete from public.daily_logs where user_id='${userId}';`);
    const forged = { schema_version: 3, source: 'MANUAL_DISCIPLINE', time_zone: 'America/Bogota', meals: [{ meal_num: 1, status: 'YES' }], received_at: '2000-01-01T00:00:00Z', evidence_state: 'RECEIVED', extra: 'no validado' };
    const ins = await A.ath1.client.from('daily_logs').insert({ user_id: userId, log_date: '2026-01-02', habits_data: forged }).select('log_date');
    verify('DSC-03a', 'INSERT directo con 1 comida y campos arbitrarios (received_at/evidence_state) lo acepta la tabla', '1 fila/sin error', `${ins.data?.length ?? 0} fila/${ins.error ? ins.error.message : 'sin error'}`);
    const kept = sql(`select jsonb_array_length(habits_data->'meals'), habits_data->>'received_at', habits_data->>'extra' from public.daily_logs where user_id='${userId}';`)[0];
    verify('DSC-03b', 'se guardó tal cual (1 comida, received_at del cliente, clave extra)', '1/2000-01-01T00:00:00Z/no validado', kept.join('/'));
    const upd = await A.ath1.client.from('daily_logs').update({ habits_data: { ...forged, meals: [] } }).eq('user_id', userId).select('log_date');
    verify('DSC-03c', 'UPDATE directo también', '1 fila/sin error', `${upd.data?.length ?? 0} fila/${upd.error ? upd.error.message : 'sin error'}`);
  });

  test('DSC-04 aislamiento: otro atleta y el coach no asignado no escriben ni leen este registro', async () => {
    const other = await A.ath2.client.from('daily_logs').update({ habits_data: { robado: true } }).eq('user_id', userId).select('log_date');
    verify('DSC-04a', 'otro atleta no actualiza (0 filas)', '0', String(other.data?.length ?? 'error'));
    const readOther = await A.ath2.client.from('daily_logs').select('log_date').eq('user_id', userId);
    verify('DSC-04b', 'otro atleta no lo lee', '0', String(readOther.data?.length ?? 'error'));
    const coachRead = await A.coachE.client.from('daily_logs').select('log_date').eq('user_id', userId);
    verify('DSC-04c', 'el coach ASIGNADO sí lo lee (RLS can_read_athlete_user_data)', '1', String(coachRead.data?.length ?? 'error'));
    const unassigned = await A.coachE2.client.from('daily_logs').select('log_date').eq('user_id', userId);
    verify('DSC-04d', 'el coach NO asignado no lo lee', '0', String(unassigned.data?.length ?? 'error'));
    const coachWrite = await A.coachE.client.from('daily_logs').update({ habits_data: { x: 1 } }).eq('user_id', userId).select('log_date');
    verify('DSC-04e', 'el coach asignado no escribe', '0', String(coachWrite.data?.length ?? 'error'));
  });
});
