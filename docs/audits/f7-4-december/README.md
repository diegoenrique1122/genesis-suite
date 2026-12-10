# Evidencia · F7.4 de diciembre (Insignias personalizadas y cuestionario de selección)

- **Candidata:** `src/` = `b4400af` (F7.4.12). Base: `bbea90c` (`f7-3-closed`).
  - Hasta F7.4.11, `src/` = `a9075f8`. F7.4.6–F7.4.11 solo cambian `scripts/lab/`, `tools/review/` y `docs/`, así que las
    corridas sobre `d95272f`, `e145cac`, `a9e5ff9`, `c073345`, `b631e37` y `fb918ed` prueban la misma app.
  - F7.4.12 solo corrige el diálogo «Otorgar insignia» (informe, H.9).
- **Revisión:** F7.4 instalada y registrada el 9 dic con el lote G aprobado por Diego (`a-custom-badges/review/install/`). La
  aceptación alojada con F7.4 instalada está en `a-custom-badges/review/phase-a/`.
- **Aceptación visual de Diego** (9 dic, sobre `a4ea8ef`) y limpieza de su revisión visual:
  `a-custom-badges/review/visual-review-acceptance.txt`.
- **Informe:** `docs/CLOSING_REPORT_F7_4.md`. **Checkpoint:** `docs/F7_4_CHECKPOINT.md`.
- **Dos entregables, evidencia separada:**
  - `a-custom-badges/`: A, insignias (servidor, interfaz, escala, ensayo, instalación y fase A en revisión);
  - `b-selection-questionnaire/`: B, cuestionario (paridad, accesibilidad y fase B en revisión).
- **Saneado** con `.lab/f74/sanitize.mjs` (fuera de Git):
  - rutas locales → `<repo>` y `<home>`; colores de terminal retirados;
  - UUID → `<uuid>`; correos que no son sintéticos → `<correo>`;
  - la copia se aborta si aparece un JWT, una clave `sb_…` o una asignación de la clave de servicio;
  - en `.txt` y `.md` se retiran los espacios al final de línea (para `git diff --check`); el texto no cambia.
- **JSON compactos** (`.lab/f74/compact.mjs`): los del E2E y la accesibilidad, sin las mediciones elemento a elemento; el de
  la paridad, con las propuestas del motor resumidas. Los informes completos y los guiones de las baterías quedan en `.lab/`
  (ignorado por Git).

## Raíz

| Archivo | Qué es |
|---|---|
| `e2e-run-history.md` | Todas las corridas de F7.4 (Docker y revisión), con fallos, causa y corrección |
| `bundle-size.txt` | JS inicial y total, y CSS, de la base frente a la candidata `b4400af` (método de F7.3) |
| `regressions-summary.txt` | Resúmenes de las baterías en el orden en que corrieron (horas UTC): Docker, fase B en revisión, pasos extra, fase A con F7.4 instalada y repeticiones tras F7.4.12 |

## `lab/` · regresiones F0–F7.3 en Docker

Batería `.lab/f74/battery/run-docker.sh` (12:27–12:57 UTC) y repeticiones de `run-extra.sh`. Clasificación de los fallos en el
informe (C.3): ninguno es una regresión de F7.4.

| Archivo | Laboratorio | Commit | Resultado |
|---|---|---|---|
| `sql-{f0,f1,f2,f3,f4}.txt` | `genesis-f7` | `d95272f` | 117/117, 30/30, 107/107, 74/74 y 92/92 |
| `sql-f5.txt` | `genesis-f7` | `d95272f` | 93/119: *laboratorio*, sin el catálogo de ejercicios de F5 (en revisión, 119/119) |
| `sql-f6.txt` | `genesis-f7` | `d95272f` | 60/60 y `10_meal_evidence.sql` sin resultados: *laboratorio*, sin la política de evidencias de F6 (en `genesis-f6` y en revisión, 93/93) |
| `sql-f6-genesis-f6.txt` | `genesis-f6` | `a9e5ff9` | Suites de F6 en su laboratorio: 93/93 (13:10 UTC; comprobación de la clasificación) |
| `sql-{d13,evaluation}.txt` | `genesis-f7` | `d95272f` | 12/12 y 125/125 |
| `f73-regression.{txt,json}` | `genesis-f7` | `d95272f` | E2E de F7.3: 135/135 |
| `f71-regression-d95272f.{txt,json}` | `genesis-f7` | `d95272f` | E2E de F7.1: 147/150 (AL.X de laboratorio; CE1.S y CE2.S, expectativa del arnés antes de F7.4.7) |
| `f71-regression.{txt,json}` | `genesis-f7` | `c073345` | E2E de F7.1 repetido: 149/150 (solo AL.X, de laboratorio; CE1.S y CE2.S correctas con «Insignias») |
| `f72-regression.{txt,json}` | `genesis-f7` | `d95272f` | E2E de F7.2: 78/78 |
| `f72b-regression.{txt,json}` | `genesis-f7` | `d95272f` | E2E de F7.2b: 102/102 |
| `f6ui-regression.{txt,json}` | `genesis-f6` | `c073345` | E2E de interfaz de F6 (en la batería no arrancó: faltaba `.lab/f6lab`): 166/166 |
| `{f0,f2,f3,f4}-concurrency.txt` | `genesis-f7`, `genesis-f4` | `d95272f` | 9/9 con aviso, 14/15, 13/14 y 17/18: el residuo es el catálogo de zonas horarias de D13 (*base*) |
| `{eval,f5,hoy}-concurrency.txt` | `genesis-f4`, `genesis-f5`, `genesis-f6` | `d95272f` (`hoy`: `e145cac`) | 13/13, 23/23 y 7/7 |
| `f7-analytics-bench.txt` | `genesis-f7` | `d95272f` | Rendimiento de la analítica de F7.2: 6/6 |
