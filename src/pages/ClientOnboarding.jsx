import { uiText } from '../i18n/interfaceText.js';
import { useLocale } from '../contexts/LocaleContext.jsx';
import { useTheme } from '../contexts/ThemeContext';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { invokeAthleteBoundary } from '../services/athleteBoundaryService';
import { clearStashedInviteCode, isCoachAthleteInvitationsEnabled, takeStashedInviteCode } from '../utils/invitationFlags';
import { goalLabel, goalNeedsClarification, goalOptions, preselectableGoalCode } from '../utils/goalContract.js';
import { preparePhotoForUpload, storageAttributesFor } from '../services/photoCompressionService.js';
import { PhotoCompressionError, compressionErrorMessage } from '../utils/imageCompression.js';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Loader2,
  LogOut,
  Scale,
} from 'lucide-react';
import {
  centimetersToFeetInches,
  feetInchesToCentimeters,
  formatMeasurementInput,
  kilogramsToPounds,
  poundsToKilograms,
} from '../core/measurementUnits';

const DRAFT_SAVE_DELAY_MS = 800;

const asDraftInteger = (value) => {
  if (value === '' || value === null || value === undefined) return null;

  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
};

const asDraftNumber = (value) => {
  if (value === '' || value === null || value === undefined) return null;

  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
};

function PhotoSlot({ label, path, uploading, onSelect }) {
  const { locale } = useLocale();
  return (
    <div className="bg-black border border-neutral-800 rounded-2xl p-3 text-center flex flex-col items-center">
      <span className="text-[9px] font-black uppercase text-neutral-400 mb-2">
        {label}
      </span>

      <label
        className={
          'w-full aspect-[3/4] rounded-xl border-2 border-dashed flex flex-col items-center justify-center cursor-pointer transition-colors ' +
          (path
            ? 'border-green-500 bg-green-500/10'
            : 'border-neutral-700 bg-neutral-900 hover:border-amber-500')
        }
      >
        {uploading ? (
          <Loader2 size={20} className="text-amber-500 animate-spin" />
        ) : path ? (
          <CheckCircle2 size={24} className="text-green-500" />
        ) : (
          <Camera size={20} className="text-neutral-500" />
        )}

        <span className="text-[8px] font-mono text-neutral-400 mt-1">
          {uploading ? uiText("Guardando...", locale) : path ? uiText("Cargada", locale) : uiText("Seleccionar", locale)}
        </span>

        <input
          type="file"
          accept="image/*"
          onChange={onSelect}
          disabled={uploading}
          className="hidden"
        />
      </label>
    </div>
  );
}

