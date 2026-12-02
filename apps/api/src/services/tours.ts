import type { City, Destination, Operator, Prisma, Tour, TourPhoto } from '@prisma/client';
import { prisma, type Db } from '../db.js';
import { pick, type Lang } from '../lib/i18n.js';
import { buyerPrice } from '../lib/money.js';
import { isoDate, kzToday } from '../lib/time.js';
import { fileUrl } from './files.js';
import { getSettings } from './settings.js';

/**
 * Тур виден покупателям, только если он в продаже, срок предложения не истёк,
 * оператор одобрен и у него действующий страховой полис (ТЗ, разделы 3.2 и 3.6).
 */
export function visibleTourWhere(now = new Date()): Prisma.TourWhereInput {
  return {
    status: 'on_sale',
    offerValidUntil: { gt: now },
    operator: { status: 'approved', insuranceValidUntil: { gte: kzToday(now) } },
  };
}

export type TourWithRefs = Tour & {
  destination: Destination | null;
  departureCity: City | null;
  photos: TourPhoto[];
  operator: Operator;
};

export const tourInclude = {
  destination: true,
  departureCity: true,
  photos: { orderBy: { position: 'asc' as const } },
  operator: true,
} satisfies Prisma.TourInclude;

export function serializeOperatorBrief(op: Operator, newSellerMinCompleted: number) {
  return {
    id: op.id,
    name: op.companyName,
    ratingAvg: op.ratingAvg ? Number(op.ratingAvg) : null,
    reviewsCount: op.reviewsCount,
    toursSold: op.toursSold,
    isNew: op.completedOrders < newSellerMinCompleted,
    verified: op.status === 'approved',
  };
}

export function serializeOperatorPublic(op: Operator, newSellerMinCompleted: number) {
  return {
    ...serializeOperatorBrief(op, newSellerMinCompleted),
    onPlatformSince: op.approvedAt?.toISOString() ?? null,
    cancelRate: Number(op.cancelRate),
    responseTimeMedianSec: op.responseTimeMedianSec,
  };
}

export function tourAvailability(t: Tour, op: Operator, now = new Date()): 'available' | 'sold_out' | 'expired' | 'withdrawn' {
  if (t.status === 'sold_out' || (t.seatsTotal != null && t.seatsReserved >= t.seatsTotal)) return 'sold_out';
  if (t.status === 'expired' || (t.offerValidUntil && t.offerValidUntil <= now)) return 'expired';
  if (t.status !== 'on_sale' || op.status !== 'approved' || !op.insuranceValidUntil || op.insuranceValidUntil < kzToday(now)) return 'withdrawn';
  return 'available';
}

export function destinationName(d: Destination | null, lang: Lang) {
  return d ? { country: pick(d, 'countryName', lang), resort: pick(d, 'resortName', lang) } : null;
}

export function destinationLabel(d: Destination | null, lang: Lang): string {
  if (!d) return '';
  const n = destinationName(d, lang)!;
  return n.resort ? `${n.resort}, ${n.country}` : n.country ?? '';
}

export async function serializeTourCard(t: TourWithRefs, lang: Lang, favoriteIds?: Set<string>) {
  const s = await getSettings();
  return {
    id: t.id,
    photoUrl: t.photos[0] ? fileUrl(t.photos[0].fileId) : null,
    destination: destinationName(t.destination, lang),
    departureCity: t.departureCity ? { id: t.departureCity.id, name: pick(t.departureCity, 'name', lang) } : null,
    nights: t.nights,
    departureDate: isoDate(t.departureDate),
    returnDate: isoDate(t.returnDate),
    mealPlan: t.mealPlan,
    hotelStars: t.hotelStars,
    buyerPriceKzt: t.buyerPriceKzt,
    seatsLeft: t.seatsTotal != null ? Math.max(0, t.seatsTotal - t.seatsReserved) : null,
    lowSeats: t.seatsTotal != null && t.seatsTotal - t.seatsReserved <= s.low_seats_threshold,
    offerValidUntil: t.offerValidUntil?.toISOString() ?? null,
    isFavorite: favoriteIds ? favoriteIds.has(t.id) : false,
    operator: serializeOperatorBrief(t.operator, s.new_seller_min_completed),
  };
}

export async function serializeTourDetails(t: TourWithRefs, lang: Lang, favoriteIds?: Set<string>) {
  const s = await getSettings();
  return {
    ...(await serializeTourCard(t, lang, favoriteIds)),
    photos: t.photos.map((p) => fileUrl(p.fileId)),
    hotelName: t.hotelName,
    included: t.included,
    includedCustom: t.includedCustom,
    description: t.description,
    availability: tourAvailability(t, t.operator),
    operator: serializeOperatorPublic(t.operator, s.new_seller_min_completed),
  };
}

/** Тур с полями для кабинета оператора: своя цена, проданные места, просмотры, статус. */
export async function serializeOperatorTour(t: TourWithRefs, lang: Lang) {
  return {
    ...(await serializeTourCard(t, lang)),
    status: t.status,
    moderationComment: t.moderationComment,
    photos: t.photos.map((p) => ({ fileId: p.fileId, url: fileUrl(p.fileId) })),
    destinationId: t.destinationId,
    departureCityId: t.departureCityId,
    hotelName: t.hotelName,
    included: t.included,
    includedCustom: t.includedCustom,
    description: t.description,
    operatorPriceKzt: t.operatorPriceKzt,
    seatsTotal: t.seatsTotal,
    seatsSold: t.seatsReserved,
    viewsCount: t.viewsCount,
    publishedAt: t.publishedAt?.toISOString() ?? null,
  };
}

/**
 * Освобождает места после отказа, истечения срока или неоплаты.
 * Если тур был «распродан», а предложение ещё действует, он возвращается в продажу.
 */
export async function releaseSeats(db: Db, tourId: string, count: number) {
  const t = await db.tour.update({ where: { id: tourId }, data: { seatsReserved: { decrement: count } } });
  if (t.status === 'sold_out' && t.offerValidUntil && t.offerValidUntil > new Date() && t.seatsTotal! > t.seatsReserved) {
    await db.tour.update({ where: { id: tourId }, data: { status: 'on_sale' } });
  }
}

/** Пересчитывает цену для покупателя по ставке, зафиксированной в туре. */
export function recalcBuyerPrice(operatorPriceKzt: number, feeRate: Prisma.Decimal | number) {
  return buyerPrice(operatorPriceKzt, Number(feeRate));
}

export async function recordPriceIfChanged(db: Db, tourId: string, previous: number | null, next: number | null) {
  if (next != null && previous !== next) {
    await db.tourPriceHistory.create({ data: { tourId, buyerPriceKzt: next } });
  }
}

export async function loadTour(id: string, db: Db = prisma) {
  return db.tour.findUnique({ where: { id }, include: tourInclude });
}
