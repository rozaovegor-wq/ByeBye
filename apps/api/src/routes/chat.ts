import type { FastifyInstance } from 'fastify';
import type { Chat, User } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireUser } from '../lib/auth.js';
import { AppError, notFound } from '../lib/errors.js';
import { renderSystemMessage, type Lang } from '../lib/i18n.js';
import { limit } from '../lib/rateLimit.js';
import { parse } from '../lib/validation.js';
import { isoDate } from '../lib/time.js';
import { claimFiles } from '../services/files.js';
import { ensureBuyerOperatorChat, ensureSupportChat, messageInclude, sendMessage, serializeMessage } from '../services/chat.js';
import { destinationName } from '../services/tours.js';
import { shortName } from './tours.js';

/** Кем пользователь выступает в этом чате: покупателем или сотрудником оператора. */
async function roleInChat(user: User, chat: Chat): Promise<'buyer' | 'operator' | null> {
  if (chat.buyerId === user.id) return 'buyer';
  if (chat.operatorId) {
    const member = await prisma.operatorMember.count({ where: { operatorId: chat.operatorId, userId: user.id } });
    if (member) return 'operator';
  }
  return null;
}

const chatInclude = {
  buyer: true,
  operator: true,
  contextTour: { include: { destination: true } },
  contextOrder: true,
  messages: { orderBy: { sentAt: 'desc' as const }, take: 1, include: messageInclude },
};

async function serializeChat(chat: Chat & Record<string, unknown>, role: 'buyer' | 'operator', lang: Lang) {
  const c = chat as unknown as Awaited<ReturnType<typeof loadChats>>[number];
  const lastRead = role === 'buyer' ? c.buyerLastReadAt : c.operatorLastReadAt;
  const unreadCount = await prisma.chatMessage.count({
    where: {
      chatId: c.id,
      // Оператору системные сообщения о его же действиях («бронь подтверждена») непрочитанными не считаем.
      senderKind: role === 'operator' ? { notIn: ['operator', 'system'] } : { not: role },
      ...(lastRead ? { sentAt: { gt: lastRead } } : {}),
    },
  });
  const last = c.messages[0];
  const peer =
    c.kind === 'support'
      ? { kind: 'support' as const, name: 'ByeBye' }
      : role === 'buyer'
        ? { kind: 'operator' as const, id: c.operatorId, name: c.operator?.companyName, ratingAvg: c.operator?.ratingAvg ? Number(c.operator.ratingAvg) : null, verified: c.operator?.status === 'approved' }
        : { kind: 'buyer' as const, id: c.buyerId, name: shortName(c.buyer.name) };
  return {
    id: c.id,
    kind: c.kind,
    peer,
    context: c.contextOrder
      ? {
          type: 'order' as const,
          orderId: c.contextOrder.id,
          number: c.contextOrder.number,
          status: c.contextOrder.status,
          travelersCount: c.contextOrder.travelersCount,
          totalKzt: role === 'buyer' ? c.contextOrder.totalKzt : c.contextOrder.operatorAmountKzt,
          destination: destinationName(c.contextTour?.destination ?? null, lang),
          departureDate: isoDate(c.contextTour?.departureDate),
          returnDate: isoDate(c.contextTour?.returnDate),
        }
      : c.contextTour
        ? {
            type: 'tour' as const,
            tourId: c.contextTour.id,
            destination: destinationName(c.contextTour.destination, lang),
            departureDate: isoDate(c.contextTour.departureDate),
            returnDate: isoDate(c.contextTour.returnDate),
          }
        : null,
    lastMessage: last
      ? {
          text: last.systemEvent ? renderSystemMessage(last.systemEvent, last.systemParams as Record<string, unknown> | null, lang) : last.text,
          mine: last.senderKind === role,
          hasAttachments: last.attachments.length > 0,
          sentAt: last.sentAt.toISOString(),
        }
      : null,
    unreadCount,
    lastMessageAt: c.lastMessageAt.toISOString(),
  };
}

async function loadChats(where: object) {
  return prisma.chat.findMany({ where, include: chatInclude, orderBy: { lastMessageAt: 'desc' }, take: 100 });
}

