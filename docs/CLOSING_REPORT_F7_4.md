# Reporte de cierre · F7.4 de diciembre: Insignias personalizadas y cuestionario de selección

> **Numeración.** «F7.4 de diciembre = Insignias personalizadas» pertenece al lote de diciembre, después de F7.1 Command
> Center, F7.2 Analítica comercial, F7.2b Sesión y marca y F7.3 Recorridos. La F7 histórica del mapa (Women's Performance,
> F7.1–F7.4) conserva su numeración: la **F7.4 histórica** («Integración, seguridad y pruebas por elegibilidad») sigue siendo
> esa y su avance está en F6.

Fecha: 9 de diciembre de 2026. Rama `feat/fase-7-4-custom-badges` en `C:\Users\diego\genesis-f7-4`, desde `develop` =
`f7-3-closed` = `bbea90c`.

**Estado: CERRADA EN REVISIÓN · ACEPTADA POR DIEGO (9 dic 2026, UTC) · integración local en `develop` con `f7-4-closed`
(M) · sin push ni publicación.**
- Diego aprobó el lote G el 9 de diciembre, solo para `genesis-f5-review`. La migración quedó instalada y registrada
  (historial 105 → 106, huella f74 exacta, datos previos intactos) y la aceptación alojada de A pasó (A.6).
- La aceptación alojada encontró un defecto de A en «Otorgar insignia» (H.9), corregido en F7.4.12 y verificado.
- B está aceptado en Docker y en revisión.
- Diego dio el visto bueno visual a F7.4 sobre `a4ea8ef` (M.1). Los datos de su revisión visual se borraron y revisión
  volvió al estado previo: f74, historial 106 (M.2). F7.4.14 registra la aceptación.

**Resumen**
- **Candidata:** `src/` = `b4400af` (F7.4.12). Desde `a9075f8` (F7.4.5) solo cambia «Otorgar insignia»: el diálogo
  toma la última lista del gestor (H.9). F7.4.6–F7.4.11 tocan solo `scripts/lab/`, `tools/review/` y `docs/`;
  F7.4.13 y F7.4.14 (aceptación), solo `docs/`.
- **A · Insignias**
  - Docker: servidor 82/82, ciclo de migración 19/19 y concurrencia 16/16; E2E 109/109 en nueve superficies, claro y
    oscuro, ES/EN, 390 y 1280 px (incluye A.fresh, la prueba del defecto de H.9).
  - Escala: 149 atletas, 30/30 frente a la base.
  - Revisión, con F7.4 instalada (A.6): permisos 48/48, suites SQL F0–F7 sin antepuesta 901/902 (CA.38, de base) y E2E
    de insignias 109/109 sobre `b4400af`.
- **B · Cuestionario**
  - Docker: 13 unitarias, paridad base↔candidata 48/48 y accesibilidad 89/89.
  - Revisión, fase B (sin F7.4 instalada): F2 41/41, alta 27/27, continuidad 66/66 y la candidata servida (encuesta
    nutricional, estadísticas y avisos 18/18, huecos de aceptación 38/38). F1 32/32 e idioma 15/15 tras adaptar sus
    arneses (H.6 y H.8).
  - Con F7.4 instalada (fase A) vuelven a pasar F1, alta, continuidad e idioma.
- **Regresiones F0–F7.3:** ninguna regresión de F7.4. En Docker, los fallos son de base o de laboratorio (C.3). En
  revisión, con F7.4 instalada, pasan F7.3, F7.2b, F7.1 (150/150), F7.2, F6, F5–F1, alta, continuidad y los 9 arneses de
  la candidata servida (C.2).
- **verify y espacios:** lint, 21 scripts, 320/320 unitarias y compilación. `git diff --check bbea90c..HEAD` sin avisos.
- **Revisión:** f74, historial 106, 0 cuentas `f0-*`, las mismas 19 cuentas QA de encargos anteriores y la instantánea sin
  cambios después de cada corrida (E). Ningún dato QA de F7.4.

## Criterios del encargo

| § | Criterio | Evidencia | Resultado |
|---|---|---|---|
| 0 | Base `develop` = `f7-3-closed` = `bbea90c`; copia y rama aisladas | A0 | Cumple |
| 0 | $0, sin dependencias nuevas ni imágenes de insignias en Storage | `package.json` y `package-lock.json` sin cambios; medalla SVG propia; sin Storage (A.3) | Cumple |
| 0 | `main`, producción, Workers, worktree principal y stashes fuera | PROD (0 peticiones a producción en cada corrida); sin push; 2 stashes intactos | Cumple |
| 0 | Banderas de V2 e invitaciones, purga desactivada y permisos F0–F7.3 conservados | K0 de los E2E que lo comprueban y candidata servida (compuertas apagadas); la migración solo añade objetos (huella, A.2); en revisión, huella f74 exacta (incluye las ACL de `public` y `private`), las 68 tablas previas y el cron sin cambios, permisos 48/48 y suites SQL F0–F7 (A.6) | Cumple |
| 0 | No elegir la política comercial en silencio | Política B decidida por Diego el 9 dic (A.1) | Cumple |
| 0 | No ampliar el acceso a datos de Women's | CB.61 (la RPC no lee Women's); B no cambia lecturas (paridad) | Cumple |
| 0 | Una mejora visual no abre encuestas ni genera avisos | CB.20b (las entregas no escriben avisos, correos ni colas); W.none (B); paridad: mismas llamadas | Cumple |
| A | Plantillas del Coach Élite: crear con vista previa, editar, archivar y restaurar; máximo 24 activas | CB.10–CB.14d, concurrencia (tope 24); E2E A.create, A.archive, K.icons | Cumple |
| A | Entregar a atletas activos y asignados de cualquier plan, con resumen previo y resultado del servidor | CB.20–CB.25, P.recipients, A.award, A.profile; A.fresh (la recién creada aparece en «Otorgar», H.9) | Cumple (tras F7.4.12) |
| A | Repetición: una por plantilla, atleta y día local; doble clic y reintento sin duplicar | CB.23a–CB.25; concurrencia | Cumple |
| A | Inmutable lo recibido; la reasignación y la bajada de plan no borran logros | CB.26a–CB.29b | Cumple |
| A | Vitrina del atleta: «Nueva», marcar vista, Génesis aparte, @usuario solo válido | CB.40–CB.42b, CB.30a–b; V.open, V.seen, V.detail | Cumple |
| A | Cero llamadas de insignias desde «Hoy», el tablero y la analítica | Z.today, Z.board, Z.analytics (también «Mi Tribu», fichas y portal); escala: peticiones idénticas a la base | Cumple |
| A | Rendimiento con 149 atletas frente a la base | D.1: 30/30 | Cumple |
| A | Migración: ciclo, reversión y concurrencia | 19/19 y 16/16 (A.4) | Cumple |
| A | Lote exacto antes de instalar en revisión | G | Cumple: aprobado por Diego e instalado (A.6) |
| B | Objetivo en tarjetas: 4 códigos, «Recomposición corporal» explicada, sin preselección | K.onboarding; unitarias; paridad | Cumple |
| B | Actividad habitual separada de las sesiones; el límite 3 compartido entre Ligera y Moderada, explicado | K.quick (nota SHARED_LIMIT); unitarias | Cumple |
| B | Alimentos en multiselección con «Otro»; «Ninguna» explícita; una alergia desconocida nunca es «ninguna» | K.space, K.none; unitarias; paridad | Cumple |
| B | Opciones numéricas rápidas; «Sigue igual» / «Cambiar respuesta» | K.quick, K.meals; paridad (S3, S6) | Cumple |
| B | Resumen editable por bloque | K.enter, K.edit, K.back | Cumple |
| B | Reevaluación solo con los módulos pedidos; «Completar datos» solo con lo que falta; historial intacto | Paridad (S3, S4, P.hist); superficies `reassessment` y `missing` | Cumple |
| B | No inventar datos; paridad base↔candidata | Paridad 48/48; diferencias intencionadas en B.3 | Cumple |
| E | Unitarias, SQL, ciclo de migración y concurrencia | 320/320; 82/82; 19/19; 16/16 | Cumple |
| E | Móvil/escritorio, ES/EN, teclado, claro/oscuro, contraste AA, nombres accesibles, movimiento reducido | A: 109/109 (Docker y revisión); B: 89/89 | Cumple (sin lector de pantalla real, I) |
| E | Regresiones F0–F7.3 en serie, también en revisión | C | Cumple: sin regresiones de F7.4 en Docker, en la fase B ni en la fase A con F7.4 instalada (C.2, C.3) |
| E | verify, `git diff --check` y tamaño | F, D.2 | Cumple |
| E | Limpiar solo los datos QA de este encargo | CLEAN de cada corrida; E | Cumple |
| E | Commits locales, informe, checkpoint, mapa, continuidad y evidencia separada por entregable | L; `docs/audits/f7-4-december/` (`a-custom-badges/`, `b-selection-questionnaire/`) | Cumple |
| E | Aceptación visual de Diego y limpieza de los datos de su revisión | M.1, M.2; `a-custom-badges/review/visual-review-acceptance.txt` | Cumple: visto bueno el 9 dic sobre `a4ea8ef` |

## A0. Base y alcance

