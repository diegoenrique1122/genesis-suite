// Cierre posterior a Cloudflare (aceptación del 3 dic 2026), defectos de interfaz:
//   D9  Super Admin mostraba códigos internos (IGNICION, EVOLUCION, ELITE, ACTIVE, solicitudes UPGRADE…).
//   D10 contraste 3,98:1 en los textos secundarios del registro y 3,3:1 en «Guardar Override y Aprobar Protocolo General».
//   D12 Trainer Pro: seis nombres accesibles solo en español; el historial formateaba números y horas con 'es' en inglés.
// Los valores canónicos (lo que se guarda o se envía) no cambian: solo su presentación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accountStatusLabel, adminPlanLabel, coachRequestLabel } from '../../src/utils/adminDisplayText.js';
import { trainerExerciseLabel, trainerSetLabel } from '../../src/utils/trainerProLabels.js';
import { buildSessionReport, formatCompletedAt, summarizeTrainingHistory } from '../../src/utils/trainingExecutionReport.js';

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const CODES = /\b(IGNICION|EVOLUCION|ELITE|SIN_PLAN|ACTIVE|PENDING|SUSPENDED|UNKNOWN|UPGRADE|DOWNGRADE|PAUSE)\b/;

test('D9 · estado, plan y solicitud legibles en español e inglés, nunca el código', () => {
  assert.equal(accountStatusLabel('ACTIVE', 'es'), 'Activa');
  assert.equal(accountStatusLabel('SUSPENDED', 'en'), 'Suspended');
  assert.equal(adminPlanLabel('EVOLUCION', 'es'), 'Evolución');
  assert.equal(adminPlanLabel('ELITE', 'en'), 'Elite');
  assert.equal(adminPlanLabel('SIN_PLAN', 'es'), 'Sin plan');
  assert.equal(coachRequestLabel('UPGRADE', 'ELITE', 'es'), 'Upgrade de plan · Élite');
  assert.equal(coachRequestLabel('PAUSE', null, 'en'), 'License pause');
  for (const locale of ['es', 'en']) {
    for (const status of ['ACTIVE', 'PENDING', 'SUSPENDED', 'UNKNOWN', null, 'RARO']) assert.doesNotMatch(accountStatusLabel(status, locale), CODES, `${locale} ${status}`);
    for (const plan of ['IGNICION', 'EVOLUCION', 'ELITE', 'SIN_PLAN', null, 'ELITE_X']) assert.doesNotMatch(adminPlanLabel(plan, locale), CODES, `${locale} ${plan}`);
    for (const type of ['UPGRADE', 'DOWNGRADE', 'PAUSE', 'OTRO']) for (const plan of ['IGNICION', 'EVOLUCION', 'ELITE', null]) {
      assert.doesNotMatch(coachRequestLabel(type, plan, locale), CODES, `${locale} ${type} ${plan}`);
    }
  }
  assert.doesNotMatch(adminPlanLabel('ELITE_X', 'es'), /ELITE_X/);
  assert.doesNotMatch(coachRequestLabel('RARO', 'ELITE_X', 'es'), /RARO|ELITE_X/);
});

