# Cierre del bloque de correcciones posterior a la migración a Cloudflare

Fecha: 3–4 de diciembre de 2026 (UTC). Roles: Arquitecto Principal, Auditor de Seguridad, Ingeniero de Rendimiento y
Responsable de QA y Publicación. **F5 no se ha iniciado.** El piloto completo **no** se declara aceptado.

Este informe continúa `docs/audits/cloudflare-acceptance-2026-12-03.md` (aceptación técnica APTO CON LIMITACIONES). Las
evidencias redactadas (sin correos, UUID, JWT ni claves) están en `docs/audits/post-cloudflare-closure-2026-12-04/`.

## 1. Estado real verificado al empezar

| Referencia | Esperada en el encargo | Comprobada |
|---|---|---|
| Producción | `92fa65d`, Supabase `kfcprkjhlcimdfcxputm` | `version.json`: `92fa65d2ec78…`, `branch main`, `dirty false`, compuertas apagadas; historial 88 |
| Revisión | Supabase `tmavvpogmyhecocmhrtz` | Worker sirviendo `691c892` desde `release/cloudflare-migration-f4`; historial 93; catálogo F4 |
| Correcciones QA | `qa/cloudflare-acceptance-20261203` (`ab0de4c`, `691c892`, punta `96dd0d2`) | Igual, pero **solo local**. Ahora también publicada en `origin` |
| Documentación de la ventana | `docs/cloudflare-production-window-20261203` (`64f5e1a`) | Igual. Es ancestro de la rama QA, así que queda conservada en esta rama |
| Netlify | Bloqueo activo | `genesis-os-pro.netlify.app` sirve la interfaz antigua; el bloqueo PostgREST sigue activo. Ver D2b |

Rama de trabajo: `fix/post-cloudflare-closure-20261203`, creada desde `96dd0d2`. No se reescribió ningún commit compartido.
La publicación en producción se ejecutó desde un worktree nuevo, `C:\Users\diego\genesis-closure-prod`, desacoplado y
enlazado a producción. `genesis-cloudflare` sigue enlazado a revisión. No se tocaron otros worktrees ni los stashes.

## 2. Matriz de cierre

Estados: **AR** = aceptado en revisión · **PUB** = publicado · **VP** = verificado en producción · **DIEGO** = pendiente de intervención del usuario.

| ID | Defecto | Causa | Corrección | Prueba | Entorno | Evidencia | Estado |
|---|---|---|---|---|---|---|---|
| D1 | Diálogo de activación con códigos (IGNICION, WEEK, EXPIRED) | Plantilla con valores canónicos | `ab0de4c` | Brechas CAP.2b/EN.1 | Revisión | `regression-c/acceptance-gaps-e2e.txt` | AR; PUB tras el PR (DIEGO) |
| D2 | Función IA retirada aún activa en producción, con secreto | El código se retiró en `2eb55d3`, pero no se borró la función desplegada | Función borrada y secreto `GEMINI_API_KEY` retirado | 401 antes; 404 después, sin invocar al proveedor; secretos por nombre; escaneo público | Producción | `d2-retirement.txt`, `d2-public-scan-*.txt` | **VP**. Revocar la clave en Google: DIEGO |
| D2b | El bundle antiguo de Netlify incrusta `VITE_GEMINI_API_KEY` | Compilación anterior de Netlify con la variable expuesta | No se puede recompilar Netlify (créditos agotados; el bloqueo se mantiene) | Escaneo público solo GET | Netlify | `d2-public-scan-before.txt` | **DIEGO**: revocar esa credencial en Google |
| D3–D8 | Contraste de Nutrición, códigos y nombres accesibles | Ver informe del 3 dic | `ab0de4c`, `691c892` | Barrido de 36 pantallas, f4 R.1 | Revisión | `regression-c/ui-sweep-browser.txt` | AR; PUB tras el PR (DIEGO) |
| D9 | Super Admin con IGNICION/EVOLUCION/ELITE/ACTIVE/UPGRADE | Se pintaban valores canónicos | `src/utils/adminDisplayText.js` en el panel y en la analítica; el filtro conserva los valores canónicos | Unitarias D9; barrido: 0 códigos de interfaz; `admin-labels-browser` 17/17 en ES y EN | Revisión | `regression-c/admin-labels-browser.txt`, `regression-c/ui-sweep-browser.txt` | AR; PUB tras el PR (DIEGO) |
| D10 | Contraste 3,98:1 en el registro y 3,3:1 en «Guardar Override…» | `text-neutral-500` sobre `#111`; blanco sobre `green-600` | Gris de acceso `#aeb1b7` en `.genesis-public-auth` (8,8:1); botón `green-700`/`green-800` (5,0/7,1:1) | Unitaria D10; barrido: 0 textos bajo 4,5:1 | Revisión | `regression-c/ui-sweep-browser.txt`, `regression-c/register-contrast-*.txt` | AR; PUB tras el PR (DIEGO) |
| D11 | Lecturas repetidas a Supabase en cada carga | Tema e idioma recargaban en `INITIAL_SESSION` y en `SIGNED_IN`/`TOKEN_REFRESHED` de la misma cuenta, además de al montarse | `src/utils/authReloadPolicy.js`; se mantienen las recargas por cambio de cuenta, cierre, foco, visibilidad e intervalo | Unitaria D11; barrido antes y después | Revisión | sección 5 | AR; PUB tras el PR (DIEGO) |
| D12 | Trainer Pro con nombres accesibles solo en español; números y horas con `'es'` en inglés | Plantillas fijas y `Intl` con `'es'` | `src/utils/trainerProLabels.js`; el español no cambia (contrato de los arneses); `Intl` según el idioma | Unitarias D12; brechas T.1 (selectores en español) | Revisión | `regression-c/` | AR; PUB tras el PR (DIEGO) |
| D13 | 57014 en `genesis_coach_triage` (REQUEST_INFO) | `pg_timezone_names` lee los ~600 a 1 200 ficheros de tzdata en cada enumeración: una vez por llamada a la bandeja y hasta 5 por resolución de zona de F3 | Migración `20261204031242_genesis_time_zone_catalog_d13`: copia privada de los nombres, misma regla de validación y refresco ante cambios de tzdata | Docker, revisión, 149 atletas, ensayo sobre un respaldo de producción | Docker, revisión, producción | sección 4 | **PUB + VP (servidor)** |
| Push | Sin aceptación en el dominio de Cloudflare | Las suscripciones existentes son de la etapa de Netlify | — | Inventario de solo lectura | Producción | sección 7 | **DIEGO** (entrega y clic) |
| O2 | Alta pública con autoconfirmación | Configuración de Auth | Sin cambios (el encargo prohíbe tocarla para compensar D2) | — | Producción | — | DIEGO decide |

