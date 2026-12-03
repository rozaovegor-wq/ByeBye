import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireUser } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import { pick, type Lang } from '../lib/i18n.js';
import { parse, uuid } from '../lib/validation.js';
import { audit } from '../services/audit.js';

export async function serializeMe(userId: string, lang: Lang) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      homeCity: true,
      memberships: { include: { operator: true } },
      _count: { select: { favorites: true, orders: { where: { status: { in: ['confirmed', 'completed'] } } } } },
    },
  });
  const op = user.memberships[0]?.operator;
  return {
    id: user.id,
    phone: user.phone,
    name: user.name,
    language: user.language,
    homeCity: user.homeCity ? { id: user.homeCity.id, name: pick(user.homeCity, 'name', lang) } : null,
    tripsCount: user._count.orders,
    favoritesCount: user._count.favorites,
    operator: op ? { id: op.id, companyName: op.companyName, status: op.status } : null,
  };
}

export async function meRoutes(app: FastifyInstance) {
  app.get('/me', async (req) => {
    const user = await requireUser(req);
    return serializeMe(user.id, req.lang);
  });

  app.patch('/me', async (req) => {
    const user = await requireUser(req);
    const body = parse(
      z.object({
        name: z.string().trim().min(1).max(60).optional(),
        language: z.enum(['kz', 'ru', 'en']).optional(),
        homeCityId: uuid.optional(),
      }),
      req.body,
    );
    if (body.homeCityId && !(await prisma.city.findUnique({ where: { id: body.homeCityId } }))) {
      throw new AppError('VALIDATION');
    }
    await prisma.user.update({ where: { id: user.id }, data: body });
    return serializeMe(user.id, req.lang);
  });

  /** Удаление аккаунта — требование App Store и Google Play. Данные обезличиваются, заказы остаются для отчётности. */
  app.delete('/me', async (req) => {
    const user = await requireUser(req);
    const active = await prisma.order.count({
      where: { buyerId: user.id, status: { in: ['created', 'awaiting_operator', 'confirmed'] } },
    });
    if (active > 0) throw new AppError('HAS_ACTIVE_ORDERS', 409);
    const isOperator = await prisma.operatorMember.count({ where: { userId: user.id } });
    if (isOperator) throw new AppError('HAS_ACTIVE_ORDERS', 409, { reason: 'operator_account' });
    await prisma.$transaction([
      prisma.session.updateMany({ where: { userId: user.id }, data: { revokedAt: new Date() } }),
      prisma.pushToken.deleteMany({ where: { userId: user.id } }),
      prisma.favorite.deleteMany({ where: { userId: user.id } }),
      prisma.user.update({
        where: { id: user.id },
        data: { phone: null, name: null, status: 'deleted', deletedAt: new Date() },
      }),
    ]);
    await audit({ actorKind: 'user', actorId: user.id, action: 'user.delete', targetType: 'user', targetId: user.id });
    return { ok: true };
  });

  app.get('/me/notifications', async (req) => {
    const user = await requireUser(req);
    const s = await prisma.buyerSettings.upsert({ where: { userId: user.id }, create: { userId: user.id }, update: {} });
    return { newTours: s.notifyNewTours, favorites: s.notifyFavorites, orders: s.notifyOrders };
  });

  app.patch('/me/notifications', async (req) => {
    const user = await requireUser(req);
    const b = parse(
      z.object({ newTours: z.boolean().optional(), favorites: z.boolean().optional(), orders: z.boolean().optional() }),
      req.body,
    );
    const data = { notifyNewTours: b.newTours, notifyFavorites: b.favorites, notifyOrders: b.orders };
    const s = await prisma.buyerSettings.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
    return { newTours: s.notifyNewTours, favorites: s.notifyFavorites, orders: s.notifyOrders };
  });

  app.put('/me/saved-filters', async (req) => {
    const user = await requireUser(req);
    const filters = parse(z.record(z.string(), z.unknown()), req.body);
    await prisma.buyerSettings.upsert({
      where: { userId: user.id },
      create: { userId: user.id, savedFilters: filters as never },
      update: { savedFilters: filters as never },
    });
    return { ok: true };
  });

  app.post('/me/push-tokens', async (req) => {
    const user = await requireUser(req);
    const b = parse(z.object({ token: z.string().min(10).max(500), platform: z.enum(['ios', 'android']) }), req.body);
    await prisma.pushToken.upsert({
      where: { token: b.token },
      create: { userId: user.id, token: b.token, platform: b.platform },
      update: { userId: user.id, platform: b.platform },
    });
    return { ok: true };
  });

  app.delete('/me/push-tokens/:token', async (req) => {
    const user = await requireUser(req);
    const { token } = req.params as { token: string };
    await prisma.pushToken.deleteMany({ where: { token, userId: user.id } });
    return { ok: true };
  });
}
