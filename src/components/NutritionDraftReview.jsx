// F7.6 · Borrador automático de NUTRICIÓN: lo que el coach necesita para revisarlo y aprobarlo, dentro de «Versiones del plan
// nutricional». Estado del servicio y motivo, respuestas usadas, resumen semanal (objetivos, comidas, horas sin asignar),
// cambios pendientes y plan actual. Editar abre el editor de El Arquitecto; Pedir aclaración abre el chat con un borrador
// editable; Aprobar (con confirmación) hace en el servidor enviar, aprobar y seleccionar: con un plan vigente la versión queda
// PROGRAMADA y el actual sigue hasta su fecha. El cálculo, sus razones y alertas siguen en la propuesta automática (debajo).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, Lock, MessageSquare, Pencil, RefreshCw, Utensils } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { uiText } from '../i18n/interfaceText.js';
import { goalLabel } from '../utils/goalContract.js';
import { createProgramDraftsService } from '../services/programDraftsService.js';
import { DRAFT_TONE, describeDraftService, draftStateLabel, nutritionWeekSummary, weekdayName } from '../utils/programDrafts.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ANSWERS = [['goal', 'Objetivo'], ['meals', 'Comidas al día'], ['activityLevel', 'Nivel de actividad'], ['trainingSessions', 'Sesiones por semana'],
  ['foods', 'Alimentos preferidos'], ['allergies', 'Alergias o intolerancias'], ['avoid', 'Alimentos a evitar'], ['schedule', 'Horarios y presupuesto']];
