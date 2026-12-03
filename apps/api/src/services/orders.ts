/**
 * Заказы и деньги — жизненный цикл из ТЗ (раздел 3.4):
 *
 *   created ──оплата удержана──▶ awaiting_operator ──подтвердил──▶ confirmed ──после поездки──▶ completed
 *      │                            │         │                      │
 *      │ не оплатил за 15 мин       │ отказ   │ 30 мин без ответа    │ отмена оператором
 *      ▼                            ▼         ▼                      ▼
 *   payment_failed              rejected   expired            cancelled_by_operator (спор)
 *
 * Деньги (решение 2 декабря 2026): пока бронь не подтверждена — холд на карте покупателя.
 * При подтверждении деньги списываются, и оператору сразу отправляется его цена; у платформы остаётся сбор.
 */
import type { Order, OrderStatus, PaymentMethod, Prisma, User } from '@prisma/client';
import { prisma, type Tx } from '../db.js';
import { AppError, forbidden, notFound } from '../lib/errors.js';
import type { Lang } from '../lib/i18n.js';
import { orderAmounts } from '../lib/money.js';
import { addDays, addMinutes, isoDate, kzToday } from '../lib/time.js';
import { getPaymentProvider, type WebhookEvent } from '../providers/payments.js';
import { audit } from './audit.js';
import { broadcastMessage, ensureBuyerOperatorChat, postSystemMessage } from './chat.js';
import { notifyOperator, notifyUser, operatorUserIds } from './notifications.js';
import { emit, userChannel, ADMIN_CHANNEL } from './realtime.js';
import { getSettings } from './settings.js';
import { destinationLabel, destinationName, releaseSeats, tourAvailability } from './tours.js';
import { fileUrl } from './files.js';
import { notifyFavoritesAboutTour } from './favoritesNotify.js';

// ─── Вспомогательное ───────────────────────────────────────────────

async function lockOrder(tx: Tx, orderId: string): Promise<Order> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound();
  return tx.order.findUniqueOrThrow({ where: { id: orderId } });
}

async function setStatus(
  tx: Tx,
  order: Order,
  to: OrderStatus,
  actor: 'buyer' | 'operator' | 'admin' | 'system',
  actorId: string | null,
  data: Prisma.OrderUncheckedUpdateInput = {},
  comment?: string,
) {
  const updated = await tx.order.update({ where: { id: order.id }, data: { ...data, status: to } });
  await tx.orderStatusHistory.create({
    data: { orderId: order.id, fromStatus: order.status, toStatus: to, actor, actorId, comment },
  });
  return updated;
}

/** Сообщает приложениям покупателя и оператора, что заказ изменился. */
async function emitOrderUpdate(orderId: string) {
  const o = await prisma.order.findUnique({ where: { id: orderId } });
  if (!o) return;
  const channels = [userChannel(o.buyerId), ...(await operatorUserIds(o.operatorId)).map(userChannel), ADMIN_CHANNEL];
  emit(channels, 'order.updated', {
    id: o.id,
    number: o.number,
    status: o.status,
    operatorDeadlineAt: o.operatorDeadlineAt?.toISOString() ?? null,
  });
}

async function tourLabel(tourId: string, lang: Lang = 'ru') {
  const t = await prisma.tour.findUnique({ where: { id: tourId }, include: { destination: true } });
  return t ? destinationLabel(t.destination, lang) : '';
}

// ─── Расчёт и создание заказа ──────────────────────────────────────

export async function quote(tourId: string, travelers: number) {
  const tour = await prisma.tour.findUnique({ where: { id: tourId }, include: { operator: true } });
  if (!tour) throw notFound();
  const availability = tourAvailability(tour, tour.operator);
  const seatsLeft = Math.max(0, (tour.seatsTotal ?? 0) - tour.seatsReserved);
  const amounts = orderAmounts(tour.operatorPriceKzt!, tour.buyerPriceKzt!, travelers);
  return {
    tourId,
    travelers,
    availability,
    seatsLeft,
    buyerPriceKzt: tour.buyerPriceKzt,
    totalKzt: amounts.totalKzt,
    paymentMethods: getPaymentProvider().methods,
  };
}

