# F5 — resumen de integración (15 noviembre 2026)

**Estado de la coexistencia de nutrición: implementada y probada en laboratorio; revisión de integración y validación remota pendientes.**
F5 completa **no** está cerrada. Nada de esto se ha integrado, desplegado ni aplicado en remoto. Leyenda: **[V]** verificado; **[S]** supuesto; **[?]** falta dato.

## 1. Qué habría que incorporar
- **Rama:** `integration/f5-2-a25`, HEAD `395db54` al redactar esta sección (15 nov; **cifras vigentes del 18 nov en §11**). **[V]** 193 commits por delante de `main` (`main` local = `origin/main` = `df96a09`);
  161 archivos cambiados frente a `main` (135 nuevos, 26 modificados; +39 987 / −2 927 líneas).
- **Commits F5 en orden:** `228075b`, `dd8c5ef`, `e86872d`, `bbee5cf` (F5.2, laboratorio aislado `genesis-a25`), `23f5ac4`, `c730abe` (F5.3), `5042e02`, `35ccb53` (F5.4),
  `25054c5`, `eda5fb0`, `dfca452`, `0feeb7d`, `23dbded`, `0257f44`, `a753e73`, `003250c`, `395db54` (coexistencia, revisiones 1–5, auditoría remota, alineación).
- **Contenido por zonas:** `supabase/migrations` (49 archivos; `main` solo tiene 6, **el remoto y `origin/beta` ya tienen las 55**), `src/` (páginas, componentes, servicios, utilidades de
  resultado de escritura), `supabase/functions` (8 archivos), `tools/local-lab` y `scripts/lab` (laboratorio y pruebas), `scripts/verify-*`, `netlify.toml`, `package.json`, `docs/`.
- **No es parte de la integración de código:** la propuesta SQL (`supabase/proposed-migrations/20261113120000_…_f5.sql`, sin mover) y el laboratorio local (`tools/local-lab`, `scripts/lab`,
  solo desarrollo; `.lab/` está ignorado).
- **Divergencia con `origin/beta` [V sobre la referencia local, sin `git fetch`: puede estar desactualizada]:** HEAD está +27/−5 respecto de `origin/beta`; los 5 de la beta
  (`81f4288`, `051217b`, `5da140e`, `4c2d946`, `6764bbc`; 31 oct 2026) tocan ajustes del coach (E1), `CLAUDE.md`, `verify` y documentos. Un `merge-tree` en seco de HEAD con `origin/beta` da
  **conflictos en `package.json` y `docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md`**; el resto se fusiona solo. `origin/rebuild/core-architecture` está 21 commits por detrás de HEAD, sin divergencia.

## 2. Propuesta de migración y precondiciones
Detalle completo en `docs/GENESIS_F5_INTEGRATION_PACKAGE.md`. En resumen: versión `20261113120000` (posterior a las 55 remotas; recomprobar el historial el día de adoptarla); instalador
`postgres` (precondición `DO` que aborta si no ignora RLS); identidad del destino por tres fuentes; huella de catálogo antes y después (idéntica); referencias de integridad A/B;
momento sin tráfico; reversión en dos opciones con comprobaciones propias. **Hoy no hay entorno de revisión aislado**: el único proyecto de la cuenta es el que usa la beta.

## 3. Diferencias conocidas frente al remoto
Ver `docs/GENESIS_F5_ALIGNMENT.md`. Alineado: privilegios de `athlete_programs` y `athletes_profile` y `EXECUTE` de las 29 funciones públicas (laboratorio = remoto, comprobado con
privilegios efectivos). **Siguen distintos:** cuerpo de 18 funciones (sin relevancia conocida para la propuesta), privilegios de 23 tablas ajenas, esquemas `auth`/`storage`/`realtime`, Auth y Edge
Functions no comparados, y el **contenido** de las 55 migraciones remotas (solo se comparó versión y nombre). No se afirma equivalencia total.

