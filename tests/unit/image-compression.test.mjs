// F1 · Reglas puras de compresión: tipo real, cabeceras, límites, tamaño, formato, nombre y elección de lo que se sube.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPRESSION_ERRORS,
  COMPRESSION_PROFILES,
  INPUT_LIMITS,
  OUTPUT_MAX_BYTES,
  chooseUpload,
  compressionErrorMessage,
  compressionSummary,
  displayedSize,
  extensionForType,
  outputFileName,
  planDimensions,
  readImageHeader,
  sniffImageType,
  validatePhotoInput,
} from '../../src/utils/imageCompression.js';

const bytes = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be16 = (n) => [(n >> 8) & 0xff, n & 0xff];
const be32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const le16 = (n) => [n & 0xff, (n >> 8) & 0xff];
const le24 = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];

const png = (w, h) => bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], be32(13), 'IHDR', be32(w), be32(h), [8, 6, 0, 0, 0]);
// JPEG mínimo: SOI, APP1 Exif (TIFF big-endian con Orientation) opcional y SOF0.
function jpeg(w, h, orientation = null) {
  const parts = [[0xff, 0xd8]];
  if (orientation) {
    const tiff = [...bytes('MM'), ...be16(42), ...be32(8), ...be16(1), ...be16(0x0112), ...be16(3), ...be32(1), ...be16(orientation), 0, 0, ...be32(0)];
    const payload = [...bytes('Exif'), 0, 0, ...tiff];
    parts.push([0xff, 0xe1, ...be16(payload.length + 2), ...payload]);
  }
  parts.push([0xff, 0xdb, ...be16(4), 0, 0]); // DQT de relleno (se salta)
  parts.push([0xff, 0xc0, ...be16(11), 8, ...be16(h), ...be16(w), 1, 1, 0x11, 0]);
  return Uint8Array.from(parts.flat());
}
const webpVp8x = (w, h) => bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [0, 0, 0, 0], le24(w - 1), le24(h - 1));
const webpVp8 = (w, h) => bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8 ', [0, 0, 0, 0], [0, 0, 0], [0x9d, 0x01, 0x2a], le16(w), le16(h));
function webpVp8l(w, h) {
  const v = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
  return bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8L', [0, 0, 0, 0], [0x2f], [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]);
}

test('el tipo se detecta por los bytes, no por el nombre', () => {
  assert.equal(sniffImageType(jpeg(10, 10)), 'image/jpeg');
  assert.equal(sniffImageType(png(10, 10)), 'image/png');
  assert.equal(sniffImageType(webpVp8x(10, 10)), 'image/webp');
  assert.equal(sniffImageType(bytes([0, 0, 0, 0x18], 'ftypheic', [0, 0, 0, 0])), 'image/heic');
  assert.equal(sniffImageType(bytes([0, 0, 0, 0x18], 'ftypmif1', [0, 0, 0, 0])), 'image/heif');
  assert.equal(sniffImageType(bytes('GIF89a', [0, 0, 0, 0, 0, 0])), null, 'GIF no admitido');
  assert.equal(sniffImageType(bytes('%PDF-1.7')), null);
  assert.equal(sniffImageType(bytes('<svg xmlns')), null, 'SVG no admitido');
  assert.equal(sniffImageType(new Uint8Array(0)), null);
});

test('dimensiones desde la cabecera, sin decodificar', () => {
  assert.deepEqual(readImageHeader(png(4032, 3024)), { type: 'image/png', width: 4032, height: 3024, orientation: 1 });
  assert.deepEqual(readImageHeader(jpeg(4000, 3000)), { type: 'image/jpeg', width: 4000, height: 3000, orientation: 1 });
  assert.deepEqual(readImageHeader(webpVp8x(1920, 1080)), { type: 'image/webp', width: 1920, height: 1080, orientation: 1 });
  assert.deepEqual(readImageHeader(webpVp8(640, 480)), { type: 'image/webp', width: 640, height: 480, orientation: 1 });
  assert.deepEqual(readImageHeader(webpVp8l(300, 200)), { type: 'image/webp', width: 300, height: 200, orientation: 1 });
  assert.equal(readImageHeader(bytes([0xff, 0xd8, 0xff])), null, 'JPEG truncado: ilegible');
  assert.equal(readImageHeader(bytes('GIF89a')), null);
});

test('orientación EXIF: con 5–8 el lado visible se intercambia', () => {
  const rotated = readImageHeader(jpeg(4032, 3024, 6));
  assert.equal(rotated.orientation, 6);
  assert.deepEqual(displayedSize(rotated), { width: 3024, height: 4032 });
  assert.deepEqual(displayedSize(readImageHeader(jpeg(4032, 3024, 3))), { width: 4032, height: 3024 }, '180° no intercambia');
});

