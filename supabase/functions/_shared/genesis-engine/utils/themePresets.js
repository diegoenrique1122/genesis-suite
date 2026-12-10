// Preajustes de tema de la marca blanca (Super Admin y coach Élite). Fuente única: los usa ThemeContext en el navegador y el
// renderizador de correos de F8 (src/utils/emailTemplates.js), también desde la copia del motor de las funciones Edge.
// Sin dependencias.

export const THEME_PRESETS = Object.freeze({
  dark: Object.freeze({
    brandColor: '#dfff00',
    bgColor: '#0a0a0a',
    cardColor: '#111111',
    borderColor: '#262626',
    textColor: '#ffffff',
  }),
  midnight: Object.freeze({
    brandColor: '#60a5fa',
    bgColor: '#050B14',
    cardColor: '#0A192F',
    borderColor: '#1e3a5f',
    textColor: '#eff6ff',
  }),
  crimson: Object.freeze({
    brandColor: '#ef4444',
    bgColor: '#1a0505',
    cardColor: '#2a0808',
    borderColor: '#5f1d1d',
    textColor: '#fef2f2',
  }),
  cyberpunk: Object.freeze({
    brandColor: '#22d3ee',
    bgColor: '#0d0221',
    cardColor: '#1a053a',
    borderColor: '#6b21a8',
    textColor: '#fdf2f8',
  }),
  emerald: Object.freeze({
    brandColor: '#34d399',
    bgColor: '#021810',
    cardColor: '#042f1f',
    borderColor: '#14532d',
    textColor: '#ecfdf5',
  }),
  light: Object.freeze({
    brandColor: '#2563eb',
    bgColor: '#f5f5f5',
    cardColor: '#ffffff',
    borderColor: '#d4d4d4',
    textColor: '#171717',
  }),
});

/** Preajuste por id; el oscuro por defecto si no existe. */
export function themePreset(themeId) {
  return Object.prototype.hasOwnProperty.call(THEME_PRESETS, themeId) ? THEME_PRESETS[themeId] : THEME_PRESETS.dark;
}
