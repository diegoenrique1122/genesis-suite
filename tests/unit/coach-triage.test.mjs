// F4 · Bandeja «Hoy» y recordatorios: descripción de tarjetas, fechas con zona explícita, borradores de chat sin datos
// íntimos, validación del estado de navegación y cliente del RPC (con un cliente simulado).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHAT_INTENTS, buildChatTriageState, buildTriagePrefill, describeMutationResult, describeNotEvaluable, describeReminder,
  describeTriageCard, describeTriageState, formatDay, formatInstant, parseChatTriageState,
} from '../../src/utils/coachTriage.js';
import { TriageError, createTriageService, decisionPayload, toTriageError, triageErrorMessage } from '../../src/services/triageService.js';

const ATH = '11111111-1111-4111-8111-111111111111';
const USR = '22222222-2222-4222-8222-222222222222';
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const card = (category, kind, evidence = {}, extra = {}) => ({
  key: `${category.toLowerCase()}:${ATH}`, stamp: 's1', revision: 0, state: 'OPEN', queue: 'CONTACT', category, kind,
  priority: 10, occurred_at: '2026-12-01T13:00:00Z', athlete: { id: ATH, name: 'Ana López', plan: 'ELITE' }, evidence,
  actions: ['REVIEW', 'SNOOZE', 'DISMISS'], link: { path: `/coach/client/${ATH}`, tab: 'overview', athlete_user_id: USR }, ...extra,
});

const CASES = [
  card('CHAT', 'UNANSWERED', { messages: 2, first_at: '2026-12-01T13:00:00Z', last_at: '2026-12-01T15:00:00Z' }),
  card('WOMENS', 'SHARED', { focus: 'RECOVERY', shared_at: '2026-12-01T13:00:00Z' }),
  card('INACTIVITY', 'STARTUP', { hours: 80, anchor: '2026-11-28T05:00:00Z', anchor_kind: 'PROGRAM_START', program_day: 5, startup: true, zone: 'America/Bogota', expected: { training_schedule: true } }),
  card('INACTIVITY', 'ONGOING', { hours: 96, anchor: '2026-11-28T05:00:00Z', anchor_kind: 'F3_DECLARATION', program_day: 40, startup: false, zone: 'America/Bogota', expected: { nutrition_plan: true } }),
  ...['DRAFT_READY', 'DRAFT_WITHOUT_MENU', 'PENDING_CALCULATION', 'NEEDS_INFO', 'ELIGIBILITY_BLOCK', 'IN_REVIEW']
    .map((kind) => card('PROPOSAL', kind, { state: 'READY', block_reason: 'PROGRAM_NOT_WRITABLE', has_menu: kind === 'DRAFT_READY' })),
  card('ROUTINE', 'PENDING_AUDIT', {}, { occurred_at: null }),
  card('GOAL_CHANGE', 'PENDING_COACH', { submitted_at: '2026-12-01T13:00:00Z' }),
  card('REASSESSMENT', 'PENDING_COACH', { submitted_at: '2026-12-01T13:00:00Z' }),
  card('GOAL_AMBIGUOUS', 'INHERITED_TEXT', {}),
  card('RENEWAL', 'WINDOW', { ends_on: '2026-12-10', remaining_days: 8, window_from_on: '2026-11-26', zone: 'America/Bogota' }),
  card('EXPIRED', 'RECENTLY_EXPIRED', { ends_on: '2026-11-25', days_since: 7, window_days: 14 }),
  card('MILESTONE', 'DAYS_28', { milestone: 28, sessions_recorded: 9, days_with_records: 20 }),
  card('NUTRITION_END', 'NO_SUCCESSOR', { ends_on: '2026-12-08', remaining_days: 6, version_number: 3 }),
  card('COVERAGE', 'NUTRITION', { scope: 'NUTRITION', prev_week: '2026-11-16', last_week: '2026-11-23', prev_planned: 20, prev_registered: 18, last_planned: 20, last_registered: 12, unknown_days: 2 }),
];

