import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Отдельная база и папка для файлов, тестовые ключи. Задаём до загрузки config.ts.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://byebye:byebye@localhost:5432/byebye_test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';
process.env.FILE_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'byebye-files-'));
process.env.ENABLE_JOBS = 'false';
