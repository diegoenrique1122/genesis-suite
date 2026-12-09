import { uiText } from '../src/i18n/interfaceText.js';
// Verificación sin base de datos de la pantalla del coach (ClientProfile) cuando el programa de nutrición se activa mientras la pantalla está abierta.
// Se ejecuta el cuerpo REAL de queryNutritionGate, refreshNutritionGate, handleActivateAthleteProgram y handleSaveNutritionOverride con un cliente
// simulado, y se comprueba qué se envía al servidor, qué aviso aparece, qué estado cambia y qué NO se reintenta. Un estado de React se simula
// reconstruyendo los manejadores con el valor actual de la bandera (como hace un nuevo render).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OPEN_PROGRAM_MESSAGE, describeConcurrencyError, isNoRows, isOpenProgramExists, requireWrittenRow } from '../src/utils/writeResult.js';
import { ATHLETE_LIMIT_MESSAGE, CUSTOM_PLAN_STUDY_MESSAGE, describeAthleteLimitError } from '../src/utils/coachCapacity.js';
import { programActivationConfirmText } from '../src/utils/programActivationText.js';

const raw = readFileSync(new URL('../src/pages/ClientProfile.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = (startMarker, endMarker) => {
  const a = raw.indexOf(startMarker);
  assert.ok(a >= 0, `existe: ${startMarker}`);
  const b = raw.indexOf(endMarker, a);
  assert.ok(b > a, `termina: ${endMarker}`);
  return raw.slice(a, b + endMarker.length);
};
const SOURCES = {
  gate: cut('async function queryNutritionGate(', '\n}\n'),
  messages: cut('const FROZEN_NOT_SAVED =', 'recarga la página.`;'),
  refresh: cut('const refreshNutritionGate = async', '\n  };'),
  save: cut('const handleSaveNutritionOverride = async () => {', '\n  };'),
  activate: cut('const handleActivateAthleteProgram = async () => {', '\n  };'),
};
const FROZEN = { message: 'GENESIS_NUTRITION_LEGACY_FROZEN', code: 'P0001', details: null, hint: null };

// Mundo simulado: servidor (respuestas configurables), estado de React (bandera, clave del panel) y registro de lo ocurrido.
function world({ gate = { data: null, error: null }, update = { data: [{ id: 'a1' }], error: null }, rpc = { data: { ok: true, service_focus: 'BOTH', package_tier: 'ELITE', ends_at: '2027-01-31T00:00:00Z' }, error: null }, uses = false } = {}) {
  const w = { uses, panelKey: 0, alerts: [], gateQueries: [], updates: [], rpcs: [], flagWrites: [], athleteWrites: [], programErrors: [], confirms: [], reloads: 0, config: { gate, update, rpc } };
  const supabase = {
    from: (table) => {
      if (table === 'athlete_programs') {
        const q = { table, filters: [] };
        const chain = { select: () => chain, eq: (f, v) => { q.filters.push(['eq', f, v]); return chain; }, in: (f, v) => { q.filters.push(['in', f, v]); return chain; }, limit: () => chain, maybeSingle: () => { w.gateQueries.push(q); return w.config.gate instanceof Error ? Promise.reject(w.config.gate) : Promise.resolve(w.config.gate); } };
        return chain;
      }
      return { update: (values) => { const u = { table, values, filters: [] }; w.updates.push(u); assert.ok(w.updates.length <= 3, 'reintento automático en bucle: demasiadas escrituras'); return { eq: (f, v) => { u.filters.push([f, v]); return { select: (cols) => { u.selected = cols; return Promise.resolve(w.config.update); } }; } }; } };
    },
    rpc: (name, params) => { w.rpcs.push({ name, params }); return Promise.resolve(w.config.rpc); },
  };
  // Reconstruye los manejadores con el valor actual de la bandera, como un nuevo render.
  w.handlers = (extra = {}) => {
    const deps = {
      uiText, locale: 'es',
      supabase, requireWrittenRow, isNoRows, describeConcurrencyError, isOpenProgramExists, OPEN_PROGRAM_MESSAGE, describeAthleteLimitError, programActivationConfirmText, window: { confirm: (m) => { w.confirms.push(m); return true; } },
      // Renovación: el vencimiento lo decide la pantalla (solo para mostrar) y, tras confirmar, el estado se recarga del servidor.
      programExpired: false, reloadProgramState: async () => { w.reloads += 1; return true; },
      usesVersionedNutrition: w.uses, athlete: { id: 'a1', coach_customizations: { alerts: [] } },
      programPlan: 'ELITE', programFocus: 'BOTH', programDurationValue: 4, programDurationUnit: 'WEEK',
      editAlerts: [{ id: 'x', title: 'EDICION NUEVA DEL COACH' }], editTools: [{ id: 't', title: 'HERRAMIENTA EDITADA' }], editChart: { enabled: true, type: 'line' },
      editProtein: 150, editCarbs: 200, editFats: 60, editCalories: 2000, weeklyCalendar: [],
      setUsesVersionedNutrition: (v) => { w.flagWrites.push(v); w.uses = v; }, setNutritionPanelKey: (fn) => { w.panelKey = fn(w.panelKey); },
      setAthlete: (v) => w.athleteWrites.push(v), setProgram: () => {}, setProgramActivating: () => {}, setProgramError: (m) => w.programErrors.push(m), setIsSavingDiet: () => {},
      alert: (m) => w.alerts.push(m), ...extra,
    };
    const names = Object.keys(deps);
    const body = `${SOURCES.gate}\n${SOURCES.messages}\n${SOURCES.refresh}\n${SOURCES.save}\n${SOURCES.activate}\nreturn { handleSaveNutritionOverride, handleActivateAthleteProgram };`;
    return new Function(...names, body)(...names.map((n) => deps[n]));
  };
  return w;
}

// 1. Activación confirmada con nutrición (BOTH y NUTRITION): se vuelve a leer la puerta, se actualiza la bandera y se vuelve a montar el panel.
for (const focus of ['BOTH', 'NUTRITION']) {
  const w = world({ gate: { data: { id: 'prog-1' }, error: null }, rpc: { data: { ok: true, service_focus: focus, package_tier: 'ELITE', ends_at: '2027-01-31T00:00:00Z' }, error: null } });
  await w.handlers().handleActivateAthleteProgram();
  assert.deepEqual(w.rpcs[0].name, 'genesis_coach_activate_athlete_program');
  assert.deepEqual(Object.keys(w.rpcs[0].params), ['p_athlete_id', 'p_package_tier', 'p_service_focus', 'p_duration_value', 'p_duration_unit', 'p_starts_at'], `${focus}: parámetros de la activación`);
  assert.deepEqual([w.rpcs[0].params.p_athlete_id, w.rpcs[0].params.p_package_tier, w.rpcs[0].params.p_service_focus, w.rpcs[0].params.p_duration_value, w.rpcs[0].params.p_duration_unit], ['a1', 'ELITE', 'BOTH', 4, 'WEEK'], `${focus}: valores enviados`);
  assert.equal(w.gateQueries.length, 1, `${focus}: una lectura de la puerta`);
  assert.deepEqual(w.gateQueries[0].filters, [['eq', 'athlete_id', 'a1'], ['in', 'service_focus', ['NUTRITION', 'BOTH']]], `${focus}: la lectura usa el atleta y los enfoques con nutrición`);
  assert.deepEqual(w.flagWrites, [true], `${focus}: bandera en true solo tras confirmarlo el servidor`);
  assert.equal(w.panelKey, 1, `${focus}: el panel se vuelve a montar una vez`);
  assert.match(w.alerts[0], /^Programa activado correctamente\./);
  // EVAL (D8): avisa de que la sección del plan versionado admite borradores, sin dar a entender que ya existe una dieta.
  assert.match(w.alerts[0], /«Versiones del plan nutricional» ya admite borradores/, `${focus}: avisa del plan versionado`);
  assert.match(w.alerts[0], /no crea ni aprueba una dieta ni una rutina/, `${focus}: aclara que activar no crea ni aprueba planes`);
}

// 2. Programa SOLO de entrenamiento: no se lee la puerta, no se toca la bandera ni el panel.
{
  const w = world({ rpc: { data: { ok: true, service_focus: 'TRAINING', package_tier: 'IGNICION', ends_at: '2027-01-31T00:00:00Z' }, error: null } });
  await w.handlers().handleActivateAthleteProgram();
  assert.equal(w.gateQueries.length, 0, 'entrenamiento: no se consulta la puerta');
  assert.deepEqual(w.flagWrites, [], 'entrenamiento: la bandera no se toca (sigue false)');
  assert.equal(w.uses, false);
  assert.equal(w.panelKey, 0, 'entrenamiento: el panel no se remonta');
  assert.match(w.alerts[0], /^Programa activado correctamente\./);
  assert.doesNotMatch(w.alerts[0], /versionado/, 'entrenamiento: no menciona el plan versionado');
  assert.match(w.alerts[0], /no crea ni aprueba una dieta ni una rutina/, 'entrenamiento: aclara que activar no crea ni aprueba planes');
}

// 3. La lectura de la puerta falla tras activar con nutrición: no se afirma que el panel se cargó y la activación no pasa a ser un error.
for (const [name, gate] of [['error del servidor', { data: null, error: { message: 'permission denied' } }], ['excepción de red', new Error('red caída')], ['sin fila visible', { data: null, error: null }]]) {
  const w = world({ gate });
  await w.handlers().handleActivateAthleteProgram();
  assert.deepEqual(w.flagWrites, [null], `${name}: la RPC confirmó la activación y la lectura no lo confirma: la bandera queda en null (sin comprobar), nunca false`);
  assert.equal(w.uses, null);
  assert.equal(w.panelKey, 0, `${name}: no se remonta el panel como si hubiera cargado`);
  assert.match(w.alerts[0], /^Programa activado correctamente\./, `${name}: la activación sigue siendo un éxito`);
  assert.match(w.alerts[0], /No se pudo confirmar el plan versionado/, `${name}: se pide recargar`);
  assert.doesNotMatch(w.alerts[0], /ya admite borradores/, `${name}: no afirma que el panel cargó`);
  assert.deepEqual(w.programErrors, [''], `${name}: setProgramError solo se limpia, no se inventa un error`);
  assert.ok(!w.alerts.some((m) => /Error al activar/.test(m)), `${name}: no se presenta como error de activación`);
  assert.match(w.alerts[0], /la activación sí se realizó/, `${name}: el aviso dice que la activación sí tuvo éxito`);
  assert.match(w.alerts[0], /recarga la página/, `${name}: el aviso pide recargar`);
  // Con la bandera en null, un intento de guardar NO envía ninguna escritura (ni heredada ni de personalizaciones) y pide recargar.
  await w.handlers().handleSaveNutritionOverride();
  assert.equal(w.updates.length, 0, `${name}: guardar con la bandera en null no envía ninguna escritura`);
  assert.match(w.alerts[1], /No se pudo comprobar el plan de este atleta\. Recarga la página\./, `${name}: el intento de guardar pide recargar`);
  assert.equal(w.athleteWrites.length, 1, `${name}: solo la activación actualizó el atleta mostrado; el guardado no`);
}
// Referencia: sin la pista de nutrición, una lectura sin fila sí significa «sin programa de nutrición» (false) y una que falla queda en null.
{
  const flags = [];
  const build = (result) => new Function('queryNutritionGate', 'setUsesVersionedNutrition', 'setNutritionPanelKey', `${SOURCES.refresh}\nreturn refreshNutritionGate;`)(async () => result, (v) => flags.push(v), () => {});
  await build({ has: false, error: null })('a1');
  assert.deepEqual(flags, [false], 'sin pistas y sin fila: false');
  await build({ has: false, error: { message: 'x' } })('a1');
  assert.deepEqual(flags, [false, null], 'sin pistas y con fallo: null');
  await build({ has: false, error: null })('a1', { expectNutrition: true });
  assert.deepEqual(flags, [false, null, null], 'con la RPC confirmando nutrición y sin fila: null');
  await build({ has: true, error: null })('a1', { expectNutrition: true });
  assert.deepEqual(flags, [false, null, null, true], 'con la RPC confirmando nutrición y fila: true');
}

// 4. Activación rechazada por el servidor: no se consulta la puerta.
{
  const w = world({ rpc: { data: null, error: { message: 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS' } } });
  await w.handlers().handleActivateAthleteProgram();
  assert.equal(w.gateQueries.length, 0);
  assert.deepEqual(w.flagWrites, []);
  assert.match(w.alerts[0], /^Error al activar el programa:/);
}

// 5. Pantalla antigua: la bandera dice false y el servidor responde FROZEN. Una sola escritura (sin reintento automático); se conservan las ediciones.
const MESSAGES = new Function(`${SOURCES.messages}\nreturn { FROZEN_MESSAGE_CONFIRMED, FROZEN_MESSAGE_UNCONFIRMED };`)();
{
  const w = world({ update: { data: null, error: FROZEN }, gate: { data: { id: 'prog-9' }, error: null } });
  await w.handlers().handleSaveNutritionOverride();
  assert.equal(w.updates.length, 1, 'FROZEN: una sola escritura, sin reintento automático');
  assert.deepEqual(Object.keys(w.updates[0].values).sort(), ['coach_customizations', 'custom_macros'], 'FROZEN: la escritura rechazada llevaba macros heredados y personalizaciones');
  assert.deepEqual([w.updates[0].table, w.updates[0].filters[0], w.updates[0].selected], ['athletes_profile', ['id', 'a1'], 'id']);
  assert.deepEqual(w.flagWrites, [true], 'FROZEN: la bandera pasa a true (confirmada por la lectura)');
  assert.equal(w.panelKey, 1, 'FROZEN: se actualiza el panel de versiones');
  assert.equal(w.athleteWrites.length, 0, 'FROZEN: el atleta mostrado no cambia (nada se guardó)');
  assert.equal(w.alerts.length, 1);
  assert.equal(w.alerts[0], MESSAGES.FROZEN_MESSAGE_CONFIRMED);
  assert.match(w.alerts[0], /macros y calendario heredados NO se guardaron/, 'dice que lo heredado NO se guardó');
  assert.match(w.alerts[0], /alertas, herramientas y gráfica siguen en pantalla y TODAVÍA NO se han guardado/, 'dice qué ediciones siguen en pantalla y no están guardadas');
  assert.match(w.alerts[0], /«Guardar alertas, herramientas y gráfica»/, 'dice qué botón las guarda');

  // 6. Reintento MANUAL tras el rechazo (nuevo render con la bandera ya en true): solo se envían alertas, herramientas y gráfica, con las ediciones.
  w.config.update = { data: [{ id: 'a1' }], error: null };
  await w.handlers().handleSaveNutritionOverride();
  assert.equal(w.updates.length, 2, 'reintento manual: una escritura más');
  assert.deepEqual(Object.keys(w.updates[1].values), ['coach_customizations'], 'reintento: NO se envían custom_macros ni el calendario heredado');
  const sent = w.updates[1].values.coach_customizations;
  assert.deepEqual(sent.alerts, [{ id: 'x', title: 'EDICION NUEVA DEL COACH' }], 'reintento: la alerta editada se envía');
  assert.deepEqual(sent.tools, [{ id: 't', title: 'HERRAMIENTA EDITADA' }], 'reintento: la herramienta editada se envía');
  assert.deepEqual(sent.chart, { enabled: true, type: 'line' }, 'reintento: la gráfica editada se envía');
  assert.equal(w.gateQueries.length, 1, 'reintento: no vuelve a leer la puerta');
  assert.match(w.alerts[1], /^✅ Alertas, herramientas y gráfica guardadas/, 'reintento: éxito solo tras una fila escrita');
  assert.equal(w.athleteWrites.length, 1, 'reintento: ahora sí se actualiza el atleta mostrado');
}

// 7. FROZEN con la lectura fallida o sin fila visible: manda el servidor (bandera true) pero no se afirma que el panel cargó.
for (const [name, gate] of [['error de lectura', { data: null, error: { message: 'x' } }], ['excepción', new Error('red')], ['sin fila visible', { data: null, error: null }]]) {
  const w = world({ update: { data: null, error: FROZEN }, gate });
  await w.handlers().handleSaveNutritionOverride();
  assert.deepEqual(w.flagWrites, [true], `${name}: el servidor manda (FROZEN implica programa de nutrición)`);
  assert.equal(w.alerts[0], MESSAGES.FROZEN_MESSAGE_UNCONFIRMED, `${name}: aviso sin afirmar la carga del panel`);
  assert.doesNotMatch(w.alerts[0], /se vuelve a cargar ahora/);
  assert.equal(w.updates.length, 1, `${name}: sin reintento automático`);
}

// 8. Otros errores conservan su conducta y no tocan la puerta.
{
  const none = world({ update: { data: [], error: null } });
  await none.handlers().handleSaveNutritionOverride();
  assert.match(none.alerts[0], /^No se guardó nada: el servidor no aplicó el cambio/);
  assert.equal(none.gateQueries.length, 0); assert.deepEqual(none.flagWrites, []);
  const ser = world({ update: { data: null, error: { message: 'x', code: '40001' } } });
  await ser.handlers().handleSaveNutritionOverride();
  assert.match(ser.alerts[0], /No se aplicó ningún cambio/);
  assert.equal(ser.gateQueries.length, 0);
  const unknown = world({ uses: null });
  await unknown.handlers().handleSaveNutritionOverride();
  assert.equal(unknown.updates.length, 0, 'sin comprobar la puerta no se escribe');
}

// 9. Estáticos: el panel se vuelve a montar con la clave, la carga inicial usa el mismo helper y la bandera solo se escribe donde corresponde.
// F7.6 añade athleteUserId y focusDraft (borrador abierto desde «Hoy»); la clave sigue siendo la que vuelve a montar el panel.
assert.match(raw, /<NutritionVersionsPanel key=\{nutritionPanelKey\} athleteId=\{athlete\.id\}(?: athleteUserId=\{athlete\.user_id\} focusDraft=\{focusDraft\})?(?: onRequestEvaluation=\{[^\n]*?\})? \/>/, 'el panel usa la clave');
assert.match(raw, /const gate = await queryNutritionGate\(profileData\.id\);\s+setUsesVersionedNutrition\(gate\.error \? null : gate\.has\);/, 'la carga inicial usa el mismo helper');
assert.equal((raw.match(/setUsesVersionedNutrition\(/g) || []).length, 2, 'la bandera solo se escribe en la carga y en refreshNutritionGate');
assert.ok(!/setTimeout|setInterval/.test(SOURCES.save + SOURCES.refresh + SOURCES.activate), 'ningún reintento automático');
// 9. Renovación de un programa vencido: la confirmación explica el cierre (en palabras, sin códigos), el estado se recarga del servidor tras confirmar
//    y no se recarga si el servidor rechaza.
{
  const w = world({ gate: { data: null, error: null }, rpc: { data: { ok: true, service_focus: 'TRAINING', package_tier: 'IGNICION', ends_at: '2027-01-31T00:00:00Z', closed_program_ids: ['old'] }, error: null } });
  await w.handlers({ programExpired: true, programPlan: 'IGNICION', programFocus: 'TRAINING' }).handleActivateAthleteProgram();
  assert.match(w.confirms[0], /Renovar/, 'renovación: la confirmación habla de renovar');
  // QA posterior a Cloudflare (3 dic 2026): antes se exigía el código EXPIRED en el diálogo; ahora se exige el texto legible
  // y se prohíben los códigos internos (plan, unidad y estado).
  assert.match(w.confirms[0], /El programa vencido se cerrará como vencido/, 'renovación: explica que el programa vencido se cierra');
  assert.doesNotMatch(w.confirms[0], /\b(EXPIRED|IGNICION|EVOLUCION|ELITE|DAY|WEEK|MONTH|YEAR)\b/, 'renovación: sin códigos internos');
  assert.equal(w.reloads, 1, 'renovación: tras confirmar el servidor, el estado se recarga del servidor');
  const n = world({ rpc: { data: null, error: { message: 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS' } } });
  await n.handlers({ programExpired: true }).handleActivateAthleteProgram();
  assert.equal(n.reloads, 0, 'renovación rechazada: no se recarga ni se anuncia éxito');
  assert.match(n.programErrors.at(-1), /programa abierto/, 'renovación rechazada: mensaje de programa abierto');
  const a = world({ rpc: { data: { ok: true, service_focus: 'TRAINING', package_tier: 'IGNICION', ends_at: '2027-01-31T00:00:00Z' }, error: null } });
  await a.handlers({ programExpired: false, programPlan: 'IGNICION', programFocus: 'TRAINING' }).handleActivateAthleteProgram();
  assert.match(a.confirms[0], /Activar/, 'activación normal: la confirmación sigue hablando de activar');
  assert.doesNotMatch(a.confirms[0], /EXPIRED/);
}

// F0: rechazo del servidor por tope de atletas activos (5 / 15 / 149). Mensaje claro, sin recarga ni éxito anunciado.
{
  const limited = world({ rpc: { data: null, error: { message: 'GENESIS_COACH_ATHLETE_LIMIT_REACHED', code: 'P0001', details: '{"plan" : "IGNICION", "limit" : 5, "active" : 5}', hint: 'GENESIS_PLAN_UPGRADE_REQUIRED' } } });
  await limited.handlers({ programPlan: 'IGNICION', programFocus: 'TRAINING' }).handleActivateAthleteProgram();
  assert.equal(limited.programErrors.at(-1), ATHLETE_LIMIT_MESSAGE, 'tope Ignición: mensaje de plazas agotadas');
  assert.equal(limited.reloads, 0, 'tope: no se recarga como si se hubiera activado');
  const elite = world({ rpc: { data: null, error: { message: 'GENESIS_COACH_ATHLETE_LIMIT_REACHED', code: 'P0001', details: '{"plan" : "ELITE", "limit" : 149, "active" : 149}', hint: 'GENESIS_CUSTOM_PLAN_STUDY_REQUIRED' } } });
  await elite.handlers({ programPlan: 'ELITE', programFocus: 'BOTH' }).handleActivateAthleteProgram();
  assert.equal(elite.programErrors.at(-1), CUSTOM_PLAN_STUDY_MESSAGE, 'tope Élite: mensaje de estudio de plan a medida');
}

console.log('verify-coach-nutrition-gate OK');
