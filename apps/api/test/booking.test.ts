import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../src/db.js';
import { mockPayments } from '../src/providers/payments.js';
import { consolePush } from '../src/providers/messaging.js';
import { jobCancelUnpaid, jobCompleteTrips, jobExpireOffers, jobExpireOperatorDeadlines, jobRetryPayouts } from '../src/jobs/scheduler.js';
import { api, createApprovedOperator, createOrder, createPublishedTour, findInFeed, loginUser, mockPay } from './helpers.js';

type Op = Awaited<ReturnType<typeof createApprovedOperator>>;
let op: Op;

beforeAll(async () => {
  op = await createApprovedOperator();
  await api('POST', '/api/v1/me/push-tokens', { token: op.token, body: { token: `ExponentPushToken[op-${randomUUID()}]`, platform: 'ios' } });
});

describe('полный путь брони и денег', () => {
  it('покупатель находит тур, платит, оператор подтверждает, деньги расходятся 800 000 + 32 000', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    await api('POST', '/api/v1/me/push-tokens', { token: buyer.token, body: { token: `ExponentPushToken[b-${randomUUID()}]`, platform: 'android' } });
    const almaty = await prisma.city.findUniqueOrThrow({ where: { code: 'ALA' } });

    // Лента: цена с 4%, оператор — «новый продавец».
    const card = await findInFeed(`fromCityId=${almaty.id}&q=турц&meals=all_inclusive&stars=5&travelers=2`, tourId, buyer.token);
    expect(card.buyerPriceKzt).toBe(416_000);
    expect(card.nights).toBe(7);
    expect(card.operator.isNew).toBe(true);
    expect(card.destination).toEqual({ country: 'Турция', resort: 'Анталья' });

    // Фильтр по цене отсекает тур.
    expect(await findInFeed(`fromCityId=${almaty.id}&maxPrice=400000`, tourId)).toBeUndefined();
    expect(await findInFeed(`fromCityId=${almaty.id}&travelers=6`, tourId)).toBeUndefined();

    // Бронь на двоих.
    const created = await createOrder(buyer.token, tourId, 2);
    expect(created.status).toBe(200);
    expect(created.body.order.status).toBe('created');
    expect(created.body.order.totalKzt).toBe(832_000);
    expect(created.body.payment.redirectUrl).toContain('/mock-pay/');
    const orderId = created.body.order.id;

    // Места заняты на время оплаты.
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).seatsReserved).toBe(2);

    // Оплата: деньги удержаны, у оператора 30 минут.
    const paid = await mockPay(orderId);
    expect(paid.statusCode).toBe(200);
    const afterPay = await api('GET', `/api/v1/orders/${orderId}`, { token: buyer.token });
    expect(afterPay.body.status).toBe('awaiting_operator');
    const minutesLeft = (Date.parse(afterPay.body.operatorDeadlineAt) - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(29);
    expect(minutesLeft).toBeLessThanOrEqual(30);
    expect((await prisma.payment.findFirstOrThrow({ where: { orderId } })).status).toBe('held');
    expect(consolePush.sent.some((p) => p.message.title === 'Новая заявка')).toBe(true);

    // Оператор видит заявку: к выплате 800 000, имя покупателя сокращено.
    const pending = await api('GET', '/api/v1/operator/orders?tab=pending', { token: op.token });
    const req = pending.body.items.find((o: any) => o.id === orderId);
    expect(req.operatorAmountKzt).toBe(800_000);
    expect(req.buyer.name).toBe('Айдар Н.');
    expect(req.totalKzt).toBeUndefined();

    // Подтверждение: списание и выплата оператору сразу.
    mockPayments.calls.length = 0;
    const confirmed = await api('POST', `/api/v1/operator/orders/${orderId}/confirm`, { token: op.token });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.status).toBe('confirmed');
    expect(mockPayments.calls.map((c) => c.op)).toEqual(['capture', 'payout']);
    expect((mockPayments.calls[1].args[0] as any).amountKzt).toBe(800_000);

    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payouts: true, payments: true } });
    expect(order.payments[0].status).toBe('captured');
    expect(order.payouts[0]).toMatchObject({ status: 'paid', amountKzt: 800_000 });
    expect(order.feeAmountKzt).toBe(32_000);

    // В чате — системные сообщения, в т. ч. подсказка про паспорта.
    const chats = await api('GET', '/api/v1/chats', { token: buyer.token });
    const chat = chats.body.items.find((c: any) => c.peer.id === op.operatorId);
    expect(chat.context.orderId).toBe(orderId);
    const msgs = await api('GET', `/api/v1/chats/${chat.id}/messages`, { token: buyer.token });
    const events = msgs.body.items.map((m: any) => m.systemEvent);
    expect(events).toEqual(['order_paid', 'order_confirmed', 'passport_request_hint']);
    expect(msgs.body.items[2].text).toContain('паспорт');
    expect(consolePush.sent.some((p) => p.message.title === 'Бронь подтверждена')).toBe(true);

    // Выплаты в кабинете оператора; сбор для оператора — 0 ₸.
    const payouts = await api('GET', '/api/v1/operator/payouts', { token: op.token });
    expect(payouts.body.platformFeeForOperatorKzt).toBe(0);
    expect(payouts.body.items.find((p: any) => p.orderId === orderId).status).toBe('paid');

    // Поездка прошла → «завершена», можно оставить отзыв, рейтинг пересчитывается.
    await prisma.tour.update({ where: { id: tourId }, data: { departureDate: new Date('2026-01-01'), returnDate: new Date('2026-01-08') } });
    await jobCompleteTrips();
    const done = await api('GET', `/api/v1/orders/${orderId}`, { token: buyer.token });
    expect(done.body.status).toBe('completed');
    expect(done.body.canReview).toBe(true);
    const review = await api('POST', `/api/v1/orders/${orderId}/review`, { token: buyer.token, body: { rating: 5, tags: ['as_described', 'fast_reply'], text: 'Всё совпало с описанием' } });
    expect(review.status).toBe(200);
    const dup = await api('POST', `/api/v1/orders/${orderId}/review`, { token: buyer.token, body: { rating: 4 } });
    expect(dup.body.error.code).toBe('REVIEW_EXISTS');
    const pub = await api('GET', `/api/v1/operators/${op.operatorId}`);
    expect(pub.body.ratingAvg).toBe(5);
    expect(pub.body.toursSold).toBeGreaterThanOrEqual(1);
    const reviews = await api('GET', `/api/v1/operators/${op.operatorId}/reviews`);
    expect(reviews.body.items[0].authorName).toBe('Айдар Н.');
  });
});

