# F3 · Checkpoint (lote de actualización: Disciplina «Hoy»: planificación, registros y seguimiento)

> **Numeración.** Esta F3 es la del lote de actualización de diciembre de 2026. No es la F3 de
> `docs/GENESIS_MASTER_ROADMAP_2026_11.md` («Experiencia visual y perfiles»). En el mapa histórico corresponde sobre todo a
> **F6 · Disciplina y evidencia** (F6.1 registro diario, F6.2 comidas previstas y cumplimiento declarado, F6.3 rachas e
> insignias, F6.5 seguimiento del coach y permisos) y toca F3.4 (ES/EN, móvil) y F10.3 (validación de Disciplina).

Última actualización: 2 de diciembre de 2026 (UTC).

## Estado

**F3 CERRADA EN REVISIÓN, ACEPTADA E INTEGRADA** (2 dic 2026: `develop` = `f3-closed` = `3a22065`; ventana de escritura
hoy/ayer confirmada). Detalle y evidencia en `docs/CLOSING_REPORT_F3.md`), con la verificación adversarial del camino
antiguo de escritura pedida en la revisión de cierre: el camino antiguo eludía las garantías de F3 (sección 0 del informe) y se
cerró con la migración nueva `20261202181702` (F3.1). Migraciones `20261202161645` y `20261202181702` instaladas y registradas
(historial 90 → 92); pruebas posteriores, verificación adversarial, E2E y regresiones en verde; datos conservados y 0 residuos.

## Base y entornos

| | |
|---|---|
| Base | `develop` = `f2-closed` = `46f3fc9040f4f3bb7bd31eecdd94c7f3d3aec813` (comprobado: etiqueta anotada → mismo commit; árbol limpio) |
| Rama | `feat/fase-3-discipline-today` (local, sin publicar) |
| Copia de trabajo | `C:\Users\diego\genesis-f3`, sin `.env*`; CLI enlazado a `tmavvpogmyhecocmhrtz` (enlace copiado de `genesis-f2`) |
| Otras copias | Sin tocar: `genesis-f1` (develop), `genesis-f2`, `genesis-candidata`, `genesis-consolidacion` (main 2eb55d3, referencia histórica), etc. Stashes intactos |
| Remoto | `origin/main` = `b1d00ca` (no es el paquete servido por Netlify). No hay `origin/develop` |
| Revisión | `genesis-f5-review` (`tmavvpogmyhecocmhrtz`): catálogo en el estado `adjust` de F2, historial **90**, F2 registrada (4 versiones) |
| Laboratorio | Docker `genesis-f3` (puertos 54500–54509), espejo **exacto** del catálogo de revisión (huellas idénticas: 166 funciones, 82 políticas, 39 disparadores, 46 tablas) |
| Producción | `kfcprkjhlcimdfcxputm`: fuera de alcance, no consultada |

## Línea base (2 dic 2026, antes de editar)

| Prueba | Resultado |
|---|---|
| `npm run verify` | exit 0, **89 unitarias** |
| F0 SQL/RLS (Docker `genesis-f3`) | **117/117** |
| F1 SQL | **30/30** |
| F2 SQL | **107/107** (106/107 en la primera corrida: ver hallazgo L.1) |
| Fotos opcionales | **13/13** |
| E2E alojadas F2 41/41, F1 32/32, alta 27/27 | Verdes al cierre de F2 sobre el mismo commit y el mismo catálogo de revisión (sin cambios desde entonces); se repiten como regresión con F3 |

**Hallazgo L.1 (laboratorio, no regresión).** El cargador del catálogo de referencia (`scripts/lab/f2-lab-catalog.mjs`)
insertaba las filas desde la migración original y no aplicaba los `preparation_state` que fija la migración de F2 sobre filas
existentes; su hash de comparación tampoco incluía esa columna, así que declaraba «idéntico». P.45 lo detectó. El cargador
aplica ahora esos mismos `UPDATE` y compara también los estados con staging (20 de 26, hash idéntico).

## Inventario: cómo funciona hoy (base f2-closed)

**Planificación de entrenamiento.**
- La rutina aprobada vive en `athletes_profile.training_plan` (lista de días `{day, title, exercises}`) con `routine_status`.
- `routine_day` es el **índice del día de la rutina** (1..366), no una fecha. Trainer Pro deja elegir el día libremente.
- **No existe calendario por fecha** en ninguna tabla ni función. Tampoco tipo de día (entreno/descanso) por fecha.
- Programas: `athlete_programs` (`service_focus` TRAINING/NUTRITION/BOTH, `starts_at`/`ends_at`, estado).

**Sesiones de Trainer Pro** (`athlete_training_sessions`):
- Una fila por (atleta, programa, `local_date`, `routine_day`) (índice único); `local_date` y `time_zone` los calcula el servidor
  con la zona del dispositivo enviada al completar. `completed_at` = instante del servidor.
