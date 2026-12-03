/**
 * Веб-админка (ТЗ, раздел 6). Все действия сотрудников пишутся в журнал.
 * Роли: admin — всё; moderator — операторы и туры; support — чаты и споры; finance — платежи и споры.
 */
import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAdmin } from '../lib/auth.js';
import { AppError, notFound } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { limit } from '../lib/rateLimit.js';
import { parse } from '../lib/validation.js';
import { signAccessToken } from '../lib/tokens.js';
import { generateTotpSecret, otpauthUrl, verifyTotp } from '../lib/totp.js';
import { addDays, isoDate, kzToday } from '../lib/time.js';
import { audit } from '../services/audit.js';
import { fileUrl } from '../services/files.js';
import { ensureSupportChat, messageInclude, sendMessage, serializeMessage } from '../services/chat.js';
import { notifyOperator } from '../services/notifications.js';
import { orderInclude, refundOrder, sendPayout, serializeOrder } from '../services/orders.js';
import { defaultSettings, getSettings, updateSettings } from '../services/settings.js';
import { recalcOperatorRating } from '../services/stats.js';
import { buyerPrice } from '../lib/money.js';
import { destinationLabel, loadTour, serializeOperatorTour, tourInclude } from '../services/tours.js';

const idParam = z.object({ id: z.string().uuid() });

