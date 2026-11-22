# F1.2 / F1.3 / F4.2 — Alta desde el panel del coach, programa asignado y continuidad del atleta (revisión y contrato para decisión)

Fecha: 21 nov 2026 (UTC). Rama `integration/f5-2-a25`, sobre `5432a82`. **Revisión y contrato: no se cambió ninguna función, política, migración, pantalla ni dato; no hay push, despliegue, SQL remoto ni cambios en Netlify.** Requisitos de partida: mapa maestro (F1.2/F4.2 «Alta y programa acordado»; «Continuidad del atleta»; ruta 3). Marcas: **[R]** confirmado leyendo código o migraciones; **[P]** observado con cuentas ficticias en `genesis-a25` (`npm run lab:a25:f12`, 45 comprobaciones, repetido; nada se modifica: los atletas de prueba se borran y el laboratorio queda como estaba). F5 sigue pausada en P3-base, trozo 2.

Límites de la evidencia: el alta completa (`complete_athlete_onboarding`) **no** se ejecutó en local porque exige tres objetos reales en Storage (`athlete_evidence`) y el laboratorio no tiene `storage.objects`; se confirma por código. El disparador de alta de Auth no existe en el laboratorio: se instaló un instante con el nombre y la función del remoto (`on_genesis_auth_user_created` → `private.handle_genesis_auth_signup`, *AFTER INSERT*, deducido porque la función inserta filas con clave foránea a `auth.users`) y se retiró de inmediato. La función Edge `genesis-athlete-boundary` no se ejecutó en local. No se consultó ningún proyecto remoto.

## 1. Cómo se da de alta hoy un atleta
| Paso | Quién | Dónde | Resultado |
|---|---|---|---|
| 1 | **Super Admin** | `SuperAdminDashboard` (aprobación del coach: `invite_code_ignicion = IGN-n`, `…evolucion = EVO-n`, `…elite = PRO-n`; también editables) [R] | El coach recibe **tres códigos de invitación fijos, uno por plan** (el de Élite solo vale si el coach es Evolución o Élite) |
| 2 | **Coach** | `CoachDashboard`: muestra y copia los códigos («Comparte estos códigos únicos con tus clientes. Al ingresarlos en su registro, se vincularán a tu Roster») [R] | «Invitar» = compartir un código por su propio canal. **No** hay formulario de alta, ni invitación por correo, ni invitación nominal; el coach no puede crear ni regenerar códigos |
| 3 | **Atleta** | `/register/athlete` (`RegisterAthlete`): correo y contraseña propios; metadatos `genesis_registration_type: ATHLETE` [R] | El disparador crea `users_master` (ATLETA, ACTIVO) y `athletes_profile` **sin coach, sin onboarding y sin programa** [P: T0.1]. **El coach no ve a este atleta** [P: T0.2] |
| 4 | **Atleta** | `/client/onboarding`, paso 1: introduce el código → función Edge `RESOLVE_COACH_INVITE` → `genesis_athlete_resolve_coach_invite` | Devuelve coach y plan del código; **no vincula** [P: T0.3]; un código inexistente no resuelve [P: T0.4] |
| 5 | **Atleta** | `/client/onboarding`, resto: borrador (`SAVE_ONBOARDING_DRAFT`), datos biométricos, **3 fotos** semana 0 y aceptación legal → `COMPLETE_ONBOARDING` → `genesis_athlete_complete_onboarding` → `complete_athlete_onboarding` [R] | **Único momento en que se vincula**: `athletes_profile.coach_id` = coach del código, `b2c_plan` = plan del código, `is_onboarded` = verdadero, `program_start_date` = nulo; crea la fila de fotos de la semana 0, avisa al coach («¡Nuevo Atleta en Sala de Espera!») y a los Super Admin. **No crea programa** |
| 6 | **Coach** | `CoachDashboard`: el atleta aparece en el roster; sin programa se rotula «En Sala de Espera»; desde la ficha activa el programa [R] | Ver §2 |
**Acceso:** las RPC de alta no son ejecutables por el atleta ni por el coach por la API directa (`authenticated` sin `EXECUTE`; solo `service_role`); el navegador solo llega por la función Edge [P: T0.5–T0.6]. El coach tampoco puede vincular a un atleta sin coach con su propia cuenta [P: T0.7].
**Qué puede hacer hoy el coach desde su panel:** ver y copiar sus tres códigos; listar su roster; abrir la ficha; activar el programa; aprobar o editar la rutina (editar es solo Élite). **Qué no puede:** crear o invitar a un atleta por nombre o correo, ver registros pendientes aún sin vincular, saber si un código se usó, generar o revocar códigos, cambiar de coach a un atleta.
**Qué requiere acción del atleta:** registrarse con sus credenciales, introducir el código, completar biometría, fotos y aceptación legal. **Credenciales:** ya son siempre del atleta (autorregistro): el requisito «completa el registro con sus propias credenciales» **se cumple hoy**; lo que falta es que el coach **inicie** el alta.
**Riesgos del diseño actual [R]:** el código es genérico, reutilizable y no está ligado a ninguna persona (quien lo tenga se vincula; no hay consumo ni caducidad); el panel muestra un código derivado `IGN-<coach_code>` aunque no esté guardado (no sería válido).

