import Fastify, { type FastifyError } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { Prisma } from '@prisma/client';
import { config, isProd, isTest } from './config.js';
import { AppError, errorMessage } from './lib/errors.js';
import { parseLang, type Lang } from './lib/i18n.js';
import { authRoutes } from './routes/auth.js';
import { meRoutes } from './routes/me.js';
import { catalogRoutes } from './routes/catalog.js';
import { tourRoutes } from './routes/tours.js';
import { favoriteRoutes } from './routes/favorites.js';
import { orderRoutes } from './routes/orders.js';
import { chatRoutes } from './routes/chat.js';
import { fileRoutes } from './routes/files.js';
import { operatorRoutes } from './routes/operator.js';
import { webhookRoutes } from './routes/webhooks.js';
import { adminRoutes } from './routes/admin.js';
import { realtimeRoutes } from './routes/realtime.js';
import { MAX_UPLOAD_BYTES } from './services/files.js';
import { registerStatic } from './static.js';

declare module 'fastify' {
  interface FastifyRequest {
    lang: Lang;
    rawBody?: string;
  }
}

export async function buildApp() {
  const app = Fastify({
    logger: isTest ? false : { level: isProd ? 'info' : 'debug', redact: ['req.headers.authorization'] },
    trustProxy: true,
  });

  // Сохраняем исходный текст JSON — нужен для проверки подписи уведомлений платёжного провайдера.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    req.rawBody = body as string;
    if (!body) return done(null, {});
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(new AppError('VALIDATION', 400), undefined);
    }
  });
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  app.decorateRequest('lang', 'ru');
  app.addHook('onRequest', async (req) => {
    req.lang = parseLang(req.headers['accept-language']);
  });

  await app.register(cors, { origin: config.CORS_ORIGINS.length ? config.CORS_ORIGINS : true });
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
  await app.register(websocket);

  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: { code: err.code, message: errorMessage(err.code, req.lang), details: err.details } });
    }
    if ((err as FastifyError).code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.status(413).send({ error: { code: 'FILE_TOO_LARGE', message: errorMessage('FILE_TOO_LARGE', req.lang) } });
    }
    if ((err as FastifyError).statusCode === 429) {
      return reply.status(429).send({ error: { code: 'OTP_RATE_LIMIT', message: errorMessage('OTP_RATE_LIMIT', req.lang) } });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: errorMessage('NOT_FOUND', req.lang) } });
    }
    req.log.error(err);
    return reply.status(500).send({ error: { code: 'INTERNAL', message: errorMessage('INTERNAL', req.lang) } });
  });

  app.get('/health', async () => ({ ok: true }));

  await app.register(
    async (api) => {
      await api.register(authRoutes);
      await api.register(meRoutes);
      await api.register(catalogRoutes);
      await api.register(tourRoutes);
      await api.register(favoriteRoutes);
      await api.register(orderRoutes);
      await api.register(chatRoutes);
      await api.register(fileRoutes);
      await api.register(operatorRoutes);
      await api.register(webhookRoutes);
    },
    { prefix: '/api/v1' },
  );
  await app.register(adminRoutes, { prefix: '/api/admin/v1' });
  await app.register(realtimeRoutes);
  registerStatic(app, { webDir: config.WEB_DIR, adminDir: config.ADMIN_DIR });

  return app;
}
