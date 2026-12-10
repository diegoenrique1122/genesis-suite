// F7.4 de diciembre · Insignias del Modo Ejemplo (solo cartera Élite): plantillas y entregas en memoria con las mismas formas
// de respuesta, validaciones y reglas que la RPC genesis_coach_badges: tope de 24 activas, título único entre las activas,
// revisión para editar, archivar y restaurar, una misma insignia por atleta y día, y «misma solicitud = misma entrega».
// No hay red ni base de datos: todo vive en este objeto y se pierde al salir de la demo, recargar o cambiar de cuenta.
// demoClient.js lo descarga solo cuando la demo abre «Insignias» (import dinámico): el resto del panel no lo carga.
import {
  BADGE_LIMITS, RECIPIENT_POLICY, badgeExamples, validateNote, validateTemplateDraft,
} from '../utils/coachBadges.js';

const DAY = 86400000;
const PARAMS = Object.freeze({
  rulesVersion: 'f74-badges-1',
  recipientPolicy: RECIPIENT_POLICY,
  maxActiveTemplates: BADGE_LIMITS.maxActive,
  titleMin: BADGE_LIMITS.titleMin,
  titleMax: BADGE_LIMITS.titleMax,
  descriptionMax: BADGE_LIMITS.descriptionMax,
  noteMax: BADGE_LIMITS.noteMax,
  pageSize: BADGE_LIMITS.pageSize,
  archivedListed: 50,
  recentListed: 10,
});
const PROGRAM_IN_FORCE = ['ACTIVE', 'SCHEDULED', 'PAUSED'];
const COACH_NAME = { es: 'Coach de ejemplo', en: 'Example coach' };
const SEED_NOTES = {
  es: { consistency: 'Cuatro semanas seguidas sin saltarte una sesión.', technique: null },
  en: { consistency: 'Four weeks in a row without missing a session.', technique: null },
};

const clone = (value) => JSON.parse(JSON.stringify(value));
const fail = (code) => ({ data: null, error: { message: `GENESIS_BADGES_${code}` } });
const ok = (data) => ({ data: clone(data), error: null });
const isText = (value) => typeof value === 'string' && value.length > 0;
const utcDay = (date) => date.toISOString().slice(0, 10);
const byNewest = (field) => (a, b) => String(b[field] || '').localeCompare(String(a[field] || '')) || a.id.localeCompare(b.id);

