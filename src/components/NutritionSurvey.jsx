import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { surveyDraft } from '../utils/nutritionSurvey';
import { legacyFoodPreferences } from '../utils/legacyFoodPreferences';
import { readNutritionCatalog } from '../services/nutritionCatalogService';
import { goalLabel } from '../utils/goalContract.js';
import { createNutritionProposalService } from '../services/nutritionProposalService';

// F2 · Lo que ve el atleta sobre su propuesta (sin cifras ni rationale: eso lo revisa el coach).
const ATHLETE_PROPOSAL_TEXT = {
  PENDING: 'Tu propuesta semanal está pendiente de prepararse. Tu entrenador también puede prepararla.',
  READY: 'Tu propuesta semanal está lista y tu entrenador la revisará antes de aprobarla.',
  REVIEW_REQUIRED: 'Tu entrenador revisará tus datos antes de proponerte un plan.',
  IN_REVIEW: 'Tu entrenador está revisando tu propuesta semanal.',
  CLOSED: 'Tu entrenador ya revisó la propuesta de tu última encuesta.',
  SUPERSEDED: 'Se reemplazó por una encuesta más reciente.',
};
const ATHLETE_BLOCK_TEXT = {
  NO_COACH: 'Todavía no tienes un entrenador asignado: la propuesta se preparará cuando lo tengas.',
  COACH_READ_ONLY: 'Tu entrenador revisará tus respuestas; tu plan actual no incluye propuestas nutricionales automáticas.',
  ASSIGNMENT_MISMATCH: 'Tu entrenador revisará tus respuestas antes de preparar una propuesta.',
  NO_NUTRITION_PROGRAM: 'Tu programa actual no incluye nutrición; tu entrenador decidirá los siguientes pasos.',
  PROGRAM_NOT_WRITABLE: 'Tu programa no está activo ahora; la propuesta se preparará cuando lo esté.',
};
const athleteProposalText = (proposal) => (proposal?.state === 'BLOCKED'
  ? ATHLETE_BLOCK_TEXT[proposal.blockReason] || 'Tu entrenador revisará tus respuestas.'
  : ATHLETE_PROPOSAL_TEXT[proposal?.state] || '');

const fields = [
 ['goal','¿Qué objetivo quieres acordar con tu entrenador?',250],
 ['foods','Alimentos que disfrutas y puedes conseguir (separados por comas)',2000],
 ['allergies','Alergias o intolerancias. Escribe “ninguna” si corresponde',1000],
 ['avoid','Alimentos que prefieres evitar',1000],
 ['schedule','Horarios, presupuesto y tiempo disponible para cocinar',1000],
];
const activityLevels = [
  ['SEDENTARY', 'Sedentaria · actividad cotidiana baja'],
  ['LIGHT', 'Ligera · 1 a 3 sesiones por semana'],
  ['MODERATE', 'Moderada · 3 a 5 sesiones por semana'],
  ['HIGH', 'Alta · 6 a 7 sesiones por semana'],
  ['VERY_HIGH', 'Muy alta · sesiones intensas o dobles'],
];

