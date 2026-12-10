// F7.4 de diciembre · Mediciones de accesibilidad compartidas por los arneses de navegador del laboratorio (cuestionario e
// insignias). Sin dependencias nuevas: Playwright (playwright-core, ya usado) y el protocolo de Chromium.
// - measureSurface: se ejecuta EN la página (autocontenida). Texto (contraste ≥ 4,5:1 o 3:1 si es grande, con la mezcla alfa de
//   los fondos de sus ancestros y la opacidad acumulada), indicadores no textuales de las opciones con entrada oculta (borde y
//   marca de lo elegido; marca vacía o borde de lo no elegido), borde o relleno de los campos de texto, objetivos táctiles,
//   desbordamiento horizontal, movimiento y el texto de interfaz sin el contenido de la persona.
// - tabWalk + focusStop: recorre la superficie con Tab y mide el anillo de foco de cada parada (estilo, grosor y contraste).
// - axNames: nombres accesibles calculados por Chromium (lo que recibe un lector de pantalla).
// Los colores calculados se normalizan (rgb, rgba y color(srgb …) de color-mix; el resto, con un lienzo de 1 px).

export const QUESTIONNAIRE_PROFILE = Object.freeze({
  choiceInputs: '.genesis-q__input',
  textFields: '.genesis-q__other input, .genesis-q__text',
  targets: '.genesis-q__pill-face, .genesis-q__chip-face, .genesis-q__card-face, .genesis-q__other input, .genesis-q__text, .genesis-q-button, .genesis-q-summary__edit, .genesis-q-summary__back',
  clipped: '.genesis-q, .genesis-q__card-face, .genesis-q__chip-face, .genesis-q__pill-face, .genesis-q-summary dd, .genesis-q__previous-text',
  motion: '.genesis-q__pill-face, .genesis-q__chip-face, .genesis-q__card-face',
  userContent: '.genesis-q__previous-text strong, dd, input, textarea, .sr-only',
});

export const BADGES_PROFILE = Object.freeze({
  choiceInputs: '.genesis-cb__choice-input',
  textFields: '.genesis-cb__field input:not([type="radio"]):not([type="checkbox"]), .genesis-cb__field textarea, .genesis-cb__field select',
  targets: 'button, a[href], summary, select, textarea, input:not([type="radio"]):not([type="checkbox"]), .genesis-cb__choice-face',
  clipped: '.genesis-cb__card, .genesis-cb__row, .genesis-cb__award, .genesis-cb__summary dd, .genesis-cb__choice-face, .genesis-cb__detail-title',
  motion: '.genesis-cb__chevron, .genesis-cb__award, .genesis-cb__choice-face, .genesis-ca__button, .genesis-ca__link',
  graphics: '.genesis-cb__choice--icon svg, .genesis-ca__icon-button svg',
  userContent: '.genesis-cb__summary dd, .genesis-cb__card h4, .genesis-cb__card .genesis-cb__text, .genesis-cb__row strong, .genesis-cb__quote, .genesis-cb__award-copy, .genesis-cb__detail-title, .genesis-cb__preview, input, textarea, select, .sr-only',
});

