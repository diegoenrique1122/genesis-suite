# F5.3 sincronización del plan nutricional y F5.4 comidas, evidencia y horarios (18 noviembre 2026)

Estado: hecho y probado SOLO en local (`genesis-a25`, datos ficticios, Chrome de escritorio y móvil simulado). No hay validación remota ni con cuentas reales.
La propuesta SQL (revisión 5) sigue fuera de `supabase/migrations/`, sin aprobar, instalada y probada en el laboratorio local y **no aplicada en remoto**. F5 **no** está cerrada.
Leyenda: **[V]** verificado; **[S]** supuesto; **[?]** falta dato.

## 1. F5.3 — qué ocurría y qué ocurre ahora

Contrato (mapa maestro F5.3): «Autoría, revisión, aprobación, selección, plan efectivo y sincronización». El servidor es la autoridad (RPC `genesis_get_effective_nutrition_plan`, que
evalúa estado del programa, fecha local en la zona de la versión y vigencia); el cliente solo decide cuándo volver a preguntar.

| Situación | Antes (código en `136d47d`) [V por lectura] | Ahora [V en navegador] |
|---|---|---|
| El atleta tiene la pantalla abierta y el coach aprueba/selecciona otra versión | `NutritionEffectivePlan` solo leía al montarse o al cambiar el tipo de día. El canal `athlete_sync` de `ElArquitecto` escucha `athletes_profile`, no `athlete_nutrition_plans`: el atleta no veía el cambio hasta recargar | **Intenta** consultar con la misma RPC en estos eventos: volver a la pestaña o recuperar el foco (intervalo mínimo de 20 s entre intentos; un evento dentro del intervalo programa un solo intento posterior), recuperar la red (intento inmediato), el temporizador de 5 min con la pestaña visible y el botón «Actualizar» (intento inmediato; se ignora si ya hay una lectura en curso). El atleta ve el cambio cuando **llega la respuesta**, que depende de la red y de la RPC (ver §6) |
| Volver a la pestaña | Sin efecto | Ver arriba; con la pestaña oculta no se consulta |
| Navegar a otra ruta | Se desmonta | Además se detiene la revalidación (oyentes y temporizador) y se invalidan lecturas en vuelo |
| Sesión nueva / recarga | Lee del servidor | Igual |
| Versión seleccionada pero futura, vencida o programa no efectivo | El estado lo devolvía el servidor en cada lectura | Igual, y ahora también se refresca: un programa pausado retira el plan de la vista (08x), y el vencimiento de versión o de programa se observó con el paso real del tiempo (§6.3). Nada se muestra como vigente por la sola selección |
| Cambio de día o de vigencia con la pantalla abierta | No se reflejaba | Se refleja cuando una consulta posterior al cambio **recibe** la respuesta: ocurre en el siguiente intento (evento o temporizador de 5 min con la pestaña visible; con la pestaña oculta no hay intentos hasta volver a verla). No hay una latencia garantizada; evidencia real en §6.3 |
| Falla la red | Mensaje de error solo en la primera carga | En una revalidación se conserva lo último recibido, se avisa con la hora de esa lectura y se puede reintentar (08w) |
| El servidor deja de autorizar la lectura | Error en la primera carga | El plan **no** se conserva en pantalla (08w) |
| Datos faltantes | «Hora no especificada», «—» | Igual |
| El coach activa un programa con nutrición mientras el atleta ve la vista heredada | La vista heredada seguía hasta recargar (la escritura se rechazaba en el servidor) | `ElArquitecto` relee la puerta al revalidar y recarga el perfil **solo si la puerta cambió** (08y): no pisa lo que el atleta escribe |
| Suscripciones | Un canal Realtime sobre `athletes_profile` en `ElArquitecto` (se retira al desmontar) | No se añaden suscripciones; el canal existente no se toca |

Archivos: `src/utils/revalidation.js` (nuevo), `src/components/NutritionEffectivePlan.jsx`, `src/pages/ElArquitecto.jsx`. Sin cambios de esquema, RPC, RLS ni autoridad.

