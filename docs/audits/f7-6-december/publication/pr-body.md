Título: Fase 7 · lote F6–F7.6: evidencia de comidas, «Mi ruta», analítica comercial, insignias y borradores automáticos (publicación)

## Resumen

Lote acumulado de diciembre F6–F7.6 (numeración propia del lote, no la del mapa histórico). Cierre revisado e integrado:
`develop` = `f7-6-closed` (`63f5184`). Esta rama añade solo la preparación de la publicación: herramientas, una prueba de F7.2
y evidencia.

- **F6:** Women's «Mi ruta» con consentimiento activo; ciclo de vida de la evidencia de comidas (la purga **no** se programa);
  preferencias de correo sin envío; métricas del piloto; la marca blanca Élite protege también `instagram_handle`.
- **F7.1:** Command Center y cierre visual. Solo interfaz.
- **F7.2:** analítica comercial (embudos y cohortes) con una RPC de solo lectura.
- **F7.2b:** sesión, salida e Instagram de marca. Solo interfaz.
- **F7.3:** recorridos, Playbook y Modo Ejemplo. Solo interfaz.
- **F7.4:** insignias personalizadas del Coach Élite y cuestionario de selección en el alta.
- **F7.5:** compuerta del alta pendiente en la interfaz. La herramienta de QA `tools/admin/athlete-reset.mjs` viaja en el PR
  pero **no se ejecuta** en producción: no tiene ese destino habilitado.
- **F7.6:** borradores automáticos del programa.
  - Una tarea persistente por servicio, procesada en el servidor con el navegador cerrado.
  - Nutrición: la propuesta de F2 de 7 días. Entrenamiento: una semana editable de Trainer Pro con reglas versionadas.
  - El coach revisa en «Hoy» y en la ficha (Editar, Pedir aclaración, Aprobar). La aprobación es explícita por plan: quién,
    qué versión y cuándo.

Informe: `docs/CLOSING_REPORT_F7_6.md` (apartado L para la publicación) y los informes de cada fase. Evidencia de la
publicación: `docs/audits/f7-6-december/publication/`.

## Servidor (se aplica en producción ANTES de fusionar)

| Orden | Versión | sha256 | Reversión |
|---|---|---|---|
| 1 | `20261206010000_genesis_f6_meal_evidence_lifecycle` | `d5dc13a9…` | `92c5123c…` |
| 2 | `20261206020000_genesis_f6_womens_route` | `3e6457cb…` | `bcfbd6a2…` |
| 3 | `20261206030000_genesis_f6_preferences_metrics` | `26a2dc4c…` | `55c1ac7c…` |
| 4 | `20261207010000_genesis_f7_2_commercial_analytics` | `00aaadcd…` | `0bf0c810…` |
| 5 | `20261209010000_genesis_f7_4_custom_badges` | `b2db1543…` | `ed8267a8…` |
| 6 | `20261209200000_genesis_f7_6_program_drafts` | `dd2dd191…` | `745ba58a…` |
| 7 | `20261209200100_genesis_f7_6_program_drafts_dispatch` | `52551708…` | `f4586335…` |

- Migraciones nuevas; ninguna instalada se editó. Crean 16 tablas en `private`. La única fila existente que cambia es la
  solicitud de Women's: gana las dos columnas de F6.2, y F6.2 crea su permiso.
- Se aplican con `tools/release/apply-batch.mjs --batch f6-f76` (historial 95 → 102), una a una con su huella. Antes: un
  respaldo fresco y un ensayo nuevo ligado a la punta de este PR.
- Dos funciones Edge nuevas, `--no-verify-jwt`, con autorización dentro de la función:
  - `genesis-meal-evidence-retention` (F6), sin programar;
  - `genesis-program-drafts` (F7.6).
- Activación del procesador con `tools/release/f76-activate.mjs`:
  - sonda;
  - secretos de Vault (URL y clave secreta del proyecto, nunca impresos);
  - `processing on` con 130 s de observación.

  Sin relleno de la cartera: solo crean tareas los eventos nuevos.
- La interfaz que sirve hoy producción (`1063cd0`) funciona con el servidor nuevo
  (`publication/window-compat-served-ui.md`). Una tarjeta `PROGRAM_DRAFT` se ve como aviso genérico hasta el merge.
- **No fusionar hasta que las 7 versiones estén registradas y las dos funciones desplegadas.**

## Pruebas

- `npm run verify` en la punta: lint, verificadores, 371 unitarias y build.
- Sobre una copia restaurada de producción (respaldo `prod-f76-20261209`, historial 95):
  - ensayo del lote 965/965: F0, alta, F1–F5, EVAL, D13, F6, F7.2, F7.4 y F7.6;
  - reversión = respaldo. Los dos archivos `private.f6_archive_*` que F6 crea por diseño son idénticos a su origen;
  - reaplicación con huellas idénticas;
  - procedimiento de producción 95 → 102 y segunda ejecución sin cambios;
  - datos 59/60 idénticos, más la solicitud de Women's con sus columnas nuevas.
- En revisión (`tmavvpogmyhecocmhrtz`, historial 108):
  - suite F7.6 50/50 y regresiones F0–F7, salvo CA.38 (dependía del calendario; esta rama la corrige);
  - navegador 31/31;
  - ensayo de la activación;
  - 70/70 tablas previas sin cambios.
- Docker: «Hoy» con 105 y 149 atletas, 11/11.

## Impacto

- Datos existentes intactos, salvo la solicitud de Women's descrita arriba.
- Banderas de producción apagadas: `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS`.
- Fuera de este PR:
  - programar la purga de fotos;
  - reiniciar atletas reales (F7.5);
  - activar banderas;
  - F8.

## Recuperación

- **Interfaz:** volver al despliegue anterior del Worker `genesis-os` o revertir el merge. El servidor nuevo funciona con la
  interfaz anterior.
- **Procesador:** `f76-activate.mjs processing off --execute`. Detiene el procesamiento sin perder tareas.
- **Servidor:** en orden inverso, con `supabase/rollbacks/*.revert.sql` y la retirada de cada versión del historial. Las tablas
  con filas se archivan en `private.f6_archive_*`, `f74_archive_*` y `f76_archive_*`, y vuelven al reaplicar. Ensayado sobre la
  copia.

Fusionar con **merge commit**, sin squash ni rebase, y conservar la rama. La fusión forma parte de la ventana de publicación,
después de registrar el servidor.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