describe('деньги возвращаются, если оператор не подтвердил', () => {
  it('отказ оператора: холд снят, места освобождены, распроданный тур снова в продаже', async () => {
    const tourId = await createPublishedTour(op.token, { seatsTotal: 2 });
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 2);
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).status).toBe('sold_out');
    await mockPay(o.body.order.id);

    mockPayments.calls.length = 0;
    const r = await api('POST', `/api/v1/operator/orders/${o.body.order.id}/reject`, { token: op.token, body: { reason: 'Нет мест в отеле' } });
    expect(r.body.status).toBe('rejected');
    expect(mockPayments.calls.map((c) => c.op)).toEqual(['release']);
    const t = await prisma.tour.findUniqueOrThrow({ where: { id: tourId } });
    expect(t.seatsReserved).toBe(0);
    expect(t.status).toBe('on_sale');
    expect((await prisma.payment.findFirstOrThrow({ where: { orderId: o.body.order.id } })).status).toBe('released');
  });

  it('30 минут без ответа: бронь отменяется автоматически, подтвердить уже нельзя', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 1);
    const id = o.body.order.id;
    await mockPay(id);
    await prisma.order.update({ where: { id }, data: { operatorDeadlineAt: new Date(Date.now() - 1000) } });

    const late = await api('POST', `/api/v1/operator/orders/${id}/confirm`, { token: op.token });
    expect(late.body.error.code).toBe('DEADLINE_PASSED');

    expect(await jobExpireOperatorDeadlines()).toBeGreaterThanOrEqual(1);
    const after = await api('GET', `/api/v1/orders/${id}`, { token: buyer.token });
    expect(after.body.status).toBe('expired');
    expect((await prisma.payment.findFirstOrThrow({ where: { orderId: id } })).status).toBe('released');
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).seatsReserved).toBe(0);
  });
});

