// F7.4 de diciembre · Insignias personalizadas: catálogos y topes idénticos a la migración, validación espejo del servidor
// (btrim, caracteres de control, longitud en puntos de código), errores y resultados ES/EN, fechas sin desplazamiento de zona,
// vitrina, @usuario del emisor, ejemplos sin premiar restricción/dolor/datos íntimos, contraste de la medalla en los seis
// preajustes, vista y paleta del Command Center, carga perezosa (cero llamadas desde «Hoy», el tablero, la analítica y el
// portal), política B en los planes y la cartera de insignias del Modo Ejemplo (mismas reglas que la RPC).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACCENT_BASE, BADGE_ACCENTS, BADGE_ICONS, BADGE_LIMITS, BADGE_RPC, RECIPIENT_POLICY, activeAwardTemplates, applySeen, archivePayload,
  awardOutcome, awardPayload, badgeColors, badgeContentHint, badgeErrorCode, badgeErrorMessage, badgeExamples, badgeText,
  canManageBadges, charCount, draftMatchesTemplate, fieldErrorText, formatAwardDay, issuerHandle, keepTemplateChoice, meetsContrast,
  newRequestId, showcaseModel, singleLine, templateOutcome, templatePayload, trimSpaces, updatePayload, validateNote,
  validateTemplateDraft,
} from '../../src/utils/coachBadges.js';
import {
  awardBadge, callCoachBadges, loadBadgeRecipients, loadCoachBadges, markBadgeSeen,
} from '../../src/services/coachBadgesService.js';
import { COACH_VIEWS, nextViewParams, paramForView, viewFromParam } from '../../src/utils/commandCenterViews.js';
import { buildCoachPaletteItems, paletteDefaults, searchPalette } from '../../src/utils/commandPalette.js';
import { contrastRatio } from '../../src/utils/themeTokens.js';
import { buildDemoPortfolio } from '../../src/guidance/demoPortfolio.js';
import { DEMO_DISABLED, createDemoClient } from '../../src/guidance/demoClient.js';
import { DEMO_EXITS, demoPaletteItems } from '../../src/guidance/demoActions.js';
import { createDemoBadgeStore } from '../../src/guidance/demoBadges.js';
import { ATHLETE_PLANS, getCoachPlanDefinition } from '../../src/core/plans/planDefinitions.js';

const NOW = new Date('2026-12-09T15:00:00.000Z');
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const MIGRATION = read('supabase/migrations/20261209010000_genesis_f7_4_custom_badges.sql');
const staticImports = (file) => read(file).split(/\r?\n/).filter((line) => /^\s*import\s/.test(line) || /^\s*} from '/.test(line));

const PRESETS = {
  dark: { brandColor: '#dfff00', bgColor: '#0a0a0a', cardColor: '#111111' },
  midnight: { brandColor: '#60a5fa', bgColor: '#050B14', cardColor: '#0A192F' },
  crimson: { brandColor: '#ef4444', bgColor: '#1a0505', cardColor: '#2a0808' },
  cyberpunk: { brandColor: '#22d3ee', bgColor: '#0d0221', cardColor: '#1a053a' },
  emerald: { brandColor: '#34d399', bgColor: '#021810', cardColor: '#042f1f' },
  light: { brandColor: '#2563eb', bgColor: '#f5f5f5', cardColor: '#ffffff' },
};

