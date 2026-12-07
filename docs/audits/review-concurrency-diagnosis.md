# Diagnóstico de concurrencia de «Hoy» en revisión (D13 L.3)

7 de diciembre de 2026 (UTC). Rama local `diag/review-concurrency-hoy` desde `f46e613`; sin push.
Alcance: solo diagnóstico. Sin cambios de servidor, de interfaz, de datos de revisión ni de producción.

## Resumen

- **Qué pasó.** El 6 dic, D13 L.3 envió 10 rondas de 8 lecturas simultáneas de «Hoy» (`genesis_coach_triage READ`) desde un mismo coach. Revisión canceló 22 de 80 en la corrida `f71` y 9 de 80 en la `f71b`, por `statement_timeout` de 8 s (57014). Los resultados originales se conservan sin cambios.
- **Demostrado:**
  - Durante las dos ráfagas, la única carga del proyecto era el propio arnés.
  - Aun así, la instancia entera se detuvo: la tarea pg_cron, ajena a «Hoy», arrancó 5,6 s tarde en una ráfaga y falló por `job startup timeout` en la otra.
  - El mismo escenario en Docker no cancela nada: 0 de 480 lecturas en 6 corridas.
  - No son bloqueos ni E/S de datos. Tampoco Realtime, un plan nuevo, F6 ni F7.1.
- **Causa más probable, sin serie temporal que la confirme.** La instancia de revisión se queda sin memoria:
  - tiene 406 MiB de RAM, con `shared_buffers` en 280 MiB;
  - tiene 480 MiB de swap en uso y sigue paginando incluso en reposo;
  - cada conexión que ejecuta «Hoy» retiene unos 17 MB de memoria privada, y su RSS máximo sube unos 29 MB (incluidas páginas compartidas);
  - 8 conexiones a la vez piden de 160 a 200 MB más, que solo pueden salir del swap.
- **Por qué el 4 dic pasó.** F5 subió la memoria por conexión un ~46 % respecto del código del 4 dic: de 11,8 a 17,2 MB. El estado de memoria de la instancia aquel día no se conoce.
- **F7.1 no influye.** No toca el servidor, y la interfaz nunca tiene más de una lectura de «Hoy» en vuelo, ni en la base ni en la candidata. D13 L.3 no usa la interfaz.
- **Producción: no verificada.** Ejecuta el mismo código de «Hoy» de F5, pero no se conocen el tamaño ni el estado de memoria de su instancia.
- **Acción mínima antes de publicar.** Comprobar, en solo lectura, el tamaño de la instancia de producción y su memoria y swap. Ver la sección 8.

## 1. Resultados originales (conservados)

Archivos sin modificar: `docs/audits/f7-1-command-center/review/regressions/d13.txt` y `d13-2.txt`. Referencia del 4 dic, después de D13: `docs/audits/post-cloudflare-closure-2026-12-04/d13-review-despues.txt`.

| HTTP, ms | 4 dic (después de D13) | 6 dic `f71` (22:48 UTC) | 6 dic `f71b` (23:07 UTC) |
|---|---|---|---|
| Red, RPC trivial: mediana | 70,3 | 73,9 | 75,1 |
| L.1, 100 lecturas en serie: mediana · p95 · máx. | 100 · 119,4 · 236,6 | 99,7 · 171,4 · 595,3 | 108,5 · 252,1 · 1 625,9 |
| L.3, 10 × 8 en paralelo: mediana · p95 · máx. | 207,8 · 603,7 · 613,6 | **6 296,5 · 21 602,6 · 24 036,7** | **3 265,3 · 14 033,9 · 20 782,4** |
| L.3: cancelaciones 57014 | 0 / 80 | **22 / 80** | **9 / 80** |
| L.4, recordatorios: mediana · p99 | 76 · 157 | 78,8 · 2 451,5 | 83 · 875,5 |
| L.4, Disciplina: mediana · p99 | 76,4 · 172,7 | 80,2 · 596,5 | 79,9 · 707,4 |
| Servidor (pg_stat_statements): media de «Hoy» | 44,1 | 652,2 | 753,8 |

