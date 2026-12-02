import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardCheck, Dumbbell, Loader2, Utensils, VenusAndMars } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { uiText } from '../i18n/interfaceText.js';
import { goalLabel } from '../utils/goalContract.js';
import { generateAfterRevision } from '../services/nutritionProposalService.js';

const scopes = [
  ['NUTRITION', 'Nutrición', Utensils, 'Preferencias, restricciones, actividad y comidas para una propuesta semanal editable.'],
  ['TRAINING', 'Entrenamiento', Dumbbell, 'Disponibilidad, experiencia, equipamiento y limitaciones para una base de rutina editable.'],
  ['WOMENS_PERFORMANCE', 'Women’s Performance', VenusAndMars, 'Activa una invitación para que la atleta continúe voluntariamente en la aplicación especializada.'],
];
const statuses = {
  PENDING_ATHLETE: 'Pendiente de respuesta del atleta',
  PENDING_COACH: 'Lista para revisión del coach',
  APPROVED: 'Reevaluación aprobada',
  REJECTED: 'Reevaluación no aprobada',
  CANCELLED: 'Solicitud cancelada',
};
const errors = {
  PROTOCOL_REASSESSMENT_ALREADY_OPEN: 'Ya existe una reevaluación pendiente para este atleta.',
  PROTOCOL_REASSESSMENT_STALE: 'La solicitud cambió en otra sesión. Recarga y vuelve a revisar.',
  PROTOCOL_REASSESSMENT_NOTE_REQUIRED: 'Escribe un motivo o unas indicaciones antes de continuar.',
  PROTOCOL_REASSESSMENT_SCOPES_INVALID: 'Selecciona al menos un módulo válido.',
  PROTOCOL_REASSESSMENT_NUTRITION_INVALID: 'Completa los campos nutricionales obligatorios.',
  PROTOCOL_REASSESSMENT_TRAINING_INVALID: 'Completa los campos de entrenamiento obligatorios.',
  PROTOCOL_REASSESSMENT_WOMENS_INVALID: 'Women’s Performance solo puede solicitarse para un perfil femenino y requiere confirmación.',
  PROTOCOL_REASSESSMENT_ASSIGNMENT_CHANGED: 'El atleta ya no está asignado al mismo coach. Crea una nueva solicitud.',
};

const activityLevels = [
  ['SEDENTARY', 'Sedentaria · actividad cotidiana baja'], ['LIGHT', 'Ligera · 1 a 3 sesiones por semana'],
  ['MODERATE', 'Moderada · 3 a 5 sesiones por semana'], ['HIGH', 'Alta · 6 a 7 sesiones por semana'],
  ['VERY_HIGH', 'Muy alta · sesiones intensas o dobles'],
];
const experienceLabels = { BEGINNER: 'Principiante', INTERMEDIATE: 'Intermedia', ADVANCED: 'Avanzada' };
const input = 'mt-1 block w-full rounded-lg border border-neutral-700 bg-black p-2 text-sm text-white';

