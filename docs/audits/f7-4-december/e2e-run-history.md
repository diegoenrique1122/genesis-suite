# F7.4 · Historial de corridas

Horas de inicio en UTC del 9 de diciembre de 2026 (campo `at` de cada informe). Los informes completos están fuera de Git
(`.lab/f74/`, `.lab/f7/`). Aquí van, saneados y compactos, los de aceptación: carpetas `a-custom-badges/` y
`b-selection-questionnaire/`, y regresiones en `lab/`. Índice en el `README.md`.

- **Columna «Commit».** Es el `HEAD` de la corrida. «+ cambios» indica que la app (`src/`) tenía cambios sin commit: los
  del commit siguiente, antes de hacerlo.
- **Arnés sin commit.** La marca de cambios no cubre `tools/`. Las corridas que precedieron a un commit de arnés llevaban ya
  ese ajuste del arnés.
- **Candidata.** `src/` no cambia entre `a9075f8` (F7.4.5) y F7.4.12 (`b4400af`), que corrige el diálogo «Otorgar
  insignia» (informe, H.9). F7.4.6–F7.4.11 solo tocan `scripts/lab/`, `tools/review/` y `docs/`.

## A · Insignias personalizadas

### Servidor (Docker `genesis-f7`)

| Hora | Prueba | Commit | Resultado | Nota |
|---|---|---|---|---|
| antes de 05:44 | Suite SQL `supabase/tests/f7/20_custom_badges.sql` | contenido de `8e31b2b` (antes del commit) | **82/82** | Ambos lados de cada permiso, política B, reasignación, bajada de plan, archivado y Fénix sin cambios |
| 05:39 | Ciclo de migración `scripts/lab/f74-migration-cycle.mjs` | contenido de `8e31b2b` (antes del commit) | **19/19** | Sin entregas, huella exacta de la base; con entregas, archivo privado idéntico y recuperación exacta |
| antes de 05:44 | Concurrencia real `scripts/lab/f74-concurrency.mjs` | contenido de `8e31b2b` (antes del commit) | **16/16** | 10 rondas: tope de 24, regla diaria, doble clic, revisión y «vista» |
| 12:28 | Suite SQL de F7 (incluye la de F7.4) | `d95272f` | 132/133 | CA.38 de F7.2: *base*, depende del calendario (C.1) |
| 12:43 | Concurrencia real, repetida en la batería | `d95272f` | **16/16** | `a-custom-badges/lab/concurrency.*` |
| 12:57 | Ciclo de migración, repetido en la batería | `e145cac` | **19/19** | `a-custom-badges/lab/migration-cycle.*`. La migración y su reversión no cambian desde `8e31b2b` |

### E2E en el navegador (`tools/review/f74-badges-browser.mjs`)