**Corrección al informe de F7.1.** El informe de F7.1 dice que todo el servidor de revisión estaba «~5× más lento» que el 4 dic. Esa cifra viene de las medias del servidor, que las colas inflan. Las medianas HTTP en serie son las mismas que el 4 dic: lo que empeoró son las colas de la ráfaga y de lo que viene justo después (L.4 se ejecuta tras L.3). El informe de F7.1 se conserva tal cual; la corrección queda aquí.

## 2. Revisión: evidencia de solo lectura

Recogida el 7 dic entre las 04:30 y las 04:51 UTC con:
- registros existentes (`postgres_logs`, `edge_logs`);
- `cron.job_run_details`, `pg_stat_statements`, `pg_stat_user_tables`, `pg_settings`, `pg_stat_database` y el catálogo;
- dos lecturas GET del endpoint de métricas de la instancia.

No hubo ninguna escritura, carga nueva ni corrida de D13. Los datos están en `review-concurrency/review/review-readonly-evidence.json`, sin IP, identificadores de usuario ni correos.

### 2.1 Cronología (6 dic, UTC)

| Hora | Hecho |
|---|---|
| 22:23:50–22:53:50 | Realtime decodifica el WAL (walsender activo), por las E2E previas |
| 22:48:22 | Empieza D13 `f71`. L.1 y L.2: 180 lecturas en 22:48:30–22:49:00 con origen p50 58 ms, p95 113 y máx. 556 |
| 22:49:01–03 | PostgREST abre 4 conexiones nuevas al llegar la ráfaga |
| 22:49:12–22:50:43 | **22 cancelaciones** en 8 backends distintos. En el borde, tiempo de origen de hasta 24 s |
| 22:50:05,6 | La tarea pg_cron del minuto 22:50 arranca 5,6 s tarde y tarda 711 ms (normal: 3–43 ms) |
| 23:07:43 | Termina el walsender de Realtime. No vuelve hasta las 23:12:11 |
| 23:07:45 | Empieza D13 `f71b` |
| 23:08:23 | PostgREST abre 2 conexiones nuevas |
| 23:08:32–23:09:20 | **9 cancelaciones** en 6 backends |
| 23:09:00 | La tarea pg_cron **falla por `job startup timeout`** a los 10,1 s |

### 2.2 Dónde vencieron los 8 s

Las 31 cancelaciones son de la RPC de «Hoy» vía PostgREST 14.18, con el usuario `authenticator`. El marco es el primer elemento del contexto de cada cancelación:

| Marco | Cancelaciones |
|---|---|
| `genesis_triage_cards`: arranque 3 · sentencia 4 | 7 |
| `genesis_training_insight_rows` (F5): arranque 3 · sentencia 3 | 6 |
| `genesis_triage_coverage_days` («with days as») | 5 |
| Consulta principal de READ («with c as») | 3 |
| `genesis_triage_inactivity` | 3 |
| `genesis_triage_zones`: arranque | 2 |
| `genesis_time_zone_valid`: arranque 1 · sentencia 1 | 2 |
| `genesis_triage_latest_program`: arranque 1 · sentencia 1 | 2 |
| `genesis_triage_coverage_trend`: arranque | 1 |

- 11 de las 31 vencen «during startup», es decir, mientras se prepara una función SQL. Entre ellas están funciones triviales como `genesis_time_zone_valid`, que cuesta unos 0,07 ms por llamada.
- No hay un paso caro donde se acumule el tiempo: el proceso avanza lento en cualquier punto. Es el patrón de una parada de toda la máquina, no de un mal plan.

### 2.3 Tiempo fuera de la sentencia

En el borde, el tiempo de origen llega a 22–24 s, aunque cada sentencia se cancela a los 8 s. El resto se pasa fuera de la sentencia:
- esperando una conexión libre del grupo de PostgREST, ocupado por sentencias detenidas;
- o abriendo una conexión nueva, que también se detiene (la tarea pg_cron no pudo ni arrancar).

Ventanas de 30 s, «Hoy» en el borde:

