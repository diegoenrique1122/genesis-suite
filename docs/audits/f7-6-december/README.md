# Evidencia F7.6 de diciembre · Borradores automáticos del programa

Evidencia saneada: 0 secretos, 0 UUID, 0 correos reales y 0 referencias al proyecto de producción, comprobado al copiar.
Las cuentas aparecen por su etiqueta QA sintética. Informe: `docs/CLOSING_REPORT_F7_6.md`.

Código probado: `src/` y `supabase/` = `04617d7`. El paquete del navegador se compiló en `0f97ee0` con `src/` limpio.

| Archivo | Qué | Resultado |
|---|---|---|
| `lab/verify.txt` | `npm run verify`: eslint, scripts de verificación, unitarias y compilación | 371/371 |
| `lab/f76-suite.txt` | Suite SQL `f76` en Docker `genesis-f7` con el texto final | 50/50 |
| `lab/f76-suite-old-text.txt` | La misma suite con el texto anterior a la corrección del CASE (H.1 del informe) | 49/50: A.7b detecta el fallo |
| `lab/regressions-old-text-summary.txt` | Primera batería de regresiones con el texto anterior: F1 falla por el orden de evaluación | Motivo de la corrección |
| `lab/regressions-summary.txt` | Regresiones con el texto final | F0 117, F1 30, F2 107, F3 74, F4 92, D13 12, EVAL 125, `f76` 50 |
| `lab/regressions-base-summary.txt` | F1, F5, F6 y F7 en el laboratorio sin F7.6, comparadas con la batería con F7.6 | Mismas comprobaciones fallidas (entorno del laboratorio) |
| `lab/migration-cycle.json` | Ciclo aplicar → probar → revertir → reaplicar, con y sin filas | 21/21 |
| `lab/drafts-e2e.json` / `.txt` | E2E con cron, Vault, http, Edge Runtime y RPC reales | 25/25 |
| `lab/plan-issue-parity.txt` | Paridad de la validación del plan entre PostgreSQL y el navegador | 84/84 |
| `lab/scale.json` / `.txt` | «Hoy» a 105 y 149 atletas, con una tarjeta `PROGRAM_DRAFT` por atleta | 11/11 |
| `review/suite-f76.txt` | Suite `f76` en revisión | 50/50 |
| `review/regressions-summary.txt` | Regresiones F0–F7, D13 y EVAL en revisión | Todas en verde salvo CA.38 (de base) |
| `review/browser-run4.txt` / `browser-report.json` | Recorrido en el navegador, corrida final `f7693769c` | 31/31 |
| `review/browser-run1.txt` … `run3.txt` | Corridas previas; sus fallos fueron del arnés (K0 y R1.13) | 28/30, 29/30 y 30/30 |
| `review/activate-rehearsal.txt` | Ensayo de la activación de la ventana con `tools/release/f76-activate.mjs` | Sin tareas ni borradores nuevos; 2 disparos correctos |
| `review/final-state.txt` | Estado final de revisión y comparación con la instantánea previa a la instalación | 70/70 tablas previas sin cambios |
| `review/hoy-escritorio.png` | «Hoy» con la tarjeta del atleta y un botón por servicio | — |
| `review/entrenamiento-borrador.png` | Borrador de entrenamiento: «Por qué este reparto», frente a la rutina actual y acciones | — |
| `review/pedir-aclaracion.png` | «Pedir aclaración»: chat con el borrador en el campo, sin enviar | — |
| `review/today-en-mobile.png` | «Today» en inglés y en el móvil | — |

`publication/`: preparación de la publicación del lote F6–F7.6 (preflight, respaldo, copia restaurada, ensayo, procedimiento
de la ventana, compatibilidad de la interfaz servida y texto del PR). A diferencia de lo anterior, nombra el proyecto de
producción, que también figura en el paquete público. No contiene claves ni datos personales. Índice en `publication/README.md`.