export async function adminRoutes(app: FastifyInstance) {
  // ─── Вход ────────────────────────────────────────────────────────

  app.post('/auth/login', { config: limit(10, '15 minutes') }, async (req) => {
    const b = parse(z.object({ email: z.string().email(), password: z.string().min(1), totp: z.string().regex(/^\d{6}$/).optional() }), req.body);
    const admin = await prisma.adminUser.findUnique({ where: { email: b.email.toLowerCase() } });
    if (!admin || admin.disabled || !verifyPassword(b.password, admin.passwordHash)) throw new AppError('ADMIN_LOGIN_FAILED', 401);
    if (admin.totpSecret) {
      if (!b.totp) return { totpRequired: true };
      if (!verifyTotp(admin.totpSecret, b.totp)) throw new AppError('ADMIN_LOGIN_FAILED', 401);
    }
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'admin.login' });
    return {
      token: await signAccessToken(admin.id, 'admin'),
      admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role, totpEnabled: !!admin.totpSecret },
    };
  });

  /** Включение двухфакторной проверки: 1) получить секрет и QR-ссылку, 2) подтвердить кодом. */
  app.post('/auth/2fa/setup', async (req) => {
    const admin = await requireAdmin(req);
    const secret = generateTotpSecret();
    return { secret, otpauthUrl: otpauthUrl(secret, admin.email) };
  });

  app.post('/auth/2fa/enable', async (req) => {
    const admin = await requireAdmin(req);
    const b = parse(z.object({ secret: z.string().min(16), code: z.string().regex(/^\d{6}$/) }), req.body);
    if (!verifyTotp(b.secret, b.code)) throw new AppError('VALIDATION', 400, { field: 'code' });
    await prisma.adminUser.update({ where: { id: admin.id }, data: { totpSecret: b.secret } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'admin.2fa_enable' });
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const a = await requireAdmin(req);
    return { id: a.id, email: a.email, name: a.name, role: a.role, totpEnabled: !!a.totpSecret };
  });

  app.get('/admins', async (req) => {
    await requireAdmin(req, []);
    const list = await prisma.adminUser.findMany({ orderBy: { createdAt: 'asc' } });
    return { items: list.map((a) => ({ id: a.id, email: a.email, name: a.name, role: a.role, disabled: a.disabled, totpEnabled: !!a.totpSecret })) };
  });

  app.post('/admins', async (req) => {
    const me = await requireAdmin(req, []);
    const b = parse(
      z.object({ email: z.string().email(), name: z.string().min(1), password: z.string().min(12), role: z.enum(['admin', 'moderator', 'support', 'finance']) }),
      req.body,
    );
    const a = await prisma.adminUser.create({ data: { email: b.email.toLowerCase(), name: b.name, role: b.role, passwordHash: hashPassword(b.password) } });
    await audit({ actorKind: 'admin', actorId: me.id, action: 'admin.create', targetType: 'admin', targetId: a.id, details: { role: b.role } });
    return { id: a.id };
  });

  // ─── Показатели ──────────────────────────────────────────────────

  app.get('/dashboard', async (req) => {
    await requireAdmin(req);
    const weekAgo = addDays(new Date(), -7);
    const [sold, fee, activeOperators, awaiting, pendingOperators, moderationTours, openDisputes] = await Promise.all([
      prisma.order.count({ where: { confirmedAt: { gte: weekAgo } } }),
      prisma.order.aggregate({ where: { confirmedAt: { gte: weekAgo }, status: { in: ['confirmed', 'completed'] } }, _sum: { feeAmountKzt: true } }),
      prisma.operator.count({ where: { status: 'approved', insuranceValidUntil: { gte: kzToday() } } }),
      prisma.order.count({ where: { status: 'awaiting_operator' } }),
      prisma.operator.count({ where: { status: 'pending_review' } }),
      prisma.tour.count({ where: { status: 'moderation' } }),
      prisma.dispute.count({ where: { status: 'open' } }),
    ]);
    return {
      toursSoldWeek: sold,
      feeWeekKzt: fee._sum.feeAmountKzt ?? 0,
      activeOperators,
      awaitingOperatorOrders: awaiting,
      counts: { operatorsPending: pendingOperators, toursModeration: moderationTours, disputesOpen: openDisputes },
    };
  });

  // ─── Проверка операторов ─────────────────────────────────────────

  app.get('/operators', async (req) => {
    await requireAdmin(req, ['moderator']);
    const { status, q } = parse(
      z.object({ status: z.enum(['draft', 'pending_review', 'approved', 'rejected', 'suspended']).optional(), q: z.string().optional() }),
      req.query,
    );
    const ops = await prisma.operator.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(q ? { OR: [{ companyName: { contains: q, mode: 'insensitive' } }, { bin: { contains: q } }] } : {}),
      },
      include: { documents: { orderBy: { createdAt: 'desc' } } },
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    return {
      items: ops.map((o) => {
        const kinds = new Set(o.documents.map((d) => d.kind));
        const insurance = o.documents.find((d) => d.kind === 'insurance');
        return {
          id: o.id,
          companyName: o.companyName,
          bin: o.bin,
          status: o.status,
          submittedAt: o.submittedAt?.toISOString() ?? null,
          documentsUploaded: kinds.size,
          insuranceValidUntil: isoDate(insurance?.validUntil ?? null),
          pendingDocuments: o.documents.filter((d) => d.status === 'uploaded').length,
        };
      }),
    };
  });

  app.get('/operators/:id', async (req) => {
    await requireAdmin(req, ['moderator', 'support', 'finance']);
    const { id } = parse(idParam, req.params);
    const o = await prisma.operator.findUnique({
      where: { id },
      include: { documents: { orderBy: { createdAt: 'desc' } }, members: { include: { user: true } } },
    });
    if (!o) throw notFound();
    return {
      id: o.id,
      companyName: o.companyName,
      bin: o.bin,
      status: o.status,
      rejectionReason: o.rejectionReason,
      submittedAt: o.submittedAt?.toISOString() ?? null,
      approvedAt: o.approvedAt?.toISOString() ?? null,
      insuranceValidUntil: isoDate(o.insuranceValidUntil),
      members: o.members.map((m) => ({ userId: m.userId, name: m.user.name, phone: m.user.phone, role: m.role })),
      documents: o.documents.map((d) => ({
        id: d.id,
        kind: d.kind,
        status: d.status,
        url: fileUrl(d.fileId),
        validUntil: isoDate(d.validUntil),
        rejectionReason: d.rejectionReason,
        uploadedAt: d.createdAt.toISOString(),
      })),
      stats: { ratingAvg: o.ratingAvg ? Number(o.ratingAvg) : null, reviewsCount: o.reviewsCount, toursSold: o.toursSold, cancelRate: Number(o.cancelRate) },
    };
  });

  app.post('/operators/:id/approve', async (req) => {
    const admin = await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const op = await prisma.operator.findUnique({ where: { id }, include: { documents: { orderBy: { createdAt: 'desc' } } } });
    if (!op) throw notFound();
    const latest = new Map<string, (typeof op.documents)[number]>();
    for (const d of op.documents) if (!latest.has(d.kind)) latest.set(d.kind, d);
    if (latest.size < 4) throw new AppError('DOCUMENTS_MISSING', 409);
    const insurance = latest.get('insurance')!;
    await prisma.$transaction([
      prisma.operatorDocument.updateMany({
        where: { id: { in: [...latest.values()].map((d) => d.id) } },
        data: { status: 'approved', reviewedById: admin.id, reviewedAt: new Date(), rejectionReason: null },
      }),
      prisma.operator.update({
        where: { id },
        data: { status: 'approved', approvedAt: op.approvedAt ?? new Date(), rejectionReason: null, insuranceValidUntil: insurance.validUntil },
      }),
    ]);
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'operator.approve', targetType: 'operator', targetId: id });
    await notifyOperator(id, 'op_application_approved', {});
    return { ok: true };
  });

  app.post('/operators/:id/reject', async (req) => {
    const admin = await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ reason: z.string().trim().min(3).max(1000) }), req.body);
    await prisma.operator.update({ where: { id }, data: { status: 'rejected', rejectionReason: b.reason } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'operator.reject', targetType: 'operator', targetId: id, details: { reason: b.reason } });
    await notifyOperator(id, 'op_application_rejected', { reason: b.reason });
    return { ok: true };
  });

  /** «Отменить решение» — заявка снова ждёт проверки. */
  app.post('/operators/:id/reset-decision', async (req) => {
    const admin = await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const op = await prisma.operator.findUnique({ where: { id } });
    if (!op || !['approved', 'rejected'].includes(op.status)) throw new AppError('ORDER_WRONG_STATUS', 409);
    await prisma.operator.update({ where: { id }, data: { status: 'pending_review', rejectionReason: null } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'operator.reset_decision', targetType: 'operator', targetId: id });
    return { ok: true };
  });

  app.post('/operators/:id/suspend', async (req) => {
    const admin = await requireAdmin(req, []);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ reason: z.string().trim().min(3).max(1000) }), req.body);
    await prisma.operator.update({ where: { id }, data: { status: 'suspended', rejectionReason: b.reason } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'operator.suspend', targetType: 'operator', targetId: id, details: { reason: b.reason } });
    return { ok: true };
  });

  /** Проверка нового документа у работающего оператора (например, продлённого полиса). */
  app.post('/documents/:id/approve', async (req) => {
    const admin = await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const d = await prisma.operatorDocument.update({ where: { id }, data: { status: 'approved', reviewedById: admin.id, reviewedAt: new Date(), rejectionReason: null } });
    if (d.kind === 'insurance' && d.validUntil) {
      await prisma.operator.update({ where: { id: d.operatorId }, data: { insuranceValidUntil: d.validUntil } });
    }
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'document.approve', targetType: 'document', targetId: id });
    return { ok: true };
  });

  app.post('/documents/:id/reject', async (req) => {
    const admin = await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ reason: z.string().trim().min(3).max(1000) }), req.body);
    await prisma.operatorDocument.update({ where: { id }, data: { status: 'rejected', reviewedById: admin.id, reviewedAt: new Date(), rejectionReason: b.reason } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'document.reject', targetType: 'document', targetId: id, details: { reason: b.reason } });
    return { ok: true };
  });

  // ─── Туры на модерации ───────────────────────────────────────────

  app.get('/tours', async (req) => {
    await requireAdmin(req, ['moderator']);
    const { status, operatorId } = parse(
      z.object({
        status: z.enum(['draft', 'moderation', 'changes_requested', 'on_sale', 'sold_out', 'expired', 'withdrawn']).default('moderation'),
        operatorId: z.string().uuid().optional(),
      }),
      req.query,
    );
    const tours = await prisma.tour.findMany({
      where: { status, ...(operatorId ? { operatorId } : {}) },
      include: tourInclude,
      orderBy: { updatedAt: 'asc' },
      take: 200,
    });
    return {
      items: await Promise.all(
        tours.map(async (t) => ({ ...(await serializeOperatorTour(t, req.lang)), operator: { id: t.operatorId, name: t.operator.companyName } })),
      ),
    };
  });

  app.get('/tours/:id', async (req) => {
    await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const t = await loadTour(id);
    if (!t) throw notFound();
    return { ...(await serializeOperatorTour(t, req.lang)), operator: { id: t.operatorId, name: t.operator.companyName } };
  });

  /** Публикация: фиксируем ставку сбора на момент публикации и цену для покупателя. */
  app.post('/tours/:id/publish', async (req) => {
    const admin = await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const t = await loadTour(id);
    if (!t) throw notFound();
    if (t.status !== 'moderation') throw new AppError('TOUR_NOT_EDITABLE', 409);
    const s = await getSettings();
    const feeRate = t.publishedAt ? Number(t.feeRate) : s.fee_rate;
    const price = buyerPrice(t.operatorPriceKzt!, feeRate);
    const full = t.seatsTotal != null && t.seatsReserved >= t.seatsTotal;
    await prisma.$transaction(async (tx) => {
      await tx.tour.update({
        where: { id },
        data: { status: full ? 'sold_out' : 'on_sale', feeRate, buyerPriceKzt: price, moderationComment: null, publishedAt: t.publishedAt ?? new Date() },
      });
      if (t.buyerPriceKzt !== price || !t.publishedAt) await tx.tourPriceHistory.create({ data: { tourId: id, buyerPriceKzt: price } });
    });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'tour.publish', targetType: 'tour', targetId: id });
    await notifyOperator(t.operatorId, 'op_tour_published', { dest: destinationLabel(t.destination, 'ru') }, { tourId: id });
    return { ok: true };
  });

  app.post('/tours/:id/request-changes', async (req) => {
    const admin = await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ comment: z.string().trim().min(3).max(1000) }), req.body);
    const t = await loadTour(id);
    if (!t) throw notFound();
    if (t.status !== 'moderation') throw new AppError('TOUR_NOT_EDITABLE', 409);
    await prisma.tour.update({ where: { id }, data: { status: 'changes_requested', moderationComment: b.comment } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'tour.request_changes', targetType: 'tour', targetId: id, details: { comment: b.comment } });
    await notifyOperator(t.operatorId, 'op_tour_changes', { dest: destinationLabel(t.destination, 'ru'), comment: b.comment }, { tourId: id });
    return { ok: true };
  });

  app.post('/tours/:id/withdraw', async (req) => {
    const admin = await requireAdmin(req, ['moderator']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ reason: z.string().trim().min(3).max(1000) }), req.body);
    await prisma.tour.update({ where: { id }, data: { status: 'withdrawn', moderationComment: b.reason } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'tour.withdraw', targetType: 'tour', targetId: id, details: { reason: b.reason } });
    return { ok: true };
  });

  // ─── Заказы, жалобы и споры ──────────────────────────────────────

  app.get('/orders', async (req) => {
    await requireAdmin(req, ['support', 'finance']);
    const { status, number } = parse(
      z.object({ status: z.string().optional(), number: z.coerce.number().int().optional() }),
      req.query,
    );
    const orders = await prisma.order.findMany({
      where: { ...(status ? { status: status as never } : {}), ...(number ? { number } : {}) },
      include: orderInclude,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return { items: orders.map((o) => serializeOrder(o, req.lang, 'admin')) };
  });

  app.get('/orders/:id', async (req) => {
    await requireAdmin(req, ['support', 'finance']);
    const { id } = parse(idParam, req.params);
    const o = await prisma.order.findUnique({
      where: { id },
      include: { ...orderInclude, payments: true, payouts: true, statusHistory: { orderBy: { at: 'asc' } }, disputes: true },
    });
    if (!o) throw notFound();
    return {
      ...serializeOrder(o, req.lang, 'admin'),
      payments: o.payments.map((p) => ({ id: p.id, status: p.status, method: p.method, amountKzt: p.amountKzt, refundedKzt: p.refundedKzt })),
      payouts: o.payouts.map((p) => ({ id: p.id, status: p.status, amountKzt: p.amountKzt, paidAt: p.paidAt?.toISOString() ?? null, lastError: p.lastError })),
      history: o.statusHistory.map((h) => ({ from: h.fromStatus, to: h.toStatus, actor: h.actor, comment: h.comment, at: h.at.toISOString() })),
      disputes: o.disputes.map((d) => ({ id: d.id, status: d.status, reason: d.reason })),
    };
  });

  app.get('/disputes', async (req) => {
    await requireAdmin(req, ['support', 'finance']);
    const { status } = parse(z.object({ status: z.enum(['open', 'resolved_refund', 'resolved_no_refund', 'closed']).default('open') }), req.query);
    const list = await prisma.dispute.findMany({
      where: { status },
      include: { order: { include: orderInclude } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return {
      items: list.map((d) => ({
        id: d.id,
        status: d.status,
        reason: d.reason,
        openedBy: d.openedBy,
        createdAt: d.createdAt.toISOString(),
        order: d.order ? serializeOrder(d.order, req.lang, 'admin') : null,
      })),
    };
  });

  app.get('/disputes/:id', async (req) => {
    await requireAdmin(req, ['support', 'finance']);
    const { id } = parse(idParam, req.params);
    const d = await prisma.dispute.findUnique({ where: { id }, include: { order: { include: orderInclude } } });
    if (!d) throw notFound();
    return {
      id: d.id,
      status: d.status,
      reason: d.reason,
      openedBy: d.openedBy,
      resolutionComment: d.resolutionComment,
      createdAt: d.createdAt.toISOString(),
      order: d.order ? serializeOrder(d.order, req.lang, 'admin') : null,
    };
  });

  /** Переписка по спору: сотрудник видит чат покупателя с оператором, просмотр пишется в журнал. */
  app.get('/disputes/:id/chat', async (req) => {
    const admin = await requireAdmin(req, ['support', 'finance']);
    const { id } = parse(idParam, req.params);
    const d = await prisma.dispute.findUnique({ where: { id }, include: { order: true } });
    if (!d?.order) throw notFound();
    const chat = await prisma.chat.findFirst({ where: { kind: 'buyer_operator', buyerId: d.order.buyerId, operatorId: d.order.operatorId } });
    if (!chat) return { items: [] };
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'chat.view', targetType: 'chat', targetId: chat.id, details: { disputeId: id } });
    const msgs = await prisma.chatMessage.findMany({ where: { chatId: chat.id }, include: messageInclude, orderBy: { sentAt: 'asc' }, take: 500 });
    return { items: msgs.map((m) => serializeMessage(m, req.lang, 'admin')) };
  });

  /** «Удержать из выплат»: замораживает выплату по заказу, если она ещё не ушла. */
  app.post('/disputes/:id/hold-payout', async (req) => {
    const admin = await requireAdmin(req, ['finance']);
    const { id } = parse(idParam, req.params);
    const d = await prisma.dispute.findUnique({ where: { id } });
    if (!d?.orderId) throw notFound();
    const r = await prisma.payout.updateMany({ where: { orderId: d.orderId, status: { in: ['pending', 'failed'] } }, data: { status: 'on_hold' } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'payout.hold', targetType: 'dispute', targetId: id });
    return { held: r.count };
  });

  app.post('/disputes/:id/refund', async (req) => {
    const admin = await requireAdmin(req, ['finance']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ amountKzt: z.number().int().positive(), comment: z.string().max(1000).optional() }), req.body);
    const d = await prisma.dispute.findUnique({ where: { id } });
    if (!d?.orderId) throw notFound();
    await refundOrder(d.orderId, b.amountKzt, admin.id, b.comment);
    return { ok: true };
  });

  app.post('/disputes/:id/close', async (req) => {
    const admin = await requireAdmin(req, ['support', 'finance']);
    const { id } = parse(idParam, req.params);
    const b = parse(
      z.object({ resolution: z.enum(['resolved_refund', 'resolved_no_refund', 'closed']), comment: z.string().max(1000).optional() }),
      req.body,
    );
    await prisma.dispute.update({ where: { id }, data: { status: b.resolution, resolutionComment: b.comment, assignedAdminId: admin.id } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'dispute.close', targetType: 'dispute', targetId: id, details: b });
    return { ok: true };
  });

  // ─── Платежи и выплаты ───────────────────────────────────────────

  app.get('/payments', async (req) => {
    await requireAdmin(req, ['finance']);
    const { status } = parse(z.object({ status: z.string().optional() }), req.query);
    const list = await prisma.payment.findMany({
      where: status ? { status: status as never } : {},
      include: { order: { include: { payouts: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return {
      items: list.map((p) => ({
        id: p.id,
        orderId: p.orderId,
        orderNumber: p.order.number,
        method: p.method,
        status: p.status,
        buyerAmountKzt: p.amountKzt,
        operatorAmountKzt: p.order.operatorAmountKzt,
        feeAmountKzt: p.order.feeAmountKzt,
        refundedKzt: p.refundedKzt,
        payoutStatus: p.order.payouts[0]?.status ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
    };
  });

  app.post('/orders/:id/refund', async (req) => {
    const admin = await requireAdmin(req, ['finance']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ amountKzt: z.number().int().positive(), comment: z.string().max(1000).optional() }), req.body);
    await refundOrder(id, b.amountKzt, admin.id, b.comment);
    return { ok: true };
  });

  app.post('/payouts/:id/release', async (req) => {
    const admin = await requireAdmin(req, ['finance']);
    const { id } = parse(idParam, req.params);
    const p = await prisma.payout.findUnique({ where: { id } });
    if (!p || p.status !== 'on_hold') throw new AppError('ORDER_WRONG_STATUS', 409);
    await prisma.payout.update({ where: { id }, data: { status: 'pending', scheduledAt: new Date() } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'payout.release', targetType: 'payout', targetId: id });
    await sendPayout(id);
    return { ok: true };
  });

  // ─── Поддержка ───────────────────────────────────────────────────

  app.get('/support/chats', async (req) => {
    await requireAdmin(req, ['support']);
    const chats = await prisma.chat.findMany({
      where: { kind: 'support' },
      include: { buyer: true, messages: { orderBy: { sentAt: 'desc' }, take: 1, include: messageInclude } },
      orderBy: { lastMessageAt: 'desc' },
      take: 200,
    });
    return {
      items: chats.map((c) => ({
        id: c.id,
        user: { id: c.buyerId, name: c.buyer.name, phone: c.buyer.phone },
        lastMessage: c.messages[0] ? serializeMessage(c.messages[0], req.lang, 'admin') : null,
        lastMessageAt: c.lastMessageAt.toISOString(),
      })),
    };
  });

  app.get('/support/chats/:id/messages', async (req) => {
    await requireAdmin(req, ['support']);
    const { id } = parse(idParam, req.params);
    const chat = await prisma.chat.findUnique({ where: { id } });
    if (!chat || chat.kind !== 'support') throw notFound();
    const msgs = await prisma.chatMessage.findMany({ where: { chatId: id }, include: messageInclude, orderBy: { sentAt: 'asc' }, take: 500 });
    return { items: msgs.map((m) => serializeMessage(m, req.lang, 'admin')) };
  });

  app.post('/support/chats/:id/messages', async (req) => {
    const admin = await requireAdmin(req, ['support']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ text: z.string().trim().min(1).max(4000) }), req.body);
    const chat = await prisma.chat.findUnique({ where: { id } });
    if (!chat || chat.kind !== 'support') throw notFound();
    const msg = await sendMessage({ chat, sender: 'support', senderUserId: null, text: b.text });
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'support.reply', targetType: 'chat', targetId: id });
    const full = await prisma.chatMessage.findUniqueOrThrow({ where: { id: msg.id }, include: messageInclude });
    return serializeMessage(full, req.lang, 'admin');
  });

  /** Начать переписку поддержки с пользователем (например, по спору). */
  app.post('/support/chats', async (req) => {
    await requireAdmin(req, ['support']);
    const b = parse(z.object({ userId: z.string().uuid() }), req.body);
    const chat = await ensureSupportChat(prisma, b.userId);
    return { id: chat.id };
  });

  // ─── Пользователи, отзывы, журнал, настройки ─────────────────────

  app.get('/users', async (req) => {
    await requireAdmin(req, ['support']);
    const { phone } = parse(z.object({ phone: z.string().optional() }), req.query);
    const users = await prisma.user.findMany({
      where: phone ? { phone: { contains: phone.replace(/\D/g, '') } } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items: users.map((u) => ({ id: u.id, phone: u.phone, name: u.name, status: u.status, createdAt: u.createdAt.toISOString() })) };
  });

  app.post('/users/:id/block', async (req) => {
    const admin = await requireAdmin(req, ['support']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ blocked: z.boolean(), reason: z.string().max(500).optional() }), req.body);
    await prisma.user.update({ where: { id }, data: { status: b.blocked ? 'blocked' : 'active' } });
    if (b.blocked) await prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({ actorKind: 'admin', actorId: admin.id, action: b.blocked ? 'user.block' : 'user.unblock', targetType: 'user', targetId: id, details: { reason: b.reason ?? null } });
    return { ok: true };
  });

  app.post('/reviews/:id/hide', async (req) => {
    const admin = await requireAdmin(req, ['moderator', 'support']);
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ hidden: z.boolean() }), req.body);
    const r = await prisma.review.update({ where: { id }, data: { status: b.hidden ? 'hidden' : 'published' } });
    await recalcOperatorRating(r.operatorId);
    await audit({ actorKind: 'admin', actorId: admin.id, action: b.hidden ? 'review.hide' : 'review.show', targetType: 'review', targetId: id });
    return { ok: true };
  });

  app.get('/audit-log', async (req) => {
    await requireAdmin(req, []);
    const { targetType, targetId } = parse(z.object({ targetType: z.string().optional(), targetId: z.string().optional() }), req.query);
    const where: Prisma.AuditLogWhereInput = { ...(targetType ? { targetType } : {}), ...(targetId ? { targetId } : {}) };
    const rows = await prisma.auditLog.findMany({ where, orderBy: { at: 'desc' }, take: 300 });
    return { items: rows.map((r) => ({ ...r, at: r.at.toISOString() })) };
  });

  app.get('/settings', async (req) => {
    await requireAdmin(req);
    return getSettings();
  });

  app.patch('/settings', async (req) => {
    const admin = await requireAdmin(req, []);
    const b = parse(
      z.object({
        fee_rate: z.number().min(0).max(0.3).optional(),
        operator_response_minutes: z.number().int().min(5).max(24 * 60).optional(),
        payment_timeout_minutes: z.number().int().min(5).max(60).optional(),
        low_seats_threshold: z.number().int().min(1).max(20).optional(),
        insurance_warning_days: z.number().int().min(1).max(90).optional(),
        chat_attachment_retention_days: z.number().int().min(7).max(3650).optional(),
        new_seller_min_completed: z.number().int().min(0).max(100).optional(),
      }) satisfies z.ZodType<Partial<typeof defaultSettings>>,
      req.body,
    );
    await audit({ actorKind: 'admin', actorId: admin.id, action: 'settings.update', details: b });
    return updateSettings(b);
  });
}
