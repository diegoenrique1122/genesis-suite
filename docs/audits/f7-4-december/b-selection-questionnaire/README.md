# Evidencia · F7.4 · Entregable B: cuestionario de selección (solo interfaz)

Informe: `docs/CLOSING_REPORT_F7_4.md` (B). Las corridas de esta carpeta usan `src/` = `a9075f8`. La candidata final
(`b4400af`, F7.4.12) solo cambia el diálogo «Otorgar insignia» de A. Sin migraciones ni cambios de servidor: B no depende del
lote de revisión de A. Saneado con `.lab/f74/sanitize.mjs`.
- Con F7.4 instalada (fase A) volvieron a pasar F1, alta, continuidad, la encuesta nutricional y el arnés de idioma (evidencia
  en `../a-custom-badges/review/phase-a/`).
- JSON de accesibilidad compacto: todas las comprobaciones y el recorrido de teclado, sin las mediciones elemento a elemento.
- JSON de paridad compacto: lo que envía el atleta y las respuestas guardadas, completos; las propuestas del motor,
  resumidas en estado, revisión, traza y sha256.

## `lab/` · Docker `genesis-f7`

| Archivo | Commit | Resultado |
|---|---|---|
| `parity.{txt,json}` | `d95272f` | Paridad base `bbea90c` ↔ candidata: 48/48 (corrida `7b7157`; seis escenarios y tres atletas) |
| `a11y.{txt,json}` | `d95272f` | Accesibilidad y teclado: 89/89 (corrida `870e0f`; claro/oscuro × ES/EN × 390/1280 px, seis superficies) |

## `review/` · `tmavvpogmyhecocmhrtz`, fase B, en serie y sin F7.4 instalada

Guion `.lab/f74/battery/run-review.sh b` (fuera de Git), 12:54–13:13 UTC, y repeticiones de `run-extra.sh`. Cada arnés crea
sus cuentas QA y las borra al terminar. Commit: el `HEAD` al empezar cada paso; `src/` es el de `a9075f8` en todos.

| Archivo | Commit | Resultado |
|---|---|---|
| `state-before.txt` | `e145cac` | 12:54: huella base (= f72), historial 105, 0 cuentas `f0-*`, sin objetos de F7.4; 19 cuentas QA de encargos anteriores; instantánea «review-b» (68 tablas) |
| `f1-hosted-f13a4d3c.{txt,json}` | `e145cac` | F1 alojada: 19/19 y error fatal en la sección D, que aún usaba los controles antiguos (informe, H.6); limpieza Z correcta |
| `f2-hosted.{txt,json}` | `e145cac` | F2 alojada: 41/41 (corrida `f2beb98e`) |
| `onboarding-hosted.{txt,json}` | `e145cac` | Alta alojada: 27/27 (corrida `altc6f452`) |
| `evaluation-hosted.{txt,json}` | `a9e5ff9` | Continuidad de la evaluación: 66/66 (corrida `ev935aba`) |
| `served-candidate.txt` | `a9e5ff9` | Candidata servida (`cloudflare-build --target review`, árbol limpio, compuertas apagadas): encuesta nutricional correcta; estadísticas y avisos, 18 correctas; huecos de aceptación 38/38; arnés de idioma detenido por una expectativa de la base (informe, H.8) |
| `state-after.txt` | `a9e5ff9` | 13:11: igual que antes; instantánea sin cambios frente a «review-b»; 19 cuentas QA, las mismas |
| `state-before-f1.txt`, `f1-hosted.{txt,json}`, `state-after-f1.txt` | `c073345` | F1 repetida con la sección D adaptada (F7.4.8): 32/32 (corrida `f1bf7b59`); 13:22: instantánea sin cambios |
| `served-localization-c073345.txt` | `c073345` | Arnés de idioma con F7.4.9, sobre la candidata servida: 10 correctas y detenido en el bucle de estados, por la tercera expectativa de la base (informe, H.8); limpieza correcta e instantánea sin cambios (13:26) |
| `state-before-l10n.txt`, `served-localization.txt`, `state-after-l10n.txt` | `b631e37` | Arnés de idioma con F7.4.10, sobre la candidata servida: 15/15, incluida la limpieza; 13:43: instantánea sin cambios |
