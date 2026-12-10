# Copia del motor para funciones Edge (F7.6 y F8)

Generada por `node tools/engine-sync.mjs` a partir de `src/`. **No se edita a mano**: `npm run verify` falla si difiere.
La usa `supabase/functions/genesis-program-drafts` para preparar borradores con el mismo código que el navegador, y las
funciones de correo de F8 (`genesis-email-dispatch`, `genesis-email-unsubscribe`, `genesis-email-webhook`) para
renderizar, simular o enviar y verificar firmas con el mismo código que la vista previa del Centro de mando.

- `data/coachExerciseCatalog.js`
- `services/nutritionPlanService.js`
- `services/nutritionProposalService.js`
- `utils/TrainerProEngine.js`
- `utils/coachRoutineDraft.js`
- `utils/emailTemplates.js`
- `utils/emailTransport.js`
- `utils/emailWebhook.js`
- `utils/goalContract.js`
- `utils/instagramHandle.js`
- `utils/legacyFoodPreferences.js`
- `utils/nutritionCatalog.js`
- `utils/nutritionFoodCatalog.js`
- `utils/nutritionOptimizer.js`
- `utils/nutritionProposal.js`
- `utils/nutritionRules.js`
- `utils/nutritionSlots.js`
- `utils/themePresets.js`
- `utils/themeTokens.js`
- `utils/trainingDraftEngine.js`
