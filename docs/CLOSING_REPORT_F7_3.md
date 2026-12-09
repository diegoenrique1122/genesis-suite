# Reporte de cierre · F7.3 de diciembre: Recorridos, Playbook y Modo Ejemplo

> **Numeración.** «F7.3 diciembre = Recorridos, Playbook y Modo Ejemplo» pertenece al lote de diciembre (después de F7.1
> Command Center, F7.2 Analítica comercial y F7.2b Sesión y marca). La F7 histórica del mapa (Women's Performance, F7.1–F7.4)
> conserva su numeración: la **F7.3 histórica** («Contexto de entrenamiento/nutrición y propuestas revisadas por coach») sigue
> siendo esa y su avance está en F6. F7.4 del lote y el motor de correo se encargan por separado.

Fecha: 8–9 de diciembre de 2026. Rama `feat/fase-7-3-guided-tours` en `C:\Users\diego\genesis-f7-3`.

**Estado: CERRADA EN REVISIÓN · ACEPTADA POR DIEGO (9 dic 2026, UTC) · integración local en `develop` con `f7-3-closed`
(L) · sin push ni publicación.**

- **Candidata:** `857ea6a` (F7.3.7). Este informe y la evidencia van en F7.3.8 (`90868f6`), y la aceptación y la limpieza,
  en F7.3.9. Los dos solo tocan `docs/`.
- **E2E de F7.3:** 135/135 en Docker y 135/135 en revisión, en serie y desde localhost.
- **Batería acumulada F0–F7.2b:** ninguna regresión atribuible a F7.3. Cada fallo queda clasificado como base o laboratorio
  (F.4); así se resuelve K.3 de F7.2b.
- **verify y espacios:** lint, 282/282 y compilación; `git diff --check` sin avisos.
- **Revisión intacta:** f72, historial 105, instantánea sin cambios, 0 cuentas `f0-*` y las mismas 19 cuentas QA previas.

## Criterios del encargo

- **Candidata probada:** `857ea6a` (F7.3.7). `src/` es idéntico desde `69d6bdb`. F7.3.8 (este informe) solo añade
  documentos.
- **Identificadores:** son las comprobaciones del E2E de F7.3 (`review/acceptance-ui-e2e.txt` y `lab/ui-e2e-all.txt`).
  «<perfil>» recorre las 10 combinaciones de C.2: Super Admin en escritorio y móvil; coach Élite en escritorio y móvil;
  coach Evolución en móvil; coach Ignición en escritorio; atleta Ignición en móvil; atleta Evolución en escritorio; atleta
  Élite elegible para Women's en móvil; atleta Élite no elegible en escritorio. Combinan ES/EN y claro/oscuro.

| § | Criterio | Evidencia | Resultado |
|---|---|---|---|
| 0 | Base `develop` = `f7-2b-closed` = `6de61e4`; copia y rama aisladas | A | Cumple |
| 0 | Docker y revisión; candidata servida desde localhost contra revisión, con su SHA acreditado | K0 (Docker y revisión); paso `served` de la batería (F.4); F.5 | Cumple. K0 acredita `857ea6a` en los dos E2E; `served` sirvió `037569c`, con la misma app |
| 0 | $0; React y CSS nativo con los tokens y el movimiento de F7.1 | Sin dependencias nuevas; `genesis-enter`, `--genesis-*`; T.RM | Cumple |
| 0 | Solo interfaz, pruebas y documentos; SQL, RLS, Edge, dependencias y banderas intactos | `git diff --name-only 6de61e4..857ea6a -- supabase scripts package.json package-lock.json` vacío | Cumple |
| 0 | `main`, producción, Workers, worktree principal y stashes fuera | PROD (0 peticiones a producción); sin push; 2 stashes intactos | Cumple |
| 0 | Mapa: «F7.3 diciembre = Recorridos, Playbook y Modo Ejemplo», sin perder la F7.3 histórica | F7.3.0 `ff14cd2`; F7.3.8 | Cumple |
| 1 | La firma no tapa ES/EN ni «Cerrar sesión» a 1280×720, 1366×768 y 1440×900, expandida y contraída, claro y oscuro | S.1–S.12: geometría, visibilidad y punto de clic | Cumple |
| 1 | Ratón y teclado | S.M1 (ratón), S.M2 (Tab, Espacio, Enter y foco visible), S.M3 (la salida recibe el clic), S.K1 (contraer con Enter, `aria-expanded`) | Cumple |
| 1 | Acceso en móvil | S.MOB (390 px: salida visible y sin tapar; idioma en Ajustes), S.ATH | Cumple (G.1) |
| 1 | Contraste del pie de la barra | S.C1 (mínimo 8,04:1), S.C2 (5,17:1) | Cumple |
| 2 | 4–6 pasos, contador, Anterior/Siguiente/Saltar, Escape, foco al origen, inicio voluntario | T.<perfil>.1–.4; T.KEY | Cumple |
| 2 | Paso ausente o deshabilitado: se omite o se explica | T.MISS, T.FALL; unitarias | Cumple |
| 2 | La guía no guarda, aprueba, envía ni cambia nada | T.<perfil>.6: 0 escrituras con el recorrido abierto | Cumple |
| 2 | Contenido por perfil y plan (Coach Élite, Ignición, Evolución, atletas, Super Admin) | T.<perfil>.2 (pasos esperados de cada perfil); unitarias | Cumple |
| 2 | Persistir solo completado o saltado con versión, por cuenta y perfil; repetir desde Ayuda | T.<perfil>.3 y .4 (`{"s","v"}` bajo una clave resumida); T.ACCT; unitarias | Cumple |
| 2 | Historial, desmontaje, cambio de cuenta, teclado, lector de pantalla y movimiento reducido | T.HIST, T.ACCT, T.KEY, T.SR, T.RM | Cumple (sin lector de pantalla real, H) |
| 3 | CTA en el estado vacío y en Ayuda; estado de error si falla la carga real | D.1, D.10, D.15 | Cumple |
| 3 | Aviso «Modo demostración · Datos ficticios» con salida | D.2, D.13d, D.13m, D.Cd, D.Cm | Cumple |
| 3 | Ignición ≤ 5 atletas; Evolución y Élite 8–10 | D.4 (5), D.10 (9), D.12 (10) | Cumple |
| 3 | Explorables: «Hoy», tablero, paleta y, en Élite, embudos y cohortes | D.2, D.3 (tablero), D.4 (paleta y aplazar en memoria), D.12 | Cumple |
| 3 | Los IDs ficticios no navegan; las acciones van a memoria o avisan «Acción deshabilitada en modo ejemplo» | D.3, D.4; unitarias | Cumple |
| 3 | CSV rotulado como ejemplo | D.12; unitarias | Cumple |
| 3 | Cierre de sesión e inactividad reales | D.8, D.16 | Cumple |
| 3 | Salir restaura la vista real; recargar o cambiar de cuenta descarta la demo | D.6, D.11, D.7, D.8, D.16 | Cumple |
| 3 | Prueba de red sin rutas de datos, separada del tráfico de autenticación | D.5, D.10, D.12, D.17 (G.12, G.13) | Cumple |
| 4 | «Ayuda» con nombre accesible | T.<perfil>.1 | Cumple |
| 4 | Repetir el recorrido; entrar en la demo y salir de ella | T.<perfil>.4; D.10 (entrar), D.11 (salir) | Cumple |
| 4 | Guías de 3 pasos por rol, filtradas por plan y compuertas | T.<perfil>.5, H.1, H.2, H.4, H.5; unitarias | Cumple |
| 4 | Foco, contraste AA y sin prometer ahorros | H.3, T.<perfil>.C y .CT, D.Cd, D.Cm; unitaria | Cumple |
| 5 | Unitarias | 282/282 | Cumple |
| 5 | E2E en Docker y revisión: 7 perfiles y la atleta no elegible, escritorio y móvil, ES/EN, claro y oscuro, v2 apagada | F.2 y F.3: 135/135 en Docker y 135/135 en revisión sobre `857ea6a` | Cumple |
| 5 | «Hoy» real con 0 llamadas a la analítica | D.9 | Cumple |
| 5 | Batería acumulada F0–F7.2b, con cada fallo clasificado (resuelve K.3 de F7.2b) | F.4 | Cumple: ninguna regresión atribuible a F7.3 |
| 5 | verify, `git diff --check` y tamaño del JS inicial y total | F.6 | Cumple |
| 5 | Diff verificado, limpieza de los datos QA de la corrida e historial de revisión confirmado | A; CLEAN; F.5 | Cumple |

## A. Base y alcance

- **Base:** `develop` = `f7-2b-closed` = `6de61e4` (comprobado al empezar: misma punta; `f7-2-closed` sigue en `bbc5a6f`;
  2 stashes). La rama parte de `6de61e4`. `npm run verify` de la base en esta copia: lint, 259/259 y compilación.
- **Commits:**
  - F7.3.0 `ff14cd2`: mapa y continuidad (solo documentación).
  - F7.3.1 `69d6bdb`: los cuatro bloques, unitarias y arnés E2E.
  - F7.3.2 `37b6d36`, F7.3.3 `f00d3cf` y F7.3.4 `b96197c`: ajustes del arnés al encadenar bloques y en revisión (G.8, G.9).
  - F7.3.5 `037569c`: cobertura añadida al E2E (salida de la demo desde Ayuda en D.11; inactividad real durante la demo en
    D.16) y espera de la base en la escala de F7.1 (G.10, G.11).
  - F7.3.6 `3299f5b`: atribución en la página de la ventana de la prueba de red de la demo (G.12).
  - F7.3.7 `857ea6a`: D.12 desglosado, vaciado del búfer del socket de la vista real y D.17, que lo reproduce reteniendo el
    socket (G.13).
  - F7.3.8: este informe, el checkpoint, la evidencia, el mapa y la continuidad (solo `docs/`).
  - `src/` no cambia desde `69d6bdb`. F7.3.2–F7.3.7 solo tocan `tools/review/`.
- **Diff de la candidata** (`git diff --stat 6de61e4..857ea6a`): 28 archivos (13 nuevos y 15 modificados, ninguno borrado),
  +3920/−83:
  - `src/`: 23 archivos, +2102/−81. Once nuevos: `src/guidance/` (7), `src/components/guidance/` (3) y
    `src/components/layout/signatureDock.js`. Los otros 12 son cambios acotados en paneles y contenedores existentes.
  - `tests/unit/f7-3-guidance.test.mjs`: nuevo, 23 pruebas.
  - `tools/review/`: `f73-guidance-browser.mjs` (nuevo) y la espera de la base en `f71-scale-requests.mjs` (G.11), +1373/−2.
  - `docs/`: mapa y continuidad (F7.3.0).
- **Sin cambios:** `supabase/` (SQL, RLS, Edge Functions), `scripts/`, `package.json`, `package-lock.json` y las banderas de
  compilación (`VITE_TRAINER_PRO_V2_WRITE`, `VITE_COACH_ATHLETE_INVITATIONS`). Presupuesto adicional: $0. React y CSS nativo con
  los tokens y el movimiento de F7.1 (`genesis-enter`, `--genesis-*`), sin dependencias nuevas.
- **Fuera del encargo y sin tocar:** `main`, producción (no se consultó), Workers, el worktree principal, las demás copias, los
  2 stashes, F7.4 y el motor de correo.

## B. Bloque 1 · La firma ya no tapa el idioma ni la salida

### B.1 Causa

La firma «Tecnología GENESIS OS» (`PlatformSignature.jsx`) era un elemento fijo abajo a la izquierda de la ventana, por encima
de todo. En el Command Center de escritorio ese sitio coincide con el pie de la barra lateral, donde están el selector ES/EN
del coach y del Super Admin. Por eso tapaba parte del selector (observación K.4 de F7.2b).

### B.2 Solución

- **Firma acoplada** (`placement="sidebar"`): con el Command Center montado y una ventana de escritorio (≥ 1024 px), la firma
  se dibuja dentro del pie de la barra lateral, en el flujo y debajo de ES/EN. No es fija y no puede tapar nada.
- **Una sola firma** (`src/components/layout/signatureDock.js`): mientras el Command Center está montado en escritorio, la
  firma flotante no se dibuja. En móvil, en el portal del atleta y en el resto de pantallas sigue la flotante de siempre, con
  las mismas reglas de marca (visibilidad y acceso personalizado).
- **Barra lateral contraíble** a un riel de iconos de 76 px (`genesis-cc__rail-toggle`, `aria-expanded`, `aria-controls`). Es
  una preferencia del dispositivo (`localStorage` `genesis.cc.sidebar.v1`), no de la cuenta. Contraída, ES/EN se apila en
  vertical y la salida sigue visible.
- **Selector ES/EN con teclado** (`LocaleToggle.jsx`): mientras guarda el idioma, el botón usa `aria-disabled` en lugar de
  `disabled`. `disabled` quitaba el foco justo después de pulsar con el teclado, y el foco caía al `body`. Ya existía antes de
  F7.3 y lo destapó S.M2. La guarda contra el doble envío no cambia.
- **Móvil:** la salida está en la barra superior. El idioma del coach en móvil está en Ajustes → «Idioma preferido», como
  antes (G.1). El Super Admin conserva su selector en la barra superior.

## C. Bloque 2 · Recorridos guiados por perfil y plan

### C.1 Contrato (`src/guidance/tours.js`, puro)

- **Perfiles:** Super Admin; Coach Ignición, Evolución y Élite; Atleta Ignición, Evolución y Élite. El Super Admin en modo
  coach usa el perfil Coach Élite, igual que `getEntitlements`.
- **Pasos**, entre 4 y 6, sobre controles reales marcados con `data-tour`. Un paso que el plan, las apps efectivas o una
  compuerta no permiten se omite. Si su control no está en pantalla, se prueba el siguiente destino de su lista; si no queda
  ninguno, el paso se omite. Un control deshabilitado recibe una nota de contexto.

| Perfil | Pasos |
|---|---|
| Super Admin | panel operativo · licencias (solicitudes) · analítica B2B · búsqueda rápida · cerrar sesión (5) |
| Coach Élite | «Hoy» · borradores de El Arquitecto · «Tablero de flujo» · Ctrl/Cmd+K · Entreno y alertas · Embudos y cohortes (6); sin la vista de analítica, marca Élite en Ajustes |
| Coach Evolución | «Hoy» · borradores · tablero · Ctrl/Cmd+K · Entreno y alertas (5) |
| Coach Ignición | «Hoy» · revisiones (sin gestión de nutrición) · tablero · Ctrl/Cmd+K · Entreno y alertas (5) |
| Atleta Ignición (una app) | apps del plan · TrainerPro · chat · Ayuda (4) |
| Atleta Evolución | apps · TrainerPro · El Arquitecto · chat · Ayuda (5) |
| Atleta Élite, elegible para Women's | apps · TrainerPro · El Arquitecto · Disciplina «Hoy» · Mi ruta · chat (6) |
| Atleta Élite, no elegible | apps · TrainerPro · El Arquitecto · Disciplina «Hoy» · chat · Ayuda (6) |

- **Textos** (`src/guidance/guidanceText.js`, ES/EN): explican qué hace cada control y dónde está. Nunca prometen ahorros.
  Dependen del plan y de las compuertas:
  - cargas y RIR siempre; las sustituciones solo con la escritura v2 encendida;
  - Disciplina «Hoy» enlazada al entrenamiento;
  - «Mi ruta» explica el permiso de compartir y no usa datos del diario.
- **La guía no hace nada por el usuario:** no pulsa, no guarda, no aprueba, no envía y no navega. Fuera de «Hoy», los pasos de
  borradores y del tablero se explican sobre el botón «Hoy». Abrir la vista leería datos y registraría la métrica TRIAGE_VIEW.

### C.2 Interfaz (`GuidedTour.jsx`, `useGuidedTour.jsx`, `GuidanceUi.jsx`)

- **Inicio voluntario.** Una invitación discreta, «¿Un recorrido rápido?», con «Empezar recorrido» y «Ahora no» (= saltado).
  Ningún recorrido se abre solo.
- **Diálogo modal nativo** (`<dialog>` con `showModal`): el foco queda atrapado y el fondo, inerte. Un recorte resalta el
  control y la tarjeta muestra el contador «Paso N de M», «Anterior» (deshabilitado en el paso 1), «Siguiente»/«Terminar» y
  «Saltar» desde el primer paso.
- **Foco.** Al abrir va a «Siguiente», así que Enter avanza. Si «Anterior» queda deshabilitado, el foco vuelve a «Siguiente».
  Escape cierra como saltado. Al cerrar, el foco vuelve al control de origen: la invitación o «Ayuda».
- **Lector de pantalla.** El diálogo toma como nombre el título del paso y como descripción su cuerpo. Una región viva anuncia
  «Paso N de M. Título. Cuerpo».
- **Movimiento.** El contenido de cada paso entra con `genesis-enter` (tokens de F7.1). Con movimiento reducido no se anima
  nada. La tarjeta no se desmonta entre pasos: mientras mide es transparente, nunca `visibility: hidden`, y no pierde el foco.
- **Historial y desmontaje.** Si la vista se desmonta (Atrás o Adelante, cambio de ruta), el recorrido se cierra sin dejar
  registro y la invitación sigue.

### C.3 Persistencia

Solo `{ "s": "completed" | "skipped", "v": <versión> }` en `localStorage`, bajo `genesis.guide.tour.v1.<resumen>`. El resumen
es un hash de cuenta + perfil (`cyrb53`) y no contiene el identificador en claro. No se guarda contenido de la cuenta,
selecciones privadas ni credenciales. Cada cuenta y perfil tiene su clave, y una versión nueva del recorrido vuelve a invitar.
El recorrido se repite desde Ayuda.

## D. Bloque 3 · Modo Ejemplo del coach

### D.1 Entrada, aviso y salida

- **Entrada:** «Explorar con cartera de ejemplo», en el estado vacío real del coach y en Ayuda.
- **Error de carga:** si falla la carga real del roster, se muestra «No se pudo cargar tu roster.» con «Reintentar», nunca un
  estado vacío engañoso ni la invitación a la demo.
- **Aviso fijo** en la barra superior mientras dura la demo: «Modo demostración · Datos ficticios», «Nada se lee ni se guarda
  en tu cuenta.» y «Salir».
- **Salida:** restaura los parámetros de la vista guardados al entrar y vuelve a leer los datos reales por su camino habitual
  (roster, plazas y avisos).
- **Descarte:** la demo vive solo en memoria. Recargar, cerrar sesión o cambiar de cuenta la descarta. Cerrar sesión y la
  salida por inactividad de F7.2b siguen siendo las reales.

### D.2 Cartera ficticia (`src/guidance/demoPortfolio.js`) y cliente en memoria (`src/guidance/demoClient.js`)

- **Tamaño:** Ignición 5 atletas (plazas «4 / 5 (ejemplo)»), Evolución 9 y Élite 10. Nombres «… Demo» e identificadores
  `demo:NN`, que no son UUID.
- **Señales:** solo las que permite cada plan.
  - Ignición: chat, rutina, cambio de objetivo, reevaluación, objetivo ambiguo, hito, renovación y vencido.
  - Evolución: además, propuesta, fin de la versión nutricional, tendencia de rendimiento y volumen sobre la referencia.
  - Élite: además, Women's, inactividad y cobertura.
  - Dolor informado: solo con la escritura v2 encendida.
- **Componentes reutilizados con datos aparte:** «Hoy» (`CoachTriagePanel`), el «Tablero de flujo», la paleta y, en Élite,
  «Embudos y cohortes» (`CommercialAnalyticsPanel`) reciben el cliente en memoria en lugar de `supabase`. Ese cliente responde
  `genesis_coach_triage` (lectura y decisiones con revisión y conflicto), `genesis_pilot_metric` (se ignora) y
  `genesis_commercial_analytics` (embudo, cohortes y detalle). Cualquier otra ruta falla con un error cerrado.
- **Exportación:** el CSV de la demo se llama `genesis-ejemplo-datos-ficticios-…csv` y empieza con una fila
  `NOTE,EXAMPLE,…,FICTIONAL`. Se construye solo con los datos ficticios.

### D.3 Qué hace cada acción en la demo (`src/guidance/demoActions.js`, `DEMO_EXITS`)

| Tratamiento | Acciones |
|---|---|
| Permitida (solo interfaz) | cambiar de vista y de disposición (lista/tablero) |
| En memoria | aplazar, descartar y reabrir tarjetas; filtros de «Hoy»; filtros y detalle de la analítica |
| Archivo de ejemplo | exportar CSV |
| Bloqueada con «Acción deshabilitada en modo ejemplo: …» | revisar, acciones de chat, «Abrir ficha» (tablero, roster y Seguimiento), Comunicaciones, códigos de adquisición, Ajustes, avisos y navegación desde la paleta |
| Oculta | invitaciones |
| Real (no tocan datos de la cartera) | cerrar sesión, salida por inactividad, idioma y tema |

Los atletas ficticios de la paleta aparecen como «Ficha de ejemplo (no disponible)» y nunca navegan a fichas ni chats reales.
El centro de avisos real se desmonta durante la demo.

## E. Bloque 4 · Ayuda y Playbook (ES/EN)

- **«Ayuda»** (botón con nombre accesible) en la barra superior del Command Center (coach y Super Admin) y en la cabecera del
  portal del atleta. El panel, un diálogo modal con foco visible:
  - repite el recorrido y muestra su estado («Ya hiciste este recorrido…» o «Saltaste este recorrido…»);
  - para coaches, entra en el Modo Ejemplo o sale de él.
- **Guías de tres pasos** (`src/guidance/playbook.js`), filtradas por rol, plan, apps efectivas y compuertas:

| Rol | Guías |
|---|---|
| Coach Evolución y Élite | Priorizar «Hoy» · Revisar un borrador · Gestionar renovaciones |
| Coach Ignición | Priorizar «Hoy» · Gestionar renovaciones (sin gestión de nutrición, no hay guía de borradores) |
| Atleta | Registrar un entreno (TrainerPro) · Leer tus porciones (El Arquitecto) · Usar Disciplina, según sus apps |
| Atleta elegible para Women's | además, «Pedir una adaptación», con «Permiso de tu coach Élite» → «Conceder permiso» |
| Super Admin | sin guías de coach o atleta; Ayuda con el recorrido |

- Con la escritura v2 apagada, la guía de entreno no menciona sustituciones y el coach Élite no ve el dolor informado. Textos
  breves, sin prometer ahorros (unitaria), y contraste AA medido en claro y oscuro.

## F. Pruebas y resultados

Evidencia saneada en `docs/audits/f7-3-guided-tours/` (rutas, correos no sintéticos e identificadores sustituidos; sin claves
ni tokens). Índice en su `README.md`.

### F.1 Unitarias (`tests/unit/f7-3-guidance.test.mjs`, 23 pruebas; 282/282 con las 259 de la base)

- **Recorridos:** siete perfiles con familia y versión; pasos por plan; siempre entre 4 y 6; destino alternativo, omisión y
  nota de control deshabilitado; progreso (empezar, avanzar, retroceder, terminar y saltar); posición de la tarjeta.
- **Persistencia:** clave por cuenta y perfil sin el identificador en claro; solo estado y versión; las versiones viejas y
  los errores no cuentan.
- **Textos y guías:** ES/EN con las mismas claves y sin promesas de ahorro; textos que dependen de la escritura v2; guías por
  rol, plan, apps y compuertas.
- **Modo Ejemplo:**
  - cartera: tamaño por plan, solo señales permitidas, nunca un UUID, recuentos y plazas coherentes;
  - cliente en memoria: lectura de «Hoy»; aplazar, descartar y reabrir con conflicto de revisión; analítica solo en Élite;
    métrica descartada; rutas reales cerradas;
  - CSV de ejemplo, paleta en la demo e inventario de salidas.

### F.2 E2E de F7.3 en Docker (`genesis-f7`, espejo de revisión con F7.2)

- `GENESIS_LAB=genesis-f7 node tools/review/f73-guidance-browser.mjs` sobre `857ea6a`: **135/135** (`lab/ui-e2e-all.*`).
- Antes: `3299f5b` 134/134 (fuera de Git), `037569c` 134/134 (`lab/ui-e2e-all-037569c.*`), `b96197c` 133/133
  (`lab/ui-e2e-all-b96197c.*`) y `f00d3cf` 133/133 (`lab/ui-e2e-all-f00d3cf.json`).
- K0 acredita la compilación: contra el laboratorio, sin el ref de producción y con candidata = commit (`857ea6a`).
- D.17 en Docker: sin servicio de tiempo real, el socket retenido no llega a abrir y no sale nada.
- **Entorno, aceptado por diseño:**
  - 404 de la función Edge del atleta, que Docker no sirve;
  - 401 PGRST303 del reloj del contenedor en algún inicio de sesión; el arnés reintenta como haría la persona y lo anota;
  - reintentos del socket de tiempo real, porque Docker no tiene ese servicio (G.8).

### F.3 E2E de F7.3 en revisión (`tmavvpogmyhecocmhrtz`, desde localhost)

- `node tools/review/with-review-keys.mjs tools/review/f73-guidance-browser.mjs --target review` sobre `857ea6a`:
  **135/135** (`review/acceptance-ui-e2e.*`).
- Antes: `3299f5b` 133/134 por D.12 (G.13), `037569c` 133/134 por D.5 (G.12) y `b96197c` 133/133
  (`review/acceptance-ui-e2e-<commit>.*`).
- K0: paquete compilado contra revisión, sin el ref de producción y con la candidata acreditada por su SHA (`857ea6a`).
- **Datos de la corrida:**
  - crea sus cuentas QA (Super Admin, tres coaches y cuatro atletas) y las borra al terminar;
  - CLEAN compara todas las tablas, auth y storage con la instantánea inicial: sin diferencias y 0 cuentas QA restantes;
  - PROD: 0 peticiones a producción.
- **Prueba de red de la demo (D.5, D.10, D.12 y D.17):**
  - con la demo montada, 0 peticiones a rutas de datos (RPC, tablas, Storage, funciones y chat). El registro de la página
    recogió las 9 peticiones de datos de la sesión, y ninguna quedó sin explicar;
  - la medida separa la autenticación (`/auth/v1/`) y el refresco de marca en segundo plano; en la aceptación final no hubo
    ninguno en la ventana;
  - tiempo real: con la demo montada, 0 suscripciones y 0 mensajes de datos propios. Lo único que viajó por el socket fue la
    baja del canal del centro de avisos de la vista real: su `phx_join` y su `phx_leave`, guardados en el búfer (G.13). D.5
    y D.12 lo vieron sin retener nada; D.17 lo provocó reteniendo el socket (1 ms entre los dos mensajes);
  - durante la demo no queda montado ningún componente con tiempo real: el centro de avisos, el único en `/coach`, se
    desmonta al entrar.

### F.4 Batería acumulada F0–F7.2b (resuelve K.3 de F7.2b)

- **Orden:** en serie. Docker para la interfaz, la carga y la concurrencia, cada arnés en el laboratorio que admite; después
  revisión, de un arnés en uno. Guiones fuera de Git: `.lab/f73/regressions/run-chain.sh`, `docker-extra.sh`, `final.sh`,
  `final2.sh` y `final3.sh`. Resumen en `regressions-summary.txt`.
- **Commit probado:** el tramo Docker corrió sobre `b96197c`, salvo la escala y el E2E de F7.3, que se repitieron sobre
  `037569c`; el tramo de revisión, sobre `037569c`. La aceptación final del E2E de F7.3 corrió sobre `857ea6a`. `src/` es
  idéntico en todos; F7.3.5–F7.3.7 solo cambian arneses.
- **Clasificación:** *base* (también falla sin F7.3, o es un supuesto del arnés anterior), *laboratorio* (limitación del
  entorno) o *regresión* (causada por F7.3).

**Docker**

| Arnés | Laboratorio | Commit | Resultado | Clasificación |
|---|---|---|---|---|
| E2E de F7.1 (`f71-command-center-browser`) | `genesis-f7` | `b96197c` | 149/150 | AL.X: *laboratorio*. Docker no sirve la función Edge del atleta (404), conocido desde F7.1 y F7.2b. En revisión, 150/150 |
| E2E de F7.2 (`f72-analytics-browser`) | `genesis-f7` | `b96197c` | 78/78 | — |
| E2E de F7.2b (`f72b-session-brand-browser`) | `genesis-f7` | `b96197c` | 102/102 | — |
| F0 concurrencia | `genesis-f7` | `b96197c` | 9/9 con aviso de residuo | *Base*. La comprobación de residuos es anterior al catálogo de zonas horarias de D13 (`private.genesis_time_zone_names`, 1196 filas = `pg_timezone_names`, migración `20261204031242`); no es un dato de la prueba. 0 cuentas `f0-*` |
| F2 concurrencia | `genesis-f4` | `b96197c` | 14/15 (L) | *Base*: el mismo catálogo |
| F3 concurrencia | `genesis-f4` | `b96197c` | 13/14 (Z) | *Base*: el mismo catálogo |
| F4 concurrencia | `genesis-f4` | `b96197c` | 17/18 (Z) | *Base*: el mismo catálogo |
| EVAL concurrencia | `genesis-f4` | `b96197c` | 13/13 | — |
| F5 concurrencia | `genesis-f5` | `b96197c` | 23/23 | — |
| «Hoy» concurrencia (D13) | `genesis-f6` | `b96197c` | 7/7 | — (el primer intento lo rechazó la guarda del arnés, que solo admite `genesis-f4/f5/f6`; fue un error de la cadena, no de la app) |
| Rendimiento de la analítica de F7.2 | `genesis-f7` | `b96197c` | 6/6 | — |
| Escala 105/149 de F7.1 frente a `6de61e4` | `genesis-f6` | `b96197c` → `037569c` | 18/20 → **20/20** | *Base*: supuesto del arnés (G.11), corregido en F7.3.5 |

**Revisión** (`tmavvpogmyhecocmhrtz`, en serie, desde localhost)

| Arnés | Commit | Resultado | Clasificación |
|---|---|---|---|
| E2E de F7.2b | `037569c` | 102/102 | — |
| E2E de F7.1 (`--with-secret`) | `037569c` | 150/150 | — |
| E2E de F7.2 | `037569c` | 78/78 | — |
| E2E de interfaz de F6 (`--with-secret`) | `037569c` | 167/167 | — |
| F5, F4, F3 y F2 alojadas | `037569c` | 40/40, 23/23, 24/24 y 41/41 | — |
| F1 alojada | `037569c` | 32/32 | El primer intento no arrancó: *laboratorio*. Faltaban en esta copia las fotos de prueba locales (`.lab/f1/pd-photos`, fuera de Git; se copiaron, idénticas, de la copia de F7.2b) |
| Alta alojada | `037569c` | 27/27 | — |
| Candidata servida y 7 arneses (`f71-served-candidate`) | `037569c` | Contraste del registro (mínimo 8,79:1), etiquetas del Super Admin 17/17, barrido de interfaz, huecos de aceptación 38/38, estadísticas y avisos 18/18, tema y marca 18/18, exportación 18/18 | — |

- **Candidata servida:** `cloudflare-build --target review`, commit `037569c`, compuertas apagadas, sin el ref de producción,
  en `127.0.0.1:5297`.
- **Barrido de interfaz:** informa «códigos 3» en el Super Admin; es informativo y ya aparecía en la candidata servida de
  F7.1.
- **E2E de F7.3 en revisión:** sobre `037569c`, 133/134 por D.5 (G.12); sobre `3299f5b`, 133/134 por D.12 (G.13). Los dos
  fueron de atribución del arnés, no de la demo. La aceptación final es la de `857ea6a` (F.2 y F.3).

**Conclusión:** ninguna regresión atribuible a F7.3. Esta batería repite sobre código con F7.2b y F7.3 las regresiones
acumuladas que F7.2b no repitió sobre `6e8a7c1` (su K.3).

### F.5 Estado de revisión antes y después

| | Antes de F7.3 (01:18 UTC) | Tras la batería sobre `037569c` (03:31) | Tras la aceptación final sobre `857ea6a` (04:13) |
|---|---|---|---|
| Catálogo | f72 | f72 | f72 |
| Historial de migraciones | 105 | 105 | 105 |
| Cuentas `f0-*` residuales | 0 | 0 | 0 |
| Instantánea (68 tablas, cron y huella del catálogo) | guardada | sin cambios | sin cambios |
| Cuentas QA sintéticas previas | 19 (18 familias) | las mismas 19 | las mismas 19 |

- Evidencia: `review/state-before.txt`, `review/final-state-037569c.txt` y `review/final-state.txt`.
- F7.3 no instala nada en revisión: ni migraciones, ni funciones, ni cambios de esquema.
- Las 10 corridas del E2E de F7.3 en revisión crearon sus cuentas QA y las borraron. En todas, CLEAN (todas las tablas,
  auth y storage frente a su instantánea inicial) dio «sin diferencias» y 0 cuentas QA restantes, y PROD, 0 peticiones a
  producción. Los arneses de la batería limpian con sus propias comprobaciones, y el estado final lo confirma.
- Las 19 cuentas QA de fases anteriores (controles, nutrición, recorrido y Women's) no se tocaron.

### F.6 verify, espacios y tamaño

- **`npm run verify` sobre `857ea6a`:** lint, unitarias 282/282 (259 de la base y 23 de F7.3) y compilación (2221 módulos).
- **`git diff --check`:** sin avisos sobre `6de61e4..857ea6a` y sobre el rango completo con este commit.
- **Tamaño** (`bundle-size.txt`; `src/` de la candidata = `69d6bdb`). La compilación de `857ea6a` da los mismos bytes sin
  comprimir: JS inicial 757 188 B en 7 archivos y JS total 3 165 567 B en 60 archivos.

  | Medida | Diferencia |
  |---|---|
  | JS inicial | +1 623 B (+0,21 %); gzip +1 583 B (+0,68 %) |
  | JS total | +60 530 B (+1,95 %); gzip +21 101 B (+2,18 %) |
  | CSS | +10 034 B; gzip +1 263 B |

  - Lo nuevo va en un fragmento perezoso (`useGuidedTour-*.js`, 51 758 B, 17 397 B gzip) y en el de `CoachDashboard`.
  - La precarga inicial separa además `LocaleContext-*.js` (22 327 B). Lo reparte el empaquetador; la suma inicial solo sube
    1 623 B.
  - La escala de F7.1 lo mide aparte con su propio método y da cifras coherentes: JS inicial 755 732 → 757 355 B.

### F.7 Accesibilidad

- **Comprobado en Chrome:**
  - teclado (S.M2, S.K1, T.KEY, H.3);
  - nombre y descripción de los diálogos, y región viva (T.SR);
  - movimiento reducido (T.RM);
  - contraste AA del texto normal en el pie de la barra, el panel de Ayuda, la tarjeta del recorrido y el aviso de la demo,
    en claro y oscuro (S.C1/S.C2, T.<perfil>.C/.CT, D.Cd/D.Cm).
- **Mínimos medidos:** 5,17:1 en claro y 6,35:1 en el aviso de la demo en oscuro. El texto de los controles inactivos, que
  la WCAG exime, se cuenta aparte.
- **Sin probar:** lectores de pantalla reales (NVDA, VoiceOver) (H).

## G. Incidentes y decisiones

- **G.1 Idioma del coach en móvil.** En móvil la barra lateral no se ve (< 1024 px) y el coach cambia el idioma en Ajustes →
  «Idioma preferido». Era así antes de F7.3. No se añadió un selector en la barra superior porque a 390 px desbordaría junto a
  la búsqueda, Ayuda, Ajustes, avisos y la salida. El E2E comprueba que ese camino es visible y no queda tapado (S.MOB).
- **G.2 Barra contraída = preferencia del dispositivo.** No se guarda en la cuenta, para no añadir escrituras ni columnas.
- **G.3 Los recorridos no navegan.** Fuera de «Hoy», los pasos de borradores y tablero se explican sobre el botón «Hoy»
  (T.FALL). Así se evitan lecturas y la métrica TRIAGE_VIEW que no pidió el usuario.
- **G.4 Controles reales dentro de la demo.** Cerrar sesión, la inactividad, el idioma, el tema y el enlace de la firma
  siguen siendo los de la app: no leen ni escriben datos de la cartera. El idioma se guarda en la cuenta como siempre, y la
  prueba de red lo cuenta aparte.
- **G.5 Escritura v2 = bandera de compilación.** Los paquetes de los E2E la tienen apagada. Las unitarias cubren los textos
  con la bandera encendida (sustituciones y dolor informado).
- **G.6 Super Admin en modo coach.** Usa el perfil Coach Élite. La analítica no se ofrece porque la vista no está autorizada
  para el Super Admin en modo coach, y la marca depende de la regla real de Ajustes (`b2b_plan === 'ELITE'`).
- **G.7 Estado de la URL tras recargar en la demo.** La demo cambia la vista (`?view=today`). Si se recarga dentro de la demo,
  la demo se descarta y se abre la vista «Hoy» real con datos reales (D.7). «Salir» restaura los parámetros guardados (D.6,
  D.11).
- **G.8 Tiempo real en Docker.** El espejo Docker no tiene servicio de tiempo real. El socket que abrió el centro de avisos
  antes de entrar en la demo sigue reintentando la conexión con espera creciente, porque realtime-js 2.112.2 aplaza la
  desconexión del socket vacío (G.13). Por eso la prueba de red mide lo que viaja por el socket: suscripciones (`phx_join`) y
  mensajes de datos, que deben ser 0. El latido, la salida de un canal y el token se informan como transporte (F7.3.2).
- **G.9 Hallazgos del E2E corregidos dentro de F7.3:**
  - el foco inicial del recorrido caía en «Saltar» (lo pone `showModal()`) y ahora va a «Siguiente»;
  - el selector ES/EN perdía el foco tras pulsarlo con el teclado (B.2, previo a F7.3);
  - en el arnés: la preferencia de idioma guardada por S.M1/S.M2 en la cuenta QA del coach Élite se restaura antes de los
    bloques siguientes, y una variable de D.5 tapaba el ayudante `frames` (F7.3.2 y F7.3.3);
  - en revisión, guardar el idioma tarda más: el arnés espera a que ES/EN deje de estar `aria-disabled` antes de cada
    pulsación de teclado (F7.3.4).

  Historial completo de corridas, con causa y corrección: `docs/audits/f7-3-guided-tours/e2e-run-history.md`.
- **G.10 Cobertura añadida al cruzar criterios y comprobaciones (F7.3.5).** La aceptación sobre `b96197c` (133/133) salía de
  la demo siempre por el aviso y no dejaba vencer la inactividad dentro de la demo. Se añadieron dos comprobaciones; la app no
  cambió:
  - D.11 sale desde Ayuda: el botón indica la demo activa, Ayuda se cierra y vuelve la vista real guardada;
  - D.16 deja vencer la inactividad real de F7.2b durante la demo, con el reloj de Playwright: aviso a los 29 min, salida a
    los 30, aviso en el acceso y demo descartada.
- **G.11 Escala de F7.1 con una base posterior a F7.1.**
  - **Qué pasó.** `f71-scale-requests.mjs` se escribió para comparar con una base anterior a F7.1, que al recargar vuelve a
    «Mi Tribu». Con `--base 6de61e4` la base conserva `?view=today` y vuelve a «Hoy». Su espera (`coach-seat-usage`, solo
    en «Mi Tribu») agotaba el tiempo en sus tres recorridos: 18/20, con RUN.105 y RUN.149 fallando solo en la base.
  - **Clasificación:** limitación del arnés, no regresión. La candidata completó todos sus recorridos, y las medidas de
    peticiones, duplicados, lecturas en vuelo y tiempos pasaron.
  - **Corrección (F7.3.5).** En la base vale cualquiera de las dos vistas; la candidata sigue exigiendo «Hoy».
  - **Evidencia:** `lab/f71-scale-b96197c.*` (antes) y `lab/f71-scale.*` (después).
- **G.12 Ventana de la prueba de red en revisión (F7.3.6).**
  - **Qué pasó.** Sobre `037569c`, D.5 dio 133/134 en revisión (`review/acceptance-ui-e2e-037569c.*`). En la ventana de la
    demo hubo una lectura `GET /rest/v1/system_notifications` y un mensaje de transporte por el socket. En Docker no ocurrió,
    porque no hay tiempo real.
  - **Causa.** La ventana empezaba antes del clic en «Explorar con cartera de ejemplo», con la vista real todavía montada.
    El centro de avisos lee sus avisos cuando su canal de tiempo real queda suscrito, y en revisión la suscripción coincidió
    con el clic. El mensaje de transporte es la salida de ese canal al desmontarse.
  - **Por qué no es una fuga de la demo.** Con la demo montada esa lectura no puede salir:
    - el centro de avisos es el único lector de avisos en `/coach`, y la demo lo sustituye por su propio botón
      (`CoachDashboard.jsx`);
    - al desmontarlo se retiran su sondeo de 30 s, su canal y sus oyentes;
    - `loadNotifications` comprueba que el componente sigue montado antes de leer.
  - **Corrección del arnés:**
    - un script de inicio registra en la página cada `fetch` y cada envío por WebSocket, con el estado de la demo en ese
      instante;
    - D.5, D.10 y D.12 exigen 0 llamadas de datos y 0 suscripciones o mensajes de datos con la demo montada;
    - cada petición de datos que la red ve en la ventana debe tener su llamada en la página, emitida antes de montar la
      demo; si no, la prueba falla;
    - D.5 comprueba además que el registro recoge todas las peticiones `fetch` de datos de la sesión.
  - **Resultado.** La atribución separa lo que la vista real emite justo antes de montar la demo. En la reproducción de
    G.13, repetición 1 (`review/d12-repro.txt`), la misma lectura `GET /rest/v1/system_notifications` entró en la ventana,
    quedó como «de la vista real antes de montarla» y D.5 pasó. En todas las corridas, el registro de la página recogió
    todas las peticiones de datos de la sesión (9 de 9 o 10 de 10).
- **G.13 Vaciado del búfer del socket de tiempo real (F7.3.7).**
  - **Qué pasó.** Sobre `3299f5b`, la aceptación en revisión dio 133/134 por D.12 (`review/acceptance-ui-e2e-3299f5b.*`).
    D.12 no decía qué parte fallaba, así que se desglosó y se repitió el bloque de la demo en revisión. En la repetición 2
    de 3 (`review/d12-repro.txt` y `review/d12-repro-2.json`), D.5 y D.12 vieron con la demo montada un `phx_join` del
    canal `realtime:genesis-notifications:<usuario>`, seguido de su `phx_leave`. No hubo ninguna llamada de datos.
  - **Causa.** Es el canal del centro de avisos de la vista real, no una suscripción de la demo:
    - el centro de avisos se suscribe al montarse; si el socket aún no ha abierto, Phoenix guarda el `phx_join` en su búfer;
    - al entrar en la demo, el centro de avisos se desmonta y se da de baja; con el socket sin abrir, la baja se da por
      buena al momento, pero su `phx_leave` también queda en el búfer;
    - realtime-js 2.112.2 aplaza la desconexión del socket vacío, así que el socket abre después, ya con la demo montada,
      y envía los dos mensajes seguidos.
  - **Corrección del arnés:**
    - el registro de la página anota el tema y el `join_ref` de cada envío por el socket;
    - un `phx_join` seguido de su propio `phx_leave` (mismo tema y `join_ref`, consecutivos, ≤ 50 ms) se clasifica como
      vaciado del búfer de la vista real; cualquier otro envío con la demo montada sigue haciendo fallar D.5, D.10 y D.12;
    - D.12 y D.10 detallan cada parte y los envíos por el socket con su tema;
    - D.17 lo reproduce de forma determinista: retiene la apertura del socket (`page.routeWebSocket`) hasta montar la demo.
  - **Resultado.**
    - En revisión, D.17 pasó en el bloque de la demo (23/23, `review/d17-demo.*`). Antes de liberar el socket no salió
      ningún envío. Al liberarlo salieron solo el `phx_join` y el `phx_leave` del centro de avisos, en el mismo milisegundo,
      y ninguna llamada de datos. En esa misma corrida, D.5 encontró el vaciado sin retener nada y lo clasificó bien.
    - En la aceptación final sobre `857ea6a` (135/135), D.5 y D.12 encontraron el vaciado sin retener nada y lo
      clasificaron; D.17 lo reprodujo con 1 ms entre los dos mensajes.
    - En Docker no hay tiempo real: el socket retenido no abre y no sale nada (23/23 y 135/135).
  - **La app no cambia.** El servidor recibe la suscripción y su baja seguidas, y la demo no lee nada. Evitar el par exigiría
    tocar el centro de avisos o la librería de tiempo real, fuera del alcance de F7.3 (M).

## H. Limitaciones

- **Lector de pantalla:** se comprobaron el árbol de accesibilidad (nombre y descripción del diálogo, región viva y nombres
  accesibles) y el teclado en Chrome. No se probó con NVDA ni VoiceOver reales.
- **Navegador:** los E2E usan Chrome (Playwright). Safari y Firefox no se probaron.
- **Docker:** no sirve funciones Edge ni tiempo real (404 de la función del atleta y reintentos del socket, clasificados como
  entorno). Revisión sí los sirve.
- **Textos:** ES y EN. La cartera de ejemplo es fija por plan y sus fechas son relativas al momento de entrar.

## I. Cómo revertir la interfaz

No hay datos, esquema ni banderas que deshacer.

1. En la rama, o en `develop` si ya se integró con avance rápido:
   `git revert --no-edit 857ea6a 3299f5b 037569c b96197c f00d3cf 37b6d36 69d6bdb`, en ese orden (de la más nueva a la más
   antigua).
   - Retira los cuatro bloques, las unitarias, el arnés de F7.3 y la espera añadida en la escala de F7.1.
   - Se comprobó en una copia temporal desacoplada sobre `857ea6a`, retirada después: aplica sin conflictos y deja el árbol
     igual que F7.3.0 (`ff14cd2`), es decir, el código igual que `6de61e4`. F7.3.8 solo añade documentos y no interviene.
   - `git revert 69d6bdb` solo no sirve: entra en conflicto, porque F7.3.2–F7.3.7 modifican después el arnés.
   - Si la integración se hiciera con commit de fusión: `git revert -m 1 <fusión>`.
2. `npm run verify`.
3. Las claves locales que quedan en los navegadores (`genesis.guide.tour.v1.*`, `genesis.cc.sidebar.v1`) dejan de leerse y
   no contienen datos de la cuenta.

## J. Cómo servir la candidata para la revisión visual

Desde `C:\Users\diego\genesis-f7-3`, con el árbol limpio:

```
node tools/review/with-review-keys.mjs tools/review/f71-served-candidate.mjs .lab/f73/visual/hold.mjs
```

- `f71-served-candidate.mjs` compila con `cloudflare-build --target review` (commit exacto, árbol limpio, compuertas
  apagadas) y sirve en `http://127.0.0.1:5297`. Sirve la punta de la rama (F7.3.8), cuya app es la de `857ea6a` y la de
  `69d6bdb`.
- `hold.mjs` (en `.lab/`, fuera de Git) comprueba lo servido con `assertServedCandidate`: commit, destino revisión y ausencia
  del ref de producción. Después mantiene el servidor hasta que exista `.lab/f73/visual/STOP`.
- Para entrar hacen falta cuentas de revisión. Como en F7.2b, se pueden preparar cuentas QA temporales para los siete
  perfiles (prefijo `qa-f73v…@example.test`, contraseñas solo en una carpeta del perfil de Windows) y borrarlas al terminar.
  Se preparan cuando Diego vaya a revisar.

Recorrido sugerido:
- coach Élite: invitación, recorrido completo, Escape, «Ayuda» → repetir, Modo Ejemplo (Hoy, tablero, paleta, Embudos y
  cohortes, CSV de ejemplo, salir);
- coach Ignición sin atletas: estado vacío → «Explorar con cartera de ejemplo»;
- atleta Élite (Women's) en móvil: recorrido y guías;
- Super Admin: recorrido;
- barra lateral contraída y expandida, en claro y oscuro.

## K. Commits locales

Rama `feat/fase-7-3-guided-tours`, sin upstream ni push:

| Commit | SHA | Contenido |
|---|---|---|
| F7.3.0 | `ff14cd2` | Mapa y continuidad |
| F7.3.1 | `69d6bdb` | Cuatro bloques, unitarias y arnés E2E |
| F7.3.2–F7.3.4 | `37b6d36`, `f00d3cf`, `b96197c` | Ajustes del arnés (G.8, G.9) |
| F7.3.5 | `037569c` | Cobertura del E2E (D.11 desde Ayuda, D.16) y espera de la escala de F7.1 (G.10, G.11) |
| F7.3.6 | `3299f5b` | Atribución en la página de la prueba de red (G.12) |
| F7.3.7 | `857ea6a` | Vaciado del búfer del socket y D.17 (G.13). **Candidata probada y aceptada** |
| F7.3.8 | `90868f6` | Este informe, checkpoint, evidencia, mapa y continuidad |
| F7.3.9 | punta de la rama | Aceptación visual de Diego y limpieza comprobada (L); informe, checkpoint, mapa y continuidad |

## L. Aceptación de Diego, limpieza e integración local

### L.1 Aceptación

- Visto bueno de Diego a F7.3, con su aceptación visual, el 9 dic 2026 hacia las 04:35 UTC (noche del 8 en hora local).
  Cubre el cierre `90868f6` (F7.3.8): la candidata `857ea6a` y la evidencia de F.
- El encargo de aceptación incluye registrarla, limpiar los datos QA de la revisión e integrar en `develop` por avance rápido.
  Push, publicación y F7.4 quedan fuera.

### L.2 Limpieza de los datos QA de esta revisión

Comprobado en `tmavvpogmyhecocmhrtz` a las 04:35 UTC, solo con lecturas (`review/acceptance-cleanup.txt`). No quedaba
ningún dato QA de F7.3 que borrar:
- **Cuentas del E2E de F7.3** (`f0-f73…`): 0. Cada una de sus 10 corridas en revisión borró las suyas (CLEAN, F.5).
- **Cuentas para la revisión visual** (`qa-f73v…`, J): no se crearon. Tampoco hay carpeta local de accesos.
- **Instantánea frente a la de antes de F7.3** (01:19 UTC): sin cambios en las 68 tablas de public/private, en `auth.users`,
  `auth.identities`, `storage.buckets` y `storage.objects`; cron y huella del catálogo iguales.
- **Revisión:** catálogo f72 e historial 105; F7.3 no instaló nada.
- **Cuentas QA de fases anteriores:** las mismas 19 (18 familias), sin tocar.

### L.3 Integración local hacia `f7-3-closed`

Sobre este commit (F7.3.9), tras el visto bueno de Diego:
1. En `C:\Users\diego\genesis-f1`, la copia que tiene `develop` (`6de61e4`, ancestro de la rama), con el árbol limpio:
   `git merge --ff-only feat/fase-7-3-guided-tours`.
2. `npm run verify` y `git diff --check 6de61e4..develop`.
3. Si pasan: `git tag -a f7-3-closed` sobre la punta integrada, con los resultados en el mensaje de la etiqueta.
   `f7-2b-closed` sigue en `6de61e4` y `f7-2-closed` en `bbc5a6f`; se conservan los 2 stashes.
4. Sin push ni publicación. F7.4 va en otro encargo.

## M. Pendiente

1. En otros encargos: push, publicación, F7.4 y el motor de correo.
2. **Recomendación fuera de F7.3 (requiere aprobación):** evitar la pareja `phx_join` + `phx_leave` de G.13 exige que el
   centro de avisos, o una versión posterior de realtime-js, descarte del búfer los mensajes de un canal que se da de baja
   antes de que abra el socket. Es inocuo (la demo no lee nada) y no bloquea F7.3; se anota para un lote futuro.
