# F4.3 / F4.4 — Checkpoint de integración (Entrenamiento: historial, informe del coach y checklist v2)

Fecha: 21 nov 2026 (UTC). Rama `integration/f5-2-a25`, checkpoint sobre `242b5ed`. **Documento de integración: no se añadió ninguna función, no se aplicó SQL remoto, no hay push ni despliegue.** Fuentes: `GENESIS_F4_3_F4_4_VALIDACION_LOCAL.md` §§6–11, `GENESIS_F4_3_F4_4_CONTRATO_P_B.md` y los resultados registrados (los suites no se repitieron: no apareció ninguna brecha que lo exija; solo se calcularon los hashes esperados de §3, ver método). F5 sigue pausada en P3-base, trozo 2 (checklist F5 §14.3). Se distingue **[P]** probado en `genesis-a25` de **[R]** revisado en el código o las migraciones.

## 1. Veredicto
- **Lista para revisión alojada en un entorno aislado: sí en cuanto exista un destino alojado verificado.** La evidencia local es completa para cada cambio (§2) y el plan de aceptación alojada mínima está definido (§7).
- **Producción: la brecha de despliegue quedó cerrada en local** (actualización posterior a este checkpoint): existe una compuerta de compilación `VITE_TRAINER_PRO_V2_WRITE`, apagada por defecto, que permite publicar los lectores y dejar la escritura en el formato 1 (`GENESIS_F4_3_F4_4_COMPUERTA_V2.md`, 26/26 en el paquete compilado). Sigue pendiente comprobarla con el paquete y la configuración reales del destino alojado y la aceptación alojada de §7; no se publica nada sin esa aceptación y sin autorización.
- **Bloqueo externo para la aceptación alojada:** el único destino alojado seguro es `genesis-f5-review`, cuya reconstrucción (P3-base) está pausada en el trozo 2 del paso 3; además harán falta cuentas ficticias en ese proyecto (autorización aparte) y una compilación de la aplicación apuntada a él.

## 2. Trazabilidad de cada cambio
Todos los commits son locales (no publicados). «Pendiente alojado» = comprobación que no se puede sustituir con la evidencia local.
| Cambio | Commit / migración | Evidencia local [P] | Pendiente en el entorno alojado |
|---|---|---|---|
| Validación base F4.3/F4.4 y corrección de ceros en Trainer Pro (`\|\| ''` → `??`) | `7f22a91` | `lab:a25:f43` (suite base, hoy 71 con P-A), `verify-training-report` | Ninguna propia; la pantalla se verifica con el paquete nuevo |
| **P-C**: informe de entrenamiento de solo lectura para el coach asignado | `ed85e50` (sin migración; lee con la RLS actual) | `lab:a25:f43browser` 24/24 (sesión parcial, sin detalle, plan editado después, coach ajeno, cambio de atleta, error/vacío/carga); alcance: solo el programa activo (C6a) | Lectura con la política real del proyecto alojado y con sesión de coach ajeno (§7, AH-2 y AH-3) |
| **Navegación de `ClientProfile`**: la ficha se monta por `:id`, estados de carga/falla/no encontrado | `a8bd11d` (sin migración) | `lab:a25:profileroute` 18/18 (A→B con demora, A→B→A fuera de orden, inaccesible/inexistente/malformado, carga fallida, edición legítima); reproducido antes del cambio (28 muestras con datos de A bajo la ruta de B) | Humo de cambio de ruta con datos alojados (AH-8) |
| **P-A**: campos obligatorios en la RPC (`schema_version`, `exercises`, `exercise_index`, `set_number`, `reps`) | `c3db921` · migración `20261110120000_genesis_training_performance_required_fields_pa.sql` | `lab:a25:f43` (C2n: 11 payloads rechazados, día nuevo y existente, sin filas; C2o: ceros y opcionales; reversión byte a byte) | Precondiciones y hash de §3; aplicar solo con autorización |
| Contrato de P-B | `d102689` (documento) | — | Decisiones D1–D7 (§9) |
| **P-B** (1.ª entrega): formato 2, estado por serie, finalizar sin detalle, lectura v1/v2, «Omitir series restantes» | `cf71fe2` · migración `20261120120000_genesis_training_performance_contract_pb.sql` (exige P-A) | `lab:a25:pb` 66/66; `lab:a25:pbbrowser` 29/29 (parcial, omisión, sin registro, cero, sin detalle con/sin confirmación, histórico v1, reversión); `verify-workout-performance-v2` | Hash de §3; recorrido AH-1…AH-4 |
| **D4**: «Hice otro ejercicio» (`substitution.executed_name`), lector y progresión | `242b5ed` · migración `20261125120000_genesis_training_substitution_d4.sql` (exige P-B) | `lab:a25:d4` 56/56; `lab:a25:d4browser` 27/27 (sustitución guardada y leída, progresión del original intacta, 15 nombres inválidos, históricos v1/v2, reversión parcial) | Hash de §3; AH-1…AH-4 |
Observación: P-B y D4 mezclan en **un mismo commit** migración, lectores y pantalla; no hay un commit «solo lectores». Es relevante para §4–§5.