export default function ProtocolReassessmentPanel({ athleteId, coach = false, athleteGender }) {
  const { locale } = useLocale();
  const [state, setState] = useState(null);
  const [requestNote, setRequestNote] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [selectedScopes, setSelectedScopes] = useState(['NUTRITION', 'TRAINING']);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++sequence.current;
    const result = await supabase.rpc('genesis_protocol_reevaluation', { p_athlete: athleteId ?? null });
    if (ticket !== sequence.current) return;
    if (result.error) { setError('No se pudo cargar la reevaluación.'); return; }
    setState(result.data); setError('');
  }, [athleteId]);

  useEffect(() => { queueMicrotask(() => { void load(); }); }, [load]);
  const request = state?.request;
  const open = ['PENDING_ATHLETE', 'PENDING_COACH'].includes(request?.status);
  const activeScopes = request?.scopes || [];
  const profile = state?.profile || {};
  const values = form || {
    nutrition: { goal: goalLabel(profile.goal, locale) || '', foods: '', allergies: '', avoid: '', schedule: '', meals: '4', activityLevel: '', trainingSessions: '3' },
    training: { experience: 'BEGINNER', daysPerWeek: '3', sessionMinutes: '60', equipment: '', limitations: '' },
    womensPerformance: { openApp: false },
  };
  const setValue = (group, key, value) => setForm({ ...values, [group]: { ...values[group], [key]: value } });
  const toggleScope = (scope) => setSelectedScopes((current) => current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]);

  async function act(action) {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    const args = {
      p_athlete: athleteId ?? null, p_action: action,
      p_request: request?.id ?? null, p_revision: request?.revision ?? null,
      p_scopes: action === 'REQUEST' ? selectedScopes : null,
      p_answers: action === 'SUBMIT' ? values : null,
      p_note: action === 'REQUEST' ? requestNote : reviewNote,
    };
    const result = await supabase.rpc('genesis_protocol_reevaluation', args);
    if (result.error) setError(errors[result.error.message] || 'No se pudo guardar la reevaluación. Recarga e inténtalo nuevamente.');
    else {
      setState(result.data); setForm(null); setRequestNote(''); setReviewNote('');
      setMessage(action === 'REQUEST' ? 'Solicitud enviada al atleta.' : action === 'SUBMIT' ? 'Respuestas enviadas al coach para revisión.' : action === 'APPROVE' ? 'Reevaluación aprobada. La base nutricional quedó lista para preparar un borrador.' : 'Decisión guardada y notificada.');
      // F2: aprobar con nutrición inserta una revisión de la encuesta; se prepara su propuesta en este mismo paso (no en un efecto).
      if (action === 'APPROVE' && coach && athleteId && (request?.scopes || []).includes('NUTRITION')) await generateAfterRevision(supabase, athleteId);
    }
    setBusy(false);
  }

  if (!state) return error ? <p role="alert" className="genesis-workflow-panel">{uiText(error, locale)} <button type="button" className="underline" onClick={() => void load()}>{uiText('Reintentar', locale)}</button></p> : null;
  if (!coach && !request) return null;

  return <details className="genesis-workflow-panel" data-testid="protocol-reevaluation-panel" open={open || !!message}>
    <summary className="flex cursor-pointer items-center gap-2 font-bold"><ClipboardCheck size={17} />{uiText('Reevaluación de protocolo', locale)}{request ? ` · ${uiText(statuses[request.status], locale)}` : ''}</summary>
    <div className="mt-4 space-y-4 text-sm">
      <p>{uiText('Esta evaluación crea una nueva versión. No modifica tu cuenta, registro inicial, fotos, historial ni planes vigentes hasta que el coach la apruebe.', locale)}</p>
      {message ? <p role="status" className="text-emerald-200">{uiText(message, locale)}</p> : null}
      {error ? <p role="alert" className="text-rose-200">{uiText(error, locale)} <button type="button" className="underline" onClick={() => void load()}>{uiText('Recargar', locale)}</button></p> : null}

      {coach && !open ? <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void act('REQUEST'); }}>
        <p className="text-xs text-neutral-300">{uiText('Solicita solo los módulos necesarios. El atleta recibirá una notificación y el material llegará como borrador para tu revisión.', locale)}</p>
        <div className="grid gap-2 md:grid-cols-3">{scopes.map(([key, label, Icon, detail]) => {
          const unavailable = key === 'WOMENS_PERFORMANCE' && athleteGender !== 'Femenino';
          return <label key={key} className={`rounded-xl border p-3 ${unavailable ? 'cursor-not-allowed border-neutral-800 opacity-45' : 'cursor-pointer border-neutral-700'}`}>
            <input type="checkbox" className="mr-2" disabled={unavailable} checked={selectedScopes.includes(key)} onChange={() => toggleScope(key)} />
            <span className="font-bold"><Icon className="mr-1 inline" size={14} />{uiText(label, locale)}</span>
            <span className="mt-2 block text-xs text-neutral-400">{uiText(detail, locale)}</span>
          </label>;
        })}</div>
        <label className="block">{uiText('Motivo e indicaciones para la atleta', locale)}<textarea required maxLength={1000} value={requestNote} onChange={(event) => setRequestNote(event.target.value)} className={input} placeholder={uiText('Ej.: necesitamos actualizar tus comidas, calorías, objetivo o disponibilidad para entrenar.', locale)} /></label>
        <p className="rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-3 text-xs text-cyan-100">{uiText('No reinicia la cuenta: conserva el registro inicial, fotos, historial y planes aprobados. Al aprobar, se crea una nueva versión de los datos seleccionados para que puedas preparar el siguiente borrador.', locale)}</p>
        <button type="submit" disabled={busy || selectedScopes.length === 0} className="genesis-workflow-primary">{busy ? <Loader2 className="mr-2 inline animate-spin" size={14} /> : null}{uiText('Solicitar actualización al atleta', locale)}</button>
      </form> : null}

      {request ? <>
        <div className="rounded-xl border border-neutral-700 bg-black/20 p-3 text-xs"><strong>{uiText('Módulos solicitados:', locale)}</strong> {activeScopes.map((scope) => uiText(scopes.find(([key]) => key === scope)?.[1] || scope, locale)).join(' · ')}<br /><strong>{uiText('Motivo del coach:', locale)}</strong> {request.request_note}</div>

        {!coach && request.status === 'PENDING_ATHLETE' ? <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void act('SUBMIT'); }}>
          {activeScopes.includes('NUTRITION') ? <fieldset className="space-y-3 rounded-xl border border-amber-500/20 p-4"><legend className="px-1 font-bold text-amber-200">{uiText('Nutrición', locale)}</legend>
            <label className="block">{uiText('Objetivo que quieres trabajar', locale)}<input required maxLength={250} className={input} value={values.nutrition.goal} onChange={(event) => setValue('nutrition', 'goal', event.target.value)} /></label>
            <label className="block">{uiText('Alimentos que disfrutas y puedes conseguir', locale)}<textarea required maxLength={2000} className={input} value={values.nutrition.foods} onChange={(event) => setValue('nutrition', 'foods', event.target.value)} /></label>
            <div className="grid gap-3 sm:grid-cols-2"><label>{uiText('Alergias o intolerancias', locale)}<input required maxLength={1000} className={input} value={values.nutrition.allergies} onChange={(event) => setValue('nutrition', 'allergies', event.target.value)} /></label><label>{uiText('Alimentos que prefieres evitar', locale)}<input maxLength={1000} className={input} value={values.nutrition.avoid} onChange={(event) => setValue('nutrition', 'avoid', event.target.value)} /></label></div>
            <label className="block">{uiText('Horarios, presupuesto y tiempo disponible para cocinar', locale)}<textarea maxLength={1000} className={input} value={values.nutrition.schedule} onChange={(event) => setValue('nutrition', 'schedule', event.target.value)} /></label>
            <div className="grid gap-3 sm:grid-cols-3"><label>{uiText('Comidas al día', locale)}<select className={input} value={values.nutrition.meals} onChange={(event) => setValue('nutrition', 'meals', event.target.value)}>{[2, 3, 4, 5, 6].map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label>{uiText('Nivel de actividad habitual', locale)}<select required className={input} value={values.nutrition.activityLevel} onChange={(event) => setValue('nutrition', 'activityLevel', event.target.value)}><option value="">{uiText('Selecciona una opción', locale)}</option>{activityLevels.map(([value, label]) => <option key={value} value={value}>{uiText(label, locale)}</option>)}</select></label><label>{uiText('Sesiones de entrenamiento por semana', locale)}<input required type="number" min="0" max="14" className={input} value={values.nutrition.trainingSessions} onChange={(event) => setValue('nutrition', 'trainingSessions', event.target.value)} /></label></div>
          </fieldset> : null}
          {activeScopes.includes('TRAINING') ? <fieldset className="space-y-3 rounded-xl border border-sky-500/20 p-4"><legend className="px-1 font-bold text-sky-200">{uiText('Entrenamiento', locale)}</legend>
            <div className="grid gap-3 sm:grid-cols-3"><label>{uiText('Experiencia de entrenamiento', locale)}<select className={input} value={values.training.experience} onChange={(event) => setValue('training', 'experience', event.target.value)}><option value="BEGINNER">{uiText('Principiante', locale)}</option><option value="INTERMEDIATE">{uiText('Intermedia', locale)}</option><option value="ADVANCED">{uiText('Avanzada', locale)}</option></select></label><label>{uiText('Días disponibles por semana', locale)}<input required type="number" min="1" max="7" className={input} value={values.training.daysPerWeek} onChange={(event) => setValue('training', 'daysPerWeek', event.target.value)} /></label><label>{uiText('Minutos disponibles por sesión', locale)}<input required type="number" min="20" max="180" step="10" className={input} value={values.training.sessionMinutes} onChange={(event) => setValue('training', 'sessionMinutes', event.target.value)} /></label></div>
            <label className="block">{uiText('Equipamiento disponible', locale)}<textarea required maxLength={1000} className={input} value={values.training.equipment} onChange={(event) => setValue('training', 'equipment', event.target.value)} placeholder={uiText('Gimnasio, mancuernas, bandas, peso corporal…', locale)} /></label><label className="block">{uiText('Lesiones, molestias o limitaciones actuales', locale)}<textarea maxLength={2000} className={input} value={values.training.limitations} onChange={(event) => setValue('training', 'limitations', event.target.value)} /></label>
          </fieldset> : null}
          {activeScopes.includes('WOMENS_PERFORMANCE') ? <fieldset className="space-y-3 rounded-xl border border-fuchsia-500/20 p-4"><legend className="px-1 font-bold text-fuchsia-200">{uiText('Women’s Performance', locale)}</legend><label className="flex gap-2"><input required type="checkbox" checked={values.womensPerformance.openApp} onChange={(event) => setValue('womensPerformance', 'openApp', event.target.checked)} /><span>{uiText('Quiero continuar voluntariamente en Women’s Performance para registrar mis datos de energía, recuperación y síntomas.', locale)}</span></label><p className="text-xs text-neutral-400">{uiText('Esta reevaluación no comparte datos íntimos ni médicos. Tú decides qué resumen compartir con tu coach dentro de Women’s Performance.', locale)}</p></fieldset> : null}
          <button disabled={busy} type="submit" className="genesis-workflow-primary">{busy ? <Loader2 className="mr-2 inline animate-spin" size={14} /> : null}{uiText('Enviar evaluación al coach', locale)}</button>
        </form> : null}

        {request.answers ? <AssessmentSummary request={request} locale={locale} /> : null}
        {coach && open ? <form className="space-y-3" onSubmit={(event) => event.preventDefault()}><label className="block">{uiText('Indicaciones de la revisión', locale)}<textarea required maxLength={2000} className={input} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} /></label><div className="flex flex-wrap gap-2">{request.status === 'PENDING_COACH' ? <><button type="button" disabled={busy || !reviewNote.trim()} className="genesis-workflow-primary" onClick={() => void act('APPROVE')}>{uiText('Aprobar reevaluación', locale)}</button><button type="button" disabled={busy || !reviewNote.trim()} className="genesis-workflow-secondary" onClick={() => void act('REJECT')}>{uiText('No aprobar', locale)}</button></> : null}<button type="button" disabled={busy || !reviewNote.trim()} className="genesis-workflow-secondary" onClick={() => void act('CANCEL')}>{uiText('Cancelar solicitud', locale)}</button></div></form> : null}
        {request.review_note ? <p><strong>{uiText('Indicaciones del coach:', locale)}</strong> {request.review_note}</p> : null}
      </> : null}
      {state.history?.length ? <details><summary className="cursor-pointer text-xs">{uiText('Historial de reevaluaciones', locale)} ({state.history.length})</summary><ol className="mt-2 space-y-1 text-xs text-neutral-400">{state.history.map((item) => <li key={item.id}>{new Date(item.requested_at).toLocaleDateString(locale)} · {uiText(statuses[item.status], locale)} · {(item.scopes || []).join(', ')}</li>)}</ol></details> : null}
    </div>
  </details>;
}

