import { limit } from '../lib/rateLimit.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { hmac, randomDigits, randomToken, safeEqual } from '../lib/crypto.js';
import { normalizePhone, parse } from '../lib/validation.js';
import { REFRESH_TTL_DAYS, signAccessToken } from '../lib/tokens.js';
import { getSmsProvider } from '../providers/messaging.js';
import { addDays } from '../lib/time.js';
import { serializeMe } from './me.js';

// Правила из ТЗ (раздел 4.2): код из 4 цифр, действует 5 минут, 5 попыток,
// повторная отправка через 45 секунд, не больше 5 SMS на номер в час.
const OTP_TTL_MS = 5 * 60_000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SEC = 45;
const OTP_PER_HOUR = 5;

const smsText = {
  ru: (c: string) => `ByeBye: код для входа ${c}. Никому его не сообщайте.`,
  kz: (c: string) => `ByeBye: кіру коды ${c}. Оны ешкімге айтпаңыз.`,
  en: (c: string) => `ByeBye: your sign-in code is ${c}. Do not share it.`,
};

export async function issueSession(userId: string, device?: string) {
  const refreshToken = randomToken();
  const session = await prisma.session.create({
    data: { userId, refreshTokenHash: hmac(refreshToken), device, expiresAt: addDays(new Date(), REFRESH_TTL_DAYS) },
  });
  const accessToken = await signAccessToken(userId, 'user', session.id);
  return { accessToken, refreshToken };
}

export async function authRoutes(app: FastifyInstance) {
  app.post(
    '/auth/otp/request',
    { config: limit(20, '1 hour') },
    async (req) => {
      const body = parse(z.object({ phone: z.string() }), req.body);
      const phone = normalizePhone(body.phone);
      const hourAgo = new Date(Date.now() - 3_600_000);
      const recent = await prisma.otpCode.findMany({
        where: { phone, createdAt: { gt: hourAgo } },
        orderBy: { createdAt: 'desc' },
      });
      if (recent.length >= OTP_PER_HOUR) throw new AppError('OTP_RATE_LIMIT', 429);
      if (recent[0] && Date.now() - recent[0].createdAt.getTime() < OTP_RESEND_SEC * 1000) {
        throw new AppError('OTP_RESEND_TOO_EARLY', 429, {
          resendAfterSec: Math.ceil(OTP_RESEND_SEC - (Date.now() - recent[0].createdAt.getTime()) / 1000),
        });
      }
      // На тестовом сервере SMS не уходят, поэтому код постоянный (DEMO_SMS_CODE).
      const code = config.DEMO_SMS_CODE ?? randomDigits(4);
      await prisma.otpCode.create({
        data: { phone, codeHash: hmac(`${phone}:${code}`), expiresAt: new Date(Date.now() + OTP_TTL_MS) },
      });
      await getSmsProvider().send(phone, smsText[req.lang](code));
      return { resendAfterSec: OTP_RESEND_SEC };
    },
  );

  app.post('/auth/otp/verify', { config: limit(30, '1 hour') }, async (req) => {
    const body = parse(
      z.object({ phone: z.string(), code: z.string().regex(/^\d{4}$/), termsAccepted: z.boolean().optional(), device: z.string().max(200).optional() }),
      req.body,
    );
    const phone = normalizePhone(body.phone);
    const otp = await prisma.otpCode.findFirst({ where: { phone, consumedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!otp) throw new AppError('OTP_INVALID');
    if (otp.expiresAt < new Date()) throw new AppError('OTP_EXPIRED');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new AppError('OTP_TOO_MANY_ATTEMPTS');
    if (!safeEqual(otp.codeHash, hmac(`${phone}:${body.code}`))) {
      await prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new AppError(otp.attempts + 1 >= OTP_MAX_ATTEMPTS ? 'OTP_TOO_MANY_ATTEMPTS' : 'OTP_INVALID');
    }
    await prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });

    let user = await prisma.user.findUnique({ where: { phone } });
    const isNew = !user || !user.name;
    if (!user) {
      if (!body.termsAccepted) throw new AppError('TERMS_NOT_ACCEPTED');
      user = await prisma.user.create({
        data: { phone, language: req.lang, termsAcceptedAt: new Date(), settings: { create: {} } },
      });
    }
    if (user.status === 'blocked') throw new AppError('USER_BLOCKED', 403);
    const tokens = await issueSession(user.id, body.device);
    return { ...tokens, isNew, user: await serializeMe(user.id, req.lang) };
  });

  app.post('/auth/refresh', async (req) => {
    const body = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
    const session = await prisma.session.findUnique({
      where: { refreshTokenHash: hmac(body.refreshToken) },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date() || session.user.status !== 'active') {
      throw new AppError('REFRESH_INVALID', 401);
    }
    // Ротация: старый refresh-токен больше не действует.
    await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    return issueSession(session.userId, session.device ?? undefined);
  });

  app.post('/auth/logout', async (req) => {
    const body = parse(z.object({ refreshToken: z.string().optional() }), req.body ?? {});
    if (body.refreshToken) {
      await prisma.session.updateMany({
        where: { refreshTokenHash: hmac(body.refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { ok: true };
  });
}
