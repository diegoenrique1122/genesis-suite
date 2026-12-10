// F7.6 · Borrador automático de ENTRENAMIENTO en la ficha del coach (pestaña Entreno). Lee public.genesis_program_drafts:
// estado del servicio, datos usados, semana con sesiones y descansos, explicación versionada del reparto, cambios frente a la
// rutina vigente y cambios pendientes. Editar usa el catálogo y las mismas utilidades de la biblioteca del coach; guardar no
// aprueba; aprobar es explícito (con confirmación) y lo registra el servidor (quién, qué plan y cuándo). Ignición solo lee.
// La biblioteca manual de siempre (abajo) y la rutina enviada por el atleta no cambian.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, Dumbbell, Loader2, Lock, MessageSquare, Pencil, Plus, RefreshCw, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { uiText } from '../i18n/interfaceText.js';
import CoachExerciseLibrary from './CoachExerciseLibrary';
import { exerciseDisplayName } from '../data/coachExerciseCatalog';
import { insertCatalogExercise, updateDraftExercise } from '../utils/coachRoutineDraft';
import { createProgramDraftsService } from '../services/programDraftsService.js';
import {
  DRAFT_TONE, describeDraftService, draftStateLabel, planIssueText, routineChanges, trainingExplanation, trainingInputsUsed, trainingPlanIssue,
  trainingWeek, weekdayName,
} from '../utils/programDrafts.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROUTINE_STATUS = { NEW: 'Sin rutina', APPROVED: 'Aprobada', PENDING_AUDIT: 'Enviada por el atleta para auditoría' };
const writableProgram = (program, now = new Date()) => Boolean(program && ['SCHEDULED', 'ACTIVE'].includes(program.status)
  && program.endsAt && new Date(program.endsAt) > now);
const formatWhen = (value, locale) => {
  if (!value) return '';
  try { return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }
  catch { return ''; }
};
const shortList = (names, locale, max = 6) => (names.length > max
  ? `${names.slice(0, max).join(', ')} ${uiText('y', locale)} ${names.length - max} ${uiText('más', locale)}` : names.join(', '));
const clonePlan = (plan) => JSON.parse(JSON.stringify(Array.isArray(plan) ? plan : []));
const NEW_EXERCISE = { name: 'Nuevo ejercicio', muscle: 'Personalizado', type: 'Adicional', sets: 3, reps: '10', rir: 2, restSets: '90s', technique: 'Coach', execution: '' };