## 3. D2 · Retirada de la IA antigua

**Comprobaciones previas (solo lectura).**
- `generate-athlete-analysis` estaba ACTIVE v11 en producción. El código desplegado, descargado sin invocar nada, coincide con `ab28d0f`: auditor 2.3.1, modelo `gemini-3.7-flash`. Se puede consultar en `git show ab28d0f:supabase/functions/generate-athlete-analysis/index.ts`; lee la clave de `Deno.env`, sin valores en el código.
- 0 invocaciones en los registros de las últimas 24 h. Ni `src/` ni las otras tres funciones la referencian, ni leen `GEMINI_API_KEY`.
- **Corrección del informe del 3 dic.** No era «cualquier cuenta autenticada»: la función solo llegaba al proveedor para `SUPER_ADMIN` o para un coach ÉLITE con un atleta asignado, y escribía `athletes_profile.ai_diagnosis` con `service_role`.

**Retirada (4 dic, UTC).**
1. 03:06:20 — POST sin credenciales: 401 en las cuatro funciones.
2. 03:06:28 — `functions delete generate-athlete-analysis --project-ref kfcprkjhlcimdfcxputm`.
3. 03:06:37 — `secrets unset GEMINI_API_KEY`.
4. 03:06:41 — el mismo POST devuelve 404 `NOT_FOUND`.

**Después.**
- Funciones: `genesis-account-lifecycle`, `genesis-athlete-boundary` y `genesis-push-delivery`. El `ezbr_sha256` no cambió: es el mismo código; la versión sube por el cambio de secretos.
- Secretos por nombre: `GENESIS_VAPID_PRIVATE_KEY`, `GENESIS_VAPID_PUBLIC_KEY`, `GENESIS_VAPID_SUBJECT` y los `SUPABASE_*` del sistema. `GEMINI_API_KEY` ya no figura.
- El cron de push siguió en verde (15/15 en ese momento).
- No se llamó al proveedor ni se consumieron créditos.

**Escaneo público, solo GET** (`tools/review/public-secret-scan.mjs`):

| Destino | Antes | Después |
|---|---|---|
| Producción Cloudflare | 55 archivos, 0 | 55 archivos, 0 |
| Revisión | 56 archivos, 0 | 56 archivos, 0 (con las correcciones de interfaz) |
| `genesis-os-pro.netlify.app` | **FALLA**: `VITE_GEMINI_API_KEY` en dos módulos (D2b) | Sin cambios (no se puede recompilar) |
| `beta--genesis-os-pro.netlify.app` | 0 claves; la interfaz antigua aún cita `generate-athlete-analysis` | Esa llamada ahora recibe 404 |

