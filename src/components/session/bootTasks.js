// F7.2b · Registro de tareas de la capa de arranque (sin componentes: lo comparten BootIndicator y las pantallas).
import { createContext, useContext, useId, useLayoutEffect } from 'react';

export const BootContext = createContext(null);

/** Tareas de la entrada: con ellas la capa dice «Preparando Genesis OS…»; si no, «Cargando…». */
export const ENTRY_TASKS = new Set(['login', 'session', 'identity', 'theme', 'route']);

/** Registra una tarea mientras `active` sea verdadero. Sin proveedor (pruebas aisladas) no hace nada. */
export function useBootTask(name, active = true) {
  const api = useContext(BootContext);
  const id = useId();
  useLayoutEffect(() => {
    if (!api || !active) return undefined;
    api.register(id, name);
    return () => api.unregister(id);
  }, [api, id, name, active]);
}
