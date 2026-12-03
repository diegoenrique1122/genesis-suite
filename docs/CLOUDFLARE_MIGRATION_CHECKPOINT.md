# Migración integral a Cloudflare · Checkpoint

Última actualización: 2 de diciembre de 2026 (UTC). Documento vivo: se reescribe en cada avance; el detalle final irá en
`docs/CLOSING_REPORT_CLOUDFLARE_MIGRATION.md`.

## Estado

**MIGRACIÓN PENDIENTE.** Punto 1 (reconciliación) en curso. Nada publicado; producción sin cambios.

| Punto | Estado |
|---|---|
| 1 · Reconciliación | Inventario verificado (abajo). Referencias de recuperación creadas |
| 2 · Cloudflare de revisión reproducible | Pendiente |
| 3 · Preparación de producción | Pendiente |
| 4 · Publicación y cierre | Pendiente |

## Entorno

| | |
|---|---|
| Rama | `release/cloudflare-migration-f4` desde `develop` = `f4-closed` = `47d6b9b9ea3947bf75bdf684d30c36e26c169041` |
| Copia de trabajo | `C:\Users\diego\genesis-cloudflare` (CLI de Supabase enlazado a revisión `tmavvpogmyhecocmhrtz`; sin `.env*`) |
| Otras copias | Sin tocar: `genesis-f1` (`develop`), `genesis-f4`, `genesis-release-prod` (separada en `bb6b25f`, enlazada a producción) y el resto; 2 stashes intactos |
| Revisión | Supabase `genesis-f5-review` `tmavvpogmyhecocmhrtz`, historial 93 (F0–F4) |
| Producción | Supabase `Genesis Suite` `kfcprkjhlcimdfcxputm`, historial 79 (hasta `20261130170000`) |
| Cloudflare | Cuenta `7038b935366a76589e849fbcf3c38d17`; Worker de revisión `genesis-os-review` |
| Netlify | `genesis-os-pro` (equipo gratuito); despliegue publicado `6b0cf5da…` = commit `2eb55d3` (30 nov 2026) |

## Punto 1 · Inventario verificado (2 dic 2026)

### Git

- `develop` = `f4-closed` = `47d6b9b`; etiquetas `f1-closed` → `91b4cc1`, `f2-closed` → `46f3fc9`, `f3-closed` → `3a22065`,
  `f4-closed` → `47d6b9b` (anotadas, comprobadas).