**Alcance y límites del mecanismo.** No es «en vivo» y **no se promete una latencia**: los intervalos de 20 s y 5 min fijan cuándo se INTENTA consultar, no cuándo llega la respuesta ni cuándo la ve el atleta (temporizadores que el navegador puede retrasar, red y RPC sin tope de duración, pestaña oculta sin intentos). No hay notificación de empuje. *(Corregido el 19 nov 2026: esta frase decía «latencia de hasta 20 s / 5 min / inmediata».)*
Desde el lado del coach, el panel ya recargaba el estado desde el servidor tras cada acción.

**Decisión de producto detenida (solo esta):** ¿la sincronización debe ser en vivo?
- **A. Mantener la revalidación por consulta (lo implementado).** Sin cambios de esquema; sin latencia garantizada (se acota cuándo se intenta, no cuándo llega la respuesta); costo mínimo de peticiones.
- **B. Realtime sobre `athlete_nutrition_plans`/versiones.** Exige añadir tablas a la publicación y revisar la RLS de Realtime (cambio de configuración remota); Realtime está desactivado en `genesis-a25`, así que **no se puede probar localmente**; se validaría en un entorno de revisión.
- **C. Intervalos más cortos.** Menos latencia a costa de más peticiones.
Recomendación: A hasta que el mapa exija inmediatez; B como mejora posterior validada en el entorno de revisión.
**Contraste con el mapa maestro (19 nov 2026):** F5.3 dice «Autoría, revisión, aprobación, selección, plan efectivo y sincronización» (`docs/GENESIS_MASTER_ROADMAP_2026_11.md` línea 59) **sin** requisito de inmediatez; tampoco lo exigen F6.2 (línea 65) ni F4.4 (línea 53). F10.2 (línea 97) pide validar «sincronización» con siete perfiles reales: ahí se fijará, si hace falta, un criterio de latencia. Por tanto se mantiene A; si Diego o ChatGPT deciden que el criterio de F10.2 exige inmediatez, la decisión B/C queda para ese momento (no se añadió Realtime ni se cambiaron intervalos).

## 2. F5.3 — pruebas

- `scripts/verify-revalidation.mjs` (sin navegador): alta/baja de oyentes y temporizador, intervalo mínimo, pestaña oculta, `online` que salta el intervalo, sin solapes, fallos que no rompen lecturas siguientes, y comprobaciones estáticas de que las pantallas detienen la revalidación y no abren temporizadores ni suscripciones propias.
- Navegador `genesis-a25` (pasos nuevos 08v–08z, escritorio y móvil): publicación de otra versión y visualización sin recargar con la hora de actualización (08v); fallo de red conserva lo último y avisa, lectura no autorizada retira el plan, «Reintentar» lo recupera (08w); pestaña oculta sin consultas y programa pausado retira el plan (08x);
  activación de nutrición con la vista heredada abierta, sin recargar si la puerta no cambia (08y); tras cambiar de ruta no hay consultas por volver a la pestaña ni por recuperar la red (08z).
- Resultado con el código final: **122 PASS / 0 FAIL** (run `b47d285`, que incluye los 112 pasos anteriores). Control con los dos componentes anteriores: **114 PASS / 8 FAIL** (08v–08y en ambos tamaños; 08z pasa porque sin revalidación tampoco hay consultas, es una guarda de regresión).
- Una primera corrida (`b9be3a2`) falló 6 comprobaciones por el diseño de 08z (la ruta de destino redirigía al onboarding, que usa una función de borde no disponible en el laboratorio); se corrigió el destino y se repitió.

## 3. F5.4 — qué entrega F5 y qué falta

Contrato (mapa maestro F5.4): «Comidas, objetivos y registro de evidencia y horarios con fuentes diferenciadas». Decisión vigente del mapa: separar evidencia recibida, cumplimiento declarado y tiempos servidor/captura/consumo; no inferir ingesta de una foto.