test('D9 · el panel de Super Admin y la analítica pintan etiquetas, no códigos (los valores del filtro siguen siendo canónicos)', () => {
  const admin = source('src/pages/SuperAdminDashboard.jsx');
  assert.doesNotMatch(admin, />\{c\.account_status\}</);
  assert.doesNotMatch(admin, />\{c\.b2b_plan( \|\| '—')?\}</);
  assert.doesNotMatch(admin, /uiText\("(IGNICION|EVOLUCION|ELITE)"/);
  assert.doesNotMatch(admin, /\{r\.request_type\} \{r\.requested_plan\}/);
  assert.doesNotMatch(admin, /<td className="p-3">\{normalizeAdminPlan\(athlete\.b2c_plan\)\}<\/td>/);
  const analytics = source('src/components/AdminAnalytics.jsx');
  assert.match(analytics, /<option key=\{value\} value=\{value\}>\{adminPlanLabel\(value, locale\)\}<\/option>/);
  assert.doesNotMatch(analytics, /<option key=\{value\}>\{value\}<\/option>/);
  assert.doesNotMatch(analytics, /aria-label=\{key\}/);
});

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('D10 · contraste AA (≥ 4,5:1) en el registro y en el botón de aprobación del protocolo', () => {
  const css = source('src/index.css');
  const color = css.match(/\.genesis-public-auth \.text-neutral-500 \{ color:(#[0-9a-f]{6}); \}/)?.[1];
  assert.ok(color, 'regla del registro presente');
  assert.ok(contrast(color, '#111111') >= 4.5, `${color} sobre la tarjeta #111: ${contrast(color, '#111111').toFixed(2)}`);
  assert.ok(contrast(color, '#0a0a0a') >= 4.5);
  for (const page of ['src/pages/RegisterAthlete.jsx', 'src/pages/RegisterCoach.jsx']) assert.match(source(page), /genesis-public-auth/, `${page} dentro del ámbito de la regla`);
  const profile = source('src/pages/ClientProfile.jsx');
  const button = profile.split('\n').find((line) => line.includes('onClick={handleApproveRoutine}') && line.includes('text-white'));
  assert.match(button, /bg-green-700 hover:bg-green-800/);
  assert.ok(contrast('#ffffff', '#15803d') >= 4.5 && contrast('#ffffff', '#166534') >= 4.5, 'blanco sobre green-700 y green-800 (Tailwind 3)');
});

test('D12 · nombres accesibles de Trainer Pro: el español es el contrato de los arneses; el inglés no mezcla español', () => {
  assert.equal(trainerSetLabel('Press de Banca', 1, 'weight', 'es'), 'Press de Banca serie 1 peso');
  assert.equal(trainerSetLabel('Sentadilla', 2, 'reps', 'es'), 'Sentadilla serie 2 repeticiones');
  assert.equal(trainerSetLabel('Sentadilla', 1, 'rir', 'es'), 'Sentadilla serie 1 RIR');
  assert.equal(trainerSetLabel('Sentadilla', 3, 'skip', 'es'), 'Sentadilla serie 3 omitir');
  assert.equal(trainerSetLabel('Sentadilla', 3, 'unskip', 'es'), 'Sentadilla serie 3 deshacer omisión');
  assert.equal(trainerExerciseLabel('Remo con Barra', 'substitute', 'es'), 'Remo con Barra hice otro ejercicio');
  assert.equal(trainerExerciseLabel('Remo con Barra', 'performed', 'es'), 'Remo con Barra ejercicio ejecutado');
  assert.equal(trainerSetLabel('Squat', 1, 'weight', 'en'), 'Squat set 1 weight');
  assert.equal(trainerSetLabel('Squat', 2, 'unskip', 'en'), 'Squat set 2 undo skip');
  assert.equal(trainerExerciseLabel('Row', 'substitute', 'en'), 'Row I did another exercise');
  for (const field of ['weight', 'reps', 'rir', 'skip', 'unskip']) assert.doesNotMatch(trainerSetLabel('Squat', 1, field, 'en'), /serie|peso|repeticiones|omit|omisión/);
  for (const action of ['substitute', 'performed']) assert.doesNotMatch(trainerExerciseLabel('Row', action, 'en'), /hice|ejercicio|ejecutado/);
  const trainer = source('src/pages/AppTrainerPro.jsx');
  assert.doesNotMatch(trainer, /aria-label=\{`\$\{exe\.name\} (serie|hice|ejercicio)/);
});

test('D12 · historial: hora y fecha en el idioma del usuario; los datos canónicos no cambian', () => {
  const at = '2026-12-01T23:30:00Z';
  assert.equal(formatCompletedAt(at, 'America/Bogota', 'es'), '18:30');
  assert.match(formatCompletedAt(at, 'America/Bogota', 'en'), /^06:30\sPM$/);
  assert.equal(formatCompletedAt(at, 'America/Bogota'), '18:30', 'sin idioma sigue en español (compatibilidad)');
  const report = buildSessionReport({ id: 's1', routine_day: 1, local_date: '2026-12-01', completed_at: at, time_zone: 'America/Bogota', workout_snapshot: {}, performance_data: {} });
  assert.equal(report.completedAt, at);
  assert.equal(report.timeLabel, '18:30');
  assert.equal(summarizeTrainingHistory([report])[0].localDate, '2026-12-01');
  const component = source('src/components/TrainingExecutionReport.jsx');
  assert.doesNotMatch(component, /Intl\.(NumberFormat|DateTimeFormat)\('es'/);
  assert.doesNotMatch(component, /\{session\.label\}/);
  assert.equal(new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(1234.5), '1,234.5');
  assert.equal(new Intl.NumberFormat('es', { maximumFractionDigits: 1 }).format(1234.5), '1234,5');
});

test('D11 · eventos de sesión: solo recargan cuando cambia la cuenta o el usuario; nunca por reconfirmar la misma sesión', async () => {
  // F7.2b: la política D11 vive en `classifyAuthEvent` y hay una sola suscripción a Supabase Auth (session/sessionStore.js);
  // el tema y el idioma cargan una vez por generación de sesión, sin escucha propia.
  const { classifyAuthEvent, NEW_GENERATION, SESSION_CHANGE } = await import('../../src/session/sessionEvents.js');
  const jwt = (sid) => `h.${Buffer.from(JSON.stringify({ session_id: sid })).toString('base64url')}.f`;
  const session = (userId, sid = 'S1') => ({ user: { id: userId }, access_token: jwt(sid) });
  const loaded = { userId: 'u1', sessionId: 'S1' };
  const reloads = (current, event, value) => NEW_GENERATION.has(classifyAuthEvent(current, event, value));
  assert.equal(classifyAuthEvent(undefined, 'INITIAL_SESSION', session('u1')), SESSION_CHANGE.INITIAL, 'la carga al arrancar es la única de esta sesión');
  assert.equal(reloads(loaded, 'INITIAL_SESSION', session('u1')), false, 'otro suscriptor no repite la carga');
  assert.equal(reloads(loaded, 'SIGNED_IN', session('u1')), false, 'SIGNED_IN al volver a la pestaña con la misma cuenta');
  assert.equal(reloads(loaded, 'TOKEN_REFRESHED', session('u1')), false);
  assert.equal(reloads(null, 'SIGNED_IN', session('u1')), true, 'inicio de sesión desde el acceso');
  assert.equal(reloads(loaded, 'SIGNED_IN', session('u2')), true, 'otra cuenta');
  assert.equal(reloads(loaded, 'SIGNED_IN', session('u1', 'S2')), true, 'sesión nueva del mismo usuario');
  assert.equal(reloads(loaded, 'SIGNED_OUT', null), true);
  assert.equal(classifyAuthEvent(loaded, 'USER_UPDATED', session('u1')), SESSION_CHANGE.USER_UPDATED, 'relectura de identidad en segundo plano');
  assert.equal(reloads(null, 'PASSWORD_RECOVERY', session('u1', 'S9')), true, 'enlace de recuperación: sesión nueva');
  for (const path of ['src/contexts/ThemeContext.jsx', 'src/contexts/LocaleContext.jsx']) {
    assert.doesNotMatch(source(path), /onAuthStateChange\(/, `${path}: sin suscripción propia a Auth`);
  }
  assert.equal((source('src/session/sessionStore.js').match(/onAuthStateChange\(/g) ?? []).length, 1);
  // Las recargas necesarias del tema siguen: foco, visibilidad, intervalo y cambio del tema del administrador en otra pestaña.
  const theme = source('src/contexts/ThemeContext.jsx');
  for (const hook of ["window.addEventListener('focus', refreshVisible)", "document.addEventListener('visibilitychange', refreshVisible)", 'window.setInterval(refreshVisible, 60000)', "window.addEventListener('storage', refreshStorage)"]) {
    assert.ok(theme.includes(hook), hook);
  }
});