- **Base:** `develop` = `f7-3-closed` = `bbea90c` (comprobado al empezar). La rama parte de ahí; 2 stashes.
- **Commits:** F7.4.0 `379e657` (mapa y continuidad), F7.4.1 `8e31b2b` (servidor de A), F7.4.2 `ccebb29` (interfaz de A),
  F7.4.3 `5d2bce2` (B), F7.4.4 `b3c036d` (accesibilidad de B), F7.4.5 `a9075f8` (accesibilidad y E2E de A, escala y
  tamaño), F7.4.6 `d95272f` (instalador del lote), F7.4.7 `e145cac` (modo revisión del arnés de A y expectativa de F7.1),
  F7.4.8 `a9e5ff9` (sección D del arnés de F1 alojada), F7.4.9 `c073345` y F7.4.10 `b631e37` (expectativas del arnés
  de idioma, H.8), F7.4.11 `fb918ed` (informe y evidencia hasta la presentación del lote), F7.4.12 `b4400af` (corrección
  de «Otorgar insignia», H.9), F7.4.13 `a4ea8ef` (informe tras la instalación y la aceptación en revisión) y F7.4.14
  (aceptación visual de Diego, M).
- **Diff** (`git diff --stat bbea90c..b631e37`): 55 archivos (30 nuevos y 25 modificados, ninguno borrado), +9139/−215.
  F7.4.12 añade 4 archivos modificados (+80/−14): el diálogo, `coachBadges.js`, su unitaria y el arnés de insignias.
  - `src/`: 29 archivos (15 nuevos), +3100/−107.
  - `tests/unit/`: `f7-4-custom-badges.test.mjs` (24; 25 desde F7.4.12) y `f7-4-questionnaire.test.mjs` (13).
  - `supabase/`: la migración, su reversión y la suite `tests/f7/20_custom_badges.sql`.
  - `scripts/lab/`: ciclo de migración, concurrencia e instalador del lote.
  - `tools/review/`: arneses de F7.4, mediciones de accesibilidad compartidas, el auxiliar `questionnaire-ui.mjs` y los
    arneses de regresión que responden formularios (B.5).
  - `docs/`: mapa y continuidad (F7.4.0).
- **Sin cambios:** `package.json`, `package-lock.json`, funciones Edge, políticas y definiciones de tablas existentes, cron,
  banderas de compilación (`VITE_TRAINER_PRO_V2_WRITE`, `VITE_COACH_ATHLETE_INVITATIONS`) y la purga desactivada.
- **Fuera del encargo y sin tocar:** `main`, producción (no se consultó), Workers, el worktree principal, las demás copias
  (solo se copiaron, idénticas, las fotos locales de prueba de F1 desde la copia de F7.3), los 2 stashes y F8.

## A. Entregable A · Insignias personalizadas

### A.1 Política de receptor

Diego eligió la opción **B** el 9 de diciembre: pueden recibir insignias todos los atletas **activos y asignados** del Coach
Élite, de cualquier plan (Ignición, Evolución o Élite). «Activo y asignado» es la definición vigente de F0
(`private.genesis_coach_active_athlete_count`): `athletes_profile.coach_id` del coach, cuenta ACTIVE y un programa ACTIVE,
SCHEDULED o PAUSED con `ends_at > now()`. `planDefinitions` muestra la vitrina en los tres planes de atleta.

### A.2 Servidor: migración `20261209010000_genesis_f7_4_custom_badges`

- **`private.coach_badge_templates`:** plantillas del coach.
  - Título de 3 a 48 caracteres y descripción de hasta 140.
  - Icono y acento de catálogos cerrados; revisión y archivado lógico.
  - Títulos activos únicos por coach, sin distinguir mayúsculas.
  - Máximo 24 activas, también con solicitudes simultáneas (bloqueo consultivo por coach).
- **`private.coach_badge_awards`:** cada entrega guarda una **copia** de lo visible: título, descripción, icono, acento y
  nombre del emisor.
  - Guarda también el emisor, el receptor, la fecha del servidor, el día local del atleta en su zona de F4 y una nota de
    hasta 180 caracteres.
  - Es inmutable: solo «vista» cambia, una vez (disparador de guarda).
  - Editar o archivar la plantilla no cambia lo recibido; borrarla deja la entrega con `template_id` nulo.
- **Regla de repetición:** una entrega por plantilla, atleta y día local del atleta. El doble clic, el reintento o la
  concurrencia devuelven la entrega existente (ALREADY_AWARDED; `sameRequest` si es la misma solicitud).
- **`public.genesis_coach_badges(p_action, p_payload)`:** única puerta (SECURITY DEFINER, `search_path` vacío, EXECUTE
  solo para `authenticated`).
  - En cada llamada verifica identidad, sesión y cuenta activas, rol, plan Élite del coach, asignación y estado vigentes
    del atleta, y propiedad de la plantilla.
  - Coach Élite: COACH_OVERVIEW, COACH_RECIPIENTS, COACH_AWARDS (páginas de 25), TEMPLATE_CREATE, TEMPLATE_UPDATE,
    TEMPLATE_ARCHIVE, TEMPLATE_RESTORE y AWARD.
  - Atleta: MY_BADGES (sus entregas y aparte las insignias de Génesis) y MARK_SEEN (idempotente, solo las propias).
  - El Super Admin no tiene ninguna acción.
  - El coach solo ve las entregas que él otorgó a atletas que **hoy** tiene asignados.
  - El @usuario del emisor solo se devuelve si sigue siendo Coach Élite activo y el usuario guardado es válido.
- **Objetos:** 2 tablas (RLS activada, sin políticas y con `revoke all` a public, anon, authenticated y service_role), 4
  índices, 2 restricciones únicas, 1 disparador de guarda y 12 funciones (11 privadas sin EXECUTE para clientes y la RPC).
  Claves foráneas a `coaches_profile` (cascada o nulo) y `athletes_profile` (cascada).
- **Qué lee y qué no:**
  - Lee sin modificar `users_master`, `coaches_profile`, `athletes_profile`, `athlete_programs`, `badges_dictionary`,
    `athlete_earned_badges` y las fuentes de zona de F4.
  - No cambia filas, políticas, banderas, cron ni Edge.
  - No lee Women's, diarios, fotos, chat ni avisos (CB.61).
  - No escribe avisos, correos ni colas (CB.20b).
  - Fénix y las insignias de Génesis siguen igual (CB.42a, CB.62).
- **Reversión** (`supabase/rollbacks/…revert.sql`):
  - sin filas, borra todo y vuelve a la huella exacta de la base;
  - con filas, archiva ambas tablas en `private.f74_archive_*`, y reaplicar la migración las recupera tal cual.

### A.3 Interfaz

- **Command Center:** vista «Insignias» (`?view=badges`) solo para el Coach Élite. Funciona con recarga, Atrás/Adelante y
  la paleta (Cmd+K / Ctrl+K). El Super Admin y los demás planes caen en «Mi Tribu».
- **Gestor** (fragmento perezoso `CoachBadgesManager`):
  - crear desde ejemplos editables (constancia, técnica, compromiso) con vista previa e iconos elegibles con flechas;
  - editar con revisión; archivar y restaurar con el tope de 24;
  - entregas recientes paginadas.
- **«Otorgar insignia»** (`AwardBadgeDialog`), desde el gestor o desde la ficha con el atleta fijo:
  - resumen antes de confirmar;
  - éxito solo con la respuesta del servidor;
  - un `requestId` por confirmación, reutilizado en el reintento.
- **«Mis insignias»** (`/client/insignias`, solo atletas):
  - móvil primero; «Nueva» hasta abrir el detalle (MARK_SEEN persistido);
  - las de Génesis aparte;
  - nota del coach y emisor con su @usuario solo si el servidor lo da.
  - La tarjeta del portal no llama a la RPC.
- **Modo Ejemplo de F7.3:** insignias en memoria (`demoBadges`, import dinámico) con las reglas de la RPC.
- **Medalla SVG propia**, sin imágenes en Storage. Contraste calculado: anillo ≥ 3:1 e icono ≥ 4,5:1 en los seis preajustes
  y en marcas Élite arbitrarias.
- **Fragmentos perezosos:** `CoachDashboard`, `ClientDashboard`, `ClientProfile` e `index` no importan nada de insignias de
  forma estática (Z.*).

### A.4 Pruebas en Docker (`genesis-f7`)

- **SQL** (`supabase/tests/f7/20_custom_badges.sql`): 82/82. Cubre los dos lados de cada permiso (CB.00–CB.07), la política
  B y las exclusiones con motivo (CB.20–CB.22i), la regla diaria y su zona (CB.23a–CB.25), la inmutabilidad (CB.26–CB.27e),
  la reasignación (CB.28a–e), la bajada de plan (CB.29a–b), el @usuario (CB.30a–b), la vitrina y «vista» (CB.40–CB.42b) y
  los permisos del catálogo (CB.60–CB.62).
- **Ciclo de migración** (`scripts/lab/f74-migration-cycle.mjs`): 19/19; repetido en la batería (12:57 UTC, `e145cac`):
  19/19.
  - Sin entregas, revertir deja la huella exacta de la base.
  - Con entregas, el archivo privado queda idéntico y reaplicar las recupera exactas.
- **Concurrencia real** (`scripts/lab/f74-concurrency.mjs`): 16/16 en 10 rondas (tope de 24, regla diaria, doble clic,
  revisión y «vista»). Repetida en la batería (12:43 UTC, `d95272f`): 16/16.
