# Barrido de interfaz A · revisión b753260 (árbol publicado) y producción pública 92fa65d

Corrida `uis810276` · servido: `"https://genesis-os-review.diegoenrique1122.workers.dev"`

| Pantalla | Ruta | Viewport | Desb. | Sin nombre | Códigos | Mojibake/basura/mezcla | Contraste <4,5 (<3) / medidos | Foco sin indicador | Errores consola | Lecturas Supabase (endpoints repetidos, máx. 6 listados) | LCP ms | Transf. KB (JS) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| prod-publico-es | `/` | 1280x900 | 0 | 0 | 0 | 0 | 0 (0) / 23 | 0/11 | 0 | 0 (0) | 0 | 242 (222) |
| prod-publico-es | `/register/athlete` | 1280x900 | 0 | 0 | 0 | 0 | 4 (0) / 8 | 0/11 | 0 | 0 (0) | 0 | 242 (224) |
| prod-publico-es | `/register/coach` | 1280x900 | 0 | 0 | 0 | 0 | 5 (0) / 9 | 0/11 | 0 | 0 (0) | 0 | 240 (222) |
| prod-publico-es | `/` | 390x844 | 0 | 0 | 0 | 0 | 0 (0) / 23 | 0/11 | 0 | 0 (0) | 0 | 243 (223) |
| prod-publico-es | `/register/athlete` | 390x844 | 0 | 0 | 0 | 0 | 4 (0) / 8 | 0/11 | 0 | 0 (0) | 0 | 242 (224) |
| prod-publico-es | `/register/coach` | 390x844 | 0 | 0 | 0 | 0 | 5 (0) / 9 | 0/11 | 0 | 0 (0) | 0 | 240 (222) |
| prod-publico-en | `/` | 390x844 | 0 | 0 | 0 | 0 | 0 (0) / 23 | 0/11 | 0 | 0 (0) | 0 | 242 (223) |
| prod-publico-en | `/register/athlete` | 390x844 | 0 | 0 | 0 | 0 | 4 (0) / 8 | 0/11 | 0 | 0 (0) | 0 | 242 (224) |
| prod-publico-en | `/register/coach` | 390x844 | 0 | 0 | 0 | 0 | 5 (0) / 9 | 0/11 | 0 | 0 (0) | 0 | 240 (222) |
| coach-elite-es | `/coach` | 1280x900 | 0 | 0 | ELITE, EVOLUCION | 0 | 0 (0) / 35 | 0/11 | 0 | 21 (6) | 0 | 269 (251) |
| coach-elite-es | `/coach/notifications` | 1280x900 | 0 | 1 | 0 | 0 | 0 (0) / 10 | 0/11 | 0 | 16 (5) | 0 | 240 (222) |
| coach-elite-es | `/coach/settings` | 1280x900 | 0 | 0 | ELITE | 0 | 0 (0) / 20 | 0/11 | 0 | 19 (5) | 0 | 247 (229) |
| coach-elite-es | `/coach/client/<uuid>?tab=overview` | 1280x900 | 0 | 0 | ELITE, BOTH | 0 | 0 (0) / 63 | 0/11 | 0 | 24 (5) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=training` | 1280x900 | 0 | 12 | ELITE | 0 | 1 (0) / 55 | 0/12 | 0 | 20 (5) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=nutrition` | 1280x900 | 0 | 0 | ELITE | 0 | 1 (1) / 43 | 0/12 | 0 | 31 (6) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=discipline` | 1280x900 | 0 | 0 | ELITE | 0 | 0 (0) / 105 | 0/12 | 0 | 24 (5) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=gallery` | 1280x900 | 0 | 0 | ELITE | 0 | 0 (0) / 27 | 0/12 | 0 | 21 (5) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=history` | 1280x900 | 0 | 0 | ELITE | 0 | 0 (0) / 27 | 0/11 | 0 | 22 (5) | 0 | 357 (339) |
| coach-elite-es | `/chat` | 1280x900 | 0 | 0 | 0 | 0 | 0 (0) / 8 | 0/11 | 0 | 21 (6) | 0 | 254 (235) |
| coach-elite-es | `/coach` | 390x844 | 0 | 0 | ELITE, EVOLUCION | 0 | 0 (0) / 34 | 0/11 | 0 | 22 (6) | 0 | 269 (251) |
| coach-elite-es | `/coach/notifications` | 390x844 | 0 | 1 | 0 | 0 | 0 (0) / 10 | 0/11 | 0 | 17 (5) | 0 | 240 (222) |
| coach-elite-es | `/coach/settings` | 390x844 | 0 | 0 | ELITE | 0 | 0 (0) / 20 | 0/11 | 0 | 19 (5) | 0 | 247 (229) |
| coach-elite-es | `/coach/client/<uuid>?tab=overview` | 390x844 | 0 | 0 | ELITE, BOTH | 0 | 0 (0) / 63 | 0/11 | 0 | 24 (5) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=training` | 390x844 | 0 | 12 | ELITE | 0 | 1 (0) / 55 | 0/12 | 0 | 20 (5) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=nutrition` | 390x844 | 0 | 0 | ELITE | 0 | 1 (1) / 43 | 0/12 | 0 | 31 (6) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=discipline` | 390x844 | 0 | 0 | ELITE | 0 | 0 (0) / 105 | 0/12 | 0 | 24 (5) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=gallery` | 390x844 | 0 | 0 | ELITE | 0 | 0 (0) / 27 | 0/12 | 0 | 21 (5) | 0 | 357 (339) |
| coach-elite-es | `/coach/client/<uuid>?tab=history` | 390x844 | 0 | 0 | ELITE | 0 | 0 (0) / 26 | 0/11 | 0 | 22 (5) | 0 | 357 (339) |
| coach-elite-es | `/chat` | 390x844 | 0 | 0 | 0 | 0 | 0 (0) / 8 | 0/10 | 0 | 22 (6) | 0 | 254 (236) |
| atleta-elite-en | `/client` | 390x844 | 0 | 0 | ELITE | 0 | 0 (0) / 26 | 0/11 | 0 | 30 (6) | 0 | 293 (275) |
| atleta-elite-en | `/client/entrenamiento` | 390x844 | 0 | 1 | 0 | 0 | 0 (0) / 51 | 0/12 | 0 | 19 (6) | 0 | 259 (241) |
| atleta-elite-en | `/client/arquitecto` | 390x844 | 0 | 0 | 0 | 0 | 0 (0) / 26 | 0/11 | 0 | 21 (6) | 0 | 348 (330) |
| atleta-elite-en | `/client/disciplina` | 390x844 | 0 | 0 | 0 | 0 | 0 (0) / 45 | 0/12 | 0 | 16 (6) | 0 | 268 (250) |
| atleta-elite-en | `/chat` | 390x844 | 0 | 0 | 0 | 0 | 0 (0) / 7 | 0/10 | 0 | 22 (6) | 0 | 253 (235) |
| atleta-elite-en | `/client` | 1280x900 | 0 | 0 | ELITE | 0 | 0 (0) / 27 | 0/11 | 0 | 29 (6) | 0 | 293 (275) |
| atleta-elite-en | `/client/entrenamiento` | 1280x900 | 0 | 1 | 0 | 0 | 0 (0) / 51 | 0/12 | 0 | 18 (6) | 0 | 259 (241) |
| atleta-elite-en | `/client/arquitecto` | 1280x900 | 0 | 0 | 0 | 0 | 0 (0) / 26 | 0/11 | 0 | 21 (6) | 0 | 348 (330) |
| atleta-elite-en | `/client/disciplina` | 1280x900 | 0 | 0 | 0 | 0 | 0 (0) / 45 | 0/12 | 0 | 16 (6) | 0 | 268 (250) |
| atleta-elite-en | `/chat` | 1280x900 | 0 | 0 | 0 | 0 | 0 (0) / 7 | 0/10 | 0 | 20 (6) | 0 | 253 (235) |
| atleta-evo-es | `/client` | 390x844 | 0 | 0 | EVOLUCION | 0 | 0 (0) / 23 | 0/11 | 0 | 28 (6) | 0 | 293 (275) |
| atleta-evo-es | `/client/entrenamiento` | 390x844 | 0 | 1 | 0 | 0 | 0 (0) / 51 | 0/12 | 0 | 18 (6) | 0 | 259 (241) |
| atleta-evo-es | `/client/arquitecto` | 390x844 | 0 | 0 | 0 | 0 | 0 (0) / 26 | 0/11 | 0 | 21 (6) | 0 | 348 (330) |
| atleta-evo-es | `/client/disciplina` | 390x844 | 0 | 0 | 0 | 0 | 0 (0) / 5 | 0/7 | 0 | 22 (6) | 0 | 237 (219) |
| superadmin-es | `/super-admin` | 1280x900 | 0 | 0 | QA coach-ELITE 2849069c54, QA coach-EVOLUCION 2849069c54, IGNICION, EVOLUCION, ELITE, ACTIVE, QA coach-IGNICION 2849069c54 | 0 | 0 (0) / 179 | 0/12 | 0 | 23 (6) | 0 | 274 (256) |
| superadmin-es | `/super-admin` | 390x844 | 0 | 0 | QA coach-ELITE 2849069c54, QA coach-EVOLUCION 2849069c54, IGNICION, EVOLUCION, ELITE, ACTIVE, QA coach-IGNICION 2849069c54 | 0 | 0 (0) / 177 | 0/12 | 0 | 23 (6) | 0 | 275 (257) |

**Totales**: 45 pantallas · con desborde 0 · controles sin nombre 29 · códigos internos visibles 37 · texto roto/basura/mezcla 0 · textos bajo 4,5:1 31 (bajo 3:1 2) · controles sin indicador de foco 0 · errores de consola 0 · endpoints leídos más de una vez ≥ 202 (el JSON lista hasta 6 por pantalla; el registro del arnés da el número completo).

Limpieza: `{"authUsers":0,"usersMaster":0,"profiles":0,"sessions":0,"metrics":0,"programs":0,"notifications":0}`

Notas: el contraste solo se mide sobre fondos sólidos; la transferencia es de carga en frío (la interceptación de Playwright desactiva la caché HTTP).
