# Reporte de cierre · F7.1 de diciembre: Command Center y cierre visual

Fecha: 6 de diciembre de 2026 (UTC) · Rama `feat/fase-7-1-command-center-ui` (local, sin upstream ni push) · copia
`C:\Users\diego\genesis-f7-1`

> **Numeración.** «F7.1 diciembre» es el **Command Center** de Coach y Super Admin (encargo «GÉNESIS OS · F7.1 DE DICIEMBRE ·
> COMMAND CENTER Y CIERRE VISUAL»), la última actualización del lote de diciembre. La **F7 histórica** del mapa (Women's
> Performance, F7.1–F7.4) conserva su numeración; sus avances se incorporaron en F6. Inventario de partida:
> `docs/F7_1_UI_INVENTORY.md`; checkpoint: `docs/F7_1_CHECKPOINT.md`.

## Estado: F7.1 CERRADA EN REVISIÓN

La candidata de interfaz (árbol `src/` `57c1eba`, commit `e0d7eb0`) se aceptó contra revisión con servicios reales:
- E2E 139/139;
- D9, D10 y barrido sin regresiones;
- regresiones alojadas de interfaz en verde;
- datos QA limpios y 0 peticiones a producción.

**Hallazgo de servidor ajeno a F7.1** (D.8, E): en revisión, 8 lecturas simultáneas de «Hoy» del mismo coach llegan a cancelarse por
`statement_timeout` (D13 L.3). Conviene revisarlo en otro encargo antes de publicar.

Integración, push y publicación quedan fuera de este encargo.

**Actualización del 8 dic 2026: CE3.D.** El fallo intermitente de CE3.D en la aceptación alojada de F7.2 ya está
diagnosticado.
- **Causa:** el arnés leía el tablero antes de que volviera la relectura de «Hoy», que tardó 2,8 s en revisión.
- **Corrección:** solo en el arnés. La interfaz no cambia.
- **Dónde está:** sección J y rama `fix/f7-1-ce3d-aplazar`, sin integrar.

| | Qué |
|---|---|
| **Implementado** | Solo interfaz y sus pruebas: marco compartido Coach/Super Admin, plazas del servidor, paleta Ctrl+K / Cmd+K, «Tablero de flujo» junto a «Decisiones de hoy», movimiento centralizado y accesible, tokens semánticos de marca blanca y deuda visual (ámbar 300, contraste del tema claro) |
| **Validado en Docker** (`genesis-f6`) | E2E de interfaz 139/139; escala 105/149 antes/después 18/18 (peticiones, D11, D13 por HTTP, tiempo de interfaz, tamaño del paquete, dependencias); `npm run verify` (unitarias 216/216) |
| **Validado en revisión** (`genesis-f5-review`, `tmavvpogmyhecocmhrtz`) | Candidata exacta compilada contra revisión: E2E 139/139; D9 17/17, D10 (52 textos, mínimo 8,79:1) y barrido de 36 pantallas antes/después; regresiones alojadas F1 32, F2 41, F3 24, F4 23, F5 40, alta 27 y F6 167/167 (tras corregir una espera del arnés que fallaba igual en la base); D13 en revisión con un hallazgo de servidor ajeno a F7.1 (E). Datos QA limpios y 0 peticiones a producción |
| **Sin tocar** | SQL, RLS, Edge Functions, contratos, dependencias, banderas (V2 e invitaciones apagadas), purga, `main`, producción |
| **No publicado** | Sin push, PR, merge ni integración en `develop` o `main`. El Worker de revisión no se desplegó |
| **Limitaciones** | Sección E |

## Criterios del encargo

