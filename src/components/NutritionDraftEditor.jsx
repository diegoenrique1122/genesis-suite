import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, Lock, Plus, Save, Trash2, Unlock } from 'lucide-react';
import {
  DAY_TYPES, QUANTITY_UNITS, WEEK_DAYS, deviceTimeZone, draftWarnings, emptyDraftForm, emptyItem, emptyMeal, listTimeZones, validateDraftForm,
} from '../services/nutritionPlanService';
import { readNutritionCatalog } from '../services/nutritionCatalogService';
import { catalogFoodToDraftItem, nutrientsForGrams } from '../utils/nutritionCatalog';
import { foodRestrictionConflicts, nutritionDayTotals, optimizeNutritionDraft } from '../utils/nutritionOptimizer';
import { DEFAULT_PRECISION_MODE, PRECISION_MODES } from '../utils/nutritionRules';
import { formMealSlots } from '../utils/nutritionSlots';
import { applyLocks, lockKeys } from '../services/nutritionProposalService';

const MACRO_LABELS = { protein: 'Proteína', carbs: 'Carbohidratos', fat: 'Grasas' };
const DAY_STATUS = {
  WITHIN_TOLERANCE: ['Dentro del margen de macros', 'text-emerald-300'],
  APPROXIMATE: ['Requiere revisión', 'genesis-text-warning'],
  UNKNOWN_NUTRIENTS: ['Con nutrientes desconocidos: no se evalúa', 'genesis-text-warning'],
  NOT_EVALUATED: ['Hábitos: sin evaluación numérica', 'text-neutral-400'],
};

