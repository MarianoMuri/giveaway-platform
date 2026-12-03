const config = require('../config');
const storage = require('./storage');
const { HttpError } = require('./errors');

// Fotos y videos que sube el administrador (premio y ganadores). Se reconoce el tipo por el contenido del archivo
// (no por el nombre ni por lo que diga el navegador) y solo se aceptan formatos que los navegadores reproducen.
const IMAGE_MAX_MB = Number(process.env.MAX_IMAGE_MB || 8);
const VIDEO_MAX_MB = Number(process.env.MAX_VIDEO_MB || 30);

const TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};

function detect(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  if (buf.toString('latin1', 4, 8) === 'ftyp') return buf.toString('latin1', 8, 12) === 'qt  ' ? 'mov' : 'mp4';
  return null;
}

const kindOf = (ext) => (TYPES[ext].startsWith('video/') ? 'video' : 'image');

async function save(file) {
  if (!file) throw new HttpError(400, 'Elegí una foto o un video');
  const ext = detect(file.buffer);
  if (!ext) throw new HttpError(400, 'Formato no válido. Subí una foto (JPG, PNG o WebP) o un video (MP4, MOV o WebM)');
  const kind = kindOf(ext);
  const maxMb = kind === 'video' ? VIDEO_MAX_MB : IMAGE_MAX_MB;
  if (file.size > maxMb * 1024 * 1024) throw new HttpError(413, `${kind === 'video' ? 'El video' : 'La foto'} supera los ${maxMb} MB`);
  const key = await storage.save(file.buffer, ext);
  return { key, kind, url: `${config.publicApiUrl}/api/media/${key}` };
}

module.exports = { save, TYPES, IMAGE_MAX_MB, VIDEO_MAX_MB };