export function measureSurface({ selector, themeBg, profile }) {
  const root = document.querySelector(selector);
  if (!root) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1; canvas.height = 1;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const parse = (c) => {
    if (!c || c === 'transparent') return [0, 0, 0, 0];
    let m = c.match(/^rgba?\(([^)]+)\)$/);
    if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number.parseFloat); return [p[0], p[1], p[2], p[3] ?? 1]; }
    m = c.match(/^color\(srgb\s+([^)]+)\)$/);
    if (m) { const [rgb, a] = m[1].split('/'); const p = rgb.trim().split(/\s+/).map(Number.parseFloat); return [p[0] * 255, p[1] * 255, p[2] * 255, a === undefined ? 1 : Number.parseFloat(a)]; }
    g.clearRect(0, 0, 1, 1); g.fillStyle = '#010203'; g.fillStyle = c;
    if (g.fillStyle === '#010203') return null;
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const blend = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
  const lum = (rgb) => { const [r, gg, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * gg + 0.0722 * b; };
  const ratio = (a, b) => { const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x); return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100; };
  const behind = (el) => {
    const layers = [];
    let gradient = false;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const cs = getComputedStyle(node);
      if (cs.backgroundImage && cs.backgroundImage !== 'none' && !cs.backgroundImage.startsWith('url(')) gradient = true;
      const bg = parse(cs.backgroundColor);
      if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break; }
    }
    let base = parse(themeBg).slice(0, 3);
    for (const layer of layers.reverse()) base = blend(layer, base);
    return { rgb: base, gradient };
  };
  const fade = (el) => { let o = 1; for (let node = el; node && node.nodeType === 1; node = node.parentElement) o *= Number(getComputedStyle(node).opacity); return o; };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const exempt = (el) => Boolean(el.closest(':disabled, .is-disabled, [aria-disabled="true"]')) || Boolean(el.closest('label')?.querySelector('input:disabled'));
  const label = (el) => `${el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].slice(0, 2).join('.')}` : ''}`;
  const hex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

  const texts = [];
  const seen = new Set();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!n.nodeValue.trim() || !el || seen.has(el)) continue;
    seen.add(el);
    if (!visible(el) || el.closest('svg')) continue;
    const cs = getComputedStyle(el);
    const fg = parse(cs.color);
    if (!fg) { texts.push({ text: n.nodeValue.trim().slice(0, 40), where: label(el), ratio: 0, need: 4.5, unparsed: cs.color }); continue; }
    const bg = behind(el);
    const shown = blend([fg[0], fg[1], fg[2], fg[3] * fade(el)], bg.rgb);
    const size = Number.parseFloat(cs.fontSize);
    const weight = Number(cs.fontWeight) || 400;
    texts.push({ text: n.nodeValue.trim().slice(0, 40), where: label(el), ratio: ratio(shown, bg.rgb), need: size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5,
      exempt: exempt(el), gradient: bg.gradient, fg: hex(shown), bg: hex(bg.rgb), size, weight });
  }
  for (const el of root.querySelectorAll('input[type="text"], input[type="number"], input:not([type]), textarea')) {
    if (!visible(el) || (!el.value && !el.placeholder)) continue;
    const bg = behind(el);
    const cs = el.value ? getComputedStyle(el) : getComputedStyle(el, '::placeholder');
    const fg = parse(cs.color);
    const shown = blend([fg[0], fg[1], fg[2], fg[3] * fade(el)], bg.rgb);
    texts.push({ text: (el.value || el.placeholder).slice(0, 40), where: `${label(el)}${el.value ? '' : '::placeholder'}`, ratio: ratio(shown, bg.rgb), need: 4.5,
      exempt: el.disabled, gradient: bg.gradient, fg: hex(shown), bg: hex(bg.rgb) });
  }

  const state = [];
  const boundary = [];
  for (const input of root.querySelectorAll(profile.choiceInputs)) {
    const face = input.nextElementSibling;
    if (!face || !visible(face) || input.disabled) continue;
    const outside = behind(face.parentElement).rgb;
    const own = behind(face).rgb;
    const border = parse(getComputedStyle(face).borderTopColor);
    const mark = face.querySelector('.genesis-q__mark');
    const markShown = mark && getComputedStyle(mark).display !== 'none';
    const kind = [...face.classList].find((c) => c.endsWith('-face'))?.replace(/^genesis-(q|cb)__/, '') ?? 'face';
    const text = (face.textContent.trim() || input.getAttribute('aria-label') || '').slice(0, 24);
    if (input.checked) {
      state.push({ kind, what: 'borde', text, ratio: ratio(blend(border, outside), outside) });
      if (markShown) {
        const after = getComputedStyle(mark, '::after');
        const color = parse(mark.classList.contains('genesis-q__mark--check') ? after.borderRightColor : after.backgroundColor);
        state.push({ kind, what: 'marca', text, ratio: color ? ratio(blend(color, own), own) : 0 });
      }
    } else {
      const ring = markShown ? parse(getComputedStyle(mark).borderTopColor) : null;
      boundary.push(ring ? { kind, what: 'marca vacía', text, ratio: ratio(blend(ring, own), own), required: false }
        : { kind, what: 'borde', text, ratio: ratio(blend(border, outside), outside), required: false });
    }
  }
  for (const el of root.querySelectorAll(profile.textFields)) {
    if (!visible(el) || el.disabled) continue;
    const outside = behind(el.parentElement).rgb;
    const viaBorder = ratio(blend(parse(getComputedStyle(el).borderTopColor), outside), outside);
    const viaFill = ratio(behind(el).rgb, outside);
    boundary.push({ kind: 'campo', what: 'borde', text: (el.closest('label, fieldset, .genesis-cb__field')?.textContent ?? '').trim().slice(0, 24), ratio: Math.max(viaBorder, viaFill), required: true });
  }

  // Iconos que identifican un control sin texto (opción de icono, botón de cerrar): ≥ 3:1 frente a su fondo (WCAG 1.4.11).
  const graphics = [];
  for (const svg of profile.graphics ? root.querySelectorAll(profile.graphics) : []) {
    if (!visible(svg)) continue;
    const cs = getComputedStyle(svg);
    const color = parse(cs.stroke && cs.stroke !== 'none' ? cs.stroke : cs.color) ?? parse(cs.color);
    const bg = behind(svg.parentElement).rgb;
    const named = svg.closest('label, button');
    graphics.push({ where: label(svg.parentElement), text: (named?.getAttribute('aria-label') || named?.querySelector('[aria-label]')?.getAttribute('aria-label') || named?.getAttribute('title') || '').slice(0, 24),
      ratio: ratio(blend([color[0], color[1], color[2], color[3] * fade(svg)], bg), bg), exempt: exempt(svg) });
  }
  const targets = [...root.querySelectorAll(profile.targets)].filter(visible)
    .filter((el) => !(el.matches('input, textarea, select') && getComputedStyle(el).opacity === '0'))
    .map((el) => { const r = el.getBoundingClientRect(); return { where: label(el), text: (el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 24), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; });
  const vw = document.documentElement.clientWidth;
  const outsideViewport = [...root.querySelectorAll('*')].filter((el) => visible(el) && !el.matches(profile.choiceInputs))
    .filter((el) => { const r = el.getBoundingClientRect(); return r.right > vw + 1 || r.left < -1; }).slice(0, 5).map(label);
  const clipped = [...root.querySelectorAll(profile.clipped)].filter((el) => visible(el) && el.scrollWidth > el.clientWidth + 1).slice(0, 5).map(label);
  const seconds = (value) => value.split(',').map((x) => Number.parseFloat(x) * (x.trim().endsWith('ms') ? 0.001 : 1));
  const transitions = [...root.querySelectorAll(profile.motion)].flatMap((el) => seconds(getComputedStyle(el).transitionDuration));
  const animations = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target && root.contains(a.effect.target)
    && Number(a.effect.getComputedTiming?.().duration ?? 0) > 1).length;
  const clone = root.cloneNode(true);
  for (const node of clone.querySelectorAll(profile.userContent)) node.remove();
  return {
    texts, state, boundary, targets, graphics,
    overflow: { page: document.scrollingElement.scrollWidth > vw + 1, outsideViewport, clipped },
    motion: { maxTransition: transitions.length ? Math.max(...transitions) : 0, animations },
    uiText: clone.textContent.replace(/\s+/g, ' ').trim(),
    lang: document.documentElement.lang,
    theme: document.querySelector('[data-theme-id]')?.getAttribute('data-theme-id') ?? '',
  };
}

export function focusStop({ selector, themeBg, profile }) {
  const root = document.querySelector(selector);
  const el = document.activeElement;
  if (!root || !el || !root.contains(el)) return { inside: false, tag: el?.tagName ?? '' };
  const parse = (c) => {
    let m = c.match(/^rgba?\(([^)]+)\)$/);
    if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number.parseFloat); return [p[0], p[1], p[2], p[3] ?? 1]; }
    m = c.match(/^color\(srgb\s+([^)]+)\)$/);
    if (m) { const [rgb, a] = m[1].split('/'); const p = rgb.trim().split(/\s+/).map(Number.parseFloat); return [p[0] * 255, p[1] * 255, p[2] * 255, a === undefined ? 1 : Number.parseFloat(a)]; }
    m = c.match(/^#([0-9a-f]{6})$/i);
    if (m) return [0, 2, 4].map((i) => Number.parseInt(m[1].slice(i, i + 2), 16)).concat(1);
    return [0, 0, 0, 0];
  };
  const blend = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
  const lum = (rgb) => { const [r, gg, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * gg + 0.0722 * b; };
  const ratio = (a, b) => { const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x); return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100; };
  const behind = (node0) => {
    const layers = [];
    for (let node = node0; node && node.nodeType === 1; node = node.parentElement) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break; }
    }
    let base = parse(themeBg).slice(0, 3);
    for (const layer of layers.reverse()) base = blend(layer, base);
    return base;
  };
  const hidden = el.matches(profile.choiceInputs);
  const indicator = hidden ? el.nextElementSibling : el;
  const cs = getComputedStyle(indicator);
  const width = Number.parseFloat(cs.outlineWidth) || 0;
  const shown = cs.outlineStyle !== 'none' && width >= 2;
  const outside = behind(indicator.parentElement);
  const color = parse(cs.outlineColor);
  const hex = (rgb) => `#${rgb.slice(0, 3).map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
  return {
    inside: true, tag: el.tagName, type: el.getAttribute('type') ?? '', value: String(el.value ?? '').slice(0, 16),
    text: (indicator.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24), review: el.hasAttribute('data-q-review'),
    cls: String(indicator.className || '').slice(0, 60), style: cs.outlineStyle, color: hex(color), against: hex(outside),
    shown, width, ratio: shown ? ratio(blend(color, outside), outside) : 0,
    ...(shown && ratio(blend(color, outside), outside) >= 3 ? {} : { debug: focusDebug(indicator) }),
  };
  // Diagnóstico de una parada que falla: variables del acento resueltas en el indicador y reglas de outline que coinciden.
  function focusDebug(node) {
    const vars = Object.fromEntries(['--genesis-accent', '--genesis-accent-text', '--genesis-accent-ink'].map((name) => [name, getComputedStyle(node).getPropertyValue(name).trim()]));
    const rules = [];
    const visit = (list) => { for (const r of list) {
      if (r.cssRules && !r.selectorText) { visit(r.cssRules); continue; }
      if (!r.selectorText || !/outline/.test(r.cssText)) continue;
      let ok = false; try { ok = node.matches(r.selectorText); } catch { ok = false; }
      if (ok) rules.push(r.cssText.slice(0, 160));
    } };
    for (const sheet of document.styleSheets) { try { visit(sheet.cssRules); } catch { rules.push('(hoja sin acceso)'); } }
    return { vars, inline: node.getAttribute('style') ?? '', rules };
  }
}