## 4. Pruebas
**Aprobadas en el laboratorio alineado (14–15 nov 2026):** alineación 26/26, instalación 45/45, correcciones 36/36, coexistencia 29/29, revisión de la propuesta 32/32, concurrencia 45/45,
base A2.5 20/20, F5.3 14/14, F5.4 12/12 (entonces; el 18 nov son 14 pruebas / 43 comprobaciones, ver §11), selftest 11/11, navegador (escritorio + móvil, Chrome) 104/104 en cinco corridas posteriores al fallo único; `npm run verify` OK.
**Pendientes:** validación remota/entorno de revisión; pruebas con cuentas reales; otros navegadores; dispositivo real; `VERSION_EXPIRED` por tiempo natural [reproducido en el laboratorio el 19 nov, ver §14]; contenido de migraciones remotas;
etiquetado del histórico de alertas, importación/corte de datos heredados y «autor = revisor» (abiertos de F5); `lab:up/down` histórico incompleto; **tiempo de espera intermitente de
inicio de sesión** (sección 5).

## 5. Tiempo de espera de login en el navegador (investigación acotada)
- **Hecho [V]:** una corrida (b359909, tras reorganizar el laboratorio) falló con `waitForURL` de 60 s en el inicio de sesión de un atleta nuevo (paso 08q de escritorio); 5 corridas posteriores (b709132, bb1a886,
  b6010db, b2cb1d6 y b3b3bd3, esta última ya con el diagnóstico de login) dieron 104/104. **No se reprodujo. Sigue como intermitente pendiente; no se afirma que esté resuelto.**
- **Evidencia que se perdió [V]:** los registros de Auth de esa corrida ya no existen (el contenedor se retiró al apagar el laboratorio) y no se guardó captura del fallo.
- **Hipótesis descartadas con datos:** *límite de peticiones de Auth*: una sonda de 45 inicios de sesión inválidos en 1 s no recibió ningún 429, y cada corrida completa hace 56 peticiones de token, todas 200;
  *errores o reinicios de Auth*: 0 líneas de error en los registros de tres corridas y 0 reinicios del contenedor. **Sin descartar [?]:** carga de la máquina/Vite justo tras otras suites, preparación de la
  cuenta ficticia del paso, o la propia aplicación tras el inicio de sesión (la espera era por redirección a `/client`).
- **Cambio hecho:** `login()` del arnés ahora, si vence la espera, informa la ruta actual (sin parámetros) y el aviso visible (redactado), sin credenciales; así la próxima aparición será diagnosticable.
- **Siguiente paso si reaparece:** conservar el registro de Auth (`docker logs`) y la salida del arnés antes de apagar el laboratorio.

## 6. Secuencia recomendada (propuesta, no decisión)
1. **Desarrollo (local):** decidir quién integra y cómo; hacer `git fetch` (lectura) y comprobar de nuevo la divergencia con `beta`; resolver `package.json` y el documento de continuidad en una rama de
   integración **aparte** (no en esta rama). Repetir `npm run verify` y las suites afectadas si cambia alguna dependencia.
2. **Revisión:** aprobar la revisión 5 de la propuesta; crear el entorno de revisión aislado (proyecto nuevo + credencial de lectura, requiere autorización) o decidir expresamente usar el proyecto real
   con su plan; allí aplicar la propuesta y ejecutar `f5-install-checks.sql`, huella y comportamiento con cuentas ficticias.
3. **Beta:** el código de interfaz es compatible con o sin el disparador (los mensajes se muestran solo si el servidor rechaza), así que puede publicarse antes; **confirmar antes** qué proyecto usa Netlify
   por contexto (`beta` usa el único proyecto existente [V]; `main` sin confirmar [?]). La migración se aplicaría **después** de aprobar y en ventana sin tráfico; verificación posterior y reversión listas.
4. **`main`:** solo tras validar en beta y con confirmación del proyecto que usa producción.
Cada paso requiere autorización expresa; este resumen no ejecuta ninguno.

## 7. Comparación por contenido con `beta` y `rebuild/core-architecture` (15 noviembre 2026, tras `git fetch origin`)
**Cabezas [V]:** `origin/main` = `origin/HEAD` = `df96a09`; `origin/beta` = `6764bbc`; `origin/rebuild/core-architecture` = `7b643c6`. No existe una rama llamada `desarrollo`; el texto de
`CLAUDE.md` de beta dice que `beta` es el único tronco y que `rebuild/core-architecture` está congelada. Esta rama (`integration/f5-2-a25`) cuelga de `rebuild/core-architecture`.

