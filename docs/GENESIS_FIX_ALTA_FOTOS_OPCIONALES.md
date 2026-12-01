# Corrección separada · Alta con fotos opcionales (bloqueo del piloto)

Rama: `fix/alta-fotos-opcionales` (desde `main` @ `2eb55d3`, independiente de F0) · Estado: **aplicada y verificada en `genesis-f5-review` (`tmavvpogmyhecocmhrtz`) el 1 de diciembre de 2026. No publicada: sin push, merge, producción ni Netlify.**

El bloqueo del alta para el piloto queda **resuelto en el proyecto de revisión**. En producción sigue pendiente (ver «Publicación»).

## Problema

La interfaz del alta presenta las fotos iniciales como opcionales (decisión del 27 de noviembre, `GENESIS_MASTER_ROADMAP_2026_11.md`, F1.2).
El servidor del proyecto de revisión volvía a exigir las tres fotos: `complete_athlete_onboarding` respondía `THREE_PHOTOS_REQUIRED`.
**Un atleta que omitía las fotos no podía completar el alta.**

Además, el aviso al coach llegaba con texto mal codificado: «Â¡Nuevo Atleta en Sala de Espera!» y «biometrÃ­a».

## Causa

`20261130120000_genesis_athlete_nominal_invitation.sql` (en el proyecto de revisión, versión `20261129025057`) redefine la función a partir de una versión anterior a `20261128043801_optional_onboarding_photos.sql`.

En el proyecto de revisión se aplicó después que la de fotos opcionales. En `main` también va detrás por orden de archivo. En ambos casos deshace la corrección anterior.

## Corrección

`supabase/migrations/20261130170000_genesis_onboarding_optional_photos_restore.sql` aplica un parche en sitio con las mismas anclas comprobadas de la migración original de fotos opcionales.

- **Qué conserva:** firma, permisos, comentario, invitación nominal, bloqueo de fila, activación única y la regla de venta de F0 si está aplicada.
- **Qué sigue comprobando:** que cada foto aportada pertenece al atleta y existe en Storage.
- **Aviso al coach:** indica cuántas fotos se aportaron (0 a 3) y vuelve a ser legible.
- **Sin cambios de datos.** Si la función ya está corregida, no hace nada.
- **Codificación:** si el texto llega alterado (p. ej. al copiarlo), se detiene con `ONBOARDING_TEXT_ENCODING_NOT_FIXED` y no aplica nada.
- **Reversión:** `supabase/rollbacks/20261130170000_genesis_onboarding_optional_photos_restore.revert.sql`. Restituye la definición previa exacta (hash idéntico comprobado).

## Prueba (13 casos)

`supabase/tests/onboarding/optional_photos_restore.sql`: datos ficticios `f0-alta-*@example.test`, ruta real del alta (frontera `genesis_athlete_complete_onboarding` como `service_role`) y transacción siempre revertida.

| Requisito | Casos |
|---|---|
| Alta sin fotos | P.1 (sin la regla de 3 fotos), P.2 (alta completada), P.8 (semana 0 con peso y sin rutas inventadas) |
| Fotos válidas | P.3 (1 foto propia), P.4 (3 fotos propias) |
| Fotos ajenas o falsas | P.5 (foto de otro atleta: `FRONT_PHOTO_PATH_OWNERSHIP_INVALID`), P.6 (objeto inexistente: `ONBOARDING_EVIDENCE_OBJECT_MISSING`) |
| Aviso al coach | P.7 (legible, con 0/3 y 3/3 reales) |
| Venta por plan (F0) | P.9 (sin fotos, el código Élite de un coach Evolución sigue rechazado) |
| Invitación nominal | P.10 (aceptada sin fotos y consumida), P.11 (no reutilizable) |
| Permisos de alta e invitaciones | P.12 (alta solo por la frontera; invitaciones solo por sus RPC; sin lectura directa de la tabla) |
| Lógica previa conservada | P.13 (invitación nominal y `genesis_coach_id_can_sell` de F0 siguen en la función) |

Asignación, topes 5/15/149 y el resto de permisos por plan se cubren con las suites de F0 (casos a–g, 117 comprobaciones), ejecutadas también con la corrección aplicada.

## Revalidación sobre el estado actual (staging con F0)

| Ensayo | Resultado |
|---|---|
| Docker `genesis-f0` (espejo de staging con F0), sin la corrección | 3/13: la prueba detecta el defecto |
| Docker con F0 y la corrección en la misma transacción | 13/13 |
| Suites de F0 con la corrección en la misma transacción | Docker 117/117 · staging 117/117 (revertido) |
| `tmavvpogmyhecocmhrtz`, corrección dentro de una transacción revertida | 13/13 |
| Docker con la corrección persistida | Solo cambian el hash de funciones (`e4b74b2c…` → `cabaa466…`) y el del alta (`35b6f2b2…` → `07340926…`). Permisos `7fb6269f…`, políticas `e0995e2c…`, Storage `e3acb465…`, 35 disparadores y 43 tablas sin cambios. Reversión exacta, reaplicación idéntica, 13/13 y 117/117 sin residuos |

