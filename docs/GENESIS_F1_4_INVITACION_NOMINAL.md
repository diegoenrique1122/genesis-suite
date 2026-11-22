# F1.4 — Alta iniciada por el coach con invitación nominal de un solo uso

**Estado: LISTO EN LOCAL, PENDIENTE DE ACEPTACIÓN ALOJADA** (commit `27be327`; evidencia local: 63 comprobaciones de servidor y 30 de navegador; preparación alojada en `GENESIS_F1_4_ACEPTACION_ALOJADA.md`).

Rama `integration/f5-2-a25`, sobre `862b97e`. Implementa en local el contrato de `GENESIS_F1_2_ALTA_PROGRAMA_CONTINUIDAD.md` §5 (AC1–AC9). **Validado solo en `genesis-a25` con cuentas ficticias; la migración no se aplicó en ningún proyecto remoto; sin push, despliegue, SQL remoto ni cambios en Netlify.** F5 sigue pausada en P3-base, trozo 2. Fuera de alcance: lista cerrada de duraciones, rutinas desde cero, cambio de coach.

## 1. Qué hace
- El coach abre «Invitar atleta» en su panel, escribe el correo del atleta y elige un paquete que su plan permite. El servidor devuelve **una sola vez** un código (`INV-` + 32 hex); la pantalla arma el enlace `/register/athlete?invite=…` y el coach lo comparte por su propio canal. **No se envía correo.**
- El atleta abre el enlace, **se registra con su correo y contraseña** (el coach nunca las ve), el código pasa a `sessionStorage` y se retira de la URL, y el onboarding existente lo precarga en el paso 1.
- Resolver el código **no vincula**. La vinculación ocurre solo al completar el alta (biometría, tres fotos, aceptación legal) y **en la misma transacción** la invitación pasa a `ACCEPTED`.
- Los códigos genéricos por plan siguen funcionando igual (misma validación, mismos errores).

## 2. Cambio
- **Migración `20261130120000_genesis_athlete_nominal_invitation.sql`** (posterior a todas las de la rama):
  - Tabla `coach_athlete_invitations`: guarda solo `code_hash` (SHA-256 del código en mayúsculas); RLS activada sin políticas y sin privilegios para `anon`/`authenticated`. Estados `PENDING/ACCEPTED/REVOKED/EXPIRED` (`EXPIRED` se materializa al volver a invitar el mismo correo; la lista y la aceptación siempre miran `expires_at`). Un solo `PENDING` por coach y correo (índice único parcial). Caducidad: 7 días.
  - `genesis_coach_create_athlete_invitation(email, paquete)`, `genesis_coach_list_athlete_invitations()`, `genesis_coach_revoke_athlete_invitation(id)`: `SECURITY DEFINER`, `search_path` vacío, `EXECUTE` solo `authenticated`; exigen coach activo; el paquete usa `private.coach_can_assign_athlete_plan` (misma regla que el programa).
  - `resolve_coach_invite` y `complete_athlete_onboarding` (misma firma, propietario, ACL y comentario) aceptan además el código nominal: invitación `PENDING`, no vencida, coach activo y aún autorizado para el paquete, y **correo confirmado de la cuenta autenticada igual al invitado**. Todo fallo nominal lanza el mismo `INVALID_OR_UNAUTHORIZED_INVITE_CODE` (no se distingue correo distinto, revocada o vencida). Un código que pertenece a una invitación nunca cae al camino genérico. La invitación se bloquea `FOR UPDATE`: aceptación y revocación quedan serializadas.
  - La función Edge **no cambia**: ya pasa el código en mayúsculas y propaga el error existente.
- **Compuerta de compilación `VITE_COACH_ATHLETE_INVITATIONS`** (`src/utils/invitationFlags.js`), apagada por defecto (solo `true` la enciende). Apagada: no hay «Invitar atleta» y el registro ignora `?invite=`. El servidor acepta códigos nominales con independencia de la compuerta (solo existen si un coach los creó).
- Pantallas: `src/components/CoachInvitations.jsx` (crear, consultar, revocar), `CoachDashboard`, `RegisterAthlete`, `ClientOnboarding`.

