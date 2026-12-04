// Aceptación posterior a Cloudflare (QA 3 dic 2026): el barrido de interfaz servido encontró controles sin nombre accesible
// (botones de volver solo con icono y 12 campos numéricos del editor de rutina) y la pestaña Nutrición activa con contraste
// 1,14:1 (texto ámbar sobre fondo blanco). Estas comprobaciones de fuente evitan que vuelvan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('botones de volver con solo icono tienen nombre accesible', () => {
  assert.match(read('src/pages/CoachNotifications.jsx'), /<button aria-label=\{uiText\("Atrás", locale\)\} onClick=\{\(\) => navigate\('\/coach'\)\}/);
  assert.match(read('src/pages/AppTrainerPro.jsx'), /<button aria-label=\{uiText\("Atrás", locale\)\} onClick=\{\(\) => navigate\('\/client'\)\}/);
});

test('los campos de series, repeticiones, RIR y descanso del editor de rutina tienen nombre accesible', () => {
  const source = read('src/pages/ClientProfile.jsx');
  for (const [label, field] of [['Sets', 'sets'], ['Reps', 'reps'], ['RIR (Fallo)', 'rir'], ['Descanso', 'restSets']]) {
    assert.ok(source.includes(`<input aria-label={uiText("${label}", locale)+' '+(exIndex+1)} value={exe.${field}}`), field);
  }
  assert.doesNotMatch(source, /<input value=\{exe\.(sets|reps|rir|restSets)\}/);
});

test('la pestaña Nutrición activa conserva texto oscuro sobre fondo blanco', () => {
  const source = read('src/pages/ClientProfile.jsx');
  const active = /activeTab === 'NUTRITION' \? '([^']*)'/.exec(source)?.[1];
  assert.ok(active, 'clase activa de Nutrición');
  assert.match(active, /\bbg-white\b/);
  assert.match(active, /\btext-black\b/);
  assert.doesNotMatch(active, /\btext-amber-\d+/);
});
