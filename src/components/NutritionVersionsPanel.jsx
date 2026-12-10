import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import NutritionSurvey from './NutritionSurvey';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardCheck, Clock3, Loader2, Lock, Plus } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { createNutritionPlanService, describeSelection, programWritable, scheduleActions, versionActions } from '../services/nutritionPlanService';
import { createNutritionProposalService, localDatePlus } from '../services/nutritionProposalService';
import NutritionDraftEditor from './NutritionDraftEditor';
import NutritionProposalPanel from './NutritionProposalPanel';
import NutritionDraftReview from './NutritionDraftReview';
import { createActiveTimer, recordPilotMetric } from '../services/pilotMetricsService.js';

const SCHEDULE_LABELS = { SCHEDULE: 'Programar', UNSCHEDULE: 'Cancelar programación', REPEAT: 'Repetir semana' };

const STATUS = {
  DRAFT: ['Borrador', 'text-neutral-300 border-neutral-600'],
  PENDING_REVIEW: ['Pendiente de revisión', 'genesis-text-warning border-amber-500/40'],
  APPROVED: ['Aprobada', 'text-emerald-300 border-emerald-500/40'],
  REJECTED: ['Rechazada', 'text-rose-300 border-rose-500/40'],
};

const SUCCESS = {
  SUBMIT: (n) => `Versión ${n} enviada a revisión.`,
  APPROVE: (n) => `Versión ${n} aprobada.`,
  REJECT: (n) => `Versión ${n} rechazada.`,
  SELECT: (n, data) => `Versión ${n} seleccionada (revisión de selección ${data?.selection_revision ?? '—'}). Que el atleta la vea depende de su vigencia y del estado del programa.`,
};

// Texto por estado de la selección (lo decide el servidor; ver describeSelection).
const SELECTION_TEXT = {
  EFFECTIVE: 'vigente ahora según el servidor',
  EFFECTIVE_NO_MEALS: 'dentro de su vigencia, pero sin comidas para el tipo de día consultado (todos los días)',
  VERSION_SCHEDULED: 'seleccionada, pero su vigencia todavía no comienza (versión futura)',
  VERSION_EXPIRED: 'seleccionada, pero su vigencia ya terminó (versión vencida)',
};
const selectionLine = (selection, active, locale) => {
  if (selection.kind === 'NONE' || !active) return uiText('Todavía no hay una versión seleccionada para el atleta.',locale);
  const head = `${uiText('Versión seleccionada:',locale)} ${active.version_number} · ${active.title}`;
  if (selection.kind === 'PROGRAM_NOT_EFFECTIVE') return `${head} — ${uiText('seleccionada, pero',locale)} ${uiText(selection.reason,locale)}; ${uiText('el atleta no la ve ahora.',locale)}`;
  if (selection.kind === 'UNKNOWN') return `${head} — ${uiText('seleccionada; no se pudo comprobar su vigencia ahora.',locale)}`;
  return `${head} — ${uiText(SELECTION_TEXT[selection.kind],locale)}.`;
};

const ACTION_LABELS = { EDIT: 'Editar borrador', SUBMIT: 'Enviar a revisión', APPROVE: 'Aprobar', REJECT: 'Rechazar', SELECT: 'Seleccionar' };

