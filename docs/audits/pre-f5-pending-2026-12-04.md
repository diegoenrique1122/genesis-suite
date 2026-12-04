# Aceptación previa a F5: credenciales de Google, recorrido autenticado y push

Fecha: 4 de diciembre de 2026 (UTC), después de PR #5 y PR #6. Roles: QA y Continuidad (antes, Seguridad).
**F5 no se ha iniciado.** El piloto completo no se declara aceptado. Continúa `post-cloudflare-closure-2026-12-04.md`.
Evidencias redactadas: `docs/audits/pre-f5-pending-2026-12-04/`.

Estados:
- **VD**: verificado directamente.
- **CD**: confirmado por Diego.
- **AR**: aceptado en revisión.
- **PEND**: pendiente.
- **NA**: no aplica.
- **LAE**: limitación aceptada expresamente por Diego.

Preparar instrucciones o herramientas no cuenta como prueba ejecutada.

## 0. Resumen

| Tema | Estado | Qué falta |
|---|---|---|
| A1 · clave del servidor IA | **VD eliminada en Google** (Codex, `cfb1328`) | Nada. No restaurarla |
| A2 · valor del paquete antiguo de Netlify | **No localizada como clave activa** | Evidencia de la sección 3.2, o aceptación del riesgo residual |
| Recorrido autenticado (9 puntos) | **PEND**: preparado, sin ejecutar | Que Diego lo haga, un paso cada vez |
| Push en producción | **PEND**. La vía de prueba individual está **AR** en revisión; en producción no existe | Aprobación de la publicación PUSH-ST y prueba en su dispositivo, o LAE |
| Veredicto | **NO LISTO PARA F5** | Sección 11 |

## 1. Estado de partida verificado