## 3. Evidencia (genesis-a25)
**Servidor** `npm run lab:a25:invitation` (63 comprobaciones): AC1 el coach crea y solo él la ve, el hash coincide y no hay código en claro; el atleta, un Super Admin, `anon` y la API directa no pueden listar/crear/revocar ni tocar la tabla. AC2 paquete no permitido, correo inválido, duplicado y duplicado simultáneo, sin filas nuevas. AC3 registro propio y resolución sin vincular. AC4/AC9 (cadena de servidor) alta completa con tres objetos de Storage: vinculado con el paquete invitado, `ACCEPTED`, fila de fotos semana 0, aviso al coach. AC5 reutilización, correo distinto, correo sin confirmar, vencida, revocada, inexistente: rechazadas sin vincular. AC6 la lista solo trae los campos de la invitación. AC7 genéricos intactos (incluida su reutilización y la regla Élite). AC8 permisos. Además: coach ajeno, plan del coach degradado después de invitar, fallo antes y **después** de consumir (todo se revierte y la invitación sigue `PENDING`), doble envío, 5 rondas de aceptación frente a revocación (un ganador y estado coherente), dos creaciones simultáneas, dos cuentas con el mismo código, y ningún código en los registros de base de datos, Auth ni REST ni en el informe. El laboratorio queda con las dos funciones idénticas byte a byte (mismo ACL y comentario) y sin la tabla.

**Navegador** `npm run lab:a25:invitationbrowser`: recorrido «Invitar atleta» → enlace → registro → onboarding de 4 pasos con tres fotos → alta → el atleta aparece vinculado en el roster del coach y la invitación `ACCEPTED`; correo distinto, revocar desde el panel, vencida, coach ajeno, coach Ignición sin Élite, código genérico con la compuerta encendida, y compuerta apagada con paquete compilado sin la variable.

## 4. Lo que el laboratorio no reproduce (sin declararlo validado)
El laboratorio no trae función Edge, Storage ni alta pública de Auth (`enable_signup = false`). Se sustituyó así:
- **Auth:** cuentas y sesiones **reales de GoTrue**; el alta pública del navegador se atiende desde la prueba con la API de administración (mismo disparador de alta, instalado temporalmente con el nombre del remoto).
- **Función Edge:** la petición se atiende con la **misma cadena de RPC de frontera** (`genesis_athlete_resolve_coach_invite`, `genesis_athlete_complete_onboarding`, actor y sesión leídos del JWT real). **No se ejecutó** la capa HTTP de la función (verificación de JWT, CORS, mapeo de códigos).
- **Storage:** tabla mínima temporal `storage.objects` (nombre, bucket, dueño); la subida del navegador se atiende desde la prueba comprobando que la primera carpeta es el propio atleta. **No se ejecutó** la API real de Storage ni sus políticas.
Pendiente en un entorno alojado: alta real por la UI contra Auth, función Edge y Storage reales.

## 5. Publicación, precondiciones y reversión
Aplicar la migración **antes** de encender la compuerta. Hashes del laboratorio (`left(md5(prosrc),10)`): `resolve_coach_invite` `5cfbcc80dc` y `complete_athlete_onboarding` `5c60a2a464` antes de la migración; verificar contra el remoto antes de aplicar (no se consultó ningún remoto). Reversión: (1) apagar la compuerta/volver al build anterior; (2) `REVOKE EXECUTE` de las tres funciones del coach para impedir nuevas invitaciones; (3) `CREATE OR REPLACE` de las dos funciones con su definición anterior (comprobado byte a byte en local) y, si se desea, retirar tabla y funciones. Los atletas ya vinculados y las invitaciones aceptadas son estado legítimo y no se deshacen.

## 6. Pendiente y límites
- El código del enlace se guarda en el borrador de onboarding del atleta (como ya ocurre con los genéricos) hasta completar el alta, y en `sessionStorage` de su pestaña; si el registro exige verificar el correo en otra pestaña, el atleta debe pegar el código.
- Si el coach pierde el enlace, revoca y crea otra invitación (el código no se puede recuperar).
- No se bloquea invitar a un correo que ya tiene cuenta vinculada (evitar revelar cuentas); la aceptación falla con `ONBOARDING_ALREADY_COMPLETED`.
- El correo de la cuenta debe estar confirmado; si el entorno alojado permitiera cuentas con correo sin confirmar, la invitación no se acepta hasta confirmar.
- Retiro de los códigos genéricos: decisión posterior.