export default function NutritionSurvey({ athleteId, coach = false, onPrefill }) {
  const { locale } = useLocale();
  const [survey,setSurvey]=useState(null);
  const [draft,setDraft]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [catalog,setCatalog]=useState([]);
  const [catalogError,setCatalogError]=useState('');
  const [ownProposal,setOwnProposal]=useState(null);
  const proposals=useMemo(()=>createNutritionProposalService(supabase),[]);
  const load=useCallback(async()=>{
    const {data,error:failure}=await supabase.rpc('genesis_nutrition_survey',{p_athlete:athleteId ?? null});
    if(failure) { setError('No se pudo cargar la encuesta.'); return; }
    setSurvey(data); setError('');
    if (coach) {
      try { setCatalog(await readNutritionCatalog()); setCatalogError(''); }
      catch { setCatalog([]); setCatalogError('No se pudo cargar el catálogo nutricional verificado.'); }
    } else if (athleteId) {
      const read = await proposals.read(athleteId);
      setOwnProposal(read.ok ? read.data?.proposal ?? null : null);
    }
  },[athleteId,coach,proposals]);
  // F2: tras enviar la encuesta, el motor calcula la propuesta en este navegador y el servidor la valida y la guarda. La tarea
  // del coach ya existe (la creó el servidor al guardar la revisión): si esto falla, el coach puede prepararla desde la ficha.
  async function generateOwnProposal(saved) {
    if (coach || !athleteId) return null;
    try {
      const ownCatalog = await readNutritionCatalog().catch(() => []);
      const result = await proposals.generate({ athleteId, survey: saved, catalog: ownCatalog, foodGroups: legacyFoodPreferences(saved?.legacyPreferences) });
      const proposal = result.ok ? result.data?.proposal ?? null : null;
      setOwnProposal(proposal);
      return result.ok ? proposal : null;
    } catch {
      return null;
    }
  }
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
      if (kind==='SAVE') {
        const proposal = await generateOwnProposal(data);
        if (!coach) setMessage(proposal ? athleteProposalText(proposal) || 'Respuestas enviadas al entrenador.'
          : 'Respuestas enviadas al entrenador. La propuesta automática no se pudo preparar ahora; tu entrenador puede prepararla desde tu ficha.');
      }
    } catch { setError('No se pudo guardar. Recarga la encuesta y revisa si cambió en otra sesión.'); }
    finally {setBusy(false);}
  }
  function prepareProposal() {
    const proposal = surveyDraft(survey,catalog);
    if (!proposal) {
      setError('No se pudo preparar una propuesta segura con los alimentos y restricciones declarados. Revisa la encuesta.');
      return;
    }
    setError('');
    onPrefill(proposal);
  }
  const answers=survey?.latest?.answers;
  const previousFoods=legacyFoodPreferences(survey?.legacyPreferences);
  // La encuesta recoge el objetivo como contexto en texto libre; se precarga con la etiqueta legible del objetivo vigente
  // (nunca con un código interno). Cambiar el objetivo vigente requiere «Cambio de objetivo» con aprobación del coach.
  const defaults={goal:goalLabel(survey?.profileGoal,locale)||'',foods:'',allergies:'',avoid:'',schedule:'',meals:'4',activityLevel:'',trainingSessions:'3'};
  // La respuesta anterior puede traer un código (p. ej., copiada de un cambio de objetivo aprobado): se muestra legible.
  const previous={...defaults,...(answers||{})};
  const values={...previous,goal:goalLabel(previous.goal,locale)||'',...(draft||{})};
  return <section className="my-4 space-y-3 rounded-2xl border border-amber-500/30 bg-[#15120d] p-5 text-white">
    <h2 className="font-bold">{uiText("Encuesta nutricional", locale)}</h2>
    {message && <p role="status" className="text-amber-200">{uiText(message, locale)}</p>}
    {error && <p role="alert">{uiText(error, locale)} <button type="button" onClick={load} className="underline">{uiText("Recargar", locale)}</button></p>}
    {!survey ? <p>{uiText("Cargando encuesta…", locale)}</p> : <>
      <p className="text-sm text-neutral-300">{survey.pending?uiText("Pendiente de respuesta · revisión ", locale)+survey.revision:uiText("Respondida · revisión ", locale)+survey.latest?.revision}</p>
      {!coach && ownProposal && !message ? <p data-testid="own-proposal" data-state={ownProposal.state} className="text-sm text-sky-200">{uiText(athleteProposalText(ownProposal), locale)}</p> : null}
      {!answers && previousFoods.length>0 && <details className="text-sm"><summary className="cursor-pointer">{uiText("Preferencias de la encuesta anterior", locale)}</summary><dl className="mt-3 space-y-3">{previousFoods.map(group=><div key={group.key}><dt className="font-semibold">{uiText(group.label, locale)}</dt><dd className="mt-1 leading-relaxed">{group.foods.map(food=>uiText(food,locale)).join(' · ')}</dd></div>)}</dl></details>}
      {answers && <dl className="space-y-2 text-sm">{fields.map(([key,label])=><div key={key}><dt className="text-neutral-400">{uiText(label, locale)}</dt><dd className="whitespace-pre-wrap break-words">{(key==='goal'?goalLabel(answers[key],locale):answers[key])||uiText("Sin respuesta", locale)}</dd></div>)}<div><dt>{uiText("Nivel de actividad", locale)}</dt><dd>{activityLevels.find(([id])=>id===answers.activityLevel)?.[1]||uiText("Sin respuesta", locale)}</dd></div><div><dt>{uiText("Sesiones por semana", locale)}</dt><dd>{answers.trainingSessions||uiText("Sin respuesta", locale)}</dd></div><div><dt>{uiText("Comidas al día", locale)}</dt><dd>{answers.meals}</dd></div></dl>}
      {coach ? <>
        <p className="text-xs text-neutral-300">{uiText("Para cambiar el objetivo, usa «Cambio de objetivo» en General. Aquí reabres únicamente la encuesta nutricional. Las alergias requieren comprobar cada alimento y su preparación.", locale)}</p>
        {catalogError && <p className="text-xs text-amber-300">{uiText(catalogError, locale)} {uiText("La propuesta conservará esos alimentos para revisión manual.", locale)}</p>}
        {!catalogError && <p className="text-xs text-emerald-200">{uiText("Catálogo USDA disponible: ", locale)}{catalog.length}{uiText(" alimentos básicos verificados.", locale)}</p>}
        {onPrefill && !survey.pending && answers && <button type="button" onClick={prepareProposal} className="rounded-lg bg-amber-200 px-4 py-2 font-bold text-black">{uiText("Preparar propuesta semanal", locale)}</button>}
        <button type="button" disabled={busy||survey.pending} onClick={()=>{if(window.confirm(uiText("¿Solicitar actualización nutricional? Se conserva la respuesta anterior y el plan vigente.", locale))) void action('RESET');}} className="ml-2 rounded-lg border px-3 py-2 disabled:opacity-40">{uiText("Solicitar actualización nutricional", locale)}</button>
      </> : survey.pending ? <form onSubmit={(event)=>{event.preventDefault();void action('SAVE');}} className="space-y-3">
        {fields.map(([key,label,max])=><label key={key} className="block text-sm">{uiText(label, locale)}<textarea required={['goal','foods','allergies'].includes(key)} maxLength={max} value={values[key]} onChange={e=>setDraft({...values,[key]:e.target.value})} className="mt-1 block w-full rounded-lg border border-neutral-700 bg-black p-2" /></label>)}
        <label className="block text-sm">{uiText("Nivel de actividad habitual", locale)}<select required value={values.activityLevel} onChange={e=>setDraft({...values,activityLevel:e.target.value})} className="mt-1 block w-full rounded-lg border border-neutral-700 bg-black p-2"><option value="">{uiText("Selecciona una opción", locale)}</option>{activityLevels.map(([id,label])=><option key={id} value={id}>{uiText(label,locale)}</option>)}</select></label>
        <label className="block text-sm">{uiText("Sesiones de entrenamiento por semana", locale)}<input type="number" min="0" max="14" required value={values.trainingSessions} onChange={e=>setDraft({...values,trainingSessions:e.target.value})} className="mt-1 block w-full rounded-lg border border-neutral-700 bg-black p-2" /></label>
        <label className="block">{uiText("Comidas al día", locale)}<select value={values.meals} onChange={e=>setDraft({...values,meals:e.target.value})} className="ml-2 bg-black p-2">{[2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label>
        <button type="submit" disabled={busy} className="rounded-lg bg-amber-200 px-4 py-2 font-bold text-black">{uiText("Enviar respuestas al entrenador", locale)}</button>
      </form>:<p className="text-sm">{uiText("Si necesitas corregir respuestas, solicita a tu entrenador que reabra la encuesta.", locale)}</p>}
    </>}
  </section>;
}
