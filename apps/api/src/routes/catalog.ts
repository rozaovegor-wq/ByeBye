import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { pick } from '../lib/i18n.js';
import { parse } from '../lib/validation.js';
import { getPaymentProvider } from '../providers/payments.js';
import { getSettings } from '../services/settings.js';

export async function catalogRoutes(app: FastifyInstance) {
  app.get('/cities', async (req) => {
    const cities = await prisma.city.findMany({ orderBy: [{ isFeatured: 'desc' }, { sortOrder: 'asc' }] });
    return { items: cities.map((c) => ({ id: c.id, code: c.code, name: pick(c, 'name', req.lang), isFeatured: c.isFeatured })) };
  });

  app.get('/destinations', async (req) => {
    const { q } = parse(z.object({ q: z.string().trim().max(60).optional() }), req.query);
    const items = await prisma.destination.findMany({
      where: q ? { searchText: { contains: q.toLowerCase() } } : undefined,
      take: 20,
      orderBy: { countryNameRu: 'asc' },
    });
    return {
      items: items.map((d) => ({
        id: d.id,
        country: pick(d, 'countryName', req.lang),
        resort: pick(d, 'resortName', req.lang),
      })),
    };
  });

  app.get('/config', async () => {
    const s = await getSettings();
    return {
      feeRate: s.fee_rate,
      operatorResponseMinutes: s.operator_response_minutes,
      lowSeatsThreshold: s.low_seats_threshold,
      maxTravelers: s.max_travelers,
      paymentMethods: getPaymentProvider().methods,
    };
  });
}
