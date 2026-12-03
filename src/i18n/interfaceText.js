import { EN_INTERFACE } from './interfaceCatalog.js';

// Interface copy only. Stored identifiers, user-written content and requests remain unchanged.
export function uiText(value, locale = 'es') {
  if (typeof value !== 'string' || locale !== 'en') return value;
  const key = value.replace(/\s+/g, ' ').trim();
  let translated = EN_INTERFACE[key];
  if (!translated) {
    const withUnit = /^(.*?) (\([^)]*\))$/.exec(key);
    if (withUnit && EN_INTERFACE[withUnit[1]]) translated = EN_INTERFACE[withUnit[1]] + ' ' + withUnit[2];
  }
  if (!translated) {
    const patterns = [
      [/^(.+): indica un número (mayor que 0|desde 0) \(máximo (\d+)\)\.$/, (_,label,range,max)=>`${EN_INTERFACE[label]||label}: enter a number ${range==='mayor que 0'?'greater than 0':'from 0'} (maximum ${max}).`],
      [/^(.+): deja el campo vacío si no se conoce, o indica un número desde 0\.$/, (_,label)=>`${EN_INTERFACE[label]||label}: leave blank if unknown, or enter a number from 0.`],
      [/^Máximo (\d+) (comidas|comidas por tipo de día|alimentos por comida)\.$/, (_,n,kind)=>`Maximum ${n} ${kind==='comidas'?'meals':kind==='comidas por tipo de día'?'meals per day type':'foods per meal'}.`],
      [/^Borrador creado \(versión (\d+)\)\.$/, (_,n)=>`Draft created (version ${n}).`],
      [/^Borrador actualizado \(versión (\d+), revisión (\d+)\)\.$/, (_,n,r)=>`Draft updated (version ${n}, revision ${r}).`],
      [/^Versión (\d+) enviada a revisión\.$/, (_,n)=>`Version ${n} submitted for review.`],
      [/^Versión (\d+) aprobada\.$/, (_,n)=>`Version ${n} approved.`],
      [/^Versión (\d+) rechazada\.$/, (_,n)=>`Version ${n} rejected.`],
      [/^Versión (\d+) programada: empieza en su fecha y hoy sigue vigente el plan actual\.$/, (_,n)=>`Version ${n} scheduled: it starts on its date and today’s plan stays current.`],
      [/^Semana repetida como versión (\d+), programada desde (\d{4}-\d{2}-\d{2})\.$/, (_,n,d)=>`Week repeated as version ${n}, scheduled from ${d}.`],
      [/^Versión (\d+) seleccionada \(revisión de selección (\d+|—)\)\. Que el atleta la vea depende de su vigencia y del estado del programa\.$/, (_,n,r)=>`Version ${n} selected (selection revision ${r}). Visibility depends on the effective dates and program status.`],
    ];
    const pattern = patterns.find(([expression])=>expression.test(key));
    if(pattern) translated = key.replace(pattern[0],pattern[1]);
  }
  if (!translated) return value;
  const leading = value.match(/^\s*/)?.[0] || '';
  const trailing = value.match(/\s*$/)?.[0] || '';
  return leading + translated + trailing;
}
