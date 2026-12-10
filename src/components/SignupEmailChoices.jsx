// F6.3 · Casillas de correo en el alta: opcionales, sin marcar por defecto y con su efecto explicado. La elección se registra
// en el servidor en la primera sesión (SignupEmailConsentSync) con idioma, versión del texto y fecha.
import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext';

export default function SignupEmailChoices({ audience, value, onChange }) {
  const { locale } = useLocale();
  const options = [
    ...(audience === 'B2B2C' ? [['coachFollowUp', 'Quiero recibir por correo el seguimiento de mi coach.']] : []),
    ['articlesOffers', 'Quiero recibir artículos y ofertas de Genesis por correo.'],
  ];
  return (
    <fieldset className="space-y-2 rounded-xl border border-neutral-800 p-3" data-testid="signup-email-choices">
      <legend className="px-1 text-[10px] font-bold uppercase text-neutral-500">{uiText('Correo (opcional)', locale)}</legend>
      {options.map(([key, label]) => (
        <label key={key} className="flex items-start gap-2 text-xs text-neutral-300">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={value[key] === true}
            onChange={(event) => onChange({ ...value, [key]: event.target.checked })} />
          {uiText(label, locale)}
        </label>
      ))}
      <p className="text-[11px] text-neutral-500">{uiText('Puedes cambiarlo cuando quieras en Ajustes. Los avisos operativos de tu cuenta no dependen de estas casillas.', locale)}</p>
    </fieldset>
  );
}