## 2. Programa propio de 1, 4, 6, 8 o 12 semanas
**Confirmado por código [R] y observado en local [P]** (`genesis_coach_activate_athlete_program`, `ClientProfile` «Configurar programa»):
- Solo el **coach asignado** activa el programa (otro coach: `COACH_NOT_ASSIGNED`; el propio atleta: `ACTOR_FORBIDDEN`) [P: T2.1–T2.2]; el atleta debe haber completado el alta (`ATHLETE_NOT_READY`) [P: T2.5].
- Paquete limitado por el plan del coach (un coach Ignición no asigna Élite) y enfoque por paquete: Ignición = entrenamiento **o** nutrición; Evolución/Élite = ambos [P: T2.3–T2.4].
- Inicio = ahora; fin = inicio + duración, calculado por el servidor; un solo programa abierto por atleta (`SCHEDULED`/`ACTIVE`/`PAUSED`/`PENDING_ACTIVATION`) [P: T1.c–T1.d].
- **Duración: la pantalla ofrece un número libre (1–1200) y una unidad (días, semanas, meses, años), con 4 semanas por defecto; el servidor acepta lo mismo.** 1, 4, 6, 8 y 12 semanas funcionan [P: T1.1–T1.12], pero **también 3 semanas, 13 semanas, 10 días, 2 meses, 1 año y 1200 años** [P: T1.a]; solo rechaza 0, más de 1200, unidad desconocida o nula [P: T1.b]. **Brecha: no existe la lista cerrada 1/4/6/8/12 semanas.**
- **La rutina no la prepara el coach desde cero [R]:** el motor `generateWeeklyRoutine` la genera en el dispositivo del atleta (Trainer Pro), el atleta la envía a auditoría y el coach la aprueba; la **edición** de la matriz es exclusiva de coaches Élite (los demás ven «Override Bloqueado») y solo existe si el atleta ya la generó («Atleta no ha generado su matriz base en Trainer Pro»). Programa (paquete, enfoque, duración) y rutina (`training_plan`) son cosas distintas y hoy no se vinculan.

