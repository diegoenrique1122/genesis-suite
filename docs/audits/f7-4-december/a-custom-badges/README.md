# Evidencia · F7.4 · Entregable A: insignias personalizadas

Informe: `docs/CLOSING_REPORT_F7_4.md` (A, D.1, G y H.9). Candidata: `src/` = `b4400af` (F7.4.12); antes, `a9075f8`. Migración
`supabase/migrations/20261209010000_genesis_f7_4_custom_badges.sql` (sha256 `b2db1543…3f0ab8`) y su reversión
(`ed8267a8…5d5a8b0`). Saneado con `.lab/f74/sanitize.mjs`; los JSON del E2E son compactos (`.lab/f74/compact.mjs`): todas las
comprobaciones y los recorridos, sin las mediciones elemento a elemento, que quedan en `.lab/`.

## `lab/` · Docker `genesis-f7`

| Archivo | Commit | Resultado |
|---|---|---|
| `sql-f7.txt` | `d95272f` | Suites SQL de F7 (F7.1, F7.2 y F7.4): 132/133. La de F7.4 (`20_custom_badges.sql`), 82/82; CA.38 de F7.2 es de base (informe, H.2) |
| `concurrency.{txt,json}` | `d95272f` | Concurrencia real: 16/16 (10 rondas: tope de 24, regla diaria, doble clic, revisión y «vista») |
| `migration-cycle.{txt,json}` | `e145cac` | Ciclo de migración: 19/19 (sin entregas, huella exacta de la base; con entregas, archivo privado idéntico y recuperación exacta) |
| `badges-e2e-e72347.{txt,json}` | `d95272f` | E2E en el navegador: 107/107 (corrida `e72347`, paso de la batería) |
| `badges-e2e.{txt,json}` | `c073345` | E2E con el arnés de F7.4.7 (modo revisión y K0): 108/108 (corrida `97b430`) |
| `badges-e2e-repro-66bb9f.{txt,json}` | app de `fb918ed` (sin la corrección) y arnés con A.fresh | El defecto de H.9 reproducido en Docker: con la relectura del gestor retrasada 1,5 s, la insignia nueva no aparece en «Otorgar» y el arnés se detiene en la primera combinación (15:29 UTC) |
| `badges-e2e-6fb606.{txt,json}` | `fb918ed` + los cambios de F7.4.12, antes del commit | E2E con la corrección y A.fresh: 109/109 (15:31 UTC) |
| `scale-f0f652.json` | `b3c036d` + cambios de `a9075f8` | Escala con 149 atletas frente a `bbea90c`: 30/30 (primera corrida correcta) |
| `scale-2cfab4.{txt,json}` | `e145cac` | Escala: 30/30 (paso de la batería; coincidió con el inicio de la fase B en revisión) |
| `scale-cdf3e3.{txt,json}` | `c073345` | Escala, sin otra corrida en marcha: 30/30 |
| `scale.{txt,json}` | `b631e37` | Escala, sin otra corrida en marcha: 30/30 (corrida `28295d`). Las dos últimas son más lentas con la misma app (informe, D.1) |

## `review/` · `tmavvpogmyhecocmhrtz`, sin instalar nada

| Archivo | Commit | Resultado |
|---|---|---|
| `state-before.txt` | `d95272f` | Estado previo: huella base (= f72), historial 105, 0 cuentas `f0-*`, sin objetos de F7.4; instantánea de 68 tablas |
| `rehearse.txt` | `d95272f` | Ensayo aplicar → registrar → revertir en una transacción revertida: correcto |
| `guards.txt` | `d95272f` | `apply` sin `--execute` (llega a la huella f74 y se revierte); `register` y `revert` se niegan en base |
| `acceptance-sql-f7.{txt,json}` | `d95272f` | Suites SQL de F7 con F7.4 antepuesta (transacción revertida): 132/133; F7.4 82/82; CA.38 de base |
| `sql-f72-base.{txt,json}` | `d95272f` | Suite de F7.2 sin F7.4: 50/51, el mismo CA.38 (clasificación) |
| `sql-{f0,f1,f2,f3,f4,f5,f6,d13,evaluation}.{txt,json}` | `d95272f` | Suites SQL con F7.4 antepuesta: 117, 30, 107, 74, 92, 119, 93, 12 y 125, todas correctas |
| `state-after-rehearsal.txt` | `d95272f` | Después: base, historial 105; instantánea sin cambios (ninguna tabla nueva, cron y huella iguales) |

## `review/install/` · instalación persistente (lote G, aprobado por Diego el 9 dic)

Desde `fb918ed`, con el árbol limpio, solo en revisión (informe, A.6).

