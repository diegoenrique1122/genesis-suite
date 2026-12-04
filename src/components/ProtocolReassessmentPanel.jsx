import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ClipboardCheck, Dumbbell, Loader2, Utensils, VenusAndMars } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { uiText } from '../i18n/interfaceText.js';
import { goalLabel } from '../utils/goalContract.js';
import { generateAfterRevision } from '../services/nutritionProposalService.js';
import {
  ATHLETE_INFO_STEPS, FIELD_LABELS, OPEN_STATUSES, REASSESSMENT_REASONS, composeRequestNote, dataToReview, evaluationError,
  answersForScopes, coachNeedsAttention, nextStepInfo, originLabel, prefillAnswers, reasonById,
} from '../utils/evaluationContract.js';

// EVAL · «Actualizar evaluación»: el único flujo para pedir información nueva al atleta en la misma cuenta.
// Reutiliza la solicitud de reevaluación existente (sin tabla ni panel paralelos). No reinicia la cuenta, no toca el alta,
// no borra respuestas ni planes y no cambia el estado global del protocolo. El cambio de objetivo sigue su propio flujo.
const scopes = [
  ['NUTRITION', 'Nutrición', Utensils, 'Preferencias, restricciones, actividad y comidas para una propuesta semanal editable.'],
  ['TRAINING', 'Entrenamiento', Dumbbell, 'Disponibilidad, experiencia, equipamiento y limitaciones para una base de rutina editable.'],
  ['WOMENS_PERFORMANCE', 'Women’s Performance', VenusAndMars, 'Activa una invitación para que la atleta continúe voluntariamente en la aplicación especializada.'],
];
const scopeLabel = (key) => scopes.find(([id]) => id === key)?.[1] || key;
const statuses = {
  PENDING_ATHLETE: 'Pendiente de respuesta del atleta',
  PENDING_COACH: 'Lista para revisión del coach',
  APPROVED: 'Reevaluación aprobada',
  REJECTED: 'Reevaluación no aprobada',
  CANCELLED: 'Solicitud cancelada',
};
const proposalStates = {
  PENDING: 'Pendiente de preparar', READY: 'Borrador listo para revisar', REVIEW_REQUIRED: 'Requiere revisión del coach', BLOCKED: 'Bloqueada',
  SUPERSEDED: 'Reemplazada por una respuesta más reciente', IN_REVIEW: 'En revisión', CLOSED: 'Cerrada',
};
const programStatuses = { PENDING_ACTIVATION: 'Pendiente de activación', SCHEDULED: 'Programado', ACTIVE: 'Activo', PAUSED: 'En pausa' };
const focusLabels = { TRAINING: 'Entrenamiento', NUTRITION: 'Nutrición', BOTH: 'Nutrición + Entrenamiento' };
const activityLevels = [
  ['SEDENTARY', 'Sedentaria · actividad cotidiana baja'], ['LIGHT', 'Ligera · 1 a 3 sesiones por semana'],
  ['MODERATE', 'Moderada · 3 a 5 sesiones por semana'], ['HIGH', 'Alta · 6 a 7 sesiones por semana'],
  ['VERY_HIGH', 'Muy alta · sesiones intensas o dobles'],
];
const experienceLabels = { BEGINNER: 'Principiante', INTERMEDIATE: 'Intermedia', ADVANCED: 'Avanzada' };
const input = 'mt-1 block w-full rounded-lg border border-neutral-700 bg-black p-2 text-sm text-white';
// Pares de color con sustituto en el tema claro (index.css): cian, ámbar-200, esmeralda, rojo y neutros.
const tones = {
  info: 'border-cyan-500/30 bg-cyan-500/5 text-cyan-100',
  warn: 'border-amber-500/30 bg-amber-500/5 text-amber-200',
  action: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200',
  ok: 'border-emerald-500/20 bg-emerald-500/5 text-emerald-200',
  muted: 'border-neutral-700 bg-black/20 text-neutral-300',
};
const KEPT = 'Se conserva todo: cuenta, alta inicial, fotos, historial, respuestas anteriores, planes aprobados y plan vigente. Nada se borra ni se reinicia, y el estado global del protocolo no cambia.';
const RELOAD_CODES = /ALREADY_OPEN|STALE|REPLACE_FORBIDDEN|SUBMIT_FORBIDDEN/;

