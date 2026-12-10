// F7.3 de diciembre · Textos ES/EN de los recorridos guiados, la Ayuda (Playbook) y el Modo Ejemplo.
// Reglas: frases breves, nombres reales de la interfaz («Hoy», «Revisiones», «Completar día»…), sin prometer minutos ahorrados
// ni resultados. La guía explica acciones y enlaces: nunca dice que guarde, apruebe o envíe nada por el usuario.

const lang = (locale) => (locale === 'en' ? 'en' : 'es');

const UI = {
  es: {
    help: 'Ayuda',
    helpTitle: 'Ayuda',
    helpIntro: 'Recorridos y guías breves sobre las herramientas de tu plan. Nada de esta ayuda guarda, aprueba ni envía por ti.',
    close: 'Cerrar ayuda',
    tourSection: 'Recorrido guiado',
    tourStart: 'Iniciar recorrido',
    tourRepeat: 'Repetir recorrido',
    tourDone: 'Ya hiciste este recorrido. Puedes repetirlo cuando quieras.',
    tourSkipped: 'Saltaste este recorrido. Puedes hacerlo cuando quieras.',
    tourNone: 'Aún no hiciste este recorrido.',
    tourUnavailable: 'Esta pantalla no tiene recorrido.',
    demoSection: 'Modo ejemplo',
    demoHelp: 'Explora «Hoy», el «Tablero de flujo» y la búsqueda rápida con una cartera ficticia. No se lee ni se guarda nada de tu cuenta.',
    demoEnter: 'Explorar con cartera de ejemplo',
    demoExit: 'Salir del modo ejemplo',
    guidesSection: 'Guías rápidas',
    guidesEmpty: 'No hay guías rápidas para esta pantalla.',
    stepsLabel: (title) => `Pasos: ${title}`,
    // Invitación inicial (discreta, en la página; nunca tapa formularios).
    inviteTitle: '¿Un recorrido rápido?',
    inviteBody: 'Te mostramos dónde está cada herramienta de tu plan. Puedes saltarlo en cualquier momento.',
    inviteStart: 'Empezar recorrido',
    inviteLater: 'Ahora no',
    inviteRegion: 'Invitación al recorrido guiado',
    // Recorrido
    tourLabel: 'Recorrido guiado',
    counter: (current, total) => `Paso ${current} de ${total}`,
    previous: 'Anterior',
    next: 'Siguiente',
    finish: 'Terminar',
    skip: 'Saltar',
    unavailableNote: 'Disponible con programa activo: se habilita cuando tu coach activa tu programa.',
    announce: (current, total, title, body) => `Paso ${current} de ${total}. ${title}. ${body}`,
    // Modo ejemplo
    demoBanner: 'Modo demostración · Datos ficticios',
    demoBannerHint: 'Nada se lee ni se guarda en tu cuenta.',
    demoExitShort: 'Salir',
    demoDisabled: 'Acción deshabilitada en modo ejemplo',
    demoRegion: 'Aviso del modo ejemplo',
    demoNotifications: 'Notificaciones',
    demoSettings: 'Ajustes',
    demoChat: 'Chat',
    demoFile: 'Ficha del atleta',
    demoCodes: 'Códigos de invitación',
    demoInvitations: 'Invitaciones nominales',
    demoAthleteHint: 'Ficha de ejemplo (no disponible)',
    demoCoverage: (n) => `${n} atletas ficticios`,
    demoSeats: 'Plazas del plan (ejemplo)',
    // Estado de error de la carga real
    loadErrorTitle: 'No se pudo cargar tu roster.',
    loadErrorText: 'Tus datos no se perdieron. Vuelve a intentarlo; si sigue fallando, revisa tu conexión.',
    retry: 'Reintentar',
    // Barra lateral
    collapse: 'Contraer barra lateral',
    expand: 'Expandir barra lateral',
  },
  en: {
    help: 'Help',
    helpTitle: 'Help',
    helpIntro: 'Short tours and guides about the tools in your plan. Nothing in this help saves, approves or sends anything for you.',
    close: 'Close help',
    tourSection: 'Guided tour',
    tourStart: 'Start tour',
    tourRepeat: 'Repeat tour',
    tourDone: 'You already took this tour. You can repeat it whenever you like.',
    tourSkipped: 'You skipped this tour. You can take it whenever you like.',
    tourNone: 'You have not taken this tour yet.',
    tourUnavailable: 'This screen has no tour.',
    demoSection: 'Example mode',
    demoHelp: 'Explore “Today”, the “Flow board” and quick search with a fictional portfolio. Nothing from your account is read or saved.',
    demoEnter: 'Explore with an example portfolio',
    demoExit: 'Exit example mode',
    guidesSection: 'Quick guides',
    guidesEmpty: 'There are no quick guides for this screen.',
    stepsLabel: (title) => `Steps: ${title}`,
    inviteTitle: 'A quick tour?',
    inviteBody: 'We show you where each tool of your plan is. You can skip it at any time.',
    inviteStart: 'Start tour',
    inviteLater: 'Not now',
    inviteRegion: 'Guided tour invitation',
    tourLabel: 'Guided tour',
    counter: (current, total) => `Step ${current} of ${total}`,
    previous: 'Previous',
    next: 'Next',
    finish: 'Finish',
    skip: 'Skip',
    unavailableNote: 'Available with an active program: it unlocks when your coach activates your program.',
    announce: (current, total, title, body) => `Step ${current} of ${total}. ${title}. ${body}`,
    demoBanner: 'Demo mode · Fictional data',
    demoBannerHint: 'Nothing is read from or saved to your account.',
    demoExitShort: 'Exit',
    demoDisabled: 'Action disabled in example mode',
    demoRegion: 'Example mode notice',
    demoNotifications: 'Notifications',
    demoSettings: 'Settings',
    demoChat: 'Chat',
    demoFile: 'Athlete file',
    demoCodes: 'Invitation codes',
    demoInvitations: 'Named invitations',
    demoAthleteHint: 'Example file (not available)',
    demoCoverage: (n) => `${n} fictional athletes`,
    demoSeats: 'Plan seats (example)',
    loadErrorTitle: 'Your roster could not be loaded.',
    loadErrorText: 'Your data was not lost. Try again; if it keeps failing, check your connection.',
    retry: 'Retry',
    collapse: 'Collapse sidebar',
    expand: 'Expand sidebar',
  },
};