- **Unitarias:** 24 (`tests/unit/f7-4-custom-badges.test.mjs`).
- **E2E** (`tools/review/f74-badges-browser.mjs`): 107/107 sobre `d95272f` (corrida `e72347`). Matriz: claro/oscuro × ES/EN
  × 390/1280 px, con movimiento reducido.
  - Superficies: gestor, editor, otorgar (formulario, resumen y resultado), archivar, otorgar desde la ficha, vitrina y
    detalle.
  - Mínimos medidos: texto 4,93:1; estado elegido 5,83:1; campos 5,66:1; iconos 14,11:1; anillo de foco 5,34:1; objetivos
    de 44 px.
  - Además: nombres accesibles del árbol de Chromium, sin desbordamiento, idioma correcto y sin movimiento con «reducir».
  - Cero llamadas a la RPC y cero fragmentos de insignias en «Mi Tribu», «Hoy», el tablero, la analítica, las dos fichas y
    el portal. La vista «Insignias» hace una sola lectura.
  - Política B en la lista: Élite, Evolución e Ignición con plaza son elegibles; el atleta sin plaza aparece como no
    elegible; el de otro coach no aparece.
  - Escrituras: solo las del recorrido (4 creaciones, 8 entregas y 4 «vista»). CLEAN: base idéntica. PROD: 0.
  - Arnés de F7.4.7 en Docker: 108/108 sobre `c073345` (corrida `97b430`). Añade K0: el paquete servido se compiló contra el
    laboratorio y no contiene el ref de producción ni el de revisión.
  - Arnés de F7.4.12 (A.fresh, H.9): retrasa 1,5 s la relectura del gestor tras crear y comprueba que la insignia nueva
    aparece en «Otorgar» sin otra lectura del diálogo. Sin la corrección falla también en Docker (corrida `66bb9f`, 15:29
    UTC); con ella, 109/109 (corrida `6fb606`, 15:31 UTC, el contenido de `b4400af` antes del commit).
- **Unitarias:** 25 desde F7.4.12 (`activeAwardTemplates`, `keepTemplateChoice` y el diálogo sin la lista fijada).
- **Escala:** D.1.

### A.5 Revisión sin instalar nada (`tmavvpogmyhecocmhrtz`)

- **Antes** (12:28 UTC): huella base (= f72), historial 105 (última `20261207010000`), 0 cuentas `f0-*`, sin objetos ni
  archivo de F7.4. Instantánea de 68 tablas y cron.
- **Ensayo** (`f74-staging-install.mjs rehearse`): aplicar → registrar → revertir en una transacción que siempre se revierte.
  Correcto.
  - El ensayo de `apply` llega a la huella f74.
  - `register` se niega en base (F74_REGISTER_CATALOG_NOT_TESTED_STATE) y `revert` también se niega.
- **Suites SQL con F7.4 antepuesta** (transacción revertida en cada suite): 901/902.
  - F0 117, F1 30, F2 107, F3 74, F4 92, F5 119, F6 93, D13 12 y EVAL 125: todas correctas.
  - F7: 132/133. Falla CA.38, que es de base (C.3); la suite de F7.2 sin F7.4 da 50/51 en el mismo momento.
- **Después** (12:35): sin cambios. Mismas 68 tablas, ninguna nueva, cron y huella iguales.

### A.6 Instalación y aceptación en revisión (lote G, aprobado por Diego el 9 dic)

Diego aprobó el lote G solo para `genesis-f5-review` (`tmavvpogmyhecocmhrtz`): instalar y registrar la migración
`20261209010000` desde `fb918ed` con la secuencia ensayada, aceptar Insignias en serie, comprobar los permisos y limpiar solo
los datos QA de la corrida. Salida de cada paso en `a-custom-badges/review/install/`.

- **Instalación** (`scripts/lab/f74-staging-install.mjs`, desde `fb918ed`, árbol limpio):

| Hora (UTC) | Paso | Resultado |
|---|---|---|
| 14:22 | `status` | Base (= f72), historial 105 (última `20261207010000`), 0 cuentas `f0-*`, sin objetos ni archivo de F7.4 |
| 14:22 | `snapshot compare --as review-b` (solo lectura) | Sin cambios desde la fase B: 68 tablas, cron y huella iguales |
| 14:22 | `snapshot save` | Instantánea «before»: 68 tablas y cron |
| 14:23 | `rehearse` | Aplicar → registrar → revertir en una transacción revertida: correcto; después, base e historial 105 |
| 14:23 | `apply --execute` | Aplicada (sha256 `b2db1543f399…`). Huella = estado f74 de Docker; filas previas sin cambios dentro de la transacción |
| 14:23 | `register --execute` | Versión `20261209010000` registrada: 1 sentencia con el mismo sha256; historial 106 |
| 14:23 | `status` | f74, historial 106 (última `20261209010000`), 0 cuentas `f0-*`, tablas y RPC de F7.4 presentes, sin archivo |
| 14:24 | `snapshot compare` | 68 tablas previas sin cambios; nuevas solo `private.coach_badge_awards` y `private.coach_badge_templates`, vacías; cron igual; huella base → f74 |

- **Permisos** (`.lab/f74/perm-check.mjs`, un único SELECT de solo lectura, 14:25 UTC): **48/48**.
  - Las dos tablas: RLS activada, 0 políticas y ningún privilegio para `anon`, `authenticated`, `service_role` ni PUBLIC.
  - Las 12 funciones tienen `search_path` vacío y ninguna da EXECUTE a PUBLIC ni a `anon`. `authenticated` solo puede
    ejecutar la RPC, que es SECURITY DEFINER (también lo son `genesis_cb_ineligible_reason` y
    `genesis_cb_athlete_award_json`, sin EXECUTE para clientes). `service_role` solo tiene EXECUTE sobre la RPC.
  - El esquema `private` no cambia: USAGE para `authenticated` (ya lo tenía) y no para `anon`.
  - La huella f74 exacta incluye las ACL de todas las tablas y funciones de `public` y `private`: los permisos de F0–F7.3
    son los de antes.
  - El primer intento dio 46/48 por un error del propio script (H.11).
- **Aceptación alojada** (`bash .lab/f74/battery/run-review.sh a`, en serie, 14:26–15:23 UTC, `fb918ed`): suites SQL
  F0–F7 sin antepuesta 901/902 (CA.38, de base), regresiones en C.2 y estado en E.
  - El E2E de insignias se detuvo en la segunda combinación (corrida `0c3ce9`): la insignia recién creada no aparecía en
    «Otorgar». Era un defecto de la app (H.9), corregido en F7.4.12 (`b4400af`).
  - F7.2b dio 101/102 por una medición de contraste tomada a mitad del cambio de estado de un botón (H.10); repetida, 102/102.
- **Repeticiones sobre `b4400af`** (`.lab/f74/battery/run-fix.sh`, en serie, 15:36–15:46 UTC): E2E de insignias en
  revisión **109/109** (corrida `062973`, con A.fresh, CLEAN y PROD), F7.2b **102/102** y el tamaño (D.2).
- **Datos QA:** cada corrida borró los suyos (CLEAN). Antes y después de las repeticiones, revisión es idéntica a la
  instantánea «review-a» (70 tablas, tomada al empezar la fase A).
- **Auxiliar de la revisión visual** (`.lab/f74/visual/accounts.mjs`, K): dos ensayos en revisión sobre `b4400af`
  (`review/visual-accounts-rehearsal-1.txt` y `-2.txt`).
  - Cada ensayo prepara 11 cuentas QA y comprueba de solo lectura la política B (V.1), la encuesta pendiente y los dos
    «Completar datos» (V.2) y el atleta nuevo sin alta (V.3).
  - El primero (15:46–15:47 UTC) solo preparó y limpió. El segundo (15:49–15:50 UTC) creó además una plantilla, una
    entrega, su «vista» y una solicitud de reevaluación con esas cuentas.
  - En los dos, la limpieza dejó revisión idéntica a «review-a» y borró las credenciales locales.

## B. Entregable B · Cuestionario de selección (solo interfaz)

### B.1 Qué cambia

- **Superficies:** encuesta nutricional, «Completar datos», actividad, reevaluación y cambio de objetivo, con preguntas por
  bloques.
- **Tipos de control:**
  - tarjetas: objetivo, actividad, experiencia y sexo;
  - opciones rápidas con «Otro»: comidas, sesiones, días y minutos;
  - opciones con «Otro»: alimentos, alergias y evitar.
- **Alta:** los cuatro objetivos en tarjetas con su explicación («Recomposición corporal») y ninguno marcado.
- **Alimentos y alergias:** las opciones son los alias reales del catálogo verificado y los términos de alérgenos del motor,
  probados contra la semilla en ES y EN. Componen el texto que la persona escribiría.
  - «Ninguna» es explícita y exclusiva; vacío nunca es «ninguna».
  - Una alergia que el motor no reconoce se avisa con la misma función del motor y nunca se trata como «ninguna».
- **Actividad y sesiones:** la actividad habitual va separada de las sesiones. El 3 compartido entre Ligera y Moderada se
  explica y se guarda lo elegido. Cero sesiones es una respuesta.
- **Respuesta anterior:** «Sigue igual» conserva el texto intacto; «Cambiar respuesta» sin cambios lo envía tal cual.
- **Resumen:** editable por bloques antes de enviar.
- **Alcance de cada formulario:** la reevaluación muestra solo los módulos pedidos y «Completar datos» solo lo que falta. El
  historial no se reescribe.
- **Cambio en otra sesión:** si la solicitud cambia, el resumen se cierra y se vuelve al formulario sin perder lo escrito.
- **Accesibilidad:** el borde de los campos de texto usa el texto atenuado del tema (mínimo 5,65:1, antes 1,25:1 en oscuro).

### B.2 Qué no cambia

Mismo esquema y claves de respuesta, mismas validaciones (también las del servidor), mismos códigos y mismas reglas del
motor. No hay migraciones ni cambios de servidor.
- Para todas las entradas probadas, las validaciones de la interfaz coinciden con las del servidor:
  - sesiones de 0 a 14;
  - minutos de 20 a 180 en múltiplos de 10;
  - comidas del catálogo;
  - sexo solo Masculino o Femenino («Otro» se trata como pendiente);
  - mismos `maxLength`.
- La paridad (B.4) compara lo que envía y guarda cada lado.

### B.3 Diferencias observables, todas intencionadas

- **Nada viene marcado.** La base enviaba 4 comidas y 3 sesiones sin que la persona las eligiera; la candidata exige
  elegirlas. Es la única diferencia observable en lo que se envía.