test('validación previa: vacío, tamaño, tipo, dimensiones ilegibles y bomba de descompresión', () => {
  const ok = (header, size = 1000) => validatePhotoInput({ size, header });
  assert.equal(ok(readImageHeader(jpeg(4000, 3000))).ok, true);
  assert.equal(ok(readImageHeader(jpeg(10, 10)), 0).code, COMPRESSION_ERRORS.EMPTY);
  assert.equal(ok(readImageHeader(jpeg(10, 10)), INPUT_LIMITS.maxBytes + 1).code, COMPRESSION_ERRORS.TOO_LARGE);
  assert.equal(ok(null).code, COMPRESSION_ERRORS.UNSUPPORTED_TYPE);
  assert.equal(ok({ type: 'image/jpeg', width: 0, height: 10 }).code, COMPRESSION_ERRORS.DIMENSIONS_UNREADABLE);
  // Un PNG de pocos KB puede declarar 20 000 × 20 000: el peso pequeño no implica dimensiones seguras.
  assert.equal(ok(readImageHeader(png(20000, 20000)), 40 * 1024).code, COMPRESSION_ERRORS.DIMENSIONS_TOO_LARGE);
  assert.equal(ok(readImageHeader(png(11000, 6000))).code, COMPRESSION_ERRORS.DIMENSIONS_TOO_LARGE, '66 MP > 60 MP');
  assert.equal(ok(readImageHeader(png(8000, 6000))).ok, true, '48 MP admitido');
  const heic = ok({ type: 'image/heic', width: null, height: null });
  assert.equal(heic.ok, true);
  assert.equal(heic.dimensionsKnown, false, 'HEIC: se intenta decodificar y se comprueba después');
});

test('tamaño planificado: proporción, sin ampliar, perfiles 720 y 1080', () => {
  assert.deepEqual(planDimensions({ width: 4032, height: 3024 }, COMPRESSION_PROFILES.PHYSIQUE), { width: 1080, height: 810, scale: 1080 / 4032, resized: true });
  assert.deepEqual(planDimensions({ width: 3024, height: 4032 }, COMPRESSION_PROFILES.PHYSIQUE), { width: 810, height: 1080, scale: 1080 / 4032, resized: true });
  assert.deepEqual(planDimensions({ width: 4000, height: 3000 }, COMPRESSION_PROFILES.MEAL), { width: 720, height: 540, scale: 0.18, resized: true });
  assert.deepEqual(planDimensions({ width: 640, height: 480 }, COMPRESSION_PROFILES.PHYSIQUE), { width: 640, height: 480, scale: 1, resized: false }, 'no amplía');
  assert.deepEqual(planDimensions({ width: 720, height: 720 }, COMPRESSION_PROFILES.MEAL).resized, false);
  const thin = planDimensions({ width: 10000, height: 10 }, COMPRESSION_PROFILES.MEAL);
  assert.equal(thin.width, 720);
  assert.equal(thin.height, 1, 'nunca 0 píxeles');
  assert.throws(() => planDimensions({ width: 0, height: 10 }, COMPRESSION_PROFILES.MEAL));
  assert.deepEqual({ ...COMPRESSION_PROFILES.MEAL }, { id: 'MEAL', maxSide: 720, quality: 0.65 });
  assert.deepEqual({ ...COMPRESSION_PROFILES.PHYSIQUE }, { id: 'PHYSIQUE', maxSide: 1080, quality: 0.8 });
});

test('MIME, extensión y nombre coherentes', () => {
  assert.equal(extensionForType('image/webp'), 'webp');
  assert.equal(extensionForType('image/jpeg'), 'jpg');
  assert.equal(extensionForType('image/png'), null, 'PNG no es un tipo de salida');
  assert.equal(outputFileName('IMG_2041.HEIC', 'image/webp'), 'IMG_2041.webp');
  assert.equal(outputFileName('comida final.png', 'image/jpeg'), 'comida_final.jpg');
  assert.equal(outputFileName('', 'image/webp'), 'foto.webp');
  assert.throws(() => outputFileName('a.png', 'image/png'), /no admitido/);
});