## 3. Matriz de continuidad
Resumen: la cuenta, el historial del atleta y el acceso de lectura **no** dependen del programa; el **registro de sesiones**, la **activación de un programa nuevo** y el **informe del coach** sí. Todo lo de «Comportamiento actual» es observado [P] salvo indicación.
| Evento | Cuenta | Programa | Historial que ve el atleta | Coach saliente | Coach entrante / coach asignado | Informe de entrenamiento del coach |
|---|---|---|---|---|---|---|
| **Vencimiento** (la fecha de fin pasa) | Sin cambio | **Conserva el estado `ACTIVE`**: no existe transición automática a `EXPIRED` (T3.2). Las funciones de nutrición lo tratan como vencido por fecha; `ClientDashboard` lo marca vencido por fechas [R] | Puede leer todas sus sesiones (T3.7); **no puede registrar nuevas** (T3.3); la referencia de progreso de Trainer Pro queda vacía | — | El panel lo sigue rotulando «Activo / Auditado» (solo mira el estado, no la fecha) (T3.5) | **Vacío** (solo muestra el programa activo vigente) aunque el coach sí puede leer las sesiones en la base de datos (T3.6) |
| **Renovación** | Sin cambio | **Bloqueada** mientras el vencido siga `ACTIVE` (`OPEN_PROGRAM_EXISTS`) (T3.4); y la pantalla ni muestra el formulario porque ve un programa abierto [R]. Solo funciona si alguien pone el estado en `EXPIRED` fuera de la aplicación (T3.8); entonces queda una fila nueva y la anterior | Conserva todo lo anterior | — | Activa el nuevo programa si se desbloqueó | **Solo el programa nuevo**: 0 sesiones; la del programa anterior sigue en la base de datos pero no se muestra (T3.9) |
| **Cambio de coach** | Sin cambio; el atleta sigue leyendo programa e historial (T4.5) | **No existe función ni pantalla**: `coach_id` solo lo escribe el alta (T4.1); por SQL cambia el coach pero el **programa abierto conserva el coach anterior** (T4.4) | Lee todo; **no puede registrar sesiones** hasta que haya un programa del coach nuevo (T4.6) | **Pierde** perfil, programa y las sesiones que él mismo creó (T4.2) | **Gana** perfil, programa y todo el historial, incluido lo del anterior (T4.3); **no puede crear un programa propio** mientras el anterior siga abierto (T4.7) | **Vacío para el entrante** (filtra por su `coach_id`; el programa es del anterior) aunque puede leer las sesiones (T4.8) |
| **Baja de plan** (bajar `b2c_plan`) | Sin cambio | El coach asignado **puede bajar el plan por la API sin tocar el programa** (T5.1) → el plan del atleta (p. ej. Ignición) y el paquete del programa (Élite/ambos) quedan **inconsistentes** (T5.2) | Conserva historial; **el entrenamiento sigue funcionando** porque depende del programa, no del plan (T5.3) | Conserva acceso si sigue asignado | Igual | Sin cambio |
| **Baja de cuenta** (suspensión) | `SUSPENDED` | **Sigue abierto** (bloquea cualquier renovación) | No puede registrar (T5.4); la baja definitiva (borrado) puede purgar el historial por diseño [R] | Conserva la lectura mientras siga asignado (T5.5) | — | Sin cambio |
**Decisiones de producto pendientes (no tomadas por el sistema):**
| Evento | Decisión |
|---|---|
| Vencimiento | ¿Transición automática a `EXPIRED` (y cuándo: al vencer, o con un periodo de gracia)? ¿Qué ve el atleta vencido: solo lectura del historial, sin Trainer Pro de captura? ¿Se avisa al coach y al atleta antes de vencer? |
| Renovación | ¿Renovar = programa nuevo (fila nueva, lo actual) o extender el actual? ¿Con las mismas condiciones o permitiendo cambiar duración/paquete? ¿Quién la inicia (coach, atleta con pago)? |
| Cambio de coach | ¿Quién lo ejecuta (Super Admin, coach entrante con aceptación del saliente, el atleta)? ¿Qué pasa con el programa abierto (reasignar su coach, cerrarlo y crear uno nuevo)? ¿El saliente conserva lectura de lo que él registró (ligado al consentimiento del atleta, como D3-a de F5)? ¿Qué ve el coach entrante del historial anterior? |
| Baja de plan | ¿La baja es un programa nuevo de menor paquete (coherente) o un cambio directo? ¿Qué módulos pierde el atleta y qué conserva? ¿Se bloquea el cambio directo de `b2c_plan` por el coach? |
| Baja de cuenta | ¿Se cancela el programa abierto? ¿El coach conserva acceso a una cuenta suspendida? ¿Qué se purga y qué se conserva en la baja definitiva? |
| Informe de entrenamiento (D7) | Hoy muestra solo el programa activo vigente del coach actual. Decidir si debe mostrar programas anteriores y los de un coach previo, y con qué permisos (la política de lectura ya lo permite al coach asignado actual). |

