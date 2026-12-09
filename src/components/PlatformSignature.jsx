import { uiText } from '../i18n/interfaceText.js';
import { Link, useLocation } from 'react-router-dom';
import { ExternalLink, MessageSquare } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useLocale } from '../contexts/LocaleContext';
import { useDesktopViewport, useSignatureDocked } from './layout/signatureDock.js';

// F7.3: `placement="sidebar"` acopla la firma al pie de la barra lateral del Command Center (en el flujo, sin posición fija:
// no tapa el idioma ni la salida). Solo hay una firma a la vez: en escritorio con el Command Center montado se dibuja la
// acoplada y la flotante no; en el resto, la flotante de siempre. Mismas reglas de marca (visibilidad y acceso personalizado).
export default function PlatformSignature({ placement = 'floating' }) {
  const { pathname } = useLocation();
  const { theme } = useTheme();
  const { locale } = useLocale();
  const docked = useSignatureDocked();
  const desktop = useDesktopViewport();
  if (placement === 'sidebar' ? !desktop : docked && desktop) return null;
  if (pathname === '/' || !theme.signatureReady || !theme.showPlatformSignature) return null;
  const shortcut=theme.shortcut;
  if(shortcut?.label && shortcut.destination==='INSTAGRAM' && /^https:\/\/www\.instagram\.com\/[A-Za-z0-9._]{1,30}\/$/.test(shortcut.url||'')) return <a className="genesis-platform-signature" data-testid="platform-signature" data-placement={placement} href={shortcut.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={18} aria-hidden="true"/><span>{shortcut.label}</span></a>;
  if(shortcut?.label && shortcut.destination==='MESSAGES') return <Link className="genesis-platform-signature" data-testid="platform-signature" data-placement={placement} to="/chat"><MessageSquare size={18} aria-hidden="true"/><span>{shortcut.label}</span></Link>;
  return <div className="genesis-platform-signature" data-testid="platform-signature" data-placement={placement}>
    <img src="/genesis-transformation.svg" alt="" />
    <span>{locale === 'en' ? uiText("Powered by", locale) : uiText("Tecnología", locale)} <strong>{uiText("GENESIS OS", locale)}</strong></span>
  </div>;
}
