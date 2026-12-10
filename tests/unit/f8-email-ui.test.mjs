// F8 de diciembre · Interfaz del motor de correos: vista «Campañas» y Ctrl+K (Coach Élite y Super Admin), carga perezosa y
// «Hoy» sin llamadas F8, catálogos idénticos a la migración, textos ES/EN sin códigos en pantalla, errores de las RPC, cargas
// de las acciones, vista previa aislada (sin scripts ni seguimiento), consentimientos con ámbito de coach en Ajustes y página
// pública de baja (token del fragmento, sin redirecciones, POST sin cookies).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CONSENT_PURPOSES, EMAIL_CONSENTS_RPC, EMAIL_STUDIO_RPC, PREVIEW_CSP, PREVIEW_TOKEN, SCHEDULE_MAX_DAYS, SETTINGS_FIELDS,
  STUDIO_SEGMENTS, STUDIO_TRIGGERS, campaignNameError, campaignPreview, campaignPurpose, campaignSavePayload, campaignStatusLabel,
  consentSetPayload, consentText, contentFieldMessage, defaultScheduleInput, draftErrors, draftMatches, editableContent,
  emailStudioErrorCode, emailStudioErrorMessage, emailStudioText, emptyCampaignContent, parseScheduleInput, previewDocument,
  reasonLabel, reasonRows, schedulePayload, segmentLabel, senderName, settingsChanges, statTotals, tokenFromHash, triggerLabel,
  unsubscribeText,
} from '../../src/utils/emailStudio.js';
import {
  callEmailStudio, loadEmailStudio, readEmailConsents, saveCampaign, scheduleCampaign, setEmailConsent, setEmailRule, unsubscribeAllEmail,
} from '../../src/services/emailStudioService.js';
import { ADMIN_VIEWS, COACH_VIEWS, nextViewParams, paramForView, viewFromParam } from '../../src/utils/commandCenterViews.js';
import { buildAdminPaletteItems, buildCoachPaletteItems, paletteDefaults, searchPalette } from '../../src/utils/commandPalette.js';
import { buildDemoPortfolio } from '../../src/guidance/demoPortfolio.js';
import { DEMO_DISABLED, createDemoClient } from '../../src/guidance/demoClient.js';
import { demoPaletteItems } from '../../src/guidance/demoActions.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const MIGRATION = read('supabase/migrations/20261210010000_genesis_f8_email_engine.sql');
const staticImports = (file) => read(file).split(/\r?\n/).filter((line) => /^\s*import\s/.test(line) || /^\s*} from '/.test(line));
const NOW = new Date('2026-12-10T12:00:00.000Z');
const CODE_RE = /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/;

// Cliente falso: registra las llamadas y responde lo indicado.
function fakeClient(responses = {}) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      const value = responses[`${name}:${args?.p_action}`] ?? responses[name];
      if (value instanceof Error) throw value;
      return value ?? { data: { ok: true }, error: null };
    },
  };
}

