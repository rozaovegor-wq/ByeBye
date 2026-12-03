import type { FastifyInstance } from 'fastify';
import type { Prisma, Tour } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireOperator, requireOperatorMember, requireUser } from '../lib/auth.js';
import { AppError, notFound } from '../lib/errors.js';
import { buyerPrice } from '../lib/money.js';
import { dateFromIso, isoDate, kzToday, nightsBetween } from '../lib/time.js';
import { isValidBin, parse } from '../lib/validation.js';
import { audit } from '../services/audit.js';
import { claimFiles, fileUrl } from '../services/files.js';
import { cancelConfirmedByOperator, confirmOrder, orderInclude, rejectOrder, serializeOrder } from '../services/orders.js';
import { getSettings } from '../services/settings.js';
import { destinationName, loadTour, recalcBuyerPrice, recordPriceIfChanged, serializeOperatorTour, tourInclude } from '../services/tours.js';
import { notifyFavoritesAboutTour } from '../services/favoritesNotify.js';
import { ensureBuyerOperatorChat } from '../services/chat.js';

const DOC_KINDS = ['registration', 'license', 'insurance', 'bank_details'] as const;
const INCLUDED = ['flight', 'hotel', 'meals', 'transfer', 'insurance', 'visa'] as const;

const tourBody = z.object({
  destinationId: z.string().uuid().nullable().optional(),
  departureCityId: z.string().uuid().nullable().optional(),
  hotelName: z.string().trim().min(1).max(200).nullable().optional(),
  hotelStars: z.number().int().min(1).max(5).nullable().optional(),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  mealPlan: z.enum(['none', 'breakfast', 'half_board', 'all_inclusive']).nullable().optional(),
  included: z.array(z.enum(INCLUDED)).max(INCLUDED.length).optional(),
  includedCustom: z.string().trim().max(200).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  operatorPriceKzt: z.number().int().min(1000).max(100_000_000).nullable().optional(),
  seatsTotal: z.number().int().min(1).max(50).nullable().optional(),
  offerValidUntil: z.string().datetime().nullable().optional(),
  photoFileIds: z.array(z.string().uuid()).min(0).max(10).optional(),
});
type TourBody = z.infer<typeof tourBody>;

/** Поля, изменение которых у тура в продаже не требует повторной модерации (ТЗ, вопрос 2). */
const QUICK_FIELDS = new Set(['operatorPriceKzt', 'seatsTotal', 'offerValidUntil']);

function toTourData(b: TourBody): Prisma.TourUncheckedUpdateInput {
  const d: Prisma.TourUncheckedUpdateInput = {};
  if (b.destinationId !== undefined) d.destinationId = b.destinationId;
  if (b.departureCityId !== undefined) d.departureCityId = b.departureCityId;
  if (b.hotelName !== undefined) d.hotelName = b.hotelName;
  if (b.hotelStars !== undefined) d.hotelStars = b.hotelStars;
  if (b.departureDate !== undefined) d.departureDate = b.departureDate ? dateFromIso(b.departureDate) : null;
  if (b.returnDate !== undefined) d.returnDate = b.returnDate ? dateFromIso(b.returnDate) : null;
  if (b.mealPlan !== undefined) d.mealPlan = b.mealPlan;
  if (b.included !== undefined) d.included = b.included;
  if (b.includedCustom !== undefined) d.includedCustom = b.includedCustom;
  if (b.description !== undefined) d.description = b.description;
  if (b.operatorPriceKzt !== undefined) d.operatorPriceKzt = b.operatorPriceKzt;
  if (b.seatsTotal !== undefined) d.seatsTotal = b.seatsTotal;
  if (b.offerValidUntil !== undefined) d.offerValidUntil = b.offerValidUntil ? new Date(b.offerValidUntil) : null;
  return d;
}

/** Проверка тура перед публикацией: всё заполнено, даты и сроки согласованы. */
async function validateComplete(t: Tour & { photos: unknown[] }) {
  const missing: string[] = [];
  for (const f of ['destinationId', 'departureCityId', 'hotelName', 'hotelStars', 'departureDate', 'returnDate', 'mealPlan', 'operatorPriceKzt', 'seatsTotal', 'offerValidUntil'] as const) {
    if (t[f] == null) missing.push(f);
  }
  if (t.photos.length === 0) missing.push('photos');
  if (missing.length) throw new AppError('TOUR_INCOMPLETE', 400, { missing });
  const problems: string[] = [];
  if (t.returnDate! <= t.departureDate!) problems.push('returnDate');
  if (t.departureDate! < kzToday()) problems.push('departureDate');
  if (t.offerValidUntil! <= new Date()) problems.push('offerValidUntil');
  // «Действует до» — не позже конца дня вылета по времени Казахстана.
  if (t.offerValidUntil!.getTime() > t.departureDate!.getTime() + 19 * 3_600_000) problems.push('offerValidUntil');
  if (t.seatsTotal! < t.seatsReserved) problems.push('seatsTotal');
  if (problems.length) throw new AppError('VALIDATION', 400, { fields: problems });
}

