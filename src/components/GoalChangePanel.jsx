import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useLocation } from 'react-router-dom';
import { GOAL_CODES, goalClarificationNote, goalLabel, isSameGoal } from '../utils/goalContract.js';
import { goalCards, questionErrors, questionnaireText, summaryBlocks } from '../utils/questionnaireChoices.js';
import QuestionnaireForm from './questionnaire/QuestionnaireForm.jsx';
import { QuestionSet } from './questionnaire/QuestionSet.jsx';
import { ChoiceCards, Question } from './questionnaire/QuestionnaireControls.jsx';
import { prepareProposalAfterRevision } from '../services/programDraftsService.js';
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
 // F7.4.B · Sin valores inventados: las comidas ya no vienen marcadas (antes '4'); el sexo sale del perfil o se elige.
 const values=form||{...state?.profile,goal:'',foods:'',allergies:'',avoid:'',schedule:'',meals:''};
 async function act(action){if(mutating.current)return;mutating.current=true;sequence.current++;setBusy(true);setError('');setMessage('');try{
  const result=await supabase.rpc('genesis_goal_change',{p_athlete:athleteId||null,p_action:action,p_request:request?.id||null,p_revision:request?.revision||null,p_note:note,p_answers:action==='SUBMIT'?{...values,age:Number(values.age),weight:Number(values.weight),height:Number(values.height),meals:String(values.meals)}:null});
  if(result.error)throw result.error;setState(result.data);setForm(null);setNote('');setMessage(action==='REQUEST'?'Evaluación solicitada. El atleta recibirá un aviso.':action==='SUBMIT'?'Evaluación enviada. Tu objetivo actual se conserva hasta la aprobación del coach.':action==='APPROVE'?'Objetivo aprobado. Revisa los ajustes de rutina y nutrición antes de cambiar el plan.':'Decisión guardada y notificada al atleta.');onChanged?.(result.data.profile);
  // F2: aprobar el objetivo inserta una revisión de la encuesta; se prepara su propuesta (o su ficha de revisión) en este paso.
  // F7.6: con el procesador activo la prepara el servidor (no se calcula en este navegador).
  if(action==='APPROVE'&&coach&&athleteId)await prepareProposalAfterRevision(supabase,athleteId);
 }catch(e){setError(errors[e.message]||'No se pudo guardar el cambio. Recarga y revisa la solicitud.');}finally{mutating.current=false;setBusy(false);}}
 if(!state)return error?<p role="alert" className="genesis-workflow-panel">{uiText(error, locale)} <button type="button" onClick={load}>{uiText("Reintentar", locale)}</button></p>:null;
 if(!coach&&!request)return null;
 const update=(key,value)=>setForm(current=>({...(current||values),[key]:value}));
 return <details className="genesis-workflow-panel" data-testid="goal-change-panel" open={open||!!message}>
  <summary className="cursor-pointer font-bold">{uiText("Cambio de objetivo ", locale)}{request?'· '+uiText(statuses[request.status],locale):''}</summary>
  <div className="mt-4 space-y-4 text-sm">
   <p>{uiText("Objetivo vigente: ", locale)}<strong data-testid="goal-current">{goalLabel(state.profile.goal,locale)||uiText("Sin definir", locale)}</strong>{uiText(". El programa y el historial se conservan durante esta revisión.", locale)}</p>
   {goalClarificationNote(state.profile.goal,locale)&&<p role="note" data-testid="goal-clarification">{goalClarificationNote(state.profile.goal,locale)}</p>}
   {request&&<p><strong>{uiText("Motivo del coach:", locale)}</strong> {request.request_note}</p>}
   {message&&<p role="status">{uiText(message, locale)}</p>}{error&&<p role="alert">{uiText(error, locale)} <button type="button" onClick={load} className="underline">{uiText("Recargar", locale)}</button></p>}
   {coach&&!open&&<form onSubmit={e=>{e.preventDefault();void act('REQUEST');}} className="space-y-3"><label className="block">{uiText("Motivo de la nueva evaluación", locale)}<textarea required maxLength={1000} className="genesis-workflow-input" value={note} onChange={e=>setNote(e.target.value)} placeholder={uiText("Revisar el paso de ganancia muscular a pérdida de grasa…", locale)}/></label><button disabled={busy} className="genesis-workflow-primary" type="submit">{uiText("Solicitar cambio de objetivo", locale)}</button></form>}
   {!coach&&request?.status==='PENDING_ATHLETE'&&<GoalChangeAthleteForm key={`${request.id}:${request.revision}`} values={values} update={update} beforeGoal={request.before_profile.goal} busy={busy} onSend={()=>act('SUBMIT')} locale={locale}/>}
   {request?.answers&&<dl className="grid gap-3 sm:grid-cols-2"><div><dt>{uiText("Objetivo anterior", locale)}</dt><dd className="font-semibold">{goalLabel(request.before_profile.goal, locale)||uiText("Sin definir", locale)}</dd></div><div><dt>{uiText("Objetivo propuesto", locale)}</dt><dd className="font-semibold">{goalLabel(request.answers.goal, locale)}</dd></div>{questions.map(([key,label])=><div key={key}><dt>{uiText(label, locale)}</dt><dd className="whitespace-pre-wrap break-words font-semibold">{request.answers[key]||uiText("Sin respuesta", locale)}</dd></div>)}</dl>}
   {coach&&open&&<form className="space-y-3" onSubmit={e=>e.preventDefault()}><label className="block">{uiText("Indicaciones de la revisión", locale)}<textarea required maxLength={2000} className="genesis-workflow-input" value={note} onChange={e=>setNote(e.target.value)}/></label><div className="flex flex-wrap gap-3">{request.status==='PENDING_COACH'&&<><button type="button" disabled={busy||!note.trim()} className="genesis-workflow-primary" onClick={()=>void act('APPROVE')}>{uiText("Aprobar objetivo", locale)}</button><button type="button" disabled={busy||!note.trim()} className="genesis-workflow-secondary" onClick={()=>void act('REJECT')}>{uiText("No aprobar", locale)}</button></>}<button type="button" disabled={busy||!note.trim()} className="genesis-workflow-secondary" onClick={()=>void act('CANCEL')}>{uiText("Cancelar solicitud", locale)}</button></div></form>}
   {request?.review_note&&<p><strong>{uiText("Indicaciones del coach:", locale)}</strong> {request.review_note}</p>}
   <p className="text-xs">{uiText("La aprobación actualiza el objetivo y las preferencias para preparar borradores. No cambia automáticamente tu rutina, dieta, fechas, mediciones iniciales ni fotos.", locale)}</p>
   {state.history.length>0&&<details><summary className="cursor-pointer">{uiText("Historial de cambios (", locale)}{state.history.length})</summary><ol className="mt-2 space-y-2">{state.history.map(item=><li key={item.id}>{new Date(item.requested_at).toLocaleDateString(locale)} · {uiText(statuses[item.status], locale)} · {goalLabel(item.previous_goal, locale)||uiText("Sin definir", locale)}{item.proposed_goal?' → '+goalLabel(item.proposed_goal,locale):''}{item.review_note?' · '+item.review_note:''}</li>)}</ol></details>}
  </div>
 </details>;
}