export interface CreateOrderInput {
  tourId: string;
  travelers: number;
  expectedTotalKzt: number;
  firstTravelerName: string;
  paymentMethod: PaymentMethod;
}

export async function createOrder(buyer: User, input: CreateOrderInput, idempotencyKey: string) {
  // Повтор того же запроса (например, при плохой связи) возвращает тот же заказ, а не создаёт второй платёж.
  const repeated = await prisma.payment.findUnique({ where: { idempotencyKey }, include: { order: true } });
  if (repeated) {
    if (repeated.order.buyerId !== buyer.id) throw forbidden();
    return { order: repeated.order, redirectUrl: repeated.redirectUrl };
  }

  const settings = await getSettings();
  const provider = getPaymentProvider();
  if (!provider.methods.includes(input.paymentMethod)) throw new AppError('PAYMENT_METHOD_UNAVAILABLE');
  if (input.travelers > settings.max_travelers) throw new AppError('VALIDATION');

  const { order, payment } = await prisma.$transaction(async (tx) => {
    // Блокируем строку тура: двое покупателей не смогут одновременно занять последнее место.
    await tx.$queryRaw`SELECT id FROM "Tour" WHERE id = ${input.tourId}::uuid FOR UPDATE`;
    const tour = await tx.tour.findUnique({ where: { id: input.tourId }, include: { operator: true } });
    if (!tour) throw notFound();
    if (tourAvailability(tour, tour.operator) !== 'available') throw new AppError('TOUR_UNAVAILABLE', 409);
    const seatsLeft = tour.seatsTotal! - tour.seatsReserved;
    if (seatsLeft < input.travelers) throw new AppError('NOT_ENOUGH_SEATS', 409, { seatsLeft });

    const amounts = orderAmounts(tour.operatorPriceKzt!, tour.buyerPriceKzt!, input.travelers);
    if (amounts.totalKzt !== input.expectedTotalKzt) {
      throw new AppError('PRICE_CHANGED', 409, { buyerPriceKzt: tour.buyerPriceKzt, totalKzt: amounts.totalKzt });
    }

    // Места занимаются на время оплаты (15 минут) и освобождаются, если оплата не прошла.
    const reserved = await tx.tour.update({
      where: { id: tour.id },
      data: { seatsReserved: { increment: input.travelers } },
    });
    if (reserved.seatsReserved >= reserved.seatsTotal!) {
      await tx.tour.update({ where: { id: tour.id }, data: { status: 'sold_out' } });
    }

    const order = await tx.order.create({
      data: {
        buyerId: buyer.id,
        tourId: tour.id,
        operatorId: tour.operatorId,
        travelersCount: input.travelers,
        firstTravelerName: input.firstTravelerName,
        paymentMethod: input.paymentMethod,
        operatorPriceKzt: tour.operatorPriceKzt!,
        buyerPriceKzt: tour.buyerPriceKzt!,
        feeRate: tour.feeRate,
        ...amounts,
        paymentDeadlineAt: addMinutes(new Date(), settings.payment_timeout_minutes),
      },
    });
    await tx.orderStatusHistory.create({ data: { orderId: order.id, toStatus: 'created', actor: 'buyer', actorId: buyer.id } });
    const payment = await tx.payment.create({
      data: {
        orderId: order.id,
        provider: provider.code,
        idempotencyKey,
        method: input.paymentMethod,
        amountKzt: amounts.totalKzt,
      },
    });
    return { order, payment };
  });

  try {
    const res = await provider.createPayment({
      paymentId: payment.id,
      orderNumber: order.number,
      amountKzt: payment.amountKzt,
      method: input.paymentMethod,
      description: `ByeBye, заказ №${order.number}`,
    });
    await prisma.payment.update({
      where: { id: payment.id },
      data: { providerPaymentId: res.providerPaymentId, redirectUrl: res.redirectUrl },
    });
    return { order, redirectUrl: res.redirectUrl };
  } catch (err) {
    await failUnpaidOrder(order.id, 'provider_error');
    throw new AppError('PAYMENT_ERROR', 502);
  }
}

