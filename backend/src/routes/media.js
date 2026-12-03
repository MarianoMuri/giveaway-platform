const express = require('express');
const multer = require('multer');
const path = require('path');
const config = require('../config');
const requireAdmin = require('../middleware/auth');
const storage = require('../services/storage');
const media = require('../services/media');
const { HttpError } = require('../services/errors');

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

// En memoria: el archivo se valida (tipo y tamaño) antes de tocar el disco
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: media.VIDEO_MAX_MB * 1024 * 1024, files: 1 },
}).single('file');

function handleUpload(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `El archivo supera los ${media.VIDEO_MAX_MB} MB`));
    next(new HttpError(400, err.message));
  });
}

// ---- Público: las fotos y videos se ven desde el sitio (otro dominio) y los videos permiten adelantar (Range) ----
const publicRouter = express.Router();
publicRouter.get('/:key', wrap(async (req, res) => {
  const { key } = req.params;
  const ext = key.split('.')[1];
  if (!/^[a-f0-9]{32}\.[a-z0-9]{1,5}$/.test(key) || !media.TYPES[ext] || !(await storage.exists(key))) {
    throw new HttpError(404, 'Archivo no encontrado');
  }
  res.set('Cross-Origin-Resource-Policy', 'cross-origin'); // helmet lo limita al mismo origen por defecto
  res.set('Cache-Control', 'public, max-age=31536000, immutable'); // el nombre es único: nunca cambia
  res.type(media.TYPES[ext]);
  res.sendFile(path.join(path.resolve(config.storageDir), key), { dotfiles: 'deny' }, (err) => {
    if (err && !res.headersSent) res.status(err.status || 500).end();
  });
}));

// ---- Admin ----
const adminRouter = express.Router();
adminRouter.use(requireAdmin);
adminRouter.post('/', handleUpload, wrap(async (req, res) => {
  const { url, kind } = await media.save(req.file);
  res.status(201).json({ url, kind });
}));

module.exports = { publicRouter, adminRouter };