/** Recorre la superficie con Tab desde su primer control (Tab y Mayús+Tab para que el foco sea «de teclado»). */
export async function tabWalk(page, selector, themeBg, profile, max = 160) {
  const first = page.locator(`${selector} :is(input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], summary)`).first();
  await first.focus();
  // Mayús+Tab sale por delante de la superficie y Tab vuelve a entrar en su primera parada real (en un grupo de radios con una
  // opción marcada, la parada es la marcada), ya con foco de teclado.
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const stops = [];
  let exit = '';
  for (let i = 0; i < max; i += 1) {
    // Dos fotogramas: con «reducir movimiento» la regla global deja transiciones de 0,01 ms en todo, y leer el estilo en el mismo
    // instante del Tab daría el valor de partida (sin anillo), no el que se ve.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const stop = await page.evaluate(focusStop, { selector, themeBg, profile });
    if (!stop.inside) { exit = stop.tag; break; }
    stops.push(stop);
    await page.keyboard.press('Tab');
  }
  return { stops, exit, trapped: stops.length >= max };
}

/**
 * Nombres accesibles calculados por Chromium dentro de la superficie. De cada grupo sin nombre se anota además la etiqueta
 * HTML y, si es un <details>, el texto de su <summary> (ver unnamedControls).
 */
