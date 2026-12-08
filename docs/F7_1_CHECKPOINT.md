# F7.1 · Checkpoint (lote de diciembre: Command Center y cierre visual)

> **Numeración.** «F7.1 diciembre» es el Command Center de Coach y Super Admin, la última actualización del lote de diciembre.
> La F7 histórica del mapa (Women's Performance, F7.1–F7.4) conserva su numeración; sus avances se incorporaron en F6.

Última actualización: 6 de diciembre de 2026 (UTC), F7.1.5 (cierre documental).

## Estado

**F7.1 CERRADA EN REVISIÓN · candidata de interfaz aceptada contra revisión · hallazgo de servidor ajeno a F7.1 (D13 L.3)**

- Candidata de interfaz: árbol `src/` `57c1eba` (commit `e0d7eb0`), sin cambios posteriores en `src/`.
- Validada en Docker `genesis-f6` y contra `genesis-f5-review` (`tmavvpogmyhecocmhrtz`) con servicios reales; datos QA limpios;
  0 peticiones a producción.
- Sin push, sin PR, sin integración en `develop` ni `main`, sin publicación. El Worker de revisión no se desplegó.
- **8 dic 2026 · CE3.D corregido en el arnés** (informe, sección J): la causa del fallo intermitente fue una lectura prematura
  del tablero (relectura de «Hoy» de 2,8 s en revisión frente a una espera fija de 1,2 s). Rama `fix/f7-1-ce3d-aplazar` desde
  `f7-2-closed` (`bbc5a6f`), sin integrar ni push; sin cambios en `src/`.

Informe: `docs/CLOSING_REPORT_F7_1.md`. Inventario de partida: `docs/F7_1_UI_INVENTORY.md`. Evidencia saneada:
`docs/audits/f7-1-command-center/`.

| Bloque | Qué | Estado |
|---|---|---|
| F7.1.0 | Inventario de interfaz sobre `981e8e8` | Hecho (9e76f58) |
| F7.1.1 | Interfaz: marco, plazas, paleta, tablero, movimiento, tokens y deuda visual; unitarias | Hecho (e0d7eb0) |
| F7.1.2 | Arneses: E2E del Command Center y escala 105/149 antes/después | Hecho (5487517) |
| F7.1.3 | Candidata de revisión servida en local para D9, D10 y barrido (sin desplegar) | Hecho (a966284, be3aa59, 5fd396c) |
| F7.1.4 | E2E: error de red accesible (CE3.E); espera del arnés F6 (C1.M0) | Hecho (c082bc7, 85810ee) |
| F7.1.5 | Cierre: informe, checkpoint, mapa y evidencia | Hecho (f46e613) |
| F7.1-CE3D | Corrección posterior del arnés: CE3.D sin espera fija (D1–D4), CE4 controlado, «Hoy» sin analítica | Hecho en `fix/f7-1-ce3d-aplazar` (3705fa8 y el commit documental); sin integrar |

## Base y entornos (verificado el 6 dic 2026, tras `git fetch`)

| | |
|---|---|
| `origin/main` | `1063cd0` (PR #8, F5 publicada) |
| `develop` = `f6-closed` | `981e8e8`; contiene `1063cd0`. F6 aceptada e integrada (confirmado por Diego) |
| Rama | `feat/fase-7-1-command-center-ui` desde `develop`, sin upstream |
| Copia | `C:\Users\diego\genesis-f7-1`; CLI enlazado a `tmavvpogmyhecocmhrtz`; `supabase/.temp` y `.lab/` ignorados |
| Laboratorio | Docker `genesis-f6` (API en 54531) |
| Otras copias y stashes | Sin tocar; 2 stashes conservados |

## Cómo retomar

1. **Repetir la validación** (en serie, nunca en paralelo; desde `C:\Users\diego\genesis-f7-1` con `GENESIS_LAB=genesis-f6`):
   - `node tools/review/f71-command-center-browser.mjs` → Docker;
   - `node tools/review/with-review-keys.mjs --with-secret tools/review/f71-command-center-browser.mjs --target review` → revisión;
   - `node tools/review/f71-scale-requests.mjs` → escala 105/149 antes/después (solo Docker);
   - `node tools/review/with-review-keys.mjs tools/review/f71-served-candidate.mjs tools/review/register-contrast-browser.mjs
     tools/review/admin-labels-browser.mjs tools/review/ui-sweep-browser.mjs` → D10, D9 y barrido;
   - regresiones alojadas: informe, sección D.8.
2. **Siguiente decisión de Diego** (otro encargo): integrar en `develop` (fast-forward desde `981e8e8`), etiquetar, push o PR y
   publicar. Opcional: desplegar la candidata en el Worker de revisión para verla en su dominio (requiere autorización).
3. **Reversión de la interfaz:** informe, sección G (`git revert e0d7eb0`; sin cambios de datos).
4. F7.2 y cualquier encargo posterior se deciden por separado.

## Contrato de interfaz (resumen)

- Solo interfaz: sin SQL, RLS, Edge Functions, contratos, dependencias ni banderas nuevas. Lecturas nuevas: solo
  `genesis_coach_athlete_capacity`, una vez por carga del panel del coach.
- Vistas en la URL (`utils/commandCenterViews.js`; un valor desconocido vuelve a la vista por defecto):
  - `?view=`: coach `today` o `tracking` (`roster` por defecto); Super Admin `athletes`, `settings` o `metrics` (`overview`
    por defecto);
  - `?layout=board` solo en «Hoy»;
  - `?tab=` en la ficha (`overview`, `training`, `nutrition`, `discipline`, `gallery`, `history`);
  - `?con=` en el chat, validado contra los contactos cargados.
- Paleta sobre datos ya cargados; destinos por plan con `core/entitlements/appEligibility.js`; invitaciones solo con su compuerta encendida.
- Tablero: misma lectura y mismas acciones que «Hoy»; prioridad Atención > Encuesta / Borrador > Hito / Renovación > Activo;
  «Activo» ≠ «al día»; cobertura visible.
- Movimiento: 120 / 180 / 260 ms, transform/opacity, `<dialog>` nativo con el fondo fijo, `prefers-reduced-motion` respetado.
- Marca blanca: tokens derivados en ThemeContext (≥ 4,5:1 sobre fondo, tarjeta y tarjeta teñida); login y registro fijos.

## Resultados (detalle en el informe)

| Prueba | Resultado |
|---|---|
| `npm run verify` / `git diff --check` | Correcto (unitarias 216/216) / limpio |
| E2E Docker | 139/139 |
| E2E revisión (candidata exacta) | 139/139 |
| CE3.D tras la corrección (8 dic, arnés `3705fa8`) | Docker: 10 corridas `--only snooze`, 9 de 31/31 (la 1, fallo de entorno al iniciar sesión); regresión 149/150 (AL.X). Revisión: 5 de 31/31; regresión 150/150 |
| Escala 105/149 (Docker) | 18/18 (peticiones iguales salvo plazas; paleta y tablero 0 peticiones; D11 sin duplicados; D13 media 113/132 ms, máximo 158 ms) |
| D9 / D10 / barrido (paquete servido) | 17/17 / PASS (mínimo 8,79:1) / 36 pantallas sin fallos de contraste, foco ni nombres; lecturas iguales o menos que la base |
| Tamaño | Total +1,50 %; JS inicial +0,29 % (gzip +0,42 %) |
| Regresiones alojadas | F1 32, F2 41, F3 24, F4 23, F5 40, alta 27, F6 167/167; D13: L.3/L.6 fallan por un hallazgo de servidor en revisión, ajeno a F7.1 (informe D.8) |
