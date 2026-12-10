// F7.5 · Compuerta del alta pendiente: un atleta sin el alta completada (cuenta nueva o reiniciada) solo ve el cuestionario
// inicial desde cualquier ruta del atleta; Coach y Super Admin no se ven afectados; al completar el alta la identidad de la
// sesión se relee antes de entrar al portal (sin rebote al cuestionario).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ONBOARDING_PATH, enterPortalAfterOnboarding, pendingOnboardingRedirect } from '../../src/session/onboardingGate.js';
import { ATHLETE_COLUMNS } from '../../src/session/identityLoader.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const APP = read('src/App.jsx');
const ONBOARDING = read('src/pages/ClientOnboarding.jsx');

test('F7.5 compuerta: atleta pendiente → cuestionario; con alta, en el cuestionario o sin perfil → sigue', () => {
  const pending = { is_onboarded: false };
  assert.equal(ONBOARDING_PATH, '/client/onboarding');
  assert.equal(pendingOnboardingRedirect({ role: 'ATHLETE', athleteProfile: pending }), '/client/onboarding');
  assert.equal(pendingOnboardingRedirect({ role: 'ATHLETE', athleteProfile: { is_onboarded: null } }), '/client/onboarding', 'solo true cuenta como alta');
  assert.equal(pendingOnboardingRedirect({ role: 'ATHLETE', athleteProfile: pending, allowPendingOnboarding: true }), null);
  assert.equal(pendingOnboardingRedirect({ role: 'ATHLETE', athleteProfile: { is_onboarded: true } }), null);
  assert.equal(pendingOnboardingRedirect({ role: 'ATHLETE', athleteProfile: { is_onboarded: true }, allowPendingOnboarding: true }), null);
  assert.equal(pendingOnboardingRedirect({ role: 'ATHLETE', athleteProfile: null }), null, 'sin perfil decide la compuerta de perfil operacional');
  for (const role of ['COACH', 'SUPER_ADMIN', null]) {
    assert.equal(pendingOnboardingRedirect({ role, athleteProfile: pending }), null, `${role}: el modo inmersivo no pasa por el alta`);
  }
  assert.match(ATHLETE_COLUMNS, /\bis_onboarded\b/, 'la identidad canónica trae el estado del alta');
});

test('F7.5 compuerta en la ruta protegida: después del rol y antes de las compuertas de modo, perfil y plan', () => {
  const at = (marker) => { const i = APP.indexOf(marker); assert.ok(i > 0, marker); return i; };
  const role = at('// ROLE GATE');
  const gate = at('// PENDING ONBOARDING GATE (F7.5)');
  const modeGate = at('// MODE GATE');
  const profile = at('// OPERATIONAL PROFILE GATE');
  const plan = at('// APP ENTITLEMENT GATE');
  const granted = at('// ACCESS GRANTED');
  assert.ok(role < gate && gate < modeGate && modeGate < profile && profile < plan && plan < granted);
  assert.match(APP.slice(gate, modeGate), /pendingOnboardingRedirect\(\{\s*role,\s*athleteProfile: authData\.athleteProfile,\s*allowPendingOnboarding,\s*\}\)/);
  assert.match(APP.slice(gate, modeGate), /<Navigate\s+to=\{onboardingRedirect\}\s+replace\s*\/>/);
});

test('F7.5 solo el cuestionario admite el alta pendiente; todas las rutas del atleta pasan por la ruta protegida', () => {
  // Cada <Route …> hasta el siguiente <Route o el cierre de <Routes>: [bloque, ruta literal, ruta por constante, elemento].
  const body = APP.slice(APP.indexOf('<Routes>'), APP.indexOf('</Routes>'));
  const routes = body.split(/(?=<Route\s)/).filter((b) => /^<Route\s/.test(b)).map((block) => {
    const m = block.match(/^<Route\s+path=(?:"([^"]+)"|\{(\w+)\})/);
    assert.ok(m, `ruta legible: ${block.slice(0, 60)}`);
    return [block, m[1], m[2], block];
  });
  assert.ok(routes.length > 10, 'rutas encontradas');
  const allowing = routes.filter(([, , , element]) => /allowPendingOnboarding/.test(element)).map(([, path]) => path);
  assert.deepEqual(allowing, ['/client/onboarding']);
  const athleteRoutes = routes.filter(([, , , element]) => /'ATHLETE'/.test(element)).map(([, path, constant]) => path ?? constant);
  assert.deepEqual(athleteRoutes.sort(), ['/chat', '/client', '/client/arquitecto', '/client/disciplina', '/client/entrenamiento', '/client/insignias', '/client/onboarding', 'WOMENS_PERFORMANCE_PATH'].sort());
  for (const [, path, constant, element] of routes) {
    if (/'ATHLETE'/.test(element)) assert.match(element, /<ProtectedRoute/, `${path ?? constant} protegida`);
  }
  assert.match(APP, /<Route path="\/client\/hormonal" element=\{<Navigate to=\{WOMENS_PERFORMANCE_PATH\} replace \/>\} \/>/, 'la ruta antigua de Women\'s redirige a la protegida');
});

test('F7.5 al completar el alta: relee la identidad y entra al portal; si no puede, recarga en lugar de rebotar', async () => {
  const calls = [];
  const navigate = (path, options) => calls.push(['navigate', path, options]);
  const reload = (path) => calls.push(['reload', path]);
  assert.equal(await enterPortalAfterOnboarding(navigate, { refresh: async () => ({ athleteProfile: { is_onboarded: true } }), reload }), 'navigate');
  assert.deepEqual(calls.pop(), ['navigate', '/client', { replace: true }]);
  assert.equal(await enterPortalAfterOnboarding(navigate, { refresh: async () => ({ athleteProfile: { is_onboarded: false } }), reload }), 'reload');
  assert.deepEqual(calls.pop(), ['reload', '/client']);
  assert.equal(await enterPortalAfterOnboarding(navigate, { refresh: async () => null, reload }), 'reload');
  assert.equal(await enterPortalAfterOnboarding(navigate, { refresh: async () => { throw new Error('red'); }, reload }), 'reload');
  assert.equal(calls.filter(([kind]) => kind === 'navigate').length, 0);
  // El cuestionario usa esta salida (con la relectura de la sesión) y no navega directamente al portal tras el alta.
  assert.match(ONBOARDING, /import \{ refreshIdentity \} from '\.\.\/session\/sessionStore\.js';/);
  assert.match(ONBOARDING, /await enterPortalAfterOnboarding\(navigate, \{ refresh: refreshIdentity \}\);/);
  assert.doesNotMatch(ONBOARDING, /navigate\('\/client'\)/);
});