**Contra `origin/beta` (equivalencia de contenido, no de hashes) [V]:** los 5 commits de beta ausentes por hash (`81f4288`, `051217b`, `5da140e`, `4c2d946`, `6764bbc`) cambian 12 archivos:
- **Idénticos byte a byte en HEAD (9):** los 4 documentos `GENESIS_BETA_*`, `scripts/lint-changed.mjs`, `scripts/verify-coach-settings.mjs`, `src/components/ui/GenesisTabs.jsx`,
  `src/pages/CoachSettings.jsx` y `src/services/coachSettingsService.js`. Es decir, entraron por cherry-pick con otro hash (por eso `git cherry` los marca como no equivalentes).
- **`package.json`:** el `test` y el `verify` de beta son un **subconjunto** de los de HEAD (HEAD añade `verify-nutrition-plan-service` y `verify-write-result`, y los scripts `lab:*`). No falta nada de beta.
- **Documento de continuidad:** beta añadió 26 líneas desde la base común y **las 26 están en HEAD**. No falta nada.
- **`CLAUDE.md`:** ausente en HEAD a propósito (regla contradictoria con el flujo de F5.2, registrada en el documento de continuidad). **Es lo único que falta realmente.** Es un archivo de reglas
  para el asistente, no entra en el código ni en el despliegue (`netlify.toml` y todo `src/` de beta son idénticos o están contenidos en HEAD): **no afecta a la beta en ejecución**.
- Consecuencia para integrar: al fusionar HEAD con `origin/beta` los dos conflictos (`package.json`, continuidad) se resuelven quedándose con la versión de HEAD, porque la de beta es un subconjunto;
  `CLAUDE.md` entraría con la fusión salvo que se excluya o se corrija su regla antes. Decisión de quien integra; no se hizo.

**Contra `origin/rebuild/core-architecture` [V]:** `7b643c6` **es ancestro de HEAD** (22 commits por delante al redactar; 27 el 18 nov, 0 por detrás; ver §11). Por tanto `package.json`, continuidad, mapa maestro
(`docs/GENESIS_MASTER_ROADMAP_2026_11.md`, idéntico), `netlify.toml` y las 55 migraciones están presentes y sin diferencias salvo lo añadido por esta rama: `package.json` +20/−1 (scripts de pruebas y laboratorio),
continuidad +856, `supabase/config.toml` +5 (`project_id = "genesis-local-lab"` y `[db] major_version = 17`, solo para el CLI local; **no cambia el enlace remoto**, que vive en `supabase/.temp` ignorado, pero conviene
revisarlo antes de integrar porque hace que `supabase start` use por defecto el laboratorio histórico). No se hizo merge ni cherry-pick.

## 8. Diff que se incorporaría a desarrollo (HEAD frente a `origin/rebuild/core-architecture`): 49 archivos, 0 migraciones [al 15 nov; 52 archivos el 18 nov, ver §11]
| Zona | Archivos | Líneas |
|---|---|---|
| Producto y configuración | 11 (`ClientProfile.jsx`, `ElArquitecto.jsx`, `LegacyNutritionHistory.jsx`, `NutritionDraftEditor.jsx`, `NutritionVersionsPanel.jsx`, `nutritionPlanService.js`, `legacyNutritionExport.js`, `writeResult.js`, `package.json`, `supabase/config.toml`, `.gitignore`) | +1 247 / −102 |
| Pruebas y laboratorio | 31 (`tools/local-lab/**`, `scripts/lab/**`, `scripts/verify-*.mjs`) | +4 462 |
| Documentación | 6 (continuidad, auditoría remota, plan de entorno, alineación, paquete, resumen) | +1 380 |
| Propuesta SQL | 1: `supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql` | +167 |
Comprobado: la propuesta **no** está en `supabase/migrations/` (0 coincidencias de `20261113`); `supabase/migrations` es idéntico al de `rebuild`/`beta` (55); **0 archivos de `.lab/` ni `.env` versionados**; búsqueda de
patrones de secretos (JWT, claves `sb_secret_`/`sbp_`, cadenas de conexión con contraseña, claves privadas, correos) en las líneas añadidas: **0 coincidencias**.