| Ventana | Peticiones | 500 | Origen p50 · p95 · máx. (ms) |
|---|---|---|---|
| 22:48:30 (en serie) | 180 | 0 | 58 · 113 · 556 |
| 22:49:00 | 67 | 3 | 953 · 21 308 · 22 080 |
| 22:49:30 | 8 | 4 | 13 907 · 13 915 · 13 915 |
| 22:50:00 | 16 | 15 | 18 830 · 23 994 · 23 994 |
| 23:08:00 (serie y comienzo de la ráfaga) | 211 | 4 | 61 · 771 · 10 792 |
| 23:08:30 | 40 | 5 | 3 520 · 20 424 · 20 736 |
| 23:09:00 | 16 | 0 | 4 282 · 9 007 · 9 007 |

### 2.4 Qué se descarta en revisión

| Hipótesis | Evidencia | Veredicto |
|---|---|---|
| **Carga ajena** | En los minutos 22:49 y 23:08 el borde solo ve «Hoy» (75 y 251 peticiones). No hay Auth, Storage, Realtime ni otras REST | Descartada |
| **Bloqueos** | `log_lock_waits=on` con `deadlock_timeout` de 1 s: ningún aviso de espera entre 22:00 y 23:20 · 0 interbloqueos. READ es una lectura pura: funciones SQL `stable` sin escrituras ni `for update` | Descartada |
| **E/S de datos** | Lectura HTTP de «Hoy» (1 805 llamadas desde el 2 dic): `shared_blks_read` 0 y `temp_blks_written` 0; ~339 bloques de caché por llamada. La base entera, desde el 13 nov: 1 926 bloques leídos de disco frente a 378 M en caché | Descartada |
| **Plan malo o regresión del código** | La serie va igual que el 4 dic (mediana ~100 ms). Huella de las 27 funciones de «Hoy» `1d3bee1d…`, idéntica en revisión, Docker F5 y Docker F6. Docker con el mismo escenario: 0 cancelaciones (sección 3) | Descartada |
| **Realtime** (sospechoso de F5.7) | Activo durante la ráfaga de `f71` (22 cancelaciones) e inactivo durante la de `f71b` (9 cancelaciones). Puede agravar, porque `logical_decoding_work_mem` es de 64 MB, pero no hace falta para el fallo | No necesaria |
| **Autovacuum o checkpoints** | Las 26 tablas que lee «Hoy» tienen 0–1 196 filas y 56 kB–18 MB. Los autovacuum y autoanalyze de 22:47–23:10 son consecuencia de las escrituras del propio arnés. Checkpoints de 236–457 búferes (0,8–1,6 %), por tiempo, como en el resto de la tarde | Improbable |
| **Estrangulamiento de CPU** | `steal` acumulado: 48 s en 17 días | Improbable |
| **F6 o F7.1** | F6 no cambia ninguna función de «Hoy» (huella idéntica). F7.1 no toca el servidor y D13 no usa la interfaz | Descartadas |

### 2.5 Memoria de la instancia

Endpoint de métricas, leído dos veces en reposo (04:36:49 y 04:50:25 UTC del 7 dic). Los contadores se acumulan desde el arranque del 20 nov.

| | Valor |
|---|---|
| CPU · RAM | 2 vCPU · **406,5 MiB** (`MemTotal`) |
| `shared_buffers` | **280 MiB** (69 % de la RAM) |
| Swap en uso | **480 MiB** de 1 024 |
| Memoria disponible | 178,5 → 159,8 MiB |
| Memoria comprometida (`Committed_AS`) | 1 299 MiB, 3,2 veces la RAM |
| Desde el arranque: tiempo de CPU | `iowait` 35 915 s frente a `user+system` 40 994 s · `steal` 48 s |
| Desde el arranque: paginación | 35,6 M páginas leídas del swap y 24,9 M escritas en él (~136 y ~95 GiB si la página es de 4 KiB) · 94 M fallos mayores |
| **Reposo, 815 s sin tráfico salvo la tarea pg_cron** | +26 710 páginas leídas del swap (~104 MiB) · +19 963 escritas · **+56 536 fallos mayores (69 por segundo)** · `iowait` 24 s frente a `user+system` 23 s · PSI: memoria detenida 2,56 s y E/S detenida 12,7 s |

La instancia pagina continuamente incluso en reposo. Las lecturas de datos van a la caché, así que la E/S que espera es la del swap.

## 3. Docker: el mismo escenario a concurrencia 1 y 8

