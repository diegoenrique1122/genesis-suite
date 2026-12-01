# Fase A en producción · dependencias, respaldo y ensayo (1 de diciembre de 2026)

Proyecto: `kfcprkjhlcimdfcxputm`. Plan: `docs/RELEASE_PLAN_F0_ALTA_PRODUCCION.md` (§2).

**Veredicto: GO para la fase B**, sujeto a «APROBADO PARA PUBLICAR» y a los puntos abiertos del final.

**Alcance de la fase A:**

- **Producción:** solo lecturas (comprobación previa, historial, Edge y volcados). Ningún SQL de modificación, push, merge ni despliegue.
- **Restauración y ensayo:** solo en Docker local.
- **Netlify:** no se consultó.

Este documento solo contiene cifras agregadas y hashes: ningún dato personal.

## 1. Dependencias

**Ausentes:** ninguna.

**Presentes:** las 19 condiciones que F0 comprueba al empezar:

- la invitación nominal: `coach_athlete_invitations` y `resolve_coach_invite` con `nominal_owner`;
- Women's Performance: `read`, `share` y `reply`;
- `daily_logs`, `athlete_daily_metrics` y `athlete_programs`;
- las funciones privadas de identidad y de lectura de evidencias, con la línea base esperada;
- `private.athlete_discipline_snapshots`, que todavía no existe (como debe ser).

**Anclas de la corrección, también presentes:**

- lógica nominal y `INVALID_OR_UNAUTHORIZED_INVITE_CODE`;
- anclas `THREE_PHOTOS_REQUIRED` y del conteo en Storage;
- bucket `athlete_evidence`, privado.

**Historial:**

- Producción tiene 77 versiones. Coincide con las 77 migraciones de `main` presentes en la rama candidata; solo faltan F0 y la corrección.
- 13 de ellas están registradas con la versión que estampó la API y el mismo nombre, como en staging. Entre ellas, `genesis_athlete_nominal_invitation` = `20261129030644` y `womens_performance_insight_sharing` = `20261129053535`.
- Ninguna versión es posterior a `20261130160000`.

**Contenido:**

- **Funciones:** 112 de las 120 funciones de `public`/`private` de producción son idénticas, byte a byte, a las de staging antes de F0. Las 8 restantes son:
  - las 7 que F0 redefine; el ciclo del ensayo prueba que la reversión de F0 devuelve exactamente las de producción;
  - `private.genesis_guard_athlete_goal_change()`, que staging cambió con una migración propia (`goal_change_owner_guard`) que no está en `main` ni en producción.
- **Resto del catálogo:** políticas, permisos, políticas de Storage y la función del alta son idénticos a staging en la base y tras cada etapa.

**Defecto activo en producción:** el alta exige hoy 3 fotos (`THREE_PHOTOS_REQUIRED`) y el aviso al coach llega mal codificado. Un atleta que omite las fotos no puede completar el alta.

**Edge `genesis-athlete-boundary`** (v6, solo lectura):

- admite `photosDeferred` con la misma condición que la del repositorio;
- tiene las mismas 5 acciones y la misma llamada a `genesis_athlete_complete_onboarding`.

No se comparó byte a byte.

**Trainer Pro:** su función ya está en D4 (`a2a537bbf8`) en producción. Es informativo: no es dependencia, y ni F0 ni la corrección lo tocan.

## 2. Orden mínimo de migraciones

**Dos migraciones, F0 y la corrección.** No hace falta ninguna otra de `main`.

| Orden | Resultado en la copia restaurada |
|---|---|
| F0 → corrección (el previsto) | 130/130; ciclo exacto |
| Corrección sola | Se aplica sobre la base actual: el alta deja de exigir fotos y la suite da 13/13 |
| Corrección → F0 | Huella final idéntica a F0 → corrección; 130/130 |

Las dos son independientes. El orden recomendado sigue siendo **F0 → corrección**: es el probado en staging y el que soportan las herramientas de registro.

**Si se publicara solo la corrección,** para desbloquear el alta antes de decidir los topes, se necesita antes:

- una huella esperada para el estado «solo corrección»;
- un registro sin la guarda que exige F0 registrada.

`register.mjs` exige hoy F0 primero.

## 3. Impacto de los topes y las reglas de venta

Las cifras se calcularon sobre la copia restaurada, con F0 aplicada y con sus propias funciones de tope, plazas y venta.

**Coaches:**

| Plan | Coaches | Tope | Plazas ocupadas (total / máx. por coach) | En o sobre el tope | Atletas asignados |
|---|---|---|---|---|---|
| Élite | 2 | 149 | 5 / 5 | 0 | 11 |

