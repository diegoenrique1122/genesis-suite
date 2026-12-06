import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CalendarClock, CheckCircle2, Clock3, Utensils } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { startRevalidation } from '../utils/revalidation';
import { READ_ERROR, READ_ERROR_MESSAGES, ReadFailure, classifyReadError } from '../utils/readErrors';

const LABELS = {
  EFFECTIVE: ['Plan vigente', 'text-emerald-300', CheckCircle2],
  NO_PLAN: ['Tu coach aún no ha creado un plan nutricional.', 'text-neutral-300', Utensils],
  NO_SELECTION: ['Tu coach todavía no ha seleccionado una versión aprobada.', 'text-neutral-300', Clock3],
  VERSION_SCHEDULED: ['Tu plan está programado y aparecerá cuando comience su vigencia.', 'text-sky-300', CalendarClock],
  VERSION_EXPIRED: ['La vigencia de la versión seleccionada terminó. Consulta con tu coach.', 'genesis-text-warning', Clock3],
  NO_MEALS_FOR_DAY: ['El plan está vigente, pero no contiene comidas para este tipo de día.', 'genesis-text-warning', AlertCircle],
  PROGRAM_SCHEDULED: ['Tu programa todavía no ha comenzado.', 'text-sky-300', CalendarClock],
  PROGRAM_EXPIRED: ['El periodo de tu programa terminó.', 'genesis-text-warning', Clock3],
  PROGRAM_PAUSED: ['Tu programa está pausado. Consulta con tu coach.', 'genesis-text-warning', Clock3],
  PROGRAM_CANCELLED: ['Este programa fue cancelado.', 'text-neutral-300', AlertCircle],
  PROGRAM_PENDING: ['Tu programa está pendiente de activación.', 'text-sky-300', Clock3],
  PROGRAM_UNAVAILABLE: ['No se puede confirmar la vigencia del programa.', 'genesis-text-warning', AlertCircle],
  PROGRAM_NOT_NUTRITION: ['El programa actual no incluye nutrición.', 'text-neutral-300', Utensils],
};

// Hora local del dispositivo del último resultado recibido del servidor (statement_timestamp de la RPC).
const clock = (iso, locale) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-US', { hour: '2-digit', minute: '2-digit' }).format(date);
};
const number = (value, locale) => value == null ? '—' : new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-US', { maximumFractionDigits: 1 }).format(Number(value));

