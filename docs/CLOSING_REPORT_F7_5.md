# Reporte de cierre · F7.5 de diciembre: reinicio de atletas y prueba del alta completa

**Estado (9 dic 2026, UTC): CERRADA EN REVISIÓN con el resultado real, pendiente de la revisión de Diego.**
- No está integrada en `develop`: sin etiqueta, sin push y sin publicación.
- No se leyó ni se escribió nada en producción.
- Quedan identificadas cuatro decisiones (K):
  - D1 · reinicio en producción;
  - D2 · publicación;
  - D3 · cómo se re-vincula al coach;
  - D4 · generación automática de rutinas.

| | |
|---|---|
| Base | `develop` = `f7-4-closed` = `a53567308cc1d5acccaab25094940c72da90a045`. El SHA del encargo tenía 33 caracteres; este es el completo |
| Rama y copia | `feat/fase-7-5-athlete-reset` en `C:\Users\diego\genesis-f7-5`, sin upstream |
| Commit probado | `src/` = `e5af528` (F7.5.2; sin cambios después). Herramienta y arneses = `0b7e8be` (F7.5.3). Cierre documental = F7.5.4 |
| Revisión | `genesis-f5-review` = `tmavvpogmyhecocmhrtz`: historial 106 (`20261209010000`), `fn_hash 32e3e2e7f8180d678a3b0e524f08424e`, igual al principio y al final |
| Laboratorio | Docker `genesis-f7` (espejo del catálogo de revisión) |

Manual de la herramienta (contrato, salvaguardas, procedimiento y recuperación): `docs/F7_5_ATHLETE_RESET.md`. Evidencia
saneada: `docs/audits/f7-5-december/`.

## Criterios del encargo

| Criterio | Resultado |
|---|---|
| Conservar correo, contraseña, ID de Auth y rol ATLETA | Sí. Huella de credenciales idéntica en cada corrida (comprobada dentro de la transacción y con `check`). En Docker, el atleta inicia sesión con la **misma** contraseña tras el reinicio (C.02) |
| Conservar el vínculo necesario con el coach, con el contrato real | El alta exige perfil sin coach y un código. El reinicio guarda el coach anterior (respaldo y auditoría) y el coach vuelve a vincular con su invitación nominal: **mismo coach en 5/5** (G) |
| Proteger Super Admin y coach desde el servidor | Sí. `F75_TARGET_NOT_RESETTABLE` en el servidor (Docker B.08, con las cuentas metidas a mano). Huella de las 13 cuentas protegidas idéntica en todas las instantáneas. Inicio de sesión y permisos 81/81 (H.2) |
| Volver al alta pendiente con el cuestionario de F7.4 | Sí. Los 10 atletas llegan al cuestionario al entrar, al recargar y desde las 8 rutas de atleta: 132/132 (H.1). Antes de F7.5.2, 7 enlaces directos no llevaban al cuestionario (E.2) |
| Inventario de lo que se borra, se conserva o se señala, y por qué | Manual §2 y B |
| Reutilizar operaciones existentes; si hace falta una nueva, administrativa, con alcance, auditoría y protección contra repetición | El alta, las invitaciones, la activación y la encuesta son operaciones del producto. El reinicio es la única operación nueva: herramienta administrativa con huella de alcance confirmada, auditoría por atleta y corrida de un solo uso (manual §4) |
| Inventario de solo lectura primero; solo ATHLETE; cuentas de esta prueba frente a QA antiguas | 23 cuentas: 10 atletas reiniciables y 13 protegidas. F7.5 **no creó cuentas**: los 10 objetivos son atletas QA de encargos anteriores (B) |
| Respaldo verificado, incluido Storage | Copia completa de revisión y respaldo verificado antes de cada corrida (C) |
| Ensayo en Docker con prueba de interrupción | 61/61 (D) |
| Primero un atleta existente, después el lote | `qa-recorrido-atleta-5d72dc-ee36`: reinicio, restauración y reinicio (E). Después el lote de 9 (F) |
| Casos de nutrición, entrenamiento y ambos, con datos de origen | 5 casos, 57/57 (G) |
| No simular generaciones ni aprobar planes | Ninguna aprobación. La propuesta nutricional la calculó el código del producto en el navegador del atleta tras responder la encuesta por la interfaz |
| Nada reciclado; sin duplicados al repetir o recargar | Sí (G.1) |
| Verificar inicios de sesión protegidos, permisos, limpieza QA y recuperación | H.2, H.3 e I |