| Elemento | Estado en F5 | Fuente y evidencia |
|---|---|---|
| Comidas y objetivos | **Implementado y probado local**: versiones con comidas por tipo de día (hasta 60 por versión), alimentos con cantidad/unidad/porción, objetivos (kcal, proteína, carbohidratos, grasas), nota, zona horaria y vigencia; editor del coach, revisión, selección y lectura efectiva del atleta | A2.1–A2.3 (esquema), editor F5.4, `NutritionEffectivePlan`; suites `f53`, `f54`, navegador |
| Procedencia, fechas, unidades y datos ausentes | **Parcial**: la lectura muestra versión, fecha local, zona, unidades, «Hora no especificada» y «—» para datos nulos; el encabezado dice «Información del programa y versión seleccionados por tu coach» | Misma lectura |
| Horarios planificados | **Implementado**: `local_time` opcional por comida, interpretado en la zona de la versión | Editor y lectura |
| Registro de evidencia | **No está en F5 y no se implementó.** Fuente existente: `daily_logs.habits_data` (`schema_version` 1, `source` `MANUAL_DISCIPLINE`) con **exactamente 5** espacios de comida `{meal_num, status declarado YES/PARTIAL/NO/PENDING, photo_url}`, un único `last_updated` de servidor por registro y `log_date` calculado en el servidor con la zona del atleta (migraciones 002b4b1/002b4b1b) | `supabase/migrations/20260824214500_…_002b4b1.sql`, `…224500_…_002b4b1b.sql` |
| Captura / recepción / consumo | **No existe** como datos: un solo sello de servidor por registro del día; sin hora de captura del dispositivo, sin hora de recepción por foto ni hora declarada de consumo | Mismo esquema |
| Permisos y sincronización con el entrenador | Lectura del plan por coach autorizado: implementada y probada (RLS + RPC). Lectura del cumplimiento/evidencia del atleta por el coach: pertenece a F6.5 | `can_read_athlete_user_data`; F6.5 |

**Qué impide cerrar F5.4 (exacto):**
1. **Vínculo plan ↔ registro:** el plan versionado admite entre 1 y 60 comidas por tipo de día, y el registro diario tiene 5 espacios fijos sin `version_id`/`meal_id`. Hace falta decidir cómo se corresponden (mapa por número, por id de comida, o sustituir los 5 espacios) — **decisión de producto + cambio de esquema/RPC de F6.2**.
2. **Tiempos diferenciados:** faltan campos de captura, recepción y consumo (esquema y RPC); el servidor ya da recepción a nivel de registro, no por foto.
3. **Retención y compresión de fotos (48 h):** política posterior aún sin diseño de respaldo ni purga (F6.4); no se puede tratar la foto como evidencia duradera.
4. **Lectura por el coach de lo declarado frente a lo previsto:** F6.5 / F8.2, con la regla de no imputar conducta ni ingesta.

**Qué entrega F5:** el plan previsto (comidas, horas, objetivos, zona, vigencia), su autoría/revisión/selección y su lectura efectiva sincronizada. **Qué consumen o completan las fases posteriores:** F6.2 (comidas previstas frente a cumplimiento declarado y evidencia, trazabilidad), F6.4 (compresión, retención y respaldo), F6.5 (vista del coach), F8.2/F8.5 (evidencia frente a tendencia y mapa horario captura/recepción/consumo).
No se implementó ninguna extensión de F5.4: ninguna tiene contrato y fuente de datos claros sin esas decisiones, y todas exigirían esquema. No se movió silenciosamente el alcance: queda registrado aquí y en el resumen de integración §12 para que Diego y ChatGPT decidan si el mapa debe reubicar ese texto de F5.4 o mantenerlo como dependencia de F6.

## 4. Bloqueos fuera de F5 observados (sin ampliar la tarea)
- En `genesis-a25` las funciones de borde (por ejemplo `genesis-athlete-boundary`, usada por el onboarding) no están disponibles (503): el onboarding del atleta no se puede recorrer en el laboratorio.
- El tiempo de espera intermitente de inicio de sesión del navegador (visto una vez) sigue sin reproducirse.

## 5. Segundo avance de F5.3 (18 noviembre 2026, tras `96c3dc7`)
Alcance: solo F5.3. Para F5.4 solo hay una **propuesta de contrato** (`docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md`): no se implementó nada ni se creó esquema.

