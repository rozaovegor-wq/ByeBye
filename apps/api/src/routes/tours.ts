import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { optionalUser } from '../lib/auth.js';
import { notFound } from '../lib/errors.js';
import { parse } from '../lib/validation.js';
import { addDays, kzToday } from '../lib/time.js';
import { getSettings } from '../services/settings.js';
import {
  serializeOperatorPublic,
  serializeTourCard,
  serializeTourDetails,
  tourInclude,
  visibleTourWhere,
} from '../services/tours.js';

/** Список через запятую в адресе запроса: ?meals=breakfast,all_inclusive */
const csvList = z
  .string()
  .max(200)
  .optional()
  .transform((v) => (v ? v.split(',').filter(Boolean) : undefined));

const searchQuery = z.object({
  fromCityId: z.string().uuid().optional(),
  q: z.string().trim().max(60).optional(),
  destinationId: z.string().uuid().optional(),
  when: z.enum(['today_tomorrow', 'week', 'two_weeks', 'any']).default('any'),
  travelers: z.coerce.number().int().min(1).max(6).default(1),
  maxPrice: z.coerce.number().int().positive().optional(),
  meals: csvList.pipe(z.array(z.enum(['none', 'breakfast', 'half_board', 'all_inclusive'])).max(4).optional()),
  stars: csvList.pipe(z.array(z.enum(['1', '2', '3', '4', '5'])).max(5).optional()).transform((v) => v?.map(Number)),
  minRating: z.coerce.number().min(0).max(5).optional(),
  sort: z.enum(['departure', 'ending_soon', 'price']).default('departure'),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

async function favoriteSet(userId: string | undefined, tourIds: string[]) {
  if (!userId || tourIds.length === 0) return new Set<string>();
  const favs = await prisma.favorite.findMany({ where: { userId, tourId: { in: tourIds } }, select: { tourId: true } });
  return new Set(favs.map((f) => f.tourId));
}

export async function tourRoutes(app: FastifyInstance) {
  /** Лента горящих туров и поиск с фильтрами (ТЗ, разделы 4.3 и 4.4). */
  app.get('/tours', async (req) => {
    const q = parse(searchQuery, req.query);
    const user = await optionalUser(req);
    const today = kzToday();
    const and: Prisma.TourWhereInput[] = [visibleTourWhere(), { departureDate: { gte: today } }];
    if (q.fromCityId) and.push({ departureCityId: q.fromCityId });
    if (q.destinationId) and.push({ destinationId: q.destinationId });
    if (q.q) and.push({ destination: { searchText: { contains: q.q.toLowerCase() } } });
    const horizon = { today_tomorrow: 1, week: 7, two_weeks: 14, any: null }[q.when];
    if (horizon != null) and.push({ departureDate: { lte: addDays(today, horizon) } });
    if (q.maxPrice) and.push({ buyerPriceKzt: { lte: q.maxPrice } });
    if (q.meals?.length) and.push({ mealPlan: { in: q.meals } });
    if (q.stars?.length) and.push({ hotelStars: { in: q.stars } });
    if (q.minRating) and.push({ operator: { ratingAvg: { gte: q.minRating } } });

    const orderBy: Prisma.TourOrderByWithRelationInput[] =
      q.sort === 'price'
        ? [{ buyerPriceKzt: 'asc' }, { departureDate: 'asc' }]
        : q.sort === 'ending_soon'
          ? [{ offerValidUntil: 'asc' }, { departureDate: 'asc' }]
          : [{ departureDate: 'asc' }, { buyerPriceKzt: 'asc' }];
    orderBy.push({ id: 'asc' });

    // Свободных мест не меньше, чем туристов: сравнение двух колонок делаем запросом в SQL.
    let seatFilterIds: string[] | undefined;
    if (q.travelers > 1) {
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Tour" WHERE status = 'on_sale' AND "seatsTotal" - "seatsReserved" >= ${q.travelers}`;
      seatFilterIds = rows.map((r) => r.id);
      and.push({ id: { in: seatFilterIds } });
    }

    const offset = q.cursor ? Math.max(0, parseInt(Buffer.from(q.cursor, 'base64url').toString(), 10) || 0) : 0;
    const rows = await prisma.tour.findMany({ where: { AND: and }, include: tourInclude, orderBy, skip: offset, take: q.limit + 1 });
    const page = rows.slice(0, q.limit);
    const favs = await favoriteSet(user?.id, page.map((t) => t.id));
    return {
      items: await Promise.all(page.map((t) => serializeTourCard(t, req.lang, favs))),
      nextCursor: rows.length > q.limit ? Buffer.from(String(offset + q.limit)).toString('base64url') : null,
    };
  });

  /** Карточка тура (ТЗ, раздел 4.5). Недоступный тур тоже отдаём — с причиной в availability. */
  app.get('/tours/:id', async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const tour = await prisma.tour.findUnique({ where: { id }, include: tourInclude });
    if (!tour || tour.status === 'draft' || tour.status === 'moderation' || tour.status === 'changes_requested') throw notFound();
    const user = await optionalUser(req);
    const isOwnOperator = user
      ? (await prisma.operatorMember.count({ where: { userId: user.id, operatorId: tour.operatorId } })) > 0
      : false;
    if (!isOwnOperator) await prisma.tour.update({ where: { id }, data: { viewsCount: { increment: 1 } } });
    return serializeTourDetails(tour, req.lang, await favoriteSet(user?.id, [id]));
  });

  /** «Показать похожие туры»: то же направление или страна, вылет ±7 дней. */
  app.get('/tours/:id/similar', async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const tour = await prisma.tour.findUnique({ where: { id }, include: { destination: true } });
    if (!tour) throw notFound();
    const user = await optionalUser(req);
    const base = tour.departureDate ?? kzToday();
    const rows = await prisma.tour.findMany({
      where: {
        AND: [
          visibleTourWhere(),
          { id: { not: id } },
          { departureDate: { gte: kzToday(), lte: addDays(base, 7) } },
          tour.destination ? { destination: { countryNameRu: tour.destination.countryNameRu } } : {},
        ],
      },
      include: tourInclude,
      orderBy: [{ departureDate: 'asc' }],
      take: 10,
    });
    const favs = await favoriteSet(user?.id, rows.map((t) => t.id));
    return { items: await Promise.all(rows.map((t) => serializeTourCard(t, req.lang, favs))) };
  });

  app.get('/operators/:id', async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const op = await prisma.operator.findUnique({ where: { id } });
    if (!op || op.status !== 'approved') throw notFound();
    const s = await getSettings();
    return serializeOperatorPublic(op, s.new_seller_min_completed);
  });

  app.get('/operators/:id/reviews', async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const { cursor, limit } = parse(
      z.object({ cursor: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }),
      req.query,
    );
    const rows = await prisma.review.findMany({
      where: { operatorId: id, status: 'published' },
      include: { author: true, order: { include: { tour: { include: { destination: true } } } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map((r) => ({
        id: r.id,
        authorName: shortName(r.author.name),
        rating: r.rating,
        tags: r.tags,
        text: r.text,
        destination: r.order.tour.destination ? pickDest(r.order.tour.destination, req.lang) : null,
        createdAt: r.createdAt.toISOString(),
      })),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  });
}

/** «Айдар Нурланов» → «Айдар Н.» — полное имя покупателя другим не показываем. */
export function shortName(name: string | null): string {
  if (!name) return '—';
  const [first, last] = name.trim().split(/\s+/);
  return last ? `${first} ${last[0]}.` : first;
}

function pickDest(d: { countryNameRu: string; countryNameKz: string; countryNameEn: string; resortNameRu: string | null; resortNameKz: string | null; resortNameEn: string | null }, lang: string) {
  const sfx = lang === 'kz' ? 'Kz' : lang === 'en' ? 'En' : 'Ru';
  const rec = d as unknown as Record<string, string | null>;
  return { country: rec[`countryName${sfx}`], resort: rec[`resortName${sfx}`] };
}