- **Sexo en el cambio de objetivo:** se toma del perfil; si falta, hay que elegirlo. La base mostraba «Masculino» y enviaba
  el valor nulo del perfil.
- **Editar una respuesta antigua de alimentos** la recompone: opciones en el orden del catálogo, sin duplicados y «Otro» al
  final. Para el motor es equivalente. «Sigue igual», o «Cambiar respuesta» sin cambios, conserva el texto carácter a
  carácter.
- **«Shellfish» (EN)** marca también FISH. Es la regla de subcadenas del motor, igual que si se escribiera.
- **Evitar:** solo ofrece alimentos del catálogo.
- **Textos y orden:** las leyendas pierden «(separados por comas)» y «Escribe “ninguna”», y las preguntas se ordenan por
  bloques.
- **Preferencias antiguas:** se siguen viendo, en solo lectura.

### B.4 Pruebas

- **Unitarias:** 13 (`tests/unit/f7-4-questionnaire.test.mjs`).
- **Paridad base↔candidata** (`tools/review/f74-questionnaire-parity.mjs`): 48/48 sobre `d95272f` (corrida `7b7157`).
  - Seis escenarios y tres atletas: encuesta y propuesta, reevaluación, cambio de objetivo con actividad heredada,
    «Completar datos», reevaluación de entrenamiento y el auxiliar común de los arneses de regresión (S6).
  - Los dos lados envían las mismas cargas (salvo B.3) y guardan las mismas respuestas, propuestas, solicitudes e
    historial (P.hist).
- **Accesibilidad** (`tools/review/f74-questionnaire-browser.mjs`): 89/89 sobre `d95272f` (corrida `870e0f`). Matriz:
  claro/oscuro × ES/EN × 390/1280 px.
  - Superficies: alta, encuesta (sin tocar, con errores y con respuestas), resumen, «Completar datos», reevaluación y cambio
    de objetivo.
  - Mínimos: texto 4,65:1; estado 4,79:1; campos 5,65:1; anillo 5,17:1; objetivos de 44 px.
  - Teclado de punta a punta: Espacio, flechas y Enter; el foco va al resumen, a «Editar» y a «Volver a editar».
  - W.none: ninguna escritura del atleta. Solo el borrador de la función Edge del alta se simula en Docker.
  - Dato informativo: el borde de una opción sin elegir mide 1,25:1. No es obligatorio (WCAG 1.4.11), porque la identifica
    su texto; lo elegido se marca con borde y marca de al menos 4,79:1.
- **Revisión, fase B** (`.lab/f74/battery/run-review.sh b`, en serie, sin F7.4 instalada; C.2):
  - F2 41/41, alta 27/27 y continuidad de la evaluación 66/66.
  - Candidata servida (`a9e5ff9`): encuesta nutricional correcta, estadísticas y avisos 18/18 y huecos de aceptación 38/38.
  - F1 32/32 y el arnés de idioma 15/15, repetidos después de adaptar sus arneses (H.6 y H.8).
  - Revisión sin cambios después de cada corrida (E).

### B.5 Arneses de regresión que responden formularios

Ocho arneses alojados escribían en los controles antiguos (selects y campos de texto). Desde F7.4.3 responden con el
auxiliar común `tools/review/questionnaire-ui.mjs`, que funciona igual en la base y en el cuestionario:
- texto libre en «Otro»;
- códigos en su tarjeta;
- números en su opción rápida o en «Otro».

Solo cambia *cómo* se responde; lo que comprueban y lo que se guarda es lo mismo. Son `acceptance-gaps-e2e`,
`evaluation-continuity-e2e`, `f1-hosted-e2e`, `f2-hosted-e2e`, `localization-browser`, `nutrition-survey-browser`,
`onboarding-hosted-e2e` y `statistics-notifications-browser`.

El auxiliar se validó en Docker contra los dos lados (paridad, S6). Los ocho corrieron por primera vez en revisión en la fase B:
seis pasaron a la primera; F1 y el de idioma necesitaron ajustes de su arnés (H.6 y H.8) y después pasaron (32/32 y 15/15).

## C. Regresiones F0–F7.3

### C.1 Docker (`.lab/f74/battery/run-docker.sh`, en serie)

- **Corrida:** 12:27–12:57 UTC. Empezó sobre `d95272f`; los tres últimos pasos («Hoy», escala y ciclo) corrieron ya
  sobre `e145cac`, que solo cambia arneses. Después, en serie y sin otra carga, `.lab/f74/battery/run-extra.sh` repitió lo que faltaba (al
  final de la tabla).
- **Clasificación:** *base* (también falla sin F7.4, o es un supuesto del arnés anterior), *laboratorio* (limitación del
  entorno) o *regresión* (causada por F7.4). Detalle en C.3.

| Arnés | Laboratorio | Commit | Resultado | Clasificación |
|---|---|---|---|---|
| Suites SQL F0, F1, F2, F3 y F4 | `genesis-f7` | `d95272f` | 117/117, 30/30, 107/107, 74/74 y 92/92 | — |
| Suite SQL F5 | `genesis-f7` | `d95272f` | 93/119 | *Laboratorio* (C.3). En revisión, 119/119 |
| Suite SQL F6 | `genesis-f7` | `d95272f` | 60/60 y `10_meal_evidence.sql` sin resultados | *Laboratorio* (C.3). En revisión, 93/93 |
| Suites SQL D13 y EVAL | `genesis-f7` | `d95272f` | 12/12 y 125/125 | — |
| Suites SQL F7 (F7.1, F7.2 y F7.4) | `genesis-f7` | `d95272f` | 132/133 | CA.38: *base* (H.2) |
| E2E de insignias (A) | `genesis-f7` | `d95272f` | 107/107 | — |
| Accesibilidad del cuestionario (B) | `genesis-f7` | `d95272f` | 89/89 | — |
| Paridad del cuestionario (B) | `genesis-f7` | `d95272f` | 48/48 | — |
| E2E de F7.3 (`f73-guidance-browser`) | `genesis-f7` | `d95272f` | 135/135 | — |
| E2E de F7.1 (`f71-command-center-browser`) | `genesis-f7` | `d95272f` | 147/150 | AL.X: *laboratorio* (C.3). CE1.S y CE2.S: expectativa del arnés (H.3), repetida abajo |
| E2E de F7.2 (`f72-analytics-browser`) | `genesis-f7` | `d95272f` | 78/78 | — |
| E2E de F7.2b (`f72b-session-brand-browser`) | `genesis-f7` | `d95272f` | 102/102 | — |
| E2E de interfaz de F6 (`f6-ui-browser`) | `genesis-f6` | `d95272f` | No arrancó | *Laboratorio* (H.4), repetida abajo |
| Concurrencia de F7.4 | `genesis-f7` | `d95272f` | 16/16 | — |
| F0 concurrencia | `genesis-f7` | `d95272f` | 9/9 con aviso de residuo | *Base* (C.3) |
| Rendimiento de la analítica de F7.2 | `genesis-f7` | `d95272f` | 6/6 | — |
| F2, F3 y F4 concurrencia | `genesis-f4` | `d95272f` | 14/15 (L), 13/14 (Z) y 17/18 (Z) | *Base* (C.3) |
| EVAL y F5 concurrencia | `genesis-f4`, `genesis-f5` | `d95272f` | 13/13 y 23/23 | — |
| «Hoy» concurrencia (D13) | `genesis-f6` | `e145cac` | 7/7 | — |
| Escala de F7.4 (149 atletas) | `genesis-f7` | `e145cac` | 30/30 | — (coincidió con el inicio de la fase B; repetida abajo, sola) |
| Ciclo de migración de F7.4 | `genesis-f7` | `e145cac` | 19/19 | — |
| E2E de interfaz de F6, repetido | `genesis-f6` | `c073345` | 166/166 | — |
| E2E de F7.1, repetido | `genesis-f7` | `c073345` | 149/150 | AL.X: *laboratorio* (C.3). CE1.S y CE2.S correctas con «Insignias» |
| E2E de insignias con el arnés de F7.4.7 | `genesis-f7` | `c073345` | 108/108 | — (incluye K0) |
| Escala de F7.4, repetida sola | `genesis-f7` | `c073345` | 30/30 | — (tiempos en D.1) |
| Tamaño compilado con el árbol limpio | — | `c073345` | Idéntico al de D.2 | — |

### C.2 Revisión

En serie, desde localhost. La fase B corrió sin F7.4 instalada (12:54–13:43 UTC) y la fase A con F7.4 instalada
(14:26–15:46 UTC, A.6).

**Fase A, con F7.4 instalada** (`.lab/f74/battery/run-review.sh a`; repeticiones con `run-fix.sh`; evidencia en
`a-custom-badges/review/phase-a/`)

| Arnés | Commit | Resultado | Clasificación |
|---|---|---|---|
| Suites SQL F0, F1, F2, F3, F4, F5, F6, D13 y EVAL, sin antepuesta | `fb918ed` | 117/117, 30/30, 107/107, 74/74, 92/92, 119/119, 93/93, 12/12 y 125/125 | — |
| Suites SQL F7 (F7.1, F7.2 y F7.4), sin antepuesta | `fb918ed` | 132/133 | CA.38: *base* (H.2) |
| E2E de insignias en revisión (`--target review`) | `fb918ed` | 3/4 y detenido en la segunda combinación (corrida `0c3ce9`) | **Defecto de A** (H.9), corregido en F7.4.12 |
| E2E de F7.3 | `fb918ed` | 135/135 | — |
| E2E de F7.2b | `fb918ed` | 101/102 | I.CL2: medición tomada mientras el botón cambiaba de estado (H.10); repetida abajo |
| E2E de F7.1 | `fb918ed` | 150/150 | — |
| E2E de F7.2 | `fb918ed` | 78/78 | — |
| E2E de interfaz de F6 | `fb918ed` | 167/167 | — |
| F5, F4 y F3 alojadas | `fb918ed` | 40/40, 23/23 y 24/24 | — |
| F2 y F1 alojadas | `fb918ed` | 41/41 y 32/32 | — |
| Alta alojada y continuidad de la evaluación | `fb918ed` | 27/27 y 66/66 | — |
| Candidata servida y 9 arneses | `fb918ed` | Contraste del registro (52 textos, mínimo 8,79:1); etiquetas del Super Admin 17/17; barrido de 36 pantallas sin restos; huecos de aceptación 38/38; estadísticas y avisos 18/18; tema y marca 18/18; exportación 18/18; encuesta nutricional 3/3; idioma 15/15 | — |
| E2E de insignias en revisión, repetido | `b4400af` | 109/109 (corrida `062973`, incluye A.fresh) | — |
| E2E de F7.2b, repetido | `b4400af` | 102/102 | — |

