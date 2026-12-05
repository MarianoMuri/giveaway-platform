const { sequelize, Raffle, Order, Course, OrderEvent } = require('../db');
const { mp } = require('./mercadopago');
const { HttpError } = require('./errors');
const packs = require('./packs');
const numbers = require('./numbers');
const emails = require('./emails');
const provinces = require('./provinces');
const { cleanProfile } = require('./profile');
const promos = require('./promos');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function cleanBuyer(buyer) {
  const b = buyer || {};
  const out = {
    name: String(b.name || '').trim().replace(/\s+/g, ' '),
    email: String(b.email || '').trim().toLowerCase(),
    phone: String(b.phone || '').replace(/[^\d+]/g, ''),
    dni: String(b.dni || '').replace(/\D/g, ''),
    province: provinces.cleanProvince(b.province),
    ...cleanProfile(b),
  };
  if (out.name.length < 3) throw new HttpError(400, 'Ingresá tu nombre y apellido');
  if (!EMAIL.test(out.email)) throw new HttpError(400, 'El email no es válido');
  if (out.phone.replace(/\D/g, '').length < 8) throw new HttpError(400, 'El teléfono no es válido');
  if (out.dni.length < 7 || out.dni.length > 8) throw new HttpError(400, 'El DNI no es válido');
  return out;
}

/**
 * Crea una compra pendiente (curso + pack) y la preferencia de pago.
 * No asigna números: eso pasa recién cuando Mercado Pago confirma el pago.
 * Por eso no hay reserva ni vencimiento: si el comprador no paga, la orden
 * queda pendiente y no le saca nada a nadie.
 */
async function createPurchase({ raffleId, packId, double, courseId, buyer, code }) {
  const b = cleanBuyer(buyer);
  const course = await Course.findOne({ where: { id: Number(courseId) || 0, active: true } });
  if (!course) throw new HttpError(400, 'Elegí un curso');
  const quote = await packs.quoteForRaffle(raffleId, { packId, double, code }); // valida sorteo activo, pack y código de promo
  const raffle = await Raffle.findByPk(raffleId);
  provinces.assertAvailable(raffle, b.province); // antes de crear nada: una provincia excluida no deja rastros

  const capped = (quote.applied || []).filter((x) => x.maxUses);
  const order = await sequelize.transaction(async (t) => {
    // Promos con tope: se reserva el cupo con el sorteo bloqueado, así dos compras a la vez nunca se pasan del tope
    if (capped.length) {
      if (sequelize.getDialect() === 'postgres') await sequelize.query('SELECT pg_advisory_xact_lock(:key)', { replacements: { key: 7000000 + raffle.id }, transaction: t });
      const used = await promos.usedByPromo(raffle.id, { transaction: t });
      if (capped.some((x) => (used.get(x.id) || 0) >= x.maxUses)) {
        throw new HttpError(409, 'Se agotaron los cupos de esta oferta justo ahora. Actualizá la página para ver los precios al día.');
      }
    }
    return Order.create({
    RaffleId: raffle.id,
    buyerName: b.name,
    buyerEmail: b.email,
    buyerPhone: b.phone,
    buyerDni: b.dni,
    buyerProvince: b.province,
    locality: b.locality,
    PackId: quote.packId,
    double: quote.double,
    chances: quote.chances, // ya incluye las chances de regalo de la promo
    amount: quote.total.toFixed(2),
    PromoId: quote.promo?.id || null,
    PromoIds: quote.applied?.length ? quote.applied.map((x) => x.id).join(',') : null,
    promoName: quote.promo?.name ? quote.promo.name.slice(0, 80) : null,
    promoCode: quote.promo?.code || null,
    discount: (quote.discount || 0).toFixed(2),
    bonusChances: quote.bonusChances || 0,
    CourseId: course.id,
    courseTitle: course.title,
  }, { transaction: t });
  });

  try {
    const checkout = await mp.createCheckout({
      order,
      raffle,
      title: `Curso "${course.title}" + ${quote.chances} chances - ${raffle.title}`,
      expiresInMinutes: capped.length ? promos.RESERVE_MINUTES : undefined,
    });
    await order.update({ mpPreferenceId: checkout.id });
    return { orderId: order.id, checkoutUrl: checkout.initPoint, total: quote.total, chances: quote.chances };
  } catch (err) {
    await order.update({ status: 'rejected', mpStatusDetail: 'error_checkout' });
    throw new HttpError(502, 'No se pudo iniciar el pago con Mercado Pago', { detail: err.message });
  }
}