`scripts/lab/hoy-concurrency.mjs` reproduce D13 L.1–L.4 con los mismos datos, rol, RPC y medida:
- 2 coaches Élite y 3 atletas Élite;
- un plan semanal aprobado y seleccionado por la ruta real del coach;
- un JWT real de GoTrue y `genesis_coach_triage READ` por PostgREST;
- la secuencia red → L.1 (concurrencia 1, 100 lecturas) → L.2 → L.3 (concurrencia 8, 10 × 8) → C.1 (80 en serie justo después) → L.4.

Durante cada fase muestrea cada ~50 ms los backends de PostgREST activos, sus esperas y la memoria privada (RssAnon) de los procesos de Postgres. Al final mide una sesión SQL nueva y saca los planes anidados. Cada corrida limpia lo suyo, con 0 residuos comprobados en todas.

**Entorno.** El mismo en todas las corridas:
- 12 CPU y 7,6 GiB de RAM (máquina virtual de Docker);
- PG 17.6, con `shared_buffers` 128 MB y `jit=on`;
- PostgREST v16.1;
- `statement_timeout` de 8 s para `authenticated` y `authenticator`, como en revisión.

Laboratorios usados:

| Laboratorio | Estado |
|---|---|
| `genesis-f5` | F5 tras F5.7 |
| `genesis-f6` | F6 |
| `genesis-f4` | F4 + D13, el estado de revisión del 4 dic |

Los tres estaban sin uso y sin cuentas QA.

### 3.1 Tiempos y cancelaciones

Pool frío: PostgREST abre 7 conexiones al llegar la ráfaga (en revisión abrió 4 y 2). Pool caliente: las 9 conexiones ya existen.

| Corrida · estado · pool | C=1 (L.1): mediana · p95 · máx. | C=8 (L.3): mediana · p95 · p99 · máx. | Servidor, media C=1 / C=8 | 57014 | Esperas con C=8 |
|---|---|---|---|---|---|
| `f4-ref` · F4 + D13 · frío | 31,1 · 42,6 · 62,6 | 71,1 · 215,5 · 288,9 · 288,9 | 16,2 / 61,3 | 0/80 | CPU 100 % |
| `f5-1` · F5 · frío | 32,6 · 46,5 · 348,1 | 79,3 · 217,1 · 242,7 · 242,7 | —¹ | 0/80 | CPU 100 % |
| `f6-1` · F6 · frío | 30,2 · 43,9 · 56,8 | 85,6 · 395,7 · 470,4 · 470,4 | 16,9 / 102,6 | 0/80 | CPU 100 % |
| `f5-2` · F5 · caliente | 30,2 · 61,5 · 95,5 | 42,6 · 51,0 · 51,8 · 51,8 | 20,1 / 29,6 | 0/80 | CPU 100 % |
| `f6-2` · F6 · caliente | 30,7 · 53,4 · 76,7 | 55,2 · 96,2 · 101,4 · 101,4 | 20,4 / 39,0 | 0/80 | CPU 98,6 % · LWLock 1,4 % |
| `f5-3` · F5 · caliente | 30,3 · 76,2 · 91,6 | 46,2 · 60,1 · 70,5 · 70,5 | 23,2 / 32,1 | 0/80 | CPU 100 % |

¹ En `f5-1`, el arnés no leía bien `pg_stat_statements`. Se corrigió antes de `f6-1`; los tiempos HTTP son válidos.

- C.1 (80 en serie justo después de L.3): mediana 25,8–30,7 ms y máximo 38,6–47,3 ms en las 6 corridas.
- L.4: medianas de 14,3–15,9 ms en recordatorios y de 14,9–16,4 ms en Disciplina.
- En total, **0 de 480** lecturas a concurrencia 8 canceladas, y ningún error.

### 3.2 F5 frente a F6

Para «Hoy», el servidor es el mismo: las 27 funciones del cierre de `genesis_coach_triage` tienen la huella `1d3bee1d…` en los dos laboratorios y en revisión. Las tres migraciones de F6 no redefinen ninguna. Las diferencias medidas entre F5 y F6 están dentro de la variación entre corridas del mismo estado. Ejemplo con el pool caliente: C=8 p95 de 51,0 y 60,1 ms en F5 frente a 96,2 ms en F6, con mediana C=1 de 30,2–30,7 ms en los dos.

