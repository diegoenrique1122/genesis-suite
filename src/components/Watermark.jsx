import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useTheme } from '../contexts/ThemeContext';

export default function Watermark() {
  const { locale } = useLocale();
  const { themeConfig } = useTheme();

  if (!themeConfig?.logo_url) return null;

  return (
    <div className="fixed inset-0 z-0 flex items-center justify-center pointer-events-none overflow-hidden">
      <img
        src={themeConfig.logo_url}
        alt={uiText("Coach Marca Blanca", locale)}
        className="w-[80vw] sm:w-[60vw] max-w-3xl object-contain grayscale mix-blend-overlay transition-opacity duration-1000"
        style={{ opacity: themeConfig.watermark_opacity }}
      />
    </div>
  );
}
