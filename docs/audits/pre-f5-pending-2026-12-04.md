# Pendientes previos a F5: credenciales de Google, recorrido autenticado y push

## Actualización Google verificada por Codex — 4 diciembre 2026

Por petición expresa de Diego se retiró la credencial del servidor IA en Google Cloud. La clave `Gemini API Key`,
proyecto `gen-lang-client-0570973342` (Proyecto de Genesis), se identificó por coincidencia de SHA-256
`ea1a53962efa…`. Se eliminó desde APIs y servicios → Credenciales mediante el diálogo que indica inutilización inmediata
y recuperación durante 30 días. Se verificó ausencia en la lista activa y presencia en Credenciales borradas con fecha
4 dic 2026. No se llamó al proveedor ni se creó una clave nueva. A1 pasa a **VD: eliminada en Google**.

La segunda huella, `c2eb08f327e1…`, no se encontró en las listas activas de los cinco proyectos accesibles de esa cuenta:
`gen-lang-client-0570973342`, `gen-lang-client-0619659740`, `aqueous-cargo-468401-s2`, `model-fastness-413917` y
`useful-atlas-395522`. Todos mostraron cero claves API activas al terminar. A2 queda **no localizada como clave activa**,
no «segunda eliminación verificada». Su aparición en un paquete antiguo demuestra exposición del valor, no vigencia.
No se afirma revocación directa de A2 ni se restauraron claves para identificarlas.

Se conservaron cuentas de servicio, proyectos, acceso personal a Gemini y demás recursos de Google; no se modificaron
Cloudflare, Supabase ni datos de la app. Detalle de evidencia redactada: `google-ia-retirement-codex-2026-12-04.md`.
Las tablas posteriores conservan el diagnóstico anterior y deben interpretarse con esta actualización.

Fecha: 4 de diciembre de 2026 (UTC), después de publicar PR #5 y PR #6. Roles: Seguridad, QA y Continuidad.
**F5 no se ha iniciado.** El piloto completo no se declara aceptado. Continúa `post-cloudflare-closure-2026-12-04.md`.
Evidencias redactadas: `docs/audits/pre-f5-pending-2026-12-04/`.

Estados: **VD** = verificado directamente · **CD** = confirmado por Diego · **CR** = corregido en revisión · **PUB** = publicado ·
**BLOQ** = bloqueado · **PEND** = pendiente.

## 1. Estado de partida verificado

