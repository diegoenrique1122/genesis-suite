// F7.1 · Tokens semánticos del tema (marca blanca): superficies, texto, bordes, avisos y acentos derivados de la configuración
// vigente (preajuste del Super Admin o del coach Élite). No añade campos persistentes ni selectores nuevos: solo calcula, para
// cada preajuste, colores que cumplen WCAG AA (≥ 4,5:1 para texto normal) sobre su fondo y su tarjeta reales.

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function parseHex(value) {
  const match = HEX_RE.exec(String(value || '').trim());
  if (!match) return null;
  const hex = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

export const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

export function relativeLuminance(color) {
  const rgb = Array.isArray(color) ? color : parseHex(color);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Mezcla lineal en sRGB: `amount` = proporción de `b` (0 → a, 1 → b). */
export function mixHex(a, b, amount) {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return a;
  return toHex(ca.map((v, i) => v * (1 - amount) + cb[i] * amount));
}

export const INK_DARK = '#080a0b';
export const INK_LIGHT = '#ffffff';

/** Tinta legible sobre un color de fondo (la de mayor contraste entre casi negro y blanco). */
export function inkFor(background) {
  return (contrastRatio(INK_LIGHT, background) ?? 0) > (contrastRatio(INK_DARK, background) ?? 0) ? INK_LIGHT : INK_DARK;
}

/**
 * Ajusta `foreground` hacia negro o blanco (lo que más contraste dé con el fondo más exigente) en pasos del 4 % hasta llegar al
 * mínimo sobre TODOS los fondos. Si ya cumple, lo devuelve tal cual.
 */
export function legibleOn(foreground, backgrounds, min = 4.5) {
  const list = backgrounds.filter((bg) => parseHex(bg));
  const worst = (color) => Math.min(...list.map((bg) => contrastRatio(color, bg)));
  if (!parseHex(foreground) || !list.length || worst(foreground) >= min) return foreground;
  const darkBackgrounds = list.every((bg) => relativeLuminance(bg) < 0.4);
  const target = darkBackgrounds ? INK_LIGHT : INK_DARK;
  for (let step = 1; step <= 25; step += 1) {
    const candidate = mixHex(foreground, target, step * 0.04);
    if (worst(candidate) >= min) return candidate;
  }
  return target;
}

// Tonos base de los avisos (los mismos de la paleta ámbar/esmeralda/rosa/azul que ya usa la interfaz).
export const TONE_BASE = Object.freeze({ warning: '#fcd34d', success: '#6ee7b7', danger: '#fda4af', info: '#93c5fd' });
const TONE_BASE_LIGHT = Object.freeze({ warning: '#b45309', success: '#047857', danger: '#be123c', info: '#1d4ed8' });

/**
 * Variables CSS semánticas para un tema `{ brandColor, bgColor, cardColor, borderColor, textColor }`. Cada color de texto se
 * comprueba contra el fondo, la tarjeta y la tarjeta teñida con el propio tono (15 %, como los avisos) o con el acento (12 y
 * 16 %: elementos activos de la navegación, del selector de vista y de la paleta).
 */
export function buildSemanticTokens(theme) {
  const bg = parseHex(theme?.bgColor) ? theme.bgColor : '#0a0a0a';
  const card = parseHex(theme?.cardColor) ? theme.cardColor : '#111111';
  const accent = parseHex(theme?.brandColor) ? theme.brandColor : '#dfff00';
  const text = parseHex(theme?.textColor) ? theme.textColor : '#ffffff';
  const light = relativeLuminance(card) > 0.4;
  const tinted = [mixHex(card, accent, 0.12), mixHex(card, accent, 0.16)];
  const surfaces = (tone) => [bg, card, mixHex(card, tone, 0.15), ...tinted];
  const tone = (name) => {
    const base = (light ? TONE_BASE_LIGHT : TONE_BASE)[name];
    return legibleOn(base, surfaces(base));
  };
  const muted = legibleOn(mixHex(text, card, 0.38), [bg, card, ...tinted]);
  return {
    '--genesis-accent-ink': inkFor(accent),
    '--genesis-accent-text': legibleOn(accent, [bg, card, ...tinted]),
    '--genesis-text-muted': muted,
    '--genesis-warning-text': tone('warning'),
    '--genesis-success-text': tone('success'),
    '--genesis-danger-text': tone('danger'),
    '--genesis-info-text': tone('info'),
    '--genesis-warning-surface': mixHex(card, '#f59e0b', light ? 0.1 : 0.12),
    '--genesis-warning-border': mixHex(card, '#f59e0b', light ? 0.45 : 0.4),
  };
}
