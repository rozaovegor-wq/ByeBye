# ByeBye — передача разработчику

Код написан вместе с Claude Code по ТЗ (`docs/spec.md`). По плану (`docs/plan.md`) вас нанимают на финальные шаги:
проверку безопасности, подключение реальных сервисов, сборку и публикацию.
Состояние проекта — `docs/status.md`.

## Быстрый старт

```bash
npm install
cp apps/api/.env.example apps/api/.env     # поменять секреты
npm run db:deploy -w apps/api && npm run db:seed:demo -w apps/api
npm run admin:create -w apps/api -- --email you@example.com --password "длинный-пароль"
npm run api:dev        # :3000
npm run admin:dev      # :5173
npm run mobile:start   # Expo, EXPO_PUBLIC_API_URL в apps/mobile/.env
npm run check          # типы всех частей + тесты приложения
npm run api:test       # 42 теста сервера (нужна база byebye_test)
```

Стек: Node 22, TypeScript, Fastify 5, Prisma 6 + PostgreSQL 16, Expo SDK 58 (React Native 0.88, Expo Router), React 19 + Vite.

## 1. Проверка безопасности — с чего начать

| Где | Что проверить |
| --- | --- |
| `apps/api/src/services/orders.ts` | Весь путь денег: холд → подтверждение (capture внутри транзакции с блокировкой строки) → выплата; отказ/истечение (release); отмена оператором (спор, `on_hold`); возвраты. Блокировки `SELECT … FOR UPDATE`, идемпотентность `Idempotency-Key`, обработка поздних уведомлений |
| `apps/api/src/routes/webhooks.ts`, `providers/payments.ts` | Проверка подписи уведомлений, дедупликация по `eventId`. Тестовая страница оплаты отключена при `NODE_ENV=production`, если не задано `ALLOW_TEST_PAYMENTS=true` |
| `apps/api/src/routes/files.ts`, `services/files.ts` | Права на файлы: документы и вложения чата (фото паспортов) зашифрованы AES-256-GCM, тип проверяется по содержимому, просмотр сотрудником пишется в журнал |
| `apps/api/src/lib/auth.ts`, `routes/auth.ts` | Коды SMS (хеш, 5 попыток, 5 SMS/час), ротация refresh-токенов, токен в `?token=` (используется для WebSocket и ссылок на файлы — проверьте, что не попадает в журналы прокси) |
| `apps/api/src/routes/admin.ts` | Роли сотрудников, 2FA (TOTP), журнал действий |
| Ограничения частоты | `@fastify/rate-limit` в памяти процесса — при нескольких копиях сервера нужен общий Redis |

Автотесты покрывают основные опасные сценарии (`apps/api/test/booking.test.ts`, `security.test.ts`) — добавьте свои по итогам проверки.

## 2. Подключение реальных сервисов

Сервер работает с интерфейсами; реальные реализации пишутся рядом с тестовыми, выбор — переменной окружения.

| Сервис | Интерфейс | Что сделать |
| --- | --- | --- |
| Оплата | `PaymentProvider` в `apps/api/src/providers/payments.ts` | `createPayment` должен делать **двухстадийную оплату (холд)**; `capture`, `release`, `refund`, `payout` (или сплит-платёж провайдера), `parseWebhook` с проверкой подписи. Добавить значение в `PAYMENT_PROVIDER` (`config.ts`). **Важно:** реквизиты для выплат оператору сейчас приходят только документом — добавьте поле IBAN/счёт в регистрацию оператора по требованиям провайдера |
| Kaspi | там же | Уточнить у провайдера, поддерживает ли Kaspi холд. Если нет — для Kaspi списание сразу и возврат при отказе (ТЗ, раздел 4.6) |
| SMS | `SmsProvider` в `providers/messaging.ts` | Отправка текста кода; провайдер выбирает заказчик |
| Push | `PushProvider` там же | Приложение уже регистрирует Expo push-токен (`apps/mobile/src/state/session.tsx`); проще всего отправлять через Expo Push API. Нужен `projectId` EAS в `app.json` → `extra.eas.projectId` |
| Файлы | `FileStorage` в `providers/storage.ts` | Сейчас диск (`STORAGE_DIR`); для продакшена — S3-совместимое хранилище. **[юрист]** Персональные данные граждан РК — хранение на территории РК |

