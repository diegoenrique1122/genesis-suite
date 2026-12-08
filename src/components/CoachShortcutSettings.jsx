import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useId, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useTheme } from '../contexts/ThemeContext';
// F7.2b: «Acceso de tu marca · Élite» agrupa el acceso personalizado (formulario sin cambios) y, como `children`, el Instagram
// de la marca. Son dos formularios hermanos dentro de la misma sección; cada uno guarda por separado.
export default function CoachShortcutSettings({ children = null }) {
 const {theme,refreshTheme}=useTheme();
 const { locale } = useLocale();
 const headingId = useId();
 return <section className="genesis-workflow-panel mb-6 space-y-5" aria-labelledby={headingId} data-testid="brand-access-elite">
  <div className="space-y-1"><h3 id={headingId} className="font-bold">{uiText("Acceso de tu marca · Élite", locale)}</h3><p className="text-sm">{uiText("Un acceso discreto en tus pantallas y las de tus atletas. Tu avatar, logo y fondo se conservan.", locale)}</p></div>
  <ShortcutForm initial={theme.shortcut} refresh={refreshTheme}/>
  {children}
 </section>;
}
function ShortcutForm({initial,refresh}) {
  const { locale } = useLocale();
 const [label,setLabel]=useState(initial?.label||'');
 const [destination,setDestination]=useState(initial?.destination||'GENESIS');
 const [handle,setHandle]=useState(initial?.handle||'');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function save(e){e.preventDefault();if(busy)return;setBusy(true);setMessage('');try{
  const r=await supabase.rpc('genesis_coach_shortcut',{p_save:true,p_label:label,p_destination:destination,p_handle:handle});if(r.error)throw r.error;
  await refresh();setMessage('Acceso actualizado para ti y tus atletas.');
 }catch{setMessage('No se pudo guardar. Revisa el texto y el usuario de Instagram.');}finally{setBusy(false);}}
 return <form onSubmit={save} className="space-y-3" aria-label={uiText("Acceso personalizado del coach", locale)}>
  <label className="block text-sm">{uiText("Destino", locale)}<select value={destination} onChange={e=>setDestination(e.target.value)} className="genesis-workflow-input"><option value="GENESIS">{uiText("Firma Genesis OS", locale)}</option><option value="INSTAGRAM">{uiText("Instagram", locale)}</option><option value="MESSAGES">{uiText("Mensajes de la plataforma", locale)}</option></select></label>
  {destination!=='GENESIS'&&<label className="block text-sm">{uiText("Texto del acceso", locale)}<input required maxLength={60} value={label} onChange={e=>setLabel(e.target.value)} className="genesis-workflow-input" placeholder={destination==='INSTAGRAM'?uiText("Sígueme en Instagram", locale):uiText("Mensajes de tu entrenador", locale)}/></label>}
  {destination==='INSTAGRAM'&&<label className="block text-sm">{uiText("Usuario de Instagram", locale)}<input required maxLength={31} value={handle} onChange={e=>setHandle(e.target.value)} className="genesis-workflow-input" placeholder={uiText("@tuusuario", locale)}/></label>}
  {destination==='MESSAGES'&&<p className="text-xs">{uiText("Abre el canal de comunicación existente. Enviar mensajes continúa siendo una acción explícita dentro de Mensajes.", locale)}</p>}
  <button disabled={busy} className="genesis-workflow-primary" type="submit">{busy?uiText("Guardando…", locale):uiText("Guardar acceso", locale)}</button>{message&&<p role="status" className="text-sm">{uiText(message, locale)}</p>}
 </form>;
}