## 9. Siguiente paso para publicar el checkpoint (registrado, no ejecutado)
1. Decidir el destino: según `CLAUDE.md` de beta, trabajo en rama corta desde `beta` y sin push directo a `beta`; esta rama cuelga de `rebuild/core-architecture`, que `CLAUDE.md` da por congelada. Hay que resolver esa contradicción de proceso.
2. Publicar **solo la rama** `integration/f5-2-a25` (push de rama nueva, sin tocar `beta`/`main`/`rebuild`) para que se revise por solicitud de integración; requiere autorización expresa.
3. Quien integre fusiona hacia el tronco elegido resolviendo `package.json` y continuidad con la versión de HEAD, decide qué hacer con `CLAUDE.md`, revisa `supabase/config.toml`, y repite `npm run verify`.
4. La propuesta SQL sigue fuera de `migrations/` hasta aprobar la revisión 5 y disponer del entorno de revisión (paquete de integración).

## 10. Ajustes tras la revisión de la rama publicada (15 noviembre 2026)
Ver `docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md` («ajustes de revisión de la rama publicada»). Resumen: el panel de versiones distingue seleccionada de efectiva según el servidor;
`lint-changed` falla si falta `origin/beta`; `.mjs` solo se analizan sintácticamente; `lab:up`/`lab:down` quedan marcados como incompletos y `lab:down` exige confirmación. Producto afectado:
`src/components/NutritionVersionsPanel.jsx`, `src/services/nutritionPlanService.js`. Estos cambios se publicaron después en `136d47d` (rama `origin/integration/f5-2-a25`).

## 11. Balance F5.1–F5.4 y clasificación de pendientes (18 noviembre 2026)
Estado **comprobado el 18 nov 2026** (no sustituye lo anterior; lo actualiza). Rama `integration/f5-2-a25`; remoto de la rama en `136d47d`; el trabajo posterior está **solo en local** (3 commits sin publicar:
`d17abf6`, `102f185`, `f229a75`, más el commit documental de este balance). Frente a `origin/rebuild/core-architecture` (desarrollo): **27 commits por delante antes del commit documental, 0 por detrás**; 52 archivos
(11 producto/configuración +1 369/−106, 34 pruebas y laboratorio +5 003, 6 documentos +1 440, 1 propuesta SQL +167); **0 migraciones**; la propuesta **no** está en `supabase/migrations/` y **no se aplicó en remoto** (consulta de solo lectura del 18 nov 2026 al único proyecto: 0 disparadores y 0 funciones de la propuesta; 55 migraciones, la última `20261031000001`). Sí se **instaló y probó en el laboratorio local `genesis-a25`** (datos ficticios), donde se instala y se revierte en las pruebas;
sin `.lab/`, `.env` ni secretos versionados. `origin/main` `df96a09`, `origin/beta` `6764bbc`, `origin/rebuild/core-architecture` `7b643c6` (sin cambios desde el 15 nov).

### Correcciones hechas en este checkpoint (bloqueos A pequeños)
- `d17abf6` — `handleApproveRoutine` ya no da falso éxito con 0 filas (`requireWrittenRow`; mensaje «No se pudo confirmar que se guardara la aprobación…»). Prueba: cuerpo real con cliente simulado.
- `102f185` — pantalla antigua del coach al activarse un programa con nutrición (desde el botón o desde otra sesión): relectura de la puerta del plan versionado, panel remontado, aviso de qué NO se guardó, ediciones
  conservadas, sin reintento automático; lectura fallida o sin fila tras una activación confirmada ⇒ bandera `null` y **ninguna escritura**; programa solo de entrenamiento no marca nutrición. Pruebas: `verify-coach-nutrition-gate`
  y navegador 08r–08u (112 PASS / 0 FAIL en las corridas b667e9b y, con el código final, b838b85; con el código anterior fallan 08r, 08s y 08t).
- `f229a75` — `lint-changed`: base elegible con `LINT_CHANGED_BASE` (por defecto `origin/beta`; falla nombrando la base si no existe). Prueba: `verify-lint-changed`.
- Texto desactualizado de este resumen anotado (no borrado): cifras, estado de publicación y resultados de F5.4.

