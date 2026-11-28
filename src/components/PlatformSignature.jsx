import { uiText } from '../i18n/interfaceText.js';
import { Link, useLocation } from 'react-router-dom';
import { ExternalLink, MessageSquare } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { useLocale } from '../contexts/LocaleContext';

export default function PlatformSignature() {
  const { pathname } = useLocation();
  const { theme } = useTheme();
  const { locale } = useLocale();
  if (pathname === '/' || !theme.signatureReady || !theme.showPlatformSignature) return null;
  const shortcut=theme.shortcut;
  if(shortcut?.label && shortcut.destination==='INSTAGRAM' && /^https:\/\/www\.instagram\.com\/[A-Za-z0-9._]{1,30}\/$/.test(shortcut.url||'')) return <a className="genesis-platform-signature" data-testid="platform-signature" href={shortcut.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={18}/><span>{shortcut.label}</span></a>;
  if(shortcut?.label && shortcut.destination==='MESSAGES') return <Link className="genesis-platform-signature" data-testid="platform-signature" to="/chat"><MessageSquare size={18}/><span>{shortcut.label}</span></Link>;
  return <div className="genesis-platform-signature" data-testid="platform-signature">
    <img src="/genesis-transformation.svg" alt="" />
    <span>{locale === 'en' ? uiText("Powered by", locale) : uiText("Tecnología", locale)} <strong>{uiText("GENESIS OS", locale)}</strong></span>
  </div>;
}