## 4. Brechas ordenadas por impacto
| Id | Brecha | Evidencia | Impacto |
|---|---|---|---|
| **G1 (resuelta en local, ver `GENESIS_F1_3_RENOVACION_PROGRAMA.md`)** | **Un programa vencido por fecha sigue `ACTIVE`: no se puede renovar ni la pantalla ofrece hacerlo; el panel del coach lo muestra «Activo»** | T3.2, T3.4, T3.5 | **Defecto de continuidad que aparece al primer vencimiento** (p. ej. a las 4 semanas); independiente del alta |
| G2 | No existe el alta iniciada por el coach (códigos genéricos por plan, reutilizables, sin identidad del atleta; registros sin vincular invisibles para el coach) | §1, T0.2, T0.3 | Requisito F1.2 no cubierto |
| G3 | La duración no se limita a 1/4/6/8/12 semanas | T1.a | Requisito de producto no cubierto |
| G4 | El coach no prepara la rutina desde cero (la genera el atleta; edición solo Élite) | §2 [R] | Requisito «plan que él prepara» solo parcial |
| G5 | No existe el cambio de coach; el programa y las sesiones conservan el coach anterior y el atleta queda sin poder registrar | T4.1–T4.8 | Continuidad rota si se cambia de coach |
| G6 | La baja de plan por la API no ajusta el programa | T5.1–T5.2 | Datos inconsistentes |
| G7 | El informe de entrenamiento depende del programa activo y del coach actual | T3.6, T3.9, T4.8 | Informe vacío tras vencer, renovar o cambiar de coach |
| G8 | El código de invitación es reutilizable y sin caducidad; el panel puede mostrar un código derivado no válido | §1 [R] | Riesgo de uso indebido y confusión |

