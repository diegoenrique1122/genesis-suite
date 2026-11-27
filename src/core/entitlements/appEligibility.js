/**
 * GENESIS OS
 * APP ELIGIBILITY
 */


function normalizeGender(gender) {

  if (!gender) {
    return null;
  }

  const normalized = String(gender)
    .trim()
    .toUpperCase();


  if (
    normalized === 'FEMALE' ||
    normalized === 'FEMENINO' ||
    normalized === 'MUJER'
  ) {
    return 'FEMALE';
  }


  if (
    normalized === 'MALE' ||
    normalized === 'MASCULINO' ||
    normalized === 'HOMBRE'
  ) {
    return 'MALE';
  }


  return normalized;
}


/** Women's Performance is reserved for an eligible athlete account. */
export function canUseHormonal({
  role,
  mode,
  plan,
  gender,
}) {

  const normalizedGender =
    normalizeGender(gender);


  return (
    role === 'ATHLETE' &&
    mode === 'ATHLETE' &&
    plan === 'ELITE' &&
    normalizedGender === 'FEMALE'
  );
}


export {
  normalizeGender,
};