/** Оплата не прошла или не завершена вовремя: заказ закрывается, места освобождаются. */
export async function failUnpaidOrder(orderId: string, reason: string) {
  const releasedPayments: string[] = [];
  const changed = await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.status !== 'created') return false;
    await setStatus(tx, order, 'payment_failed', 'system', null, {}, reason);
    await releaseSeats(tx, order.tourId, order.travelersCount);
    const payments = await tx.payment.findMany({ where: { orderId, status: { in: ['pending', 'held'] } } });
    for (const p of payments) {
      if (p.status === 'held' && p.providerPaymentId) releasedPayments.push(p.providerPaymentId);
      await tx.payment.update({ where: { id: p.id }, data: { status: p.status === 'held' ? 'released' : 'failed' } });
    }
    return true;
  });
  for (const id of releasedPayments) await getPaymentProvider().release(id);
  if (changed) await emitOrderUpdate(orderId);
}

// ─── Уведомления от платёжного провайдера ──────────────────────────

export async function handlePaymentEvent(event: WebhookEvent) {
  const provider = getPaymentProvider();
  const payment = await prisma.payment.findUnique({ where: { providerPaymentId: event.providerPaymentId } });

  // Одно и то же уведомление может прийти несколько раз — обрабатываем его один раз.
  try {
    await prisma.paymentEvent.create({
      data: { paymentId: payment?.id, provider: provider.code, eventId: event.eventId, type: event.type, raw: event.raw as never },
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') return { duplicate: true };
    throw e;
  }
  if (!payment) return { ignored: true };

  if (event.type === 'held') return onPaymentHeld(payment.id);
  if (event.type === 'failed') {
    await prisma.payment.updateMany({ where: { id: payment.id, status: 'pending' }, data: { status: 'failed' } });
    await failUnpaidOrder(payment.orderId, 'payment_failed');
    return { ok: true };
  }
  // captured / released / refunded — подтверждения наших же действий, статус уже записан.
  return { ok: true };
}

async function onPaymentHeld(paymentId: string) {
  const settings = await getSettings();
  let chatMessageId: string | null = null;
  let chatId: string | null = null;
  let lateHold: string | null = null;

  const order = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const order = await lockOrder(tx, payment.orderId);
    if (order.status !== 'created') {
      // Деньги заблокировались, когда заказ уже закрыт (например, истекли 15 минут) — сразу снимаем холд,
      // иначе они так и останутся заблокированными на карте покупателя.
      if (payment.status === 'pending' || payment.status === 'failed') {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'released' } });
        lateHold = payment.providerPaymentId;
      }
      return null;
    }
    await tx.payment.update({ where: { id: payment.id }, data: { status: 'held' } });
    const updated = await setStatus(tx, order, 'awaiting_operator', 'system', null, {
      operatorDeadlineAt: addMinutes(new Date(), settings.operator_response_minutes),
    });
    const chat = await ensureBuyerOperatorChat(tx, order.buyerId, order.operatorId, { tourId: order.tourId, orderId: order.id });
    const msg = await postSystemMessage(tx, chat.id, 'order_paid', { number: order.number });
    chatId = chat.id;
    chatMessageId = msg.id;
    return updated;
  });

  if (lateHold) await getPaymentProvider().release(lateHold);
  if (!order) return { ok: true };
  if (chatId && chatMessageId) await broadcastMessage(chatId, chatMessageId);
  await emitOrderUpdate(order.id);
  emit((await operatorUserIds(order.operatorId)).map(userChannel), 'operator.order_new', { id: order.id, number: order.number });
  await notifyOperator(order.operatorId, 'op_new_order', {
    dest: await tourLabel(order.tourId),
    travelers: order.travelersCount,
    minutes: settings.operator_response_minutes,
  }, { orderId: order.id });
  // Места раскупают — тем, у кого тур в избранном, сообщаем «осталось мало мест».
  const tour = await prisma.tour.findUnique({ where: { id: order.tourId } });
  if (tour?.seatsTotal != null) {
    const left = tour.seatsTotal - tour.seatsReserved;
    await notifyFavoritesAboutTour(order.tourId, null, left + order.travelersCount, order.buyerId);
  }
  return { ok: true };
}

