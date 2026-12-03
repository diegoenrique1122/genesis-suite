# Migración a Cloudflare · Plan de publicación y transición (puerta B)

Estado: **preparado, no ejecutado**.
- **Puerta A:** superada el 3 dic 2026 (aceptación completa sobre el paquete servido por Cloudflare de revisión).
- **Puerta B:** completa en lo que depende de la ejecución técnica. Quedan los puntos 2, 7, 8 y 9, que son acciones del
  usuario.

Ninguna fase de F5/F6 entra en esta publicación.

## Qué cambia en producción

| Capa | Antes | Después |
|---|---|---|
| Interfaz | Netlify `genesis-os-pro.netlify.app` sirve `2eb55d3` (30 nov) | Cloudflare Worker `genesis-os` → `https://genesis-os.diegoenrique1122.workers.dev`, compilado desde `main` |
| Servidor (Supabase `kfcprkjhlcimdfcxputm`) | Historial 79, último `20261130170000` | +9 migraciones F1–F4 (incluida F3.1), historial 88 |
| Interfaz antigua | Escribe contra el servidor | Bloqueada en PostgREST con 503 `GENESIS_MOVED` (reversible) y, si Netlify lo permite sin cargo, redirigida |
| Funciones Edge | Sin cambios desde `b1d00ca` | Sin cambios |
| Compuertas | `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` apagadas | Apagadas (fijadas en `scripts/hosting/cloudflare-targets.mjs`; no dependen del panel) |

Ensayo vigente (respaldo `prod-E`, 3 dic 2026 18:04 UTC; antes `prod-D` con huellas idénticas):
- 9 pasos aplicados y 433/433 pruebas SQL;
- reversión exacta paso a paso, con datos iguales al respaldo tras revertir;
- reaplicación idéntica;
- orden exacto de la ventana ensayado en el laboratorio: bloqueo → instalador 9/9 con el historial real → bloqueo comprobado.

Único cambio de datos: F2 actualiza 26 filas de `private.nutrition_food_catalog` (relleno de `preparation_state`); el resto
crea 8 tablas privadas vacías. Evidencia: `docs/audits/cloudflare-gate-b-production-2026-12-03.md`.

## Puerta B (todo debe estar en verde antes de la ventana)

1. Puerta A superada en el paquete servido de revisión, con evidencias en `docs/audits/`.
2. PR `release/cloudflare-migration-f4` → `main` abierto con CI en verde; sin fusionar.
3. Respaldo fresco `prod-E` fuera del repositorio, ACL solo del usuario y SYSTEM: base de datos (`backup.mjs --execute`)
   y objetos de Storage con bytes, sha256 y ETag verificados (`storage-backup.mjs --execute`); deriva frente a `prod-D` con
   `compare-backups.mjs`: catálogo e historial idénticos (los datos pueden haber cambiado por uso real).
4. Restauración de `prod-E` en Docker igual al respaldo y ensayo del lote ligado al commit final:
   `expected-fingerprint-f1-f4.json` con `pass: true`, `release_commit` = commit final y `backup_manifest_sha256` de `prod-E`.
5. `apply-batch preflight` contra producción en verde (historial 79, último `20261130170000`, ninguna de las 9 versiones
   presente, catálogo igual a la base ensayada).
6. Bloqueo de Netlify ensayado: ciclo `gate.mjs cycle` correcto en Docker y en revisión (24/24 comprobaciones y 7/7
   invariantes, `docs/audits/cloudflare-gate-review-cycle-2026-12-02.txt`) y **pestañas antiguas autenticadas**
   (`legacy-tab-check.mjs` en revisión con el bloqueo activo: sesiones reales de coach y atleta con el origen de Netlify).
7. Panel de Supabase de producción: URL `https://genesis-os.diegoenrique1122.workers.dev/` añadida a Redirect URLs (sin
   borrar las existentes). Acción del usuario.
8. Worker `genesis-os` creado y conectado a `main` ANTES de la ventana (ver «Cloudflare producción»). Acción del usuario.
   Su primera compilación sobre el `main` actual (`b1d00ca`) **falla sin desplegar** (allí no existen
   `build:cloudflare:production` ni `wrangler.jsonc`): no se publica nada hasta el merge del paso 5.
9. El usuario confirma la ventana y que avisa a coaches/atletas.

## Ventana (orden exacto)

