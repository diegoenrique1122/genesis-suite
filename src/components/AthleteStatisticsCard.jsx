import { useState } from 'react';
import { BarChart3, ChevronDown } from 'lucide-react';

export default function AthleteStatisticsCard({ children }) {
  const [opened, setOpened] = useState(false);
  const [loaded, setLoaded] = useState(false);
  return <details className="genesis-statistics-card" data-testid="athlete-statistics"
    onToggle={event => { const expanded = event.currentTarget.open; setOpened(expanded); if (expanded) setLoaded(true); }}>
    <summary>
      <span className="genesis-statistics-card__icon"><BarChart3 size={20} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><strong>Estadísticas e historial</strong><span className="genesis-statistics-card__hint">Peso, entrenamiento, nutrición y recuperación del atleta.</span></span>
      <span className="genesis-statistics-card__action">{opened ? 'Ocultar' : 'Ver estadísticas'}</span>
      <ChevronDown size={17} className="genesis-statistics-card__chevron" aria-hidden="true" />
    </summary>
    {loaded && <div className="genesis-statistics-card__content">{children}</div>}
  </details>;
}
