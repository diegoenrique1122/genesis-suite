# Aceptación integral posterior a la migración a Cloudflare

Fecha: 3 de diciembre de 2026. Rol: Responsable Principal de QA y Auditor Técnico. F5 no se inicia ni forma parte de
este trabajo. Esto es una **aceptación técnica del hosting y del uso operativo**: no es una aceptación clínica,
comercial ni del producto completo, y no declara aceptado el piloto.

> **Actualización del 4 dic 2026.** El bloque de cierre posterior se documenta en
> `docs/audits/post-cloudflare-closure-2026-12-04.md`. En producción, D2 está retirado y D13 corregido. D9–D12 quedan
> corregidos y aceptados en revisión. La tabla de defectos de abajo refleja esos estados; el resto del informe se conserva
> como registro del 3 dic.

Evidencias redactadas (sin correos, JWT, claves ni UUID): `docs/audits/cloudflare-acceptance-2026-12-03/`.
Resumen de los barridos de interfaz: `ui-sweep-a.md` y `regression-b/ui-sweep-b.md` en esa carpeta.

## 1. Qué se evaluó

| Elemento | Valor |
|---|---|
| Commit publicado (producción) | `92fa65d2ec7807bdcd09be4e78892417cb669746` (merge del PR #4), árbol `a9b0d6513ad2…` |
| Paquete de revisión usado para A | `b7532606e45b…`, **mismo árbol** `a9b0d6513ad2…` que el publicado: Workers Builds, `dirty: false`, Supabase de revisión |
| Commit de corrección (B) | `ab0de4ceb6cf…` en `qa/cloudflare-acceptance-20261203`; servido en revisión por Workers Builds (`built_at` 2026-12-03T20:22:01Z) |
| Producción | https://genesis-os.diegoenrique1122.workers.dev/ · Supabase `kfcprkjhlcimdfcxputm` |
| Revisión | https://genesis-os-review.diegoenrique1122.workers.dev/ · Supabase `tmavvpogmyhecocmhrtz` |
| Compuertas en ambos paquetes | `VITE_TRAINER_PRO_V2_WRITE=false`, `VITE_COACH_ATHLETE_INVITATIONS=false` |

Worktrees: `C:\Users\diego\genesis-cloudflare` (rama de QA; CLI enlazada a revisión `tmavvpogmyhecocmhrtz`, comprobado).
`C:\Users\diego\genesis-cloudflare-prod` no se usó ni se cambió su enlace.

## 2. Método y límites

- **Producción**: solo lecturas públicas y de metadatos:
  - verificación del paquete servido;
  - service worker y rutas;
  - pantalla de acceso con Supabase interceptado;
  - bloqueo de Netlify;
  - estado del lote de migraciones;
  - configuración pública de Auth;
  - cabeceras de caché;
  - inventario de funciones Edge y nombres de secretos.

  No se crearon cuentas, no se escribió nada, no se invocó ninguna función y no se envió nada a usuarios reales.
- **Revisión**: arneses de navegador y servidor contra el paquete **servido** (`GENESIS_APP_URL` + `GENESIS_APP_COMMIT`). Antes de crear cuentas, cada arnés comprueba la identidad del paquete (K0.S).
  - Cuentas sintéticas por corrida (`qa-acc-*`, `qa-uis-*` y las de cada arnés), siempre en serie.
  - Limpieza en `finally` con recuento.
  - Censo antes y después de cada fase.
- **Local**: `npm run verify` (lint, verificadores, pruebas unitarias y build). Una prueba local no se cuenta como aceptación alojada.
- Las claves de revisión solo existen en memoria (`with-review-keys.mjs`). No se imprimió ninguna clave, token ni contraseña. No se usó service_role en el frontend.

## 3. Inventario: módulos × perfiles

Perfiles cubiertos en revisión:
- anónimo;
- atleta Ignición, Evolución y Élite (ES/EN, móvil/escritorio, Women's);
- coach Ignición, Evolución y Élite (ES/EN);
- Super Admin;
- cuenta suspendida;
- coach ajeno.

| Módulo | Anónimo | Atleta | Coach | Super Admin | Arneses |
|---|---|---|---|---|---|
| Acceso, alta, invitación | ✔ | ✔ | ✔ | — | access-brand, onboarding, acceptance-gaps (INV), f1 (A/B) |
| Rutas y permisos por plan | ✔ | ✔ | ✔ | ✔ | acceptance-gaps (R, M), f1/f2/f3 (G: 7 perfiles × 4 apps) |
| Topes B2B y activación | — | — | ✔ | — | acceptance-gaps (CAP), onboarding (C.5–C.7) |
| Objetivos y nutrición (El Arquitecto) | — | ✔ | ✔ | — | f1 (C–E), f2 (J, X), nutrition-survey, protocol-reevaluation |
| Trainer Pro e historial (V2 apagada) | — | ✔ | ✔ | — | acceptance-gaps (T), onboarding (T.1), f3 (P.5), export, statistics |
| Disciplina y bandeja «Hoy» | — | ✔ | ✔ | ✔ (rechazo) | f3, f3-legacy-paths, f4 |
| Women's Performance | — | ✔ | ✔ | — | womens-performance, f3 (P.15), f4 (W.1) |
| Chat y avisos | — | ✔ | ✔ | — | acceptance-gaps (CH), f4 (C, L), statistics-notifications, onboarding (C.1–C.2) |
| Interfaz, idioma, tema, accesibilidad | ✔ | ✔ | ✔ | ✔ | ui-sweep, localization, theme-brand, access-brand |
| Exportación y rendimiento | — | — | ✔ | — | export, ui-sweep (perf) |

## 4–14. Matriz de cobertura (A = commit publicado; B en la sección 13)

Columnas: escenario · resultado esperado · entorno · tipo · evidencia · resultado. «Auto» = automatizado.

### 4. Publicación y aislamiento de entornos

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Hosting/anónimo | Paquete servido = commit publicado, destino y compuertas, sin secretos, rutas profundas, cabeceras | 16/16 | Producción | Auto (solo lectura) | `prod-verify-served-92fa65d.txt` | PASA 16/16 |
| Hosting/anónimo | Service worker y recarga de rutas | 13/13 | Producción | Auto (sin cuentas) | `served-sw-production-92fa65d.json` | PASA 13/13 |
| Hosting/anónimo | Service worker y rutas | 13/13 | Revisión | Auto | `served-sw-browser.txt` | PASA 13/13 |
| Base de datos | Historial 88, lote F1–F4 9/9 y huella de catálogo igual a la esperada | igual | Producción | Auto (solo lectura) | `prod-batch-status.txt` | PASA |
| Transición | Bloqueo de Netlify en PostgREST: 3 orígenes y RPC → 503; Cloudflare, revisión, sufijo engañoso y sin Origin → sin bloqueo | 8/8 | Producción | Auto (sondas anónimas) | `prod-netlify-block-check.txt` | PASA 8/8 (cubre solo PostgREST; **no** Auth, Storage, Edge ni Realtime) |
| Aislamiento | Ninguna petición de los arneses de revisión llega a producción | 0 | Revisión | Auto (N0 en cada arnés) | logs `*-hosted-e2e`, `acceptance-gaps-e2e` | PASA |
| Paridad Edge | `genesis-account-lifecycle` y `genesis-athlete-boundary` iguales entre revisión y producción | igual | Ambos | Lectura + descarga a carpeta temporal | `edge-inventory.txt` | PASA (fuente idéntico y huella boundary idéntica) |
| Edge residual | Funciones de producción ⊆ funciones del código | sin restos | Producción | Lectura de metadatos | `edge-inventory.txt` | **FALLA**: `generate-athlete-analysis` ACTIVE v11 (ver D2) |
| Auth | Configuración pública de Auth de producción | — | Producción | Lectura pública | `prod-auth-public.txt` | Observación O2 |
| Caché | Cabeceras de `/`, `/sw.js` y `/assets/*.js` | revalidación del documento y del SW | Producción | HEAD públicos | `prod-cache-headers.txt` | PASA en `/` y SW; observación O1 en assets |

### 5. Cuentas, acceso y permisos

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Acceso/anónimo | Pantalla de acceso ES/EN, móvil/escritorio, error de login, recuperación y enlaces de alta (Auth simulada) | sin errores | Producción y revisión | Auto | `prod-access-public.txt`, `access-brand-browser.txt` | PASA |
| Auth/revisión | Destino de redirección Cloudflare permitido | PERMITIDO | Revisión | Auto | `auth-redirect-check.txt` | PASA (observación O3) |
| Coach Ignición | Capacidad inicial 5/0/5 | IGNICION/5/0/5 | Revisión | Auto (RPC) | gaps CAP.1 | PASA |
| Coach Ignición | Activación con doble clic en la app servida: 1 llamada, 1 programa, sin Evolución ni Élite a la venta | 1 | Revisión | Auto (navegador) | gaps CAP.2 | PASA |
| Coach Ignición | Diálogo de activación legible y sin códigos | sin códigos | Revisión | Auto | gaps CAP.2b | **FALLA** en A (D1) → PASA en B |
| Coach Ignición | **4 activaciones simultáneas por los 2 últimos cupos** | 2 aceptadas, 2 rechazadas, 5 activos (nunca 6) | Revisión | Auto (concurrencia) | gaps CAP.4 | PASA 2/2/0/5 |
| Coach Ignición | Al tope en la interfaz: «5 / 5», botón desactivado, 0 llamadas; 6.ª forzada → `GENESIS_COACH_ATHLETE_LIMIT_REACHED`; no vende Evolución | rechazos | Revisión | Auto | gaps CAP.5–CAP.8 | PASA |
| Coach Evolución | Activación desde la ficha (capacidad «0 / 15»); no puede activar Élite | — | Revisión | Auto | onboarding C.5a, C.6, C.7 | PASA |
| Atleta/alta | Código inexistente, invitación vencida, revocada o usada por otro correo → mismo 404 genérico, sin alta | rechazo | Revisión | Auto (Edge real) | gaps INV.1–INV.4, onboarding I.1–I.4 | PASA |
| Atleta/alta | Alta interrumpida en fotos: tras recargar vuelve al mismo paso con el borrador | recupera | Revisión | Auto | gaps INV.5 | PASA |
| Atleta/alta | Alta con y sin fotos; fotos ajenas rechazadas (Storage y Edge) | — | Revisión | Auto | onboarding A0–A1, F.1–F.3; f1 A–B | PASA |
| Todos | Anónimo en ruta profunda; atleta en rutas de coach; coach en rutas de atleta; ficha de atleta ajeno; cerrar sesión; sesión caducada; cuenta suspendida | acceso/denegación correctos | Revisión | Auto | gaps R.1–R.7 | PASA |
| Todos | Peticiones manipuladas: subir rol o plan, reactivarse, leer datos ajenos, RPC de coach con sesión de atleta | sin efecto/rechazo | Revisión | Auto | gaps M.1–M.4 | PASA |
| 7 perfiles × 4 apps | Acceso solo donde corresponde (escritorio y móvil) | matriz | Revisión | Auto | f1/f2/f3 G.escritorio/G.movil | PASA |
| Coach Élite | Cambio de rol inmersivo | — | — | — | Decisión vigente: cuenta de atleta separada | NO APLICA |
| Producción | Recuperación de contraseña y alta de cuentas reales | — | Producción | — | Prohibido por el encargo | NO APLICA |

### 6. Nutrición y objetivos

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Atleta/coach | Contrato de objetivos (4 códigos, ES/EN), revisión y aprobación por el coach, historial, encuesta reabierta sin tocar el objetivo, legado legible | — | Revisión | Auto | f1 A.1–E.4 (33/33) | PASA |
| Atleta/coach | Propuesta de 7 días: candados, sustitución, regeneración, aprobar ≠ vigente, programación, repetir semana | — | Revisión | Auto | f2 J.1–J.9 | PASA |
| Atleta/coach | Alergias reconocidas y no reconocidas, guarda del servidor, suplementos, objetivo ambiguo, sin coach, coach Ignición solo lectura, coach ajeno, FULFILL simultáneos, recuperación tras interrupción | — | Revisión | Auto | f2 X.1–X.15b (42/42 en total) | PASA |
| Atleta | Encuesta nutricional y reevaluación versionada | — | Revisión | Auto | nutrition-survey 3/3, protocol-reevaluation 2/2 | PASA |
| Motor | Paridad navegador/servidor en todos los casos | igual | Local + revisión | Unitarias + guarda X.2 | `npm run verify`, f2 X.2 | PASA parcial (no se recorre el espacio completo de entradas) |

### 7. Trainer Pro e historial (V2 apagada)

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Atleta (móvil) | Registro en lb: 100 lb × 8 @RIR 2, doble clic → 1 llamada y 1 sesión, LB/100 sin convertir, serie 2 sin inventar | — | Revisión | Auto | gaps T.1 | PASA |
| Coach | Tras cambiar la rutina, la sesión conserva su instantánea; el historial muestra 100 lb (nunca kg) | — | Revisión | Auto | gaps T.2 | PASA |
| Atleta Evolución | Trainer Pro en modo v1 con la compuerta V2 apagada | v1 | Revisión | Auto | onboarding T.1, version.json | PASA |
| Coach | Estadísticas: paletas, kg/lb, accesibilidad de la unidad | — | Revisión | Auto | statistics-notifications (18) | PASA |
| Escritura V2 | Registro con V2 | — | — | — | Compuerta apagada en ambos paquetes | NO APLICA |

### 8. Disciplina y bandeja del coach

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Atleta/coach Élite | Disciplina «Hoy»: calendario, comidas sin foto, descanso, edición obsoleta, foto opcional, corte de red, cambio de plan el mismo día, rechazos por plan | — | Revisión | Auto | f3 P.1–P.15 (25/25) | PASA |
| Seguridad | Camino antiguo de escritura cerrado | rechazo | Revisión | Auto | f3-legacy-paths 9/9 | PASA |
| Coach (3 planes) | Bandeja «Hoy»: colas por plan, lecturas sin efectos, borradores sin envío automático, conflictos, reapertura, referidos | — | Revisión | Auto | f4 H, D, L, C, W, K, A, R (24/24) | PASA en A; en B y B2 PASA con fallos intermitentes documentados (K.1 por el arnés; C.2 por timeout del servidor, D13) |
| Decisiones vigentes | Sin acciones en lote; sin inactividad para Ignición/Evolución; peso descriptivo sin alerta | sin cambios | Revisión | Auto + revisión de código | f4 H.2/H.3, sin cambios en QA | PASA (no se modificaron) |

### 9. Women's Performance

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Atleta/coach | Sugerencias, borrador editable, respuesta del coach, resumen consentido y aislamiento de coach ajeno | — | Revisión | Auto | womens-performance 3/3 | PASA |
| Atleta | Disciplina no expone datos hormonales; revocación con la página abierta | — | Revisión | Auto | f3 P.15, f4 W.1 | PASA |

### 10. Chat y notificaciones

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Coach ↔ atleta | Tiempo real sin recargar, sin duplicados, reconexión tras corte de red, aislamiento de coach ajeno | — | Revisión | Auto | gaps CH.1–CH.4 | PASA |
| Coach | Borradores desde la bandeja, envío solo al confirmar, descartar | — | Revisión | Auto | f4 C.1–C.4, L.1 | PASA |
| Coach | Avisos de nuevo atleta legibles; centro de alertas y aislamiento de avisos | — | Revisión | Auto | onboarding C.1–C.2, statistics-notifications | PASA |
| Push/revisión | Suscripción y entrega de una notificación push | entrega | Revisión | — | `edge-inventory.txt`, version.json | **BLOQUEADA**: falta la función `genesis-push-delivery`, faltan los secretos `GENESIS_VAPID_PUBLIC_KEY`, `GENESIS_VAPID_PRIVATE_KEY` y `GENESIS_VAPID_SUBJECT`, la compilación no tiene `VITE_GENESIS_VAPID_PUBLIC_KEY` (`push_public_key: false`) y no hay dispositivo de prueba |
| Push/producción | Entrega en el dominio nuevo | entrega | Producción | — | S.6: clave pública presente en el paquete | **BLOQUEADA**: el encargo prohíbe cuentas QA y envíos a usuarios reales; requiere a Diego en su propio dispositivo |

### 11. Interfaz, idioma y accesibilidad

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Coach/atleta | Idioma guardado por cuenta, ficha y estadísticas en EN, aislamiento entre cuentas | — | Revisión | Auto | localization 15 | PASA |
| Coach/atleta | Marca y tema del coach, 6 paletas | — | Revisión | Auto | theme-brand 18 | PASA |
| 4 perfiles, 2 viewports | Barrido: desborde, texto roto, mezcla de idioma, errores de consola, indicador de foco | 0 | Revisión (36 pantallas) + producción pública (9) | Auto | `ui-sweep-a.md` | PASA: 0 en todos |
| 4 perfiles | Barrido: controles sin nombre accesible | 0 | Revisión | Auto | `ui-sweep-a.md` | **FALLA** en A: 29 (D5, D6) → 0 en B y B2 |
| 4 perfiles | Barrido: códigos internos visibles | 0 | Revisión | Auto | `ui-sweep-a.md` | **FALLA** en A: 37 (D4, D7–D9) → 14 en B2, solo Super Admin (D9) |
| 4 perfiles + público | Barrido: contraste WCAG 4,5:1 | 0 | Revisión + producción pública | Auto | `ui-sweep-a.md` | **FALLA** en A: 31 textos, 2 bajo 3:1 (D3, D10) → en revisión 2, 0 bajo 3:1 en B2 (D10); siguen los 27 textos de las páginas públicas de registro (D10) |
| Atleta EN | Etiquetas accesibles de Trainer Pro en inglés y formato numérico del historial | inglés | Código | Inspección | `AppTrainerPro.jsx:531-702`, `TrainingExecutionReport.jsx:181` | **FALLA** (D12, baja) |
| Safari/iOS y dispositivos físicos | Recorrido completo | — | — | — | No disponible | BLOQUEADA |

### 12. Exportación y rendimiento

| Módulo/perfil | Escenario | Esperado | Entorno | Tipo | Evidencia | Resultado |
|---|---|---|---|---|---|---|
| Coach | Calendario semanal e historial → PDF y Excel, escritorio y móvil; módulos diferidos del mismo origen | archivos válidos | Revisión | Auto | export 18/18 | PASA |
| Coach | Módulo de una publicación anterior → una sola recarga, sigue en la ruta y el PDF funciona | — | Revisión | Auto | export S.1–S.4 | PASA |
| Coach | PDF/Excel en producción | — | Producción | Manual (Diego) | — | NO EJECUTADA (requiere su sesión) |
| Todos | Rendimiento por pantalla: DCL, LCP, transferencia en frío, lecturas a Supabase | — | Revisión + producción pública | Auto | `ui-sweep-a.md` | PASA con observaciones (D11, O1) |
| Producción | Pruebas de carga | — | — | — | Prohibidas en producción; fuera de alcance en revisión | NO EJECUTADA |

## 13. Corrección y regresión

### A. Aceptación del commit publicado (árbol `a9b0d651…`)

Totales contados en los registros (`^PASS`/`^FAIL` de cada archivo; los dos arneses de veredicto único cuentan 1):

| Bloque | Comprobaciones | PASA | FALLA |
|---|---|---|---|
| Producción (solo lectura) | 16 + 13 + 8 + 1 (acceso público) + estado del lote | 38 + lote | 0 (+ hallazgos D2, O1, O2) |
| Batería de revisión (17 arneses) | 262 | 262 | 0 |
| Arnés de brechas `acceptance-gaps-e2e` (38) | 38 | 36 | 2 (CAP.2b, EN.1 → D1) |
| Barrido de interfaz (45 pantallas) | 45 pantallas | — | defectos D3–D10 |

El arnés de brechas tuvo dos ejecuciones previas con **errores del propio arnés**, que se conservan como evidencia (`acceptance-gaps-e2e.run1.txt` 33/38 y `.run2.txt` 35/38):
- CAP.2 esperaba un selector de plan que no existe para Ignición;
- R.3 esperaba una redirección donde la app deniega el acceso;
- T.2 no abría el acordeón de estadísticas ni la tarjeta de sesión.

Se corrigieron las expectativas sin rebajar las aserciones, y la ejecución final dio 36/38: los 2 fallos son el defecto D1 del producto.

### B. Regresión de las correcciones

Las correcciones se publicaron **solo en revisión**, con un avance rápido de `release/cloudflare-migration-f4`, la rama que construye el Worker `genesis-os-review`. Producción construye desde `main` y no se tocó. Cada ronda comprueba el commit servido (K.0.S) y escribe sus registros en un directorio aparte (`regression-b/` y `regression-b2/`), sin mezclarse con A.

| Ronda | Commit servido | Qué se ejecutó | Resultado |
|---|---|---|---|
| Local | `ab0de4c` / `691c892` | `npm run verify` | 143/143 y 144/144 unitarias, lint y build correctos. Las 6 pruebas nuevas que comprueban componentes fallan con el código publicado; la de QA-CF.4 falla con `ab0de4c` |
| B | `ab0de4c` (QA-CF.1, QA-CF.2) | Los 17 arneses, brechas y barrido | **17 arneses 262/262** (ver nota f4) · **brechas 38/38**: CAP.2b «¿Activar Plan Ignición durante 4 semanas?», EN.1 «Activate Ignition plan for 4 weeks?» · **barrido de 36 pantallas** de revisión |
| B2 | `691c892` (+ QA-CF.3, QA-CF.4) | Brechas, barrido, f4, localización, tema y estadísticas | **brechas 38/38** · localización 15/15 · tema 18/18 · estadísticas 18/18 · **f4 24/24** (ver nota f4) · **barrido de 36 pantallas** |

Barrido de las mismas 36 pantallas de revisión:

| Métrica | A (`b753260`) | B (`ab0de4c`) | B2 (`691c892`) |
|---|---|---|---|
| Controles sin nombre accesible | 29 | 0 | 0 |
| Códigos internos visibles | 37 | 18 | 14, solo en Super Admin: 8 códigos (D9) y 6 nombres de fixtures QA preexistentes |
| Textos bajo 4,5:1 (bajo 3:1) | 4 (2) | 2 (0) | 2 (0): el botón «Override» (D10) |
| Desborde, texto roto o mezcla, errores de consola, foco sin indicador | 0 | 0 | 0 |

**Nota sobre f4.** Hubo dos fallos intermitentes. Sus registros se conservan (`*.run1.txt`).

- **K.1 en B.** El arnés contaba las tarjetas 800 ms fijos después del aviso de conflicto, pero la relectura de la bandeja es asíncrona.
  - Al repetirlo sin cambios dio 24/24.
  - QA-CF.3 sustituye la espera fija por una espera acotada a 10 s y registra cuánto tarda. La aserción no cambia.
  - Con ese cambio dio 24/24, con relecturas de 423 ms (K.1) y 641 ms (W.1).
- **C.2 en B2.** Es un fallo **del servidor**, no del arnés: `genesis_coach_triage` (REQUEST_INFO) recibió HTTP 500 por `statement_timeout` (57014). Evidencia en `regression-b2/f4-c2-diagnostico.txt`.
  - El mensaje se envió y el chat informó que la tarjeta no se marcó. No hubo pérdida ni duplicado de datos.
  - Al repetirlo sin cambios dio 24/24.
  - Queda registrado como defecto D13. QA-CF.5 solo añade un diagnóstico (HTTP y código de error) para futuras ejecuciones.

Ningún fallo se atribuye a las correcciones: f4 no toca los archivos cambiados y ambos escenarios pasaron con el mismo paquete.

## Defectos

| ID | Severidad | Defecto | Estado |
|---|---|---|---|
| D1 | Media | El diálogo de activación y renovación mostraba «¿Activar IGNICION durante 4 WEEK?» y «se cerrará como EXPIRED», también en español para coaches en inglés | RESUELTO en `ab0de4c`; B: CAP.2b y EN.1 PASA. Publicación en `main`: PR del cierre (4 dic) |
| D2 | Media | `generate-athlete-analysis` (retirada del código en `2eb55d3`) seguía ACTIVE v11 en producción con `verify_jwt=true`, y el proyecto conservaba el secreto `GEMINI_API_KEY`. **Corrección (4 dic):** no era «cualquier cuenta autenticada»; la función solo llegaba al proveedor para `SUPER_ADMIN` o para un coach ÉLITE con atleta asignado. No se invocó | **RESUELTO en producción (4 dic):** función borrada (404) y secreto retirado. Pendiente: Diego revoca la clave en Google (cierre, sección 10) |
| D2b | Media | El paquete antiguo servido por `genesis-os-pro.netlify.app` incrusta `VITE_GEMINI_API_KEY`, una credencial distinta de la de Supabase. Netlify no puede recompilar (créditos agotados) y su bloqueo se mantiene | PENDIENTE (Diego revoca esa credencial en Google) |
| D3 | Media | Pestaña Nutrición activa con texto ámbar sobre blanco: contraste 1,14:1 | RESUELTO en `ab0de4c` (se conserva el borde ámbar) |
| D4 | Baja | Ficha del coach: cabecera, resumen del programa y «Plan Actual» con IGNICION/BOTH/WEEK | RESUELTO en `ab0de4c` |
| D5 | Media | Botones de volver solo con icono, sin nombre accesible (alertas del coach y Trainer Pro) | RESUELTO en `ab0de4c` |
| D6 | Media | 12 campos (series, repeticiones, RIR, descanso) del editor de rutina sin nombre accesible | RESUELTO en `ab0de4c` |
| D7 | Baja | Insignias de plan del atleta en el panel del coach y del atleta con el código | RESUELTO en `ab0de4c` |
| D8 | Baja | Plan B2B del coach con el código en el panel, en Ajustes y en coaches referidos | RESUELTO en `691c892` (barrido B2: 0 códigos en pantallas de coach; f4 R.1 en Ajustes PASA) |
| D9 | Baja | Super Admin: IGNICION/EVOLUCION/ELITE/ACTIVE visibles (solo personal interno) | RESUELTO en `37b6d26` y aceptado en revisión (barrido C: 0 códigos de interfaz). Publicación: PR del cierre |
| D10 | Baja | Contraste 3,98:1 en textos de 10–12 px de las páginas de registro y 3,3:1 en «Guardar Override y Aprobar Protocolo» | RESUELTO en `37b6d26` sin rediseño: 8,8:1 y 5,0:1; barrido C con 0 textos bajo 4,5:1. Publicación: PR del cierre |
| D11 | Baja | Lecturas repetidas a Supabase en cada carga (p. ej. Super Admin: 23 lecturas con 7 repetidas) | RESUELTO en `37b6d26`: barrido 785 → 596 lecturas, repetidas ≥244 → ≥70, sin quitar recargas necesarias. Publicación: PR del cierre |
| D12 | Baja | Trainer Pro: 6 `aria-label` solo en español; el historial formatea números con `'es'` también en inglés | RESUELTO en `37b6d26`; el español no cambia (contrato de los arneses). Publicación: PR del cierre |
| D13 | Media | `genesis_coach_triage` (REQUEST_INFO) se canceló una vez por `statement_timeout` (57014) en revisión. La RPC tiene media 403 ms y máximo 4 921 ms en 209 llamadas completadas, una cola cercana al límite. El chat avisa que la tarjeta no se marcó; los datos quedan íntegros. Con 149 atletas (Élite) el riesgo aumenta | **RESUELTO y publicado (4 dic).** La causa es `pg_timezone_names`, que recorre tzdata en cada enumeración. Migración `20261204031242`, instalada en producción (historial 89); REQUEST_INFO con 149 atletas: 50,8 → 15,3 ms. Ver el informe de cierre, sección 4 |

Observaciones (no son defectos demostrados):
- **O1**: `/assets/*.js` con hash se sirve con `max-age=0, must-revalidate`, lo que fuerza una revalidación por archivo. Se podría usar caché inmutable para `/assets/*`.
- **O2**: Auth de producción tiene `disable_signup=false` y `mailer_autoconfirm=true`, es decir, alta pública sin confirmar el correo. Diego debe confirmar si es intencional.
- **O3**: en revisión, el `site_url` de Auth es `http://localhost:3000`; la URL de Cloudflare sí está permitida.
- **O4**: la URL antigua de Netlify carga la interfaz anterior, pero sus llamadas a PostgREST reciben 503 `GENESIS_MOVED`, sin una página de aviso. Ya era conocido.

## Bloqueos y pruebas no ejecutadas

- **Push en revisión: BLOQUEADA.** Faltan:
  1. desplegar `genesis-push-delivery` en revisión;
  2. crear en revisión un par VAPID propio (nunca reutilizar el de producción ni las suscripciones de Netlify) y guardarlo como `GENESIS_VAPID_PUBLIC_KEY`, `GENESIS_VAPID_PRIVATE_KEY` y `GENESIS_VAPID_SUBJECT`;
  3. añadir `VITE_GENESIS_VAPID_PUBLIC_KEY` a la compilación del Worker de revisión;
  4. un navegador o dispositivo con permiso de notificaciones para una cuenta QA.
- **Push en producción: BLOQUEADA.** Solo Diego, con su cuenta y su dispositivo, puede reactivar la suscripción en el dominio nuevo y comprobar una entrega. Ver una campana o una suscripción guardada no prueba la entrega.
- **Recorrido autenticado en producción, PDF/Excel en producción: NO EJECUTADA.** Requiere la sesión de Diego.
- **Safari/iOS y dispositivos físicos: BLOQUEADA.** No disponibles.
- **Pruebas de carga: NO EJECUTADA.** Prohibidas en producción y fuera del alcance en revisión. La concurrencia sí se probó: CAP.4, f2 X.8 y f4 K.1.
- **`legacy-tab-check`: NO EJECUTADA** en esta aceptación. Cubierta por la puerta A, con 19/19, sobre el mismo árbol de aplicación.

## Limpieza y conservación de datos

- Censo de revisión antes de A, después de A y antes de B: 23 cuentas en los 4 prefijos QA preexistentes, todas conservadas, con `ids_sha` 9d6132d6… idéntico y los mismos recuentos de tablas base. Después de B (20:57 UTC) y
  después de B2 (21:20 UTC): idéntico. Censos: `census-*.json`. Sin restos de cuentas `qa-acc-*` ni `qa-uis-*`, ni
  procesos de navegador sin cerrar.
- Cada arnés terminó con su paso Z o de limpieza en verde: 0 cuentas, perfiles, programas, avisos, mensajes, invitaciones, borradores, sesiones y `audit_logs` de la corrida.
- Producción: ninguna escritura. Datos de personas reales sin cambios.

## Procedimiento de publicación de las correcciones (no ejecutado)

Solo cambia el frontend: 7 archivos de `src/` (+85/−20), sin migraciones, Edge ni secretos. El resto de la rama son
arneses, pruebas y documentación. La rama también contiene los dos commits de documentación de la ventana
(`b2e290c`, `64f5e1a`).

1. Diego revisa la rama `qa/cloudflare-acceptance-20261203`, que hoy es solo local. Para abrir el PR, la publica con `git push -u origin qa/cloudflare-acceptance-20261203`. La rama remota `release/cloudflare-migration-f4` ya está en `691c892`: contiene todas las correcciones de código, pero no QA-CF.5 (diagnóstico del arnés) ni QA-CF.6 (documentación).
2. Diego abre un PR contra `main`. El CI debe quedar en verde (`npm run verify`).
3. Fusionar con merge commit. Workers Builds publica `main` en `genesis-os`.
4. Verificar sin cuentas, con `GENESIS_APP_COMMIT=<merge>`:
   - `npm run verify:cloudflare:served` → 16/16;
   - `served-sw-browser --production-public` → 13/13;
   - `ui-sweep-browser --production-public` sobre las páginas públicas.
5. Diego repite en producción, con su cuenta, la ficha de un atleta y comprueba el diálogo de activación **sin confirmarlo**.
6. Reversión: en Cloudflare, Worker `genesis-os` → *Deployments* → volver a la versión `8f5ca253…` (o revertir el merge). No hay estado de base de datos que deshacer.

## Pasos manuales mínimos para Diego

1. **D2, retirar la función de IA de producción.** Desde el panel de Supabase, o con su propia sesión de la CLI:
   - borrar la función con `npx supabase functions delete generate-athlete-analysis --project-ref kfcprkjhlcimdfcxputm`;
   - quitar el secreto con `npx supabase secrets unset GEMINI_API_KEY --project-ref kfcprkjhlcimdfcxputm`;
   - revocar esa clave en Google AI Studio.

   El frontend publicado no la invoca: no hay referencias en `src/` desde `2eb55d3`. Para comprobarlo, el listado de funciones debe mostrar 3: `genesis-push-delivery`, `genesis-athlete-boundary` y `genesis-account-lifecycle`.
2. **Recorrido autenticado** con su propia cuenta de coach en https://genesis-os.diegoenrique1122.workers.dev/, sin guardar cambios sobre atletas reales y sin pedir ni usar contraseñas de atletas:
   - «Hoy», roster y la ficha de un atleta (General, Entreno, Nutrición, Disciplina, Historial);
   - exportar PDF y Excel del historial;
   - cambiar a EN y volver a ES;
   - kg/lb en estadísticas;
   - cerrar sesión.
3. **Push en el dominio nuevo**, en su dispositivo:
   - activar las notificaciones en la URL de Cloudflare con su cuenta de coach;
   - desde **su cuenta de atleta separada**, enviarse un mensaje de chat a sí mismo;
   - comprobar que la notificación llega al dispositivo. Ver la campana o una suscripción guardada no cuenta como entrega.
4. **Safari/iOS**, si dispone de un iPhone: abrir la app, iniciar sesión y abrir «Hoy».
5. **O2**: decidir si el alta pública sin confirmar el correo es intencional.
6. **Correcciones**: aprobar o no su publicación con el procedimiento de la sección anterior.

## Próximo paso exacto

Diego ejecuta el paso 1 (D2) y el recorrido autenticado del paso 2, y comunica el resultado. Después decide si se
publican las correcciones de `qa/cloudflare-acceptance-20261203` (procedimiento arriba). F5 sigue sin iniciar.

## Veredicto

**APTO CON LIMITACIONES** para el **hosting y el uso operativo** del commit publicado `92fa65d`:

- publicación, aislamiento de entornos, rutas, bloqueo de Netlify y datos verificados;
- permisos, topes y concurrencia en el último cupo correctos;
- nutrición, Trainer Pro, Disciplina, bandeja, Women's, chat y exportación correctos en revisión sobre el mismo árbol.

Limitaciones:
- **D2** está abierto en producción;
- **D13** (rendimiento intermitente de la bandeja);
- los defectos de interfaz y accesibilidad corregidos **siguen en producción** hasta que se publique la rama;
- sin aceptación de push, Safari ni dispositivos físicos;
- el recorrido autenticado en producción depende de Diego.

**Piloto: no aceptado** en este informe. Esta es una aceptación técnica, no clínica, comercial ni del producto completo.