function AssessmentSummary({ request, locale }) {
  const nutrition = request.answers?.nutrition;
  const training = request.answers?.training;
  return <div className="grid gap-3 md:grid-cols-2">
    {nutrition ? <div className="rounded-xl border border-amber-500/20 p-3 text-xs"><strong className="text-amber-200">{uiText('Base nutricional declarada', locale)}</strong><p className="mt-2">{uiText('Objetivo:', locale)} {nutrition.goal}</p><p>{uiText('Alimentos:', locale)} {nutrition.foods}</p><p>{uiText('Actividad:', locale)} {uiText(activityLevels.find(([key]) => key === nutrition.activityLevel)?.[1] || nutrition.activityLevel, locale)} · {nutrition.trainingSessions} {uiText('sesiones por semana', locale)}</p><p>{uiText('Comidas al día:', locale)} {nutrition.meals}</p></div> : null}
    {training ? <div className="rounded-xl border border-sky-500/20 p-3 text-xs"><strong className="text-sky-200">{uiText('Base de entrenamiento declarada', locale)}</strong><p className="mt-2">{uiText('Experiencia:', locale)} {uiText(experienceLabels[training.experience] || training.experience, locale)}</p><p>{uiText('Disponibilidad:', locale)} {training.daysPerWeek} {uiText('días por semana', locale)} · {training.sessionMinutes} {uiText('min', locale)}</p><p>{uiText('Equipamiento:', locale)} {training.equipment}</p>{request.training_base ? <><hr className="my-2 border-neutral-700" /><p><strong>{uiText('Sugerencia para el coach:', locale)}</strong> {uiText(request.training_base.suggestedSplit, locale)}</p><p>{uiText(request.training_base.safetyNote, locale)}</p></> : null}</div> : null}
  </div>;
}
