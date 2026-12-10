// F6.4 · ZIP opcional de alta y progreso con las lecturas que ya tiene quien lo pide (URLs firmadas de su propio acceso).
// La construcción y la verificación están en utils/progressZip.js. Es una copia: no autoriza borrar nada.
import { createEvidenceSignedUrl } from './evidenceStorageService';
import { buildProgressZip as buildZip } from '../utils/progressZip.js';

export { progressZipEntries } from '../utils/progressZip.js';

async function fetchSignedBytes(path) {
  const { signedUrl } = await createEvidenceSignedUrl(path);
  if (!signedUrl) throw new Error('SIGNED_URL_MISSING');
  const response = await fetch(signedUrl);
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export function buildProgressZip({ photoSets, fetchBytes = fetchSignedBytes, now, concurrency } = {}) {
  return buildZip({ photoSets, fetchBytes, now, concurrency });
}
