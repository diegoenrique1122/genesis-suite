# F7.5 · Reinicio administrativo de atletas de prueba: contrato y operación

Herramienta: `tools/admin/athlete-reset.mjs` (orquestación) y `tools/admin/athlete-reset-lib.mjs` (SQL y reglas, con
pruebas en `tests/unit/f7-5-athlete-reset.test.mjs`). Ensayo: `scripts/lab/f75-reset-rehearsal.mjs`. Informe de la fase:
`docs/CLOSING_REPORT_F7_5.md`.

## 1. Para qué sirve y para qué no

- Devuelve atletas de prueba al **alta pendiente** sin tocar su cuenta. Al entrar de nuevo, el atleta llega al cuestionario
  inicial de F7.4 (fotos opcionales y resumen editable) y repite el alta con el contrato real del producto.
- Solo admite dos destinos:
  - el laboratorio Docker `genesis-f7` (`--target docker`);
  - el proyecto de revisión `genesis-f5-review` = `tmavvpogmyhecocmhrtz` (`--target review`).
- **Producción queda excluida por la propia herramienta.** Rechaza `--target production`, el ref de producción en el
  enlace del CLI o en la URL, y cualquier `SUPABASE_PROJECT_REF` definido. Para reiniciar en producción hace falta:
  - un lote propio aprobado por Diego, con el proyecto, el recuento, los datos y el respaldo verificado;
  - un cambio de código que admita ese destino.

  Véase el informe, decisión D1.
- **Uso administrativo:** se ejecuta con el CLI enlazado (rol `postgres`) o contra Docker y no lo expone la aplicación. No
  instala nada en el proyecto: sus funciones viven en `pg_temp` durante la sesión y no hay migraciones.