### 5.1 Revalidación posterior acotada (corrección)
Problema: un evento de visibilidad/foco que llegaba dentro del intervalo mínimo (20 s) se descartaba sin programar otro intento, así que un cambio del servidor podía no verse hasta el siguiente evento o los 5 min del temporizador.
Comportamiento real ahora (`src/utils/revalidation.js`): un evento dentro del intervalo programa **un solo** intento posterior para cuando se cumpla el intervalo desde la última lectura; más eventos no programan más; un evento durante una lectura en curso programa **un** intento al terminar; `online` lee de inmediato y cancela el intento programado;
con la pestaña oculta no se lee ni se programa (un intento que se dispara oculto se descarta y el siguiente evento de visibilidad lo reemplaza); `stop()` cancela todo. Nunca hay dos lecturas a la vez.
**Límites (sin prometer tiempos):** el navegador puede retrasar o agrupar temporizadores (sobre todo en pestañas en segundo plano), y la red y la RPC no tienen tope de duración garantizado; «unos 20 s» es la intención de diseño, no una garantía. Si la lectura falla se aplica el comportamiento de §5.3.
Pruebas: `verify-revalidation` (casos nuevos 6b–6e; con el intento posterior desactivado la prueba falla) y navegador 08xa (dentro del intervalo: 0 consultas inmediatas, una sola consulta posterior y aparece el aviso de programa pausado).

### 5.2 Cambios heredados sin guardar cuando otra sesión activa un programa de nutrición
Qué ocurría (por lectura de código y el paso 08y previo): al detectar la puerta por revalidación, `ElArquitecto` recargaba el perfil y las pantallas heredadas (recalibración y laboratorio de alimentos) desaparecían **sin avisar**, con lo escrito perdido; la escritura, de intentarse, la rechazaba el servidor (`GENESIS_NUTRITION_LEGACY_FROZEN`) y la pantalla también se recargaba sin conservar nada.
Ahora (`src/utils/legacyEdits.js`, `ElArquitecto`): se muestra un aviso que dice que lo escrito **NO se guardó** y que ya no se puede guardar desde esta pantalla, **con lo que había escrito** (peso, objetivo si cambió, cantidad de alimentos elegidos) para que el atleta se lo diga a su coach, y se pasa al plan versionado. Vale tanto para la revalidación como para el rechazo `FROZEN` al guardar.
Garantías: no se envía ninguna escritura automática (comprobado: 0 peticiones PATCH y base de datos intacta en 08ya/08yb); la autoridad sigue en el servidor; el aviso solo informa y se cierra con «Entendido». **Lo que se preserva es informativo**: no se guarda ningún borrador (ni local ni remoto). Decisión de producto abierta: si conviene conservar un borrador local para que el atleta lo recupere o lo entregue al coach (no se hizo por no tener contrato).
Qué ya no puede guardarse: peso/objetivo de la recalibración y los alimentos elegidos (la pantalla bloquea toda escritura cuando hay programa con nutrición; el servidor además rechaza `custom_macros` y `food_preferences`).
Pruebas: `verify-legacy-edits` (resumen y comprobación estática de que la revalidación solo lee) y navegador 08ya y 08yb.

### 5.3 Errores de lectura: sesión expirada, permisos revocados y red (`src/utils/readErrors.js`)
Respuestas **REALES** de `genesis-a25` (prueba `lab:a25:readerr`, 15/15, run `fa94dc`) a la RPC `genesis_get_effective_nutrition_plan`:

| Caso (real) | Respuesta | Clasificación |
|---|---|---|
| JWT expirado | 401 `PGRST303` «JWT expired» | SESSION |
| Firma inválida / token malformado | 401 `PGRST301` | SESSION |
| Solo clave anónima | 401 `42501` permission denied for function | SESSION |
| Rol authenticated sin usuario | 400 `P0001` `GENESIS_NUTRITION_AUTH_REQUIRED` | SESSION |
| Atleta ajeno, coach no asignado, programa inexistente, cuenta suspendida, coach desasignado (con el JWT aún vigente) | 400 `P0001` `GENESIS_NUTRITION_PROGRAM_FORBIDDEN`: **mismo código y mensaje para todos los motivos** | DENIED |
| Tipo de día inválido | 400 `P0001` `GENESIS_NUTRITION_DAY_TYPE_INVALID` | UNKNOWN (no es una denegación) |
| Conexión rechazada | status 0 «TypeError: fetch failed» | TEMPORARY |

