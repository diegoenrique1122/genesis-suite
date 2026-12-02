import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { readNutritionCatalog } from '../services/nutritionCatalogService';
import { legacyFoodPreferences } from '../utils/legacyFoodPreferences';
import { ALLERGEN_TAGS, compareNutritionForms } from '../utils/nutritionOptimizer';
import { PRECISION_MODES, PREPARATION_LABELS } from '../utils/nutritionRules';
import {
  BLOCK_REASON_LABELS, ENGINE_STATUS_LABELS, MISSING_LABELS, PROPOSAL_STATE_LABELS, lockKeys, proposalPayload,
} from '../services/nutritionProposalService';

const STATE_TONE = {
  PENDING: 'border-sky-500/40 text-sky-200', READY: 'border-emerald-500/40 text-emerald-200', REVIEW_REQUIRED: 'border-amber-500/40 text-amber-200',
  BLOCKED: 'border-rose-500/40 text-rose-200', SUPERSEDED: 'border-neutral-600 text-neutral-400', IN_REVIEW: 'border-amber-500/40 text-amber-200',
  CLOSED: 'border-neutral-600 text-neutral-400',
};
const TRACE_LABELS = {
  CREATED: 'Creada al recibir la revisión de la encuesta', PREPARED: 'Preparada a mano', RETRY: 'Reintento', GENERATED: 'Borrador generado',
  REVIEW_SHEET: 'Ficha de revisión sin cifras', BLOCKED: 'Bloqueada', SUPERSEDED: 'Reemplazada por una revisión más nueva',
  MANUAL_EDIT: 'Ajuste manual', REGENERATE: 'Regeneración explícita', LOCK: 'Comida fijada', UNLOCK: 'Comida liberada', PRECISION: 'Modo de precisión',
  CLOSED: 'Cerrada', VERSION_PENDING_REVIEW: 'Enviada a revisión', VERSION_APPROVED: 'Versión aprobada', VERSION_REJECTED: 'Versión rechazada',
};
const DAY_NAMES = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const SOLUTION_LABELS = {
  WITHIN_TOLERANCE: 'dentro de la tolerancia del modo de precisión', APPROXIMATE: 'aproximada: algún día queda fuera de la tolerancia',
  UNKNOWN_NUTRIENTS: 'no evaluable: hay alimentos con nutrientes desconocidos', NOT_EVALUATED: 'sin evaluación numérica (Hábitos)',
  INFEASIBLE: 'inviable: lo fijado supera el objetivo', BLOCKED_BY_RESTRICTIONS: 'bloqueada por restricciones declaradas', EMPTY: 'sin comidas',
};
const ALLERGEN_LABELS = {
  MILK: 'Lácteos', EGG: 'Huevo', FISH: 'Pescado', SHELLFISH: 'Mariscos', TREE_NUT: 'Frutos secos', PEANUT: 'Maní',
  WHEAT: 'Trigo', SOY: 'Soja', SESAME: 'Sésamo', GLUTEN: 'Gluten',
};
const ACTIVITY_LABELS = { SEDENTARY: 'Sedentaria', LIGHT: 'Ligera', MODERATE: 'Moderada', HIGH: 'Alta', VERY_HIGH: 'Muy alta' };
const CONFIRMED_BY = { OWNER: 'el atleta', EDITOR: 'el coach', ADMIN: 'administración' };
const TIME_ZONE_SOURCES = { PLAN: 'del plan del atleta', CONFIRMED: 'confirmada por el coach', ATHLETE_DEVICE: 'del dispositivo del atleta', DRAFT: 'la del borrador' };
const PROVENANCE_LABELS = { SURVEY: 'encuesta', SURVEY_INHERITED: 'heredada de una revisión anterior', PROFILE: 'perfil', PROFILE_APPROVED: 'objetivo aprobado del perfil' };
const isTimeZone = (zone) => {
  if (!zone || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true; } catch { return false; }
};
const TIME_ZONES = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return []; } })();
const fmt = (value) => (value === null || value === undefined || value === '' ? '—' : String(value));