### 3.3 Memoria por conexión, la variable que separa Docker de revisión

**Un solo backend, en una sesión SQL nueva y sin PostgREST:**

| Estado | RssAnon: nueva → tras la 1.ª lectura → tras 6 | Pico de RSS (VmHWM): nueva → 1.ª → 6 | Sentencias anidadas por READ |
|---|---|---|---|
| F4 + D13 (4 dic) | 3,3 → **11,8** → 15,7 MB | 20,4 → 49,4 → 51,7 MB | 83 |
| F5 tras F5.7 (`f5-3`) | 3,2 → **17,3** → 26,0 MB | 20,5 → 49,3 → 54,2 MB | 107 |
| F6 (`f6-2`) | 3,2 → **17,2** → 21,9 MB | 20,7 → 49,4 → 52,3 MB | 106 |

La memoria contabilizada por Postgres tras la lectura es de 5,0–5,6 MB, de ellos 3,2–3,6 MB de caché. El resto del RSS es memoria transitoria de preparar y ejecutar las funciones SQL anidadas. El proceso la retiene después.

**Por ráfaga, todos los procesos de Postgres del contenedor:**
- Con el pool frío (7 conexiones nuevas), la memoria privada sube **+161,8 MB** con F4, **+200,7 MB** con F5 y **+191,9 MB** con F6 sobre el reposo. El máximo por proceso es de 26,8–31,6 MB.
- Con el pool caliente, las lecturas *en serie* de L.1 ya se repartían entre las 9 conexiones y llevaron el total de 89 a 255 MB: la memoria crece con las conexiones que han servido «Hoy», no solo con la simultaneidad.

**Aplicado a revisión.** De 406 MiB de RAM, 280 MiB son de `shared_buffers`; quedan ~126 MiB para el sistema, los demás servicios y todos los backends. Ocho conexiones que ejecutan «Hoy» a la vez necesitan 160–200 MB privados más, con picos de RSS de ~29 MB por proceso (incluidas páginas compartidas). Con 480 MiB ya en swap, esa memoria solo puede salir de paginar. Cada proceso se detiene en cualquier punto hasta los 8 s, y la máquina entera se resiente: la tarea pg_cron y las conexiones nuevas. Encaja con todo lo observado en la sección 2, incluidas las colas de L.4 justo después: páginas devueltas desde el swap.

### 3.4 Planes relevantes

Lectura caliente, `auto_explain` anidado en una transacción revertida, rol `authenticated` con el JWT del coach:
- F5: 107 sentencias anidadas en 47–57 ms, con la instrumentación incluida. La consulta principal tarda 44,9–52,8 ms y el CTE `base` de `genesis_triage_cards`, 38,7–45,9 ms.
- Nodos: escaneos secuenciales de tablas diminutas, CTE, ordenaciones y bucles anidados.
- 0 bloques temporales y ningún nodo anómalo.
- Tiempo propio en 6 lecturas (F5): `genesis_triage_cards` 29 ms · `genesis_training_insight_rows` 26 ms · `genesis_triage_coverage_days` 20 ms en 18 llamadas · `genesis_coach_triage` 10 ms.
- Primera lectura de una sesión nueva: 45–79 ms. Las siguientes: 13–50 ms.

**Plan con tiempos reales en revisión: no se ejecutó.**
- Las lecturas en serie de revisión ya miden el plan (origen p50 58 ms; mínimo en `pg_stat_statements` 6,4 ms), y el fallo no está en el plan.
- Una lectura en revisión exigiría un coach con datos, y no queda ninguno de QA. Crear uno sería escribir.

## 4. Interfaz: 981e8e8 frente a f46e613 en el mismo backend

Se usó `tools/review/f71-scale-requests.mjs`, con la medida de lecturas en vuelo añadida en esta rama. Condiciones:
- Docker `genesis-f6`, el mismo laboratorio y la misma siembra para las dos variantes;
- base `981e8e8` y candidata `f46e613` (árbol `src` `57c1eba`, limpio);
- 105 y 149 atletas, 3 recorridos por variante;
- resultado **20/20** (`review-concurrency/lab/ui-inflight-981e8e8-vs-f46e613.*`).