**Solo documentadas/simuladas** (no se pudieron provocar en el laboratorio; ver `verify-read-errors`): 403, 5xx, 408, 429, `57014`, `55P03`, `40001`, `08*`, `PGRST000-003`, «Failed to fetch» del navegador.
Conducta del cliente (`NutritionEffectivePlan`): DENIED y SESSION **retiran el plan** de la pantalla y muestran mensajes distintos («El servidor no autoriza ahora esta lectura…» / «Tu sesión expiró o ya no es válida…»); TEMPORARY y UNKNOWN **conservan lo último recibido y lo avisan** solo en una revalidación; en la primera carga muestran el error genérico con «Reintentar».
**Una denegación solo se afirma si el servidor la respondió** (código de la RPC, 403 o `42501` con sesión). El motivo concreto **no es distinguible** desde el cliente, por diseño de la RPC. Cualquier error no reconocido es UNKNOWN, nunca DENIED.
Límites: la cobertura son los códigos y textos de la tabla, no «todos los errores»; que un JWT expirado llegue a la pantalla supone que `supabase-js` no pudo renovar el token **[S]** (el cliente renueva solo en condiciones normales); el panel del coach (`NutritionVersionsPanel`) sigue mostrando un mensaje genérico con «Reintentar» y no distingue estas clases.
Pruebas: `verify-read-errors`, `lab:a25:readerr` y navegador 08w (red, denegación y sesión expirada con respuestas con la forma real).

### 5.4 Resultados
`npm run verify` OK (incluye `verify-revalidation`, `verify-read-errors` y `verify-legacy-edits`); `lab:a25:readerr` 15/15; navegador `genesis-a25` **128 PASS / 0 FAIL** (run `b1ec35f`: los 122 anteriores más 08xa, 08ya y 08yb en escritorio y móvil, y 08w ampliado). Solo Chrome y cuentas ficticias; sin validación remota ni con cuentas reales.

## 6. Corrección del 19 noviembre 2026: intento frente a respuesta
### 6.1 Cuándo se INTENTA consultar (`src/utils/revalidation.js`) y qué no se garantiza
| Disparador | ¿Se intenta consultar? | Qué no se garantiza |
|---|---|---|
| Volver a la pestaña o recuperar el foco, pestaña visible | Sí, si pasaron al menos 20 s desde el último intento; si no, **un** intento posterior cuando se cumpla ese plazo | La hora exacta del intento (el navegador puede retrasar temporizadores) |
| Pestaña oculta (cualquier evento o temporizador) | **No**: ni intento ni intento programado; el siguiente evento de visibilidad lo reemplaza | Que el atleta vea cambios mientras la pestaña esté oculta |
| Recuperar la red (`online`), pestaña visible | Sí, **de inmediato** (salta el intervalo mínimo) y cancela un intento programado | Que la red ya sea estable cuando llegue la respuesta |
| Temporizador de 5 min, pestaña visible | Sí, respetando el intervalo mínimo | Que dispare en el minuto exacto |
| Botón «Actualizar» | Sí, inmediato; se ignora si ya hay una lectura en curso | Que la respuesta sea rápida |
| Evento durante una lectura en curso | No se solapa: se programa **un** intento al terminar | — |

### 6.2 Cuándo LLEGA la respuesta
Depende de la red y de la RPC, sin tope garantizado. Mientras tanto la pantalla sigue mostrando lo último recibido (la revalidación es silenciosa: no hay indicador de carga). Si la consulta falla por red o por un error no reconocido, se conserva lo último recibido y se avisa con la hora de esa lectura; una denegación comprobada o una sesión inválida retiran el plan (§5.3).

