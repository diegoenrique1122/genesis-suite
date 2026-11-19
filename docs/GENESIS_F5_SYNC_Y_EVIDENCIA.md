# F5.3 sincronización del plan nutricional y F5.4 comidas, evidencia y horarios (18 noviembre 2026)

Estado: hecho y probado SOLO en local (`genesis-a25`, datos ficticios, Chrome de escritorio y móvil simulado). No hay validación remota ni con cuentas reales.
La propuesta SQL (revisión 5) sigue fuera de `supabase/migrations/`, sin aprobar, instalada y probada en el laboratorio local y **no aplicada en remoto**. F5 **no** está cerrada.
Leyenda: **[V]** verificado; **[S]** supuesto; **[?]** falta dato.

## 1. F5.3 — qué ocurría y qué ocurre ahora

Contrato (mapa maestro F5.3): «Autoría, revisión, aprobación, selección, plan efectivo y sincronización». El servidor es la autoridad (RPC `genesis_get_effective_nutrition_plan`, que
evalúa estado del programa, fecha local en la zona de la versión y vigencia); el cliente solo decide cuándo volver a preguntar.

| Situación | Antes (código en `136d47d`) [V por lectura] | Ahora [V en navegador] |
|---|---|---|
| El atleta tiene la pantalla abierta y el coach aprueba/selecciona otra versión | `NutritionEffectivePlan` solo leía al montarse o al cambiar el tipo de día. El canal `athlete_sync` de `ElArquitecto` escucha `athletes_profile`, no `athlete_nutrition_plans`: el atleta no veía el cambio hasta recargar | Revalida con la misma RPC: al volver a la pestaña o recuperar el foco (mínimo 20 s entre lecturas), al recuperar la red (inmediato), cada 5 min con la pestaña visible y con el botón «Actualizar» |
| Volver a la pestaña | Sin efecto | Ver arriba; con la pestaña oculta no se consulta |
| Navegar a otra ruta | Se desmonta | Además se detiene la revalidación (oyentes y temporizador) y se invalidan lecturas en vuelo |
| Sesión nueva / recarga | Lee del servidor | Igual |
| Versión seleccionada pero futura, vencida o programa no efectivo | El estado lo devolvía el servidor en cada lectura | Igual, y ahora también se refresca: un programa pausado retira el plan de la vista (08x). Nada se muestra como vigente por la sola selección |
| Cambio de día o de vigencia con la pantalla abierta | No se reflejaba | Se refleja en la siguiente revalidación (hasta 5 min con la pestaña visible quieta, o al volver) |
| Falla la red | Mensaje de error solo en la primera carga | En una revalidación se conserva lo último recibido, se avisa con la hora de esa lectura y se puede reintentar (08w) |
| El servidor deja de autorizar la lectura | Error en la primera carga | El plan **no** se conserva en pantalla (08w) |
| Datos faltantes | «Hora no especificada», «—» | Igual |
| El coach activa un programa con nutrición mientras el atleta ve la vista heredada | La vista heredada seguía hasta recargar (la escritura se rechazaba en el servidor) | `ElArquitecto` relee la puerta al revalidar y recarga el perfil **solo si la puerta cambió** (08y): no pisa lo que el atleta escribe |
| Suscripciones | Un canal Realtime sobre `athletes_profile` en `ElArquitecto` (se retira al desmontar) | No se añaden suscripciones; el canal existente no se toca |

Archivos: `src/utils/revalidation.js` (nuevo), `src/components/NutritionEffectivePlan.jsx`, `src/pages/ElArquitecto.jsx`. Sin cambios de esquema, RPC, RLS ni autoridad.

**Alcance y límites del mecanismo.** No es «en vivo»: latencia de hasta 20 s tras volver a la pestaña, hasta 5 min con la pestaña visible y quieta, inmediata con «Actualizar» o al recuperar la red; no hay notificación de empuje.
Desde el lado del coach, el panel ya recargaba el estado desde el servidor tras cada acción.

**Decisión de producto detenida (solo esta):** ¿la sincronización debe ser en vivo?
- **A. Mantener la revalidación por consulta (lo implementado).** Sin cambios de esquema; latencia acotada; costo mínimo de peticiones.
- **B. Realtime sobre `athlete_nutrition_plans`/versiones.** Exige añadir tablas a la publicación y revisar la RLS de Realtime (cambio de configuración remota); Realtime está desactivado en `genesis-a25`, así que **no se puede probar localmente**; se validaría en un entorno de revisión.
- **C. Intervalos más cortos.** Menos latencia a costa de más peticiones.
Recomendación: A hasta que el mapa exija inmediatez; B como mejora posterior validada en el entorno de revisión.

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
