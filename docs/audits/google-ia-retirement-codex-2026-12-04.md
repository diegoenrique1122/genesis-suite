# Retirada de la credencial IA en Google — 4 diciembre 2026

Solicitud: eliminar las credenciales de Google utilizadas por la IA ya retirada de Génesis OS.

## A1: eliminación verificada directamente

- Proyecto: Proyecto de Genesis, `gen-lang-client-0570973342`, número `227070267257`.
- Nombre: Gemini API Key.
- Identificador de credencial: `8f74799e-c42a-48fa-9628-531652019e50`.
- Identificación: SHA-256 del valor visible en la ficha, calculado en memoria; prefijo `ea1a53962efa`, coincide con el informe.
- No se guarda el valor de la clave en este documento.
- Acción: eliminación de la clave exacta en Google Cloud → APIs y servicios → Credenciales.
- El diálogo confirmó que deja de servir para peticiones y puede recuperarse durante 30 días.
- Evidencia posterior: tabla de claves activas vacía; credencial en la tabla de borradas, fecha 4 dic 2026, botón Restablecer.
- No se restauró, no se reemplazó y no se llamó a la API de Gemini para probarla.

## A2: no localizada en las listas activas inspeccionadas

La huella antigua de Netlify `c2eb08f327e1…` no apareció entre las claves activas disponibles. Se inspeccionaron los cinco
proyectos visibles en el selector Todos de la cuenta autorizada:

| Proyecto | Claves API activas al terminar |
|---|---|
| `gen-lang-client-0570973342` | 0, después de eliminar A1 |
| `gen-lang-client-0619659740` | 0 |
| `aqueous-cargo-468401-s2` | 0 |
| `model-fastness-413917` | 0 |
| `useful-atlas-395522` | 0 |

No se determina cuándo, dónde o por quién se invalidó A2; tampoco se demuestra que siga activa. No confundir presencia
del valor en JavaScript antiguo con estado de la credencial en Google. La revisión se limita a la cuenta y proyectos
accesibles; no es una afirmación sobre otras cuentas u organizaciones.

## Alcance y conservación

Se eliminó únicamente A1. No se eliminaron proyectos, cuentas de servicio ni la cuenta personal de Google. No hubo cambios
de código, servidor, hosting o datos de Génesis OS. La función IA y su secreto ya estaban retirados según las evidencias
previas. El recorrido autenticado, push y el inicio de F5 no forman parte de esta operación y mantienen su estado anterior.
