import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireUser } from '../lib/auth.js';
import { notFound } from '../lib/errors.js';
import { parse } from '../lib/validation.js';
import { serializeTourCard, tourAvailability, tourInclude } from '../services/tours.js';

export async function favoriteRoutes(app: FastifyInstance) {
  /** Избранное (ТЗ, раздел 4.10): снижение цены с момента добавления и доступность тура. */
  app.get('/favorites', async (req) => {
    const user = await requireUser(req);
    const favs = await prisma.favorite.findMany({
      where: { userId: user.id },
      include: { tour: { include: tourInclude } },
      orderBy: { createdAt: 'desc' },
    });
    const ids = new Set(favs.map((f) => f.tourId));
    return {
      items: await Promise.all(
        favs.map(async (f) => ({
          ...(await serializeTourCard(f.tour, req.lang, ids)),
          availability: tourAvailability(f.tour, f.tour.operator),
          priceWhenAddedKzt: f.priceWhenAddedKzt,
          priceDropKzt: Math.max(0, f.priceWhenAddedKzt - (f.tour.buyerPriceKzt ?? f.priceWhenAddedKzt)),
        })),
      ),
    };
  });

  app.put('/favorites/:tourId', async (req) => {
    const user = await requireUser(req);
    const { tourId } = parse(z.object({ tourId: z.string().uuid() }), req.params);
    const tour = await prisma.tour.findUnique({ where: { id: tourId } });
    if (!tour || !tour.buyerPriceKzt || tour.status === 'draft') throw notFound();
    await prisma.favorite.upsert({
      where: { userId_tourId: { userId: user.id, tourId } },
      create: { userId: user.id, tourId, priceWhenAddedKzt: tour.buyerPriceKzt },
      update: {},
    });
    return { ok: true };
  });

  app.delete('/favorites/:tourId', async (req) => {
    const user = await requireUser(req);
    const { tourId } = parse(z.object({ tourId: z.string().uuid() }), req.params);
    await prisma.favorite.deleteMany({ where: { userId: user.id, tourId } });
    return { ok: true };
  });
}
