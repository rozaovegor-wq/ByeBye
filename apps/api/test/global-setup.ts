import { execSync } from 'node:child_process';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://byebye:byebye@localhost:5432/byebye_test';

/**
 * Перед тестами применяем миграции к тестовой базе и заполняем справочники.
 * База не очищается: каждый тест создаёт свои уникальные данные (телефоны, БИН, туры).
 */
export default function setup() {
  const env = { ...process.env, DATABASE_URL: TEST_DB };
  execSync('npx prisma migrate deploy', { env, stdio: 'pipe' });
  execSync('npx tsx prisma/seed.ts', { env, stdio: 'pipe' });
}