| Referencia | Comprobado |
|---|---|
| `main` | `7d4a1c5` (merge de PR #6, solo documentación). CI de ese commit: `verify` y `Workers Builds: genesis-os` en success |
| Producto evaluado | Merge de PR #5 `375f10a`; árbol `ac3acd9…`, idéntico al candidato probado `e21d9a7`. Entre `375f10a` y `7d4a1c5` solo cambia `docs/` |
| Producción servida | `version.json`: commit `7d4a1c5`, `target production`, Supabase `kfcprkjhlcimdfcxputm`, banderas Trainer Pro V2 e invitaciones en `false`, `push_public_key: true` |
| Revisión | Sirve `37b6d26` (mismo árbol de la app); Supabase `tmavvpogmyhecocmhrtz`, sin push |
| Funciones en producción | `genesis-push-delivery` v3, `genesis-account-lifecycle` v9, `genesis-athlete-boundary` v7. No existe `generate-athlete-analysis` |
| Secretos en producción (nombres) | `GENESIS_VAPID_*` y `SUPABASE_*`. Sin `GEMINI_API_KEY` ni otro secreto de Google. Revisión: solo `SUPABASE_*` |
| Código | `main` solo cita Gemini en los escáneres y sus pruebas. Ninguna función vigente lee claves de Google |

No se repitieron las suites: el producto no cambió desde la verificación posterior de PR #5 (paquete 16/16, SW 13/13).

## 2. Matriz de cierre

| Pendiente | Estado real | Acción de este bloque | Evidencia | Intervención requerida |
|---|---|---|---|---|
| A1 · Clave del servidor (antigua función IA) | Función borrada (**VD**). Secreto retirado de Supabase (**VD**). Revocación en Google: **PEND** | Dependencias revisadas otra vez: sin consumidores. Instrucciones exactas en la sección 3 | `google-keys-exposure.txt`; nombres de secretos (sección 1) | Diego: borrarla en Google y confirmar |
| A2 · Credencial incrustada en el paquete de Netlify | **Sigue expuesta** en `genesis-os-pro.netlify.app` (escaneo de esta tarde). Revocación en Google: **PEND** | Huella recalculada sin mostrarla: `AQ.`, 53 caracteres, sha256 `c2eb08f327e1` | `google-keys-exposure.txt` | Diego: borrarla en Google y confirmar |
| B · Recorrido autenticado | **PEND** (no ejecutado) | Identidad verificada; observador pasivo, inspector de exportaciones y lista por acción preparados (sección 4) | `owner-session-observer-selftest.json`, `export-file-inspect-selftest.json` | Diego: iniciar sesión él mismo y recorrer |
| C · Push (entrega y clic) | **PEND** | Contrato del evento verificado; observador de solo lectura listo; hallazgo P1 (sección 5) | `push-contract.txt`, `push-inventory-diego.txt` | Diego: confirmar dispositivo, paso previo y evento |
| O2 · Alta sin confirmar el correo | Decisión **PEND**; comportamiento **VD** | Explicación y dependencias (sección 6). No se cambió | `o2-auth-settings.txt` | Diego decide |
| P1 · Suscripciones push heredadas de Netlify | **VD**: las 2 activas son de la etapa Netlify; ninguna de Cloudflare | Documentado; sin cambios (afecta a otra cuenta) | `push-inventory-diego.txt` | Diego decide el remedio |
| E1 · Contenido de exportaciones solo en español | **VD** por código; sin reproducir en producción | Documentado como observación previa; no es regresión | sección 4 | Diego decide si entra en alcance |

## 3. Google: las dos credenciales antiguas

| Credencial | Función | Secreto en Supabase | Revocación en Google |
|---|---|---|---|
| A1 · Servidor (sha256 del valor `ea1a53962efa…`, resumen que mostraba Supabase) | Borrada el 4 dic 03:06 UTC; POST → 404 (**VD**) | Retirado el 4 dic 03:06 UTC (**VD**) | **PEND** |
| A2 · Paquete antiguo de Netlify (`AQ.`, 53 caracteres, sha256 `c2eb08f327e1…`) | No aplica (era una variable de compilación) | No aplica | **PEND**. El paquete sigue publicado, así que solo la revocación la inutiliza |

**Dependencias.** Sin consumidores en `main`, en las funciones de producción y revisión ni en sus secretos. Borrarlas no rompe
nada vigente. No se generan claves nuevas: no hay ningún uso que las necesite.

**Tipo y ubicación.** Una clave de la API de Gemini es una clave de API de Google ligada a un proyecto de Google Cloud. Desde
el 28 may 2026 Google AI Studio crea claves de autorización ligadas a una cuenta de servicio; el prefijo `AQ.` corresponde a
ese tipo (la documentación oficial no describe el prefijo; consta en los foros de Google AI). Ambas se administran en Google AI
Studio → *API keys* (agrupadas por proyecto) y en Google Cloud → *APIs y servicios* → *Credenciales* del proyecto.

**Procedimiento para Diego** (dos operaciones aparte; no tocar otras claves):
1. Abrir https://aistudio.google.com/apikey y anotar el proyecto de cada clave candidata.
2. Identificar sin mostrar el valor: copiar la clave candidata y ejecutar en PowerShell
   `$b=[Text.Encoding]::UTF8.GetBytes((Get-Clipboard).Trim()); -join ([Security.Cryptography.SHA256]::Create().ComputeHash($b)[0..5] | % { $_.ToString('x2') })`.
   Debe dar `ea1a53962efa` (A1) o `c2eb08f327e1` (A2). Si la consola no deja copiar la clave, A2 se reconoce por empezar con
   `AQ.` y por sus cuatro últimos caracteres, comunicados a Diego fuera del repositorio.
3. Borrarla (*Delete*) en AI Studio o en *Credenciales* del proyecto.
4. Comprobar: deja de aparecer en la lista activa y figura en *Credenciales* → *Restore deleted credentials* (se puede
   restaurar durante 30 días; después el borrado es definitivo).

**Verificación.** No se llama a ningún modelo ni se usa la clave para probarla. Sin acceso a la consola de Google, el estado
se registrará como «Revocación confirmada por Diego», con la evidencia que aporte: proyecto, nombre de la clave y vista de
credenciales borradas, sin valores. Cada clave se registra por separado.

## 4. Recorrido autenticado de Diego

**Identidad.** La cuenta `59c004dc` coincide exactamente con el hash sha256 del correo de Diego, calculado en local; el correo
no se envió a ningún servicio. Rol `SUPER_ADMIN`, con perfil de coach ÉLITE `31544e12`. Su roster tiene un solo atleta: su
propio perfil. El recorrido solo toca datos de Diego. La otra cuenta con rol COACH (`cdf2b766`, 10 atletas) no coincide con
su correo y no se usa.

**Mecanismo.** Opción recomendada: `tools/review/owner-session-observer.mjs`. Abre el Chrome instalado con un perfil temporal
vacío y Diego inicia sesión él mismo. La herramienta no teclea ni hace clic, y no guarda credenciales, cookies, cabeceras ni
cuerpos. Registra, redactado:
- rutas;
- errores de consola y de página;
- respuestas HTTP ≥ 400 y peticiones fallidas;
- escrituras hacia Supabase (tabla o RPC);
- hosts ajenos.

Las descargas se guardan con nombre neutro fuera del repositorio (`%USERPROFILE%\genesis-private-exports\<fecha>\`) y se
inspeccionan con `export-file-inspect.mjs`, que no imprime valores. Autoprueba sobre las páginas públicas de producción: 0
errores, 0 hosts ajenos. Alternativa: recorrido manual en su Chrome, con respuesta por punto.

| # | Acción | Qué comprobar | Efecto de escritura | Resultado |
|---|---|---|---|---|
| 1 | Iniciar sesión en el dominio de Cloudflare | Entra en `/super-admin`, sin errores | Sesión (Auth) | NO PROBADO |
| 2 | Abrir «Hoy» (`/coach`) | Carga sin esperas largas | Ninguno | NO PROBADO |
| 3 | Abrir el roster | Aparece su único atleta | Ninguno | NO PROBADO |
| 4 | Abrir la ficha | General, Entreno, Nutrición, Disciplina e Historial; sin guardar, aprobar, activar ni reevaluar | Ninguno | NO PROBADO |
| 5 | Abrir su perfil de coach (`/coach/settings`) | Datos visibles; sin guardar la marca | Ninguno | NO PROBADO |
| 6 | ES ↔ EN | La interfaz cambia y persiste tras recargar | Guarda `preferred_locale` en **su** `user_preferences`; dejar el idioma final que prefiera | NO PROBADO |
| 7 | kg ↔ lb | Ajustes → unidades → guardar; la ficha muestra lb | Guarda `preferred_unit_system`, `coach_admin_unit_system` y `preferred_locale` en **su** fila; restaurar la preferencia final | NO PROBADO |
| 8 | Descargar PDF | Calendario de nutrición: abre, fechas, idioma y unidades coherentes | Ninguno (descarga local) | NO PROBADO |
| 9 | Descargar Excel | Ídem | Ninguno | NO PROBADO |

Respuesta esperada por punto: **PASA / FALLA / NO PROBADO**, con pantalla, acción, resultado y error si lo hubo. «Luce
bien» sigue siendo aceptación visual, no evidencia de estas acciones.

**Limitaciones conocidas antes de empezar** (lecturas agregadas, sin valores):
- El perfil de atleta de Diego no tiene historial (0 pesos, 0 registros diarios, 0 métricas, 0 programas). El PDF/Excel del
  **Historial** quedará deshabilitado. Solo se puede probar la exportación del calendario heredado. El Historial con datos
  ya pasó en revisión (`export-browser` 18/18), no en producción con su cuenta.
- **E1.** El contenido de las exportaciones está fijo en español: encabezados, hojas y títulos. Las fechas de exportación
  usan el idioma del navegador. Los botones sí se traducen. Es comportamiento previo, no una regresión de PR #5, y ningún
  contrato de localización lo incluía. `exportAthleteDataToExcel` («Expediente») no está enlazado en ninguna pantalla.

## 5. Push

**Inventario (solo lectura, producción).**
- `genesis-push-delivery` v3; cron `genesis-push-delivery-every-minute`, con 60/60 ejecuciones correctas en la última hora.
- Secretos `GENESIS_VAPID_*` presentes por nombre; clave pública en el paquete.
- El SW tiene `push` y `notificationclick`, con destino del mismo origen:
  - aviso de chat → `/chat`;
  - Super Admin sin recurso → `/super-admin`.

**Contrato del evento** (definiciones vigentes en `push-contract.txt`):
- Un trabajo de entrega por cada par (aviso, suscripción activa de `recipient_id`); nunca por rol.
- El chat PRIVATE con destinatario distinto del emisor crea un único aviso `CHAT_MESSAGE` para ese destinatario.
- `GLOBAL_WALL` y `COACHES_ROOM` anulan el destinatario: ni aviso ni push.
- Los avisos solo nacen en funciones del servidor; no hay inserción desde el cliente. `notificationEngine.js` no tiene llamadas.
- Quién puede escribir en privado:
  - SUPER_ADMIN → solo COACH;
  - COACH → SUPER_ADMIN o sus atletas;
  - ATHLETE → solo su coach con rol COACH.
- Consecuencias para la prueba:
  - a Diego (SUPER_ADMIN) solo puede escribirle en privado una cuenta COACH, y la única es `cdf2b766`, que no es suya;
  - su propio perfil de atleta tampoco puede escribirle.

**Suscripciones.** Hay 2 activas, ambas de la etapa de Netlify, y ninguna creada desde Cloudflare:
- la de Diego, `e2f00e93`: Chrome en Windows, creada el 26 sep; su última entrega fue un `NEW_ATHLETE` el 30 nov, HTTP 201;
- la del coach `cdf2b766`: creada el 28 nov.

**P1 (hallazgo).** Las suscripciones heredadas siguen activas y Netlify sigue sirviendo la interfaz antigua y su
`genesis-sw.js`. Un aviso entregado a ellas se muestra con el SW antiguo y su clic abre la interfaz antigua, cuyas llamadas
reciben 503 `GENESIS_MOVED` (O4). Afecta a la cuenta de Diego y a la de ese coach. No se modificó: la del coach es de otra
persona. Remedios posibles, a decidir por Diego:
- desactivar la suya (reversible);
- pedir al coach que active push en Cloudflare;
- desactivar las heredadas con una comunicación previa.

**Prueba propuesta** (cada envío exige la confirmación expresa de Diego):

| Etapa | Cómo | Quién | Estado |
|---|---|---|---|
| 0 · Paso previo | Desactivar solo `e2f00e93` (`disabled_at`, reversible) para que la prueba no use Netlify | Yo, tras su «sí» | PEND |
| A · Permiso y activación | Su Chrome normal → dominio de Cloudflare → campana → «Avisos en este dispositivo» → **Activar** → permitir | Diego | PEND |
| B · Suscripción | El observador muestra una suscripción nueva de `59c004dc`, Chrome/Windows, `fcm.googleapis.com` | Yo (**VD**) | PEND |
| C · Evento individual | `private.genesis_profile_notification(<su id>, 'SYSTEM_TEST', null, null, 'Prueba push Cloudflare', 'Mensaje sintético de prueba. Sin datos personales.')`: un aviso, solo para él. Precedente: `SYSTEM_TEST` del 26 sep | Yo, tras su «sí» | PEND |
| D · Recepción | Pestaña de Genesis cerrada y Chrome en marcha. Con Chrome cerrado del todo, Windows no lo muestra hasta reabrirlo (TTL 24 h) | Diego (**CD**) | PEND |
| E · Clic | Abre el dominio de Cloudflare en `/super-admin` | Diego (**CD**) | PEND |
| F · Destino y permisos | Sesión y permiso conservados; el observador muestra `DELIVERED`, HTTP 201, solo para la suscripción nueva | Ambos | PEND |
| G · Preferencia final | Mantener o **Desactivar** (el observador lo refleja) | Diego | PEND |

Se distinguen las capas: aviso interno y Realtime (fila y campana), permiso, suscripción, entrega (HTTP 201 del servicio push),
recepción, clic y navegación. Una suscripción guardada o un 201 no acreditan la recepción. El aviso sintético queda en su
bandeja, y Diego puede borrarlo. No se borra ninguna conversación. Safari/iOS exige instalar la app en la pantalla de inicio
(iOS 16.4+) y queda fuera salvo que Diego aporte el dispositivo.

## 6. O2: alta pública sin confirmar el correo

**Comportamiento verificado** (configuración pública de Auth en producción):
- `disable_signup=false`, `mailer_autoconfirm=true`; solo el proveedor `email`.
- Atleta y coach reciben sesión al registrarse:
  - el atleta pasa al alta;
  - el coach queda como solicitud.
- El código ya contempla el caso sin sesión («revisa tu correo»).

**Si se exige confirmación:**
- el alta espera al clic del correo, y una dirección mal escrita deja la cuenta sin activar;
- el código de invitación (bandera apagada) se guarda en `sessionStorage` y se pierde si el enlace del correo se abre en otro
  navegador o dispositivo;
- todo pasa a depender de la entrega de correo.

**Dependencia de correo:**
- La recuperación de contraseña (`resetPasswordForEmail`, regreso al origen de Cloudflare) **ya** depende hoy de la entrega.
- El SMTP integrado de Supabase solo entrega a miembros del equipo de la organización, con 2 correos por hora, sin garantía.
- Si producción no tiene SMTP propio:
  - exigir confirmación rompería las altas públicas;
  - la recuperación de los atletas ya no llegaría hoy.
- La configuración SMTP **no se leyó**: requiere el panel o credenciales de gestión, que no se usaron. No hay eventos de
  recuperación ni de confirmación en el historial de auditoría que permitan deducirla.

**Recomendación:**
1. Comprobar en el panel (*Authentication* → *Emails* → *SMTP*) si hay SMTP propio y probar la recuperación con una cuenta
   propia.
2. Decidir la confirmación antes de abrir el alta pública o las invitaciones a terceros.

No bloquea F5: F5 (Arquitecto y nutrición) no depende del alta pública ni de las invitaciones. La decisión es de Diego.

## 7. Herramientas añadidas (rama `docs/pre-f5-pending-20261204`)

- `tools/review/owner-session-observer.mjs` y `owner-session-redaction.mjs`: observador pasivo de la sesión propia.
- `tools/review/export-file-inspect.mjs`: inspector estructural de PDF/XLSX:
  - firma, páginas u hojas, filas;
  - formatos de fecha, idioma y unidades.
  Autoprueba con archivos sintéticos, comprimidos y sin comprimir: 0 fugas de valores.
- `tools/review/push-acceptance-watch.mjs`: observador de solo lectura de un destinatario. Comprueba el proyecto enlazado y no
  imprime endpoints, claves ni textos.
- `tests/unit/owner-acceptance-tools.test.mjs`: redacción, fechas, unidades, encabezados y salida del observador de push.

## 8. Veredicto

**NO LISTO PARA F5.**
- Las dos credenciales antiguas siguen sin revocar, y una sigue publicada en el paquete de Netlify.
- Faltan el recorrido autenticado y la entrega y el clic de push.

No hay defectos bloqueantes nuevos del producto. P1 y E1 son observaciones a decidir y O2 sigue siendo una decisión pendiente.
Cuando Diego confirme las revocaciones y se completen B y C, este informe se actualiza con los resultados por acción y por
etapa.
