# Publicación F6–F7.6 · evidencia

Lote `tools/release/batch-f6-f76.mjs` (`--batch f6-f76`) en producción `kfcprkjhlcimdfcxputm`. Rama
`release/fase-7-20261209` desde `f7-6-closed` = `63f5184`. Informe: `docs/CLOSING_REPORT_F7_6.md`, apartado L.

Sin claves, contraseñas ni datos personales: solo nombres de objetos, recuentos, huellas y hashes. Los respaldos (con datos)
quedan fuera de Git, en `C:\Users\diego\genesis-backups\prod-f76-*`.

## Preparación (9 dic 2026, UTC)

| Archivo | Qué es | Resultado |
|---|---|---|
| `prod-preflight.json` | Preflight de solo lectura en producción (`tools/release/preflight-f6-f76.mjs`, 22:47:19, commit `63f5184`) | APTO: historial 95 hasta `20261205040000`, huella = estado final de la ventana de F5, ninguna tabla del lote, `pg_cron` 1.6.4, `http` 1.6 y Vault |
| `prod-backup-manifest.json` | Manifiesto del respaldo fresco `prod-f76-20261209` (22:47:29–22:48:22) | 6 archivos con sha256; sha256 del manifiesto `6f38e6ff…4198` |
| `copy-restore.txt` | Restauración en el laboratorio desechable `genesis-restore` | 60/60 tablas idénticas (1 051 filas) y catálogo idéntico |
| `copy-align.txt` | Alineación de la copia con producción | Bloqueo de Netlify, zonas horarias D13, `pg_cron` + `http` y el trabajo del push |
| `copy-rehearsal-f6-f76-run1-no-cron.txt` | Ensayo 1 (`63f5184`) | Fallo de la copia: sin `pg_cron`/`http` el disparo de F7.6 se niega. Corregido con el paso 3 de la alineación |
| `copy-rehearsal-f6-f76-run2-archives.txt` | Ensayo 2 (`63f5184`) | Fallos de expectativa: archivos `private.f6_archive_*` de F6, dos semillas con hora nueva y CA.38 (calendario). Ver informe, H.8 y H.9 |
| `copy-rehearsal-f6-f76.txt` | Ensayo 3 (`4678d6c`) | **SUPERADO**: 7 migraciones, suites 965/965, reversión = respaldo y reaplicación idéntica |
| `prod-rehearsal-expected-fingerprint-f6-f76.json` | Huellas esperadas del ensayo 3 | Ligadas a `4678d6c` y al manifiesto. En la ventana se rehacen con la punta del PR |
| `copy-local-procedure.txt` | Procedimiento de la ventana en la copia (`apply-batch --target local`) | Historial 95 → 102, catálogo = estado ensayado, segunda ejecución sin cambios, datos 59/60 idénticos + 1 cambiada + 16 tablas nuevas |
| `window-compat-served-ui.md` | Interfaz servida (`1063cd0`) con el servidor nuevo | Sin llamadas que fallen (análisis estático) |
| `pr-body.md` | Texto del PR a `main` | — |
