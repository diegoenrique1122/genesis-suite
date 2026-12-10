// F7.1 · Unitarias de búsqueda, paleta, tablero de flujo, tokens de tema y vistas en la URL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesSearch, normalizeSearchText, queryTerms, rankEntries } from '../../src/utils/searchText.js';
import {
  athleteDestinations, buildAdminPaletteItems, buildCoachPaletteItems, paletteDefaults, searchPalette,
} from '../../src/utils/commandPalette.js';
import { FLOW_COLUMNS, FLOW_PRIORITY, buildFlowBoard, flowColumnForCard, strongestColumn } from '../../src/utils/flowBoard.js';
import { buildSemanticTokens, contrastRatio, inkFor, legibleOn, mixHex } from '../../src/utils/themeTokens.js';
import {
  ADMIN_VIEWS, COACH_VIEWS, PROFILE_TABS, layoutFromParam, nextViewParams, paramForView, viewFromParam,
} from '../../src/utils/commandCenterViews.js';

const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// ------------------------------------------------------------------------------------------------ búsqueda
test('normaliza acentos, eñes, mayúsculas y espacios', () => {
  assert.equal(normalizeSearchText('  ÁNGELA   Peña  Núñez '), 'angela pena nunez');
  assert.equal(normalizeSearchText('Ü'), 'u');
  assert.equal(normalizeSearchText(null), '');
});

test('la consulta exige dos caracteres útiles', () => {
  assert.deepEqual(queryTerms('a'), []);
  assert.deepEqual(queryTerms(' a '), []);
  assert.deepEqual(queryTerms('an'), ['an']);
  assert.deepEqual(queryTerms('Ángel  Pé'), ['angel', 'pe']);
});

test('matchesSearch es insensible a acentos y mayúsculas', () => {
  assert.ok(matchesSearch('José Álvarez', 'jose alv'));
  assert.ok(matchesSearch('jose alvarez', 'JOSÉ'));
  assert.ok(!matchesSearch('José Álvarez', 'maria'));
  assert.ok(matchesSearch('Cualquiera', ''));
});

test('ranking determinista: exacta > prefijo > inicio de palabra > subcadena > palabra clave; desempate estable', () => {
  const entries = [
    { id: '5', group: 'A', label: 'Mariana', keywords: [] },
    { id: '4', group: 'A', label: 'Ana María', keywords: [] },
    { id: '3', group: 'A', label: 'Ana', keywords: [] },
    { id: '2', group: 'A', label: 'Susana', keywords: [] },
    { id: '1', group: 'A', label: 'Pedro', keywords: ['ana'] },
    { id: '0', group: 'A', label: 'Luis Anaya', keywords: [] },
  ];
  const ids = rankEntries(entries, 'ANA').map((e) => e.id);
  assert.deepEqual(ids, ['3', '4', '0', '5', '2', '1']);
  // Mismo resultado con cualquier orden de entrada.
  assert.deepEqual(rankEntries([...entries].reverse(), 'ana').map((e) => e.id), ids);
  assert.deepEqual(rankEntries(entries, 'a'), []);
});

// ------------------------------------------------------------------------------------------------ paleta
const roster = [
  { id: UUID(1), user_id: UUID(101), full_name: 'Ángela Núñez' },
  { id: UUID(2), user_id: null, full_name: 'Bruno Díaz' },
  { id: 'no-uuid', user_id: UUID(103), full_name: 'Inválido' },
];