// ------------------------------------------------------------------------------------------------ catálogos
test('catálogos, topes y política idénticos a private.genesis_cb_params de la migración', () => {
  const list = (key) => [...MIGRATION.match(new RegExp(`'${key}', jsonb_build_array\\(([^)]*)\\)`))[1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  const num = (key) => Number(MIGRATION.match(new RegExp(`'${key}', (\\d+)`))[1]);
  assert.deepEqual([...BADGE_ICONS], list('icons'));
  assert.deepEqual([...BADGE_ACCENTS], list('accents'));
  assert.equal(BADGE_LIMITS.titleMin, num('titleMin'));
  assert.equal(BADGE_LIMITS.titleMax, num('titleMax'));
  assert.equal(BADGE_LIMITS.descriptionMax, num('descriptionMax'));
  assert.equal(BADGE_LIMITS.noteMax, num('noteMax'));
  assert.equal(BADGE_LIMITS.maxActive, num('maxActiveTemplates'));
  assert.equal(BADGE_LIMITS.pageSize, num('pageSize'));
  assert.match(MIGRATION, new RegExp(`'recipientPolicy', '${RECIPIENT_POLICY}'`));
  assert.equal(BADGE_RPC, 'genesis_coach_badges');
  assert.ok(Object.isFrozen(BADGE_ICONS) && Object.isFrozen(BADGE_ACCENTS) && Object.isFrozen(BADGE_LIMITS));
  for (const accent of BADGE_ACCENTS.filter((item) => item !== 'BRAND')) assert.match(ACCENT_BASE[accent], /^#[0-9a-f]{6}$/);
});

test('cada icono del catálogo tiene su componente de lucide y cada código un nombre ES/EN', () => {
  const source = read('src/components/badges/badgeIcons.js');
  for (const code of BADGE_ICONS) {
    assert.match(source, new RegExp(`\\b${code}: [A-Z][A-Za-z]+,`), code);
    assert.ok(badgeText('es').icons[code] && badgeText('en').icons[code], code);
  }
  for (const accent of BADGE_ACCENTS) assert.ok(badgeText('es').accents[accent] && badgeText('en').accents[accent], accent);
});

// ------------------------------------------------------------------------------------------------ validación
test('título: obligatorio, 3–48 caracteres tras quitar SOLO espacios laterales, sin caracteres de control', () => {
  const draft = (title) => validateTemplateDraft({ title, description: '', icon: 'MEDAL', accent: 'GOLD' });
  assert.equal(draft('').errors.title, 'required');
  assert.equal(draft('   ').errors.title, 'required');
  assert.equal(draft(null).errors.title, 'required');
  assert.equal(draft('ab').errors.title, 'short');
  assert.equal(draft('  ab  ').errors.title, 'short', 'los espacios laterales no cuentan');
  assert.equal(draft('abc').ok, true);
  assert.equal(draft('a'.repeat(48)).ok, true);
  assert.equal(draft('a'.repeat(49)).errors.title, 'long');
  assert.equal(draft('  Constancia  ').value.title, 'Constancia');
  assert.equal(draft('Línea\nsalto').errors.title, 'control');
  assert.equal(draft('Tab\tinterno').errors.title, 'control');
  assert.equal(draft('\u0085Siguiente').errors.title, 'control', 'C1 (NEL) también es de control');
  // Puntos de código como char_length: tres emojis son 3 caracteres; 48 eñes acentuadas caben.
  assert.equal(charCount('💪💪💪'), 3);
  assert.equal(draft('💪💪💪').ok, true);
  assert.equal(draft('ñ'.repeat(48)).ok, true);
  assert.equal(trimSpaces('\t x \t'), '\t x \t', 'btrim por defecto quita solo espacios');
});

test('descripción opcional ≤ 140, icono y color de catálogo; editar sin cambios se detecta antes de llamar', () => {
  const base = { title: 'Técnica', icon: 'TARGET', accent: 'SKY' };
  assert.equal(validateTemplateDraft({ ...base, description: '' }).value.description, null);
  assert.equal(validateTemplateDraft({ ...base, description: 'x'.repeat(140) }).ok, true);
  assert.equal(validateTemplateDraft({ ...base, description: 'x'.repeat(141) }).errors.description, 'long');
  assert.equal(validateTemplateDraft({ ...base, icon: 'SKULL' }).errors.icon, 'invalid');
  assert.equal(validateTemplateDraft({ ...base, accent: '#ff0000' }).errors.accent, 'invalid');
  assert.equal(validateTemplateDraft({ ...base, icon: '__proto__' }).errors.icon, 'invalid');
  const value = validateTemplateDraft({ ...base, description: ' Bien ' }).value;
  assert.equal(draftMatchesTemplate(value, { ...value, description: 'Bien' }), true);
  assert.equal(draftMatchesTemplate(value, { ...value, description: 'Otra' }), false);
  assert.equal(draftMatchesTemplate({ ...value, description: null }, { ...value, description: undefined }), true);
  assert.equal(draftMatchesTemplate(value, null), false);
  assert.equal(fieldErrorText('long', 'es', 48), 'Máximo 48 caracteres.');
  assert.equal(fieldErrorText('short', 'en'), 'At least 3 characters.');
  assert.equal(fieldErrorText(null, 'es'), '');
});

test('nota ≤ 180, opcional y de una línea (los saltos pegados se convierten en espacios)', () => {
  assert.deepEqual(validateNote(''), { ok: true, error: null, value: null });
  assert.deepEqual(validateNote('  '), { ok: true, error: null, value: null });
  assert.equal(validateNote('n'.repeat(180)).ok, true);
  assert.equal(validateNote('n'.repeat(181)).error, 'long');
  assert.equal(validateNote('dos\nlíneas').error, 'control');
  assert.equal(singleLine('dos\r\nlíneas\tcon tab'), 'dos líneas con tab');
  assert.equal(validateNote(singleLine('dos\nlíneas')).ok, true);
});

test('cargas útiles: descripción nula explícita, revisión al editar/archivar y nota solo si existe', () => {
  assert.deepEqual(templatePayload({ title: 'T', description: undefined, icon: 'STAR', accent: 'GOLD' }),
    { title: 'T', description: null, icon: 'STAR', accent: 'GOLD' });
  const template = { id: 't1', revision: 3 };
  assert.deepEqual(updatePayload(template, { title: 'T', description: 'D', icon: 'STAR', accent: 'GOLD' }),
    { templateId: 't1', revision: 3, title: 'T', description: 'D', icon: 'STAR', accent: 'GOLD' });
  assert.deepEqual(archivePayload(template), { templateId: 't1', revision: 3 });
  assert.deepEqual(awardPayload({ templateId: 't', athleteId: 'a', note: null, requestId: 'r' }), { templateId: 't', athleteId: 'a', requestId: 'r' });
  assert.deepEqual(awardPayload({ templateId: 't', athleteId: 'a', note: 'Bien', requestId: 'r' }), { templateId: 't', athleteId: 'a', requestId: 'r', note: 'Bien' });
  const first = newRequestId();
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first, newRequestId());
});

test('solo el COACH con plan Élite gestiona y otorga (el Super Admin no)', () => {
  assert.equal(canManageBadges({ role: 'COACH', coachPlan: 'ELITE' }), true);
  for (const coachPlan of ['IGNICION', 'EVOLUCION', null]) assert.equal(canManageBadges({ role: 'COACH', coachPlan }), false, coachPlan);
  assert.equal(canManageBadges({ role: 'SUPER_ADMIN', coachPlan: 'ELITE' }), false);
  assert.equal(canManageBadges({ role: 'ATHLETE', coachPlan: 'ELITE' }), false);
});

// ------------------------------------------------------------------------------------------------ errores y resultados
test('errores del servidor: código y detalle, entorno sin la función, red, demo y desconocidos', () => {
  assert.deepEqual(badgeErrorCode({ message: 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:NO_ACTIVE_PROGRAM' }), { code: 'RECIPIENT_NOT_ELIGIBLE', detail: 'NO_ACTIVE_PROGRAM' });
  assert.deepEqual(badgeErrorCode({ message: 'GENESIS_BADGES_INVALID_INPUT:title' }), { code: 'INVALID_INPUT', detail: 'title' });
  assert.deepEqual(badgeErrorCode({ message: 'GENESIS_BADGES_TEMPLATE_LIMIT' }), { code: 'TEMPLATE_LIMIT', detail: null });
  assert.deepEqual(badgeErrorCode({ message: 'GENESIS_BADGES_ELITE_REQUIRED' }), { code: 'ELITE_REQUIRED', detail: null });
  assert.deepEqual(badgeErrorCode({ message: 'GENESIS_BADGES_NOPE' }), { code: 'UNKNOWN', detail: null });
  assert.equal(badgeErrorCode({ code: 'PGRST202', message: 'Could not find the function public.genesis_coach_badges' }).code, 'UNAVAILABLE');
  assert.equal(badgeErrorCode({ code: '42883', message: 'function does not exist' }).code, 'UNAVAILABLE');
  assert.equal(badgeErrorCode(new TypeError('Failed to fetch')).code, 'NETWORK');
  assert.equal(badgeErrorCode({ message: DEMO_DISABLED }).code, 'DEMO_DISABLED');
  assert.equal(badgeErrorCode(null).code, 'UNKNOWN');
  assert.equal(badgeErrorMessage({ message: 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:NO_ACTIVE_PROGRAM' }, 'es'),
    'Este atleta no puede recibir insignias ahora. Sin programa vigente.');
  assert.equal(badgeErrorMessage({ message: 'GENESIS_BADGES_INVALID_INPUT:note' }, 'en'), 'Check the note.');
  assert.equal(badgeErrorMessage({ code: 'TEMPLATE_STALE', detail: null }, 'es'), badgeText('es').errors.TEMPLATE_STALE);
  // Mismas claves en ES y EN.
  const keys = (value) => Object.keys(value).sort();
  assert.deepEqual(keys(badgeText('es')), keys(badgeText('en')));
  for (const group of ['errors', 'reasons', 'fields', 'fieldErrors', 'icons', 'accents']) {
    assert.deepEqual(keys(badgeText('es')[group]), keys(badgeText('en')[group]), group);
  }
  // Cada error que la migración puede lanzar tiene mensaje.
  for (const [, code] of MIGRATION.matchAll(/'GENESIS_BADGES_([A-Z_]+?)(?::|%|')/g)) {
    assert.ok(badgeText('es').errors[code], `sin mensaje para ${code}`);
  }
});

test('resultado de la entrega: éxito solo con respuesta del servidor; misma solicitud = éxito; ya entregada hoy = aviso', () => {
  const awarded = awardOutcome({ outcome: 'AWARDED', sameRequest: false }, { title: 'Técnica', athleteName: 'Ana' }, 'es');
  assert.deepEqual(awarded, { tone: 'success', text: 'Entregaste «Técnica» a Ana.' });
  assert.equal(awardOutcome({ outcome: 'ALREADY_AWARDED', sameRequest: true }, { title: 'T', athleteName: 'Ana' }).tone, 'success');
  const today = awardOutcome({ outcome: 'ALREADY_AWARDED', sameRequest: false }, { title: 'T', athleteName: 'Ana' }, 'en');
  assert.equal(today.tone, 'info');
  assert.match(today.text, /already received/);
  assert.equal(awardOutcome(null).tone, 'danger');
  assert.equal(awardOutcome({ outcome: 'AWARDED', award: { title: 'X', athleteName: 'Bea' } }, {}, 'es').text, 'Entregaste «X» a Bea.');
  for (const outcome of ['CREATED', 'UPDATED', 'ARCHIVED', 'ALREADY_ARCHIVED', 'RESTORED', 'ALREADY_ACTIVE']) {
    assert.match(templateOutcome('X', { outcome, template: { title: 'Constancia' } }, 'es'), /Constancia/, outcome);
  }
  assert.equal(templateOutcome('X', { outcome: 'UNCHANGED' }, 'en'), 'There were no changes to save.');
  assert.equal(templateOutcome('X', {}, 'es'), badgeText('es').errors.UNKNOWN);
});

// ------------------------------------------------------------------------------------------------ fechas y vitrina
test('el día de la entrega (día local del atleta) no se desplaza con la zona del navegador', () => {
  assert.equal(formatAwardDay('2026-12-09', 'en'), 'Dec 9, 2026');
  assert.match(formatAwardDay('2026-12-09', 'es'), /9/);
  assert.match(formatAwardDay('2026-01-01', 'es'), /2026/);
  assert.equal(formatAwardDay('2026-1-1', 'es'), '');
  assert.equal(formatAwardDay(null, 'es'), '');
});

test('vitrina: solo entregas válidas, «Nueva» hasta abrir y marcar vista con la respuesta del servidor', () => {
  const model = showcaseModel({
    coach: [{ id: 'a1', seen: false }, { id: 'a2', seen: true }, null, { id: 3 }],
    genesis: [{ id: 'g1', code: 'FENIX_12W' }, { id: null }],
  });
  assert.deepEqual(model.coach.map((item) => item.id), ['a1', 'a2']);
  assert.equal(model.genesis.length, 1);
  assert.equal(model.unseen, 1);
  assert.deepEqual(showcaseModel(null), { coach: [], genesis: [], unseen: 0 });
  const after = applySeen(model.coach, { id: 'a1', seenAt: '2026-12-09T15:00:00Z' });
  assert.deepEqual(after.map((item) => item.seen), [true, true]);
  assert.equal(after[0].seenAt, '2026-12-09T15:00:00Z');
  assert.equal(applySeen(model.coach, null), model.coach);
});

test('@usuario del emisor: solo valores válidos devueltos por el servidor', () => {
  assert.equal(issuerHandle({ issuerInstagram: 'coach.genesis_1' }), 'coach.genesis_1');
  for (const value of ['', 'con espacio', 'a..b', '.inicio', 'final.', 'x'.repeat(31), '@coach', 'coach/../x', null, 42]) {
    assert.equal(issuerHandle({ issuerInstagram: value }), null, String(value));
  }
  assert.equal(issuerHandle(null), null);
});

// ------------------------------------------------------------------------------------------------ contenido
test('ejemplos editables: constancia, técnica y compromiso, válidos y sin premiar restricción, dolor ni datos íntimos', () => {
  for (const locale of ['es', 'en']) {
    const examples = badgeExamples(locale);
    assert.ok(examples.length >= 3);
    assert.deepEqual(examples.slice(0, 3).map((item) => item.key), ['consistency', 'technique', 'commitment']);
    for (const example of examples) {
      assert.equal(validateTemplateDraft(example).ok, true, `${locale} ${example.key}`);
      assert.equal(badgeContentHint(example.title, example.description), null, `${locale} ${example.key}`);
    }
    examples[0].title = 'mutado';
    assert.notEqual(badgeExamples(locale)[0].title, 'mutado', 'cada llamada devuelve copias');
  }
  assert.deepEqual(badgeExamples('es').map((item) => item.key), badgeExamples('en').map((item) => item.key));
  for (const [text, kind] of [
    ['Comer menos toda la semana', 'restriction'], ['Saltarte comidas', 'restriction'], ['Weight loss champion', 'restriction'],
    ['Entrenar con dolor', 'pain'], ['Aguantar el dolor', 'pain'], ['Trained through pain', 'pain'],
    ['Ciclo menstrual perfecto', 'intimate'], ['Grasa corporal mínima', 'intimate'], ['Body fat goal', 'intimate'],
  ]) {
    assert.equal(badgeContentHint(text), kind, text);
  }
  assert.equal(badgeContentHint('Constancia de hierro', 'Cuatro semanas seguidas'), null);
  assert.equal(badgeContentHint('', null), null);
});

test('medalla: anillo ≥ 3:1 e icono ≥ 4,5:1 en los seis preajustes, con cada color y con marcas Élite arbitrarias', () => {
  const brands = ['#777777', '#ffff00', '#000000', '#ffffff', '#0000ff', 'no-es-color'];
  for (const [id, preset] of Object.entries(PRESETS)) {
    for (const brandColor of [preset.brandColor, ...brands]) {
      for (const accent of BADGE_ACCENTS) {
        const colors = badgeColors(accent, { ...preset, brandColor });
        const label = `${id} ${accent} ${brandColor}`;
        for (const surface of [preset.cardColor, colors.disc]) {
          assert.ok(contrastRatio(colors.ring, surface) >= 3, `${label} anillo ${contrastRatio(colors.ring, surface).toFixed(2)}`);
        }
        for (const surface of [preset.bgColor, preset.cardColor, colors.disc]) {
          assert.ok(meetsContrast(colors.ink, surface, 4.5), `${label} icono ${contrastRatio(colors.ink, surface).toFixed(2)}`);
        }
      }
    }
  }
  // Sin tema legible: valores seguros por defecto.
  const fallback = badgeColors('BRAND', {});
  assert.ok(contrastRatio(fallback.ink, '#111111') >= 4.5);
});

// ------------------------------------------------------------------------------------------------ Command Center
test('vista «Insignias» en la URL: recarga y Atrás/Adelante; sin arrastrar disposición ni filtros de otras vistas', () => {
  assert.equal(COACH_VIEWS.badges, 'BADGES');
  assert.equal(viewFromParam(COACH_VIEWS, 'badges'), 'BADGES');
  assert.equal(paramForView(COACH_VIEWS, 'BADGES'), 'badges');
  assert.equal(nextViewParams('', COACH_VIEWS, 'BADGES').toString(), 'view=badges');
  assert.equal(nextViewParams('view=today&layout=board&x=1', COACH_VIEWS, 'BADGES').toString(), 'view=badges&x=1');
  assert.equal(nextViewParams('view=analytics&ca=cohort&range=30', COACH_VIEWS, 'BADGES').toString(), 'view=badges');
  assert.equal(nextViewParams('view=badges', COACH_VIEWS, 'ROSTER').toString(), '');
  assert.ok(Object.isFrozen(COACH_VIEWS));
});

test('paleta Cmd+K: «Insignias» solo para el COACH Élite autorizado por el panel, encontrable en ES y EN', () => {
  const roster = [{ id: '00000000-0000-4000-8000-000000000001', user_id: null, full_name: 'Ana Pérez' }];
  const elite = buildCoachPaletteItems({ coachPlan: 'ELITE', roster, analyticsVisible: true, badgesVisible: true });
  const ids = paletteDefaults(elite).map((item) => item.id);
  assert.deepEqual(ids.slice(0, 6), ['view:roster', 'view:today', 'view:board', 'view:tracking', 'view:analytics', 'view:badges']);
  assert.deepEqual(elite.find((item) => item.id === 'view:badges').action, { type: 'view', view: 'BADGES' });
  for (const query of ['insignias', 'badges', 'medalla', 'reconocimiento', 'otorgar']) {
    assert.equal(searchPalette(elite, query)[0]?.id, 'view:badges', query);
  }
  assert.equal(buildCoachPaletteItems({ locale: 'en', coachPlan: 'ELITE', badgesVisible: true }).find((i) => i.id === 'view:badges').label, 'Badges');
  assert.ok(!buildCoachPaletteItems({ coachPlan: 'ELITE', roster }).some((item) => item.id === 'view:badges'), 'desactivada por defecto');
  for (const coachPlan of ['IGNICION', 'EVOLUCION', null]) {
    assert.ok(!buildCoachPaletteItems({ coachPlan, badgesVisible: true }).some((item) => item.id === 'view:badges'), coachPlan);
  }
  assert.ok(!buildCoachPaletteItems({ role: 'SUPER_ADMIN', coachPlan: 'ELITE', badgesVisible: true }).some((item) => item.id === 'view:badges'));
  // En la demo la vista sigue funcionando (es una vista, no una navegación).
  const demo = demoPaletteItems(elite, [], 'es');
  assert.deepEqual(demo.find((item) => item.id === 'view:badges').action, { type: 'view', view: 'BADGES' });
});

test('carga perezosa: «Hoy», el tablero, la analítica, el portal y la ficha no importan ni llaman a las insignias', () => {
  const badgeModule = /coachBadges|CoachBadgesManager|AwardBadgeDialog|AthleteBadges|BadgeMedallion|demoBadges|badgeIcons/;
  for (const file of [
    'src/pages/CoachDashboard.jsx', 'src/pages/ClientDashboard.jsx', 'src/pages/ClientProfile.jsx', 'src/App.jsx',
    'src/components/CoachTriagePanel.jsx', 'src/components/CommercialAnalyticsPanel.jsx', 'src/utils/commandPalette.js',
    'src/utils/commandCenterViews.js', 'src/guidance/demoClient.js', 'src/components/layout/CommandCenterShell.jsx',
  ]) {
    assert.ok(!staticImports(file).some((line) => badgeModule.test(line)), `${file} importa insignias de forma estática`);
  }
  assert.match(read('src/pages/CoachDashboard.jsx'), /lazy\(\(\) => import\('\.\.\/components\/badges\/CoachBadgesManager\.jsx'\)\)/);
  assert.match(read('src/pages/ClientProfile.jsx'), /lazy\(\(\) => import\('\.\.\/components\/badges\/AwardBadgeDialog\.jsx'\)\)/);
  assert.match(read('src/App.jsx'), /lazy\(\(\) => import\('\.\/pages\/AthleteBadges'\)\)/);
  assert.match(read('src/guidance/demoClient.js'), /await import\('\.\/demoBadges\.js'\)/);
  // La RPC solo se nombra en su catálogo (BADGE_RPC) y en el cliente de memoria de la demo; los componentes usan el servicio.
  for (const file of [
    'src/pages/CoachDashboard.jsx', 'src/pages/ClientDashboard.jsx', 'src/pages/ClientProfile.jsx', 'src/components/CoachTriagePanel.jsx',
    'src/components/CommercialAnalyticsPanel.jsx', 'src/components/badges/CoachBadgesManager.jsx', 'src/components/badges/AwardBadgeDialog.jsx',
    'src/components/badges/BadgeTemplateEditor.jsx', 'src/pages/AthleteBadges.jsx',
  ]) {
    assert.ok(!read(file).includes('genesis_coach_badges'), `${file} nombra la RPC de insignias`);
  }
  for (const file of ['src/components/badges/CoachBadgesManager.jsx', 'src/components/badges/AwardBadgeDialog.jsx', 'src/components/badges/BadgeTemplateEditor.jsx', 'src/pages/AthleteBadges.jsx']) {
    assert.ok(!read(file).includes('.rpc('), `${file} llama a la RPC sin el servicio`);
  }
  // La tarjeta del portal usa los mismos textos que la vitrina (sin importar su módulo).
  const portal = read('src/pages/ClientDashboard.jsx');
  for (const locale of ['es', 'en']) {
    assert.ok(portal.includes(`'${badgeText(locale).mine}'`), `${locale} título`);
    assert.ok(portal.includes(`'${badgeText(locale).portalCard}'`), `${locale} descripción`);
  }
  assert.match(portal, /theme\?\.role === 'ATHLETE'/);
  assert.match(read('src/App.jsx'), /path="\/client\/insignias"[\s\S]{0,200}allowedRoles=\{\[\s*'ATHLETE',\s*\]\}/);
});

test('política B: todos los planes de atleta pueden recibir y ver insignias; gestionarlas sigue siendo del Coach Élite', () => {
  for (const plan of ['IGNICION', 'EVOLUCION', 'ELITE']) assert.equal(ATHLETE_PLANS[plan].features.badges, true, plan);
  assert.equal(getCoachPlanDefinition('ELITE').id, 'ELITE');
  assert.equal(canManageBadges({ role: 'COACH', coachPlan: 'EVOLUCION' }), false);
});

// ------------------------------------------------------------------------------------------------ servicio
test('servicio: una sola RPC con p_action/p_payload y nunca lanza', async () => {
  const calls = [];
  const client = { rpc: async (name, params) => { calls.push({ name, params }); return { data: { ok: true }, error: null }; } };
  assert.deepEqual(await loadCoachBadges(client), { data: { ok: true } });
  await loadBadgeRecipients(client, 'a1');
  await awardBadge(client, { templateId: 't', athleteId: 'a1', note: null, requestId: 'r' });
  await markBadgeSeen(client, 'w1');
  assert.deepEqual(calls.map((call) => [call.name, call.params.p_action]), [
    [BADGE_RPC, 'COACH_OVERVIEW'], [BADGE_RPC, 'COACH_RECIPIENTS'], [BADGE_RPC, 'AWARD'], [BADGE_RPC, 'MARK_SEEN'],
  ]);
  assert.deepEqual(calls[1].params.p_payload, { athleteId: 'a1' });
  assert.deepEqual(calls[3].params.p_payload, { awardId: 'w1' });
  const failing = { rpc: async () => { throw new TypeError('Failed to fetch'); } };
  const result = await callCoachBadges(failing, 'COACH_OVERVIEW');
  assert.equal(badgeErrorCode(result.error).code, 'NETWORK');
  const erroring = { rpc: async () => ({ data: null, error: { message: 'GENESIS_BADGES_ELITE_REQUIRED' } }) };
  assert.equal(badgeErrorCode((await callCoachBadges(erroring, 'COACH_OVERVIEW')).error).code, 'ELITE_REQUIRED');
});

// ------------------------------------------------------------------------------------------------ Modo Ejemplo
const elitePortfolio = () => buildDemoPortfolio({ plan: 'ELITE', now: NOW });
const store = (options = {}) => createDemoBadgeStore(elitePortfolio(), { now: () => NOW, ...options });

test('demo: cartera Élite con dos activas, una archivada y entregas recientes; elegibilidad como el servidor', () => {
  const demo = store();
  const overview = demo.call('COACH_OVERVIEW');
  assert.equal(overview.error, null);
  assert.equal(overview.data.params.maxActiveTemplates, 24);
  assert.equal(overview.data.params.recipientPolicy, RECIPIENT_POLICY);
  assert.equal(overview.data.activeCount, 2);
  assert.deepEqual(overview.data.templates.map((item) => item.title), ['Técnica impecable', 'Constancia de hierro']);
  assert.equal(overview.data.archived.length, 1);
  assert.equal(overview.data.recent.length, 2);
  assert.ok(overview.data.recent.every((item) => item.athleteName && item.awardTimeZone === 'UTC'));
  const recipients = demo.call('COACH_RECIPIENTS').data;
  assert.equal(recipients.policy, RECIPIENT_POLICY);
  const fabio = recipients.items.find((item) => item.name === 'Fabio Demo');
  assert.deepEqual([fabio.eligible, fabio.reason], [false, 'NO_ACTIVE_PROGRAM']);
  assert.equal(recipients.items.at(-1).name, 'Fabio Demo', 'los no elegibles al final');
  assert.ok(new Set(recipients.items.map((item) => item.plan)).size === 3, 'política B: los tres planes');
  assert.deepEqual(demo.call('COACH_RECIPIENTS', { athleteId: 'otro' }).data.items[0].reason, 'NOT_ASSIGNED');
  assert.equal(createDemoBadgeStore(elitePortfolio(), { now: () => NOW, locale: 'en' }).call('COACH_OVERVIEW').data.templates[0].title, 'Flawless technique');
});

test('demo: plantillas con las reglas del servidor (validación, título único, revisión, tope de 24)', () => {
  const demo = store();
  assert.equal(demo.call('TEMPLATE_CREATE', { title: 'ab', icon: 'STAR', accent: 'GOLD' }).error.message, 'GENESIS_BADGES_INVALID_INPUT:title');
  assert.equal(demo.call('TEMPLATE_CREATE', { title: 'Válida', icon: 'SKULL', accent: 'GOLD' }).error.message, 'GENESIS_BADGES_INVALID_INPUT:icon');
  assert.equal(demo.call('TEMPLATE_CREATE', { title: 'CONSTANCIA DE HIERRO', icon: 'STAR', accent: 'GOLD' }).error.message, 'GENESIS_BADGES_TITLE_TAKEN');
  const created = demo.call('TEMPLATE_CREATE', { title: '  Compromiso total ', description: null, icon: 'HEART_HANDSHAKE', accent: 'ROSE' }).data;
  assert.equal(created.outcome, 'CREATED');
  assert.equal(created.template.title, 'Compromiso total');
  assert.equal(created.template.revision, 1);
  const { template } = created;
  const same = { templateId: template.id, revision: 1, title: 'Compromiso total', description: null, icon: 'HEART_HANDSHAKE', accent: 'ROSE' };
  assert.equal(demo.call('TEMPLATE_UPDATE', same).data.outcome, 'UNCHANGED');
  const updated = demo.call('TEMPLATE_UPDATE', { ...same, accent: 'GOLD' }).data;
  assert.deepEqual([updated.outcome, updated.template.revision], ['UPDATED', 2]);
  assert.equal(demo.call('TEMPLATE_UPDATE', { ...same, accent: 'SKY' }).error.message, 'GENESIS_BADGES_TEMPLATE_STALE');
  assert.equal(demo.call('TEMPLATE_ARCHIVE', { templateId: template.id, revision: 2 }).data.outcome, 'ARCHIVED');
  assert.equal(demo.call('TEMPLATE_ARCHIVE', { templateId: template.id, revision: 2 }).data.outcome, 'ALREADY_ARCHIVED');
  assert.equal(demo.call('TEMPLATE_UPDATE', { ...same, revision: 3 }).error.message, 'GENESIS_BADGES_TEMPLATE_ARCHIVED');
  assert.equal(demo.call('TEMPLATE_ARCHIVE', { templateId: 'nope', revision: 1 }).error.message, 'GENESIS_BADGES_TEMPLATE_NOT_FOUND');
  assert.equal(demo.call('TEMPLATE_ARCHIVE', { templateId: template.id, revision: 0 }).error.message, 'GENESIS_BADGES_INVALID_INPUT:revision');
  // Tope: 2 activas + 22 nuevas = 24; la 25.ª y restaurar quedan bloqueadas.
  for (let i = 0; i < 22; i += 1) assert.equal(demo.call('TEMPLATE_CREATE', { title: `Insignia ${i}`, icon: 'STAR', accent: 'GOLD' }).data.outcome, 'CREATED');
  assert.equal(demo.call('COACH_OVERVIEW').data.activeCount, 24);
  assert.equal(demo.call('TEMPLATE_CREATE', { title: 'Una más', icon: 'STAR', accent: 'GOLD' }).error.message, 'GENESIS_BADGES_TEMPLATE_LIMIT');
  assert.equal(demo.call('TEMPLATE_RESTORE', { templateId: template.id, revision: 3 }).error.message, 'GENESIS_BADGES_TEMPLATE_LIMIT');
});

test('demo: entrega con instantánea, misma solicitud = misma entrega, una por día y destinatarios no elegibles', () => {
  const demo = store();
  const overview = demo.call('COACH_OVERVIEW').data;
  const template = overview.templates.find((item) => item.title === 'Constancia de hierro');
  const base = { templateId: template.id, athleteId: 'demo-athlete-02', requestId: 'req-1', note: 'Buen trabajo' };
  const first = demo.call('AWARD', base).data;
  assert.deepEqual([first.outcome, first.sameRequest, first.award.note, first.award.awardDay], ['AWARDED', false, 'Buen trabajo', '2026-12-09']);
  const retry = demo.call('AWARD', base).data;
  assert.deepEqual([retry.outcome, retry.sameRequest, retry.award.id], ['ALREADY_AWARDED', true, first.award.id]);
  const again = demo.call('AWARD', { ...base, requestId: 'req-2' }).data;
  assert.deepEqual([again.outcome, again.sameRequest, again.award.id], ['ALREADY_AWARDED', false, first.award.id]);
  assert.equal(demo.call('AWARD', { ...base, athleteId: 'demo-athlete-03' }).error.message, 'GENESIS_BADGES_INVALID_INPUT:requestId');
  assert.equal(demo.call('AWARD', { ...base, requestId: 'req-3', athleteId: 'demo-athlete-05' }).error.message,
    'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:NO_ACTIVE_PROGRAM');
  assert.equal(demo.call('AWARD', { ...base, requestId: 'req-4', athleteId: 'ajeno' }).error.message, 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:NOT_ASSIGNED');
  assert.equal(demo.call('AWARD', { ...base, requestId: 'req-5', note: 'n'.repeat(181) }).error.message, 'GENESIS_BADGES_INVALID_INPUT:note');
  assert.equal(demo.call('AWARD', { ...base, requestId: '' }).error.message, 'GENESIS_BADGES_INVALID_INPUT:requestId');
  // Editar la plantilla no cambia lo entregado.
  demo.call('TEMPLATE_UPDATE', { templateId: template.id, revision: template.revision, title: 'Constancia total', description: null, icon: 'FLAME', accent: 'ROSE' });
  const awards = demo.call('COACH_AWARDS', { athleteId: 'demo-athlete-02' }).data;
  assert.deepEqual([awards.total, awards.items[0].title, awards.items[0].icon], [1, 'Constancia de hierro', 'CALENDAR_CHECK']);
  assert.equal(demo.call('COACH_AWARDS', { page: -1 }).error.message, 'GENESIS_BADGES_INVALID_INPUT:page');
  // Archivada: no se otorga, pero un reintento de una solicitud ya registrada devuelve lo existente.
  const fresh = demo.call('COACH_OVERVIEW').data.templates.find((item) => item.id === template.id);
  demo.call('TEMPLATE_ARCHIVE', { templateId: template.id, revision: fresh.revision });
  assert.equal(demo.call('AWARD', { ...base, requestId: 'req-6', athleteId: 'demo-athlete-03' }).error.message, 'GENESIS_BADGES_TEMPLATE_ARCHIVED');
  assert.equal(demo.call('AWARD', base).data.sameRequest, true);
  assert.equal(demo.call('COACH_OVERVIEW').data.archived.find((item) => item.id === template.id).awardCount, 2, 'la entrega de partida y la nueva');
});

test('demo: fuera de Élite no hay insignias; la vitrina es del atleta; el cliente de memoria las atiende sin red', async () => {
  for (const plan of ['IGNICION', 'EVOLUCION']) {
    const other = createDemoBadgeStore(buildDemoPortfolio({ plan, now: NOW }), { now: () => NOW });
    assert.equal(other.call('COACH_OVERVIEW').error.message, 'GENESIS_BADGES_ELITE_REQUIRED', plan);
  }
  assert.equal(store().call('MY_BADGES').error.message, 'GENESIS_BADGES_ATHLETE_REQUIRED');
  assert.equal(store().call('MARK_SEEN', { awardId: 'x' }).error.message, 'GENESIS_BADGES_ATHLETE_REQUIRED');
  assert.equal(store().call('DROP_TABLE').error.message, 'GENESIS_BADGES_ACTION_INVALID');

  const client = createDemoClient(elitePortfolio(), { now: () => NOW, locale: 'es' });
  const overview = await loadCoachBadges(client);
  assert.equal(overview.data.activeCount, 2);
  const created = await callCoachBadges(client, 'TEMPLATE_CREATE', { title: 'Primer mes', icon: 'SUNRISE', accent: 'EMERALD' });
  assert.equal(created.data.outcome, 'CREATED');
  assert.equal((await loadCoachBadges(client)).data.activeCount, 3, 'el estado se conserva entre llamadas');
  assert.equal((await loadCoachBadges(createDemoClient(elitePortfolio(), { now: () => NOW }))).data.activeCount, 2, 'cada demo es independiente');
  assert.deepEqual(client.calls().map((call) => call.action), ['COACH_OVERVIEW', 'TEMPLATE_CREATE', 'COACH_OVERVIEW']);
  assert.equal((await client.rpc('genesis_send_chat', {})).error.message, DEMO_DISABLED, 'el resto sigue cerrado');
  assert.equal(DEMO_EXITS.BADGES_TEMPLATES, 'MEMORY');
  assert.equal(DEMO_EXITS.BADGES_AWARD, 'MEMORY');
  assert.equal(DEMO_EXITS.ROSTER_OPEN_FILE, 'BLOCKED', 'la ficha (y su «Otorgar insignia») sigue bloqueada en la demo');
});

// ------------------------------------------------------------------------------------------------ otorgar con la lista del gestor
test('otorgar: solo plantillas activas; con la relectura tardía del gestor la nueva aparece y se conserva la elección', () => {
  const es = { id: 't-es', title: 'QA es', archived: false };
  const en = { id: 't-en', title: 'QA en', archived: false };
  const old = { id: 't-old', title: 'Archivada', archived: true };
  assert.deepEqual(activeAwardTemplates([es, old, null]), [es]);
  assert.deepEqual(activeAwardTemplates(null), []);
  // Diálogo abierto con la lista anterior (una sola: queda elegida) y el gestor relee con la recién creada.
  assert.equal(keepTemplateChoice([es], ''), 't-es');
  assert.equal(keepTemplateChoice([es, en], 't-es'), 't-es', 'la elección en curso se conserva');
  assert.equal(keepTemplateChoice([es, en], 't-en'), 't-en');
  // Con varias y sin elección válida no se elige ninguna (tampoco si la elegida se archivó).
  assert.equal(keepTemplateChoice([es, en], ''), '');
  assert.equal(keepTemplateChoice([es, en], 't-old'), '');
  assert.equal(keepTemplateChoice([], 't-es'), '');
  // El diálogo toma la última lista del gestor (no una copia fijada al abrirse) y no la vuelve a leer.
  const dialog = read('src/components/badges/AwardBadgeDialog.jsx');
  assert.ok(!/useState\(\(\) => providedTemplates\)/.test(dialog), 'la lista del gestor ya no se fija al abrir');
  assert.match(dialog, /providedRef\.current = providedTemplates;/);
  assert.match(dialog, /fromManager && reloadKey === 0 \? Promise\.resolve\(null\) : loadCoachBadges\(client\)/);
});

// ------------------------------------------------------------------------------------------------ estilos
test('estilos: foco visible en las opciones, objetivos de 44 px y movimiento reducido', () => {
  const css = read('src/index.css');
  assert.match(css, /\.genesis-cb__choice-input:focus-visible \+ \.genesis-cb__choice-face \{ outline: 2px solid var\(--genesis-accent-text\)/);
  assert.match(css, /\.genesis-cb__choice-input:checked \+ \.genesis-cb__choice-face \{/);
  assert.match(css, /\.genesis-cb__choice-face \{[^}]*min-height: 2\.75rem/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.genesis-cb__chevron \{ transition: none !important; \}/);
  assert.ok(!/\.genesis-cb[^{]*\{[^}]*color: #[0-9a-f]{3,6}/i.test(css), 'el texto de insignias usa solo tokens del tema');
});