**D2b.**
- La credencial de Netlify tiene 53 caracteres, empieza por `AQ.` y su sha256 empieza por `c2eb08f327e1`.
- **No** es la del secreto de Supabase: su resumen empieza por `ea1a53962efa`.
- Retirar el secreto de Supabase **no revoca ninguna de las dos claves en Google**.
- Su validez no se comprobó porque habría que llamar al proveedor. Los pasos de Diego están en la sección 10.

## 4. D13 · Rendimiento de la bandeja

**Causa demostrada.**
- `pg_catalog.pg_timezone_names` recorre tzdata en cada enumeración. En revisión tardaba 433 ms en frío, ~38 ms en caliente y hasta 2,97 s.
- En producción, las estadísticas mostraban media de 180 ms y máximo de 1,3 s.
- La bandeja F4 la enumeraba una vez por llamada, en el CTE `names`, y la validación de F3 hasta cinco veces por resolución de zona.
- En revisión, las tres RPC más lentas eran justo las que la usan: bandeja (media 403 ms, máx. 4,9 s), recordatorios (316 ms, 3,0 s) y Disciplina (225 ms, 2,7 s). El resto se movía entre 8 y 43 ms.
- El rol `authenticated` corta las consultas a los 8 s.

**Criterio de aceptación, fijado antes de corregir.**
1. La enumeración desaparece del camino habitual.
2. Los resultados son idénticos y las suites de F3, F4 y D13 quedan en verde.
3. Con 149 atletas: lectura p95 < 2 s, y revalidación + REQUEST_INFO p95 < 1 s.
4. En revisión por HTTP: mediana claramente menor y 0 errores 57014 en ≥ 100 llamadas, incluidas concurrentes.

No se subió el timeout, no se ocultaron errores, no se quitaron validaciones y no se añadieron reintentos.

**Corrección.** La migración nueva se creó con la CLI; no se editó ninguna migración instalada.
- Tabla privada `private.genesis_time_zone_names`, con RLS y sin permisos para `anon`, `authenticated` ni `service_role`.
- `private.genesis_time_zone_valid`: misma regla que F3, con respaldo a la vista si el nombre aún no está en la copia.
- `private.genesis_time_zone_names_refresh()`: refresco tras un cambio de tzdata.
- Se reescriben `private.genesis_discipline_zone_valid` y `private.genesis_triage_zones`, con las mismas fuentes y el mismo orden.
- La propia migración comprueba que la copia es igual a la vista y que el validador coincide con la regla de F3 en todos los nombres y casos límite.
- Reversión exacta en `supabase/rollbacks/20261204031242_genesis_time_zone_catalog_d13.revert.sql`.

**Medidas.** «Antes» = sin D13; «después» = con D13. Mediana / p95 en ms.

| Dónde | Operación | Antes | Después |
|---|---|---|---|
| Docker, 149 atletas, 40 medidas (SQL con sesión `authenticated`) | Lectura completa | 420,5 / 479,5 | 384,2 / 420,4 |
| | Revalidación | 41,7 / 49,6 | 11,3 / 15,5 |
| | REQUEST_INFO | 42,9 / 53,8 | 11,7 / 13,5 |
| | Recordatorios | 34,6 / 45,4 | 1,2 / 2,5 |
| | Disciplina | 34,2 / 42,2 | 1,9 / 4,2 |
| | Zonas de 149 atletas | 34,6 / 39,9 | 3,9 / 6,6 |
| Revisión, 149 atletas, 12 medidas (una transacción que se revierte) | Lectura completa | 725 / 898 | 679 / 689 |
| | Revalidación | 50,8 / 51,3 | 15,3 / 15,7 |
| | REQUEST_INFO | 50,8 / 51,3 | 15,3 / 20,9 |
| | Recordatorios | 37,4 / 37,5 | 1,9 / 3,5 |
| | Disciplina | 37,7 / 38,1 | 3,3 / 10,5 |
| Revisión por HTTP (coach pequeño, 412 llamadas por corrida) | Lectura (n = 100) | 203,7 / 308,4 | 100,0 / 119,4 |
| | Revalidación (n = 30) | 122,8 / 210,2 | 87,5 / 97,8 |
| | 80 lecturas en paralelo | 649,4 / 817,5 | 207,8 / 603,7 |
| | Recordatorios (n = 50) | 174,8 / 640,2 | 76,0 / 93,3 |
| | Disciplina (n = 50) | 154,8 / 609,3 | 76,4 / 90,4 |
| Revisión, tiempo en servidor (`pg_stat_statements` de cada corrida) | Bandeja (273 llamadas) | media 177,6 | media 44,1 |
| | Recordatorios / Disciplina | 120,1 / 126,0 | 5,4 / 6,4 |