- `workout_snapshot` (rutina prescrita congelada) y `performance_data`:
  - `{}` = finalizada sin detalle (formato 1 sin series);
  - formato 1 (`schema_version` 1): series presentes, sin distinguir omitidas;
  - formato 2 (`schema_version` 2, solo con la compuerta `VITE_TRAINER_PRO_V2_WRITE`, apagada): `COMPLETED`/`SKIPPED`,
    sustituciones.
- Lector existente `src/utils/trainingExecutionReport.js` (`buildSessionReport`): V1/V2, serie sin dato = `UNRECORDED`,
  carga ausente ≠ 0.
- RLS: atleta dueño, coach asignado (cualquier plan) y Super Admin.

**Fecha y zona.** La pantalla de Disciplina calculaba «hoy» con el reloj del dispositivo; el servidor guardaba en
`timezone(zona enviada, clock_timestamp())::date` en el momento de guardar (un guardado a las 00:01 caía en el día nuevo).
Las versiones nutricionales llevan su propia zona.

**Plan nutricional por fecha** (F2):
- Resolutor único `private.genesis_nutrition_effective_version_id(plan, instante)` (cola de vigencias + selección).
- `private.genesis_nutrition_read_weekly(programa, tipo)` resuelve **solo «ahora»**; tipo pedido o `EVERY_DAY` sin mezclar;
  día de la semana concreto o 0 (toda la semana).
- **Brecha:** la pantalla pedía siempre `EVERY_DAY`. Con un plan que solo tiene variantes TRAINING/REST, la lectura devuelve
  `NO_MEALS_FOR_DAY` y la pantalla caía en **5 comidas heredadas inventadas**.

**Escritura diaria** (`save_daily_discipline_checkin`, SECURITY INVOKER, F2 corrigió el conteo por día de la semana):
- Una fila por (usuario, `log_date`) en `daily_logs` (`habits_data` jsonb, `schema_version` 4); `upsert` que **sobrescribe el
  día completo** sin revisión ni idempotencia.
- **Exige** agua, sueño y pasos numéricos (no admite vacío) y `training.completed` ∈ YES/PARTIAL/NO: la pantalla
  **preseleccionaba «Completado» (YES)**.
- Comidas: 1–6, estado YES/PARTIAL/NO/PENDING (PENDING por defecto), identidad comida/versión validada contra la versión
  vigente **en ese instante**: si el plan cambia durante el día, el siguiente guardado ya no puede incluir las comidas
  anteriores y las **borra** del registro.
- Copia el último registro en `athletes_profile.discipline_metrics`, que F0 desvía al archivo privado.
- Escritura directa del navegador posible: `daily_logs` concede INSERT/UPDATE a `authenticated` (políticas *self*).

**Evidencia fotográfica.** Foto de comida a `athlete_evidence/<atleta>/daily_meals/meal_<n>_<uuid>.<ext>` con compresión F1;
nombre aleatorio en cada intento (un reintento **duplica** el objeto); sin política DELETE (no se puede limpiar un objeto
huérfano). El servidor valida pertenencia y existencia. Texto «Sube la foto de tu plato antes de ingerirlo».

**Informes del coach** (`CoachMonitoringPanel`): últimos 7 `daily_logs` vía RLS (Élite desde F0), último registro y una
línea por día; no muestra lo previsto ni las sesiones de Trainer Pro junto al autorreporte; `compliance_score` siempre nulo.
Exportación Excel (`exportService`) lee `metrics`, `training.completed` y estados YES/PARTIAL/NO/PENDING.

**Rachas e insignias.** No hay rachas en el código. Única regla: `evaluate_athlete_badges` concede `FENIX_12W` cuando han
pasado 84 días desde `program_start_date` (antigüedad). No premia comer menos, entrenar con dolor, subir fotos ni revelar
datos. En revisión: 0 insignias en el diccionario y 0 concedidas.

**Datos en revisión** (solo lectura): 1 registro de Disciplina (sin `schema_version`, 27 nov), 2 sesiones (1 formato 1, 1
vacía).

**Permisos.** Lectura de `daily_logs`, telemetría y fotos de comidas: dueño, Super Admin o coach asignado **Élite** (F0).
Escritura: solo el atleta (RPC); el servidor **no comprobaba** la elegibilidad del atleta (plan Élite).

## Contrato F3 (diseño que se implementa)

1. **Separación** en dominio y UI: PREVISTO (comidas prescritas, tipo de día), EJECUTADO REGISTRADO (sesiones Trainer Pro),
   DECLARADO (comidas, entrenamiento sin sesión, hábitos, notas) y EVIDENCIA VISUAL (foto opcional, nunca condición).
2. **Calendario mínimo explícito:** patrón semanal entreno/descanso definido por el coach Élite asignado, con fecha de inicio
   (hoy o futura: nunca retroactivo), zona, autor y fecha; solo se añaden filas (traza). Sin patrón: planificación
   **desconocida**. El atleta puede **declarar** el tipo de día solo cuando hace falta para leer una variante nutricional,
   marcado como declaración (no crea planificación de entrenamiento).
