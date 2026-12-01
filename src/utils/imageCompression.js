// F1 · Compresión de fotos del atleta: DECISIONES PURAS (sin navegador). La ejecución (decodificar, dibujar y codificar) vive en
// src/services/photoCompressionService.js. Aquí no se toca el DOM ni Canvas, así que todo es comprobable con pruebas unitarias.
//
// Reglas (mapa maestro, «Compresión en cliente»):
// - Perfiles iniciales de medición: comidas 720 px / 0,65 y físico 1080 px / 0,80 (lado mayor, calidad del codificador).
// - Mantener proporción y orientación, no ampliar imágenes pequeñas, preferir WebP con alternativa JPEG verificable.
// - El tipo real se detecta por los bytes, no por la extensión ni por el MIME declarado. Las dimensiones se leen de la
//   cabecera ANTES de decodificar: un archivo pequeño puede declarar dimensiones enormes.
// - MIME, extensión y nombre del objeto siempre coherentes; nunca un PNG con extensión .webp.
// - Si la recodificación no reduce el tamaño, no se sube un archivo mayor que el original.

export const COMPRESSION_PROFILE_VERSION = 'f1-2026-12';

export const COMPRESSION_PROFILES = Object.freeze({
  MEAL: Object.freeze({ id: 'MEAL', maxSide: 720, quality: 0.65 }),
  PHYSIQUE: Object.freeze({ id: 'PHYSIQUE', maxSide: 1080, quality: 0.80 }),
});

// Límites de entrada (protegen la memoria del dispositivo antes de decodificar).
export const INPUT_LIMITS = Object.freeze({
  maxBytes: 30 * 1024 * 1024,      // 30 MB: muy por encima de una foto de móvil; el bucket admite 10 MB de SALIDA
  maxSide: 12000,                  // px por lado
  maxPixels: 60_000_000,           // 60 MP: cubre cámaras de 48–50 MP
});

// Tipos de entrada admitidos para intentar decodificar. HEIC/HEIF solo si el navegador sabe decodificarlo.
export const DECODABLE_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
export const OUTPUT_TYPES = Object.freeze({ 'image/webp': 'webp', 'image/jpeg': 'jpg' });

export const COMPRESSION_ERRORS = Object.freeze({
  EMPTY: 'PHOTO_EMPTY',
  TOO_LARGE: 'PHOTO_TOO_LARGE',
  UNSUPPORTED_TYPE: 'PHOTO_UNSUPPORTED_TYPE',
  HEIC_NOT_DECODABLE: 'PHOTO_HEIC_NOT_DECODABLE',
  DIMENSIONS_UNREADABLE: 'PHOTO_DIMENSIONS_UNREADABLE',
  DIMENSIONS_TOO_LARGE: 'PHOTO_DIMENSIONS_TOO_LARGE',
  INCOMPLETE: 'PHOTO_INCOMPLETE',
  DECODE_FAILED: 'PHOTO_DECODE_FAILED',
  ENCODE_FAILED: 'PHOTO_ENCODE_FAILED',
  OUTPUT_TOO_LARGE: 'PHOTO_OUTPUT_TOO_LARGE',
});