La referencia de red de una RPC trivial fue de ~70–74 ms en ambas corridas. Ninguna de las dos tuvo errores ni 57014.

Lo que queda de la lectura con 149 atletas (≈ 290 de 330 ms en Docker) es `genesis_triage_coverage_trend`. No tiene
relación con D13 y cumple el criterio 3. No se tocó.

**Verificación.**
- Docker:
  - suites D13 12/12, F3 74/74 y F4 92/92;
  - ciclo aplicar → reaplicar (rechazada) → revertir → revertir (rechazada) → reaplicar: 8/8, con huella de catálogo exacta y datos idénticos;
  - latencia 14/14: semántica idéntica con «ahora» fijo, concurrencia, conflictos APPLIED/CONFLICT, REOPEN, aislamiento, permisos y refresco sin cambios.
- Revisión:
  - ensayo en transacción revertida, con huella **idéntica** a la de Docker;
  - aplicada y registrada (historial 94);
  - suites D13 12/12, F3 74/74 y F4 92/92;
  - HTTP «después» 10/10;
  - 149 atletas 6/6 (E.3: lectura p95 689 ms; E.4: revalidación + REQUEST_INFO p95 15,7 + 20,9 ms), sin residuos.
- Respaldo fresco de producción `prod-d13-20261204`:
  - sin deriva frente al posterior a Cloudflare (historial 88, catálogo idéntico; solo uso real en 2 tablas);
  - restauración exacta (55/55 tablas, 344 filas);
  - ensayo del lote: suites F0, F3, F4 y D13 295/295, reversión al estado base con los datos del respaldo y reaplicación con huellas idénticas.

**Producción** (`tools/release/apply-batch.mjs --batch d13`, desde el worktree enlazado a producción):
- preflight correcto;
- ensayo dentro de la transacción idéntico al ensayo sobre el respaldo;
- aplicada; catálogo = estado ensayado;
- registrada con 1 sentencia, sha256 `1d1800865037…`; historial **89**.

Después de aplicar:
- la copia tiene 598 nombres, igual que la vista de producción (Docker tiene 1 196; por eso la huella es de catálogo y no de recuentos);
- la bandeja ya no enumera tzdata;
- `authenticated` no puede leer la copia;
- el cron de push sigue 10/10;
- los datos de personas son idénticos al respaldo: 55 tablas iguales y una nueva, la copia.

La migración no cambia ninguna API: la interfaz publicada (`92fa65d`) sigue funcionando, así que el servidor se publicó antes que la interfaz.

## 5. Interfaz · D9–D12

| Métrica del barrido (36 pantallas de revisión, 4 perfiles, 2 viewports) | B2 (`691c892`) | C (`37b6d26`) |
|---|---|---|
| Códigos internos visibles | 14 | 6. Son solo los nombres de 3 cuentas QA preexistentes de revisión (datos, no interfaz), en 2 viewports |
| Textos bajo 4,5:1 (bajo 3:1) | 2 (0) | **0 (0)** |
| Lecturas a Supabase (suma de las 36 cargas) | 785 | **596 (−24 %)** |
| Lecturas repetidas (cota inferior: el JSON lista hasta 6 endpoints por pantalla) | ≥ 244 | **≥ 70 (−71 %)** |
| Endpoints leídos más de una vez (suma de `dup` por pantalla en el registro) | 219 | **59 (−73 %)** |
| Desborde, texto roto o mezcla, errores de consola, foco sin indicador, controles sin nombre | 0 | 0 |

**Registro (D10), contraste renderizado.** `tools/review/register-contrast-browser.mjs` solo hace GET y responde Supabase
localmente. Mide `/register/athlete` y `/register/coach` en ES y EN, a 1280 y 390 px:

| Paquete | Textos medidos | Mínimo | Bajo 4,5:1 |
|---|---|---|---|
| Producción `92fa65d` (sin la corrección; control negativo) | 36 | 3,98:1 | 36 |
| Revisión `37b6d26` | 36 | **8,79:1** | **0** |

Además se comprueba que el idioma se aplica (`lang` = es/en), así que el texto en inglés se mide de verdad.