### 6.3 Vencimiento por paso real del tiempo (reproducido en `genesis-a25`, 19 noviembre 2026)
Prueba `npm run lab:a25:expiry` (`tools/local-lab/a25/browser/f5-expiry.mjs`): atleta y programa ficticios; la versión se autora y se selecciona con las RPC reales; **ni se simula la respuesta de la RPC ni se cambia el reloj del sistema**: se cruza el límite esperando. Los eventos de red/visibilidad se disparan a mano (eso simula el EVENTO del navegador, no la respuesta); las respuestas que recibe la pantalla solo se **observan**.
| | Vencimiento de la **versión** (`VERSION_EXPIRED`) [run `xe9ff0e`] | Fin del **programa** (`PROGRAM_EXPIRED`) [run `xfce340`] |
|---|---|---|
| Límite | Medianoche local de la zona de la versión: `America/St_Johns`, `starts_on` 2026-11-19, `ends_on` 2026-11-20 (exclusivo), medianoche local = 03:30:00 UTC. Se eligió, al arrancar, la zona IANA con medianoche local a 4-14 min (el script espera una ventana si no la hay) | `ends_at` del programa acortado por SQL a ~100 s **después** de seleccionar la versión (preparación del escenario); límite 03:01:14,5 UTC |
| Servidor antes (lectura directa del atleta) | 03:16:28,75 UTC → `EFFECTIVE`, plan efectivo, `local_date` 2026-11-19 | 02:59:43,97 UTC → `EFFECTIVE` |
| Servidor después | 03:30:00,47 UTC → `VERSION_EXPIRED`, sin plan efectivo (≈0 s tras el límite) | 03:01:17,32 UTC → `PROGRAM_EXPIRED`, sin plan (3 s tras el límite) |
| Pantalla antes | «Plan vigente», título del plan, «Actualizado a las 10:16 p.m.» (hora del dispositivo, `America/Bogota`) | «Plan vigente», título, «Actualizado a las 09:59 p.m.» |
| Pantalla justo tras el límite, **sin eventos** | Seguía mostrando «Plan vigente» y el título (desactualizada): su última consulta había sido a las 03:26:28 | Seguía mostrando «Plan vigente» y el título |
| Pantalla tras el evento `online` | Aviso «La vigencia de la versión seleccionada terminó. Consulta con tu coach.», sin plan; respuesta real `VERSION_EXPIRED`; 92 ms hasta verlo | Aviso «El periodo de tu programa terminó.», sin plan; respuesta real `PROGRAM_EXPIRED`; 35 ms |
Qué muestra: (1) el servidor cambia de estado exactamente al cruzar el límite; (2) la pantalla puede seguir mostrando el plan hasta su **siguiente consulta**: en la corrida de versión se observaron, sin ningún evento, consultas propias de la pantalla a las 03:16:28, 03:21:28 y 03:26:28 (cada 5,0 min, el temporizador periódico real) y la siguiente habría sido a las 03:31:28, es decir que sin ningún evento la pantalla habría seguido **desactualizada unos 88 s tras el límite** en esa corrida (su última lectura era 3,5 min anterior al límite; no se esperó a la siguiente: se disparó `online`). El desfase depende de cuándo cae el límite respecto del ciclo de 5 min: en el peor caso, algo menos de 5 min más lo que tarde la respuesta; (3) tras la primera consulta posterior al límite la pantalla deja de mostrar el plan como vigente.
**Sin verificar:** la consulta periódica **posterior al límite** sin ningún evento (se interrumpió con `online`); el cambio real de pestaña (los eventos se simulan); otros husos con horario de verano; navegadores distintos de Chrome; el comportamiento con la pestaña oculta durante el límite (solo cubierto por pruebas unitarias y por 08x). El vencimiento de la versión a medianoche **depende de la zona de la versión**, no de la del dispositivo.

**Consulta periódica sin ningún evento manual (20 nov 2026, run `xfd6186`, programa):** con la pantalla quieta y visible, sus consultas ocurrieron a 03:39:46, 03:44:46 y 03:49:46 UTC (300 s y 300 s); el límite fue 03:46:18,5 y la primera respuesta vencida que recibió la propia pantalla llegó a 03:49:46,7, es decir **209 s después del límite**, y entonces mostró «El periodo de tu programa terminó.». Entre el límite y esa consulta siguió mostrando el plan. El retraso depende de dónde caiga el límite en el ciclo (en el peor caso, cerca de 5 min más la respuesta). Detalle en `docs/GENESIS_F5_CHECKLIST_REVISION_AISLADA.md`.