## Aplicación en `genesis-f5-review` (1 de diciembre de 2026)

**Comprobaciones previas**

- Archivo: sha256 `523ec036f9c8aa24c357fb1ffceaaeea69aec4f00b595b486dd54e3b45afa1fc`, 4203 bytes, 78 líneas, UTF-8 sin CR. Sin cambios desde `9223610`.
- Estado de partida en staging: funciones `e4b74b2c…`, alta `35b6f2b2…` (exigía 3 fotos), 83 versiones en el historial.
- Instantánea de datos: 46 tablas, 157 filas.

**Aplicación**

- Diego ejecutó el archivo completo en el editor SQL de `genesis-f5-review`. Resultado: «Success. No rows returned».
- `apply_migration` no se usó.

**Después de aplicar**

| Comprobación | Resultado |
|---|---|
| Catálogo frente al estado probado en Docker | **Idéntico en los 11 indicadores**: 132 funciones, 82 políticas, 35 disparadores, 43 tablas; funciones `cabaa466…`, políticas `e0995e2c…`, permisos `7fb6269f…`, Storage `e3acb465…`, alta `07340926…`; EXECUTE del alta solo para `postgres` y `service_role`; sin `THREE_PHOTOS_REQUIRED` |
| Conservación de datos | **46/46 tablas idénticas** en filas y contenido |
| Registro de la migración | Ensayo con todas las guardas superado y revertido (el historial seguía en 83 y la versión ausente). Después, **una sola fila**: `20261130170000` · `genesis_onboarding_optional_photos_restore` · 1 sentencia con sha256 `523ec036…` · `created_by` = «manual-sql-editor; registrado tras verificar catalogo = estado probado». Historial: de 83 a 84. Ninguna otra versión tocada |
| Prueba de la corrección instalada (`--installed`) | **13/13**, revertida |
| `npm run test:sql:staging` (rama de F0) | **117/117**, 0 residuos |
| Residuos | 0 cuentas `f0-*`, 0 invitaciones, 0 objetos de Storage y 0 códigos de prueba; 0 sesiones y 0 avisos huérfanos |
| Datos tras las pruebas | De nuevo 46/46 tablas idénticas |
| Resto de la cadena | La Edge `genesis-athlete-boundary` desplegada en staging (versión 2, leída sin cambios) admite rutas vacías con `photosDeferred: true` y las pasa como `null` a la misma frontera que usa la prueba. La interfaz envía esa bandera (`src/pages/ClientOnboarding.jsx`). No se hizo una llamada HTTP de extremo a extremo: requeriría cuentas reales persistentes |

## Comandos

```
node tools/local-lab/onboarding/optional-photos-check.mjs --target local|staging [--installed]
node tools/local-lab/onboarding/register-migration.mjs [--execute]
```

- `optional-photos-check`: sin `--installed` antepone la migración dentro de la transacción; con `--installed` prueba lo que ya está instalado. Siempre revierte.
- `register-migration`: por defecto es un ensayo que se revierte. Con `--execute` inserta solo la fila de `20261130170000`, y solo si el texto coincide con el sha256 probado, la versión no existe, la función ya no exige 3 fotos y el catálogo es el estado probado. Está fijado a `tmavvpogmyhecocmhrtz` y a su huella.

En local requiere el laboratorio `genesis-f0` (`npm run lab:f0:up` en la rama de F0). En staging requiere el CLI enlazado a `tmavvpogmyhecocmhrtz`.

## Reversión en el proyecto de revisión (sin pérdida de datos)

1. Ejecutar completo `supabase/rollbacks/20261130170000_genesis_onboarding_optional_photos_restore.revert.sql`, por el editor SQL o con `supabase db query --linked -f`. Devuelve el alta a `35b6f2b2…`.
2. Retirar solo su fila del historial:
   ```sql
   delete from supabase_migrations.schema_migrations where version = '20261130170000';
   ```
3. Si también se revirtiera F0: primero esta corrección y después F0, en orden inverso al de aplicación (es el orden probado).

## Publicación

No cambia la interfaz y se publica por su propio PR. **Debe estar en el servidor de producción antes del piloto.** Requiere «APROBADO PARA PUBLICAR».

En el servidor se probó sobre F0, así que en producción se aplica en el mismo orden que en staging: **F0 y después esta corrección**.

1. **Producción, solo lectura:** comprobar si su `complete_athlete_onboarding` tiene el mismo defecto y si su Edge `genesis-athlete-boundary` admite `photosDeferred`.
2. **Ensayo** con transacción revertida: 13/13.
3. **Con confirmación explícita:** ejecutar el archivo y registrarlo con un procedimiento guardado propio de producción. El script actual está fijado a staging y a su huella; no sirve para producción tal cual.