| Por sesión (inicio de sesión → Hoy → buscar en Hoy → Mi Tribu/Seguimiento/Hoy → recarga → tablero) | Base 981e8e8 | Candidata f46e613 |
|---|---|---|
| Lecturas READ de «Hoy» | 3 | 4 |
| **Máximo de READ en vuelo a la vez** | **1** | **1** |
| Por fase (READ / en vuelo): Hoy · buscar · vistas · recarga · tablero | 1/1 · 1/1 · 1/1 · 0/0 · — | 1/1 · 1/1 · 1/1 · 1/1 · 0/0 |
| Peticiones: carga · Hoy · buscar · vistas · recarga | 16 · 2 · 1 · 2 · 13 | 17 · 2 · 1 · 2 · 16 |
| Duplicadas (recarga, Hoy, buscar, vistas, tablero) | ninguna | ninguna |

La lectura de más de la candidata es la recarga estando en «Hoy»: conserva `?view=today` y vuelve a leer la bandeja, en serie. La base vuelve a «Mi Tribu» y lee «Hoy» cuando el coach la abre. La carga añade solo la lectura de plazas (`genesis_coach_athlete_capacity`).

**Conclusión.** La interfaz nunca produce la concurrencia de D13 L.3. Ocho lecturas a la vez solo se dan si hay ocho pestañas o coaches abriendo «Hoy» al mismo tiempo.

## 5. Causa

**Demostrado:**
1. Las cancelaciones son el `statement_timeout` de 8 s sobre la lectura de «Hoy» vía PostgREST, y solo ocurren en la fase de 8 en paralelo.
2. En las dos ráfagas, la única carga del proyecto era el arnés.
3. La parada afectó a toda la instancia: la tarea pg_cron ajena arrancó 5,6 s tarde o falló al arrancar, y las sentencias se cancelaron en puntos arbitrarios, incluido el arranque de funciones triviales.
4. No son bloqueos, E/S de datos, un plan o código distinto, Realtime (no hace falta), F6 ni F7.1.
5. El mismo escenario, en una máquina sin escasez de memoria, no falla nunca: 0/480.
6. La instancia de revisión pagina en reposo y tiene en swap más memoria de la que tiene en RAM.
7. Cada conexión que sirve «Hoy» retiene unos 17 MB con F5/F6 (unos 12 MB con el código del 4 dic). Una ráfaga de 8 suma 160–200 MB.

**Causa más probable (no demostrada con una serie temporal).** Falta de memoria y paginación en la instancia de revisión (plan Free, 406 MiB) cuando 8 conexiones de PostgREST ejecutan «Hoy» a la vez. El 6 dic hubo, además, menos margen que el 4 dic:
- F5 subió la memoria por conexión de 11,8 a 17,2 MB (~+46 %);
- la instancia acumulaba swap tras un día de E2E;
- en `f71`, Realtime decodificaba el WAL, con hasta 64 MB.

## 6. Límites de la evidencia

- **No hay serie temporal de memoria ni de swap a las 22:49 ni a las 23:08.** Los contadores del endpoint son acumulados y solo se leyeron dos veces, en reposo, el 7 dic. La causa es la explicación coherente con toda la evidencia, pero no está medida en el instante del fallo.
  - Se cerraría con una sola comprobación, de solo lectura: los gráficos de memoria, swap, CPU y E/S de la base de datos en el panel de Supabase de revisión, entre las 22:45 y las 23:15 UTC del 6 dic. Esa serie no es accesible desde esta sesión sin extraer credenciales del CLI, y no se hizo.
- **No se replicó la instancia en Docker.** Limitar la memoria de un laboratorio compartido (de otras copias de trabajo) podía tumbarlo, y su configuración tampoco es la de Supabase (`shared_buffers` 128 MB, servicios en contenedores aparte). Docker prueba la ausencia de fallo sin escasez y mide la memoria por conexión, no reproduce la escasez.
- **El estado de memoria de revisión el 4 dic no se conoce.** La ventaja del 4 dic se atribuye a menos memoria por conexión, por el código de F4, y al margen de la instancia, sin poder separar los dos factores.
- **Tamaño de página supuesto en 4 KiB** para pasar páginas a MiB. Los recuentos de páginas son exactos.
- **No se conoce el tamaño del grupo de PostgREST en revisión.** Se observaron al menos 8 backends simultáneos.