| Archivo | Hora (UTC) | Resultado |
|---|---|---|
| `00-head.txt` | 14:22 | `HEAD` `fb918ed`, 0 cambios con seguimiento |
| `01-status.txt` | 14:22 | Base (= f72), historial 105, 0 cuentas `f0-*`, sin objetos ni archivo de F7.4 |
| `02-snapshot-save.txt` | 14:22 | Comparación de solo lectura con «review-b»: sin cambios; instantánea «before» (68 tablas) |
| `03-rehearse.txt` | 14:23 | Ensayo aplicar → registrar → revertir en una transacción revertida: correcto |
| `04-apply-execute.txt` | 14:23 | Migración aplicada (sha256 comprobado); huella f74; filas previas sin cambios |
| `05-register-execute.txt` | 14:23 | Versión `20261209010000` registrada; historial 106 |
| `06-07-status-compare.txt` | 14:23–14:24 | f74, historial 106; 68 tablas previas sin cambios y solo las 2 nuevas, vacías; cron igual |
| `08-permissions.txt` | 14:25 | Permisos, primer intento: 46/48 por un error del script al reconocer la RPC (informe, H.11) |
| `08b-permissions.txt` | 14:25 | Permisos con el script corregido: 48/48 |

## `review/phase-a/` · aceptación alojada con F7.4 instalada, en serie

Guion `.lab/f74/battery/run-review.sh a` (14:26–15:23 UTC, `fb918ed`) y repeticiones de `run-fix.sh` (15:36–15:46 UTC,
`b4400af`). Cada arnés crea sus cuentas QA y las borra al terminar.

| Archivo | Commit | Resultado |
|---|---|---|
| `state-before.txt` | `fb918ed` | 14:26: f74, historial 106, 0 cuentas `f0-*`, 19 cuentas QA de encargos anteriores; instantánea «review-a» (70 tablas) |
| `sql-{f0,f1,f2,f3,f4,f5,f6,d13,evaluation}.txt` | `fb918ed` | Suites SQL sin antepuesta: 117, 30, 107, 74, 92, 119, 93, 12 y 125, todas correctas |
| `sql-f7.txt` | `fb918ed` | Suites SQL de F7 con F7.4 instalada: 132/133; CA.38 de base (informe, H.2) |
| `badges-e2e-0c3ce9.{txt,json}` | `fb918ed` | E2E de insignias en revisión: detenido en la segunda combinación (defecto de H.9); CLEAN y PROD correctas |
| `f73-review.{txt,json}` | `fb918ed` | E2E de F7.3: 135/135 |
| `f72b-review.{txt,json}` | `fb918ed` | E2E de F7.2b: 101/102 (I.CL2, medición inestable; informe, H.10) |
| `f71-review.{txt,json}` | `fb918ed` | E2E de F7.1: 150/150 |
| `f72-review.{txt,json}` | `fb918ed` | E2E de F7.2: 78/78 |
| `f6ui-review.{txt,json}` | `fb918ed` | E2E de interfaz de F6: 167/167 |
| `f5-hosted`, `f4-hosted` y `f3-hosted` (`.txt`, `.json`) | `fb918ed` | F5 40/40, F4 23/23 y F3 24/24 |
| `f2-hosted`, `f1-hosted`, `onboarding-hosted` y `evaluation-hosted` (`.txt`, `.json`) | `fb918ed` | F2 41/41, F1 32/32, alta 27/27 y continuidad 66/66 |
| `served-candidate.txt` | `fb918ed` | Candidata servida y 9 arneses, todos correctos (informe, C.2) |
| `state-after.txt` | `fb918ed` | 15:23: f74, historial 106; instantánea sin cambios frente a «review-a»; 19 cuentas QA, las mismas |
| `state-before-repeat.txt` | `b4400af` | 15:36: sin cambios frente a «review-a» |
| `badges-e2e-062973.{txt,json}` | `b4400af` | E2E de insignias en revisión con la corrección: 109/109, incluida A.fresh |
| `f72b-review-repeat.{txt,json}` | `b4400af` | E2E de F7.2b repetido: 102/102 |
| `state-after-repeat.txt` | `b4400af` | 15:46: sin cambios frente a «review-a» |

## `review/` · revisión visual: ensayos y revisión de Diego

| Archivo | Commit | Resultado |
|---|---|---|
| `visual-accounts-rehearsal-1.txt` | `b4400af` | 15:46–15:47 UTC: 11 cuentas QA preparadas, V.1–V.3 correctas y limpieza correcta; sin cambios frente a «review-a» |
| `visual-accounts-rehearsal-2.txt` | `b4400af` | 15:49–15:51 UTC: igual, con una plantilla, una entrega, su «vista» y una solicitud de reevaluación antes de limpiar; sin cambios frente a «review-a» |
| `visual-review-acceptance.txt` | `a4ea8ef` | Revisión visual de Diego, corrida `f74v99e6e4` (informe, M). 16:23: 11 cuentas QA, V.1–V.3 correctas. 16:24–16:31: candidata servida contra revisión. 16:32: limpieza correcta, sin objetos en Storage. Después: f74, historial 106, sin cambios frente a «review-a», 0 cuentas `f0-*` y las 19 QA previas |
