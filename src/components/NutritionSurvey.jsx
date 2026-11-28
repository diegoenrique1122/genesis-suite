import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { surveyDraft } from '../utils/nutritionSurvey';
import { legacyFoodPreferences } from '../utils/legacyFoodPreferences';

const fields = [
 ['goal','¿Qué objetivo quieres acordar con tu entrenador?',250],
 ['foods','Alimentos que disfrutas y puedes conseguir (separados por comas)',2000],
 ['allergies','Alergias o intolerancias. Escribe “ninguna” si corresponde',1000],
 ['avoid','Alimentos que prefieres evitar',1000],
 ['schedule','Horarios, presupuesto y tiempo disponible para cocinar',1000],
];

export default function NutritionSurvey({ athleteId, coach = false, onPrefill }) {
  const { locale } = useLocale();
  const [survey,setSurvey]=useState(null);
  const [draft,setDraft]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const load=useCallback(async()=>{
    const {data,error:failure}=await supabase.rpc('genesis_nutrition_survey',{p_athlete:athleteId ?? null});
    if(failure) { setError('No se pudo cargar la encuesta.'); return; }
    setSurvey(data); setError('');
  },[athleteId]);
  useEffect(()=>{let active=true; queueMicrotask(()=>{if(active) void load();}); return()=>{active=false;};},[load]);
  async function action(kind) {
    if(busy) return;
    setBusy(true); setError('');
    try {
      const {data,error:failure}=await supabase.rpc('genesis_nutrition_survey',{
        p_athlete:athleteId ?? null,p_action:kind,p_revision:survey.revision,p_answers:kind==='SAVE'?values:null,
      });
      if(failure) throw failure;
      setSurvey(data); setDraft(null); setMessage(kind==='RESET'?'Se solicitó una nueva encuesta.':'Respuestas enviadas al entrenador.');
    } catch { setError('No se pudo guardar. Recarga la encuesta y revisa si cambió en otra sesión.'); }
    finally {setBusy(false);}
  }
  const answers=survey?.latest?.answers;
  const previousFoods=legacyFoodPreferences(survey?.legacyPreferences);
  const values=draft ?? answers ?? {goal:survey?.profileGoal||'',foods:'',allergies:'',avoid:'',schedule:'',meals:'4'};
  return <section className="my-4 space-y-3 rounded-2xl border border-amber-500/30 bg-[#15120d] p-5 text-white">
    <h2 className="font-bold">{uiText("Encuesta nutricional", locale)}</h2>
    {message && <p role="status" className="text-amber-200">{uiText(message, locale)}</p>}
    {error && <p role="alert">{uiText(error, locale)} <button type="button" onClick={load} className="underline">{uiText("Recargar", locale)}</button></p>}
    {!survey ? <p>{uiText("Cargando encuesta…", locale)}</p> : <>
      <p className="text-sm text-neutral-300">{survey.pending?uiText("Pendiente de respuesta · revisión ", locale)+survey.revision:uiText("Respondida · revisión ", locale)+survey.latest?.revision}</p>
      {!answers && previousFoods.length>0 && <details className="text-sm"><summary className="cursor-pointer">{uiText("Preferencias de la encuesta anterior", locale)}</summary><dl className="mt-3 space-y-3">{previousFoods.map(group=><div key={group.key}><dt className="font-semibold">{uiText(group.label, locale)}</dt><dd className="mt-1 leading-relaxed">{group.foods.map(food=>uiText(food,locale)).join(' · ')}</dd></div>)}</dl></details>}
      {answers && <dl className="space-y-2 text-sm">{fields.map(([key,label])=><div key={key}><dt className="text-neutral-400">{uiText(label, locale)}</dt><dd className="whitespace-pre-wrap break-words">{answers[key]||uiText("Sin respuesta", locale)}</dd></div>)}<div><dt>{uiText("Comidas al día", locale)}</dt><dd>{answers.meals}</dd></div></dl>}
      {coach ? <>
        <p className="text-xs text-neutral-300">{uiText("Para cambiar el objetivo, usa «Cambio de objetivo» en General. Aquí reabres únicamente la encuesta nutricional. Las alergias requieren comprobar cada alimento y su preparación.", locale)}</p>
        {onPrefill && !survey.pending && answers && <button type="button" onClick={()=>onPrefill(surveyDraft(survey))} className="rounded-lg bg-amber-200 px-4 py-2 font-bold text-black">{uiText("Preparar borrador desde respuestas", locale)}</button>}
        <button type="button" disabled={busy||survey.pending} onClick={()=>{if(window.confirm(uiText("¿Solicitar una nueva encuesta? Se conserva la respuesta anterior y el plan vigente.", locale))) void action('RESET');}} className="ml-2 rounded-lg border px-3 py-2 disabled:opacity-40">{uiText("Solicitar nueva encuesta", locale)}</button>
      </> : survey.pending ? <form onSubmit={(event)=>{event.preventDefault();void action('SAVE');}} className="space-y-3">
        {fields.map(([key,label,max])=><label key={key} className="block text-sm">{uiText(label, locale)}<textarea required={['goal','foods','allergies'].includes(key)} maxLength={max} value={values[key]} onChange={e=>setDraft({...values,[key]:e.target.value})} className="mt-1 block w-full rounded-lg border border-neutral-700 bg-black p-2" /></label>)}
        <label className="block">{uiText("Comidas al día", locale)}<select value={values.meals} onChange={e=>setDraft({...values,meals:e.target.value})} className="ml-2 bg-black p-2">{[2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label>
        <button type="submit" disabled={busy} className="rounded-lg bg-amber-200 px-4 py-2 font-bold text-black">{uiText("Enviar respuestas al entrenador", locale)}</button>
      </form>:<p className="text-sm">{uiText("Si necesitas corregir respuestas, solicita a tu entrenador que reabra la encuesta.", locale)}</p>}
    </>}
  </section>;
}
