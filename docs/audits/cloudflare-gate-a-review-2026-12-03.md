# Migración a Cloudflare · Puerta A: aceptación sobre el paquete SERVIDO por Cloudflare (revisión) · 3 dic 2026

**Resultado: SUPERADA.** Todas las pruebas se ejecutaron contra `https://genesis-os-review.diegoenrique1122.workers.dev`
(Worker `genesis-os-review`, Workers Builds), no contra localhost ni otra compilación, y contra Supabase de revisión
`tmavvpogmyhecocmhrtz`. Evidencias redactadas en `docs/audits/cloudflare-gate-a-2026-12-03/`.

## Paquete aceptado

| | |
|---|---|
| Commit servido | `a083d5ccc6a45b925342d01a69c46e6c3ecea09c` (CFM4.1: dependencias corregidas, ver `cloudflare-npm-audit-2026-12-03.md`) |
| Origen | `version.json`: `source: workers-builds`, `dirty: false`, `target: review`, `supabase_ref: tmavvpogmyhecocmhrtz` |
| Compuertas | `VITE_TRAINER_PRO_V2_WRITE=false`, `VITE_COACH_ATHLETE_INVITATIONS=false` (versión y valor efectivo en el paquete) |
| Push | `push_public_key: false` (revisión no tiene clave VAPID pública) |
| Antes de crear QA | Cada arnés comprueba `version.json`, `<meta genesis-build>`, commit esperado sin árbol sucio, destino de revisión, compuertas apagadas y ausencia del ref de producción y de secretos (`tools/review/served-app.mjs`) |

Los commits posteriores a `a083d5c` en la rama solo cambian `tools/`, `scripts/lab/`, `tests/` y `docs/`; el paquete de la app
es el mismo (se comprueba al publicar comparando los assets servidos).

## Resultados

| Área | Arnés | Resultado |
|---|---|---|
| Paquete servido: identidad, módulos, compuertas, secretos, cabeceras, rutas profundas, SW sin caché, `_redirects`, SPA | `verify:cloudflare:served --target review --commit a083d5c` | **17/17** |
| Service worker en navegador: ámbito raíz, sin `fetch` ni cachés, recarga desde red, actualización sin espera, 4 rutas profundas protegidas con recarga, sin marca anti-bucle | `served-sw-browser.mjs` (nuevo) | **13/13** |
| F1: objetivos, alta con fotos comprimidas, índices de avisos, fotos de comida y progreso | `f1-hosted-e2e.mjs` | **33/33** |
| F2: nutrición, propuestas del coach, calendario, cola, ajustes de revisión; 7 perfiles × 4 apps × escritorio/móvil | `f2-hosted-e2e.mjs` | **42/42** |
| F3: Disciplina · Hoy, ventanas de fecha, permisos por plan, Women's sin datos hormonales | `f3-hosted-e2e.mjs` | **25/25** |
| F3.1: camino antiguo de escritura de Disciplina (adversarial, sesiones reales) | `f3-legacy-paths.mjs` | **9/9** |
| F4: bandeja Hoy, triage, conflictos de revisión, revocación de Women's con la página abierta, chat, tope de coaches referidos 149 | `f4-hosted-e2e.mjs` | **24/24** |
| Alta con fotos opcionales: Auth, Edge `genesis-athlete-boundary` y Storage reales; aislamiento de fotos; invitación nominal por RPC (sin compuerta de interfaz); capacidad Evolución «0 / 15» → 1 de 15 y rechazo de Élite | `onboarding-hosted-e2e.mjs` | **28/28** |
| Exportación PDF/Excel (calendario e historial) en escritorio y móvil + publicación nueva con pestaña abierta (módulo antiguo → una recarga, misma ruta) | `export-browser.mjs` | **18/18** |
| Idioma ES/EN en coach, atleta, alta, Super Admin y chat | `localization-browser.mjs` | **15/15** |
| Marca blanca: 3 paletas × 9 rutas, logo y marca de agua, cambio en sesión abierta | `theme-brand-browser.mjs` | **18/18** |
| Contraste y paletas, kg/lb, estadísticas, centro de avisos, objetivos, encuesta | `statistics-notifications-browser.mjs` | **18/18** |
| Women's Performance: resumen consentido, aislamiento del coach ajeno, sugerencias | `womens-performance-browser.mjs` | **3/3** (+ revocación en F4 W.1) |
| Biblioteca de ejercicios: búsqueda, sustitución, rutina, ES/EN, compuerta por plan | `exercise-library-browser.mjs` | **9/9** |
| Encuesta de nutrición y nueva solicitud | `nutrition-survey-browser.mjs` | **3/3** |
| Reevaluación versionada del protocolo (servidor) | `protocol-reevaluation.mjs` | **OK** |
| Pantalla de acceso: escritorio/móvil, ES/EN, error, recuperación, enlaces de alta (Auth simulado) | `access-brand-browser.mjs` | **OK** |
| Auth: `redirectTo` de la candidata | `auth-redirect-check.mjs` | **PERMITIDO**; `site_url` sin cambios (`http://localhost:3000`) |
| Pestañas antiguas AUTENTICADAS con el bloqueo de Netlify activo en revisión | `legacy-tab-check.mjs` (nuevo) | **19/19**; bloqueo retirado después (rol `authenticator` sin `pgrst.*`, sin esquema) |

