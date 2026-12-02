import type { Chat, ChatMessage, Prisma, SenderKind } from '@prisma/client';
import { prisma, type Db } from '../db.js';
import { renderSystemMessage, type Lang } from '../lib/i18n.js';
import { fileUrl } from './files.js';
import { emit, userChannel, ADMIN_CHANNEL } from './realtime.js';
import { notifyUser, operatorUserIds } from './notifications.js';

/**
 * Признаки попытки увести сделку из приложения: номер телефона, ссылки на мессенджеры.
 * Такие сообщения не скрываются, а помечаются для модерации (ТЗ, вопрос 8).
 */
const offPlatformPatterns = [
  /(?:\+?7|8)[\s\-()]*7\d{2}[\s\-()]*\d{3}[\s\-()]*\d{2}[\s\-()]*\d{2}/,
  /\b\d{3}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/,
  /wa\.me|whats\s?app|ватсап|вотсап|t\.me|telegram|телеграм|instagram|инстаграм|@[a-z0-9_]{4,}/i,
];

export function looksOffPlatform(text: string): boolean {
  return offPlatformPatterns.some((re) => re.test(text));
}

/** Один чат на пару «покупатель — оператор»; в шапке — последний тур или заказ. */
export async function ensureBuyerOperatorChat(
  db: Db,
  buyerId: string,
  operatorId: string,
  context: { tourId?: string; orderId?: string },
): Promise<Chat> {
  const existing = await db.chat.findFirst({ where: { kind: 'buyer_operator', buyerId, operatorId } });
  const data: Prisma.ChatUncheckedUpdateInput = {};
  if (context.tourId) data.contextTourId = context.tourId;
  if (context.orderId) data.contextOrderId = context.orderId;
  if (existing) {
    return Object.keys(data).length ? db.chat.update({ where: { id: existing.id }, data }) : existing;
  }
  return db.chat.create({
    data: {
      kind: 'buyer_operator',
      buyerId,
      operatorId,
      contextTourId: context.tourId,
      contextOrderId: context.orderId,
    },
  });
}

export async function ensureSupportChat(db: Db, userId: string): Promise<Chat> {
  const existing = await db.chat.findFirst({ where: { kind: 'support', buyerId: userId } });
  return existing ?? db.chat.create({ data: { kind: 'support', buyerId: userId } });
}

export async function chatParticipants(chat: Chat): Promise<string[]> {
  const ids = [userChannel(chat.buyerId)];
  if (chat.operatorId) ids.push(...(await operatorUserIds(chat.operatorId)).map(userChannel));
  if (chat.kind === 'support') ids.push(ADMIN_CHANNEL);
  return ids;
}

type MessageWithFiles = ChatMessage & { attachments: { fileId: string; file: { mime: string; sizeBytes: number } }[] };

export function serializeMessage(m: MessageWithFiles, lang: Lang, viewer: SenderKind | 'admin') {
  const mine = viewer !== 'admin' && m.senderKind === viewer;
  return {
    id: m.id,
    chatId: m.chatId,
    sender: m.senderKind,
    mine,
    text: m.systemEvent ? renderSystemMessage(m.systemEvent, m.systemParams as Record<string, unknown> | null, lang) : m.text,
    systemEvent: m.systemEvent,
    flagged: viewer === 'admin' ? m.flagged : undefined,
    attachments: m.attachments.map((a) => ({ fileId: a.fileId, url: fileUrl(a.fileId), mime: a.file.mime, sizeBytes: a.file.sizeBytes })),
    sentAt: m.sentAt.toISOString(),
  };
}

const messageInclude = { attachments: { include: { file: { select: { mime: true, sizeBytes: true } } } } } as const;

/** Системное сообщение (статус брони и т. п.). Текст подставляется на языке читателя при выдаче. */
export async function postSystemMessage(db: Db, chatId: string, event: string, params?: Record<string, unknown>) {
  const msg = await db.chatMessage.create({
    data: { chatId, senderKind: 'system', systemEvent: event, systemParams: (params ?? undefined) as never },
    include: messageInclude,
  });
  await db.chat.update({ where: { id: chatId }, data: { lastMessageAt: msg.sentAt } });
  return msg;
}

/** Рассылает новое сообщение участникам по WebSocket (после фиксации транзакции). */
export async function broadcastMessage(chatId: string, messageId: string) {
  const chat = await prisma.chat.findUnique({ where: { id: chatId } });
  const msg = await prisma.chatMessage.findUnique({ where: { id: messageId }, include: messageInclude });
  if (!chat || !msg) return;
  // Каждый клиент сам переводит системный текст — отправляем в исходном виде плюс русский вариант.
  emit(await chatParticipants(chat), 'chat.message', { ...serializeMessage(msg, 'ru', 'admin'), flagged: undefined, mine: undefined });
}

export async function sendMessage(params: {
  chat: Chat;
  sender: 'buyer' | 'operator' | 'support';
  senderUserId: string | null;
  text?: string;
  fileIds?: string[];
}) {
  const { chat, sender } = params;
  const text = params.text?.trim() || null;
  const msg = await prisma.$transaction(async (tx) => {
    const m = await tx.chatMessage.create({
      data: {
        chatId: chat.id,
        senderKind: sender,
        senderUserId: params.senderUserId,
        text,
        flagged: text ? looksOffPlatform(text) : false,
        attachments: params.fileIds?.length ? { create: params.fileIds.map((fileId) => ({ fileId })) } : undefined,
      },
      include: messageInclude,
    });
    const readField = sender === 'buyer' ? { buyerLastReadAt: m.sentAt } : sender === 'operator' ? { operatorLastReadAt: m.sentAt } : {};
    await tx.chat.update({ where: { id: chat.id }, data: { lastMessageAt: m.sentAt, ...readField } });
    return m;
  });
  await broadcastMessage(chat.id, msg.id);

  // Push тем, кто не в приложении: покупателю или сотрудникам оператора.
  const preview = text ? text.slice(0, 120) : '📎';
  if (sender === 'buyer' && chat.operatorId) {
    const buyer = await prisma.user.findUnique({ where: { id: chat.buyerId } });
    for (const uid of await operatorUserIds(chat.operatorId)) {
      await notifyUser(uid, 'new_message', { from: buyer?.name ?? '—', text: preview }, 'operator', { chatId: chat.id });
    }
  } else if (sender !== 'buyer') {
    const from =
      sender === 'support'
        ? 'ByeBye'
        : (await prisma.operator.findUnique({ where: { id: chat.operatorId! } }))?.companyName ?? '—';
    await notifyUser(chat.buyerId, 'new_message', { from, text: preview }, 'orders', { chatId: chat.id });
  }
  return msg;
}

export { messageInclude };