| Hora | Entorno | Commit | Resultado | Fallos | Causa | Corrección |
|---|---|---|---|---|---|---|
| 12:11 | Docker | `b3c036d` | 99/106 | N.manager, G.manager, B.editor, B.award-form, B.profile-award, G.detail, A.create | N: un `<details>` sin etiqueta contaba como grupo sin nombre, aunque su `<summary>` lo nombra y el rol `group` no exige nombre. G.manager: botones de texto de F7.2 de 40 px. B.*: borde de los campos a 1,25:1 en oscuro. G.detail: enlace de Instagram de 19 px de alto. A.create: el arnés esperaba solo la escritura y la relectura del gestor también se contaba | App (F7.4.5): borde de los campos con el texto atenuado, botones de 44 px dentro de `.genesis-cb` y enlace de 44 px. Arnés: exención del `<details>` con resumen y A.create cuenta solo escrituras |
| 12:18 | Docker | `b3c036d` + cambios | **107/107** | — | | Commit `a9075f8` |
| 12:28 | Docker | `d95272f` | **107/107** | — | Paso de la batería, corrida `e72347` (`a-custom-badges/lab/badges-e2e-e72347.*`) | |
| 13:32 | Docker | `c073345` | **108/108** | — | Arnés de F7.4.7 (modo revisión y K0) en el laboratorio, corrida `97b430` (`a-custom-badges/lab/badges-e2e.*`) | |
| 14:30 | Revisión, F7.4 instalada | `fb918ed` | 3/4 | X | Corrida `0c3ce9`, segunda combinación (oscuro/EN). La insignia recién creada no aparecía en «Otorgar» abierto desde el gestor: el diálogo fijaba al abrirse la lista del gestor, y la relectura del gestor terminó después. Defecto de la app (informe, H.9). CLEAN y PROD correctas | App: F7.4.12. Arnés: A.fresh |
| 15:29 | Docker | app de `fb918ed`, arnés con A.fresh | 3/4 | X | Reproducción con la relectura del gestor retrasada 1,5 s: la nueva no aparece (primera combinación). Corrida `66bb9f` (`a-custom-badges/lab/badges-e2e-repro-66bb9f.*`) | — |
| 15:31 | Docker | `fb918ed` + cambios | **109/109** | — | Con la corrección y A.fresh, corrida `6fb606` (`a-custom-badges/lab/badges-e2e-6fb606.*`) | Commit `b4400af` |
| 15:36 | Revisión, F7.4 instalada | `b4400af` | **109/109** | — | Repetición, corrida `062973` (`a-custom-badges/review/phase-a/badges-e2e-062973.*`) | |

### Escala con 149 atletas frente a `bbea90c` (`tools/review/f74-scale.mjs`)

| Hora | Commit | Resultado | Fallos | Causa | Corrección |
|---|---|---|---|---|---|
| 12:23 | `b3c036d` + cambios | 9/10 | X | `vite preview` no arrancó la segunda vista previa: «Found another Vite preview process for this project … Pass --bypass-lock» | Arnés: `--bypass-lock` en las dos vistas previas |
| 12:24 | `b3c036d` + cambios | **30/30** | — | Commit `a9075f8` | |
| 12:55 | `e145cac` | **30/30** | — | Paso de la batería; coincidió con el inicio de la fase B en revisión (navegador en la misma máquina). `a-custom-badges/lab/scale-2cfab4.*` | |
| 13:36 | `c073345` | **30/30** | — | Repetida sin otra corrida en marcha (`scale-cdf3e3.*`). Tiempos unas tres veces mayores con la misma app (informe, D.1) | |
| 13:45 | `b631e37` | **30/30** | — | Igual (`scale.*`, corrida `28295d`). A las 13:48 el portátil funcionaba con batería, al 15 % | |

## B · Cuestionario de selección

### Paridad base ↔ candidata (`tools/review/f74-questionnaire-parity.mjs`)

| Hora | Commit | Resultado | Fallos | Causa | Corrección |
|---|---|---|---|---|---|
| 06:43 | `ccebb29` + cambios | 18/19 | C.S3.cards | Arnés: la atleta del caso S3 no tenía objetivo en el perfil y la comprobación suponía «Recomposición» como objetivo vigente | Arnés: objetivo `MUSCLE_GAIN` en la preparación y solo esa tarjeta deshabilitada |
| 06:44 | `ccebb29` + cambios | 37/40 | P.S2.prop, P.S3.prop, P.S3.actprop | Arnés: la normalización no cubría las horas del servidor dentro de la propuesta (`answeredAt` con microsegundos y la hora en el texto de `plan_note`). Lo guardado y el estado final eran idénticos en los dos lados | Arnés: esas horas se normalizan |
| 06:49 | `ccebb29` + cambios | **40/40** | — | | |
| 07:09 | `ccebb29` + cambios | **48/48** | — | Con S6 (auxiliar común de los arneses de regresión) | Commit `5d2bce2` |
| 12:34 | `d95272f` | **48/48** | — | Paso de la batería (`b-selection-questionnaire/lab/parity.*`) | |

### Accesibilidad (`tools/review/f74-questionnaire-browser.mjs`)