### Tabla F5.1–F5.4 (sin porcentajes)
| Subfase (mapa maestro) | Implementado | Probado localmente (`genesis-a25`, datos ficticios) | Validado con cuentas reales | Pendiente |
|---|---|---|---|---|
| F5.1 Reutilizar A2.1–A2.4 | Sí: migraciones A2.1–A2.3 (nombres/versiones 55/55 iguales al remoto, contenido sin comparar) y lectura efectiva del atleta (A2.4, `NutritionEffectivePlan`) | Sí, a través de las suites A2.5 | No | Comparar contenido de las migraciones remotas (B) |
| F5.2 A2.5 autenticada | Sí (`tools/local-lab/a25`) | Sí: base 20/20, instalación 45/45, correcciones 36/36, coexistencia 29/29, revisión 32/32, concurrencia 45/45, alineación 26/26 (corridas del 14–15 nov, sin cambios de servidor desde entonces) | No | Repetir en un entorno de revisión remoto (B); otros niveles de aislamiento solo probados en SQL directo |
| F5.3 Autoría, revisión, aprobación, selección, plan efectivo y sincronización | Autoría/revisión/aprobación/selección y plan efectivo: sí (servicio, panel, editor). **Sincronización en vivo: no** (el atleta ve el plan al cargar; no hay Realtime ni refresco al volver a la pestaña) | f53 14/14; f54 14 pruebas / 43 comprobaciones; navegador 112/112; «vencida» solo con respuesta simulada | No | Sincronización en vivo y su validación con Realtime (B/D); vencida por paso natural del tiempo (C); autor = revisor (decisión) |
| F5.4 Comidas, objetivos y registro de evidencia/horarios con fuentes diferenciadas | Comidas, objetivos, zona horaria y horas: sí (editor). **Registro de evidencia y horarios con fuentes diferenciadas: no está en F5**; el mapa lo asigna a F5.4 pero su contenido corresponde a F6.2 / F8.5 | Editor y lectura: sí | No | Decidir el alcance (D) |

Coexistencia nutrición heredada / versionada: **implementada y probada en laboratorio; revisión de integración y validación remota pendientes.**

### Pendientes por clase
- **A — bloqueo para cerrar la revisión local o preparar la integración:** ningún bloqueo de código conocido tras las tres correcciones. Quedan **decisiones** (detenidas, no resueltas aquí): (1) tronco destino y `CLAUDE.md` de beta (afirma que `rebuild/core-architecture` está
  congelada «con el mismo contenido», lo que no es cierto); (2) `supabase/config.toml` añade `project_id = "genesis-local-lab"` y `[db] major_version = 17`: alternativas = conservarlo, quitarlo o mover el `project_id` al directorio del laboratorio; (3) recalibración del atleta sin programa
  (`ElArquitecto.jsx`) pone `custom_macros`/`food_preferences` en `null` antes de un posible corte a plan versionado: alternativas = conservar un respaldo, bloquear si hay calendario heredado o aceptar; (4) con programa vencido o cancelado lo heredado sigue congelado y el panel versionado no
  admite escritura: alternativas = permitir editar un programa vencido, permitir lo heredado, o dejarlo; (5) etiquetado de alertas históricas, importación/cutover de lo heredado y autor = revisor.
- **B — validación en un entorno remoto apropiado:** entorno de revisión aislado (hoy el único proyecto es el de la beta); aplicar la propuesta revisión 5 con sus precondiciones y comprobaciones; contenido de las migraciones remotas; qué proyecto usa Netlify `main`; sincronización en vivo con Realtime.
- **C — aceptación con cuentas reales o dispositivo real:** cuentas reales de coach y atleta, otros navegadores (solo Chrome), dispositivo físico, `VERSION_EXPIRED` por paso natural del tiempo, el tiempo de espera intermitente de login del navegador (visto una vez, no reproducido en 8 corridas posteriores; sigue pendiente).
- **D — trabajo posterior o de otra fase:** evidencia y horarios con fuentes diferenciadas (F6/F8), alineación del texto «todos los días» del panel (el panel consulta solo `EVERY_DAY`), `lab:up`/`lab:down` históricos (marcados como incompletos), diferencias de cuerpo de 18 funciones y permisos de 23 tablas ajenas entre laboratorio y remoto.

### Conclusión
**Lista localmente para revisión de integración**, con estas condiciones: las decisiones (A) arriba, la validación remota (B) y la aceptación con cuentas reales (C) siguen pendientes, y la propuesta SQL no está aprobada ni aplicada en remoto (solo instalada y probada en el laboratorio local). F5 **no** está cerrada y la beta **no** está lista.

> **Corrección (18 nov 2026):** en el §11 la frase «ni aplicada en ningún entorno» era imprecisa y se sustituyó por la formulación de arriba: la propuesta se instaló y probó en el laboratorio local; no se aplicó en remoto, no está aprobada y no se movió a `supabase/migrations/`.

