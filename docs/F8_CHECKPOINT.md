# F8 de diciembre · Motor de correos y campañas · Checkpoint (10 dic 2026, UTC)

## Dónde estamos

**Candidata lista y validada en Docker. El lote de revisión está presentado y espera la aprobación de Diego.** En revisión
no hay nada instalado: solo lecturas y ensayos revertidos. Sin `develop`, push, publicación ni envíos reales.

| | |
|---|---|
| Worktree y rama | `C:\Users\diego\genesis-f8`, `feat/fase-8-email-lifecycle` desde `origin/main` = `d6c3bbd` |
| Commits locales | `29b5917` (F8.1 servidor), `9ea33f2` (F8.2 interfaz), `c27caad` (F8.3 herramientas), `07a937e` (F8.4 oclusión en el arnés = candidata), F8.5 (documentos) |
| Laboratorio | Docker `genesis-f8` en marcha, con F8 aplicada, sin filas de F8 y el procesamiento apagado |
| Revisión | `tmavvpogmyhecocmhrtz`: catálogo base, historial 108, sin F8 |

Informe completo: `docs/CLOSING_REPORT_F8.md`. Lote exacto: apartado D. Evidencia: `docs/audits/f8-december/`.

## Resultados (servidor, funciones e interfaz de `c27caad`, sin cambios en `07a937e`)

| Prueba | Resultado |
|---|---|
| `npm run verify` | correcto en `c27caad` y `07a937e`: 414/414 unitarias y compilación |
| Ciclo de migración | 22/22 |
| Suite F8 | 69/69 |
| E2E con cron + Vault + http + Edge | 18/18 |
| Navegador (sobre `07a937e`) | 120/120, con la oclusión X.* de las 8 superficies |
| Escala con 149 atletas | 16/16 |
| Regresiones | en verde. F5 93/119 = línea base del laboratorio, idéntica sin F8 |
| Revisión | `status` base; `rehearse` y ensayo de `apply` correctos y revertidos |

## Siguiente paso (solo tras la aprobación de Diego)

Seguir el orden del informe, apartado D:
1. `status`, `snapshot save` y `rehearse`.
2. `apply --execute` y `register --execute`.
3. `functions --execute` y `app-origin --execute`.
4. `secrets set --execute`.
5. Suites en revisión.
6. `f8-review-acceptance.mjs`.
7. Navegador `--target review`.
8. `status` y `snapshot compare`.

Si todo pasa, declarar **«F8 CERRADA EN REVISIÓN · SANDBOX»**, con el procesamiento apagado como estado final.

Si una corrida de aceptación se interrumpe:
`node tools/review/with-review-keys.mjs --with-secret scripts/lab/f8-review-acceptance.mjs --cleanup <corrida>`. Deja el
procesamiento apagado, retira las cuentas y filas de esa corrida y los secretos temporales.

## Cómo reanudar en Docker

```sh
cd C:\Users\diego\genesis-f8
GENESIS_LAB=genesis-f8 npm run lab:f0:up            # si el laboratorio no está en marcha (volcado de solo esquema de revisión)
GENESIS_LAB=genesis-f8 node scripts/lab/f8-migration-cycle.mjs
GENESIS_LAB=genesis-f8 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f8
# regresiones: añadir --with-migration tools/local-lab/f8/schema-only-seed.sql
F8_E2E_ENV_FILE=<fuera del repo> GENESIS_LAB=genesis-f8 node scripts/lab/f8-email-e2e.mjs --prepare   # y servir las funciones
GENESIS_LAB=genesis-f8 node tools/review/f8-email-browser.mjs
GENESIS_LAB=genesis-f8 node scripts/lab/f8-scale.mjs
```

## Pendiente de Diego

- Aprobar o no el lote de revisión.
- Más adelante, y con ventanas propias:
  - integrar en `develop`, push y publicar;
  - el primer envío real a un buzón autorizado (`docs/EMAIL_DELIVERABILITY_CLOUDFLARE_CHECKLIST.md`).
- Del encargo anterior (F7.6):
  - push de `b255328`;
  - limpieza de `genesis-compat-1063cd0`, `genesis-merge-f7`, `genesis-restore` y procesos 10812 / 2424;
  - aceptación visual de «Hoy».
