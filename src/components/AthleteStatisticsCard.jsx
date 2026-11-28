import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useState } from 'react';
import { BarChart3, ChevronDown } from 'lucide-react';

export default function AthleteStatisticsCard({ children }) {
  const { locale } = useLocale();
  const [opened, setOpened] = useState(false);
  const [loaded, setLoaded] = useState(false);
  return <details className="genesis-statistics-card" data-testid="athlete-statistics"
    onToggle={event => { const expanded = event.currentTarget.open; setOpened(expanded); if (expanded) setLoaded(true); }}>
    <summary>
      <span className="genesis-statistics-card__icon"><BarChart3 size={20} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><strong>{uiText("Estadísticas e historial", locale)}</strong><span className="genesis-statistics-card__hint">{uiText("Peso, entrenamiento, nutrición y recuperación del atleta.", locale)}</span></span>
      <span className="genesis-statistics-card__action">{opened ? uiText("Ocultar", locale) : uiText("Ver estadísticas", locale)}</span>
      <ChevronDown size={17} className="genesis-statistics-card__chevron" aria-hidden="true" />
    </summary>
    {loaded && <div className="genesis-statistics-card__content">{children}</div>}
  </details>;
}