// Tarea del coach para la propuesta automática de la revisión vigente de la encuesta. La autoridad es del servidor; este panel
// muestra el estado, explica el cálculo y ofrece las acciones que el contrato permite.
export default function NutritionProposalPanel({ athleteId, data, canManage, writable, planService, proposalService, onOpenDraft, onChanged }) {
  const { locale } = useLocale();
  const [state, setState] = useState(null); // { proposal, latestSurveyRevision, access, locks }
  const [survey, setSurvey] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [comparison, setComparison] = useState(null);
  // Zona horaria confirmada de forma explícita por el coach cuando el atleta no tiene una zona del plan.
  const [zoneInput, setZoneInput] = useState('');
  const [zoneConfirmed, setZoneConfirmed] = useState(false);
  // Aclaración de alergias no reconocidas: término → { tags, avoid, note }.
  const [clarify, setClarify] = useState({});

  const load = useCallback(async () => {
    setError('');
    const [proposal, surveyResult] = await Promise.all([
      proposalService.read(athleteId),
      supabase.rpc('genesis_nutrition_survey', { p_athlete: athleteId }),
    ]);
    if (!proposal.ok || surveyResult.error) { setError('No pudimos cargar la propuesta automática.'); return; }
    setState(proposal.data);
    setSurvey(surveyResult.data);
    try { setCatalog(await readNutritionCatalog()); } catch { setCatalog([]); }
  }, [athleteId, proposalService]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const proposal = state?.proposal ?? null;
  const rationale = proposal?.rationale ?? null;
  const foodGroups = useMemo(() => legacyFoodPreferences(survey?.legacyPreferences), [survey]);
  const planTimeZone = state?.planTimeZone ?? null;
  const pendingAllergies = useMemo(() => (Array.isArray(state?.pendingAllergies) ? state.pendingAllergies : []), [state]);
  const latest = state?.latestSurveyRevision ?? null;
  const missingProposal = latest !== null && (!proposal || proposal.surveyRevision < latest);
  const canAct = canManage && writable && state?.access !== 'VIEWER';
  const needsPreparation = missingProposal || ['PENDING', 'BLOCKED', 'REVIEW_REQUIRED'].includes(proposal?.state);
  // Sin zona del plan, el coach la confirma; nunca se toma en silencio la de su dispositivo.
  const needsZone = canAct && needsPreparation && !planTimeZone;
  const zoneReady = !needsZone || (zoneConfirmed && isTimeZone(zoneInput));
  const activitySource = survey?.latest?.answers?.activitySource ?? null;
  const activityInherited = Boolean(activitySource && proposal && proposal.surveyRevision === latest);
  const missingActivity = Array.isArray(rationale?.missing) && rationale.missing.includes('activityLevel');
  const clarifyEntry = (term) => clarify[term] || { tags: [], avoid: false, note: '' };
  const clarifyComplete = pendingAllergies.length > 0 && pendingAllergies.every((term) => {
    const entry = clarifyEntry(term);
    return (entry.tags.length > 0 || entry.avoid) && entry.note.trim().length > 0 && entry.note.trim().length <= 500;
  });

  const finish = async (result, ok) => {
    setNotice(result.ok ? { tone: 'ok', text: ok } : { tone: 'warn', text: result.message });
    await load();
    if (result.ok) onChanged?.();
    setBusy(false);
  };

  // «Preparar / Reintentar»: acción explícita. Crea o reactiva la propuesta de la revisión vigente y la calcula en este navegador.
  const prepare = async () => {
    if (busy || !survey?.latest || !zoneReady || pendingAllergies.length > 0) return;
    setBusy(true);
    setNotice(null);
    const prepared = await proposalService.prepare(athleteId, missingProposal ? null : proposal?.revision ?? null);
    if (!prepared.ok) { await finish(prepared); return; }
    const job = prepared.data.proposal;
    if (job.state !== 'PENDING') { await finish({ ok: true }, PROPOSAL_STATE_LABELS[job.state]); return; }
    const generated = await proposalService.generate({
      athleteId, survey, catalog, foodGroups, actor: 'COACH', confirmedTimeZone: planTimeZone ? null : (zoneConfirmed && isTimeZone(zoneInput) ? zoneInput : null),
    });
    const next = generated.data?.proposal;
    await finish(generated, next?.state === 'READY' ? 'Borrador de la propuesta creado. Revísalo antes de enviarlo.' : PROPOSAL_STATE_LABELS[next?.state] || 'Propuesta actualizada.');
  };

  // Regenerar: explícita, conserva las comidas fijadas (el servidor lo comprueba) y las fechas y la zona del borrador.
  const regenerate = async () => {
    if (busy || !proposal?.versionId) return;
    if (!window.confirm(uiText('Se reemplazarán las comidas NO fijadas del borrador con un cálculo nuevo. Las fijadas se conservan. ¿Continuar?', locale))) return;
    setBusy(true);
    setNotice(null);
    try {
      const loaded = await planService.loadDraftForm(proposal.versionId);
      const locks = await proposalService.read(athleteId, proposal.versionId);
      const { result, payload } = proposalPayload({
        survey, profile: survey?.profile || {}, catalog, foodGroups, precisionMode: proposal.precisionMode, timeZone: loaded.form.timeZone,
        baseForm: loaded.form, lockedSlots: lockKeys(locks.data?.locks), timeZoneSource: 'DRAFT', clarifications: proposal.allergyClarifications ?? [],
      });
      if (!payload.draft) { await finish({ ok: false, message: ENGINE_STATUS_LABELS[result.status] || 'Con los datos actuales no se pueden calcular cifras.' }); return; }
      payload.draft = { ...payload.draft, title: loaded.form.title || payload.draft.title, time_zone: loaded.form.timeZone, starts_on: loaded.form.startsOn || payload.draft.starts_on };
      if (loaded.form.endsOn) payload.draft.ends_on = loaded.form.endsOn;
      const regenerated = await proposalService.regenerate(athleteId, proposal, loaded.revision, payload);
      await finish(regenerated, 'Propuesta regenerada: las comidas fijadas se conservaron.');
    } catch {
      await finish({ ok: false, message: 'No pudimos regenerar la propuesta. Intenta nuevamente.' });
    }
  };

  const setPrecision = async (mode) => {
    if (busy || !proposal) return;
    setBusy(true);
    await finish(await proposalService.setPrecision(athleteId, proposal, mode), 'Modo de precisión guardado. Se aplica al ajustar o regenerar.');
  };
  // Aclaración de alergias no reconocidas: queda registrada (autor, fecha, nota) antes de preparar un menú.
  const submitClarifications = async (event) => {
    event.preventDefault();
    if (busy || !proposal || !clarifyComplete) return;
    setBusy(true);
    setNotice(null);
    const result = await proposalService.clarifyAllergies(athleteId, proposal, pendingAllergies.map((term) => {
      const entry = clarifyEntry(term);
      return { term, allergenTags: entry.tags, avoid: entry.avoid, note: entry.note.trim() };
    }));
    if (result.ok) setClarify({});
    await finish(result, result.data?.proposal?.state === 'PENDING'
      ? 'Aclaración registrada. Ya puedes preparar la propuesta alimentaria con ella.' : 'Aclaración registrada.');
  };
  const confirmActivity = async () => {
    if (busy || !proposal) return;
    setBusy(true);
    await finish(await proposalService.confirmActivity(athleteId, proposal), 'Actividad confirmada.');
  };
  const close = async () => {
    if (busy || !proposal || !window.confirm(uiText('¿Cerrar esta ficha? Hazlo cuando la hayas resuelto a mano.', locale))) return;
    setBusy(true);
    await finish(await proposalService.close(athleteId, proposal), 'Ficha cerrada.');
  };

  // Vigente frente a borrador, día a día, con los desconocidos visibles.
  const compare = async () => {
    if (!proposal?.versionId) return;
    try {
      const currentId = data?.effective?.selected_version_id ?? data?.plan?.active_version_id ?? null;
      const [current, draft] = await Promise.all([currentId ? planService.loadDraftForm(currentId) : null, planService.loadDraftForm(proposal.versionId)]);
      setComparison(compareNutritionForms(current?.form ?? null, draft.form));
    } catch {
      setNotice({ tone: 'warn', text: 'No pudimos cargar la comparación.' });
    }
  };

  if (error) {
    return <p role="alert" className="mt-4 rounded-xl border border-amber-500/30 p-3 text-xs text-amber-200">{uiText(error, locale)} <button type="button" onClick={() => void load()} className="underline">{uiText('Reintentar', locale)}</button></p>;
  }
  if (!state) return <p role="status" className="mt-4 text-xs text-neutral-400">{uiText('Cargando propuesta automática…', locale)}</p>;
  if (latest === null && !proposal) return null;

  return (
    <section aria-labelledby="genesis-proposal-title" className="mt-4 space-y-3 rounded-2xl border border-sky-500/20 bg-sky-500/5 p-4 text-sm text-neutral-200">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 id="genesis-proposal-title" className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-sky-100">
          <Sparkles size={14} aria-hidden="true" />{uiText('Propuesta automática de El Arquitecto', locale)}</h4>
        {proposal ? <span data-testid="proposal-state" data-state={proposal.state} className={`rounded-full border px-2 py-1 text-[10px] font-black uppercase ${STATE_TONE[proposal.state] || ''}`}>{uiText(PROPOSAL_STATE_LABELS[proposal.state] || proposal.state, locale)}</span> : null}
      </div>

      {proposal ? <p className="text-xs text-neutral-400">{uiText('Encuesta, revisión ', locale)}{proposal.surveyRevision}{proposal.engineStatus ? ` · ${uiText(ENGINE_STATUS_LABELS[proposal.engineStatus] || proposal.engineStatus, locale)}` : ''}</p> : null}
      {missingProposal ? <p className="text-xs text-amber-200">{uiText('La revisión vigente de la encuesta todavía no tiene propuesta (por ejemplo, porque se respondió antes de esta función). Puedes prepararla ahora.', locale)}</p> : null}
      {proposal?.state === 'BLOCKED' ? <p role="status" className="text-xs text-rose-200">{uiText(BLOCK_REASON_LABELS[proposal.blockReason] || 'La propuesta está bloqueada.', locale)}</p> : null}
      {proposal?.state === 'PENDING' ? <p className="text-xs text-sky-100">{uiText('El cálculo todavía no se completó (por ejemplo, si el atleta cerró la app al enviar). Prepáralo desde aquí.', locale)}</p> : null}
      {activityInherited ? (
        <div data-testid="activity-inherited" className="rounded-xl border border-sky-500/20 p-3 text-xs text-sky-100">
          <p>{uiText('Actividad tomada de la revisión ', locale)}{fmt(activitySource.revision)}{uiText(' de la encuesta', locale)}{activitySource.answeredAt ? ` (${new Date(activitySource.answeredAt).toLocaleDateString(locale === 'en' ? 'en-US' : 'es')})` : ''}: {uiText(ACTIVITY_LABELS[survey.latest.answers.activityLevel] || survey.latest.answers.activityLevel, locale)}{survey.latest.answers.trainingSessions ? ` · ${survey.latest.answers.trainingSessions} ${uiText('sesiones por semana', locale)}` : ''}.</p>
          {proposal.activityConfirmation
            ? <p data-testid="activity-confirmed" className="mt-1 text-emerald-200">{uiText('Confirmada por ', locale)}{uiText(CONFIRMED_BY[proposal.activityConfirmation.role] || 'el equipo', locale)} · {new Date(proposal.activityConfirmation.at).toLocaleString(locale === 'en' ? 'en-US' : 'es')}</p>
            : <p className="mt-1 text-amber-200">{uiText('Pendiente de confirmar. El atleta puede confirmarla o cambiarla desde su encuesta, sin repetirla.', locale)}</p>}
          {!proposal.activityConfirmation && canAct ? <button type="button" disabled={busy} onClick={() => void confirmActivity()} className="mt-2 rounded-lg border border-sky-400/40 px-3 py-1 text-xs font-bold text-sky-100 disabled:opacity-50">{uiText('Confirmar actividad', locale)}</button> : null}
        </div>
      ) : null}
      {missingActivity ? <p className="text-xs text-amber-200">{uiText('Falta solo el nivel de actividad: el atleta lo indica desde su encuesta, sin repetirla. No se usa ningún valor por defecto.', locale)}</p> : null}
      {pendingAllergies.length && canAct && proposal && ['PENDING', 'REVIEW_REQUIRED', 'BLOCKED'].includes(proposal.state) ? (
        <form data-testid="allergy-clarification" onSubmit={(event) => void submitClarifications(event)} className="space-y-3 rounded-xl border border-amber-500/30 p-3 text-xs text-amber-100">
          <p className="font-bold">{uiText('Alergias no reconocidas: no se prepara ningún menú hasta registrar su aclaración.', locale)}</p>
          {pendingAllergies.map((term) => {
            const entry = clarifyEntry(term);
            const set = (patch) => setClarify((prev) => ({ ...prev, [term]: { ...entry, ...patch } }));
            return (
              <fieldset key={term} className="space-y-2 rounded-lg border border-white/10 p-2">
                <legend className="px-1 font-bold">«{term}»</legend>
                <div className="flex flex-wrap gap-2">
                  {ALLERGEN_TAGS.map((tag) => (
                    <label key={tag} className="flex items-center gap-1">
                      <input type="checkbox" checked={entry.tags.includes(tag)} onChange={(e) => set({ tags: e.target.checked ? [...entry.tags, tag] : entry.tags.filter((t) => t !== tag) })} />
                      {uiText(ALLERGEN_LABELS[tag] || tag, locale)}
                    </label>
                  ))}
                </div>
                <label className="flex items-center gap-1"><input type="checkbox" checked={entry.avoid} onChange={(e) => set({ avoid: e.target.checked })} />{uiText('Evitar los alimentos que lo mencionen', locale)}</label>
                <label className="block">{uiText('Nota de la aclaración (obligatoria)', locale)}
                  <textarea required maxLength={500} value={entry.note} onChange={(e) => set({ note: e.target.value })} className="mt-1 block w-full rounded-lg border border-neutral-700 bg-black p-2 text-neutral-100" />
                </label>
              </fieldset>
            );
          })}
          <button type="submit" disabled={busy || !clarifyComplete} className="rounded-lg bg-amber-200 px-3 py-2 text-xs font-black text-black disabled:opacity-50">{uiText('Registrar aclaración', locale)}</button>
        </form>
      ) : null}
      {Array.isArray(proposal?.allergyClarifications) && proposal.allergyClarifications.length ? (
        <ul data-testid="allergy-clarifications" className="space-y-1 text-[11px] text-neutral-300">
          {proposal.allergyClarifications.map((c) => (
            <li key={c.term}>«{c.term}» → {[...(c.allergenTags || []).map((tag) => uiText(ALLERGEN_LABELS[tag] || tag, locale)), c.avoid ? uiText('evitar', locale) : null].filter(Boolean).join(', ')} · {c.note}{c.at ? ` · ${new Date(c.at).toLocaleString(locale === 'en' ? 'en-US' : 'es')}` : ''}</li>
          ))}
        </ul>
      ) : null}
      {needsZone ? (
        <fieldset data-testid="time-zone-confirmation" className="space-y-2 rounded-xl border border-sky-500/30 p-3 text-xs text-sky-100">
          <legend className="px-1 font-bold">{uiText('Zona horaria del atleta', locale)}</legend>
          <p>{uiText('El atleta no tiene una zona horaria del plan. Indica la suya y confírmala: las fechas de vigencia se calculan en esa zona.', locale)}</p>
          <label className="block">{uiText('Zona horaria (IANA)', locale)}
            <input list="genesis-time-zones" value={zoneInput} onChange={(e) => { setZoneInput(e.target.value.trim()); setZoneConfirmed(false); }} className="mt-1 block w-full rounded-lg border border-neutral-700 bg-black p-2 text-neutral-100" />
          </label>
          <datalist id="genesis-time-zones">{TIME_ZONES.map((zone) => <option key={zone} value={zone} />)}</datalist>
          {zoneInput && !isTimeZone(zoneInput) ? <p className="text-amber-200">{uiText('Esa zona horaria no es válida.', locale)}</p> : null}
          <label className="flex items-center gap-1"><input type="checkbox" checked={zoneConfirmed} disabled={!isTimeZone(zoneInput)} onChange={(e) => setZoneConfirmed(e.target.checked)} />{uiText('Confirmo que es la zona horaria del atleta', locale)}</label>
        </fieldset>
      ) : null}
      {state.access === 'VIEWER' ? <p className="text-xs text-neutral-400">{uiText('Solo lectura: tu plan de coach no permite preparar ni aprobar propuestas nutricionales.', locale)}</p> : null}

      {notice ? (
        <p role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${notice.tone === 'ok' ? 'border-emerald-500/30 text-emerald-200' : 'border-amber-500/30 text-amber-200'}`}>
          {notice.tone === 'ok' ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> : <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
          <span>{uiText(notice.text, locale)}</span>
        </p>
      ) : null}

      {canAct ? (
        <div className="flex flex-wrap gap-2">
          {needsPreparation && !pendingAllergies.length ? (
            <button type="button" disabled={busy || !survey?.latest || !zoneReady} onClick={() => void prepare()} className="flex items-center gap-1 rounded-lg bg-sky-200 px-3 py-2 text-xs font-black text-black disabled:opacity-50">
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{missingProposal || proposal?.state === 'PENDING' ? uiText('Preparar propuesta', locale) : uiText('Reintentar', locale)}</button>
          ) : null}
          {proposal?.state === 'READY' && proposal.versionId ? (
            <>
              <button type="button" disabled={busy} onClick={() => onOpenDraft(proposal)} className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-50">{uiText('Abrir borrador de la propuesta', locale)}</button>
              <button type="button" disabled={busy} onClick={() => void regenerate()} className="rounded-lg border border-sky-400/40 px-3 py-2 text-xs font-bold text-sky-100 disabled:opacity-50">{uiText('Regenerar', locale)}</button>
              <button type="button" disabled={busy} onClick={() => void compare()} className="rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-200 disabled:opacity-50">{uiText('Comparar con el plan vigente', locale)}</button>
            </>
          ) : null}
          {proposal?.state === 'REVIEW_REQUIRED' ? <button type="button" disabled={busy} onClick={() => void close()} className="rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300 disabled:opacity-50">{uiText('Cerrar ficha', locale)}</button> : null}
          {proposal && ['PENDING', 'READY', 'REVIEW_REQUIRED'].includes(proposal.state) ? (
            <label className="flex items-center gap-2 text-xs text-neutral-300">{uiText('Precisión', locale)}
              <select value={proposal.precisionMode || 'GOOD'} disabled={busy} onChange={(e) => void setPrecision(e.target.value)} className="rounded-lg border border-neutral-700 bg-black px-2 py-1 text-xs">
                {Object.keys(PRECISION_MODES).map((mode) => <option key={mode} value={mode}>{mode}</option>)}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
      {proposal?.precisionMode ? <p className="text-[11px] text-neutral-400">{uiText(PRECISION_MODES[proposal.precisionMode]?.[locale === 'en' ? 'en' : 'es'] || '', locale)}</p> : null}

      {comparison ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-[11px]">
            <caption className="mb-1 text-left text-xs font-bold text-neutral-200">{uiText('Plan vigente frente al borrador (por día)', locale)}</caption>
            <thead><tr className="text-neutral-400"><th className="py-1">{uiText('Día', locale)}</th><th>{uiText('Vigente (kcal)', locale)}</th><th>{uiText('Borrador (kcal)', locale)}</th><th>{uiText('Diferencia', locale)}</th><th>{uiText('Datos desconocidos', locale)}</th></tr></thead>
            <tbody>
              {comparison.map((row) => (
                <tr key={row.weekDay} className="border-t border-white/5">
                  <td className="py-1">{uiText(DAY_NAMES[row.weekDay], locale)}</td>
                  <td>{row.current ? fmt(row.current.calories) : uiText('Sin plan vigente', locale)}</td>
                  <td>{fmt(row.draft?.calories)}</td>
                  <td>{row.delta?.calories === null || row.delta === null ? uiText('No calculable', locale) : fmt(row.delta.calories)}</td>
                  <td>{(row.current?.unknownItems || 0) + (row.draft?.unknownItems || 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-neutral-500">{uiText('Si algún alimento no tiene nutrientes conocidos, la diferencia no se calcula: un dato desconocido nunca cuenta como cero.', locale)}</p>
        </div>
      ) : null}

      {rationale ? <Rationale rationale={rationale} locale={locale} /> : null}

      {Array.isArray(proposal?.trace) && proposal.trace.length ? (
        <details className="text-[11px] text-neutral-400">
          <summary className="cursor-pointer text-xs font-bold text-neutral-300">{uiText('Historial de la propuesta', locale)}</summary>
          <ol className="mt-2 space-y-1">
            {[...proposal.trace].reverse().slice(0, 20).map((entry, i) => (
              <li key={`${entry.at}-${i}`}>{new Date(entry.at).toLocaleString(locale === 'en' ? 'en-US' : 'es')} · {uiText(TRACE_LABELS[entry.kind] || entry.kind, locale)}{entry.slot ? ` · ${entry.slot}` : ''}</li>
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

// Explicación del cálculo: método, factores, entradas con unidad y procedencia, faltantes, avisos, alimentos y suplementos.
function Rationale({ rationale, locale }) {
  const energy = rationale.energy || {};
  const macros = rationale.macros;
  const inputs = rationale.inputs || {};
  const foods = rationale.foods || {};
  return (
    <details data-testid="proposal-rationale" className="rounded-xl border border-white/10 bg-black/30 p-3 text-[11px] text-neutral-300">
      <summary className="cursor-pointer text-xs font-bold text-neutral-100">{uiText('Cómo se calculó', locale)}</summary>
      <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
        <dt className="text-neutral-500">{uiText('Motor y reglas', locale)}</dt><dd>{fmt(rationale.engineVersion)} · {fmt(rationale.rulesVersion)}</dd>
        <dt className="text-neutral-500">{uiText('Encuesta', locale)}</dt><dd>{uiText('Revisión ', locale)}{fmt(rationale.source?.surveyRevision)}</dd>
        {rationale.source?.timeZone?.value ? <><dt className="text-neutral-500">{uiText('Zona horaria', locale)}</dt><dd>{rationale.source.timeZone.value} · {uiText(TIME_ZONE_SOURCES[rationale.source.timeZone.source] || fmt(rationale.source.timeZone.source), locale)}</dd></> : null}
        <dt className="text-neutral-500">{uiText('Método', locale)}</dt><dd>{fmt(energy.method)}</dd>
        <dt className="text-neutral-500">{uiText('Factor de actividad', locale)}</dt><dd>{fmt(energy.activityFactor)}{energy.activityIncludesExercise ? ` · ${uiText('incluye el ejercicio declarado (no se suma aparte)', locale)}` : ''}</dd>
        <dt className="text-neutral-500">{uiText('Factor por objetivo', locale)}</dt><dd>{fmt(energy.goalFactor)}</dd>
        <dt className="text-neutral-500">{uiText('Gasto en reposo estimado', locale)}</dt><dd>{fmt(energy.restingEnergyKcal)} {uiText('kcal', locale)}</dd>
        <dt className="text-neutral-500">{uiText('Mantenimiento estimado', locale)}</dt><dd>{fmt(energy.maintenanceKcal)} {uiText('kcal', locale)}</dd>
        <dt className="text-neutral-500">{uiText('Objetivo energético', locale)}</dt><dd>{fmt(energy.budgetKcal)} {uiText('kcal', locale)}</dd>
        {macros ? <><dt className="text-neutral-500">{uiText('Macronutrientes (4/4/9)', locale)}</dt><dd>{`${uiText('P', locale)} ${fmt(macros.proteinG)} g · ${uiText('C', locale)} ${fmt(macros.carbsG)} g · ${uiText('G', locale)} ${fmt(macros.fatG)} g · ${uiText('redondeo', locale)} ${fmt(macros.roundingDeltaKcal)} ${uiText('kcal', locale)}`}</dd></> : null}
      </dl>
      <p className="mt-2 font-bold text-neutral-200">{uiText('Datos usados', locale)}</p>
      <ul className="mt-1 space-y-0.5">
        {Object.entries(inputs).map(([key, input]) => (
          <li key={key}>{uiText(MISSING_LABELS[key] || key, locale)}: {fmt(input?.value)}{input?.unit ? ` ${input.unit}` : ''} · {uiText(PROVENANCE_LABELS[input?.provenance] || fmt(input?.provenance), locale)}{input?.provenance === 'SURVEY_INHERITED' && input?.revision ? ` (${uiText('revisión ', locale)}${input.revision})` : ''}{input?.use === 'CONTEXT_ONLY' ? ` · ${uiText('solo contexto', locale)}` : ''}</li>
        ))}
      </ul>
      {Array.isArray(rationale.missing) && rationale.missing.length ? <p className="mt-2 text-amber-200">{uiText('Faltan: ', locale)}{rationale.missing.map((k) => uiText(MISSING_LABELS[k] || k, locale)).join(', ')}</p> : null}
      {rationale.flags?.unrecognizedAllergies ? <p className="mt-1 text-amber-200">{uiText('Hay alergias o intolerancias que el sistema no reconoce: no se prepara menú hasta registrar su aclaración.', locale)}</p> : null}
      {rationale.flags?.clinicalContextFields?.length ? <p className="mt-1 text-amber-200">{uiText('Se detectó información que requiere revisión profesional en: ', locale)}{rationale.flags.clinicalContextFields.join(', ')}</p> : null}
      {foods.matched?.length ? <p className="mt-2">{uiText('Alimentos del catálogo: ', locale)}{foods.matched.map((f) => `${f.name} (${f.preparationState ? PREPARATION_LABELS[f.preparationState]?.[locale === 'en' ? 'en' : 'es'] || f.preparationState : uiText('preparación no documentada', locale)})`).join(', ')}</p> : null}
      {foods.unmatched?.length ? <p className="mt-1 text-amber-200">{uiText('Sin datos verificados (nutrientes desconocidos): ', locale)}{foods.unmatched.join(', ')}</p> : null}
      {foods.excluded?.length ? <p className="mt-1">{uiText('Excluidos por alergias o alimentos a evitar: ', locale)}{foods.excluded.join(', ')}</p> : null}
      {rationale.optimization?.solution ? <p className="mt-1">{uiText('Ajuste de cantidades: ', locale)}{uiText(SOLUTION_LABELS[rationale.optimization.solution] || rationale.optimization.solution, locale)}</p> : null}
      <p className="mt-2">{uiText('Suplementos: ninguna sugerencia automática.', locale)}</p>
      {Array.isArray(rationale.warnings) && rationale.warnings.length ? <ul className="mt-2 list-disc space-y-0.5 pl-4 text-neutral-400">{rationale.warnings.map((w) => <li key={w}>{uiText(w, locale)}</li>)}</ul> : null}
      {energy.uncertainty ? <p className="mt-2 text-neutral-500">{uiText(energy.uncertainty, locale)}</p> : null}
    </details>
  );
}
