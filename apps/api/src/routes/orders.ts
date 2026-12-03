import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireUser } from '../lib/auth.js';
import { AppError, notFound } from '../lib/errors.js';
import { limit } from '../lib/rateLimit.js';
import { parse } from '../lib/validation.js';
import { cancelByBuyer, createOrder, orderInclude, quote, serializeOrder } from '../services/orders.js';
import { recalcOperatorRating } from '../services/stats.js';

const reviewTags = ['as_described', 'fast_reply', 'polite', 'helpful'] as const;

export async function orderRoutes(app: FastifyInstance) {
  app.post('/orders/quote', async (req) => {
    await requireUser(req);
    const b = parse(z.object({ tourId: z.string().uuid(), travelers: z.number().int().min(1).max(6) }), req.body);
    return quote(b.tourId, b.travelers);
  });

  /** Бронирование: создаёт заказ и платёж, возвращает ссылку на страницу оплаты. Нужен заголовок Idempotency-Key. */
  app.post('/orders', { config: limit(30, '1 hour') }, async (req) => {
    const user = await requireUser(req);
    const key = req.headers['idempotency-key'];
    if (typeof key !== 'string' || key.length < 8 || key.length > 100) throw new AppError('VALIDATION', 400, { header: 'Idempotency-Key' });
    const b = parse(
      z.object({
        tourId: z.string().uuid(),
        travelers: z.number().int().min(1).max(6),
        expectedTotalKzt: z.number().int().positive(),
        firstTravelerName: z.string().trim().min(2).max(100),
        paymentMethod: z.enum(['card', 'kaspi', 'apple_pay', 'google_pay']),
      }),
      req.body,
    );
    const { order, redirectUrl } = await createOrder(user, b, `${user.id}:${key}`);
    const full = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
    return { order: serializeOrder(full, req.lang, 'buyer'), payment: { redirectUrl } };
  });

  app.get('/orders', async (req) => {
    const user = await requireUser(req);
    const { tab } = parse(z.object({ tab: z.enum(['upcoming', 'past']).default('upcoming') }), req.query);
    const upcoming = ['awaiting_operator', 'confirmed'] as const;
    const orders = await prisma.order.findMany({
      where: {
        buyerId: user.id,
        status: tab === 'upcoming' ? { in: [...upcoming] } : { notIn: [...upcoming, 'created'] },
      },
      include: orderInclude,
      orderBy: tab === 'upcoming' ? { tour: { departureDate: 'asc' } } : { createdAt: 'desc' },
      take: 100,
    });
    return { items: orders.map((o) => serializeOrder(o, req.lang, 'buyer')) };
  });

  app.get('/orders/:id', async (req) => {
    const user = await requireUser(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const o = await prisma.order.findUnique({ where: { id }, include: orderInclude });
    if (!o || o.buyerId !== user.id) throw notFound();
    // Пока заказ не оплачен — ссылка на страницу оплаты, чтобы вернуться к ней из приложения.
    const payment = o.status === 'created' ? await prisma.payment.findFirst({ where: { orderId: id, status: 'pending' } }) : null;
    return { ...serializeOrder(o, req.lang, 'buyer'), paymentUrl: payment?.redirectUrl ?? null };
  });

  /** Отмена брони покупателем до подтверждения оператором. */
  app.post('/orders/:id/cancel', async (req) => {
    const user = await requireUser(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    await cancelByBuyer(user.id, id);
    const o = await prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return serializeOrder(o, req.lang, 'buyer');
  });

  /** Отзыв — только после поездки, оплаченной через приложение, один на заказ (ТЗ, раздел 3.7). */
  app.post('/orders/:id/review', async (req) => {
    const user = await requireUser(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const b = parse(
      z.object({
        rating: z.number().int().min(1).max(5),
        tags: z.array(z.enum(reviewTags)).max(4).default([]),
        text: z.string().trim().max(2000).optional(),
      }),
      req.body,
    );
    const o = await prisma.order.findUnique({ where: { id }, include: { review: true } });
    if (!o || o.buyerId !== user.id) throw notFound();
    if (o.status !== 'completed') throw new AppError('ORDER_NOT_COMPLETED', 409);
    if (o.review) throw new AppError('REVIEW_EXISTS', 409);
    const review = await prisma.review.create({
      data: { orderId: id, operatorId: o.operatorId, authorId: user.id, rating: b.rating, tags: b.tags, text: b.text || null },
    });
    await recalcOperatorRating(o.operatorId);
    return { id: review.id };
  });
}
