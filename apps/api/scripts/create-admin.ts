/**
 * Создание первого сотрудника админки:
 *   npm run admin:create -w apps/api -- --email you@company.kz --name "Имя" --password "длинный пароль"
 * После входа включите двухфакторную проверку в админке.
 */
import { PrismaClient } from '@prisma/client';
import { scryptSync, randomBytes } from 'node:crypto';

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const email = arg('email')?.toLowerCase();
const name = arg('name') ?? 'Администратор';
const password = arg('password');
const role = (arg('role') ?? 'admin') as 'admin' | 'moderator' | 'support' | 'finance';

if (!email || !password || password.length < 12) {
  console.error('Нужны --email и --password (не короче 12 символов)');
  process.exit(1);
}

// Тот же формат, что в src/lib/crypto.ts (hashPassword).
const salt = randomBytes(16).toString('base64url');
const passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('base64url')}`;

const prisma = new PrismaClient();
await prisma.adminUser.upsert({ where: { email }, create: { email, name, role, passwordHash }, update: { passwordHash, role, disabled: false } });
console.log(`Сотрудник ${email} (${role}) готов`);
await prisma.$disconnect();