Duración estimada: 30–45 min. Durante la ventana **nadie entra**: la interfaz antigua queda bloqueada en el paso 3 y la nueva
no existe hasta que termina el despliegue del paso 6. Mensaje previo sugerido a los coaches:
«Génesis OS se traslada hoy entre HH:MM y HH:MM. Durante ese tiempo no podrás usar la app. Después entra en
https://genesis-os.diegoenrique1122.workers.dev con tu misma cuenta.»

Todo se ejecuta desde una copia de trabajo NUEVA enlazada a producción (`C:\Users\diego\genesis-cloudflare-prod`, separada en
el commit final; el enlace del CLI se copia de `genesis-release-prod` sin modificar esa copia).

| # | Paso | Herramienta | Criterio para seguir |
|---|---|---|---|
| 1 | Respaldo final `prod-F` (si `prod-E` tiene más de 2 h) y comparación de deriva | `backup.mjs --execute`, `storage-backup.mjs --execute`, `compare-backups.mjs <prod-E> <prod-F>` | Catálogo e historial iguales a la base ensayada (79). Si alguna tabla cambió de datos por el uso real, se repite `restore-rehearse` + `rehearse-batch --commit <final>` sobre `prod-F` (≈ 5 min, antes del bloqueo: sin indisponibilidad) y en adelante se usa `<prod-F>/expected-fingerprint-f1-f4.json`; después se retira el laboratorio |
| 2 | Preflight | `apply-batch.mjs --ref kfcprkjhlcimdfcxputm --expected <respaldo ensayado>/expected-fingerprint-f1-f4.json --commit <final> preflight` | Sin problemas |
| 3 | Bloqueo de la interfaz antigua | `gate.mjs --target production --ref kfcprkjhlcimdfcxputm apply` | Orígenes de Netlify → 503 `GENESIS_MOVED`; Cloudflare, sin Origin y orígenes parecidos → sin bloqueo |
| 4 | Lote F1–F4 | `apply-batch.mjs … run --execute` (por paso: ensayo en transacción revertida → aplicación → huella = ensayo → registro de una fila) | 9/9 registradas, historial 88, huella final = `after_all` del ensayo |
| 5 | Fusionar el PR en `main` con **merge commit** (sin squash ni rebase: no se reescriben commits aceptados). Antes: árbol del PR = árbol ensayado | GitHub (usuario) | CI en verde; `git rev-parse <merge>^{tree}` = árbol del commit ensayado |
| 6 | Compilación y despliegue automáticos de `main` en el Worker `genesis-os` (Workers Builds, creado en la puerta B) | Cloudflare (automático) | Build correcta; `version.json` = commit del merge |
| 7 | Verificación del paquete servido | `npm run verify:cloudflare:served -- --target production --commit <sha de main>` | S.1–S.13 en verde (identidad, módulos, compuertas, sin secretos, VAPID versionada, cabeceras, rutas profundas, SW sin caché) |
| 8 | Site URL de producción → `https://genesis-os.diegoenrique1122.workers.dev` | Panel de Supabase (usuario) | Enlaces de correo nuevos apuntan a Cloudflare |
| 9 | Prueba autenticada del usuario (coach propio; ver «Aceptación en producción») | Usuario | Sin errores |
| 10 | Aviso/redirección en Netlify si hay créditos sin cargo | Netlify (manual) | Netlify redirige con 302 |

Los pasos 3–7 son los críticos: entre 3 y 7 no hay interfaz utilizable. Si el paso 6 tarda o falla, el servidor ya está en F4
y la interfaz antigua sigue bloqueada: no hay riesgo de escrituras incompatibles, solo indisponibilidad («Retry build»).

## Condiciones de parada y recuperación