## 3. Secuencia de migraciones y hashes esperados
Orden: **P-A `20261110120000` → P-B `20261120120000` → D4 `20261125120000`**. Cada una es un `CREATE OR REPLACE` de `private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)` (misma firma, `SECURITY DEFINER`, `search_path` vacío; conserva propietario, privilegios y comentario); no hay DDL de tablas ni de permisos, ni escritura de datos fuera del cuerpo de la función. Cada una **falla si falta su antecesora** (P-B exige el cuerpo de P-A; D4, el de P-B) [P: D1.3, S0.2].
**Hash esperado** (mismo método que los manifiestos de P2: `left(md5(p.prosrc), 10)` de la función privada), calculado en `genesis-a25` aplicando la secuencia y restaurando después (definición inicial restaurada byte a byte):
| Estado | `left(md5(prosrc),10)` | Longitud de `prosrc` |
|---|---|---|
| Original (igual al remoto, P2) | `5842f7fe4d` | 14697 |
| Tras P-A | `7c3cf498a1` | 14854 |
| Tras P-B | `c32e428197` | 16973 |
| Tras D4 | `a2a537bbf8` | 19933 |
La función pública (`public.genesis_athlete_complete_training_session`) no cambia en ninguna: `6dd1d1e5c6` (idéntico al remoto). Consulta de verificación: `select left(md5(p.prosrc),10), length(p.prosrc), p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='genesis_athlete_complete_training_session_impl';`

**Comprobaciones antes de aplicar en un entorno alojado** (por cada migración; ampliación de §8 del contrato):
1. `supabase_migrations.schema_migrations` con las versiones esperadas y ninguna igual o posterior a la que se va a aplicar; el hash de partida de la tabla anterior.
2. Propietario, `EXECUTE` de `authenticated` verdadero y de `anon` falso, y comentario, antes y después.
3. **La versión registrada coincide con el nombre del archivo.** Las 55 migraciones remotas tienen versiones iguales a sus archivos; una herramienta que estampe la versión con la hora de aplicación (p. ej. una aplicación de migración por API) rompería la equivalencia con el repositorio. Aplicar con un método que conserve la versión del archivo y comprobarlo después.
4. Tras aplicar: el hash esperado de la fila anterior y 0 filas modificadas en `athlete_training_sessions` (las migraciones no reescriben datos).
5. Sin llamadas con payloads incompletos en los registros de la API antes de P-A (el único cliente conocido, Trainer Pro, ya enviaba los campos obligatorios).

## 4. Publicación: qué se despliega y cómo se evita guardar antes de tener la RPC
**Componentes [R: archivos del commit].** (a) Base de datos: las tres migraciones. (b) Aplicación web (Vite/Netlify): `AppTrainerPro.jsx` (escritura), `TrainingExecutionReport.jsx` + `trainingExecutionReport.js` (informe del coach), `TrainerProEngine.js` (progresión), `workoutPerformanceData.js`, `trainingExecutionService.js`, `ClientProfile.jsx`. (c) **Nada más:** ninguna función Edge usa estas tablas ni esta RPC (`supabase/functions` no las referencia) y no hay variables de entorno de aplicación implicadas (solo las de cliente de Supabase).
**Qué puede desplegarse junto:**
- Las **tres migraciones** pueden aplicarse en una misma ventana, en orden y una a una (cada una es una transacción independiente y protegida por su guarda). Sin impacto sobre clientes ya desplegados: la RPC sigue aceptando `schema_version: 1` con el comportamiento de P-A, y la pantalla anterior no emite formato 2.
- La **aplicación web** es un único paquete: lectores y escritura v2 (omisión, sustitución, finalizar sin detalle) viajan juntos. Sus lectores son seguros con cualquier estado de la base de datos (leen v1 y v2; el informe no escribe).

