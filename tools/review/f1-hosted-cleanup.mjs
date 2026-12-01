// F1 · Limpieza de una corrida del E2E alojado que no llegó a su `finally` (red de seguridad). Solo revisión.
//   node tools/review/with-review-keys.mjs tools/review/f1-hosted-cleanup.mjs <corrida>        -> ensayo: lista lo que borraría
//   node tools/review/with-review-keys.mjs tools/review/f1-hosted-cleanup.mjs <corrida> --execute
// Solo toca cuentas cuyo correo es exactamente qa-f1-<etiqueta>-<corrida>@example.com y lo que cuelga de ellas: objetos de
// Storage de sus atletas (por la API), avisos sobre esos atletas (resource_id, sin cascada), audit_logs y las cuentas.
import { createClient } from '@supabase/supabase-js';

const REF = 'tmavvpogmyhecocmhrtz';
const API = `https://${REF}.supabase.co`;
const [run] = process.argv.slice(2);
const execute = process.argv.includes('--execute');
if (!/^f1[0-9a-f]{6}$/.test(run ?? '')) throw new Error('uso: f1-hosted-cleanup.mjs <corrida f1xxxxxx> [--execute]');
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!adminKey) throw new Error('Falta GENESIS_REVIEW_ADMIN_KEY');
const admin = createClient(API, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const pattern = new RegExp(`^qa-f1-[a-z0-9-]+-${run}@example\\.com$`);

const users = [];
for (let page = 1; page < 100; page += 1) {
  const { users: batch } = checked(await admin.auth.admin.listUsers({ page, perPage: 200 }), 'listUsers');
  users.push(...batch.filter((u) => pattern.test(u.email ?? '')));
  if (batch.length < 200) break;
}
const ids = users.map((u) => u.id);
const athletes = ids.length ? checked(await admin.from('athletes_profile').select('id').in('user_id', ids), 'atletas').map((r) => r.id) : [];
async function listRecursive(prefix) {
  const out = [];
  const { data, error } = await admin.storage.from('athlete_evidence').list(prefix, { limit: 1000 });
  if (error) throw new Error(`listar ${prefix}: ${error.message}`);
  for (const item of data ?? []) {
    if (item.id) out.push(`${prefix}/${item.name}`);
    else out.push(...await listRecursive(`${prefix}/${item.name}`));
  }
  return out;
}
const objects = [];
for (const pid of athletes) objects.push(...await listRecursive(pid));
console.log(`Corrida ${run}: ${ids.length} cuentas QA, ${athletes.length} atletas, ${objects.length} objetos de Storage.`);
if (!execute) { console.log('Ensayo: no se borró nada (añade --execute).'); process.exit(0); }

if (objects.length) checked(await admin.storage.from('athlete_evidence').remove(objects), 'borrar objetos');
if (athletes.length) checked(await admin.from('system_notifications').delete().in('resource_id', athletes), 'avisos sobre atletas');
if (ids.length) checked(await admin.from('audit_logs').delete().in('user_id', ids), 'audit_logs');
for (const id of ids) { const { error } = await admin.auth.admin.deleteUser(id); if (error) console.log(`no se pudo borrar una cuenta: ${error.message}`); }

const countOf = async (table, column, values) => {
  if (!values.length) return 0;
  const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values);
  if (error) throw new Error(`contar ${table}: ${error.message}`);
  return count;
};
let left = 0;
for (const pid of athletes) left += (await listRecursive(pid)).length;
const remaining = {
  auth: (await Promise.all(ids.map(async (id) => ((await admin.auth.admin.getUserById(id)).data?.user ? 1 : 0)))).reduce((a, b) => a + b, 0),
  usersMaster: await countOf('users_master', 'id', ids),
  athletes: await countOf('athletes_profile', 'id', athletes),
  notifications: (await countOf('system_notifications', 'recipient_id', ids)) + (await countOf('system_notifications', 'resource_id', athletes)),
  programs: await countOf('athlete_programs', 'athlete_id', athletes),
  photos: await countOf('athlete_photos', 'athlete_id', athletes),
  dailyLogs: await countOf('daily_logs', 'user_id', ids),
  auditLogs: await countOf('audit_logs', 'user_id', ids),
  objects: left,
};
console.log(`Limpieza ${run}: quedan ${JSON.stringify(remaining)}`);
process.exit(Object.values(remaining).every((n) => n === 0) ? 0 : 1);