- **Candidata servida:** compilada con `--target review` desde `fb918ed` con el árbol limpio, compuertas apagadas y sin el
  ref de producción (K0.S). Los 3 códigos que el barrido cuenta en `/super-admin` aparecen igual en los barridos de
  la base de F7.1 (`981e8e8`) y de F7.2b (`9d29feb`).
- **Qué cubre cada commit:** `b4400af` solo cambia el diálogo «Otorgar insignia» y añade dos funciones a
  `coachBadges.js` sin tocar las existentes. Solo los arneses de F7.4 (E2E y escala) abren ese diálogo. Por eso, tras la
  corrección se repitieron el E2E de insignias y el de F7.2b, que era el pendiente.

**Fase B, sin F7.4 instalada**

| Arnés | Commit | Resultado | Clasificación |
|---|---|---|---|
| Suites SQL F0–F7 con F7.4 antepuesta (A.5) | `d95272f` | 901/902 | CA.38: *base* (H.2) |
| F1 alojada | `e145cac` | 19/19 y error fatal en la sección D | Arnés sin adaptar (H.6), corregido en F7.4.8 |
| F2 alojada | `e145cac` | 41/41 | — |
| Alta alojada | `e145cac` | 27/27 | — |
| Continuidad de la evaluación | `a9e5ff9` | 66/66 | — |
| Candidata servida y 4 arneses (`f71-served-candidate`) | `a9e5ff9` | Encuesta nutricional correcta; estadísticas y avisos 18/18; huecos de aceptación 38/38; idioma detenido | Idioma: expectativas de la base (H.8), corregidas en F7.4.9 |
| F1 alojada, repetida | `c073345` | 32/32 | — |
| Candidata servida y arnés de idioma, repetido | `c073345` | 10 correctas y detenido en el bucle de estados (limpieza correcta) | Tercera expectativa de la base (H.8), corregida en F7.4.10 |
| Candidata servida y arnés de idioma, repetido | `b631e37` | 15/15, incluida la limpieza | — |

- **Candidata servida:** `cloudflare-build --target review`, árbol limpio, compuertas apagadas, sin el ref de producción, en
  `127.0.0.1:5297` (K0.S).

### C.3 Clasificación de los fallos

Ninguno es una regresión de F7.4.
- **CA.38 (F7.2): *base*.** Depende del calendario (H.2). Falla igual sin F7.4.
- **Residuos en F0, F2, F3 y F4 concurrencia: *base*.**
  - La comprobación de residuos es anterior al catálogo de zonas horarias de D13: `private.genesis_time_zone_names`, 1196
    filas = `pg_timezone_names`, de la migración `20261204031242`.
  - No es un dato de la prueba. Igual en F7.3 (su F.4). 0 cuentas `f0-*`.
- **AL.X (F7.1): *laboratorio*.** Docker no sirve la función Edge del atleta (`genesis-athlete-boundary`, 404). Es conocido
  desde F7.1; en revisión no ocurre (F7.3: 150/150).
- **Suite SQL F5 en `genesis-f7` (93/119): *laboratorio*.**
  - `genesis-f7` tiene 0 filas en `private.training_exercise_catalog`; el laboratorio de F5 (`genesis-f5`) tiene 101.
  - La rutina de la suite usa entradas de ese catálogo. La primera sesión F5 válida ya responde `SUBSTITUTION_INVALID`
    (E.18). Los 26 fallos son casos que registran esas sesiones o dependen de ellas (E.18–E.23, I.*, H.*).
  - En revisión, con F7.4 antepuesta, 119/119.
- **Suite SQL F6 en `genesis-f7` (`10_meal_evidence.sql` sin resultados): *laboratorio*.**
  - `genesis-f7` tiene 0 políticas en `private.meal_evidence_policy` (`genesis-f6` tiene 1, activa). La simulación de la
    purga responde `GENESIS_MEAL_EVIDENCE_POLICY_MISSING`, y la suite se detiene al leer esa respuesta como JSON.
  - En `genesis-f6`, las suites de F6 dan 93/93 (13:10 UTC, `.lab/f74/battery/sql-f6-genesis-f6.txt`). En revisión, con
    F7.4 antepuesta, 93/93.
  - F7.4 no toca Storage ni la purga, que sigue desactivada.
- **CE1.S y CE2.S (F7.1): expectativa del arnés** (H.3). Se corrigieron en F7.4.7; la repetición está en C.1.
- **F6 sin arrancar: *laboratorio*** (H.4). Repetida en C.1.

## D. Rendimiento y tamaño

### D.1 Escala con 149 atletas frente a `bbea90c` (`tools/review/f74-scale.mjs`, Docker)

- **Datos:** un Coach Élite con 149 atletas de los tres planes, todos con plaza.
  - 24 plantillas activas y 30 archivadas.
  - 760 entregas: 4 por atleta y 168 en una atleta (24 plantillas × 7 días, la mitad sin ver).
  - Siembra en 2,5 s.
- **Peticiones idénticas a la base, sin lecturas duplicadas:** inicio de sesión 13, «Hoy» 2, tablero 0, analítica 1, «Mi
  Tribu» 0, recarga 12 y portal 16.
- **Corridas** (todas 30/30, sobre la misma `src/` y los mismos datos):
  - `f0f652` (12:24 UTC, `b3c036d` + los cambios de `a9075f8`): la primera correcta;
  - `2cfab4` (12:55, `e145cac`): paso de la batería, a la vez que empezaba la fase B en revisión;
  - `cdf3e3` (13:36, `c073345`) y `28295d` (13:45, `b631e37`): repetidas sin ninguna otra corrida en marcha.
- **HTTP directo** (3 de calentamiento y 20 muestras; umbrales de D13: media < 1 s y ninguna > 2 s). Media / p95 / máx. en ms:

| Llamada | Tamaño | `f0f652` | `2cfab4` | `cdf3e3` | `28295d` |
|---|---|---|---|---|---|
| COACH_OVERVIEW | 22 750 B | 22,1 / 40,2 / 49,5 | 15 / 24,6 / 28,9 | 29,6 / 41,4 / 74,4 | 29,3 / 41,5 / 60,1 |
| COACH_RECIPIENTS | 19 471 B | 34 / 45,9 / 51,5 | 41,1 / 45,7 / 56 | 41,2 / 51,9 / 56,2 | 79,6 / 128,3 / 172,1 |
| COACH_AWARDS, página 0 | 11 043 B | 26,6 / 36,9 / 41,7 | 17,6 / 25,8 / 26,3 | 35,8 / 55,7 / 59 | 47,6 / 75,4 / 79,7 |
| COACH_AWARDS, última página | 4 450 B | 31,2 / 39,2 / 41,1 | 20 / 28,2 / 33,1 | 44,4 / 72,7 / 83,9 | 42,8 / 54,3 / 67,9 |
| MY_BADGES | 72 187 B | 39,4 / 67,2 / 85 | 30,7 / 45,7 / 57,2 | 46,3 / 65,4 / 86 | 43,7 / 53,7 / 57,2 |

- **Interfaz** (3 corridas por variante). «Interfaz» va de la respuesta al pintado; «clic → respuesta» incluye la descarga del
  fragmento perezoso. Media en ms (máx. de la interfaz entre paréntesis):

| Superficie | | `f0f652` | `2cfab4` | `cdf3e3` | `28295d` |
|---|---|---|---|---|---|
| Gestor | interfaz | 42 (48) | 41,3 (50) | 121 (131) | 113,3 (126) |
| | clic → respuesta | 371 | 390,7 | 435 | 512 |
| «Otorgar» (destinatarios) | interfaz | 27,7 (36) | 25 (33) | 83 (87) | 83,7 (100) |
| | clic → respuesta | 84 | 66 | 180,3 | 190 |
| Vitrina | interfaz | 72,3 (78) | 70 (90) | 236,7 (243) | 249,7 (314) |
| | clic → respuesta | 96 | 93 | 185 | 254 |

- **Lectura:**
  - En las cuatro corridas, las peticiones son idénticas a la base, sin errores ni tiempos agotados. El peor valor medido
    (máx. 314 ms de interfaz y 172,1 ms por HTTP) queda muy por debajo de los umbrales (2 s).
  - Las dos últimas son más lentas en todo, también en el navegador, con la misma app y los mismos datos. No puedo
    atribuirlo con certeza. A las 13:48 UTC el portátil funcionaba con batería, al 15 %, lo que es compatible con una CPU
    limitada; las dos primeras corrieron antes.
  - Los tamaños son los de la primera corrida; varían menos de 300 B entre corridas por las fechas de los datos.
  - F7.4.12 no se midió aparte. No cambia las peticiones: A.fresh comprueba que el diálogo abierto desde el gestor solo
    pide COACH_RECIPIENTS, como antes. Solo añade un efecto que actualiza la lista en memoria.

### D.2 Tamaño (`tools/review/f74-bundle-size.mjs`, método de F7.3)

