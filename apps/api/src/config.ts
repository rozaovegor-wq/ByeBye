import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().default(3000),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET должен быть не короче 32 символов'),
  FILE_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'FILE_ENCRYPTION_KEY: нужно 32 байта в base64'),
  STORAGE_DIR: z.string().default('./storage'),
  PAYMENT_PROVIDER: z.enum(['mock']).default('mock'),
  SMS_PROVIDER: z.enum(['console']).default('console'),
  PUSH_PROVIDER: z.enum(['console']).default('console'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(8),
  PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  /** Тестовая страница оплаты на тестовом сервере с NODE_ENV=production (до договора с провайдером). */
  ALLOW_TEST_PAYMENTS: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  /** Сайты, которым разрешены запросы из браузера (админка на отдельном домене), через запятую. Пусто — любые. */
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : [])),
  /** Только для тестового сервера: постоянный код входа вместо SMS (например 1111). В настоящем запуске — пусто. */
  DEMO_SMS_CODE: z
    .string()
    .regex(/^\d{4}$/, 'DEMO_SMS_CODE: 4 цифры')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /** Папка с собранной веб-версией приложения покупателя — раздаётся по адресу /. */
  WEB_DIR: z.string().optional(),
  /** Папка с собранной веб-админкой — раздаётся по адресу /admin/. */
  ADMIN_DIR: z.string().optional(),
  ENABLE_JOBS: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Ошибка в настройках окружения (.env):', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
export const isProd = config.NODE_ENV === 'production';
export const isTest = config.NODE_ENV === 'test';
