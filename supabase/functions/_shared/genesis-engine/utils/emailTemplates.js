// GENESIS OS — F8 (diciembre) · Plantillas de correo: HTML + texto, ES/EN. Fuente única para la vista previa del Centro de
// mando (navegador) y para el procesador genesis-email-dispatch (copia idéntica del motor, Deno). Sin dependencias externas,
// sin red y sin estado.
//
// Reglas:
//   - Todo texto variable se escapa. El contenido de campaña es TEXTO (sin HTML del autor); los saltos de línea se respetan.
//   - Solo enlaces HTTPS validados al guardar (servidor) y otra vez al componer (aquí). Excepción: en SIMULACIÓN, los enlaces
//     del sistema (aplicación, baja) pueden ser http://localhost o http://127.0.0.1 para el laboratorio local.
//   - Sin imágenes remotas, píxeles ni parámetros de seguimiento; sin scripts ni formularios.
//   - Colores del preajuste de la marca (themePresets) ajustados a contraste AA sobre blanco (themeTokens.legibleOn).
//   - Ningún dato de Women's Performance, fotos, historial clínico ni notas: solo nombre de pila, marca y lo que dice cada
//     plantilla. Sin promesas físicas ni prescripciones.
//   - Lo no operativo lleva List-Unsubscribe + List-Unsubscribe-Post (RFC 8058) y un enlace visible de baja.
import { themePreset } from './themePresets.js';
import { legibleOn } from './themeTokens.js';
import { normalizeInstagramHandle } from './instagramHandle.js';

export const EMAIL_RENDERER_VERSION = 'f8-email-render-1';
export const EMAIL_TEMPLATES = Object.freeze(['COACH_WELCOME', 'PROGRAM_ACTIVATED', 'INACTIVITY_72H', 'MILESTONE_S4',
  'MILESTONE_S8', 'MILESTONE_S10', 'BADGE_AWARDED', 'CAMPAIGN']);
export const EMAIL_PURPOSES = Object.freeze(['OPERATIONAL', 'COACH_FOLLOW_UP', 'COACH_OFFERS', 'ARTICLES_OFFERS']);
export const CAMPAIGN_FIELDS = Object.freeze(['subject', 'preheader', 'body', 'cta_label', 'cta_url']);
export const CAMPAIGN_LIMITS = Object.freeze({ subject: 120, preheader: 140, body: 5000, cta_label: 40, cta_url: 500 });