No hay coaches Ignición, Evolución ni sin plan.

**Códigos de invitación:**

- Los 2 coaches tienen los 3 niveles, y ninguno deja de funcionar con F0.
- No hay invitaciones nominales pendientes.

**Marca blanca:** configurada en los 2 coaches, que son Élite; no cambia.

**Atletas:**

- **Total:** 14, todos con cuenta activa.
- **Con coach (11):** 5 ocupan plaza y 6 están en Sala de Espera.
- **Sin coach (3):** F0 no les afecta.
- **Plan:** ninguno tiene un plan que su coach no pueda vender (Élite/Élite 10, Élite/Ignición 1, sin coach/Ignición 3).

**Disciplina:** se archivan 2 resúmenes `discipline_metrics` (2 = 2, y 0 quedan en la columna). Ningún atleta con Disciplina está bajo un coach no Élite.

**Women's:** hay 1 consentimiento, hacia un coach Élite; ninguno hacia coaches no Élite.

**Conclusión:** ningún coach ni atleta actual pierde capacidad, códigos, marca blanca ni lecturas. Las reglas solo actuarán sobre coaches no Élite futuros.

## 4. Respaldo recuperable y reversión

**Respaldo A:**

- **Ubicación:** `C:\Users\diego\genesis-backups\prod-A`, fuera del repositorio y de OneDrive.
- **Acceso:** solo la cuenta de Diego y SYSTEM, sin herencia y sin indexar.
- **Duración:** de 16:21:53 a 16:22:43 UTC.
- **Contenido:** 6 archivos, 46 tablas y 340 filas, sin cambios durante el respaldo.
- **Manifiesto:** sha256 `45308c226d2d…`.

**Restauración en Docker** (laboratorio `genesis-restore`):

- 46/46 tablas idénticas (340 filas) y catálogo idéntico.
- En auth/storage se comparan identidades, porque la versión local tiene menos columnas; la herramienta lo informa y no afecta a filas de public/private.

**Ensayo sobre la copia** (commit `8234987`):

- F0 → corrección desde los blobs de Git (sha256 `3429656f…` y `523ec036…`).
- Suites: 130/130 (F0 117, corrección 13), con 0 residuos.
- Ciclo exacto:
  - revertir la corrección vuelve a «tras F0»;
  - revertir F0 vuelve a la base, devuelve Disciplina idéntica y deja los datos iguales;
  - reaplicar las dos reproduce las huellas.
- Las huellas quedaron en `prod-A\expected-fingerprint.json`, con el ref de producción.

| Etapa | Funciones / políticas / disparadores / tablas | Alta | Exige 3 fotos |
|---|---|---|---|
| Base | 120 / 82 / 31 / 42 | `7f9f6ccf` | sí |
| Tras F0 | 132 / 82 / 35 / 43 | `35b6f2b2` | sí |
| Tras la corrección | 132 / 82 / 35 / 43 | `07340926` | no |

**Laboratorio:** se apagó y se eliminó (0 contenedores, 0 volúmenes), porque contenía datos reales. Los respaldos no se tocaron.

**Fuera del respaldo lógico:** los archivos binarios de Storage. Su metadato sí está (74 objetos en 7 buckets). F0 y la corrección no modifican Storage: la huella de sus políticas es la misma en las tres etapas.

## 5. Hallazgos de la fase A

- **`roles.sql` de producción** incluye `ALTER ROLE "supabase_admin" SET statement_timeout`, que `postgres` no puede ejecutar.
  - La restauración local carga ahora los roles con el superusuario del laboratorio (commit `8234987`).
  - En una restauración alojada de último recurso, esa línea se omite (plan §5).
- **API de Supabase:** respondió 502 de forma intermitente al iniciar el rol de acceso del CLI y en el conector. Las herramientas fallan sin escribir nada; basta con reintentar pasado un minuto.
- **Staging y producción** divergen en `goal_change_owner_guard`, una migración solo de staging que no es de `main`. No afecta a F0 ni a la corrección.

## 6. Puntos abiertos antes de la fase B

- **Netlify:** comprobar a mano que `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` están ausentes o distintas de `true` (plan §2.3). No se consultó.
- **Plazo de conservación** de `C:\Users\diego\genesis-backups`; no se borra nada hasta acordarlo.
- **Ventana y responsable** de la ejecución en el editor SQL.
- **Commit:** si el commit aprobado cambia, se repite el ensayo 2.5 sobre el mismo respaldo (solo local) para ligar `expected-fingerprint.json` al nuevo commit; `register.mjs` lo exige.
