# Тестовый сервер ByeBye на Render (render.yaml): сервер + веб-версия приложения + админка в одном.
# Приложение покупателя — по адресу /, админка — /admin/, сервер — /api/.
# Только для проверки: оплата тестовая, SMS не уходят (код входа — DEMO_SMS_CODE).
FROM node:22-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY apps/mobile/package.json apps/mobile/
RUN npm ci --no-audit --no-fund
COPY apps apps
RUN cd apps/api && npx prisma generate && npx tsc -p tsconfig.json
RUN ADMIN_BASE=/admin/ npm run build -w apps/admin
RUN cd apps/mobile && EXPO_PUBLIC_API_URL=same-origin CI=1 npx expo export --platform web --output-dir /app/web

FROM node:22-bookworm
WORKDIR /app
RUN mkdir -p /data/storage && chown node:node /data/storage
ENV NODE_ENV=production STORAGE_DIR=/data/storage PORT=3000 WEB_DIR=/app/web ADMIN_DIR=/app/admin
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api ./apps/api
COPY --from=build /app/web ./web
COPY --from=build /app/apps/admin/dist ./admin
COPY deploy/render-start.sh ./render-start.sh
WORKDIR /app/apps/api
USER node
EXPOSE 3000
CMD ["sh", "/app/render-start.sh"]