test('destinos por atleta según el plan del coach: Nutrición si el plan la gestiona, Seguimiento solo Élite, Chat solo con cuenta', () => {
  const ignition = athleteDestinations({ coachPlan: 'IGNICION', athlete: roster[0] }).map((d) => d.key);
  const elite = athleteDestinations({ coachPlan: 'ELITE', athlete: roster[0] }).map((d) => d.key);
  const admin = athleteDestinations({ role: 'SUPER_ADMIN', coachPlan: null, athlete: roster[0] }).map((d) => d.key);
  assert.deepEqual(ignition, ['overview', 'training', 'chat']);
  assert.deepEqual(athleteDestinations({ coachPlan: 'EVOLUCION', athlete: roster[0] }).map((d) => d.key), ['overview', 'training', 'nutrition', 'chat']);
  assert.deepEqual(elite, ['overview', 'training', 'nutrition', 'discipline', 'chat']);
  assert.deepEqual(admin, elite);
  assert.deepEqual(athleteDestinations({ coachPlan: 'ELITE', athlete: roster[1] }).map((d) => d.key), ['overview', 'training', 'nutrition', 'discipline']);
  assert.deepEqual(athleteDestinations({ coachPlan: 'ELITE', athlete: roster[2] }), []);
  assert.deepEqual(athleteDestinations({ coachPlan: null, athlete: roster[0] }).map((d) => d.key), ['overview', 'training', 'chat']);
  const links = athleteDestinations({ coachPlan: 'ELITE', athlete: roster[0] }).map((d) => d.to);
  assert.deepEqual(links, [`/coach/client/${UUID(1)}?tab=overview`, `/coach/client/${UUID(1)}?tab=training`,
    `/coach/client/${UUID(1)}?tab=nutrition`, `/coach/client/${UUID(1)}?tab=discipline`, `/chat?con=${UUID(101)}`]);
});

test('paleta del coach: invitaciones solo si están habilitadas y autorizadas; búsqueda ES/EN sin acentos', () => {
  const off = buildCoachPaletteItems({ coachPlan: 'ELITE', roster });
  const on = buildCoachPaletteItems({ coachPlan: 'ELITE', roster, invitationsVisible: true });
  assert.ok(!off.some((i) => i.id === 'action:invitations'));
  assert.ok(on.some((i) => i.id === 'action:invitations'));
  assert.deepEqual(paletteDefaults(off).map((i) => i.id), ['view:roster', 'view:today', 'view:board', 'view:tracking', 'action:chat',
    'action:notifications', 'action:settings', 'action:codes']);
  const angela = searchPalette(off, 'angela').map((i) => i.id);
  assert.deepEqual(angela, [`athlete:${UUID(1)}:chat`, `athlete:${UUID(1)}:discipline`, `athlete:${UUID(1)}:nutrition`,
    `athlete:${UUID(1)}:overview`, `athlete:${UUID(1)}:training`].sort((a, b) => {
    const order = { chat: 'Chat', discipline: 'Seguimiento', nutrition: 'Nutrición', overview: 'General', training: 'Entreno' };
    return order[a.split(':').pop()].localeCompare(order[b.split(':').pop()], 'es');
  }));
  // «angela nutrition» (EN) y «ÁNGELA NUTRICIÓN» (ES) llevan al mismo destino.
  for (const query of ['angela nutrition', 'ÁNGELA NUTRICIÓN', 'nunez nutri']) {
    assert.equal(searchPalette(off, query)[0]?.id, `athlete:${UUID(1)}:nutrition`, query);
  }
  const english = buildCoachPaletteItems({ locale: 'en', coachPlan: 'IGNICION', roster });
  assert.equal(searchPalette(english, 'angela segui').length, 0, 'Ignición no ofrece Seguimiento');
  assert.equal(searchPalette(english, 'angela nutri').length, 0, 'Ignición no gestiona nutrición');
  assert.equal(searchPalette(english, 'today')[0]?.id, 'view:today');
  assert.equal(searchPalette(english, 'hoy')[0]?.id, 'view:today');
  assert.equal(searchPalette(off, 'b').length, 0);
});

