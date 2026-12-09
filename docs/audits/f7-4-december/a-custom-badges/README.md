# Evidencia · F7.4 · Entregable A: insignias personalizadas

Informe: `docs/CLOSING_REPORT_F7_4.md` (A, D.1, G). Candidata: `src/` = `a9075f8`. Migración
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

La instalación persistente y la aceptación alojada de A (fase A) esperan la aprobación del lote (informe, G).
