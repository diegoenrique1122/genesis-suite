// F7.4 de diciembre · Medalla de una insignia: SVG propio (sin imágenes ni Storage) con un icono del catálogo cerrado.
// Colores calculados para el tema vigente (badgeColors): anillo ≥ 3:1 y icono ≥ 4,5:1 sobre la tarjeta y el relleno.
// Decorativa: el título visible al lado es el nombre accesible.
import { Award } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { badgeColors } from '../../utils/coachBadges.js';
import { BADGE_ICON_COMPONENTS } from './badgeIcons.js';

export default function BadgeMedallion({ icon, accent, size = 56, className = '' }) {
  const { theme } = useTheme();
  const colors = badgeColors(accent, theme || {});
  const Icon = BADGE_ICON_COMPONENTS[icon] || Award;
  return (
    <span
      className={`genesis-cb-medal ${className}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden="true"
      data-icon={icon}
      data-accent={accent}
    >
      <svg viewBox="0 0 64 64" width={size} height={size} focusable="false">
        <circle cx="32" cy="32" r="29.5" fill={colors.disc} stroke={colors.ring} strokeWidth="3" />
        <circle cx="32" cy="32" r="23.5" fill="none" stroke={colors.ring} strokeOpacity="0.5" strokeWidth="1.25" strokeDasharray="2.5 3" />
      </svg>
      <Icon size={Math.round(size * 0.42)} color={colors.ink} strokeWidth={2.1} className="genesis-cb-medal__icon" />
    </span>
  );
}
