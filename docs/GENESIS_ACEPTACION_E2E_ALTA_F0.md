# Aceptación E2E del alta en revisión · F0 + corrección de fotos opcionales

Fecha: 1 de diciembre de 2026 (UTC). Rama candidata local `release/f0-alta-fotos-opcionales` (`main` @ `2eb55d3` + F0 + corrección).
Destino único: `genesis-f5-review` (`tmavvpogmyhecocmhrtz`). **Producción y Netlify no se tocaron.**

## Resultado: 27/27 (corrida `altb5b1b5`)

Arnés: `tools/review/onboarding-hosted-e2e.mjs`. Evidencia redactada: `docs/audits/onboarding-hosted-2026-12-01.json`.

**Cómo se ejecutó**

- **Paquete:** compilación real de la rama candidata con las dos compuertas de compilación **ausentes** (`VITE_TRAINER_PRO_V2_WRITE`, `VITE_COACH_ATHLETE_INVITATIONS`), servida con `vite preview`.
- **Navegador:** guarda de red; solo hablan la app local y el proyecto de revisión, y lo dirigido a producción se aborta. Hubo 0 intentos.
- **Servidor:** Edge Function real `genesis-athlete-boundary`, Auth y Storage reales.
- **Cuentas QA temporales** `qa-alta-*-<corrida>@example.com`: 2 coaches Evolución y 5 atletas.
- **Secretos:** claves solo en memoria, contraseña aleatoria por corrida y salida redactada.

| Requisito | Casos | Resultado observado |
|---|---|---|
| Alta desde el navegador omitiendo fotos | A0.1, A0.2 | Aviso «0/3», `photosDeferred: true` y rutas nulas; Edge 200, plan Evolución. Perfil confirmado también con la sesión del atleta. Asignado al coach, en Sala de Espera (sin programa hasta que el coach lo active). Semana 0 con peso y sin rutas |
| Alta aportando una foto válida | A1.1, A1.2 | PNG real subido a la carpeta propia (Storage 200). Alta con esa foto (aviso «1/3», 200). Semana 0 con la ruta y el objeto presente en el bucket privado |
| Perfil, asignación y aviso al coach | C.1–C.6 | Ver detalle a continuación |
| Fotos ajenas rechazadas | F.1–F.3 | Ver detalle a continuación |
| Invitación reutilizada rechazada | I.1–I.4 | Ver detalle a continuación |
| Trainer Pro sin activar V2 | T.1 | Atleta Evolución con rutina aprobada: modo v1, sin «omitir», «omitir series restantes» ni «hice otro ejercicio» |
| Red y errores | N0, N1 | 0 peticiones a producción; 0 errores de página |
| Limpieza | Z | Ver «Limpieza y conservación» |

**Perfil, asignación y aviso al coach (C.0–C.7):**

- **Panel y avisos:**
  - Sin «Invitar atleta»: su compuerta sigue apagada.
  - 3 avisos legibles con el número real de fotos (0/3, 1/3, 0/3) y sin texto mal codificado.
  - En la base, 3 `NEW_ATHLETE` con «¡Nuevo Atleta…».
- **Roster y fichas:**
  - El roster muestra los 3 dados de alta y no muestra los 2 rechazados.
  - Ficha «1/3» con la foto de frente cargada (64 px).
  - Ficha «0/3» con las tres vistas vacías.
- **Activación y topes:**
  - El coach **activa el programa desde la ficha**: capacidad «0 / 15», solo planes vendibles (sin Élite), RPC 200, «Vigente».
  - Capacidad después: Evolución 1/15.
  - Un programa Élite se rechaza (`GENESIS_PROGRAM_PACKAGE_NOT_AUTHORIZED`).

**Fotos ajenas rechazadas (F.1–F.3):**

- **Storage:** otro atleta no puede subir a la carpeta ajena, ni firmar ni descargar la foto ajena.
- **Edge real:** el alta declarando la foto ajena da 400 `FRONT_PHOTO_PATH_OWNERSHIP_INVALID`, sin alta ni programa.
- **Coach ajeno:** 0 perfiles, sin acceso a la foto y sin avisos.

**Invitación nominal y reutilización (I.1–I.4):**

- El coach crea la invitación nominal con su RPC, sin la compuerta de interfaz: `PENDING`.
- El invitado completa el alta por la Edge: invitación `ACCEPTED`.
- Otra cuenta con el código ya usado:
  - **Navegador:** recibe el rechazo (404 `INVITE_NOT_FOUND`) y no pasa del paso 1.
  - **Edge:** 404 `INVALID_OR_UNAUTHORIZED_INVITE_CODE`, sin alta.

La cuenta que reutiliza el código no es la invitada: el rechazo combina «ya consumida» y «otro correo». La prueba SQL P.11 cubre la reutilización aislada.

## Limpieza y conservación (comprobación independiente)

**Limpieza del propio arnés (en `finally`):**

1. Objetos QA por la API de Storage.
2. Avisos al Super Admin sobre los atletas QA, por `resource_id` (no caen en cascada).
3. `audit_logs` de las cuentas QA (su clave se anula al borrar la cuenta).
4. Las cuentas; el resto cae en cascada.