## A. Alcance y entornos

- **Se hizo:**
  - herramienta y ensayo (F7.5.1);
  - compuerta del alta pendiente (F7.5.2);
  - en revisión:
    - un atleta (reinicio, restauración y reinicio) y el lote de 9;
    - la prueba del alta nueva con cinco casos;
    - la limpieza de los datos de esas pruebas;
    - las comprobaciones finales del lote y de las cuentas protegidas.
- **No se hizo:**
  - lecturas o escrituras en producción, publicación, push, integración en `develop` y etiqueta;
  - aprobación de planes o rutinas y generación simulada;
  - migraciones, dependencias nuevas o cuentas nuevas.
- **Ejecución:** los arneses alojados se ejecutaron en serie. El navegador solo habló con la app local (paquete de esta
  copia, compilado contra revisión) y con revisión: 0 peticiones a producción en todas las corridas.

## B. Recuento objetivo e inventario (revisión, 17:54:58 UTC, solo lectura)

**23 cuentas:**
- 10 ATHLETE reiniciables;
- 13 protegidas: Super Admin 1 y coach 12, las 13 con perfil de coach, excluidas por rol.

**Estado previo de los 10 atletas:**
- 7 con alta completada y 3 pendientes;
- 2 con rutina aprobada y plan;
- 9 vinculados a un coach (ninguno de esos coaches tiene códigos genéricos) y 1 sin coach.

**Lo que se borró en total, por área:**
- programas 6, progreso 15, sesiones de entrenamiento 2;
- fotos y archivos 1, más 3 objetos de Storage (`athlete_evidence`);
- Disciplina 1, Women's 2 y notificaciones al atleta 1;
- 11 sesiones de Auth abiertas.

**Lo que se conservó:**
- 1 fila de `user_preferences`;
- lo señalado: 1 aviso al coach sobre un atleta.

Detalle por atleta: `docs/audits/f7-5-december/review/inventory-before.txt`.

## C. Respaldos

- **Copia completa de revisión** (`genesis-backups/review-f75-20261209T1252`, 17:52–17:53 UTC, CLI 2.116.0):
  - esquema, datos, roles, historial, preimagen e instantánea (71 tablas, 1493 filas);
  - Storage: 6 de 6 objetos verificados (`athlete_evidence` 3, `genesis_brand_assets` 3);
  - restaurada en un laboratorio aparte: 71 de 71 tablas idénticas y catálogo idéntico (el laboratorio se detuvo después).
- **Respaldo de la herramienta antes de cada corrida**, con verificación de ida y vuelta en el servidor y sha256 en la
  auditoría (`reset-runs-audit.txt`):
  - `review-f75-ee36-bk1`, `-bk2` y `-bk3`;
  - `review-f75-batch-bk1`;
  - `review-f75-casos-bk1` (244 filas y 5 perfiles en 40 tablas; 12 tablas con filas, todas idénticas a las vivas).