async function loadChatForUser(user: User, chatId: string) {
  const chat = await prisma.chat.findUnique({ where: { id: chatId } });
  if (!chat) throw notFound();
  const role = await roleInChat(user, chat);
  if (!role) throw notFound();
  return { chat, role };
}

export async function chatRoutes(app: FastifyInstance) {
  /** Список чатов. ?as=operator — чаты компании-оператора, иначе — чаты пользователя как покупателя. */
  app.get('/chats', async (req) => {
    const user = await requireUser(req);
    const { as } = parse(z.object({ as: z.enum(['buyer', 'operator']).default('buyer') }), req.query);
    if (as === 'operator') {
      const m = await prisma.operatorMember.findFirst({ where: { userId: user.id } });
      if (!m) throw new AppError('FORBIDDEN', 403);
      const chats = await loadChats({ operatorId: m.operatorId, kind: 'buyer_operator' });
      return { items: await Promise.all(chats.map((c) => serializeChat(c as never, 'operator', req.lang))) };
    }
    const chats = await loadChats({ buyerId: user.id });
    return { items: await Promise.all(chats.map((c) => serializeChat(c as never, 'buyer', req.lang))) };
  });

  /** «Написать оператору» с карточки тура: найти или создать чат. */
  app.post('/chats', async (req) => {
    const user = await requireUser(req);
    const b = parse(z.object({ operatorId: z.string().uuid(), tourId: z.string().uuid().optional() }), req.body);
    const op = await prisma.operator.findUnique({ where: { id: b.operatorId } });
    if (!op || op.status !== 'approved') throw notFound();
    if (b.tourId) {
      const t = await prisma.tour.findUnique({ where: { id: b.tourId } });
      if (!t || t.operatorId !== op.id) throw notFound();
    }
    const chat = await ensureBuyerOperatorChat(prisma, user.id, op.id, { tourId: b.tourId });
    const [full] = await loadChats({ id: chat.id });
    return serializeChat(full as never, 'buyer', req.lang);
  });

  app.get('/chats/support', async (req) => {
    const user = await requireUser(req);
    const chat = await ensureSupportChat(prisma, user.id);
    const [full] = await loadChats({ id: chat.id });
    return serializeChat(full as never, 'buyer', req.lang);
  });

  app.get('/chats/:id', async (req) => {
    const user = await requireUser(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const { role } = await loadChatForUser(user, id);
    const [full] = await loadChats({ id });
    return serializeChat(full as never, role, req.lang);
  });

  app.get('/chats/:id/messages', async (req) => {
    const user = await requireUser(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const { before, limit } = parse(
      z.object({ before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }),
      req.query,
    );
    const { role } = await loadChatForUser(user, id);
    const rows = await prisma.chatMessage.findMany({
      where: { chatId: id, ...(before ? { sentAt: { lt: new Date(before) } } : {}) },
      include: messageInclude,
      orderBy: { sentAt: 'desc' },
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    return {
      items: page.reverse().map((m) => serializeMessage(m, req.lang, role)),
      nextBefore: rows.length > limit ? page[0].sentAt.toISOString() : null,
    };
  });

  app.post('/chats/:id/messages', { config: limit(120, '1 minute') }, async (req) => {
    const user = await requireUser(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const b = parse(
      z.object({ text: z.string().max(4000).optional(), fileIds: z.array(z.string().uuid()).max(10).default([]) }),
      req.body,
    );
    if (!b.text?.trim() && b.fileIds.length === 0) throw new AppError('CHAT_EMPTY_MESSAGE');
    const { chat, role } = await loadChatForUser(user, id);
    await claimFiles(user.id, 'chat_attachment', b.fileIds);
    const msg = await sendMessage({ chat, sender: role, senderUserId: user.id, text: b.text, fileIds: b.fileIds });
    const full = await prisma.chatMessage.findUniqueOrThrow({ where: { id: msg.id }, include: messageInclude });
    return serializeMessage(full, req.lang, role);
  });

  app.post('/chats/:id/read', async (req) => {
    const user = await requireUser(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const { role } = await loadChatForUser(user, id);
    await prisma.chat.update({
      where: { id },
      data: role === 'buyer' ? { buyerLastReadAt: new Date() } : { operatorLastReadAt: new Date() },
    });
    return { ok: true };
  });
}
