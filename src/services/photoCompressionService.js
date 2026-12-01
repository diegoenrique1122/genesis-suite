// F1 · Compresión de fotos del atleta: EJECUCIÓN EN EL NAVEGADOR (decodificar, dibujar, codificar y liberar recursos).
// Las decisiones (tipos, límites, tamaño, formato, nombre, qué subir) están en src/utils/imageCompression.js.
//
// Puntos de uso: fotos iniciales del alta, fotos de progreso y evidencia de comidas. No se usa para logos ni avatares.
// - Lee la cabecera antes de decodificar (tipo real y dimensiones declaradas).
// - Decodifica con orientación aplicada (createImageBitmap «from-image» o <img>), dibuja a la medida planificada y codifica.
// - WebP preferido; si el navegador no produce WebP de verdad (blob.type distinto), JPEG como alternativa verificada.
// - Comprueba la salida por sus bytes (tipo y dimensiones) antes de devolverla; redibujar los píxeles no copia EXIF/GPS.
// - Libera ImageBitmap, Canvas y object URLs en todos los caminos.
import {
  COMPRESSION_ERRORS,
  COMPRESSION_PROFILES,
  INPUT_LIMITS,
  OUTPUT_TYPES,
  PhotoCompressionError,
  chooseUpload,
  compressionSummary,
  isImageComplete,
  outputFileName,
  planDimensions,
  readImageHeader,
  validatePhotoInput,
  withinPixelLimits,
} from '../utils/imageCompression.js';

const HEADER_BYTES = 1024 * 1024;
const preparedFiles = new WeakSet();

// true solo para archivos devueltos por preparePhotoForUpload (la subida rechaza cualquier otro).
export const isPreparedPhoto = (file) => Boolean(file) && preparedFiles.has(file);

async function readBytes(blob, limit) {
  return new Uint8Array(await blob.slice(0, Math.min(blob.size, limit)).arrayBuffer());
}

async function decodeImage(file, type) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close?.() };
    } catch {
      // Algunos navegadores no aceptan la opción o el tipo: se intenta con <img>, que también aplica la orientación.
    }
  }
  if (typeof Image !== 'function' || typeof URL?.createObjectURL !== 'function') {
    throw new PhotoCompressionError(COMPRESSION_ERRORS.DECODE_FAILED, 'sin decodificador');
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => { image.removeAttribute('src'); URL.revokeObjectURL(url); },
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    const heic = type === 'image/heic' || type === 'image/heif';
    throw new PhotoCompressionError(heic ? COMPRESSION_ERRORS.HEIC_NOT_DECODABLE : COMPRESSION_ERRORS.DECODE_FAILED, error?.message ?? '');
  }
}

async function encode(source, { width, height }, type, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext('2d', { alpha: type !== 'image/jpeg' });
    if (!context) return null;
    if (type === 'image/jpeg') {
      // JPEG no tiene transparencia: fondo blanco en lugar de negro.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, width, height);
    const blob = await new Promise((resolve) => {
      try { canvas.toBlob(resolve, type, quality); } catch { resolve(null); }
    });
    // Pedir WebP no garantiza obtenerlo (algunos navegadores devuelven PNG): solo cuenta si el tipo coincide.
    if (!blob || blob.type !== type || !blob.size) return null;
    const header = readImageHeader(await readBytes(blob, 64 * 1024));
    if (!header || header.type !== type || header.width !== width || header.height !== height) return null;
    return { blob, type, size: blob.size, width, height };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

// Prepara una foto para subirla. Devuelve { file, summary }. Lanza PhotoCompressionError con un código estable;
// compressionErrorMessage(código, idioma) da el texto para el usuario. Nunca devuelve el archivo original sin validar.
// options.formats permite fijar el orden de formatos (las pruebas lo usan para forzar la alternativa JPEG).
export async function preparePhotoForUpload(file, profileId, options = {}) {
  const profile = COMPRESSION_PROFILES[profileId];
  if (!profile) throw new Error(`perfil de compresión desconocido: ${profileId}`);
  if (!file || !file.size) throw new PhotoCompressionError(COMPRESSION_ERRORS.EMPTY);
  if (file.size > INPUT_LIMITS.maxBytes) throw new PhotoCompressionError(COMPRESSION_ERRORS.TOO_LARGE);

  const header = readImageHeader(await readBytes(file, HEADER_BYTES));
  const check = validatePhotoInput({ size: file.size, header });
  if (!check.ok) throw new PhotoCompressionError(check.code);
  // Integridad del archivo completo (≤ 30 MB, ya comprobado): un archivo truncado no se decodifica «a medias».
  if (!isImageComplete(await readBytes(file, file.size))) throw new PhotoCompressionError(COMPRESSION_ERRORS.INCOMPLETE);

  const decoded = await decodeImage(file, header.type);
  try {
    if (!(decoded.width > 0 && decoded.height > 0)) throw new PhotoCompressionError(COMPRESSION_ERRORS.DECODE_FAILED, 'sin dimensiones');
    if (!withinPixelLimits(decoded.width, decoded.height)) throw new PhotoCompressionError(COMPRESSION_ERRORS.DIMENSIONS_TOO_LARGE);
    const target = planDimensions(decoded, profile);
    const formats = options.formats ?? ['image/webp', 'image/jpeg'];
    const candidates = [];
    for (const type of formats) {
      if (!OUTPUT_TYPES[type]) continue;
      const encoded = await encode(decoded.source, target, type, profile.quality);
      if (encoded) { candidates.push(encoded); break; } // el primero verificado gana (WebP preferido)
    }
    const original = { type: header.type, size: file.size, width: decoded.width, height: decoded.height };
    const choice = chooseUpload({ original, candidates, profile });
    if (choice.use === 'NONE') throw new PhotoCompressionError(choice.code);

    let output;
    let prepared;
    if (choice.use === 'ORIGINAL') {
      prepared = new File([file], outputFileName(file.name, header.type), { type: header.type, lastModified: Date.now() });
      output = { size: file.size, type: header.type, width: decoded.width, height: decoded.height };
    } else {
      const { candidate } = choice;
      prepared = new File([candidate.blob], outputFileName(file.name, candidate.type), { type: candidate.type, lastModified: Date.now() });
      output = candidate;
    }
    preparedFiles.add(prepared);
    return {
      file: prepared,
      summary: compressionSummary({ profile, original, output, reencoded: choice.use === 'CANDIDATE', reason: choice.reason }),
    };
  } finally {
    decoded.release();
  }
}

// Extensión y tipo de contenido para el objeto de Storage (siempre los del archivo preparado).
export function storageAttributesFor(file) {
  if (!isPreparedPhoto(file)) throw new Error('La foto debe prepararse antes de subirla.');
  const extension = OUTPUT_TYPES[file.type];
  if (!extension || !file.name.endsWith(`.${extension}`)) throw new Error('La foto preparada no tiene un tipo coherente.');
  return { extension, contentType: file.type };
}