export const guidanceText = (locale) => UI[lang(locale)];

// ------------------------------------------------------------------------------------------------ pasos de los recorridos
// Cada paso: título y cuerpo. Algunos cuerpos dependen del plan o de una compuerta (contexto ya normalizado en tours.js).
const STEPS = {
  es: {
    COACH: {
      today: { title: 'Decisiones de hoy', body: () => 'En «Hoy» tienes las decisiones del día, calculadas al abrir, en cuatro colas: Contacto, Revisiones, Continuidad y Registros. Nada se envía solo.' },
      palette: { title: 'Búsqueda rápida', body: () => 'Pulsa Ctrl+K (Cmd+K en Mac) o este botón para ir a una vista, una acción o la ficha de un atleta de tu roster.' },
      drafts: { title: 'Borradores de El Arquitecto', body: () => 'Las propuestas nutricionales llegan a la cola «Revisiones» de «Hoy». «Revisar» abre la ficha del atleta: aprobar se hace allí, con tu confirmación. La tarjeta por sí sola no aprueba nada.' },
      reviews: { title: 'Revisiones', body: () => 'En la cola «Revisiones» de «Hoy» verás cambios de objetivo, reevaluaciones y rutinas pendientes. Tu plan permite consultar el entreno y la nutrición; editar y aprobar requiere Evolución o Élite.' },
      board: { title: 'Tablero de flujo', body: () => 'En «Hoy» puedes cambiar entre «Decisiones de hoy» (lista) y «Tablero de flujo» (columnas por estado). Cambiar de disposición no vuelve a leer los datos.' },
      training: {
        title: 'Entreno y alertas',
        body: (c) => [
          'En «Seguimiento» abres las estadísticas y el historial de cada atleta.',
          c.plan === 'ELITE' ? 'Las tendencias de rendimiento, el volumen sobre tu referencia, la inactividad y la cobertura llegan a «Hoy» con su evidencia; tú decides.'
            : c.plan === 'EVOLUCION' ? 'Las tendencias de rendimiento y el volumen sobre tu referencia llegan a «Hoy» con su evidencia; tú decides.' : null,
          c.v2Write ? 'El dolor informado en una sesión aparece en la cola «Contacto».' : null,
        ].filter(Boolean).join(' '),
      },
      analytics: { title: 'Embudos y cohortes', body: () => 'Mide tu cartera por etapas (alta, primer programa, plan verificable, semanas 4, 8 y 10, renovación) y por cohortes, cada cifra con su denominador.' },
      brand: { title: 'Marca Élite', body: () => 'En Ajustes, «Marca y apariencia · Élite» configura tu nombre comercial, el tema de colores, tu logo como marca de agua, la firma y tu Instagram, en tu panel y en el de tus atletas.' },
    },
    ATHLETE: {
      apps: { title: 'Tu espacio de trabajo', body: () => 'Aquí están las herramientas incluidas en tu plan y en tu programa.' },
      trainerPro: {
        title: 'TrainerPro',
        body: (c) => (c.v2Write
          ? 'Registra cada serie con su carga, sus repeticiones y su RIR (repeticiones en reserva) cuando la rutina lo pida. Si haces otro ejercicio, registra la sustitución con su motivo.'
          : 'Registra cada serie con su carga, sus repeticiones y su RIR (repeticiones en reserva) cuando la rutina lo pida.'),
      },
      architect: { title: 'El Arquitecto', body: () => 'Consulta tu plan nutricional aprobado: cada comida con sus alimentos, su peso estimado y sus macros.' },
      discipline: { title: 'Disciplina · Hoy', body: () => 'Indica si hoy es día de entrenamiento o de descanso y registra tus hábitos. Si registras el entreno en TrainerPro, no hace falta declararlo aquí.' },
      womens: { title: 'Mi ruta', body: () => 'En Women’s Performance, «Mi ruta» muestra tu objetivo, tu bloque, tu semana y lo registrado hoy. «Pedir adaptación» envía tu solicitud; con «Conceder permiso» tu coach Élite la ve y, si lo autorizas, también el resumen de tendencias. Tu registro diario sigue siendo privado.' },
      chat: { title: 'Mensajes', body: () => 'Comunicación directa con tu coach.' },
      help: { title: 'Ayuda', body: () => 'Desde aquí repites este recorrido y lees guías breves cuando quieras.' },
    },
    SUPER_ADMIN: {
      overview: { title: 'Resumen', body: () => 'Panel operativo: coaches activos y pendientes, atletas, solicitudes y su actividad.' },
      licenses: { title: 'Licencias', body: () => 'En «Resumen», la «Cola de solicitudes» y las «Licencias Pendientes de Aprobación» reúnen lo que espera tu decisión. Aprobar o rechazar se hace en su botón.' },
      analytics: { title: 'Analítica B2B', body: () => '«Embudos y cohortes» mide la red de coaches: licencia, primer atleta y tracción, con sus denominadores.' },
      palette: { title: 'Búsqueda rápida', body: () => 'Pulsa Ctrl+K (Cmd+K en Mac) para ir a una vista, un coach, un atleta o una solicitud ya cargados.' },
      signout: { title: 'Cerrar sesión', body: () => 'Cierra esta sesión en este dispositivo. Si hay un límite de inactividad configurado, la sesión avisa antes de cerrarse.' },
    },
  },
  en: {
    COACH: {
      today: { title: 'Today’s decisions', body: () => '“Today” holds the day’s decisions, computed when you open it, in four queues: Contact, Reviews, Continuity and Records. Nothing is sent automatically.' },
      palette: { title: 'Quick search', body: () => 'Press Ctrl+K (Cmd+K on Mac) or this button to jump to a view, an action or the file of an athlete in your roster.' },
      drafts: { title: 'Nutrition Architect drafts', body: () => 'Nutrition proposals arrive in the “Reviews” queue of “Today”. “Review” opens the athlete file: approval happens there, with your confirmation. The card alone approves nothing.' },
      reviews: { title: 'Reviews', body: () => 'The “Reviews” queue of “Today” shows goal changes, reassessments and pending routines. Your plan lets you view training and nutrition; editing and approving require Evolution or Elite.' },
      board: { title: 'Flow board', body: () => 'In “Today” you can switch between “Today’s decisions” (list) and “Flow board” (columns by status). Switching layouts does not read the data again.' },
      training: {
        title: 'Training and alerts',
        body: (c) => [
          '“Tracking” opens each athlete’s statistics and history.',
          c.plan === 'ELITE' ? 'Performance trends, volume above your reference, inactivity and coverage reach “Today” with their evidence; you decide.'
            : c.plan === 'EVOLUCION' ? 'Performance trends and volume above your reference reach “Today” with their evidence; you decide.' : null,
          c.v2Write ? 'Pain reported in a session appears in the “Contact” queue.' : null,
        ].filter(Boolean).join(' '),
      },
      analytics: { title: 'Funnels and cohorts', body: () => 'Measures your portfolio by stage (sign-up, first program, verifiable plan, weeks 4, 8 and 10, renewal) and by cohort, each figure with its denominator.' },
      brand: { title: 'Elite brand', body: () => 'In Settings, “Brand and appearance · Elite” sets your business name, color theme, your logo as a watermark, the signature and your Instagram, on your panel and your athletes’.' },
    },
    ATHLETE: {
      apps: { title: 'Your workspace', body: () => 'Here are the tools included in your plan and your program.' },
      trainerPro: {
        title: 'TrainerPro',
        body: (c) => (c.v2Write
          ? 'Log each set with its load, its reps and its RIR (reps in reserve) when the routine asks for it. If you do a different exercise, log the substitution with its reason.'
          : 'Log each set with its load, its reps and its RIR (reps in reserve) when the routine asks for it.'),
      },
      architect: { title: 'Nutrition Architect', body: () => 'Check your approved nutrition plan: each meal with its foods, their estimated weight and their macros.' },
      discipline: { title: 'Discipline · Today', body: () => 'Say whether today is a training day or a rest day and log your habits. If you log the workout in TrainerPro, you do not need to declare it here.' },
      womens: { title: 'My route', body: () => 'In Women’s Performance, “My route” shows your goal, block, week and what you logged today. “Request an adaptation” sends your request; with “Grant permission” your Elite coach sees it and, if you allow it, the trends summary too. Your daily log stays private.' },
      chat: { title: 'Messages', body: () => 'Direct communication with your coach.' },
      help: { title: 'Help', body: () => 'Repeat this tour and read short guides here whenever you like.' },
    },
    SUPER_ADMIN: {
      overview: { title: 'Overview', body: () => 'Operations panel: active and pending coaches, athletes, requests and their activity.' },
      licenses: { title: 'Licenses', body: () => 'In “Overview”, the “Request queue” and “Licenses Pending Approval” gather what awaits your decision. Approving or rejecting happens on their button.' },
      analytics: { title: 'B2B analytics', body: () => '“Funnels and cohorts” measures the coach network: license, first athlete and traction, with their denominators.' },
      palette: { title: 'Quick search', body: () => 'Press Ctrl+K (Cmd+K on Mac) to jump to a loaded view, coach, athlete or request.' },
      signout: { title: 'Sign out', body: () => 'Ends this session on this device. If an inactivity limit is set, the session warns you before it ends.' },
    },
  },
};