test('cada categoría tiene un motivo concreto, sin UUID en el texto visible, en ES y EN', () => {
  for (const locale of ['es', 'en']) {
    for (const c of CASES) {
      const d = describeTriageCard(c, locale);
      assert.ok(d.title && d.title.length > 8, `${c.category}/${c.kind}`);
      assert.doesNotMatch([d.title, ...d.lines, ...d.unknowns].join(' '), UUID_ANY, `${c.category}: sin UUID`);
      assert.doesNotMatch(d.title, /undefined|null|NaN/, `${c.category}: sin huecos`);
    }
  }
});

test('nunca «lista para aprobar» y resolver una tarjeta no aprueba ni rechaza', () => {
  for (const locale of ['es', 'en']) {
    for (const c of CASES.filter((x) => x.category === 'PROPOSAL')) {
      const text = Object.values(describeTriageCard(c, locale)).flat().join(' ');
      assert.doesNotMatch(text, /lista para aprobar|ready to approve/i);
      assert.match(text, locale === 'es' ? /no aprueba ni rechaza/ : /does not approve or reject/);
    }
  }
  assert.match(describeTriageCard(CASES.find((c) => c.kind === 'DRAFT_WITHOUT_MENU'), 'es').title, /sin menú/);
  assert.match(describeTriageCard(CASES.find((c) => c.kind === 'ELIGIBILITY_BLOCK'), 'es').lines.join(' '), /no admite cambios/);
});

test('chat pendiente: cuenta y fechas, nunca el contenido; Women’s: solo foco y fecha', () => {
  const chat = describeTriageCard(CASES[0], 'es');
  assert.match(chat.lines[0], /^2 mensajes del atleta/);
  const womens = describeTriageCard(CASES[1], 'en');
  assert.match(womens.lines[0], /Focus: recovery/);
  assert.match(womens.unknowns[0], /consent/);
});

