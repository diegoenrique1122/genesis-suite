// Herramientas de aceptación del dueño (recorrido, exportaciones y push): la redacción no deja salir datos personales.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dateFormats, safeHeader, unitCounts } from '../../tools/review/export-file-inspect.mjs';
import { redact, redactUrl, supabaseWrite } from '../../tools/review/owner-session-redaction.mjs';
import { buildQuery, describeChanges, parseArgs, userAgentFamily } from '../../tools/review/push-acceptance-watch.mjs';
import { ownProfileMatch } from '../../tools/review/owner-session-observer.mjs';

const ID = '59c004dc-0000-4000-8000-000000000001';

test('redact elimina JWT, claves, correos, UUID y números largos', () => {
  // Valores ficticios construidos en tiempo de ejecución para no dejar literales con forma de credencial.
  const jwt = ['eyJ' + 'hbGciOiJIUzI1', 'eyJ' + 'zdWIiOiIxMjM0', 'abcdefghijkl'].join('.');
  const key = 'sb_' + 'secret_' + 'abc123';
  const text = redact(`token ${jwt} ${key} a.b+c@d.com ${ID} 5551234567 ok`);
  assert.equal(text, 'token <jwt> <clave> <correo> <id> <num> ok');
});

test('redactUrl quita la consulta salvo pestañas cortas y sustituye identificadores', () => {
  assert.deepEqual(redactUrl(`https://x.supabase.co/rest/v1/athletes_profile?id=eq.${ID}&select=*`), { host: 'x.supabase.co', path: '/rest/v1/athletes_profile' });
  assert.deepEqual(redactUrl(`https://app.dev/coach/client/${ID}?tab=training&email=a@b.co`), { host: 'app.dev', path: '/coach/client/<id>?tab=training' });
});

test('supabaseWrite nombra tabla o RPC sin valores', () => {
  assert.equal(supabaseWrite('POST', 'https://x.supabase.co/rest/v1/user_preferences?on_conflict=user_id'), 'POST tabla user_preferences');
  assert.equal(supabaseWrite('POST', 'https://x.supabase.co/rest/v1/rpc/genesis_register_push_subscription'), 'POST rpc genesis_register_push_subscription');
  assert.equal(supabaseWrite('POST', 'https://x.supabase.co/auth/v1/token?grant_type=password'), 'POST auth token');
});

test('inspector: formatos de fecha, unidades y encabezados seguros', () => {
  assert.deepEqual(dateFormats(['2026-12-01', '25/12/2026', '12/25/2026', '1/2/2026']), { iso: 1, 'd/m/a': 1, 'm/d/a': 1, 'ambigua d/m o m/d': 1 });
  assert.deepEqual(unitCounts(['Peso (kg)', 'Load lb', 'lbs', 'kilogramo']), { kg: 1, lb: 2 });
  assert.equal(safeHeader('Peso (kg)'), 'Peso (kg)');
  assert.equal(safeHeader('persona@correo.com'), '<omitido>');
  assert.equal(safeHeader('5551234567'), '<omitido>');
});

test('observador de push: argumentos validados y salida sin endpoint ni textos', () => {
  assert.throws(() => parseArgs(['--ref', 'kfcprkjhlcimdfcxputm', '--recipient', 'x', '--since', '2026-12-04T00:00:00Z']), /UUID/);
  const args = parseArgs(['--ref', 'kfcprkjhlcimdfcxputm', '--recipient', ID, '--since', '2026-12-04T00:00:00Z', '--once']);
  assert.equal(args.once, true);
  assert.match(buildQuery(ID, args.since), /where user_id = '59c004dc-0000-4000-8000-000000000001'::uuid/);
  assert.doesNotMatch(buildQuery(ID, args.since), /'endpoint'|p256dh|auth_secret|'title'|'message'/);
  assert.equal(userAgentFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0 Safari/537.36'), 'Chrome/Windows');
  const first = { subs: [{ id: 'aaaa1111', ua: 'Chrome/1 Windows', host: 'fcm.googleapis.com', created: 't', disabled: false, failures: 0 }], notifs: [], jobs: [] };
  const next = { ...first, notifs: [{ id: 'bbbb2222', type: 'SYSTEM_TEST', resource: null, role: 'SUPER_ADMIN', created: 't2' }],
    jobs: [{ id: 'cccc3333', notif: 'bbbb2222', sub: 'aaaa1111', status: 'DELIVERED', attempts: 1, http: 201, error: null, delivered: 't3' }] };
  assert.deepEqual(describeChanges(first, next), [
    'aviso bbbb2222 tipo=SYSTEM_TEST recurso=null rol=SUPER_ADMIN creado=t2',
    'entrega cccc3333 aviso=bbbb2222 suscripción=aaaa1111 estado=DELIVERED intentos=1 http=201 error=- entregada=t3',
  ]);
});

test('ownProfileMatch: compara solo la consulta del perfil propio y nunca devuelve el identificador', () => {
  const base = 'https://kfcprkjhlcimdfcxputm.supabase.co/rest/v1/';
  assert.equal(ownProfileMatch(`${base}users_master?select=id%2Crole&id=eq.${ID}`, '59c004dc'), 'coincide');
  assert.equal(ownProfileMatch(`${base}users_master?select=role&id=eq.${ID}`, 'cdf2b766'), 'no coincide');
  assert.equal(ownProfileMatch(`${base}athletes_profile?id=eq.${ID}`, '59c004dc'), null);
  assert.equal(ownProfileMatch(`${base}users_master?select=id&role=eq.COACH`, '59c004dc'), null);
  assert.equal(ownProfileMatch(`${base}users_master?id=in.(${ID})`, '59c004dc'), null);
});