## 7. Exposición en producción: no verificada

Producción (`kfcprkjhlcimdfcxputm`) no se consultó, por regla de esta sesión. Solo se puede inferir:
- **Código:** desde la publicación de F5 (F5.8) tiene el código de «Hoy» de F5, según los documentos del repositorio; la huella no está comprobada en producción. La memoria por conexión sería la de F5, unos 17 MB. F6 y F7.1 no están publicadas.
- **Instancia:** su tamaño y su estado de memoria no constan en el repositorio. El plan de publicación de F0 la sitúa en el plan gratuito («sin PITR en el plan gratuito»); si es la misma clase de instancia que revisión, el mecanismo existiría ya hoy, con independencia de F7.1.
- **Carga:** según el informe de F5 hay 14 atletas reales y pocos coaches, así que las lecturas simultáneas de «Hoy» serán raras. Aun así, la memoria crece con las conexiones del grupo que han servido «Hoy», aunque no coincidan en el tiempo (3.3).

## 8. Acción mínima antes de publicar

1. **Verificar la exposición de producción, en solo lectura.** Hay que ver el tamaño de cómputo de la instancia (configuración del proyecto) y sus gráficos de memoria y swap en el panel de Supabase de producción. Lo hace Diego o, si lo autoriza de forma expresa, una sola lectura GET del endpoint de métricas con `tools/review/review-host-metrics.mjs` adaptado. Sin este dato, la exposición sigue «no verificada».
2. **F7.1 no necesita cambios por este hallazgo.** No añade lecturas simultáneas (máximo 1 en vuelo, igual que la base) ni toca el servidor. Su publicación no cambia la exposición de producción a este mecanismo.
3. **D13 L.3 en revisión no sirve hoy como puerta.** Mientras la instancia de revisión esté en este estado de memoria, mide la instancia, no el código. Para volver a usarlo como criterio, habría que repetirlo con la instancia descargada y sin E2E ni Realtime en los 30 minutos previos, como hizo F5.7. Descargarla, por ejemplo reiniciando el proyecto, es una acción sobre revisión y requiere autorización.

**Opciones para decidir aparte**, sin evaluar aquí:
- más memoria para la instancia (tiene coste);
- reducir la memoria por conexión de «Hoy» (las 106–107 sentencias anidadas por lectura);
- limitar el grupo de conexiones de PostgREST.

El servidor de F6, la publicación de F7.1 y F7.2 se deciden por separado.

## 9. Reproducción y archivos

| Qué | Cómo | Evidencia (`docs/audits/review-concurrency/`) |
|---|---|---|
| Docker, concurrencia 1 y 8 | `GENESIS_LAB=genesis-f5\|genesis-f6\|genesis-f4 node scripts/lab/hoy-concurrency.mjs --label <x>`, en serie | `lab/hoy-concurrency-*.json`: 6 corridas |
| Interfaz, base frente a candidata | `GENESIS_LAB=genesis-f6 node tools/review/f71-scale-requests.mjs --base 981e8e8` | `lab/ui-inflight-981e8e8-vs-f46e613.{json,txt}` |
| Métricas de la instancia de revisión | `node tools/review/with-review-keys.mjs --with-secret tools/review/review-host-metrics.mjs values` | `review/review-readonly-evidence.json` (`host_metrics`) |
| Registros, cron, estadísticas y catálogo de revisión | Consultas de solo lectura (MCP `execute_sql` y `query_logs` sobre `tmavvpogmyhecocmhrtz`) | `review/review-readonly-evidence.json` |
| Resultados originales | Sin cambios | `docs/audits/f7-1-command-center/review/regressions/d13.txt`, `d13-2.txt` |

Para los laboratorios `genesis-f4` y `genesis-f5`, esta copia usa sus `config.toml` de `tools/local-lab/` en `.lab/f4lab` y `.lab/f5lab` (ignorados), solo para leer las claves locales. Las otras copias de trabajo no se tocaron.
