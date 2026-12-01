# Fase B en producción · F0 y corrección del alta (1 de diciembre de 2026)

Proyecto: `kfcprkjhlcimdfcxputm`. Plan: `docs/RELEASE_PLAN_F0_ALTA_PRODUCCION.md` (§3). Commit de las migraciones y de las huellas: `bb6b25f`.

**Resultado del servidor: aplicado, verificado y registrado.**

| # | Versión | sha256 del texto | Huella tras aplicarla | Registro |
|---|---|---|---|---|
| 1 | `20261130160000_genesis_f0_plan_caps_permissions` | `3429656f…` | `after_f0` idéntica al ensayo | 78 versiones |
| 2 | `20261130170000_genesis_onboarding_optional_photos_restore` | `523ec036…` | `after_fix` idéntica al ensayo | 79 versiones |

Este documento solo contiene cifras agregadas, hashes y horas. No incluye ningún dato personal.

## 1. Cronología (UTC)

| Hora | Hecho | Evidencia |
|---|---|---|
| 17:24:20 | «APROBADO PARA PUBLICAR»: se abre la ventana. Según Diego, las dos compuertas de Netlify Production están desactivadas y la clave Gemini expuesta está revocada y retirada. | Mensaje de aprobación |
| 17:24:35 | Producción sigue igual que en el respaldo B. | `sin-cambios`: datos 46/46, catálogo, historial y Disciplina iguales |
| 18:54:37 | Diego ejecuta F0 en el editor SQL; lo confirma con «Success. No rows returned». | Registro de Postgres de la sentencia y recarga del esquema de PostgREST |
| 18:58:51 | Comprobación tras F0. | Huella `after_f0` IDÉNTICA. Disciplina: 2 archivadas de 2, copia exacta, 0 en la columna. Datos: 45 de 47 tablas iguales y solo las 2 admitidas distintas. |
| 18:59:27 – 18:59:37 | Ensayo del registro (todas las guardas OK) y registro de `20261130160000`. | Historial 77 → 78; la huella se repite IDÉNTICA |
| 19:00 | Se extrae la corrección y se entrega para ejecutarla. | `fix.sql`: sha256 `523ec036…`, 4203 bytes |
| 19:25:10 | Actividad del panel de Supabase en el proyecto de producción. | Llamadas de la API de gestión que no muestran contenido. La base no cambia. |
| 19:30:16 | Se comunica una ejecución de `fix.sql` con «Success. No rows returned». | Mensaje |
| 19:30:36 – 19:31:51 | Comprobación: producción **sin cambios**, todavía en `after_f0` (el alta exige 3 fotos). No se registra y se detiene la ventana. | 0 ejecuciones de los bloques de la corrección en `pg_stat_statements`. Como control, F0 sí aparece contada. |
| 19:43:38 y 19:43:42 | Actividad del panel en el proyecto de producción. | Llamadas de la API de gestión que no muestran contenido |
| ≈19:43:59 | Producción registra un cambio de esquema, el único desde F0. | Recarga del esquema de PostgREST |
| 20:02:23 | Comprobación: la corrección **está aplicada** en producción. | `onboarding_hash` `07340926…`, `requires_three_photos` false y cada bloque de la corrección ejecutado una sola vez |
| 20:04:10 – 20:04:24 | Verificación completa tras la corrección. | Huella `after_fix` IDÉNTICA. Permisos (ACL, RLS y Storage) iguales. Datos: 45 de 47 tablas y solo las admitidas. |
| 20:43:39 – 20:43:45 | Ensayo del registro (todas las guardas OK) y registro de `20261130170000`. | Historial 78 → 79 |
| 20:43:56 – 20:44:43 | Respaldo prod-C. | 47 tablas, 342 filas, sin cambios durante el volcado. Manifiesto `c55f116a81a8…`. |
| 20:44:47 | Cierre del servidor. | prod-B → prod-C: 45 tablas idénticas, 2 diferencias admitidas, 0 no admitidas; historial con exactamente las dos versiones nuevas. Preflight: `YA APLICADA`. |

**Sobre la corrección:** la ejecución comunicada a las 19:30 no cambió producción, y no se ha determinado en qué base se hizo. La corrección quedó aplicada en producción hacia las 19:43:59, una sola vez. **No consta quién ni desde dónde la ejecutó.** El resultado sí está comprobado:

- la función del alta es idéntica a la del ensayo con el texto aprobado;
- el historial guarda el texto del commit, con sha256 `523ec036…`.

Ninguna migración se aplicó dos veces.

## 2. Verificación del servidor

**Catálogo tras la corrección**, igual que en el ensayo sobre el respaldo de producción:

- 132 funciones, 82 políticas, 35 triggers y 43 tablas;
- `fn_hash` `1549c7f2…`, `pol_hash` `e0995e2c…`, `acl_hash` `7fb6269f…` y Storage `e3acb465…`.

**Disciplina:** los 2 perfiles con `discipline_metrics` se movieron a `private.athlete_discipline_snapshots` con copia exacta. En la columna quedan 0.

**Datos (prod-B → prod-C):**

- Cambian solo `athletes_profile`, que mantiene sus 14 filas y solo vacía la columna archivada, y la tabla nueva del archivo, con 2 filas.
- Filas totales: 340 → 342.
- Las otras 45 tablas, incluidas Auth y Storage, son idénticas.

**Registros de producción (18:50 – 20:45):** no hay errores aparte de las marcas de los ensayos de registro (`RELEASE_REGISTER_DRY_RUN_OK`). PostgREST recargó su esquema tras cada migración: 32 relaciones y 45 RPC.

**Respaldos** en `C:\Users\diego\genesis-backups`, fuera del repositorio y con acceso restringido:

| Respaldo | Qué es | Manifiesto |
|---|---|---|
| prod-A | Fase A | `45308c226d2d…` |
| prod-B | Antes de la ventana | `04c586784906…` |
| prod-C | Después | `c55f116a81a8…` |

Se conservan hasta 30 días después de confirmar la estabilidad del lanzamiento.

## 3. Pendiente al registrar este documento

- **Humo manual** (Diego, con su cuenta y sin crear datos): el panel y el roster del coach cargan y la ficha de un atleta abre. Desde la apertura de la ventana no hubo tráfico real de usuarios en los registros.
- **Interfaz** (plan §4): merge de esta rama en `main`, que publica Netlify. Comprobaciones tras el despliegue:
  - el paquete apunta a `kfcprkjhlcimdfcxputm`;
  - no contiene `VITE_GEMINI_API_KEY`;
  - `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` no están presentes ni activas;
  - en la interfaz: sin «Invitar atleta», Trainer Pro en v1, el alta ofrece «Omitir por ahora» y aparece «Atletas activos de tu plan».
- **Reversión, si hiciera falta:** plan §5, en orden inverso. Los archivos ya están extraídos y probados en el ensayo.