async function setPhotos(tourId: string, userId: string, fileIds: string[]) {
  await claimFiles(userId, 'tour_photo', fileIds);
  await prisma.$transaction([
    prisma.tourPhoto.deleteMany({ where: { tourId } }),
    prisma.tourPhoto.createMany({ data: fileIds.map((fileId, position) => ({ tourId, fileId, position })) }),
  ]);
}

async function ownTour(operatorId: string, id: string) {
  const t = await loadTour(id);
  if (!t || t.operatorId !== operatorId) throw notFound();
  return t;
}

export async function operatorRoutes(app: FastifyInstance) {
  // ─── Регистрация оператора (ТЗ, раздел 5.1) ──────────────────────

  app.post('/operator/application', async (req) => {
    const user = await requireUser(req);
    const b = parse(z.object({ companyName: z.string().trim().min(2).max(200), bin: z.string().regex(/^\d{12}$/) }), req.body);
    if (!isValidBin(b.bin)) throw new AppError('BIN_INVALID');
    const existing = await prisma.operatorMember.findFirst({ where: { userId: user.id }, include: { operator: true } });
    if (existing) {
      if (!['draft', 'rejected'].includes(existing.operator.status)) throw new AppError('FORBIDDEN', 403);
      const taken = await prisma.operator.findFirst({ where: { bin: b.bin, id: { not: existing.operatorId } } });
      if (taken) throw new AppError('BIN_TAKEN', 409);
      await prisma.operator.update({ where: { id: existing.operatorId }, data: b });
      return serializeOperatorAccount(existing.operatorId);
    }
    if (await prisma.operator.findUnique({ where: { bin: b.bin } })) throw new AppError('BIN_TAKEN', 409);
    const op = await prisma.operator.create({ data: { ...b, members: { create: { userId: user.id, role: 'owner' } } } });
    return serializeOperatorAccount(op.id);
  });

  /** Загрузка документа: и при регистрации, и позже (например, новый страховой полис). */
  app.put('/operator/application/documents/:kind', async (req) => {
    const { user, operator } = await requireOperatorMember(req);
    const { kind } = parse(z.object({ kind: z.enum(DOC_KINDS) }), req.params);
    const b = parse(
      z.object({ fileId: z.string().uuid(), validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
      req.body,
    );
    if (kind === 'insurance' && !b.validUntil) throw new AppError('VALIDATION', 400, { field: 'validUntil' });
    if (b.validUntil && dateFromIso(b.validUntil) < kzToday()) throw new AppError('VALIDATION', 400, { field: 'validUntil' });
    await claimFiles(user.id, 'operator_document', [b.fileId]);
    await prisma.operatorDocument.create({
      data: { operatorId: operator.id, kind, fileId: b.fileId, validUntil: b.validUntil ? dateFromIso(b.validUntil) : null },
    });
    return serializeOperatorAccount(operator.id);
  });

  app.post('/operator/application/submit', async (req) => {
    const { user, operator } = await requireOperatorMember(req);
    const b = parse(z.object({ offerAccepted: z.boolean() }), req.body);
    if (!b.offerAccepted) throw new AppError('OFFER_NOT_ACCEPTED');
    if (!['draft', 'rejected'].includes(operator.status)) throw new AppError('FORBIDDEN', 403);
    const docs = await latestDocuments(operator.id);
    const missing = DOC_KINDS.filter((k) => !docs[k] || docs[k]!.status === 'rejected');
    if (missing.length) throw new AppError('DOCUMENTS_MISSING', 400, { missing });
    await prisma.operator.update({
      where: { id: operator.id },
      data: { status: 'pending_review', offerAcceptedAt: new Date(), submittedAt: new Date(), rejectionReason: null },
    });
    await audit({ actorKind: 'user', actorId: user.id, action: 'operator.submit', targetType: 'operator', targetId: operator.id });
    return serializeOperatorAccount(operator.id);
  });

  app.get('/operator', async (req) => {
    const { operator } = await requireOperatorMember(req);
    return serializeOperatorAccount(operator.id);
  });

  // ─── Туры (ТЗ, разделы 5.2 и 5.3) ────────────────────────────────

  app.get('/operator/tours', async (req) => {
    const { operator } = await requireOperatorMember(req);
    const { status } = parse(
      z.object({ status: z.enum(['draft', 'moderation', 'changes_requested', 'on_sale', 'sold_out', 'expired', 'withdrawn']).optional() }),
      req.query,
    );
    const [tours, counts] = await Promise.all([
      prisma.tour.findMany({
        where: { operatorId: operator.id, ...(status ? { status } : {}) },
        include: tourInclude,
        orderBy: [{ updatedAt: 'desc' }],
        take: 200,
      }),
      prisma.tour.groupBy({ by: ['status'], where: { operatorId: operator.id }, _count: true }),
    ]);
    return {
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      items: await Promise.all(tours.map((t) => serializeOperatorTour(t, req.lang))),
    };
  });

  app.post('/operator/tours', async (req) => {
    const { user, operator } = await requireOperatorMember(req);
    const b = parse(tourBody, req.body ?? {});
    const settings = await getSettings();
    const data = toTourData(b) as Prisma.TourUncheckedCreateInput;
    const t = await prisma.tour.create({
      data: {
        ...data,
        operatorId: operator.id,
        feeRate: settings.fee_rate,
        nights: data.departureDate && data.returnDate ? nightsBetween(data.departureDate as Date, data.returnDate as Date) : null,
        buyerPriceKzt: b.operatorPriceKzt ? buyerPrice(b.operatorPriceKzt, settings.fee_rate) : null,
      },
    });
    if (b.photoFileIds) await setPhotos(t.id, user.id, b.photoFileIds);
    return serializeOperatorTour((await loadTour(t.id))!, req.lang);
  });

  app.get('/operator/tours/:id', async (req) => {
    const { operator } = await requireOperatorMember(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    return serializeOperatorTour(await ownTour(operator.id, id), req.lang);
  });

  app.patch('/operator/tours/:id', async (req) => {
    const { user, operator } = await requireOperatorMember(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const b = parse(tourBody, req.body);
    const t = await ownTour(operator.id, id);
    if (['expired', 'withdrawn'].includes(t.status)) throw new AppError('TOUR_NOT_EDITABLE', 409);

    const changed = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
    const onSale = t.status === 'on_sale' || t.status === 'sold_out';
    const needsModeration = onSale && changed.some((k) => !QUICK_FIELDS.has(k));
    if (b.seatsTotal != null && b.seatsTotal < t.seatsReserved) throw new AppError('VALIDATION', 400, { field: 'seatsTotal', min: t.seatsReserved });

    const data = toTourData(b);
    const dep = (data.departureDate as Date | null | undefined) ?? t.departureDate;
    const ret = (data.returnDate as Date | null | undefined) ?? t.returnDate;
    data.nights = dep && ret ? nightsBetween(dep, ret) : null;
    if (b.operatorPriceKzt !== undefined) {
      data.buyerPriceKzt = b.operatorPriceKzt ? recalcBuyerPrice(b.operatorPriceKzt, t.feeRate) : null;
    }
    if (needsModeration) data.status = 'moderation';
    if (t.status === 'changes_requested') data.moderationComment = t.moderationComment; // комментарий остаётся до повторной отправки

    await prisma.$transaction(async (tx) => {
      const updated = await tx.tour.update({ where: { id }, data });
      if (onSale) {
        await recordPriceIfChanged(tx, id, t.buyerPriceKzt, updated.buyerPriceKzt);
        // Места добавили — распроданный тур снова в продаже; убавили до занятых — распродан.
        if (!needsModeration && updated.seatsTotal != null) {
          const full = updated.seatsReserved >= updated.seatsTotal;
          if (updated.status === 'sold_out' && !full) await tx.tour.update({ where: { id }, data: { status: 'on_sale' } });
          if (updated.status === 'on_sale' && full) await tx.tour.update({ where: { id }, data: { status: 'sold_out' } });
        }
      }
    });
    if (b.photoFileIds) await setPhotos(id, user.id, b.photoFileIds);
    if (onSale) await notifyFavoritesAboutTour(id, t.buyerPriceKzt, t.seatsTotal != null ? t.seatsTotal - t.seatsReserved : null);
    return serializeOperatorTour((await loadTour(id))!, req.lang);
  });

  /** «Опубликовать тур» — отправка на модерацию. */
  app.post('/operator/tours/:id/submit', async (req) => {
    const { user, operator } = await requireOperator(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const t = await ownTour(operator.id, id);
    if (!['draft', 'changes_requested'].includes(t.status)) throw new AppError('TOUR_NOT_EDITABLE', 409);
    if (!operator.insuranceValidUntil || operator.insuranceValidUntil < kzToday()) throw new AppError('INSURANCE_EXPIRED', 409);
    await validateComplete(t);
    await prisma.tour.update({ where: { id }, data: { status: 'moderation' } });
    await audit({ actorKind: 'user', actorId: user.id, action: 'tour.submit', targetType: 'tour', targetId: id });
    return serializeOperatorTour((await loadTour(id))!, req.lang);
  });

  app.post('/operator/tours/:id/withdraw', async (req) => {
    const { user, operator } = await requireOperatorMember(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const t = await ownTour(operator.id, id);
    if (!['on_sale', 'sold_out', 'moderation', 'changes_requested'].includes(t.status)) throw new AppError('TOUR_NOT_EDITABLE', 409);
    await prisma.tour.update({ where: { id }, data: { status: 'withdrawn' } });
    await audit({ actorKind: 'user', actorId: user.id, action: 'tour.withdraw', targetType: 'tour', targetId: id });
    return serializeOperatorTour((await loadTour(id))!, req.lang);
  });

  app.delete('/operator/tours/:id', async (req) => {
    const { operator } = await requireOperatorMember(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const t = await ownTour(operator.id, id);
    if (t.status !== 'draft') throw new AppError('TOUR_NOT_EDITABLE', 409);
    await prisma.tour.delete({ where: { id } });
    return { ok: true };
  });

  /** «Повторить на другие даты» — копия без дат и срока предложения. */
  app.post('/operator/tours/:id/copy', async (req) => {
    const { operator } = await requireOperatorMember(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const t = await ownTour(operator.id, id);
    const settings = await getSettings();
    const copy = await prisma.tour.create({
      data: {
        operatorId: operator.id,
        destinationId: t.destinationId,
        departureCityId: t.departureCityId,
        hotelName: t.hotelName,
        hotelStars: t.hotelStars,
        mealPlan: t.mealPlan,
        included: t.included,
        includedCustom: t.includedCustom,
        description: t.description,
        operatorPriceKzt: t.operatorPriceKzt,
        feeRate: settings.fee_rate,
        buyerPriceKzt: t.operatorPriceKzt ? buyerPrice(t.operatorPriceKzt, settings.fee_rate) : null,
        seatsTotal: t.seatsTotal,
        copiedFromTourId: t.id,
        photos: { create: t.photos.map((p) => ({ fileId: p.fileId, position: p.position })) },
      },
    });
    return serializeOperatorTour((await loadTour(copy.id))!, req.lang);
  });

  app.get('/operator/price-preview', async (req) => {
    await requireOperatorMember(req);
    const { price } = parse(z.object({ price: z.coerce.number().int().min(0).max(100_000_000) }), req.query);
    const s = await getSettings();
    return { operatorPriceKzt: price, buyerPriceKzt: buyerPrice(price, s.fee_rate), feeRate: s.fee_rate };
  });

  // ─── Заявки (ТЗ, раздел 5.4) ─────────────────────────────────────

  app.get('/operator/orders', async (req) => {
    const { operator } = await requireOperatorMember(req);
    const { tab } = parse(z.object({ tab: z.enum(['pending', 'confirmed', 'completed']).default('pending') }), req.query);
    const statuses = {
      pending: ['awaiting_operator'],
      confirmed: ['confirmed'],
      completed: ['completed', 'rejected', 'expired', 'cancelled_by_operator', 'cancelled_by_buyer'],
    } as const;
    const orders = await prisma.order.findMany({
      where: { operatorId: operator.id, status: { in: [...statuses[tab]] } },
      include: orderInclude,
      orderBy: tab === 'pending' ? { operatorDeadlineAt: 'asc' } : { updatedAt: 'desc' },
      take: 200,
    });
    return { items: orders.map((o) => serializeOrder(o, req.lang, 'operator')) };
  });

  app.get('/operator/orders/:id', async (req) => {
    const { operator } = await requireOperatorMember(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const o = await prisma.order.findUnique({ where: { id }, include: orderInclude });
    if (!o || o.operatorId !== operator.id || o.status === 'created' || o.status === 'payment_failed') throw notFound();
    return serializeOrder(o, req.lang, 'operator');
  });

  app.post('/operator/orders/:id/confirm', async (req) => {
    const { user, operator } = await requireOperator(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    await confirmOrder(operator.id, user.id, id);
    const o = await prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return serializeOrder(o, req.lang, 'operator');
  });

  app.post('/operator/orders/:id/reject', async (req) => {
    const { user, operator } = await requireOperator(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const b = parse(z.object({ reason: z.string().trim().min(2).max(500) }), req.body);
    await rejectOrder(operator.id, user.id, id, b.reason);
    const o = await prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return serializeOrder(o, req.lang, 'operator');
  });

  app.post('/operator/orders/:id/cancel', async (req) => {
    const { user, operator } = await requireOperator(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const b = parse(z.object({ reason: z.string().trim().min(2).max(500) }), req.body);
    await cancelConfirmedByOperator(operator.id, user.id, id, b.reason);
    const o = await prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return serializeOrder(o, req.lang, 'operator');
  });

  /** «Написать покупателю» из заявки: чат с покупателем этого заказа. */
  app.post('/operator/orders/:id/chat', async (req) => {
    const { operator } = await requireOperatorMember(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const o = await prisma.order.findUnique({ where: { id } });
    if (!o || o.operatorId !== operator.id || o.status === 'created' || o.status === 'payment_failed') throw notFound();
    const chat = await ensureBuyerOperatorChat(prisma, o.buyerId, operator.id, { orderId: o.id });
    return { id: chat.id };
  });

  // ─── Выплаты (ТЗ, раздел 5.5) ────────────────────────────────────

  app.get('/operator/payouts', async (req) => {
    const { operator } = await requireOperatorMember(req);
    const { month } = parse(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }), req.query);
    const m = month ?? new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 7);
    // Границы месяца по времени Казахстана (UTC+5).
    const from = new Date(Date.parse(`${m}-01T00:00:00+05:00`));
    const [y, mm] = m.split('-').map(Number);
    const to = new Date(Date.parse(`${mm === 12 ? y + 1 : y}-${String(mm === 12 ? 1 : mm + 1).padStart(2, '0')}-01T00:00:00+05:00`));
    const payouts = await prisma.payout.findMany({
      where: { operatorId: operator.id },
      include: { order: { include: { tour: { include: { destination: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const paidThisMonth = payouts
      .filter((p) => p.status === 'paid' && p.paidAt && p.paidAt >= from && p.paidAt < to)
      .reduce((s, p) => s + p.amountKzt, 0);
    return {
      month: m,
      paidKzt: paidThisMonth,
      platformFeeForOperatorKzt: 0,
      items: payouts.map((p) => ({
        id: p.id,
        orderId: p.orderId,
        orderNumber: p.order.number,
        destination: destinationName(p.order.tour.destination, req.lang),
        travelersCount: p.order.travelersCount,
        amountKzt: p.amountKzt,
        status: p.status,
        paidAt: p.paidAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
    };
  });
}

// ─── Аккаунт оператора ─────────────────────────────────────────────

async function latestDocuments(operatorId: string) {
  const docs = await prisma.operatorDocument.findMany({ where: { operatorId }, orderBy: { createdAt: 'desc' } });
  const latest: Partial<Record<(typeof DOC_KINDS)[number], (typeof docs)[number]>> = {};
  for (const d of docs) if (!latest[d.kind]) latest[d.kind] = d;
  return latest;
}

export async function serializeOperatorAccount(operatorId: string) {
  const op = await prisma.operator.findUniqueOrThrow({ where: { id: operatorId } });
  const docs = await latestDocuments(operatorId);
  const s = await getSettings();
  const today = kzToday();
  const warnings: string[] = [];
  if (op.insuranceValidUntil) {
    const days = Math.round((op.insuranceValidUntil.getTime() - today.getTime()) / 86_400_000);
    if (days < 0) warnings.push('insurance_expired');
    else if (days <= s.insurance_warning_days) warnings.push('insurance_expiring');
  }
  return {
    id: op.id,
    companyName: op.companyName,
    bin: op.bin,
    status: op.status,
    rejectionReason: op.rejectionReason,
    approvedAt: op.approvedAt?.toISOString() ?? null,
    insuranceValidUntil: isoDate(op.insuranceValidUntil),
    documents: DOC_KINDS.map((kind) => {
      const d = docs[kind];
      return {
        kind,
        status: d ? d.status : 'missing',
        fileUrl: d ? fileUrl(d.fileId) : null,
        validUntil: d ? isoDate(d.validUntil) : null,
        rejectionReason: d?.rejectionReason ?? null,
      };
    }),
    documentsUploaded: DOC_KINDS.filter((k) => docs[k] && docs[k]!.status !== 'rejected').length,
    stats: {
      ratingAvg: op.ratingAvg ? Number(op.ratingAvg) : null,
      reviewsCount: op.reviewsCount,
      toursSold: op.toursSold,
      cancelRate: Number(op.cancelRate),
      responseTimeMedianSec: op.responseTimeMedianSec,
    },
    warnings,
  };
}