describe('опасные ситуации', () => {
  it('последнее место не продаётся дважды при одновременных покупках', async () => {
    const tourId = await createPublishedTour(op.token, { seatsTotal: 1 });
    const [b1, b2, b3] = await Promise.all([loginUser(), loginUser(), loginUser()]);
    const results = await Promise.all([b1, b2, b3].map((b) => createOrder(b.token, tourId, 1)));
    const ok = results.filter((r) => r.status === 200);
    expect(ok).toHaveLength(1);
    for (const r of results.filter((x) => x.status !== 200)) {
      expect(['TOUR_UNAVAILABLE', 'NOT_ENOUGH_SEATS']).toContain(r.body.error.code);
    }
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).seatsReserved).toBe(1);
  });

  it('если цена изменилась, покупатель видит новую сумму и подтверждает заново', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    await api('PATCH', `/api/v1/operator/tours/${tourId}`, { token: op.token, body: { operatorPriceKzt: 380_000 } });
    const r = await api('POST', '/api/v1/orders', {
      token: buyer.token,
      headers: { 'idempotency-key': randomUUID() },
      body: { tourId, travelers: 1, expectedTotalKzt: 416_000, firstTravelerName: 'TEST', paymentMethod: 'card' },
    });
    expect(r.body.error.code).toBe('PRICE_CHANGED');
    expect(r.body.error.details.totalKzt).toBe(395_200);
    // Изменение цены не отправляет тур на модерацию.
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).status).toBe('on_sale');
  });

  it('повтор запроса с тем же ключом не создаёт второй заказ и платёж', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const key = randomUUID();
    const a = await createOrder(buyer.token, tourId, 1, key);
    const b = await createOrder(buyer.token, tourId, 1, key);
    expect(b.body.order.id).toBe(a.body.order.id);
    expect(await prisma.order.count({ where: { buyerId: buyer.userId } })).toBe(1);
  });

  it('не оплатил за 15 минут — места возвращаются; поздний холд снимается сразу', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 2);
    const id = o.body.order.id;
    await prisma.order.update({ where: { id }, data: { paymentDeadlineAt: new Date(Date.now() - 1000) } });
    await jobCancelUnpaid();
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).status).toBe('payment_failed');
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).seatsReserved).toBe(0);

    mockPayments.calls.length = 0;
    await mockPay(id); // деньги заблокировались слишком поздно
    expect(mockPayments.calls.map((c) => c.op)).toEqual(['release']);
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).status).toBe('payment_failed');
  });

  it('отказ банка закрывает заказ и освобождает места', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 2);
    await mockPay(o.body.order.id, 'fail');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.body.order.id } })).status).toBe('payment_failed');
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).seatsReserved).toBe(0);
  });

  it('уведомление провайдера с неверной подписью отклоняется, повтор обрабатывается один раз', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 1);
    const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: o.body.order.id } });
    const body = JSON.stringify({ eventId: 'evt-1-' + payment.id, providerPaymentId: payment.providerPaymentId, type: 'held' });

    const forged = await api('POST', '/api/v1/webhooks/payments/mock', { body: JSON.parse(body), headers: { 'x-mock-signature': 'bad' } });
    expect(forged.status).toBe(401);

    const signed = { 'x-mock-signature': mockPayments.sign(body), 'content-type': 'application/json' };
    const { getApp } = await import('./helpers.js');
    const app = await getApp();
    const r1 = await app.inject({ method: 'POST', url: '/api/v1/webhooks/payments/mock', headers: signed, payload: body });
    const r2 = await app.inject({ method: 'POST', url: '/api/v1/webhooks/payments/mock', headers: signed, payload: body });
    expect(r1.json()).toEqual({ ok: true });
    expect(r2.json()).toEqual({ duplicate: true });
    const history = await prisma.orderStatusHistory.count({ where: { orderId: o.body.order.id, toStatus: 'awaiting_operator' } });
    expect(history).toBe(1);
  });

  it('сбой списания при подтверждении: заказ остаётся в ожидании, можно повторить', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 1);
    await mockPay(o.body.order.id);
    mockPayments.failNext.capture = true;
    const fail = await api('POST', `/api/v1/operator/orders/${o.body.order.id}/confirm`, { token: op.token });
    expect(fail.body.error.code).toBe('PAYMENT_ERROR');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.body.order.id } })).status).toBe('awaiting_operator');
    const retry = await api('POST', `/api/v1/operator/orders/${o.body.order.id}/confirm`, { token: op.token });
    expect(retry.body.status).toBe('confirmed');
  });

  it('выплата не ушла — повторяется фоновой задачей; отмена оператором замораживает её и открывает спор', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 1);
    const id = o.body.order.id;
    await mockPay(id);
    mockPayments.failNext.payout = true;
    await api('POST', `/api/v1/operator/orders/${id}/confirm`, { token: op.token });
    expect((await prisma.payout.findFirstOrThrow({ where: { orderId: id } })).status).toBe('failed');

    const cancel = await api('POST', `/api/v1/operator/orders/${id}/cancel`, { token: op.token, body: { reason: 'Отель закрылся' } });
    expect(cancel.body.status).toBe('cancelled_by_operator');
    expect((await prisma.payout.findFirstOrThrow({ where: { orderId: id } })).status).toBe('on_hold');
    await prisma.payout.updateMany({ where: { orderId: id }, data: { scheduledAt: new Date(0) } });
    await jobRetryPayouts();
    expect((await prisma.payout.findFirstOrThrow({ where: { orderId: id } })).status).toBe('on_hold');

    // Админка: спор и полный возврат покупателю.
    const { adminToken } = await import('./helpers.js');
    const disputes = await api('GET', '/api/admin/v1/disputes', { token: await adminToken() });
    const d = disputes.body.items.find((x: any) => x.order?.id === id);
    expect(d).toBeTruthy();
    const one = await api('GET', `/api/admin/v1/disputes/${d.id}`, { token: await adminToken() });
    expect(one.body.order.number).toBe(o.body.order.number);
    const tourCard = await api('GET', `/api/admin/v1/tours/${tourId}`, { token: await adminToken() });
    expect(tourCard.body.operator.id).toBe(op.operatorId);
    const refund = await api('POST', `/api/admin/v1/disputes/${d.id}/refund`, { token: await adminToken(), body: { amountKzt: 416_000 } });
    expect(refund.status).toBe(200);
    expect((await prisma.payment.findFirstOrThrow({ where: { orderId: id } })).status).toBe('refunded');
    const over = await api('POST', `/api/admin/v1/disputes/${d.id}/refund`, { token: await adminToken(), body: { amountKzt: 1 } });
    expect(over.status).toBe(409);
  });

  it('истёкший срок предложения снимает тур с продажи', async () => {
    const tourId = await createPublishedTour(op.token);
    await prisma.tour.update({ where: { id: tourId }, data: { offerValidUntil: new Date(Date.now() - 1000) } });
    await jobExpireOffers();
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).status).toBe('expired');
    const card = await api('GET', `/api/v1/tours/${tourId}`);
    expect(card.body.availability).toBe('expired');
  });

  it('без действующего страхового полиса туры оператора скрыты', async () => {
    const other = await createApprovedOperator();
    const tourId = await createPublishedTour(other.token);
    const almaty = await prisma.city.findUniqueOrThrow({ where: { code: 'ALA' } });
    const visible = async () => !!(await findInFeed(`fromCityId=${almaty.id}`, tourId));
    expect(await visible()).toBe(true);
    await prisma.operator.update({ where: { id: other.operatorId }, data: { insuranceValidUntil: new Date('2026-01-01') } });
    expect(await visible()).toBe(false);
    const buyer = await loginUser();
    const r = await createOrder(buyer.token, tourId, 1);
    expect(r.body.error.code).toBe('TOUR_UNAVAILABLE');
  });
});