// ─── Действия оператора ────────────────────────────────────────────

export async function confirmOrder(operatorId: string, userId: string, orderId: string) {
  const provider = getPaymentProvider();
  const messages: { chatId: string; id: string }[] = [];

  const { order, payoutId } = await prisma.$transaction(
    async (tx) => {
      const order = await lockOrder(tx, orderId);
      if (order.operatorId !== operatorId) throw notFound();
      if (order.status !== 'awaiting_operator') throw new AppError('ORDER_WRONG_STATUS', 409);
      if (!order.operatorDeadlineAt || order.operatorDeadlineAt <= new Date()) throw new AppError('DEADLINE_PASSED', 409);
      const payment = await tx.payment.findFirstOrThrow({ where: { orderId, status: 'held' } });

      // Списание внутри транзакции: если провайдер откажет, заказ останется в ожидании.
      try {
        await provider.capture(payment.providerPaymentId!, payment.amountKzt);
      } catch {
        throw new AppError('PAYMENT_ERROR', 502);
      }
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'captured' } });
      const updated = await setStatus(tx, order, 'confirmed', 'operator', userId, { confirmedAt: new Date() });
      await tx.operator.update({ where: { id: operatorId }, data: { toursSold: { increment: 1 } } });

      // Выплата оператору сразу — его цена; сбор остаётся у платформы.
      const payout = await tx.payout.create({
        data: { operatorId, orderId, amountKzt: order.operatorAmountKzt, scheduledAt: new Date() },
      });

      const chat = await ensureBuyerOperatorChat(tx, order.buyerId, operatorId, { orderId });
      messages.push({ chatId: chat.id, id: (await postSystemMessage(tx, chat.id, 'order_confirmed')).id });
      messages.push({ chatId: chat.id, id: (await postSystemMessage(tx, chat.id, 'passport_request_hint')).id });
      return { order: updated, payoutId: payout.id };
    },
    { timeout: 20_000 },
  );

  await audit({ actorKind: 'user', actorId: userId, action: 'order.confirm', targetType: 'order', targetId: orderId });
  const settings = await getSettings();
  if (settings.payout_rule === 'on_confirm') await sendPayout(payoutId);
  for (const m of messages) await broadcastMessage(m.chatId, m.id);
  await emitOrderUpdate(orderId);
  const buyer = await prisma.user.findUnique({ where: { id: order.buyerId } });
  await notifyUser(order.buyerId, 'order_confirmed', { dest: await tourLabel(order.tourId, (buyer?.language ?? 'ru') as Lang) }, 'orders', { orderId });
  return order;
}

/** Отказ оператора или истечение 30 минут: холд снимается, места освобождаются. */
async function closeWithoutConfirmation(
  orderId: string,
  to: 'rejected' | 'expired',
  actor: { kind: 'operator' | 'system'; userId: string | null; operatorId?: string },
  reason?: string,
) {
  const provider = getPaymentProvider();
  let messageRef: { chatId: string; id: string } | null = null;
  const order = await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (actor.operatorId && order.operatorId !== actor.operatorId) throw notFound();
    if (order.status !== 'awaiting_operator') {
      if (actor.kind === 'system') return null;
      throw new AppError('ORDER_WRONG_STATUS', 409);
    }
    if (to === 'expired' && order.operatorDeadlineAt && order.operatorDeadlineAt > new Date()) return null;
    const payment = await tx.payment.findFirst({ where: { orderId, status: 'held' } });
    if (payment?.providerPaymentId) {
      await provider.release(payment.providerPaymentId);
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'released' } });
    }
    const updated = await setStatus(tx, order, to, actor.kind, actor.userId, { rejectionReason: reason ?? null }, reason);
    await releaseSeats(tx, order.tourId, order.travelersCount);
    const chat = await ensureBuyerOperatorChat(tx, order.buyerId, order.operatorId, {});
    const msg = await postSystemMessage(tx, chat.id, to === 'rejected' ? 'order_rejected' : 'order_expired');
    messageRef = { chatId: chat.id, id: msg.id };
    return updated;
  });
  if (!order) return null;
  if (messageRef) await broadcastMessage((messageRef as { chatId: string }).chatId, (messageRef as { id: string }).id);
  await emitOrderUpdate(orderId);
  const buyer = await prisma.user.findUnique({ where: { id: order.buyerId } });
  await notifyUser(
    order.buyerId,
    to === 'rejected' ? 'order_rejected' : 'order_expired',
    { dest: await tourLabel(order.tourId, (buyer?.language ?? 'ru') as Lang) },
    'orders',
    { orderId },
  );
  return order;
}

