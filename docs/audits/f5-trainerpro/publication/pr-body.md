Título: F5 · Trainer Pro auditado, volumen y tendencias, alertas en «Hoy» (publicación)

## Resumen

F5 del lote de actualización de diciembre (no es la F5 histórica del mapa). Cierre revisado: `develop` = `f5-closed` (`5502d15`).

- **Historial** del atleta leído del servidor: volumen por grupo y patrón (solo series ejecutadas, RIR por categorías), e1RM y «tendencia de rendimiento a la baja» (A > B > C comparables), dolor reportado, contexto energético sin inferir consumo, y Excel/PDF de las mismas filas.
- **Entreno**: resumen de la semana y referencias MV/MEV/MRV del coach (Evolución y Élite), sin valores por defecto, con revisión y conflicto.
- **«Hoy»**: tres categorías nuevas en la cola de F4 (volumen frente a referencias, tendencia y señal de dolor), sin push, correo ni mensajes automáticos.
- **Trainer Pro**: contrato de ejecución auditado `f5-execution-1` (sustituciones y omisiones con motivo, catálogo versionado de 101 ejercicios, autor y hora del servidor), **detrás de `VITE_TRAINER_PRO_V2_WRITE`, que sigue apagada**: con este PR Trainer Pro escribe como hoy (formato 1).
- **Rendimiento de «Hoy»** (F5.7): la cobertura de Disciplina pasa a PL/pgSQL con la misma consulta; salida idéntica.

Informe completo: `docs/CLOSING_REPORT_F5.md` (sección F5.8 para la publicación). Checkpoint: `docs/F5_CHECKPOINT.md`.

## Servidor (se aplica en producción ANTES de fusionar)

| Orden | Versión | sha256 | Reversión |
|---|---|---|---|
| 1 | `20261205010000_genesis_f5_training_execution_audit` | `1ecf86c5…` | `47eb6d28…` |
| 2 | `20261205020000_genesis_f5_training_insights` | `10f14f79…` | `0d42bb5a…` |
| 3 | `20261205030000_genesis_f5_training_insights_facts` | `9dbe3439…` | `d8468e9e…` |
| 4 | `20261205040000_genesis_f5_triage_coverage_plan` | `1b957441…` | `4018c324…` |

- Migraciones nuevas; ninguna instalada se editó. Crean 4 tablas (catálogo de ejercicios, referencias del coach y dos de hechos derivados) y no cambian filas existentes.
- Se aplican con `tools/release/apply-batch.mjs --batch f5` (historial 91 → 95), una a una con su huella, tras un respaldo fresco y un nuevo ensayo ligado a la punta de este PR.
- La interfaz que sirve hoy producción (`bbcd99e`) funciona con el servidor F5 (probado sobre la copia: 9/9, F4 22/22 y F3 24/24).
- Sin el servidor, Historial y Entreno de este PR mostrarían «no disponible»: por eso **no se fusiona hasta que las 4 versiones estén registradas**.

## Pruebas

- `npm run verify` en la punta: lint, verificadores, unitarias y build.
- Sobre una copia restaurada de producción (respaldo `prod-f5-20261205`, historial 91):
  - ensayo del lote 689/689 (F0, alta, F1–F4, EVAL, D13 y F5); reversión = respaldo y reaplicación con huellas idénticas;
  - procedimiento de producción 91 → 95 y segunda ejecución sin cambios; datos 56/56 idénticos;
  - reversión con datos escritos después de F5 y autocomprobación de F5.7 (solo bloqueos de lectura; «Hoy» concurrente sin espera): 30/30;
  - «Hoy» por HTTP directo, 105 y 149 atletas, 2 × 30 secuenciales: peor media 476,1 ms, peor muestra 1 340,6 ms (en frío), 0 errores, misma respuesta, paginación y permisos (17/17);
  - E2E de la candidata: F5 40/40 y F4 22/22.
- En revisión (`genesis-f5-review`, historial 101): suites F5 119/119, regresiones iguales, E2E alojada F5 40/40 y F4 23/23.

## Impacto

- Datos existentes intactos; los coaches ven las nuevas pantallas y tarjetas a partir de las sesiones que ya existan.
- Banderas de producción apagadas: `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS`. Sustituciones y omisiones auditadas quedan pendientes de activar V2 (encargo aparte).
- Sin F6, PUSH-ST ni la rutina inicial.

## Recuperación

- Interfaz: volver al despliegue anterior del Worker `genesis-os` o revertir el merge. El servidor F5 funciona con la interfaz anterior.
- Servidor, en orden inverso (F5.7 primero), con `supabase/rollbacks/*.revert.sql` y la retirada de cada versión del historial. No se borra ninguna sesión, evento ni auditoría; las decisiones y referencias F5 se archivan y vuelven al reaplicar (ensayado sobre la copia).

Fusionar con **merge commit**, sin squash ni rebase, y conservar la rama. **No fusionar hasta que se confirme que las migraciones están registradas en producción.**

🤖 Generated with [Claude Code](https://claude.com/claude-code)
