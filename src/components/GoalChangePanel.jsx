import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useLocation } from 'react-router-dom';
import { goalClarificationNote, goalLabel, goalOptions, isSameGoal } from '../utils/goalContract.js';
import { generateAfterRevision } from '../services/nutritionProposalService.js';
const statuses={PENDING_ATHLETE:'Pendiente de respuesta del atleta',PENDING_COACH:'Pendiente de revisión del coach',APPROVED:'Objetivo aprobado',REJECTED:'Cambio no aprobado',CANCELLED:'Solicitud cancelada'};
const questions=[['age','Edad','number'],['weight','Peso actual (kg)','number'],['height','Altura (cm)','number'],['injuries','Lesiones o limitaciones actuales','text'],['foods','Alimentos que disfrutas y puedes conseguir','text'],['allergies','Alergias o intolerancias (o “ninguna”)','text'],['avoid','Alimentos que prefieres evitar','text'],['schedule','Horarios, presupuesto y tiempo para cocinar','text']];
const errors={GOAL_CHANGE_STALE:'La solicitud cambió en otra sesión. Recarga y revísala.',GOAL_CHANGE_ALREADY_OPEN:'Ya existe una evaluación pendiente.',GOAL_CHANGE_PROFILE_CHANGED:'El objetivo o la asignación cambió desde la solicitud. Cancélala y solicita una evaluación nueva.',GOAL_CHANGE_ANSWERS_INVALID:'Revisa el objetivo, los datos físicos y las respuestas obligatorias.',GOAL_CHANGE_NOTE_REQUIRED:'Escribe el motivo o las indicaciones antes de continuar.',GOAL_CHANGE_REASSESSMENT_OPEN:'Hay una actualización de evaluación nutricional abierta. Resuélvela antes de solicitar un cambio de objetivo.'};
export default function GoalChangePanel({athleteId,coach=false,onChanged}) {
 return <GoalChangeContent key={athleteId||'own'} athleteId={athleteId} coach={coach} onChanged={onChanged}/>;
}
function GoalChangeContent({athleteId,coach,onChanged}) {
  const { locale } = useLocale();
 const location=useLocation();
 const mutating=useRef(false),sequence=useRef(0);
 const [state,setState]=useState(null),[form,setForm]=useState(null),[note,setNote]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(async()=>{if(mutating.current)return;const ticket=++sequence.current;const r=await supabase.rpc('genesis_goal_change',{p_athlete:athleteId||null});if(ticket!==sequence.current)return;if(r.error){setError('No se pudo cargar el cambio de objetivo.');return;}setState(r.data);setError('');},[athleteId]);
 useEffect(()=>{let active=true;const refresh=()=>{if(active&&document.visibilityState==='visible')void load();};queueMicrotask(refresh);const timer=window.setInterval(refresh,30000);window.addEventListener('focus',refresh);return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',refresh);};},[load,location.key]);
 const request=state?.request,open=['PENDING_ATHLETE','PENDING_COACH'].includes(request?.status);
 const values=form||{...state?.profile,goal:'',foods:'',allergies:'',avoid:'',schedule:'',meals:'4'};
 async function act(action){if(mutating.current)return;mutating.current=true;sequence.current++;setBusy(true);setError('');setMessage('');try{
  const result=await supabase.rpc('genesis_goal_change',{p_athlete:athleteId||null,p_action:action,p_request:request?.id||null,p_revision:request?.revision||null,p_note:note,p_answers:action==='SUBMIT'?{...values,age:Number(values.age),weight:Number(values.weight),height:Number(values.height),meals:String(values.meals)}:null});
  if(result.error)throw result.error;setState(result.data);setForm(null);setNote('');setMessage(action==='REQUEST'?'Evaluación solicitada. El atleta recibirá un aviso.':action==='SUBMIT'?'Evaluación enviada. Tu objetivo actual se conserva hasta la aprobación del coach.':action==='APPROVE'?'Objetivo aprobado. Revisa los ajustes de rutina y nutrición antes de cambiar el plan.':'Decisión guardada y notificada al atleta.');onChanged?.(result.data.profile);
  // F2: aprobar el objetivo inserta una revisión de la encuesta; se prepara su propuesta (o su ficha de revisión) en este paso.
  if(action==='APPROVE'&&coach&&athleteId)await generateAfterRevision(supabase,athleteId);
 }catch(e){setError(errors[e.message]||'No se pudo guardar el cambio. Recarga y revisa la solicitud.');}finally{mutating.current=false;setBusy(false);}}
 if(!state)return error?<p role="alert" className="genesis-workflow-panel">{uiText(error, locale)} <button type="button" onClick={load}>{uiText("Reintentar", locale)}</button></p>:null;
 if(!coach&&!request)return null;
 const update=(key,value)=>setForm({...values,[key]:value});
 return <details className="genesis-workflow-panel" data-testid="goal-change-panel" open={open||!!message}>
  <summary className="cursor-pointer font-bold">{uiText("Cambio de objetivo ", locale)}{request?'· '+uiText(statuses[request.status],locale):''}</summary>
  <div className="mt-4 space-y-4 text-sm">
   <p>{uiText("Objetivo vigente: ", locale)}<strong data-testid="goal-current">{goalLabel(state.profile.goal,locale)||uiText("Sin definir", locale)}</strong>{uiText(". El programa y el historial se conservan durante esta revisión.", locale)}</p>
   {goalClarificationNote(state.profile.goal,locale)&&<p role="note" data-testid="goal-clarification">{goalClarificationNote(state.profile.goal,locale)}</p>}
   {request&&<p><strong>{uiText("Motivo del coach:", locale)}</strong> {request.request_note}</p>}
   {message&&<p role="status">{uiText(message, locale)}</p>}{error&&<p role="alert">{uiText(error, locale)} <button type="button" onClick={load} className="underline">{uiText("Recargar", locale)}</button></p>}
   {coach&&!open&&<form onSubmit={e=>{e.preventDefault();void act('REQUEST');}} className="space-y-3"><label className="block">{uiText("Motivo de la nueva evaluación", locale)}<textarea required maxLength={1000} className="genesis-workflow-input" value={note} onChange={e=>setNote(e.target.value)} placeholder={uiText("Revisar el paso de ganancia muscular a pérdida de grasa…", locale)}/></label><button disabled={busy} className="genesis-workflow-primary" type="submit">{uiText("Solicitar cambio de objetivo", locale)}</button></form>}
   {!coach&&request?.status==='PENDING_ATHLETE'&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void act('SUBMIT');}}>
    <p>{uiText("Revisa los datos de tu evaluación inicial y responde según tu situación actual. Las fotos anteriores se conservan; compartir fotos sigue siendo opcional.", locale)}</p>
    <label className="block">{uiText("Nuevo objetivo propuesto", locale)}<select aria-label={uiText("Nuevo objetivo propuesto", locale)} required className="genesis-workflow-input" value={values.goal||''} onChange={e=>update('goal',e.target.value)}><option value="">{uiText("Selecciona un objetivo", locale)}</option>{goalOptions(locale).map(option=><option key={option.value} value={option.value} disabled={isSameGoal(option.value,request.before_profile.goal)}>{option.label}</option>)}</select></label>
    <div className="grid gap-3 sm:grid-cols-2">{questions.map(([key,label,type])=><label key={key} className="block">{uiText(label, locale)}<input type={type} required={['age','weight','height','foods','allergies'].includes(key)} step={key==='age'?'1':type==='number'?'any':undefined} min={key==='age'?14:key==='weight'?20:key==='height'?50:undefined} max={key==='age'?99:key==='weight'?500:key==='height'?300:undefined} maxLength={['foods','injuries'].includes(key)?2000:1000} value={values[key]??''} className="genesis-workflow-input" onChange={e=>update(key,e.target.value)}/></label>)}</div>
    <label className="block">{uiText("Sexo registrado en la evaluación", locale)}<select className="genesis-workflow-input" value={values.gender||'Masculino'} onChange={e=>update('gender',e.target.value)}><option value="Masculino">{uiText("Masculino", locale)}</option><option value="Femenino">{uiText("Femenino", locale)}</option></select></label>
    <label className="block">{uiText("Comidas al día", locale)}<select className="genesis-workflow-input" value={values.meals} onChange={e=>update('meals',e.target.value)}>{[2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label>
    <button disabled={busy} className="genesis-workflow-primary" type="submit">{uiText("Enviar evaluación al coach", locale)}</button>
   </form>}
   {request?.answers&&<dl className="grid gap-3 sm:grid-cols-2"><div><dt>{uiText("Objetivo anterior", locale)}</dt><dd className="font-semibold">{goalLabel(request.before_profile.goal, locale)||uiText("Sin definir", locale)}</dd></div><div><dt>{uiText("Objetivo propuesto", locale)}</dt><dd className="font-semibold">{goalLabel(request.answers.goal, locale)}</dd></div>{questions.map(([key,label])=><div key={key}><dt>{uiText(label, locale)}</dt><dd className="whitespace-pre-wrap break-words font-semibold">{request.answers[key]||uiText("Sin respuesta", locale)}</dd></div>)}</dl>}
   {coach&&open&&<form className="space-y-3" onSubmit={e=>e.preventDefault()}><label className="block">{uiText("Indicaciones de la revisión", locale)}<textarea required maxLength={2000} className="genesis-workflow-input" value={note} onChange={e=>setNote(e.target.value)}/></label><div className="flex flex-wrap gap-3">{request.status==='PENDING_COACH'&&<><button type="button" disabled={busy||!note.trim()} className="genesis-workflow-primary" onClick={()=>void act('APPROVE')}>{uiText("Aprobar objetivo", locale)}</button><button type="button" disabled={busy||!note.trim()} className="genesis-workflow-secondary" onClick={()=>void act('REJECT')}>{uiText("No aprobar", locale)}</button></>}<button type="button" disabled={busy||!note.trim()} className="genesis-workflow-secondary" onClick={()=>void act('CANCEL')}>{uiText("Cancelar solicitud", locale)}</button></div></form>}
   {request?.review_note&&<p><strong>{uiText("Indicaciones del coach:", locale)}</strong> {request.review_note}</p>}
   <p className="text-xs">{uiText("La aprobación actualiza el objetivo y las preferencias para preparar borradores. No cambia automáticamente tu rutina, dieta, fechas, mediciones iniciales ni fotos.", locale)}</p>
   {state.history.length>0&&<details><summary className="cursor-pointer">{uiText("Historial de cambios (", locale)}{state.history.length})</summary><ol className="mt-2 space-y-2">{state.history.map(item=><li key={item.id}>{new Date(item.requested_at).toLocaleDateString(locale)} · {uiText(statuses[item.status], locale)} · {goalLabel(item.previous_goal, locale)||uiText("Sin definir", locale)}{item.proposed_goal?' → '+goalLabel(item.proposed_goal,locale):''}{item.review_note?' · '+item.review_note:''}</li>)}</ol></details>}
  </div>
 </details>;
}