## Pestañas antiguas autenticadas (detalle)

Con sesiones reales de coach y atleta QA y la cabecera `Origin: https://genesis-os-pro.netlify.app`:
- PostgREST: perfil, guardado antiguo de Disciplina (RPC y columna), `insert` en `daily_logs`, RPC nuevo de Disciplina, chat,
  avisos, bandeja F4 y lista de atletas → **503 `GENESIS_MOVED`** (9/9). Las mismas cuentas desde el origen de Cloudflare: 200.
- Fuera del bloqueo (medido): Auth inicia sesión y renueva el token; Storage acepta una foto en la carpeta propia (objeto
  huérfano, porque el registro que la referenciaría está bloqueado); Edge responde con su validación de servidor
  (`SAVE_ONBOARDING_DRAFT` de un atleta ya activado → `INVALID_DRAFT_INPUT`; `EVALUATE_BADGES` → OK, lógica sin cambios).
- Datos: ninguna escritura bloqueada dejó filas (`daily_logs` 0, chat 0, `discipline_metrics` igual).
- Aprendizaje incorporado al arnés: con columnas o firmas inexistentes PostgREST responde `PGRST204`/`PGRST202` antes de
  ejecutar `db_pre_request`; las cargas de prueba usan el esquema vigente.

## Fallos encontrados y causa (ninguno de producto)

| Fallo | Clasificación | Corrección |
|---|---|---|
| F1: faltaban las fotos de dominio público en `.lab/f1/pd-photos` | Configuración local | Copiadas de otra copia de trabajo (mismas sumas sha256) |
| F4: `LegacyDbConfigLoginRoleStatusError` 502 al preparar el rol del CLI (reproducido 1 de 3 veces) | Plataforma (API de gestión) | `scripts/lab/linked-query.mjs`: reintento acotado SOLO de ese 5xx previo al SQL; prueba unitaria |
| Alta: `.lab/review-dist` no existe en modo servido | Arnés (introducido en CFM4.0) | Se crea el directorio |
| Idioma y estadísticas buscaban las estadísticas en «General» | Arnés desfasado: `2eb55d3` las llevó a «Historial» | Abren `?tab=history` |
| Idioma: formulario antiguo de Disciplina | Arnés desfasado: F3 lo sustituyó por «Disciplina · Hoy» | Textos de la pantalla F3 |
| Idioma y estadísticas: objetivo «Pérdida de Grasa» | Arnés desfasado: contrato F1 (la interfaz usa códigos) | `FAT_LOSS` y su etiqueta |
| Biblioteca: bloqueo esperado con Evolución | Arnés desfasado: F0 permite editar a Evolución | Se baja a Ignición |
| Encuesta: botón «Solicitar nueva encuesta» | Arnés desfasado: `2eb55d3` lo renombró | «Solicitar actualización nutricional» |
| Acceso: leía el `h1` de la pantalla de carga | Arnés (carrera con red real) | Espera `#access-headline` |
| Push: el arnés exigía «Activar» habilitado | Arnés: revisión no tiene VAPID | Comprueba el comportamiento de cada entorno |
| `theme-brand` no borraba sus cuentas ni el logo | Arnés sin limpieza (origen de 3 cuentas `qa-nutrition` previas) | `finally` con comprobación; borrada solo la corrida propia `d9236818` |
| `statistics-notifications` dejaba 2 mensajes de chat | Arnés (sin cascada en `chat_messages`) | Borra el chat de la corrida y comprueba; borrados los 2 mensajes propios |

## Limpieza y conservación

Censo agregado de revisión antes y después (sin datos personales): cuentas 23 → 23 con la **misma huella de IDs**;
`users_master`, perfiles, programas, avisos, chat y `daily_logs` iguales. Las 23 cuentas previas (fixtures de otras fases,
incluidas 3 `qa-nutrition` de una corrida antigua de `theme-brand`) se conservan: no pertenecen a estas corridas.

## Limitaciones

- **Push**: revisión no tiene clave VAPID pública. Se verificó el comportamiento previsto (botón deshabilitado con «Avisos del
  dispositivo pendientes de configuración»); push **no está aceptado** en revisión. Producción lleva la clave VAPID versionada; la
  reactivación por usuario en el dominio nuevo se documenta en el plan.
- Navegadores: Chrome de escritorio con emulación móvil (390×844). Sin dispositivos físicos.
- Realtime del chat y de la bandeja: cubierto por F4 contra el proyecto alojado; no por separado.
- Topes por plan: se ejercitaron Evolución 15 (alta) y el tope 149 de referidos (F4 R.1); el tope de Ignición no tiene una
  comprobación específica sobre el paquete servido (Ignición se cubre como plan de solo lectura en F2 X.6, F3 P.14, F4 H.3 y
  la biblioteca).
