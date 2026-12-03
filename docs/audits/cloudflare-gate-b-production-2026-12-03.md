# Migración a Cloudflare · Puerta B: preparación de producción · 3 dic 2026

**Resultado: SUPERADA en todo lo técnico. Quedan los puntos 2, 7, 8 y 9 del plan, que son acciones del usuario: PR con CI, URL de Auth de producción, Worker `genesis-os` y confirmación de la ventana.** Producción (`kfcprkjhlcimdfcxputm`) solo se leyó; todo lo que escribe se ejecutó en el
laboratorio local `genesis-restore` (Docker), sobre una copia restaurada del respaldo `prod-E`. Herramientas ejecutadas desde la
copia `C:\Users\diego\genesis-cloudflare-prod`, desacoplada en el commit de la rama y con el CLI enlazado a producción.

## 1 · Producción revalidada (lecturas)

| Lectura | Resultado |
|---|---|
| Historial | 79 versiones; última `20261130170000`; ninguna de las 9 del lote |
| Bloqueo de Netlify | No aplicado: rol `authenticator` sin `pgrst.*`, sin esquema `genesis_transition` |
| Netlify | `genesis-os-pro` (plan gratuito) sirve `6b0cf5da` = `2eb55d3` |
| GitHub | `main` = `b1d00ca` (sin protección de rama); ningún PR abierto |

## 2 · Respaldo `prod-E` (fuera del repositorio)

