# F1.4 — Preparación de la aceptación alojada del alta nominal

**Estado: preparado, NO ejecutado. LISTO EN LOCAL, PENDIENTE DE ACEPTACIÓN ALOJADA.** Evidencia local reutilizada (no se repite): `lab:a25:invitation` 63/63 y `lab:a25:invitationbrowser` 30/30 sobre `27be327`. No se consultó ni se modificó ningún remoto al preparar este documento (sin SQL remoto, push ni despliegue). F5 sigue pausada en P3-base, trozo 2.

## 1. Destino aislado
- **Único destino válido:** el proyecto de revisión `genesis-f5-review` (ref `tmavvpogmyhecocmhrtz`, creado en P1; ver `GENESIS_F5_CHECKLIST_REVISION_AISLADA.md` §11 y §14). Identificarlo por tres fuentes coincidentes (ref, host de conexión y consola) antes de cualquier acción.
- **Prohibido:** el proyecto `Genesis Suite` (`kfcp…putm`): es el de la beta y de producción; no es un entorno de revisión. Ningún contexto de Netlify se apunta al proyecto de revisión sin autorización.
- **Estado conocido del destino (último dato registrado, §14.3):** esquema `private` con 38 funciones y 4 enums; **0 tablas, 0 funciones en `public`, 0 buckets, 0 usuarios**. Es decir, aún no existe la aplicación en él.

## 2. Versiones que deben coincidir antes de aplicar la migración
Medidas con `left(md5(prosrc),10)` (mismo método que los manifiestos de P2), en el laboratorio y, por equivalencia comprobada en P2, en el remoto:

| Función | Hash esperado | Notas |
|---|---|---|
| `public.resolve_coach_invite(text)` | `5cfbcc80dc` | origen: migración `…002b6a2a` |
| `public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)` | `5c60a2a464` | **igual que producción, con la doble codificación UTF-8** de dos textos de la notificación (decisión registrada en el checklist F5, P3-base: no se corrige aquí). La migración F1.4 se generó sobre esa definición y la conserva. |

Además, antes de aplicar:
- Propietario `postgres`, `EXECUTE` solo para `postgres` y `service_role` en ambas (sin `authenticated` ni `anon`) y comentario vacío.
- Existen `private.coach_can_assign_athlete_plan(text)`, `private.current_user_role()`, `private.genesis_actor_session_is_valid`, `genesis_athlete_resolve_coach_invite` y `genesis_athlete_complete_onboarding`. La migración aborta con `GENESIS_INVITATION_BASE_FUNCTIONS_MISSING` si faltan y con `GENESIS_INVITATION_ONBOARDING_BASELINE_UNEXPECTED` si el alta ya fue modificada.
- Historial de migraciones con las versiones esperadas y ninguna posterior a `20261130120000`.

**Hashes medidos en `genesis-a25` el 22 nov 2026 (`node tools/local-lab/a25/f14-hashes.mjs`, dos corridas iguales):**

| Objeto | Antes | Después de aplicar `20261130120000` |
|---|---|---|
| `resolve_coach_invite` | `5cfbcc80dc` (1558 caracteres) | `ed4e0ab0c5` (2941) |
| `complete_athlete_onboarding` | `5c60a2a464` (10092) | `77499ecce3` (12838) |
| `genesis_coach_create_athlete_invitation` | — | `53a76c03b4` |
| `genesis_coach_list_athlete_invitations` | — | `64d5035501` |
| `genesis_coach_revoke_athlete_invitation` | — | `bc187ee4ae` |
| `private.genesis_invitation_code_hash` | — | `2d6ab0ff78` |

Propietario, ACL (`postgres` y `service_role`), comentario vacío, `SECURITY DEFINER` y `search_path` vacío de las dos funciones existentes **no cambian** con la migración. Las tres funciones del coach quedan con `EXECUTE` para `authenticated` (y `service_role` por defecto), sin `anon`; la tabla tiene RLS y ningún `SELECT` para `authenticated` ni `anon`. **Restauración comprobada:** tras volver a las definiciones previas y retirar tabla y funciones nuevas, los hashes, la definición completa (byte a byte), la ACL, el propietario y el comentario de las dos funciones son idénticos a los iniciales y no queda ningún objeto nuevo. La primera corrida marcó fallo solo por una comparación de texto del propio script (`t` frente a `true`), no por la restauración; se corrigió y se repitió con salida 0.

Si algún hash difiere, **detenerse**: la migración reemplaza el cuerpo completo de `complete_athlete_onboarding` y pisaría la diferencia. Los hashes esperados tras aplicar se miden en el laboratorio con la migración aplicada y se registran antes de ejecutar (no se midieron en este encargo).