function openGoalChange() {
  const panel = document.querySelector('[data-testid="goal-change-panel"]');
  if (!panel) return;
  panel.open = true;
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  panel.querySelector('summary')?.focus();
}

export default function ProtocolReassessmentPanel({ athleteId, coach = false, athleteGender, athleteName = '', initialScope = null, onOpenNutrition }) {
  const { locale } = useLocale();
  const location = useLocation();
  const [state, setState] = useState(null);
  const [requestNote, setRequestNote] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const presetReason = initialScope === 'training' ? 'TRAINING_DATA' : initialScope === 'nutrition' ? 'NUTRITION_UPDATE' : '';
  const [reasonId, setReasonId] = useState(presetReason);
  const [selectedScopes, setSelectedScopes] = useState(reasonById(presetReason)?.scopes || ['NUTRITION', 'TRAINING']);
  const [composerMode, setComposerMode] = useState('REQUEST');
  const [confirming, setConfirming] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const sequence = useRef(0);
  const mutating = useRef(false);
  const panelRef = useRef(null);
  const formRef = useRef(null);

  // keepError: tras una acción rechazada se vuelve a leer el estado sin borrar el mensaje que explica el rechazo.
  const load = useCallback(async ({ keepError = false } = {}) => {
    if (mutating.current) return;
    const ticket = ++sequence.current;
    const result = await supabase.rpc('genesis_protocol_reevaluation', { p_athlete: athleteId ?? null });
    if (ticket !== sequence.current) return;
    if (result.error) { setError('No se pudo cargar la evaluación. Comprueba tu conexión y vuelve a intentarlo.'); return; }
    setState(result.data);
    if (!keepError) setError('');
  }, [athleteId]);

  // Pestaña antigua: se vuelve a leer al recuperar el foco y cada 30 s (sin tocar lo que el usuario está escribiendo).
  useEffect(() => {
    let active = true;
    const refresh = () => { if (active && document.visibilityState === 'visible') void load(); };
    queueMicrotask(refresh);
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [load, location.key]);

  // Desde Nutrición se llega con el alcance preseleccionado: se lleva la vista al panel una vez cargado.
  const loaded = Boolean(state);
  useEffect(() => {
    if (initialScope && loaded) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [initialScope, loaded]);

  const request = state?.request;
  const open = OPEN_STATUSES.includes(request?.status);
  const activeScopes = request?.scopes || [];
  const evaluation = state?.evaluation || null;
  const step = nextStepInfo(evaluation?.nextStep);
  const missing = evaluation?.survey?.missing || [];
  const goalChangeOpen = Boolean(evaluation?.goalChange);
  const profile = state?.profile || {};
  const prefilled = prefillAnswers(state?.previous, { goalText: goalLabel(profile.goal, locale) || '' });
  prefilled.nutrition.goal = goalLabel(prefilled.nutrition.goal, locale) || prefilled.nutrition.goal;
  const values = form || prefilled;
  const setValue = (group, key, value) => setForm({ ...values, [group]: { ...values[group], [key]: value } });
  const toggleScope = (scope) => { setConfirming(false); setSelectedScopes((current) => current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]); };
  const chooseReason = (id) => { setConfirming(false); setReasonId(id); const chosen = reasonById(id); if (chosen) setSelectedScopes(chosen.scopes); };
  const reason = reasonById(reasonId);
  const composedNote = composeRequestNote(reason ? uiText(reason.label, locale) : '', requestNote);
  const sendableScopes = selectedScopes.filter((scope) => !(scope === 'NUTRITION' && goalChangeOpen) && !(scope === 'WOMENS_PERFORMANCE' && athleteGender !== 'Femenino'));
  const composing = coach && (!open || composerMode === 'REPLACE');

  async function act(action) {
    if (busy || mutating.current) return;
    mutating.current = true; sequence.current += 1;
    setBusy(true); setError(''); setMessage('');
    const compose = action === 'REQUEST' || action === 'REPLACE';
    const args = {
      p_athlete: athleteId ?? null, p_action: action,
      p_request: action === 'REQUEST' ? null : request?.id ?? null, p_revision: action === 'REQUEST' ? null : request?.revision ?? null,
      p_scopes: compose ? sendableScopes : null,
      p_answers: action === 'SUBMIT' ? answersForScopes(values, activeScopes) : null,
      p_note: compose ? composedNote : reviewNote,
    };
    let reload = null;
    try {
      const result = await supabase.rpc('genesis_protocol_reevaluation', args);
      if (result.error) {
        setError(evaluationError(result.error, 'No se pudo guardar. Recarga e inténtalo nuevamente.'));
        // Otra pestaña ya abrió, respondió o reemplazó la solicitud: se muestra la vigente para continuar con ella.
        // (Sin `return`: la relectura va después del `finally` y un `return` aquí la saltaría.)
        if (RELOAD_CODES.test(result.error.message || '')) { setConfirming(false); setComposerMode('REQUEST'); reload = { keepError: true }; }
      } else {
        setState(result.data); setForm(null); setRequestNote(''); setReviewNote(''); setConfirming(false); setComposerMode('REQUEST'); setAnswering(false);
        setMessage({
          REQUEST: 'Solicitud enviada. El atleta recibirá un solo aviso y verá sus respuestas anteriores precargadas.',
          REPLACE: 'Solicitud reemplazada. La anterior quedó cancelada con nota y el atleta recibió un solo aviso nuevo.',
          SUBMIT: 'Evaluación enviada. Tu entrenador la revisará; tu plan vigente sigue igual mientras tanto.',
          APPROVE: 'Evaluación aprobada. Se guardó como nueva revisión; las anteriores se conservan. Prepara la propuesta desde Nutrición.',
        }[action] || 'Decisión guardada y notificada.');
        // F2: aprobar con nutrición inserta una revisión de la encuesta; se prepara su propuesta en este mismo paso (no en un efecto).
        // Después se vuelve a leer para que el siguiente paso refleje la propuesta ya preparada.
        if (action === 'APPROVE' && coach && athleteId && (request?.scopes || []).includes('NUTRITION')) { await generateAfterRevision(supabase, athleteId); reload = {}; }
      }
    } finally {
      mutating.current = false;
      setBusy(false);
    }
    if (reload) await load(reload);
  }

  if (!state) return error ? <p role="alert" className="genesis-workflow-panel">{uiText(error, locale)} <button type="button" className="underline" onClick={() => void load()}>{uiText('Reintentar', locale)}</button></p> : null;
  // Atleta sin solicitud abierta: el panel solo aparece si hay un paso pendiente que conviene conocer (no bloquea la plataforma).
  const athleteInfo = !coach && !open && ATHLETE_INFO_STEPS.includes(evaluation?.nextStep) && Boolean(step?.athlete);
  if (!coach && !request && !athleteInfo) return null;

  const plan = evaluation?.program;
  const proposal = evaluation?.proposal;
  const planLine = [
    plan ? `${uiText('Programa', locale)}: ${uiText(programStatuses[plan.status] || plan.status, locale)} · ${uiText(focusLabels[plan.focus] || plan.focus, locale)}${plan.endsAt ? ` · ${uiText('vence', locale)} ${new Date(plan.endsAt).toLocaleDateString(locale)}` : ''}` : uiText('Sin programa activo o programado.', locale),
    proposal ? `${uiText('Propuesta', locale)}: ${uiText(proposalStates[proposal.state] || proposal.state, locale)}` : uiText('Sin propuesta nutricional.', locale),
  ];
  const survey = evaluation?.survey;

  return <details ref={panelRef} className="genesis-workflow-panel" data-testid="protocol-reevaluation-panel" data-next-step={evaluation?.nextStep || ''} open={open || !!message || !!initialScope || athleteInfo || (coach && coachNeedsAttention(evaluation?.nextStep))}>
    <summary className="flex cursor-pointer items-center gap-2 font-bold"><ClipboardCheck size={17} aria-hidden="true" />{uiText('Actualizar evaluación', locale)}{request ? ` · ${uiText(statuses[request.status], locale)}` : ''}</summary>
    <div className="mt-4 space-y-4 text-sm">
      {message ? <p role="status" className="text-emerald-200">{uiText(message, locale)}</p> : null}
      {error ? <p role="alert" className="text-red-300">{uiText(error, locale)} <button type="button" className="underline" onClick={() => void load()}>{uiText('Recargar', locale)}</button></p> : null}

      {!coach && request?.status === 'PENDING_ATHLETE' ? <div data-testid="reevaluation-athlete-banner" className={`rounded-xl border p-4 ${tones.info}`}>
        <p className="font-bold">{uiText('Actualiza tu evaluación', locale)}</p>
        <p className="mt-1">{uiText(nextStepInfo('REASSESSMENT_PENDING_ATHLETE').athlete, locale)}</p>
        {!answering ? <button type="button" data-testid="reevaluation-review-own" className="genesis-workflow-primary mt-3" onClick={() => { setAnswering(true); queueMicrotask(() => formRef.current?.querySelector('input,select,textarea')?.focus()); }}>{uiText('Revisar mi evaluación', locale)}</button> : null}
      </div> : null}
      {athleteInfo ? <div data-testid="evaluation-next-step" className={`rounded-xl border p-3 ${tones[step.tone] || tones.muted}`}>
        <p>{uiText(step.athlete, locale)}</p>
        {(evaluation.nextStep === 'SURVEY_PENDING' || evaluation.nextStep === 'COMPLETE_MISSING') && plan?.open ? <Link to="/client/arquitecto" className="mt-2 inline-block font-bold underline">{evaluation.nextStep === 'COMPLETE_MISSING' ? uiText('Completar los datos que faltan', locale) : uiText('Abrir El Arquitecto', locale)}</Link> : null}
        {evaluation.nextStep === 'GOAL_CHANGE_OPEN' ? <button type="button" className="mt-2 font-bold underline" onClick={openGoalChange}>{uiText('Ir a «Cambio de objetivo»', locale)}</button> : null}
      </div> : null}

      {coach && evaluation ? <div data-testid="evaluation-status" className={`rounded-xl border p-3 ${tones[step?.tone] || tones.muted}`}>
        <p className="font-bold">{step ? uiText(step.coach, locale) : uiText('Estado de la evaluación no disponible.', locale)}</p>
        <ul className="mt-2 space-y-1 text-xs">
          <li>{survey?.answeredRevision
            ? `${uiText('Encuesta nutricional', locale)}: ${uiText('revisión', locale)} ${survey.answeredRevision} · ${uiText('cuestionario', locale)} v${survey.answeredVersion}${survey.answeredVersion < evaluation.questionnaireVersion ? ` (${uiText('vigente', locale)} v${evaluation.questionnaireVersion})` : ''} · ${uiText(originLabel(survey.origin), locale)} · ${new Date(survey.answeredAt).toLocaleDateString(locale)}`
            : uiText('Encuesta nutricional sin responder.', locale)}</li>
          {missing.length ? <li data-testid="evaluation-missing">{uiText('Falta en la respuesta vigente:', locale)} {missing.map((field) => uiText(FIELD_LABELS[field] || field, locale)).join(' · ')}</li> : null}
          {planLine.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          {step?.action === 'NUTRITION_TAB' && onOpenNutrition ? <button type="button" data-testid="evaluation-open-nutrition" className="genesis-workflow-secondary text-xs" onClick={onOpenNutrition}>{uiText('Abrir Nutrición', locale)}</button> : null}
          {step?.action === 'GOAL_CHANGE' ? <button type="button" className="genesis-workflow-secondary text-xs" onClick={openGoalChange}>{uiText('Ir a «Cambio de objetivo»', locale)}</button> : null}
        </div>
      </div> : null}

      {composing && !confirming ? <form className="space-y-3" data-testid="reevaluation-compose" onSubmit={(event) => { event.preventDefault(); if (sendableScopes.length && composedNote.trim()) setConfirming(true); }}>
        <p className="text-xs text-neutral-300">{composerMode === 'REPLACE' ? uiText('Reemplazar la solicitud abierta: la actual quedará cancelada con nota y el atleta recibirá un solo aviso nuevo.', locale) : uiText('Pide solo lo necesario. El atleta recibirá un aviso y verá sus respuestas anteriores precargadas; al aprobar se crea una nueva revisión.', locale)}</p>
        <fieldset className="space-y-2">
          <legend className="font-bold">{uiText('¿Qué necesitas del atleta?', locale)}</legend>
          {REASSESSMENT_REASONS.map((item) => <label key={item.id} className="flex items-start gap-2"><input type="radio" name="reevaluation-reason" value={item.id} checked={reasonId === item.id} onChange={() => chooseReason(item.id)} className="mt-1" /><span>{uiText(item.label, locale)}</span></label>)}
          <p className="text-xs text-neutral-400">{uiText('¿Cambiar el objetivo? Usa «Cambio de objetivo»: tiene su propia evaluación y solo cambia al aprobarlo.', locale)} <button type="button" className="underline" onClick={openGoalChange}>{uiText('Ir a «Cambio de objetivo»', locale)}</button></p>
        </fieldset>
        <div className="grid gap-2 md:grid-cols-3">{scopes.map(([key, label, Icon, detail]) => {
          const unavailable = (key === 'WOMENS_PERFORMANCE' && athleteGender !== 'Femenino') || (key === 'NUTRITION' && goalChangeOpen);
          return <label key={key} className={`rounded-xl border p-3 ${unavailable ? 'cursor-not-allowed border-neutral-800 opacity-45' : 'cursor-pointer border-neutral-700'}`}>
            <input type="checkbox" className="mr-2" disabled={unavailable} checked={!unavailable && selectedScopes.includes(key)} onChange={() => toggleScope(key)} />
            <span className="font-bold"><Icon className="mr-1 inline" size={14} aria-hidden="true" />{uiText(label, locale)}</span>
            <span className="mt-2 block text-xs text-neutral-400">{key === 'NUTRITION' && goalChangeOpen ? uiText('No disponible mientras haya un cambio de objetivo abierto.', locale) : uiText(detail, locale)}</span>
          </label>;
        })}</div>
        <label className="block">{uiText('Indicaciones para el atleta', locale)}<textarea maxLength={900} value={requestNote} onChange={(event) => { setConfirming(false); setRequestNote(event.target.value); }} className={input} placeholder={uiText('Ej.: revisa tus comidas y tu actividad de las últimas semanas.', locale)} /></label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" data-testid="reevaluation-review-request" disabled={busy || sendableScopes.length === 0 || !composedNote.trim()} className="genesis-workflow-primary">{uiText('Revisar antes de enviar', locale)}</button>
          {composerMode === 'REPLACE' ? <button type="button" className="genesis-workflow-secondary" onClick={() => { setComposerMode('REQUEST'); setConfirming(false); }}>{uiText('Volver a la solicitud abierta', locale)}</button> : null}
        </div>
        {!composedNote.trim() ? <p className="text-xs text-neutral-400">{uiText('Elige un motivo o escribe unas indicaciones para continuar.', locale)}</p> : null}
      </form> : null}

      {composing && confirming ? <section data-testid="reevaluation-confirm" aria-label={uiText('Confirmar solicitud', locale)} className={`space-y-2 rounded-xl border p-4 ${tones.info}`}>
        <p className="font-bold">{composerMode === 'REPLACE' ? uiText('Confirma el reemplazo', locale) : uiText('Confirma la solicitud', locale)}</p>
        <dl className="grid gap-2 text-xs sm:grid-cols-[max-content_1fr]">
          <dt className="font-bold">{uiText('Atleta', locale)}</dt><dd>{athleteName || '—'}</dd>
          <dt className="font-bold">{uiText('Alcance', locale)}</dt><dd>{sendableScopes.map((scope) => uiText(scopeLabel(scope), locale)).join(' · ')}</dd>
          <dt className="font-bold">{uiText('Motivo', locale)}</dt><dd className="whitespace-pre-wrap break-words">{composedNote}</dd>
          <dt className="font-bold">{uiText('Datos a revisar', locale)}</dt><dd><ul className="space-y-1">{dataToReview(sendableScopes, missing).map((group) => <li key={group.scope}><strong>{uiText(scopeLabel(group.scope), locale)}:</strong> {group.fields.map((field) => `${uiText(field.label, locale)}${field.missing ? ` (${uiText('falta', locale)})` : ''}`).join(' · ')}</li>)}</ul></dd>
          <dt className="font-bold">{uiText('Se conserva', locale)}</dt><dd>{uiText(KEPT, locale)}</dd>
          <dt className="font-bold">{uiText('Estado del plan', locale)}</dt><dd>{planLine.join(' · ')}. {uiText('El plan vigente sigue igual hasta que apruebes y selecciones una nueva versión.', locale)}</dd>
        </dl>
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" data-testid="reevaluation-send" disabled={busy} className="genesis-workflow-primary" onClick={() => void act(composerMode)}>{busy ? <Loader2 className="mr-2 inline animate-spin" size={14} aria-hidden="true" /> : null}{composerMode === 'REPLACE' ? uiText('Confirmar reemplazo', locale) : uiText('Confirmar y enviar', locale)}</button>
          <button type="button" disabled={busy} className="genesis-workflow-secondary" onClick={() => setConfirming(false)}>{uiText('Volver a editar', locale)}</button>
        </div>
      </section> : null}

      {request && (open || coach) ? <div className="rounded-xl border border-neutral-700 bg-black/20 p-3 text-xs"><strong>{uiText('Módulos solicitados:', locale)}</strong> {activeScopes.map((scope) => uiText(scopeLabel(scope), locale)).join(' · ')}<br /><strong>{uiText('Motivo del coach:', locale)}</strong> {request.request_note}{!open ? <><br /><strong>{uiText('Estado:', locale)}</strong> {uiText(statuses[request.status], locale)}</> : null}</div> : null}

      {!coach && request?.status === 'PENDING_ATHLETE' && answering ? <form ref={formRef} data-testid="reevaluation-athlete-form" className="space-y-4" onSubmit={(event) => { event.preventDefault(); void act('SUBMIT'); }}>
        <p className="text-xs text-neutral-300">{state.previous?.nutrition ? `${uiText('Tus respuestas anteriores están precargadas', locale)} (${uiText('revisión', locale)} ${state.previous.nutrition.revision}, ${new Date(state.previous.nutrition.answeredAt).toLocaleDateString(locale)}). ${uiText('Revisa y corrige lo que haya cambiado.', locale)}` : uiText('Responde según tu situación actual.', locale)}</p>
        {activeScopes.includes('NUTRITION') ? <fieldset className="space-y-3 rounded-xl border border-amber-500/20 p-4"><legend className="px-1 font-bold text-amber-200">{uiText('Nutrición', locale)}</legend>
          <Field text={uiText('Objetivo que quieres trabajar', locale)} missing={missing.includes('goal')} locale={locale}><input required maxLength={250} className={input} value={values.nutrition.goal} onChange={(event) => setValue('nutrition', 'goal', event.target.value)} /></Field>
          <Field text={uiText('Alimentos que disfrutas y puedes conseguir', locale)} missing={missing.includes('foods')} locale={locale}><textarea required maxLength={2000} className={input} value={values.nutrition.foods} onChange={(event) => setValue('nutrition', 'foods', event.target.value)} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field text={uiText('Alergias o intolerancias', locale)} missing={missing.includes('allergies')} locale={locale}><input required maxLength={1000} className={input} value={values.nutrition.allergies} onChange={(event) => setValue('nutrition', 'allergies', event.target.value)} /></Field>
            <Field text={uiText('Alimentos que prefieres evitar', locale)} missing={missing.includes('avoid')} locale={locale}><input maxLength={1000} className={input} value={values.nutrition.avoid} onChange={(event) => setValue('nutrition', 'avoid', event.target.value)} /></Field>
          </div>
          <Field text={uiText('Horarios, presupuesto y tiempo disponible para cocinar', locale)} missing={missing.includes('schedule')} locale={locale}><textarea maxLength={1000} className={input} value={values.nutrition.schedule} onChange={(event) => setValue('nutrition', 'schedule', event.target.value)} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field text={uiText('Comidas al día', locale)} missing={missing.includes('meals')} locale={locale}><select required className={input} value={values.nutrition.meals} onChange={(event) => setValue('nutrition', 'meals', event.target.value)}><option value="">{uiText('Selecciona una opción', locale)}</option>{[2, 3, 4, 5, 6].map((item) => <option key={item} value={String(item)}>{item}</option>)}</select></Field>
            <Field text={uiText('Nivel de actividad habitual', locale)} missing={missing.includes('activityLevel')} locale={locale}><select required className={input} value={values.nutrition.activityLevel} onChange={(event) => setValue('nutrition', 'activityLevel', event.target.value)}><option value="">{uiText('Selecciona una opción', locale)}</option>{activityLevels.map(([value, label]) => <option key={value} value={value}>{uiText(label, locale)}</option>)}</select></Field>
            <Field text={uiText('Sesiones de entrenamiento por semana', locale)} missing={missing.includes('trainingSessions')} locale={locale}><input required type="number" min="0" max="14" className={input} value={values.nutrition.trainingSessions} onChange={(event) => setValue('nutrition', 'trainingSessions', event.target.value)} /></Field>
          </div>
        </fieldset> : null}
        {activeScopes.includes('TRAINING') ? <fieldset className="space-y-3 rounded-xl border border-cyan-500/20 p-4"><legend className="px-1 font-bold text-cyan-200">{uiText('Entrenamiento', locale)}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field text={uiText('Experiencia de entrenamiento', locale)} locale={locale}><select required className={input} value={values.training.experience} onChange={(event) => setValue('training', 'experience', event.target.value)}><option value="">{uiText('Selecciona una opción', locale)}</option><option value="BEGINNER">{uiText('Principiante', locale)}</option><option value="INTERMEDIATE">{uiText('Intermedia', locale)}</option><option value="ADVANCED">{uiText('Avanzada', locale)}</option></select></Field>
            <Field text={uiText('Días disponibles por semana', locale)} locale={locale}><input required type="number" min="1" max="7" className={input} value={values.training.daysPerWeek} onChange={(event) => setValue('training', 'daysPerWeek', event.target.value)} /></Field>
            <Field text={uiText('Minutos disponibles por sesión', locale)} locale={locale}><input required type="number" min="20" max="180" step="10" className={input} value={values.training.sessionMinutes} onChange={(event) => setValue('training', 'sessionMinutes', event.target.value)} /></Field>
          </div>
          <Field text={uiText('Equipamiento disponible', locale)} locale={locale}><textarea required maxLength={1000} className={input} value={values.training.equipment} onChange={(event) => setValue('training', 'equipment', event.target.value)} placeholder={uiText('Gimnasio, mancuernas, bandas, peso corporal…', locale)} /></Field>
          <Field text={uiText('Lesiones, molestias o limitaciones actuales', locale)} locale={locale}><textarea maxLength={2000} className={input} value={values.training.limitations} onChange={(event) => setValue('training', 'limitations', event.target.value)} /></Field>
        </fieldset> : null}
        {activeScopes.includes('WOMENS_PERFORMANCE') ? <fieldset className="space-y-3 rounded-xl border border-fuchsia-500/20 p-4"><legend className="px-1 font-bold">{uiText('Women’s Performance', locale)}</legend><label className="flex gap-2"><input required type="checkbox" checked={values.womensPerformance.openApp} onChange={(event) => setValue('womensPerformance', 'openApp', event.target.checked)} /><span>{uiText('Quiero continuar voluntariamente en Women’s Performance para registrar mis datos de energía, recuperación y síntomas.', locale)}</span></label><p className="text-xs text-neutral-400">{uiText('Esta reevaluación no comparte datos íntimos ni médicos. Tú decides qué resumen compartir con tu coach dentro de Women’s Performance.', locale)}</p></fieldset> : null}
        <p className="text-xs text-neutral-400">{uiText('Tu historial, tus fotos y tu plan vigente se conservan. Tu entrenador revisará tus respuestas antes de preparar una propuesta.', locale)}</p>
        <button disabled={busy} type="submit" data-testid="reevaluation-submit" className="genesis-workflow-primary">{busy ? <Loader2 className="mr-2 inline animate-spin" size={14} aria-hidden="true" /> : null}{uiText('Enviar evaluación al coach', locale)}</button>
      </form> : null}
      {!coach && request?.status === 'PENDING_COACH' ? <p className={`rounded-xl border p-3 ${tones.info}`}>{uiText(nextStepInfo('REASSESSMENT_PENDING_COACH').athlete, locale)}</p> : null}

      {request?.answers && (coach || open) ? <AssessmentSummary request={request} locale={locale} /> : null}
      {coach && open && composerMode !== 'REPLACE' ? <form className="space-y-3" onSubmit={(event) => event.preventDefault()}>
        <label className="block">{uiText('Indicaciones de la revisión', locale)}<textarea maxLength={2000} className={input} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} /></label>
        <div className="flex flex-wrap gap-2">
          {request.status === 'PENDING_COACH' ? <><button type="button" data-testid="reevaluation-approve" disabled={busy || !reviewNote.trim()} className="genesis-workflow-primary" onClick={() => void act('APPROVE')}>{uiText('Aprobar evaluación', locale)}</button><button type="button" disabled={busy || !reviewNote.trim()} className="genesis-workflow-secondary" onClick={() => void act('REJECT')}>{uiText('No aprobar', locale)}</button></> : null}
          {request.status === 'PENDING_ATHLETE' ? <button type="button" data-testid="reevaluation-replace" disabled={busy} className="genesis-workflow-secondary" onClick={() => { setComposerMode('REPLACE'); setConfirming(false); setSelectedScopes(activeScopes); setReasonId(''); }}>{uiText('Reemplazar solicitud', locale)}</button> : null}
          <button type="button" data-testid="reevaluation-cancel" disabled={busy || !reviewNote.trim()} className="genesis-workflow-secondary" onClick={() => void act('CANCEL')}>{uiText('Cancelar solicitud', locale)}</button>
        </div>
        {!reviewNote.trim() ? <p className="text-xs text-neutral-400">{uiText('Escribe unas indicaciones para aprobar, no aprobar o cancelar. Aprobar guarda una nueva revisión; no cambia el plan vigente.', locale)}</p> : null}
      </form> : null}
      {request?.review_note && (coach || !open) ? <p><strong>{uiText('Indicaciones del coach:', locale)}</strong> {request.review_note}</p> : null}
      {state.history?.length ? <details><summary className="cursor-pointer text-xs">{uiText('Historial de evaluaciones', locale)} ({state.history.length})</summary><ol className="mt-2 space-y-1 text-xs text-neutral-400">{state.history.map((item) => <li key={item.id}>{new Date(item.requested_at).toLocaleDateString(locale)} · {uiText(statuses[item.status], locale)} · {(item.scopes || []).map((scope) => uiText(scopeLabel(scope), locale)).join(', ')}{item.review_note ? ` · ${item.review_note}` : ''}</li>)}</ol></details> : null}
    </div>
  </details>;
}

function Field({ text, missing = false, locale, children }) {
  return <label className="block">{text}{children}{missing ? <span className="mt-1 block text-xs font-bold text-amber-200">{uiText('Falta en tu respuesta anterior: complétalo.', locale)}</span> : null}</label>;
}

// EV-15: solo se muestran los módulos solicitados. Una solicitud guardada antes de EVAL.5 pudo almacenar la precarga de un
// módulo no pedido; no se presenta como respuesta del atleta.
function AssessmentSummary({ request, locale }) {
  const scopes = Array.isArray(request.scopes) ? request.scopes : [];
  const nutrition = scopes.includes('NUTRITION') ? request.answers?.nutrition : null;
  const training = scopes.includes('TRAINING') ? request.answers?.training : null;
  return <div className="grid gap-3 md:grid-cols-2">
    {nutrition ? <div className="rounded-xl border border-amber-500/20 p-3 text-xs"><strong className="text-amber-200">{uiText('Base nutricional declarada', locale)}</strong><p className="mt-2">{uiText('Objetivo:', locale)} {nutrition.goal}</p><p>{uiText('Alimentos:', locale)} {nutrition.foods}</p><p>{uiText('Alergias:', locale)} {nutrition.allergies}</p><p>{uiText('Actividad:', locale)} {uiText(activityLevels.find(([key]) => key === nutrition.activityLevel)?.[1] || nutrition.activityLevel, locale)} · {nutrition.trainingSessions} {uiText('sesiones por semana', locale)}</p><p>{uiText('Comidas al día:', locale)} {nutrition.meals}</p></div> : null}
    {training ? <div className="rounded-xl border border-cyan-500/20 p-3 text-xs"><strong className="text-cyan-200">{uiText('Base de entrenamiento declarada', locale)}</strong><p className="mt-2">{uiText('Experiencia:', locale)} {uiText(experienceLabels[training.experience] || training.experience, locale)}</p><p>{uiText('Disponibilidad:', locale)} {training.daysPerWeek} {uiText('días por semana', locale)} · {training.sessionMinutes} {uiText('min', locale)}</p><p>{uiText('Equipamiento:', locale)} {training.equipment}</p>{request.training_base ? <><hr className="my-2 border-neutral-700" /><p><strong>{uiText('Sugerencia para el coach:', locale)}</strong> {uiText(request.training_base.suggestedSplit, locale)}</p><p>{uiText(request.training_base.safetyNote, locale)}</p></> : null}</div> : null}
  </div>;
}
