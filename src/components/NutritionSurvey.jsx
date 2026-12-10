import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { pendingAllergyTerms, surveyDraft } from '../utils/nutritionSurvey';
import { legacyFoodPreferences } from '../utils/legacyFoodPreferences';
import { readNutritionCatalog } from '../services/nutritionCatalogService';
import { goalLabel } from '../utils/goalContract.js';
import { createNutritionProposalService, recoverPendingProposal } from '../services/nutritionProposalService';
import { reportDeviceTimeZone } from '../services/programDraftsService.js';
import { Link } from 'react-router-dom';
import { evaluationError, missingAnswersComplete, missingAnswersPayload, missingNutritionFields, originLabel } from '../utils/evaluationContract.js';
import { questionErrors, questionnaireText, summaryBlocks } from '../utils/questionnaireChoices.js';
import QuestionnaireForm from './questionnaire/QuestionnaireForm.jsx';
import { QuestionSet } from './questionnaire/QuestionSet.jsx';
import { Question } from './questionnaire/QuestionnaireControls.jsx';
import { QUESTION_SPECS } from './questionnaire/questionSpecs.js';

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
// F7.6 · Con el procesador activo la propuesta la prepara el servidor (aunque se cierre la app): el navegador no la calcula.
const SERVER_PREPARES = Object.freeze({ serverPrepares: true });
const SERVER_SAVED_TEXT = 'Respuestas enviadas al entrenador. Tu propuesta semanal se prepara automáticamente: puedes cerrar la app.';
const SERVER_PENDING_TEXT = 'Tu propuesta semanal se prepara automáticamente: no hace falta que mantengas la app abierta. Tu entrenador la revisará antes de aprobarla.';
const athleteProposalText = (proposal, serverDrafts = false) => (proposal?.state === 'BLOCKED'
  ? ATHLETE_BLOCK_TEXT[proposal.blockReason] || 'Tu entrenador revisará tus respuestas.'
  : serverDrafts && proposal?.state === 'PENDING' ? SERVER_PENDING_TEXT : ATHLETE_PROPOSAL_TEXT[proposal?.state] || '');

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

const ACTIVITY_CODES = activityLevels.map(([id]) => id);
// F7.4.B · Orden de la encuesta por bloques (objetivo, alimentación, actividad, comidas y horarios); mismas claves que antes.
const SURVEY_FIELDS = ['goal', 'foods', 'allergies', 'avoid', 'activityLevel', 'trainingSessions', 'meals', 'schedule'];
const MISSING_LABELS = { goal:'Objetivo', foods:'Alimentos', allergies:'Alergias o intolerancias', avoid:'Alimentos a evitar', schedule:'Horarios y presupuesto', meals:'Comidas al día', activityLevel:'Nivel de actividad', trainingSessions:'Sesiones por semana' };
const validSessions = (value) => /^(0|[1-9]|1[0-4])$/.test(String(value ?? ''));

// Formulario corto: solo la actividad (sin repetir la encuesta). Lo usa el atleta para cambiar una actividad heredada (lo que
// falta se aporta con el formulario universal de datos que faltan). F7.4.B: tarjetas de nivel y sesiones por separado, con la
// respuesta vigente marcada; mismo valor enviado ({ activityLevel, trainingSessions } como antes).
const ACTIVITY_FIELDS = ['activityLevel', 'trainingSessions'];
function ActivityForm({ initial, busy, submitLabel, onSubmit, onCancel, locale }) {
  const [values, setValues] = useState(() => ({
    activityLevel: ACTIVITY_CODES.includes(initial?.activityLevel) ? initial.activityLevel : '',
    trainingSessions: validSessions(initial?.trainingSessions) ? String(initial.trainingSessions) : '',
  }));
  return <div className="space-y-2 rounded-xl border border-sky-500/30 p-3 text-sm">
    <QuestionnaireForm testId="activity-form" locale={locale} busy={busy}
      validate={() => questionErrors(values, ACTIVITY_FIELDS, locale)}
      blocks={() => summaryBlocks(values, ACTIVITY_FIELDS, locale)}
      onSend={() => onSubmit({ activityLevel: values.activityLevel, trainingSessions: values.trainingSessions })}
      sendLabel={uiText(submitLabel, locale)} onCancel={onCancel} cancelLabel={uiText('Cancelar', locale)}>
      {(errors) => <QuestionSet fields={ACTIVITY_FIELDS} values={values} errors={errors} locale={locale} testPrefix="activity"
        onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))} />}
    </QuestionnaireForm>
  </div>;
}

