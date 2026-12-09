// F7.3 de diciembre · Estado de un recorrido guiado en una pantalla: invitación inicial, inicio voluntario, progreso y registro.
// Solo se guarda { completado | saltado, versión } por cuenta y perfil (tours.js). Al desmontar la vista (Atrás, cambio de
// cuenta, salida) el recorrido desaparece sin guardar nada.
import { useCallback, useMemo, useState } from 'react';
import GuidedTour from './GuidedTour.jsx';
import { tourStepText } from '../../guidance/guidanceText.js';
import {
  TOUR_VERSIONS, normalizeTourContext, readTourRecord, selectTourSteps, shouldInviteTour, tourReducer, tourStorageKey,
  writeTourRecord,
} from '../../guidance/tours.js';
import { deviceStorage, probeTourTarget, restoreTourFocus } from '../../guidance/tourDom.js';

/**
 * `profile`: perfil del recorrido (null = sin recorrido). `context`: plan, apps efectivas, compuertas y si la analítica está
 * autorizada (nada de contenido de la cuenta).
 */
export function useGuidedTour({ userId = null, profile = null, locale = 'es', context = {} }) {
  const key = tourStorageKey(userId, profile);
  // Registro guardado por clave: un cambio de perfil (o de cuenta sin desmontar) se lee de nuevo sin efectos.
  const [saved, setSaved] = useState({ key: null, record: null });
  const record = useMemo(
    () => (saved.key === key ? saved.record : readTourRecord(deviceStorage(), userId, profile)),
    [saved, key, userId, profile],
  );
  const [run, setRun] = useState(null);

  const finish = useCallback((status) => {
    const origin = run?.origin || null;
    writeTourRecord(deviceStorage(), userId, profile, status);
    setSaved({ key, record: { status, version: TOUR_VERSIONS[profile] } });
    setRun(null);
    window.requestAnimationFrame(() => restoreTourFocus(origin));
  }, [run, userId, profile, key]);

  const start = useCallback((origin = null) => {
    if (!profile) return false;
    const normalized = normalizeTourContext(profile, context);
    const steps = selectTourSteps(profile, { ...context, probe: probeTourTarget })
      .map((step) => ({ ...step, ...tourStepText(step.family, step.id, locale, normalized) }));
    if (!steps.length) return false;
    const state = tourReducer(undefined, { type: 'START', total: steps.length });
    setRun({ steps, index: state.index, total: state.total, origin });
    return true;
  }, [profile, context, locale]);

  const next = useCallback(() => {
    if (!run) return;
    const state = tourReducer({ status: 'running', index: run.index, total: run.total }, { type: 'NEXT' });
    if (state.status === 'completed') finish('completed');
    else setRun({ ...run, index: state.index });
  }, [run, finish]);

  const previous = useCallback(() => {
    if (!run) return;
    const state = tourReducer({ status: 'running', index: run.index, total: run.total }, { type: 'PREV' });
    setRun({ ...run, index: state.index });
  }, [run]);

  const skip = useCallback(() => finish('skipped'), [finish]);

  // «Ahora no» en la invitación cuenta como saltado (se puede repetir desde Ayuda).
  const dismissInvitation = useCallback(() => {
    writeTourRecord(deviceStorage(), userId, profile, 'skipped');
    setSaved({ key, record: { status: 'skipped', version: TOUR_VERSIONS[profile] } });
  }, [userId, profile, key]);

  const element = run ? (
    <GuidedTour steps={run.steps} index={run.index} locale={locale} onNext={next} onPrev={previous} onSkip={skip} />
  ) : null;

  return {
    profile,
    record,
    running: Boolean(run),
    invite: Boolean(profile && key) && shouldInviteTour(record) && !run,
    start,
    dismissInvitation,
    element,
  };
}
