import { useMemo, useState } from 'react';
import { Search, X, Plus, ArrowLeftRight } from 'lucide-react';
import { useLocale } from '../contexts/LocaleContext';
import { uiText } from '../i18n/interfaceText';
import { EQUIPMENT, MUSCLE_GROUPS, REGIONS, equipmentLabel, groupLabel, inferMuscleGroup, regionLabel, searchExerciseCatalog } from '../data/coachExerciseCatalog';
import { hasCatalogExercise } from '../utils/coachRoutineDraft';

export default function CoachExerciseLibrary({dayNumber,exercises,onSelect,onCustom,onClose,replaceIndex=null}) {
 const {locale}=useLocale();
 const [query,setQuery]=useState(''),[muscle,setMuscle]=useState(''),[region,setRegion]=useState(''),[equipment,setEquipment]=useState(''),[environment,setEnvironment]=useState(''),[limit,setLimit]=useState(24),[message,setMessage]=useState('');
 const results=useMemo(()=>searchExerciseCatalog({query,muscle,region,equipment,environment}),[query,muscle,region,equipment,environment]);
 const effectiveMuscle=muscle||inferMuscleGroup(query);
 const setFilter=(setter,value)=>{setter(value);setLimit(24);};
 const pick=entry=>{onSelect(entry);setMessage(uiText('Ejercicio añadido al día',locale)+' '+dayNumber);};
 return <section className="genesis-workflow-panel space-y-4" data-testid="coach-exercise-library" aria-label={uiText('Biblioteca de ejercicios',locale)} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
  <div className="flex items-start justify-between gap-4">
   <div><h3 className="text-sm font-bold">{uiText('Biblioteca de ejercicios',locale)} · {uiText('Día',locale)} {dayNumber}</h3><p className="mt-1 text-xs text-neutral-400">{replaceIndex===null?uiText('Busca un músculo o ejercicio y añádelo a este día.',locale):uiText('Sustituye el ejercicio conservando series, repeticiones, RIR y descanso.',locale)}</p></div>
   <button type="button" onClick={onClose} aria-label={uiText('Cerrar biblioteca',locale)} className="p-2"><X size={18}/></button>
  </div>
  <label className="block text-xs font-semibold">{uiText('Buscar músculo o ejercicio',locale)}<span className="relative block"><Search size={16} className="absolute left-3 top-4 text-neutral-400"/><input autoFocus type="search" value={query} onChange={e=>{setFilter(setQuery,e.target.value);if(inferMuscleGroup(e.target.value)!==inferMuscleGroup(query))setRegion('');}} className="genesis-workflow-input" style={{paddingLeft: '2.5rem'}} placeholder={uiText('Ej.: pecho, pectoral superior, remo, tríceps…',locale)}/></span></label>
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
   <label className="text-xs">{uiText('Grupo muscular',locale)}<select aria-label={uiText('Grupo muscular',locale)} value={effectiveMuscle} onChange={e=>{setFilter(setMuscle,e.target.value);setRegion('');setQuery('');}} className="genesis-workflow-input"><option value="">{uiText('Todos los grupos',locale)}</option>{MUSCLE_GROUPS.map(group=><option key={group.id} value={group.id}>{groupLabel(group.id,locale)}</option>)}</select></label>
   <label className="text-xs">{uiText('Zona o énfasis',locale)}<select aria-label={uiText('Zona o énfasis',locale)} value={region} onChange={e=>setFilter(setRegion,e.target.value)} disabled={!effectiveMuscle} className="genesis-workflow-input disabled:opacity-50"><option value="">{uiText('Todas las zonas',locale)}</option>{(REGIONS[effectiveMuscle]||[]).map(([id])=><option key={id} value={id}>{regionLabel(effectiveMuscle,id,locale)}</option>)}</select></label>
   <label className="text-xs">{uiText('Equipo',locale)}<select aria-label={uiText('Equipo',locale)} value={equipment} onChange={e=>setFilter(setEquipment,e.target.value)} className="genesis-workflow-input"><option value="">{uiText('Todos los equipos',locale)}</option>{Object.keys(EQUIPMENT).map(id=><option key={id} value={id}>{equipmentLabel(id,locale)}</option>)}</select></label>
   <label className="text-xs">{uiText('Entorno',locale)}<select aria-label={uiText('Entorno',locale)} value={environment} onChange={e=>setFilter(setEnvironment,e.target.value)} className="genesis-workflow-input"><option value="">{uiText('Todos',locale)}</option><option value="GYM">{uiText('Gimnasio',locale)}</option><option value="HOME">{uiText('Casa',locale)}</option></select></label>
  </div>
  <p className="text-xs text-neutral-400">{uiText('Las zonas indican énfasis, no aislamiento. En pecho: superior, media e inferior son referencias prácticas del pectoral mayor. No todos los músculos se dividen en tres zonas.',locale)}</p>
  <div className="flex flex-wrap items-center justify-between gap-3 text-xs"><span role="status">{results.length} {uiText('ejercicios encontrados',locale)}</span><button type="button" onClick={()=>{setQuery('');setMuscle('');setRegion('');setEquipment('');setEnvironment('');setLimit(24);}} className="underline">{uiText('Limpiar filtros',locale)}</button></div>
  {message&&<p role="status" className="text-xs">{message}</p>}
  <ul className="max-h-96 space-y-2 overflow-y-auto overscroll-contain pr-1" aria-label={uiText('Resultados de ejercicios',locale)}>
   {results.slice(0,limit).map(entry=>{const included=hasCatalogExercise(exercises,entry,replaceIndex);return <li key={entry.id} className="rounded-xl border border-[var(--genesis-border)] bg-[var(--genesis-bg)] p-3" data-testid="catalog-exercise" data-muscle={entry.muscle} data-region={entry.region}>
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h4 className="text-sm font-semibold">{locale==='en'?entry.nameEn:entry.name}</h4><p className="mt-1 text-xs text-neutral-400">{groupLabel(entry.muscle,locale)} · {regionLabel(entry.muscle,entry.region,locale)}</p><p className="mt-1 text-xs text-neutral-400">{equipmentLabel(entry.equipment,locale)} · {locale==='en'?entry.patternEn:entry.movement_pattern}</p></div>
    <button type="button" disabled={included} onClick={()=>pick(entry)} className="genesis-workflow-secondary flex shrink-0 items-center gap-1 text-xs disabled:opacity-40" aria-label={(replaceIndex===null?uiText('Añadir',locale):uiText('Sustituir',locale))+' '+(locale==='en'?entry.nameEn:entry.name)}>{replaceIndex===null?<Plus size={14}/>:<ArrowLeftRight size={14}/>}<span>{included?uiText('Ya está en este día',locale):replaceIndex===null?uiText('Añadir',locale):uiText('Sustituir',locale)}</span></button>
   </div></li>;})}
  </ul>
  {!results.length&&<p className="py-4 text-center text-sm text-neutral-400">{uiText('No hay coincidencias. Cambia los filtros o crea un ejercicio personalizado.',locale)}</p>}
  {results.length>limit&&<button type="button" onClick={()=>setLimit(limit+24)} className="genesis-workflow-secondary text-xs">{uiText('Mostrar más ejercicios',locale)}</button>}
  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--genesis-border)] pt-3"><p className="text-xs text-neutral-400">{uiText('El prellenado es un punto de partida editable. Revisa la dosis y las indicaciones antes de guardar y aprobar.',locale)}</p><button type="button" onClick={onCustom} className="genesis-workflow-secondary text-xs">{uiText('Crear ejercicio personalizado',locale)}</button></div>
 </section>;
}