## 5. Cambio mínimo propuesto para el alta iniciada por el coach (primer cambio implementable)
**Objetivo:** que el coach inicie el alta desde su panel y el atleta complete el registro con sus propias credenciales, sin tocar el motor de programas ni el flujo de onboarding existente.
**Invitación nominal de un solo uso**, reutilizando todo lo demás (registro propio, `RESOLVE_COACH_INVITE`, `COMPLETE_ONBOARDING`, «Sala de Espera»):
1. **Datos (migración nueva, sin tocar tablas existentes):** tabla `coach_athlete_invitations` (`id`, `coach_id`, `invited_email` normalizado, `package_tier`, `code_hash` (no se guarda el código), `status` PENDIENTE/ACEPTADA/REVOCADA/CADUCADA, `expires_at` (propuesta: 7 días), `created_by`, `accepted_user_id`, `accepted_at`), RLS de lectura solo para su coach (y Super Admin), sin escritura directa.
2. **RPC del coach:** `genesis_coach_create_athlete_invitation(correo, paquete)` (autoridad del coach y límites de paquete como en la activación; evita duplicados pendientes para el mismo correo) que devuelve **una sola vez** el código/enlace para que el coach lo comparta; `genesis_coach_revoke_athlete_invitation(id)`.
3. **Servidor (misma frontera):** `resolve_coach_invite` y `complete_athlete_onboarding` aceptan, además de los códigos por plan actuales, un código de invitación nominal: valida estado, caducidad y que el correo de la sesión coincida con el invitado; **al completar el alta marca la invitación ACEPTADA en la misma transacción** (un segundo uso se rechaza).
4. **Interfaz:** en `CoachDashboard`, «Invitar atleta» (correo y paquete), lista de invitaciones (pendiente, aceptada, caducada, revocar) y copiar el enlace; `RegisterAthlete` acepta `?invite=` y lo precarga en el paso 1 del onboarding. **Sin envío de correo** (el coach comparte el enlace por su canal; evita nueva infraestructura).
5. **Compatibilidad:** los códigos genéricos por plan **siguen funcionando** durante la transición (su retiro es una decisión posterior); detrás de una compuerta de compilación apagada por defecto como la de Trainer Pro.
**Pruebas de aceptación (local, cuentas ficticias):**
| Id | Caso | Resultado esperado |
|---|---|---|
| AC1 | El coach crea una invitación (correo + paquete) | Queda PENDIENTE y solo ese coach la ve; otro coach y el atleta no |
| AC2 | Un coach Ignición intenta invitar a Élite; correo inválido; duplicado pendiente | Rechazo con su código, sin filas nuevas |
| AC3 | El atleta se registra con **sus** credenciales y usa el código de la invitación | Se resuelve a ese coach y paquete; **no** se vincula hasta completar el alta; el coach nunca ve ni establece la contraseña |
| AC4 | El atleta completa el alta (biometría, 3 fotos, legal) con el código | Queda vinculado con el paquete invitado; la invitación pasa a ACEPTADA; aparece en la «Sala de Espera» y el coach recibe el aviso |
| AC5 | Reutilizar el mismo código, un código caducado, uno revocado, o un correo distinto del invitado | Rechazados; sin vinculación |
| AC6 | Antes de completar el alta el coach ve solo la invitación pendiente | Sin datos personales del atleta |
| AC7 | Los códigos genéricos por plan siguen funcionando con la compuerta apagada o encendida; con la compuerta apagada no hay pantalla de invitaciones | Sin regresión del alta actual |
| AC8 | Acceso: el atleta no puede ejecutar ni leer las RPC/tabla de invitaciones por la API directa | `authenticated` sin `EXECUTE`/escritura; solo la frontera |
| AC9 | Alta completa en el laboratorio | **Requiere fixtures de Storage** (3 objetos en `athlete_evidence`) y la función Edge o su equivalente; hoy no están en `genesis-a25` |
**Segundos cambios independientes (en este orden de urgencia):** (1) **G1**: transición de vencimiento y renovación, el más urgente porque rompe una continuidad que ya existe; (2) G3: lista cerrada 1/4/6/8/12 semanas en pantalla y en servidor; (3) cambio de coach y baja de plan según las decisiones de §3; (4) rutina preparada por el coach desde cero (G4).

## 6. Decisión concreta que debe tomar Diego antes de implementar
**¿Se aprueba la «invitación nominal de un solo uso, atada al correo del atleta, con caducidad de 7 días, creada por el coach desde su panel, sin envío de correo y con los códigos genéricos por plan funcionando durante la transición»?** Si se aprueba, solo faltan estos valores (recomendados entre paréntesis): caducidad (7 días); vínculo al correo (sí, para que un enlace filtrado no sirva a otra persona); si el coach elige el paquete al invitar (sí, limitado por su plan); y cuándo retirar los códigos genéricos (decisión posterior, no bloquea).
**Alternativas** si no: (B) invitación de un solo uso **no** atada al correo; (C) mantener los códigos genéricos y solo añadir al panel una lista de altas vinculadas.
**Aparte, recomiendo decidir ya el G1** (transición de vencimiento y renovación): hoy el primer programa de 4 semanas que venza no se podrá renovar desde la aplicación.

## 7. Pendiente
La ejecución del alta completa en local (fixtures de Storage), la comprobación en el entorno alojado (F5 sigue pausada en P3-base, trozo 2), las decisiones de §3 y §6, y el informe de entrenamiento (D7).

**Actualización:** G1 se resolvió en local con la renovación desde la ficha (migración `20261128120000`, 43 pruebas de servidor y 16 de pantalla). El comportamiento descrito en la matriz de §3 para vencimiento y renovación corresponde a la línea base **anterior** a ese cambio; `npm run lab:a25:f12` conserva esa línea base. Siguen abiertos el cierre automático por tiempo, el roster que rotula «Activo» un programa vencido, G2–G8 y las decisiones de §3 y §6.
