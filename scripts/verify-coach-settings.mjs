import assert from 'node:assert/strict';
import { loadCoachSettings, coachRegistrationLink } from '../src/services/coachSettingsService.js';

// A failed roster/referral query must never turn into a successful empty list.
function clientWith({ failTable = '', failRpc = false, missingProfile = false, referred = [] } = {}) {
  const calls = [];
  return {
    calls,
    rpc(name, params) {
      calls.push({ rpc: name, params });
      return Promise.resolve(failRpc ? { data: null, error: new Error('Connection unavailable') } : { data: referred, error: null });
    },
    from(table) {
      const call = { table, filters: [], columns: '' };
      calls.push(call);
      const query = {
        select(columns = '') { call.columns = columns; return query; },
        eq(field, value) { call.filters.push([field, value]); return query; },
        order() { return query; },
        single() { return query; },
        maybeSingle() { return query; },
        then(resolve, reject) {
          let data = null;
          const error = table === failTable ? new Error('Connection unavailable') : null;
          if (table === 'coaches_profile') data = missingProfile ? null : { id: 'coach-one', user_id: 'user-one' };
          return Promise.resolve({ data, error }).then(resolve, reject);
        },
      };
      return query;
    },
  };
}

const unauthenticated = clientWith();
await assert.rejects(loadCoachSettings(unauthenticated, null));
assert.equal(unauthenticated.calls.length, 0);
await assert.rejects(loadCoachSettings(clientWith({ missingProfile: true }), 'user-one'));
for (const failTable of ['coaches_profile', 'super_admin_settings', 'user_preferences']) {
  await assert.rejects(loadCoachSettings(clientWith({ failTable }), 'user-one'), /Connection unavailable/);
}
await assert.rejects(loadCoachSettings(clientWith({ failRpc: true }), 'user-one'), /Connection unavailable/);
const client = clientWith();
const result = await loadCoachSettings(client, 'user-one');
assert.deepEqual(result.referredCoaches, []);
assert.equal(client.calls.some((q) => q.table === 'athletes_profile'), false);
assert.ok(client.calls.filter((q) => q.table === 'user_preferences').every((q) => q.filters.some(([k,v]) => k === 'user_id' && v === 'user-one')));

// F4: referidos desde el lector canónico de F0 (RPC sin parámetros del navegador), nunca desde las columnas heredadas.
const referredClient = clientWith({ referred: [
  { id: 'c2', full_name: 'Coach B', plan: 'EVOLUCION', created_at: '2026-11-02T00:00:00Z', active_athletes: 3, limit: 15 },
  { id: 'c1', full_name: 'Coach A', plan: 'ELITE', created_at: '2026-11-01T00:00:00Z', active_athletes: 0, limit: 149 },
] });
const referred = (await loadCoachSettings(referredClient, 'user-one')).referredCoaches;
assert.deepEqual(referred.map((c) => [c.id, c.b2b_plan, c.active_athletes, c.athlete_limit]), [['c1', 'ELITE', 0, 149], ['c2', 'EVOLUCION', 3, 15]]);
assert.deepEqual(referredClient.calls.filter((q) => q.rpc).map((q) => [q.rpc, q.params]), [['genesis_referred_coaches', undefined]]);
assert.equal(referredClient.calls.some((q) => q.filters?.some(([field]) => field === 'referred_by_coach_id')), false);
assert.equal(referredClient.calls.some((q) => /active_clients_count|max_clients_limit/.test(q.columns || '')), false);
assert.equal(coachRegistrationLink('https://beta.example'), 'https://beta.example/register/coach');
console.log('GENESIS_COACH_SETTINGS_CONTRACT_PASS');