- Los directorios de salida (inventario y respaldos) contienen datos de cuentas. Van **siempre fuera del repositorio**, por
  ejemplo `C:\Users\diego\genesis-backups\`.

## 2. Qué significa «reiniciado»

| | Qué | Por qué |
|---|---|---|
| **Se conserva** | `auth.users` y `auth.identities`: id de Auth, correo, hash de la contraseña, confirmación e identidades | Es la cuenta. Las credenciales se comparan antes y después dentro de la transacción |
| | `public.users_master`: rol ATHLETE, estado ACTIVE y nombre de la cuenta | Identidad y rol |
| | `public.user_preferences` (idioma y unidades) | Preferencia de la cuenta; no es progreso ni respuesta del cuestionario |
| | `private.email_preferences` y sus eventos | Consentimiento de correo y su historial (registro legal) |
| | `public.push_subscriptions` | Dispositivos de la persona, sin datos de entrenamiento |
| | `public.audit_logs` | Historial que solo crece; el propio reinicio añade una fila por atleta y paso |
| | `public.account_lifecycle_operations` y `public.profiles` (heredada, sin uso) | Historial de la cuenta |
| **Se recrea** | `public.athletes_profile` con el **mismo** `id`, `user_id` y `created_at`; el resto, con los valores por defecto de la tabla | Alta pendiente: `is_onboarded = false`, sin coach, sin nombre, plan IGNICION / app TRAINING por defecto, rutina NEW y sin plan |
| **Se borra** (una transacción) | La cascada canónica del perfil (34 tablas) y 5 tablas ligadas al usuario. En total, 39 tablas en 14 áreas (lista abajo) | Es el progreso y la historia del atleta |
| | Objetos de Storage del atleta en `athlete_evidence`, `progress_photos` y `evidencia` (por propietario o por id en la ruta) | Fotos y evidencias del atleta. Se borran por la API de Storage después de confirmar la base, y solo los que están en el respaldo |
| | Todas las sesiones de Auth del atleta | La app vuelve a pedir el acceso; el refresh token anterior deja de servir |
| **Se señala** (se cuenta, no se borra) | Chat con el coach, mensajes de comunidad, invitaciones nominales del coach, avisos a otras cuentas sobre el atleta y el aviso «¡Nuevo Atleta en Sala de Espera!» al coach | Pertenecen también a otra persona; borrarlos alteraría su historial. El aviso al coach no lleva `resource_id`, así que se cuenta por coach y nombre (aproximado) |

Áreas que se borran (`RESET_TABLES`):
- **Programas:** `athlete_programs`.
- **Nutrición:** planes, versiones, comidas, alimentos, bloqueos y calendario de versiones, más las bases del piloto.
- **Encuestas y reevaluaciones:** solicitudes y respuestas de la encuesta, reevaluaciones y cambios de objetivo.
- **Propuestas:** `nutrition_proposals`.
- **Sesiones y progreso:** sesiones de entrenamiento, hechos y apariciones de ejercicios, referencias de volumen y métricas
  diarias.
- **Disciplina:** horarios, contextos, eventos, instantáneas, agenda y `daily_logs`.
- **Insignias:** las ganadas y las otorgadas por el coach a ESTE atleta.
- **Women's:** permisos, registros, datos clínicos, comparticiones y legado.
- **Fotos y archivos:** `athlete_photos` y ciclo de vida de evidencias de comida.
- **Bandeja del coach:** decisiones y eventos sobre ESTE atleta.
- **Borradores del alta, notificaciones al atleta** (con sus envíos push) **y métricas piloto** del atleta.

Antes de tocar nada, la herramienta compara la lista con el cierre de claves foráneas del catálogo vivo y se detiene si no
coincide («Actualiza RESET_TABLES antes de seguir»). Contra un esquema distinto, por ejemplo producción en el historial 95,
**no borra nada**.

## 3. El vínculo con el coach

- El contrato del alta (`COMPLETE_ONBOARDING` en la Edge `genesis-athlete-boundary`) exige un perfil sin coach y un código
  válido:
  - el código genérico del coach para el plan;
  - o una invitación nominal `INV-…` (`genesis_coach_create_athlete_invitation`).

  Con el coach puesto, el alta nueva se rechazaría.
- Por eso el reinicio **suelta** el vínculo y lo guarda en dos sitios:
  - en el respaldo (`manifest.previous[uid].coach_id`);
  - en la fila de auditoría (`previous`: coach, plan, app y alta).

  El coach vuelve a vincular al atleta con su código o con una invitación nominal.
- En revisión los coaches QA no tienen códigos genéricos. Se usó la invitación nominal y los 5 casos volvieron al **mismo
  coach** (informe, G).
- Mientras el alta está pendiente, el coach **no ve** al atleta. La política RLS de lectura solo deja ver los atletas
  asignados (comprobado con su propio token: 0 atletas por coach; informe, H).

## 4. Salvaguardas en el servidor

Todo ocurre en una transacción REPEATABLE READ con bloqueo consultivo:

| Comprobación | Si falla |
|---|---|
| Cada objetivo es ATHLETE, ACTIVE, sin perfil de coach y con un solo perfil de atleta. Las cuentas de Super Admin o coach quedan fuera **en el servidor**, aunque alguien las meta a mano en la selección | `F75_TARGET_NOT_RESETTABLE` (ensayo B.08) |
| La huella del alcance coincide con la confirmada en `--confirm` (8 caracteres) | `F75_SCOPE_MISMATCH`; sin la confirmación correcta no se ejecuta nada (B.05) |
| Los datos vivos son idénticos al respaldo | `F75_DATA_CHANGED_SINCE_BACKUP` (B.03) |
| Tras borrar y recrear: estado limpio | `F75_NOT_FRESH`, `F75_PROFILE_DELETE_COUNT`, `F75_PROFILE_IDENTITY_MISMATCH` |
| Daños colaterales: filas ajenas de las tablas afectadas, otras cuentas de Auth y sus sesiones, cuentas maestras, perfiles de coach, preferencias, invitaciones, chat, comunidad, ciclo de vida y objetos ajenos de Storage | `F75_COLLATERAL_CHANGE` |
| Credenciales: md5 de correo, hash de la contraseña, identidades, confirmación y rol. El hash nunca sale del servidor | `F75_CREDENTIALS_CHANGED` |
| Una corrida (`--run-id f75-…`) se aplica una sola vez. Repetirla no vuelve a borrar, completa lo que falte de Storage y no duplica la auditoría | `ALREADY_APPLIED` (B.11, B.12) |
| Auditoría: una fila `ATHLETE_TEST_RESET` por atleta (corrida, alcance, commit, sha256 del respaldo, recuentos) y otra `ATHLETE_TEST_RESET_STORAGE` | — |

## 5. Procedimiento (revisión)

Se ejecuta en serie, desde la copia del repositorio, con el CLI enlazado a revisión:

```text
node tools/review/with-review-keys.mjs tools/admin/athlete-reset.mjs inventory --target review --like "<patrón>[,<patrón>…]" --out <dir-inv>
node tools/review/with-review-keys.mjs tools/admin/athlete-reset.mjs backup    --target review --selection <dir-inv>/selection.json --out <dir-bk>
node tools/review/with-review-keys.mjs tools/admin/athlete-reset.mjs reset     --target review --backup <dir-bk> --run-id f75-<nombre> --confirm <8>
node tools/review/with-review-keys.mjs tools/admin/athlete-reset.mjs check     --target review --backup <dir-bk>
```

1. **`inventory` (solo lectura):**
   - lista las cuentas candidatas y por qué se excluye cada una;
   - da los recuentos por área y por bucket, lo señalado, lo conservado, las sesiones, el coach y su plan;
   - da las cuentas protegidas y la **huella del alcance**.
2. **`backup` (solo lectura):**
   - guarda las filas completas de cada tabla (texto jsonb canónico), descarga los objetos de Storage y escribe el
     manifiesto sha256;
   - comprueba la ida y vuelta en el servidor: las filas del archivo materializadas dan la misma huella que las vivas, y
     los objetos coinciden en tamaño y MD5.
3. **`reset`:** la transacción de §4 y, después, Storage.
4. **`check` (solo lectura):** estado limpio, credenciales idénticas al respaldo, rol y auditoría.

## 6. Recuperación

```text
node tools/review/with-review-keys.mjs tools/admin/athlete-reset.mjs restore --target review --backup <dir-bk> --run-id f75-<nombre>-restore --confirm <8>
```

- Vuelve a subir los objetos que falten.
- Restaura **todas** las filas del respaldo en una transacción. Los disparadores de negocio se desactivan solo dentro de
  ella y se comprueba que todos quedan activos (`F75_TRIGGERS_LEFT_DISABLED`).
- Exige que la huella final sea la del respaldo (`F75_RESTORE_FINGERPRINT_MISMATCH`) y que el punto de partida sea un
  estado reiniciado (`F75_RESTORE_NEEDS_FRESH_STATE`).
- Repetir la misma corrida no tiene efecto.
- **Probado en revisión** con `qa-recorrido-atleta-5d72dc-ee36` (`f75-review-ee36-restore-1`). La instantánea quedó
  idéntica a la original, incluidos perfiles y los 3 objetos de Storage, salvo `audit_logs` (+4: dos filas del reinicio y
  dos de la restauración).
- **Probado en Docker:** ensayo C.08–C.12.

## 7. Interrupciones

Probadas en el ensayo Docker:
- **Fallo dentro de la transacción después de borrar:** queda abortada, la huella sigue siendo la del respaldo y no se
  escribe auditoría (B.06–B.07).
- **Corte entre la base y Storage:** `check` detecta los objetos pendientes, y repetir el mismo `--run-id` completa Storage
  sin repetir la base (B.10–B.11).

## 8. La compuerta del alta pendiente (F7.5.2)

- Un ATHLETE con el alta pendiente va a `/client/onboarding` desde **cualquier** ruta de atleta: portal, El Arquitecto,
  Trainer Pro, Disciplina, Insignias, Women's (también la ruta antigua) y Chat.
- Al terminar el alta, el portal se abre con la identidad ya actualizada, o con una recarga si no se pudo actualizar.
- Super Admin y coach no pasan por esta compuerta.
- Código:
  - `src/session/onboardingGate.js`;
  - el bloque «PENDING ONBOARDING GATE» de `ProtectedRoute` en `src/App.jsx`;
  - `src/pages/ClientOnboarding.jsx`.
- Sin la compuerta, un atleta reiniciado que abría un enlace directo veía la app antigua. Por ejemplo, Trainer Pro le
  ofrecía «Enviar al coach para auditoría» sin tener coach (informe, E.2).

## 9. Limitaciones conocidas

- Las invitaciones aceptadas y los avisos al coach quedan en el historial del coach (señalados). En una limpieza QA de
  revisión se borraron solo los creados por las corridas propias, por id (informe, H.3).
- `user_preferences` se conserva por diseño. Si el alta posterior crea o actualiza esa fila, volver al estado exacto previo
  es un paso aparte. En revisión, la fila se devolvió a su valor de la copia completa; el disparador de validación fija
  `updated_at` (informe, H.3).
- El aviso «nuevo atleta» al coach se cuenta por nombre: si el atleta cambió de nombre después, no se cuenta.
- El inicio de sesión con formulario y la **misma** contraseña se probó en Docker (C.02). En revisión las contraseñas QA no
  se conocen ni se cambian: allí lo respalda la huella de credenciales y el navegador entra con enlace mágico.