### 4.1 Cómo se evita habilitar el guardado antes de que su RPC esté disponible
Riesgo [P: V3 de `pbbrowser`, V6 de `d4browser`]: la pantalla nueva **siempre** envía `schema_version: 2` (incluso una sesión sin detalle, `exercises: []`). Contra una RPC en el estado original o en P-A, **ningún atleta puede completar un día** («La versión de los datos del entrenamiento no es compatible…»); contra P-B sin D4, solo falla la sustitución («Uno de los ejercicios registrados no coincide con tu rutina aprobada»). No se pierden datos: la RPC rechaza y no guarda, pero el atleta no puede registrar su sesión.
Controles definidos (ninguno requiere código nuevo):
1. **Orden estricto: base de datos primero, aplicación después.** La aplicación solo se publica cuando la función privada tiene el hash de D4 (`a2a537bbf8`, §3) en el destino. Sin D4 no se publica el paquete (si faltara solo D4, la omisión funciona y la sustitución falla de forma controlada, pero no es el estado objetivo).
2. **Publicación con compuerta:** compilar el paquete, revisarlo primero en una URL de prueba apuntada al destino ya migrado (despliegue de rama o vista previa) y publicar solo después de la aceptación mínima de §7.
3. **Humo posterior inmediato** con la cuenta ficticia (AH-1) y vigilancia de los códigos `SCHEMA_UNSUPPORTED`/`EXERCISE_INVALID` en los registros de la API durante la primera hora.
**Brecha cerrada en local:** la compuerta de compilación `VITE_TRAINER_PRO_V2_WRITE` (apagada por defecto; ver `GENESIS_F4_3_F4_4_COMPUERTA_V2.md`) permite publicar los lectores y dejar la escritura en el formato 1; con la compuerta encendida no hay reintento en v1 si el servidor rechaza v2 (una sola llamada, sin filas). Orden recomendado: migraciones → aplicación con la compuerta **apagada** → aceptación alojada con la compuerta encendida en una URL de prueba → publicar con la compuerta encendida. Pendiente: probar el paquete real del destino alojado y definir cómo se configura la variable en el contexto de despliegue (requiere autorización; Netlify no se tocó).

## 5. Reversión por etapas
Principio: se apaga primero lo que **escribe**, después lo que **valida**, y los **lectores se conservan**.
| Etapa | Acción | Efecto y evidencia |
|---|---|---|
| 1 | **Deshabilitar la escritura nueva:** quitar `VITE_TRAINER_PRO_V2_WRITE` (o `false`), recompilar y publicar; los lectores y la corrección de navegación se conservan (ya no hace falta volver a un build anterior) | Deja de emitirse formato 2 y de ofrecerse omisiones y sustituciones. Lo guardado no cambia y las sustituciones siguen legibles y fuera de la progresión del original [P: `lab:a25:flagbrowser` D1–D6] |
| 2 | **Revertir la RPC** si hace falta: D4 → P-B (restaurar la definición previa), luego P-B → P-A; cada paso `CREATE OR REPLACE` con la definición anterior, comprobando el hash de §3 | La RPC rechaza lo nuevo y acepta v1 [P: PB5.1–5.3, S6.1–S6.2]; reaplicar es idempotente. **No revertir la RPC antes que la pantalla** (el atleta no podría guardar) |
| 3 | **Conservar los lectores** (informe, progresión) capaces de leer v2 y sustituciones | Las sesiones v2 y las sustituciones guardadas siguen legibles con ambos nombres [P: PB5.4, S6.3–S6.4, V2, V5]. Con lectores anteriores a P-B las omitidas se ven «Sin registro» (degradado, no incorrecto) [P: PB5.5–5.8]; con lectores anteriores a D4 **la lectura es engañosa**: datos del sustituto bajo el ejercicio prescrito y carga del sustituto atribuida al original [P: S6.5–S6.6] |
**Condición para retroceder lectores:** `select count(*) from public.athlete_training_sessions where jsonb_path_exists(performance_data, '$.exercises[*].substitution');` debe dar 0 (solo entonces es seguro volver a un lector anterior a D4); y si hay sesiones `schema_version = 2` el lector anterior a P-B solo degrada la distinción visual. Con la compuerta, la escritura se apaga **sin** retroceder los lectores; un retroceso del paquete completo a un build anterior a D4 sigue sin ser seguro si ya existen sustituciones.