const MESSAGES = Object.freeze({
  PHOTO_EMPTY: { es: 'El archivo está vacío. Elige otra foto.', en: 'The file is empty. Choose another photo.' },
  PHOTO_TOO_LARGE: { es: 'La foto supera 30 MB. Elige una foto más ligera.', en: 'The photo is larger than 30 MB. Choose a lighter photo.' },
  PHOTO_UNSUPPORTED_TYPE: {
    es: 'Este archivo no es una foto JPEG, PNG, WebP o HEIC. Elige una foto compatible.',
    en: 'This file is not a JPEG, PNG, WebP or HEIC photo. Choose a compatible photo.',
  },
  PHOTO_HEIC_NOT_DECODABLE: {
    es: 'Este navegador no puede abrir fotos HEIC. Expórtala como JPEG (por ejemplo, desde la galería o con «Más compatible» en la cámara) y vuelve a intentarlo.',
    en: 'This browser cannot open HEIC photos. Export it as JPEG (for example from the gallery or with "Most Compatible" in the camera settings) and try again.',
  },
  PHOTO_DIMENSIONS_UNREADABLE: {
    es: 'No se pudieron leer las dimensiones de la foto. El archivo puede estar dañado; elige otra.',
    en: 'The photo dimensions could not be read. The file may be damaged; choose another one.',
  },
  PHOTO_DIMENSIONS_TOO_LARGE: {
    es: 'La foto tiene demasiados píxeles para procesarla de forma segura en este dispositivo. Elige una de menor resolución.',
    en: 'The photo has too many pixels to process safely on this device. Choose a lower-resolution one.',
  },
  PHOTO_INCOMPLETE: {
    es: 'La foto está incompleta o dañada (por ejemplo, una descarga interrumpida). Elige otra e inténtalo de nuevo.',
    en: 'The photo is incomplete or damaged (for example, an interrupted download). Choose another and try again.',
  },
  PHOTO_DECODE_FAILED: {
    es: 'No se pudo abrir la foto. Puede estar dañada o en un formato que este navegador no admite. Elige otra e inténtalo de nuevo.',
    en: 'The photo could not be opened. It may be damaged or in a format this browser does not support. Choose another and try again.',
  },
  PHOTO_ENCODE_FAILED: {
    es: 'No se pudo preparar la foto en este navegador. Inténtalo de nuevo; si persiste, usa otro navegador.',
    en: 'The photo could not be prepared in this browser. Try again; if it persists, use another browser.',
  },
  PHOTO_OUTPUT_TOO_LARGE: {
    es: 'La foto preparada supera el límite de 10 MB. Elige una foto de menor resolución.',
    en: 'The prepared photo exceeds the 10 MB limit. Choose a lower-resolution photo.',
  },
});

export const OUTPUT_MAX_BYTES = 10 * 1024 * 1024; // límite del bucket athlete_evidence

export class PhotoCompressionError extends Error {
  constructor(code, detail = '') {
    super(code);
    this.name = 'PhotoCompressionError';
    this.code = code;
    this.detail = detail;
  }
}

export function compressionErrorMessage(errorOrCode, locale = 'es') {
  const code = typeof errorOrCode === 'string' ? errorOrCode : errorOrCode?.code;
  const lang = String(locale || '').toLowerCase().startsWith('en') ? 'en' : 'es';
  return MESSAGES[code]?.[lang] ?? null;
}

const ascii = (bytes, start, length) => String.fromCharCode(...bytes.subarray(start, start + length));

// Tipo real por los primeros bytes. Devuelve null si no es una imagen admitida.
export function sniffImageType(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG' && bytes[4] === 0x0d && bytes[5] === 0x0a) return 'image/png';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4);
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'].includes(brand)) return 'image/heic';
    if (['mif1', 'msf1', 'heif'].includes(brand)) return 'image/heif';
  }
  return null;
}

const u16be = (b, i) => (b[i] << 8) | b[i + 1];
const u32be = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u24le = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