/**
 * Confirma una compra por pack a partir del pago informado por Mercado Pago.
 * Se ejecuta con la orden bloqueada (FOR UPDATE) dentro de la transacción del
 * webhook, así que es idempotente: si el aviso se repite, la orden ya está
 * aprobada y no se asignan números de nuevo.
 */
const REVERSALS = {
  refunded: 'Pago reintegrado',
  charged_back: 'Contracargo: el comprador desconoce el pago',
};

function addEvent(order, status, detail, mpPaymentId, transaction) {
  return OrderEvent.create({ OrderId: order.id, status, detail: detail || null, mpPaymentId: mpPaymentId || null }, { transaction });
}

// Pago devuelto o desconocido: la compra y sus números quedan anulados (con fecha y motivo).
// Solo cuenta si el aviso es del pago que acreditó la compra, no de un intento anterior.
async function reverseOrder(order, payment, transaction, reasonOverride) {
  const reason = reasonOverride || REVERSALS[payment.status];
  const voided = await numbers.voidNumbers(order.id, transaction, reason);
  await order.update(
    { status: payment.status, voidedAt: new Date(), voidReason: reason, mpStatusDetail: payment.statusDetail || payment.status },
    { transaction }
  );
  await addEvent(order, payment.status, reason, payment.id, transaction);
  return { order, reversed: true, voided };
}