| Situación | Acción |
|---|---|
| Deriva de catálogo en 1–2 | No se toca nada. Se analiza la deriva y se repite el ensayo sobre un respaldo nuevo |
| Fallo del bloqueo en 3 | `gate.mjs … revert` y se aplaza la ventana (el servidor sigue en el estado de hoy) |
| Fallo de un paso en 4 antes de registrar | El paso se aplica en una sola transacción: si falla, no queda nada. `apply-batch` se detiene; los pasos anteriores quedan registrados y verificados. Opciones: corregir y continuar, o revertir los pasos aplicados en orden inverso con sus `.revert.sql` ensayados y borrar sus filas de historial |
| Huella distinta tras un paso | `apply-batch` no registra y se detiene. Se revierte ese paso con su reversión ensayada |
| Compilación de Cloudflare fallida en 6 | El servidor ya está en F4 y la interfaz antigua bloqueada. Se corrige y se recompila (`Retry build`); no se revierte el servidor salvo que la corrección exceda la ventana |
| Problema grave tras publicar | Hosting: volver a una versión anterior del Worker (Deployments → Rollback). **La reversión de hosting no restaura la base de datos.** Reabrir Netlify (`gate.mjs … revert`) solo después de revertir también el lote completo, porque la interfaz `2eb55d3` no es compatible con F1–F4 |
| Pérdida de datos | Restauración desde `prod-E`/`prod-F` (procedimiento ensayado en Docker con `restore-rehearse.mjs`). Nunca automática; decisión del usuario |

## Interfaz antigua y pestañas abiertas

- **Netlify (`2eb55d3`)**: el bloqueo vive en el servidor (`pgrst.db_pre_request` en el rol `authenticator`, esquema propio
  `genesis_transition`, sin tocar `public`/`private`). Cubre todas las lecturas y escrituras de tablas y RPC desde
  `genesis-os-pro.netlify.app`, sus ramas y sus despliegues. La interfaz antigua ignora el error al iniciar sesión (vuelve a
  `/`), así que el usuario no ve el mensaje: por eso conviene el aviso de Netlify del paso 10.
- **Alcance del bloqueo**: no cubre Auth, Storage, Realtime ni funciones Edge. Inventario de escrituras de la interfaz antigua
  (`git grep` sobre `2eb55d3:src`) y cobertura de cada una:

  | Camino en `2eb55d3` | Transporte | Cobertura tras la ventana |
  |---|---|---|
  | Disciplina: `save_daily_discipline_checkin`, `discipline_metrics`, `daily_logs` | PostgREST | Bloqueo (503) **y** cierre de servidor F3.1 para cualquier origen (`f3-legacy-paths` 9/9) |
  | Chat (`insert` en `chat_messages`), avisos, perfiles, planes, bandeja | PostgREST | Bloqueo (503) |
  | Alta y borrador (`genesis-athlete-boundary`: `COMPLETE_ONBOARDING`, `SAVE/GET_ONBOARDING_DRAFT`, `RESOLVE_COACH_INVITE`, `EVALUATE_BADGES`) | Edge (servicio → RPC) | Sin bloqueo. Funciones sin cambios desde `b1d00ca`; validan con autoridad de servidor sobre el esquema F1–F4 (las mismas que usa la interfaz nueva, aceptadas en revisión) |
  | Fotos: alta, comida de Disciplina, marca del coach, superadmin | Storage | Sin bloqueo. Políticas sin cambios salvo F3 (borrado de fotos de comida no referenciadas). Peor caso: objeto huérfano en la carpeta propia, porque el registro que lo referenciaría pasa por PostgREST (bloqueado) |
  | Inicio de sesión, alta de cuenta, recuperación y cambio de contraseña | Auth | Sin bloqueo y sin cambios en F1–F4. Una recuperación pedida desde Netlify vuelve a Netlify mientras esa URL siga permitida; al entrar, PostgREST la bloquea |
  | Suscripciones `postgres_changes` y canal del chat | Realtime | Sin bloqueo: solo lectura bajo RLS; el mensaje del chat se guarda por PostgREST (bloqueado) |

  Conclusión: ninguna escritura fuera de PostgREST evita las reglas de F1–F4, porque todas pasan por funciones o políticas del
  servidor que ya aplican el contrato nuevo. Se comprueba con sesiones reales en `legacy-tab-check.mjs` (ver evidencias).
- **Netlify sin aviso**: con los créditos agotados no se publica nada. Si hay créditos sin cargo, se sube a mano el contenido
  de `tools/release/transition/netlify-notice/` (página bilingüe + `_redirects` 302 a Cloudflare). El service worker antiguo no
  intercepta peticiones (solo `push` y clics de notificación), así que la redirección es inmediata en la siguiente carga.
- **Cloudflare (publicaciones futuras)**: `staleBundleRecovery` recarga una sola vez si una pestaña pide un módulo de una
  publicación anterior.
