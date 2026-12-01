# Plan de producción · F0 → corrección del alta (servidor) y después la interfaz

Estado: **fase A ejecutada el 1 de diciembre de 2026 con veredicto GO** (`docs/RELEASE_FASE_A_PRODUCCION.md`). Solo hubo lecturas en producción; Netlify no se consultó. **Fase B del servidor ejecutada el 1 de diciembre de 2026:** F0 y la corrección del alta aplicadas, verificadas y registradas (`docs/RELEASE_FASE_B_PRODUCCION.md`). La interfaz (§4) se publica después. Proyecto de producción: `kfcprkjhlcimdfcxputm`.

## 0. Qué se publica

**Rama candidata local** `release/f0-alta-fotos-opcionales` = `main` (`2eb55d3`) + F0 (`8d0898c`) + corrección del alta (`4fa95d4`) + aceptación E2E + herramientas de publicación.

**Servidor**, en este orden:

| # | Migración | sha256 del texto probado |
|---|---|---|
| 1 | `20261130160000_genesis_f0_plan_caps_permissions.sql` | `3429656f3c3812f099e53317241e7ede0cfde345031e0d6f7ea6c16135e0ed25` |
| 2 | `20261130170000_genesis_onboarding_optional_photos_restore.sql` | `523ec036f9c8aa24c357fb1ffceaaeea69aec4f00b595b486dd54e3b45afa1fc` |

**Interfaz:** merge a `main`, que publica Netlify. Va **después** del servidor verificado.

**No incluye:**

- No activa `VITE_TRAINER_PRO_V2_WRITE` ni `VITE_COACH_ATHLETE_INVITATIONS`.
- No incluye el cierre de Trainer Pro V2 (`test/trainer-pro-v2-hosted`, solo documentos y arneses, compatible: su propio PR).
- No incluye migraciones de `main` que falten en producción (ver 2.2).

**Datos que cambian:** solo F0 los toca, y solo uno. **Mueve** `athletes_profile.discipline_metrics` a `private.athlete_discipline_snapshots`: verifica la copia exacta dentro de la misma transacción y después vacía la columna. Su reversión lo devuelve tal cual. La corrección no cambia datos.

**No se reutiliza nada ligado a staging:**

- Los registros `scripts/lab/f0-register-migration.mjs` y `tools/local-lab/onboarding/register-migration.mjs` llevan fijados el ref y las huellas de staging. No se usan en producción.
- Las huellas esperadas salen de un **ensayo sobre el respaldo de producción** (`expected-fingerprint.json`, con el ref de producción dentro).
- `tools/release/register.mjs` rechaza huellas de otro proyecto, de otro commit o de una validación `--revert-first`.
- No se copian filas del historial de staging. En producción cada migración se registra con **la versión de su archivo**; en staging la invitación nominal quedó con la versión estampada por la API.

## 1. Preparación (sin tocar producción)

1. **Copia de trabajo dedicada** a la rama candidata, enlazada a producción. Nunca `genesis-suite`, que está en `integration/f5-2-a25`.
   ```
   git worktree add C:\Users\diego\genesis-release-prod release/f0-alta-fotos-opcionales
   cd C:\Users\diego\genesis-release-prod && npm ci
   mkdir supabase\.temp && copy C:\Users\diego\genesis-suite\supabase\.temp\* supabase\.temp\
   type supabase\.temp\project-ref        → debe decir kfcprkjhlcimdfcxputm
   ```