export function rejectOrder(operatorId: string, userId: string, orderId: string, reason: string) {
  return closeWithoutConfirmation(orderId, 'rejected', { kind: 'operator', userId, operatorId }, reason);
}

export function expireOrder(orderId: string) {
  return closeWithoutConfirmation(orderId, 'expired', { kind: 'system', userId: null });
}

/**
 * Оператор отменяет уже подтверждённую бронь. Деньги к этому моменту у него,
 * по оферте он обязан вернуть полную сумму. Открывается спор, неотправленная выплата замораживается.
 */
export async function cancelConfirmedByOperator(operatorId: string, userId: string, orderId: string, reason: string) {
  let messageRef: { chatId: string; id: string } | null = null;
  const order = await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.operatorId !== operatorId) throw notFound();
    if (order.status !== 'confirmed') throw new AppError('ORDER_WRONG_STATUS', 409);
    const updated = await setStatus(tx, order, 'cancelled_by_operator', 'operator', userId, { rejectionReason: reason }, reason);
    await tx.dispute.create({ data: { orderId, openedBy: 'system', reason: `Оператор отменил подтверждённую бронь: ${reason}` } });
    await tx.payout.updateMany({ where: { orderId, status: { in: ['pending', 'failed'] } }, data: { status: 'on_hold' } });
    await releaseSeats(tx, order.tourId, order.travelersCount);
    const chat = await ensureBuyerOperatorChat(tx, order.buyerId, operatorId, {});
    messageRef = { chatId: chat.id, id: (await postSystemMessage(tx, chat.id, 'order_cancelled_by_operator')).id };
    return updated;
  });
  await audit({ actorKind: 'user', actorId: userId, action: 'order.cancel_by_operator', targetType: 'order', targetId: orderId, details: { reason } });
  if (messageRef) await broadcastMessage((messageRef as { chatId: string }).chatId, (messageRef as { id: string }).id);
  await emitOrderUpdate(orderId);
  const buyer = await prisma.user.findUnique({ where: { id: order.buyerId } });
  await notifyUser(order.buyerId, 'order_cancelled_by_operator', { dest: await tourLabel(order.tourId, (buyer?.language ?? 'ru') as Lang) }, 'orders', { orderId });
  return order;
}

/**
 * Покупатель отменяет бронь, пока оператор её не подтвердил (ТЗ, вопрос 16): бесплатно,
 * холд снимается, места освобождаются. После подтверждения — только через поддержку.
 */
export async function cancelByBuyer(buyerId: string, orderId: string) {
  const provider = getPaymentProvider();
  let messageRef: { chatId: string; id: string } | null = null;
  const order = await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.buyerId !== buyerId) throw notFound();
    if (order.status !== 'created' && order.status !== 'awaiting_operator') throw new AppError('ORDER_WRONG_STATUS', 409);
    const payments = await tx.payment.findMany({ where: { orderId, status: { in: ['pending', 'held'] } } });
    for (const p of payments) {
      // Снимаем холд внутри транзакции: если банк ответит ошибкой, отмена не сохранится и её можно повторить.
      if (p.status === 'held' && p.providerPaymentId) {
        try {
          await provider.release(p.providerPaymentId);
        } catch {
          throw new AppError('PAYMENT_ERROR', 502);
        }
      }
      await tx.payment.update({ where: { id: p.id }, data: { status: p.status === 'held' ? 'released' : 'failed' } });
    }
    const updated = await setStatus(tx, order, 'cancelled_by_buyer', 'buyer', buyerId);
    await releaseSeats(tx, order.tourId, order.travelersCount);
    if (order.status === 'awaiting_operator') {
      const chat = await ensureBuyerOperatorChat(tx, order.buyerId, order.operatorId, {});
      messageRef = { chatId: chat.id, id: (await postSystemMessage(tx, chat.id, 'order_cancelled_by_buyer', { number: order.number })).id };
    }
    return { before: order.status, updated };
  });
  if (messageRef) await broadcastMessage((messageRef as { chatId: string }).chatId, (messageRef as { id: string }).id);
  await emitOrderUpdate(orderId);
  if (order.before === 'awaiting_operator') {
    await notifyOperator(order.updated.operatorId, 'op_order_cancelled_by_buyer', { number: order.updated.number }, { orderId });
  }
  return order.updated;
}