**D11 en detalle.** Se mantiene cada recarga necesaria:
- al montar;
- al entrar otra cuenta (`SIGNED_IN` con otro usuario);
- al cerrar sesión;
- con `USER_UPDATED` y `PASSWORD_RECOVERY`;
- por foco, visibilidad y el intervalo de 60 s del tema;
- por el cambio del tema del administrador en otra pestaña.

Solo se omiten `INITIAL_SESSION`, que repite la carga del montaje, y `SIGNED_IN`/`TOKEN_REFRESHED` de **la misma** cuenta ya
cargada. El idioma solo da la cuenta por cargada tras una lectura correcta: si la lectura falla, la siguiente confirmación de
sesión vuelve a leer.

## 6. Pruebas y resultados

**Unitarias, lint y compilación** (`npm run verify`):
- `4f47ae3` (D2, D13): 144/144 (`verify-d2-d13.txt`).
- `37b6d26` (interfaz): **150/150**, con 6 nuevas en `tests/unit/closure-ui-text.test.mjs` (D9 ×2, D10, D11, D12 ×2); lint y build correctos (`verify-ui.txt`).
- Punta del PR, con las herramientas y la documentación: 150/150, lint y build correctos (`verify-final.txt`).

**SQL de D13:** sección 4 (Docker, revisión y ensayo sobre el respaldo fresco de producción, 295/295).

**Batería alojada C.** Revisión sirviendo `37b6d26`; cada arnés comprueba `version.json` antes de crear nada. En serie, el 4 dic (UTC).
Registros en `regression-c/`:

| Arnés | Resultado |
|---|---|
| `acceptance-gaps-e2e` (brechas) | 38/38 |
| `ui-sweep-browser` | 36 pantallas: 0 textos bajo 4,5:1, 596 lecturas, 0 errores de consola; 6 «códigos» que son nombres de 3 cuentas QA preexistentes (datos); sin restos |
| `f1-hosted-e2e` · `f2-hosted-e2e` · `f3-hosted-e2e` · `f3-legacy-paths` · `f4-hosted-e2e` | 33/33 · 42/42 · 25/25 · 9/9 · 24/24 |
| `onboarding-hosted-e2e` · `export-browser` | 28/28 · 18/18 |
| `localization-browser` · `theme-brand-browser` · `statistics-notifications-browser` | 15/15 · 18/18 · 18/18 |
| `served-sw-browser` | 13/13 |
| `exercise-library-browser` · `nutrition-survey-browser` · `protocol-reevaluation` · `womens-performance-browser` | 9/9 · 3/3 · 2/2 · 3/3 |
| `auth-redirect-check` | Destino de revisión PERMITIDO; cuenta QA borrada |
| `access-brand-browser` | La 1.ª corrida no probó nada: sin `GENESIS_ACCESS_URL` busca un servidor local (`run1`). Repetida con la URL de revisión: correcta (ES/EN, escritorio y móvil, errores de acceso, recuperación, enlaces de alta, sin desborde ni errores JS) |
| `admin-brand-browser` | **No aplicable.** Es un arnés local de F3 que exige un servidor en 127.0.0.1 y cuentas fijas con contraseña; falló al conectar sin probar nada. No formaba parte de la batería del 3 dic. Para D9 se sustituye por la prueba siguiente |
| `admin-labels-browser` (nuevo, D9) | **17/17**, ES y EN: filtro con valores canónicos y etiquetas, tabla de coaches, solicitud UPGRADE, medidores, desglose al directorio filtrado por el coach, 0 códigos en plan y estado de las 13 filas de coaches, 0 peticiones a producción y sin errores de página. Ver la incidencia de limpieza en la sección 11 |
| `register-contrast-browser` (nuevo, D10) | Revisión: 36 textos, mínimo 8,79:1, 0 bajo 4,5:1. Producción `92fa65d` (control negativo): 36 bajo 4,5:1, mínimo 3,98:1 |

No queda ningún fallo abierto en la batería.

## 7. Push

**Inventario en producción** (lecturas acotadas, sin endpoints ni claves):
- Función `genesis-push-delivery` v3 (`verify_jwt=false`, autenticada con la clave del Vault).
- Secretos `GENESIS_VAPID_*` presentes; clave pública en el paquete (`push_public_key: true`).
- El SW tiene `push` y `notificationclick`; el segundo navega a la ruta segura de la notificación o abre una ventana nueva.
- Cron `genesis-push-delivery-every-minute`: 60/60 correctas en la última hora. Vault: `genesis_push_dispatch_url` apunta al proyecto de producción y `genesis_push_dispatch_key` está presente.
- **Suscripciones:** 2 activas, ambas FCM, de 2 usuarios, creadas el 28 nov, en la etapa de Netlify.
- **Entregas:** 5 `DELIVERED` con HTTP 201; la última, el 30 nov.
- **Ninguna suscripción se ha creado desde el dominio de Cloudflare.**

