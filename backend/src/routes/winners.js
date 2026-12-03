const express = require('express');
const requireAdmin = require('../middleware/auth');
const { Winner } = require('../db');
const { HttpError } = require('../services/errors');

const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const ORDER = [['wonAt', 'DESC'], ['id', 'DESC']];

// Ganadores anteriores que ve el público: solo los publicados
const publicRouter = express.Router();
publicRouter.get('/', wrap(async (req, res) => {
  res.json(await Winner.findAll({
    where: { published: true },
    attributes: ['id', 'title', 'prize', 'winnerName', 'winnerNumber', 'wonAt', 'imageUrl', 'videoUrl'],
    order: ORDER,
  }));
}));

function clean(body, { partial }) {
  const out = {};
  const text = (k, max, required) => {
    if (partial && !(k in body)) return;
    const v = String(body[k] ?? '').trim();
    if (required && !v) throw new HttpError(400, 'El premio no puede quedar vacío');
    if (v.length > max) throw new HttpError(400, 'Hay un texto demasiado largo');
    out[k] = v || null;
  };
  text('prize', 200, true);
  text('title', 200);
  text('winnerName', 120);
  text('winnerNumber', 20);
  for (const k of ['imageUrl', 'videoUrl']) {
    if (partial && !(k in body)) continue;
    const v = String(body[k] ?? '').trim();
    if (v && !/^https?:\/\//i.test(v)) throw new HttpError(400, 'El link no es válido');
    if (v.length > 500) throw new HttpError(400, 'El link es demasiado largo');
    out[k] = v || null;
  }
  if (!partial || 'wonAt' in body) {
    if (!body.wonAt) out.wonAt = null;
    else if (Number.isNaN(new Date(body.wonAt).getTime())) throw new HttpError(400, 'La fecha no es válida');
    else out.wonAt = body.wonAt;
  }
  if ('published' in body) {
    if (typeof body.published !== 'boolean') throw new HttpError(400, 'Valor inválido');
    out.published = body.published;
  }
  return out;
}

const adminRouter = express.Router();
adminRouter.use(requireAdmin);
adminRouter.get('/', wrap(async (req, res) => res.json(await Winner.findAll({ order: ORDER }))));
adminRouter.post('/', wrap(async (req, res) => {
  res.status(201).json(await Winner.create(clean(req.body || {}, { partial: false })));
}));
adminRouter.patch('/:id', wrap(async (req, res) => {
  const w = await Winner.findByPk(req.params.id);
  if (!w) throw new HttpError(404, 'Ganador inexistente');
  res.json(await w.update(clean(req.body || {}, { partial: true })));
}));
adminRouter.delete('/:id', wrap(async (req, res) => {
  const w = await Winner.findByPk(req.params.id);
  if (!w) throw new HttpError(404, 'Ganador inexistente');
  await w.destroy();
  res.status(204).end();
}));

module.exports = { publicRouter, adminRouter };