2. **`<COMMIT>`** = `git rev-parse HEAD` de esa copia, el mismo commit aprobado. Todas las órdenes lo usan.
3. **Carpeta de respaldos fuera del repositorio y fuera de OneDrive**, por ejemplo `C:\Users\diego\genesis-backups\`. Contendrá **datos personales reales**: no se sube a ningún servicio, no se adjunta ni se comparte, y se borra cuando la publicación esté estable (propuesta: 30 días).
4. **Ventana sin actividad** de coaches y atletas, antes del piloto, de unos 45 minutos para la fase B. Así se evitan cambios entre el respaldo y la aplicación.
5. **Requisitos locales:** Docker en marcha y el CLI de Supabase 2.116 (el mismo de los ensayos).

## 2. Fase A · comprobación de dependencias, respaldo y ensayo (la víspera; solo lectura sobre producción)

### 2.1 Comprobación previa

```
node tools/release/preflight.mjs --ref kfcprkjhlcimdfcxputm --out C:\Users\diego\genesis-backups\preflight-A.json
```
Sale con código 2 si hay bloqueos.

**Veredicto «NO-GO» (se detiene el plan)** si ocurre cualquiera de estos:

- Falta cualquier dependencia de F0. Son las mismas que comprueba F0 al empezar; si faltaran, F0 abortaría con `GENESIS_F0_*`:
  - la invitación nominal: `coach_athlete_invitations` y `resolve_coach_invite` con `nominal_owner`;
  - Women's Performance: `read`, `share` y `reply`;
  - `daily_logs`, `athlete_daily_metrics`, `athlete_programs`;
  - las funciones privadas de lectura de evidencias.
- El alta no tiene la lógica nominal, o exige 3 fotos sin las anclas probadas.
- El bucket `athlete_evidence` no existe o es público.

**Veredicto «YA APLICADA».** Se detiene: no se reaplica nada.

**Avisos que debes decidir antes de seguir** (solo conteos):

- coaches por encima de su tope: se conservan, pero no podrán activar más;
- coaches sin plan: tope 0;
- coaches no Élite con código Élite, y coaches Ignición con código Evolución: esos códigos dejan de funcionar;
- coaches no Élite con marca blanca: se conserva, pero queda bloqueada;
- atletas con Disciplina y consentimientos de Women's hacia coaches no Élite: el coach deja de verlos y el atleta los conserva;
- número de `discipline_metrics` que se moverán;
- versiones posteriores a `20261130160000` en el historial.

### 2.2 Si falta la invitación nominal u otra migración de `main`

**No improvisar.** Este plan se detiene. Primero hay que fijar qué migraciones de `main` faltan en producción:

```
supabase migration list --linked
```
Es solo lectura, desde la copia de producción.

Después hay que preparar un plan propio que las ensaye **junto con** F0 y la corrección sobre el respaldo de producción. Hoy el ensayo solo aplica F0 → corrección.

Si la invitación nominal falta, es justamente la migración que introduce la regresión de fotos: tendría que ir en la misma ventana, en el orden invitación → F0 → corrección.

### 2.3 Edge Function y Netlify (solo lectura)

- **`genesis-athlete-boundary`** desplegada en producción: su código debe contener `photosDeferred` (admitir rutas vacías con la bandera). Se lee en Dashboard → Edge Functions → Code, o con la lectura de funciones de Supabase.
  - No usar `supabase functions download` dentro del repositorio: sobrescribe `supabase/functions/`.
  - Si no la admite, el alta sin fotos seguiría bloqueada en la Edge → NO-GO, con un despliegue de la Edge aprobado aparte.
- **Netlify**, en las variables del sitio de producción: `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` deben estar **ausentes** o distintas de `true`. Solo se miran; no se cambian.

### 2.4 Respaldo A y prueba de que es recuperable

```
node tools/release/backup.mjs --ref kfcprkjhlcimdfcxputm --out C:\Users\diego\genesis-backups\prod-A             (ensayo)
node tools/release/backup.mjs --ref kfcprkjhlcimdfcxputm --out C:\Users\diego\genesis-backups\prod-A --execute
node tools/release/restore-rehearse.mjs --backup C:\Users\diego\genesis-backups\prod-A
```

**Qué contiene el respaldo:**

- `roles.sql`, `schema.sql` (public/private) y `data.sql` (todos los esquemas no internos, **incluidos auth y storage**).
- `history.json`: el historial de migraciones, que el volcado de datos omite.
- `preimage.json`: definiciones de funciones, políticas, permisos y disparadores; DDL de Storage y de Auth; la **copia exacta de `discipline_metrics`**.
- `snapshot.json` y `manifest.json` con el sha256 de cada archivo.

**Criterios:**

- `backup.mjs` termina con código 0. El código 3 significa que hubo cambios durante el respaldo: repetir en un momento sin actividad.
- La restauración da «N/N tablas idénticas · catálogo idéntico». En auth/storage se comparan identidades (ids, rutas), porque la versión local de esos servicios puede no tener alguna columna nueva; la herramienta lo informa.
- Las copias de seguridad del panel de Supabase dependen del plan. Con presupuesto 0 no hay PITR, así que este respaldo lógico es la red de seguridad: hay que verificarlo, no suponerlo.

### 2.5 Ensayo sobre la copia de producción

```
node tools/release/restore-rehearse.mjs --backup C:\Users\diego\genesis-backups\prod-A --rehearse --commit <COMMIT>
```

En el laboratorio local desechable `genesis-restore`, sobre la copia de producción:

1. Aplica F0 y después la corrección, desde el blob de Git con su sha256 comprobado.
2. Ejecuta las suites de F0 (117) y de la corrección (13).
3. Revierte la corrección, después F0, y vuelve a aplicar las dos.

Escribe `prod-A\expected-fingerprint.json`.

**Criterio GO** (todo a la vez):

- «ENSAYO SUPERADO»;
- suites 130/130 y 0 residuos;
- `discipline_metrics` archivados = los del respaldo, y 0 en la columna;
- ciclo exacto:
  - revertir la corrección vuelve a la huella «tras F0»;
  - revertir F0 vuelve a la base, devuelve Disciplina idéntica y deja los datos iguales;
  - reaplicar reproduce las huellas.

`expected-fingerprint.json` queda ligado al commit ensayado. Si el commit aprobado cambia, se repite este paso sobre el mismo respaldo; es solo local y no lee producción.

Al terminar, apagar el laboratorio, que contiene datos reales:

```
npx supabase stop --no-backup --workdir .lab/restore
```

## 3. Fase B · aplicación en la ventana (escritura en producción, con «APROBADO PARA PUBLICAR»)

### 3.1 Respaldo B, inmediatamente antes

```
node tools/release/backup.mjs --ref kfcprkjhlcimdfcxputm --out C:\Users\diego\genesis-backups\prod-B --execute
node tools/release/restore-rehearse.mjs --backup C:\Users\diego\genesis-backups\prod-B
node tools/release/fingerprint.mjs --ref kfcprkjhlcimdfcxputm --expected C:\Users\diego\genesis-backups\prod-A\expected-fingerprint.json --stage base
```

Se exige «IDÉNTICA al ensayo», es decir, que el catálogo no haya cambiado desde la fase A. Si es distinta, detener y repetir la fase A.

### 3.2 F0

1. **Extraer el texto exacto.** No copiar de la copia de trabajo: con `core.autocrlf` lleva CRLF. No redirigir `git show` en PowerShell 5.1: escribe UTF-16.
   ```
   node tools/release/extract.mjs --commit <COMMIT> --migration f0 --out C:\Users\diego\genesis-backups\f0.sql
   ```
   Debe imprimir sha256 `3429656f…0ed25` y 31469 bytes.
2. **Ejecutar en el editor SQL:**
   1. Copiar el archivo:
      ```
      Get-Content -Raw -Encoding UTF8 C:\Users\diego\genesis-backups\f0.sql | Set-Clipboard
      ```
   2. Abrir `https://supabase.com/dashboard/project/kfcprkjhlcimdfcxputm/sql/new` y confirmar en el selector que es el proyecto de producción.
   3. Pegar el archivo completo; termina en `commit;`.
   4. Ejecutar. Lo esperado es «Success. No rows returned».
   5. Si hay un error, la transacción no aplica nada: no reintentar y copiar el mensaje.
