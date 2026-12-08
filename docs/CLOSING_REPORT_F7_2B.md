# Reporte de cierre · F7.2b de diciembre: Sesión, salida e Instagram de marca

> **Numeración.** «F7.2b de diciembre» pertenece al lote de diciembre (después de F7.1 Command Center y F7.2 Analítica
> comercial). La F7 histórica del mapa (Women's Performance, F7.1–F7.4) conserva su numeración; su avance está en F6.
> F7.3, F7.4 y F8 del lote se encargan por separado.

Fecha: 8 de diciembre de 2026. Rama `feat/fase-7-2b-session-brand` en `C:\Users\diego\genesis-f7-2b`.

## Estado: CERRADA EN REVISIÓN · ACEPTADA POR DIEGO (8 dic 2026, candidata `6e8a7c1`) · sin push ni publicar

- **Candidata aceptada:** `6e8a7c1` (F7.2b.4). Corrige el recorte del @usuario en la tarjeta de marca del atleta en móvil,
  hallado al preparar la revisión visual (K.2). Respecto a `da99956` (árbol `src/` de `10cacb4`), en `src/` solo cambian la
  tarjeta de marca (`GenesisAppShell.jsx`) y su CSS (`index.css`); además, la unitaria de Instagram y el arnés.
- **Alcance:** interfaz, pruebas y documentación. Sin migraciones SQL, RLS, Edge Functions ni dependencias nuevas
  (`git diff --name-only 9d29feb..6e8a7c1 -- supabase scripts package.json package-lock.json` vacío).
- **Docker `genesis-f7`:** E2E de F7.2b completo **101/101** sobre `da99956` (F.2) y **102/102** sobre `6e8a7c1` (K.3).
- **Revisión `tmavvpogmyhecocmhrtz`** desde localhost: **101/101** sobre `da99956` (F.3) y **102/102** sobre `6e8a7c1` (K.3);
  regresiones acumuladas en verde (F.4) y revisión intacta al terminar.
- **Revisión visual de Diego: aceptada** el 8 de diciembre de 2026 sobre `6e8a7c1`, servida en `127.0.0.1:5297` contra revisión
  con cuentas QA temporales, ya borradas (K).
- **Integración local:** este commit (F7.2b.5, solo documentación y evidencia) es el cierre aceptado. `develop` avanza hasta él
  por fast-forward en `C:\Users\diego\genesis-f1`, y la etiqueta anotada `f7-2b-closed` se crea sobre él solo si verify y
  `git diff --check` del rango pasan (L).
- **Fuera de este encargo:** push, despliegue, Workers, producción y F7.3. Producción no se consultó.

## Criterios del encargo

| Criterio | Resultado | Sección |
|---|---|---|
| §0 Base `develop` con `9d29feb`; `f7-2-closed` conserva `bbc5a6f` | Cumplido: rama desde `9d29feb`; la etiqueta anotada sigue en `bbc5a6f` | A |
| §0 Continuidad, mapa (lote de diciembre), numeración histórica y Women's Performance intactas | Cumplido (`a07a595` y el commit de cierre) | A |
| §0 Banderas, plazas 5/15/149 y carga perezosa de la analítica sin cambios | Cumplido; «Hoy» 0 llamadas y 0 fragmentos de la analítica | A, F |
| §1 Reproducir el doble aviso con un coach y trazar Login → App → límite de rutas → ThemeContext | Cumplido: 5 indicadores seguidos en la base | B.1 |
| §1 Un solo indicador visible durante la entrada; errores y acceso restringido intactos | Cumplido: 1 instancia por rol | B.2, F |
| §1 Lecturas deduplicadas; reconfirmación, renovación, cierre, cambio de cuenta y nuevo inicio distinguidos; respuestas tardías ignoradas | Cumplido | B.3, F |
| §1 Recuperación de contraseña, altas y retorno desde enlaces de autenticación | Conservados (Login sin cambio de flujo; E2E de alta en revisión) | B.3, F.4 |
| §1 Medir perfil, tema y plazas antes/después | Cumplido | B.4 |
| §2 Política común: Super Admin 20 min; Coach y Atleta 30 min salvo «Mantener conectado» | Cumplido | C |
| §2 Aviso accesible 60 s antes; «Seguir conectado» y «Cerrar sesión ahora» | Cumplido | C, F |
| §2 Vencimiento desde la última actividad humana; reanudar comprueba sin reiniciar; token y peticiones no reinician | Cumplido | C, F |
| §2 Pestañas: BroadcastChannel + storage, frecuencia limitada, sin tokens ni datos personales, sin afectar a otra sesión | Cumplido | C.3 |
| §2 Reloj y umbrales inyectados solo en pruebas; salida gestionada por la app documentada | Cumplido | C.4 |
| §3 Salida visible y accesible en los tres roles (escritorio y móvil); acciones duplicadas consolidadas | Cumplido | D.4 |
| §3 Una operación segura ante doble clic y pestañas; SDK verificado; alcance de la sesión actual | Cumplido | D.1, D.2 |
| §3 Bloqueo, limpieza, Login; Atrás, recarga y respuestas tardías sin datos privados; error remoto con reintento | Cumplido | D.3, F |
| §4 `instagram_handle` y guarda de F6 reutilizados; marca ya cargada; Instagram global de Super Admin separado | Cumplido | E.1 |
| §4 Normalización y validación centralizadas; destino fijo; `_blank` + `noopener noreferrer` | Cumplido | E.2 |
| §4 Ajustes Élite, tarjeta del atleta (sin texto de fondo) y pie de PDF desde la pantalla que ya lo conoce | Cumplido: 4 exportadores | E.3–E.5 |
| §4 Inválido, no Élite, reasignación: se omite; sin marca de otra sesión; el valor guardado no se borra | Cumplido | E.6, F |
| §5 Docker y revisión desde localhost; ES/EN, claro/oscuro, escritorio/móvil, contraste, teclado, movimiento reducido | Cumplido: Docker 101/101 y revisión 101/101 con los mismos controles | F |
| §5 Medir lecturas antes/después; Instagram sin peticiones; «Hoy» sin analítica | Cumplido: entrada, navegación y barrido de 36 pantallas frente a la base | B.4, B.5, F.4 |
| §5 Regresiones, `npm run verify`, `git diff --check`, limpieza QA y diff final | Cumplido: regresiones en verde (AL.X es del espejo Docker; CE3.MV corregido en el arnés de F7.1, G.1); revisión intacta | F, J |

## A. Base y alcance

- **Base:** `develop` = `9d29feb` (incluye la corrección del arnés de «Aplazar», CE3.D de F7.1). `f7-2-closed` es una
  etiqueta anotada que sigue apuntando a `bbc5a6f`. La rama parte de `9d29feb` (comprobado con `git merge-base`).
- **Diff `9d29feb..da99956`:** 45 archivos, +3 707 / −614.
  - `src/`: 38 archivos (6 nuevos en `src/session/`, 3 en `src/components/session/`, `BrandInstagramSettings.jsx`,
    `utils/instagramHandle.js`, `utils/pdfBrandFooter.js`; se retira `utils/authReloadPolicy.js`).
  - `tests/unit/`: 4 (2 suites nuevas, el reloj falso y la prueba D11 reescrita).
  - `tools/review/`: el arnés `f72b-session-brand-browser.mjs`.
  - `docs/`: mapa y continuidad (`a07a595`).
- **F7.2b.3** (`24e2355`) añade este informe, el checkpoint, la evidencia saneada, continuidad y mapa, y dos ajustes de arnés
  (F.6). `git diff da99956..24e2355 -- src` queda vacío.
- **F7.2b.4** (`6e8a7c1`) cambia dos archivos de `src/`: `GenesisAppShell.jsx` (el @usuario va en su propio elemento) e
  `index.css` (recorte con «…» en ese elemento). Además, la unitaria de Instagram y el arnés (I.6L). Ver K.2.
- **F7.2b.5** (este commit) añade el registro de la aceptación visual y su evidencia (K).
- **Sin cambios:** `supabase/`, `scripts/`, `package.json`, `package-lock.json`, banderas de compilación, plazas del servidor
  (5/15/149, `genesis_coach_athlete_capacity` sin tocar) y la carga perezosa de «Embudos y cohortes».
- **Copias y datos conservados:** `main`, producción, Workers, las demás copias de trabajo y los 2 stashes. Las 3 fotos de
  prueba públicas de F1 se copiaron (sin modificar el origen) desde la `.lab` de `genesis-f7-1` a la de esta copia, como en F7.1.

## B. Bloque 1 · Un solo indicador y lecturas de sesión deduplicadas

### B.1 Causa del doble cargador (reproducida en la base `9d29feb`, Docker, coach Élite)

Desde el envío del formulario hasta la primera pantalla operativa se sucedían **cinco indicadores distintos**. Nunca dos a la
vez, pero con forma, posición y texto diferentes en unos 0,6 s:

| # | Origen | Qué se veía | Coach (ms) | Atleta (ms) | Super Admin (ms) |
|---|---|---|---|---|---|
| 1 | `Login.jsx` | Giro en el botón mientras `signInWithPassword` y la lectura propia del rol | 127–191 | 43–92 | 52–117 |
| 2 | `ThemeContext` | Anillo a pantalla completa mientras recargaba la marca tras `SIGNED_IN` | 259–291 | 144–176 | 184–217 |
| 3 | `ProtectedRoute` | Texto «Validando seguridad Genesis...» mientras leía sesión, `users_master` y perfiles | 309–347 | 200–209 | 234–267 |
| 4 | Límite de carga (`Suspense` → `RouteLoading`) | `SecurityScreen` con giro y el mismo texto mientras llegaba el fragmento de la ruta | 360–641 | 228–526 | 285–568 |
| 5 | Panel (`GenesisLoading`) | Anillo mientras el panel cargaba sus datos | 659–691 | 551–609 | 585 |

Además, cada pieza leía por su cuenta: Login (rol), `ProtectedRoute` (sesión, identidad y perfiles), ThemeContext (identidad,
perfil y ajustes) y LocaleContext (preferencia), y las dos últimas releían ante eventos de Auth con la política D11
(`authReloadPolicy`). Resultado medido: **8 lecturas de perfil por entrada** en los tres roles (identidad 3–4 veces).

### B.2 Solución

- **Almacén de sesión único** (`src/session/sessionStore.js`): la única suscripción a `onAuthStateChange` de la app. Cada
  inicio, cambio de cuenta, sesión nueva o salida abre una **generación**; todo lo cargado para otra generación se descarta.
- **Identidad una vez por generación** (`identityLoader.js`): `users_master` y después, en paralelo, los perfiles que
  corresponden al rol (coach y Super Admin: perfil de coach y de atleta; atleta: perfil de atleta), con las mismas fuentes y
  compuertas de antes. La comparten Login, `ProtectedRoute`, el tema y el idioma. El perfil de coach incluye las columnas de
  marca que el tema ya leía, así que la marca propia del coach no necesita otra lectura.
- **Una capa de arranque** (`BootProvider`, `BootTask`, `useBootTask`): Login (`login`), la ruta protegida (`identity`), el
  tema (`theme`), el límite de carga (`route`) y los cargadores de pantalla completa de cada página registran tareas; mientras
  quede alguna se pinta **una sola capa** fija y opaca: «Preparando Genesis OS…» en la entrada, «Cargando…» en cargas
  posteriores y «Cerrando sesión…» en la salida. El texto no cambia a mitad de una transición; el anillo no gira con movimiento
  reducido.
- **Estados terminales intactos:** identidad no encontrada, cuenta pendiente, suspendida o inválida y acceso restringido siguen
  mostrando su `SecurityScreen`, ahora sin giro (no son cargas) y con la salida común.
- **Login** usa la identidad compartida (sin su propia lectura del rol). Si la identidad falla o el rol no tiene pantalla,
  vuelve al formulario con un aviso (antes fallaba en silencio).

### B.3 Eventos de sesión (`sessionEvents.js`)

Una sesión se identifica por usuario + `session_id` del JWT (decodificado en memoria, nunca impreso ni transmitido):

| Evento | Clasificación | Efecto |
|---|---|---|
| `INITIAL_SESSION` al arrancar | inicial / vacía | generación nueva |
| `SIGNED_IN` desde «sin sesión» | inicio | generación nueva |
| `SIGNED_IN` con otro usuario (p. ej., otra pestaña) | cambio de cuenta | generación nueva; la vista anterior se desmonta |
| `SIGNED_IN` del mismo usuario con otro `session_id` | sesión nueva del mismo usuario | generación nueva |
| `SIGNED_IN` de la misma sesión (volver a la pestaña) | reconfirmación | nada se recarga |
| `TOKEN_REFRESHED` | renovación | nada se recarga; el plazo de inactividad no se reinicia |
| `USER_UPDATED` | datos de Auth | nada se recarga |
| `SIGNED_OUT` | salida | generación nueva; limpieza |

- **Respuestas tardías:** identidad, tema e idioma comprueban la generación antes de aplicar una respuesta.
- **Recuperación de contraseña:** `PASSWORD_RECOVERY` se guarda en el almacén y Login muestra el formulario de nueva contraseña
  aunque el evento llegue antes de montar la pantalla.
- **Altas y retorno desde enlaces:** como antes, cualquier `SIGNED_IN` recibido mientras se ve el acceso lleva a la pantalla del
  rol; los anteriores a montar el acceso no cuentan.

### B.4 Medición antes/después (Docker `genesis-f7`, desde el envío hasta la pantalla lista y la red en reposo)

| Rol | Indicadores | Perfil (identidad / coach / atleta) | Tema (ajustes / firma / acceso) | Plazas | Idioma |
|---|---|---|---|---|---|
| Coach Élite | 5 → **1** | 8 (3/3/2) → **5** (1/2/2) | 2 (0/1/1) → 2 (0/1/1) | 1 → 1 | 2 → **1** |
| Atleta Élite | 5 → **1** | 8 (3/2/3) → **5** (1/2/2) | 2 → 2 | 0 → 0 | 2 → **1** |
| Super Admin | 5 → **1** | 8 (4/2/2) → **6** (2/2/2) | 4 (2/1/1) → 4 (2/1/1) | 0 → 0 | 2 → **1** |

- Base: `9d29feb` (árbol limpio). Candidata: `da99956` (árbol limpio), misma herramienta y mismo método.
- Las 2 lecturas de identidad que quedan en Super Admin son la de la sesión y la lista de cuentas de su propio panel.
- **Navegación interna** (Ajustes → volver al panel): 0 lecturas de identidad en ambos.
- **«Hoy»:** 0 llamadas a Embudos y Cohortes y 0 descargas de su fragmento.
- **Instagram:** 0 peticiones añadidas (E.5).
- **Tiempo hasta la pantalla lista:** igual o menor en los tres roles (B.5).

### B.5 Tiempo de entrada (Docker `genesis-f7`, 3 corridas válidas por versión)

Medido en la página desde el envío: el primer fotograma en que la pantalla operativa se ve encima de todo (`readyAt` de la
sonda). Se usó el mismo arnés en las dos versiones; para la base, una copia sin seguimiento en `9d29feb`. El tiempo que se
informaba antes desde Playwright (`readyMs`) incluye sus esperas de sondeo, de hasta unos 500 ms. Con una sola muestra de la
base, ese dato sugería que el coach entraba unos 200 ms más lento; con esta medición no es así.

| Rol | Base `9d29feb`: mediana [corridas] | Candidata `da99956`: mediana [corridas] | Diferencia |
|---|---|---|---|
| Coach Élite | 1 028 ms [986, 1 028, 1 221] | 1 011 ms [719, 1 011, 1 084] | −17 ms |
| Atleta | 811 ms [786, 811, 826] | 712 ms [673, 712, 837] | −99 ms |
| Super Admin | 980 ms [716, 980, 1 053] | 662 ms [659, 662, 674] | −318 ms |

- **Camino crítico** (Resource Timing de cada corrida).
  - Base: auth → identidad (2 lecturas en paralelo) → tema en serie (perfil, firma, acceso) → identidad y perfiles otra vez
    (ruta protegida) → fragmentos de la ruta → datos del panel.
  - Candidata: auth → identidad → perfiles en paralelo → firma y acceso en paralelo → fragmentos de la ruta → datos del panel.
- **Igual en las dos versiones:** unos 260–300 ms entre la llegada de los fragmentos y las primeras lecturas del panel
  (evaluación y primer render del panel). F7.2b no lo cambia.
- **El coach entra primero en cada corrida** (navegador en frío). Su petición de acceso sale a los 264–330 ms del inicio de la
  sonda en 5 de 6 entradas (75 ms en la otra), frente a 42–53 ms en atleta y Super Admin. Por eso su primer indicador llega
  más tarde en las dos versiones (medianas de 274 ms en la base y 312 ms en la candidata).
- **Corridas descartadas,** con su registro en la evidencia:
  - 2 de la base: el 401 PGRST303 de Docker en el primer acceso; la base se quedaba en el formulario sin aviso;
  - 1 de la candidata: la sonda solo muestreó 2 fotogramas, sin indicador ni `readyAt` que medir. Las lecturas y el tiempo
    visto desde Playwright fueron normales.
- **Evidencia:** `docs/audits/f7-2b-session-brand/lab/timing/`. Incluye el JSON de cada corrida, `comparacion-base-candidata.txt`
  (con la cascada de peticiones) y `summary.txt`.

## C. Bloque 2 · Inactividad y «Mantener conectado»

### C.1 Política (`src/session/inactivity.js`)

| Rol | Sin «Mantener conectado» | Con «Mantener conectado» |
|---|---|---|
| Super Admin | 20 min | 20 min (la casilla se ignora) |
| Coach | 30 min | sin salida por inactividad |
| Atleta | 30 min | sin salida por inactividad |

- **Casilla** «Mantener conectado» / «Keep me signed in» en el acceso, **desmarcada por defecto**, con ayuda: «Controla la
  salida por inactividad de Genesis OS en este navegador. Sin marcar, la sesión se cierra tras 30 minutos sin actividad. Las
  cuentas de Super Admin salen siempre tras 20 minutos sin actividad.» Se liga a la sesión que abre ese inicio (no a la cuenta
  ni al navegador para siempre). No cambia la persistencia de la SDK ni promete cerrar al cerrar el navegador.
- **Aviso** 60 s antes: `<dialog>` modal con título y descripción, foco inicial en «Seguir conectado», cuenta atrás, «Cerrar
  sesión ahora» (la misma salida manual) y Escape = «Seguir conectado».

### C.2 Cálculo

- El vencimiento se cuenta desde la **última actividad humana**: `pointerdown`, `pointermove`, `keydown`, `wheel` y
  `touchstart` con `isTrusted`.
- **Volver** a la pestaña, **despertar** el equipo (`visibilitychange`, `focus`, `pageshow`, `online`), la **renovación del
  token** y las **peticiones automáticas** solo comprueban el vencimiento; no lo reinician.
- Mientras el aviso está abierto, solo «Seguir conectado» (o Escape) reinicia el plazo; mover el ratón no. Una actividad
  posterior al vencimiento no revive la sesión.
- Temporizador al próximo hito más una comprobación de respaldo cada 15 s (los temporizadores se frenan en segundo plano).
- Al recargar, la última actividad se recupera del registro de la sesión: recargar no reinicia el plazo.

### C.3 Pestañas (`src/session/sessionChannel.js`)

- `BroadcastChannel('genesis-session-v1')`; si no existe, mensaje efímero en `localStorage` (`genesis.session.message.v1`).
- Mensajes: `activity`, `signout`, `signout-failed`, con versión, tipo, **seudónimo** de la sesión (`scope`, resumen de
  usuario + sesión), hora y un nonce. **Nunca** tokens, credenciales ni datos personales; cada mensaje recibido se valida
  campo a campo.
- Actividad limitada a un mensaje cada 15 s (inicio y cierre de ráfaga).
- Registros ligados al seudónimo: última actividad, «Mantener conectado» de esta sesión y salida pendiente de confirmar. Un
  mensaje o registro de **otra** sesión o cuenta se ignora y los registros ajenos se retiran al abrir una sesión.
- Salida en una pestaña: las demás bloquean su vista, esperan la confirmación (hasta 20 s; si no llega, pantalla de error con
  reintento) y vuelven al acceso con «Tu sesión se cerró desde otra pestaña.».

### C.4 Qué es y qué no es

- Es una **salida gestionada por la app** en este navegador. Una política de caducidad aplicada por el **servidor** (duración
  máxima de sesión o inactividad en Supabase Auth) requeriría su propio encargo.
- El reloj y los umbrales solo se inyectan en las pruebas (`initSessionStore(client, { testing })`); la app no los expone.

## D. Bloque 3 · Salida explícita en los tres roles

### D.1 SDK verificado (`@supabase/auth-js` 2.112.2, `node_modules`)

- `signOut()` usa por defecto `scope: 'global'`: cerraría **todas** las sesiones del usuario, también en otros dispositivos.
- `_signOut` borra la sesión local **aunque el servidor falle** (salvo 401/403/404 o sesión ausente, que trata como
  confirmación): tras un fallo no quedaría credencial para reintentar.
- `stopAutoRefresh()`/`startAutoRefresh()` retiran la escucha de visibilidad de la SDK; por eso no se usan en la salida.

### D.2 Operación única (`src/session/signOutOperation.js`)

1. `auth.admin.signOut(jwt, 'local')`: revoca **solo la sesión actual** en el servidor (`POST /logout?scope=local`, la misma
   llamada que hace la SDK) y conserva la sesión local si falla.
2. Confirmada la revocación (o si la sesión ya no existía), `auth.signOut({ scope: 'local' })` retira la sesión local y avisa
   a la SDK de las demás pestañas. Esta segunda llamada recibe **403 `session_not_found`** (esperado; la SDK lo ignora).

Una sola promesa en vuelo: el doble clic, dos botones o la llamada desde otra pestaña no lanzan dos salidas. Las sesiones de
otros dispositivos se conservan.

### D.3 Bloqueo, limpieza y Login

- Al pedir la salida (o al vencer), `SessionGate` **desmonta la vista protegida** y queda solo la capa «Cerrando sesión…».
- Confirmada la salida: generación nueva. Los datos privados en memoria, la selección de atleta, la paleta y los estados de
  cada pantalla viven en componentes bajo `<Fragment key={generación}>` y se desmontan; las suscripciones de Realtime se
  retiran (`removeAllChannels`). La ruta protegida redirige a Login con `replace`.
- **Atrás, recarga y respuestas tardías** no restauran datos privados (O.*.B, O.L).
- **Error remoto:** la vista sigue bloqueada con «No pudimos confirmar el cierre de sesión», el detalle del error y «Reintentar
  cierre de sesión». No se muestra un cierre correcto hasta la confirmación. Si se recarga durante una salida pendiente, la
  vista sigue bloqueada y la salida se reintenta.
- **Aviso en Login** tras la salida: manual, inactividad, otra pestaña o sesión terminada (ES/EN).

### D.4 Dónde está la salida

| Rol | Dónde | Cambio |
|---|---|---|
| Coach | Barra del Command Center (escritorio y móvil) | `SignOutButton` (icono con nombre accesible, 44 px) |
| Super Admin | Barra del Command Center (escritorio y móvil) | `SignOutButton` |
| Atleta | Barra del portal (escritorio y móvil) y alta inicial | `SignOutButton`; el alta conserva su texto visible |
| Estados terminales | `SecurityScreen` | `SignOutButton` con texto |

Las salidas propias de cada pantalla (`handleLogout`, `supabase.auth.signOut()` + `window.location`) se sustituyeron por la
operación común; ninguna pantalla ni contexto llama ya a `auth.signOut(` (prueba unitaria).

## E. Bloque 4 · Instagram en «Acceso de tu marca · Élite» y PDF

### E.1 Contrato vigente reutilizado

- **Dato:** `coaches_profile.instagram_handle` (texto, opcional). Se guarda normalizado, sin `@`.
- **Lectura:** la marca que el tema ya cargaba (`BRAND_COLUMNS` del coach propio o del coach asignado al atleta). Sin
  lecturas nuevas.
- **Escritura:** `update` del propio perfil del coach. La guarda de F6 `private.genesis_guard_coach_white_label()`
  (migración `20261206030000`) rechaza el cambio con `GENESIS_WHITE_LABEL_ELITE_REQUIRED` si el plan no es Élite.
- **Separado:** el Instagram global de Super Admin (`super_admin_settings.instagram_handle`) sigue siendo el texto de fondo de
  las marcas no Élite, sin cambios. El acceso personalizado de F6 (destino Instagram de `genesis_coach_shortcut`, guardado en
  `private.coach_platform_signature.shortcut_handle`) es otro dato y no cambia.

### E.2 Normalización y validación (`src/utils/instagramHandle.js`)

- Acepta espacios laterales y **una** `@` inicial; vacío devuelve `null`.
- Válido: 1–30 caracteres ASCII `[a-zA-Z0-9._]`, sin puntos consecutivos ni en los extremos.
- Rechaza URLs, esquemas, dominios, rutas, espacios internos, parámetros, dos `@` y caracteres no ASCII, con mensajes ES/EN.
- Destino fijo `https://instagram.com/{usuario codificado}`; los enlaces abren con `target="_blank"` y
  `rel="noopener noreferrer"`.
- `brandInstagramFor({ theme, athleteCoachId })` solo devuelve el usuario si la marca cargada es **Élite** y pertenece al
  **coach asignado** a ese atleta.

### E.3 Ajustes

«Instagram de tu marca (opcional)» dentro de «Acceso de tu marca · Élite» (pestaña Identidad visual, solo Élite): explica que
aparece como @usuario en la tarjeta del portal de sus atletas y en el pie de sus reportes PDF, valida antes de guardar (error
visible, `aria-invalid`, botón desactivado), muestra la vista previa del enlace y guarda solo ese campo. Tras guardar, la marca
cargada se actualiza sin otra petición. El campo antiguo del formulario de marca se retiró (ya no escribe `instagram_handle`).
Otros planes ven la tarjeta bloqueada de «Identidad visual Élite», sin editor.

### E.4 Portal del atleta

`@usuario` solo dentro de la tarjeta de marca existente (bajo el nombre de la marca), como enlace. El usuario de Instagram del
coach Élite **deja de pintarse como texto de fondo**. Logo, avatar, fondo de imagen y firma no cambian.

### E.5 PDF: cuatro exportadores existentes, sin fuentes nuevas

| Exportador | Quién | Origen del dato |
|---|---|---|
| Historial y cumplimiento (`AthleteHistoryAnalytics`) | Coach, ficha del atleta | `ClientProfile` → `TrainingExecutionReport` |
| Histórico heredado de nutrición (`legacyNutritionExport`) | Coach (`ClientProfile`) y atleta (`ElArquitecto`) | La pantalla que lo muestra |
| Calendario nutricional VIP | Coach (`ClientProfile`) | `ClientProfile` |
| Calendario nutricional VIP | Atleta (`ElArquitecto`) | `ElArquitecto` |

`drawPdfBrandFooter(doc, { instagram })` añade «Instagram: @usuario» con enlace en el pie de cada página, sin alterar la
paginación ni el contenido. Exportar no hace peticiones (I.8).

### E.6 Exclusiones

- Usuario inválido, coach no Élite (también tras una bajada de plan) o atleta reasignado a otro coach: se omite en la tarjeta y
  en los PDF nuevos.
- El valor guardado no se borra en una bajada de plan (I.12).
- No se reutiliza marca de una sesión anterior: el tema guarda la generación de la sesión con lo que cargó (I.14).

## F. Pruebas y resultados

### F.1 Código

- `npm run verify` correcto: lint, **259/259** pruebas (230 previas + 29 nuevas) y compilación. `git diff --check` limpio en
  todo el rango.
- **Unitarias nuevas:**
  - `f7-2b-session-brand.test.mjs` (17): clasificación de eventos y seudónimo; política y controlador de inactividad (aviso,
    vencimiento una vez, suspensión, actividad remota, continuación tras recargar); canal y almacenamiento alternativo,
    frecuencia y registros; operación de salida (una en vuelo, 500 conserva la sesión y permite reintentar, red, 401/403/404,
    sin sesión); comprobaciones de fuente (sin `auth.signOut(` en páginas y contextos, salida común, generación); tabla de
    normalización de Instagram y `brandInstagramFor`; pie de PDF y su llamada en los cuatro exportadores.
  - `f7-2b-session-store.test.mjs` (12, reloj falso inyectado): entrada con 3 lecturas y 30 min; reconfirmar y renovar sin
    relectura; actividad difundida sin datos personales; aviso y continuar; suspensión y salida con limpieza; mismo usuario de
    nuevo; doble clic con 500 y reintento; actividad y salida desde otra pestaña (incluido el plazo de 20 s); cambio de
    cuenta con respuesta tardía descartada y Super Admin a 20 min pese a la casilla; «Mantener conectado» solo para la sesión
    que lo eligió; salida pendiente reanudada tras recargar; nada sensible en el almacenamiento.
  - `closure-ui-text` D11 reescrita para el almacén de sesión.

### F.2 E2E de interfaz en Docker `genesis-f7` (`tools/review/f72b-session-brand-browser.mjs`)

Corrida completa sobre `da99956` (árbol limpio), **101/101**, sin reintentos de entorno. Evidencia:
`docs/audits/f7-2b-session-brand/lab/ui-e2e-all.{txt,json}`.

| Bloque | Qué comprueba | Resultado |
|---|---|---|
| boot | Un indicador por rol fotograma a fotograma; lecturas; navegación interna; «Hoy» sin analítica | 11/11 |
| session | Reloj de Playwright: 28/29 min, aviso modal y teclado, Escape, vencimiento; Super Admin 20 min con casilla; coach con casilla 45 min; atleta EN; reanudar a 20/29,5/40 min; renovación de token; dos pestañas; cambio de cuenta | 18/18 |
| signout | Coach, atleta y Super Admin en escritorio y móvil, atleta EN y coach con tema claro: botón visible ≥44 px con nombre y foco, doble clic = una salida `local`, aviso, Atrás y recarga; error 500 con bloqueo, contraste y reintento; respuesta tardía; mismo usuario de nuevo | 45/45 |
| brand | Ajustes ES/EN, claro/oscuro: ubicación, 10 entradas inválidas, normalización y vista previa, una escritura, vacío = null; tarjeta del atleta (escritorio y móvil) y cero peticiones; PDF del atleta y del coach; Evolución sin editor ni tarjeta; bajada de plan; reasignación; otra cuenta en la misma pestaña | 23/23 |

Más K0 (paquete sin el ref de producción), SETUP, CLEAN (base idéntica a la instantánea en todas las tablas, auth y
storage) y PROD (0 peticiones a producción): 11 + 18 + 45 + 23 + 4 = 101.

**Respuestas ≥400 clasificadas** (ninguna sin explicar):
- `403 /auth/v1/logout` `session_not_found`: segunda llamada de la salida, por diseño (D.2).
- `404 /functions/v1/genesis-athlete-boundary`: el espejo Docker no sirve funciones Edge (ya conocido en F7.1 y F7.2).
- `400 /auth/v1/token` `refresh_token_not_found` solo en S1: el reloj simulado va ~1 h por delante del servidor y la SDK
  renueva en cada tic; un tic coincide con la revocación de la salida por inactividad. Inocuo: la salida se confirma igual
  (S1.X). Sin reloj simulado, la renovación ocurre una vez por hora.

### F.3 Aceptación alojada en revisión (`tmavvpogmyhecocmhrtz`, desde localhost)

Candidata exacta `da99956` (árbol limpio), compilada contra revisión y servida en `127.0.0.1`, con cuentas QA propias
(`f0-f72b…@example.test`) y limpieza. **101/101**, los mismos 101 controles que en Docker. Evidencia:
`docs/audits/f7-2b-session-brand/review/acceptance-ui-e2e.{txt,json}`.

- **Entrada:** 1 indicador por rol (coach 591–2 660 ms, atleta 51–2 048 ms y Super Admin 55–789 ms tras el envío, con la
  latencia real de revisión). Lecturas iguales que en Docker: perfil 5/5/6, tema 2/2/4, plazas 1/0/0, idioma 1.
- **«Hoy»:** 0 llamadas a Embudos y Cohortes y 0 descargas de su fragmento.
- **Respuestas ≥400**, todas clasificadas: el 403 de `/logout` de cada salida (por diseño, D.2) y el 400 de `/token` del reloj
  simulado, solo en S1. Sin el 404 de Edge del espejo Docker: revisión sí sirve la función.
- **Contraste mínimo medido:** aviso de inactividad 17,42; salida sin confirmar 7,49; Instagram oscuro 7,67 (con error y
  válido); claro 5,17 y 5,17; tarjeta del atleta 7,85.
- **Datos:** limpieza correcta (base idéntica a la instantánea inicial) y 0 peticiones a producción.

### F.4 Regresiones acumuladas (en serie)

Una sola cadena sobre la candidata limpia `da99956` (8 dic, 07:54–08:40 UTC): Docker primero y después revisión, nunca en
paralelo. Cada arnés usa y limpia sus propios datos QA. Evidencia: `lab/` y `review/` de la carpeta de auditoría
(`regressions-summary.txt` reúne las líneas de resultado).

| Arnés | Docker `genesis-f7` | Revisión |
|---|---|---|
| F7.1 Command Center | 148/150: AL.X (404 de Edge del espejo, conocido) y CE3.MV (G.1). Con el arnés corregido: **149/150**, solo AL.X | 149/150: CE3.MV (G.1). Con el arnés corregido: **150/150** |
| F7.2 Analítica comercial | 78/78 | 78/78 |
| F7.2b (este encargo) | 101/101 | 101/101 (F.3) |
| F6 interfaz | — | 167/167 |
| E2E alojados F5, F4, F3, F2 y F1 | — | 40/40, 23/23, 24/24, 41/41 y 32/32 |
| Alta de atleta alojada | — | 27/27 |
| Candidata servida (`cloudflare-build --target review` en `127.0.0.1:5297`, compuertas apagadas) | — | Contraste del registro (D10): 52 textos, mínimo 8,79:1. Etiquetas de Super Admin (D9): 17/17. Barrido: 36 pantallas, 0 textos bajo 4,5:1, 0 focos sin indicador, 0 errores de consola. Huecos de aceptación: 38/38. Estadísticas y avisos: 18/18. Tema y marca: 18/18. Exportación: 18/18 |

**Estado de revisión al terminar** (`review/final-state.txt`): catálogo f72, historial 105, 0 cuentas `f0-*`; las 68 tablas y
el cron, iguales a la instantánea tomada al empezar; las 19 cuentas QA previas (familias `qa-controles`, `qa-nutrition`,
`qa-recorrido` y `qa-womens`, de noviembre) siguen sin tocar. Se volvió a comprobar tras las corridas de la base y de F7.1
con la corrección (`review/final-state-2.txt`): mismo resultado.

**Barrido de 36 pantallas, base frente a candidata.** Mismo arnés y mismo método, contra revisión. La base es `9d29feb`,
servida en local en modo detached con su propio `cloudflare-build`. Evidencia: `review/served-ui-sweep-base-9d29feb.*` y
`review/served-ui-sweep.json`.

| Medida | Base `9d29feb` | Candidata `da99956` |
|---|---|---|
| Peticiones a Supabase (36 pantallas) | 592 | **525** (−67, −11 %) |
| Peticiones repetidas | 56 | **46** |
| Pantallas con `users_master` repetido | 14 (hasta 7 veces) | **0** |
| Textos medidos / bajo 4,5:1 | 1 722 / 0 | 1 722 / 0 |
| Focos sin indicador / errores de consola | 0 / 0 | 0 / 0 |
| JS medio por pantalla | 304 KB | 312 KB (+8 KB) |
| DCL medio / red en calma media (1 corrida, revisión remota) | 76 / 1 911 ms | 82 / 2 009 ms |

- **Pantallas con más peticiones (3):** Super Admin en escritorio y en móvil (18 → 19) y el chat del atleta en escritorio
  (14 → 15; en móvil baja de 15 a 13). En Super Admin coincide con la relectura de marca por foco de siempre (G.7). En el chat,
  las lecturas del propio chat varían de una corrida a otra.
- **+8 KB de JS** por el almacén de sesión, la inactividad, el canal entre pestañas y la salida común. Las diferencias de DCL y
  red en calma son de una sola corrida contra un servicio remoto.

### F.5 Accesibilidad, idioma y temas (dentro de F.2 y F.3)

- **Contraste** del texto normal ≥ 4,5:1 medido tras dos fotogramas: aviso de inactividad 17,42; salida sin confirmar 7,49;
  editor de Instagram oscuro 7,67 (con error) y 7,67 (válido); claro 5,17 y 5,17; tarjeta del atleta 7,85. Los controles
  desactivados se cuentan aparte (WCAG 1.4.3 los exime).
- **Teclado y foco:** el aviso abre con el foco en «Seguir conectado», Tab llega a «Cerrar sesión ahora» con contorno de 3 px,
  Escape continúa; cada botón de salida recibe foco visible (2 px) con Tab/Mayús+Tab.
- **Movimiento reducido:** el aviso sin animación y el anillo de la capa sin giro.
- **ES/EN:** acceso, aviso, avisos de salida, error de salida, editor de Instagram y botones.
- **Escritorio y móvil** (390 px) en los tres roles; tema claro (coach con `theme_id = light`) y oscuro.

### F.6 Cambios de herramientas en F7.2b.3 (sin cambios en `src/`)

- `tools/review/f72b-session-brand-browser.mjs`: la sonda de arranque registra además el primer fotograma con la pantalla
  operativa encima de todo (`readyAt`) y la cascada de recursos desde el envío (B.5). Ningún criterio de aprobación cambia.
  La misma versión del arnés midió la base y la candidata.
- `tools/review/f71-command-center-browser.mjs`: CE3.MV admite las cuatro propiedades por lado de `border-color` (G.1).

## G. Incidentes y decisiones

1. **CE3.MV de F7.1 (Docker y revisión): hover de una tarjeta, no geometría.** La prueba mide el movimiento desde «Hoy»
   hasta la paleta y admite transform/opacity o color en 120–260 ms. Contó 4 «geometrías»: `border-top-color`,
   `border-right-color`, `border-bottom-color` y `border-left-color` (180 ms) de un `genesis-surface-panel`.
   - **Origen:** el arnés de F7.1 entra pulsando «Entrar», y el puntero se queda ahí. Con la fila nueva «Mantener conectado»
     el botón está más abajo, y al cargar el panel el puntero cae sobre la tarjeta «Client Acquisition» (`genesis-lift`).
     Su hover de F7.1 (borde de acento y elevación de 2 px, 180 ms) se deshace al pulsar «Today», dentro de la ventana de
     medición. La captura `ce3-crimson-roster` de la corrida muestra la tarjeta en hover; la misma captura de la regresión de
     F7.2 (base) no.
   - **Por qué fallaba:** Chrome notifica una transición de `border-color` con sus cuatro propiedades por lado, y la lista
     admitida del arnés solo tenía el nombre `border-color`, que nunca llega. Son transiciones de color, dentro del contrato.
   - **Corrección (solo el arnés de F7.1):** se admiten también las cuatro propiedades por lado; el criterio no cambia.
   - **Repetición sobre la misma candidata:** Docker 149/150 (solo AL.X) y revisión 150/150. CE3.MV registra los mismos 25
     eventos, ahora con geometría 0 (`lab/` y `review/f71-regression-run2.*`).
2. **Lectura de contraste en el mismo fotograma.** La regla global previa de movimiento reducido
   (`* { transition-duration: 0.01ms !important }`, con `transition-property` por defecto `all`) convierte cualquier cambio en
   una transición de 0,01 ms. Al habilitarse «Guardar Instagram», `getComputedStyle` en el mismo fotograma devolvía aún la
   opacidad 0,5. El arnés mide tras dos fotogramas; el botón activo da 7,67 (oscuro) y 5,17 (claro). No es un defecto visible.
3. **«Descargar PDF» del coach** exige datos que exportar; el arnés siembra un pesaje sintético (sin fotos) del atleta QA.
4. **Idioma de Ajustes.** La página de Ajustes toma su idioma de `user_preferences` con «es» por defecto si no hay fila, aunque
   la interfaz esté en inglés (comportamiento previo, fuera de alcance). El editor de Instagram sigue el idioma de la interfaz.
   El arnés guarda «en» para la cuenta QA solo durante esa prueba.
5. **PGRST303 en Docker.** El reloj del contenedor puede adelantar el JWT y la primera lectura de identidad recibe 401. El
   acceso avisa y vuelve al formulario; el arnés reintenta una vez solo en Docker y lo cuenta (0 en la corrida final).
6. **Renovación automática durante la salida.** Se valoró detener la renovación al salir; se descartó porque la SDK retira su
   escucha de visibilidad al hacerlo (D.1) y la carrera es inocua.
7. **Relectura de marca por foco en el barrido.** ThemeContext relee la marca con `focus`, `visibilitychange`, el tema del
   administrador cambiado en otra pestaña y cada 60 s. Esos disparadores ya existían, y F7.2b no añade ninguno: las únicas
   llamadas nuevas a `.focus()` son el título de la salida sin confirmar y la contraseña tras un error de acceso.
   - **Diferencias:** la relectura actúa solo con la primera carga de la sesión ya terminada, y relee solo la marca, en
     paralelo. La de la base releía en serie identidad, perfil, ajustes, firma y acceso.
   - **En el barrido** aparece según el momento en algunas pantallas. En la base se ve como `users_master` y `coaches_profile`
     repetidos; en la candidata, como firma y acceso repetidos.
8. **Tiempo de entrada del coach.** Con una sola muestra de la base y el tiempo visto desde Playwright, la candidata parecía
   ~200 ms más lenta en el coach. Con la sonda en la página y 3 corridas válidas por versión, la mediana es 1 011 frente a
   1 028 ms (B.5). El arnés registra ahora `readyAt` y la cascada de recursos (F.6).

## H. Limitaciones

- La salida por inactividad es **del navegador y de la app** (C.4); el servidor no la impone.
- Con varias pestañas, la elección de «Mantener conectado» es la del inicio que abrió la sesión; otra pestaña que inicie sesión
  abre otra sesión con su propia elección.
- El segundo `POST /logout` responde 403 por diseño (D.2); aparece en la consola de red.
- La reconciliación del ciclo de vida de cuentas del Super Admin (`genesis_lifecycle_recovery_v1` en `sessionStorage`) no se
  borra al salir: es la red de seguridad para terminar una operación interrumpida en esa pestaña y solo la ve un Super Admin.
- Igual que antes, la identidad no se relee al navegar entre pantallas; un cambio de plan o de coach se refleja en la siguiente
  generación de sesión o al volver a la pestaña (relectura del tema).
- Los PDF del calendario VIP y el histórico del coach se cubren con pruebas unitarias y de fuente; el E2E recorre el del
  atleta y el historial del coach.
- La relectura de marca al volver el foco (G.7) sigue repitiendo firma y acceso cuando la ventana recupera el foco. F7.2b la
  limita a la marca y a sesiones ya cargadas, pero no la elimina: es la vía que detecta bajadas de plan y reasignaciones.

## I. Cómo revertir la interfaz

Sin datos ni esquema que deshacer: no hay migraciones, RLS, Edge ni dependencias nuevas, y el único dato que se escribe
(`instagram_handle`) ya existía con su guarda de F6.
- **Todo F7.2b:** `git revert 6e8a7c1 10cacb4`, en ese orden (y, si se quiere, `da99956` y los commits de documentación).
- **Solo un bloque:** revertir los archivos de ese bloque desde `10cacb4` (sesión: `src/session/`, `src/components/session/`,
  `App.jsx`, `main.jsx`, `Login.jsx`, contextos y páginas; Instagram: `BrandInstagramSettings.jsx`, `instagramHandle.js`,
  `pdfBrandFooter.js`, `GenesisAppShell.jsx`, `CoachShortcutSettings.jsx`, `CoachSettings.jsx` y los exportadores). Para el
  bloque de Instagram, revertir antes `6e8a7c1`, que solo retoca la tarjeta de marca (`GenesisAppShell.jsx` e `index.css`).
- Tras revertir: `npm run verify`. Los valores de `instagram_handle` guardados se conservan y vuelven a mostrarse como antes.

## J. Commits locales (sin push)

| Commit | Contenido |
|---|---|
| `a07a595` | F7.2b.0 · continuidad y mapa (lote de diciembre) |
| `10cacb4` | F7.2b.1 · interfaz y pruebas unitarias |
| `da99956` | F7.2b.2 · arnés E2E |
| `24e2355` | F7.2b.3 · informe, checkpoint, evidencia saneada, continuidad, mapa y los dos ajustes de arnés de F.6 |
| `6e8a7c1` | F7.2b.4 · @usuario recortado con «…» en la tarjeta de marca en móvil; unitaria y E2E I.6L (K.2). Candidata aceptada |
| F7.2b.5 (este commit) | F7.2b.5 · aceptación visual de Diego, limpieza de los datos QA y su evidencia (K); informe, checkpoint, mapa y continuidad |

## K. Revisión visual de Diego: aceptada (8 dic 2026, candidata `6e8a7c1`)

Encargo «F7.2b · Aceptación visual e integración local». Todo en local y en revisión: sin push, Worker, publicación ni
producción. Evidencia: `docs/audits/f7-2b-session-brand/visual/` y las corridas `*-6e8a7c1.*` de `lab/` y `review/`.

| Criterio | Resultado | Sección |
|---|---|---|
| Código de producto y configuración de compilación iguales a lo aceptado | `da99956` y `24e2355`: mismos árboles en `src/`, `public/`, `index.html`, `package.json`, `package-lock.json`, `vite.config.js`, `scripts/` y `supabase/`. La candidata pasó a `6e8a7c1` por el hallazgo de K.2, que solo cambia la tarjeta de marca | K.1, K.2 |
| Servida desde localhost, solo contra `genesis-f5-review`, con los arneses existentes | Correcto: commit exacto, árbol limpio, destino revisión, sin el ref de producción y compuertas apagadas | K.1 |
| Cuentas QA temporales (Super Admin, Coach Élite y Atleta vinculada), Instagram válido y datos para PDF | Preparadas y comprobadas; accesos fuera de Git, registros e informes | K.1 |
| Demostración del aviso de inactividad con reloj de prueba, sin tocar los umbrales | Lista; autocomprobación 7/7 | K.1 |
| Fallo con pantalla, rol y resultado esperado; corregido dentro de F7.2b; pruebas afectadas repetidas; nueva candidata | Tarjeta del atleta en móvil → `6e8a7c1`; verify, E2E 102/102 en Docker y en revisión, comprobación previa 14/14 y demostración 7/7 | K.2, K.3 |
| Visto bueno de Diego antes de integrar | Recibido el 8 dic 2026 sobre `6e8a7c1` | K.4 |
| Limpieza solo de los datos QA del recorrido, comprobada | Instantánea idéntica a la previa; 0 cuentas, perfiles, programas y objetos QA; carpeta de accesos borrada | K.5 |

### K.1 Preparación

- **Candidata.** Los árboles de producto y de compilación de `da99956` y `24e2355` coinciden. Lo servido fue `6e8a7c1` (K.2),
  con la misma configuración de compilación: `public/`, `index.html`, `package.json`, `package-lock.json`, `vite.config.js`,
  `scripts/` y `supabase/` iguales a los de `da99956`.
- **Servida en local.** `tools/review/f71-served-candidate.mjs` compila con `cloudflare-build --target review` y sirve en
  `http://127.0.0.1:5297`. Un script de espera (en `.lab/`, fuera de Git) mantiene el servidor hasta recibir un archivo de
  parada. Antes de esperar, `assertServedCandidate` comprueba:
  - `version.json` de revisión, con el commit exacto y el árbol limpio;
  - el paquete apunta solo a `tmavvpogmyhecocmhrtz`, sin el ref de producción;
  - las compuertas `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` están apagadas.

  Servida el 8 dic de 16:59 a 21:33 UTC (`visual/served-candidate.*`).
- **Cuentas QA** (script en `.lab/`, fuera de Git, con las utilidades de los arneses: `f6-review-common.mjs` y el arnés SQL de
  F0; `visual/qa-setup.txt`):
  - prefijo `qa-f72bv…@example.test`, distinto de `f0-`, para no bloquear los arneses mientras dura la revisión;
  - Super Admin; «Coach Élite QA» (plan Élite, logo QA en `genesis_brand_assets` e Instagram de 30 caracteres, el máximo) y
    «Atleta QA», vinculada a ese coach, con calendario aprobado, 3 pesajes y un programa activo;
  - una contraseña aleatoria por cuenta, guardada solo en una carpeta del perfil de Windows con permisos únicamente de su
    usuario. Se entregaron por esa vía y la limpieza borró la carpeta (K.5).
- **Demostración de inactividad** (script en `.lab/`, fuera de Git): Chrome con dos ventanas.
  - La de Génesis instala el reloj de Playwright y aborta cualquier petición a producción.
  - El panel adelanta solo el reloj de esa ventana: hasta el aviso (última actividad + plazo − 60 s, más 16 s de margen) o
    61 s más para vencer. Los umbrales de la aplicación no cambian.
  - Autocomprobación con las cuentas QA, 7/7 (`visual/clock-demo-selftest.txt`): aviso y vencimiento del coach; aviso,
    «Seguir conectado» y «Cerrar sesión ahora» del atleta; Super Admin a los 20 min con la casilla; coach con la casilla, sin
    aviso.
- **Comprobación previa** antes de entregarla (`visual/preflight.txt`), 14/14 sobre `6e8a7c1`:
  - «Mantener conectado» visible y desmarcada (ES en escritorio y móvil; EN);
  - «Hoy» del coach con el logo de fondo y sin @usuario (escritorio y móvil);
  - el campo de Ajustes con el valor guardado;
  - pie con enlace en los PDF del coach y del atleta;
  - tarjeta del atleta dentro de la pantalla y sin superponerse (escritorio y móvil);
  - Super Admin sin errores.

### K.2 Hallazgo previo a la revisión y corrección (F7.2b.4, `6e8a7c1`)

Lo encontró la comprobación previa sobre `24e2355`, antes de la revisión de Diego.
- **Pantalla y rol:** portal del atleta (inicio) en móvil de 390 px; Atleta de un coach Élite con un Instagram de 30
  caracteres.
- **Resultado:** el @usuario se cortaba sin «…»: «@genesis.qa_visual_review_» parecía un usuario completo.
- **Esperado:** completo o recortado con «…», dentro de la tarjeta y sin superponerse.
- **Causa:** `text-overflow: ellipsis` estaba en el enlace, que es un contenedor `inline-flex`, y ahí no actúa.
- **Corrección:** el @usuario va en su propio elemento (`.genesis-app-shell__brand-instagram-text`), con `overflow: hidden`,
  `text-overflow: ellipsis` y altura de línea de 24 px. El enlace conserva su objetivo de 24 px, el subrayado y el foco; el
  nombre accesible no cambia.
- **Pruebas añadidas:** comprobación de fuente en la unitaria de Instagram (mismo recuento, 259) y la E2E **I.6L** en el bloque
  brand: usuario de 30 caracteres en móvil, recortado con «…», dentro de la tarjeta y sin tocar las acciones.
- **Capturas:** `visual/tarjeta-movil-antes-24e2355.png` (sin «…») y `visual/tarjeta-movil-6e8a7c1.png` (con «…»).

### K.3 Revalidación de `6e8a7c1` (árbol limpio, en serie)

| Prueba | Resultado | Evidencia |
|---|---|---|
| `npm run verify` / `git diff --check` | Correcto (lint, 259/259, compilación) / limpio | Mensaje del commit |
| E2E de F7.2b, Docker `genesis-f7` | **102/102**: boot 11, session 18, signout 45, brand 24 (con I.6L), más K0, SETUP, CLEAN y PROD | `lab/ui-e2e-all-6e8a7c1.*` |
| E2E de F7.2b, revisión desde localhost | **102/102**, los mismos controles; limpieza sin diferencias y 0 peticiones a producción | `review/acceptance-ui-e2e-6e8a7c1.*` |
| Comprobación previa sobre la candidata servida | 14/14 | `visual/preflight.txt` |
| Demostración del reloj | 7/7 | `visual/clock-demo-selftest.txt` |

Las regresiones acumuladas de F.4 no se repitieron: el cambio se limita a un elemento de la tarjeta de marca del portal del
atleta y a su CSS, que cubren I.6, I.6M, I.6L y la comprobación previa.

### K.4 Aceptación

- **Visto bueno de Diego a F7.2b sobre `6e8a7c1`:** 8 de diciembre de 2026. No comunicó fallos durante la revisión.
- **Recorrido entregado:**
  - entrada y salida en los tres roles: una sola capa, «Cerrar sesión», Atrás y recarga;
  - «Mantener conectado» desmarcada y el aviso de inactividad con «Seguir conectado» y «Cerrar sesión ahora», con la
    demostración acelerada;
  - Instagram Élite: Ajustes, tarjeta del atleta, «Hoy» con logo y fondo, y el pie de los PDF del atleta y del coach.
- **Observación fuera de alcance, previa a F7.2b:** en la barra lateral del coach en escritorio, la firma fija «Tecnología
  GENESIS OS» tapa en parte el selector ES/EN. F7.2b no cambia la firma (`PlatformSignature.jsx`) ni la barra lateral, y su
  CSS solo añade clases nuevas (capa de arranque, salida sin confirmar, aviso de inactividad e Instagram). Queda para otro
  lote (M).

### K.5 Limpieza de los datos QA del recorrido

Al terminar se detuvo el servidor local y se borró solo lo creado para este recorrido (`visual/qa-cleanup.json`):
- el logo QA de `genesis_brand_assets` (1 objeto) y cualquier otro bajo la carpeta del coach QA;
- las filas de las 3 cuentas y sus cuentas Auth, con `cleanupRun` de los arneses;
- la carpeta local de accesos.

Comprobación independiente (`visual/final-state.txt`):
- la instantánea completa es idéntica a la tomada antes de crear nada: 0 tablas con diferencias (public/private fila a fila;
  auth y storage por identidad);
- 0 cuentas `qa-f72bv…` y 0 `f0-*`; 0 perfiles, programas, objetos de marca e Instagram QA;
- las 19 cuentas QA previas, de noviembre, siguen sin tocar;
- historial de migraciones 105, la última `20261207010000`;
- la carpeta de accesos está borrada.

## L. Paso local hacia `f7-2b-closed`

Tras el visto bueno de Diego (K.4), sobre este commit:
1. En `C:\Users\diego\genesis-f1`, la copia que tiene `develop` (`9d29feb`, ancestro de la rama), con el árbol limpio:
   `git merge --ff-only feat/fase-7-2b-session-brand`.
2. `npm run verify` y `git diff --check 9d29feb..develop`.
3. Si pasan: `git tag -a f7-2b-closed` sobre la punta integrada, con los resultados en el mensaje de la etiqueta.
   `f7-2-closed` sigue en `bbc5a6f` y se conservan los 2 stashes.
4. Sin push, Worker ni publicación: van en otro encargo, igual que F7.3.

## M. Pendiente

1. En otros encargos: push, Worker, publicación, F7.3, F7.4 y F8.
2. Para otro lote: la firma «Tecnología GENESIS OS» sobre el selector ES/EN en la barra lateral del coach en escritorio (K.4).