export default function NutritionEffectivePlan({ athleteId, context = false, onOpenNutrition }) {
  const { locale } = useLocale();
  const [dayType, setDayType] = useState('EVERY_DAY');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null); // { kind, message } | null
  const [updatedAt, setUpdatedAt] = useState(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const seq = useRef(0); // invalida respuestas antiguas (cambio de tipo de día, desmontaje)
  const busy = useRef(false);
  const hasResult = useRef(false);

  // El servidor decide qué plan es efectivo. `silent` = revalidación sin pantalla de carga: si falla por red se conserva lo último recibido
  // y se avisa; si el servidor ya no autoriza la lectura, se retira el plan.
  const load = useCallback(async ({ silent = false } = {}) => {
    if (silent && busy.current) return;
    const ticket = ++seq.current;
    busy.current = true;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const { data: program, error: programError, status: programStatus } = await supabase
        .from('athlete_programs')
        .select('id, service_focus')
        .eq('athlete_id', athleteId)
        .in('service_focus', ['NUTRITION', 'BOTH'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (programError) throw new ReadFailure(programError, programStatus);
      let next = { state: 'NO_PLAN' };
      if (program) {
        const { data, error: rpcError, status: rpcStatus } = await supabase.rpc('genesis_get_effective_nutrition_plan', {
          p_program_id: program.id,
          p_day_type: dayType,
        });
        if (rpcError) throw new ReadFailure(rpcError, rpcStatus);
        next = data;
      }
      if (ticket !== seq.current) return;
      setResult(next);
      setUpdatedAt(next?.evaluated_at || new Date().toISOString());
      setRefreshFailed(false);
      setError(null);
    } catch (loadError) {
      if (ticket !== seq.current) return;
      console.error('Genesis effective nutrition read:', loadError);
      // Una denegación comprobada o una sesión inválida retiran el plan de la pantalla; un fallo temporal o desconocido conserva lo último recibido
      // (y lo avisa) solo en una revalidación silenciosa: nunca se afirma una denegación que el servidor no haya respondido.
      const kind = classifyReadError(loadError);
      if (silent && hasResult.current && (kind === READ_ERROR.TEMPORARY || kind === READ_ERROR.UNKNOWN)) {
        setRefreshFailed(true);
        return;
      }
      if (kind === READ_ERROR.DENIED || kind === READ_ERROR.SESSION) {
        setResult(null);
        setRefreshFailed(false);
      }
      setError({ kind, message: READ_ERROR_MESSAGES[kind] });
    } finally {
      if (ticket === seq.current) {
        busy.current = false;
        if (!silent) setLoading(false);
      }
    }
  }, [athleteId, dayType]);

  useEffect(() => { hasResult.current = Boolean(result); }, [result]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    return () => { active = false; };
  }, [load]);

  // Sincronización por consulta al servidor: al volver a la pestaña, recuperar la red o cada pocos minutos con la pestaña visible.
  // No hay suscripción en vivo: un cambio del coach llega cuando el atleta regresa, actualiza o recarga. Se limpia al desmontar.
  useEffect(() => {
    const revalidation = startRevalidation({ refresh: () => load({ silent: true }) });
    return () => {
      revalidation.stop();
      seq.current += 1; // lo que siga en vuelo ya no actualiza un componente desmontado
    };
  }, [load]);

  const state = result?.state;
  const [message, color, Icon] = LABELS[state] || ['Estado nutricional no disponible.', 'text-neutral-300', AlertCircle];
  const plan = result?.effective_plan;

  return (
    <section className={`rounded-2xl border border-emerald-500/20 bg-[#111] ${context ? 'p-4' : 'p-6 shadow-xl'}`} aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-widest text-white">
            <Utensils size={18} className="text-emerald-400" />{uiText(context ? 'Referencia nutricional de hoy' : ' Plan nutricional aprobado', locale)}</h2>
          <p className="mt-2 text-xs text-neutral-400">{uiText(context ? 'Esta referencia permite comparar lo previsto con el cumplimiento declarado; no modifica el plan.' : 'Información del programa y versión seleccionados por tu coach.', locale)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
            {updatedAt ? <span data-testid="nutrition-updated">{uiText("Actualizado a las ", locale)}{clock(updatedAt,locale)}</span> : null}
            <button type="button" data-testid="nutrition-refresh" onClick={() => void load({ silent: true })} className="underline">{uiText("Actualizar", locale)}</button>
          </p>
          {refreshFailed ? (
            <p role="status" data-testid="nutrition-stale" className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-200">{uiText("No pudimos actualizar. Se muestra lo último recibido a las ", locale)}{clock(updatedAt,locale)}{uiText("; puede estar desactualizado.", locale)}</p>
          ) : null}
        </div>
        {plan ? <label className="text-xs text-neutral-400">{uiText("Tipo de día", locale)}<select value={dayType} onChange={(event) => setDayType(event.target.value)} className="ml-2 rounded-lg border border-neutral-700 bg-black px-2 py-2 text-white">
            <option value="EVERY_DAY">{uiText("Diario", locale)}</option>
            <option value="TRAINING_DAY">{uiText("Entrenamiento", locale)}</option>
            <option value="REST_DAY">{uiText("Descanso", locale)}</option>
          </select></label> : null}
      </div>

      {loading ? <p role="status" className="mt-5 text-sm text-neutral-400">{uiText("Cargando plan…", locale)}</p> : null}
      {!loading && error ? (
        <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm text-amber-200">
          <span data-testid={`nutrition-error-${error.kind}`}>{uiText(error.message,locale)}</span><button type="button" onClick={() => void load()} className="rounded-lg border border-amber-500/30 px-3 py-2 font-bold">{uiText("Reintentar", locale)}</button>
        </div>
      ) : null}
      {!loading && !error && !plan ? (
        <div className={`mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-black/30 p-4 text-sm ${color}`}>
          <Icon size={18} aria-hidden="true" /><p className="flex-1">{uiText(message,locale)}</p>
          {context && onOpenNutrition ? <button type="button" onClick={onOpenNutrition} className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-bold text-emerald-200">{uiText('Abrir Nutrición', locale)}</button> : null}
        </div>
      ) : null}

      {!loading && !error && plan ? (
        <div className="mt-5 space-y-5">
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-300"><CheckCircle2 size={15} /> {uiText(message,locale)}</p>
            <h3 className="mt-2 text-lg font-black text-white">{plan.title}</h3>
            <p className="mt-1 text-xs text-neutral-400">{uiText("Versión ", locale)}{plan.version_number}{uiText(" · Fecha local: ", locale)}{plan.local_date} · {plan.time_zone}</p>
            {plan.plan_note ? <p className="mt-3 whitespace-pre-wrap text-sm text-neutral-300">{plan.plan_note}</p> : null}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [uiText("Calorías", locale), plan.target_calories_kcal, 'kcal'],
              [uiText("Proteína", locale), plan.target_protein_g, 'g'],
              [uiText("Carbohidratos", locale), plan.target_carbs_g, 'g'],
              [uiText("Grasas", locale), plan.target_fat_g, 'g'],
            ].map(([label, value, unit]) => (
              <div key={label} className="rounded-xl border border-neutral-800 bg-black/40 p-3 text-center">
                <span className="block text-[10px] font-bold uppercase tracking-wide text-neutral-500">{label}</span>
                <span className="mt-1 block font-mono text-lg font-black text-white">{number(value,locale)} <small className="text-[10px] text-neutral-500">{unit}</small></span>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            {(plan.meals || []).map((meal) => (
              <article key={meal.id} className="rounded-xl border border-neutral-800 bg-black/30 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="font-bold text-white">{meal.meal_number}. {meal.title}</h4>
                  <span className="text-xs text-neutral-500">{meal.local_time || uiText("Hora no especificada", locale)}</span>
                </div>
                {meal.instructions ? <p className="mt-2 text-xs text-neutral-400">{meal.instructions}</p> : null}
                <ul className="mt-3 space-y-2">
                  {(meal.items || []).map((item) => (
                    <li key={item.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-white/5 pt-2 text-sm">
                      <span className="text-neutral-200">
                        {item.food_name}{item.preparation ? ` · ${item.preparation}` : ''}
                        {item.nutrient_source === 'FOOD_CATALOG' && item.source_reference ? <small className="mt-1 block text-[10px] text-emerald-300">{uiText("Fuente verificada: USDA FoodData Central · ", locale)}{item.source_reference}</small> : null}
                      </span>
                      <span className="text-right text-neutral-400">
                        <span className="block">{number(item.quantity,locale)} {item.quantity_unit}{item.portion_description ? ` · ${item.portion_description}` : ''}</span>
                        {item.calories_kcal != null ? <small className="block text-[10px] text-neutral-500">{number(item.calories_kcal,locale)} {uiText("kcal", locale)} · {uiText("P", locale)} {number(item.protein_g,locale)} {uiText("g", locale)} · {uiText("C", locale)} {number(item.carbs_g,locale)} {uiText("g", locale)} · {uiText("G", locale)} {number(item.fat_g,locale)} {uiText("g", locale)}</small> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