3. **Resolución nutricional** con el resolutor de F2: tipo de día conocido → variante o `EVERY_DAY` (precedencia de F2);
   desconocido y sin variantes → `EVERY_DAY`; desconocido con variantes → `DAY_TYPE_REQUIRED` (se pide el dato, nunca
   comidas vacías como descanso). Una sesión fuera de calendario no cambia la prescripción.
4. **Contexto previsto persistido** por fecha (instantánea cuando cambia: versión, comidas, variante, fuente, tipo de día),
   para reconstruir el día y conservar cambios de plan durante el día. Sin contexto histórico: limitación visible.
5. **Estados canónicos** `REALIZADO`, `PARCIAL`, `NO_REALIZADO`, `SIN_REGISTRAR`, `NO_PROGRAMADO` (identificadores; etiquetas
   ES/EN al pintar) con indicadores aparte de contexto desconocido y de detalle insuficiente.
6. **Escritura por ítem** con revisión esperada (conflicto visible), identificador de petición (idempotencia), registro de
   eventos, fecha local explícita (hoy o ayer en la zona original del día) y vacío = `null`.
7. **Métricas** por ámbito (nutrición, entrenamiento; hábitos solo con objetivos definidos, que hoy no existen): previstos,
   registrados, realizados completos; `NO_PROGRAMADO` fuera; denominador 0 = «No aplica»; semana sumando numeradores y
   denominadores de días con planificación conocida, con días futuros, abierto y cerrados distinguidos.

## Avance

| Commit | Contenido | Evidencia |
|---|---|---|
| `e24667e` F3.0 | Inventario, contrato, laboratorio `genesis-f3`, línea base, corrección del cargador (L.1) | verify 89, F0 117, F1 30, F2 107, fotos 13 |
| `389d737` F3.A | Migración `20261202161645` + reversión, suite SQL, dominio `disciplineToday.js` | F3 62/62 en Docker; 14 unitarias nuevas; regresión 117/30/107/13 |
| `f148144` F3.B | Ciclo de migración y concurrencia real | ciclo 11/11; concurrencia 14/14 |
| `62d7bdb` F3.C | Vista «Hoy», panel del coach Élite, servicio, ES/EN, exportación, E2E | verify 103 unitarias; E2E local 24/24 |
| `c15e62a` F3.D0 | Instalador de revisión | — |
| `88f2b69` F3 | Primer cierre en revisión (reabierto por la verificación adversarial) | F3 62/62, E2E 24/24, regresiones verdes |
| `a3cfdfa` F3.E | F3.1: cierre del camino antiguo (migración `20261202181702` + reversión), suite `20_legacy_paths.sql`, verificación adversarial con sesiones reales, regresiones F0/F2/F3 al contrato vigente, históricos sin contar | Docker: adversarial 2/9 → 9/9, F3 74/74, ciclo 17/17, concurrencia 14/14, E2E 24/24 |
| (cierre) | Instalación y registro de F3.1 en revisión; aceptación; informe | ver abajo |

## Estado final

| | |
|---|---|
| Revisión | Catálogo en el estado F3.1 probado (`183|82|40|49|4dc25577…|…|61ca3ce2…`); historial 92; 0 filas F3 y 0 cuentas QA de las corridas |
| Pruebas sobre la instalación | F3 74/74 (62 + 12 del camino antiguo), F2 107/107, F1 30/30, F0 117/117, fotos 13/13; adversarial 9/9 (`f3laa73d0`); E2E F3 24/24 (`f323c768`); regresión E2E F2 41/41 (`f2ed14c7`), F1 32/32 (`f1f95c90`) y alta 27/27 (`alt78e190`) |
| Datos | Tras F3: 49/52 tablas idénticas (las 3 nuevas, vacías). Tras F3.1 y todas las corridas: 52/52 idénticas a la instantánea previa |
| Local | `npm run verify` exit 0 (103 unitarias); `git diff --check` limpio |

## Próximo paso exacto

Cumplido: cierre aceptado e integrado en `develop` (`3a22065`, etiqueta `f3-closed`). F4 parte de esa base.

## Bloqueos y procesos activos

- Sin bloqueos.
- Docker `genesis-f3` en marcha (54500–54509) con F3 y F3.1 aplicadas y 0 filas de prueba; se detiene con
  `GENESIS_LAB=genesis-f3 node scripts/lab/f0-down.mjs` (conserva el volumen). Otros laboratorios (`genesis-f0`, `genesis-a25`,
  `genesis-local-lab`) estaban ya en marcha y no se tocaron.
- `playwright-core` 1.65.2 copiado en `node_modules` (sin guardar en `package.json`, igual que en F1/F2) y fotos de prueba de F1
  en `.lab/f1/pd-photos` (fuera de Git).