test('paleta del Super Admin: solo entidades y acciones publicadas de lo cargado', () => {
  const items = buildAdminPaletteItems({
    coaches: [{ id: 'c1', full_name: 'Coach Óscar', email: 'oscar@example.test' }],
    pendingCoaches: [{ id: 'c2', full_name: 'Coach Pendiente', email: 'p@example.test' }],
    athletes: [{ id: 'a1', full_name: 'Lucía Gómez' }, { id: 'a2', full_name: '' }],
    requests: [{ id: 'r1', coach_data: { full_name: 'Coach Óscar' } }],
  });
  assert.deepEqual(items.map((i) => i.action.type === 'navigate' ? i.action.to : i.action.command ?? i.action.view).filter((v) => typeof v === 'string' && v.startsWith('/')), []);
  assert.ok(!items.some((i) => /diario|journal|women|hormonal/i.test(JSON.stringify(i))));
  assert.deepEqual(searchPalette(items, 'lucia').map((i) => i.id), ['athlete:a1']);
  assert.deepEqual(searchPalette(items, 'oscar@ex').map((i) => i.id), ['coach:c1:detail', 'coach:c1:athletes']);
  assert.deepEqual(searchPalette(items, 'oscar').map((i) => i.id), ['coach:c1:detail', 'coach:c1:athletes', 'request:r1']);
  assert.equal(searchPalette(items, 'metricas')[0].id, 'view:metrics');
  assert.equal(searchPalette(items, 'pilot metrics')[0].id, 'view:metrics');
});

// ------------------------------------------------------------------------------------------------ tablero de flujo
const card = (athleteId, category, kind = null, state = 'OPEN') => ({ key: `${category}:${athleteId}:${kind}`, state, category, kind,
  athlete: { id: athleteId, name: `N${athleteId}` } });

test('cada categoría del contrato tiene columna; desconocida → Atención', () => {
  const expected = {
    CHAT: 'ATTENTION', WOMENS: 'ATTENTION', INACTIVITY: 'ATTENTION', ROUTINE: 'ATTENTION', GOAL_CHANGE: 'ATTENTION',
    REASSESSMENT: 'ATTENTION', COVERAGE: 'ATTENTION', PERFORMANCE_TREND: 'ATTENTION', VOLUME_REFERENCE: 'ATTENTION',
    PAIN_SIGNAL: 'ATTENTION', GOAL_AMBIGUOUS: 'SURVEY_DRAFT', MILESTONE: 'MILESTONE_RENEWAL', RENEWAL: 'MILESTONE_RENEWAL',
    EXPIRED: 'MILESTONE_RENEWAL', NUTRITION_END: 'MILESTONE_RENEWAL', SOMETHING_NEW: 'ATTENTION',
  };
  for (const [category, column] of Object.entries(expected)) assert.equal(flowColumnForCard({ category }), column, category);
  for (const kind of ['DRAFT_READY', 'DRAFT_WITHOUT_MENU', 'PENDING_CALCULATION', 'NEEDS_INFO', 'ELIGIBILITY_BLOCK']) {
    assert.equal(flowColumnForCard({ category: 'PROPOSAL', kind }), 'SURVEY_DRAFT', kind);
  }
  assert.equal(flowColumnForCard({ category: 'PROPOSAL', kind: 'IN_REVIEW' }), 'ATTENTION');
  assert.deepEqual(FLOW_COLUMNS, ['SURVEY_DRAFT', 'ATTENTION', 'ACTIVE', 'MILESTONE_RENEWAL']);
  assert.deepEqual(FLOW_PRIORITY, ['ATTENTION', 'SURVEY_DRAFT', 'MILESTONE_RENEWAL', 'ACTIVE']);
  assert.equal(strongestColumn(['ACTIVE', 'MILESTONE_RENEWAL', 'SURVEY_DRAFT']), 'SURVEY_DRAFT');
  assert.equal(strongestColumn([]), null);
});

