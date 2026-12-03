// Comprueba, SIN enviar correos, si Supabase Auth de revisión acepta como destino de recuperación una URL dada (lista de
// redirecciones permitidas) y a qué origen apunta hoy `site_url` (destino por defecto).
//   node tools/review/with-review-keys.mjs tools/review/auth-redirect-check.mjs [--url https://genesis-os-review.diegoenrique1122.workers.dev/]
// Crea una cuenta QA temporal qa-cfm-<corrida>@example.com, genera un enlace de recuperación con la API de administración (no
// envía correo), lee su redirect_to y borra la cuenta en `finally`, comprobando que no queda. No imprime claves ni enlaces.
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const REF = 'tmavvpogmyhecocmhrtz';
const API = `https://${REF}.supabase.co`;
const i = process.argv.indexOf('--url');
const wanted = i >= 0 ? process.argv[i + 1] : 'https://genesis-os-review.diegoenrique1122.workers.dev/';
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!adminKey) { console.error('Falta GENESIS_REVIEW_ADMIN_KEY (usa tools/review/with-review-keys.mjs).'); process.exit(2); }
const admin = createClient(API, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
const email = `qa-cfm-${randomBytes(3).toString('hex')}@example.com`;
let userId = null;
let code = 1;
try {
  const created = await admin.auth.admin.createUser({ email, password: `${randomBytes(18).toString('base64url')}A9!`, email_confirm: true, user_metadata: { genesis_registration_type: 'COACH', full_name: 'QA CFM' } });
  if (created.error) throw new Error(`alta QA: ${created.error.message}`);
  userId = created.data.user.id;
  const probe = async (redirectTo) => {
    const r = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo } });
    if (r.error) throw new Error(`enlace: ${r.error.message}`);
    const link = new URL(r.data.properties.action_link);
    return r.data.properties.redirect_to || link.searchParams.get('redirect_to') || '';
  };
  const got = await probe(wanted);
  const fallback = await probe('https://example.invalid/genesis-no-permitida');
  const allowed = got === wanted || got.startsWith(wanted);
  console.log(`AUTH revisión · destino solicitado ${wanted} → ${allowed ? 'PERMITIDO' : `NO permitido (cae en ${new URL(got).origin})`}`);
  console.log(`  site_url actual (destino por defecto): ${fallback ? new URL(fallback).origin : 'desconocido'}`);
  code = allowed ? 0 : 3;
} catch (error) {
  console.error(`AUTH: ${error.message}`);
} finally {
  if (userId) {
    await admin.auth.admin.deleteUser(userId);
    const left = await admin.auth.admin.getUserById(userId);
    const rows = await admin.from('users_master').select('id', { count: 'exact', head: true }).eq('id', userId);
    const notices = await admin.from('system_notifications').select('id', { count: 'exact', head: true }).or(`recipient_id.eq.${userId},resource_id.eq.${userId}`);
    console.log(`  limpieza: cuenta QA ${left.data?.user ? 'NO borrada' : 'borrada'} · users_master ${rows.count ?? '?'} · avisos ${notices.count ?? '?'}`);
    if (left.data?.user || rows.count || notices.count) code = 1;
  }
}
process.exit(code);