### 6.4 Evidencia remota de solo lectura (19 noviembre 2026) sobre Realtime
Consulta `select` al único proyecto remoto (sin cambios): la publicación `supabase_realtime` contiene solo **2 tablas**, `public.chat_messages` y `public.system_notifications` (la otra publicación, `supabase_realtime_messages_publication`, es de mensajes de Realtime). **`athletes_profile`, `athlete_programs` y las tablas del plan nutricional no están publicadas.**
Consecuencias: (1) el canal `athlete_sync` de `ElArquitecto` (cambios de `athletes_profile`) **no recibiría eventos en el proyecto remoto** tal como está hoy [V por la publicación; no se probó el canal en remoto]; (2) la opción B de §1 (Realtime sobre el plan) exige **añadir tablas a la publicación y revisar la RLS de Realtime**, es decir un cambio de configuración remota que solo debe hacerse y validarse en un entorno de revisión; (3) la revalidación por consulta no depende de la publicación, por eso es el mecanismo que funciona hoy en cualquier entorno.
También se confirma que no hay `pg_cron` (extensiones: `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp`), dato usado en la viabilidad de la purga de 48 h de la propuesta F5.4.

## Encuesta y trazabilidad nutricional — actualización operativa

La encuesta nutricional se conserva por revisiones. El atleta declara objetivo, alimentos disponibles y preferidos, alergias/intolerancias, alimentos a evitar, horarios y número de comidas. El entrenador asignado puede solicitar otra revisión. Las respuestas previas permanecen guardadas y el plan aprobado sigue vigente hasta que otro borrador sea revisado, aprobado y seleccionado. El objetivo de la encuesta se incorpora al borrador para discusión; cambiarlo no reescribe el perfil ni la rutina del atleta.

El prellenado distribuye los alimentos declarados en el número de comidas solicitado. El entrenador comprueba compatibilidad con restricciones, cantidades, preparaciones, nutrientes, fechas y horarios antes de enviar a revisión. Las cantidades y los objetivos nutricionales requieren esa revisión. El borrador identifica la revisión de encuesta de origen.

### Contrato de horarios con las fuentes actuales

| Dato | Fuente existente | Interpretación |
|---|---|---|
| Hora prevista | athlete_nutrition_meals.local_time y versión.time_zone | Hora del plan seleccionado según el servidor |
| Día declarado | daily_logs.log_date y habits_data.time_zone | Día al que corresponde el autorreporte |
| Estado declarado | habits_data.meals[].status | YES, PARTIAL, NO o PENDING |
| Referencia de evidencia | photo_path o photo_url | Referencia guardada; su lectura exige autorización de Storage |
| Creación del registro diario | daily_logs.created_at | Creación de la fila diaria; no equivale a recepción de cada comida |
| Captura de la imagen | No persistida por comida | No se infiere de created_at, del archivo ni del número de comida |
| Consumo efectivo | No persistido por comida | No se infiere de la subida de la foto |
| Versión y comida histórica | No persistidas en los autorreportes actuales | No se emparejan por posición con una versión posterior |

El seguimiento del entrenador muestra el plan efectivo actual junto al autorreporte fechado y la evidencia autorizada existente. Esta presentación no certifica qué versión estaba prescrita al hacer un autorreporte histórico.

Para cerrar la trazabilidad histórica de F5.4/F6.2 se requiere persistir, mediante la frontera de servidor, version_id, meal_id, received_at de cada evidencia y consumed_at/captured_at declarados por el atleta con su zona horaria. Los registros anteriores conservan esos datos como ausentes. El contrato deberá definir qué ocurre cuando cambia la versión durante el día antes de aplicar esa ampliación.

La retención de 48 horas sigue pendiente de decisión sobre fotos protegidas y prueba de respaldo ZIP. No se habilitó ninguna purga como parte de la encuesta.