test('qué se sube: nunca algo mayor que un original que ya cumple el perfil', () => {
  const profile = COMPRESSION_PROFILES.PHYSIQUE;
  const big = { type: 'image/jpeg', size: 3_500_000, width: 4032, height: 3024 };
  const webp = { type: 'image/webp', size: 160_000, width: 1080, height: 810 };
  assert.deepEqual(chooseUpload({ original: big, candidates: [webp], profile }), { use: 'CANDIDATE', candidate: webp });
  const small = { type: 'image/jpeg', size: 40_000, width: 600, height: 400 };
  assert.deepEqual(chooseUpload({ original: small, candidates: [{ type: 'image/webp', size: 52_000 }], profile }), { use: 'ORIGINAL', reason: 'ALREADY_SMALLER' });
  // Un PNG pequeño no cumple el perfil (tipo): se recodifica aunque pese algo más.
  const smallPng = { type: 'image/png', size: 30_000, width: 300, height: 300 };
  assert.equal(chooseUpload({ original: smallPng, candidates: [{ type: 'image/webp', size: 35_000 }], profile }).use, 'CANDIDATE');
  // Sin codificador válido: solo se sube el original si ya cumple; si no, error claro.
  assert.deepEqual(chooseUpload({ original: small, candidates: [], profile }), { use: 'ORIGINAL', reason: 'ENCODER_UNAVAILABLE' });
  assert.deepEqual(chooseUpload({ original: big, candidates: [], profile }), { use: 'NONE', code: COMPRESSION_ERRORS.ENCODE_FAILED });
  // Una candidata con tipo no verificado (p. ej. PNG cuando se pidió WebP) no cuenta.
  assert.equal(chooseUpload({ original: big, candidates: [{ type: 'image/png', size: 100 }], profile }).use, 'NONE');
  assert.equal(chooseUpload({ original: big, candidates: [{ type: 'image/jpeg', size: OUTPUT_MAX_BYTES + 1 }], profile }).code, COMPRESSION_ERRORS.OUTPUT_TOO_LARGE);
});

test('mensajes comprensibles en español e inglés para cada error', () => {
  for (const code of Object.values(COMPRESSION_ERRORS)) {
    assert.ok(compressionErrorMessage(code, 'es'), code);
    assert.ok(compressionErrorMessage(code, 'en'), code);
    assert.notEqual(compressionErrorMessage(code, 'es'), compressionErrorMessage(code, 'en'));
  }
  assert.match(compressionErrorMessage(COMPRESSION_ERRORS.HEIC_NOT_DECODABLE, 'es'), /HEIC/);
  assert.equal(compressionErrorMessage('DESCONOCIDO', 'es'), null);
});

test('resumen medible sin contenido de la imagen', () => {
  const summary = compressionSummary({
    profile: COMPRESSION_PROFILES.MEAL,
    original: { size: 2_000_000, type: 'image/jpeg', width: 4000, height: 3000 },
    output: { size: 100_000, type: 'image/webp', width: 720, height: 540 },
    reencoded: true,
  });
  assert.equal(summary.reduction, 95);
  assert.equal(summary.profile, 'MEAL');
  assert.equal(summary.outputType, 'image/webp');
});

test('integridad antes de decodificar: un archivo truncado no se acepta', async () => {
  const { isImageComplete } = await import('../../src/utils/imageCompression.js');
  const sos = [0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0];
  const scan = [0x12, 0xff, 0x00, 0x34, 0x56];
  const fullJpeg = Uint8Array.from([...jpeg(10, 10), ...sos, ...scan, 0xff, 0xd9]);
  assert.equal(isImageComplete(fullJpeg), true);
  assert.equal(isImageComplete(fullJpeg.subarray(0, fullJpeg.length - 2)), false, 'sin fin de imagen');
  assert.equal(isImageComplete(Uint8Array.from([...fullJpeg, ...bytes('ftypmp42'), 0, 0, 0])), true, 'datos tras EOI (foto en movimiento) se toleran');
  // El EOI de una miniatura EXIF anterior al barrido no cuenta.
  assert.equal(isImageComplete(Uint8Array.from([...jpeg(10, 10, 6), ...sos, ...scan])), false);
  const iend = [...be32(0), ...bytes('IEND'), 0xae, 0x42, 0x60, 0x82];
  const idat = [...be32(3), ...bytes('IDAT'), 1, 2, 3, 0, 0, 0, 0];
  const fullPng = Uint8Array.from([...png(10, 10), 0, 0, 0, 0, ...idat, ...iend]);
  assert.equal(isImageComplete(fullPng), true);
  assert.equal(isImageComplete(fullPng.subarray(0, fullPng.length - 6)), false);
  const webp = webpVp8x(10, 10);
  const sized = Uint8Array.from(webp); const total = sized.length - 8;
  sized.set([total & 0xff, (total >> 8) & 0xff, 0, 0], 4);
  assert.equal(isImageComplete(sized), true);
  sized.set([(total + 100) & 0xff, ((total + 100) >> 8) & 0xff, 0, 0], 4);
  assert.equal(isImageComplete(sized), false, 'RIFF declara más bytes de los que hay');
  assert.equal(isImageComplete(bytes('GIF89a')), false);
});
