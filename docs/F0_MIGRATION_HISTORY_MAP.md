# Mapa del historial de migraciones · main frente a genesis-f5-review

Generado el 2026-12-01 con `node scripts/lab/f0-migration-map.mjs` (solo lectura) contra `tmavvpogmyhecocmhrtz`.
**No se ha reparado nada.** Los comandos de la última sección son una propuesta pendiente de decisión.

- Archivos locales: 78 · versiones remotas: 84
- Misma versión y nombre: 56 · mismo nombre con otra versión: 22 · solo locales: 0 · solo remotas: 6
- Contenido (normalizado: sin comentarios, espacios ni begin/commit): equivalente en 68, difiere en 10.

`supabase db push --dry-run` se detiene antes de comparar porque el remoto tiene versiones que no existen en `supabase/migrations/`
(las de «otra versión» y las «solo remotas»). Mientras no se reconcilie, las migraciones del proyecto de revisión se ejecutan
a mano en el editor SQL con el archivo probado, se registran con su propia versión mediante un procedimiento guardado
(hash del texto + catálogo = estado probado) y se verifican con las huellas de catálogo de `npm run lab:f0:up`.

## Correspondencia por archivo

| Archivo local | Versión remota | Estado | Contenido |
|---|---|---|---|
| `20260823170559_genesis_core_integrity_001.sql` | 20260823170559 | IGUAL | equivalente |
| `20260823172708_genesis_security_foundations_002a.sql` | 20260823172708 | IGUAL | equivalente |
| `20260823175742_genesis_authority_guards_002b1.sql` | 20260823175742 | IGUAL | equivalente |
| `20260823182559_genesis_secure_signup_002b2a.sql` | 20260823182559 | IGUAL | equivalente |
| `20260823204341_genesis_authority_users_master_002b2b1.sql` | 20260823204341 | IGUAL | equivalente |
| `20260823204514_genesis_profile_rls_002b2b2.sql` | 20260823204514 | IGUAL | equivalente |
| `20260823204818_genesis_operational_rls_002b2b3.sql` | 20260823204818 | IGUAL | equivalente |
| `20260823204957_genesis_referral_visibility_002b2b4.sql` | 20260823204957 | IGUAL | equivalente |
| `20260824200924_genesis_chat_realtime_security_002b3a.sql` | 20260824200924 | IGUAL | equivalente |
| `20260824203700_genesis_chat_broadcast_realtime_002b3b.sql` | 20260824203700 | IGUAL | equivalente |
| `20260824210000_genesis_telemetry_schedules_rls_002b4a.sql` | 20260824210000 | IGUAL | equivalente |
| `20260824211500_genesis_metrics_policy_cleanup_002b4a1.sql` | 20260824211500 | IGUAL | equivalente |
| `20260824214500_genesis_daily_discipline_pipeline_002b4b1.sql` | 20260824214500 | IGUAL | equivalente |
| `20260824215500_genesis_daily_discipline_conflict_fix_002b4b1a.sql` | 20260824215500 | IGUAL | equivalente |
| `20260824223000_genesis_badges_authority_002b4b2a.sql` | 20260824223000 | IGUAL | equivalente |
| `20260824224500_genesis_discipline_local_day_002b4b1b.sql` | 20260824224500 | IGUAL | equivalente |
| `20260825210000_genesis_coach_roster_activity_002b4b2.sql` | 20260825210000 | IGUAL | equivalente |
| `20260825214500_genesis_storage_emergency_write_containment_002b5a.sql` | 20260825214500 | IGUAL | equivalente |
| `20260825221500_genesis_storage_private_evidence_prep_002b5a2a.sql` | 20260825221500 | IGUAL | equivalente |
| `20260825223000_genesis_discipline_private_meal_paths_002b5a2b2a.sql` | 20260825223000 | IGUAL | equivalente |
| `20260825233500_genesis_public_brand_assets_002b5a2c1.sql` | 20260825233500 | IGUAL | equivalente |
| `20260826210000_genesis_athlete_evidence_private_cutover_002b5a2d.sql` | 20260826210000 | IGUAL | equivalente |
| `20260827003000_genesis_legacy_storage_private_containment_002b5a2e1.sql` | 20260827003000 | IGUAL | equivalente |
| `20260827022000_genesis_onboarding_authority_guard_002b6a2a.sql` | 20260827022000 | IGUAL | equivalente |
| `20260829205000_genesis_onboarding_private_paths_002b6a2b.sql` | 20260829205000 | IGUAL | equivalente |
| `20260829221500_genesis_global_invite_namespace_002b6a2c.sql` | 20260829221500 | IGUAL | equivalente |
| `20260830203000_genesis_athlete_domain_authority_002b6b.sql` | 20260830203000 | IGUAL | equivalente |
| `20260831234531_genesis_account_lifecycle_containment_002b6c.sql` | 20260831234531 | IGUAL | equivalente |
| `20260901003233_genesis_account_lifecycle_preflight_002b6c6a.sql` | 20260901003233 | IGUAL | equivalente |
| `20260901011052_genesis_account_lifecycle_execution_002b6c6b.sql` | 20260901011052 | IGUAL | equivalente |
| `20260902005008_genesis_account_lifecycle_approval_boundary_002b6c1.sql` | 20260902005008 | IGUAL | equivalente |
| `20260902013155_genesis_account_root_deletion_lockdown_002b6c1b.sql` | 20260902013155 | IGUAL | difiere |
| `20260902014745_genesis_auth_registration_contract_002b6c1c.sql` | 20260902014745 | IGUAL | difiere |
| `20260902023622_genesis_account_lifecycle_delete_ledger_002b6c1f.sql` | 20260902023622 | IGUAL | equivalente |
| `20260902191900_genesis_account_lifecycle_reconciliation_002b6c2a.sql` | 20260902191900 | IGUAL | equivalente |
| `20260903001728_genesis_account_lifecycle_retire_legacy_rpcs_002b6c2c.sql` | 20260903001728 | IGUAL | equivalente |
| `20260903012045_genesis_security_invoker_rpc_remediation_002b6c3a.sql` | 20260903012045 | IGUAL | equivalente |
| `20260903013703_genesis_athlete_privileged_rpc_boundary_002b6c3b1.sql` | 20260903013703 | IGUAL | equivalente |
| `20260906012702_genesis_revoke_legacy_athlete_rpc_execute.sql` | 20260906012702 | IGUAL | difiere |
| `20260906132722_genesis_athlete_onboarding_draft_persistence.sql` | 20260906132722 | IGUAL | difiere |
| `20260906170000_genesis_program_contract_002b6d.sql` | 20260906170000 | IGUAL | equivalente |
| `20260907001202_genesis_user_preferences_i18n_units.sql` | 20260907001202 | IGUAL | equivalente |
| `20260908044351_genesis_super_admin_notification_events_002b6d.sql` | 20260908044351 | IGUAL | equivalente |
| `20260908225715_genesis_notification_action_targets_002b6d.sql` | 20260908225715 | IGUAL | equivalente |
| `20260915000857_genesis_push_subscription_authority_002b6e.sql` | 20260915000857 | IGUAL | equivalente |
| `20260917010658_genesis_push_subscription_coalesce_fix_002b6e1.sql` | 20260917010658 | IGUAL | difiere |
| `20260923212531_genesis_push_delivery_ledger_002b6f.sql` | 20260923212531 | IGUAL | equivalente |
| `20260923214952_genesis_push_sender_authority_002b6f1.sql` | 20260923214952 | IGUAL | equivalente |
| `20260923224230_genesis_push_sender_settlement_fencing_002b6f2.sql` | 20260923224230 | IGUAL | equivalente |
| `20261007015633_genesis_training_execution_contract.sql` | 20261007015633 | IGUAL | equivalente |
| `20261007025028_genesis_training_execution_coalesce_lint_fix.sql` | 20261007025028 | IGUAL | equivalente |
| `20261008163601_genesis_training_performance_contract_b32.sql` | 20261008163601 | IGUAL | equivalente |
| `20261024234025_genesis_nutrition_domain_a21.sql` | 20261024234025 | IGUAL | equivalente |
| `20261030211351_genesis_nutrition_authoring_a22.sql` | 20261030211351 | IGUAL | equivalente |
| `20261031000001_genesis_nutrition_selection_a23.sql` | 20261031000001 | IGUAL | equivalente |
| `20261110120000_genesis_training_performance_required_fields_pa.sql` | 20261129025052 | VERSION_DISTINTA | equivalente |
| `20261120120000_genesis_training_performance_contract_pb.sql` | 20261129025053 | VERSION_DISTINTA | equivalente |
| `20261125120000_genesis_training_substitution_d4.sql` | 20261129025055 | VERSION_DISTINTA | equivalente |
| `20261127224047_womens_performance.sql` | 20261127223532 | VERSION_DISTINTA | difiere |
| `20261128022450_nutrition_survey.sql` | 20261128022212 | VERSION_DISTINTA | equivalente |
| `20261128040044_platform_signature.sql` | 20261128035227 | VERSION_DISTINTA | equivalente |
| `20261128043801_optional_onboarding_photos.sql` | 20261128043106 | VERSION_DISTINTA | difiere |
| `20261128051630_profile_notification_events.sql` | 20261128045538 | VERSION_DISTINTA | equivalente |
| `20261128051632_push_dispatch_schedule.sql` | 20261128050007 | VERSION_DISTINTA | difiere |
| `20261128051633_coach_shortcut.sql` | 20261128050837 | VERSION_DISTINTA | equivalente |
| `20261128051634_goal_change_review.sql` | 20261128050838 | VERSION_DISTINTA | difiere |
| `20261128051930_review_workflow_continuity.sql` | 20261128051929 | VERSION_DISTINTA | equivalente |
| `20261128120000_genesis_program_renewal_close_expired.sql` | 20261129025056 | VERSION_DISTINTA | equivalente |
| `20261129023536_audit_p0_integrity_guards.sql` | 20261129023902 | VERSION_DISTINTA | equivalente |
| `20261129024113_discipline_prescribed_meals_integrity.sql` | 20261129024629 | VERSION_DISTINTA | equivalente |
| `20261129025406_discipline_effective_plan_guard.sql` | 20261129025440 | VERSION_DISTINTA | equivalente |
| `20261129034959_nutrition_weekly_proposals.sql` | 20261129052501 | VERSION_DISTINTA | equivalente |
| `20261129040147_womens_performance_insight_sharing.sql` | 20261129052502 | VERSION_DISTINTA | equivalente |
| `20261129041502_nutrition_verified_food_catalog.sql` | 20261129052504 | VERSION_DISTINTA | equivalente |
| `20261129044929_nutrition_catalog_allergen_tags.sql` | 20261129052505 | VERSION_DISTINTA | equivalente |
| `20261130025015_protocol_reevaluation.sql` | 20261130025631 | VERSION_DISTINTA | difiere |
| `20261130120000_genesis_athlete_nominal_invitation.sql` | 20261129025057 | VERSION_DISTINTA | equivalente |
| `20261130160000_genesis_f0_plan_caps_permissions.sql` | 20261130160000 | IGUAL | equivalente |