export async function axNames(page, selector) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { result } = await cdp.send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` });
    if (!result?.objectId) return null;
    await cdp.send('DOM.getDocument', { depth: 0 });
    const out = [];
    for (const role of ['radio', 'checkbox', 'textbox', 'spinbutton', 'button', 'link', 'group', 'combobox', 'dialog']) {
      const { nodes } = await cdp.send('Accessibility.queryAXTree', { objectId: result.objectId, role });
      for (const node of nodes) {
        if (node.ignored) continue;
        const entry = { role, name: String(node.name?.value ?? '').trim() };
        if (role === 'group' && !entry.name && node.backendDOMNodeId) {
          const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: node.backendDOMNodeId });
          const { result: info } = await cdp.send('Runtime.callFunctionOn', {
            objectId: object.objectId, returnByValue: true,
            functionDeclaration: 'function () { const s = this.tagName === "DETAILS" ? this.querySelector(":scope > summary") : null; '
              + 'return { tag: this.tagName, summary: (s ? s.textContent : "").replace(/\\s+/g, " ").trim() }; }',
          });
          Object.assign(entry, info?.value ?? {});
        }
        out.push(entry);
      }
    }
    return out;
  } finally {
    await cdp.detach().catch(() => {});
  }
}

/**
 * Controles y grupos sin nombre accesible, sobre varias combinaciones. Un <details> sin etiqueta no cuenta si su <summary>
 * tiene texto: el rol group no exige nombre y el resumen ya nombra el control desplegable (etiquetarlo lo leería dos veces).
 */
export function unnamedControls(entries) {
  return entries.flatMap(([key, d]) => (d.names || [])
    .filter((n) => !n.name && !(n.role === 'group' && n.tag === 'DETAILS' && n.summary))
    .map((n) => `${n.role}${n.tag ? ` <${n.tag.toLowerCase()}>` : ''} (${key})`));
}

/** Grupos <details> sin etiqueta aceptados por unnamedControls, para informarlos aparte. */
export function disclosureGroups(entries) {
  return [...new Set(entries.flatMap(([, d]) => (d.names || []).filter((n) => n.role === 'group' && !n.name && n.tag === 'DETAILS' && n.summary)
    .map((n) => n.summary)))];
}