## 12. F5.3 sincronización y F5.4 evidencia (18 noviembre 2026, segundo avance)
Detalle en `docs/GENESIS_F5_SYNC_Y_EVIDENCIA.md`. Resumen:
- **F5.3:** el atleta con la pantalla abierta ahora revalida el plan efectivo consultando al servidor (al volver a la pestaña, al recuperar la red, cada 5 min con la pestaña visible y con «Actualizar»); un cambio de puerta (programa con nutrición activado después) recarga el perfil solo si cambió.
  Sin Realtime, sin esquema ni RPC nuevos. Navegador `genesis-a25` 122 PASS / 0 FAIL (los 112 anteriores + 08v–08z); con los componentes anteriores fallan 08v–08y. Decisión de producto detenida: si hace falta sincronización en vivo (Realtime) — opciones A/B/C en el documento.
- **F5.4:** comidas, objetivos, horas planificadas, zona y vigencia están implementados y probados en local. **El registro de evidencia y la distinción captura/recepción/consumo no existen como datos** (el registro diario tiene 5 espacios fijos y un solo sello de servidor por día, sin vínculo con las comidas del plan) y no se implementó nada:
  cerrar F5.4 exige decisiones de vínculo plan↔registro y de tiempos, esquema/RPC de F6.2, la política de fotos de 48 h (F6.4) y la vista del coach (F6.5). El mapa asigna ese texto a F5.4; hay que decidir si se reubica en F6 o se mantiene como dependencia.
- **Corrección documental:** la propuesta SQL se instaló y probó en el laboratorio local y no está aplicada en remoto (consulta de solo lectura del 18 nov: 0 disparadores y 0 funciones de la propuesta; 55 migraciones, la última `20261031000001`); sigue sin aprobarse y fuera de `supabase/migrations/`.
- Commits locales de este avance: `83d3b73` (precisión documental), `91c831c` (sincronización F5.3) y el commit documental de esta sección. Remoto de la rama: `136d47d`.

## 13. F5.3 endurecimiento y propuesta de contrato F5.4 (18 noviembre 2026, tercer avance)
Detalle en `docs/GENESIS_F5_SYNC_Y_EVIDENCIA.md` §5 y `docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md`.
- Revalidación: un evento dentro del intervalo mínimo ya no se pierde (un solo intento posterior, sin solapes ni actividad en pestaña oculta); sin promesas de hora exacta.
- Cambios heredados sin guardar al activarse un programa de nutrición: aviso con lo escrito, sin escrituras automáticas ni borradores; decisión abierta sobre conservar un borrador local.
- Errores de lectura: DENIED / SESSION / TEMPORARY / UNKNOWN con respuestas reales de `genesis-a25` (15/15); el servidor responde igual para todos los motivos de denegación.
- F5.4: solo una **propuesta** de contrato (plan previsto, registro diario, evidencia y tiempos; opciones A/B/C; permisos; dependencias F6/F8; qué decidir). Nada implementado ni migrado; el mapa no se cambió.
- Navegador 128 PASS / 0 FAIL (run `b1ec35f`); `npm run verify` OK. Propuesta SQL: sin aprobar, fuera de `supabase/migrations/`, instalada y probada en el laboratorio local y no aplicada en remoto.

## 14. Consolidación F5.3 y F5.4 preparada para decisión (19 noviembre 2026)
Detalle en `docs/GENESIS_F5_SYNC_Y_EVIDENCIA.md` §6 y `docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md` §10.
- **Sincronización:** se mantiene la revalidación por consulta. Contraste con el mapa: F5.3 dice «…plan efectivo y sincronización» (línea 59) sin requisito de inmediatez; F10.2 (línea 97) validará «sincronización» con perfiles reales. La documentación ya no promete «hasta 20 s» ni «inmediata»: distingue cuándo se **intenta** consultar de cuándo **llega** la respuesta.
- **Realtime remoto (solo lectura, 19 nov):** `supabase_realtime` publica solo `chat_messages` y `system_notifications`; el canal `athlete_sync` de `ElArquitecto` (sobre `athletes_profile`) no recibiría eventos en remoto tal como está, y la opción B de Realtime exige añadir tablas a la publicación (cambio remoto a validar en un entorno de revisión).
- **Vencimiento por paso real del tiempo, reproducido en `genesis-a25`:** versión (`VERSION_EXPIRED` a la medianoche local de su zona) y programa (`PROGRAM_EXPIRED`): el servidor cambió de estado al cruzar el límite; la pantalla siguió mostrando el plan hasta su siguiente consulta (en la corrida de versión habría sido unos 88 s tras el límite si no se hubiera disparado el evento; en el peor caso, algo menos de 5 min más la respuesta) y tras ella dejó de mostrarlo como vigente. Sin verificar: la consulta periódica sin ningún evento tras el límite, cambio real de pestaña y otros navegadores.
- **F5.4:** propuesta con la opción B como dirección provisional; orden de decisiones: **D1 cantidad de comidas** (primero), D2 fuente del dato duplicado, D3 permisos de lectura de la evidencia, D4 retención y purga de 48 h (depende de D1/D2 y de un entorno de revisión; no hay `pg_cron`). No se implementó esquema, RPC ni purga; el mapa no se modificó.
- **A validar en un entorno remoto aislado (siguiente encargo):** aplicar la propuesta SQL (revisión 5) con sus precondiciones y `f5-install-checks.sql`; comparar el contenido de las migraciones remotas; si se elige Realtime, publicar tablas y revisar su RLS en ese entorno; planificador y respaldo para la purga; qué proyecto usa Netlify `main`.