Compilación sin variables `VITE_*`. JS inicial = el de entrada y sus `modulepreload`; gzip de nivel 9 por archivo.

| Medida | Base `bbea90c` | Candidata | Diferencia |
|---|---|---|---|
| JS inicial | 757 188 B | 760 721 B | +3 533 B (+0,47 %) |
| JS inicial, gzip | 235 378 B | 236 546 B | +1 168 B (+0,50 %) |
| JS total | 3 165 567 B | 3 258 436 B | +92 869 B (+2,93 %) |
| JS total, gzip | 990 674 B | 1 024 944 B | +34 270 B (+3,46 %) |
| CSS | 123 494 B | 143 913 B | +20 419 B (+16,53 %) |
| CSS, gzip | 21 887 B | 24 551 B | +2 664 B (+12,17 %) |

- **Candidata medida:** `b4400af` (15:45 UTC, `run-fix.sh`). Frente a la medición anterior (`c073345`), el JS inicial sin
  comprimir es el mismo y el total crece 332 B: `AwardBadgeDialog` (9 361 → 9 552 B) y `coachBadges` (20 158 →
  20 299 B). En gzip, el JS inicial cambia +17 B: `index` tiene el mismo tamaño, pero nombra el fragmento `coachBadges`
  con su nuevo hash.
- **JS inicial:**
  - `vendor` +3 037 B: 12 iconos de lucide, por la regla existente que lleva `node_modules` a `vendor`;
  - `themeTokens`: fragmento inicial nuevo, +1 869 B;
  - `index`: −1 373 B.
- **Fragmentos perezosos nuevos:**
  - insignias, unos 62,0 KB;
  - `QuestionnaireControls`, 32 396 B.
- **Renombre:** `nutritionProposalService` (60 945 B) es el antiguo `evaluationContract` (64 358 B) con otro nombre.
- **Base:** coincide byte a byte con la candidata de F7.3; el gzip difiere en ≤ 23 B por el compresor.

## E. Estado de revisión antes y después

Proyecto `tmavvpogmyhecocmhrtz`. «Instantánea» = hash del contenido de cada tabla (68 antes de instalar y 70 después), del
cron y de la huella del catálogo (`f74-staging-install.mjs snapshot`). Las 19 cuentas QA son de encargos anteriores (18
familias, del 27 al 29 de noviembre), iguales antes y después; este encargo no deja ninguna.

**Sin F7.4 instalada** (A.5 y fase B). Después de cada repetición (F1 a las 13:22 y el arnés de idioma a las 13:26 y a las
13:43), la comparación con «review-b» no encontró cambios.

| | Antes de F7.4 (12:28 UTC) | Tras el ensayo (12:35) | Fase B, antes (12:54) | Fase B, después (13:11) | Tras F1 y el arnés de idioma (13:43) |
|---|---|---|---|---|---|
| Catálogo | base (= f72) | base | base | base | base |
| Historial de migraciones | 105 (última `20261207010000`) | 105 | 105 | 105 | 105 |
| Objetos de F7.4 y `private.f74_archive_*` | no | no | no | no | no |
| Cuentas `f0-*` residuales | 0 | 0 | 0 | 0 | 0 |
| Cuentas QA (`qa-*`) | — | — | 19 | 19, las mismas | 19, las mismas |
| Instantánea | guardada (68 tablas) | sin cambios | guardada como «review-b» | sin cambios frente a «review-b» | sin cambios frente a «review-b» |

**Con F7.4 instalada** (A.6). La última columna es el estado actual de revisión.

| | Antes de instalar (14:22 UTC) | Tras instalar (14:24) | Fase A, antes (14:26) | Fase A, después (15:23) | Tras las repeticiones (15:46) | Tras los ensayos y la revisión visual de Diego (15:48, 15:51 y 16:32) |
|---|---|---|---|---|---|---|
| Catálogo | base (= f72) | f74 | f74 | f74 | f74 | f74 |
| Historial de migraciones | 105 (última `20261207010000`) | 106 (última `20261209010000`) | 106 | 106 | 106 | 106 |
| Tablas de F7.4 | no | sí, vacías | sí, vacías | sí, vacías | sí, vacías | sí, vacías |
| `private.f74_archive_*` | no | no | no | no | no | no |
| Cuentas `f0-*` residuales | 0 | 0 | 0 | 0 | 0 | 0 |
| Cuentas QA (`qa-*`) | — | — | 19 | 19, las mismas | 19 | 19 |
| Instantánea | sin cambios frente a «review-b»; guardada como «before» | 68 tablas previas sin cambios y 2 nuevas vacías frente a «before» | guardada como «review-a» (70 tablas) | sin cambios frente a «review-a» | sin cambios frente a «review-a» | sin cambios frente a «review-a» |

- **Tablas de F7.4 vacías** después de instalar: «review-a» se guardó con ellas recién creadas, y ninguna comparación posterior
  encuentra cambios.
- **Datos QA de F7.4:** cada arnés crea sus cuentas con un identificador de corrida y las borra al terminar (Z o CLEAN en cada
  informe). La comparación de la instantánea confirma que no queda nada: ninguna tabla cambia.
- **Producción:** no se consultó. Los arneses de F7.4 (PROD), la candidata servida (K0.S) y los huecos de aceptación (N0)
  comprueban 0 peticiones a `kfcprkjhlcimdfcxputm`.

## F. verify y espacios

- **`npm run verify`** sobre `b4400af` (= `src/` de la candidata): lint, 21 scripts de verificación, 320/320 unitarias (282
  de la base, 25 de A y 13 de B) y compilación. Antes de F7.4.12, sobre `a9075f8`: 319/319 (24 de A).
- **`git diff --check bbea90c..HEAD`:** sin avisos, también con F7.4.13 y F7.4.14.
- **Tras integrar:** `npm run verify` y `git diff --check bbea90c..develop` en `develop` (M.3).

## G. Lote para aprobación: instalación persistente en revisión

**Ejecutado el 9 de diciembre, con la aprobación de Diego y solo en `genesis-f5-review`** (A.6). La tabla es el lote tal como
se presentó en F7.4.11. Se cumplieron los estados previo y posterior exigidos, y los comandos corrieron en ese orden, más una
comparación de solo lectura con «review-b» antes de `snapshot save`.

| | |
|---|---|
| Destino | `genesis-f5-review` (`tmavvpogmyhecocmhrtz`), el proyecto aislado de revisión. Nunca producción (`kfcprkjhlcimdfcxputm`) |
| Estado previo exigido | Huella base (= f72) `245\|82\|46\|65\|6924d181…\|623d8716…`, historial 105 (última `20261207010000`), 0 cuentas `f0-*`, sin objetos de F7.4 ni `private.f74_archive_*` |
| Migración | `supabase/migrations/20261209010000_genesis_f7_4_custom_badges.sql`, 773 líneas, sha256 `b2db1543f399cabcc40ea9348a0ad929190cfa7e6c8ca3d9c7aea5fe573f0ab8`. Se aplica el blob de Git del commit, sin CR, con el sha256 comprobado |
| Objetos | Crea `private.coach_badge_templates` y `private.coach_badge_awards` (vacías; RLS sin políticas ni permisos de cliente), 4 índices, 2 restricciones únicas, 1 disparador de guarda y 12 funciones (11 privadas sin EXECUTE para clientes y `public.genesis_coach_badges`, EXECUTE solo `authenticated`) |
| Tablas existentes | Ninguna cambia de filas ni de definición. Las claves foráneas de las tablas nuevas hacia `coaches_profile` y `athletes_profile` añaden los disparadores internos de integridad de PostgreSQL. Lee sin modificar `users_master`, `coaches_profile`, `athletes_profile`, `athlete_programs`, `badges_dictionary`, `athlete_earned_badges` y las fuentes de zona de F4 |
| Impacto | Aditivo. Sin cambios de políticas, banderas, cron, Edge, Storage ni avisos. Sin acceso a Women's. `lock_timeout` 5 s y `statement_timeout` 60 s: si algo bloquea, falla sin esperar |
| Estado posterior exigido | Huella f74 `257\|82\|47\|67\|32e3e2e7…\|2bbb1c88…`; hash de los datos previos sin cambios; solo las dos tablas nuevas, vacías; una fila nueva en `supabase_migrations.schema_migrations`; historial 106 (última `20261209010000`) |
| Ensayo ya hecho | En Docker: ciclo 19/19. En revisión, el 9 dic (A.5): `rehearse` correcto, `apply` sin `--execute` hasta la huella f74, guardas de `register` y `revert`, suites SQL F0–F7 con F7.4 antepuesta 901/902 (CA.38, de base) e instantánea sin cambios |
| Comandos tras la aprobación | `node scripts/lab/f74-staging-install.mjs status` → `snapshot save` → `rehearse` → `apply --execute` → `register --execute` → `status` → `snapshot compare`. Cada paso con `--execute` se detiene si el estado o el hash de los datos no son los esperados |
| Reversión | `node scripts/lab/f74-staging-install.mjs revert --execute`, con `supabase/rollbacks/20261209010000_genesis_f7_4_custom_badges.revert.sql` (72 líneas, sha256 `ed8267a84086bb570870e7e6be46dd356797de9e62b4efb0b79f49cf45d5a8b0`) y la retirada del registro. Se niega si hay filas de F7.4. Sin filas, vuelve a la huella exacta de la base y al historial 105 (probado en Docker, 19/19) |
| Aceptación alojada | `bash .lab/f74/battery/run-review.sh a`, en serie. Exige la huella f74. Suites SQL F0–F7 sin antepuesta, E2E de A en revisión (`--target review`), regresiones F7.3/F7.2b/F7.1/F7.2/F6, F1–F5 alojadas, alta, continuidad y candidata servida con 9 arneses. Después, el estado final y la comprobación de 0 datos QA de F7.4 |