test('colisiones: un atleta aparece una sola vez, en la columna de mayor prioridad, con todas sus tarjetas', () => {
  const r = [
    { id: 'a', full_name: 'Ana', program: { status: 'ACTIVE' } },
    { id: 'b', full_name: 'Beto', program: { status: 'ACTIVE' } },
    { id: 'c', full_name: 'Carla', program: null },
    { id: 'd', full_name: 'Dani', program: { status: 'ACTIVE' }, routine_status: 'PENDING_AUDIT' },
    { id: 'e', full_name: 'Eva', program: { status: 'PAUSED' } },
    { id: 'f', full_name: 'Fede', program: { status: 'ACTIVE' } },
  ];
  const cards = [
    card('a', 'MILESTONE'), card('a', 'PROPOSAL', 'DRAFT_READY'), card('a', 'CHAT'),
    card('b', 'RENEWAL'), card('b', 'PROPOSAL', 'NEEDS_INFO'),
    card('c', 'MILESTONE'),
    card('f', 'CHAT', null, 'SNOOZED'),
    card('z', 'WOMENS'),
  ];
  const board = buildFlowBoard({ roster: r, cards, complete: true, openTotal: 7 });
  const where = Object.fromEntries(Object.entries(board.columns).flatMap(([column, list]) => list.map((item) => [item.athleteId, column])));
  assert.deepEqual(where, { a: 'ATTENTION', b: 'SURVEY_DRAFT', c: 'SURVEY_DRAFT', d: 'ATTENTION', e: 'ACTIVE', f: 'ACTIVE', z: 'ATTENTION' });
  const total = Object.values(board.columns).reduce((n, list) => n + list.length, 0);
  assert.equal(total, 7, 'cada atleta una vez');
  assert.equal(board.columns.ATTENTION.find((i) => i.athleteId === 'a').cards.length, 3);
  // Las tarjetas no abiertas no cuentan: Fede (solo aplazada) queda en «Activo» sin tarjeta cargada.
  const fede = board.columns.ACTIVE.find((i) => i.athleteId === 'f');
  assert.equal(fede.withoutLoadedCard, true);
  assert.equal(board.coverage.cardsLoaded, 7);
  assert.equal(board.coverage.complete, true);
  assert.equal(board.coverage.outsideRoster, 1);
  assert.equal(board.coverage.rosterTotal, 6);
});

test('cobertura: una página incompleta nunca se declara completa', () => {
  const r = [{ id: 'a', full_name: 'Ana', program: { status: 'ACTIVE' } }];
  assert.equal(buildFlowBoard({ roster: r, cards: [card('a', 'CHAT')], complete: false, openTotal: 30 }).coverage.complete, false);
  assert.equal(buildFlowBoard({ roster: r, cards: [card('a', 'CHAT')], complete: true, openTotal: 30 }).coverage.complete, false);
  assert.equal(buildFlowBoard({ roster: r, cards: [], complete: true, openTotal: 0 }).coverage.complete, true);
  assert.equal(buildFlowBoard({ roster: r, cards: [], complete: true, openTotal: null }).coverage.complete, true);
});

// ------------------------------------------------------------------------------------------------ tokens
const PRESETS = {
  dark: { brandColor: '#dfff00', bgColor: '#0a0a0a', cardColor: '#111111', borderColor: '#262626', textColor: '#ffffff' },
  midnight: { brandColor: '#60a5fa', bgColor: '#050B14', cardColor: '#0A192F', borderColor: '#1e3a5f', textColor: '#eff6ff' },
  crimson: { brandColor: '#ef4444', bgColor: '#1a0505', cardColor: '#2a0808', borderColor: '#5f1d1d', textColor: '#fef2f2' },
  cyberpunk: { brandColor: '#22d3ee', bgColor: '#0d0221', cardColor: '#1a053a', borderColor: '#6b21a8', textColor: '#fdf2f8' },
  emerald: { brandColor: '#34d399', bgColor: '#021810', cardColor: '#042f1f', borderColor: '#14532d', textColor: '#ecfdf5' },
  light: { brandColor: '#2563eb', bgColor: '#f5f5f5', cardColor: '#ffffff', borderColor: '#d4d4d4', textColor: '#171717' },
};