## 3. Размещение сервера и админки

Готово: `deploy/api.Dockerfile`, `deploy/admin.Dockerfile` (nginx проксирует `/api` и `/ws` на сервер), `docker-compose.yml`, `deploy/.env.example`.

```bash
cp deploy/.env.example deploy/.env   # секреты: openssl rand -hex 32 / openssl rand -base64 32
docker compose up -d --build
docker compose exec api npx tsx prisma/seed.ts          # города и направления
docker compose exec api npx tsx scripts/create-admin.ts --email owner@company.kz --name "Имя" --password "…"
```

Проверено в Docker: миграции применяются при старте, справочники и сотрудник создаются, админка входит через nginx, файлы пишутся в том `files`.

Перед запуском: HTTPS (обратный прокси), `PUBLIC_URL`, `CORS_ORIGINS` (если админка на отдельном домене), резервные копии тома `db-data` и хранилища файлов, `ALLOW_TEST_PAYMENTS=false` на боевом сервере.

## 4. Сборка и публикация приложения

Готово: `apps/mobile/eas.json` (профили `development`, `preview`, `production`; адрес сервера — `EXPO_PUBLIC_API_URL`), иконки, разрешения.

```bash
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest init                       # создаст projectId
npx eas-cli@latest build --profile preview --platform android
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --platform ios      # TestFlight / App Store
```

- **Идентификатор** `kz.byebye.app` в `app.json` — заменить на домен заказчика до первой публикации.
- Тексты магазинов и ответы анкет о данных — `docs/store-listing.md`.
- Документы для юриста — `docs/legal-drafts.md`; ссылки в приложении ведут на `app/doc/[kind].tsx` (сейчас заглушка).
- Возврат из оплаты в приложение — схема `byebye://payment-result` (WebBrowser.openAuthSessionAsync). Страница провайдера должна вести на неё после оплаты.

## 5. Что известно о слабых местах

| Что | Почему так | Что сделать |
| --- | --- | --- |
| Живые события (WebSocket) в памяти процесса | Достаточно для одной копии сервера | При масштабировании — Redis pub/sub в `services/realtime.ts` |
| Лента — постраничный вывод по смещению | Просто и достаточно на старте | При тысячах туров — курсор по (дата, цена, id) |
| Даты в форме тура — текстом ГГГГ-ММ-ДД | Без лишних нативных модулей | `@react-native-community/datetimepicker` при сборке |
| `npm audit`: Prisma 6 (CLI), Expo (сборочные утилиты) | Исправления — только мажорные версии | Обновить до Prisma 7 и следующего SDK Expo отдельной задачей; на работающий сервер не влияют |
| Образ сервера ~2 ГБ | В него входят dev-зависимости (Prisma CLI для миграций) | Перенести `prisma` в dependencies и ставить `--omit=dev` |
| Покупатель не может сам отменить бронь | Вопрос 16 ТЗ не решён | Реализовать после решения заказчика |
| Казахский перевод | Сделан по прототипу | Проверка носителем языка |

## 6. Полезные адреса в коде

- ТЗ → код: разделы ТЗ упоминаются в комментариях (`ТЗ, раздел 3.4`).
- Тексты приложения: `apps/mobile/src/i18n/{ru,kz,en}.ts` (ключи одинаковые, проверяются TypeScript).
- Настройки платформы (ставка сбора, сроки) меняются в админке без перевыпуска: `apps/api/src/services/settings.ts`.
- Фоновые задачи: `apps/api/src/jobs/scheduler.ts` (блокировка в базе — работают в одной копии сервера).
