# Сервер ByeBye. Собирается из корня репозитория: docker build -f deploy/api.Dockerfile .
# Полный образ Node: в нём уже есть OpenSSL, нужный Prisma, — ничего доустанавливать не надо.
FROM node:22-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
RUN npm ci --workspace apps/api --include-workspace-root=false --no-audit --no-fund
COPY apps/api apps/api
RUN cd apps/api && npx prisma generate && npx tsc -p tsconfig.json

FROM node:22-bookworm
WORKDIR /app
RUN mkdir -p /data/storage && chown node:node /data/storage
ENV NODE_ENV=production STORAGE_DIR=/data/storage PORT=3000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/scripts ./apps/api/scripts
COPY --from=build /app/apps/api/tsconfig.json ./apps/api/tsconfig.json
WORKDIR /app/apps/api
USER node
EXPOSE 3000
# При каждом запуске применяем новые миграции базы (безопасно: только добавляют изменения).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