**Separación de capas.**

| Capa | Estado |
|---|---|
| Bandeja interna y Realtime | AR (statistics-notifications y f4) |
| Permiso del navegador, suscripción en el dominio de Cloudflare, entrega y clic | **No probados** → DIEGO |

**Revisión.** No tiene `genesis-push-delivery`, VAPID ni `VITE_GENESIS_VAPID_PUBLIC_KEY` (`push_public_key: false`). No se
configuró en este bloque. Hacerlo exigiría:
- un par VAPID nuevo solo para revisión (nunca el de producción);
- desplegar la función;
- programar el cron con su Vault;
- añadir la variable a la compilación del Worker de revisión.

Aun así, la entrega real exige un navegador con permiso, así que sería igualmente una prueba de Diego.

**Push no se declara probado.** La prueba manual de Diego está en la sección 10.

## 8. Publicación

### Actualización posterior: PR #5 publicado y verificado (4 diciembre 2026)

La integración oficial de GitHub permitió crear y fusionar https://github.com/diegoenrique1122/genesis-suite/pull/5
sin leer credenciales guardadas de Git. CI del PR `47323508539` y del merge `47323710636`: success.
Merge commit de producto: `375f10aa57055bc185131b9a84d75365cf98790d`, árbol idéntico al candidato `e21d9a7`
(`ac3acd945e72a52a47a95816b33ceb2e928d2029`).

Cloudflare build `4aa98c49-d141-426b-87ea-413ca105ba57` completado; Worker version
`eda92b33-bc6a-4588-96e8-fb890fff7ca7`. El dominio oficial sirve ese commit.

Verificación posterior, sin iniciar sesión ni escribir datos en producción:
- Paquete servido: **16/16**, 54 archivos descargados sin faltantes; destino correcto y banderas apagadas.
- Service worker y rutas profundas en navegador: **13/13**, sin cachés de la app ni errores de página.
- Registro ES/EN, 1280 y 390 px: **36 textos secundarios**, mínimo **8,79:1**, cero por debajo de 4,5:1.
  Esta comprobación se limita a esos textos; no acredita todo el contraste de todas las pantallas.
- Escaneo público: **56 archivos**, cero claves detectadas, cero referencias IA y cero errores de descarga.
- Función retirada: POST sin credenciales devuelve **404**; no se llamó al proveedor.
- Catálogo de producción idéntico al ensayo D13, historial **89**, versión D13 presente exactamente una vez.
- Bloqueo Netlify: **8/8**; Cloudflare permitido. No se modificó ni reaplicó ninguna migración.
- Docker: no quedan contenedores ni volúmenes cuyo nombre incluya `genesis-restore`.

La interfaz D1, D3–D12 ya está publicada. Sigue pendiente la revocación de las dos claves en Google,
el recorrido autenticado de Diego y la entrega/clic push. F5 y el piloto no se dan por iniciados ni aceptados.
Los párrafos previos al PR que siguen se conservan como antecedentes, no como acciones pendientes actuales.

| Pieza | Estado |
|---|---|
| Servidor (D13) | **Publicado y verificado** en producción (sección 4) |
| Retirada de la IA (D2) | **Hecha y verificada** en producción |
| Interfaz (D1, D3–D12) | Publicada mediante PR #5, `375f10a`; verificaciones posteriores correctas (arriba) |

**Bloqueo histórico, resuelto mediante integración oficial.** En este equipo no está instalado `gh`. El uso de la credencial de Git contra la API de GitHub fue
rechazado por el control de permisos el 3 dic (`docs/CLOUDFLARE_MIGRATION_RELEASE_PLAN.md`, «GitHub»). Por eso Diego tiene
que abrir y fusionar el PR en github.com. No se sorteó.

**Árbol publicado.** La punta del PR difiere de `37b6d26`, el commit servido en revisión, solo en
`tools/release/`, `tools/review/` (las pruebas de contraste del registro y de Super Admin) y `docs/`. `src/`, `public/`, `index.html`, la configuración de compilación y `package*.json` son
idénticos: `git diff --stat 37b6d26 <punta> -- src public index.html package.json package-lock.json vite.config.js tailwind.config.js postcss.config.js wrangler.jsonc scripts/hosting` sale vacío.