// ─── Выплаты и возвраты ────────────────────────────────────────────

export async function sendPayout(payoutId: string) {
  const payout = await prisma.payout.findUnique({ where: { id: payoutId } });
  if (!payout || !['pending', 'failed'].includes(payout.status)) return payout;
  // Помечаем «отправляется», чтобы фоновая задача не отправила ту же выплату второй раз.
  const claimed = await prisma.payout.updateMany({
    where: { id: payoutId, status: { in: ['pending', 'failed'] } },
    data: { status: 'sent', attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return payout;
  try {
    const res = await getPaymentProvider().payout({ payoutId, operatorId: payout.operatorId, amountKzt: payout.amountKzt });
    return prisma.payout.update({
      where: { id: payoutId },
      data: { status: 'paid', paidAt: new Date(), providerPayoutId: res.providerPayoutId, lastError: null },
    });
  } catch (err) {
    const attempts = payout.attempts + 1;
    return prisma.payout.update({
      where: { id: payoutId },
      data: {
        status: 'failed',
        lastError: String((err as Error).message ?? err).slice(0, 500),
        scheduledAt: addMinutes(new Date(), Math.min(60, 2 ** attempts)),
      },
    });
  }
}

/** Возврат покупателю из админки (споры). */
export async function refundOrder(orderId: string, amountKzt: number, adminId: string, comment?: string) {
  const provider = getPaymentProvider();
  const order = await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    const payment = await tx.payment.findFirst({ where: { orderId, status: { in: ['captured', 'partially_refunded'] } } });
    if (!payment?.providerPaymentId) throw new AppError('ORDER_WRONG_STATUS', 409);
    const left = payment.amountKzt - payment.refundedKzt;
    if (amountKzt <= 0 || amountKzt > left) throw new AppError('VALIDATION', 400, { maxRefundKzt: left });
    await provider.refund(payment.providerPaymentId, amountKzt);
    const refunded = payment.refundedKzt + amountKzt;
    await tx.payment.update({
      where: { id: payment.id },
      data: { refundedKzt: refunded, status: refunded >= payment.amountKzt ? 'refunded' : 'partially_refunded' },
    });
    await tx.orderStatusHistory.create({
      data: { orderId, fromStatus: order.status, toStatus: order.status, actor: 'admin', actorId: adminId, comment: `Возврат ${amountKzt} ₸. ${comment ?? ''}`.trim() },
    });
    return order;
  });
  await audit({ actorKind: 'admin', actorId: adminId, action: 'payment.refund', targetType: 'order', targetId: orderId, details: { amountKzt, comment } });
  await notifyUser(order.buyerId, 'order_refunded', { amount: amountKzt.toLocaleString('ru-RU'), number: order.number }, 'orders', { orderId });
  await emitOrderUpdate(orderId);
}

// ─── Фоновые переходы ──────────────────────────────────────────────

export async function completeOrder(orderId: string) {
  const settings = await getSettings();
  const order = await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.status !== 'confirmed') return null;
    const updated = await setStatus(tx, order, 'completed', 'system', null, { completedAt: new Date() });
    await tx.operator.update({ where: { id: order.operatorId }, data: { completedOrders: { increment: 1 } } });
    // Вложения переписки (там могут быть фото паспортов) удаляются через 90 дней после поездки.
    await tx.$executeRaw`
      UPDATE "StoredFile" f SET "deleteAfter" = ${addDays(new Date(), settings.chat_attachment_retention_days)}
      FROM "ChatAttachment" a JOIN "ChatMessage" m ON m.id = a."messageId" JOIN "Chat" c ON c.id = m."chatId"
      WHERE a."fileId" = f.id AND c."buyerId" = ${order.buyerId}::uuid AND c."operatorId" = ${order.operatorId}::uuid
        AND f."deleteAfter" IS NULL`;
    return updated;
  });
  if (!order) return;
  await emitOrderUpdate(orderId);
  const buyer = await prisma.user.findUnique({ where: { id: order.buyerId } });
  await notifyUser(order.buyerId, 'review_request', { dest: await tourLabel(order.tourId, (buyer?.language ?? 'ru') as Lang) }, 'orders', { orderId });
}