// Mismo patrón que private.genesis_email_content_error (servidor): host ASCII con al menos un punto, puerto opcional, ruta sin
// espacios, controles, comillas, «<», «>», «`» ni «\». Sin usuario ni contraseña (no admite «@» antes del host).
// Los caracteres de control en estas expresiones son intencionados: son lo que se rechaza.
// eslint-disable-next-line no-control-regex
const HTTPS_URL_RE = /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+(?::[0-9]{1,5})?(?:\/[^\s\x00-\x1f\x7f<>"'`\\]*)?$/;
// eslint-disable-next-line no-control-regex
const LOOPBACK_URL_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?(?:\/[^\s\x00-\x1f\x7f<>"'`\\]*)?$/;
// eslint-disable-next-line no-control-regex
const CNTRL = /[\x00-\x1f\x7f]/;
// eslint-disable-next-line no-control-regex
const CNTRL_EXCEPT_NEWLINE = /[\x00-\x09\x0b-\x1f\x7f]/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const codePoints = (value) => [...value].length;

export class EmailRenderError extends Error {
  constructor(code) {
    super(code);
    this.name = 'EmailRenderError';
    this.code = code;
  }
}

/** ¿Enlace HTTPS aceptable? (mismo criterio que el servidor). */
export function isHttpsUrl(value) {
  return typeof value === 'string' && codePoints(value) <= CAMPAIGN_LIMITS.cta_url && HTTPS_URL_RE.test(value);
}

function isSystemUrl(value, allowLoopback) {
  return isHttpsUrl(value) || (allowLoopback === true && typeof value === 'string' && LOOPBACK_URL_RE.test(value));
}

/**
 * Error del contenido de una campaña o null. `complete` exige lo necesario para programar. Devuelve el mismo campo que el
 * servidor (p. ej. «es.cta_url»), salvo que aquí algunas comprobaciones son algo más estrictas (espacios Unicode y emojis
 * contados como un carácter): lo que pasa aquí, pasa en el servidor.
 */
export function campaignContentError(content, { complete = false } = {}) {
  if (content === null || typeof content !== 'object' || Array.isArray(content)) return 'content';
  if (Object.keys(content).some((key) => key !== 'es' && key !== 'en')) return 'locale';
  let filled = 0;
  for (const locale of ['es', 'en']) {
    const c = content[locale];
    if (c === undefined || c === null) continue;
    if (typeof c !== 'object' || Array.isArray(c)) return locale;
    if (Object.keys(c).some((key) => !CAMPAIGN_FIELDS.includes(key))) return `${locale}.field`;
    for (const field of CAMPAIGN_FIELDS) {
      if (c[field] !== undefined && c[field] !== null && typeof c[field] !== 'string') return `${locale}.${field}`;
    }
    const subject = c.subject ?? '';
    if (subject !== subject.trim() || codePoints(subject) > CAMPAIGN_LIMITS.subject || CNTRL.test(subject) || (complete && !subject)) {
      return `${locale}.subject`;
    }
    const preheader = c.preheader ?? '';
    if (preheader !== preheader.trim() || codePoints(preheader) > CAMPAIGN_LIMITS.preheader || CNTRL.test(preheader)) {
      return `${locale}.preheader`;
    }
    const body = c.body ?? '';
    if (codePoints(body) > CAMPAIGN_LIMITS.body || CNTRL_EXCEPT_NEWLINE.test(body) || (complete && !body.trim())) return `${locale}.body`;
    const label = c.cta_label ?? '';
    const url = c.cta_url ?? '';
    if (label !== label.trim() || codePoints(label) > CAMPAIGN_LIMITS.cta_label || CNTRL.test(label)) return `${locale}.cta_label`;
    if (url !== '' && !isHttpsUrl(url)) return `${locale}.cta_url`;
    if ((label === '') !== (url === '') && (complete || url !== '')) return `${locale}.cta`;
    if (subject || body) filled += 1;
  }
  if (complete && filled === 0) return 'empty';
  return null;
}

/** Contenido de campaña limpio para guardar: idiomas vacíos fuera (el servidor exigiría completarlos al programar). */
export function normalizeCampaignContent(content) {
  const out = {};
  for (const locale of ['es', 'en']) {
    const c = content?.[locale];
    if (!c || typeof c !== 'object') continue;
    const fields = {};
    for (const field of CAMPAIGN_FIELDS) {
      const value = typeof c[field] === 'string' ? (field === 'body' ? c[field].replace(/\r\n?/g, '\n') : c[field].trim()) : '';
      if (value) fields[field] = value;
    }
    if (Object.keys(fields).length) out[locale] = fields;
  }
  return out;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

// Texto de una línea sin controles (nombres, títulos): lo que el servidor ya sanea, se vuelve a limpiar aquí.
function cleanLine(value, max) {
  // eslint-disable-next-line no-control-regex
  const text = String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
}

const WEEKS = Object.freeze({ MILESTONE_S4: 4, MILESTONE_S8: 8, MILESTONE_S10: 10 });

const COPY = Object.freeze({
  es: {
    greeting: (name) => (name ? `Hola, ${name}:` : 'Hola:'),
    via: (brand) => `${brand} vía Genesis`,
    sentBy: (brand) => `Enviado por ${brand} a través de Genesis.`,
    sentByPlatform: 'Enviado por Genesis.',
    operational: 'Es un aviso operativo sobre tu cuenta de Genesis.',
    why: {
      COACH_FOLLOW_UP: (brand) => `Lo recibes porque aceptaste los recordatorios y mensajes de seguimiento de ${brand}.`,
      COACH_OFFERS: (brand) => `Lo recibes porque aceptaste las novedades y ofertas de ${brand}.`,
      ARTICLES_OFFERS: () => 'Lo recibes porque aceptaste los contenidos, novedades y promociones de Genesis.',
    },
    unsubscribe: 'Darte de baja',
    preferences: 'Preferencias de correo',
    instagram: 'Instagram',
    templates: {
      COACH_WELCOME: () => ({
        subject: 'Tu cuenta de coach en Genesis está activa',
        preheader: 'Ya puedes entrar y preparar tu espacio de trabajo.',
        paragraphs: ['Tu cuenta de coach ya está aprobada. Desde tu panel puedes completar tu perfil, invitar a tus atletas y preparar sus programas.'],
        cta: 'Entrar en Genesis',
      }),
      PROGRAM_ACTIVATED: ({ brand }) => ({
        subject: `Tu programa con ${brand} ya está activo`,
        preheader: 'Entra para ver tu plan y empezar a registrar.',
        paragraphs: [`${brand} activó tu programa en Genesis.`,
          'Entra cuando quieras para ver tu plan y registrar tus sesiones; tu coach verá tu avance.'],
        cta: 'Ver mi programa',
      }),
      INACTIVITY_72H: ({ brand }) => ({
        subject: `${brand}: ¿cómo vas?`,
        preheader: 'Hace unos días que no hay registros nuevos en tu programa.',
        paragraphs: ['Hace unos días que no vemos registros nuevos en tu programa.',
          'Cuando puedas, entra y anota cómo vas. Si necesitas ajustar algo, cuéntaselo a tu coach.'],
        cta: 'Registrar en Genesis',
      }),
      MILESTONE: ({ brand, weeks }) => ({
        subject: `${brand}: ${weeks} semanas de programa`,
        preheader: 'Un buen momento para repasar tu avance.',
        paragraphs: [`Hoy se cumplen ${weeks} semanas desde que empezó tu programa.`,
          'Es un buen momento para repasar tu avance en Genesis y comentarlo con tu coach.'],
        cta: 'Ver mi avance',
      }),
      BADGE_AWARDED: ({ brand, badge }) => ({
        subject: `${brand} te otorgó una insignia`,
        preheader: `«${badge}» ya está en tu perfil.`,
        paragraphs: [`${brand} te otorgó la insignia «${badge}».`, 'Puedes verla en tu perfil de Genesis.'],
        cta: 'Ver mi insignia',
      }),
    },
  },
  en: {
    greeting: (name) => (name ? `Hi ${name},` : 'Hi,'),
    via: (brand) => `${brand} via Genesis`,
    sentBy: (brand) => `Sent by ${brand} through Genesis.`,
    sentByPlatform: 'Sent by Genesis.',
    operational: 'This is an operational notice about your Genesis account.',
    why: {
      COACH_FOLLOW_UP: (brand) => `You get this because you accepted follow-up reminders and messages from ${brand}.`,
      COACH_OFFERS: (brand) => `You get this because you accepted news and offers from ${brand}.`,
      ARTICLES_OFFERS: () => 'You get this because you accepted Genesis content, news and promotions.',
    },
    unsubscribe: 'Unsubscribe',
    preferences: 'Email preferences',
    instagram: 'Instagram',
    templates: {
      COACH_WELCOME: () => ({
        subject: 'Your Genesis coach account is active',
        preheader: 'You can now sign in and set up your workspace.',
        paragraphs: ['Your coach account has been approved. From your dashboard you can complete your profile, invite your athletes and prepare their programs.'],
        cta: 'Open Genesis',
      }),
      PROGRAM_ACTIVATED: ({ brand }) => ({
        subject: `Your program with ${brand} is now active`,
        preheader: 'Sign in to see your plan and start logging.',
        paragraphs: [`${brand} activated your program in Genesis.`,
          'Sign in whenever you like to see your plan and log your sessions; your coach will see your progress.'],
        cta: 'View my program',
      }),
      INACTIVITY_72H: ({ brand }) => ({
        subject: `${brand}: how are things going?`,
        preheader: 'There have been no new logs in your program for a few days.',
        paragraphs: ['There have been no new logs in your program for a few days.',
          'When you can, sign in and note how things are going. If something needs adjusting, tell your coach.'],
        cta: 'Log in Genesis',
      }),
      MILESTONE: ({ brand, weeks }) => ({
        subject: `${brand}: ${weeks} weeks into your program`,
        preheader: 'A good moment to review your progress.',
        paragraphs: [`Today marks ${weeks} weeks since your program started.`,
          'It is a good moment to review your progress in Genesis and talk it over with your coach.'],
        cta: 'View my progress',
      }),
      BADGE_AWARDED: ({ brand, badge }) => ({
        subject: `${brand} awarded you a badge`,
        preheader: `“${badge}” is now on your profile.`,
        paragraphs: [`${brand} awarded you the “${badge}” badge.`, 'You can see it on your Genesis profile.'],
        cta: 'View my badge',
      }),
    },
  },
});

/** Colores del correo a partir del preajuste de la marca, con contraste AA sobre blanco (texto y botón con texto blanco). */
export function emailPalette(themeId) {
  const preset = themePreset(themeId);
  const accent = legibleOn(preset.brandColor, ['#ffffff']);
  return Object.freeze({ accent, button: accent, buttonText: '#ffffff', page: '#f4f4f5', card: '#ffffff', text: '#1f2937',
    heading: '#111827', muted: '#4b5563', rule: '#e5e7eb' });
}

/**
 * Enlaces del sistema para un envío. `appOrigin`: origen de la aplicación (https; http de bucle local solo en simulación).
 * `functionsUrl`: base pública de las funciones Edge (…/functions/v1). `token`: token de baja (43) o null en lo operativo.
 * El token viaja en el FRAGMENTO de la página de baja (nunca llega a un servidor) y en la consulta de la URL de un clic
 * (RFC 8058 exige que esa URL identifique la baja).
 */
export function emailLinks({ appOrigin, functionsUrl, token, audience, allowLoopback = false }) {
  const origin = String(appOrigin || '').replace(/\/+$/, '');
  const functions = String(functionsUrl || '').replace(/\/+$/, '');
  if (!isSystemUrl(`${origin}/`, allowLoopback) || /[?#]/.test(origin)) throw new EmailRenderError('EMAIL_APP_ORIGIN_INVALID');
  const links = {
    app: `${origin}/`,
    preferences: `${origin}${audience === 'COACH' ? '/coach/settings' : '/client'}`,
    unsubscribePage: null,
    oneClick: null,
  };
  if (token !== null && token !== undefined) {
    if (!TOKEN_RE.test(token)) throw new EmailRenderError('EMAIL_TOKEN_INVALID');
    if (!isSystemUrl(`${functions}/genesis-email-unsubscribe`, allowLoopback) || /[?#]/.test(functions)) {
      throw new EmailRenderError('EMAIL_FUNCTIONS_URL_INVALID');
    }
    links.unsubscribePage = `${origin}/correo/baja#t=${token}`;
    links.oneClick = `${functions}/genesis-email-unsubscribe?t=${token}`;
  }
  return links;
}

function templateCopy(template, locale, { brand, vars, content }) {
  const copy = COPY[locale];
  if (template === 'CAMPAIGN') {
    if (campaignContentError({ [locale]: content }, { complete: true })) throw new EmailRenderError('EMAIL_CONTENT_INVALID');
    const body = String(content.body).replace(/\r\n?/g, '\n').trim();
    return {
      subject: content.subject,
      preheader: content.preheader || '',
      paragraphs: body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
      cta: content.cta_label || null,
      ctaUrl: content.cta_url || null,
      greeting: false,
    };
  }
  if (template === 'BADGE_AWARDED') {
    const badge = cleanLine(vars?.badge_title, 80);
    if (!badge) throw new EmailRenderError('EMAIL_VARS_INVALID');
    return { ...copy.templates.BADGE_AWARDED({ brand, badge }), greeting: true };
  }
  if (WEEKS[template]) return { ...copy.templates.MILESTONE({ brand, weeks: WEEKS[template] }), greeting: true };
  if (copy.templates[template]) return { ...copy.templates[template]({ brand }), greeting: true };
  throw new EmailRenderError('EMAIL_TEMPLATE_UNKNOWN');
}

// Párrafo de texto con saltos de línea simples respetados.
const htmlParagraph = (text, style) => `<p style="${style}">${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;

/**
 * Compone un correo. Entrada (todo validado aquí otra vez):
 *   template, purpose, locale ('es'|'en'), brand {kind, name, themeId, instagram}, vars {first_name, badge_title},
 *   content (solo CAMPAIGN: {subject, preheader, body, cta_label, cta_url}), links (de emailLinks).
 * Salida: { subject, preheader, html, text, headers, fromName, rendererVersion }. Lanza EmailRenderError con un código.
 */
export function renderEmail({ template, purpose, locale, brand, vars = {}, content = null, links }) {
  if (!EMAIL_TEMPLATES.includes(template)) throw new EmailRenderError('EMAIL_TEMPLATE_UNKNOWN');
  if (!EMAIL_PURPOSES.includes(purpose)) throw new EmailRenderError('EMAIL_PURPOSE_INVALID');
  const lang = locale === 'en' ? 'en' : 'es';
  const copy = COPY[lang];
  const coachBrand = brand?.kind === 'COACH';
  const brandName = cleanLine(coachBrand ? brand?.name : 'Genesis', 60) || (coachBrand ? 'Coach' : 'Genesis');
  // Coherencia propósito ↔ remitente ↔ plantilla (lo decide el servidor; aquí se comprueba otra vez).
  const operational = purpose === 'OPERATIONAL';
  if (operational !== (template === 'COACH_WELCOME') || (operational && coachBrand)
      || (purpose === 'ARTICLES_OFFERS' && (coachBrand || template !== 'CAMPAIGN'))
      || (purpose === 'COACH_OFFERS' && (!coachBrand || template !== 'CAMPAIGN'))
      || (purpose === 'COACH_FOLLOW_UP' && (!coachBrand || template === 'CAMPAIGN'))) {
    throw new EmailRenderError('EMAIL_PURPOSE_MISMATCH');
  }
  if (!links || !links.app || !links.preferences) throw new EmailRenderError('EMAIL_LINKS_MISSING');
  if (!operational && (!links.unsubscribePage || !links.oneClick)) throw new EmailRenderError('EMAIL_UNSUBSCRIBE_MISSING');

  const t = templateCopy(template, lang, { brand: brandName, vars, content });
  const ctaUrl = template === 'CAMPAIGN' ? t.ctaUrl : links.app;
  if (t.cta && !ctaUrl) throw new EmailRenderError('EMAIL_CONTENT_INVALID');
  const firstName = cleanLine(vars?.first_name, 40);
  const paragraphs = [...(t.greeting ? [copy.greeting(firstName)] : []), ...t.paragraphs];
  const subject = cleanLine(t.subject, 160);
  const preheader = cleanLine(t.preheader, 160);
  const why = operational ? copy.operational : copy.why[purpose](brandName);
  const sentBy = coachBrand ? copy.sentBy(brandName) : copy.sentByPlatform;
  const ig = coachBrand ? normalizeInstagramHandle(brand?.instagram ?? null) : { ok: false };
  const instagram = ig.ok && ig.value ? { handle: ig.value, url: `https://instagram.com/${encodeURIComponent(ig.value)}` } : null;
  const palette = emailPalette(brand?.themeId);
  const font = 'font-family:Arial,Helvetica,sans-serif;';
  const link = (href, label) => `<a href="${escapeHtml(href)}" style="color:${palette.accent};text-decoration:underline;">${escapeHtml(label)}</a>`;

  const footerLinks = [
    ...(operational ? [] : [link(links.unsubscribePage, copy.unsubscribe)]),
    link(links.preferences, copy.preferences),
    ...(instagram ? [`${escapeHtml(copy.instagram)}: ${link(instagram.url, `@${instagram.handle}`)}`] : []),
  ].join(' &middot; ');

  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${palette.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${palette.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:${palette.card};border-radius:12px;border-top:6px solid ${palette.accent};">
<tr><td style="padding:28px 28px 8px;${font}">
<p style="margin:0;font-size:13px;font-weight:bold;letter-spacing:0.04em;text-transform:uppercase;color:${palette.accent};">${escapeHtml(brandName)}</p>
<h1 style="margin:12px 0 0;font-size:22px;line-height:1.3;color:${palette.heading};${font}">${escapeHtml(subject)}</h1>
</td></tr>
<tr><td style="padding:12px 28px 4px;${font}font-size:16px;line-height:1.6;color:${palette.text};">
${paragraphs.map((p) => htmlParagraph(p, `margin:0 0 16px;${font}font-size:16px;line-height:1.6;color:${palette.text};`)).join('\n')}
</td></tr>
${t.cta ? `<tr><td style="padding:4px 28px 24px;${font}"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:${palette.button};color:${palette.buttonText};text-decoration:none;font-weight:bold;font-size:16px;padding:12px 20px;border-radius:8px;${font}">${escapeHtml(t.cta)}</a></td></tr>` : ''}
<tr><td style="padding:16px 28px 28px;border-top:1px solid ${palette.rule};${font}font-size:12px;line-height:1.5;color:${palette.muted};">
<p style="margin:0 0 8px;">${escapeHtml(why)} ${escapeHtml(sentBy)}</p>
<p style="margin:0;">${footerLinks}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;

  const text = [
    brandName,
    '',
    subject,
    '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...(t.cta ? [`${t.cta}: ${ctaUrl}`, ''] : []),
    '—',
    `${why} ${sentBy}`,
    ...(operational ? [] : [`${copy.unsubscribe}: ${links.unsubscribePage}`]),
    `${copy.preferences}: ${links.preferences}`,
    ...(instagram ? [`${copy.instagram}: @${instagram.handle} (${instagram.url})`] : []),
    '',
  ].join('\n');

  const headers = operational ? {} : {
    'List-Unsubscribe': `<${links.oneClick}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
  return {
    subject,
    preheader,
    html,
    text,
    headers,
    fromName: coachBrand ? copy.via(brandName) : 'Genesis',
    rendererVersion: EMAIL_RENDERER_VERSION,
  };
}
