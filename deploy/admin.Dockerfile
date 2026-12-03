# Веб-админка ByeBye: сборка и раздача через nginx. docker build -f deploy/admin.Dockerfile .
FROM node:22-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/admin/package.json apps/admin/
RUN npm ci --workspace apps/admin --include-workspace-root=false --no-audit --no-fund
COPY apps/admin apps/admin
RUN npm run build -w apps/admin

FROM nginx:1.27-alpine
COPY deploy/admin.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/admin/dist /usr/share/nginx/html
EXPOSE 80
