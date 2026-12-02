import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { optionalUser, requireAdmin, requireUser } from '../lib/auth.js';
import { AppError, notFound } from '../lib/errors.js';
import { limit } from '../lib/rateLimit.js';
import { parse } from '../lib/validation.js';
import { audit } from '../services/audit.js';
import { fileUrl, readFileContent, saveUpload } from '../services/files.js';

async function adminOrNull(req: FastifyRequest) {
  try {
    return await requireAdmin(req);
  } catch {
    return null;
  }
}

export async function fileRoutes(app: FastifyInstance) {
  /** Загрузка файла: multipart/form-data, поле file, параметр ?purpose=tour_photo|operator_document|chat_attachment */
  app.post('/uploads', { config: limit(120, '1 hour') }, async (req) => {
    const user = await requireUser(req);
    const { purpose } = parse(z.object({ purpose: z.enum(['tour_photo', 'operator_document', 'chat_attachment']) }), req.query);
    const part = await req.file();
    if (!part) throw new AppError('VALIDATION');
    const data = await part.toBuffer();
    const file = await saveUpload(user.id, purpose, data);
    return { id: file.id, url: fileUrl(file.id), mime: file.mime, sizeBytes: file.sizeBytes };
  });

  /**
   * Выдача файла с проверкой прав:
   * фото тура — всем; документ оператора — сотрудникам этой компании и админке;
   * вложение чата — участникам чата и админке (просмотр админом пишется в журнал).
   */
  app.get('/files/:id', async (req, reply) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const file = await prisma.storedFile.findUnique({
      where: { id },
      include: {
        operatorDocuments: { select: { operatorId: true }, take: 1 },
        chatAttachments: { include: { message: { include: { chat: true } } }, take: 1 },
      },
    });
    if (!file || file.deletedAt) throw notFound();

    let allowed = false;
    let viewedByAdmin: string | null = null;
    if (file.purpose === 'tour_photo') {
      allowed = true;
    } else {
      const user = await optionalUser(req);
      if (user && file.ownerUserId === user.id) allowed = true;
      if (!allowed && user && file.purpose === 'operator_document') {
        const opId = file.operatorDocuments[0]?.operatorId;
        allowed = !!opId && (await prisma.operatorMember.count({ where: { operatorId: opId, userId: user.id } })) > 0;
      }
      if (!allowed && user && file.purpose === 'chat_attachment') {
        const chat = file.chatAttachments[0]?.message.chat;
        if (chat) {
          allowed =
            chat.buyerId === user.id ||
            (!!chat.operatorId &&
              (await prisma.operatorMember.count({ where: { operatorId: chat.operatorId, userId: user.id } })) > 0);
        }
      }
      if (!allowed) {
        const admin = await adminOrNull(req);
        if (admin) {
          allowed = true;
          viewedByAdmin = admin.id;
        }
      }
    }
    if (!allowed) throw notFound();
    if (viewedByAdmin) {
      await audit({ actorKind: 'admin', actorId: viewedByAdmin, action: 'file.view', targetType: 'file', targetId: file.id, details: { purpose: file.purpose } });
    }
    const data = await readFileContent(file);
    reply
      .header('Content-Type', file.mime)
      .header('Cache-Control', file.purpose === 'tour_photo' ? 'public, max-age=86400' : 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff');
    return reply.send(data);
  });
}
