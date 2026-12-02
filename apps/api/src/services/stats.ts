import { Prisma } from '@prisma/client';
import { prisma } from '../db.js';

/** Рейтинг оператора — средняя оценка опубликованных отзывов, до десятых (ТЗ, раздел 3.7). */
export async function recalcOperatorRating(operatorId: string) {
  const agg = await prisma.review.aggregate({
    where: { operatorId, status: 'published' },
    _avg: { rating: true },
    _count: true,
  });
  await prisma.operator.update({
    where: { id: operatorId },
    data: {
      ratingAvg: agg._avg.rating != null ? new Prisma.Decimal(Math.round(agg._avg.rating * 10) / 10) : null,
      reviewsCount: agg._count,
    },
  });
}

/**
 * Доля отменённых оператором броней и медиана времени ответа в чате за 30 дней (ТЗ, раздел 3.8).
 * Время ответа: от сообщения покупателя до первого следующего ответа оператора.
 */
export async function recalcOperatorStats(operatorId: string) {
  const [decided, cancelled] = await Promise.all([
    prisma.order.count({
      where: { operatorId, status: { in: ['confirmed', 'completed', 'rejected', 'expired', 'cancelled_by_operator'] } },
    }),
    prisma.order.count({ where: { operatorId, status: { in: ['rejected', 'expired', 'cancelled_by_operator'] } } }),
  ]);

  const rows = await prisma.$queryRaw<{ median: number | null }[]>`
    WITH buyer_msgs AS (
      SELECT m."chatId", m."sentAt"
      FROM "ChatMessage" m JOIN "Chat" c ON c.id = m."chatId"
      WHERE c."operatorId" = ${operatorId}::uuid AND m."senderKind" = 'buyer'
        AND m."sentAt" > now() - interval '30 days'
    ),
    replies AS (
      SELECT EXTRACT(EPOCH FROM (
        SELECT min(r."sentAt") FROM "ChatMessage" r
        WHERE r."chatId" = b."chatId" AND r."senderKind" = 'operator' AND r."sentAt" > b."sentAt"
      ) - b."sentAt") AS secs
      FROM buyer_msgs b
    )
    SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY secs)::float AS median FROM replies WHERE secs IS NOT NULL`;

  await prisma.operator.update({
    where: { id: operatorId },
    data: {
      cancelRate: new Prisma.Decimal(decided ? Math.round((cancelled / decided) * 1000) / 1000 : 0),
      responseTimeMedianSec: rows[0]?.median != null ? Math.round(rows[0].median) : null,
    },
  });
}
