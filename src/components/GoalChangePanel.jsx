import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useLocation } from 'react-router-dom';
const statuses={PENDING_ATHLETE:'Pendiente de respuesta del atleta',PENDING_COACH:'Pendiente de revisión del coach',APPROVED:'Objetivo aprobado',REJECTED:'Cambio no aprobado',CANCELLED:'Solicitud cancelada'};
const questions=[['age','Edad','number'],['weight','Peso actual (kg)','number'],['height','Altura (cm)','number'],['injuries','Lesiones o limitaciones actuales','text'],['foods','Alimentos que disfrutas y puedes conseguir','text'],['allergies','Alergias o intolerancias (o “ninguna”)','text'],['avoid','Alimentos que prefieres evitar','text'],['schedule','Horarios, presupuesto y tiempo para cocinar','text']];
const errors={GOAL_CHANGE_STALE:'La solicitud cambió en otra sesión. Recarga y revísala.',GOAL_CHANGE_ALREADY_OPEN:'Ya existe una evaluación pendiente.',GOAL_CHANGE_PROFILE_CHANGED:'El objetivo o la asignación cambió desde la solicitud. Cancélala y solicita una evaluación nueva.',GOAL_CHANGE_ANSWERS_INVALID:'Revisa el objetivo, los datos físicos y las respuestas obligatorias.',GOAL_CHANGE_NOTE_REQUIRED:'Escribe el motivo o las indicaciones antes de continuar.'};
export default function GoalChangePanel({athleteId,coach=false,onChanged}) {
 return <GoalChangeContent key={athleteId||'own'} athleteId={athleteId} coach={coach} onChanged={onChanged}/>;
}
function GoalChangeContent({athleteId,coach,onChanged}) {
 const location=useLocation();
 const mutating=useRef(false),sequence=useRef(0);
 const [state,setState]=useState(null),[form,setForm]=useState(null),[note,setNote]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(async()=>{if(mutating.current)return;const ticket=++sequence.current;const r=await supabase.rpc('genesis_goal_change',{p_athlete:athleteId||null});if(ticket!==sequence.current)return;if(r.error){setError('No se pudo cargar el cambio de objetivo.');return;}setState(r.data);setError('');},[athleteId]);
 useEffect(()=>{let active=true;const refresh=()=>{if(active&&document.visibilityState==='visible')void load();};queueMicrotask(refresh);const timer=window.setInterval(refresh,30000);window.addEventListener('focus',refresh);return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',refresh);};},[load,location.key]);
 const request=state?.request,open=['PENDING_ATHLETE','PENDING_COACH'].includes(request?.status);
 const values=form||{...state?.profile,foods:'',allergies:'',avoid:'',schedule:'',meals:'4'};
 async function act(action){if(mutating.current)return;mutating.current=true;sequence.current++;setBusy(true);setError('');setMessage('');try{
  const result=await supabase.rpc('genesis_goal_change',{p_athlete:athleteId||null,p_action:action,p_request:request?.id||null,p_revision:request?.revision||null,p_note:note,p_answers:action==='SUBMIT'?{...values,age:Number(values.age),weight:Number(values.weight),height:Number(values.height),meals:String(values.meals)}:null});
  if(result.error)throw result.error;setState(result.data);setForm(null);setNote('');setMessage(action==='REQUEST'?'Evaluación solicitada. El atleta recibirá un aviso.':action==='SUBMIT'?'Evaluación enviada. Tu objetivo actual se conserva hasta la aprobación del coach.':action==='APPROVE'?'Objetivo aprobado. Revisa los ajustes de rutina y nutrición antes de cambiar el plan.':'Decisión guardada y notificada al atleta.');onChanged?.(result.data.profile);
 }catch(e){setError(errors[e.message]||'No se pudo guardar el cambio. Recarga y revisa la solicitud.');}finally{mutating.current=false;setBusy(false);}}
 if(!state)return error?<p role="alert" className="genesis-workflow-panel">{error} <button type="button" onClick={load}>Reintentar</button></p>:null;
 if(!coach&&!request)return null;
 const update=(key,value)=>setForm({...values,[key]:value});
 return <details className="genesis-workflow-panel" data-testid="goal-change-panel" open={open||!!message}>
  <summary className="cursor-pointer font-bold">Cambio de objetivo {request?'· '+statuses[request.status]:''}</summary>
  <div className="mt-4 space-y-4 text-sm">
   <p>Objetivo vigente: <strong>{state.profile.goal||'Sin definir'}</strong>. El programa y el historial se conservan durante esta revisión.</p>
   {request&&<p><strong>Motivo del coach:</strong> {request.request_note}</p>}
   {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error} <button type="button" onClick={load} className="underline">Recargar</button></p>}
   {coach&&!open&&<form onSubmit={e=>{e.preventDefault();void act('REQUEST');}} className="space-y-3"><label className="block">Motivo de la nueva evaluación<textarea required maxLength={1000} className="genesis-workflow-input" value={note} onChange={e=>setNote(e.target.value)} placeholder="Revisar el paso de ganancia muscular a pérdida de grasa…"/></label><button disabled={busy} className="genesis-workflow-primary" type="submit">Solicitar cambio de objetivo</button></form>}
   {!coach&&request?.status==='PENDING_ATHLETE'&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void act('SUBMIT');}}>
    <p>Revisa los datos de tu evaluación inicial y responde según tu situación actual. Las fotos anteriores se conservan; compartir fotos sigue siendo opcional.</p>
    <label className="block">Nuevo objetivo propuesto<select aria-label="Nuevo objetivo propuesto" required className="genesis-workflow-input" value={values.goal||''} onChange={e=>update('goal',e.target.value)}><option value="">Selecciona un objetivo</option>{['Pérdida de Grasa','Ganancia Muscular','Recomposición'].map(goal=><option key={goal} disabled={goal===request.before_profile.goal}>{goal}</option>)}</select></label>
    <div className="grid gap-3 sm:grid-cols-2">{questions.map(([key,label,type])=><label key={key} className="block">{label}<input type={type} required={['age','weight','height','foods','allergies'].includes(key)} step={key==='age'?'1':type==='number'?'any':undefined} min={key==='age'?14:key==='weight'?20:key==='height'?50:undefined} max={key==='age'?99:key==='weight'?500:key==='height'?300:undefined} maxLength={['foods','injuries'].includes(key)?2000:1000} value={values[key]??''} className="genesis-workflow-input" onChange={e=>update(key,e.target.value)}/></label>)}</div>
    <label className="block">Sexo registrado en la evaluación<select className="genesis-workflow-input" value={values.gender||'Masculino'} onChange={e=>update('gender',e.target.value)}><option>Masculino</option><option>Femenino</option></select></label>
    <label className="block">Comidas al día<select className="genesis-workflow-input" value={values.meals} onChange={e=>update('meals',e.target.value)}>{[2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label>
    <button disabled={busy} className="genesis-workflow-primary" type="submit">Enviar evaluación al coach</button>
   </form>}
   {request?.answers&&<dl className="grid gap-3 sm:grid-cols-2"><div><dt>Objetivo anterior</dt><dd className="font-semibold">{request.before_profile.goal}</dd></div><div><dt>Objetivo propuesto</dt><dd className="font-semibold">{request.answers.goal}</dd></div>{questions.map(([key,label])=><div key={key}><dt>{label}</dt><dd className="whitespace-pre-wrap break-words font-semibold">{request.answers[key]||'Sin respuesta'}</dd></div>)}</dl>}
   {coach&&open&&<form className="space-y-3" onSubmit={e=>e.preventDefault()}><label className="block">Indicaciones de la revisión<textarea required maxLength={2000} className="genesis-workflow-input" value={note} onChange={e=>setNote(e.target.value)}/></label><div className="flex flex-wrap gap-3">{request.status==='PENDING_COACH'&&<><button type="button" disabled={busy||!note.trim()} className="genesis-workflow-primary" onClick={()=>void act('APPROVE')}>Aprobar objetivo</button><button type="button" disabled={busy||!note.trim()} className="genesis-workflow-secondary" onClick={()=>void act('REJECT')}>No aprobar</button></>}<button type="button" disabled={busy||!note.trim()} className="genesis-workflow-secondary" onClick={()=>void act('CANCEL')}>Cancelar solicitud</button></div></form>}
   {request?.review_note&&<p><strong>Indicaciones del coach:</strong> {request.review_note}</p>}
   <p className="text-xs">La aprobación actualiza el objetivo y las preferencias para preparar borradores. No cambia automáticamente tu rutina, dieta, fechas, mediciones iniciales ni fotos.</p>
   {state.history.length>0&&<details><summary className="cursor-pointer">Historial de cambios ({state.history.length})</summary><ol className="mt-2 space-y-2">{state.history.map(item=><li key={item.id}>{new Date(item.requested_at).toLocaleDateString('es')} · {statuses[item.status]} · {item.previous_goal}{item.proposed_goal?' → '+item.proposed_goal:''}{item.review_note?' · '+item.review_note:''}</li>)}</ol></details>}
  </div>
 </details>;
}