| Referencia | Comprobado |
|---|---|
| `main` | `7d4a1c5` (merge de PR #6, solo documentación). Producto: merge de PR #5 `375f10a` |
| Producción servida | `version.json`: `7d4a1c5`, `target production`, Supabase `kfcprkjhlcimdfcxputm`, banderas Trainer Pro V2 e invitaciones en `false`, `push_public_key: true` |
| Producción, base de datos | Historial 89; la última es D13 `20261204031242`. Nada cambió en este bloque: solo lecturas |
| Revisión | Sirve `37b6d26`; Supabase `tmavvpogmyhecocmhrtz`, sin VAPID ni despacho push. Historial 94 → **95** (PUSH-ST, sección 5.3) |
| Ramas de este bloque | `docs/pre-f5-pending-20261204` (este informe) y `feat/push-self-test-20261204` (`49eb798`, `b734362`), publicadas sin PR |

## 2. Matriz de cierre

| Pendiente | Estado real | Acción de este bloque | Evidencia | Intervención requerida |
|---|---|---|---|---|
| A1 · Clave del servidor | **VD**: eliminada en Google; función y secreto retirados de Supabase | Ninguna (no se repite) | `google-ia-retirement-codex-2026-12-04.md` | Ninguna |
| A2 · Valor del paquete de Netlify | **No localizada como clave activa** en los 5 proyectos accesibles | Incertidumbre concreta y evidencia que la resuelve (sección 3.2) | ídem; `google-keys-exposure.txt` | Diego: aportar esa evidencia o aceptar el riesgo |
| B · Recorrido autenticado | **PEND** | Observador con comprobación de identidad; matriz de 9 puntos (sección 4) | `owner-session-observer-selftest.json` | Diego: recorrerlo |
| C · Push | **PEND** en producción; vía de prueba **AR** | Vía PUSH-ST creada, probada en Docker y revisión, y candidata para producción (sección 5) | `push-self-test-review.txt`, `push-contract.txt`, `push-inventory-diego.txt` | Diego: una confirmación (sección 10) |
| P1 · Suscripciones heredadas de Netlify | **VD**, sin cambios: la única activa de Diego es `e2f00e93` | Lectura nueva; nada modificado | `push-inventory-diego.txt` | Diego: incluida en la confirmación de push |
| O2 · Alta sin confirmar el correo | Comportamiento **VD**; decisión **PEND** | Sin cambios (sección 6) | `o2-auth-settings.txt` | Diego decide; no bloquea F5 |
| E1 · Exportaciones solo en español | **VD** por código | Observación previa, no regresión | sección 4 | Diego decide si entra en alcance |
| Numeración de F5 | **VD** documental | Reconciliación y alcance (sección 7) | sección 7 | Diego: decisiones de F5 |

## 3. Google

### 3.1 A1 · Clave del servidor IA: eliminada (VD)

Por petición expresa de Diego, Codex la eliminó (`cfb1328`):
- Clave «Gemini API Key», proyecto `gen-lang-client-0570973342` («Proyecto de Genesis»), identificada por SHA-256
  `ea1a53962efa…`.
- Se eliminó en APIs y servicios → Credenciales.
- Ya no aparece en la lista activa y figura en «Credenciales borradas» con fecha 4 dic 2026.
- Se puede restaurar durante 30 días. **No restaurarla.**

Además, la función `generate-athlete-analysis` está borrada y `GEMINI_API_KEY` está retirado de producción (VD, 4 dic
03:06 UTC). No se llamó al proveedor ni se creó una clave nueva.

### 3.2 A2 · Valor publicado en el paquete antiguo de Netlify: no localizada como clave activa

**Hecho.** El valor (`AQ.`, 53 caracteres, sha256 `c2eb08f327e1…`) sigue publicado en el paquete antiguo de
`genesis-os-pro.netlify.app`. Codex no lo encontró en la lista activa de ninguno de los cinco proyectos accesibles con esa
cuenta: `gen-lang-client-0570973342`, `gen-lang-client-0619659740`, `aqueous-cargo-468401-s2`, `model-fastness-413917` y
`useful-atlas-395522`. Los cinco quedaron con cero claves API activas.

**Qué no se afirma.** Ni «sigue activa» ni «segunda revocación verificada». La presencia en el paquete prueba que el valor
estuvo expuesto, no que siga siendo válido.

**Incertidumbre concreta.** Si hoy existe una clave con ese valor, solo puede estar:
1. en otra cuenta u organización de Google que Codex no vio;
2. en un proyecto al que esa cuenta no tiene acceso de lista.

Si se borró hace más de 30 días, ya no figura en «Credenciales borradas» y no hay nada que hacer. No se hacen llamadas de
prueba al modelo: no se usa la clave para comprobarla.

**Evidencia que la resuelve:**
1. Diego abre https://aistudio.google.com/apikey con **cada** cuenta de Google que haya usado para Genesis. Comprueba que
   ninguna clave termina en los cuatro caracteres de A2, que se le comunicaron fuera del repositorio.
2. Si aparece, la borra y se registra como «CD: eliminada», con proyecto y nombre, sin valores.
3. Si no aparece en ninguna cuenta, se registra como «CD: no existe en sus cuentas» y se cierra.

**Riesgo residual mientras tanto.** Si la clave siguiera viva, alguien podría generar consumo en la cuenta de su dueño. No
afecta a la app (ninguna función ni secreto vigente usa Google) y no bloquea F5, que no usa Google. Retirar el paquete de
Netlify reduciría la exposición, pero no está autorizado en este bloque. Lo decide Diego.

## 4. Recorrido autenticado de Diego

**Identidad.** La cuenta `59c004dc` es la de Diego: coincide con el sha256 de su correo, calculado en local.
- Rol `SUPER_ADMIN`, con perfil de coach ÉLITE `31544e12`.
- Su roster tiene un solo atleta, su propio perfil.
- La otra cuenta con rol COACH (`cdf2b766`) no es suya y no se usa.

**Mecanismo.** `tools/review/owner-session-observer.mjs` abre el Chrome instalado con un perfil temporal vacío, y Diego
inicia sesión él mismo. La herramienta no teclea ni hace clic. No guarda credenciales, cookies, cabeceras, tokens ni cuerpos.
- **Identidad (nuevo):** `--expect-user 59c004dc` toma el identificador de la primera consulta del perfil propio
  (`users_master?id=eq.…`). No lee ningún cuerpo y solo informa «coincide» o «no coincide». Si no coincide, se cierra la
  ventana y no se continúa.
- **Registro redactado:** rutas, errores de consola y de página, HTTP ≥ 400, peticiones fallidas, escrituras hacia Supabase
  y hosts ajenos.
- **Descargas:** se guardan fuera del repositorio, en `%USERPROFILE%\genesis-private-exports\<fecha>\`. Se inspeccionan solo
  por estructura (firma, páginas u hojas, formatos de fecha y unidades) y nunca se imprime su contenido. No se borran sin
  autorización.
- **Autopruebas:** 0 errores, 0 hosts ajenos y la identidad queda «sin comprobar» sin sesión. Unitarias 6/6.

| # | Acción | Ruta | Qué comprobar | Efecto de escritura | Resultado |
|---|---|---|---|---|---|
| 1 | Iniciar sesión | `/` → `/super-admin` | Entra sin errores; el observador dice «identidad: coincide» | Sesión (Auth) | NO PROBADO |
| 2 | «Hoy» | `/coach` | Carga sin esperas largas; colas visibles | Ninguno | NO PROBADO |
| 3 | Roster | `/coach` → roster | Aparece su único atleta | Ninguno | NO PROBADO |
| 4 | Ficha (solo lectura) | `/coach/client/<id>` | General, Entreno, Nutrición, Disciplina e Historial; sin guardar, aprobar, activar ni reevaluar | Ninguno | NO PROBADO |
| 5 | Perfil propio | `/coach/settings` | Datos visibles; sin guardar la marca | Ninguno | NO PROBADO |
| 6 | ES ↔ EN | Ajustes | Cambia y persiste tras recargar | `preferred_locale` en **su** `user_preferences`; deja el idioma que prefiera | NO PROBADO |
| 7 | kg ↔ lb | Ajustes → unidades | La ficha muestra lb. **No modificar medidas guardadas** | Preferencias de unidad en **su** fila; deja la que prefiera | NO PROBADO |
| 8 | PDF | Ficha → Nutrición → calendario | Abre; fechas, idioma y unidades coherentes | Ninguno (descarga local) | NO PROBADO |
| 9 | Excel | ídem | ídem | Ninguno | NO PROBADO |

**Por punto se registra:** PASA / FALLA / NO PROBADO / NO APLICA, con ruta, resultado y error si lo hubo. «Luce bien» cuenta
solo como aceptación visual.

**Límites conocidos:**
- **Historial sin datos.** El perfil de atleta de Diego no tiene historial (0 pesos, registros diarios, métricas y programas).
  Su PDF/Excel del Historial estará deshabilitado y se anota **NA**; no se inventan datos. El Historial con datos está **AR**
  (`export-browser` 18/18 en revisión), sin cobertura en producción. Si el calendario también está deshabilitado, 8 y 9 se
  anotan NA.
- **E1.** El contenido de las exportaciones está fijo en español (encabezados, hojas y títulos), aunque los botones sí se
  traducen. Es comportamiento previo, no una regresión.

## 5. Push

### 5.1 Inventario (producción, solo lectura)

- `genesis-push-delivery` v3; cron `genesis-push-delivery-every-minute` activo; secretos `GENESIS_VAPID_*` por nombre; clave
  pública en el paquete. TTL de entrega: 24 h.
- El SW `genesis-sw.js` maneja `push` y `notificationclick`, siempre con destinos del mismo origen.
- **Suscripciones de Diego (lectura de hoy, 14:2x UTC):** una sola activa, `e2f00e93`. Es de la etapa de Netlify (Chrome en
  Windows, 26 sep), con 0 fallos. Ninguna se creó desde Cloudflare.
- **Coach `cdf2b766`:** según la lectura anterior de hoy, tiene una heredada del 28 nov. Hoy no se volvió a leer porque no es
  de Diego. No se toca.

### 5.2 Por qué hacía falta una vía nueva

Contrato vigente (`push-contract.txt`):
- se crea un trabajo de entrega por cada suscripción activa de `recipient_id`, nunca por rol;
- los avisos solo nacen en el servidor.

Ningún evento real sirve para una prueba individual:
- a Diego solo le puede escribir en privado una cuenta COACH, y la única no es suya;
- los demás eventos exigen acciones excluidas (programas, objetivos, encuestas, atletas reales) o avisan a un grupo.

El `SYSTEM_TEST` del 26 sep no es un tipo del contrato vigente. No se inventa ni se inserta con privilegios.

### 5.3 Vía PUSH-ST: prueba de push de la propia cuenta (AR)

`public.genesis_request_push_self_test(p_locale)`, migración `20261204170000`:
- El destinatario es siempre quien la pide (`auth.uid()`). No existe parámetro de destinatario.
- Exige una cuenta activa y una suscripción propia activa.
- Crea un aviso `PUSH_SELF_TEST` sin recurso, con texto fijo sin datos personales.
- Límite: una prueba cada 5 minutos.

Interfaz: el botón **«Enviar prueba»** aparece junto a «Desactivar» en «Avisos en este dispositivo» cuando el navegador está
suscrito.

| Nivel | Resultado |
|---|---|
| Docker | Suite 29/29 sin residuos; ciclo aplicar/reaplicar/revertir correcto |
| Unitarias | 4/4, incluido el SW real (aviso y clic al inicio de cada rol); `verify` 154/154, lint y build |
| Revisión, servidor | Instalada y registrada (historial 95), con catálogo idéntico al de Docker |
| Revisión, prueba alojada | 17/17 sin residuos, con cuentas QA sintéticas: contrato R.1–R.11 y botón U.1–U.6 |
| No acreditado en revisión | Entrega real, recepción y clic en una notificación del sistema. Revisión no tiene VAPID ni despacho (`GENESIS_PUSH_DISPATCH_NOT_CONFIGURED`); en la prueba del botón el servicio de push se simuló |

**Garantía de no terceros**, verificada en código y en pruebas:
- el aviso solo puede ser para quien lo pide;
- el disparador encola solo sus suscripciones activas (R.5, R.8, R.11);
- no hay despacho masivo ni limpieza.

**Candidato de publicación** (no ejecutado; requiere aprobación expresa):
1. Respaldo fresco de producción.
2. Restauración y ensayo del lote sobre ese respaldo: `tools/release/restore-rehearse.mjs` y
   `rehearse-batch.mjs --batch pst`.
3. `apply-batch.mjs --batch pst`: ensayo → aplicación → huella → registro. Historial 89 → 90.
4. PR de `feat/push-self-test-20261204` con la interfaz. Diego lo fusiona y Workers Builds publica.

Mientras falte la función, la interfaz muestra «La prueba de avisos aún no está disponible», sin error. Para evitar un
despliegue solo por documentación, este informe puede ir en el mismo PR.

Reversión: `supabase/rollbacks/20261204170000_genesis_push_self_test.revert.sql`, que retira la función y conserva avisos y
entregas.

### 5.4 Matriz de la prueba de push en producción

Capas que se distinguen:
- aviso interno (fila) y Realtime (campana);
- permiso del navegador;
- suscripción;
- entrega (HTTP 201 del servicio push);
- recepción en el sistema;
- clic y navegación.

Una suscripción guardada o un 201 no acreditan la recepción.

| Etapa | Cómo | Quién | Requisito | Estado |
|---|---|---|---|---|
| 0 · Paso previo | Desactivar solo `e2f00e93` (`disabled_at`, reversible) para que la prueba no use el SW de Netlify | Yo | Su «sí» | PEND |
| A · Permiso y activación | Su Chrome normal → dominio de Cloudflare → campana → «Avisos en este dispositivo» → **Activar** → permitir | Diego | — | PEND |
| B · Suscripción | El observador muestra una suscripción nueva de `59c004dc`, Chrome/Windows, en `fcm.googleapis.com` | Yo (VD) | A | PEND |
| C · Aviso de prueba | **«Enviar prueba»**: un aviso `PUSH_SELF_TEST` solo para él | Diego | PUSH-ST publicada | PEND |
| D · Recepción con la app cerrada | Condiciones de 5.5, por separado | Diego (CD) | C | PEND |
| E · Clic | Abre el dominio de Cloudflare en `/super-admin` con su sesión | Diego (CD) | D | PEND |
| F · Verificación | Entrega `DELIVERED`/201 solo hacia la suscripción nueva; aviso marcado al abrir; permiso conservado | Yo (VD) y Diego | E | PEND |
| G · Preferencia final | Mantener o **Desactivar**; el observador lo refleja | Diego | — | PEND |

A y B se pueden hacer hoy. C–F necesitan PUSH-ST publicada o, si no, que Diego acepte expresamente la limitación (LAE):
«entrega y clic de push no acreditados en producción».

### 5.5 «App cerrada»: condiciones reales y plataforma

Se anota cada condición por separado; no se mezclan:

| Condición | Comportamiento esperado |
|---|---|
| D1 · Pestaña de Genesis cerrada, Chrome abierto | Chrome muestra la notificación |
| D2 · Todas las ventanas cerradas, Chrome en segundo plano | Se muestra si Chrome sigue en segundo plano («Seguir ejecutando aplicaciones en segundo plano» activado) |
| D3 · Chrome cerrado del todo | Windows no la muestra. El servicio push la guarda hasta 24 h y aparece al reabrir Chrome dentro de ese plazo |

Otros factores y plataformas:
- **Windows.** El modo «No molestar» o «Asistente de concentración» puede ocultar el aviso emergente, pero el aviso queda en
  el Centro de notificaciones.
- **Android/Chrome.** Recibe los avisos con el navegador cerrado.
- **iPhone/iPad.** Exige instalar la app en la pantalla de inicio (iOS 16.4+). Queda fuera salvo que Diego aporte el
  dispositivo.

### 5.6 P1 · Suscripciones heredadas

Netlify sigue sirviendo la interfaz antigua y su SW. Un aviso entregado a una suscripción heredada abre la interfaz antigua,
que recibe 503 `GENESIS_MOVED`. Afecta a `e2f00e93` (Diego) y a la del coach `cdf2b766`.

Remedios:
- Para Diego: la etapa 0 (reversible).
- Para el coach: que active Push en Cloudflare, o desactivar las heredadas con una comunicación previa. Decide Diego.

No se tocó nada.

## 6. O2: alta pública sin confirmar el correo

**Comportamiento verificado (VD):**
- `disable_signup=false` y `mailer_autoconfirm=true`; solo el proveedor `email`.
- Atleta y coach reciben sesión al registrarse.

**Si se exige confirmación:**
- el alta depende del correo;
- una dirección mal escrita deja la cuenta sin activar;
- el código de invitación (en `sessionStorage`) se pierde si el enlace se abre en otro navegador.

**Correo hoy.** La recuperación de contraseña ya depende del correo. El SMTP integrado de Supabase solo entrega a miembros de
la organización, con 2 correos por hora. La configuración SMTP no se leyó.

**Recomendación:**
1. Comprobar en el panel si hay SMTP propio.
2. Probar la recuperación con una cuenta propia.
3. Decidir antes de abrir el alta pública.

No bloquea F5.

## 7. F5: reconciliación y alcance (sin implementar)

**Dos numeraciones.**

1. **Lote de actualización de diciembre** (encargo del 30 nov, F0–F6):

   | Fase | Contenido | Estado |
   |---|---|---|
   | F0 | Arnés | Publicado |
   | F1 | Objetivos, compresión e índices | Publicado |
   | F2 | Motor de El Arquitecto | Publicado |
   | F3 | Disciplina «Hoy» | Publicado |
   | F4 | «Decisiones de hoy» del coach | Publicado |
   | **F5** | **TrainerPro: sustituciones auditadas y alertas deterministas de fatiga/MRV en déficit** | Sin iniciar |
   | F6 | Women's «Mi ruta», blindaje final de RLS y métricas del piloto | Sin iniciar |

2. **Mapa histórico** (`GENESIS_MASTER_ROADMAP_2026_11.md`, F0–F11). Su F5 es «Arquitecto y nutrición»:
   - el lote F2 cubrió su motor;
   - la línea `integration/f5-2-a25` (P3-base) sigue pausada y es otra cosa.

**Corrección.** El informe anterior llamaba a F5 «Arquitecto y nutrición». La F5 pendiente es la **del lote**. Cada cierre del
lote ya advertía que su numeración no es la del mapa.

**Correspondencia de la F5 del lote con el mapa:**
- F4.2: equivalencias;
- F4.3/F4.4: ejecución, sustitución y fidelidad del historial;
- F8.3/F8.7: informe y progresión;
- F6.5/F9.1: alertas al coach.

Usa F5.4/F1 (objetivo y plan efectivo) como entrada para saber si hay déficit.

**Ya implementado (VD):**
- **D4 en el catálogo de producción y revisión.** La función de guardado acepta `schema_version: 2` con
  `substitution.executed_name`. El índice sigue apuntando al ejercicio prescrito. La progresión del original no mezcla el
  sustituto. En revisión está registrada como `20261129025055`; en producción la función ya la contiene, aunque esas
  versiones no figuran en su historial.
- **Interfaz v2** (omitir series, omitir las restantes, sustituir): existe, pero detrás de `VITE_TRAINER_PRO_V2_WRITE=false`
  en producción y revisión.
- **Lectura del coach:** el informe de ejecución.
- **Canal para alertas:** las colas de «Hoy» del lote F4.
- **Plan efectivo:** del lote F2.

**Datos.** Producción tiene **0 sesiones** de entrenamiento y revisión tiene 2. No hay historial real para calibrar.

**Falta:**
- auditoría de la sustitución: quién, cuándo, motivo, visibilidad para el coach y política de corrección de una sesión
  guardada;
- volumen semanal por grupo muscular a partir de series ejecutadas;
- tabla de referencia de MRV;
- regla de déficit;
- reglas de alerta deterministas y su lugar en «Hoy»;
- progresión del sustituto;
- pruebas.

**Decisiones de Diego antes de empezar:**
1. Si y cuándo se enciende la escritura v2 de Trainer Pro.
2. Fuente y valores de MRV por grupo y nivel, con validación profesional, como la lista de señales clínicas.
3. Definición y umbral de «déficit».
4. Quién ve las alertas y dónde: ¿solo el coach, en «Hoy»?
5. Campos de auditoría de la sustitución y si el atleta puede corregir.

**Siguiente paso.** Encargo de F5 con esas decisiones. Después, como en F3: inventario y contrato en Docker y revisión antes
de implementar.

## 8. Herramientas de este bloque

**Rama `docs/pre-f5-pending-20261204`:**
- `owner-session-observer.mjs`, ahora con `--expect-user`.
- `owner-session-redaction.mjs`, `export-file-inspect.mjs` y `push-acceptance-watch.mjs` (solo lectura de un destinatario).
- Unitarias en `owner-acceptance-tools.test.mjs` (6/6).

**Rama `feat/push-self-test-20261204`:**
- Migración, reversión y suite `supabase/tests/push/10_push_self_test.sql`.
- `src/utils/pushSelfTest.js`, el servicio y el botón.
- `tests/unit/push-self-test.test.mjs`.
- `scripts/lab/push-self-test-staging-install.mjs`.
- `tools/review/push-self-test-hosted-e2e.mjs`.
- `tools/release/batch-pst.mjs`.

## 9. Recursos conservados y limpieza

- **Producción:** sin cambios; solo lecturas acotadas (historial, catálogo, cron y suscripciones de Diego).
- **Revisión:**
  - se conserva la función PUSH-ST instalada y registrada; es la vía de prueba y mantiene la paridad para publicar;
  - las cuentas QA `qa-pst-*` de las dos corridas se borraron, con 0 residuos (cuentas, perfiles, avisos, suscripciones,
    entregas y auditoría);
  - las cuentas QA anteriores no se tocaron.
- **Local:**
  - `.lab/` (ignorado por Git);
  - consultas en el directorio temporal;
  - el identificador de Diego en `%TEMP%\diego-uid.txt`, para el observador de push; se borra al cerrar la prueba.
- **Sin cambios:** Google, Cloudflare, Netlify y respaldos.

## 10. Lo que Diego tiene que hacer (un paso cada vez)

1. **Recorrido:** ejecutar
   `node tools/review/owner-session-observer.mjs --url https://genesis-os.diegoenrique1122.workers.dev/ --commit 7d4a1c5c1695cbbffc9e9191713b8c57ea56b2c9 --expect-user 59c004dc`.
   Iniciar sesión y responder el punto 1. Los siguientes se piden de uno en uno.
2. **Push:** una sola confirmación que cubra:
   - el dispositivo;
   - la cuenta receptora `59c004dc`;
   - la etapa 0 sobre `e2f00e93`;
   - un solo aviso de prueba por PUSH-ST;
   - la publicación de PUSH-ST (o, en su lugar, la LAE);
   - la preferencia final.
3. **A2:** la comprobación de la sección 3.2, o aceptar el riesgo residual.
4. **F5:** las decisiones de la sección 7.

## 11. Veredicto

**NO LISTO PARA F5.**

El recorrido autenticado y la prueba de push en su dispositivo no se han ejecutado. Ninguna de las dos se da por hecha por
estar preparada.

Lo que sí cambió:
- A1 está cerrada;
- A2 queda como una incertidumbre acotada que no afecta a la app;
- la vía para probar push sin terceros existe y está aceptada en revisión.

Puede pasar a **LISTO CON LIMITACIONES** cuando:
- el recorrido tenga resultados por punto;
- y Diego acepte expresamente lo que quede sin acreditar (por ejemplo, push en producción o A2).

Pasa a **LISTO** si, además, push queda acreditado de punta a punta en su dispositivo y A2 se cierra.