export async function findOrdersToComplete() {
  return prisma.order.findMany({
    where: { status: 'confirmed', tour: { returnDate: { lt: kzToday() } } },
    select: { id: true },
    take: 200,
  });
}

// ─── Представление заказа ──────────────────────────────────────────

const orderInclude = {
  tour: { include: { destination: true, photos: { orderBy: { position: 'asc' as const }, take: 1 } } },
  operator: true,
  buyer: true,
  review: { select: { id: true } },
} satisfies Prisma.OrderInclude;

export type OrderFull = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
export { orderInclude };

export function serializeOrder(o: OrderFull, lang: Lang, viewer: 'buyer' | 'operator' | 'admin') {
  const base = {
    id: o.id,
    number: o.number,
    status: o.status,
    travelersCount: o.travelersCount,
    tour: {
      id: o.tourId,
      destination: destinationName(o.tour.destination, lang),
      departureDate: isoDate(o.tour.departureDate),
      returnDate: isoDate(o.tour.returnDate),
      nights: o.tour.nights,
      mealPlan: o.tour.mealPlan,
      hotelStars: o.tour.hotelStars,
      photoUrl: o.tour.photos[0] ? fileUrl(o.tour.photos[0].fileId) : null,
    },
    operatorDeadlineAt: o.operatorDeadlineAt?.toISOString() ?? null,
    paymentDeadlineAt: o.paymentDeadlineAt.toISOString(),
    confirmedAt: o.confirmedAt?.toISOString() ?? null,
    completedAt: o.completedAt?.toISOString() ?? null,
    rejectionReason: o.rejectionReason,
    createdAt: o.createdAt.toISOString(),
  };
  if (viewer === 'buyer') {
    return {
      ...base,
      totalKzt: o.totalKzt,
      buyerPriceKzt: o.buyerPriceKzt,
      paymentMethod: o.paymentMethod,
      firstTravelerName: o.firstTravelerName,
      operator: { id: o.operatorId, name: o.operator.companyName },
      canReview: o.status === 'completed' && !o.review,
    };
  }
  if (viewer === 'operator') {
    return {
      ...base,
      operatorAmountKzt: o.operatorAmountKzt,
      operatorPriceKzt: o.operatorPriceKzt,
      buyer: { id: o.buyerId, name: shortBuyerName(o.buyer.name) },
      firstTravelerName: ['confirmed', 'completed', 'cancelled_by_operator'].includes(o.status) ? o.firstTravelerName : null,
    };
  }
  return {
    ...base,
    totalKzt: o.totalKzt,
    operatorAmountKzt: o.operatorAmountKzt,
    feeAmountKzt: o.feeAmountKzt,
    paymentMethod: o.paymentMethod,
    firstTravelerName: o.firstTravelerName,
    buyer: { id: o.buyerId, name: o.buyer.name, phone: o.buyer.phone },
    operator: { id: o.operatorId, name: o.operator.companyName },
  };
}

function shortBuyerName(name: string | null) {
  if (!name) return '—';
  const [first, last] = name.trim().split(/\s+/);
  return last ? `${first} ${last[0]}.` : first;
}