## 15. Propuesta F5.4 actualizada, inventario de `discipline_metrics` y checklist de revisión aislada (20 noviembre 2026)
- **Decisiones de diseño de Diego adoptadas en la propuesta:** registro de 1 a N comidas según el plan; `daily_logs` como fuente del registro diario; los registros históricos de cinco espacios siguen siendo legibles. Siguen pendientes los permisos de lectura de la evidencia y la retención de 48 h.
- **Inventario (`docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md` §11):** `athletes_profile.discipline_metrics` solo lo escribe la RPC `save_daily_discipline_checkin` (copia idéntica de `daily_logs`) **y el propio atleta directamente** (no está protegido en la rama «self» del guard; probado en el laboratorio); **ninguna pantalla ni función lo lee** (solo `MonitoreoDisciplina.jsx:296` parchea estado local). Todos los lectores usan `daily_logs`. 2 de 12 perfiles remotos tienen valor.
- **Hallazgo que condiciona el contrato (nueva D5):** `authenticated` puede escribir `daily_logs.habits_data` directo (la aplicación solo usa la RPC), así que `received_at`, `evidence_state` y `plan_ref` no son confiables mientras no se cierre esa vía o se valide el contenido.
- **Transición por etapas (§12) y lectura de históricos de cinco espacios (§13):** sin implementar. Prueba de rutas: `npm run lab:a25:discpaths` 16/16.
- **Checklist de revisión aislada** en `docs/GENESIS_F5_CHECKLIST_REVISION_AISLADA.md` (commit a validar, destino de Supabase y Netlify, migraciones, precondiciones, pruebas de instalación y comportamiento, y vencimiento sin eventos manuales). **No ejecutado**; F5 sigue pendiente de revisión aislada.

## 16. D5 y D3 listas para decisión (20 noviembre 2026, segunda pasada)
- **Propuesta F5.4 §14 (D5):** inventario de escritores de `daily_logs`/`discipline_metrics` (solo la RPC escribe `daily_logs` en la rama de integración y en `beta`); comparación entre restricción de privilegios y guarda; **recomendación: `REVOKE INSERT, UPDATE` de `authenticated` sobre `daily_logs`**; plan de verificación V1–V9 en `genesis-a25`.
- **Hallazgo nuevo:** `origin/main` (24 ago) aún **escribe y lee `discipline_metrics` directo** desde el navegador; proteger esa columna depende de confirmar qué sirve producción (§14.4, checklist §1).
- **§15 (D3):** matriz por rol y plan con regla documentada, fuente y pendientes; el permiso explícito de evidencia **no existe en el esquema**; decisión concreta: quién lo concede y con qué valor por defecto. §15.4: comportamiento al revocar una asignación (las URLs firmadas ya emitidas viven hasta 15 min).
- **§16:** plan local de implementación para F6. **Checklist §8:** autorizaciones P0–P4 separadas. D4 sigue pendiente. Sin cambios de esquema, RPC, permisos, purga ni mapa. F5 sigue pendiente de revisión aislada.