3. **Verificar:**
   ```
   node tools/release/fingerprint.mjs --ref kfcprkjhlcimdfcxputm --expected …\prod-A\expected-fingerprint.json --stage after_f0 --preimage …\prod-B
   ```
   Se exige «IDÉNTICA» y «copia exacta true · quedan en la columna 0».
4. **Registrar** (ensayo y después escritura):
   ```
   node tools/release/register.mjs --ref kfcprkjhlcimdfcxputm --expected …\prod-A\expected-fingerprint.json --migration f0 --commit <COMMIT>
   node tools/release/register.mjs --ref kfcprkjhlcimdfcxputm --expected …\prod-A\expected-fingerprint.json --migration f0 --commit <COMMIT> --execute
   ```

### 3.3 Corrección del alta

Mismos pasos que en 3.2, con:

- `--migration fix`;
- sha256 `523ec036…a1fc` y 4203 bytes;
- `--stage after_fix`.

El texto incluye a propósito los caracteres dañados que corrige (`Â¡`). Si el portapapeles los altera, la migración se detiene sola con `ONBOARDING_TEXT_ENCODING_NOT_FIXED`.

`register.mjs` exige además que F0 ya esté registrada.

### 3.4 Verificación posterior en producción

- **Sin cuentas QA ni suites** en producción. El checkpoint de Trainer Pro ya lo prohíbe; la equivalencia la dan el ensayo sobre la copia y las huellas.
- **Huella** «tras la corrección» idéntica y Disciplina exacta (3.3).
- **Datos:**
  ```
  node tools/release/backup.mjs --ref kfcprkjhlcimdfcxputm --out …\prod-C --execute
  node tools/release/compare-snapshots.mjs …\prod-B …\prod-C
  ```
  Solo pueden diferir:
  - `athletes_profile`, si había Disciplina que archivar;
  - `private.athlete_discipline_snapshots`, que es nueva y con tantas filas como el respaldo previo tenía en Disciplina.

  El historial debe tener exactamente +`20261130160000` y +`20261130170000`. Cualquier otra diferencia es actividad, o un fallo que investigar.
