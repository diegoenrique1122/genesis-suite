import { useState } from 'react';
import { supabase } from '../supabaseClient';
import { useTheme } from '../contexts/ThemeContext';
export default function CoachShortcutSettings() {
 const {theme,refreshTheme}=useTheme();
 return <ShortcutForm initial={theme.shortcut} refresh={refreshTheme}/>;
}
function ShortcutForm({initial,refresh}) {
 const [label,setLabel]=useState(initial?.label||'');
 const [destination,setDestination]=useState(initial?.destination||'GENESIS');
 const [handle,setHandle]=useState(initial?.handle||'');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function save(e){e.preventDefault();if(busy)return;setBusy(true);setMessage('');try{
  const r=await supabase.rpc('genesis_coach_shortcut',{p_save:true,p_label:label,p_destination:destination,p_handle:handle});if(r.error)throw r.error;
  await refresh();setMessage('Acceso actualizado para ti y tus atletas.');
 }catch{setMessage('No se pudo guardar. Revisa el texto y el usuario de Instagram.');}finally{setBusy(false);}}
 return <form onSubmit={save} className="genesis-workflow-panel mb-6 space-y-3" aria-label="Acceso personalizado del coach">
  <h3 className="font-bold">Acceso de tu marca · Élite</h3><p className="text-sm">Un acceso discreto en tus pantallas y las de tus atletas. Tu avatar, logo y fondo se conservan.</p>
  <label className="block text-sm">Destino<select value={destination} onChange={e=>setDestination(e.target.value)} className="genesis-workflow-input"><option value="GENESIS">Firma Genesis OS</option><option value="INSTAGRAM">Instagram</option><option value="MESSAGES">Mensajes de la plataforma</option></select></label>
  {destination!=='GENESIS'&&<label className="block text-sm">Texto del acceso<input required maxLength={60} value={label} onChange={e=>setLabel(e.target.value)} className="genesis-workflow-input" placeholder={destination==='INSTAGRAM'?'Sígueme en Instagram':'Mensajes de tu entrenador'}/></label>}
  {destination==='INSTAGRAM'&&<label className="block text-sm">Usuario de Instagram<input required maxLength={31} value={handle} onChange={e=>setHandle(e.target.value)} className="genesis-workflow-input" placeholder="@tuusuario"/></label>}
  {destination==='MESSAGES'&&<p className="text-xs">Abre el canal de comunicación existente. Enviar mensajes continúa siendo una acción explícita dentro de Mensajes.</p>}
  <button disabled={busy} className="genesis-workflow-primary" type="submit">{busy?'Guardando…':'Guardar acceso'}</button>{message&&<p role="status" className="text-sm">{message}</p>}
 </form>;
}
