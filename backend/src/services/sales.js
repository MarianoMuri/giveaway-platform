const { HttpError } = require('./errors');

// La venta está abierta si el sorteo está activo y todavía no llegó la fecha de cierre (si hay una).
// Se calcula cada vez que se pregunta: no hace falta ningún proceso programado que "cierre" el sorteo.
function isOpen(raffle, now = new Date()) {
  if (raffle.status !== 'active') return false;
  return !raffle.salesCloseAt || now < new Date(raffle.salesCloseAt);
}

function assertOpen(raffle, message) {
  if (isOpen(raffle)) return;
  if (raffle.status === 'active') throw new HttpError(409, 'La venta de este sorteo ya cerró');
  throw new HttpError(409, message);
}

// Las bases y condiciones son un texto fijo del sitio (frontend/src/basesText.js): el sorteo no necesita
// cargar las suyas para abrir la venta. Si un sorteo trae un texto propio (campo opcional), se muestra ese.
// Acá quedan los requisitos que sí se exijan antes de abrir la venta (hoy, ninguno).
const MIN_TERMS_CHARS = 100;

function missingBeforeOpening() {
  return [];
}

function assertCanOpen(raffle) {
  const missing = missingBeforeOpening(raffle);
  if (missing.length) throw new HttpError(409, `Para abrir la venta falta cargar ${missing.join(' y ')}`, { code: 'legal_missing', missing });
}

module.exports = { isOpen, assertOpen, missingBeforeOpening, assertCanOpen, MIN_TERMS_CHARS };