// ------------------------------------------------------------------------------------------------ catálogos
test('disparadores y segmentos idénticos a private.genesis_email_params de la migración', () => {
  const list = (key) => [...MIGRATION.match(new RegExp(`'${key}', pg_catalog\\.jsonb_build_array\\(([^)]*)\\)`))[1].matchAll(/'([A-Z0-9_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...STUDIO_TRIGGERS.PLATFORM], list('platform_triggers'));
  assert.deepEqual([...STUDIO_TRIGGERS.COACH], list('coach_triggers'));
  assert.deepEqual([...STUDIO_SEGMENTS.PLATFORM], list('platform_segments'));
  assert.deepEqual([...STUDIO_SEGMENTS.COACH], list('coach_segments'));
  assert.equal(SCHEDULE_MAX_DAYS, Number(MIGRATION.match(/'schedule_max_days', (\d+)/)[1]));
  assert.deepEqual([...CONSENT_PURPOSES], ['COACH_FOLLOW_UP', 'COACH_OFFERS']);
  // Límites de ajustes = restricciones CHECK de private.email_settings.
  for (const field of SETTINGS_FIELDS) {
    const match = MIGRATION.match(new RegExp(`${field.key} integer not null default \\d+ check \\(${field.key} between (\\d+) and (\\d+)\\)`));
    assert.ok(match, field.key);
    assert.deepEqual([field.min, field.max], [Number(match[1]), Number(match[2])], field.key);
  }
  assert.equal(EMAIL_STUDIO_RPC, 'genesis_email_studio');
  assert.equal(EMAIL_CONSENTS_RPC, 'genesis_email_consents');
});

test('textos ES/EN con las mismas claves; etiquetas legibles para cada disparador, segmento, estado y motivo (nunca el código)', () => {
  const shape = (value) => (typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape(value[key])])) : typeof value);
  assert.deepEqual(shape(emailStudioText('es')), shape(emailStudioText('en')));
  assert.deepEqual(shape(consentText('es')), shape(consentText('en')));
  assert.deepEqual(shape(unsubscribeText('es')), shape(unsubscribeText('en')));
  for (const locale of ['es', 'en']) {
    for (const trigger of [...STUDIO_TRIGGERS.PLATFORM, ...STUDIO_TRIGGERS.COACH]) {
      const label = triggerLabel(trigger, locale);
      assert.ok(label.title && label.description, `${locale} ${trigger}`);
      assert.doesNotMatch(`${label.title} ${label.description}`, CODE_RE, `${locale} ${trigger}`);
    }
    for (const segment of [...STUDIO_SEGMENTS.PLATFORM, ...STUDIO_SEGMENTS.COACH]) {
      assert.doesNotMatch(segmentLabel(segment, locale), CODE_RE, `${locale} ${segment}`);
      assert.doesNotMatch(segmentLabel(segment, locale), /\b(IGNICION|EVOLUCION|ELITE)\b/);
    }
    for (const status of ['DRAFT', 'SCHEDULED', 'SENDING', 'PAUSED', 'COMPLETED', 'CANCELLED', 'RARO']) {
      assert.doesNotMatch(campaignStatusLabel(status, locale), CODE_RE, `${locale} ${status}`);
    }
    assert.match(campaignStatusLabel('SENDING', locale), /simulad|simulated/i);
  }
  // Todo motivo que el servidor puede escribir en la cola o devolver en la audiencia tiene etiqueta propia.
  const reasons = new Set();
  for (const m of MIGRATION.matchAll(/'reason', '([A-Z0-9_]+)'/g)) reasons.add(m[1]);
  for (const m of MIGRATION.matchAll(/v_reason := (?:coalesce\(v_code, )?'([A-Z0-9_]+)'/g)) reasons.add(m[1]);
  for (const m of MIGRATION.matchAll(/reason = '([A-Z0-9_]+)'/g)) reasons.add(m[1]);
  for (const m of MIGRATION.matchAll(/'(QUOTA_[A-Z_]+|EVENT_[A-Z_]+)'/g)) reasons.add(m[1]);
  for (const extra of ['CONSENT_REVOKED', 'RELATIONSHIP_CHANGED', 'RULE_DISABLED', 'CAMPAIGN_CANCELLED', 'LIVE_BLOCKED', 'RENDER_FAILED',
    'MESSAGE_INVALID', 'HARD_BOUNCE', 'COMPLAINT']) reasons.add(extra);
  // Los códigos del transporte que devuelven el envío a la cola (RETRY) se convierten en su motivo de espera.
  const retryCodes = [...read('src/utils/emailTransport.js').matchAll(/outcome: 'RETRY', code: '([A-Z0-9_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(retryCodes.sort(), ['PROVIDER_AUTH', 'RATE_LIMIT_EXCEEDED']);
  for (const code of retryCodes) reasons.add(code);
  reasons.delete('OWNER');
  assert.ok(reasons.size >= 30, `motivos encontrados: ${reasons.size}`);
  for (const reason of reasons) {
    for (const locale of ['es', 'en']) {
      const label = reasonLabel(reason, locale);
      assert.notEqual(label, reasonLabel('NO_EXISTE', locale), `${locale} ${reason} sin etiqueta`);
      assert.doesNotMatch(label, CODE_RE, `${locale} ${reason}`);
    }
  }
  assert.equal(reasonLabel('NO_EXISTE', 'es'), 'Otro motivo');
  assert.deepEqual(reasonRows({ NO_CONSENT: 3, SUPPRESSED: 1, EMAIL_UNVERIFIED: 3, ZERO: 0 }, 'es').map((r) => r.reason),
    ['EMAIL_UNVERIFIED', 'NO_CONSENT', 'SUPPRESSED']);
  assert.deepEqual(statTotals({ sandbox_logged: 4, queued: 2, sending: 1, skipped: 3, bounced: 1, complained: 1, accepted: 0 }),
    { simulated: 4, delivered: 0, queued: 3, skipped: 3, failed: 0, uncertain: 0, bounced: 2 });
});

test('lo que espera en cola se explica: el servidor agrega deferredReasons y «Campañas» lo muestra aparte de lo omitido', () => {
  // Campaña (resumen y detalle) y automatizaciones (30 días): solo filas en cola con motivo, agrupadas por motivo.
  const deferred = MIGRATION.split("'deferredReasons', ").slice(1).map((tail) => tail.slice(0, tail.indexOf('group by o.reason')));
  assert.equal(deferred.length, 2);
  for (const block of deferred) {
    assert.match(block, /^\(select coalesce\(pg_catalog\.jsonb_object_agg\((\w)\.reason, \1\.n\), '\{\}'::jsonb\)/);
    assert.match(block, /o\.status = 'queued'/);
    assert.match(block, /o\.reason is not null/);
  }
  assert.match(deferred[0], /o\.campaign_id = c\.id/);
  assert.match(deferred[1], /o\.rule_id = er\.id[\s\S]*interval '30 days'/);
  const panel = read('src/components/email/EmailCampaignsPanel.jsx');
  for (const [owner, id] of [['campaign', 'email-campaign-deferred'], ['rule', 'email-rule-deferred'], ['campaign', 'email-view-deferred']]) {
    assert.ok(panel.includes(`reasons={${owner}.deferredReasons} locale={locale} testId="${id}" deferred`), id);
  }
  for (const locale of ['es', 'en']) {
    const t = emailStudioText(locale);
    assert.ok(t.deferredReasons && t.deferredNote && t.deferredReasons !== t.skippedReasons, locale);
    // Cada motivo con el que el servidor deja un envío en cola tiene etiqueta propia.
    for (const reason of ['LEASE_EXPIRED_RETRY', 'FREQUENCY_LIMIT', 'QUOTA_GLOBAL_DAILY', 'QUOTA_GLOBAL_MONTHLY', 'QUOTA_OWNER_DAILY',
      'QUOTA_PROVIDER', 'UNCERTAIN_RECONCILE', 'TRANSIENT_ERROR', 'RATE_LIMIT_EXCEEDED', 'PROVIDER_AUTH']) {
      assert.notEqual(reasonLabel(reason, locale), reasonLabel('NO_EXISTE', locale), `${locale} ${reason}`);
    }
  }
  assert.deepEqual(reasonRows({ QUOTA_GLOBAL_DAILY: 49, FREQUENCY_LIMIT: 2 }, 'en').map((r) => [r.label, r.count]),
    [['Global daily quota', 49], ['Per-person frequency limit', 2]]);
});

test('teclado y foco: nombre al abrir el editor, conmutadores que no pierden el foco, vista previa sin trampas y preferencias perezosas', () => {
  // Diálogo nativo compartido: foco inicial opcional; sin él, el navegador elige el primer control.
  const dialogHook = read('src/components/ui/useNativeDialog.js');
  assert.match(dialogHook, /export function useNativeDialog\(open, onClose, \{ initialFocus = null \} = \{\}\)/);
  assert.match(dialogHook, /focusRef\.current\?\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(read('src/components/email/CampaignEditorDialog.jsx'), /useNativeDialog\(open, onClose, \{ initialFocus: nameRef \}\)/);
  // Mientras guarda, el interruptor no se deshabilita (perdería el foco): aria-disabled y el clic se ignora.
  const panel = read('src/components/email/EmailCampaignsPanel.jsx');
  const toggle = panel.slice(panel.indexOf('role="switch"'), panel.indexOf('data-testid="email-rule-toggle"'));
  assert.match(toggle, /onClick=\{\(\) => \{ if \(!busy\) onToggle\(rule\); \}\}/);
  assert.match(toggle, /aria-disabled=\{busy \? 'true' : undefined\}/);
  assert.doesNotMatch(toggle, /\sdisabled=/);
  // El iframe aislado queda fuera del tabulador; «Solo texto» es la región equivalente y enfocable.
  const preview = read('src/components/email/EmailPreview.jsx');
  const iframe = preview.slice(preview.indexOf('<iframe'), preview.indexOf('/>', preview.indexOf('<iframe')));
  assert.match(iframe, /\stabIndex=\{-1\}\s/);
  assert.match(iframe, /\ssandbox=""\s/);
  assert.match(preview, /<pre className="genesis-em__preview-text" tabIndex=\{0\} role="region" aria-label=/);
  // Las preferencias de correo (permisos por coach) se descargan al abrir el panel, nunca con el portal del atleta.
  const prefs = read('src/components/AthletePreferences.jsx');
  assert.ok(!staticImports('src/components/AthletePreferences.jsx').some((line) => /EmailPreferencesPanel/.test(line)));
  assert.match(prefs, /const EmailPreferencesPanel = lazy\(\(\) => import\('\.\/EmailPreferencesPanel'\)\);/);
  assert.match(prefs, /<Suspense fallback=\{[\s\S]*?role="status"[\s\S]*?<EmailPreferencesPanel brandColor=\{brandColor\} \/>\s*<\/Suspense>/);
});

test('errores de las RPC: cada excepción de «Campañas» y Ajustes tiene mensaje ES/EN; módulo ausente y demo reconocidos', () => {
  const body = (name) => MIGRATION.slice(MIGRATION.indexOf(`create or replace function public.${name}(`),
    MIGRATION.indexOf('$$;', MIGRATION.indexOf(`create or replace function public.${name}(`)));
  const codes = new Set();
  for (const fn of ['genesis_email_studio', 'genesis_email_consents']) {
    for (const m of body(fn).matchAll(/raise exception 'GENESIS_EMAIL_([A-Z_]+)'/g)) codes.add(m[1]);
  }
  assert.ok(codes.size >= 20, `códigos: ${codes.size}`);
  for (const code of codes) {
    for (const locale of ['es', 'en']) {
      const parsed = emailStudioErrorCode({ message: `GENESIS_EMAIL_${code}`, code: 'P0001' });
      assert.equal(parsed.code, code);
      const text = emailStudioErrorMessage({ message: `GENESIS_EMAIL_${code}` }, locale);
      assert.notEqual(text, emailStudioErrorMessage({ message: 'x' }, locale), `${locale} ${code}`);
      assert.doesNotMatch(text, /GENESIS_/);
    }
  }
  assert.deepEqual(emailStudioErrorCode({ message: 'GENESIS_EMAIL_CONTENT_INVALID', details: 'es.cta_url' }),
    { code: 'CONTENT_INVALID', detail: 'es.cta_url' });
  assert.equal(emailStudioErrorMessage({ message: 'GENESIS_EMAIL_CONTENT_INVALID', details: 'en.cta' }, 'es'),
    'Revisa el botón (texto y enlace van juntos) (inglés).');
  assert.equal(contentFieldMessage('es.subject', 'en'), 'Check the subject (Spanish).');
  assert.equal(contentFieldMessage('empty', 'es'), 'Revisa el contenido (falta asunto y mensaje).');
  assert.equal(emailStudioErrorCode({ code: 'PGRST202', message: 'Could not find the function public.genesis_email_studio' }).code, 'UNAVAILABLE');
  assert.equal(emailStudioErrorCode({ message: DEMO_DISABLED }).code, 'DEMO');
  assert.equal(emailStudioErrorCode({ message: 'otra cosa' }).code, 'UNKNOWN');
  // Un detalle que no parece un campo no se usa (no se pinta texto arbitrario del servidor).
  assert.equal(emailStudioErrorCode({ message: 'GENESIS_EMAIL_CONTENT_INVALID', details: '<b>x</b>' }).detail, null);
});

// ------------------------------------------------------------------------------------------------ cargas
test('borradores: validación espejo del servidor, carga mínima, versión esperada y «sin cambios» sin llamar al servidor', () => {
  const content = emptyCampaignContent();
  assert.deepEqual(Object.keys(content), ['es', 'en']);
  assert.deepEqual(draftErrors({ name: '', content }), { name: 'CAMPAIGN_NAME_INVALID', content: null });
  assert.equal(draftErrors({ name: 'Ok', content }, { complete: true }).content, 'empty');
  content.es.subject = 'Novedades de diciembre';
  content.es.body = 'Hola.\n\nUn párrafo.';
  assert.deepEqual(draftErrors({ name: 'Diciembre', content }, { complete: true }), { name: null, content: null });
  content.en.cta_url = 'http://inseguro.example';
  assert.equal(draftErrors({ name: 'Diciembre', content }).content, 'en.cta_url');
  content.en.cta_url = '';
  assert.equal(campaignNameError(' x '), null);
  assert.equal(campaignNameError('a\nb'), 'CAMPAIGN_NAME_INVALID');
  assert.equal(campaignNameError('x'.repeat(81)), 'CAMPAIGN_NAME_INVALID');

  const fresh = campaignSavePayload({ name: '  Diciembre ', content, segment: 'ALL_ATHLETES' });
  assert.deepEqual(fresh, { name: 'Diciembre', content: { es: { subject: 'Novedades de diciembre', body: 'Hola.\n\nUn párrafo.' } }, audience: { segment: 'ALL_ATHLETES' } });
  const edit = campaignSavePayload({ id: '00000000-0000-4000-8000-000000000001', draftVersion: 3, name: 'Diciembre', content, segment: 'ACTIVE_PROGRAM' });
  assert.equal(edit.campaign_id, '00000000-0000-4000-8000-000000000001');
  assert.equal(edit.expected_version, 3);

  const saved = { name: 'Diciembre', segment: 'ALL_ATHLETES', draft: { content: { es: { subject: 'Novedades de diciembre', body: 'Hola.\n\nUn párrafo.' } }, audience: { segment: 'ALL_ATHLETES' } } };
  assert.equal(draftMatches(saved, { name: 'Diciembre ', content: editableContent(saved.draft.content), segment: 'ALL_ATHLETES' }), true);
  assert.equal(draftMatches(saved, { name: 'Diciembre', content: editableContent(saved.draft.content), segment: 'ACTIVE_PROGRAM' }), false);
  assert.equal(draftMatches(null, { name: 'x', content, segment: 'ALL_ATHLETES' }), false);
});

test('programar: confirmación explícita, ventana de 60 días y fecha en ISO solo si se eligió', () => {
  assert.deepEqual(schedulePayload({ id: 'c', draftVersion: 2 }), { campaign_id: 'c', expected_version: 2, confirm: true });
  const when = new Date('2026-12-11T09:30:00.000Z');
  assert.equal(schedulePayload({ id: 'c', draftVersion: 2, when }).scheduled_for, '2026-12-11T09:30:00.000Z');
  assert.equal(parseScheduleInput('nope', NOW), null);
  assert.equal(parseScheduleInput('2027-03-01T10:00', NOW), null, 'más de 60 días');
  assert.equal(parseScheduleInput('2026-12-01T10:00', NOW), null, 'pasado');
  assert.ok(parseScheduleInput('2026-12-20T10:00', NOW) instanceof Date);
  assert.match(defaultScheduleInput(NOW), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  assert.ok(parseScheduleInput(defaultScheduleInput(NOW), NOW) instanceof Date);
});

test('ajustes del Super Admin: solo cambios reales y válidos (los límites de la base)', () => {
  const saved = { global_daily_quota: 100, global_monthly_quota: 3000, owner_daily_quota: 100, recipient_daily_limit: 2, recipient_weekly_limit: 6 };
  assert.deepEqual(settingsChanges(saved, { global_daily_quota: '100', recipient_daily_limit: ' 3 ' }), { payload: { recipient_daily_limit: 3 }, errors: [] });
  assert.deepEqual(settingsChanges(saved, { recipient_daily_limit: '51', global_daily_quota: '-1', owner_daily_quota: 'x' }).errors,
    ['global_daily_quota', 'owner_daily_quota', 'recipient_daily_limit']);
});

test('servicio: única puerta a las dos RPC, siempre { data } o { error } (nunca lanza)', async () => {
  const client = fakeClient({ 'genesis_email_studio:OVERVIEW': { data: { mode: 'SANDBOX' }, error: null } });
  assert.deepEqual(await loadEmailStudio(client), { data: { mode: 'SANDBOX' } });
  await setEmailRule(client, 'BADGE_AWARDED', true);
  await saveCampaign(client, { name: 'x', content: emptyCampaignContent(), segment: 'ALL_ATHLETES' });
  await scheduleCampaign(client, { id: 'c', draftVersion: 1 });
  await readEmailConsents(client);
  await setEmailConsent(client, { purpose: 'COACH_OFFERS', granted: true, coachId: 'k', locale: 'en' });
  await unsubscribeAllEmail(client, 'fr');
  assert.deepEqual(client.calls.map((c) => `${c.name}:${c.args.p_action}`), [
    'genesis_email_studio:OVERVIEW', 'genesis_email_studio:RULE_SET', 'genesis_email_studio:CAMPAIGN_SAVE',
    'genesis_email_studio:CAMPAIGN_SCHEDULE', 'genesis_email_consents:READ', 'genesis_email_consents:SET',
    'genesis_email_consents:UNSUBSCRIBE_ALL',
  ]);
  assert.deepEqual(client.calls[1].args.p_payload, { trigger: 'BADGE_AWARDED', enabled: true });
  assert.deepEqual(client.calls[3].args.p_payload, { campaign_id: 'c', expected_version: 1, confirm: true });
  assert.deepEqual(client.calls[5].args.p_payload, { purpose: 'COACH_OFFERS', granted: true, coach_id: 'k', locale: 'en' });
  assert.deepEqual(client.calls[6].args.p_payload, { locale: 'es' });
  assert.deepEqual(consentSetPayload({ purpose: 'COACH_FOLLOW_UP', granted: 'yes', coachId: 'k', locale: 'es' }).granted, false);
  const failing = fakeClient({ genesis_email_studio: new Error('red') });
  assert.equal((await callEmailStudio(failing, 'OVERVIEW')).error.message, 'red');
  // En el Modo Ejemplo, el cliente de memoria no conoce estas RPC: «Acción deshabilitada».
  const demo = createDemoClient(buildDemoPortfolio({ plan: 'ELITE', now: NOW }), { now: () => NOW });
  const response = await loadEmailStudio(demo);
  assert.equal(emailStudioErrorCode(response.error).code, 'DEMO');
});

// ------------------------------------------------------------------------------------------------ vista previa
test('vista previa: mismo renderizador, remitente correcto, contenido escapado, sin scripts ni recursos y enlaces desactivados', () => {
  assert.equal(PREVIEW_TOKEN.length, 43);
  assert.equal(campaignPurpose('PLATFORM'), 'ARTICLES_OFFERS');
  assert.equal(campaignPurpose('COACH'), 'COACH_OFFERS');
  const content = editableContent({
    es: { subject: 'Plan de enero', preheader: 'Plazas abiertas', body: 'Hola <script>alert(1)</script>\n\nSegundo párrafo.', cta_label: 'Ver', cta_url: 'https://ejemplo.example/enero' },
    en: { subject: 'January plan', body: 'Hi there.' },
  });
  const coach = campaignPreview({ scope: 'COACH', content, locale: 'es', brand: { name: 'Marca Élite', themeId: 'emerald', instagram: 'marca.elite' } });
  assert.equal(coach.ok, true);
  assert.equal(coach.subject, 'Plan de enero');
  assert.match(coach.fromName, /Marca Élite/);
  assert.doesNotMatch(coach.html, /<script/i);
  assert.match(coach.html, /&lt;script&gt;/);
  assert.match(coach.html, /correo\/baja#t=/);
  assert.match(coach.text, /Segundo párrafo\./);
  const platform = campaignPreview({ scope: 'PLATFORM', content, locale: 'en', brand: { name: 'No usar' } });
  assert.equal(platform.ok, true);
  assert.equal(platform.fromName, 'Genesis');
  assert.doesNotMatch(platform.html, /No usar/);
  assert.deepEqual(campaignPreview({ scope: 'COACH', content: emptyCampaignContent(), locale: 'es' }), { ok: false, error: 'EMPTY' });
  // Origen no aceptable para enlaces (p. ej. una IP de la red local): la vista previa usa uno de ejemplo, no falla.
  assert.equal(campaignPreview({ scope: 'COACH', content, locale: 'es', appOrigin: 'http://192.168.1.10:5173' }).ok, true);
  const doc = previewDocument(coach.html);
  assert.match(doc, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'">/);
  assert.match(doc, /<base target="_blank">/);
  assert.equal(PREVIEW_CSP.includes('script-src'), false, 'default-src none ya bloquea scripts');
  // El componente usa un iframe con sandbox vacío (sin allow-*) y sin referente.
  const preview = read('src/components/email/EmailPreview.jsx');
  assert.match(preview, /sandbox=""/);
  assert.doesNotMatch(preview, /allow-(scripts|same-origin|popups|top-navigation|forms)/);
  assert.match(preview, /referrerPolicy="no-referrer"/);
  assert.doesNotMatch(preview, /dangerouslySetInnerHTML/);
});

// ------------------------------------------------------------------------------------------------ Command Center
test('vista «Campañas» en la URL para coach y Super Admin; sin arrastrar disposición ni filtros de otras vistas', () => {
  assert.equal(COACH_VIEWS.campaigns, 'CAMPAIGNS');
  assert.equal(ADMIN_VIEWS.campaigns, 'CAMPAIGNS');
  assert.equal(viewFromParam(COACH_VIEWS, 'campaigns'), 'CAMPAIGNS');
  assert.equal(viewFromParam(ADMIN_VIEWS, 'campaigns'), 'CAMPAIGNS');
  assert.equal(paramForView(COACH_VIEWS, 'CAMPAIGNS'), 'campaigns');
  assert.equal(nextViewParams('view=today&layout=board&x=1', COACH_VIEWS, 'CAMPAIGNS').toString(), 'view=campaigns&x=1');
  assert.equal(nextViewParams('view=analytics&ca=cohort&range=30', ADMIN_VIEWS, 'CAMPAIGNS').toString(), 'view=campaigns');
  assert.equal(nextViewParams('view=campaigns', COACH_VIEWS, 'ROSTER').toString(), '');
  assert.ok(Object.isFrozen(COACH_VIEWS) && Object.isFrozen(ADMIN_VIEWS));
});

test('paleta Ctrl+K: «Campañas» para el COACH Élite autorizado y el Super Admin, encontrable en ES y EN; nunca para otros planes', () => {
  const roster = [{ id: '00000000-0000-4000-8000-000000000001', user_id: null, full_name: 'Ana Pérez' }];
  const elite = buildCoachPaletteItems({ coachPlan: 'ELITE', roster, analyticsVisible: true, badgesVisible: true, campaignsVisible: true });
  assert.deepEqual(paletteDefaults(elite).map((i) => i.id).slice(0, 7),
    ['view:roster', 'view:today', 'view:board', 'view:tracking', 'view:analytics', 'view:badges', 'view:campaigns']);
  assert.deepEqual(elite.find((i) => i.id === 'view:campaigns').action, { type: 'view', view: 'CAMPAIGNS' });
  for (const query of ['campañas', 'campaigns', 'correo', 'email', 'automatizaciones', 'automations']) {
    assert.equal(searchPalette(elite, query)[0]?.id, 'view:campaigns', query);
  }
  assert.ok(!buildCoachPaletteItems({ coachPlan: 'ELITE', roster }).some((i) => i.id === 'view:campaigns'), 'desactivada por defecto');
  for (const coachPlan of ['IGNICION', 'EVOLUCION', null]) {
    assert.ok(!buildCoachPaletteItems({ coachPlan, campaignsVisible: true }).some((i) => i.id === 'view:campaigns'), coachPlan);
  }
  assert.ok(!buildCoachPaletteItems({ role: 'SUPER_ADMIN', coachPlan: 'ELITE', campaignsVisible: true }).some((i) => i.id === 'view:campaigns'));
  const admin = buildAdminPaletteItems({ locale: 'en' });
  assert.equal(admin.find((i) => i.id === 'view:campaigns')?.label, 'Campaigns');
  assert.equal(searchPalette(admin, 'campañas')[0]?.id, 'view:campaigns');
  // En la demo, la vista sigue funcionando (y explica que no hay campañas sin llamar a nada).
  const demo = demoPaletteItems(elite, [], 'es');
  assert.deepEqual(demo.find((i) => i.id === 'view:campaigns').action, { type: 'view', view: 'CAMPAIGNS' });
});

test('carga perezosa y «Hoy» sin llamadas F8: nada del módulo de correo se importa de forma estática fuera de su vista', () => {
  const emailModule = /emailStudio|EmailCampaignsPanel|CampaignEditorDialog|CampaignReviewDialog|EmailPreview|emailTemplates|EmailUnsubscribe/;
  for (const file of [
    'src/pages/CoachDashboard.jsx', 'src/pages/SuperAdminDashboard.jsx', 'src/App.jsx', 'src/components/CoachTriagePanel.jsx',
    'src/components/CommercialAnalyticsPanel.jsx', 'src/components/badges/CoachBadgesManager.jsx', 'src/utils/commandPalette.js',
    'src/utils/commandCenterViews.js', 'src/guidance/demoClient.js', 'src/components/layout/CommandCenterShell.jsx',
    'src/pages/ClientDashboard.jsx', 'src/pages/ClientProfile.jsx',
  ]) {
    assert.ok(!staticImports(file).some((line) => emailModule.test(line)), `${file} importa el módulo de correo de forma estática`);
  }
  assert.match(read('src/pages/CoachDashboard.jsx'), /lazy\(\(\) => import\('\.\.\/components\/email\/EmailCampaignsPanel\.jsx'\)\)/);
  assert.match(read('src/pages/SuperAdminDashboard.jsx'), /lazy\(\(\) => import\('\.\.\/components\/email\/EmailCampaignsPanel\.jsx'\)\)/);
  assert.match(read('src/App.jsx'), /lazy\(\(\) => import\('\.\/pages\/EmailUnsubscribe'\)\)/);
  assert.match(read('src/App.jsx'), /path="\/correo\/baja"\s+element=\{<EmailUnsubscribe \/>\}/);
  // La vista del coach solo existe con la compuerta Élite (un coach degradado cae en «Mi Tribu»).
  const coach = read('src/pages/CoachDashboard.jsx');
  assert.match(coach, /const campaignsAllowed = analyticsAllowed;/);
  assert.match(coach, /\(requestedTab === 'CAMPAIGNS' && !campaignsAllowed\)/);
  assert.match(coach, /activeTab === 'CAMPAIGNS' && campaignsAllowed &&/);
  // «Hoy» (y todo lo que no es la vista) no nombra las RPC de correo; los componentes de correo usan el servicio.
  const emailComponents = ['src/components/email/EmailCampaignsPanel.jsx', 'src/components/email/CampaignEditorDialog.jsx',
    'src/components/email/CampaignReviewDialog.jsx', 'src/components/email/EmailPreview.jsx', 'src/components/EmailPreferencesPanel.jsx',
    'src/pages/EmailUnsubscribe.jsx'];
  for (const file of ['src/pages/CoachDashboard.jsx', 'src/pages/SuperAdminDashboard.jsx', 'src/components/CoachTriagePanel.jsx',
    'src/App.jsx', 'src/pages/ClientDashboard.jsx', ...emailComponents]) {
    assert.ok(!/genesis_email_(studio|consents|worker|unsubscribe|provider_event)/.test(read(file)), `${file} nombra una RPC de correo`);
  }
  for (const file of emailComponents) assert.ok(!read(file).includes('.rpc('), `${file} llama a una RPC sin el servicio`);
  // Las RPC internas (procesador, baja y webhook) nunca se llaman desde el navegador.
  for (const file of ['src/services/emailStudioService.js', 'src/utils/emailStudio.js']) {
    assert.doesNotMatch(read(file), /genesis_email_(worker|unsubscribe|provider_event)/, file);
  }
});

test('el módulo de correo del navegador no lee tablas ni datos de Women\'s, fotos, historial clínico o notas', () => {
  for (const file of [
    'src/utils/emailStudio.js', 'src/services/emailStudioService.js', 'src/components/email/EmailCampaignsPanel.jsx',
    'src/components/email/CampaignEditorDialog.jsx', 'src/components/email/CampaignReviewDialog.jsx', 'src/components/email/EmailPreview.jsx',
    'src/pages/EmailUnsubscribe.jsx',
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /\.from\(|\.storage\b|\.channel\(/, `${file} accede a datos fuera de las RPC`);
    assert.doesNotMatch(source, /womens|menstrual|cycle_|clinical|injur|progress_photos|private_notes/i, file);
  }
});

// ------------------------------------------------------------------------------------------------ Ajustes y baja
test('Ajustes: permisos con ámbito del coach actual, baja total con F8 y respaldo de F6 si el módulo no está instalado', () => {
  const panel = read('src/components/EmailPreferencesPanel.jsx');
  assert.match(panel, /unsubscribeAllEmail\(supabase, locale\)/);
  assert.match(panel, /code !== 'UNAVAILABLE'\) throw new ScopedError/);
  assert.match(panel, /await unsubscribeEmail\(\{ locale \}\);/);
  assert.match(panel, /coachId: coach\.id/);
  // El seguimiento con ámbito exige la categoría de F6 y un coach Élite para activarse (retirarlo siempre se puede).
  assert.match(panel, /!scopedSaved\(purpose\) && \(!coach\?\.eligible\s+\|\| \(purpose === 'COACH_FOLLOW_UP' && !followUpCategory\)\)/);
  for (const locale of ['es', 'en']) {
    const ct = consentText(locale);
    for (const purpose of CONSENT_PURPOSES) assert.equal(ct[purpose].length, 2);
    assert.doesNotMatch(`${ct.COACH_FOLLOW_UP.join(' ')} ${ct.COACH_OFFERS.join(' ')}`, CODE_RE);
  }
});

test('página de baja: token solo del fragmento, se borra al leerlo, POST sin cookies ni referente, sin redirecciones', () => {
  const token = 'A'.repeat(43);
  assert.equal(tokenFromHash(`#t=${token}`), token);
  assert.equal(tokenFromHash(`t=${token}&x=1`), token);
  assert.equal(tokenFromHash('#t=corto'), null);
  assert.equal(tokenFromHash(`#t=${token}<`), null);
  assert.equal(tokenFromHash(''), null);
  assert.equal(senderName({ senderKind: 'PLATFORM', sender: 'Otra' }), 'Genesis');
  assert.equal(senderName({ senderKind: 'COACH', sender: ' Marca\u0007  Élite ' }), 'Marca Élite');
  assert.equal(senderName({ senderKind: 'COACH', sender: '' }), 'Coach');
  const page = read('src/pages/EmailUnsubscribe.jsx');
  assert.match(page, /window\.history\.replaceState\(/);
  assert.match(page, /credentials: 'omit'/);
  assert.match(page, /referrerPolicy: 'no-referrer'/);
  assert.match(page, /redirect: 'error'/);
  assert.match(page, /method: 'POST'/);
  assert.doesNotMatch(page, /location\.(href|assign|replace)\s*[=(]/);
  assert.doesNotMatch(page, /useNavigate|navigate\(|<Navigate/);
  assert.doesNotMatch(page, /console\./);
  assert.doesNotMatch(page, /localStorage|sessionStorage/);
  // Único enlace de salida: la portada (fijo), nunca un destino que venga del correo.
  assert.deepEqual([...page.matchAll(/href=\{?["']([^"']+)["']/g)].map((m) => m[1]), ['/']);
  for (const locale of ['es', 'en']) {
    const t = unsubscribeText(locale);
    assert.ok(t.describe(t.purposes.COACH_OFFERS, 'Marca').includes('Marca'));
    assert.doesNotMatch(Object.values(t.purposes).join(' '), CODE_RE);
  }
});