export function createDemoBadgeStore(portfolio, { now = () => new Date(), locale = 'es' } = {}) {
  const lang = locale === 'en' ? 'en' : 'es';
  const elite = portfolio?.plan === 'ELITE';
  const roster = new Map((portfolio?.roster || []).map((athlete) => [athlete.id, athlete]));
  const templates = new Map();
  const awards = [];
  let sequence = 0;
  const nextId = (kind) => {
    sequence += 1;
    return `demo-${kind}-${String(sequence).padStart(3, '0')}`;
  };

  const awardCount = (templateId) => awards.filter((award) => award.templateId === templateId).length;
  const templateJson = (template) => ({ ...template, awardCount: awardCount(template.id) });
  const active = () => [...templates.values()].filter((template) => !template.archived);
  const athleteName = (athleteId) => roster.get(athleteId)?.full_name ?? null;
  const coachAwardJson = (award) => ({
    id: award.id, templateId: award.templateId, athleteId: award.athleteId, athleteName: athleteName(award.athleteId),
    title: award.title, description: award.description, icon: award.icon, accent: award.accent, note: award.note,
    awardedAt: award.awardedAt, awardDay: award.awardDay, awardTimeZone: award.awardTimeZone,
  });

  /** Misma regla que private.genesis_cb_ineligible_reason (la cuenta ficticia siempre está activa). */
  function ineligibleReason(athleteId) {
    const athlete = roster.get(athleteId);
    if (!athlete) return 'NOT_ASSIGNED';
    const program = athlete.program;
    const ends = typeof program?.ends_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(program.ends_at)
      ? `${program.ends_at}T23:59:59Z`
      : program?.ends_at;
    const inForce = Boolean(program) && PROGRAM_IN_FORCE.includes(program.status)
      && (!ends || new Date(ends).getTime() > now().getTime());
    return inForce ? null : 'NO_ACTIVE_PROGRAM';
  }

  function titleTaken(title, exceptId = null) {
    const key = title.toLowerCase();
    return active().some((template) => template.id !== exceptId && template.title.toLowerCase() === key);
  }

  function validDraft(payload) {
    const check = validateTemplateDraft(payload || {});
    if (check.ok) return { value: check.value };
    const key = ['title', 'description', 'icon', 'accent'].find((field) => check.errors[field]);
    return { error: fail(`INVALID_INPUT:${key}`) };
  }

  function insertTemplate(value, at) {
    const template = {
      id: nextId('badge'), title: value.title, description: value.description ?? null, icon: value.icon, accent: value.accent,
      revision: 1, archived: false, archivedAt: null, createdAt: at, updatedAt: at,
    };
    templates.set(template.id, template);
    return template;
  }

  // Cartera de partida: dos insignias de los ejemplos editables, una archivada y dos entregas recientes.
  if (elite) {
    const examples = Object.fromEntries(badgeExamples(lang).map((example) => [example.key, example]));
    const base = now().getTime();
    const stamp = (days) => new Date(base - days * DAY).toISOString();
    const consistency = insertTemplate(examples.consistency, stamp(20));
    const technique = insertTemplate(examples.technique, stamp(12));
    const firstMonth = insertTemplate(examples['first-month'], stamp(30));
    Object.assign(firstMonth, { archived: true, archivedAt: stamp(9), updatedAt: stamp(9), revision: 2 });
    const seeds = [
      { template: consistency, athleteId: 'demo-athlete-01', days: 6, note: SEED_NOTES[lang].consistency },
      { template: technique, athleteId: 'demo-athlete-07', days: 2, note: SEED_NOTES[lang].technique },
    ];
    for (const seed of seeds) {
      if (!roster.has(seed.athleteId)) continue;
      const awardedAt = new Date(base - seed.days * DAY);
      awards.push({
        id: nextId('award'), templateId: seed.template.id, athleteId: seed.athleteId, requestId: nextId('request'),
        title: seed.template.title, description: seed.template.description, icon: seed.template.icon, accent: seed.template.accent,
        note: seed.note, awardedAt: awardedAt.toISOString(), awardDay: utcDay(awardedAt), awardTimeZone: 'UTC',
      });
    }
  }

  function overview() {
    const archived = [...templates.values()].filter((template) => template.archived).sort(byNewest('archivedAt'));
    return ok({
      serverTime: now().toISOString(),
      params: PARAMS,
      coach: { id: 'demo-coach', name: COACH_NAME[lang] },
      activeCount: active().length,
      templates: active().sort(byNewest('updatedAt')).map(templateJson),
      archived: archived.slice(0, PARAMS.archivedListed).map(templateJson),
      recent: [...awards].sort(byNewest('awardedAt')).slice(0, PARAMS.recentListed).map(coachAwardJson),
    });
  }

  function recipients(payload = {}) {
    const target = payload.athleteId ?? null;
    if (target != null && !isText(target)) return fail('INVALID_INPUT:athleteId');
    if (target && !roster.has(target)) {
      return ok({ items: [{ id: target, name: null, plan: null, eligible: false, reason: 'NOT_ASSIGNED' }], policy: PARAMS.recipientPolicy });
    }
    const items = [...roster.values()]
      .filter((athlete) => !target || athlete.id === target)
      .map((athlete) => {
        const reason = ineligibleReason(athlete.id);
        return { id: athlete.id, name: athlete.full_name, plan: athlete.b2c_plan, eligible: reason === null, reason };
      })
      .sort((a, b) => Number(!a.eligible) - Number(!b.eligible)
        || String(a.name || '').toLowerCase().localeCompare(String(b.name || '').toLowerCase()) || a.id.localeCompare(b.id));
    return ok({ policy: PARAMS.recipientPolicy, items });
  }

  function coachAwards(payload = {}) {
    const target = payload.athleteId ?? null;
    const page = payload.page ?? 0;
    if (!Number.isInteger(page) || page < 0 || page > 400) return fail('INVALID_INPUT:page');
    const list = awards.filter((award) => !target || award.athleteId === target).sort(byNewest('awardedAt'));
    const items = list.slice(page * PARAMS.pageSize, (page + 1) * PARAMS.pageSize).map(coachAwardJson);
    return ok({ items, total: list.length, page, pageSize: PARAMS.pageSize });
  }

  function create(payload) {
    const { value, error } = validDraft(payload);
    if (error) return error;
    if (active().length >= PARAMS.maxActiveTemplates) return fail('TEMPLATE_LIMIT');
    if (titleTaken(value.title)) return fail('TITLE_TAKEN');
    const template = insertTemplate(value, now().toISOString());
    return ok({ outcome: 'CREATED', template: templateJson(template), activeCount: active().length });
  }

  function change(action, payload = {}) {
    const draft = action === 'TEMPLATE_UPDATE' ? validDraft(payload) : {};
    if (draft.error) return draft.error;
    if (!isText(payload.templateId)) return fail('INVALID_INPUT:templateId');
    if (!Number.isInteger(payload.revision) || payload.revision < 1 || payload.revision > 1000000) return fail('INVALID_INPUT:revision');
    const template = templates.get(payload.templateId);
    if (!template) return fail('TEMPLATE_NOT_FOUND');
    const at = now().toISOString();
    if (action === 'TEMPLATE_ARCHIVE') {
      if (template.archived) return ok({ outcome: 'ALREADY_ARCHIVED', template: templateJson(template) });
      if (template.revision !== payload.revision) return fail('TEMPLATE_STALE');
      Object.assign(template, { archived: true, archivedAt: at, updatedAt: at, revision: template.revision + 1 });
      return ok({ outcome: 'ARCHIVED', template: templateJson(template) });
    }
    if (action === 'TEMPLATE_RESTORE') {
      if (!template.archived) return ok({ outcome: 'ALREADY_ACTIVE', template: templateJson(template) });
      if (template.revision !== payload.revision) return fail('TEMPLATE_STALE');
      if (active().length >= PARAMS.maxActiveTemplates) return fail('TEMPLATE_LIMIT');
      if (titleTaken(template.title)) return fail('TITLE_TAKEN');
      Object.assign(template, { archived: false, archivedAt: null, updatedAt: at, revision: template.revision + 1 });
      return ok({ outcome: 'RESTORED', template: templateJson(template) });
    }
    if (template.archived) return fail('TEMPLATE_ARCHIVED');
    if (template.revision !== payload.revision) return fail('TEMPLATE_STALE');
    const { value } = draft;
    if (template.title === value.title && (template.description ?? null) === (value.description ?? null)
      && template.icon === value.icon && template.accent === value.accent) {
      return ok({ outcome: 'UNCHANGED', template: templateJson(template) });
    }
    if (titleTaken(value.title, template.id)) return fail('TITLE_TAKEN');
    Object.assign(template, {
      title: value.title, description: value.description ?? null, icon: value.icon, accent: value.accent, updatedAt: at,
      revision: template.revision + 1,
    });
    return ok({ outcome: 'UPDATED', template: templateJson(template) });
  }

  function award(payload = {}) {
    if (!isText(payload.templateId)) return fail('INVALID_INPUT:templateId');
    if (!isText(payload.athleteId)) return fail('INVALID_INPUT:athleteId');
    if (!isText(payload.requestId)) return fail('INVALID_INPUT:requestId');
    const note = validateNote(payload.note);
    if (!note.ok) return fail('INVALID_INPUT:note');
    const template = templates.get(payload.templateId);
    if (!template) return fail('TEMPLATE_NOT_FOUND');
    const same = awards.find((item) => item.requestId === payload.requestId);
    if (same) {
      if (same.templateId !== payload.templateId || same.athleteId !== payload.athleteId) return fail('INVALID_INPUT:requestId');
      return ok({ outcome: 'ALREADY_AWARDED', sameRequest: true, award: coachAwardJson(same) });
    }
    if (template.archived) return fail('TEMPLATE_ARCHIVED');
    const reason = ineligibleReason(payload.athleteId);
    if (reason) return fail(`RECIPIENT_NOT_ELIGIBLE:${reason}`);
    const at = now();
    const day = utcDay(at);
    const today = awards.find((item) => item.templateId === template.id && item.athleteId === payload.athleteId && item.awardDay === day);
    if (today) return ok({ outcome: 'ALREADY_AWARDED', sameRequest: false, award: coachAwardJson(today) });
    const record = {
      id: nextId('award'), templateId: template.id, athleteId: payload.athleteId, requestId: payload.requestId,
      title: template.title, description: template.description, icon: template.icon, accent: template.accent,
      note: note.value ?? null, awardedAt: at.toISOString(), awardDay: day, awardTimeZone: 'UTC',
    };
    awards.push(record);
    return ok({ outcome: 'AWARDED', sameRequest: false, award: coachAwardJson(record) });
  }

  /** Mismo contrato que client.rpc('genesis_coach_badges', { p_action, p_payload }). */
  function call(action, payload = {}) {
    if (action === 'MY_BADGES' || action === 'MARK_SEEN') return fail('ATHLETE_REQUIRED');
    if (!elite) return fail('ELITE_REQUIRED');
    switch (action) {
      case 'COACH_OVERVIEW': return overview();
      case 'COACH_RECIPIENTS': return recipients(payload || {});
      case 'COACH_AWARDS': return coachAwards(payload || {});
      case 'TEMPLATE_CREATE': return create(payload || {});
      case 'TEMPLATE_UPDATE':
      case 'TEMPLATE_ARCHIVE':
      case 'TEMPLATE_RESTORE': return change(action, payload || {});
      case 'AWARD': return award(payload || {});
      default: return fail('ACTION_INVALID');
    }
  }

  return Object.freeze({ call });
}