| Criterio | Estado | Evidencia |
|---|---|---|
| §0 Base: F5 publicada (1063cd0), F6 aceptada e integrada (`develop` = `f6-closed` = 981e8e8); rama desde `develop`; ramas, etiquetas y stashes conservados | **Cumplido** | Sección A |
| §0 Solo interfaz y pruebas; $0; sin dependencias nuevas; sin SQL, RLS, Edge, contratos, Funnels, Cohorts, campañas, V2 ni purga; banderas y permisos F0–F6 intactos | **Cumplido** | Diff verificado (A.3); comprobación DEPS de la escala; K0 de los E2E (compuertas apagadas); paleta sin invitaciones con la compuerta apagada (K1) |
| §0 Equivalencia en el mapa | **Cumplido** | `docs/GENESIS_MASTER_ROADMAP_2026_11.md`, sección «Lote de actualización F7.1» |
| §1 Inventario de rutas, acciones, roles y fuentes | **Cumplido** | `docs/F7_1_UI_INVENTORY.md` (commit 9e76f58, medido sobre 981e8e8) |
| §1 Marco compartido: lateral en escritorio, compacto en móvil, ubicación, acciones permitidas, tema e idioma | **Cumplido** | E2E CE1.S, CE2.S, SA1.S, SA2.S |
| §1 Plazas con datos y topes del servidor (5, 15, 149) | **Cumplido** | `genesis_coach_athlete_capacity`; E2E CI.P (5/5, lleno), CV.P (2/15), CE1.P (…/149) |
| §1 Rutas directas, recarga, Atrás/Adelante, notificaciones, nombres accesibles | **Cumplido** | E2E CE1.U, CE2.F, SA*.U, CE1.B5; barrido: 0 controles sin nombre en 36 pantallas |
| §2 Paleta: teclado y botón móvil; búsqueda determinista ES/EN sin acentos ni mayúsculas desde 2 caracteres; flechas, Escape y foco | **Cumplido** | Unitarias; E2E CE1.K1–K4, CE2.K |
| §2 Coach: roster autorizado; General, Nutrición, Entreno, Seguimiento y Chat solo si el plan los permite; invitaciones solo si están habilitadas | **Cumplido** | E2E CE1.K2 (Élite: 5 destinos), CV.K (sin Seguimiento), CI.K (sin Nutrición ni Seguimiento), K1 (sin invitaciones), CE1.CH (`?con=` ajeno ignorado) |
| §2 Super Admin: solo entidades y acciones publicadas; sin diarios ni Women's; sobre lo cargado; cobertura declarada; sin paginar en segundo plano | **Cumplido** | E2E SA*.K1–K2; cobertura «N atletas y M coaches cargados»; 0 peticiones al buscar (escala PAL) |
| §3 Lista priorizada de F4–F6 + «Tablero de flujo» con las cuatro columnas | **Cumplido** | E2E CE1.B1, CI.B, CV.B |
| §3 Prioridad documentada; colisiones con estados reales; ausente o incompleto ≠ «al día»; cobertura declarada | **Cumplido** | C.4; unitarias de clasificación; E2E CE1.B2–B4, CV.B; escala BRD (página incompleta 25 de 105/149 declarada) |
| §3 Permisos Ignición/Evolución/Élite; tarjetas a su revisión; acciones con su flujo; sin arrastrar ni cola paralela | **Cumplido** | E2E CI.B/CI.K, CV.B/CV.K, CE1.B5, CE3.D; el tablero usa la misma lectura (0 peticiones al cambiar de vista) |
| §3 Revocación y reasignación de Women's | **Cumplido en Docker y en revisión** | E2E CE3.W1, CE3.W2 |
| §4 Movimiento centralizado, transform/opacity, 120–260 ms, píldora sin medir geometría, fondo del modal fijo | **Cumplido** | E2E CE3.MV (20 eventos, 0 de geometría, 0 fuera de rango, fondo sin animar, CLS 0) |
| §4 Éxito tras el servidor; error accesible conservando la acción; sin doble envío; confirmación breve del atleta solo en acciones guardadas | **Cumplido** | E2E CE3.E (corte de red), CE3.D (doble clic → 1 envío), CE1.M2; «Guardado» de Disciplina (C.5) |
| §4 prefers-reduced-motion; saltos de diseño y tiempos | **Cumplido** | E2E RM (0 animaciones); D.7 |
| §5 Tokens semánticos en ThemeContext sin campos ni selector nuevos; avatar, logo, fondo, herencia, firma, login y registro fijos | **Cumplido** | C.6; E2E AL.M (herencia crimson), CE3.AC, P1/P2 (públicas); D10 |
| §5 D9 y D10: pruebas existentes primero; solo regresiones observadas | **Cumplido: sin regresiones** | D.4 (D9 17/17, D10 PASS) y unitarias `closure-ui-text` |
| §5 `text-amber-300` → avisos semánticos verificados | **Cumplido** | 32 usos en 12 archivos → 0 (C.6) |
| §5 Contraste ≥ 4,5:1 claro y oscuro (registro, «Override», Nutrición, Élite extremas); foco visible; nombres | **Cumplido** | E2E *.C/*.N (incl. CE2.NH «Override», CE3 crimson, CE2 Élite «light»); D10; barrido 0/1 724 bajo 4,5:1 y 0/408 sin indicador de foco |
| §6 Unitarias de tokens, búsqueda y tablero | **Cumplido** | `tests/unit/f7-1-command-center.test.mjs` (13) |
| §6 Siete perfiles, escritorio y móvil, ES/EN, claro/oscuro, teclado, recarga, éxito y error, avisos, marca heredada; Trainer Pro, El Arquitecto, Disciplina y Women's | **Cumplido en Docker y en revisión** | D.2, D.3, D.8 |
| §6 105/149 antes/después; D11; D13 por HTTP; tiempo de interfaz aparte; limpieza | **Cumplido (Docker)** | D.5 |
| §6 Regresiones acumuladas, `npm run verify`, `git diff --check`, tamaño y JS inicial, sin backend ni dependencias | **Cumplido en la interfaz; D13 en revisión con un hallazgo de servidor ajeno a F7.1** | D.1, D.6, D.8 (notas F6 C1.M0 y D13), A.3 |
| §6 Commits locales, informe, checkpoint, mapa y evidencia de la candidata exacta | **Cumplido** | Sección H; `docs/audits/f7-1-command-center/` |

## A. Base y continuidad

### A.1 Base

| | |
|---|---|
| `origin/main` | `1063cd0` (PR #8, F5 publicada) |
| `develop` = `f6-closed` | `981e8e8` (F6.7b), contiene `1063cd0` |
| Rama | `feat/fase-7-1-command-center-ui`, creada desde `develop`; sin upstream |
| Copia | `C:\Users\diego\genesis-f7-1`, reutilizada; `docs/F7_1_UI_INVENTORY.md` conservado (commit 9e76f58) |
| CLI de Supabase | Enlazado a `tmavvpogmyhecocmhrtz` (revisión); `supabase/.temp` y la configuración del laboratorio están ignorados por Git |
| Stashes y otras copias | 2 stashes conservados; ninguna otra copia de trabajo tocada |

### A.2 Candidata

- **Interfaz:** el árbol `src/` es el de `e0d7eb0` (F7.1.1), hash de árbol `57c1eba`. Los commits posteriores solo cambian
  `tools/review/` y `docs/`: el árbol `src/` es idéntico en todas las corridas y cada una registra su commit y el estado limpio.
- **Candidata de revisión:** `vite build` del commit indicado, con la URL y la clave pública de revisión y las compuertas
  apagadas, servida en `127.0.0.1` con `vite preview` (mismo criterio que la aceptación alojada de F6). Para los arneses de
  «paquete servido» (D9, D10, barrido) se usa la salida de `scripts/hosting/cloudflare-build.mjs --target review` (con
  `version.json`: commit, destino y árbol limpio) servida en local por `tools/review/f71-served-candidate.mjs`. El Worker de
  revisión **no se desplegó**: sería una publicación.

### A.3 Alcance del diff (`981e8e8..HEAD`)

Solo `src/` (27 archivos), `tests/unit/` (1), `tools/review/` (5) y `docs/`. Sin cambios en `supabase/`, `scripts/`,
`package.json` ni `package-lock.json` (comprobado por `git diff --name-only` y por la comprobación DEPS de la escala). Ninguna
dependencia nueva de interfaz o animación: el movimiento es CSS propio y el modal usa `<dialog>` nativo.

## B. Lo reutilizado

- **Datos y contratos:** `get_coach_roster_activity` (roster), `genesis_coach_triage` (lectura y decisiones de «Hoy», sin
  cambios de contrato), `genesis_coach_athlete_capacity` (plazas del servidor, ya existente), las cargas del panel del Super
  Admin y las reglas de `core/entitlements/appEligibility.js` (`canCoachManageNutrition`, `canCoachUseEliteModule`).
- **Interfaz:** `CoachTriagePanel` (acciones, avisos, `request_id` estable, reintento), `GenesisSurface`, ThemeContext
  (marca, firma, herencia del portal del atleta), LocaleContext, notificaciones y rutas existentes.
- **Pruebas:** unitarias existentes (`closure-ui-text`, `coach-triage`, `coach-capacity`, `f6-interface`…), arneses D9
  (`admin-labels-browser`), D10 (`register-contrast-browser`), `ui-sweep-browser`, los E2E alojados F1–F6 y del alta, y D13.

## C. Cambios

### C.1 Marco compartido (`CommandCenterShell`)

- Escritorio: barra lateral con marca, navegación con píldora deslizante, plazas y pie con idioma.
- Móvil: barra superior compacta y navegación horizontal fija bajo ella.
- Siempre: ubicación actual, botón visible de búsqueda rápida (Ctrl+K / Cmd+K) y las acciones permitidas de cada pantalla.
- Vistas en la URL (`?view=`, `?layout=`, `?tab=`): recarga, enlaces directos y Atrás/Adelante (`utils/commandCenterViews.js`).
- El chat admite `?con=<usuario>` solo si el usuario está entre los contactos cargados; un id ajeno se ignora.

### C.2 Plazas

Coach: `genesis_coach_athlete_capacity` (activos / tope del servidor: 5, 15 o 149) en la barra lateral y en el resumen, con
estado lleno y aviso semántico. Se retiró el cálculo propio del cliente (hallazgo 1 del inventario).

### C.3 Paleta (`CommandPalette`, `utils/commandPalette.js`, `utils/searchText.js`)

- Búsqueda determinista ES/EN, sin acentos ni mayúsculas, con resultados desde 2 caracteres; con 1 carácter solo vistas y
  acciones.
- Teclado: flechas con `aria-activedescendant`, Intro, Escape; el foco vuelve al control que la abrió.
- Coach: atletas del roster ya cargado; destinos según el plan: Ignición General, Entreno y Chat; Evolución añade Nutrición;
  Élite añade Seguimiento. Invitaciones solo con la compuerta encendida.
- Super Admin: vistas y acciones publicadas, coaches y atletas cargados (nombre, plan, coach). Nunca diarios, mensajes ni Women's.
  Cobertura visible: «N atletas y M coaches cargados».
- Ninguna lectura nueva al buscar (0 peticiones medidas con 105 y 149 atletas).

### C.4 «Decisiones de hoy» y «Tablero de flujo» (`CoachFlowBoard`, `utils/flowBoard.js`)

- Misma lectura y mismas acciones que la lista: pasar de lista a tablero no hace peticiones y no hay cola paralela.
- Cada atleta aparece **una vez** con todas sus tarjetas.
- **Prioridad documentada** (en el código y en la cobertura visible): Atención > Encuesta / Borrador > Hito / Renovación >
  Activo en seguimiento.
  - Atención: chat, rutina, cambio de objetivo, reevaluación, Women's, dolor, inactividad, cobertura, rendimiento, volumen y
    propuesta en revisión.
  - Encuesta / Borrador: borradores, cálculo pendiente, datos que faltan, objetivo ambiguo y atleta sin programa activado.
  - Hito / Renovación: hito, renovación, vencido y fin de la versión nutricional.
  - Una categoría desconocida va a Atención.
- «Activo en seguimiento» **no** significa «al día»: solo que no hay tarjeta abierta entre las cargadas. Si la página de «Hoy» está
  incompleta, el tablero lo declara («25 de 105») y no deduce nada de lo no cargado.
- Las tarjetas enlazan a su revisión; aplazar, descartar, pedir información y reabrir conservan su flujo; no se arrastra para
  aprobar.

### C.5 Movimiento (`index.css`, `useNativeDialog`)

- Tokens 120 / 180 / 260 ms; solo `transform` y `opacity` (y color en estados de foco o activo).
- Píldora deslizante por `--index` × tamaño del elemento, sin medir el DOM en cada cuadro.
- `<dialog>` nativo con foco atrapado y fondo inerte del navegador; el fondo no se anima.
- `prefers-reduced-motion`: sin animaciones ni transiciones propias.
- Éxito solo tras la respuesta del servidor; el doble clic no duplica envíos; copiar un código solo confirma tras el
  portapapeles.
- Portal del atleta: solo el «Guardado» existente de Disciplina, que ya aparecía tras confirmar el servidor, recibe una entrada
  breve. No se añadieron confirmaciones nuevas.

### C.6 Marca blanca y deuda visual

- ThemeContext deriva tokens semánticos (`themeTokens.js`): superficies, texto atenuado, acento legible, bordes y avisos, con ≥ 4,5:1
  sobre fondo, tarjeta y tarjeta teñida al 12 y 16 %. Sin campos persistentes ni selector nuevo.
- Se conservan avatar, logo, fondo, herencia en el portal del atleta, firma Génesis OS, la identidad base sin marca blanca y la
  apariencia fija de login y registro.
- `text-amber-300`: 32 usos en 12 archivos → 0, sustituidos por avisos semánticos (`genesis-text-warning`, `genesis-notice-warning`, `--genesis-warning-text`)
  verificados sobre su fondo. Queda un selector defensivo en `index.css` que también cubre `amber-400` en la marca Élite clara.
- Tema claro con marca: equivalentes legibles para ámbar 400, púrpura, fucsia, índigo, rosa, verde azulado, lima y opacidades
  50/60 del texto. Se observaron en el navegador sobre el Super Admin «light»; eran deuda previa y se corrigieron porque la
  ruta forma parte del Command Center.
- D9 y D10: las pruebas existentes pasan sobre la candidata (D.4); no hubo regresión que corregir.

## D. Pruebas y resultados

### D.1 Código

- `npm run verify`: lint, 21 verificadores (incluida la localización) y unitarias **216/216** (13 nuevas de F7.1: búsqueda,
  paleta por plan, tablero y colisiones, tokens y vistas); compilación correcta.
- `git diff --check` limpio.

### D.2 E2E de interfaz en Docker (`tools/review/f71-command-center-browser.mjs`)

Corrida final sobre `c082bc7` (árbol `src/` `57c1eba`, limpio), Chrome 158: **139/139**. Corridas anteriores del mismo
árbol: 135/135 (antes de añadir CE3.E) y, en la primera pasada, 134/135 (fallo de entorno PGRST303 por el reloj del contenedor).

Cobertura:
- **Perfiles.** Siete perfiles con estados reales del contrato: Super Admin, coaches Ignición (al tope 5/5), Evolución y Élite
  (dos coaches, para la reasignación), y atletas Ignición, Evolución y Élite. También hay atletas de apoyo (espera, objetivo
  ambiguo, hito y renovación, rutina por auditar, Women's compartido, chat sin responder).
- **Combinaciones.** Escritorio y móvil, ES/EN, claro/oscuro, y marcas Élite «light» y crimson (extrema).
- **Páginas públicas y atleta.** Páginas públicas (login y registro fijos). Portal de la atleta Élite con la marca heredada
  (Inicio, Trainer Pro, El Arquitecto, Disciplina y Women's) y atletas Ignición y Evolución (Trainer Pro y El Arquitecto).
- **Recorridos del Command Center.**
  - Marco, plazas, vistas en la URL con recarga y Atrás/Adelante.
  - Tablero: columnas, colisiones, cobertura y enlaces a la revisión.
  - Paleta: teclado, foco, destinos por plan y Super Admin.
  - Chat con `?con=`; modal de códigos con `<dialog>`.
  - Movimiento reducido y activo; error de red accesible (CE3.E); doble envío (CE3.D).
  - Revocación y reasignación de Women's.
- **Contraste, nombres y diseño.** Contraste AA, nombres accesibles, desbordamiento e imágenes rotas en cada pantalla medida.
- **Errores y limpieza.** 0 errores de consola o HTTP fuera de los de entorno del laboratorio (Realtime y Edge no servidos,
  contados aparte). Limpieza idéntica a la instantánea.

Evidencia: `docs/audits/f7-1-command-center/lab/ui-e2e.{txt,json}`.

### D.3 Aceptación alojada en revisión (misma herramienta, `--target review`)

Misma herramienta y recorrido contra `genesis-f5-review` con servicios reales (Auth, RPC, RLS, Realtime, Storage).
Candidata `c082bc7`, árbol limpio (K0: paquete compilado contra revisión, sin el ref de producción). Resultado: **139/139**.
- Primera pasada sobre `5487517`: 135/135.
- En revisión no se excluye ningún error como «de entorno».
- 0 errores de consola o HTTP ≥ 400.
- 0 peticiones a producción (bloqueadas y contadas).
- Limpieza: todas las tablas, auth y storage idénticos a la instantánea previa.

Evidencia: `docs/audits/f7-1-command-center/review/ui-e2e.{txt,json}`.

### D.4 Paquete servido: D9, D10 y barrido antes/después

Candidata servida con `f71-served-candidate.mjs` (salida de `cloudflare-build --target review`; `version.json` con el commit
exacto y árbol limpio; compuertas apagadas; 0 peticiones a producción):
- **D10** (`register-contrast-browser`): PASS. 52 textos secundarios del registro (atleta y coach, ES/EN, 390 y 1280 px), mínimo
  8,79:1, ninguno bajo 4,5:1.
- **D9** (`admin-labels-browser`): 17 PASS, 0 FAIL. Etiquetas en lugar de códigos en ES/EN; filtros con valores canónicos.
- **Barrido** (`ui-sweep-browser`, 36 pantallas: coach Élite ES, atleta Élite EN, atleta Evolución ES y Super Admin; escritorio
  y móvil), misma herramienta y mismo método sobre la base `981e8e8` y sobre la candidata (dos corridas):

| | Base 981e8e8 | Candidata (1.ª) | Candidata (2.ª) |
|---|---|---|---|
| Peticiones a Supabase (suma) | 587 | 582 | 580 |
| Lecturas repetidas (suma por pantalla) | 49 | 48 | 45 |
| Contraste < 4,5:1 | 0 / 1 695 | 0 / 1 724 | 0 |
| Foco sin indicador | 0 / 406 | 0 / 408 | 0 |
| Sin nombre accesible · desbordamiento · errores de consola | 0 · 0 · 0 | 0 · 0 · 0 | 0 · 0 · 0 |
| DCL medio · red en calma media | 63 ms · 1 916 ms | 62 ms · 2 135 ms | 61 ms · 1 981 ms |

Las lecturas repetidas son previas a F7.1 y de las mismas familias en las tres corridas: tema por foco o visibilidad,
notificaciones, chat y rutas del atleta. Su reparto por pantalla varía según el momento. La «red en calma» depende de la
latencia de Supabase alojado (la 1.ª corrida de la candidata fue la más lenta y la 2.ª quedó a +65 ms de la base). Los 3
«códigos» del Super Admin son los nombres de las cuentas QA sintéticas («QA coach-ELITE …»), iguales en la base.

### D.5 Escala 105 y 149 atletas, antes/después (Docker, `tools/review/f71-scale-requests.mjs`, 18/18)

Base `981e8e8` extraída con `git archive` y candidata (árbol `src/` de `e0d7eb0`), compiladas igual contra el laboratorio y
servidas a la vez. Coach Élite sintético con 105 y luego 149 atletas con plaza, cada uno con una tarjeta abierta (páginas de 25).
Tres recorridos por variante (Chrome 158, movimiento reducido); 20 muestras HTTP tras 3 de calentamiento. Limpieza: base idéntica
a la instantánea inicial.

**Peticiones a Supabase por fase** (iguales con 105 y 149):

| Fase | Base | Candidata | Nota |
|---|---|---|---|
| Carga de `/coach` tras iniciar sesión | 16 | 17 | +1: `genesis_coach_athlete_capacity` (plazas del servidor, §1) |
| Abrir «Hoy» | 2 | 2 | |
| Buscar un atleta en «Hoy» (servidor) | 1 | 1 | |
| Buscar con la paleta | — | **0** | 5 resultados para «nunez» (sin acentos), 62–105 ms |
| Cambiar de vista (Mi Tribu → Seguimiento → Hoy) | 2 | 2 | |
| Lista → tablero | — | **0** | Declara página incompleta: 25 de 105 / 25 de 149 |
| Recarga con sesión | 13 | 16 | La candidata vuelve a «Hoy» (vista en la URL): +lectura de «Hoy», +métrica `TRIAGE_VIEW` de F6, +plazas |

**D11:** 0 lecturas duplicadas en recarga, «Hoy», búsqueda, cambio de vista y tablero, en la base y en la candidata. Al iniciar
sesión desde el formulario hay 2 duplicadas en **ambas** (idénticas): el rol, que leen `Login.jsx` para enrutar y ThemeContext,
y la preferencia de idioma (`SIGNED_IN` llega antes de que termine la primera lectura). Son previas a F7.1 y F7.1 no las aumenta.

**D13 por HTTP directo** («Hoy» `READ`, JWT de sesión real):

| Atletas | Media | p50 | p95 | Máximo | Errores | Tiempos agotados |
|---|---|---|---|---|---|---|
| 105 | 112,6 ms | 107 ms | 144,9 ms | 156,1 ms | 0 | 0 |
| 149 | 131,6 ms | 130,5 ms | 154,6 ms | 157,7 ms | 0 | 0 |

**Tiempo de interfaz, aparte del servidor** (de la respuesta de «Hoy» a las tarjetas pintadas, media de 3):

| Atletas | Base | Candidata | Clic → tarjetas, base → candidata |
|---|---|---|---|
| 105 | 77 ms (máx. 98) | 57,7 ms (máx. 68) | 269 → 243 ms |
| 149 | 57,7 ms (máx. 62) | 46 ms (máx. 51) | 207 → 209 ms |

### D.6 Tamaño de la compilación (misma forma de medir: `vite build` de cada árbol con las mismas variables)

| | Base 981e8e8 | Candidata | Diferencia |
|---|---|---|---|
| Total | 3 095 455 B | 3 141 779 B | +1,50 % |
| JS inicial (`index.html`) | 730 360 B | 732 462 B | +0,29 % |
| JS inicial gzip | 225 488 B | 226 425 B | +0,42 % |
| CSS | 87 013 B | 100 671 B | +15,7 % (movimiento, marco y equivalentes del tema claro) |

### D.7 Movimiento y tiempos observados (revisión, Chrome)

- **Movimiento activo** (CE3.MV, marca crimson, escritorio): 20 eventos, todos de `transform`/`opacity` (o color en foco y
  activo), con duraciones de 120, 180 y 260 ms.
  - Píldora de navegación 260 ms, píldora del conmutador lista/tablero 180 ms.
  - Entrada de paneles 260 ms, entrada de tarjetas del tablero 180 ms y del diálogo 180 ms.
  - 0 propiedades de geometría animadas, 0 fuera de rango y fondo del diálogo sin animar.
- **Saltos de diseño.** CLS 0,0000 sin interacción; 0,0031 incluyendo los desplazamientos tras clics, que el navegador excluye
  de CLS. En la corrida intermedia de revisión fue 0,0014.
- **Movimiento reducido** (RM): 0 animaciones o transiciones propias; vistas, tablero, paleta, foco y avisos funcionan igual.
- **Tiempos.** Apertura de la paleta (clic → campo con foco): 55 ms en revisión y 60 ms en Docker (94 y 62 ms en corridas
  anteriores). Búsqueda en la paleta con 105 y 149 atletas: 62–105 ms, sin peticiones (D.5).

### D.8 Regresiones acumuladas (revisión, en serie)

Todas las corridas son contra `genesis-f5-review` y con el árbol `src/` `57c1eba`. Cada arnés compila esta rama con las
compuertas ausentes y la sirve en local; ninguno corre en paralelo con otro.

| Arnés | Cubre | Resultado |
|---|---|---|
| `f5-hosted-e2e` | Trainer Pro auditado, Entreno, Historial, tarjetas F5 de «Hoy» (paquete con V2 encendida solo en esa prueba y paquete sin compuerta) | **40/40** |
| `f4-hosted-e2e` | «Hoy» del coach, recordatorios, chat (Realtime) | **23/23** |
| `f3-hosted-e2e` | Disciplina «Hoy» (Storage, plan semanal) | **24/24** |
| `f2-hosted-e2e` | Encuesta → propuesta → aprobación de Nutrición | **41/41** |
| `f1-hosted-e2e` | Alta y fotos (Edge `genesis-athlete-boundary`) | **32/32** (la 1.ª pasada no arrancó: faltaban las fotos locales de prueba en esta copia; se copiaron sin cambios) |
| `onboarding-hosted-e2e` | Alta (F0 y fotos opcionales) | **27/27** |
| `f6-ui-browser --target review` | Women's «Mi ruta», evidencia, ZIP, correo, métricas | **167/167**. Las dos primeras pasadas dieron 166/167 (C1.M0); ver la nota |
| `d13-triage-latency` | Latencia de «Hoy», recordatorios y Disciplina por HTTP (no usa el paquete) | **L.0–L.2, L.4, L.5 correctas; L.3 y L.6 fallan.** Ver la nota |

**Nota sobre F6 C1.M0.** El arnés leía el estado de la evidencia en cuanto aparecía el tercer elemento, antes de que llegara su
lectura; el valor era `UNKNOWN` mientras cargaba. Para separar regresión de arnés se ejecutó el mismo arnés, idéntico en la base,
contra el paquete de la **base 981e8e8**, con revisión en el mismo estado. **Falló igual** (166/167, C1.M0 `UNKNOWN`×3). No es
una regresión de F7.1. Se corrigió el arnés para esperar a que ningún estado siga en `UNKNOWN` (commit F7.1.4b), sin cambiar lo
que comprueba, y la candidata dio 167/167.

**Nota sobre D13 (hallazgo de servidor, ajeno a F7.1).** Con 8 lecturas simultáneas del mismo coach (L.3), revisión cancela
llamadas por `statement_timeout` (8 s para `authenticated`): 22/80 y 9/80 en dos corridas, con medianas de 6,3 s y 3,3 s. El 4
de diciembre, tras la corrección D13, fueron 0/80 con mediana de 208 ms. Las lecturas en serie siguen bien (L.1, mediana de
100 ms). Todo el servidor responde más lento que entonces (pg_stat_statements de la corrida):

| Función | Media el 4 dic | Media ahora |
|---|---|---|
| Bandeja | 44 ms | 652–754 ms (incluye las simultáneas) |
| Recordatorios | 5,4 ms | 26–27 ms |
| Disciplina | 6,4 ms | 29–33 ms |

Diagnóstico de solo lectura en revisión:
- base de datos de 86 MB, sin tuplas muertas relevantes;
- llamada a la bandeja por PostgREST: media de 337 ms, desviación de 1 000 ms, máximo de 7,96 s y unos 339 bloques por
  llamada. Patrón de espera bajo concurrencia, no de consulta cara;
- `genesis_coach_triage` no se redefine desde F4 y la migración D13 (F5 y F6 no la tocan).

F7.1 no puede causarlo:
- no cambia SQL;
- esta prueba no usa el paquete;
- la interfaz no añade lecturas de «Hoy» (D.5).

Queda como pendiente de servidor para otro encargo, a decidir antes de publicar (sección E).

## E. Límites reales de cobertura

- **Candidata servida en local, no en el Worker.** La interfaz se probó con servicios reales de revisión (Auth, RPC, RLS,
  Realtime, Storage) pero servida desde `127.0.0.1`. Las cabeceras y la alternativa SPA del Worker no se ejercitaron; no cambian
  en F7.1. Para verla en el Worker de revisión hace falta desplegarla, y eso requiere autorización.
- **Paleta del Super Admin:** cubre lo que el panel ya carga (coaches y atletas sin paginar). Si el número de filas superara el
  máximo de PostgREST (1 000 por defecto), la paleta solo cubriría lo cargado, como el propio panel; la cobertura visible lo dice.
- **Paleta del coach:** roster completo (hasta 149), sin buscar dentro de tarjetas ni mensajes.
- **Tablero:** representa las tarjetas abiertas de la página cargada de «Hoy» (25 por página) y el roster completo. Con
  más tarjetas, lo declara y «Activo» nunca se interpreta como «al día».
- **Escala solo en Docker**, como pide el encargo (entorno aislado). En revisión se midió la latencia con D13 (D.8).
- **D13 en revisión (servidor, fuera de F7.1).** L.3 (8 lecturas simultáneas del mismo coach) da cancelaciones por
  `statement_timeout`: 22/80 y 9/80. Las lecturas en serie, las decisiones, los recordatorios y Disciplina pasan.
  - No lo causa la interfaz: no hay cambios de SQL, la prueba no usa el paquete y F7.1 no añade lecturas de «Hoy».
  - No se diagnosticó a fondo: cambiar o perfilar el servidor queda fuera de este encargo.
  - Antes de publicar, conviene medir lo mismo en Docker `genesis-f6` (mismo catálogo) para separar código e instancia, revisar
    el tamaño de cómputo de revisión y comparar con producción solo por el procedimiento autorizado.
- **Movimiento activo** medido en un recorrido (Chrome, escritorio, marca crimson). Las pruebas deterministas usan movimiento
  reducido.
- **Lecturas repetidas previas** (D.4 y D.5): no se corrigieron porque F7.1 no las causa ni las aumenta, y tocarlas excede el
  alcance de interfaz acordado.
- **Laboratorio:** Realtime puede no estar servido y el reloj del contenedor puede adelantarse (PGRST303 «JWT issued at
  future»). Ambos se clasifican como entorno solo en Docker; en revisión cuentan como error.

## F. Incidentes y decisiones

1. **Paleta de Ignición con Nutrición.** La primera versión ofrecía Nutrición a todos los planes. Se filtró con
   `canCoachManageNutrition` y lo cubren las unitarias y el E2E CI.K.
2. **Contraste del tema claro.** En el navegador se midieron 4,26:1 en la pista de la paleta y textos del Super Admin «light»
   bajo 4,5:1. Se corrigieron con la tarjeta teñida al 16 % y equivalentes claros (C.6).
3. **Localización.** `verify-interface-localization` detectó el literal «Ctrl K» y se movió al texto traducible.
4. **Herramientas de escala.**
   - El `tar` de Git para Windows interpreta «C:» como un host remoto: se usa una ruta relativa.
   - `queryLocal` ya separa columnas por `|`.
   - Vite impide dos `vite preview` del mismo proyecto: se usa `--bypass-lock`, con directorios distintos.
   - La recarga de la candidata vuelve a «Hoy» porque la vista está en la URL: se espera la tarjeta, no las plazas.
5. **Arneses de paquete servido** solo aceptaban el Worker de revisión. Se añadió `GENESIS_APP_LOOPBACK=1`, que admite
   `http://127.0.0.1|localhost` con puerto y mantiene todas las comprobaciones de la candidata, en lugar de desplegar.
6. **Error accesible.** Se añadió CE3.E (corte de red inyectado una vez) para cubrir de forma explícita «ante un error, conserva
   la acción y muestra su mensaje accesible».
7. **F6 C1.M0 en revisión.** Dio 166/167 dos veces. El A/B con el paquete de la base `981e8e8`, con el mismo arnés en la misma
   revisión, falló igual: era una espera insuficiente del arnés y no una regresión. Se corrigió en F7.1.4b y la candidata dio
   167/167.
8. **F1 sin fotos de prueba.** Las fotos locales (`.lab/f1/pd-photos`, fuera de Git) no existían en esta copia. Se copiaron, sin
   modificar el origen, de otra copia de trabajo con el mismo sha256 (`genesis-f5` y `genesis-f1`). F1 dio 32/32.
9. **D13 L.3 en revisión.** Hallazgo de servidor, ajeno a la interfaz (D.8 y E). Se repitió una vez (22 → 9 cancelaciones) y se
   hizo un diagnóstico de solo lectura; no se cambió nada en revisión.

## G. Reversión de la interfaz

F7.1 no cambia datos, contratos, banderas ni almacenamiento del navegador. Solo añade parámetros de URL (`?view=`, `?layout=`,
`?tab=`, `?con=`) que la interfaz anterior ignora. Revertir no requiere tocar la base de datos.

1. **Antes de integrar:** no integrar la rama; `develop` sigue en `981e8e8`.
2. **Tras integrar en `develop` o `main`:**
   1. `git revert e0d7eb0` en una rama nueva. Ese commit es el único que toca `src/` y `tests/unit/`. Los commits de
      `tools/review/` y `docs/` pueden quedarse.
   2. `npm run verify`.
   3. PR y publicación por el procedimiento habitual.
3. **Si ya estuviera publicada:** volver a servir la versión anterior del Worker (reversión de versión en Cloudflare) o
   publicar el revert. Los enlaces con los parámetros nuevos abren la vista por defecto de la interfaz anterior.

## H. Commits locales (sin push)

| Commit | Qué |
|---|---|
| `9e76f58` F7.1.0 | Inventario de interfaz sobre `981e8e8` |
| `e0d7eb0` F7.1.1 | Interfaz y unitarias (el único commit que toca `src/`) |
| `5487517` F7.1.2 | Arneses E2E y de escala |
| `a966284` F7.1.3 | Candidata de revisión servida en local (`f71-served-candidate`, opción `GENESIS_APP_LOOPBACK`) |
| `be3aa59` F7.1.3b · `5fd396c` F7.1.3c | Línea base servida para el barrido antes/después |
| `c082bc7` F7.1.4 | E2E: error de red accesible (CE3.E) |
| `85810ee` F7.1.4b | Arnés F6: espera de los estados de la evidencia (C1.M0) |
| `f46e613` F7.1.5 | Informe, checkpoint, mapa y evidencia saneada |
| `3705fa8` F7.1-CE3D.1 | Corrección posterior del arnés (sección J), rama `fix/f7-1-ce3d-aplazar` |
| F7.1-CE3D.2 (el commit que añade la sección J) | Sección J, checkpoint, referencia desde F7.2 y evidencia saneada |

Sin push ni upstream; `develop`, `main`, etiquetas y stashes sin cambios por la corrección de la sección J.

## I. Fuera del encargo y siguientes pasos

- Integración en `develop`, push, PR y publicación: otro encargo.
- Desplegar la candidata en el Worker de revisión, para verla en su dominio: requiere autorización.
- F7.2 y cualquier encargo posterior se deciden por separado.

## J. Corrección posterior: CE3.D («Aplazar» desde el Tablero de flujo), 8 dic 2026

Encargo de Diego del 8 dic 2026: investigar y corregir el fallo intermitente de CE3.D visto en la aceptación alojada de F7.2.

- **Rama:** `fix/f7-1-ce3d-aplazar`, creada desde `f7-2-closed` = `develop` = `bbc5a6f`, en la copia
  `C:\Users\diego\genesis-f7-2`. Sin upstream.
- **Alcance:** sin cambios en `src/`, SQL, contratos ni datos persistentes. Revisión solo recibió datos QA de cada corrida, que
  se borraron.
- **Evidencia saneada:** `docs/audits/f7-1-command-center/ce3d-aplazar/`.

**Veredicto: corregido en el arnés.** La operación respondió bien y una sola vez. La prueba leyó el tablero antes de que
volviera la relectura de «Hoy».

### J.1 Qué falló

- **Aceptación alojada de F7.2 (7 dic).** Se ejecutó el E2E de F7.1 contra revisión con la candidata de F7.2:
  - corrida 1: 138/139. CE3.D falló con «envíos 1 · tono ok · ar SURVEY_DRAFT»;
  - corrida 2: 139/139.
- **Evidencia original, sin cambios:** `docs/audits/f7-2-commercial-analytics/review/f71-regression-run1-ce3d-intermitente.txt`
  y `f71-regression-run2.{txt,json}`.
- **Arnés anterior:** doble clic en «1 day» → espera del aviso → `sleep(1200)` → recuento de envíos y lectura del tablero.

### J.2 Recorrido real en la interfaz (código sin cambios)

`CoachTriagePanel.decide` sigue estos pasos:
1. Envía la decisión (`genesis_coach_triage`, SNOOZE) con las acciones de la tarjeta bloqueadas.
2. Al llegar la respuesta, muestra el aviso: éxito o advertencia, según `ok`.
3. Ejecuta `await load()`, que relee «Hoy» (READ).
4. `setCards` se aplica en el mismo render que el estado `ready`, y el tablero se recalcula.

El tablero solo cambia cuando vuelve la relectura. Mientras tanto, «Actualizar» está deshabilitado y la tarjeta sigue
bloqueada. Si la acción falla, se muestra el aviso de error y no hay relectura.

### J.3 Diagnóstico de la corrida 1

Fuente: registros de la pasarela del proyecto de revisión, en solo lectura
(`ce3d-aplazar/review-api-logs-run1-run2.txt`, sin IP ni identificadores).

| | Corrida 1 (falló) | Corrida 2 (pasó) |
|---|---|---|
| Aplazamientos que llegaron al servidor | 1 (HTTP 200, 729 ms) | 1 (HTTP 200, 615 ms) |
| Relectura pedida tras la respuesta | 51 ms después | 40 ms después |
| Relectura en el servidor | **2 825 ms** | 591 ms |

- **Cronología de la corrida 1.** El arnés leyó el tablero unos 1,2 s después del aviso, y la relectura volvió unos 1,7 s más
  tarde. Lo que leyó («ar SURVEY_DRAFT») era todavía la lectura anterior, como corresponde al recorrido de J.2.
- **Conclusión.** No hay defecto de F7.1 que corregir:
  - la operación se envió una vez y respondió 200;
  - el aviso de éxito llegó después de la respuesta;
  - la interfaz aplica la relectura en cuanto vuelve, como acreditan D3 y CE4.L2.
- **No acreditado:**
  - por qué el servidor de revisión tardó 2,3–2,8 s en las dos lecturas de «Hoy» de CE3 en esa corrida (las demás lecturas
    de las dos corridas tardaron 86–591 ms);
  - la persistencia de aquel aplazamiento concreto, porque los datos QA se borraron al terminar. El arnés corregido la
    comprueba en cada corrida.

### J.4 Cambio exacto (`3705fa8`, solo `tools/review/f71-command-center-browser.mjs`)

- **CE3.D pasa a D1–D4, sin espera fija.** El arnés sigue esta cadena de eventos:
  1. llega la respuesta de la acción;
  2. llega la relectura que la interfaz pide después de esa respuesta;
  3. la interfaz la aplica («Actualizar» vuelve a estar habilitado);
  4. se lee el tablero;
  5. se recarga la página.

  Comprobaciones:
  - **D1:** una sola petición pese al doble clic, dirigida a la tarjeta. Clave y atleta coinciden con los que devuelve el
    servidor, y el plazo es 1 día.
  - **D2:** HTTP 200, `ok`, `APPLIED`, estado `SNOOZED` de esa tarjeta, vuelta en unas 24 h y aviso de éxito.
  - **D3:** la relectura ya no trae la tarjeta, y el tablero la aplica: el atleta pasa a «Activo».
  - **D4:** tras recargar, el atleta sigue en «Activo». La lectura `SNOOZED` del servidor devuelve la tarjeta, y
    `private.triage_decisions` guarda una única decisión `SNOOZED` con el mismo vencimiento que la respuesta.
- **CE3.W1** (Women's revocado) usa la misma cadena. Se retira su espera fija de 1 s, que tenía el mismo patrón.
- **CE4, nuevo.** Pruebas controladas sobre la tarjeta de objetivo ambiguo de otro atleta, que sigue en «Atención» por su
  chat:
  - **S5:** un error 500 inyectado, que no llega a la base. Muestra aviso de error y nunca de éxito; la tarjeta y sus
    acciones quedan intactas; no hay relectura ni decisión guardada.
  - **S4:** un rechazo real del servidor. La prueba solo cambia los días a 2 en el cuerpo, y la base responde
    `GENESIS_TRIAGE_SNOOZE_INVALID` (HTTP 400). Muestra el aviso con su texto. Tras recargar, la tarjeta sigue abierta y no
    hay decisión.
  - **L1:** la prueba retiene la respuesta del aplazamiento. Mientras tanto no hay aviso, la tarjeta está bloqueada y se
    envió una sola petición.
  - **L2:** la prueba retiene la relectura 2,9 s, lo que tardó en la corrida 1. Con el aviso de éxito ya visible, el tablero
    no cambia y «Actualizar» está ocupado. Al llegar la relectura, la tarjeta desaparece. Aviso→tablero 2,9 s: una lectura
    fija a 1,2 s habría visto el tablero anterior, que es el fallo de la corrida 1 reproducido a voluntad.
  - **L3:** una sola petición. Tras recargar, la tarjeta no vuelve y el servidor la guarda aplazada.
- **CE3.HA y CE4.HA:** Mi Tribu, «Hoy», el tablero y la paleta hacen 0 llamadas a la analítica comercial de F7.2, ni a su
  RPC ni al fragmento del panel.
- **`--only snooze`:** ejecuta solo CE3 y CE4, con su preparación y su limpieza, para las corridas consecutivas.
- **Sin reintentos ni tiempos ampliados.** Las esperas son eventos concretos. El límite de fallo sigue siendo el tiempo por
  defecto del arnés (45 s).
- **Recuento:** la regresión completa pasa de 139 a 150 comprobaciones:
  - CE3.D se convierte en D1–D4 (+3);
  - se añade CE3.HA (+1);
  - se añade CE4 con S5, S4, L1–L3, HA y X (+7).

### J.5 Pruebas (candidata `3705fa8`, en serie, nunca en paralelo)

| Prueba | Resultado | Evidencia (`ce3d-aplazar/`) |
|---|---|---|
| Docker `genesis-f7`: 10 corridas consecutivas con `--only snooze` | 9 de 31/31. La corrida 1 no llegó a CE3 (ver nota debajo) | `docker/summary.txt`, `docker/runs.json`, `docker/run-*.txt`, `docker-run1-login.txt` |
| Revisión: 5 corridas consecutivas con `--only snooze` | 5 de 31/31 | `review/summary.txt`, `review/runs.json`, `review/run-*.txt` |
| Regresión completa de F7.1 en Docker | 149/150. Solo falla AL.X: la función Edge no se sirve en el espejo, como antes | `docker/full-regression.{txt,json}` |
| Regresión completa de F7.1 en revisión | 150/150 | `review/full-regression.{txt,json}` |
| Relectura tras «Aplazar» (D3) | Docker: 45–473 ms con `--only` y 24 ms en la regresión completa. Revisión: 144–182 ms con `--only` y 768 ms en la regresión completa | `*/summary.txt`, `*/full-regression.json` |
| Respuesta lenta y errores (CE4.S5, S4, L1–L3) | Correctas en todas las corridas que llegaron a CE4. En L2, aviso→tablero de 2,905–2,927 s | `*/runs.json`, `*/full-regression.json` |
| «Hoy» sin analítica de F7.2 (CE3.HA, CE4.HA) | 0 llamadas a la RPC y 0 al fragmento en todas las corridas que llegaron a CE3 | `*/run-*.txt` |
| Limpieza | Idéntica en todas las corridas | `review/final-state.txt` |
| `npm run verify` / `git diff --check` | Unitarias 230/230 / limpio | — |

**Nota sobre la corrida 1 de Docker.** Falló al iniciar la sesión del coach, antes de cualquier paso de «Aplazar»:
- la segunda lectura del rol, 70 ms después del token, recibió un 401 de 79 bytes, el tamaño exacto del rechazo PGRST303
  («JWT issued at future»), el artefacto de reloj del laboratorio ya visto en D.2;
- la interfaz se quedó en el acceso y el arnés agotó sus 60 s.

Es un fallo de entorno del laboratorio: no ocurre en revisión, donde ningún error se clasifica como entorno.

**Estado de revisión al terminar** (solo lectura):
- huella f72, historial 105 y 0 cuentas QA;
- las 68 tablas previas y el cron, idénticos a la instantánea tomada antes de instalar F7.2.

### J.6 Lo que queda

- CE3.D no deja nada pendiente.
- **No acreditado:** la causa de la latencia puntual del servidor de revisión (2,3–2,8 s) en la corrida 1. La interfaz y el
  arnés ya no dependen de ella.
- **Sin tocar:** las demás esperas fijas del arnés (capturas, auditorías visuales, muestreo del movimiento y chat). No leen
  decisiones del tablero.
- **Fuera de este encargo:**
  - integrar la rama en `develop`;
  - push o PR;
  - Worker;
  - F7.3.
