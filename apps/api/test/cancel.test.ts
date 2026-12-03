import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { mockPayments } from '../src/providers/payments.js';
import { api, createApprovedOperator, createOrder, createPublishedTour, loginUser, mockPay } from './helpers.js';

let op: Awaited<ReturnType<typeof createApprovedOperator>>;
beforeAll(async () => {
  op = await createApprovedOperator();
});

describe('отмена брони покупателем до подтверждения (ТЗ, вопрос 16)', () => {
  it('после оплаты: холд снимается, места возвращаются, оператор видит заявку в завершённых', async () => {
    const tourId = await createPublishedTour(op.token, { seatsTotal: 2 });
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 2);
    await mockPay(o.body.order.id);
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).status).toBe('sold_out');

    mockPayments.calls.length = 0;
    const r = await api('POST', `/api/v1/orders/${o.body.order.id}/cancel`, { token: buyer.token });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('cancelled_by_buyer');
    expect(mockPayments.calls.map((c) => c.op)).toEqual(['release']);
    expect((await prisma.payment.findFirstOrThrow({ where: { orderId: o.body.order.id } })).status).toBe('released');
    const tour = await prisma.tour.findUniqueOrThrow({ where: { id: tourId } });
    expect(tour.seatsReserved).toBe(0);
    expect(tour.status).toBe('on_sale');

    const pending = await api('GET', '/api/v1/operator/orders?tab=pending', { token: op.token });
    expect(pending.body.items.some((x: any) => x.id === o.body.order.id)).toBe(false);
    const done = await api('GET', '/api/v1/operator/orders?tab=completed', { token: op.token });
    expect(done.body.items.some((x: any) => x.id === o.body.order.id)).toBe(true);
    // Подтвердить отменённую бронь нельзя.
    const late = await api('POST', `/api/v1/operator/orders/${o.body.order.id}/confirm`, { token: op.token });
    expect(late.body.error.code).toBe('ORDER_WRONG_STATUS');
    // Отмена не портит оператору долю отмен.
    const { recalcOperatorStats } = await import('../src/services/stats.js');
    await recalcOperatorStats(op.operatorId);
    const stats = await prisma.operator.findUniqueOrThrow({ where: { id: op.operatorId } });
    expect(Number(stats.cancelRate)).toBe(0);
  });

  it('до оплаты: заказ закрывается без обращения к банку', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 1);
    mockPayments.calls.length = 0;
    const r = await api('POST', `/api/v1/orders/${o.body.order.id}/cancel`, { token: buyer.token });
    expect(r.body.status).toBe('cancelled_by_buyer');
    expect(mockPayments.calls).toHaveLength(0);
    // Поздняя оплата после отмены сразу разблокируется.
    await mockPay(o.body.order.id);
    expect(mockPayments.calls.map((c) => c.op)).toEqual(['release']);
  });

  it('подтверждённую бронь сам не отменить; чужую — тоже', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const stranger = await loginUser();
    const o = await createOrder(buyer.token, tourId, 1);
    await mockPay(o.body.order.id);
    expect((await api('POST', `/api/v1/orders/${o.body.order.id}/cancel`, { token: stranger.token })).status).toBe(404);
    await api('POST', `/api/v1/operator/orders/${o.body.order.id}/confirm`, { token: op.token });
    const r = await api('POST', `/api/v1/orders/${o.body.order.id}/cancel`, { token: buyer.token });
    expect(r.body.error.code).toBe('ORDER_WRONG_STATUS');
  });

  it('одновременно «отменить» и «подтвердить»: выигрывает одно действие, деньги в согласованном состоянии', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 1);
    await mockPay(o.body.order.id);
    const [c, k] = await Promise.all([
      api('POST', `/api/v1/orders/${o.body.order.id}/cancel`, { token: buyer.token }),
      api('POST', `/api/v1/operator/orders/${o.body.order.id}/confirm`, { token: op.token }),
    ]);
    expect([c.status, k.status].filter((s) => s === 200)).toHaveLength(1);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: o.body.order.id }, include: { payments: true, payouts: true } });
    if (order.status === 'confirmed') {
      expect(order.payments[0].status).toBe('captured');
      expect(order.payouts).toHaveLength(1);
    } else {
      expect(order.status).toBe('cancelled_by_buyer');
      expect(order.payments[0].status).toBe('released');
      expect(order.payouts).toHaveLength(0);
    }
  });
});

describe('избранное', () => {
  it('когда места раскупают, тем, у кого тур в избранном, приходит «осталось мало мест»', async () => {
    const { consolePush } = await import('../src/providers/messaging.js');
    const tourId = await createPublishedTour(op.token, { seatsTotal: 5 });
    const fan = await loginUser();
    await api('POST', '/api/v1/me/push-tokens', { token: fan.token, body: { token: `ExponentPushToken[fan-${Date.now()}]`, platform: 'ios' } });
    await api('PUT', `/api/v1/favorites/${tourId}`, { token: fan.token });

    const buyer = await loginUser();
    consolePush.sent.length = 0;
    const o = await createOrder(buyer.token, tourId, 3); // было 5 мест — осталось 2
    await mockPay(o.body.order.id);
    const lowSeats = consolePush.sent.filter((p) => p.message.title === 'Осталось мало мест');
    expect(lowSeats).toHaveLength(1);
    expect(lowSeats[0].message.body).toContain('2');
  });
});