- **Builds de Netlify**: `netlify.toml` incluye un `ignore` que omite cualquier compilación de ramas, PR o `main`, salvo que
  se defina `GENESIS_NETLIFY_BUILDS=enabled` (reversible). Así la fusión en `main` no gasta créditos ni publica nada en Netlify.

## Push (separado)

Las suscripciones push existentes pertenecen al origen de Netlify: siguen recibiendo avisos (misma clave VAPID) y al tocarlos
abren Netlify (bloqueado o redirigido). Cada usuario debe volver a activar las notificaciones en el origen nuevo. Se mide tras
la publicación sin enviar pruebas a usuarios reales; cualquier limpieza de suscripciones antiguas es una decisión aparte.

## Cloudflare producción (acción del usuario ANTES de la ventana; puerta B, punto 8)

Workers & Pages → Create → Import a repository → `diegoenrique1122/genesis-suite` (la app de GitHub de Cloudflare ya está
limitada a ese repositorio por la conexión de revisión):

| Campo | Valor |
|---|---|
| Nombre del Worker | `genesis-os` (= `name` de nivel superior en `wrangler.jsonc`) |
| Rama de producción | `main` |
| Builds de ramas no productivas | Desactivados |
| Build command | `npm run build:cloudflare:production` |
| Deploy command | `npx wrangler deploy` |
| Variable de compilación | `VITE_SUPABASE_ANON_KEY` = clave **publishable** (o anon) de producción. Nunca `service_role` ni `sb_secret_` (la compilación las rechaza) |

La compilación de producción exige árbol limpio, la clave del proyecto correcto, compuertas apagadas y la clave VAPID
versionada; si algo no cuadra, falla sin desplegar.

Al crearlo, Cloudflare compila el `main` actual (`b1d00ca`): **esa compilación falla y no despliega nada** (no existen
`build:cloudflare:production` ni `wrangler.jsonc`). Es lo esperado: `https://genesis-os.diegoenrique1122.workers.dev` sigue
sin servir la app hasta el merge del paso 5, que dispara la compilación del commit fusionado. Si el panel no deja el Worker
creado tras una compilación fallida, alternativa: Create → «Hello World» con el nombre `genesis-os` y después
Settings → Build → Connect con los mismos valores (como se hizo en revisión); el «Hello World» queda sustituido en el paso 6.

**Ningún merge en `main` antes del paso 5**: con el Worker conectado, cualquier push a `main` publica en producción.

## GitHub (acciones del usuario)

`gh` no está instalado en este equipo y el uso de la credencial de Git para la API de GitHub fue rechazado por el control de
permisos (3 dic 2026): abrir el PR y fusionarlo con **merge commit** los hace el usuario en github.com. La lectura del estado de
CI y del PR se hace por la API pública sin credenciales.

## Aceptación en producción (sin suites destructivas ni sembrados)

1. `verify:cloudflare:served` de producción en verde (paso 7).
2. `apply-batch status`: 9/9 registradas con su `created_by` ligado al ensayo; historial 88.
3. `gate.mjs --target production check`: Netlify 503, resto sin bloqueo.
4. Lecturas de servidor agregadas (sin datos personales): recuentos por tabla iguales al respaldo salvo uso real; tablas
   nuevas vacías; `nutrition_food_catalog` con `preparation_state` relleno.
5. Prueba autenticada **del usuario** con su cuenta de coach: inicio de sesión, bandeja «Hoy», un atleta (rutas profundas
   y recarga), chat, exportación PDF/Excel, ES/EN y kg/lb. No se usan contraseñas ni cuentas de atletas.

## Retención y retirada

- Respaldos `prod-D`, `prod-E` (y `prod-F` si existe) en `C:\Users\diego\genesis-backups\`: se conservan como mínimo 30 días
  desde la estabilidad confirmada (si se publica el día D y se confirma estable el día E, hasta E + 30). Nunca se borran
  automáticamente.
- Laboratorio Docker `genesis-restore` (contiene datos reales): se retira al terminar la puerta B con
  `npx supabase stop --no-backup --workdir .lab/restore` y se comprueba que no quedan contenedores ni volúmenes
  `supabase_*_genesis-restore`. Si el paso 1 de la ventana exige repetir el ensayo sobre `prod-F`, se recrea y se retira de
  nuevo al terminar ese ensayo.
- El bloqueo de Netlify se mantiene mientras exista la interfaz antigua publicada; retirarlo (`gate.mjs … revert`) es una
  decisión posterior.