test('contraste WCAG y tinta del acento coherentes con la regla anterior', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff') * 10) / 10, 21);
  assert.equal(contrastRatio('#123456', '#123456'), 1);
  assert.equal(inkFor('#2563eb'), '#ffffff');
  for (const id of ['dark', 'midnight', 'crimson', 'cyberpunk', 'emerald']) assert.equal(inkFor(PRESETS[id].brandColor), '#080a0b', id);
  assert.equal(legibleOn('#fcd34d', ['#111111']), '#fcd34d');
  assert.ok(contrastRatio(legibleOn('#fcd34d', ['#ffffff', '#f5f5f5']), '#f5f5f5') >= 4.5);
  assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
});

test('tokens semánticos ≥ 4,5:1 en los seis preajustes, sobre fondo, tarjeta y tarjeta teñida (12 y 16 %)', () => {
  for (const [id, preset] of Object.entries(PRESETS)) {
    const tokens = buildSemanticTokens(preset);
    assert.ok(contrastRatio(tokens['--genesis-accent-ink'], preset.brandColor) >= 4.5, `${id} tinta del acento`);
    for (const name of ['--genesis-warning-text', '--genesis-success-text', '--genesis-danger-text', '--genesis-info-text', '--genesis-text-muted', '--genesis-accent-text']) {
      for (const surface of [preset.bgColor, preset.cardColor, mixHex(preset.cardColor, preset.brandColor, 0.12), mixHex(preset.cardColor, preset.brandColor, 0.16)]) {
        const ratio = contrastRatio(tokens[name], surface);
        assert.ok(ratio >= 4.5, `${id} ${name} sobre ${surface}: ${ratio.toFixed(2)}`);
      }
    }
    assert.ok(contrastRatio(tokens['--genesis-warning-text'], tokens['--genesis-warning-surface']) >= 4.5, `${id} aviso sobre su superficie`);
  }
  // Sin configuración legible: valores por defecto seguros.
  assert.ok(contrastRatio(buildSemanticTokens({})['--genesis-warning-text'], '#111111') >= 4.5);
});

// ------------------------------------------------------------------------------------------------ vistas en la URL
test('vistas en la URL: valores conocidos, por defecto limpio y layout solo en «Hoy»', () => {
  assert.equal(viewFromParam(COACH_VIEWS, 'today'), 'TODAY');
  assert.equal(viewFromParam(COACH_VIEWS, 'nope'), 'ROSTER');
  assert.equal(viewFromParam(COACH_VIEWS, 'constructor'), 'ROSTER');
  assert.equal(viewFromParam(ADMIN_VIEWS, 'metrics'), 'METRICS');
  assert.equal(viewFromParam(ADMIN_VIEWS, null), 'DASHBOARD');
  assert.equal(viewFromParam(PROFILE_TABS, 'history'), 'HISTORY');
  assert.equal(paramForView(ADMIN_VIEWS, 'SETTINGS'), 'settings');
  assert.equal(layoutFromParam('board'), 'board');
  assert.equal(layoutFromParam('x'), 'list');
  assert.equal(nextViewParams('', COACH_VIEWS, 'TODAY', { layout: 'board' }).toString(), 'view=today&layout=board');
  assert.equal(nextViewParams('view=today&layout=board', COACH_VIEWS, 'TODAY', { layout: 'list' }).toString(), 'view=today');
  assert.equal(nextViewParams('view=today&layout=board&x=1', COACH_VIEWS, 'ROSTER').toString(), 'x=1');
  assert.equal(nextViewParams('view=today&layout=board', COACH_VIEWS, 'TRACKING').toString(), 'view=tracking');
  assert.equal(nextViewParams('', ADMIN_VIEWS, 'METRICS', { layout: 'board' }).toString(), 'view=metrics');
});