// EVAL.5 · Universal: formulario con SOLO los datos que el cuestionario vigente necesita y la última respuesta no tiene (los
// indica el servidor en survey.missing). Las demás respuestas, la propuesta anterior y el plan vigente no cambian. Un campo que
// esta versión de la app no conoce (pregunta publicada antes que la app) se pide como texto; el servidor lo valida.
// F7.4.B: las preguntas conocidas usan el cuestionario de selección; la carga útil es missingAnswersPayload, como antes.
function MissingForm({ missing, answers, profileGoal, busy, onSubmit, locale }) {
  const t = questionnaireText(locale);
  const [values, setValues] = useState(() => Object.fromEntries(missing.map((field) => [field, field === 'goal' ? goalLabel(profileGoal, locale) || '' : ''])));
  const known = missing.filter((field) => QUESTION_SPECS[field]);
  const extra = missing.filter((field) => !QUESTION_SPECS[field]);
  const set = (field, value) => setValues((current) => ({ ...current, [field]: value }));
  const validate = () => {
    const errors = questionErrors(values, known, locale);
    for (const field of extra) if (!String(values[field] ?? '').trim()) errors[field] = t.required;
    // Misma regla de completitud que antes (espejo del servidor): si todavía faltara algo, se marca su pregunta.
    if (!Object.keys(errors).length && !missingAnswersComplete(answers, values, missing)) {
      for (const field of missing) errors[field] = t.required;
    }
    return errors;
  };
  const blocks = () => [
    ...summaryBlocks(values, known, locale),
    ...(extra.length ? [{ id: 'extra', title: t.blocks.extra, items: extra.map((field) => ({ field, label: uiText(MISSING_LABELS[field] || field, locale), value: values[field] })) }] : []),
  ];
  return <QuestionnaireForm testId="missing-form" dataFields={missing.join(',')} locale={locale} busy={busy} validate={validate} blocks={blocks}
    onSend={() => onSubmit(missingAnswersPayload(values, missing))} sendLabel={uiText('Guardar los datos que faltan', locale)}>
    {(errors) => <>
      <QuestionSet fields={known} values={values} errors={errors} locale={locale} testPrefix="missing" onChange={set}
        previous={known.includes('goal') ? { goal: goalLabel(profileGoal, locale) || '' } : {}} captions={{ goal: t.currentGoal }} />
      {extra.map((field) => <Question key={field} field={field} block="extra" value={String(values[field] ?? '')} testId={`missing-${field}`}
        label={uiText(MISSING_LABELS[field] || field, locale)} error={errors[field] || ''} locale={locale}>
        <input type="text" className="genesis-q__text" maxLength={1000} value={values[field]} aria-label={uiText(MISSING_LABELS[field] || field, locale)}
          onChange={(event) => set(field, event.target.value)} />
      </Question>)}
    </>}
  </QuestionnaireForm>;
}