## Solo en el remoto

| Versión remota | Nombre | Sentencias | Relación probable en main | Primera línea |
|---|---|---|---|---|
| 20261127210225 | `genesis_f5_review_base_chunks_06_to_08` | 1 | — | SET check_function_bodies = false; |
| 20261127210325 | `genesis_f5_review_base_permissions_and_services` | 1 | — | SET LOCAL search_path = public, extensions; |
| 20261127223830 | `womens_performance_revoke_on_profile_change` | 1 | `20261127224047_womens_performance.sql`, `20261129040147_womens_performance_insight_sharing.sql` | create function private.revoke_womens_performance_on_profile_change() |
| 20261128050337 | `push_dispatch_in_memory` | 1 | `20261128051632_push_dispatch_schedule.sql` | begin; |
| 20261128051602 | `goal_change_owner_guard` | 1 | `20261128051634_goal_change_review.sql` | create or replace function private.genesis_guard_athlete_goal_change() returns trigger lan |
| 20261130170000 | `genesis_onboarding_optional_photos_restore` | 1 | `20260827022000_genesis_onboarding_authority_guard_002b6a2a.sql`, `20260829205000_genesis_onboarding_private_paths_002b6a2b.sql` | -- GENESIS OS — Corrección del alta: fotos iniciales opcionales (regresión) y texto del av |