**Comprobación independiente frente a la instantánea previa:**

- **Datos:** `node scripts/lab/f0-data-snapshot.mjs --compare .lab/f0/snap-antes-e2e.json` → 46/46 tablas idénticas.
- **Auth/Storage, idénticos a la línea base:** 23 usuarios, 23 identidades, 26 sesiones, 26 *refresh tokens*, 0 entradas de auditoría de Auth, 3 objetos de evidencias, 0 cuentas `qa-alta-*`.
- **Catálogo:** idéntico al estado probado (funciones `cabaa466…`, alta `07340926…`).
- **Suites posteriores, desde la rama candidata:**
  - `npm run test:sql:staging` 117/117, 0 residuos.
  - Prueba de la corrección 13/13.

**Corridas previas.** Se detuvieron por fallos del propio arnés, no del producto (ver hallazgos 2 y 3). Cada una limpió sus cuentas. Las altas de 4 de ellas dejaron **12 avisos al Super Admin** que el arnés aún no borraba. Se borraron con una consulta guardada que exigía exactamente 12 coincidencias: tipo `NEW_ATHLETE`, destinatario Super Admin, posteriores a la instantánea y con el atleta ya inexistente. Después: 46/46. El arnés ya los limpia, y la última corrida lo confirma sin intervención.

## Hallazgos

1. **Avisos al Super Admin del alta** (`genesis_athlete_complete_onboarding`, `resource_id` = atleta). No caen en cascada al borrar la cuenta del atleta. Es comportamiento del producto, pero cualquier limpieza de cuentas QA o una baja debe borrarlos por `resource_id`.
2. **El disparador `private.normalize_coach_invite_codes()` es SECURITY INVOKER** y `service_role` no tiene USAGE sobre `private`. Por eso, cambiar un código de invitación con la clave de servicio falla con `permission denied for schema private`. El plan y el nivel sí se pueden cambiar.
   - Es **anterior a F0**: F0 no lo toca, y su guarda de marca blanca deja pasar a `service_role`.
   - El producto asigna códigos desde la sesión del Super Admin, que sí tiene USAGE, así que no afecta al uso real.
   - El arnés asigna el código con el rol de base de datos del CLI, enlazado y verificado a revisión.
3. **Deriva de pruebas antiguas:** en `main` (`2eb55d3`) las estadísticas del coach viven en «Historial». El conteo de fotos iniciales y el programa siguen en «General». `tools/review/optional-photos-browser.mjs` (27 nov) aún espera las estadísticas en «General».

## Trainer Pro V2: integración con su cierre previo (sin activar la compuerta)

- **Servidor:** la función privada de V2 en revisión sigue en D4 (`a2a537bbf8` sin CR, 19 933 caracteres, `SECURITY DEFINER`, `search_path` vacío, EXECUTE solo `authenticated`). La pública sigue en `6dd1d1e5c6`. F0 y la corrección no la tocan: no hay ninguna referencia a la RPC de entrenamiento.
- **Interfaz:**
  - F0 no modifica ningún archivo de V2: `AppTrainerPro`, `trainerProFlags`, informe, servicio, progresión.
  - No referencia `VITE_TRAINER_PRO_V2_WRITE` ni `VITE_COACH_ATHLETE_INVITATIONS`.
  - Solo añade `canCoachEditTraining`, que limita la **edición/aprobación de rutinas** del coach a Evolución y Élite. No afecta al informe («Historial») ni a la escritura del atleta.
- **Configuración:** el repositorio no tiene archivos `.env` versionados, y `netlify.toml`, `vite.config.js` y `package.json` no definen ninguna compuerta.
- **Paquete candidato:** compilado sin las compuertas, Trainer Pro queda en v1 (T.1) y el panel del coach sin «Invitar atleta» (C.0).
- **Verificaciones:** `npm run verify` (código 0) incluye `verify-trainer-pro-flag: OK` y `verify-workout-performance-v2: OK`.
- **Rama del cierre** (`test/trainer-pro-v2-hosted`, 2 commits sobre `main`):
  - Se integra con la candidata **sin conflictos** (`git merge-tree`).
  - Solo aporta documentos, evidencias y arneses de prueba; ni `src/` ni migraciones ni configuración.
  - Las menciones a `VITE_TRAINER_PRO_V2_WRITE=true` son texto de documentación.
  - Recomendación: publicarla en su propio PR, fuera de esta candidata.
- **Compatibilidad con su arnés:** el arnés alojado de V2 actualiza `b2b_plan`/`subscription_tier` con la clave de servicio, y eso sigue funcionando con F0. No cambia códigos de invitación.

## Reproducir

```
npm i --no-save playwright-core
node scripts/lab/f0-data-snapshot.mjs --save .lab/f0/snap-antes-e2e.json     # desde la rama de F0, antes
node tools/review/onboarding-hosted-e2e.mjs                                   # requiere GENESIS_REVIEW_PUBLIC_KEY / _ADMIN_KEY
node scripts/lab/f0-data-snapshot.mjs --compare .lab/f0/snap-antes-e2e.json  # después: 46/46
```