## 3. Configuración necesaria en el destino
**Auth**
- Alta pública habilitada (en el laboratorio está desactivada) y **confirmación de correo activada** (la aceptación exige `email_confirmed_at`); plantilla de confirmación con redirección válida.
- `site_url` y lista de redirecciones permitidas = URL de la compilación de prueba (no la de la beta ni la de producción).
- Disparador `on_genesis_auth_user_created` → `private.handle_genesis_auth_signup()` presente (P3-base, paso 5).
- Correo: debe poder recibirse el enlace de confirmación en una bandeja ficticia que controle quien prueba, o confirmarse la cuenta desde el panel de Auth del proyecto de revisión (acción de administración, no SQL).

**Función Edge `genesis-athlete-boundary`**
- Desplegada **en el proyecto de revisión** desde `supabase/functions/genesis-athlete-boundary` (sin cambios en F1.4), `verify_jwt = true`, con los secretos estándar propios de ese proyecto. Las funciones de frontera deben existir (P3-base).

**Storage**
- Bucket privado `athlete_evidence` y sus 4 políticas de `storage.objects` (P3-base, paso 5): subida solo a una carpeta que sea el propio atleta (`<athleteId>/week_0/<vista>/…`), sin lectura pública.

**Compilación**
- Paquete con `VITE_SUPABASE_URL` y clave pública del **proyecto de revisión** y `VITE_COACH_ATHLETE_INVITATIONS=true`, servido en una URL propia (no la de beta ni producción) o en local contra el remoto de revisión.

**Datos**
- Un coach ficticio (Élite, activo) en el proyecto de revisión; sin cuentas ni datos reales.

## 4. Prueba alojada con cuentas ficticias (HA-0…HA-10)
| Id | Paso | Resultado esperado |
|---|---|---|
| HA-0 | Precondiciones de §2 y §3 verificadas y anotadas (hashes, ref, configuración) | Todas coinciden; si no, detenerse |
| HA-1 | Aplicar la migración `20261130120000` **solo** en el proyecto de revisión (una autorización exacta por archivo) | Cambian los hashes de las dos funciones; quedan creadas la tabla y las 3 funciones del coach |
| HA-2 | El coach ficticio abre «Invitar atleta» y crea una invitación Élite para un correo ficticio que controla la prueba | Enlace mostrado una vez; fila `PENDING`; solo hay hash en la tabla |
| HA-3 | **Registro público** del atleta desde el enlace, con su propia contraseña | Cuenta `ATHLETE/ACTIVE`, perfil sin coach; el código desaparece de la URL |
| HA-4 | **Confirmación de correo** real | `email_confirmed_at` no nulo; antes de confirmar, resolver la invitación falla |
| HA-5 | Onboarding: código precargado, resolver, biometría, **tres fotos por la API real de Storage**, aceptación legal y envío por la función Edge real | `RESOLVE` y `COMPLETE` responden OK; tres objetos en `athlete_evidence` y tres rutas en la fila de la semana 0 |
| HA-6 | Verificar el consumo | Atleta vinculado con Élite, `is_onboarded`, invitación `ACCEPTED` con ese atleta; reutilizar el enlace falla |
| HA-7 | Panel del coach | El atleta aparece en el roster (Sala de Espera), la invitación figura aceptada y el coach recibe el aviso |
| HA-8 | Negativos: correo distinto, invitación revocada, coach ajeno (y vencida con otra invitación de prueba, sin editar fechas a mano salvo autorización) | Todos rechazados sin vincular |
| HA-9 | Código genérico por plan con la compuerta encendida y apagada | Sigue funcionando |
| HA-10 | Higiene y reversión de prueba: buscar el código en los registros de API, Auth y Edge; retirar permisos del coach y restaurar las dos funciones | 0 apariciones; las funciones vuelven a los hashes de §2 |

Todo se anota con identificadores, estados y recuentos; ningún código, enlace, correo ni credencial se guarda en artefactos.

## 5. Punto exacto que impide ejecutar la prueba hoy
1. **P3-base está pausado en el trozo 2** (tres rechazos «SQL execution was declined»; checklist F5, §14). El proyecto de revisión no tiene tablas, funciones de `public`, buckets ni usuarios: sin él no existen las dos funciones de alta, la RLS, el disparador de Auth ni las políticas de Storage. **Es el bloqueo raíz.**
2. Después de P3-base (pasos 3 a 6) faltan, y requieren autorización propia: desplegar la función Edge en el proyecto de revisión y habilitar el alta pública con confirmación de correo, `site_url` y redirecciones. El bucket y sus políticas vienen en el paso 5 de P3-base.
3. La migración F1.4 exige una autorización exacta por archivo; no existe todavía.

Nada de lo anterior se ejecutó ni se solicitó en este encargo.

## 6. Orden de autorizaciones que se necesitarán
(1) Reanudar P3-base (trozo 2 en adelante) en `genesis-f5-review`. (2) Comparar los hashes de §2 en ese proyecto. (3) Configurar Auth y desplegar la función Edge en ese proyecto. (4) Aplicar `20261130120000` solo ahí. (5) Ejecutar HA-1…HA-10 con una compilación apuntada a ese proyecto y la compuerta encendida. Producción y beta no se tocan.