| Hora | Commit | Resultado | Fallos | Causa | Corrección |
|---|---|---|---|---|---|
| 11:52 | `5d2bce2` | 72/91 | B.*, F.*, M.* de seis superficies y W.boundary | Primera corrida. B: borde de los campos de texto a 1,25:1 en oscuro (real) y bordes de opciones sin elegir (informativos: su texto las identifica). F: el anillo se leía en mitad de la transición de 0,01 ms que deja «reducir movimiento». M: animaciones de 0,01 ms contadas como movimiento. W.boundary: una acción de la función Edge que no se simula (`EVALUATE_BADGES`) se contaba como simulada | Arnés: dos fotogramas antes de medir el foco, `color-mix` normalizado, bordes de opciones solo informativos, umbral de 1 ms y acciones no simuladas rotuladas |
| 11:58 | `5d2bce2` | 78/89 | B.* (campos), F.* | Bordes de campos a 1,25:1; el anillo seguía leyéndose antes de pintarse | — |
| 12:01 | `5d2bce2` | 78/89 | B.* (campos), F.* | Igual | — |
| 12:02 | `5d2bce2` + cambios | **89/89** | — | | App (F7.4.4): borde de los campos con el texto atenuado; arnés: espera de dos fotogramas |
| 12:03 | `5d2bce2` + cambios | **89/89** | — | Repetición antes del commit | Commit `b3c036d` |
| 12:31 | `d95272f` | **89/89** | — | Paso de la batería (`b-selection-questionnaire/lab/a11y.*`) | |

## Revisión (`tmavvpogmyhecocmhrtz`)