**Resultado**
- **Estado previo** (14:22 UTC): el exigido. Base (= f72), historial 105, 0 cuentas `f0-*`, sin objetos de F7.4 ni archivo.
- **Estado posterior** (14:23–14:24 UTC): el exigido.
  - Huella f74 exacta y una sola versión nueva registrada, con el mismo sha256. Historial 106.
  - Las 68 tablas previas, sin cambios. Solo hay 2 tablas nuevas, vacías.
- **Aceptación alojada:** A.6 y C.2. Encontró un defecto de A (H.9), corregido en F7.4.12; las repeticiones pasaron.
- **Sin cambios por el lote:** producción, Workers, `develop` y `main`. La candidata solo se sirvió en local
  (`127.0.0.1:5297`); no se desplegó en ningún Worker.

## H. Incidentes y decisiones

- **H.1 Recuento de funciones.** La cabecera del instalador (y un mensaje anterior de esta sesión) decía 14 funciones (13
  privadas). Son 12: 11 privadas y la RPC, igual que la huella (+12). Corregido en F7.4.7. La migración no cambió.
- **H.2 CA.38 (F7.2) depende del calendario.** `m1` es el mes de hace 78 días y su celda S12 agrega ahora `outOfForce: 1`,
  así que da OUT_OF_FORCE. Falla igual sin F7.4 (50/51) en Docker y en revisión. F7.2 dio 51/51 el 7 de diciembre. Es de
  base: no la provoca F7.4.
- **H.3 F7.1 esperaba cuatro vistas para el Coach Élite.** CE1.S y CE2.S comparaban la navegación con una lista fija.
  «Insignias» es una vista nueva de F7.4, solo para Élite. El arnés la incluye desde F7.4.7, igual que F7.2 añadió «Embudos
  y cohortes». No es una regresión.
- **H.4 Carpetas de los laboratorios.** En esta copia faltaban `.lab/f4lab`, `.lab/f5lab` y `.lab/f6lab` (copias literales
  de `tools/local-lab/f{4,5,6}/config.toml`, fuera de Git). El E2E de F6 no arrancó: `supabase status` no encontró la
  carpeta. Se crearon y se repitió (C.1). Es de *laboratorio*, no de la app.
- **H.5 Ajustes de medición de accesibilidad.** Las corridas iniciales tuvieron fallos de medición, que se corrigieron en el
  arnés (historial):
  - el anillo se leía antes de pintarse;
  - `color-mix` no se normalizaba;
  - las animaciones de 0,01 ms contaban como movimiento.

  Los defectos reales se corrigieron en la app:
  - bordes de los campos a 1,25:1;
  - botones de 40 px;
  - enlace de 19 px.

  El borde de una opción sin elegir se registra como dato informativo, no como fallo (B.4).
- **H.6 Arneses alojados adaptados (B.5).** Se adaptaron en F7.4.3 y corrieron por primera vez en revisión en la fase B.
  - Seis pasaron a la primera: F2 41/41, alta 27/27, continuidad 66/66, encuesta nutricional, estadísticas y avisos, y
    huecos de aceptación 38/38.
  - **F1** se detuvo en la sección D (reevaluación) con 19/19 correctas hasta ahí. Esa sección no usaba el auxiliar común:
    seguía buscando el campo de texto «Objetivo que quieres trabajar» y rellenando listas y textos. Se adaptó en F7.4.8
    (`a9e5ff9`) con el mismo patrón que V13 de la continuidad; lo que comprueba no cambia (D.1 y D.2). Repetida sobre `c073345`
    (13:17 UTC): 32/32, con la limpieza correcta y la instantánea de revisión sin cambios.
  - El arnés de idioma se detuvo por una expectativa que no es de F7.4 (H.8).
  - Todos limpiaron sus datos (Z correcta en cada uno) y la instantánea de revisión quedó sin cambios (E).
- **H.7 Iconos en `vendor`.** Los 12 iconos de lucide nuevos entran en `vendor` (JS inicial, +3 037 B) por la regla
  existente de `vite.config.js`. No se cambió esa regla para no tocar la configuración de compilación.