**Verificación posterior, sin cuentas** (`<merge>` = commit de merge en `main`):
1. `npm run verify:cloudflare:served -- --target production --commit <merge>` → 16/16.
2. `GENESIS_APP_COMMIT=<merge> node tools/review/served-sw-browser.mjs --production-public` → 13/13.
3. `node tools/review/public-secret-scan.mjs https://genesis-os.diegoenrique1122.workers.dev` → 0.
4. `GENESIS_APP_URL=https://genesis-os.diegoenrique1122.workers.dev GENESIS_APP_COMMIT=<merge> node tools/review/with-review-keys.mjs tools/review/ui-sweep-browser.mjs --production-public https://genesis-os.diegoenrique1122.workers.dev` → páginas públicas sin textos bajo 4,5:1.
5. `POST /functions/v1/generate-athlete-analysis` sin credenciales → 404.
6. Lecturas de servidor: historial 89 y errores de las RPC después de publicar.

**Reversión.**
- Interfaz: en Cloudflare, Worker `genesis-os` → *Deployments* → la versión anterior; o revertir el merge.
- Servidor: `supabase/rollbacks/20261204031242_genesis_time_zone_catalog_d13.revert.sql`, probada en Docker, revisión y la copia de producción.

## 9. Cambios de servidor y secretos (solo nombres)

| Proyecto | Cambio |
|---|---|
| Producción | Borrada la Edge Function `generate-athlete-analysis`. Retirado el secreto `GEMINI_API_KEY`. Migración `20261204031242_genesis_time_zone_catalog_d13` aplicada y registrada (historial 89): tabla `private.genesis_time_zone_names` y funciones `private.genesis_time_zone_valid`, `private.genesis_time_zone_names_refresh`, `private.genesis_discipline_zone_valid` y `private.genesis_triage_zones` |
| Revisión | La misma migración, aplicada y registrada (historial 94) |
| Cloudflare / Netlify / Auth | Sin cambios de configuración. Revisión compiló `37b6d26` desde `release/cloudflare-migration-f4` (avance rápido). El bloqueo de Netlify sigue |

## 10. Pasos para Diego

1. **Abrir y fusionar el PR.**
   - Abrir https://github.com/diegoenrique1122/genesis-suite/compare/main...fix/post-cloudflare-closure-20261203?expand=1.
   - Pegar el cuerpo propuesto en `.lab/closure/pr-body.md` de la copia `genesis-cloudflare`.
   - Esperar el CI en verde y fusionar con **merge commit**, sin squash ni rebase.
   - Después, comunicar el commit de merge para la verificación de la sección 8.
2. **Revocar las credenciales de Google.** Son dos operaciones aparte; no borres otras claves ni otras integraciones.
   - Clave del servidor, la que tenía Supabase. Su sha256 empieza por `ea1a53962efa`, está en Google AI Studio → *API keys*.
   - Credencial incrustada en Netlify (D2b). Su sha256 empieza por `c2eb08f327e1` y el valor empieza por `AQ.`. Está en Google Cloud → *APIs y servicios* → *Credenciales*, o en las claves de Vertex AI.
   - Para identificar cada una sin mostrarla, copia la clave candidata y, en PowerShell, ejecuta `$b=[Text.Encoding]::UTF8.GetBytes((Get-Clipboard).Trim()); -join ([Security.Cryptography.SHA256]::Create().ComputeHash($b)[0..5] | % { $_.ToString('x2') })`. Revoca la que coincida.
3. **Recorrido autenticado** con su cuenta de coach, después del merge, en https://genesis-os.diegoenrique1122.workers.dev/:
   - «Hoy» y roster (debe cargar sin esperas largas);
   - la ficha de un atleta, con General, Entreno, Nutrición, Disciplina e Historial;
   - perfil;
   - ES ↔ EN;
   - kg ↔ lb en estadísticas;
   - exportar PDF y Excel.
   No guardes cambios sobre atletas reales ni uses contraseñas de atletas. «Luce bien» no basta: anota qué pantalla abriste y qué viste.
4. **Push en su dispositivo**, en el dominio de Cloudflare:
   1. Iniciar sesión como coach y activar las notificaciones (permiso del navegador).
   2. Comprobar que aparece «activadas».
   3. Desde **su cuenta de atleta separada**, enviarle un mensaje de chat.
   4. Comprobar que la notificación llega con la app cerrada o en segundo plano.
   5. Tocarla: debe abrir la conversación o la ruta del aviso.
   6. Desactivar las notificaciones y comprobar que deja de recibirlas.

   Anotar dispositivo, navegador y hora. Una campana o una suscripción guardada no cuentan como entrega.
5. **O2**: decidir si el alta pública sin confirmar el correo es intencional. No se cambió.
6. **Safari/iOS**, si tiene un iPhone: iniciar sesión y abrir «Hoy».