// Panel del coach para crear y editar borradores, enviarlos, revisarlos y seleccionarlos. Toda decisión de
// autoridad la toma el servidor; aquí solo se decide qué mostrar.
export default function NutritionVersionsPanel({ athleteId, onRequestEvaluation, athleteUserId = null, focusDraft = null }) {
  const { locale } = useLocale();
  const service = useMemo(() => createNutritionPlanService(supabase), []);
  const proposalService = useMemo(() => createNutritionProposalService(supabase), []);
  const [repeat, setRepeat] = useState(null); // { versionId, startsOn, endsOn }
  const [proposalTick, setProposalTick] = useState(0); // la encuesta del coach recarga al cambiar la propuesta
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null); // { versionId, action }
  const [surveyForm, setSurveyForm] = useState(null);
  const [editor, setEditor] = useState(null); // { versionId: string | null }
  // F6.3: tiempo ACTIVO (pestaña visible) de cada sesión del editor de borrador; se envía al cerrarlo, fuera de la ruta crítica.
  const editorOpen = editor !== null;
  useEffect(() => {
    if (!editorOpen) return undefined;
    const timer = createActiveTimer();
    return () => {
      const activeMs = timer.stop();
      if (activeMs >= 1000) recordPilotMetric('NUTRITION_EDITOR_ACTIVE', { durationMs: activeMs });
    };
  }, [editorOpen]);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState(null); // { tone: 'ok' | 'warn', text }

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      setData(await service.loadCoachState(athleteId));
    } catch (loadError) {
      console.error('Genesis nutrition versions load:', loadError);
      setError('No pudimos cargar las versiones del plan nutricional. Intenta nuevamente.');
    } finally {
      setLoading(false);
    }
  }, [service, athleteId]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    return () => { active = false; };
  }, [load]);

  const run = async (version, action) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const { program, plan } = data;
    let result;
    if (action === 'SUBMIT') result = await service.submitDraft({ programId: program.id, version });
    else if (action === 'SELECT') result = await service.selectVersion({ programId: program.id, plan, version });
    else result = await service.reviewVersion({ programId: program.id, version, decision: action === 'APPROVE' ? 'APPROVED' : 'REJECTED', note });

    let next;
    if (result.ok) {
      // F2: seleccionar una versión futura con un plan vigente la programa (hoy no cambia).
      next = { tone: 'ok', text: action === 'SELECT' && result.data?.scheduled_version_id === version.id
        ? `Versión ${version.version_number} programada: empieza en su fecha y hoy sigue vigente el plan actual.`
        : SUCCESS[action](version.version_number, result.data) };
      setPending(null);
      setNote('');
    } else {
      next = { tone: 'warn', text: result.message };
      if (result.refresh) { setPending(null); setNote(''); }
    }
    // El estado mostrado siempre se confirma contra el servidor, con éxito o error, y el aviso aparece después
    // para que nunca diga «enviada» mientras la lista todavía muestra el estado anterior.
    await load({ silent: true });
    setNotice(next);
    setBusy(false);
  };

  // F2: programar / cancelar la programación / repetir semana. El servidor decide fechas en la zona de cada versión.
  const runSchedule = async (version, action, dates = null) => {
    if (busy) return;
    if (action === 'SCHEDULE' && !window.confirm(uiText('¿Programar esta versión? Entrará en vigor en su fecha de inicio; hasta entonces el atleta sigue con su plan actual.', locale))) return;
    setBusy(true);
    setNotice(null);
    const { program, plan } = data;
    const result = action === 'REPEAT'
      ? await proposalService.repeatWeek({ programId: program.id, version, startsOn: dates.startsOn, endsOn: dates.endsOn, plan })
      : action === 'UNSCHEDULE' ? await proposalService.unschedule({ programId: program.id, version, plan })
        : await proposalService.schedule({ programId: program.id, versionId: version.id, plan });
    await load({ silent: true });
    setNotice(result.ok
      ? { tone: 'ok', text: action === 'REPEAT' ? `Semana repetida como versión ${result.data?.version_number}, programada desde ${dates.startsOn}.`
        : action === 'SCHEDULE' ? `Versión ${version.version_number} programada: empieza en su fecha y hoy sigue vigente el plan actual.` : 'Programación cancelada.' }
      : { tone: 'warn', text: result.message });
    if (result.ok) setRepeat(null);
    setBusy(false);
  };

  // F7.6: «Editar» desde el borrador automático abre el mismo editor, con la propuesta de esa versión (comidas fijadas).
  const openDraftEditor = async (versionId) => {
    if (editor !== null || busy) return;
    const read = await proposalService.read(athleteId);
    const proposal = read.ok ? read.data?.proposal ?? null : null;
    setNotice(null);
    setPending(null);
    setSurveyForm(null);
    setEditor({ versionId, proposal: proposal?.versionId === versionId ? proposal : null });
  };

  const onDraftSaved = async (saved, { created }) => {
    await load({ silent: true });
    setEditor(null);
    setNotice({
      tone: 'ok',
      text: created
        ? `Borrador creado (versión ${saved.version_number}).`
        : `Borrador actualizado (versión ${saved.version_number}, revisión ${saved.draft_revision}).`,
    });
  };

  if (loading) return <p role="status" className="text-sm text-neutral-400">{uiText("Cargando versiones del plan nutricional…", locale)}</p>;
  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm text-amber-200">
        <span>{uiText(error, locale)}</span>
        <button type="button" onClick={() => void load()} className="rounded-lg border border-amber-500/30 px-3 py-2 font-bold">{uiText("Reintentar", locale)}</button>
      </div>
    );
  }
  if (!data?.program) {
    return (
      <>
        <NutritionProposalPanel athleteId={athleteId} data={data} canManage={false} writable={false} planService={service} proposalService={proposalService} onOpenDraft={() => {}} />
        <NutritionSurvey key={athleteId} athleteId={athleteId} coach onRequestEvaluation={onRequestEvaluation} />
      </>
    );
  }

  const { program, plan, versions, canManage } = data;
  const writable = programWritable(program);
  // «Seleccionada» (plan.active_version_id) no es «vigente»: la vigencia la informa el servidor (data.effective).
  const selection = describeSelection({ plan, effective: data.effective });
  const active = versions.find((v) => v.id === selection.selectedId);
  // F2: versiones programadas (cola) según la lectura del servidor; la primera es la próxima en entrar en vigor.
  const scheduledList = Array.isArray(data.effective?.scheduled) ? data.effective.scheduled : [];
  const scheduledIds = scheduledList.map((entry) => entry.version_id);
  const scheduled = scheduledList.length ? versions.find((v) => v.id === scheduledList[0].version_id) : null;
  const locked = busy || editor !== null;

  return (
    <section className="rounded-3xl border border-emerald-500/20 bg-[#111] p-6 shadow-xl" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-white">
            <ClipboardCheck size={16} className="text-emerald-400" />{uiText(" Versiones del plan nutricional", locale)}</h3>
          <p className="mt-2 text-xs text-neutral-400">
            {selectionLine(selection, active, locale)}
          </p>
          {scheduled ? <p data-testid="scheduled-line" className="mt-1 text-xs text-sky-300">{uiText('Cambio programado: versión ', locale)}{scheduled.version_number} · {scheduled.title} · {uiText('desde ', locale)}{scheduled.starts_on}{scheduledList.length > 1 ? ` · +${scheduledList.length - 1}` : ''}</p> : null}
        </div>
        {canManage && writable && editor === null ? (
          <button type="button" disabled={busy} onClick={() => { setNotice(null); setPending(null); setSurveyForm(null); setEditor({ versionId: null }); }} className="flex items-center gap-1 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-50">
            <Plus size={14} aria-hidden="true" />{uiText(" Nuevo borrador", locale)}</button>
        ) : null}
      </div>
      <p className="mt-2 text-[11px] text-neutral-500">{uiText("El atleta ve la versión seleccionada solo mientras esté dentro de su vigencia y el programa esté efectivo (lo decide el servidor). Para cambiarla: crea o edita un borrador, envíalo a revisión, apruébalo y selecciónalo.", locale)}</p>

      <NutritionDraftReview athleteId={athleteId} athleteUserId={athleteUserId} focusDraft={focusDraft} data={data} planService={service}
        onEdit={(versionId) => void openDraftEditor(versionId)} onRequestEvaluation={onRequestEvaluation}
        onChanged={() => { setProposalTick((n) => n + 1); void load({ silent: true }); }} />

      <NutritionProposalPanel athleteId={athleteId} data={data} canManage={canManage} writable={writable} planService={service}
        proposalService={proposalService} onChanged={() => { setProposalTick((n) => n + 1); void load({ silent: true }); }}
        onOpenDraft={(proposal) => { setNotice(null); setPending(null); setSurveyForm(null); setEditor({ versionId: proposal.versionId, proposal }); }} />

      <NutritionSurvey key={athleteId} athleteId={athleteId} coach refreshToken={proposalTick} onRequestEvaluation={onRequestEvaluation} onPrefill={canManage && writable ? (form) => {
        if (!form) return;
        if (editor && !window.confirm(uiText("¿Cerrar el borrador abierto y preparar uno nuevo desde la encuesta?", locale))) return;
        setSurveyForm(form);
        setEditor({ versionId: null });
      } : null} />

      {!canManage ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-neutral-400"><Lock size={13} aria-hidden="true" />{uiText(" Solo lectura: tu plan de coach no permite gestionar la nutrición.", locale)}</p>
      ) : null}
      {canManage && !writable ? (
        <p className="mt-3 flex items-center gap-2 text-xs genesis-text-warning"><Clock3 size={13} aria-hidden="true" />{uiText(" El programa no admite cambios ahora (debe estar programado o activo y dentro de su vigencia).", locale)}</p>
      ) : null}
      {notice ? (
        <p role="status" className={`mt-3 flex items-start gap-2 rounded-xl border p-3 text-sm ${notice.tone === 'ok' ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200' : 'border-amber-500/30 bg-amber-500/5 text-amber-200'}`}>
          {notice.tone === 'ok' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> : <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
          <span>{uiText(notice.text,locale)}</span>
        </p>
      ) : null}

      {editor !== null ? (
        <div className="mt-4">
          <NutritionDraftEditor
            key={editor.versionId ?? (surveyForm?.note || 'new')}
            service={service}
            initialForm={surveyForm}
            programId={program.id}
            versionId={editor.versionId}
            proposal={editor.proposal ?? null}
            proposalService={proposalService}
            athleteId={athleteId}
            onSaved={onDraftSaved}
            onCancel={() => setEditor(null)}
          />
        </div>
      ) : null}

      {versions.length === 0 ? (
        <p className="mt-4 rounded-xl border border-white/5 bg-black/30 p-4 text-sm text-neutral-300">
          {canManage && writable
            ? uiText("Aún no hay versiones del plan. Crea el primer borrador con «Nuevo borrador».", locale)
            : uiText("Aún no hay versiones del plan.", locale)}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {versions.map((version) => {
            const [label, tone] = STATUS[version.status] || [version.status, 'text-neutral-300 border-neutral-600'];
            const actions = versionActions({ version, plan, program, canManage });
            const scheduling = scheduleActions({ version, plan, program, canManage, scheduledIds });
            const isActive = version.id === selection.selectedId;
            const isScheduled = scheduledIds.includes(version.id) && !isActive;
            const open = pending?.versionId === version.id ? pending.action : null;
            return (
              <li key={version.id} className="rounded-xl border border-neutral-800 bg-black/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-white">{uiText("Versión ", locale)}{version.version_number} · {version.title}</p>
                  <span className="flex items-center gap-2">
                    {isActive ? (
                      <span className={`rounded-full border px-2 py-1 text-[10px] font-black uppercase ${selection.kind === 'EFFECTIVE' ? 'border-emerald-500/40 text-emerald-300' : 'border-sky-500/40 text-sky-300'}`}>
                        {selection.kind === 'EFFECTIVE' ? uiText("Vigente", locale) : uiText("Seleccionada", locale)}
                      </span>
                    ) : null}
                    {isActive && selection.kind === 'VERSION_SCHEDULED' ? <span className="rounded-full border border-sky-500/40 px-2 py-1 text-[10px] font-black uppercase text-sky-300">{uiText("Futura", locale)}</span> : null}
                    {isActive && selection.kind === 'VERSION_EXPIRED' ? <span className="rounded-full border border-amber-500/40 px-2 py-1 text-[10px] font-black uppercase genesis-text-warning">{uiText("Vencida", locale)}</span> : null}
                    {isScheduled ? <span data-testid="scheduled-badge" className="rounded-full border border-sky-500/40 px-2 py-1 text-[10px] font-black uppercase text-sky-300">{uiText("Programada", locale)}</span> : null}
                    <span className={`rounded-full border px-2 py-1 text-[10px] font-black uppercase ${tone}`}>{uiText(label,locale)}</span>
                  </span>
                </div>
                <p className="mt-1 text-xs text-neutral-500">{uiText("Vigencia: ", locale)}{version.starts_on || uiText("sin inicio", locale)} → {version.ends_on || uiText("sin fin", locale)} · {version.time_zone}
                </p>
                {version.review_note ? <p className="mt-2 whitespace-pre-wrap text-xs text-neutral-300">{uiText("Nota de revisión: ", locale)}{version.review_note}</p> : null}

                {(actions.length > 0 || scheduling.length > 0) && !open ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {scheduling.map((action) => (
                      <button
                        key={action}
                        type="button"
                        disabled={locked}
                        onClick={() => {
                          setNotice(null);
                          if (action !== 'REPEAT') { void runSchedule(version, action); return; }
                          const tz = version.time_zone || 'UTC';
                          const startsOn = version.ends_on && version.ends_on > localDatePlus(tz, 0) ? version.ends_on : localDatePlus(tz, 1);
                          const [y, m, d] = startsOn.split('-').map(Number);
                          setRepeat({ versionId: version.id, startsOn, endsOn: new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10) });
                        }}
                        className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-50"
                      >
                        {uiText(SCHEDULE_LABELS[action], locale)}
                      </button>
                    ))}
                    {actions.map((action) => (
                      <button
                        key={action}
                        type="button"
                        disabled={locked}
                        onClick={() => {
                          setNotice(null);
                          setNote('');
                          if (action === 'EDIT') { setPending(null); setEditor({ versionId: version.id }); return; }
                          setPending({ versionId: version.id, action });
                        }}
                        className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-50"
                      >
                        {uiText(ACTION_LABELS[action],locale)}
                      </button>
                    ))}
                  </div>
                ) : null}

                {repeat?.versionId === version.id ? (
                  <form className="mt-3 space-y-3 rounded-lg border border-sky-500/30 bg-black/40 p-3" onSubmit={(event) => { event.preventDefault(); void runSchedule(version, 'REPEAT', repeat); }}>
                    <p className="text-xs text-neutral-300">{uiText('Crea una versión NUEVA con el mismo contenido para las fechas elegidas y la programa. Esta versión aprobada no cambia y el plan de hoy tampoco.', locale)}</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs text-neutral-300">{uiText('Desde', locale)}
                        <input type="date" required value={repeat.startsOn} onChange={(e) => setRepeat({ ...repeat, startsOn: e.target.value })} className="mt-1 w-full rounded-lg border border-neutral-700 bg-black px-2 py-2 text-sm text-white" />
                      </label>
                      <label className="block text-xs text-neutral-300">{uiText('Hasta (no incluido, opcional)', locale)}
                        <input type="date" value={repeat.endsOn} onChange={(e) => setRepeat({ ...repeat, endsOn: e.target.value })} className="mt-1 w-full rounded-lg border border-neutral-700 bg-black px-2 py-2 text-sm text-white" />
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <button type="submit" disabled={busy} className="flex items-center gap-2 rounded-lg bg-sky-300 px-3 py-2 text-xs font-black text-black disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{uiText('Repetir y programar', locale)}</button>
                      <button type="button" disabled={busy} onClick={() => setRepeat(null)} className="rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300 disabled:opacity-50">{uiText('Cancelar', locale)}</button>
                    </div>
                  </form>
                ) : null}

                {open ? (
                  <div className="mt-3 space-y-3 rounded-lg border border-neutral-700 bg-black/40 p-3">
                    {open === 'APPROVE' || open === 'REJECT' ? (
                      <>
                      <label className="block text-xs text-neutral-300">{uiText("Nota de revisión (obligatoria)", locale)}<textarea
                          value={note}
                          onChange={(event) => setNote(event.target.value)}
                          maxLength={4000}
                          rows={3}
                          className="mt-1 w-full rounded-lg border border-neutral-700 bg-black p-2 text-sm text-white"
                        />
                      </label>
                      {/* EVAL: aprobar, seleccionar y entrar en vigor son pasos distintos. */}
                      {open === 'APPROVE' ? <p data-testid="approve-explainer" className="text-xs text-neutral-300">{uiText("Aprobar valida el contenido, pero el atleta aún no lo ve: después selecciona esta versión para que entre en vigor dentro de su vigencia.", locale)}</p> : null}
                      </>
                    ) : (
                      <p className="text-sm text-neutral-200">
                        {open === 'SUBMIT' ? [uiText("¿Enviar la versión ", locale), (version.version_number), uiText(" a revisión? Ya no podrá editarse.", locale)].join('') : [uiText("¿Seleccionar la versión ", locale), (version.version_number), uiText("? El atleta la verá mientras esté dentro de su vigencia y el programa esté efectivo.", locale)].join('')}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy || ((open === 'APPROVE' || open === 'REJECT') && note.trim().length === 0)}
                        onClick={() => void run(version, open)}
                        className="flex items-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-black text-black disabled:opacity-50"
                      >
                        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{uiText(" Confirmar", locale)}</button>
                      <button type="button" disabled={busy} onClick={() => { setPending(null); setNote(''); }} className="rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300 disabled:opacity-50">{uiText("Cancelar", locale)}</button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