export default function NutritionSurvey({ athleteId, coach = false, onPrefill, onRequestEvaluation, refreshToken = 0 }) {
  const { locale } = useLocale();
  const [survey,setSurvey]=useState(null);
  const [draft,setDraft]=useState(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [catalog,setCatalog]=useState([]);
  const [catalogError,setCatalogError]=useState('');
  const [ownProposal,setOwnProposal]=useState(null);
  const [changingActivity,setChangingActivity]=useState(false);
  const [serverDrafts,setServerDrafts]=useState(false);
  // Una sola recuperación automática por apertura de la pantalla (nunca en bucle).
  const recoveryTried=useRef(false);
  const proposals=useMemo(()=>createNutritionProposalService(supabase),[]);
  const load=useCallback(async()=>{
    const {data,error:failure}=await supabase.rpc('genesis_nutrition_survey',{p_athlete:athleteId ?? null});
    if(failure) { setError('No se pudo cargar la encuesta.'); return; }
    setSurvey(data); setError('');
    if (coach) {
      try { setCatalog(await readNutritionCatalog()); setCatalogError(''); }
      catch { setCatalog([]); setCatalogError('No se pudo cargar el catálogo nutricional verificado.'); }
      // Aclaraciones de alergias registradas en la propuesta (la precarga manual las aplica y no prepara menú sin ellas).
      if (athleteId) { const read = await proposals.read(athleteId); setOwnProposal(read.ok ? read.data?.proposal ?? null : null); }
    } else if (athleteId) {
      const read = await proposals.read(athleteId);
      const own = read.ok ? read.data?.proposal ?? null : null;
      setOwnProposal(own);
      // Recuperación tras una interrupción: la encuesta se guardó, pero la propuesta de esa revisión quedó pendiente.
      if (own?.state==='PENDING' && own.surveyRevision===data?.latest?.revision && !data.pending && !recoveryTried.current) {
        recoveryTried.current=true;
        // F7.6: con el procesador activo no se recupera aquí: la prepara el servidor (la zona del dispositivo queda informada).
        const report = await reportDeviceTimeZone(supabase);
        if (report.serverDrafts) { setServerDrafts(true); setMessage(SERVER_PENDING_TEXT); return; }
        setMessage('Tu última encuesta quedó guardada y su propuesta estaba pendiente: la estamos preparando ahora…');
        const recovered = await recoverPendingProposal(supabase, athleteId);
        if (recovered.proposal) setOwnProposal(recovered.proposal);
        setMessage(recovered.ok && recovered.proposal?.state!=='PENDING'
          ? ['Recuperamos la propuesta pendiente de tu última encuesta.', athleteProposalText(recovered.proposal)]
          : 'Tu propuesta sigue pendiente. Puedes prepararla ahora o tu entrenador la preparará desde tu ficha.');
      }
    }
  },[athleteId,coach,proposals]);
  // refreshToken: la ficha del coach recarga al cambiar la propuesta (p. ej., tras registrar una aclaración).
  useEffect(()=>{if(!refreshToken) return undefined; let active=true; queueMicrotask(()=>{if(active) void load();}); return()=>{active=false;};},[refreshToken,load]);
  // F2: tras enviar la encuesta, el motor calcula la propuesta en este navegador y el servidor la valida y la guarda. La tarea
  // del coach ya existe (la creó el servidor al guardar la revisión): si esto falla, el coach puede prepararla desde la ficha.
  async function generateOwnProposal(saved) {
    if (coach || !athleteId) return null;
    // F7.6: la zona del dispositivo se informa siempre (el servidor la necesita para fechar la propuesta). Con el procesador
    // activo la propuesta la prepara el servidor aunque se cierre la app; apagado, este navegador la prepara como en F2.
    const report = await reportDeviceTimeZone(supabase, { force: true });
    if (report.serverDrafts) { setServerDrafts(true); return SERVER_PREPARES; }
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
        if (!coach) setMessage(proposal===SERVER_PREPARES ? SERVER_SAVED_TEXT : proposal ? athleteProposalText(proposal) || 'Respuestas enviadas al entrenador.'
          : 'Respuestas enviadas al entrenador. La propuesta automática no se pudo preparar ahora; tu entrenador puede prepararla desde tu ficha.');
      }
    } catch (failure) { setError(evaluationError(failure, 'No se pudo guardar. Recarga la encuesta y revisa si cambió en otra sesión.')); if (/REASSESSMENT_OPEN|GOAL_CHANGE_OPEN|STALE/.test(failure?.message || '')) void load(); }
    finally {setBusy(false);}
  }
  // Preparar a mano la propuesta pendiente de la revisión vigente (si la recuperación automática no pudo).
  async function retryOwnProposal() {
    if(busy||!survey) return;
    setBusy(true); setError('');
    const proposal = await generateOwnProposal(survey);
    setMessage(proposal===SERVER_PREPARES ? SERVER_PENDING_TEXT : proposal && proposal.state!=='PENDING' ? athleteProposalText(proposal) : 'No pudimos preparar tu propuesta ahora. Tu entrenador puede prepararla desde tu ficha.');
    setBusy(false);
  }
  // Actividad heredada de otra revisión: el atleta la confirma (queda registrada en la propuesta) o la cambia.
  async function confirmOwnActivity() {
    if(busy||!ownProposal) return;
    setBusy(true); setError('');
    const result = await proposals.confirmActivity(athleteId, ownProposal);
    if (result.ok) { setOwnProposal(result.data?.proposal ?? ownProposal); setMessage('Actividad confirmada. Gracias.'); }
    else setError(result.message || 'No se pudo confirmar la actividad. Recarga la encuesta.');
    setBusy(false);
  }
  // Cambia o completa solo la actividad: nueva revisión de la encuesta con el resto de respuestas y su propuesta.
  async function saveActivity(activity) {
    if(busy||!survey) return;
    setBusy(true); setError('');
    const result = await proposals.updateActivity(athleteId, survey.revision, activity);
    if (!result.ok) { setError(evaluationError(result.code || result.message, 'No se pudo guardar tu actividad. Recarga la encuesta y revisa si cambió en otra sesión.')); setBusy(false); return; }
    setSurvey(result.data); setChangingActivity(false);
    const proposal = await generateOwnProposal(result.data);
    setMessage(proposal===SERVER_PREPARES ? ['Actividad actualizada.', SERVER_PENDING_TEXT] : proposal && proposal.state!=='PENDING' ? ['Actividad actualizada.', athleteProposalText(proposal)]
      : 'Actividad actualizada. La propuesta quedó pendiente; tu entrenador puede prepararla desde tu ficha.');
    setBusy(false);
  }
  // EVAL.5 · Aporta solo los datos que faltan: nueva revisión con el resto de respuestas intacto y su propuesta.
  async function saveMissing(provided) {
    if(busy||!survey) return;
    setBusy(true); setError('');
    const result = await proposals.completeMissing(athleteId, survey.revision, provided, { previous: answers });
    if (!result.ok) {
      // Si cambió en otra sesión, se recarga el estado vigente y el motivo queda visible (la recarga limpia el error anterior).
      if (/STALE|NOTHING_MISSING|REASSESSMENT_OPEN|GOAL_CHANGE_OPEN/.test(result.code || '')) await load();
      setError(evaluationError(result.code, 'No se pudieron guardar los datos. Recarga la encuesta y revisa si cambió en otra sesión.'));
      setBusy(false); return;
    }
    setSurvey(result.data);
    const proposal = await generateOwnProposal(result.data);
    setMessage(proposal===SERVER_PREPARES ? ['Datos guardados. Tus demás respuestas y tu plan vigente se conservan.', SERVER_PENDING_TEXT] : proposal && proposal.state!=='PENDING' ? ['Datos guardados. Tus demás respuestas y tu plan vigente se conservan.', athleteProposalText(proposal)]
      : 'Datos guardados. La propuesta quedó pendiente; tu entrenador puede prepararla desde tu ficha.');
    setBusy(false);
  }
  function prepareProposal() {
    const proposal = surveyDraft(survey,catalog,ownProposal?.surveyRevision===survey?.latest?.revision ? ownProposal?.allergyClarifications ?? [] : []);
    if (!proposal) {
      setError('No se pudo preparar una propuesta segura con los alimentos y restricciones declarados. Revisa la encuesta.');
      return;
    }
    setError('');
    onPrefill(proposal);
  }
  const answers=survey?.latest?.answers;
  const coachPendingAllergies=coach ? pendingAllergyTerms(answers, ownProposal, survey?.latest?.revision) : [];
  const activitySource=answers?.activitySource ?? null;
  const ownCurrent=Boolean(ownProposal && survey?.latest && ownProposal.surveyRevision===survey.latest.revision);
  // EVAL: con una «Actualización de evaluación» abierta, el atleta responde solo por ese canal (el servidor rechaza los demás).
  const reassessmentOpen=Boolean(survey?.reassessmentOpen);
  const goalChangeOpen=Boolean(survey?.goalChangeOpen);
  // EVAL.5 · Lo que falta lo decide el servidor (misma regla que el resumen de evaluación); sin ese dato, la regla espejo.
  const missingFields=answers ? (Array.isArray(survey?.missing) ? survey.missing : missingNutritionFields(answers)) : [];
  const ownMissing=Boolean(!coach && !reassessmentOpen && survey && !survey.pending && answers && missingFields.length);
  const answeredVersion=answers ? (Number(answers.questionnaireVersion) || (ACTIVITY_CODES.includes(answers.activityLevel) && validSessions(answers.trainingSessions) ? 2 : 1)) : null;
  const formatDate=(value)=>value?new Date(value).toLocaleDateString(locale==='en'?'en-US':'es'):'';
  const previousFoods=legacyFoodPreferences(survey?.legacyPreferences);
  // La encuesta recoge el objetivo como contexto en texto libre; se precarga con la etiqueta legible del objetivo vigente
  // (nunca con un código interno). Cambiar el objetivo vigente requiere «Cambio de objetivo» con aprobación del coach.
  // F7.4.B · Sin valores inventados: comidas y sesiones ya no vienen marcadas (antes '4' y '3'); la persona las elige.
  const defaults={goal:goalLabel(survey?.profileGoal,locale)||'',foods:'',allergies:'',avoid:'',schedule:'',meals:'',activityLevel:'',trainingSessions:''};
  // La respuesta anterior puede traer un código (p. ej., copiada de un cambio de objetivo aprobado): se muestra legible.
  const previous={...defaults,...(answers||{}),goal:goalLabel({...defaults,...(answers||{})}.goal,locale)||''};
  const values={...previous,...(draft||{})};
  // El objetivo precargado sale del perfil cuando la última respuesta no lo trae: se rotula «Tu objetivo vigente».
  const surveyCaptions=answers && Object.prototype.hasOwnProperty.call(answers,'goal') ? {} : { goal: questionnaireText(locale).currentGoal };
  return <section className="my-4 space-y-3 rounded-2xl border border-amber-500/30 bg-[#15120d] p-5 text-white">
    <h2 className="font-bold">{uiText("Encuesta nutricional", locale)}</h2>
    {message && <p role="status" className="text-amber-200">{[].concat(message).map((part)=>uiText(part, locale)).join(' ')}</p>}
    {error && <p role="alert">{uiText(error, locale)} <button type="button" onClick={load} className="underline">{uiText("Recargar", locale)}</button></p>}
    {!survey ? <p>{uiText("Cargando encuesta…", locale)}</p> : <>
      <p className="text-sm text-neutral-300">{survey.pending?uiText("Pendiente de respuesta · revisión ", locale)+survey.revision:uiText("Respondida · revisión ", locale)+survey.latest?.revision}{coach && answers ? ` · ${uiText('cuestionario', locale)} v${answeredVersion} · ${uiText(originLabel(answers.origin), locale)}` : ''}</p>
      {coach && survey.missing?.length ? <p data-testid="survey-missing" className="text-xs text-amber-200">{uiText('Falta en la respuesta vigente:', locale)} {survey.missing.map((field)=>uiText(MISSING_LABELS[field]||field, locale)).join(' · ')}. {uiText('El atleta lo ve en El Arquitecto y puede completar solo esos datos (sus demás respuestas y el plan se conservan). Para revisar otras respuestas, usa «Actualizar evaluación».', locale)}</p> : null}
      {!coach && reassessmentOpen ? <p data-testid="survey-reassessment-open" className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 text-sm text-cyan-100">{uiText('Tu entrenador solicita actualizar tu evaluación. Respóndela desde tu panel principal: tus respuestas anteriores estarán precargadas.', locale)} <Link to="/client" className="font-bold underline">{uiText('Revisar mi evaluación', locale)}</Link></p> : null}
      {!coach && ownProposal && !message ? <p data-testid="own-proposal" data-state={ownProposal.state} className="text-sm text-sky-200">{uiText(athleteProposalText(ownProposal, serverDrafts), locale)}</p> : null}
      {!coach && !serverDrafts && ownCurrent && ownProposal.state==='PENDING' && !survey.pending ? <button type="button" data-testid="own-proposal-retry" disabled={busy} onClick={()=>void retryOwnProposal()} className="rounded-lg border border-sky-400/40 px-3 py-2 text-xs font-bold text-sky-100 disabled:opacity-50">{uiText("Preparar mi propuesta", locale)}</button> : null}
      {!coach && !reassessmentOpen && activitySource && ownCurrent && !survey.pending ? <div data-testid="own-activity-inherited" className="space-y-2 rounded-xl border border-sky-500/30 p-3 text-sm text-sky-100">
        <p>{uiText("Tu actividad se tomó de tu encuesta del ", locale)}{formatDate(activitySource.answeredAt)}{" · "}{uiText("revisión ", locale)}{activitySource.revision}{": "}{uiText(activityLevels.find(([id])=>id===answers.activityLevel)?.[1]||answers.activityLevel, locale)}{answers.trainingSessions?` · ${answers.trainingSessions} ${uiText("sesiones por semana", locale)}`:''}.</p>
        {ownProposal.activityConfirmation ? <p data-testid="own-activity-confirmed" className="text-emerald-200">{uiText("Confirmada el ", locale)}{formatDate(ownProposal.activityConfirmation.at)}.</p>
          : changingActivity ? <ActivityForm initial={answers} busy={busy} submitLabel="Guardar mi actividad" onSubmit={saveActivity} onCancel={()=>setChangingActivity(false)} locale={locale} />
          : <div className="flex flex-wrap gap-2"><span>{uiText("¿Sigue siendo correcta?", locale)}</span>
            <button type="button" disabled={busy} onClick={()=>void confirmOwnActivity()} className="rounded-lg bg-sky-200 px-3 py-1 text-xs font-black text-black disabled:opacity-50">{uiText("Sí, confirmar", locale)}</button>
            <button type="button" disabled={busy} onClick={()=>setChangingActivity(true)} className="rounded-lg border border-sky-400/40 px-3 py-1 text-xs font-bold disabled:opacity-50">{uiText("Cambiar", locale)}</button></div>}
      </div> : null}
      {ownMissing ? <div data-testid="own-survey-missing" className="space-y-2 rounded-xl border border-amber-500/30 p-3 text-sm text-amber-100">
        <p>{uiText("Tu encuesta necesita ahora algunos datos que no tiene:", locale)} {missingFields.map((field)=>uiText(MISSING_LABELS[field]||field, locale)).join(' · ')}. {uiText("Complétalos aquí: no hace falta repetir la encuesta y tus demás respuestas y tu plan vigente se conservan.", locale)}</p>
        {goalChangeOpen ? <p data-testid="own-missing-goal-change" className="text-xs">{uiText("Primero termina el cambio de objetivo en curso; después podrás completar estos datos.", locale)}</p>
          : <MissingForm key={`${survey.revision}:${missingFields.join(',')}`} missing={missingFields} answers={answers} profileGoal={survey.profileGoal} busy={busy} onSubmit={saveMissing} locale={locale} />}
      </div> : null}
      {!answers && previousFoods.length>0 && <details className="text-sm"><summary className="cursor-pointer">{uiText("Preferencias de la encuesta anterior", locale)}</summary><dl className="mt-3 space-y-3">{previousFoods.map(group=><div key={group.key}><dt className="font-semibold">{uiText(group.label, locale)}</dt><dd className="mt-1 leading-relaxed">{group.foods.map(food=>uiText(food,locale)).join(' · ')}</dd></div>)}</dl></details>}
      {answers && <dl className="space-y-2 text-sm">{fields.map(([key,label])=><div key={key}><dt className="text-neutral-400">{uiText(label, locale)}</dt><dd className="whitespace-pre-wrap break-words">{(key==='goal'?goalLabel(answers[key],locale):answers[key])||uiText("Sin respuesta", locale)}</dd></div>)}<div><dt>{uiText("Nivel de actividad", locale)}</dt><dd>{activityLevels.find(([id])=>id===answers.activityLevel)?.[1]||uiText("Sin respuesta", locale)}</dd></div><div><dt>{uiText("Sesiones por semana", locale)}</dt><dd>{answers.trainingSessions||uiText("Sin respuesta", locale)}</dd></div><div><dt>{uiText("Comidas al día", locale)}</dt><dd>{answers.meals}</dd></div></dl>}
      {coach ? <>
        <p className="text-xs text-neutral-300">{uiText("Para pedir datos nuevos, usa «Actualizar evaluación» en General: conserva las respuestas anteriores y el plan vigente. Para cambiar el objetivo, usa «Cambio de objetivo». Las alergias requieren comprobar cada alimento y su preparación.", locale)}</p>
        {catalogError && <p className="text-xs genesis-text-warning">{uiText(catalogError, locale)} {uiText("La propuesta conservará esos alimentos para revisión manual.", locale)}</p>}
        {!catalogError && <p className="text-xs text-emerald-200">{uiText("Catálogo USDA disponible: ", locale)}{catalog.length}{uiText(" alimentos básicos verificados.", locale)}</p>}
        {onPrefill && !survey.pending && answers && (coachPendingAllergies.length
          ? <p data-testid="survey-allergy-pending" className="text-xs text-amber-200">{uiText("Hay alergias no reconocidas sin aclarar: regístralas en la propuesta automática antes de preparar un menú.", locale)}</p>
          : <button type="button" data-testid="survey-manual-draft" onClick={prepareProposal} className="rounded-lg bg-amber-200 px-4 py-2 font-bold text-black">{uiText("Crear borrador manual desde la encuesta", locale)}</button>)}
        {/* EVAL: «Solicitar actualización nutricional» (reabrir la encuesta) se consolida en «Actualizar evaluación» de General. */}
        {onRequestEvaluation ? <button type="button" data-testid="survey-request-evaluation" onClick={onRequestEvaluation} className="ml-2 rounded-lg border px-3 py-2">{uiText("Actualizar evaluación", locale)}</button> : null}
      </> : survey.pending && !reassessmentOpen ? <QuestionnaireForm key={survey.revision} testId="survey-form" locale={locale} busy={busy}
        validate={()=>questionErrors(values, SURVEY_FIELDS, locale)} blocks={()=>summaryBlocks(values, SURVEY_FIELDS, locale)}
        onSend={()=>action('SAVE')} sendLabel={uiText("Enviar respuestas al entrenador", locale)}>
        {(errors)=><QuestionSet fields={SURVEY_FIELDS} values={values} previous={answers ? previous : { goal: previous.goal }} captions={surveyCaptions}
          errors={errors} locale={locale} testPrefix="survey" onChange={(field,value)=>setDraft((current)=>({...(current||{}),[field]:value}))} />}
      </QuestionnaireForm>:reassessmentOpen ? null : <p className="text-sm">{uiText("Si necesitas corregir respuestas, pide a tu entrenador que actualice tu evaluación.", locale)}</p>}
    </>}
  </section>;
}