- **Humo manual** de Diego con su cuenta real, sin crear datos: el panel y el roster del coach cargan, y la ficha muestra «Atletas activos de tu plan».

## 4. Interfaz (solo con el servidor verificado)

1. **Netlify:** confirmar de nuevo que las dos compuertas siguen ausentes (2.3).
2. **Publicar la rama y abrir el PR:**
   ```
   git push -u origin release/f0-alta-fotos-opcionales
   ```
   El PR va a `main`; tras tu revisión, merge. Netlify publica desde `main`.
3. **Comprobaciones tras el despliegue:**
   - el paquete servido apunta a `kfcprkjhlcimdfcxputm`;
   - el coach no ve «Invitar atleta»;
   - Trainer Pro sigue en v1;
   - el alta ofrece «Omitir por ahora».

**Por qué el servidor va antes.** La interfaz actual (`main`) funciona con el servidor de F0: lo que F0 restringe, el servidor lo rechaza sin perder datos. El orden contrario mostraría opciones que el servidor aún no aplica.

## 5. Reversión (orden inverso, sin pérdida de datos)

| Qué | Cómo | Comprobación |
|---|---|---|
| Interfaz | `git revert -m 1 <merge>` en `main` → Netlify vuelve a publicar | Paquete anterior servido |
| Corrección | `extract.mjs --migration fix --revert` → editor SQL; después `delete from supabase_migrations.schema_migrations where version = '20261130170000';` | `fingerprint.mjs --stage after_f0` |
| F0 (después de la corrección) | `extract.mjs --migration f0 --revert` → editor SQL (devuelve `discipline_metrics` desde el archivo y lo elimina); después `delete … where version = '20261130160000';` | `fingerprint.mjs --stage base` y Disciplina igual a `prod-B\preimage.json` |
| Último recurso | Restaurar `prod-B` (`roles.sql` → `schema.sql` → `data.sql`) según la guía de Supabase. En un proyecto alojado se omite la línea `ALTER ROLE "supabase_admin" …` de `roles.sql`: es un rol reservado que gestiona la plataforma | Requiere decisión aparte: es destructivo para la actividad posterior |