export default function TrainingDraftPanel({ athleteId, athleteUserId = null, focusDraft = null, onApproved, onRequestEvaluation }) {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const service = useMemo(() => createProgramDraftsService(supabase), []);
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | hidden | error
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { tone: 'ok' | 'warn', text }
  const [editing, setEditing] = useState(null); // { plan, day, library: { dayNumber, replaceIndex } | null, dirty }
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState('');
  const panelRef = useRef(null);
  const focusedRef = useRef(false);

  const load = useCallback(async () => {
    const result = await service.read(athleteId, locale);
    if (!result.ok) {
      // Servidor sin F7.6 o sin acceso a esta lectura: la ficha sigue como siempre, sin este panel.
      if (['UNAVAILABLE', 'FORBIDDEN', 'AUTH_REQUIRED'].includes(result.code)) { setStatus('hidden'); return; }
      setLoadError(result.message);
      setStatus('error');
      return;
    }
    setData(result.data);
    setStatus('ready');
  }, [service, athleteId, locale]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const training = data?.training || {};
  const draft = training.draft || null;
  const entry = (Array.isArray(data?.services) ? data.services : []).find((item) => item?.service === 'TRAINING') || null;
  const described = entry ? describeDraftService(entry, locale) : null;
  const state = described?.state || (draft?.state === 'APPROVED' ? 'APPROVED' : null);

  // Enlace de «Hoy» con ?borrador=: se lleva el foco a este panel una sola vez.
  useEffect(() => {
    if (status !== 'ready' || focusedRef.current || !focusDraft || !UUID_RE.test(focusDraft)) return;
    if (focusDraft !== draft?.id && focusDraft !== entry?.ref) return;
    focusedRef.current = true;
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    panelRef.current?.focus({ preventScroll: true });
  }, [status, focusDraft, draft?.id, entry?.ref]);

  if (status === 'loading' || status === 'hidden') return null;
  if (status === 'error') {
    return (
      <section className="mx-auto max-w-4xl rounded-3xl border border-amber-500/30 bg-[#111] p-5 text-sm genesis-text-warning" data-testid="training-draft-panel" data-state="ERROR">
        <p className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" />{loadError}</p>
        <button type="button" onClick={() => { setStatus('loading'); void load(); }} className="mt-3 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold">{uiText('Reintentar', locale)}</button>
      </section>
    );
  }
  if (!state && !draft) return null;

  const access = data?.access || 'VIEWER';
  const editor = access === 'EDITOR';
  const writable = writableProgram(data?.program);
  const openDraft = draft && ['READY', 'REVIEW_REQUIRED'].includes(draft.state) ? draft : null;
  const canAct = editor && writable && openDraft && !busy;
  const current = training.current || {};
  const changes = openDraft ? routineChanges(current.plan, openDraft.plan) : null;
  const week = openDraft ? trainingWeek(editing ? editing.plan : openDraft.plan) : null;
  const approval = (Array.isArray(data?.approvals) ? data.approvals : []).find((item) => item.service === 'TRAINING') || null;
  const others = Array.isArray(training.otherDrafts) ? training.otherDrafts : [];
  const validChat = UUID_RE.test(String(athleteUserId || ''));

  const finish = async (result, okText) => {
    if (result.ok) {
      setNotice({ tone: 'ok', text: okText(result.data) });
    } else {
      const detail = result.detail ? ` ${planIssueText(result.detail, locale)}` : '';
      setNotice({ tone: 'warn', text: `${uiText(result.message, locale)}${detail}` });
    }
    await load();
    setBusy(false);
    return result.ok;
  };

  const save = async () => {
    if (!editing || !openDraft || busy) return;
    const issue = trainingPlanIssue(editing.plan, false);
    if (issue) { setNotice({ tone: 'warn', text: planIssueText(issue, locale) }); return; }
    setBusy(true);
    setNotice(null);
    const result = await service.saveTraining({ athleteId, draftId: openDraft.id, expectedRevision: openDraft.revision, plan: editing.plan, locale });
    if (await finish(result, (saved) => `${uiText('Borrador guardado (revisión', locale)} ${saved?.draft?.revision ?? '—'}). ${uiText('Todavía no está aprobado.', locale)}`)) setEditing(null);
  };

  const approve = async () => {
    if (!openDraft || busy) return;
    const issue = trainingPlanIssue(openDraft.plan, true);
    if (issue) { setNotice({ tone: 'warn', text: planIssueText(issue, locale) }); return; }
    setBusy(true);
    setNotice(null);
    const approvedPlan = openDraft.plan;
    const result = await service.approveTraining({ athleteId, draftId: openDraft.id, expectedRevision: openDraft.revision, note, locale });
    if (await finish(result, () => uiText('Plan de entrenamiento aprobado: el atleta lo ve desde hoy. La rutina anterior quedó guardada.', locale))) {
      setConfirming(false);
      setNote('');
      onApproved?.(approvedPlan);
    }
  };

  const retry = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const result = await service.retry({ athleteId, service: 'TRAINING', locale });
    await finish(result, () => uiText('El borrador vuelve a la cola del servidor. Aparecerá en Hoy cuando esté listo.', locale));
  };

  // ------------------------------------------------------------------------------------------------- edición
  const days = editing ? editing.plan : [];
  const day = editing ? days.find((item) => item.day === editing.day) || days[0] : null;
  const dayIndex = day ? days.indexOf(day) : -1;
  const setPlan = (update) => setEditing((value) => ({ ...value, plan: update(value.plan), dirty: true }));
  const changeDay = (field, value) => setPlan((plan) => plan.map((item, index) => {
    if (index !== dayIndex) return item;
    const next = { ...item };
    if (field === 'week_day') { if (value) next.week_day = Number(value); else delete next.week_day; } else next[field] = value;
    return next;
  }));
  const moveExercise = (from, to) => setPlan((plan) => plan.map((item, index) => {
    if (index !== dayIndex || to < 0 || to >= item.exercises.length) return item;
    const exercises = [...item.exercises];
    const [moved] = exercises.splice(from, 1);
    exercises.splice(to, 0, moved);
    return { ...item, exercises };
  }));
  const removeExercise = (exerciseIndex) => setPlan((plan) => plan.map((item, index) => (index !== dayIndex ? item
    : { ...item, exercises: item.exercises.filter((_, i) => i !== exerciseIndex) })));
  const addCustom = () => {
    setPlan((plan) => plan.map((item, index) => (index !== dayIndex ? item : { ...item, exercises: [...item.exercises, { ...NEW_EXERCISE }] })));
    setEditing((value) => ({ ...value, library: null }));
  };
  const pickCatalog = (entryPicked) => {
    if (!editing?.library) return;
    const { dayNumber, replaceIndex } = editing.library;
    setPlan((plan) => insertCatalogExercise(plan, dayNumber, entryPicked, replaceIndex));
    if (replaceIndex !== null) setEditing((value) => ({ ...value, library: null }));
  };
  const addSession = () => {
    const next = days.length ? Math.max(...days.map((item) => Number(item.day) || 0)) + 1 : 1;
    if (next > 7) return;
    setPlan((plan) => [...plan, { day: next, title: `${uiText('Sesión', locale)} ${next}`, exercises: [] }]);
    setEditing((value) => ({ ...value, day: next, library: { dayNumber: next, replaceIndex: null } }));
  };
  const removeSession = () => {
    if (days.length < 2 || !day) return;
    setPlan((plan) => plan.filter((item) => item.day !== day.day));
    setEditing((value) => ({ ...value, day: days.find((item) => item.day !== day.day)?.day ?? null, library: null }));
  };
  const cancelEdit = () => {
    if (editing?.dirty && !window.confirm(uiText('¿Descartar los cambios sin guardar del borrador?', locale))) return;
    setEditing(null);
  };

  return (
    <section ref={panelRef} tabIndex={-1} aria-labelledby="training-draft-title" data-testid="training-draft-panel" data-state={state || ''}
      className={`mx-auto max-w-4xl rounded-3xl border bg-[#111] p-5 outline-none sm:p-6 ${focusDraft && (focusDraft === draft?.id || focusDraft === entry?.ref) ? 'border-sky-400/60 ring-2 ring-sky-400/30' : 'border-neutral-800'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 id="training-draft-title" className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-white">
          <Dumbbell size={16} className="text-sky-300" aria-hidden="true" />{uiText('Borrador automático de entrenamiento', locale)}
        </h3>
        {state ? <span data-testid="training-draft-state" className={`rounded-full border px-3 py-1 text-[11px] font-bold ${DRAFT_TONE[state] || DRAFT_TONE.CLOSED}`}>{draftStateLabel(state, locale)}</span> : null}
      </div>

      {described?.reason ? <p className="mt-2 text-xs genesis-text-warning">{uiText('Motivo:', locale)} {described.reason}</p> : null}
      {notice ? (
        <p role="status" className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-sm ${notice.tone === 'ok' ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200' : 'border-amber-500/30 bg-amber-500/5 text-amber-200'}`}>
          {notice.tone === 'ok' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> : <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
          <span>{notice.text}</span>
        </p>
      ) : null}

      {state === 'PREPARING' ? (
        <div className="mt-3 space-y-2 text-sm text-neutral-300">
          <p>{uiText('El servidor lo está preparando con las respuestas aprobadas. Puedes cerrar esta página: aparecerá en Hoy cuando esté listo.', locale)}</p>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 text-xs font-bold text-neutral-200"><RefreshCw size={14} aria-hidden="true" />{uiText('Actualizar', locale)}</button>
        </div>
      ) : null}

      {state === 'MISSING_DATA' ? (
        <div className="mt-3 space-y-3 text-sm text-neutral-200" data-testid="training-draft-missing">
          <p>{uiText('Faltan datos indispensables:', locale)} <strong>{described?.missingLabels?.join(', ') || '—'}</strong>.</p>
          <p className="text-xs text-neutral-400">{uiText('Pídeselos al atleta con «Actualizar evaluación» (solo entrenamiento): al aprobar sus respuestas, el borrador se prepara solo.', locale)}</p>
          {editor ? (
            <div className="flex flex-wrap gap-2">
              {onRequestEvaluation ? <button type="button" data-testid="training-draft-request-data" onClick={onRequestEvaluation} className="rounded-lg bg-white px-3 py-2 text-xs font-black text-black">{uiText('Pedir los datos que faltan', locale)}</button> : null}
              {validChat ? <button type="button" onClick={() => navigate(`/chat?con=${athleteUserId}&aclarar=training`)} className="inline-flex items-center gap-2 rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-200"><MessageSquare size={14} aria-hidden="true" />{uiText('Pedir aclaración', locale)}</button> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {state === 'REVIEW_REQUIRED' && !openDraft ? (
        <div className="mt-3 space-y-2 text-sm text-neutral-200">
          <p>{uiText('No hay un plan automático que revisar. Puedes reintentar o preparar la rutina a mano con la biblioteca de ejercicios (abajo).', locale)}</p>
          {editor && writable ? <button type="button" disabled={busy} onClick={() => void retry()} className="inline-flex items-center gap-2 rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}{uiText('Reintentar', locale)}</button> : null}
        </div>
      ) : null}

      {state === 'APPROVED' && approval ? (
        <p className="mt-3 text-sm text-emerald-200" data-testid="training-draft-approved">
          {uiText('Aprobado', locale)} {formatWhen(approval.approvedAt, locale)}{approval.approvedByMe ? ` · ${uiText('por ti', locale)}` : ''}. {uiText('El atleta ve esta rutina desde ese momento.', locale)}
        </p>
      ) : null}

      {openDraft ? (
        <div className="mt-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-neutral-800 bg-black/30 p-4">
              <h4 className="text-[11px] font-black uppercase tracking-wide text-neutral-400">{uiText('Datos usados', locale)}</h4>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                {trainingInputsUsed(openDraft.rationale, locale).map((row) => (
                  <div key={row.label} className="contents"><dt className="text-neutral-400">{row.label}</dt><dd className="text-neutral-100">{row.value}</dd></div>
                ))}
              </dl>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-black/30 p-4" data-testid="training-draft-week">
              <h4 className="text-[11px] font-black uppercase tracking-wide text-neutral-400">{uiText('Semana propuesta', locale)}</h4>
              <ul className="mt-2 space-y-1 text-xs">
                {week.week.map((slot) => (
                  <li key={slot.weekDay} className="flex justify-between gap-2" data-rest={slot.rest ? 'true' : 'false'}>
                    <span className="capitalize text-neutral-400">{weekdayName(slot.weekDay, locale)}</span>
                    <span className={slot.rest ? 'text-neutral-500' : 'text-right text-neutral-100'}>{slot.rest ? uiText('Descanso', locale) : `${slot.session.title} · ${slot.session.exercises} ${uiText('ejercicios', locale)}`}</span>
                  </li>
                ))}
                {week.unassigned.map((session) => (
                  <li key={`u${session.day}`} className="flex justify-between gap-2"><span className="text-neutral-400">{uiText('Sin día fijo', locale)}</span><span className="text-right text-neutral-100">{session.title} · {session.exercises} {uiText('ejercicios', locale)}</span></li>
                ))}
              </ul>
            </div>
          </div>

          <details className="rounded-2xl border border-neutral-800 bg-black/30 p-4" open>
            <summary className="cursor-pointer text-[11px] font-black uppercase tracking-wide text-neutral-400">{uiText('Por qué este reparto', locale)}</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-neutral-200">
              {trainingExplanation(openDraft.rationale, locale).map((line) => <li key={line}>{line}</li>)}
            </ul>
          </details>

          <div className="rounded-2xl border border-neutral-800 bg-black/30 p-4 text-xs text-neutral-200">
            <h4 className="text-[11px] font-black uppercase tracking-wide text-neutral-400">{uiText('Frente a la rutina actual', locale)}</h4>
            <p className="mt-2">{uiText('Rutina actual:', locale)} {uiText(ROUTINE_STATUS[current.routineStatus] || current.routineStatus || 'Sin rutina', locale)} · {uiText('sesiones', locale)}: {changes.daysBefore} → {changes.daysAfter}</p>
            {changes.added.length ? <p className="mt-1">{uiText('Entran:', locale)} {shortList(changes.added, locale)}</p> : null}
            {changes.removed.length ? <p className="mt-1">{uiText('Salen:', locale)} {shortList(changes.removed, locale)}</p> : null}
            <p className="mt-2 text-neutral-400" data-testid="training-draft-pending">
              {openDraft.editCount > 0
                ? `${uiText('Cambios pendientes: editaste este borrador', locale)} (${openDraft.editCount}) · ${formatWhen(openDraft.editedAt, locale)}. ${uiText('Se aprobará tal como está.', locale)}`
                : uiText('Cambios pendientes: ninguno tuyo; es el borrador generado.', locale)}
            </p>
            {others.length ? <p className="mt-2 genesis-text-warning" data-testid="training-draft-others">{uiText('Hay otro borrador abierto de este programa (por ejemplo, uno que editaste antes). Al aprobar uno, el otro queda sustituido.', locale)}</p> : null}
          </div>

          {!editor ? <p className="flex items-center gap-2 text-xs text-neutral-400"><Lock size={13} aria-hidden="true" />{uiText('Solo lectura: tu plan de coach no permite editar ni aprobar rutinas.', locale)}</p> : null}
          {editor && !writable ? <p className="text-xs genesis-text-warning">{uiText('El programa no admite cambios ahora (debe estar programado o activo y dentro de su vigencia).', locale)}</p> : null}

          {editing ? (
            <div className="space-y-3 rounded-2xl border border-sky-500/30 bg-black/40 p-4" data-testid="training-draft-editor">
              <div className="flex flex-wrap gap-2" role="group" aria-label={uiText('Sesiones del borrador', locale)}>
                {days.map((item) => (
                  <button key={item.day} type="button" aria-pressed={item.day === day?.day} onClick={() => setEditing((value) => ({ ...value, day: item.day, library: null }))}
                    className={`rounded-lg border px-3 py-2 text-xs font-bold ${item.day === day?.day ? 'border-white bg-white text-black' : 'border-neutral-700 text-neutral-300'}`}>
                    {uiText('Sesión', locale)} {item.day}{item.week_day ? ` · ${weekdayName(item.week_day, locale)}` : ''}
                  </button>
                ))}
                {days.length < 7 ? <button type="button" onClick={addSession} className="inline-flex items-center gap-1 rounded-lg border border-neutral-700 px-3 py-2 text-xs font-bold text-neutral-200"><Plus size={14} aria-hidden="true" />{uiText('Añadir sesión', locale)}</button> : null}
              </div>
              {day ? (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
                    <label className="text-xs text-neutral-300">{uiText('Título de la sesión', locale)}
                      <input value={day.title} maxLength={80} onChange={(event) => changeDay('title', event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-black px-2 py-2 text-sm text-white" />
                    </label>
                    <label className="text-xs text-neutral-300">{uiText('Día de la semana', locale)}
                      <select value={day.week_day ?? ''} onChange={(event) => changeDay('week_day', event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-black px-2 py-2 text-sm text-white">
                        <option value="">{uiText('Sin día fijo', locale)}</option>
                        {[1, 2, 3, 4, 5, 6, 7].map((value) => <option key={value} value={value}>{weekdayName(value, locale)}</option>)}
                      </select>
                    </label>
                    <button type="button" disabled={days.length < 2} onClick={removeSession} className="self-end rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-bold text-rose-200 disabled:opacity-40">{uiText('Quitar sesión', locale)}</button>
                  </div>
                  <button type="button" onClick={() => setEditing((value) => ({ ...value, library: { dayNumber: day.day, replaceIndex: null } }))} className="genesis-workflow-secondary inline-flex items-center gap-1 text-xs"><Plus size={14} aria-hidden="true" />{uiText('Biblioteca de ejercicios', locale)}</button>
                  {editing.library?.dayNumber === day.day ? (
                    <CoachExerciseLibrary key={`${day.day}:${editing.library.replaceIndex ?? 'add'}`} dayNumber={day.day} exercises={day.exercises || []}
                      replaceIndex={editing.library.replaceIndex} onSelect={pickCatalog} onCustom={addCustom} onClose={() => setEditing((value) => ({ ...value, library: null }))} />
                  ) : null}
                  {(day.exercises || []).map((exercise, index) => (
                    <div key={`${day.day}:${index}`} className="space-y-2 rounded-xl border border-neutral-800 bg-black p-3" data-testid="training-draft-exercise">
                      <div className="flex items-center gap-2">
                        <span className="w-6 text-center text-xs text-neutral-500">{index + 1}</span>
                        <input aria-label={`${uiText('Nombre del ejercicio', locale)} ${index + 1}`} value={exerciseDisplayName(exercise, locale)} maxLength={120}
                          onChange={(event) => setPlan((plan) => updateDraftExercise(plan, dayIndex, index, 'name', event.target.value))}
                          className="min-w-0 flex-1 border-b border-neutral-800 bg-transparent pb-1 text-sm font-bold text-white outline-none focus:border-neutral-500" />
                        <button type="button" aria-label={`${uiText('Subir ejercicio', locale)} ${index + 1}`} disabled={index === 0} onClick={() => moveExercise(index, index - 1)} className="p-1 text-neutral-400 disabled:opacity-30"><ArrowUp size={16} aria-hidden="true" /></button>
                        <button type="button" aria-label={`${uiText('Bajar ejercicio', locale)} ${index + 1}`} disabled={index === day.exercises.length - 1} onClick={() => moveExercise(index, index + 1)} className="p-1 text-neutral-400 disabled:opacity-30"><ArrowDown size={16} aria-hidden="true" /></button>
                        <button type="button" aria-label={`${uiText('Quitar ejercicio', locale)} ${index + 1}`} onClick={() => removeExercise(index)} className="p-1 text-neutral-500 hover:text-rose-400"><X size={16} aria-hidden="true" /></button>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {[['sets', 'Series'], ['reps', 'Reps'], ['rir', 'RIR'], ['restSets', 'Descanso']].map(([field, label]) => (
                          <label key={field} className="text-[10px] font-bold uppercase text-neutral-500">{uiText(label, locale)}
                            <input aria-label={`${uiText(label, locale)} ${index + 1}`} value={exercise[field] ?? ''} maxLength={20}
                              onChange={(event) => setPlan((plan) => updateDraftExercise(plan, dayIndex, index, field, event.target.value))}
                              className="mt-1 w-full rounded border border-neutral-800 bg-neutral-900 p-1.5 text-center text-xs text-white" />
                          </label>
                        ))}
                      </div>
                      <button type="button" onClick={() => setEditing((value) => ({ ...value, library: { dayNumber: day.day, replaceIndex: index } }))} className="genesis-workflow-secondary text-xs">{uiText('Sustituir desde biblioteca', locale)}</button>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button type="button" data-testid="training-draft-save" disabled={busy} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-lg bg-sky-300 px-3 py-2 text-xs font-black text-black disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{uiText('Guardar borrador', locale)}</button>
                <button type="button" disabled={busy} onClick={cancelEdit} className="rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300 disabled:opacity-50">{uiText('Cancelar', locale)}</button>
              </div>
              <p className="text-[11px] text-neutral-500">{uiText('Guardar no aprueba: el atleta sigue con su rutina actual hasta que apruebes.', locale)}</p>
            </div>
          ) : null}

          {canAct && !editing && !confirming ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label={uiText('Acciones del borrador de entrenamiento', locale)}>
              <button type="button" data-testid="training-draft-edit" onClick={() => { setNotice(null); setEditing({ plan: clonePlan(openDraft.plan), day: openDraft.plan?.[0]?.day ?? 1, library: null, dirty: false }); }}
                className="inline-flex items-center gap-2 rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200"><Pencil size={14} aria-hidden="true" />{uiText('Editar', locale)}</button>
              {validChat ? <button type="button" data-testid="training-draft-clarify" onClick={() => navigate(`/chat?con=${athleteUserId}&aclarar=training`)}
                className="inline-flex items-center gap-2 rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-200"><MessageSquare size={14} aria-hidden="true" />{uiText('Pedir aclaración', locale)}</button> : null}
              <button type="button" data-testid="training-draft-approve" onClick={() => { setNotice(null); setConfirming(true); }}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-black text-black"><CheckCircle2 size={14} aria-hidden="true" />{uiText('Aprobar', locale)}</button>
            </div>
          ) : null}

          {confirming && openDraft ? (
            <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-black/40 p-4" data-testid="training-draft-confirm-box">
              <p className="text-sm text-neutral-100">{uiText('Aprobar sustituye la rutina actual del atleta por este plan desde hoy. La rutina anterior queda guardada con el borrador.', locale)}</p>
              <label className="block text-xs text-neutral-300">{uiText('Nota para el registro (opcional)', locale)}
                <textarea value={note} maxLength={4000} rows={2} onChange={(event) => setNote(event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-black p-2 text-sm text-white" />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" data-testid="training-draft-confirm" disabled={busy} onClick={() => void approve()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-black text-black disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{uiText('Confirmar aprobación', locale)}</button>
                <button type="button" disabled={busy} onClick={() => { setConfirming(false); setNote(''); }} className="rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300 disabled:opacity-50">{uiText('Cancelar', locale)}</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