test('inactividad: arranque frente a episodio en curso, con ancla, zona explícita y lo que no cuenta', () => {
  const startup = describeTriageCard(CASES[2], 'es');
  assert.match(startup.title, /arranque \(día 5/);
  assert.match(startup.lines[0], /America\/Bogota/);
  assert.match(startup.lines[0], /inicio del programa/);
  assert.match(startup.unknowns[0], /fotos solas/);
  const ongoing = describeTriageCard(CASES[3], 'en');
  assert.match(ongoing.title, /No records for 96 h/);
  assert.match(ongoing.lines.join(' '), /nutrition plan in force/);
});

test('cobertura: denominadores, puntos de caída y días desconocidos excluidos; no es adherencia', () => {
  const d = describeTriageCard(CASES.at(-1), 'es');
  assert.match(d.title, /nutrición: bajó 30 puntos/);
  assert.match(d.lines[0], /18\/20 \(90 %\)/);
  assert.match(d.lines[1], /12\/20 \(60 %\)/);
  assert.match(d.unknowns.join(' '), /2 días sin planificación conocida/);
  assert.match(d.unknowns.join(' '), /no medida de adherencia/);
});

test('renovación sin cobro; fechas locales sin desplazamiento por la zona del navegador', () => {
  const d = describeTriageCard(CASES.find((c) => c.category === 'RENEWAL'), 'es');
  assert.match(d.title, /10 dic 2026/);
  assert.match(d.lines.join(' '), /Quedan 8 días/);
  assert.match(d.lines.join(' '), /no cobra ni renueva/);
  assert.equal(formatDay('2026-01-01', 'en'), 'Jan 1, 2026');
  assert.equal(formatDay('2026-1-1', 'en'), null);
  assert.match(formatInstant('2026-12-02T05:00:00Z', 'en', 'America/Bogota'), /Dec 2, 2026.*12:00.*\(America\/Bogota\)/);
  assert.equal(formatInstant('no-date', 'es'), null);
  assert.doesNotMatch(formatInstant('2026-12-02T05:00:00Z', 'es', 'Mars/Base'), /Mars/);
});

test('estado de una tarjeta no abierta y resumen de no evaluables', () => {
  assert.equal(describeTriageState({ state: 'OPEN' }), null);
  assert.match(describeTriageState({ state: 'SNOOZED', snooze_until: '2026-12-05T10:00:00Z' }, 'es'), /^Aplazada hasta/);
  assert.match(describeTriageState({ state: 'DISMISSED', reason: 'CONGRATULATED', decided_at: '2026-12-02T10:00:00Z' }, 'en'), /Dismissed .* Congratulations sent/);
  const summary = describeNotEvaluable({ total: 3, reasons: { NO_AUTHORIZED_CADENCE: 2, PAUSED: 1 } }, 'es');
  assert.equal(summary.total, 3);
  assert.match(summary.parts.join(' | '), /2 · plan sin cadencia/);
  assert.equal(describeNotEvaluable({ total: 0, reasons: {} }), null);
});

test('borradores de chat: editables, sin datos íntimos y vacíos para «Responder»', () => {
  const intimate = /peso|weight|kg|ciclo|cycle|menstru|women|síntoma|symptom|diario|diary|%/i;
  const byCategory = (category) => CASES.find((c) => c.category === category);
  const drafts = [
    buildTriagePrefill('REQUEST_INFO', byCategory('INACTIVITY'), 'es'),
    buildTriagePrefill('REQUEST_INFO', byCategory('GOAL_AMBIGUOUS'), 'en'),
    buildTriagePrefill('REQUEST_INFO', byCategory('COVERAGE'), 'es'),
    buildTriagePrefill('CONGRATULATE', byCategory('MILESTONE'), 'es'),
    buildTriagePrefill('COORDINATE_RENEWAL', byCategory('RENEWAL'), 'en'),
    buildTriagePrefill('COORDINATE_RENEWAL', byCategory('EXPIRED'), 'es'),
  ];
  for (const draft of drafts) {
    assert.ok(draft.length > 20 && draft.length < 400, draft);
    assert.doesNotMatch(draft, intimate, draft);
    assert.doesNotMatch(draft, UUID_ANY);
    assert.doesNotMatch(draft, /López/, 'solo el nombre de pila');
  }
  assert.match(drafts[3], /Ana! Ya llevas 28 días/);
  assert.match(drafts[4], /Dec 10, 2026/);
  assert.match(drafts[5], /terminó el 25 nov 2026/);
  assert.equal(buildTriagePrefill('REPLY', CASES[0], 'es'), '');
});

test('estado de navegación hacia el chat: ida y vuelta, y cualquier manipulación lo invalida', () => {
  const milestone = CASES.find((c) => c.category === 'MILESTONE');
  const state = buildChatTriageState('CONGRATULATE', milestone, 'es');
  const parsed = parseChatTriageState(state);
  assert.equal(parsed.athleteUserId, USR);
  assert.equal(parsed.mutation, 'DISMISS');
  assert.equal(parsed.reason, 'CONGRATULATED');
  assert.equal(parseChatTriageState(buildChatTriageState('COORDINATE_RENEWAL', CASES.find((c) => c.category === 'RENEWAL'))).reason, 'RENEWAL_COORDINATION');
  assert.equal(parseChatTriageState(buildChatTriageState('REPLY', CASES[0])).mutation, null);
  // La intención se deriva de la acción: un estado con «mutation» inyectada no la cambia.
  assert.equal(parseChatTriageState({ triage: { ...state.triage, mutation: 'APPROVE', reason: 'X' } }).mutation, 'DISMISS');
  const bad = [
    { action: 'APPROVE' }, { action: 'DISMISS' }, { v: 2 }, { athleteUserId: 'coach-1' }, { athleteId: '../x' },
    { cardKey: 'DROP TABLE' }, { cardKey: 'x'.repeat(201) }, { stamp: '' }, { revision: -1 }, { revision: 1.5 },
    { state: 'DELETED' }, { prefill: 'x'.repeat(2001) }, { prefill: 42 },
  ];
  for (const change of bad) assert.equal(parseChatTriageState({ triage: { ...state.triage, ...change } }), null, JSON.stringify(change));
  assert.equal(parseChatTriageState(null), null);
  assert.equal(parseChatTriageState({}), null);
  assert.equal(buildChatTriageState('SNOOZE', milestone), null);
  assert.deepEqual(Object.keys(CHAT_INTENTS).sort(), ['CONGRATULATE', 'COORDINATE_RENEWAL', 'REPLY', 'REQUEST_INFO']);
});

test('resultados de una decisión: aplicada, conflicto, obsoleta, resuelta y no permitida', () => {
  assert.match(describeMutationResult({ status: 'APPLIED', snooze_until: '2026-12-05T10:00:00Z' }, 'es', { action: 'SNOOZE', days: 3 }), /^Aplazada 3 días/);
  assert.match(describeMutationResult({ status: 'APPLIED', reason: 'CONGRATULATED' }, 'es', { action: 'DISMISS' }), /Felicitación registrada/);
  assert.match(describeMutationResult({ status: 'APPLIED', reason: 'RENEWAL_COORDINATION' }, 'en', { action: 'REQUEST_INFO' }), /renewal under discussion/);
  assert.match(describeMutationResult({ status: 'CONFLICT' }, 'es'), /Otra sesión/);
  assert.match(describeMutationResult({ status: 'STALE' }, 'en'), /new data/);
  assert.match(describeMutationResult({ status: 'SOURCE_RESOLVED' }, 'es'), /ya no aplica/);
  assert.match(describeMutationResult({ status: 'NOT_ALLOWED' }, 'en'), /not available/);
});

test('recordatorios del atleta: amables, sin puntuaciones ni cobros', () => {
  const renewal = describeReminder({ category: 'RENEWAL', evidence: { ends_on: '2026-12-10', remaining_days: 1 } }, 'es');
  assert.match(renewal.text, /Queda|Quedan/);
  assert.equal(renewal.cta, 'CHAT');
  const back = describeReminder({ category: 'RETURN', evidence: { since: '2026-11-28T05:00:00Z' } }, 'en');
  assert.doesNotMatch(`${back.title} ${back.text}`, /score|fail|lost|%|pay|charge/i);
  assert.equal(describeReminder({ category: 'UNKNOWN' }), null);
});

function mockClient(responses = {}) {
  const calls = [];
  return {
    calls,
    async rpc(name, params) {
      calls.push({ name, params });
      const r = typeof responses[name] === 'function' ? responses[name](params) : responses[name];
      if (r instanceof Error) throw r;
      return r ?? { data: { ok: true, cards: [] }, error: null };
    },
  };
}

test('cliente: la lectura nunca envía un coach_id y recorta la búsqueda; decisiones con request_id y revisión', async () => {
  const client = mockClient();
  const service = createTriageService(client);
  await service.read({ queue: 'RECORDS', state: 'SNOOZED', search: `  ${'a'.repeat(80)} `, cursor: { priority: 10, key: 'k' }, athleteId: ATH });
  const read = client.calls[0];
  assert.equal(read.name, 'genesis_coach_triage');
  assert.equal(read.params.p_action, 'READ');
  assert.equal(read.params.p_payload.search.length, 60);
  assert.deepEqual(Object.keys(read.params.p_payload).sort(), ['athlete_id', 'cursor', 'queue', 'search', 'state']);
  await service.decide('SNOOZE', CASES[2], { requestId: 'req-1', days: 3 });
  assert.deepEqual(client.calls[1].params, { p_action: 'SNOOZE', p_payload: { request_id: 'req-1', athlete_id: ATH, card_key: CASES[2].key, fact_stamp: 's1', expected_revision: 0, days: 3 } });
  assert.throws(() => service.decide('APPROVE', CASES[2], { requestId: 'r' }), (e) => e instanceof TriageError && e.code === 'GENESIS_TRIAGE_ACTION_INVALID');
  assert.throws(() => decisionPayload(CASES[2], {}), TriageError);
  assert.throws(() => createTriageService(null));
});

test('revalidación antes de enviar: VALID, CHANGED (sello distinto) o RESOLVED (ya no está)', async () => {
  const cards = [{ key: 'inactivity:a:1', stamp: '1', revision: 2 }];
  const service = createTriageService(mockClient({ genesis_coach_triage: { data: { ok: true, cards }, error: null } }));
  assert.equal((await service.revalidate({ athleteId: ATH, cardKey: 'inactivity:a:1', stamp: '1' })).status, 'VALID');
  assert.equal((await service.revalidate({ athleteId: ATH, cardKey: 'inactivity:a:1', stamp: '0' })).status, 'CHANGED');
  assert.equal((await service.revalidate({ athleteId: ATH, cardKey: 'inactivity:a:2', stamp: '1' })).status, 'RESOLVED');
});

test('errores: códigos conocidos con texto propio, red reintentable y nunca el texto crudo del servidor', async () => {
  const known = toTriageError({ message: 'GENESIS_TRIAGE_ACCESS_DENIED', details: null });
  assert.equal(known.code, 'GENESIS_TRIAGE_ACCESS_DENIED');
  assert.match(triageErrorMessage(known, 'es'), /solo está disponible para coaches/);
  assert.equal(toTriageError({ message: 'GENESIS_REMINDERS_REQUEST_REUSED' }).code, 'GENESIS_REMINDERS_REQUEST_REUSED');
  const network = toTriageError(new TypeError('Failed to fetch'));
  assert.equal(network.code, 'NETWORK');
  assert.equal(network.retryable, true);
  const raw = toTriageError({ message: 'relation "private.triage_decisions" does not exist' });
  assert.equal(raw.code, 'UNKNOWN');
  assert.doesNotMatch(triageErrorMessage(raw, 'en'), /relation|private/);
  const service = createTriageService(mockClient({ genesis_coach_triage: { data: null, error: { message: 'GENESIS_TRIAGE_FILTER_INVALID' } } }));
  await assert.rejects(service.read(), (e) => e.code === 'GENESIS_TRIAGE_FILTER_INVALID');
  const offline = createTriageService(mockClient({ genesis_athlete_reminders: new TypeError('Failed to fetch') }));
  await assert.rejects(offline.readReminders(), (e) => e.code === 'NETWORK' && e.retryable);
});

test('recordatorios: descartar exige request_id y clave; la lectura no lleva parámetros del navegador', async () => {
  const client = mockClient({ genesis_athlete_reminders: { data: { ok: true, reminders: [] }, error: null } });
  const service = createTriageService(client);
  await service.readReminders();
  assert.deepEqual(client.calls[0].params, { p_action: 'READ', p_payload: {} });
  await service.dismissReminder({ requestId: 'r1', key: 'renewal:p1' });
  assert.deepEqual(client.calls[1].params, { p_action: 'DISMISS', p_payload: { request_id: 'r1', key: 'renewal:p1' } });
  assert.throws(() => service.dismissReminder({ key: 'renewal:p1' }), TriageError);
});

test('interfaz: sin aprobaciones ni acciones masivas; el chat no envía nada sin confirmación', () => {
  const panel = readFileSync(new URL('../../src/components/CoachTriagePanel.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /BATCH|APPROVE|approve\(|from\('chat_messages'\)/);
  const chat = readFileSync(new URL('../../src/pages/Chat.jsx', import.meta.url), 'utf8');
  // El borrador de «Hoy» solo se envía desde confirmSend (pulsación explícita), nunca al montar ni desde un efecto.
  const deliverCalls = chat.match(/await deliver\(/g) || [];
  assert.equal(deliverCalls.length, 2, 'deliver solo desde el envío normal y desde la confirmación');
  assert.match(chat, /const confirmSend = async/);
  assert.match(chat, /onClick=\{\(\) => void confirmSend\(\)\}/);
  assert.doesNotMatch(chat.slice(chat.indexOf('useEffect'), chat.indexOf('const triageActive')), /deliver\(/);
});