- `origin/main` = `b1d00ca` (PR #3: F0 y alta con fotos opcionales), antecesor de `develop`. `git ls-remote` coincide con las
  referencias locales de `origin`; nadie empujó después.
- `main` local = `2eb55d3` (atrasada; no se usa como fuente ni se reinicia).
- Netlify sirve `2eb55d3`, no `b1d00ca`: el despliegue de PR #3 se omitió por créditos. Producción ejecuta hoy la interfaz
  `2eb55d3` contra un servidor con F0 y la corrección del alta.
- El repositorio de GitHub es **público** (dato de Netlify `public_repo: true`): todo lo que se empuje es visible.

### Ramas fuera de `develop` (clasificación)

| Rama | Commits propios | Contenido | Clasificación |
|---|---|---|---|
| `feat/nutricion-encuesta` (`e48cff8`) | 1 de producto + 3 de F10.2 | La encuesta (`e48cff8`) tiene equivalente en `develop` (`52a33bd`, misma migración `20261128022450`) | Incorporada (producto); F10.2 → ver siguiente fila |
| `test/recorrido-atleta-continuo` (`cd61baa`) | 4 (F10.2) | Recorrido alojado del atleta: `tools/review/recorrido-alojado-browser.mjs`, emulación alojada, pasos del recorrido, `docs/GENESIS_F10_2_RECORRIDO_ALOJADO.md` y 2 scripts de `package.json` | Solo pruebas/documentación; pendiente de integrar si se adopta el arnés (no es producto) |
| `test/trainer-pro-v2-hosted` (`dc7f549`) | 2 | Cierre de la aceptación alojada de Trainer Pro V2 (AH-5…AH-9 20/20, reversión D4→P-B), evidencias JSON y arneses | Solo pruebas/documentación. **No activa V2**: la compuerta `VITE_TRAINER_PRO_V2_WRITE` sigue apagada |
| `integration/f5-2-a25` (`0974e7f`) | 1 | `.vscode/extensions.json` (recomendación del editor) | Histórica (sin producto) |
| `audit/f1`, `audit/f5-2-a25` | 2 y 5 | Parches equivalentes ya en `develop` (`git cherry`) | Incorporadas |
| `feat/fase-1…4`, `chore/fase-0-test-harness`, `fix/alta-fotos-opcionales`, `release/f0-alta-fotos-opcionales`, `feat/protocol-reevaluation`, `feat/nutrition-womens-engine`, `fix/audit-p0-integrity-guards`, `consolidacion/genesis-2026-11-27`, `rebuild/core-architecture` | 0 | Antecesoras de `develop` | Incorporadas |
| `backup/*`, `origin/beta`, `origin/integration/f5-2-a25`, `origin/rebuild/core-architecture` | 0 | Antecesoras de `develop` | Históricas (se conservan) |

Ninguna rama aporta código de producto que falte en `develop`. No se fusiona ninguna.

### Referencias de recuperación (anotadas, locales; ninguna existía)

`recovery/cfm-2026-12-02/` + `develop-f4` (`47d6b9b`), `origin-main-pr3` (`b1d00ca`), `netlify-served` (`2eb55d3`),
`release-prod-worktree` (`bb6b25f`), `release-f0-phase-b` (`ffefafa`), `unmerged-recorrido-f10-2` (`cd61baa`),
`unmerged-nutricion-encuesta` (`e48cff8`), `unmerged-trainer-pro-v2-hosted` (`dc7f549`), `unmerged-integration-f5-2-a25` (`0974e7f`).

Inventario recuperable fuera de Git: `C:\Users\diego\genesis-backups\cloudflare-migration\refs-2026-12-02\` (`refs.txt` con
todas las referencias, stashes, copias de trabajo y `ls-remote`; `genesis-suite-all.bundle` con 58 referencias, verificado;
`SHA256SUMS`). Sin secretos ni datos personales; ACL heredada (solo el usuario y SYSTEM).

### Servidor

| | Revisión | Producción |
|---|---|---|
| Historial | 93 | 79 |
| F0 y corrección del alta | Registradas | Registradas (`20261130160000`, `20261130170000`) |
| F1–F4 (9 migraciones, incluida F3.1) | Registradas | **Faltan las 9** |
| Solo en revisión | `goal_change_owner_guard` (cambia `private.genesis_guard_athlete_goal_change()`; no está en Git ni en producción), `push_dispatch_in_memory`, `womens_performance_revoke_on_profile_change` (su contenido está en archivos de Git), base P3 | — |
| Funciones Edge | Sin cambios desde `b1d00ca` (`genesis-account-lifecycle`, `genesis-athlete-boundary`, `genesis-push-delivery`) | Ídem |
| `pgrst.db_pre_request` | No configurado | No configurado |

Secuencia mínima faltante en producción (orden de aplicación):
`20261201222303` F1 objetivos → `20261201225919` F1 índice de avisos → `20261202005535` F2 propuestas →
`20261202011916` F2 calendario → `20261202014755` F2 cola → `20261202032725` F2 ajustes de revisión →
`20261202161645` F3 Disciplina «Hoy» → `20261202181702` F3.1 cierre del camino antiguo → `20261202203000` F4 bandeja «Hoy».

### Alojamiento

- **Worker `genesis-os-review`** (publicado a mano, sin Git): sirve un paquete idéntico a
  `C:\Users\diego\genesis-cloudflare-review\dist` (comparado `index-x0CDJ9ut.js`). Apunta solo a `tmavvpogmyhecocmhrtz`;
  compuertas `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` con valor efectivo `false`.
  **No incluye la clave pública VAPID**: el push no puede suscribirse en esa compilación.
- Comportamiento observado: ruta profunda → 200 `index.html` (correcto); asset inexistente `/assets/…js` → 200 `index.html`
  (alternativa SPA; ver punto 2); `/robots.txt` → `index.html`; sin `X-Robots-Tag`; `Cache-Control: public, max-age=0,
  must-revalidate` en todo.
- **Netlify**: `netlify.toml` define Node 24 y la clave pública VAPID; `public/_redirects` (`/* /index.html 200`) es necesario
  para Netlify y provoca el bucle en Cloudflare. Las variables públicas de Supabase de Netlify no están en Git.
- **CI**: `.github/workflows/verify.yml` (Node 22, `npm ci`, `npm run verify`) en `pull_request` y `push` a `main`.
- **Herramientas locales**: no hay `wrangler`, `gh` ni tokens de Cloudflare/Netlify/GitHub en este equipo.

## Próximo paso exacto

Primer commit documental (F4 aceptada, decisiones confirmadas y este checkpoint) y después el punto 2: configuración
reproducible de Cloudflare en la rama.

## Bloqueos

Ninguno todavía. Se prevé necesitar el inicio de sesión del usuario en Cloudflare (no hay credenciales en el equipo).
