# F5 — resumen de integración (15 noviembre 2026)

**Estado de la coexistencia de nutrición: implementada y probada en laboratorio; revisión de integración y validación remota pendientes.**
F5 completa **no** está cerrada. Nada de esto se ha integrado, desplegado ni aplicado en remoto. Leyenda: **[V]** verificado; **[S]** supuesto; **[?]** falta dato.

## 1. Qué habría que incorporar
- **Rama:** `integration/f5-2-a25`, HEAD `395db54` (más un commit de este checkpoint). **[V]** 193 commits por delante de `main` (`main` local = `origin/main` = `df96a09`);
  161 archivos cambiados frente a `main` (135 nuevos, 26 modificados; +39 987 / −2 927 líneas).
- **Commits F5 en orden:** `228075b`, `dd8c5ef`, `e86872d`, `bbee5cf` (F5.2, laboratorio aislado `genesis-a25`), `23f5ac4`, `c730abe` (F5.3), `5042e02`, `35ccb53` (F5.4),
  `25054c5`, `eda5fb0`, `dfca452`, `0feeb7d`, `23dbded`, `0257f44`, `a753e73`, `003250c`, `395db54` (coexistencia, revisiones 1–5, auditoría remota, alineación).
- **Contenido por zonas:** `supabase/migrations` (49 archivos; `main` solo tiene 6, **el remoto y `origin/beta` ya tienen las 55**), `src/` (páginas, componentes, servicios, utilidades de
  resultado de escritura), `supabase/functions` (8 archivos), `tools/local-lab` y `scripts/lab` (laboratorio y pruebas), `scripts/verify-*`, `netlify.toml`, `package.json`, `docs/`.
- **No es parte de la integración de código:** la propuesta SQL (`supabase/proposed-migrations/20261113120000_…_f5.sql`, sin mover) y el laboratorio local (`tools/local-lab`, `scripts/lab`,
  solo desarrollo; `.lab/` está ignorado).
- **Divergencia con `origin/beta` [V sobre la referencia local, sin `git fetch`: puede estar desactualizada]:** HEAD está +27/−5 respecto de `origin/beta`; los 5 de la beta
  (`81f4288`, `051217b`, `5da140e`, `4c2d946`, `6764bbc`; 31 oct 2026) tocan ajustes del coach (E1), `CLAUDE.md`, `verify` y documentos. Un `merge-tree` en seco de HEAD con `origin/beta` da
  **conflictos en `package.json` y `docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md`**; el resto se fusiona solo. `origin/rebuild/core-architecture` está 21 commits por detrás de HEAD, sin divergencia.

## 2. Propuesta de migración y precondiciones
Detalle completo en `docs/GENESIS_F5_INTEGRATION_PACKAGE.md`. En resumen: versión `20261113120000` (posterior a las 55 remotas; recomprobar el historial el día de adoptarla); instalador
`postgres` (precondición `DO` que aborta si no ignora RLS); identidad del destino por tres fuentes; huella de catálogo antes y después (idéntica); referencias de integridad A/B;
momento sin tráfico; reversión en dos opciones con comprobaciones propias. **Hoy no hay entorno de revisión aislado**: el único proyecto de la cuenta es el que usa la beta.

## 3. Diferencias conocidas frente al remoto
Ver `docs/GENESIS_F5_ALIGNMENT.md`. Alineado: privilegios de `athlete_programs` y `athletes_profile` y `EXECUTE` de las 29 funciones públicas (laboratorio = remoto, comprobado con
privilegios efectivos). **Siguen distintos:** cuerpo de 18 funciones (sin relevancia conocida para la propuesta), privilegios de 23 tablas ajenas, esquemas `auth`/`storage`/`realtime`, Auth y Edge
Functions no comparados, y el **contenido** de las 55 migraciones remotas (solo se comparó versión y nombre). No se afirma equivalencia total.

## 4. Pruebas
**Aprobadas en el laboratorio alineado (14–15 nov 2026):** alineación 26/26, instalación 45/45, correcciones 36/36, coexistencia 29/29, revisión de la propuesta 32/32, concurrencia 45/45,
base A2.5 20/20, F5.3 14/14, F5.4 12/12, selftest 11/11, navegador (escritorio + móvil, Chrome) 104/104 en cinco corridas posteriores al fallo único; `npm run verify` OK.
**Pendientes:** validación remota/entorno de revisión; pruebas con cuentas reales; otros navegadores; dispositivo real; `VERSION_EXPIRED` por tiempo natural; contenido de migraciones remotas;
etiquetado del histórico de alertas, importación/corte de datos heredados y «autor = revisor» (abiertos de F5); `lab:up/down` histórico incompleto; **tiempo de espera intermitente de
inicio de sesión** (sección 5).

## 5. Tiempo de espera de login en el navegador (investigación acotada)
- **Hecho [V]:** una corrida (b359909, tras reorganizar el laboratorio) falló con `waitForURL` de 60 s en el inicio de sesión de un atleta nuevo (paso 08q de escritorio); 5 corridas posteriores (b709132, bb1a886,
  b6010db, b2cb1d6 y b3b3bd3, esta última ya con el diagnóstico de login) dieron 104/104. **No se reprodujo. Sigue como intermitente pendiente; no se afirma que esté resuelto.**
- **Evidencia que se perdió [V]:** los registros de Auth de esa corrida ya no existen (el contenedor se retiró al apagar el laboratorio) y no se guardó captura del fallo.
- **Hipótesis descartadas con datos:** *límite de peticiones de Auth*: una sonda de 45 inicios de sesión inválidos en 1 s no recibió ningún 429, y cada corrida completa hace 56 peticiones de token, todas 200;
  *errores o reinicios de Auth*: 0 líneas de error en los registros de tres corridas y 0 reinicios del contenedor. **Sin descartar [?]:** carga de la máquina/Vite justo tras otras suites, preparación de la
  cuenta ficticia del paso, o la propia aplicación tras el inicio de sesión (la espera era por redirección a `/client`).
- **Cambio hecho:** `login()` del arnés ahora, si vence la espera, informa la ruta actual (sin parámetros) y el aviso visible (redactado), sin credenciales; así la próxima aparición será diagnosticable.
- **Siguiente paso si reaparece:** conservar el registro de Auth (`docker logs`) y la salida del arnés antes de apagar el laboratorio.

## 6. Secuencia recomendada (propuesta, no decisión)
1. **Desarrollo (local):** decidir quién integra y cómo; hacer `git fetch` (lectura) y comprobar de nuevo la divergencia con `beta`; resolver `package.json` y el documento de continuidad en una rama de
   integración **aparte** (no en esta rama). Repetir `npm run verify` y las suites afectadas si cambia alguna dependencia.
2. **Revisión:** aprobar la revisión 5 de la propuesta; crear el entorno de revisión aislado (proyecto nuevo + credencial de lectura, requiere autorización) o decidir expresamente usar el proyecto real
   con su plan; allí aplicar la propuesta y ejecutar `f5-install-checks.sql`, huella y comportamiento con cuentas ficticias.
3. **Beta:** el código de interfaz es compatible con o sin el disparador (los mensajes se muestran solo si el servidor rechaza), así que puede publicarse antes; **confirmar antes** qué proyecto usa Netlify
   por contexto (`beta` usa el único proyecto existente [V]; `main` sin confirmar [?]). La migración se aplicaría **después** de aprobar y en ventana sin tráfico; verificación posterior y reversión listas.
4. **`main`:** solo tras validar en beta y con confirmación del proyecto que usa producción.
Cada paso requiere autorización expresa; este resumen no ejecuta ninguno.