| Hora | Prueba | Commit | Resultado | Nota |
|---|---|---|---|---|
| 12:28 | Estado y instantánea antes de F7.4 | `d95272f` | base, historial 105 | `a-custom-badges/review/state-before.txt` |
| 12:29 | Ensayo `rehearse`, `apply` sin `--execute` y guardas | `d95272f` | Correcto | Aplicar → registrar → revertir en una transacción revertida; el ensayo de `apply` llega a la huella f74; `register` y `revert` se niegan en base |
| 12:30–12:34 | Suites SQL F0–F7 con F7.4 antepuesta (transacción revertida) | `d95272f` | **901/902** | CA.38: *base* (informe, H.2). Sin F7.4, la suite de F7.2 da 50/51 a las 12:30 |
| 12:35 | Estado tras el ensayo | `d95272f` | base, historial 105 | Instantánea sin cambios |
| 12:54 | Fase B: estado e instantánea «review-b» | `e145cac` | base, historial 105, 19 cuentas QA previas | `b-selection-questionnaire/review/state-before.txt` |
| 12:55 | F1 alojada | `e145cac` | 19/19 y error fatal en D | La sección D aún usaba los controles antiguos (informe, H.6). Corrección: F7.4.8 `a9e5ff9` |
| 12:57 | F2 alojada | `e145cac` | **41/41** | |
| 13:01 | Alta alojada | `e145cac` | **27/27** | |
| 13:02 | Continuidad de la evaluación | `a9e5ff9` | **66/66** | |
| 13:06 | Candidata servida y 4 arneses | `a9e5ff9` | Encuesta nutricional correcta, estadísticas y avisos **18/18**, huecos de aceptación **38/38**; idioma detenido | Idioma: «Distribución del estímulo», retirada en F5.3 (informe, H.8). Corrección: F7.4.9 `c073345` |
| 13:11 | Fase B: estado final | `a9e5ff9` | base, historial 105; instantánea sin cambios | `b-selection-questionnaire/review/state-after.txt` |
| 13:17 | F1 alojada, repetida | `c073345` | **32/32** | Instantánea sin cambios a las 13:22 |
| 13:24 | Candidata servida y arnés de idioma | `c073345` | 10 correctas y detenido | Bucle de estados con «Nuevo», que EVAL.2 retiró (informe, H.8). Corrección: F7.4.10 `b631e37`. Instantánea sin cambios a las 13:26 |
| 13:42 | Candidata servida y arnés de idioma | `b631e37` | **15/15** | Instantánea sin cambios a las 13:43 |
| 14:22 | Lote G aprobado por Diego: `status`, comparación con «review-b» y `snapshot save` | `fb918ed` | base, historial 105; sin cambios | `a-custom-badges/review/install/01-status.txt` y `02-snapshot-save.txt` |
| 14:23 | `rehearse`, `apply --execute` y `register --execute` | `fb918ed` | Correcto; huella f74; historial 106 | `install/03-rehearse.txt`, `04-apply-execute.txt` y `05-register-execute.txt` |
| 14:23–14:24 | `status` y `snapshot compare` | `fb918ed` | f74, historial 106 | 68 tablas previas sin cambios; solo las 2 nuevas, vacías; cron igual (`install/06-07-status-compare.txt`) |
| 14:25 | Permisos (un SELECT de solo lectura) | `fb918ed` | 46/48 → **48/48** | El primer intento falló por un error del script al reconocer la RPC (informe, H.11) |
| 14:26 | Fase A: estado e instantánea «review-a» | `fb918ed` | f74, historial 106, 19 cuentas QA previas | `a-custom-badges/review/phase-a/state-before.txt` |
| 14:27–14:30 | Suites SQL F0–F7 sin antepuesta | `fb918ed` | **901/902** | CA.38: *base* (informe, H.2) |
| 14:30 | E2E de insignias | `fb918ed` | 3/4 | Defecto de la app (arriba, y en el informe, H.9) |
| 14:33 | E2E de F7.3 | `fb918ed` | **135/135** | |
| 14:37 | E2E de F7.2b | `fb918ed` | 101/102 | I.CL2: medición tomada con «Save Instagram» aún cambiando de estado (informe, H.10) |
| 14:41–14:47 | E2E de F7.1, F7.2 y F6 | `fb918ed` | **150/150**, **78/78** y **167/167** | |
| 14:50–15:09 | F5, F4, F3, F2 y F1 alojadas, alta y continuidad | `fb918ed` | **40/40**, **23/23**, **24/24**, **41/41**, **32/32**, **27/27** y **66/66** | |
| 15:13 | Candidata servida y 9 arneses | `fb918ed` | Todos correctos | Informe, C.2 |
| 15:23 | Fase A: estado final | `fb918ed` | f74, historial 106; instantánea sin cambios | 19 cuentas QA, las mismas (`phase-a/state-after.txt`) |
| 15:36 | Repeticiones: estado | `b4400af` | Sin cambios frente a «review-a» | `phase-a/state-before-repeat.txt` |
| 15:41 | E2E de F7.2b, repetido | `b4400af` | **102/102** | `phase-a/f72b-review-repeat.*` |
| 15:45 | Tamaño y estado final | `b4400af` | Informe, D.2; sin cambios frente a «review-a» | `phase-a/state-after-repeat.txt` |
| 15:46 | Auxiliar de la revisión visual: preparar, estado y limpiar | `b4400af` | V.1–V.3 correctas; limpieza correcta | Sin cambios frente a «review-a» a las 15:48 (`review/visual-accounts-rehearsal-1.txt`) |
| 15:49 | Auxiliar de la revisión visual: preparar, ejercicio de datos y limpiar | `b4400af` | V.1–V.3 correctas; limpieza correcta | Sin cambios frente a «review-a» a las 15:51 (`review/visual-accounts-rehearsal-2.txt`) |
| 16:23 | Revisión visual de Diego: preparar (corrida `f74v99e6e4`) | `a4ea8ef` | 11 cuentas QA; V.1–V.3 correctas | `review/visual-review-acceptance.txt` |
| 16:24–16:31 | Candidata servida en `127.0.0.1:5297` contra revisión | `a4ea8ef` | Árbol limpio, destino revisión, sin el ref de producción, compuertas apagadas | **Visto bueno visual de Diego** (informe, M.1) |
| 16:32 | Limpieza de la revisión visual y estado | `a4ea8ef` | Limpieza correcta; f74, historial 106 | Sin objetos en Storage; sin cambios frente a «review-a»; 0 cuentas `f0-*`; 19 QA previas |