const ACTIVITY = { SEDENTARY: 'Sedentaria', LIGHT: 'Ligera', MODERATE: 'Moderada', HIGH: 'Alta', VERY_HIGH: 'Muy alta' };
const PROFILE_FIELDS = new Set(['goal', 'age', 'weight', 'height', 'sex', 'gender', 'activityLevel']);
const SURVEY_FIELDS = new Set(['survey', 'foods', 'mealsPerDay']);
const zoneOptions = () => {
  try { return typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []; } catch { return []; }
};
const fmt = (value, locale) => (Number.isFinite(value) ? new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-ES', { maximumFractionDigits: 0 }).format(value) : '—');

// Objetivos diarios: energía y macronutrientes (P = proteína, C = carbohidratos, G/F = grasa).
const macroLine = (targets, locale) => `${fmt(targets.calories, locale)} kcal · P ${fmt(targets.protein, locale)} g · C ${fmt(targets.carbs, locale)} g · ${locale === 'en' ? 'F' : 'G'} ${fmt(targets.fat, locale)} g`;

export default function NutritionDraftReview({ athleteId, athleteUserId = null, focusDraft = null, data, planService, onEdit, onChanged, onRequestEvaluation }) {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const service = useMemo(() => createProgramDraftsService(supabase), []);
  const [read, setRead] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | hidden | error
  const [loadError, setLoadError] = useState('');
  const [summary, setSummary] = useState(null); // { key, value }
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState('');
  const [zone, setZone] = useState('');
  const panelRef = useRef(null);
  const focusedRef = useRef(false);
  const dataVersions = data?.versions;
  const versions = useMemo(() => (Array.isArray(dataVersions) ? dataVersions : []), [dataVersions]);
  // La lectura se repite cuando el panel de versiones recarga tras editar, enviar o aprobar (cambia revisión o estado).
  const versionStamp = versions.map((v) => `${v.id}:${v.draft_revision}:${v.status}`).join('|');

  const load = useCallback(async () => {
    const result = await service.read(athleteId, locale);
    if (!result.ok) {
      if (['UNAVAILABLE', 'FORBIDDEN', 'AUTH_REQUIRED'].includes(result.code)) { setStatus('hidden'); return; }
      setLoadError(result.message);
      setStatus('error');
      return;
    }
    setRead(result.data);
    setStatus('ready');
  }, [service, athleteId, locale]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load, versionStamp]);

  const entry = (Array.isArray(read?.services) ? read.services : []).find((item) => item?.service === 'NUTRITION') || null;
  const described = entry ? describeDraftService(entry, locale) : null;
  const state = described?.state || null;
  const nutrition = read?.nutrition || null;
  const versionId = nutrition?.proposal?.versionId || (UUID_RE.test(String(entry?.ref || '')) ? entry.ref : null);
  const version = versions.find((item) => item.id === versionId) || null;
  const summaryKey = version ? `${version.id}:${version.draft_revision}` : null;

  // Resumen semanal del borrador (mismas lecturas que el editor de El Arquitecto).
  useEffect(() => {
    if (!summaryKey || !planService || summary?.key === summaryKey) return undefined;
    let active = true;
    planService.loadDraftForm(version.id)
      .then((loaded) => { if (active) setSummary({ key: summaryKey, value: nutritionWeekSummary(loaded.form) }); })
      .catch(() => { if (active) setSummary({ key: summaryKey, value: null }); });
    return () => { active = false; };
  }, [summaryKey, planService, version?.id, summary?.key]);

  useEffect(() => {
    if (status !== 'ready' || focusedRef.current || !focusDraft || !UUID_RE.test(focusDraft)) return;
    if (focusDraft !== versionId && focusDraft !== entry?.ref) return;
    focusedRef.current = true;
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    panelRef.current?.focus({ preventScroll: true });
  }, [status, focusDraft, versionId, entry?.ref]);

  if (status === 'loading' || status === 'hidden') return null;
  if (status === 'error') {
    return (
      <div className="mt-4 rounded-2xl border border-amber-500/30 p-4 text-sm genesis-text-warning" data-testid="nutrition-draft-review" data-state="ERROR">
        <p className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" />{loadError}</p>
        <button type="button" onClick={() => { setStatus('loading'); void load(); }} className="mt-3 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold">{uiText('Reintentar', locale)}</button>
      </div>
    );
  }
  if (!state || !nutrition) return null;

  const editor = read.access === 'EDITOR';
  const program = read.program;
  const writable = Boolean(program && ['SCHEDULED', 'ACTIVE'].includes(program.status) && program.endsAt && new Date(program.endsAt) > new Date());
  const reviewable = state === 'READY' && version && ['DRAFT', 'PENDING_REVIEW'].includes(version.status);
  const canAct = editor && writable && reviewable && !busy;
  const missing = described?.missing || [];
  const answers = nutrition.answers && typeof nutrition.answers === 'object' ? nutrition.answers : null;
  const active = versions.find((item) => item.id === data?.plan?.active_version_id) || null;
  const approval = (Array.isArray(read.approvals) ? read.approvals : []).find((item) => item.service === 'NUTRITION') || null;
  const week = summary?.key === summaryKey ? summary.value : null;
  const validChat = UUID_RE.test(String(athleteUserId || ''));
  const answerText = (key) => {
    const value = answers?.[key];
    if (key === 'goal') return goalLabel(value, locale) || (value ? String(value) : '');
    if (key === 'activityLevel') return value ? uiText(ACTIVITY[value] || String(value), locale) : '';
    return value === null || value === undefined ? '' : String(value).slice(0, 200);
  };

  const finish = async (result, okText) => {
    setNotice(result.ok ? { tone: 'ok', text: okText(result.data) } : { tone: 'warn', text: uiText(result.message, locale) });
    await load();
    if (result.ok || result.refresh) onChanged?.();
    setBusy(false);
    return result.ok;
  };

  const approve = async () => {
    if (!canAct) return;
    setBusy(true);
    setNotice(null);
    const result = await service.approveNutrition({ athleteId, versionId: version.id, expectedRevision: version.draft_revision, note, locale });
    const ok = await finish(result, (value) => (value?.effectiveMode === 'SCHEDULED'
      ? `${uiText('Versión', locale)} ${value.versionNumber} ${uiText('aprobada y programada: empieza el', locale)} ${value.effectiveFrom}. ${uiText('Hasta entonces sigue vigente el plan actual.', locale)}`
      : `${uiText('Versión', locale)} ${value?.versionNumber ?? ''} ${uiText('aprobada y seleccionada: el atleta la ve desde', locale)} ${value?.effectiveFrom ?? ''}.`));
    if (ok) { setConfirming(false); setNote(''); }
  };
  const retry = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    await finish(await service.retry({ athleteId, service: 'NUTRITION', locale }), () => uiText('El borrador vuelve a la cola del servidor. Aparecerá en Hoy cuando esté listo.', locale));
  };
  const confirmZone = async (event) => {
    event.preventDefault();
    if (busy || !zone.trim()) return;
    setBusy(true);
    setNotice(null);
    const ok = await finish(await service.confirmTimeZone({ athleteId, timeZone: zone.trim(), locale }), () => uiText('Zona horaria confirmada: el servidor prepara el borrador con ella.', locale));
    if (ok) setZone('');
  };

  return (
    <div ref={panelRef} tabIndex={-1} aria-labelledby="nutrition-draft-title" data-testid="nutrition-draft-review" data-state={state}
      className={`mt-4 rounded-2xl border bg-black/30 p-4 outline-none ${focusDraft && (focusDraft === versionId || focusDraft === entry?.ref) ? 'border-sky-400/60 ring-2 ring-sky-400/30' : 'border-emerald-500/20'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 id="nutrition-draft-title" className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-white">
          <Utensils size={15} className="text-emerald-300" aria-hidden="true" />{uiText('Borrador automático de nutrición', locale)}
        </h4>
        <span data-testid="nutrition-draft-state" className={`rounded-full border px-3 py-1 text-[11px] font-bold ${DRAFT_TONE[state] || DRAFT_TONE.CLOSED}`}>{draftStateLabel(state, locale)}</span>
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
          <p>{uiText('El servidor lo está preparando con la encuesta del atleta. Puedes cerrar esta página: aparecerá en Hoy cuando esté listo.', locale)}</p>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 text-xs font-bold text-neutral-200"><RefreshCw size={14} aria-hidden="true" />{uiText('Actualizar', locale)}</button>
        </div>
      ) : null}

      {state === 'MISSING_DATA' ? (
        <div className="mt-3 space-y-3 text-sm text-neutral-200" data-testid="nutrition-draft-missing">
          <p>{uiText('Faltan datos:', locale)} <strong>{described.missingLabels.join(', ') || '—'}</strong>.</p>
          {missing.includes('timeZone') ? (
            editor && writable ? (
              <form onSubmit={(event) => void confirmZone(event)} className="space-y-2 rounded-xl border border-neutral-800 p-3">
                <p className="text-xs text-neutral-400">{uiText('Todavía no conocemos la zona horaria del atleta (la informa su app al abrirla). Puedes esperar a que la abra o confirmarla tú: nunca se usa la de tu dispositivo sin confirmarla.', locale)}</p>
                <label className="block text-xs text-neutral-300">{uiText('Zona horaria del atleta', locale)}
                  <input list="genesis-draft-zones" value={zone} maxLength={100} onChange={(event) => setZone(event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-black px-2 py-2 text-sm text-white" />
                </label>
                <datalist id="genesis-draft-zones">{zoneOptions().map((value) => <option key={value} value={value} />)}</datalist>
                <button type="submit" disabled={busy || !zone.trim()} className="rounded-lg bg-white px-3 py-2 text-xs font-black text-black disabled:opacity-50">{uiText('Confirmar zona horaria', locale)}</button>
              </form>
            ) : <p className="text-xs text-neutral-400">{uiText('Se preparará cuando el atleta abra su app (informa su zona horaria).', locale)}</p>
          ) : null}
          {missing.includes('allergyClarification') ? <p className="text-xs text-neutral-300">{uiText('Aclara las alergias no reconocidas en la propuesta automática (debajo): al registrarlas, el borrador se prepara solo.', locale)}</p> : null}
          {missing.some((code) => SURVEY_FIELDS.has(code)) ? <p className="text-xs text-neutral-300">{uiText('El atleta completa solo esos datos en El Arquitecto; al guardarlos, el borrador se prepara solo.', locale)}</p> : null}
          {editor ? (
            <div className="flex flex-wrap gap-2">
              {missing.some((code) => PROFILE_FIELDS.has(code)) && onRequestEvaluation ? <button type="button" data-testid="nutrition-draft-request-data" onClick={onRequestEvaluation} className="rounded-lg bg-white px-3 py-2 text-xs font-black text-black">{uiText('Actualizar evaluación', locale)}</button> : null}
              {validChat ? <button type="button" onClick={() => navigate(`/chat?con=${athleteUserId}&aclarar=nutrition`)} className="inline-flex items-center gap-2 rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-200"><MessageSquare size={14} aria-hidden="true" />{uiText('Pedir aclaración', locale)}</button> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {state === 'REVIEW_REQUIRED' ? (
        <div className="mt-3 space-y-2 text-sm text-neutral-200">
          <p>{uiText('Sin cifras automáticas que aprobar. Revisa el cálculo y sus alertas en la propuesta automática (debajo) y prepara el plan con «Nuevo borrador» o desde la encuesta.', locale)}</p>
          {editor && writable && entry?.reason === 'PROCESSING_FAILED' ? <button type="button" disabled={busy} onClick={() => void retry()} className="inline-flex items-center gap-2 rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}{uiText('Reintentar', locale)}</button> : null}
        </div>
      ) : null}

      {state === 'APPROVED' && approval ? (
        <p className="mt-3 text-sm text-emerald-200" data-testid="nutrition-draft-approved">
          {uiText('Versión', locale)} {approval.versionNumber} {uiText('aprobada', locale)}{approval.approvedByMe ? ` ${uiText('por ti', locale)}` : ''} · {approval.effectiveMode === 'SCHEDULED' ? uiText('programada desde', locale) : uiText('vigente desde', locale)} {approval.effectiveFrom}.
        </p>
      ) : null}

      {state === 'READY' && version ? (
        <div className="mt-3 space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 p-3">
              <p className="text-[11px] font-black uppercase tracking-wide text-neutral-400">{uiText('Resumen semanal', locale)}</p>
              {week ? (
                <div className="mt-2 space-y-1 text-xs text-neutral-200" data-testid="nutrition-draft-week">
                  <p>{`${uiText('Objetivo diario:', locale)} ${macroLine(week.targets, locale)}`}</p>
                  <ul className="space-y-0.5">
                    {week.days.map((dayRow) => (
                      <li key={`${dayRow.weekDay}:${dayRow.dayType}`} className="flex justify-between gap-2">
                        <span className="capitalize text-neutral-400">{dayRow.weekDay ? weekdayName(dayRow.weekDay, locale) : uiText('Todos los días', locale)}</span>
                        <span>{`${dayRow.meals} ${uiText('comidas', locale)} · ${fmt(dayRow.calories, locale)} kcal`}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-neutral-400">{week.foods} {uiText('alimentos distintos', locale)}{week.unassignedTimes ? ` · ${week.unassignedTimes} ${uiText('comidas sin hora asignada (no se inventan horarios)', locale)}` : ''}</p>
                </div>
              ) : <p className="mt-2 text-xs text-neutral-500">{uiText('Cargando el resumen…', locale)}</p>}
            </div>
            <div className="rounded-xl border border-neutral-800 p-3">
              <p className="text-[11px] font-black uppercase tracking-wide text-neutral-400">{uiText('Respuestas usadas', locale)}</p>
              {answers ? (
                <dl className="mt-2 space-y-1 text-xs">
                  {ANSWERS.map(([key, label]) => (answerText(key) ? <div key={key} className="flex gap-2"><dt className="shrink-0 text-neutral-400">{uiText(label, locale)}:</dt><dd className="min-w-0 break-words text-neutral-100">{answerText(key)}</dd></div> : null))}
                </dl>
              ) : <p className="mt-2 text-xs text-neutral-500">{uiText('Sin respuestas visibles para tu acceso.', locale)}</p>}
            </div>
          </div>
          <div className="rounded-xl border border-neutral-800 p-3 text-xs text-neutral-200">
            <p data-testid="nutrition-draft-pending">{version.status === 'PENDING_REVIEW'
              ? uiText('Cambios pendientes: el borrador ya está enviado a revisión.', locale)
              : Number(version.draft_revision) > 1
                ? `${uiText('Cambios pendientes: editaste el borrador (revisión', locale)} ${version.draft_revision}). ${uiText('Se aprobará tal como está.', locale)}`
                : uiText('Cambios pendientes: ninguno tuyo; es el borrador generado.', locale)}</p>
            <p className="mt-1">{active
              ? `${uiText('Plan actual:', locale)} ${uiText('versión', locale)} ${active.version_number} · ${active.title} · ${active.starts_on || '—'} → ${active.ends_on || uiText('sin fin', locale)}`
              : uiText('Plan actual: ninguno aprobado todavía; este sería el primero.', locale)}</p>
            <p className="mt-1 text-neutral-400">{uiText('Este borrador:', locale)} {uiText('versión', locale)} {version.version_number} · {uiText('empieza el', locale)} {version.starts_on || '—'}{version.time_zone ? ` · ${version.time_zone}` : ''}</p>
          </div>

          {!editor ? <p className="flex items-center gap-2 text-xs text-neutral-400"><Lock size={13} aria-hidden="true" />{uiText('Solo lectura: tu plan de coach no permite aprobar planes nutricionales.', locale)}</p> : null}

          {canAct && !confirming ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label={uiText('Acciones del borrador de nutrición', locale)}>
              {version.status === 'DRAFT' ? <button type="button" data-testid="nutrition-draft-edit" onClick={() => onEdit?.(version.id)}
                className="inline-flex items-center gap-2 rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200"><Pencil size={14} aria-hidden="true" />{uiText('Editar', locale)}</button> : null}
              {validChat ? <button type="button" data-testid="nutrition-draft-clarify" onClick={() => navigate(`/chat?con=${athleteUserId}&aclarar=nutrition`)}
                className="inline-flex items-center gap-2 rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-200"><MessageSquare size={14} aria-hidden="true" />{uiText('Pedir aclaración', locale)}</button> : null}
              <button type="button" data-testid="nutrition-draft-approve" onClick={() => { setNotice(null); setConfirming(true); }}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-black text-black"><CheckCircle2 size={14} aria-hidden="true" />{uiText('Aprobar', locale)}</button>
            </div>
          ) : null}

          {confirming ? (
            <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-black/40 p-3" data-testid="nutrition-draft-confirm-box">
              <p className="text-sm text-neutral-100">{active
                ? uiText('Aprobar envía, aprueba y selecciona esta versión. Si empieza en una fecha futura, queda programada y el atleta sigue con su plan actual hasta entonces.', locale)
                : uiText('Aprobar envía, aprueba y selecciona esta versión: el atleta la verá desde su fecha de inicio.', locale)}</p>
              <label className="block text-xs text-neutral-300">{uiText('Nota de revisión (opcional)', locale)}
                <textarea value={note} maxLength={4000} rows={2} onChange={(event) => setNote(event.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-black p-2 text-sm text-white" />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" data-testid="nutrition-draft-confirm" disabled={busy} onClick={() => void approve()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-black text-black disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{uiText('Confirmar aprobación', locale)}</button>
                <button type="button" disabled={busy} onClick={() => { setConfirming(false); setNote(''); }} className="rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300 disabled:opacity-50">{uiText('Cancelar', locale)}</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