// Dimensiones declaradas en la cabecera (sin decodificar píxeles). Devuelve null si no se pueden leer.
// Para JPEG también devuelve la orientación EXIF (1–8): con 5–8 el lado visible se intercambia.
export function readImageHeader(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const type = sniffImageType(b);
  if (type === 'image/png') {
    if (b.length < 24 || ascii(b, 12, 4) !== 'IHDR') return null;
    return { type, width: u32be(b, 16), height: u32be(b, 20), orientation: 1 };
  }
  if (type === 'image/webp') {
    const chunk = ascii(b, 12, 4);
    if (chunk === 'VP8 ' && b.length >= 30) return { type, width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff, orientation: 1 };
    if (chunk === 'VP8L' && b.length >= 25) {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { type, width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, orientation: 1 };
    }
    if (chunk === 'VP8X' && b.length >= 30) return { type, width: u24le(b, 24) + 1, height: u24le(b, 27) + 1, orientation: 1 };
    return null;
  }
  if (type === 'image/jpeg') {
    let i = 2;
    let orientation = 1;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
      if (marker === 0xff) { i += 1; continue; }
      const length = u16be(b, i + 2);
      if (length < 2) return null;
      if (marker === 0xe1 && ascii(b, i + 4, 4) === 'Exif') orientation = readExifOrientation(b, i + 10, i + 2 + length) ?? orientation;
      // SOF0–SOF15 excepto DHT (C4), JPG (C8) y DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        if (i + 9 > b.length) return null;
        return { type, height: u16be(b, i + 5), width: u16be(b, i + 7), orientation };
      }
      i += 2 + length;
    }
    return null;
  }
  return type ? { type, width: null, height: null, orientation: 1 } : null; // HEIC/HEIF: sin lectura de cabecera
}

// Integridad del final del archivo, ANTES de decodificar: algunos navegadores decodifican «a medias» un JPEG truncado sin
// dar error. JPEG: debe existir el fin de imagen (FF D9) después del primer inicio de barrido (SOS); los datos posteriores
// (p. ej., el vídeo de una «foto en movimiento») se toleran. PNG: los fragmentos deben recorrerse hasta IEND. WebP: el
// tamaño RIFF declarado debe caber en el archivo. HEIC/HEIF: sin comprobación propia (decide el decodificador).
export function isImageComplete(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const type = sniffImageType(b);
  if (type === 'image/jpeg') {
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return false;
      const marker = b[i + 1];
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
      if (marker === 0xff) { i += 1; continue; }
      if (marker === 0xd9) return false; // fin antes de cualquier barrido
      const length = u16be(b, i + 2);
      if (length < 2) return false;
      if (marker === 0xda) {
        for (let k = i + 2 + length; k + 1 < b.length; k += 1) if (b[k] === 0xff && b[k + 1] === 0xd9) return true;
        return false;
      }
      i += 2 + length;
    }
    return false;
  }
  if (type === 'image/png') {
    let i = 8;
    while (i + 12 <= b.length) {
      const length = u32be(b, i);
      const chunk = ascii(b, i + 4, 4);
      const next = i + 12 + length;
      if (next > b.length) return false;
      if (chunk === 'IEND') return true;
      i = next;
    }
    return false;
  }
  if (type === 'image/webp') {
    const declared = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
    return declared + 8 <= b.length;
  }
  return type === 'image/heic' || type === 'image/heif';
}

function readExifOrientation(b, tiff, end) {
  if (tiff + 8 > end) return null;
  const little = ascii(b, tiff, 2) === 'II';
  const u16 = (i) => (little ? u16le(b, i) : u16be(b, i));
  const u32 = (i) => (little ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0 : u32be(b, i));
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return null;
  const entries = u16(ifd);
  for (let n = 0; n < entries; n += 1) {
    const entry = ifd + 2 + (n * 12);
    if (entry + 12 > end) return null;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

// Dimensiones visibles (tras aplicar la orientación EXIF).
export function displayedSize({ width, height, orientation = 1 }) {
  return orientation >= 5 && orientation <= 8 ? { width: height, height: width } : { width, height };
}

// Validación previa a decodificar: tamaño, tipo real y dimensiones declaradas.
export function validatePhotoInput({ size, header }) {
  if (!size) return { ok: false, code: COMPRESSION_ERRORS.EMPTY };
  if (size > INPUT_LIMITS.maxBytes) return { ok: false, code: COMPRESSION_ERRORS.TOO_LARGE };
  if (!header || !DECODABLE_TYPES.includes(header.type)) return { ok: false, code: COMPRESSION_ERRORS.UNSUPPORTED_TYPE };
  if (header.type === 'image/heic' || header.type === 'image/heif') return { ok: true, type: header.type, dimensionsKnown: false };
  const { width, height } = header;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return { ok: false, code: COMPRESSION_ERRORS.DIMENSIONS_UNREADABLE };
  }
  if (!withinPixelLimits(width, height)) return { ok: false, code: COMPRESSION_ERRORS.DIMENSIONS_TOO_LARGE };
  return { ok: true, type: header.type, dimensionsKnown: true };
}

export const withinPixelLimits = (width, height) => width <= INPUT_LIMITS.maxSide && height <= INPUT_LIMITS.maxSide
  && width * height <= INPUT_LIMITS.maxPixels;

// Tamaño de salida: mismo aspecto, lado mayor ≤ maxSide y nunca mayor que el original.
export function planDimensions({ width, height }, profile) {
  if (!profile || !Number.isFinite(profile.maxSide)) throw new Error('perfil de compresión no válido');
  if (!(width > 0 && height > 0)) throw new Error('dimensiones no válidas');
  const longest = Math.max(width, height);
  if (longest <= profile.maxSide) return { width, height, scale: 1, resized: false };
  const scale = profile.maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
    resized: true,
  };
}

