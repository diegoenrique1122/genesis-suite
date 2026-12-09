# Evidencia · F7.3 de diciembre (Recorridos, Playbook y Modo Ejemplo)

- **Candidata:** `857ea6a` (F7.3.7), con `src/` idéntico desde `69d6bdb`. Base: `6de61e4` (`f7-2b-closed`). La batería
  acumulada corrió sobre `b96197c` y `037569c`, con la misma app; F7.3.5–F7.3.7 solo cambian arneses.
- **Informe:** `docs/CLOSING_REPORT_F7_3.md`. **Checkpoint:** `docs/F7_3_CHECKPOINT.md`.
- **Saneado** con `.lab/f73/sanitize.mjs` (fuera de Git):
  - rutas locales → `<repo>` y `<home>`; colores de terminal retirados;
  - UUID → `<uuid>`; correos que no son sintéticos → `<correo>`;
  - la copia se aborta si aparece un JWT, una clave `sb_…` o una asignación de la clave de servicio;
  - en las salidas `.txt` se retiraron además los espacios al final de línea (para `git diff --check`); el texto no cambia.

Los informes de cada corrida y los guiones de la batería quedan en `.lab/` (ignorado por Git).

## Raíz

| Archivo | Qué es |
|---|---|
| `e2e-run-history.md` | Todas las corridas del E2E de F7.3, con fallos, causa y corrección |
| `bundle-size.txt` | JS inicial y total, y CSS, de la base frente a la candidata (mismo método en las dos) |
| `regressions-summary.txt` | Resumen de la batería acumulada, en el orden en que corrió (horas UTC) |

## `lab/` · Docker

| Archivo | Laboratorio | Commit | Resultado |
|---|---|---|---|
| `ui-e2e-all.{txt,json}` | `genesis-f7` | `857ea6a` | E2E de F7.3, aceptación final: 135/135 (con D.17) |
| `d17-demo.{txt,json}` | `genesis-f7` | `3299f5b` + arnés de `857ea6a` | Bloque de la demo con D.17: 23/23 (sin tiempo real, el socket no abre y no sale nada) |
| `ui-e2e-all-037569c.{txt,json}` | `genesis-f7` | `037569c` | E2E de F7.3: 134/134 |
| `ui-e2e-all-b96197c.{txt,json}` | `genesis-f7` | `b96197c` | E2E de F7.3: 133/133 (antes de D.16) |
| `ui-e2e-all-f00d3cf.json` | `genesis-f7` | `f00d3cf` | E2E de F7.3: 133/133 |
| `f71-regression.{txt,json}` | `genesis-f7` | `b96197c` | E2E de F7.1: 149/150; AL.X = Edge 404 del laboratorio |
| `f72-regression.{txt,json}` | `genesis-f7` | `b96197c` | E2E de F7.2: 78/78 |
| `f72b-regression.{txt,json}` | `genesis-f7` | `b96197c` | E2E de F7.2b: 102/102 |
| `f0-concurrency.txt` | `genesis-f7` | `b96197c` | 9/9; aviso de residuo = catálogo de zonas horarias de D13 (base) |
| `f2-concurrency.txt` | `genesis-f4` | `b96197c` | 14/15; L = el mismo catálogo (base) |
| `f3-concurrency.txt` | `genesis-f4` | `b96197c` | 13/14; Z = el mismo catálogo (base) |
| `f4-concurrency.txt` | `genesis-f4` | `b96197c` | 17/18; Z = el mismo catálogo (base) |
| `eval-concurrency.txt` | `genesis-f4` | `b96197c` | 13/13 |
| `f5-concurrency.txt` | `genesis-f5` | `b96197c` | 23/23 |
| `hoy-concurrency.txt` | `genesis-f6` | `b96197c` | 7/7 |
| `f7-analytics-bench.txt` | `genesis-f7` | `b96197c` | Rendimiento de la analítica F7.2: 6/6 |
| `f71-scale-b96197c.{txt,json}` | `genesis-f6` | `b96197c` | Escala de F7.1 frente a `6de61e4`: 18/20; falla la espera de la base (G.11) |
| `f71-scale.{txt,json}` | `genesis-f6` | `037569c` | Escala de F7.1 frente a `6de61e4`, arnés corregido: 20/20 |

## `review/` · `tmavvpogmyhecocmhrtz`, desde localhost y en serie

| Archivo | Commit | Resultado |
|---|---|---|
| `state-before.txt` | — | Antes de F7.3: catálogo f72, historial 105, 0 cuentas `f0-*`, instantánea de 68 tablas y 19 cuentas QA previas |
| `acceptance-ui-e2e.{txt,json}` | `857ea6a` | E2E de F7.3, aceptación final: 135/135. D.5, D.12 y D.17 clasifican el vaciado del búfer del centro de avisos; CLEAN sin diferencias |
| `acceptance-ui-e2e-3299f5b.{txt,json}` | `3299f5b` | E2E de F7.3: 133/134; D.12 = vaciado del búfer del socket (G.13) |
| `acceptance-ui-e2e-037569c.{txt,json}` | `037569c` | E2E de F7.3: 133/134; D.5 = lectura de la vista real antes de montar la demo (G.12) |
| `acceptance-ui-e2e-b96197c.{txt,json}` | `b96197c` | E2E de F7.3: 133/133 (antes de D.11 desde Ayuda y de D.16) |
| `d12-repro.txt`, `d12-repro-2.json` | `3299f5b` + D.12 desglosado | Bloque de la demo, tres repeticiones: 22/22, 20/22 (D.5 y D.12, vaciado del búfer) y 22/22 |
| `d17-demo.{txt,json}` | `3299f5b` + arnés de `857ea6a` | Bloque de la demo con D.17: 23/23; solo el par `phx_join` + `phx_leave` del centro de avisos al liberar el socket |
| `f72b-regression.{txt,json}` | `037569c` | E2E de F7.2b: 102/102 |
| `f71-regression.{txt,json}` | `037569c` | E2E de F7.1 (`--with-secret`): 150/150 |
| `f72-regression.{txt,json}` | `037569c` | E2E de F7.2: 78/78 |
| `f6ui-regression.{txt,json}` | `037569c` | E2E de interfaz de F6 (`--with-secret`): 167/167 |
| `f5-hosted.{txt,json}`, `f4-hosted.{txt,json}`, `f3-hosted.{txt,json}`, `f2-hosted.{txt,json}` | `037569c` | 40/40, 23/23, 24/24 y 41/41 |
| `f1-hosted.{txt,json}` | `037569c` | 32/32 |
| `f1-hosted-sin-fotos.txt` | `037569c` | Primer intento de F1: no arrancó porque faltaban las fotos de prueba locales (laboratorio) |
| `onboarding-hosted.{txt,json}` | `037569c` | Alta alojada: 27/27 |
| `served-candidate.txt`, `served-ui-sweep.json`, `served-export.json` | `037569c` | Candidata servida (`cloudflare-build --target review`, `127.0.0.1:5297`) y sus 7 arneses |
| `final-state-037569c.txt` | — | Tras la batería sobre `037569c`: instantánea sin cambios, historial 105, 0 cuentas `f0-*`, 19 cuentas QA previas |
| `final-state.txt` | — | Tras la aceptación final: instantánea sin cambios (68 tablas; cron y huella del catálogo iguales), f72, historial 105, 0 cuentas `f0-*` y las mismas 19 cuentas QA previas |
| `acceptance-cleanup.txt` | `90868f6` | Limpieza tras el visto bueno de Diego (informe, L.2): la misma comprobación, sin ningún dato QA de F7.3 que borrar |