/** Título y cuerpo de un paso del recorrido (`family`: COACH, ATHLETE o SUPER_ADMIN). */
export function tourStepText(family, stepId, locale = 'es', context = {}) {
  const entry = STEPS[lang(locale)]?.[family]?.[stepId];
  if (!entry) return null;
  return { title: entry.title, body: entry.body(context) };
}

// ------------------------------------------------------------------------------------------------ guías (Playbook)
// Tres pasos por guía, sobre tareas reales y con los nombres de la interfaz.
const GUIDES = {
  es: {
    'coach-today': {
      title: 'Priorizar «Hoy»',
      steps: () => [
        'Abre «Hoy» y empieza por la cola «Contacto»: lo que espera una respuesta tuya.',
        '«Revisar» abre la ficha del atleta; «Responder» abre el chat con un borrador editable que solo se envía si lo confirmas.',
        'Si algo puede esperar, «Aplazar» 1, 3 o 7 días. «Descartar» la cierra y puedes reabrirla desde «Descartadas».',
      ],
    },
    'coach-draft': {
      title: 'Revisar un borrador',
      steps: () => [
        'En «Hoy», cola «Revisiones», busca «Propuesta nutricional: borrador con menú para revisar».',
        '«Revisar» abre la ficha del atleta: comprueba las cifras, el menú y su justificación.',
        'Apruébalo o ajústalo desde la ficha. Resolver o descartar la tarjeta no aprueba ni rechaza nada.',
      ],
    },
    'coach-renewals': {
      title: 'Gestionar renovaciones',
      steps: () => [
        'En «Hoy», cola «Continuidad», verás las renovaciones con su fecha de fin y los programas vencidos.',
        '«Coordinar renovación» abre el chat con un borrador editable. Coordinar no cobra ni renueva nada.',
        'Cuando el programa vence, la ficha del atleta ofrece «Renovar programa»: al confirmar se crea el siguiente y el historial se conserva.',
      ],
    },
    'athlete-workout': {
      title: 'Registrar un entreno',
      steps: (c) => [
        'Abre TrainerPro desde «Tu espacio de trabajo».',
        c.v2Write
          ? 'En cada ejercicio anota la carga, las repeticiones y el RIR de cada serie. Si cambias de ejercicio, registra la sustitución con su motivo.'
          : 'En cada ejercicio anota la carga, las repeticiones y el RIR de cada serie.',
        'Pulsa «Completar día» para guardar la sesión.',
      ],
    },
    'athlete-portions': {
      title: 'Leer tus porciones',
      steps: () => [
        'Abre El Arquitecto desde «Tu espacio de trabajo».',
        'En tu plan aprobado, cada comida lista sus alimentos con el «Peso estimado» y los «Macros».',
        'Si tu coach aún revisa el plan, verás el aviso de revisión: nada cambia hasta su aprobación.',
      ],
    },
    'athlete-discipline': {
      title: 'Usar Disciplina',
      steps: () => [
        'Abre Disciplina: la vista «Hoy» muestra el día actual.',
        'Indica si hoy es día de entrenamiento o de descanso y registra tus hábitos.',
        'Si registras el entreno en TrainerPro, no hace falta declararlo aquí.',
      ],
    },
    'athlete-womens': {
      title: 'Pedir una adaptación',
      steps: () => [
        'Abre Women’s Performance y ve a «Mi ruta».',
        'En «Permiso de tu coach Élite», «Conceder permiso» deja que tu coach vea tus solicitudes; el resumen de tendencias es opcional y tu registro diario sigue siendo privado.',
        'Pulsa «Pedir adaptación», elige el tema y envía. Nada cambia en tu plan hasta que tu coach lo apruebe; puedes retirar la solicitud o el permiso.',
      ],
    },
  },
  en: {
    'coach-today': {
      title: 'Prioritize “Today”',
      steps: () => [
        'Open “Today” and start with the “Contact” queue: what is waiting for your answer.',
        '“Review” opens the athlete file; “Reply” opens the chat with an editable draft that is only sent if you confirm it.',
        'If something can wait, “Snooze” it for 1, 3 or 7 days. “Dismiss” closes it and you can reopen it from “Dismissed”.',
      ],
    },
    'coach-draft': {
      title: 'Review a draft',
      steps: () => [
        'In “Today”, “Reviews” queue, look for “Nutrition proposal: draft with a menu to review”.',
        '“Review” opens the athlete file: check the figures, the menu and its rationale.',
        'Approve or adjust it from the file. Resolving or dismissing the card neither approves nor rejects anything.',
      ],
    },
    'coach-renewals': {
      title: 'Handle renewals',
      steps: () => [
        'In “Today”, “Continuity” queue, you will see renewals with their end date and expired programs.',
        '“Coordinate renewal” opens the chat with an editable draft. Coordinating does not charge or renew anything.',
        'When the program expires, the athlete file offers “Renew program”: confirming creates the next one and keeps the history.',
      ],
    },
    'athlete-workout': {
      title: 'Log a workout',
      steps: (c) => [
        'Open TrainerPro from “Your workspace”.',
        c.v2Write
          ? 'For each exercise, enter the load, the reps and the RIR of each set. If you switch exercises, log the substitution with its reason.'
          : 'For each exercise, enter the load, the reps and the RIR of each set.',
        'Press “Complete day” to save the session.',
      ],
    },
    'athlete-portions': {
      title: 'Read your portions',
      steps: () => [
        'Open Nutrition Architect from “Your workspace”.',
        'In your approved plan, each meal lists its foods with their “Estimated weight” and “Macros”.',
        'If your coach is still reviewing the plan, you will see the review notice: nothing changes until it is approved.',
      ],
    },
    'athlete-discipline': {
      title: 'Use Discipline',
      steps: () => [
        'Open Discipline: the “Today” view shows the current day.',
        'Say whether today is a training day or a rest day and log your habits.',
        'If you log the workout in TrainerPro, you do not need to declare it here.',
      ],
    },
    'athlete-womens': {
      title: 'Request an adaptation',
      steps: () => [
        'Open Women’s Performance and go to “My route”.',
        'In “Permission for your Elite coach”, “Grant permission” lets your coach see your requests; the trend summary is optional and your daily log stays private.',
        'Press “Request an adaptation”, choose the topic and send it. Nothing changes in your plan until your coach approves it; you can withdraw the request or the permission.',
      ],
    },
  },
};

/** Título y tres pasos de una guía. */
export function guideText(guideId, locale = 'es', context = {}) {
  const entry = GUIDES[lang(locale)]?.[guideId];
  if (!entry) return null;
  return { title: entry.title, steps: entry.steps(context) };
}
