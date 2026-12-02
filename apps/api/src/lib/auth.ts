import type { FastifyRequest } from 'fastify';
import type { Operator, User } from '@prisma/client';
import { prisma } from '../db.js';
import { AppError } from './errors.js';
import { verifyAccessToken } from './tokens.js';

function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return h.slice(7);
  // WebSocket и ссылки на файлы не всегда могут передать заголовок — разрешаем ?token=
  const q = (req.query as Record<string, unknown> | undefined)?.token;
  return typeof q === 'string' ? q : null;
}

export async function optionalUser(req: FastifyRequest): Promise<User | null> {
  const token = bearer(req);
  if (!token) return null;
  const claims = await verifyAccessToken(token);
  if (!claims || claims.kind !== 'user') return null;
  const user = await prisma.user.findUnique({ where: { id: claims.sub } });
  if (!user || user.status === 'deleted') return null;
  return user;
}

export async function requireUser(req: FastifyRequest): Promise<User> {
  const user = await optionalUser(req);
  if (!user) throw new AppError('UNAUTHORIZED', 401);
  if (user.status === 'blocked') throw new AppError('USER_BLOCKED', 403);
  return user;
}

/** Пользователь + компания-оператор, в которой он состоит (одобренная или нет). */
export async function requireOperatorMember(req: FastifyRequest): Promise<{ user: User; operator: Operator }> {
  const user = await requireUser(req);
  const m = await prisma.operatorMember.findFirst({ where: { userId: user.id }, include: { operator: true } });
  if (!m) throw new AppError('FORBIDDEN', 403);
  return { user, operator: m.operator };
}

/** Кабинет оператора: только одобренная компания. */
export async function requireOperator(req: FastifyRequest): Promise<{ user: User; operator: Operator }> {
  const r = await requireOperatorMember(req);
  if (r.operator.status !== 'approved') throw new AppError('OPERATOR_NOT_APPROVED', 403);
  return r;
}

export async function requireAdmin(req: FastifyRequest, roles?: string[]) {
  const token = bearer(req);
  const claims = token ? await verifyAccessToken(token) : null;
  if (!claims || claims.kind !== 'admin') throw new AppError('UNAUTHORIZED', 401);
  const admin = await prisma.adminUser.findUnique({ where: { id: claims.sub } });
  if (!admin || admin.disabled) throw new AppError('UNAUTHORIZED', 401);
  if (roles && admin.role !== 'admin' && !roles.includes(admin.role)) throw new AppError('FORBIDDEN', 403);
  return admin;
}
