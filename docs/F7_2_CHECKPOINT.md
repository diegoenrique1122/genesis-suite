# F7.2 de diciembre · Checkpoint (Analítica comercial: embudos y cohortes)

> **Numeración.** «F7.2 de diciembre» es la Analítica comercial de Coach Élite y Super Admin. La F7.2 histórica del mapa
> (Women's Performance: registros e historial) conserva su numeración; su avance está en F6.

Última actualización: 7 de diciembre de 2026 (UTC), F7.2.8 (instalación y aceptación alojada en revisión).

## Estado

**F7.2 · CERRADA EN REVISIÓN · INTEGRADA EN `develop` LOCAL · SIN PUSH NI PUBLICAR**

- **Integración local (8 dic 2026):** `develop` = `f7-2-closed` = `bbc5a6f` (fast-forward desde `43a8582`; incluye la
  aceptación visual `4654bc7` y F7.2.9, solo espacios finales de dos salidas de evidencia). Sin push.

- **Aceptación visual:** Diego dio su visto bueno el 7 de diciembre de 2026 sobre el cierre alojado documentado en `fed2c3d`.
- **Candidata:** commit `706898b`, árbol `src/` `77a37d8`, migración `20261207010000` (sha256 `00aaadcd…2c52`).
- **Revisión** (`tmavvpogmyhecocmhrtz`), con la aprobación de Diego del 7 dic 2026, limitada a Supabase de revisión:
  - migración instalada y registrada; historial 104 → 105; huella = estado f72 de Docker;
  - las 68 tablas previas y el cron, idénticos a la instantánea anterior a instalar; 0 cuentas QA.
- **Fuera de este lote:** sin push, PR, `develop`, `main`, Worker, publicación ni F7.3. Producción no se consultó.

Informe: `docs/CLOSING_REPORT_F7_2.md`. Contrato de medición: `docs/F7_2_METRICS_CONTRACT.md`. Evidencia saneada:
`docs/audits/f7-2-commercial-analytics/`.

| Bloque | Qué | Estado |
|---|---|---|
| — | Contrato histórico previo | Hecho (dda4594) |
| F7.2.0 | Laboratorio `genesis-f7` espejo de revisión; matriz de fuentes antes del SQL | Hecho (9000f6f) |
| F7.2.1 | Migración (7 funciones), reversión, suite SQL 51/51 y ciclo 12/12 | Hecho (f9ba1ad) |
| F7.2.2 | Rendimiento con 149 atletas antes/después; reescritura por conjuntos | Hecho (d815b33) |
| F7.2.3 | Interfaz: vista, embudo, mapa de calor, detalle, CSV; unitarias | Hecho (caff48b) |
| F7.2.4 | E2E de interfaz 75/75 y correcciones | Hecho (7f3c28a) |
| F7.2.5 | Ensayo en revisión (51/51 revertido), instalador, regresión de F7.1 | Hecho (570413a) |
| F7.2.6 | Fragmento compartido sin el módulo de la analítica | Hecho (706898b) |
| F7.2.7 | Informe, checkpoint, mapa y evidencia | Hecho (3c4760e) |
| F7.2.8 | Instalación persistente en revisión y aceptación alojada | Hecho (informe, sección E.9) |

## Base y entornos (verificado el 7 dic 2026)

| | |
|---|---|
| `develop` = `f7-1-closed` | `43a8582` |
| Rama | `feat/fase-7-2-analytics` desde `43a8582`, sin upstream |
| Copia | `C:\Users\diego\genesis-f7-2`; CLI enlazado a `tmavvpogmyhecocmhrtz`; sin `.env*`; `supabase/.temp` y `.lab/` ignorados |
| Laboratorio | Docker `genesis-f7` (API 54541, BD 54542), espejo de solo esquema de revisión con F7.2 aplicada; catálogo de zonas cargado |
| Revisión | `tmavvpogmyhecocmhrtz` con F7.2 instalada: huella f72, historial 105 (última `20261207010000`), 0 cuentas QA |
| Otras copias y stashes | Sin tocar; 2 stashes conservados |

## Cómo retomar

1. **Repetir la validación.** Siempre en serie, desde `C:\Users\diego\genesis-f7-2` y con `GENESIS_LAB=genesis-f7`. Docker:
   - `node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f7` → suite SQL;
   - `node scripts/lab/f7-migration-cycle.mjs` → ciclo; termina con F7.2 aplicada;
   - `node scripts/lab/f7-analytics-bench.mjs` → rendimiento;
   - `node tools/review/f72-analytics-browser.mjs` → E2E de F7.2;
   - `node tools/review/f71-command-center-browser.mjs` → regresión de F7.1.
2. **Comprobar revisión** (solo lectura o transacciones revertidas; F7.2 ya instalada, no se reaplica):
   - `node scripts/lab/f7-staging-install.mjs status`, que debe dar «f72» e historial 105;
   - `node scripts/lab/f7-staging-install.mjs snapshot compare`, que compara con la instantánea anterior a instalar
     (`.lab/f72/snapshot-before.json`, local e ignorada). Solo vale mientras nadie más escriba en revisión;
   - `node scripts/lab/f0-sql.mjs --target staging --suite-dir supabase/tests/f7` → suite SQL sobre la instalación;
   - `node tools/review/f72-analytics-browser.mjs --target review` → E2E de F7.2 con datos QA propios y limpieza.
3. **Reversión:** informe, secciones G y H (`revert --execute` retira también la fila del historial).
4. **Fuera del lote:** integrar en `develop`, push, Worker, publicación y F7.3 se deciden por separado.

## Contrato (resumen)

- **RPC de solo lectura** `public.genesis_commercial_analytics(p_action, p_payload)` con las acciones FUNNEL, COHORT y DETAIL.
  - En cada llamada se valida la identidad, el rol, la cuenta activa, el plan y la asignación.
  - Agregados sin identificadores. Detalle paginado de 25 en 25, con campos mínimos.
- **Cuatro dimensiones** (actividad, vigencia, continuidad y datos no disponibles) con denominadores. Los conteos que se solapan no se suman. Cada celda tiene un estado con texto.
- **Embudos:**
  - coach: alta → programa → plan verificable → S4 → S8 → S10. La encuesta, la renovación y las invitaciones son indicadores;
  - Super Admin: registro → licencia → primer atleta → tracción 5+. Tracción 15 y plan Élite son indicadores;
  - periodos de 30, 90 o 180 días o «Todo». La comparación es equivalente y se oculta con el motivo.
- **Cohortes:**
  - coach: S0–S12 por mes del programa de origen;
  - Super Admin: M0–M6 por mes de registro, con «Plan actual»;
  - la mejor cohorte requiere al menos 5 unidades medidas y una cobertura del 80 %.
- **Interfaz** `?view=analytics`, perezosa:
  - 0 llamadas desde «Hoy», el tablero, el roster y la ficha;
  - filtros en la URL; Ctrl+K;
  - gráfico y mapa de calor nativos con texto;
  - CSV de agregados con protección contra fórmulas;
  - ES/EN, AA en ambos temas y movimiento reducido.

## Resultados (detalle en el informe)

| Prueba | Resultado |
|---|---|
| `npm run verify` / `git diff --check` | Correcto (unitarias 230/230) / limpio |
| Suite SQL F7 | Docker 51/51; revisión 51/51 antes de instalar y 51/51 sobre la instalación (revertidas) |
| Ciclo de migración (Docker) | 12/12 (huella base exacta al revertir) |
| Rendimiento (Docker, 149 atletas) | 6/6. Analítica en serie: media ≤ 82,6 ms, máximo 98,3 ms. C8: 0 cancelaciones. «Hoy» sin degradación |
| E2E de interfaz F7.2 | Docker 78/78; revisión 78/78 (con RL.1–RL.3, «Hoy» con 0 llamadas y limpieza QA) |
| Regresión de F7.1 | Docker 138/139 (AL.X: función Edge no servida en el espejo). Revisión: 138/139 (CE3.D) y luego 139/139. CE3.D: causa acreditada (lectura prematura del arnés) y corregida en el arnés el 8 dic (informe de F7.1, sección J; rama `fix/f7-1-ce3d-aplazar`, sin integrar) |
| Regresiones SQL (Docker) | F0 117, F1 30, F2 107, F3 74, F4 92, D13 12, EVAL 125, F6 60/60 con push. F5 93/119 y la evidencia de comidas de F6 fallan igual sin F7.2 (semillas del espejo) |
| Regresiones SQL (revisión, con F7.2 instalada) | F5 119/119, F6 93/93, F0 117, F1 30, F2 107, F3 74, F4 92, D13 12, EVAL 125 |
| Instalación (revisión) | Ensayo correcto; `apply --execute` y `register --execute` correctos; historial 104 → 105; datos idénticos a la instantánea previa |
| Tamaño | Total +1,92 %; JS inicial +530 B (+0,07 %); panel 48,5 KB en un fragmento perezoso |

## Contrato previo (dda4594), conservado

Esta sección conserva el contrato propuesto antes de implementar. La matriz de fuentes (`docs/F7_2_METRICS_CONTRACT.md`) lo
concretó y el informe documenta cómo quedó.

**Cobertura histórica pendiente.**
- `athlete_programs` registra inicio, fin y estado del programa, y la renovación puede cerrar un programa e insertar otro.
- El estado de una fila y su última actualización no bastan para reconstruir sus pausas y reactivaciones.
- Las operaciones administrativas actuales también actualizan perfiles y licencias.
- Falta identificar una fuente con cobertura verificable para la trayectoria mensual de cada licencia.

El dato faltante afecta a la retención real, a las conversiones por etapa y al detalle de quién salió de una cohorte. Una fecha
prevista de fin acredita una ventana contratada; la permanencia efectiva requiere evidencia durante la ventana evaluada.

**Contrato propuesto:**
- Anclar cada embudo a una población definida al entrar, con hitos fechados y una ventana de observación equivalente para el periodo de comparación. «Todo» se muestra sin comparación cuando no hay ventana anterior equivalente.
- Distinguir invitación registrada y alta completada. Para la cartera histórica, fijar la atribución al coach en la fecha del hecho y comprobar de nuevo la asignación vigente antes de devolver cualquier detalle identificable.
- Separar el hito S10 y la renovación confirmada. Una renovación requiere evidencia del programa anterior y del nuevo, más una regla explícita sobre las interrupciones.
- En cohortes:
  - devolver la cantidad elegible, la cantidad observada y el resultado por celda;
  - diferenciar ventana futura, evidencia insuficiente, ausencia de casos y cero medido;
  - con evidencia parcial, mostrar la cobertura antes de calcular o comparar una tasa;
  - la mejor cohorte requiere un horizonte común y una cobertura suficiente.
- Usar los estados actuales para indicadores operativos actuales. Para el pasado, usar hechos verificables y marcar lo demás como «sin evidencia histórica». Medir la permanencia completa hacia adelante requiere registrar transiciones fechadas con un contrato aparte.
- Mantener las RPC de analítica fuera de «Hoy».
  - Probar la autorización del agregado y del detalle por separado.
  - Paginar el detalle y exportar cifras agregadas por defecto.
  - Comparar alcance, latencia y memoria con la misma base y la misma carga.