const ars = (n) => `$ ${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

// Lo que informó Mercado Pago queda guardado en la compra, para verlo desde el panel
function mpFields(payment) {
  return {
    mpAmount: Number.isFinite(payment.amount) ? payment.amount.toFixed(2) : null,
    mpPaidAmount: Number.isFinite(payment.paidAmount) ? payment.paidAmount.toFixed(2) : null,
    mpStatus: payment.status || null,
    mpCheckedAt: new Date(),
  };
}

function paymentSummary(payment) {
  let text = `Mercado Pago: ${ars(payment.amount)}`;
  if (Number.isFinite(payment.paidAmount) && Math.abs(payment.paidAmount - payment.amount) > 0.01) {
    text += ` (el comprador pagó ${ars(payment.paidAmount)}, con intereses o descuentos de Mercado Pago)`;
  }
  return text;
}

async function approveOrder(order, payment, transaction, detail) {
  const range = await numbers.assignNumbers(order, transaction);
  await order.update({ status: 'approved', mpPaymentId: payment.id, mpStatusDetail: payment.statusDetail, ...mpFields(payment) }, { transaction });
  await addEvent(order, 'approved', detail, payment.id, transaction);
  await emails.enqueue(order, transaction); // outbox: el mail queda pendiente en la misma transacción
  return { order, ...range, approved: true };
}

async function confirmPackOrder(order, payment, transaction) {
  if (REVERSALS[payment.status]) {
    const same = order.mpPaymentId && order.mpPaymentId === payment.id;
    if (same && ['approved', 'needs_review'].includes(order.status)) return reverseOrder(order, payment, transaction);
    return { order, alreadyProcessed: true };
  }
  if (order.status !== 'pending') return { order, alreadyProcessed: true };

  if (payment.status === 'approved') {
    if (Math.abs(payment.amount - Number(order.amount)) > 0.01) {
      await order.update({ status: 'needs_review', mpPaymentId: payment.id, mpStatusDetail: 'monto_distinto', ...mpFields(payment) }, { transaction });
      await addEvent(order, 'needs_review', `El monto cobrado no coincide con el de la compra (${ars(order.amount)}). ${paymentSummary(payment)}`, payment.id, transaction);
      return { order };
    }
    return approveOrder(order, payment, transaction, `Pago acreditado. ${paymentSummary(payment)}`);
  }

  // Rechazado / cancelado: se registra, pero la orden queda pendiente para que
  // el comprador pueda reintentar con otro medio desde el mismo checkout.
  await order.update({ mpPaymentId: payment.id, mpStatusDetail: payment.statusDetail, ...mpFields(payment) }, { transaction });
  return { order };
}

/**
 * Compra en "Revisar": el administrador la aprueba igual (por ejemplo, después de controlar el cobro).
 * Vuelve a consultar a Mercado Pago: solo se aprueba si el pago sigue acreditado.
 */
async function approveReviewed(orderId) {
  const order0 = await Order.findByPk(orderId);
  if (!order0) throw new HttpError(404, 'Compra no encontrada');
  if (order0.status !== 'needs_review') throw new HttpError(409, 'Solo se aprueban a mano las compras en "Revisar"');
  const payment = await fetchPayment(order0.mpPaymentId);
  if (payment.status !== 'approved') {
    throw new HttpError(409, `Mercado Pago informa que ese pago no está acreditado (estado: ${payment.status}). No se puede aprobar.`);
  }
  const result = await sequelize.transaction(async (t) => {
    const order = await Order.findByPk(orderId, { lock: t.LOCK.UPDATE, transaction: t });
    if (order.status !== 'needs_review') throw new HttpError(409, 'La compra cambió de estado mientras tanto. Actualizá la pantalla.');
    return approveOrder(order, payment, t, `Aprobada a mano desde el panel. ${paymentSummary(payment)}`);
  });
  result.email = emails.deliverSoon(result.order.id);
  return result;
}

async function fetchPayment(id) {
  if (!id) throw new HttpError(409, 'Esta compra todavía no tiene un pago de Mercado Pago');
  try {
    return await mp.getPayment(id);
  } catch (e) {
    throw new HttpError(503, 'No se pudo consultar a Mercado Pago. Reintentá en un momento.');
  }
}

/**
 * "Consultar Mercado Pago" desde el panel: trae el estado y el monto actuales del pago y los guarda.
 * Si el pago está acreditado y la compra quedó pendiente o en "Revisar" por el monto,
 * se procesa como si hubiera llegado el aviso (con el criterio de monto corregido).
 */
async function recheckOrder(orderId) {
  const order0 = await Order.findByPk(orderId);
  if (!order0) throw new HttpError(404, 'Compra no encontrada');
  let paymentId = order0.mpPaymentId;
  if (!paymentId) {
    // Sin aviso todavía: se busca por la referencia de la compra
    let found = [];
    try {
      found = await mp.searchPayments(order0.id);
    } catch (e) {
      throw new HttpError(503, 'No se pudo consultar a Mercado Pago. Reintentá en un momento.');
    }
    const best = found.find((p) => p.status === 'approved') || found[0];
    if (!best) return { order: order0, found: false };
    paymentId = best.id;
  }
  const payment = await fetchPayment(paymentId);
  const result = await sequelize.transaction(async (t) => {
    const order = await Order.findByPk(orderId, { lock: t.LOCK.UPDATE, transaction: t });
    if (order.status === 'needs_review' && order.mpStatusDetail === 'monto_distinto' && payment.status === 'approved'
      && Math.abs(payment.amount - Number(order.amount)) <= 0.01) {
      return approveOrder(order, payment, t, `Acreditada al consultar Mercado Pago. ${paymentSummary(payment)}`);
    }
    if (order.status === 'pending' || REVERSALS[payment.status]) {
      const r = await confirmPackOrder(order, payment, t);
      if (!r.approved) await order.update(mpFields(payment), { transaction: t });
      return r;
    }
    await order.update(mpFields(payment), { transaction: t });
    return { order };
  });
  if (result.approved) result.email = emails.deliverSoon(result.order.id);
  return { ...result, found: true, payment };
}

module.exports = { createPurchase, confirmPackOrder, reverseOrder, cleanBuyer, approveReviewed, recheckOrder };