## 17. D5 validada en el laboratorio, D3-a documentada y P0 parcial (20 noviembre 2026, tercera pasada)
- **D5 (propuesta F5.4 §14.6):** `lab:a25:d5` 59 PASS / 0 FAIL (run `81c222`) y `lab:a25:d5browser` 7 PASS / 0 FAIL, en `genesis-a25` con cuentas ficticias; el laboratorio termina siempre con el catálogo idéntico al inicial. **La validación corrigió la recomendación previa:** solo `REVOKE INSERT, UPDATE` rompe `save_daily_discipline_checkin` porque es `SECURITY INVOKER` desde 002B6.C.3.A (también en el remoto, solo lectura). Candidato que funciona: **A2 = RPC `DEFINER` + `REVOKE`**, que revierte esa decisión para esa función: requiere decisión explícita. `discipline_metrics` y la propuesta de coexistencia quedan fuera.
- **D3-a (§17 de la propuesta):** el atleta concede acceso explícito y revocable por asignación; las existentes parten sin permiso; cubre foto, ruta, URLs firmadas y metadatos; impacto en coaches actuales, revocación y vigencia residual de 15 min documentados. Contrato para F6, sin implementar.
- **P0 parcial:** producción y `beta` apuntan al proyecto `kfcprkjhlcimdfcxputm` (descarga pública del build, solo identificador); producción no usa la RPC y aún escribe `discipline_metrics`. Falta la configuración de Netlify y el commit por identificador. D4 pendiente. F5 sigue pendiente de revisión aislada.

## 18. A2: revisión de autorización y veredicto; P0 completo (20 noviembre 2026, cuarta pasada)
- **Veredicto: A2 apta para revisión aislada** (propuesta F5.4 §14.7). `lab:a25:d5auth` 37 PASS / 0 FAIL (run `add0d1`) con cuentas ficticias: identidad, alcance de fila, fotos (12 casos con resultado idéntico a INVOKER), EXECUTE, `search_path` y reversión. `lab:a25:d5` 59/0 y `lab:a25:d5browser` 7/0 repetidos.
- **Ajuste concreto incorporado:** conservar el `search_path` **vacío**; restaurar el original (`public, private, storage, pg_temp`) dejó ejecutar dentro de la función elevada un objeto hostil `public.pg_column_size(jsonb)` (A2-5b); con el vacío no (A2-5a).
- **Escritor privado acotado:** probado y no justificado hoy (falla sin `BYPASSRLS`; con él no se logró un guardado válido; no comprobado en el alojado). Diferencias laboratorio↔remoto documentadas (privilegios de `daily_logs`, sin tablas de `storage` en el laboratorio).
- **P0 resuelto:** el enlace inmutable del despliegue `6a8cdd9651901500087ee208` sirve el mismo activo que producción e incrusta `kfcprkjhlcimdfcxputm`. Siguiente encargo y autorizaciones P1/P2/P3a en el checklist §10. D3-a sigue como contrato para F6; D4 pendiente; F5 pendiente de revisión aislada.

## 19. P1 ejecutada (20 noviembre 2026)
- Creado el proyecto de revisión `genesis-f5-review` (`tmavvpogmyhecocmhrtz`, `us-east-2`, organización Genesis Suite, plan Free, 0 USD, `ACTIVE_HEALTHY`). Distinto del actual; ningún despliegue lo referencia. Vacío: sin esquema, datos ni SQL. Evidencia en el checklist §11. Siguiente: P2.


## 20. P2 ejecutada por catálogo, comparación y plan de reconstrucción (20 noviembre 2026)
- **P2:** comparación del proyecto actual en solo lectura, **sin credencial**. Versiones y nombres 55/55; contenido 54/55 (la diferencia es un BOM UTF-8 en `20261007015633`). **Las migraciones no crean el esquema base** (20 tablas y 4 enums sin versionar): bloquea reconstruir por migraciones; se propone reconstruir **por estado** desde `genesis-a25`, cuyo esquema coincide con el remoto (88/88 cuerpos de función, columnas, índices, políticas, enums; privilegios de 24 de 32 tablas distintos).
- Diferencias menores: 3 funciones con solo comentarios distintos, `complete_athlete_onboarding` con texto doblemente codificado en el remoto, 1 restricción con paréntesis distintos (equivalente). Hallazgo lateral: `anon` con privilegios de tabla en `admin_announcements` y `biomechanical_library` (RLS los contiene). Detalle y plan en el checklist §12–§13; siguiente autorización: P3-base. F5 sigue pendiente de revisión aislada.