- **H.8 Arnés de idioma con expectativas viejas: *base*.** `localization-browser` no corría desde el cierre posterior a
  Cloudflare (4 dic), y después la base cambió tres cosas que comprobaba:
  - el historial del atleta ya no tiene «Distribución del estímulo» desde F5.3 (`0cd4a21`): el servidor calcula la lectura;
  - Women's ya no tiene la sección «Consultar a mi entrenador» desde F6.2–F6.4 (`2a5c54b`);
  - desde EVAL.2 (`e2c0029`) el coach ya no puede volver a «Nuevo» cuando el protocolo avanzó (V9.1 y V9.3 de la
    continuidad lo comprueban).

  Cada corrida se detuvo en la primera expectativa vieja que encontró y limpió sus datos igualmente: la fase B en la
  primera y la repetición sobre `c073345` en la tercera.
  - F7.4.9 (`c073345`) y F7.4.10 (`b631e37`) cambian solo esas esperas: «No sessions saved with this coach.» (la atleta
    de la prueba no tiene sesiones), «Private history» (misma página de Women's) y el bucle En auditoría → Aprobado, con la
    comprobación de que «Nuevo» no se ofrece.
  - Lo demás del arnés no cambia, incluido el cambio de objetivo en inglés con las tarjetas de B, adaptado en F7.4.3.
  - Sobre la candidata servida `b631e37` (13:42 UTC): las 15 comprobaciones correctas, incluida la limpieza; instantánea de
    revisión sin cambios.
- **H.9 «Otorgar insignia» no mostraba una insignia recién creada: *defecto de A*, corregido en F7.4.12.**
  - **Qué pasó.** En la fase A (corrida `0c3ce9`, 14:30 UTC), la primera combinación del E2E de insignias en revisión pasó.
    En la segunda (oscuro, EN), el coach creó una insignia, abrió «Otorgar» desde el gestor y la nueva no estaba en la lista.
    El arnés esperó 30 s y se detuvo (3/4 correctas); limpió sus datos.
  - **Causa.** Al abrirse, el diálogo fijaba las plantillas que le pasaba el gestor. Tras crear, el gestor relee en segundo
    plano. Si el coach abría «Otorgar» antes de que esa relectura terminara, la nueva no aparecía hasta cerrar y reabrir. En
    Docker la relectura es casi inmediata y no se veía; en revisión, con latencia real, sí.
  - **Corrección** (`b4400af`): el diálogo usa siempre la última lista del gestor. No hace otra lectura, no reinicia el paso
    en curso y conserva la elección (`activeAwardTemplates` y `keepTemplateChoice` en `src/utils/coachBadges.js`). La
    migración, la RPC, las lecturas y las escrituras no cambian.
  - **Prueba.**
    - Unitaria nueva.
    - A.fresh en el E2E: retrasa 1,5 s la relectura del gestor y comprueba que la nueva aparece y que el diálogo solo pide
      COACH_RECIPIENTS.
    - Sin la corrección, A.fresh falla también en Docker (`66bb9f`).
    - Con ella: 109/109 en Docker (`6fb606`) y en revisión (`062973`).
- **H.10 F7.2b I.CL2 en la fase A: *medición inestable del arnés*, no de F7.4.**
  - **Qué midió.** I.CL2 mide el contraste del editor de Instagram justo después de escribir un valor válido. Midió «Save
    Instagram» a 2,42:1, un valor compatible con el botón aún desactivado (opacidad 0,5 en `.genesis-workflow-panel`).
  - **Por qué no es de F7.4.**
    - F7.4 no cambia ese formulario ni sus estilos: todo su CSS nuevo cuelga de `.genesis-cb*` y `.genesis-q*`.
    - La misma comprobación dio 102/102 en Docker (C.1) y en la repetición en revisión (15:41 UTC, `b4400af`).
- **H.11 Primer intento de la comprobación de permisos: 46/48 por un error de mi script.**
  - `regprocedure` escribe sin `public.` las funciones de `public`, así que el script no reconoció la RPC: P.9 la trató como
    privada (esperaba que `authenticated` no tuviera EXECUTE) y P.11 no la encontró.
  - Corregí el script para usar siempre el nombre con esquema y repetí la comprobación (14:25:56 UTC): 48/48.
  - Las dos salidas están en `install/08-permissions.txt` y `08b-permissions.txt`. El catálogo no cambió entre ambas: las
    dos consultas son de solo lectura.

## I. Limitaciones

- Accesibilidad medida con el árbol de Chromium, contraste calculado y teclado real; sin lector de pantalla real.
- En Docker, la función Edge del alta no existe. El E2E de accesibilidad simula solo su borrador (W.boundary). F1 y el alta
  alojados la usan de verdad en revisión.
- La concurrencia y la escala se miden en Docker local, como en F7.1–F7.3. En revisión se miden la corrección y la ausencia
  de llamadas, no la latencia.
- La escala corrió antes de F7.4.12 (D.1). La corrección no cambia las peticiones (A.fresh).
- Tras F7.4.12 solo se repitieron en revisión el E2E de insignias y el de F7.2b. Las demás regresiones de la fase A
  corrieron sobre `fb918ed`. Su `src/` solo difiere de la candidata en el diálogo «Otorgar insignia» y en dos funciones
  nuevas de `coachBadges.js` (C.2).

## J. Reversión

- **Interfaz y pruebas:** no integrar la rama, o `git revert` de F7.4.12 … F7.4.1 en orden inverso. Las claves locales nuevas
  no existen: la vitrina y el gestor no guardan nada en el navegador.
- **Migración en revisión (instalada, A.6).** Hoy las tablas de F7.4 están vacías: ninguna corrida dejó filas (E).
  - Primero, si hay una corrida visual abierta: `node tools/review/with-review-keys.mjs .lab/f74/visual/accounts.mjs cleanup`.
  - Después: `node scripts/lab/f74-staging-install.mjs revert --execute` (G). Devuelve la huella exacta de la base y el
    historial 105, y se niega si quedan filas de F7.4.
  - Con filas, el instalador se niega. El SQL de reversión las archivaría en `private.f74_archive_*` (A.2); hacerlo así
    necesitaría una aprobación aparte.
- **Producción:** no hay nada que revertir; no se tocó.

## K. Revisión visual de Diego

Hecha el 9 dic con la corrida `f74v99e6e4` sobre `a4ea8ef` y aceptada (M). Los pasos siguen sirviendo para repetirla.

En revisión, con F7.4 instalada. Todo desde `C:\Users\diego\genesis-f7-4`, con el árbol limpio y sin otro arnés alojado en
marcha. Los dos scripts de `.lab/f74/visual/` están fuera de Git.

1. **Preparar las cuentas QA:**
   ```
   node tools/review/with-review-keys.mjs .lab/f74/visual/accounts.mjs prepare
   ```
   - Crea 11 cuentas QA temporales en revisión, del tipo `f0-f74v<corrida>-<papel>@example.test` y sin correo real, y
     comprueba V.1–V.3 de solo lectura.
   - Los usuarios, la contraseña común, el código de invitación y el uso de cada cuenta quedan en
     `.lab\f74\visual\credentials.local.txt`. No se imprimen ni van a Git.
   - Si algo falla, borra lo creado.
2. **Servir la candidata** en otra terminal, que debe quedar abierta:
   ```
   node tools/review/with-review-keys.mjs tools/review/f71-served-candidate.mjs .lab/f74/visual/hold.mjs
   ```
   - Compila con `cloudflare-build --target review`: el commit exacto, el árbol limpio y las compuertas apagadas.
   - Sirve en `http://127.0.0.1:5297`. `hold.mjs` comprueba lo servido y espera. Cuando escriba «esperando STOP», ya se
     puede abrir.
3. **Recorrido.** Cada cuenta, en una ventana privada distinta o cerrando sesión entre una y otra.
   - **A · Coach Élite Visual QA**
     - Ir a «Insignias» en el Command Center; también se llega con Cmd+K / Ctrl+K.
     - Crear una insignia desde un ejemplo, con vista previa. Después, editarla, archivarla y restaurarla.
     - «Otorgar» desde el gestor:
       - Élite, Evolución e Ignición con plaza son elegibles.
       - «Atleta sin plaza QA» aparece como no elegible.
       - «Atleta de otro coach QA» no aparece.
       - Una insignia recién creada aparece sin cerrar el diálogo (H.9).
       - Antes de confirmar se ve el resumen; después, el resultado del servidor.
     - «Otorgar» también desde la ficha de «Atleta Élite QA».
     - Tema e idioma desde Ajustes, en móvil y en escritorio.
   - **A · Atleta Élite QA:** la tarjeta del portal y «Mis insignias», donde la recibida aparece como «Nueva». Abrir el
     detalle (nota y @qa.insignias) y recargar: ya no es nueva.
   - **B · Atleta nuevo (sin alta):** el alta con el código de invitación. Los objetivos se ven en tarjetas, ninguno marcado y
     con «Recomposición corporal» explicada.
   - **B · Atleta Encuesta QA:** la encuesta en «El Arquitecto».
     - Alimentos con «Otro» y alergias con «Ninguna».
     - Opciones rápidas.
     - Resumen por bloque, con «Editar».
   - **B · Atleta Completar datos QA:** «Completar datos» pide solo lo que falta: horario, comidas, actividad y sesiones.
   - **B · Reevaluación**
     - Con el Coach Élite, pedir «Actualizar evaluación» para «Atleta Reevaluación QA».
     - Con esa atleta, responder con «Sigue igual» y con «Cambiar respuesta». Solo aparecen los módulos pedidos.
4. **Terminar**
   - Crear el archivo vacío `.lab\f74\visual\STOP`. El servidor se detiene en unos 2 s.
   - Borrar todo lo de la corrida:
     ```
     node tools/review/with-review-keys.mjs .lab/f74/visual/accounts.mjs cleanup
     ```
     Borra las cuentas y lo que se haya creado con ellas: insignias, solicitudes, respuestas, programas y Storage. Después
     compara revisión con la instantánea tomada antes de preparar y borra las credenciales locales. Si algo no cuadra, lo
     dice y conserva lo necesario para repetir `cleanup`.
   - `… accounts.mjs status` confirma que no queda ninguna corrida abierta.

## L. Commits locales

| Commit | Bloque | Contenido |
|---|---|---|
| `379e657` | F7.4.0 | Mapa y continuidad (solo `docs/`) |
| `8e31b2b` | F7.4.1 | Servidor de A: migración, reversión, suite SQL, ciclo y concurrencia |
| `ccebb29` | F7.4.2 | Interfaz de A y 24 unitarias |
| `5d2bce2` | F7.4.3 | B: cuestionario de selección, 13 unitarias, paridad y auxiliar de los arneses de regresión |
| `b3c036d` | F7.4.4 | Accesibilidad de B (borde de los campos) y mediciones compartidas |
| `a9075f8` | F7.4.5 | Accesibilidad y E2E de A, escala y tamaño. `src/` de la candidata hasta F7.4.11 |
| `d95272f` | F7.4.6 | Instalador del lote de revisión |
| `e145cac` | F7.4.7 | Modo revisión del arnés de A, recuento de funciones corregido, instantánea con nombre y expectativa de F7.1 |
| `a9e5ff9` | F7.4.8 | Arnés de F1 alojada: sección D (reevaluación) adaptada al cuestionario |
| `c073345` | F7.4.9 | Arnés de idioma: dos expectativas que la base había dejado atrás (H.8) |
| `b631e37` | F7.4.10 | Arnés de idioma: el bucle de estados sin «Nuevo», que EVAL.2 retiró (H.8) |
| `fb918ed` | F7.4.11 | Informe, checkpoint, evidencia, mapa y continuidad hasta la presentación del lote (solo `docs/`) |
| `b4400af` | F7.4.12 | «Otorgar insignia» con la última lista del gestor, su unitaria y A.fresh en el arnés (H.9). **`src/` de la candidata** |
| `a4ea8ef` | F7.4.13 | Informe tras la instalación y la aceptación en revisión, checkpoint, evidencia, mapa y continuidad (solo `docs/`). **Cierre revisado por Diego** |
| este | F7.4.14 | Aceptación visual de Diego y limpieza de su revisión visual (M); informe, checkpoint, evidencia, mapa y continuidad (solo `docs/`). **Punta que se integra** |

## M. Aceptación de Diego, limpieza e integración local

### M.1 Aceptación

- Visto bueno visual de Diego a F7.4 el 9 dic 2026, hacia las 16:31 UTC, sobre `a4ea8ef` (F7.4.13): la candidata
  `b4400af` y la evidencia de este informe.
- Revisó la candidata servida en `http://127.0.0.1:5297`, conectada solo a revisión, con las 11 cuentas QA de la corrida
  `f74v99e6e4` (K).
  - Preparación (16:23–16:24 UTC): V.1–V.3 correctas.
  - Servida de 16:24 a 16:31 UTC desde `a4ea8ef` con el árbol limpio: destino revisión, sin el ref de producción y con las
    compuertas apagadas.
- El encargo de aceptación incluye:
  - registrarla;
  - limpiar solo los datos de esta revisión visual;
  - comprobar que revisión vuelve a su estado previo;
  - integrar en `develop` por avance rápido, con `npm run verify`, `git diff --check` y la etiqueta local `f7-4-closed`.
- Publicar y F7.5 quedan fuera.

### M.2 Limpieza de la revisión visual

Evidencia: `a-custom-badges/review/visual-review-acceptance.txt`.
- **Servidor local:** detenido con `STOP` a las 16:31:57 UTC; el puerto 5297 quedó cerrado.
- **`accounts.mjs cleanup`** (16:32 UTC): se borraron las 11 cuentas de `f74v99e6e4` y todo lo creado con ellas, sin objetos
  en Storage.
  - Ninguna tabla difiere de la instantánea tomada justo antes de preparar. La instantánea cubre `public` y `private` fila a
    fila, y `auth` y `storage` por identidad.
  - Se borraron las credenciales locales.
- **Revisión después** (16:32:44 UTC, solo lecturas):
  - catálogo f74, con la huella exacta;
  - historial 106 (última `20261209010000`);
  - tablas y RPC de F7.4 presentes, sin `private.f74_archive_*`;
  - 0 cuentas `f0-*`;
  - sin cambios frente a «review-a» (70 tablas, cron y huella iguales);
  - las mismas 19 cuentas QA de encargos anteriores (18 familias).

### M.3 Integración local hacia `f7-4-closed`

Sobre este commit (F7.4.14), tras el visto bueno de Diego:
1. En `C:\Users\diego\genesis-f1`, la copia que tiene `develop` (`bbea90c`, ancestro de la rama), con el árbol limpio:
   `git merge --ff-only feat/fase-7-4-custom-badges`.
2. `npm run verify` y `git diff --check bbea90c..develop`.
3. Si pasan: `git tag -a f7-4-closed` sobre la punta integrada, con los resultados en el mensaje de la etiqueta.
   `f7-3-closed` sigue en `bbea90c`; se conservan los 2 stashes.
4. Sin push ni publicación. F7.5 va en otro encargo.

## N. Pendiente

1. **En otros encargos:** push y publicación, y F7.5. Publicar incluye su propio lote para producción, con la migración de
   insignias.
2. **Revisión queda con F7.4 instalada** (f74, historial 106, tablas de F7.4 vacías). J explica cómo revertir.