`C:\Users\diego\genesis-backups\prod-E\`, ACL heredada solo del usuario y SYSTEM (igual que `prod-D`).

| Parte | Resultado |
|---|---|
| Base de datos (`backup.mjs`) | 6 archivos con sha256 en el manifiesto: roles, esquema, datos, historial, preimagen e instantánea. 47 tablas, 342 filas, sin cambios durante el volcado (18:04:49 UTC) |
| Storage (`storage-backup.mjs`) | 74 objetos, 82 348 907 B (`athlete_evidence` 62 · 75 971 087 B; `genesis_brand_assets` 12 · 6 377 820 B). Los 74 coinciden con `storage.objects` en tamaño y ETag MD5; sha256 por objeto en `storage-manifest.json` |
| Deriva `prod-D` → `prod-E` (`compare-backups.mjs`) | Catálogo idéntico, historial 79 = 79, 47/47 tablas sin cambios, volcado estable |
| Storage `prod-D` → `prod-E` | 74/74 objetos iguales por sha256; ni nuevos ni retirados |

Corrección hecha durante la puerta (CFM5.1): el CLI 2.116 rechaza un destino absoluto de Windows en `storage cp`. La
herramienta descarga ahora con destino relativo, no mezcla descargas y retira el `supabase/.temp` que deja el CLI.

## 3 · Restauración y ensayo del lote (laboratorio)

| Paso | Resultado |
|---|---|
| Restauración de `prod-E` | 47/47 tablas idénticas (342 filas) y catálogo idéntico. Se omiten tablas y columnas de la plataforma alojada que la imagen local no tiene (todas con 0 filas, salvo columnas de ciclo de vida de `storage.buckets`); `prod-D` tenía las mismas |
| Ensayo F1–F4 ligado a `9f85300` | 9/9 pasos (1,0–1,5 s cada uno) y 433/433 pruebas SQL sin residuos. Reversión completa: huella = base y datos = respaldo. Reaplicación con huellas idénticas. Único cambio de datos: 26 filas de `private.nutrition_food_catalog` (F2) |
| Comparación con el ensayo de `prod-D` (`fe9e976`) | Huellas de los 9 pasos idénticas (sin contar tiempos) |
| Ensayo ligado a `d6a4eff` | 433/433, superado; huellas idénticas a las del ensayo de `9f85300` (sin tiempos ni commit) |

## 4 · Orden exacto de la ventana en el laboratorio

Sobre una restauración nueva de `prod-E`, con el historial real de producción cargado:

1. preflight;
2. bloqueo de Netlify (`gate.mjs apply`) y su comprobación;
3. instalador `apply-batch run --execute`: por paso, ensayo en transacción revertida → aplicación → huella = ensayo →
   registro de una fila;
4. estado del historial;
5. comprobación del bloqueo con F4 instalada.

Resultado con `d6a4eff` (`window-order-d6a4eff.txt`):
- **Preflight:** historial 79, lote 0/9 y huella = base ensayada.
- **Bloqueo antes del lote: 8/8.** Los orígenes de Netlify (sitio, rama `main` y despliegue `6b0cf5da`), por lectura y por RPC, reciben 503 `GENESIS_MOVED`. Cloudflare, revisión, el dominio parecido y las peticiones sin Origin no se bloquean.
- **Instalador:** 9/9 registradas, una fila por paso, cada una con su ensayo previo IDÉNTICO y catálogo = estado ensayado. Historial 88 y huella final `204|82|40|51…` = `after_all` del ensayo.
- **Bloqueo con F4 instalada: 8/8.** El esquema `genesis_transition` no altera la huella `public`/`private` ni las guardas del instalador.

**Fallo encontrado y corregido (CFM5.2).** El primer intento (`9f85300`) se detuvo en la comprobación del bloqueo:
- **Síntoma:** la sonda RPC respondió `404 PGRST202`, no `503`.
- **Causa:** la sonda usaba `genesis_coach_triage`, que crea F4. En producción el bloqueo se aplica ANTES del lote, y PostgREST
  rechaza una función inexistente antes de ejecutar `db_pre_request`.
- **Consecuencia:** el paso 3 de la ventana habría fallado y aplazado la publicación.
- **Corrección:** la sonda usa `genesis_platform_signature`. La usa la interfaz antigua, ninguna migración del lote la toca y
  `anon` no tiene EXECUTE. Una prueba de regresión falla con la sonda anterior.

## 5 · Paquete y compilaciones

| Comprobación | Resultado |
|---|---|
| Paquete servido en revisión (`9f85300`) | `verify:cloudflare:served` 17/17 |
| Reproducibilidad | Compilación local con LF y la misma clave pública: 50/50 assets idénticos por sha256 al servido e `index.html` igual salvo la meta. `a083d5c` (aceptado en la puerta A) da los mismos 50/50: el paquete aceptado es el servido |
| Destino de producción (`d6a4eff`) | `build:cloudflare:production` correcto (commit, destino, ref de producción, árbol limpio, compuertas apagadas, VAPID versionada) y `wrangler deploy --dry-run` del Worker `genesis-os` correcto; nada publicado |
| CI simulada | Clon limpio + `npm ci` + `npm run verify`: 132/132 y compilación correcta |

## 6 · Preflight de producción

Con `9f85300` (`preflight-production-9f85300.txt`): historial 79, lote 0/9, próximo `20261201222303`, huella actual =
base ensayada (`132|82|35|43…`) y ningún problema.

La huella definitiva se liga a la punta del PR (el commit que contiene este informe). Después de confirmarlo se repiten
`restore-rehearse` + `rehearse-batch --commit <punta>` y el preflight con ese commit. El resultado queda en
`prod-E/expected-fingerprint-f1-f4.json` (fuera del repositorio), en el PR y en el checkpoint. Entre `d6a4eff` y la punta
solo cambia documentación (`git diff --stat`).

## 7 · Retirada del laboratorio

El laboratorio `genesis-restore` contiene datos reales. Se retira después del ensayo ligado a la punta, con `npx supabase stop --no-backup --workdir .lab/restore`, y se comprueba que no quedan contenedores ni volúmenes `supabase_*_genesis-restore`.

Los respaldos `prod-D` y `prod-E` se conservan (plan, «Retención y retirada»).

## 8 · Automatismos al fusionar (comprobados antes)

| Automatismo | Estado | Efecto de la fusión en `main` |
|---|---|---|
| Netlify `genesis-os-pro` | `netlify.toml` → `ignore = node scripts/hosting/netlify-ignore.mjs`. Termina en 0 (omitir) salvo que exista `GENESIS_NETLIFY_BUILDS=enabled`, y no existe. Plan gratuito con créditos agotados | Ninguna compilación ni publicación: sigue `6b0cf5da` |
| Cloudflare `genesis-os-review` | Rama `release/cloudflare-migration-f4`; builds de otras ramas desactivados | Ninguno |
| Cloudflare `genesis-os` | Aún no existe (acción del usuario: crearlo conectado a `main` antes de la ventana) | Con el Worker conectado, la fusión publica en producción: por eso solo se fusiona en el paso 5 |
| GitHub Actions `verify.yml` | `pull_request` y `push` a `main`: `npm ci` + `npm run verify` | Solo verificación; no publica |
