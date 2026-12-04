#!/bin/sh
# Запуск тестового сервера: миграции базы, справочники и демо-туры, сотрудник админки, сервер.
set -e
# Render сам сообщает внешний адрес сервиса — он нужен для тестовой страницы оплаты.
export PUBLIC_URL="${PUBLIC_URL:-${RENDER_EXTERNAL_URL:-http://localhost:3000}}"
# Ключ шифрования файлов должен быть ровно 32 байта: из любой созданной Render строки получаем такой ключ.
FILE_ENCRYPTION_KEY="$(node -e '
  const v = process.env.FILE_ENCRYPTION_KEY || "";
  const b = Buffer.from(v, "base64");
  process.stdout.write(b.length === 32 ? v : require("crypto").createHash("sha256").update(v).digest("base64"));
')"
export FILE_ENCRYPTION_KEY
npx prisma migrate deploy
npx tsx prisma/seed.ts --demo
if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_PASSWORD" ]; then
  npx tsx scripts/create-admin.ts --email "$ADMIN_EMAIL" --name "Администратор" --password "$ADMIN_PASSWORD" \
    || echo "Сотрудник админки не создан: пароль ADMIN_PASSWORD должен быть не короче 12 символов"
fi
exec node dist/server.js