## 6. Dependencia con la propuesta de coexistencia de F5 y orden de versiones
- **Dependencia real: ninguna [R].** La propuesta `supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql` no es una migración activa (no está en `supabase/migrations/`), no menciona la RPC de entrenamiento ni `athlete_training_sessions`, y P-A/P-B/D4 solo **leen** `athletes_profile`/`athlete_programs` dentro de la función y solo escriben `athlete_training_sessions`; no crean ni modifican disparadores, tablas ni permisos. La coexistencia no es requisito de F4.3/F4.4 ni al revés, y A2 y la coexistencia siguen fuera de este alcance.
- **Solo hay un orden de versiones para el historial de la CLI:** P-A `…110120000` < coexistencia (reservada) `…113120000` < P-B `…120120000` < D4 `…125120000`. Si la propuesta de coexistencia se aplicara **después** de P-B o D4 conservando su versión, quedaría por debajo de la última aplicada y la CLI la trataría como fuera de orden. Regla: al promoverla a migración real, **asignarle una versión mayor que `20261125120000`** (o aplicarla antes de P-B, lo que hoy no es posible porque F5 está pausada). Cambiar el nombre de la propuesta no afecta a F4.
- El proyecto aislado de F5 (`genesis-f5-review`) no necesita las migraciones de F4 para P3a (A2); sí las necesitaría para la aceptación alojada de F4.3/F4.4 (§7).

## 7. Aceptación alojada mínima (cuentas ficticias)
**Destino:** un proyecto alojado aislado y verificado (hoy, `genesis-f5-review` una vez completada P3-base). **No** usar cuentas ficticias en el proyecto de producción. **Requisitos previos** (autorizaciones aparte, no concedidas): P3-base completa; las tres migraciones aplicadas en orden con los hashes de §3; cuentas ficticias (1 atleta, coach asignado, coach ajeno, con un programa de entrenamiento activo y rutina aprobada) y una compilación de la aplicación apuntada a ese proyecto (el arnés local actual solo acepta el destino de `genesis-a25`; haría falta una variante explícita para el destino alojado). Sin copiar datos reales.
| Id | Paso | Resultado esperado |
|---|---|---|
| AH-1 | Atleta guarda una sesión parcial: serie 1 completada (60×8, RIR 1), serie 2 **omitida**, serie 3 sin registro, un cero capturado, y un ejercicio **sustituido** («Hice otro ejercicio») con una serie 40×10 | Se guarda sin error; la fila tiene `schema_version` 2, `status` por serie, `substitution.executed_name` normalizado y `exercise_name` del prescrito |
| AH-2 | Recargar la ficha del coach **asignado** → Entreno | Aparece la sesión: «Hecha»/«Omitida»/«Sin registro», el cero como 0, ambos nombres (prescrito y ejecutado) y los datos ejecutados |
| AH-3 | Misma sesión con el coach **ajeno** (por pantalla y por consulta directa a la API) | 0 sesiones; ninguna respuesta con la rutina ni la ejecución; sin datos del atleta |
| AH-4 | **Progresión del original:** con una sesión previa del mismo día de rutina con el ejercicio original sin sustituir (p. ej. 50 KG, sembrada con SQL en el proyecto aislado, que es una operación de datos que requiere autorización) | La referencia de progreso del original sigue en 50 KG y **no** incorpora los 40 KG del sustituto; el ejercicio no sustituido de la misma sesión sí cuenta |
| AH-5 | Histórico en formato anterior (una sesión v1 y una `{}` sembradas previamente) | Legibles; v1 con «Formato anterior» y sin «Omitida»; la progresión idéntica |
| AH-6 | Rechazos: nombre vacío, igual al prescrito, 121 caracteres y un payload sin `reps` (directo a la RPC) | Cada uno con su código, sin filas nuevas |
| AH-7 | Finalizar sin detalle con confirmación (y descartarla) | Descartar no guarda; confirmar guarda `exercises: []` y el informe lo muestra como sin detalle |
| AH-8 | Cambio de atleta/ruta en la ficha del coach (A→B, retraso) | Sin datos del anterior; estados de carga/falla/no encontrado |
| AH-9 | Reversión de prueba en el proyecto aislado: apagar escritura nueva, revertir D4→P-B, recargar el informe | La sustitución guardada sigue viéndose con ambos nombres; la pantalla con sustitución recibe el rechazo esperado |
**Evidencia local reutilizada** (no se repite salvo brecha): AH-1/2/4/5/7 = `pbbrowser` + `d4browser`; AH-3 = `f43browser` (X1–X2) y `f43` (C4c–C4d); AH-6 = `lab:a25:d4` S4 y `lab:a25:pb` PB3; AH-8 = `profileroute`; AH-9 = `d4browser` V4–V6 y `lab:a25:d4` S6. **Lo que la evidencia local no cubre y obliga a ejecutar en el destino alojado:** la RLS y las políticas reales, las configuraciones de Auth, los tiempos de rol del proyecto alojado y el paquete compilado de la aplicación.

