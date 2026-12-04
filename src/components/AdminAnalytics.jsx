import { useLocale } from '../contexts/LocaleContext';
import { buildAdminAnalytics } from '../services/adminAnalytics';
import { adminPlanLabel } from '../utils/adminDisplayText.js';

export default function AdminAnalytics({ coaches, athletes, plan, onPlanChange, onViewAthletes, className = '' }) {
  const { locale } = useLocale();
  const copy = (es,en) => locale === 'en' ? en : es;
  const data = buildAdminAnalytics(coaches,athletes,plan);
  const max = Math.max(1,...data.ranked.map(coach => coach.count));
  const format = value => new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(value);
  return <section className={`genesis-panel p-6 ${className}`} data-testid="admin-analytics">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><h3 className="text-lg font-black">{copy('Atletas y capacidad de la red','Athletes and network capacity')}</h3>
        <p className="mt-2 text-xs opacity-70">{copy('Corte actual de coaches activos. El filtro corresponde a la licencia del entrenador; las barras muestran los planes de sus atletas.','Current snapshot of active coaches. The filter is the coach license; bars show their athletes’ plans.')}</p></div>
      <label className="text-xs">{copy('Licencia del coach','Coach license')}
        <select className="admin-filter ml-2" value={plan} onChange={event => onPlanChange(event.target.value)}>
          <option value="ALL">{copy('Todas','All')}</option>{['IGNICION','EVOLUCION','ELITE'].map(value => <option key={value} value={value}>{adminPlanLabel(value, locale)}</option>)}
        </select>
      </label>
    </div>
    <dl className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
      {[[copy('Coaches activos','Active coaches'),data.ranked.length],[copy('Atletas vinculados','Linked athletes'),data.managedCount],
        [copy('Atletas por coach','Athletes per coach'),format(data.ranked.length ? data.managedCount/data.ranked.length : 0)],
        [copy('Coaches sin atletas','Coaches without athletes'),data.withoutAthletes]].map(([label,value]) =>
        <div key={label} className="rounded-xl border border-current/15 p-4"><dt className="text-xs opacity-70">{label}</dt><dd className="mt-2 text-3xl font-black">{value}</dd></div>)}
    </dl>
    <div className="mt-7 grid gap-8 lg:grid-cols-2">
      <div><h4 className="font-bold text-sm">{copy('Atletas por entrenador · 8 mayores carteras','Athletes by coach · 8 largest rosters')}</h4>
        <p className="mt-1 text-xs opacity-60">{copy('Escala en atletas. Selecciona una fila para consultar su directorio.','Scale in athletes. Select a row to view its directory.')}</p>
        <div className="mt-4 space-y-3">{data.ranked.slice(0,8).map(coach =>
          <button key={coach.id} type="button" onClick={() => onViewAthletes(coach.id)} className="block w-full text-left rounded-lg p-2 hover:bg-current/5" aria-label={`${coach.full_name}: ${coach.count} ${copy('atletas','athletes')}`}>
            <span className="flex justify-between gap-2 text-xs"><span className="truncate">{coach.full_name}</span><strong>{coach.count}</strong></span>
            <span className="mt-2 block h-2 rounded bg-current/10"><span className="block h-full rounded bg-blue-400" style={{width:`${coach.count/max*100}%`}}/></span>
          </button>)}
          {!data.ranked.length && <p className="text-sm opacity-70">{copy('No hay coaches activos con esta licencia.','No active coaches with this license.')}</p>}
        </div>
      </div>
      <div><h4 className="font-bold text-sm">{copy('Distribución de planes de atletas','Athlete plan distribution')}</h4>
        <p className="mt-1 text-xs opacity-60">{copy('Porcentaje sobre los atletas vinculados del filtro.','Percentage of linked athletes in this filter.')} {copy('Total:','Total:')} {data.managedCount}</p>
        <div className="mt-4 space-y-5">{data.plans.map(({key,count,percent}) => <div key={key}>
          <div className="flex justify-between text-xs"><span>{adminPlanLabel(key, locale)}</span><strong>{count} · {format(percent)} %</strong></div>
          <div className="mt-2 h-3 rounded bg-current/10" role="meter" aria-label={adminPlanLabel(key, locale)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${count} / ${data.managedCount}`}>
            <div className="h-full rounded" style={{width:`${percent}%`,background:key==='ELITE'?'var(--genesis-accent)':key==='EVOLUCION'?'#60a5fa':'#9ca3af'}}/>
          </div>
        </div>)}</div>
        {!data.managedCount && <p className="mt-4 text-sm opacity-70">{copy('Todavía no hay atletas vinculados en este filtro.','No linked athletes in this filter yet.')}</p>}
      </div>
    </div>
  </section>;
}
