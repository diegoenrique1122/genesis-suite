// F7.1 · Marco compartido del Command Center (Coach y Super Admin). Escritorio: barra lateral con marca, navegación (píldora
// deslizante), plazas y pie con el idioma. Móvil: barra superior compacta y navegación horizontal fija bajo ella. Siempre:
// ubicación actual, botón visible de búsqueda rápida (Ctrl+K / Cmd+K) y las acciones permitidas de la pantalla.
// La marca (logo del coach Élite o del Super Admin, firma Génesis OS) sale de ThemeContext como en GenesisAppShell.
// F7.3: la firma de la plataforma va acoplada al pie de la barra lateral (en el flujo: no tapa el idioma); la barra lateral se
// puede contraer a un riel de iconos (preferencia del dispositivo); `banner` añade una segunda fila fija a la barra superior
// (Modo Ejemplo) y los controles llevan `data-tour` para los recorridos guiados.
import { useCallback, useEffect, useState } from 'react';
import { Layers3, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import CommandPalette from '../CommandPalette.jsx';
import PlatformSignature from '../PlatformSignature.jsx';
import { registerSignatureDock } from './signatureDock.js';

const COPY = {
  es: { skip: 'Saltar al contenido', location: 'Ubicación actual', search: 'Búsqueda rápida', primary: 'Navegación principal', sections: 'Secciones', shortcut: 'Ctrl K', collapse: 'Contraer barra lateral', expand: 'Expandir barra lateral' },
  en: { skip: 'Skip to content', location: 'Current location', search: 'Quick search', primary: 'Primary navigation', sections: 'Sections', shortcut: 'Ctrl K', collapse: 'Collapse sidebar', expand: 'Expand sidebar' },
};

// Preferencia del dispositivo (no de la cuenta): barra lateral expandida o contraída en escritorio.
const SIDEBAR_KEY = 'genesis.cc.sidebar.v1';
const readSidebarCollapsed = () => {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === 'collapsed';
  } catch {
    return false;
  }
};
const writeSidebarCollapsed = (collapsed) => {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded');
  } catch {
    // Almacenamiento no disponible: la preferencia dura solo esta visita.
  }
};

const joinClasses = (...classes) => classes.filter(Boolean).join(' ');

