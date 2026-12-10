# Evidencia F7.5 de diciembre · Reinicio de atletas y prueba del alta completa

Evidencia saneada: 0 secretos, 0 UUID, 0 correos y 0 referencias al proyecto de producción. Las cuentas aparecen por su
etiqueta QA, que es la parte local de un correo `@example.com`. Informe: `docs/CLOSING_REPORT_F7_5.md`.

| Archivo | Qué | Resultado |
|---|---|---|
| `lab/rehearsal-7cceac.txt` | Ensayo en Docker `genesis-f7`: preparación con todos los tipos de datos, inventario, respaldo, interrupciones, alcance manipulado con cuentas protegidas, reinicio, misma contraseña, restauración, segundo reinicio y alta nueva | 61/61 |
| `review/inventory-before.txt` | Recuento objetivo e inventario inicial de revisión: qué se borra, qué se conserva y qué se señala, por atleta | 23 cuentas: 10 atletas y 13 protegidas |
| `review/reset-runs-audit.txt` | Corridas registradas en `audit_logs`: commit de la herramienta, alcance, sha256 del respaldo, sesiones y filas por tabla | 6 corridas: 5 reinicios y 1 restauración |
| `review/snapshots.txt` | Instantáneas s0–s11 de revisión y sus diferencias por paso | Cuentas protegidas idénticas en todos los pasos |
| `review/gate-base-ee36.json` | Cuestionario tras el reinicio con la base `73c2abd` | 8/15: 7 enlaces directos sin compuerta |
| `review/gate-candidata-ee36.json` | El mismo atleta con la candidata `e5af528` | 15/15 |
| `review/coach-receives-8e492f.txt` / `.json` | Alta nueva por la interfaz y qué recibe el coach en El Arquitecto y en Entrenamiento: 5 casos | 57/57 |
| `review/gate-lote-final.txt` / `.json` | Los 10 atletas, en el estado final | 132/132 |
| `review/gate-protegidas.txt` / `.json` | Super Admin y 12 coaches: su panel, sin cuestionario, con rol, estado, licencia y visibilidad leídos con su propio token | 81/81 |

Las capturas de pantalla quedan fuera de Git, en `.lab/f75/review/` de la copia `C:\Users\diego\genesis-f7-5`.