const DAY_LABELS = { EVERY_DAY: 'Diario', TRAINING_DAY: 'Día de entrenamiento', REST_DAY: 'Día de descanso' };
const WEEK_DAY_LABELS = ['Todos los días', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const UNIT_LABELS = { G: 'g', ML: 'ml', SERVING: 'porción', UNIT: 'unidad' };
const INPUT = 'mt-1 w-full rounded-lg border bg-black px-2 py-2 text-sm text-white';

function Field({ label, error, children }) {
 const { locale } = useLocale();
  return (
    <label className="block text-xs text-neutral-300">
      {uiText(label, locale)}
      {children}
      {error ? <span role="alert" className="mt-1 block text-[11px] text-rose-300">{uiText(error, locale)}</span> : null}
    </label>
  );
}

// Editor mínimo de un borrador del plan nutricional: crea (versionId nulo) o reemplaza un borrador mediante
// genesis_save_nutrition_draft. La zona horaria no se asume: el coach la elige y se confirma para el atleta.
// F2: con `proposal` (borrador de la propuesta automática) se pueden fijar comidas por su clave estable (día, tipo, número);
// las fijadas no se editan aquí, el ajuste de gramajes no las toca y el servidor rechaza cambiarlas al guardar.
export default function NutritionDraftEditor({ service, programId, versionId = null, initialForm = null, onSaved, onCancel, proposal = null, proposalService = null, athleteId = null }) {
  const { locale } = useLocale();
  const [form, setForm] = useState(versionId ? null : initialForm ?? emptyDraftForm());
  const [revision, setRevision] = useState(null);
  const [loading, setLoading] = useState(Boolean(versionId));
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [notice, setNotice] = useState(null);
  const [stale, setStale] = useState(false);
  const [initial, setInitial] = useState(() => JSON.stringify(versionId ? null : initialForm ?? emptyDraftForm()));
  const [catalog, setCatalog] = useState([]);
  const [optimization, setOptimization] = useState(null);
  const [locks, setLocks] = useState([]);
  const [lockBusy, setLockBusy] = useState(false);
  const device = useMemo(() => deviceTimeZone(), []);
  const withProposal = Boolean(proposal && proposalService && versionId && proposal.versionId === versionId);
  const precisionMode = proposal?.precisionMode || initialForm?.precisionMode || DEFAULT_PRECISION_MODE;
  const tolerancePct = PRECISION_MODES[precisionMode]?.tolerancePct ?? null;

  const loadDraft = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const loaded = await service.loadDraftForm(versionId);
      if (loaded.status !== 'DRAFT') throw new Error('La versión ya no es un borrador.');
      let next = loaded.form;
      if (withProposal) {
        const read = await proposalService.read(athleteId, versionId);
        const saved = read.ok ? read.data?.locks ?? [] : [];
        const restrictions = proposal.rationale?.restrictions;
        next = applyLocks({ ...next, surveyRestrictions: restrictions ? { allergenTags: restrictions.allergenTags || [], avoidTerms: restrictions.avoidTerms || [] } : undefined }, saved);
        setLocks(saved);
      }
      setInitial(JSON.stringify(next));
      setForm(next);
      setRevision(loaded.revision);
      setStale(false);
      setNotice(null);
    } catch (error) {
      console.error('Genesis nutrition draft load:', error);
      setLoadError('No pudimos cargar el borrador. Intenta nuevamente.');
    } finally {
      setLoading(false);
    }
  }, [service, versionId, withProposal, proposalService, athleteId, proposal]);

  useEffect(() => {
    if (!versionId) return undefined;
    let active = true;
    queueMicrotask(() => {
      if (active) void loadDraft();
    });
    return () => { active = false; };
  }, [versionId, loadDraft]);

  useEffect(() => {
    let active = true;
    readNutritionCatalog().then((rows) => { if (active) setCatalog(rows); }).catch(() => { if (active) setCatalog([]); });
    return () => { active = false; };
  }, []);

  const zones = listTimeZones([form?.timeZone, device].filter(Boolean));
  const errors = useMemo(() => (form ? Object.fromEntries(validateDraftForm(form).map((e) => [e.field, e.message])) : {}), [form]);
  const warnings = useMemo(() => (form ? draftWarnings(form) : []), [form]);
  const dayTotals = useMemo(() => (form ? nutritionDayTotals(form, { tolerancePct }) : []), [form, tolerancePct]);
  const slots = useMemo(() => (form ? formMealSlots(form.meals) : []), [form]);
  const safeCatalog = catalog.filter((food) => foodRestrictionConflicts(food, form?.surveyRestrictions).length === 0);
  const dirty = form !== null && JSON.stringify(form) !== initial;

  const patch = (changes) => setForm((f) => ({ ...f, ...changes }));
  const patchMeal = (mi, changes) => setForm((f) => ({ ...f, meals: f.meals.map((m, i) => (i === mi ? { ...m, ...changes } : m)) }));
  const patchItem = (mi, ii, changes) => setForm((f) => ({
    ...f,
    meals: f.meals.map((m, i) => (i === mi ? { ...m, items: m.items.map((it, j) => (j === ii ? { ...it, ...changes } : it)) } : m)),
  }));
  const selectCatalogItem = (mi, ii, sourceCode) => {
    const food = catalog.find((entry) => entry.sourceCode === sourceCode);
    if (!food) return;
    patchItem(mi, ii, catalogFoodToDraftItem(food));
  };
  const optimize = () => {
    const result = optimizeNutritionDraft(form, catalog, form.surveyRestrictions, { precisionMode, lockedSlots: lockKeys(locks) });
    setOptimization(result);
    if (result.optimized) setForm(result.form);
  };
  // Fijar o liberar una comida guardada. Con cambios sin guardar no se permite: el candado protege lo que está en el servidor.
  const toggleLock = async (mi) => {
    if (!withProposal || lockBusy) return;
    if (dirty) { setNotice({ tone: 'warn', text: 'Guarda los cambios antes de fijar o liberar comidas.' }); return; }
    setLockBusy(true);
    setNotice(null);
    const meal = form.meals[mi];
    const result = await proposalService.lock(athleteId, proposal, revision, slots[mi], !meal.locked);
    if (result.ok) {
      const read = await proposalService.read(athleteId, versionId);
      const saved = read.ok ? read.data?.locks ?? [] : locks;
      const next = applyLocks(form, saved);
      setLocks(saved);
      setForm(next);
      setInitial(JSON.stringify(next));
    } else if (result.refresh) {
      setStale(true);
    } else {
      setNotice({ tone: 'warn', text: result.message });
    }
    setLockBusy(false);
  };
  const replaceConflict = (conflict, sourceCode) => {
    const replacement = catalog.find((food) => food.sourceCode === sourceCode);
    if (!replacement) return;
    setForm((current) => ({ ...current, meals: current.meals.map((meal) => (
      Number(meal.weekDay || 0) === Number(conflict.weekDay || 0) && meal.title === conflict.meal
        ? { ...meal, items: meal.items.map((item) => item.sourceReference === conflict.sourceCode ? catalogFoodToDraftItem(replacement) : item) }
        : meal
    )) }));
    setOptimization(null);
  };
  const err = (field) => (attempted ? errors[field] : undefined);
  const border = (field) => (err(field) ? 'border-rose-500' : 'border-neutral-700');

  const save = async () => {
    setAttempted(true);
    if (Object.keys(errors).length > 0) {
      setNotice({ tone: 'warn', text: 'Revisa los campos marcados antes de guardar.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    const result = await service.saveDraft({ programId, versionId, expectedRevision: revision, form });
    setSaving(false);
    if (result.ok) {
      onSaved(result.data, { created: !versionId });
      return;
    }
    // Con una revisión obsoleta solo se muestra el aviso propio del editor: el mensaje genérico dice «recargamos el estado»,
    // pero aquí no se recarga nada para no perder lo escrito.
    if (result.refresh) {
      setNotice(null);
      setStale(true);
    } else {
      setNotice({ tone: 'warn', text: result.message });
    }
  };

  const cancel = () => {
    if (dirty && !window.confirm(uiText("Hay cambios sin guardar. ¿Descartarlos?", locale))) return;
    onCancel();
  };
  const reloadFromServer = () => {
    if (dirty && !window.confirm(uiText("Se perderán tus cambios sin guardar y se cargará la versión del servidor. ¿Continuar?", locale))) return;
    void loadDraft();
  };

  if (loading) return <p role="status" className="text-sm text-neutral-400">{uiText("Cargando borrador…", locale)}</p>;
  if (loadError) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm text-amber-200">
        <span>{uiText(loadError, locale)}</span>
        <span className="flex gap-2">
          <button type="button" onClick={() => void loadDraft()} className="rounded-lg border border-amber-500/30 px-3 py-2 font-bold">{uiText("Reintentar", locale)}</button>
          <button type="button" onClick={onCancel} className="rounded-lg border border-neutral-600 px-3 py-2 font-bold text-neutral-300">{uiText("Cerrar", locale)}</button>
        </span>
      </div>
    );
  }

  return (
    <form className="space-y-5 rounded-xl border border-emerald-500/30 bg-black/40 p-4" onSubmit={(event) => { event.preventDefault(); void save(); }} noValidate>
      <h4 className="text-sm font-black uppercase tracking-widest text-white">{versionId ? uiText("Editar borrador", locale) : uiText("Nuevo borrador", locale)}</h4>

      {notice ? (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-200">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{uiText(notice.text, locale)}</span>
        </p>
      ) : null}
      {stale ? (
        <div className="rounded-xl border border-amber-500/30 p-3 text-sm text-amber-200">
          <p>{uiText("Otra sesión modificó este borrador. Tus cambios siguen en pantalla pero no se guardaron.", locale)}</p>
          <button type="button" onClick={reloadFromServer} className="mt-2 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold">{uiText("Cargar la versión del servidor", locale)}</button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={uiText("Título del plan", locale)} error={err("title")}>
          <input value={form.title} onChange={(e) => patch({ title: e.target.value })} maxLength={120} aria-invalid={Boolean(err('title'))} className={`${INPUT} ${border('title')}`} />
        </Field>
        <div>
          <Field label={uiText("Zona horaria del plan (obligatoria)", locale)} error={err("timeZone")}>
            <select value={form.timeZone} onChange={(e) => patch({ timeZone: e.target.value })} aria-invalid={Boolean(err('timeZone'))} className={`${INPUT} ${border('timeZone')}`}>
              <option value="">{uiText("Selecciona la zona del atleta…", locale)}</option>
              {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </select>
          </Field>
          <p className="mt-1 text-[11px] text-neutral-400">{uiText("Genesis no tiene una zona horaria guardada del atleta; elige la de su ubicación. Define cuándo empieza y termina cada día del plan.", locale)}</p>
          {device && form.timeZone !== device ? (
            <div className="mt-2 rounded-lg border border-neutral-700 p-3 text-[11px] text-neutral-300">
              <p>{uiText("La zona de este dispositivo es ", locale)}<strong className="text-neutral-100">{device}</strong>{uiText(": es la del dispositivo del coach, no la del atleta; confírmala para el atleta antes de usarla.", locale)}</p>
              <button type="button" onClick={() => patch({ timeZone: device })} className="mt-2 min-h-[36px] rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200">{uiText("Usar ", locale)}{device}</button>
            </div>
          ) : null}
        </div>
        <Field label={uiText("Inicio de vigencia", locale)} error={err("startsOn")}>
          <input type="date" value={form.startsOn} onChange={(e) => patch({ startsOn: e.target.value })} aria-invalid={Boolean(err('startsOn'))} className={`${INPUT} ${border('startsOn')}`} />
        </Field>
        <Field label={uiText("Fin de vigencia (opcional, no incluido)", locale)} error={err("endsOn")}>
          <input type="date" value={form.endsOn} onChange={(e) => patch({ endsOn: e.target.value })} aria-invalid={Boolean(err('endsOn'))} className={`${INPUT} ${border('endsOn')}`} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['calories', uiText("Calorías objetivo (kcal)", locale)], ['protein', uiText("Proteína objetivo (g)", locale)], ['carbs', uiText("Carbohidratos objetivo (g)", locale)], ['fat', uiText("Grasas objetivo (g)", locale)]].map(([field, label]) => (
          <Field key={field} label={uiText(label, locale)} error={err(field)}>
            <input inputMode="decimal" value={form[field]} onChange={(e) => patch({ [field]: e.target.value })} aria-invalid={Boolean(err(field))} className={`${INPUT} ${border(field)}`} />
          </Field>
        ))}
      </div>

      <div className="space-y-3 rounded-xl border border-sky-500/20 bg-sky-500/5 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h5 className="text-xs font-black uppercase tracking-widest text-sky-200">{uiText("Balance diario de la propuesta", locale)}</h5>
            <p className="mt-1 text-[11px] text-neutral-400">{uiText("El ajuste usa únicamente alimentos vinculados al catálogo y redondea las porciones a múltiplos de 5 g. Sigue siendo una propuesta para revisión del coach.", locale)}</p>
            <p className="mt-1 text-[11px] text-neutral-400">{uiText("Precisión: ", locale)}{precisionMode} · {PRECISION_MODES[precisionMode]?.[locale === 'en' ? 'en' : 'es']}</p>
            {withProposal ? <p className="mt-1 text-[11px] text-neutral-400">{uiText("Las comidas fijadas no se editan ni se ajustan; para cambiarlas, libéralas primero.", locale)}</p> : null}
          </div>
          <button type="button" disabled={!catalog.length} onClick={optimize} className="rounded-lg border border-sky-400/40 px-3 py-2 text-xs font-bold text-sky-100 disabled:opacity-40">{uiText("Ajustar gramajes a objetivos", locale)}</button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {dayTotals.map((day) => <div key={day.weekDay} className="rounded-lg border border-white/10 bg-black/30 p-3 text-[11px] text-neutral-300">
            <p className="font-bold text-white">{uiText(WEEK_DAY_LABELS[day.weekDay] || "Todos los días", locale)}</p>
            <p>{day.calories} {uiText("kcal", locale)} · {uiText("P", locale)} {day.protein} · {uiText("C", locale)} {day.carbs} · {uiText("G", locale)} {day.fat}</p>
            <p data-testid="day-status" data-status={day.status} className={(DAY_STATUS[day.status] || DAY_STATUS.APPROXIMATE)[1]}>{uiText((DAY_STATUS[day.status] || DAY_STATUS.APPROXIMATE)[0], locale)}</p>
            {day.unknownItems ? <p className="genesis-text-warning">{day.unknownItems} {uiText("alimentos sin nutrientes verificados", locale)}</p> : null}
          </div>)}
        </div>
        {optimization?.conflicts?.some((conflict) => conflict.type === 'LOCKED_EXCEEDS_TARGET') ? <div role="alert" data-testid="locked-conflict" className="rounded-lg border border-amber-500/30 p-3 text-xs text-amber-200">
          <p className="font-bold">{uiText("Lo fijado ya supera el objetivo: el resto del día no puede compensarlo. La solución queda marcada como inviable; libera o ajusta una comida fijada.", locale)}</p>
          {optimization.conflicts.filter((conflict) => conflict.type === 'LOCKED_EXCEEDS_TARGET').map((conflict) => (
            <p key={`${conflict.weekDay}-${conflict.macro}`}>{uiText(WEEK_DAY_LABELS[conflict.weekDay] || "Todos los días", locale)} · {uiText(MACRO_LABELS[conflict.macro] || conflict.macro, locale)}: {`${conflict.locked} g / ${conflict.target} g`}</p>
          ))}
        </div> : null}
        {optimization?.conflicts?.some((conflict) => conflict.type === 'RESTRICTION') ? <div role="alert" className="rounded-lg border border-rose-500/30 p-3 text-xs text-rose-200">
          <p className="font-bold">{uiText("No se ajustaron gramajes porque hay alimentos incompatibles con las restricciones declaradas.", locale)}</p>
          {optimization.conflicts.filter((conflict) => conflict.type === 'RESTRICTION').map((conflict) => <div className="mt-2" key={`${conflict.weekDay}-${conflict.meal}-${conflict.sourceCode}`}>
            <p>{conflict.meal}: {conflict.food}</p>
            {conflict.substitutions.length ? <div className="mt-1 flex flex-wrap gap-2">
              <span>{uiText("Sustituciones compatibles:", locale)}</span>
              {conflict.substitutions.map((sourceCode) => {
                const food = catalog.find((entry) => entry.sourceCode === sourceCode);
                return food ? <button type="button" key={sourceCode} onClick={() => replaceConflict(conflict, sourceCode)} className="rounded border border-rose-300/40 px-2 py-1 font-bold">{food.name}</button> : null;
              })}
            </div> : <p>{uiText("No hay una sustitución verificada disponible en la misma categoría.", locale)}</p>}
          </div>)}
        </div> : null}
      </div>

      <Field label={uiText("Nota del plan (opcional)", locale)} error={err("note")}>
        <textarea value={form.note} onChange={(e) => patch({ note: e.target.value })} rows={2} maxLength={4000} className={`${INPUT} ${border('note')}`} />
      </Field>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h5 className="text-xs font-black uppercase tracking-widest text-neutral-300">{uiText("Comidas", locale)}</h5>
          <button type="button" onClick={() => patch({ meals: [...form.meals, emptyMeal()] })} className="flex items-center gap-1 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200"><Plus size={14} aria-hidden="true" />{uiText(" Agregar comida", locale)}</button>
        </div>
        {err('meals') ? <p role="alert" className="text-[11px] text-rose-300">{err('meals')}</p> : null}
        {warnings.map((w) => <p key={w} className="text-[11px] genesis-text-warning">{uiText(w,locale)}</p>)}

        {form.meals.map((meal, mi) => (
          <fieldset key={mi} disabled={Boolean(meal.locked)} data-testid="draft-meal" data-slot={slots[mi] ? `${slots[mi].weekDay}:${slots[mi].dayType}:${slots[mi].mealNumber}` : ''} data-locked={meal.locked ? 'true' : 'false'} className={`space-y-3 rounded-xl border p-3 ${meal.locked ? 'border-sky-500/40 bg-sky-500/5' : 'border-neutral-800'}`}>
            <legend className="flex items-center gap-2 px-1 text-xs font-bold text-neutral-400">
              <span>{uiText("Comida ", locale)}{mi + 1}{meal.title ? ` · ${meal.title}` : ''}</span>
              {withProposal ? (
                <button type="button" aria-pressed={Boolean(meal.locked)} disabled={lockBusy || saving} onClick={() => void toggleLock(mi)} className="flex items-center gap-1 rounded-md border border-sky-400/40 px-2 py-1 text-[11px] font-bold text-sky-100 disabled:opacity-50">
                  {meal.locked ? <Lock size={12} aria-hidden="true" /> : <Unlock size={12} aria-hidden="true" />}{meal.locked ? uiText("Fijada · liberar", locale) : uiText("Fijar comida", locale)}</button>
              ) : null}
            </legend>
            <div className="grid gap-3 sm:grid-cols-5">
              <Field label={uiText("Día de la semana", locale)} error={err(`meals.${mi}.weekDay`)}>
                <select value={meal.weekDay ?? 0} onChange={(e) => patchMeal(mi, { weekDay: Number(e.target.value) })} className={`${INPUT} ${border(`meals.${mi}.weekDay`)}`}>
                  {WEEK_DAYS.map((day) => <option key={day} value={day}>{uiText(WEEK_DAY_LABELS[day], locale)}</option>)}
                </select>
              </Field>
              <Field label={uiText("Tipo de día", locale)} error={err(`meals.${mi}.dayType`)}>
                <select value={meal.dayType} onChange={(e) => patchMeal(mi, { dayType: e.target.value })} className={`${INPUT} ${border(`meals.${mi}.dayType`)}`}>
                  {DAY_TYPES.map((d) => <option key={d} value={d}>{uiText(DAY_LABELS[d],locale)}</option>)}
                </select>
              </Field>
              <Field label={uiText("Nombre", locale)} error={err(`meals.${mi}.title`)}>
                <input value={meal.title} onChange={(e) => patchMeal(mi, { title: e.target.value })} maxLength={120} className={`${INPUT} ${border(`meals.${mi}.title`)}`} />
              </Field>
              <Field label={uiText("Hora (HH:MM, opcional)", locale)} error={err(`meals.${mi}.localTime`)}>
                <input type="time" value={meal.localTime} onChange={(e) => patchMeal(mi, { localTime: e.target.value })} className={`${INPUT} ${border(`meals.${mi}.localTime`)}`} />
              </Field>
              <div className="flex items-end">
                <button type="button" onClick={() => patch({ meals: form.meals.filter((_, i) => i !== mi) })} className="flex items-center gap-1 rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300"><Trash2 size={14} aria-hidden="true" />{uiText(" Quitar comida", locale)}</button>
              </div>
            </div>
            <Field label={uiText("Indicaciones (opcional)", locale)} error={err(`meals.${mi}.instructions`)}>
              <textarea value={meal.instructions} onChange={(e) => patchMeal(mi, { instructions: e.target.value })} rows={2} maxLength={4000} className={`${INPUT} ${border(`meals.${mi}.instructions`)}`} />
            </Field>
            {err(`meals.${mi}.items`) ? <p role="alert" className="text-[11px] text-rose-300">{err(`meals.${mi}.items`)}</p> : null}

            {meal.items.map((item, ii) => {
              const p = `meals.${mi}.items.${ii}`;
              return (
                <div key={ii} className="space-y-2 rounded-lg border border-neutral-800 bg-black/30 p-3">
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field label={uiText("Alimento", locale)} error={err(`${p}.foodName`)}>
                      <input value={item.foodName} onChange={(e) => patchItem(mi, ii, { foodName: e.target.value, nutrientSource: 'COACH_DECLARED', sourceReference: '', catalogBase: null })} maxLength={200} className={`${INPUT} ${border(`${p}.foodName`)}`} />
                    </Field>
                    <Field label={uiText("Cantidad", locale)} error={err(`${p}.quantity`)}>
                      <input inputMode="decimal" value={item.quantity} onChange={(e) => {
                        const base = catalog.find((entry) => entry.sourceCode === item.sourceReference) ?? item.catalogBase;
                        const calculated = item.unit === 'G' ? nutrientsForGrams(base, e.target.value) : null;
                        patchItem(mi, ii, { quantity: e.target.value, ...(calculated || {}) });
                      }} className={`${INPUT} ${border(`${p}.quantity`)}`} />
                    </Field>
                    <Field label={uiText("Unidad", locale)} error={err(`${p}.unit`)}>
                      <select value={item.unit} onChange={(e) => patchItem(mi, ii, { unit: e.target.value, ...(e.target.value === 'G' ? {} : { nutrientSource: 'COACH_DECLARED', sourceReference: '', catalogBase: null }) })} className={`${INPUT} ${border(`${p}.unit`)}`}>
                        {QUANTITY_UNITS.map((u) => <option key={u} value={u}>{uiText(UNIT_LABELS[u],locale)}</option>)}
                      </select>
                    </Field>
                    <Field label={item.unit === 'SERVING' || item.unit === 'UNIT' ? uiText("Descripción de la porción (obligatoria)", locale) : uiText("Descripción de la porción (opcional)", locale)} error={err(`${p}.portion`)}>
                      <input value={item.portion} onChange={(e) => patchItem(mi, ii, { portion: e.target.value })} maxLength={500} className={`${INPUT} ${border(`${p}.portion`)}`} />
                    </Field>
                  </div>
                  <Field label={uiText("Referencia nutricional", locale)}>
                    <select value={item.sourceReference || ''} onChange={(e) => e.target.value ? selectCatalogItem(mi, ii, e.target.value) : patchItem(mi, ii, { nutrientSource: 'COACH_DECLARED', sourceReference: '', catalogBase: null })} className={`${INPUT} border-neutral-700`}>
                      <option value="">{uiText("Datos declarados manualmente por el coach", locale)}</option>
                      {safeCatalog.map((food) => <option key={food.sourceCode} value={food.sourceCode}>{food.name} · {food.sourceCode}</option>)}
                    </select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[['calories', uiText("Calorías (kcal)", locale)], ['protein', uiText("Proteína (g)", locale)], ['carbs', uiText("Carbohidratos (g)", locale)], ['fat', uiText("Grasas (g)", locale)]].map(([field, label]) => (
                      <Field key={field} label={uiText(label, locale)} error={err(`${p}.${field}`)}>
                        <input inputMode="decimal" value={item[field]} onChange={(e) => patchItem(mi, ii, { [field]: e.target.value, nutrientSource: 'COACH_DECLARED', sourceReference: '', catalogBase: null })} className={`${INPUT} ${border(`${p}.${field}`)}`} />
                      </Field>
                    ))}
                    <div className="flex items-end">
                      <button type="button" onClick={() => patchMeal(mi, { items: meal.items.filter((_, j) => j !== ii) })} className="flex items-center gap-1 rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300"><Trash2 size={14} aria-hidden="true" />{uiText(" Quitar", locale)}</button>
                    </div>
                  </div>
                  <p className="text-[11px] text-neutral-500">{item.nutrientSource === 'FOOD_CATALOG'
                    ? uiText("Los nutrientes se recalculan al cambiar los gramos. Fuente: USDA FoodData Central; valida que la descripción y preparación correspondan al alimento real.", locale)
                    : uiText("Nutrientes del alimento para la cantidad indicada. Déjalos vacíos si no se conocen: vacío significa desconocido, no cero. Fuente: declarado por el coach.", locale)}</p>
                </div>
              );
            })}
            <button type="button" onClick={() => patchMeal(mi, { items: [...meal.items, emptyItem()] })} className="flex items-center gap-1 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200"><Plus size={14} aria-hidden="true" />{uiText(" Agregar alimento", locale)}</button>
          </fieldset>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-black text-black disabled:opacity-50">
          {saving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}{uiText(" Guardar borrador", locale)}</button>
        <button type="button" disabled={saving} onClick={cancel} className="rounded-lg border border-neutral-600 px-4 py-2 text-xs font-bold text-neutral-300 disabled:opacity-50">{uiText("Cancelar", locale)}</button>
      </div>
    </form>
  );
}