/** Navegación con píldora deslizante: la posición es --index × (alto o ancho de un elemento), sin medir el DOM. */
export function CommandCenterNav({ items, orientation = 'vertical', label, compact = false }) {
  const index = items.findIndex((item) => item.active);
  return (
    <nav className="genesis-cc-nav" data-orientation={orientation} aria-label={label}>
      <div className="genesis-cc-nav__track" style={{ '--count': items.length, '--index': Math.max(index, 0) }}>
        <span className="genesis-cc-nav__pill" aria-hidden="true" data-hidden={index < 0} />
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className="genesis-cc-nav__item"
              aria-current={item.active ? 'page' : undefined}
              disabled={item.disabled}
              onClick={item.onSelect}
              data-view={item.id}
              data-tour={`nav-${item.id}`}
              title={compact ? item.label : undefined}
            >
              {Icon ? <Icon size={orientation === 'vertical' ? 17 : 16} aria-hidden="true" className="shrink-0" /> : null}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function BrandMark({ theme }) {
  return (
    <div className="genesis-app-shell__brand-mark" aria-hidden="true">
      {theme?.logoUrl ? <img src={theme.logoUrl} alt="" />
        : theme?.showPlatformSignature === false ? <Layers3 size={18} /> : <img src="/genesis-transformation.svg" alt="" />}
    </div>
  );
}

export default function CommandCenterShell({
  locale = 'es',
  brandName = 'Genesis OS',
  workspaceLabel = '',
  currentLabel = '',
  eyebrow = '',
  title = '',
  description = '',
  badge = '',
  intro = true,
  navigation = [],
  actions = null,
  sidebarExtra = null,
  sidebarFooter = null,
  palette = null,
  banner = null,
  className = '',
  mainLabel = '',
  children,
}) {
  const lang = locale === 'en' ? 'en' : 'es';
  const t = COPY[lang];
  const { theme } = useTheme();
  const accent = theme?.brandColor || '#f59e0b';
  const name = theme?.coachBrandName || brandName;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);
  const toggleSidebar = useCallback(() => {
    setCollapsed((current) => {
      writeSidebarCollapsed(!current);
      return !current;
    });
  }, []);

  // Hueco de la firma en la barra lateral: mientras el Command Center está montado, la firma flotante cede su sitio.
  useEffect(() => registerSignatureDock(), []);

  // Ctrl+K / Cmd+K abre la búsqueda rápida desde cualquier punto de la pantalla.
  useEffect(() => {
    if (!palette) return undefined;
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [palette]);

  const location = (
    <>
      <span>{workspaceLabel}</span>
      {currentLabel ? <><span aria-hidden="true">/</span><strong>{currentLabel}</strong></> : null}
    </>
  );

  return (
    <div
      className={joinClasses('genesis-app-shell genesis-cc', className)}
      style={{ '--genesis-accent': accent }}
      data-sidebar={collapsed ? 'collapsed' : 'expanded'}
      data-banner={banner ? 'true' : undefined}
    >
      <a className="genesis-skip-link" href="#genesis-cc-main">{t.skip}</a>
      <div className="genesis-app-shell__ambient" aria-hidden="true" style={{ background: `radial-gradient(circle at 18% 0%, ${accent} 0%, transparent 58%)` }} />

      <aside id="genesis-cc-sidebar" className="genesis-cc__sidebar" aria-label={workspaceLabel || name} data-collapsed={collapsed} data-testid="cc-sidebar">
        <div className="genesis-cc__sidebar-head">
          <div className="genesis-cc__brand-row">
            <div className="genesis-cc__brand">
              <BrandMark theme={theme} />
              <div className="genesis-app-shell__brand-copy">
                <p className="genesis-app-shell__brand-name">{name}</p>
                {workspaceLabel ? <p className="genesis-app-shell__brand-context" style={{ display: 'block' }}>{workspaceLabel}</p> : null}
              </div>
            </div>
            <button
              type="button"
              className="genesis-cc__rail-toggle"
              onClick={toggleSidebar}
              aria-controls="genesis-cc-sidebar"
              aria-expanded={!collapsed}
              aria-label={collapsed ? t.expand : t.collapse}
              title={collapsed ? t.expand : t.collapse}
              data-testid="cc-sidebar-toggle"
            >
              {collapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {navigation.length ? <CommandCenterNav items={navigation} orientation="vertical" label={t.primary} compact={collapsed} /> : null}
        {sidebarExtra ? <div className="genesis-cc__sidebar-extra">{sidebarExtra}</div> : null}
        <div className="genesis-cc__sidebar-footer" data-testid="cc-sidebar-footer">
          {sidebarFooter}
          <PlatformSignature placement="sidebar" />
        </div>
      </aside>

      <div className="genesis-cc__body">
        <header className="genesis-cc__topbar">
          <div className="genesis-cc__topbar-inner">
            <div className="genesis-cc__mobile-brand">
              <BrandMark theme={theme} />
              <div className="min-w-0">
                <p className="genesis-app-shell__brand-name">{name}</p>
                <p className="genesis-cc__mobile-location"><span className="sr-only">{t.location}: </span>{currentLabel || workspaceLabel}</p>
              </div>
            </div>
            <p className="genesis-cc__location" data-testid="cc-location"><span className="sr-only">{t.location}: </span>{location}</p>
            <div className="genesis-cc__spacer" />
            {palette ? (
              <button
                type="button"
                className="genesis-cc__search genesis-press"
                onClick={openPalette}
                aria-haspopup="dialog"
                aria-keyshortcuts="Control+K Meta+K"
                aria-label={t.search}
                data-testid="command-palette-open"
                data-tour="search"
              >
                <Search size={16} aria-hidden="true" />
                <span className="genesis-cc__search-label">{t.search}</span>
                <kbd aria-hidden="true">{t.shortcut}</kbd>
              </button>
            ) : null}
            {actions ? <div className="genesis-cc__actions">{actions}</div> : null}
          </div>
          {banner ? <div className="genesis-cc__banner">{banner}</div> : null}
        </header>
        {navigation.length ? (
          <div className="genesis-cc__mobile-nav">
            <CommandCenterNav items={navigation} orientation="horizontal" label={t.sections} />
          </div>
        ) : null}
        <main id="genesis-cc-main" tabIndex={-1} className="genesis-cc__main" aria-label={mainLabel || currentLabel || undefined}>
          {intro && title ? (
            <div className="genesis-app-shell__intro">
              <div>
                {eyebrow ? <p className="genesis-app-shell__eyebrow">{eyebrow}</p> : null}
                <div className="genesis-app-shell__title-row">
                  <h1 className="genesis-app-shell__title">{title}</h1>
                  {badge ? <span className="genesis-app-shell__badge">{badge}</span> : null}
                </div>
                {description ? <p className="genesis-app-shell__description">{description}</p> : null}
              </div>
            </div>
          ) : title ? <h1 className="sr-only">{title}</h1> : null}
          <div className="genesis-stack">{children}</div>
        </main>
      </div>

      {palette ? (
        <CommandPalette
          open={paletteOpen}
          onClose={closePalette}
          items={palette.items}
          onSelect={palette.onSelect}
          coverage={palette.coverage}
          locale={lang}
        />
      ) : null}
    </div>
  );
}