- Todos los respaldos están en `C:\Users\diego\genesis-backups\`, fuera de Git, porque contienen datos de cuentas.

## D. Ensayo en Docker (`genesis-f7`, corrida `7cceac`): 61/61

`docs/audits/f7-5-december/lab/rehearsal-7cceac.txt`.
- **Preparación (A y S):**
  - Super Admin, coach Élite con códigos, coach Ignición y 4 atletas;
  - fotos en Storage, push, altas por la frontera del atleta y activaciones;
  - encuestas, plan aprobado, sesión, Disciplina, Women's, reevaluación, cambio de objetivo e insignia otorgada;
  - métrica piloto, chat, invitación nominal, preferencias, borrador del alta y evidencia de comida.
- **Herramienta (B):**
  - inventario (4 reiniciables; Super Admin y coaches excluidos) y respaldo verificado;
  - respaldo desfasado: abortado;
  - sin la confirmación del alcance: no ejecuta;
  - **interrupción dentro de la transacción:** abortada, sin cambios y sin auditoría;
  - **alcance manipulado con el coach y con el Super Admin:** el servidor aborta;
  - **interrupción entre la base y Storage:** `check` la detecta y la misma corrida la completa;
  - repetición: sin efecto.
- **Después (C):**
  - sesión anterior revocada e inicio con la **misma** contraseña;
  - perfil pendiente sin datos visibles;
  - cuentas protegidas intactas e iniciando sesión;
  - lo conservado y lo señalado siguen ahí;
  - restauración exacta, sin disparadores desactivados, y repetirla no tiene efecto;
  - segundo reinicio;
  - alta nueva con el código del coach (mismo coach); repetir el alta y la activación no duplica; nada reciclado.
- **Limpieza (D):** el laboratorio vuelve a su instantánea inicial.

## E. Un atleta existente en revisión (`qa-recorrido-atleta-5d72dc-ee36`)

### E.1 Reinicio, restauración y reinicio

| Hora UTC | Corrida | Resultado |
|---|---|---|
| 18:00:56 | `f75-review-ee36-1` | Se borran 1 foto, 1 programa, 1 sesión, 7 hechos y 7 apariciones de ejercicios, más 3 objetos de Storage. 1 sesión revocada. Cambian 8 de 71 tablas. Credenciales idénticas; cuentas protegidas idénticas (15 sesiones antes y después) |
| 18:01:52 | `f75-review-ee36-restore-1` | **Recuperación:** la instantánea vuelve a ser la original (perfiles y los 3 objetos incluidos). Solo cambia `audit_logs` (+4) |
| 18:03:18 | `f75-review-ee36-2` | Reinicio limpio |

### E.2 La compuerta del alta: hueco encontrado y corregido

- **Base `73c2abd`: 8/15.** El inicio de sesión, la recarga y `/client` sí llevaban al cuestionario, pero 7 enlaces directos
  abrían la app antigua para un atleta sin alta:
  - `/client/arquitecto`, `/client/entrenamiento` y `/client/disciplina`;
  - `/client/insignias`;
  - `/client/womens-performance` y la ruta antigua `/client/hormonal`;
  - `/chat`.

  Por ejemplo, Trainer Pro mostraba «Estructura generada» y «Enviar al coach para auditoría» a un atleta sin coach,
  El Arquitecto mostraba «Acceso restringido» e Insignias mostraba la vitrina.
- **Corrección F7.5.2 (`e5af528`):** compuerta en `ProtectedRoute`, entre el rol y el modo. Un ATHLETE con el alta
  pendiente va a `/client/onboarding`; solo esa ruta lo admite. Al terminar el alta, el portal se abre con la identidad ya
  actualizada (o con una recarga). 4 pruebas unitarias.
- **Candidata: 15/15.** Navegar no cambia el estado del atleta; el cuestionario solo autoguarda su borrador, que es
  comportamiento del producto (`gate-base-ee36.json`, `gate-candidata-ee36.json`).

## F. El lote (9 atletas; `f75-review-lote-1`, 18:13:26 UTC, alcance `6d484017`)

- **Borrado:** programas 5, sesiones 1, hechos 1, Women's 2 (registro y compartición), `daily_logs` 1 y notificaciones 1.
- **Recreados:** 9 perfiles. **Revocadas:** 10 sesiones.
- **Instantánea:** cambian 9 de 71 tablas (auditoría +18); cuentas protegidas idénticas.

## G. Alta nueva: qué recibe el coach en El Arquitecto y en Entrenamiento

**Corrida `8e492f` (18:22–18:25 UTC): 57/57** (`coach-receives-8e492f.txt` y `.json`). Pasos de cada caso, todos por
operaciones del producto:
1. El coach anterior (leído del respaldo) crea una invitación nominal.
2. El atleta entra, llega al cuestionario y hace el alta **por la interfaz**.
3. El coach activa el programa (4 semanas).
4. El atleta responde la encuesta de El Arquitecto **por la interfaz**.
5. Se lee lo que ve el coach en su ficha (pestañas Nutrición y Entrenamiento) y sus avisos.

Hubo un primer intento (`3f4668`) que se detuvo por un error del arnés después del alta del caso 1. Sus datos se
reiniciaron (`f75-review-ee36-3`) y se revocaron sus 2 sesiones.

| Caso | Atleta y coach | El Arquitecto (nutrición) | Entrenamiento | Avisos al coach |
|---|---|---|---|---|
| C1 Ambos | Élite BOTH, coach Élite | **READY**: versión **DRAFT** (origen ATHLETE_PROPOSAL) de **2971 kcal**, P 140 / C 463 / G 62, 21 comidas. El coach ve «Borrador listo para revisar» | El atleta ve en Trainer Pro una plantilla generada en su navegador; en el servidor, rutina NEW sin plan. El coach ve «Atleta no ha generado su matriz base en Trainer Pro.» | Nuevo atleta y propuesta nutricional |
| C2 Nutrición | Ignición NUTRITION, coach Élite | **READY**: DRAFT de **2431 kcal**, P 156 / C 312 / G 62, 21 comidas. «Borrador listo para revisar» | Programa sin entrenamiento; la pestaña Entreno del coach muestra el mismo mensaje que C1 | Nuevo atleta y propuesta nutricional |
| C3 Entrenamiento | Ignición TRAINING, coach Ignición | Sin encuesta (programa de solo entrenamiento) | Igual que C1 | Nuevo atleta |
| C4 Alergia | Élite BOTH, coach Élite; alergia «Kiwano» | **REVIEW_REQUIRED**: falta `allergyClarification`; sin versión ni cifras. El coach ve «Ficha de revisión (sin cifras)» y «Kiwano» | Igual que C1 | Nuevo atleta y propuesta nutricional |
| C5 Coach Ignición | Ignición NUTRITION, coach Ignición | **BLOCKED** (`COACH_READ_ONLY`), sin cifras. El coach ve «Bloqueada» y «El plan del coach (Ignición) solo permite consultar la nutrición.» | Programa sin entrenamiento; la pestaña Entreno del coach muestra el mismo mensaje que C1 | Nuevo atleta |

- **Alimentos del borrador (C1 y C2):** pechuga de pollo cocida, avena seca, banano crudo, yogur griego natural sin grasa,
  lentejas cocidas y arroz blanco cocido. Salen de la encuesta: «Pollo, arroz, avena, lentejas, plátano, yogur», 3 comidas
  al día, actividad moderada y 4 sesiones.
- **Avisos al coach:**
  - el de alta es «¡Nuevo Atleta en Sala de Espera!»; el Super Admin recibe además «New athlete registered»;
  - el de propuesta, «Propuesta nutricional por revisar», solo llega si la propuesta es elegible (no en C5);
  - el atleta recibe «Programa actualizado» al activarse su programa.

### G.1 Nada reciclado y sin duplicados (5/5)

- El alta usa la invitación (ACCEPTED), el plan de la invitación y el **mismo coach** que antes del reinicio.
- Nombre y medidas nuevos, rutina NEW sin plan y 0 sesiones o hechos. Ningún programa anterior; antes del reinicio, C1
  tenía una rutina APPROVED.
- **Repetir:**
  - repetir el alta: `409 ONBOARDING_ALREADY_COMPLETED`, sin cambios;
  - segunda activación: `GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS` (un solo programa);
  - recargar El Arquitecto: una sola propuesta y una sola respuesta de la encuesta.

### G.2 Qué es automático, qué revisa el coach y qué activa el plan

| | Nutrición (El Arquitecto) | Entrenamiento |
|---|---|---|
| **1. Preparación automática** | Al guardar la encuesta, un disparador del servidor crea la propuesta y avisa al coach si es elegible. Hace falta coach Evolución o Élite, programa con nutrición activo y asignación coherente; si no, queda BLOCKED con el motivo. Después, **el navegador del atleta** la calcula: READY con una versión DRAFT con kcal, macros, comidas y alimentos, o REVIEW_REQUIRED si falta un dato (por ejemplo, una alergia no reconocida) | **No hay preparación en el servidor.** Trainer Pro enseña al atleta una plantilla calculada en su navegador, que solo usa el entorno (gimnasio o casa) y si el plan es Élite; no usa las respuestas del cuestionario. No se guarda nada hasta que el atleta pulsa «Enviar al coach para auditoría», que guarda el plan y pone la rutina en PENDING_AUDIT |
| **2. Revisión del coach** | El coach revisa, edita y aprueba la versión DRAFT; si hay REVIEW_REQUIRED, aclara antes. Un coach Ignición solo consulta | El coach audita la rutina enviada y la aprueba (APPROVED). Si no hay rutina, ve «Atleta no ha generado su matriz base en Trainer Pro.»; un coach Evolución o Élite puede «Preparar rutina desde biblioteca» a mano (Ignición, no) |
| **3. Activación** | El **programa** lo activa el coach (tier, foco y duración); sin programa con nutrición no hay propuesta. El **plan nutricional** rige cuando el coach aprueba la versión | La rutina rige cuando el coach la aprueba (APPROVED) |

**Pasos que necesitan la app abierta o una acción del coach:**
- **Activar el programa:** acción del coach. Hasta entonces el atleta queda en la sala de espera y no hay propuesta
  nutricional.
- **Calcular la propuesta:** necesita un navegador.
  - Si la app se cierra antes, la propuesta queda **PENDING**.
  - Se completa cuando el atleta vuelve a abrir su portal o El Arquitecto (`recoverPendingProposal`).
  - El navegador del coach solo la prepara después de aprobar un cambio de objetivo o una reevaluación con nutrición
    (`generateAfterRevision`).
  - No hay ningún proceso del servidor que la complete.
- **Rutina:** necesita que el atleta la envíe desde Trainer Pro, o que un coach Evolución o Élite la prepare desde la
  biblioteca.
- **Alergia no reconocida:** la propuesta queda en revisión, sin cifras, hasta que el coach la aclare.

**El hueco en Entrenamiento:**
- **La base del cuestionario** (objetivo, lesiones, medidas) queda en el perfil y la ve el coach.
- **Borrador de rutina:** no existe hasta que el atleta envía la plantilla genérica o el coach la arma.
- **Plan aprobado:** solo existe tras la auditoría del coach.

Ningún paso convierte de forma automática las respuestas del cuestionario en un borrador de rutina para el coach.
Decisión D4.

## H. Verificación final y limpieza

### H.1 El lote completo en el navegador: 132/132

Los 10 atletas, en el estado final (`gate-lote-final.txt` y `.json`):
- llegan al cuestionario, paso 1 y vacío, al entrar y al recargar, y desde las 8 rutas;
- ningún token queda en la barra de direcciones;
- ninguno cambia de estado y ningún atleta queda con sesión abierta;
- 0 errores de página y 0 peticiones a producción.

El cuestionario autoguardó un borrador por atleta; después se borraron los 10, por recuento exigido.

### H.2 Cuentas protegidas: 81/81 (`gate-protegidas.txt` y `.json`)

Super Admin y los 12 coaches, todos ACTIVE:
- entran en **su** panel (`/super-admin` o `/coach`, armazón del Command Center visible; el coach, con su indicador de
  plazas);
- abrir `/client` no los lleva al cuestionario;
- leyendo con **su propio token** (RLS), conservan rol, estado y plan de licencia;
- el Super Admin ve los 10 perfiles de atleta y cada coach 0: los asignados, que no vuelven hasta la nueva alta.

Sesiones cerradas al terminar: instantánea sin cambios y 15 sesiones protegidas, como al principio.

### H.3 Limpieza de los datos de la prueba de casos

1. **Reinicio de los 5 atletas** con la herramienta (`f75-review-casos-1`, 18:35:43 UTC, alcance `52f82e62`):
   - se borran programas 5, nutrición 216 filas, encuestas 9, propuestas 4, fotos 5 y avisos al atleta 5;
   - se recrean 5 perfiles;
   - repetirla no vuelve a aplicar.

   Primera prueba de la herramienta sobre altas completas con nutrición, invitaciones y avisos: el inventario los señaló y
   la transacción no tocó nada ajeno.
2. **Residuos compartidos de las dos corridas**, borrados en una transacción con ids explícitos, criterios redundantes y
   recuentos exigidos:
   - 6 invitaciones nominales;
   - 15 avisos a coaches y Super Admin (12 de nuevo atleta y 3 de propuesta);
   - 4 filas de `user_preferences` que creó el alta.

   La fila previa de preferencias se devolvió a su valor exacto de la copia completa. Para que no se reescribiera
   `updated_at`, el disparador `trg_validate_user_preferences` se desactivó **solo dentro de esa transacción** y se
   repitieron a mano sus validaciones. La huella de la tabla es igual a la de antes de los casos.
3. **Resultado frente a la instantánea anterior a los casos:**
   - solo cambian `audit_logs` (+12, auditoría de los reinicios) y el borrador del alta que dejó la verificación de E.2
     (−1);
   - perfiles, avisos, invitaciones y preferencias son idénticos.

### H.4 Estado final de revisión (18:49:19 UTC)

- **Instantánea:** 71 tablas y 1498 filas, historial 106, mismo `fn_hash` y 13 cuentas protegidas idénticas.
- **Sesiones:** 15 protegidas (como al principio) y 0 de los atletas.
- **Efecto total de F7.5 frente al principio** (`snapshots.txt`):
  - los 10 atletas en alta pendiente, con sus datos de prueba borrados (B);
  - `audit_logs` de 12 a 48 filas, que corresponden a las corridas de `reset-runs-audit.txt`;
  - Storage de 6 a 3 objetos: los 3 de ee36; los de marca, intactos.

## I. Recuperación de un caso

- **Procedimiento:** manual §6. Se lanza `restore` con el respaldo de la corrida.
- **Comprobado en revisión** (E.1) con estado exacto: instantánea igual a la original salvo la auditoría.
- **Comprobado en Docker:** C.08–C.12.
- **Respaldos de cada corrida de revisión:** `C:\Users\diego\genesis-backups\review-f75-*`.

## J. Observaciones

1. **Aviso «nuevo atleta» sin `resource_id`.** Ahora el inventario lo señala de forma aproximada, por coach y nombre (F7.5.3).
2. **Inicio de sesión de F7.2b.** La pantalla de acceso (`/`) ignora por diseño los inicios que llegan antes de montarse, y un
   usuario con sesión que abre `/` ve el formulario. Los arneses entran por `/client`. Queda registrado, sin cambios en
   F7.5.
3. **Texto mal codificado en un archivo de migración.** `20261130120000_genesis_athlete_nominal_invitation.sql` contiene
   dos cadenas doblemente codificadas en el aviso al coach: `Â¡Nuevo Atleta…` y `biometrÃ­a`.
   - Revisión registra esa migración con otra versión (`20261129025057`).
   - La función viva (`complete_athlete_onboarding`) produce el texto correcto.
   - Es previo a F7.5; no se cambió.
4. **Preferencias.** El disparador de `user_preferences` fija `updated_at` en cada actualización. Por eso devolver una fila a
   su valor exacto exige el paso de H.3.

## K. Decisiones para Diego

**D1 · Reinicio en producción (no ejecutado)**

Antes de escribir allí hay que presentar el proyecto exacto, el recuento, los datos y el respaldo verificado, y esperar la
confirmación de ese lote. Esta sesión no lee producción, así que faltan pasos:
- **Proyecto:** `kfcprkjhlcimdfcxputm`.
- **Alcance:** Diego define qué atletas de producción son de prueba, con patrones o lista.
- **Inventario:** autorizar un inventario de **solo lectura** en producción para traer el recuento, los datos por área y lo
  que se señala. Después, un respaldo verificado con Storage.
- **Herramienta:** hoy rechaza producción. Admitirla es un cambio de código propio de ese lote.
- **Esquema:** producción está en el historial 95 (F5), sin las tablas de F6–F7.4. La herramienta compara su lista con el
  catálogo vivo y se detendría. Producción tiene que llegar antes al mismo esquema (D2), o la herramienta necesitaría una
  lista propia.
- **Orden recomendado:** publicar F6–F7.5 (cuestionario de F7.4 y compuerta de F7.5.2) **antes** de reiniciar en
  producción. Si no, los atletas reiniciados harían el alta de F5 y los enlaces directos no los llevarían al alta.

**D2 · Publicación**

F7.5.2 cambia `src/`. Producción sirve F5 (`main` = `1063cd0`); F6–F7.4 están integradas solo en `develop`, sin push.
Publicar F7.5 va con la publicación de esas fases, en su propio lote.

**D3 · Re-vincular al coach en producción**

- **Opción A, códigos genéricos del coach:** el atleta escribe el código en el alta.
- **Opción B, invitación nominal:** funciona en el servidor y se probó aquí, pero la pantalla del coach está apagada
  (`VITE_COACH_ATHLETE_INVITATIONS`). Activarla es un cambio aparte.

Decidir qué camino usarán los coaches para recuperar a sus atletas reiniciados.

**D4 · Generación automática de rutinas (hueco de G.2)**

- **Opción a:** mantener el flujo actual (el atleta envía la plantilla de Trainer Pro y el coach la audita) y explicárselo a
  los coaches.
- **Opción b:** un encargo nuevo que genere en el servidor un **borrador** de rutina desde el cuestionario (objetivo,
  lesiones, sesiones y entorno) para que el coach lo revise y apruebe.
- **Opción c:** que el coach Evolución o Élite parta de la biblioteca, como ya puede hacer.

No se implementó nada en F7.5.

## L. verify, espacios y commits

| Commit | Qué | Verificación |
|---|---|---|
| F7.5.1 `73c2abd` | Herramienta, biblioteca, ensayo y 14 unitarias | `npm run verify` 334/334; ensayo 61/61 |
| F7.5.2 `e5af528` | Compuerta del alta pendiente y su arnés | `npm run verify` 338/338; base 8/15 → candidata 15/15 |
| F7.5.3 `0b7e8be` | Arnés de casos, fase de cuentas protegidas y señal del aviso «nuevo atleta» | `npm run verify` 338/338 (eslint, scripts, unitarias y compilación); `git diff --check` limpio |
| F7.5.4 | Este informe, manual, checkpoint, evidencia, mapa y continuidad | `git diff --check a535673..HEAD` limpio; evidencia saneada: 0 secretos, 0 UUID, 0 correos y 0 referencias a producción |

La corrida `f75-review-casos-1` usó la herramienta de `e5af528` más la señal del inventario que luego entró en F7.5.3. Esa
señal solo cuenta y no cambia el reinicio.

## M. Evidencia (`docs/audits/f7-5-december/`)

- `lab/rehearsal-7cceac.txt`: ensayo Docker 61/61.
- `review/inventory-before.txt`: recuento objetivo e inventario inicial.
- `review/reset-runs-audit.txt`: corridas registradas en `audit_logs` (commit de la herramienta, alcance, sha256 del
  respaldo y recuentos).
- `review/snapshots.txt`: instantáneas s0–s11 y sus diferencias.
- `review/gate-base-ee36.json` (8/15) y `review/gate-candidata-ee36.json` (15/15).
- `review/coach-receives-8e492f.txt` / `.json`: 57/57.
- `review/gate-lote-final.txt` / `.json`: 132/132.
- `review/gate-protegidas.txt` / `.json`: 81/81.

Las capturas de pantalla quedan fuera de Git, en `.lab/f75/review/` de la copia.

## N. Pendiente

- **Revisión y aceptación de Diego.** Después:
  - integración local en `develop` con `--ff-only`;
  - `npm run verify` y `git diff --check`;
  - etiqueta `f7-5-closed`.
- **Decisiones D1–D4.**
- **Si Diego quiere ver el alta de un atleta reiniciado:** preparar una revisión visual contra revisión, con cuentas
  sintéticas y contraseña conocida, y limpiarlas después.
