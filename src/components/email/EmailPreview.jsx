// F8 de diciembre · Vista previa aislada de un correo de campaña con el MISMO renderizador que el procesador.
// El HTML va en un iframe con sandbox="" (sin scripts, formularios, ventanas ni navegación del documento principal) y una CSP
// que no carga nada (sin imágenes remotas, fuentes ni píxeles de seguimiento); los enlaces abren una ventana que el sandbox no
// permite, así que no se navega a ningún sitio. Conmutadores: idioma, ancho (escritorio o móvil) y formato (correo o texto).
import { useMemo, useState } from 'react';
import { campaignPreview, emailStudioText, previewDocument } from '../../utils/emailStudio.js';

const functionsUrl = () => {
  const base = String(import.meta.env?.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  return base ? `${base}/functions/v1` : undefined;
};

function Segmented({ label, value, options, onChange, testId }) {
  return (
    <div className="genesis-ca__segmented" role="group" aria-label={label} data-testid={testId}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}
          data-value={option.value}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export default function EmailPreview({ scope, content, brand, locale, initialLocale = 'es', testId = 'email-preview' }) {
  const t = emailStudioText(locale);
  const [contentLocale, setContentLocale] = useState(initialLocale === 'en' ? 'en' : 'es');
  const [width, setWidth] = useState('desktop');
  const [format, setFormat] = useState('html');
  const preview = useMemo(() => campaignPreview({
    scope, content, locale: contentLocale, brand,
    appOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
    functionsUrl: functionsUrl(),
  }), [scope, content, contentLocale, brand]);

  return (
    <section className="genesis-em__preview" aria-label={t.preview} data-testid={testId} data-state={preview.ok ? 'ready' : 'empty'}>
      <div className="genesis-em__preview-bar">
        <Segmented label={t.language} value={contentLocale} onChange={setContentLocale} testId={`${testId}-locale`}
          options={[{ value: 'es', label: 'ES' }, { value: 'en', label: 'EN' }]} />
        <Segmented label={t.previewWidth} value={width} onChange={setWidth} testId={`${testId}-width`}
          options={[{ value: 'desktop', label: t.previewDesktop }, { value: 'mobile', label: t.previewMobile }]} />
        <Segmented label={t.previewFormat} value={format} onChange={setFormat} testId={`${testId}-format`}
          options={[{ value: 'html', label: t.previewHtml }, { value: 'text', label: t.previewText }]} />
      </div>
      {preview.ok ? (
        <>
          <dl className="genesis-em__preview-meta">
            <div><dt>{t.fields.subject}</dt><dd data-testid={`${testId}-subject`}>{preview.subject}</dd></div>
            {preview.preheader ? <div><dt>{t.fields.preheader}</dt><dd>{preview.preheader}</dd></div> : null}
          </dl>
          <div className="genesis-em__preview-stage" data-width={width}>
            {format === 'html' ? (
              // Fuera del orden de tabulación: sus enlaces están desactivados y el foco no se vería desde aquí. La versión
              // «Solo texto» es el equivalente accesible y se desplaza con el teclado.
              <iframe
                title={t.previewFrame}
                className="genesis-em__preview-frame"
                sandbox=""
                referrerPolicy="no-referrer"
                tabIndex={-1}
                srcDoc={previewDocument(preview.html)}
                data-testid={`${testId}-frame`}
              />
            ) : (
              <pre className="genesis-em__preview-text" tabIndex={0} role="region" aria-label={`${t.previewFrame} · ${t.previewText}`}
                data-testid={`${testId}-text`}>
                {preview.text}
              </pre>
            )}
          </div>
          <p className="genesis-cb__note">{t.previewNote}</p>
        </>
      ) : (
        <p className="genesis-cb__note genesis-em__preview-empty" data-testid={`${testId}-empty`}>{t.previewEmpty}</p>
      )}
    </section>
  );
}
