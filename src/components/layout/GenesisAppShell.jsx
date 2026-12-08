import { uiText } from '../../i18n/interfaceText.js';
import { useLocale } from '../../contexts/LocaleContext.jsx';
import { Layers3 } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { instagramProfileUrl } from '../../utils/instagramHandle.js';

const joinClasses = (...classes) =>
  classes.filter(Boolean).join(' ');

export default function GenesisAppShell({
  children,
  brandName = 'Genesis OS',
  contextLabel = '',
  eyebrow = '',
  title,
  description = '',
  badge = '',
  navigation = [],
  actions = null,
  className = '',
  // F7.2b: usuario de Instagram de la marca Élite del coach asignado (ya validado con `brandInstagramFor`); null lo omite.
  brandInstagram = null,
}) {
  const { locale } = useLocale();
  const { theme } = useTheme();
  const accent = theme?.brandColor || '#f59e0b';
  const instagramUrl = brandInstagram ? instagramProfileUrl(brandInstagram) : null;

  return (
    <div
      className={joinClasses('genesis-app-shell', className)}
      style={{ '--genesis-accent': accent }}
    >
      <div
        className="genesis-app-shell__ambient"
        aria-hidden="true"
        style={{
          background: `radial-gradient(circle at 18% 0%, ${accent} 0%, transparent 58%)`,
        }}
      />

      <header className="genesis-app-shell__topbar">
        <div className="genesis-app-shell__topbar-inner">
          <div className="genesis-app-shell__brand">
            <div className="genesis-app-shell__brand-mark" aria-hidden="true">
              {theme?.logoUrl ? (
                <img src={theme.logoUrl} alt="" />
              ) : (
                theme?.showPlatformSignature === false ? <Layers3 size={18} /> : <img src="/genesis-transformation.svg" alt="" />
              )}
            </div>

            <div className="genesis-app-shell__brand-copy">
              <p className="genesis-app-shell__brand-name">{theme?.coachBrandName || brandName}</p>
              {instagramUrl ? (
                <a
                  className="genesis-app-shell__brand-instagram"
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="brand-instagram-link"
                >
                  <span className="sr-only">{uiText("Instagram", locale)} </span><span className="genesis-app-shell__brand-instagram-text">@{brandInstagram}</span>
                  <span className="sr-only"> {uiText("(se abre en una pestaña nueva)", locale)}</span>
                </a>
              ) : null}
              {contextLabel ? (
                <p className="genesis-app-shell__brand-context">
                  {contextLabel}
                </p>
              ) : null}
            </div>
          </div>

          {actions ? (
            <div className="genesis-app-shell__actions">{actions}</div>
          ) : null}
        </div>
      </header>

      <main className="genesis-app-shell__main">
        <div className="genesis-app-shell__intro">
          <div>
            {eyebrow ? (
              <p className="genesis-app-shell__eyebrow">{eyebrow}</p>
            ) : null}

            <div className="genesis-app-shell__title-row">
              <h1 className="genesis-app-shell__title">{title}</h1>
              {badge ? (
                <span className="genesis-app-shell__badge">{badge}</span>
              ) : null}
            </div>

            {description ? (
              <p className="genesis-app-shell__description">{description}</p>
            ) : null}
          </div>

          {navigation.length > 0 ? (
            <nav className="genesis-app-shell__nav" aria-label={uiText("Primary", locale)}>
              {navigation.map((item) => {
                const Icon = item.icon;

                return (
                  <button
                    key={item.id}
                    type="button"
                    className="genesis-app-shell__nav-item"
                    aria-current={item.active ? 'page' : undefined}
                    disabled={item.disabled}
                    onClick={item.onSelect}
                  >
                    {Icon ? <Icon size={15} aria-hidden="true" /> : null}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          ) : null}
        </div>

        <div className="genesis-stack">{children}</div>
      </main>
    </div>
  );
}