export const extensionForType = (type) => OUTPUT_TYPES[type] ?? null;

// Nombre del archivo de salida coherente con su tipo real.
export function outputFileName(originalName, type) {
  const extension = extensionForType(type);
  if (!extension) throw new Error(`tipo de salida no admitido: ${type}`);
  const base = String(originalName || 'foto').replace(/\.[^./\\]*$/, '').replace(/[^\w-]+/g, '_').slice(0, 60) || 'foto';
  return `${base}.${extension}`;
}

// Elige qué subir. Las candidatas son resultados ya verificados del codificador ({ type, size }).
// - Se prefiere la de menor tamaño entre las verificadas (WebP primero, JPEG como alternativa).
// - Si ninguna es menor que el original y el original ya cumple el perfil (tipo de salida admitido y dimensiones
//   dentro del límite), se conserva el original: no se sube un archivo mayor. Esto deja intactos sus metadatos.
// - Si el original no cumple el perfil, se sube la candidata aunque pese más: es la única forma de respetar
//   dimensiones y formato (p. ej., PNG o HEIC).
export function chooseUpload({ original, candidates, profile }) {
  const valid = (candidates || []).filter((c) => c && OUTPUT_TYPES[c.type] && c.size > 0);
  const originalCompliant = Boolean(original && OUTPUT_TYPES[original.type] && Math.max(original.width, original.height) <= profile.maxSide);
  if (!valid.length) {
    if (originalCompliant && original.size <= OUTPUT_MAX_BYTES) return { use: 'ORIGINAL', reason: 'ENCODER_UNAVAILABLE' };
    return { use: 'NONE', code: COMPRESSION_ERRORS.ENCODE_FAILED };
  }
  const best = [...valid].sort((a, b) => a.size - b.size)[0];
  if (originalCompliant && original.size <= best.size) return { use: 'ORIGINAL', reason: 'ALREADY_SMALLER' };
  if (best.size > OUTPUT_MAX_BYTES) return { use: 'NONE', code: COMPRESSION_ERRORS.OUTPUT_TOO_LARGE };
  return { use: 'CANDIDATE', candidate: best };
}

// Resumen medible de una compresión (para pruebas y diagnóstico; no contiene contenido de la imagen).
export function compressionSummary({ profile, original, output, reencoded, reason }) {
  return {
    profileVersion: COMPRESSION_PROFILE_VERSION,
    profile: profile.id,
    originalBytes: original.size,
    originalType: original.type,
    originalWidth: original.width,
    originalHeight: original.height,
    outputBytes: output.size,
    outputType: output.type,
    outputWidth: output.width,
    outputHeight: output.height,
    reencoded,
    reason: reason ?? null,
    reduction: original.size > 0 ? Math.round((1 - (output.size / original.size)) * 1000) / 10 : 0,
  };
}