## 11. Limpieza y datos

**Producción.**
- No se creó ninguna cuenta, no se sembraron datos, no se enviaron correos ni notificaciones y no se usó ninguna contraseña. Las comprobaciones fueron GET públicos o lecturas acotadas.
- Tras aplicar D13, los datos de personas son idénticos al respaldo `prod-d13-20261204`: 55 tablas iguales y una nueva, la copia de zonas (`prod-data-after-d13.txt`).
- Lectura final (4 dic, ~04:35 UTC):
  - historial 89, última versión `20261204031242`;
  - 0 cuentas `qa-*`, `f0-*` o `@example.test`;
  - 598 nombres en la copia.

**Revisión.**
- El censo tras la batería C y la prueba D9 es **idéntico** al del 3 dic tras B2 (`regression-c/census-after-c.json`):
  - 23 cuentas preexistentes;
  - los mismos recuentos de tablas;
  - la misma huella de ids, `9d6132d6…`.
- Hubo una incidencia, ya corregida:
  - La 1.ª corrida de `admin-labels-browser` dejó 1 aviso `ADMIN_REQUEST` dirigido a un Super Admin QA preexistente: la solicitud de prueba avisa a todos los Super Admin y la limpieza no lo cubría.
  - Se borró solo ese aviso: huérfano y creado dentro de la ventana de la corrida.
  - Se corrigió la limpieza del arnés. La 2.ª corrida, 17/17, no deja restos.
- La escala D13 con 149 atletas se ejecutó en una transacción revertida: 0 residuos y catálogo D13 intacto.

**Conservado.** No se borró nada de recuperación.
- Respaldos en `C:\Users\diego\genesis-backups\`: `prod-d13-20261204`, `prod-cloudflare-post-20261203`, `prod-A`…`prod-E` y `ventana`.
- Ramas: `qa/cloudflare-acceptance-20261203`, `docs/cloudflare-production-window-20261203`, `release/cloudflare-migration-f4` y esta rama, todas en `origin`.
- Worktrees y stashes, sin tocar.
- El worktree nuevo `genesis-closure-prod` queda desacoplado y enlazado a producción. Úsalo solo para las herramientas de publicación y lecturas.
- Docker: se detuvo la pila desechable `genesis-restore`, que tenía la copia restaurada del respaldo de producción. Se conserva su volumen; el respaldo no se tocó. Las pilas `genesis-f0`, `genesis-f3` y `genesis-f4`, sin tocar.
- Netlify mantiene el bloqueo. En Edge solo se borró `generate-athlete-analysis`.

## 12. Veredicto

**Cerrado y verificado en producción:**
- D2: la función IA está retirada y el secreto quitado.
- D13: la causa está demostrada; la migración, medida, ensayada, publicada y verificada, con los datos preservados.

**Publicado y verificado públicamente:** las correcciones de interfaz D1, D3–D12 mediante PR #5 (sección 8).

**Cierre integral del bloque: NO DECLARADO.** Faltan pasos de Diego:
1. revocar las dos credenciales de Google (D2, D2b);
2. el recorrido autenticado con su cuenta;
3. la entrega y el clic de push en su dispositivo.

**¿Se puede empezar F5?** **Todavía no.** Queda en condiciones de empezar cuando:
1. el PR esté fusionado y la verificación posterior en verde (paquete 16/16, SW 13/13, páginas públicas sin textos bajo 4,5:1 y escaneo con 0);
2. Diego confirme la revocación de ambas credenciales en Google;
3. el recorrido autenticado de Diego no deje defectos bloqueantes.

Push (entrega y clic) es la cuarta condición. Si Diego decide empezar F5 sin probarlo, debe quedar escrito como limitación aceptada
por él; no se da por probado.

F5 no se ha iniciado y el piloto completo **no** se declara aceptado.

**Actualización, 4 dic (tarde).** La condición 1 se cumplió: PR #5 publicado y verificado (sección 8). Las condiciones 2 a 4
siguen pendientes de Diego. Estado por pendiente, contrato de push, hallazgo P1 (suscripciones heredadas de Netlify) y
decisión O2: `docs/audits/pre-f5-pending-2026-12-04.md`. Veredicto vigente: **NO LISTO PARA F5**.

**Actualización posterior.** La condición 2 cambió: A1 está eliminada en Google y A2 no se localizó como clave activa. Para la
condición 4 existe una vía de prueba individual, PUSH-ST, aceptada en revisión y sin publicar en producción. Las condiciones 3
y 4 siguen pendientes de Diego.
