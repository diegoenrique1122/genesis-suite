import { useLocation } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';
import { useLocale } from '../contexts/LocaleContext';

export default function PlatformSignature() {
  const { pathname } = useLocation();
  const { theme } = useTheme();
  const { locale } = useLocale();
  if (pathname === '/' || !theme.signatureReady || !theme.showPlatformSignature) return null;
  return <div className="genesis-platform-signature" data-testid="platform-signature">
    <img src="/genesis-transformation.svg" alt="" />
    <span>{locale === 'en' ? 'Powered by' : 'Tecnología'} <strong>GENESIS OS</strong></span>
  </div>;
}
