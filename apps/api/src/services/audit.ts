import type { Prisma } from '@prisma/client';
import { prisma, type Db } from '../db.js';

export async function audit(
  entry: {
    actorKind: 'admin' | 'user' | 'system';
    actorId?: string | null;
    action: string;
    targetType?: string;
    targetId?: string;
    details?: Prisma.InputJsonValue;
  },
  db: Db = prisma,
) {
  await db.auditLog.create({
    data: {
      actorKind: entry.actorKind,
      actorId: entry.actorId ?? null,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      details: entry.details,
    },
  });
}