## 8. Checklist de integración
Hecho en local:
- [x] P-C, ClientProfile, P-A, P-B y D4 implementados y probados en `genesis-a25` (§2); la función se restaura idéntica tras cada prueba.
- [x] Hashes esperados por etapa calculados (§3) y dependencia con coexistencia descartada por lectura (§6).
- [x] Reversión por etapas probada en local (RPC y lectores por separado) con su riesgo documentado (§5).
- [x] `npm run verify` en verde en cada entrega.
Pendiente (todo requiere autorización aparte o decisión):
- [x] Compuerta de compilación de la escritura v2 implementada y probada en local (`GENESIS_F4_3_F4_4_COMPUERTA_V2.md`); pendiente definir su configuración en el contexto de despliegue y probar el paquete real del destino alojado.
- [ ] Completar P3-base en `genesis-f5-review` (hoy pausada en el trozo 2) y autorizar cuentas ficticias en ese proyecto.
- [ ] Aplicar P-A → P-B → D4 en el destino aislado con los controles de §3 y comprobar los hashes.
- [ ] Ejecutar AH-1…AH-9 en el destino aislado con una compilación apuntada a él.
- [ ] Definir el método de aplicación que conserve las versiones de archivo y comprobarlo (§3, punto 3).
- [ ] Renumerar la propuesta de coexistencia (> `20261125120000`) cuando se promueva (§6).
- [ ] Aprobación de producto de las decisiones de §9.
- [ ] Publicación a producción: solo tras lo anterior y con la compuerta de §4.1.

## 9. Decisiones de producto pendientes (sin cambios)
- **D2** corregir sesiones guardadas (hoy inmutables; reenviar el mismo día devuelve `already_completed`).
- **D3** omitir un ejercicio completo con estado propio (hoy equivale a omitir todas sus series).
- **D4 ampliada:** catálogo/equivalencias de sustitutos y progresión propia del sustituto (hoy texto libre y sin progresión del sustituto).
- **D5** hasta cuándo acepta la RPC `schema_version: 1`.
- **D6** endurecer `sets` en v1 (hoy un ejercicio v1 sin `sets` se acepta).
- **D7** alcance histórico del informe (hoy solo el programa activo; las sesiones de programas vencidos o de un coach anterior no se muestran).
- Texto de la confirmación de «finalizar sin detalle» y alcance de la rehidratación de Trainer Pro tras recargar (hoy no rehidrata los campos de captura).
- La progresión sigue siendo solo una recomendación y la rutina aprobada se edita únicamente por el flujo vigente del coach (no cambia).

## 10. Método de los hashes de §3
Se arrancó `genesis-a25` (solo local), se capturó la definición inicial, se aplicaron P-A, P-B y D4 con los mismos archivos de migración y se calculó tras cada paso `left(md5(prosrc),10)` y la longitud de `prosrc` de la función privada (y de la pública al final); después se restauró la definición inicial (comparación byte a byte: idéntica) y se apagó el laboratorio. La expresión coincide con la de los manifiestos de P2 (la función original da `5842f7fe4d`/`6dd1d1e5c6`, igual que el proyecto actual en solo lectura). No se tocó ningún proyecto remoto.