«Contenido difiere» significa que el texto normalizado del archivo no coincide con las sentencias registradas en el remoto.
Causas habituales: una migración aplicada en dos partes (ver «Relación probable»), un archivo editado después de
aplicarse o una aplicación por API con el texto ajustado. Hay que revisarlas una a una antes de cualquier reparación.
Las dos `genesis_f5_review_base_*` son la carga del esquema base (P3-base) del proyecto de revisión y no tienen archivo en `main`.
`20261130170000_genesis_onboarding_optional_photos_restore` tiene su archivo en la rama `fix/alta-fotos-opcionales`, no en esta;
la «relación probable» de esa fila es solo coincidencia de prefijo. Deja de ser «solo remota» cuando esa rama se integre.

## Propuesta de reconciliación (NO ejecutada)

Opción A — alinear el remoto con los archivos de `main` (reescribe solo el historial, no el esquema):

```
supabase migration repair --linked --status reverted 20261129025052   # genesis_training_performance_required_fields_pa
supabase migration repair --linked --status applied  20261110120000   # genesis_training_performance_required_fields_pa
supabase migration repair --linked --status reverted 20261129025053   # genesis_training_performance_contract_pb
supabase migration repair --linked --status applied  20261120120000   # genesis_training_performance_contract_pb
supabase migration repair --linked --status reverted 20261129025055   # genesis_training_substitution_d4
supabase migration repair --linked --status applied  20261125120000   # genesis_training_substitution_d4
supabase migration repair --linked --status reverted 20261127223532   # womens_performance
supabase migration repair --linked --status applied  20261127224047   # womens_performance
supabase migration repair --linked --status reverted 20261128022212   # nutrition_survey
supabase migration repair --linked --status applied  20261128022450   # nutrition_survey
supabase migration repair --linked --status reverted 20261128035227   # platform_signature
supabase migration repair --linked --status applied  20261128040044   # platform_signature
supabase migration repair --linked --status reverted 20261128043106   # optional_onboarding_photos
supabase migration repair --linked --status applied  20261128043801   # optional_onboarding_photos
supabase migration repair --linked --status reverted 20261128045538   # profile_notification_events
supabase migration repair --linked --status applied  20261128051630   # profile_notification_events
supabase migration repair --linked --status reverted 20261128050007   # push_dispatch_schedule
supabase migration repair --linked --status applied  20261128051632   # push_dispatch_schedule
supabase migration repair --linked --status reverted 20261128050837   # coach_shortcut
supabase migration repair --linked --status applied  20261128051633   # coach_shortcut
supabase migration repair --linked --status reverted 20261128050838   # goal_change_review
supabase migration repair --linked --status applied  20261128051634   # goal_change_review
supabase migration repair --linked --status reverted 20261128051929   # review_workflow_continuity
supabase migration repair --linked --status applied  20261128051930   # review_workflow_continuity
supabase migration repair --linked --status reverted 20261129025056   # genesis_program_renewal_close_expired
supabase migration repair --linked --status applied  20261128120000   # genesis_program_renewal_close_expired
supabase migration repair --linked --status reverted 20261129023902   # audit_p0_integrity_guards
supabase migration repair --linked --status applied  20261129023536   # audit_p0_integrity_guards
supabase migration repair --linked --status reverted 20261129024629   # discipline_prescribed_meals_integrity
supabase migration repair --linked --status applied  20261129024113   # discipline_prescribed_meals_integrity
supabase migration repair --linked --status reverted 20261129025440   # discipline_effective_plan_guard
supabase migration repair --linked --status applied  20261129025406   # discipline_effective_plan_guard
supabase migration repair --linked --status reverted 20261129052501   # nutrition_weekly_proposals
supabase migration repair --linked --status applied  20261129034959   # nutrition_weekly_proposals
supabase migration repair --linked --status reverted 20261129052502   # womens_performance_insight_sharing
supabase migration repair --linked --status applied  20261129040147   # womens_performance_insight_sharing
supabase migration repair --linked --status reverted 20261129052504   # nutrition_verified_food_catalog
supabase migration repair --linked --status applied  20261129041502   # nutrition_verified_food_catalog
supabase migration repair --linked --status reverted 20261129052505   # nutrition_catalog_allergen_tags
supabase migration repair --linked --status applied  20261129044929   # nutrition_catalog_allergen_tags
supabase migration repair --linked --status reverted 20261130025631   # protocol_reevaluation
supabase migration repair --linked --status applied  20261130025015   # protocol_reevaluation
supabase migration repair --linked --status reverted 20261129025057   # genesis_athlete_nominal_invitation
supabase migration repair --linked --status applied  20261130120000   # genesis_athlete_nominal_invitation
```

Las versiones solo remotas no tienen archivo en `main`: antes de marcarlas como revertidas hay que decidir si se
incorporan como archivos (`supabase db pull` o copia de sus sentencias) o si su efecto ya está cubierto por migraciones
posteriores. Hacerlo a ciegas dejaría el historial sin rastro de cambios que sí existen en el esquema.

Opción B — no tocar el historial del proyecto de revisión (desechable) y reconciliar solo cuando se decida publicar en
producción, verificando allí `supabase migration list --linked` en una copia de trabajo enlazada a producción.