export default function ClientOnboarding() {
  const { locale, setLocale } = useLocale();
  const { theme } = useTheme();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [athleteProfileId, setAthleteProfileId] = useState(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftStatus, setDraftStatus] = useState(
    'Restaurando tu progreso seguro...'
  );
  const [uploadingView, setUploadingView] = useState(null);
  const [completed, setCompleted] = useState(false);

  const [step, setStep] = useState(1);
  const [coachCode, setCoachCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  const [gender, setGender] = useState('Masculino');
  // Sin objetivo preseleccionado: el atleta elige uno de los cuatro códigos (no se presupone una intención).
  const [goal, setGoal] = useState('');
  // Objetivo de un borrador anterior que no tiene correspondencia inequívoca: se muestra para que el atleta elija.
  const [draftGoalToClarify, setDraftGoalToClarify] = useState(null);
  const [injuries, setInjuries] = useState('');
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [photosDeferred, setPhotosDeferred] = useState(false);
  const [skipDialogOpen, setSkipDialogOpen] = useState(false);
  const skipDialogRef = useRef(null);
  const [frontPath, setFrontPath] = useState(null);
  const [sidePath, setSidePath] = useState(null);
  const [backPath, setBackPath] = useState(null);
  const preferredLocale = locale;
  const [unitSystem, setUnitSystem] = useState('METRIC');
  const [heightFeet, setHeightFeet] = useState('');
  const [heightInches, setHeightInches] = useState('');
  const photoCount = [frontPath, sidePath, backPath].filter(Boolean).length;
  useEffect(() => {
    const dialog = skipDialogRef.current;
    if (!dialog) return;
    if (skipDialogOpen && !dialog.open) dialog.showModal();
    if (!skipDialogOpen && dialog.open) dialog.close();
  }, [skipDialogOpen]);

  const getCanonicalWeight = useCallback(() => {
    const parsed = asDraftNumber(weight);
    if (parsed === null) return null;
    return unitSystem === 'IMPERIAL' ? poundsToKilograms(parsed) : parsed;
  }, [unitSystem, weight]);

  const getCanonicalHeight = useCallback(() => {
    if (unitSystem === 'IMPERIAL') {
      return feetInchesToCentimeters(heightFeet, heightInches);
    }

    return asDraftNumber(height);
  }, [height, heightFeet, heightInches, unitSystem]);

  const handleUnitSystemChange = (nextUnitSystem) => {
    if (nextUnitSystem === unitSystem) return;

    const canonicalWeight = getCanonicalWeight();
    const canonicalHeight = getCanonicalHeight();

    setUnitSystem(nextUnitSystem);

    if (canonicalWeight !== null) {
      setWeight(
        nextUnitSystem === 'IMPERIAL'
          ? formatMeasurementInput(kilogramsToPounds(canonicalWeight))
          : formatMeasurementInput(canonicalWeight)
      );
    }

    if (nextUnitSystem === 'METRIC') {
      setHeight(
        canonicalHeight === null
          ? ''
          : formatMeasurementInput(canonicalHeight, 0)
      );
      setHeightFeet('');
      setHeightInches('');
      return;
    }

    const imperialHeight = centimetersToFeetInches(canonicalHeight);
    setHeight('');
    setHeightFeet(imperialHeight ? imperialHeight.feet.toString() : '');
    setHeightInches(imperialHeight ? imperialHeight.inches.toString() : '');
  };

  const buildDraft = useCallback(
    (overrides = {}) => ({
      step: overrides.step ?? step,
      coachCode: (overrides.coachCode ?? coachCode).trim().toUpperCase() || null,
      fullName: (overrides.fullName ?? fullName).trim() || null,
      age: asDraftInteger(overrides.age ?? age),
      weight:
        overrides.weight === undefined
          ? getCanonicalWeight()
          : asDraftNumber(overrides.weight),
      height:
        overrides.height === undefined
          ? getCanonicalHeight()
          : asDraftNumber(overrides.height),
      gender: overrides.gender ?? gender ?? null,
      goal: overrides.goal ?? goal ?? null,
      injuries: (overrides.injuries ?? injuries).trim() || null,
      legalAccepted: (overrides.legalAccepted ?? legalAccepted) === true,
      frontPath: overrides.frontPath ?? frontPath ?? null,
      sidePath: overrides.sidePath ?? sidePath ?? null,
      backPath: overrides.backPath ?? backPath ?? null,
    }),
    [
      step,
      coachCode,
      fullName,
      age,
      gender,
      goal,
      injuries,
      legalAccepted,
      frontPath,
      sidePath,
      backPath,
      getCanonicalWeight,
      getCanonicalHeight,
    ]
  );

  useEffect(() => {
    let active = true;

    const restoreDraft = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        navigate('/');
        return;
      }

      try {
        const {
          data: athleteProfile,
          error: athleteError,
        } = await supabase
          .from('athletes_profile')
          .select('id')
          .eq('user_id', session.user.id)
          .single();

        if (athleteError || !athleteProfile?.id) {
          throw new Error('No se encontró tu perfil base en Genesis.');
        }

        if (!active) return;

        setCurrentUser(session.user);
        setAthleteProfileId(athleteProfile.id);

        const draftResponse = await invokeAthleteBoundary(
          'GET_ONBOARDING_DRAFT'
        );

        if (!active) return;

        const draft = draftResponse.draft;

        if (draft) {
          setStep(draft.step);
          setPhotosDeferred(draft.step >= 4 && ![draft.frontPath, draft.sidePath, draft.backPath].every(Boolean));
          setCoachCode(draft.coachCode || (isCoachAthleteInvitationsEnabled() ? takeStashedInviteCode() : null) || '');
          setFullName(draft.fullName || '');
          setAge(draft.age?.toString() || '');
          setWeight(draft.weight?.toString() || '');
          setHeight(draft.height?.toString() || '');
          setGender(draft.gender || 'Masculino');
          setGoal(preselectableGoalCode(draft.goal));
          setDraftGoalToClarify(goalNeedsClarification(draft.goal) ? draft.goal : null);
          setInjuries(draft.injuries || '');
          setLegalAccepted(draft.legalAccepted === true);
          setFrontPath(draft.frontPath || null);
          setSidePath(draft.sidePath || null);
          setBackPath(draft.backPath || null);
          setDraftStatus('Tu progreso guardado fue restaurado.');
        } else {
          // Enlace de invitación del coach (compuerta F1.4): precarga el código guardado por el registro, sin mostrarlo en la URL.
          const invitedCode = isCoachAthleteInvitationsEnabled() ? takeStashedInviteCode() : null;
          if (invitedCode) setCoachCode(invitedCode);
          setDraftStatus('Tu progreso se guardará automáticamente.');
        }
      } catch (err) {
        console.error('Genesis onboarding draft restore:', err);

        if (active) {
          setDraftStatus(
            'No se pudo restaurar el borrador. Revisa tu conexión antes de continuar.'
          );
        }
      } finally {
        if (active) setDraftReady(true);
      }
    };

    void restoreDraft();

    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    if (
      !draftReady ||
      !currentUser?.id ||
      !athleteProfileId ||
      loading ||
      uploadingView ||
      completed
    ) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          setDraftStatus('Guardando progreso...');
          await invokeAthleteBoundary('SAVE_ONBOARDING_DRAFT', {
            draft: buildDraft(),
          });
          setDraftStatus('Progreso guardado.');
        } catch (err) {
          console.error('Genesis onboarding draft save:', err);
          setDraftStatus(
            'No se pudo guardar este cambio. Revisa tu conexión antes de salir.'
          );
        }
      })();
    }, DRAFT_SAVE_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    draftReady,
    currentUser,
    athleteProfileId,
    loading,
    uploadingView,
    completed,
    buildDraft,
  ]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate('/');
  };

  // Solo sube fotos ya preparadas (comprimidas y verificadas): extensión y tipo de contenido salen del archivo preparado.
  const uploadPhotoToStorage = async (file, viewName) => {
    const { extension: fileExt, contentType } = storageAttributesFor(file);

    if (!fileExt || !athleteProfileId) {
      throw new Error('No fue posible preparar la fotografía para guardarla.');
    }

    const filePath =
      athleteProfileId +
      '/week_0/' +
      viewName +
      '/' +
      Date.now() +
      '_' +
      crypto.randomUUID() +
      '.' +
      fileExt;

    const { error } = await supabase.storage
      .from('athlete_evidence')
      .upload(filePath, file, { upsert: false, contentType });

    if (error) throw error;

    return filePath;
  };

  const saveDraft = async (overrides = {}) =>
    invokeAthleteBoundary('SAVE_ONBOARDING_DRAFT', {
      draft: buildDraft(overrides),
    });

  const handleInvitationStep = async (event) => {
    event.preventDefault();

    const code = coachCode.trim().toUpperCase();

    if (!code) {
      alert(uiText("Debes ingresar el código de invitación proporcionado por tu Coach.", locale));
      return;
    }

    setLoading(true);

    try {
      await invokeAthleteBoundary('RESOLVE_COACH_INVITE', { code });
      setCoachCode(code);
      setStep(2);
    } catch (err) {
      console.error('Genesis coach invite resolution:', err);
      alert(uiText("❌ Error: ", locale) + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePhotoSelection = async (event, viewName) => {
    const file = event.target.files?.[0] || null;

    event.target.value = '';

    if (!file) return;

    setPhotosDeferred(false);
    setUploadingView(viewName);
    setDraftStatus('Optimizando la fotografía en tu dispositivo...');

    try {
      const prepared = await preparePhotoForUpload(file, 'PHYSIQUE');
      setDraftStatus('Guardando fotografía de forma privada...');
      const photoPath = await uploadPhotoToStorage(prepared.file, viewName);

      await saveDraft({
        frontPath: viewName === 'front' ? photoPath : frontPath,
        sidePath: viewName === 'side' ? photoPath : sidePath,
        backPath: viewName === 'back' ? photoPath : backPath,
      });

      if (viewName === 'front') setFrontPath(photoPath);
      if (viewName === 'side') setSidePath(photoPath);
      if (viewName === 'back') setBackPath(photoPath);

      setDraftStatus('Fotografía guardada. Puedes continuar cuando quieras.');
    } catch (err) {
      console.error('Genesis onboarding photo draft:', err);
      if (err instanceof PhotoCompressionError) {
        // Nada se subió: el archivo no se pudo preparar. Se explica el motivo y se puede elegir otra foto.
        alert(compressionErrorMessage(err, locale));
        setDraftStatus('La fotografía no se subió. Elige otra e inténtalo de nuevo.');
      } else {
        alert(uiText("❌ Error: ", locale) + err.message);
        setDraftStatus('No se pudo guardar la fotografía. Intenta nuevamente.');
      }
    } finally {
      setUploadingView(null);
    }
  };

  const handleCompleteOnboarding = async (event) => {
    event.preventDefault();

    if (!goal) {
      setStep(2);
      alert(uiText("Elige tu objetivo antes de continuar.", locale));
      return;
    }

    if (photoCount < 3 && !photosDeferred) {
      setStep(3);
      setSkipDialogOpen(true);
      return;
    }

    if (!legalAccepted) {
      alert(
        uiText("⚠️ ALERTA LEGAL: Debes aceptar los Términos de Servicio para continuar.", locale)
      );
      return;
    }

    setLoading(true);

    try {
      const code = coachCode.trim().toUpperCase();

      if (!code || !currentUser?.id) {
        throw new Error('Tu sesión o código de invitación no pudo ser validado.');
      }

      const canonicalWeight = getCanonicalWeight();
      const canonicalHeight = getCanonicalHeight();

      if (
        canonicalWeight === null ||
        canonicalHeight === null ||
        canonicalWeight <= 0 ||
        canonicalHeight <= 0
      ) {
        throw new Error('Ingresa peso y altura válidos antes de continuar.');
      }

      const { error: preferenceError } = await supabase
        .from('user_preferences')
        .upsert(
          {
            user_id: currentUser.id,
            preferred_locale: preferredLocale,
            preferred_unit_system: unitSystem,
          },
          { onConflict: 'user_id' }
        );

      if (preferenceError) throw preferenceError;

      const onboardingResult = await invokeAthleteBoundary(
        'COMPLETE_ONBOARDING',
        {
          code,
          fullName: fullName.trim(),
          age: Number.parseInt(age, 10),
          weight: canonicalWeight,
          height: canonicalHeight,
          gender,
          goal,
          injuries: injuries.trim() || 'Ninguna',
          frontPath,
          sidePath,
          backPath,
          legalAccepted,
          photosDeferred,
        }
      );

      setCompleted(true);
      clearStashedInviteCode();

      console.log('Genesis onboarding completed:', {
        athleteId: onboardingResult.athlete_id,
        coachId: onboardingResult.coach_id,
        plan: onboardingResult.athlete_plan,
      });

      alert(
        uiText("✅ Contrato firmado y datos registrados con éxito. Redirigiendo a tu Portal...", locale)
      );

      navigate('/client');
    } catch (err) {
      console.error('Client onboarding error:', err);
      alert(uiText("❌ Error: ", locale) + err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!draftReady) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center p-4">
        <div className="flex items-center gap-3 text-sm font-mono text-neutral-300">
          <Loader2 size={18} className="animate-spin text-amber-500" />{uiText("Restaurando tu configuración segura...", locale)}</div>
      </div>
    );
  }

  const stepTitle =
    step === 1
      ? 'Tu Invitación'
      : step === 2
        ? 'Métricas Clínicas'
        : step === 3
          ? 'Fotos Semanales'
          : 'Contrato Legal';

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center p-4 font-sans selection:bg-amber-500/30">
      <div className="w-full max-w-lg bg-[#111] border border-neutral-800 rounded-3xl p-8 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500 opacity-5 rounded-full blur-3xl pointer-events-none -translate-y-1/2 translate-x-1/3" />

        <div className="flex justify-between items-center mb-6 border-b border-neutral-800/60 pb-4 relative z-20">
          <div className="flex items-center gap-2">
            {(theme.logoUrl || theme.showPlatformSignature !== false) && <img src={theme.logoUrl || '/genesis-transformation.svg'} alt="" className="w-10 h-10 object-contain" />}
            <span className="text-xs font-black uppercase tracking-widest text-neutral-300">
              {theme.coachBrandName || uiText("Genesis OS", locale)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 text-xs text-neutral-400 hover:text-red-400 transition-colors font-mono bg-neutral-900/50 px-3 py-1.5 rounded-lg border border-neutral-800"
          >
            <LogOut size={14} />{uiText("Cerrar Sesión", locale)}</button>
        </div>

        <div className="text-center mb-4 relative z-10">
          <h1 className="text-2xl font-black uppercase tracking-widest">{uiText("Configuración Inicial", locale)}</h1>
          <p className="text-xs text-neutral-500 font-mono mt-2">{uiText("Paso ", locale)}{step}{uiText(" de 4: ", locale)}{uiText(stepTitle, locale)}
          </p>
        </div>

        <p className="text-center text-[10px] font-mono text-neutral-500 mb-5">
          {uiText(draftStatus, locale)}
        </p>

        <dialog ref={skipDialogRef} onCancel={() => setSkipDialogOpen(false)} aria-labelledby="photo-choice-title" className="genesis-photo-choice">
          <h2 id="photo-choice-title" className="text-xl font-black">{uiText("El cambio se demuestra con constancia.", locale)}</h2>
          <p className="mt-4 text-sm leading-relaxed">{uiText("Las fotos ayudan a tu entrenador a comparar cambios visibles, pero compartirlas es tu decisión y tu privacidad se respeta.", locale)}</p>
          <p className="mt-3 text-sm leading-relaxed">{uiText("Si hoy las omites, registra tu peso, tus sesiones y tus hábitos con constancia. Sin registros, será más difícil evaluar tu progreso y ajustar el plan.", locale)}</p>
          {photoCount > 0 && <p className="mt-3 text-xs">{uiText("Las ", locale)}{photoCount}{uiText(" fotos que ya compartiste se conservarán.", locale)}</p>}
          <div className="mt-6 flex flex-col gap-3">
            <button type="button" onClick={() => { setPhotosDeferred(true); setSkipDialogOpen(false); setStep(4); }} className="genesis-brand-button rounded-xl px-4 py-3 font-bold">{photoCount ? uiText("Continuar con estas fotos", locale) : uiText("Continuar sin fotos", locale)}</button>
            <button type="button" onClick={() => setSkipDialogOpen(false)} className="rounded-xl border border-current/30 px-4 py-3">{uiText("Volver a las fotos", locale)}</button>
          </div>
        </dialog>

        <form
          onSubmit={
            step === 1
              ? handleInvitationStep
              : step === 2
                ? (event) => {
                    event.preventDefault();
                    setStep(3);
                  }
                : step === 3
                  ? (event) => {
                      event.preventDefault();
                      if (photoCount === 3) setStep(4);
                      else setSkipDialogOpen(true);
                    }
                  : handleCompleteOnboarding
          }
          className="space-y-5 relative z-10"
        >
          {step === 1 && (
            <div className="space-y-4 animate-in fade-in slide-in-from-right-4 duration-500">
              <div>
                <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Código de Invitación del Coach", locale)}</label>
                <input
                  type="text"
                  value={coachCode}
                  onChange={(event) =>
                    setCoachCode(event.target.value.toUpperCase())
                  }
                  required
                  placeholder={uiText("Ej: PRO-123456", locale)}
                  className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm font-mono text-amber-500 outline-none focus:border-amber-500 uppercase"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Nombre Completo Real", locale)}</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  required
                  placeholder={uiText("Nombre y Apellido", locale)}
                  className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Edad", locale)}</label>
                  <input
                    type="number"
                    value={age}
                    onChange={(event) => setAge(event.target.value)}
                    required
                    min="14"
                    max="99"
                    placeholder="25"
                    className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Género Biológico", locale)}</label>
                  <select
                    value={gender}
                    onChange={(event) => setGender(event.target.value)}
                    className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                  >
                    <option value="Masculino">{uiText("Masculino", locale)}</option>
                    <option value="Femenino">{uiText("Femenino", locale)}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Idioma / Language", locale)}</label>
                  <select
                    value={preferredLocale}
                    onChange={(event) => void setLocale(event.target.value)}
                    className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                  >
                    <option value="es">{uiText("Español", locale)}</option>
                    <option value="en">{uiText("English", locale)}</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Medidas / Units", locale)}</label>
                  <select
                    value={unitSystem}
                    onChange={(event) => handleUnitSystemChange(event.target.value)}
                    className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                  >
                    <option value="METRIC">{uiText("Métrico (kg / cm)", locale)}</option>
                    <option value="IMPERIAL">{uiText("American (lb / ft)", locale)}</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-amber-500 hover:bg-amber-400 text-black font-black uppercase text-xs tracking-widest py-4 rounded-xl transition-all flex items-center justify-center gap-2 mt-4 shadow-lg disabled:opacity-40"
              >
                {loading ? <Loader2 size={16} className="animate-spin" /> : null}{uiText("Siguiente", locale)}<ArrowRight size={16} />
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 animate-in fade-in slide-in-from-right-4 duration-500">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">
                    {unitSystem === 'IMPERIAL' ? uiText("Weight (lb)", locale) : uiText("Peso (kg)", locale)}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={weight}
                    onChange={(event) => setWeight(event.target.value)}
                    required
                    placeholder={unitSystem === 'IMPERIAL' ? '155.4' : '70.5'}
                    className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                  />
                </div>

                {unitSystem === 'IMPERIAL' ? (
                  <div>
                    <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Height (ft / in)", locale)}</label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={heightFeet}
                        onChange={(event) => setHeightFeet(event.target.value)}
                        required
                        min="1"
                        max="8"
                        placeholder="5"
                        aria-label={uiText("Feet", locale)}
                        className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                      />
                      <input
                        type="number"
                        value={heightInches}
                        onChange={(event) => setHeightInches(event.target.value)}
                        required
                        min="0"
                        max="11"
                        placeholder="9"
                        aria-label={uiText("Inches", locale)}
                        className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Altura (cm)", locale)}</label>
                    <input
                      type="number"
                      value={height}
                      onChange={(event) => setHeight(event.target.value)}
                      required
                      placeholder="175"
                      className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                    />
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="onboarding-goal" className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Objetivo Físico", locale)}</label>
                <select
                  id="onboarding-goal"
                  data-testid="onboarding-goal"
                  required
                  value={goal}
                  onChange={(event) => { setGoal(event.target.value); setDraftGoalToClarify(null); }}
                  className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-sm text-white outline-none focus:border-amber-500"
                >
                  <option value="" disabled>{uiText("Selecciona un objetivo", locale)}</option>
                  {goalOptions(locale).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                {draftGoalToClarify && <p role="note" className="mt-2 text-xs text-neutral-300">{uiText("Tu borrador anterior indicaba: ", locale)}«{goalLabel(draftGoalToClarify, locale)}»{uiText(". Elige el objetivo que mejor lo describe.", locale)}</p>}
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-neutral-500 block mb-1">{uiText("Lesiones o Patologías (Opcional)", locale)}</label>
                <textarea
                  value={injuries}
                  onChange={(event) => setInjuries(event.target.value)}
                  className="w-full bg-black border border-neutral-800 rounded-xl p-3 text-xs font-mono text-white outline-none h-16 resize-none focus:border-amber-500"
                  placeholder={uiText("Ej: Dolor en rodilla derecha, asma...", locale)}
                />
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="w-1/3 bg-neutral-900 text-neutral-400 font-bold uppercase text-[10px] py-4 rounded-xl hover:text-white transition-colors"
                >{uiText("Atrás", locale)}</button>
                <button
                  type="submit"
                  className="w-2/3 bg-amber-500 hover:bg-amber-400 text-black font-black uppercase text-[10px] tracking-widest py-4 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg"
                >{uiText("Siguiente", locale)}<ArrowRight size={16} />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5 animate-in fade-in slide-in-from-right-4 duration-500">
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-start gap-3">
                <AlertTriangle
                  size={20}
                  className="text-amber-500 shrink-0 mt-0.5"
                />
                <p className="text-[11px] text-amber-200/90 font-mono leading-relaxed">
                  <strong>{uiText("Tu punto de partida, a tu ritmo.", locale)}</strong>{uiText(" Las fotos son opcionales y privadas. Ayudan a tu entrenador a comparar cambios visibles; también puedes avanzar con tu peso, tus sesiones y tus hábitos.", locale)}</p>
              </div>

              {photoCount < 3 && <button type="button" disabled={uploadingView !== null} onClick={() => setSkipDialogOpen(true)}
                className="w-full rounded-2xl border border-current/30 p-4 text-left hover:bg-white/5 disabled:opacity-50" data-testid="defer-onboarding-photos">
                <strong className="block text-sm text-white">{photoCount ? uiText("Continuar con estas fotos", locale) : uiText("Omitir por ahora", locale)}</strong>
                <span className="mt-1 block text-xs text-neutral-400">{uiText("Podrás compartir nuevos registros más adelante. ", locale)}{photoCount}{uiText("/3 fotos registradas.", locale)}</span>
              </button>}

              <div className="grid grid-cols-3 gap-3">
                <PhotoSlot
                  label={uiText("1. Frente", locale)}
                  path={frontPath}
                  uploading={uploadingView === 'front'}
                  onSelect={(event) => {
                    void handlePhotoSelection(event, 'front');
                  }}
                />
                <PhotoSlot
                  label={uiText("2. Perfil", locale)}
                  path={sidePath}
                  uploading={uploadingView === 'side'}
                  onSelect={(event) => {
                    void handlePhotoSelection(event, 'side');
                  }}
                />
                <PhotoSlot
                  label={uiText("3. Espalda", locale)}
                  path={backPath}
                  uploading={uploadingView === 'back'}
                  onSelect={(event) => {
                    void handlePhotoSelection(event, 'back');
                  }}
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="w-1/3 bg-neutral-900 text-neutral-400 font-bold uppercase text-[10px] py-4 rounded-xl hover:text-white transition-colors"
                >{uiText("Atrás", locale)}</button>
                <button
                  type="submit"
                  disabled={
                    !frontPath ||
                    !sidePath ||
                    !backPath ||
                    uploadingView !== null
                  }
                  className="w-2/3 bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-widest text-[10px] py-4 rounded-xl transition-all shadow-[0_0_20px_rgba(245,158,11,0.3)] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >{uiText("Siguiente", locale)}<ArrowRight size={16} />
                </button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5 animate-in fade-in slide-in-from-right-4 duration-500">
              <div className="flex items-center gap-3 mb-2">
                <div className="w-10 h-10 rounded-xl bg-neutral-900 flex items-center justify-center border border-neutral-700">
                  <Scale className="text-white" size={20} />
                </div>
                <div>
                  <h2 className="text-sm font-black uppercase tracking-widest text-white">{uiText("Términos de Servicio", locale)}</h2>
                  <p className="text-[10px] text-neutral-500 font-mono">{uiText("Jurisdicción: Estado de Florida, EE.UU.", locale)}</p>
                </div>
              </div>

              {photoCount < 3 && <p role="note" className="rounded-xl border border-current/20 p-3 text-xs text-neutral-300">{uiText("Fotos iniciales: ", locale)}{photoCount}{uiText("/3. Has elegido continuar sin completarlas. Tu peso y tus datos de inicio quedarán registrados.", locale)}</p>}

              <div className="bg-black border border-neutral-800 rounded-2xl p-4 h-48 overflow-y-auto font-mono text-[10px] text-neutral-400 space-y-3 scrollbar-hide shadow-inner">
                <p>
                  <strong className="text-white">{uiText("1. MEDICAL DISCLAIMER & ASSUMPTION OF RISK", locale)}</strong>
                  <br />{uiText("The information provided by Genesis OS and its affiliated coaches is for educational and informational purposes only and is not intended as medical advice. You acknowledge that participating in exercise and diet programs involves inherent risks of physical injury. You assume all responsibility for your own health and safety.", locale)}</p>
                <p>
                  <strong className="text-white">{uiText("2. WAIVER OF LIABILITY", locale)}</strong>
                  <br />{uiText("By checking the box below, you release, waive, and discharge Genesis OS, its creators, and your assigned coach from any and all liability, claims, or causes of action arising out of or related to any loss, damage, or injury sustained while participating in the programs.", locale)}</p>
                <p>
                  <strong className="text-white">{uiText("3. NO REFUND POLICY (TIME-BOXING)", locale)}</strong>
                  <br />{uiText("You acknowledge that all payments made to your coach or the platform are final. Programs are strictly time-boxed (e.g., 12 weeks). Pauses, extensions, or refunds are not permitted under any circumstances.", locale)}</p>
                <p>
                  <strong className="text-white">{uiText("4. GOVERNING LAW", locale)}</strong>
                  <br />{uiText("This agreement shall be governed by and construed in accordance with the laws of the State of Florida, United States, without giving effect to any principles of conflicts of law.", locale)}</p>
              </div>

              <label className="flex items-start gap-3 cursor-pointer group p-2 rounded-xl hover:bg-neutral-900/50 transition-colors">
                <div
                  className={
                    'w-5 h-5 rounded border flex items-center justify-center shrink-0 mt-0.5 transition-colors ' +
                    (legalAccepted
                      ? 'bg-amber-500 border-amber-500'
                      : 'bg-black border-neutral-700 group-hover:border-amber-500')
                  }
                >
                  {legalAccepted ? (
                    <CheckCircle2 size={14} className="text-black" />
                  ) : null}
                </div>
                <span className="text-[11px] font-mono text-neutral-300 leading-relaxed">{uiText("He leído cuidadosamente, entiendo y acepto voluntariamente el", locale)}{' '}
                  <strong>{uiText("Descargo de Responsabilidad Médica", locale)}</strong>{uiText(" y la Renuncia de Responsabilidad.", locale)}</span>
                <input
                  type="checkbox"
                  className="hidden"
                  checked={legalAccepted}
                  onChange={(event) => setLegalAccepted(event.target.checked)}
                />
              </label>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="w-1/3 bg-neutral-900 text-neutral-400 font-bold uppercase text-[10px] py-4 rounded-xl hover:text-white transition-colors"
                >{uiText("Atrás", locale)}</button>
                <button
                  type="submit"
                  disabled={loading || !legalAccepted}
                  className="w-2/3 bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-widest text-[10px] py-4 rounded-xl transition-all shadow-[0_0_20px_rgba(245,158,11,0.3)] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <>
                      <Scale size={16} />{uiText("Firmar y Acceder", locale)}</>
                  )}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
