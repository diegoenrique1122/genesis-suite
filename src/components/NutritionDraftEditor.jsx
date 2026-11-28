import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import {
  DAY_TYPES, QUANTITY_UNITS, deviceTimeZone, draftWarnings, emptyDraftForm, emptyItem, emptyMeal, listTimeZones, validateDraftForm,
} from '../services/nutritionPlanService';

const DAY_LABELS = { EVERY_DAY: 'Diario', TRAINING_DAY: 'Día de entrenamiento', REST_DAY: 'Día de descanso' };
const UNIT_LABELS = { G: 'g', ML: 'ml', SERVING: 'porción', UNIT: 'unidad' };
const INPUT = 'mt-1 w-full rounded-lg border bg-black px-2 py-2 text-sm text-white';

function Field({ label, error, children }) {
  return (
    <label className="block text-xs text-neutral-300">
      {label}
      {children}
      {error ? <span role="alert" className="mt-1 block text-[11px] text-rose-300">{error}</span> : null}
    </label>
  );
}

// Editor mínimo de un borrador del plan nutricional: crea (versionId nulo) o reemplaza un borrador mediante
// genesis_save_nutrition_draft. La zona horaria no se asume: el coach la elige y se confirma para el atleta.
export default function NutritionDraftEditor({ service, programId, versionId = null, initialForm = null, onSaved, onCancel }) {
  const [form, setForm] = useState(versionId ? null : initialForm ?? emptyDraftForm());
  const [revision, setRevision] = useState(null);
  const [loading, setLoading] = useState(Boolean(versionId));
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [notice, setNotice] = useState(null);
  const [stale, setStale] = useState(false);
  const [initial, setInitial] = useState(() => JSON.stringify(versionId ? null : initialForm ?? emptyDraftForm()));
  const device = useMemo(() => deviceTimeZone(), []);

  const loadDraft = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const loaded = await service.loadDraftForm(versionId);
      if (loaded.status !== 'DRAFT') throw new Error('La versión ya no es un borrador.');
      setInitial(JSON.stringify(loaded.form));
      setForm(loaded.form);
      setRevision(loaded.revision);
      setStale(false);
      setNotice(null);
    } catch (error) {
      console.error('Genesis nutrition draft load:', error);
      setLoadError('No pudimos cargar el borrador. Intenta nuevamente.');
    } finally {
      setLoading(false);
    }
  }, [service, versionId]);

  useEffect(() => {
    if (!versionId) return undefined;
    let active = true;
    queueMicrotask(() => {
      if (active) void loadDraft();
    });
    return () => { active = false; };
  }, [versionId, loadDraft]);

  const zones = useMemo(() => listTimeZones([form?.timeZone, device].filter(Boolean)), [form?.timeZone, device]);
  const errors = useMemo(() => (form ? Object.fromEntries(validateDraftForm(form).map((e) => [e.field, e.message])) : {}), [form]);
  const warnings = useMemo(() => (form ? draftWarnings(form) : []), [form]);
  const dirty = form !== null && JSON.stringify(form) !== initial;

  const patch = (changes) => setForm((f) => ({ ...f, ...changes }));
  const patchMeal = (mi, changes) => setForm((f) => ({ ...f, meals: f.meals.map((m, i) => (i === mi ? { ...m, ...changes } : m)) }));
  const patchItem = (mi, ii, changes) => setForm((f) => ({
    ...f,
    meals: f.meals.map((m, i) => (i === mi ? { ...m, items: m.items.map((it, j) => (j === ii ? { ...it, ...changes } : it)) } : m)),
  }));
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
    if (dirty && !window.confirm('Hay cambios sin guardar. ¿Descartarlos?')) return;
    onCancel();
  };
  const reloadFromServer = () => {
    if (dirty && !window.confirm('Se perderán tus cambios sin guardar y se cargará la versión del servidor. ¿Continuar?')) return;
    void loadDraft();
  };

  if (loading) return <p role="status" className="text-sm text-neutral-400">Cargando borrador…</p>;
  if (loadError) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm text-amber-200">
        <span>{loadError}</span>
        <span className="flex gap-2">
          <button type="button" onClick={() => void loadDraft()} className="rounded-lg border border-amber-500/30 px-3 py-2 font-bold">Reintentar</button>
          <button type="button" onClick={onCancel} className="rounded-lg border border-neutral-600 px-3 py-2 font-bold text-neutral-300">Cerrar</button>
        </span>
      </div>
    );
  }

  return (
    <form className="space-y-5 rounded-xl border border-emerald-500/30 bg-black/40 p-4" onSubmit={(event) => { event.preventDefault(); void save(); }} noValidate>
      <h4 className="text-sm font-black uppercase tracking-widest text-white">{versionId ? 'Editar borrador' : 'Nuevo borrador'}</h4>

      {notice ? (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-200">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{notice.text}</span>
        </p>
      ) : null}
      {stale ? (
        <div className="rounded-xl border border-amber-500/30 p-3 text-sm text-amber-200">
          <p>Otra sesión modificó este borrador. Tus cambios siguen en pantalla pero no se guardaron.</p>
          <button type="button" onClick={reloadFromServer} className="mt-2 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold">Cargar la versión del servidor</button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Título del plan" error={err("title")}>
          <input value={form.title} onChange={(e) => patch({ title: e.target.value })} maxLength={120} aria-invalid={Boolean(err('title'))} className={`${INPUT} ${border('title')}`} />
        </Field>
        <div>
          <Field label="Zona horaria del plan (obligatoria)" error={err("timeZone")}>
            <select value={form.timeZone} onChange={(e) => patch({ timeZone: e.target.value })} aria-invalid={Boolean(err('timeZone'))} className={`${INPUT} ${border('timeZone')}`}>
              <option value="">Selecciona la zona del atleta…</option>
              {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </select>
          </Field>
          <p className="mt-1 text-[11px] text-neutral-400">
            Genesis no tiene una zona horaria guardada del atleta; elige la de su ubicación. Define cuándo empieza y termina cada día del plan.
          </p>
          {device && form.timeZone !== device ? (
            <div className="mt-2 rounded-lg border border-neutral-700 p-3 text-[11px] text-neutral-300">
              <p>La zona de este dispositivo es <strong className="text-neutral-100">{device}</strong>: es la del dispositivo del coach, no la del atleta; confírmala para el atleta antes de usarla.</p>
              <button type="button" onClick={() => patch({ timeZone: device })} className="mt-2 min-h-[36px] rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200">Usar {device}</button>
            </div>
          ) : null}
        </div>
        <Field label="Inicio de vigencia" error={err("startsOn")}>
          <input type="date" value={form.startsOn} onChange={(e) => patch({ startsOn: e.target.value })} aria-invalid={Boolean(err('startsOn'))} className={`${INPUT} ${border('startsOn')}`} />
        </Field>
        <Field label="Fin de vigencia (opcional, no incluido)" error={err("endsOn")}>
          <input type="date" value={form.endsOn} onChange={(e) => patch({ endsOn: e.target.value })} aria-invalid={Boolean(err('endsOn'))} className={`${INPUT} ${border('endsOn')}`} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['calories', 'Calorías objetivo (kcal)'], ['protein', 'Proteína objetivo (g)'], ['carbs', 'Carbohidratos objetivo (g)'], ['fat', 'Grasas objetivo (g)']].map(([field, label]) => (
          <Field key={field} label={label} error={err(field)}>
            <input inputMode="decimal" value={form[field]} onChange={(e) => patch({ [field]: e.target.value })} aria-invalid={Boolean(err(field))} className={`${INPUT} ${border(field)}`} />
          </Field>
        ))}
      </div>

      <Field label="Nota del plan (opcional)" error={err("note")}>
        <textarea value={form.note} onChange={(e) => patch({ note: e.target.value })} rows={2} maxLength={4000} className={`${INPUT} ${border('note')}`} />
      </Field>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h5 className="text-xs font-black uppercase tracking-widest text-neutral-300">Comidas</h5>
          <button type="button" onClick={() => patch({ meals: [...form.meals, emptyMeal()] })} className="flex items-center gap-1 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200"><Plus size={14} aria-hidden="true" /> Agregar comida</button>
        </div>
        {err('meals') ? <p role="alert" className="text-[11px] text-rose-300">{err('meals')}</p> : null}
        {warnings.map((w) => <p key={w} className="text-[11px] text-amber-300">{w}</p>)}

        {form.meals.map((meal, mi) => (
          <fieldset key={mi} className="space-y-3 rounded-xl border border-neutral-800 p-3">
            <legend className="px-1 text-xs font-bold text-neutral-400">Comida {mi + 1}</legend>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Tipo de día" error={err(`meals.${mi}.dayType`)}>
                <select value={meal.dayType} onChange={(e) => patchMeal(mi, { dayType: e.target.value })} className={`${INPUT} ${border(`meals.${mi}.dayType`)}`}>
                  {DAY_TYPES.map((d) => <option key={d} value={d}>{DAY_LABELS[d]}</option>)}
                </select>
              </Field>
              <Field label="Nombre" error={err(`meals.${mi}.title`)}>
                <input value={meal.title} onChange={(e) => patchMeal(mi, { title: e.target.value })} maxLength={120} className={`${INPUT} ${border(`meals.${mi}.title`)}`} />
              </Field>
              <Field label="Hora (HH:MM, opcional)" error={err(`meals.${mi}.localTime`)}>
                <input type="time" value={meal.localTime} onChange={(e) => patchMeal(mi, { localTime: e.target.value })} className={`${INPUT} ${border(`meals.${mi}.localTime`)}`} />
              </Field>
              <div className="flex items-end">
                <button type="button" onClick={() => patch({ meals: form.meals.filter((_, i) => i !== mi) })} className="flex items-center gap-1 rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300"><Trash2 size={14} aria-hidden="true" /> Quitar comida</button>
              </div>
            </div>
            <Field label="Indicaciones (opcional)" error={err(`meals.${mi}.instructions`)}>
              <textarea value={meal.instructions} onChange={(e) => patchMeal(mi, { instructions: e.target.value })} rows={2} maxLength={4000} className={`${INPUT} ${border(`meals.${mi}.instructions`)}`} />
            </Field>
            {err(`meals.${mi}.items`) ? <p role="alert" className="text-[11px] text-rose-300">{err(`meals.${mi}.items`)}</p> : null}

            {meal.items.map((item, ii) => {
              const p = `meals.${mi}.items.${ii}`;
              return (
                <div key={ii} className="space-y-2 rounded-lg border border-neutral-800 bg-black/30 p-3">
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field label="Alimento" error={err(`${p}.foodName`)}>
                      <input value={item.foodName} onChange={(e) => patchItem(mi, ii, { foodName: e.target.value })} maxLength={200} className={`${INPUT} ${border(`${p}.foodName`)}`} />
                    </Field>
                    <Field label="Cantidad" error={err(`${p}.quantity`)}>
                      <input inputMode="decimal" value={item.quantity} onChange={(e) => patchItem(mi, ii, { quantity: e.target.value })} className={`${INPUT} ${border(`${p}.quantity`)}`} />
                    </Field>
                    <Field label="Unidad" error={err(`${p}.unit`)}>
                      <select value={item.unit} onChange={(e) => patchItem(mi, ii, { unit: e.target.value })} className={`${INPUT} ${border(`${p}.unit`)}`}>
                        {QUANTITY_UNITS.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
                      </select>
                    </Field>
                    <Field label={item.unit === 'SERVING' || item.unit === 'UNIT' ? 'Descripción de la porción (obligatoria)' : 'Descripción de la porción (opcional)'} error={err(`${p}.portion`)}>
                      <input value={item.portion} onChange={(e) => patchItem(mi, ii, { portion: e.target.value })} maxLength={500} className={`${INPUT} ${border(`${p}.portion`)}`} />
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[['calories', 'Calorías (kcal)'], ['protein', 'Proteína (g)'], ['carbs', 'Carbohidratos (g)'], ['fat', 'Grasas (g)']].map(([field, label]) => (
                      <Field key={field} label={label} error={err(`${p}.${field}`)}>
                        <input inputMode="decimal" value={item[field]} onChange={(e) => patchItem(mi, ii, { [field]: e.target.value })} className={`${INPUT} ${border(`${p}.${field}`)}`} />
                      </Field>
                    ))}
                    <div className="flex items-end">
                      <button type="button" onClick={() => patchMeal(mi, { items: meal.items.filter((_, j) => j !== ii) })} className="flex items-center gap-1 rounded-lg border border-neutral-600 px-3 py-2 text-xs font-bold text-neutral-300"><Trash2 size={14} aria-hidden="true" /> Quitar</button>
                    </div>
                  </div>
                  <p className="text-[11px] text-neutral-500">Nutrientes del alimento para la cantidad indicada. Déjalos vacíos si no se conocen: vacío significa desconocido, no cero. Fuente: declarado por el coach.</p>
                </div>
              );
            })}
            <button type="button" onClick={() => patchMeal(mi, { items: [...meal.items, emptyItem()] })} className="flex items-center gap-1 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200"><Plus size={14} aria-hidden="true" /> Agregar alimento</button>
          </fieldset>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-black text-black disabled:opacity-50">
          {saving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />} Guardar borrador
        </button>
        <button type="button" disabled={saving} onClick={cancel} className="rounded-lg border border-neutral-600 px-4 py-2 text-xs font-bold text-neutral-300 disabled:opacity-50">Cancelar</button>
      </div>
    </form>
  );
}
