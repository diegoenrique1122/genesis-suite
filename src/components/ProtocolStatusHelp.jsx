import { useLocale } from '../contexts/LocaleContext';

export default function ProtocolStatusHelp() {
  const { locale } = useLocale();
  const en = locale === 'en';
  const steps = en ? [
    ['New / incomplete', 'Initial preparation. The athlete can submit the generated routine for review; it is not yet authorized for recording workouts.'],
    ['Locked / under review', 'The routine is waiting for the coach’s review. The athlete cannot complete and save a workout session.'],
    ['Approved / unlocked', 'The coach validated the routine. The athlete can record workouts while the purchased program is active and within its dates.'],
  ] : [
    ['Nuevo / incompleto', 'Preparación inicial. El atleta puede enviar la rutina generada a revisión; todavía no está autorizada para registrar entrenamientos.'],
    ['Bloqueado / en auditoría', 'La rutina espera la revisión del entrenador. El atleta no puede completar y guardar una sesión de entrenamiento.'],
    ['Aprobado / desbloqueado', 'El entrenador validó la rutina. El atleta puede registrar entrenamientos mientras el programa contratado esté activo y dentro de sus fechas.'],
  ];
  return <details className="mt-2 max-w-xl text-xs text-neutral-400" data-testid="protocol-status-help">
    <summary className="cursor-pointer underline underline-offset-4">{en ? 'How to use these statuses' : 'Cómo usar estos estados'}</summary>
    <ol className="mt-3 space-y-2">{steps.map(([title,description])=><li key={title}><strong>{title}: </strong>{description}</li>)}</ol>
    <p className="mt-3">{en ? 'The selector only changes the status; it does not save routine edits. If you changed exercises or sets, save and approve from Training. Reserve New for initial preparation; use Under review to review an existing routine.' : 'El selector solo cambia el estado; no guarda las ediciones de la rutina. Si modificaste ejercicios o series, guarda y aprueba desde Entreno. Reserva Nuevo para la preparación inicial; usa En auditoría para revisar una rutina existente.'}</p>
    <p className="mt-3">{en ? 'These statuses preserve history and do not activate or renew a program. Versioned nutrition requires its own draft, review, approval and selection. Request a new goal assessment from Overview → Goal change.' : 'Estos estados conservan el historial y no activan ni renuevan un programa. La nutrición versionada requiere su propio borrador, revisión, aprobación y selección. Solicita una nueva evaluación de objetivo desde General → Cambio de objetivo.'}</p>
  </details>;
}