// F7.4.B · Formulario del atleta con el cuestionario de selección: tarjetas con los cuatro objetivos (el vigente no se puede
// elegir, como antes), datos físicos de siempre, preferencias con opciones y «Otro», y resumen editable antes de enviar.
// La carga útil es la misma: {...values, age, weight, height como número, meals como cadena}.
const GOAL_CHANGE_NUTRITION=['foods','allergies','avoid','meals','schedule'];
const GOAL_CHANGE_SUMMARY=['goal','age','weight','height','gender','injuries',...GOAL_CHANGE_NUTRITION];
const numberIn=(value,min,max,integer=false)=>{if(value===''||value===null||value===undefined)return false;const n=Number(value);return Number.isFinite(n)&&n>=min&&n<=max&&(!integer||Number.isInteger(n));};
function goalChangeErrors(values,beforeGoal,locale){
 const t=questionnaireText(locale);
 const errors=questionErrors(values,[...GOAL_CHANGE_NUTRITION,'injuries','gender'],locale);
 if(!GOAL_CODES.includes(values.goal)||isSameGoal(values.goal,beforeGoal))errors.goal=t.goalRequired;
 if(!numberIn(values.age,14,99,true))errors.age=t.rangeInteger(14,99);
 if(!numberIn(values.weight,20,500))errors.weight=t.range(20,500);
 if(!numberIn(values.height,50,300))errors.height=t.range(50,300);
 return errors;
}
const PROFILE_INPUTS=[['age','Edad',{type:'number',step:'1',min:14,max:99}],['weight','Peso actual (kg)',{type:'number',step:'any',min:20,max:500}],['height','Altura (cm)',{type:'number',step:'any',min:50,max:300}],['injuries','Lesiones o limitaciones actuales',{type:'text',maxLength:2000}]];
function GoalChangeAthleteForm({values,update,beforeGoal,busy,onSend,locale}){
 const t=questionnaireText(locale);
 const uid=useId();
 const goals=goalCards(locale).map(card=>{const current=isSameGoal(card.value,beforeGoal);return{...card,disabled:current,note:current?t.currentGoalOption:undefined};});
 const genders=['Masculino','Femenino'].map(value=>({value,title:t.genders[value]}));
 return <QuestionnaireForm testId="goal-change-form" locale={locale} busy={busy} validate={()=>goalChangeErrors(values,beforeGoal,locale)}
  blocks={()=>summaryBlocks(values,GOAL_CHANGE_SUMMARY,locale,{goalAsCode:true})} onSend={onSend} sendLabel={uiText("Enviar evaluación al coach", locale)}>
  {(errors)=><>
   <p>{uiText("Revisa los datos de tu evaluación inicial y responde según tu situación actual. Las fotos anteriores se conservan; compartir fotos sigue siendo opcional.", locale)}</p>
   <Question field="goal" block="goal" value={values.goal||''} testId="goal-change-goal" label={uiText("Nuevo objetivo propuesto", locale)} hint={t.goalHint} error={errors.goal||''} locale={locale}>
    <ChoiceCards name={`${uid}-goal`} options={goals} value={values.goal||''} onChange={value=>update('goal',value)} required layout="grid"/>
   </Question>
   <div className="grid gap-3 sm:grid-cols-2" data-q-block="profile">{PROFILE_INPUTS.map(([key,label,props])=><label key={key} data-q-field={key} className={`block${errors[key]?' genesis-q--invalid':''}`}>{uiText(label, locale)}<input {...props} value={values[key]??''} aria-invalid={errors[key]?'true':undefined} className="genesis-workflow-input" onChange={e=>update(key,e.target.value)}/>{errors[key]?<span className="genesis-q__error block">{errors[key]}</span>:null}</label>)}</div>
   <Question field="gender" block="profile" value={values.gender||''} testId="goal-change-gender" label={uiText("Sexo registrado en la evaluación", locale)} error={errors.gender||''} locale={locale}>
    <ChoiceCards name={`${uid}-gender`} options={genders} value={values.gender||''} onChange={value=>update('gender',value)} required layout="inline"/>
   </Question>
   <QuestionSet fields={GOAL_CHANGE_NUTRITION} values={values} errors={errors} labels={{schedule:'Horarios, presupuesto y tiempo para cocinar'}} locale={locale} testPrefix="goal-change" onChange={update}/>
  </>}
 </QuestionnaireForm>;
}