Los tres primeros caminos se probaron en Docker y en el ensayo: reversión exacta y reaplicación idéntica.

**Criterios para revertir:**

- el alta falla con códigos inesperados;
- coaches legítimos no pueden activar atletas dentro de su tope;
- Disciplina o Women's dejan de verse para el **propio atleta**;
- la huella no coincide.

## 6. Riesgos conocidos

| Riesgo | Mitigación |
|---|---|
| Faltan dependencias en producción (invitación nominal, Women's) | El preflight lo detecta. F0 y la corrección abortan solas sin cambios. Hace falta un plan propio (2.2) |
| CRLF o UTF-16 al copiar el SQL | Solo `extract.mjs` (blob de Git + sha256). La corrección detecta el texto dañado y se detiene |
| Cambios entre el respaldo y la aplicación | Ventana sin actividad, respaldo B inmediato, `fingerprint --stage base` antes de aplicar |
| Sin PITR en el plan gratuito | El respaldo lógico, con la restauración verificada antes de aplicar |
| Disparador previo `normalize_coach_invite_codes()` con la clave de servicio | Ajeno a F0. Solo afecta a scripts con la clave de servicio que cambien códigos; el producto usa la sesión del Super Admin |
| Avisos al Super Admin sobre atletas borrados | No caen en cascada. Una baja o una limpieza debe borrarlos por `resource_id` |

## 7. Lo que se aprueba

- [ ] Fase A completa, con GO en 2.1–2.5, y los avisos de 2.1 aceptados por producto.
- [ ] Ventana y responsable de la ejecución manual en el editor SQL (Diego).
- [ ] Fase B: F0 → corrección, con sus registros y verificaciones.
- [ ] Interfaz por PR a `main` y Netlify, con las compuertas ausentes.
- [ ] Retención y borrado de los respaldos con datos personales.

## Evidencia de las herramientas (en revisión y en Docker, sin producción)

- **`preflight.mjs`:** sobre staging da «YA APLICADA» y lista los avisos. Con el ref de producción desde una copia enlazada a revisión, se niega sin conectar.
- **`backup.mjs`:** respaldo de staging con 6 archivos, 47 tablas y 180 filas, sin cambios durante el respaldo.
- **`restore-rehearse.mjs`:**
  - restauración 47/47 idéntica, con el catálogo idéntico;
  - `--rehearse --revert-first` (validación con revisión): 130/130, 0 residuos y ciclo exacto;
  - huellas «tras F0» y «tras la corrección» iguales a las observadas en staging al aplicarlas a mano (`e4b74b2c…`, `cabaa466…`).
- **`register.mjs`:**
  - se niega antes de cualquier SQL con una huella de otro proyecto, una huella de validación o otro commit;
  - en el laboratorio:
    - corrección antes que F0 → `PREVIOUS_NOT_REGISTERED`;
    - ensayo de F0 OK y registro de F0;
    - F0 otra vez → `ALREADY_PRESENT`;
    - corrección sin aplicar → `CATALOG_NOT_REHEARSED_STATE`;
    - corrección aplicada → ensayo OK y registro.
- **`fingerprint.mjs`:** staging es idéntico a «tras la corrección» y distinto de «tras F0».
- **`extract.mjs`:** produce los sha256 probados y se niega a escribir dentro del repositorio.
