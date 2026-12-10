// F7.2b · Un solo indicador visible durante la entrada y las cargas de pantalla completa.
//
// Antes, entre el envío en Login y la primera pantalla operativa se sucedían cinco avisos distintos: el giro del botón, el anillo
// del tema, el texto de la ruta protegida, la pantalla de «Validando seguridad» del límite de carga y el anillo del panel. Ahora
// cada uno de esos puntos registra una TAREA y este proveedor pinta una única capa mientras quede alguna. Las tareas se registran
// en efectos de diseño: cuando una pantalla sustituye a otra en el mismo commit, la capa no parpadea.
import { useCallback, useMemo, useRef, useState } from 'react';
import { useLocale } from '../../contexts/LocaleContext.jsx';
import { BootContext, ENTRY_TASKS, useBootTask } from './bootTasks.js';

const COPY = {
  es: { entry: 'Preparando Genesis OS…', loading: 'Cargando…', signingOut: 'Cerrando sesión…' },
  en: { entry: 'Preparing Genesis OS…', loading: 'Loading…', signingOut: 'Signing out…' },
};

export function BootProvider({ children }) {
  const tasks = useRef(new Map());
  const [names, setNames] = useState('');

  const sync = useCallback(() => {
    setNames([...new Set(tasks.current.values())].sort().join(' '));
  }, []);
  const register = useCallback((id, name) => {
    tasks.current.set(id, name);
    sync();
  }, [sync]);
  const unregister = useCallback((id) => {
    tasks.current.delete(id);
    sync();
  }, [sync]);
  const api = useMemo(() => ({ register, unregister }), [register, unregister]);

  // Mientras hay tareas, las pantallas que esperan no pintan nada debajo (sus cargadores son tareas); Login vuelve inerte su
  // formulario durante el envío.
  return (
    <BootContext.Provider value={api}>
      {children}
      {names ? <BootScreen tasks={names} /> : null}
    </BootContext.Provider>
  );
}

/** Marcador sin interfaz para usar en lugar de un cargador de pantalla completa. */
export function BootTask({ name }) {
  useBootTask(name, true);
  return null;
}

/** La capa: opaca, fija y con un solo mensaje anunciado de forma educada. El anillo no gira con movimiento reducido. */
export function BootScreen({ tasks = '', mode = null }) {
  const { locale } = useLocale();
  const text = COPY[locale] || COPY.es;
  // El texto se fija al aparecer la capa: no cambia a mitad de una misma transición. La salida tiene prioridad y, si la capa
  // apareció por una salida, sigue diciendo «Cerrando sesión…» hasta desaparecer (aunque Login ya haya tomado el relevo).
  const list = tasks.split(' ');
  const [initialMode] = useState(() => {
    if (list.includes('signing-out')) return 'signingOut';
    return list.some((task) => ENTRY_TASKS.has(task)) ? 'entry' : 'loading';
  });
  const label = text[mode || (list.includes('signing-out') ? 'signingOut' : initialMode)] || text.loading;
  return (
    <div className="genesis-boot" data-boot-indicator="" data-boot-tasks={tasks} role="status" aria-live="polite">
      <div className="genesis-loading__ring" aria-hidden="true" />
      <p className="genesis-boot__label">{label}</p>
    </div>
  );
}
