import { useLocale } from '../contexts/LocaleContext';

export default function ProtocolStatusHelp() {
  const { locale } = useLocale();
  const en = locale === 'en';
  const steps = en ? [
    ['New / incomplete', 'Initial status of a newly registered athlete. The athlete can submit the generated routine for review; it is not yet authorized for recording workouts. You cannot return to it: it is not a way to reset an assessment.'],
    ['Locked / under review', 'The routine is waiting for the coach’s review. The athlete cannot complete and save a workout session.'],
    ['Approved / unlocked', 'The coach validated the routine. The athlete can record workouts while the purchased program is active and within its dates.'],
  ] : [
    ['Nuevo / incompleto', 'Estado inicial de un atleta recién dado de alta. El atleta puede enviar la rutina generada a revisión; todavía no está autorizada para registrar entrenamientos. No se puede volver a él: no es una forma de reiniciar la evaluación.'],
    ['Bloqueado / en auditoría', 'La rutina espera la revisión del entrenador. El atleta no puede completar y guardar una sesión de entrenamiento.'],
    ['Aprobado / desbloqueado', 'El entrenador validó la rutina. El atleta puede registrar entrenamientos mientras el programa contratado esté activo y dentro de sus fechas.'],
  ];
  return <details className="mt-2 max-w-xl text-xs text-neutral-400" data-testid="protocol-status-help">
    <summary className="cursor-pointer underline underline-offset-4">{en ? 'How to use these statuses' : 'Cómo usar estos estados'}</summary>
    <ol className="mt-3 space-y-2">{steps.map(([title,description])=><li key={title}><strong>{title}: </strong>{description}</li>)}</ol>
    <p className="mt-3">{en ? 'The selector only changes the status; it does not save routine edits. If you changed exercises or sets, save and approve from Training. Use Under review to review an existing routine.' : 'El selector solo cambia el estado; no guarda las ediciones de la rutina. Si modificaste ejercicios o series, guarda y aprueba desde Entreno. Usa En auditoría para revisar una rutina existente.'}</p>
    <p className="mt-3">{en ? 'These statuses preserve history and do not activate or renew a program. They do not reset assessments, delete plans or change the goal. To ask the athlete for new information: Overview → Update assessment. To change the goal: Overview → Goal change. Versioned nutrition requires its own draft, review, approval and selection.' : 'Estos estados conservan el historial y no activan ni renuevan un programa. No reinician evaluaciones, no borran planes ni cambian el objetivo. Para pedir datos nuevos al atleta: General → Actualizar evaluación. Para cambiar la meta: General → Cambio de objetivo. La nutrición versionada requiere su propio borrador, revisión, aprobación y selección.'}</p>
  </details>;
}
